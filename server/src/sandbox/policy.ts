// 风险分级表与审批策略引擎（批 3 威胁面 T-3-08/T-3-09/T-3-14）。
// 裁决顺序：硬规则（不可被覆写）→ 配置覆写 → 按风险类的默认表。
// 硬规则：MCP 外部工具恒 ask（逐次审批、永不永久放行）；危险命令式样
// 恒 deny；read-only 档下写类/执行类恒 deny。
// 正交存储：本文件的 ApprovalPolicy 与 workspace.ts 的 WorkspacePolicy
// 是两个独立对象、独立变更入口，互不引用、互不派生（定版 §2.7 双旋钮）。
//
// 安全规则的成文纪律（T-84 批七，U-8）：安全规则只存在于代码与
// 策略层——强制点只有三处：本引擎（ApprovalPolicy）、工具管线
// （tools/pipeline.ts 的阶段结构与装配改写）、沙箱（workspace/
// runner）。提示词、技能文档、工具描述里的安全措辞不构成规则，
// 也不许在审计或复盘中被引用为规则。新增规则必须声明它在求值
// 顺序中的位置（硬规则／配置覆写／默认表／管线阶段／装配层），
// 无位置声明的规则不予合入——规则顺序即安全等级。

import type { WorkspaceTier } from "./workspace.js";

export type RiskClass = "read" | "write" | "exec" | "external";
export type PolicyDecision = "allow" | "ask" | "deny";

export interface PolicyQuery {
  tool: string;
  source: "builtin" | "mcp" | "plugin";
  riskClass: RiskClass;
  tier: WorkspaceTier;
  /** 参数摘要（仅供危险式样匹配等策略判断，不落日志正文）。 */
  args?: unknown;
}

export interface PolicyVerdict {
  decision: PolicyDecision;
  /** 机器可读原因码（回写给模型与入账共用）。 */
  code: string;
  /** 人话理由（结构化回写的一部分）。 */
  reason: string;
  /** 裁决来源：hard＝硬规则、override＝配置覆写、default＝默认表。 */
  by: "hard" | "override" | "default";
}

/**
 * 危险命令式样（shell/code 参数面）：命中即 deny，任何审批与覆写不赦。
 * 只收「形态明确、无合法日常用途」的式样，避免误伤正常开发命令。
 */
const DANGEROUS_PATTERNS: readonly { code: string; pattern: RegExp }[] = [
  // loop87: long-flag / root-equivalent forms (rm --recursive --force /,
  // rm -rf //, /., ~, $HOME) are the same command as rm -rf /.
  { code: "dangerous-rm-root", pattern: /\brm\s+(?:(?:-[a-zA-Z]*[rf][a-zA-Z]*|--recursive|--force|--no-preserve-root)\s+)+(?:--\s+)?(?:\/+(?:\s|$|\*|\.(?:\s|$))|~[A-Za-z0-9_-]*(?:\/|\s|$)|\$(?:HOME|\{HOME\})(?:\/|\s|$))/ },
  { code: "dangerous-mkfs", pattern: /\bmkfs(?:\.[a-z0-9]+)?\b/ },
  { code: "dangerous-dd-device", pattern: /\bdd\b[^\n]*\bof=\/dev\// },
  { code: "dangerous-dev-write", pattern: />\s*\/dev\/(?:sd|hd|nvme|disk)/ },
  { code: "dangerous-power", pattern: /\b(?:shutdown|poweroff|halt)\b/ },
  { code: "dangerous-forkbomb", pattern: /:\s*\(\s*\)\s*\{/ },
  { code: "dangerous-chmod-root", pattern: /\bchmod\s+(?:-[a-zA-Z]+\s+)*(?:0?777|a\+rwx|ugo\+rwx)\s+\/+(?:\s|$)/ },
  // 远程脚本直喂 shell（line C）：下载内容未经审阅即执行，无合法
  // 日常用途——要装东西走包管理器或先下载、看过、再跑。
  // loop87: sudo flags / env wrapper / other interpreters do not make
  // a downloaded script reviewed.
  { code: "dangerous-pipe-shell", pattern: /\b(?:curl|wget)\b[^|\n]*\|\s*(?:sudo(?:\s+-\S+)*\s+)?(?:env(?:\s+\S+)*\s+)?(?:sh|bash|zsh|python3?|perl|ruby|node)\b/ },
];

/**
 * 命令文本语义归一化（T-84 批七，U-10.1）：危险式样匹配前把
 * shell 的等价书写折成同一形态——行续接合并、空白折叠、引号
 * 剥离、$IFS/`${IFS}` 折为空格。归一化只为匹配服务：原文本与
 * 归一化文本任一命中即 deny（见 matchDangerousCommand），归一
 * 化产物永不回写给执行面。
 */
export function normalizeCommandText(text: string): string {
  return text
    .replace(/\\\r?\n/g, "") // 行续接：反斜杠+换行在 shell 里直接消失
    .replace(/\$\{IFS\}|\$IFS/g, " ") // IFS 折为空格（等价分隔符）
    .replace(/\\([A-Za-z])/g, "$1") // loop87: r\m 与 rm 是同一命令名
    .replace(/["']/g, "") // 引号剥离："rm" 与 rm 是同一命令名
    .replace(/\s+/g, " ")
    .trim();
}

export function matchDangerousCommand(text: string): string | undefined {
  for (const { code, pattern } of DANGEROUS_PATTERNS) {
    if (pattern.test(text)) return code;
  }
  const normalized = normalizeCommandText(text);
  if (normalized !== text) {
    for (const { code, pattern } of DANGEROUS_PATTERNS) {
      if (pattern.test(normalized)) return code;
    }
  }
  return undefined;
}

/**
 * 从参数中提取可供式样匹配的命令文本（shell 的 command、code 的 code）。
 * loop87: 别名字段（cmd/script）与 argv 数组形态同样是命令面；多个
 * 字段同时在场时全部扫描——只看第一个会让 {command:"ls",code:"rm -rf /"}
 * 从硬规则下溜走。
 */
function commandText(args: unknown): string | undefined {
  if (!args || typeof args !== "object") return undefined;
  const record = args as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ["command", "code", "cmd", "script"] as const) {
    const value = record[key];
    if (typeof value === "string") parts.push(value);
    else if (Array.isArray(value) && value.every((v) => typeof v === "string")) {
      parts.push((value as string[]).join(" "));
    }
  }
  return parts.length ? parts.join("\n") : undefined;
}

const VALID_DECISIONS: ReadonlySet<string> = new Set(["allow", "ask", "deny"]);

export interface ApprovalPolicyOptions {
  /**
   * 按工具名的覆写表（只能在硬规则之内的空间生效：不得把 MCP 降到
   * allow、不得赦免危险式样、不得突破 read-only 档硬拒绝）。
   */
  overrides?: Readonly<Record<string, PolicyDecision>>;
}

export class ApprovalPolicy {
  private overrides: Record<string, PolicyDecision>;

  constructor(options: ApprovalPolicyOptions = {}) {
    // loop87: null-prototype storage + decision validation. A plain
    // object made tool="toString"/"constructor" resolve to inherited
    // functions as a fake override (decision became a function), and
    // a garbage configured decision was returned verbatim. Invalid
    // configured entries are dropped, never honored.
    this.overrides = Object.create(null) as Record<string, PolicyDecision>;
    for (const [tool, decision] of Object.entries(options.overrides ?? {})) {
      if (tool && VALID_DECISIONS.has(decision)) this.overrides[tool] = decision;
    }
  }

  /** 独立变更入口：只动审批覆写，绝不触碰工作区档位（正交存储）。 */
  setOverride(tool: string, decision: PolicyDecision | undefined): void {
    if (typeof tool !== "string" || !tool) throw new TypeError("override tool must be a non-empty string");
    if (decision === undefined) delete this.overrides[tool];
    else if (!VALID_DECISIONS.has(decision)) throw new TypeError(`invalid policy decision: ${String(decision)}`);
    else this.overrides[tool] = decision;
  }

  snapshot(): { overrides: Record<string, PolicyDecision> } {
    return { overrides: { ...this.overrides } };
  }

  evaluate(query: PolicyQuery): PolicyVerdict {
    // —— 硬规则（覆写不可达）——
    // loopcont26: deny 类硬规则必须先于 MCP/插件 ask——此前顺序
    // 使 MCP/插件的危险命令与 read-only 写/执行只落 ask，审批者
    // 一点允许就赦免了本应不可赦的调用（与管线「deny 先于审批」
    // 口径相悖）。危险式样只看 command/code 参数面，与来源/分级
    // 无关：声明 read 的外部工具带 rm -rf / 同样 deny。
    {
      const text = commandText(query?.args);
      const dangerous = text !== undefined ? matchDangerousCommand(text) : undefined;
      if (dangerous !== undefined) {
        return {
          decision: "deny",
          code: dangerous,
          reason: "command matches a dangerous pattern that no approval can authorize",
          by: "hard",
        };
      }
    }
    // loop87: a malformed query fails closed. Garbage riskClass used
    // to fall through the default switch and return undefined;
    // garbage source/tier silently took the default table (read=allow).
    if (
      !query || typeof query !== "object" ||
      typeof query.tool !== "string" || !query.tool ||
      (query.source !== "builtin" && query.source !== "mcp" && query.source !== "plugin") ||
      (query.riskClass !== "read" && query.riskClass !== "write" && query.riskClass !== "exec" && query.riskClass !== "external") ||
      (query.tier !== "read-only" && query.tier !== "workspace-write" && query.tier !== "container")
    ) {
      return {
        decision: "deny",
        code: "invalid-policy-query",
        reason: "policy query is malformed (tool/source/riskClass/tier); denied fail-closed",
        by: "hard",
      };
    }
    if (query.tier === "read-only" && (query.riskClass === "write" || query.riskClass === "exec")) {
      return {
        decision: "deny",
        code: "tier-read-only",
        reason: "workspace tier is read-only: write and execution tools are denied",
        by: "hard",
      };
    }
    if (query.source === "mcp") {
      return {
        decision: "ask",
        code: "mcp-always-ask",
        reason: "external (MCP) tools require approval on every call; no standing grant exists",
        by: "hard",
      };
    }
    if (query.source === "plugin") {
      return {
        decision: "ask",
        code: "plugin-always-ask",
        reason: "plugin tools are third-party code paths and require approval on every call; no standing grant exists",
        by: "hard",
      };
    }
    // —— 配置覆写 ——
    const override = this.overrides[query.tool];
    if (override !== undefined) {
      return {
        decision: override,
        code: `override-${override}`,
        reason: `decision overridden by approval policy configuration for "${query.tool}"`,
        by: "override",
      };
    }
    // —— 默认表 ——
    switch (query.riskClass) {
      case "read":
        return {
          decision: "allow",
          code: "read-allow",
          reason: "read-class tools run without approval inside the workspace guard",
          by: "default",
        };
      case "write":
        return {
          decision: "ask",
          code: "write-ask",
          reason: "write-class tools require approval",
          by: "default",
        };
      case "exec":
        return {
          decision: "ask",
          code: "exec-ask",
          reason: "execution tools require approval",
          by: "default",
        };
      case "external":
        return {
          decision: "ask",
          code: "external-ask",
          reason: "external tools require approval on every call",
          by: "default",
        };
      default:
        return {
          decision: "deny",
          code: "invalid-policy-query",
          reason: "policy query is malformed (tool/source/riskClass/tier); denied fail-closed",
          by: "hard",
        };
    }
  }
}
