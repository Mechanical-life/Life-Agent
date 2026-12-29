// 破坏性守卫产品化（loop313）：删除/不可逆/毁灭级操作在执行管线
// 真拦截，不再只靠 effectOf 自觉声明。
//
// 现状缺口（loop312 树实查）：shell_exec/code_run/file_delete 等
// 内置工具无 effectOf，管线缺省效果恒为 {kind:"other",
// irreversible:false}——`rm -rf /` 与 `ls` 在审批面同形，信任/
// 名单/治理/记住选择等自动放行只看 neverPromoteReason，而它读
// 的正是这份缺省效果，于是破坏性调用可能被自动放行、卡面也不
// 明示不可逆。本叶补上判定层，管线消费：
// - catastrophic（整盘/系统级毁灭：rm -rf /、mkfs、dd 写裸设备、
//   DROP DATABASE、关机重启……）→ 管线明拒，不开卡、不执行，
//   模型收到明示理由与更安全的替代路径，不许原样重试。
// - destructive（删除/不可逆但范围有界：rm 目标、git reset
//   --hard、DROP TABLE、无 WHERE 的 DELETE、file_delete、
//   action=delete……）→ 强制逐次开卡：策略 allow 改 ask，且
//   hook allow/派活/任务授权/治理 relaxed/信任/名单/run-grant/
//   记住选择全部自动放行关闭；效果升级为 delete+不可逆（有
//   快照可恢复者如实标 recoverable，不夸大不可逆）。
// - none → 行为逐字不变。
//
// 判定口径：显式表 + 命令段首词判定，不按子串乱猜——
// `echo rm -rf /`、`grep -r rm .` 不命中；`sh -c 'rm -rf /'`
// 递归内层命中。垃圾输入不抛错、落 none（不误拦正常调用），
// 但已声明的 delete/irreversible 效果恒至少 destructive
// （声明不许被本叶降级）。本叶零 import（解耦），纯判定。
// 工具计数不变：本叶不是工具，是管线守卫。

export type DestructiveLevel313 = "none" | "destructive" | "catastrophic";

export interface DestructiveVerdict313 {
  level: DestructiveLevel313;
  /** 机器码：none 时为 "none"，其余为具体命中类。 */
  code: string;
  /** 人面标签键（i18n chat dg313*）。 */
  labelKey: string;
  /** 是否不可逆（有快照/软删可恢复者为 false，如实标注）。 */
  irreversible: boolean;
  /** 是否有已知恢复路径（快照/软删）；未知为 null。 */
  recoverable: boolean | null;
  /** 强制逐次开卡（destructive/catastrophic 恒 true）。 */
  forceAsk: boolean;
  /** 永不自动放行（同上）。 */
  neverAuto: boolean;
  /** 命中目标的人话标识（路径/表名/工具名），可空。 */
  target?: string;
}

export interface DestructiveInput313 {
  tool?: unknown;
  args?: unknown;
  /** 工具自声明效果（effectOf 派生）；delete/irreversible 不降级。 */
  effect?: { kind?: unknown; irreversible?: unknown; target?: unknown } | null;
}

const NONE313: DestructiveVerdict313 = {
  level: "none", code: "none", labelKey: "dg313Title",
  irreversible: false, recoverable: null, forceAsk: false, neverAuto: false,
};

function verdict313(
  level: "destructive" | "catastrophic", code: string,
  opts: { irreversible?: boolean; recoverable?: boolean | null; target?: string } = {},
): DestructiveVerdict313 {
  return {
    level, code,
    labelKey: level === "catastrophic" ? "dg313Block" : "dg313Ask",
    irreversible: opts.irreversible ?? true,
    recoverable: opts.recoverable ?? false,
    forceAsk: true, neverAuto: true,
    ...(opts.target ? { target: opts.target.slice(0, 120) } : {}),
  };
}

/** 删除类工具显式表：工具名 → 恢复口径（快照/软删如实标）。 */
export const DESTRUCTIVE_TOOLS313: Readonly<Record<string, { recoverable: boolean | null }>> = {
  file_delete: { recoverable: true }, // 写前快照，file_undo 可恢复
  kb_delete: { recoverable: null },
  plugin_uninstall: { recoverable: null },
  memory_fact_retract: { recoverable: null },
};

/** action 参数的破坏性取值（精确匹配，不猜子串）。 */
const DESTRUCTIVE_ACTIONS313 = new Set(["delete", "purge", "wipe", "drop", "destroy", "erase"]);

/** rm 的灾难目标：根/家目录/系统目录/父级全量。 */
function rmTargetLevel313(target: string): "catastrophic" | "destructive" {
  const t = target.replace(/^["']|["']$/g, "");
  if (["/", "/*", "~", "~/", "~/*", "$HOME", "${HOME}", "$HOME/", "${HOME}/",
    "..", "../*", ".", "./*", "*"].includes(t)) return "catastrophic";
  if (/^\/(etc|usr|var|root|home|boot|sys|proc|dev|bin|sbin|lib|opt)(\/|$)/.test(t)
    && !/^\/home\/[^/]+\/.+/.test(t)) return "catastrophic";
  if (/^[a-zA-Z]:[\\/]?$/.test(t) || /^[a-zA-Z]:[\\/]\*$/.test(t)) return "catastrophic";
  return "destructive";
}

/** 单个命令段判定（段首词为准，引用里的词不算命令）。 */
function classifySegment313(segment: string, depth: number): DestructiveVerdict313 {
  let s = segment.trim();
  if (!s) return NONE313;
  // 去掉 sudo/env 赋值/time 等前缀包装，露出真命令词。
  s = s.replace(/^(sudo|doas|command|builtin|time|nice|nohup)\s+/, "");
  s = s.replace(/^([A-Za-z_][A-Za-z0-9_]*=\S+\s+)+/, "");
  const words = s.split(/\s+/).filter(Boolean);
  const cmd = (words[0] ?? "").replace(/^.*\//, "").toLowerCase();
  const rest = words.slice(1);
  const joined = rest.join(" ");

  // sh -c '...' / bash -c "..." 递归内层（引号内是真命令）。
  if (["sh", "bash", "zsh", "dash"].includes(cmd) && depth < 3) {
    const ci = rest.findIndex((w) => w === "-c");
    if (ci >= 0 && rest[ci + 1]) {
      const inner = rest.slice(ci + 1).join(" ").replace(/^["']|["']$/g, "");
      return classifyCommand313(inner, depth + 1);
    }
    return NONE313;
  }
  if (cmd === "xargs") {
    const inner = rest.filter((w) => !w.startsWith("-")).join(" ");
    return inner ? classifySegment313(inner, depth + 1) : NONE313;
  }

  // 灾难级：格式化/裸设备/关机/ fork 炸弹（段形判定）。
  if (/^mkfs(\.|$)/.test(cmd) || cmd === "mke2fs" || cmd === "wipefs")
    return verdict313("catastrophic", "format-device", { target: joined });
  if (cmd === "dd" && /\bof=\/dev\//.test(joined))
    return verdict313("catastrophic", "dd-raw-device", { target: joined });
  if (["shutdown", "reboot", "poweroff", "halt", "init"].includes(cmd)
    && (cmd !== "init" || /\b[06]\b/.test(joined)))
    return verdict313("catastrophic", "power-state", { target: cmd });
  if (cmd === "format" && /^[a-zA-Z]:/.test(rest[0] ?? ""))
    return verdict313("catastrophic", "format-device", { target: rest[0] ?? cmd });

  if (cmd === "rm" || cmd === "rmdir" || cmd === "unlink" || cmd === "shred") {
    const targets = rest.filter((w) => !w.startsWith("-"));
    const worst = targets.some((t) => rmTargetLevel313(t) === "catastrophic")
      ? "catastrophic" : "destructive";
    return verdict313(worst, worst === "catastrophic" ? "rm-system-target" : "rm-target",
      { target: targets.join(" ") || cmd });
  }
  if (cmd === "find" && /(^|\s)-delete(\s|$)/.test(joined)) {
    const root = rest.find((w) => !w.startsWith("-")) ?? ".";
    const level = rmTargetLevel313(root);
    return verdict313(level, "find-delete", { target: root });
  }
  if ((cmd === "chmod" || cmd === "chown") && /(^|\s)-[a-zA-Z]*R/.test(joined)) {
    const targets = rest.filter((w) => !w.startsWith("-")).slice(1);
    if (targets.some((t) => rmTargetLevel313(t) === "catastrophic"))
      return verdict313("catastrophic", "recursive-perm-system", { target: targets.join(" ") });
    return verdict313("destructive", "recursive-perm", { target: targets.join(" ") });
  }
  if (cmd === "git") {
    const sub = (rest.find((w) => !w.startsWith("-")) ?? "").toLowerCase();
    if (sub === "reset" && /(^|\s)--hard(\s|$)/.test(joined))
      return verdict313("destructive", "git-reset-hard");
    if (sub === "clean" && /(^|\s)-[a-zA-Z]*f/.test(joined))
      return verdict313("destructive", "git-clean-force");
    if (sub === "push" && /(^|\s)(--force|-f)(\s|$)/.test(joined)
      && !/--force-with-lease/.test(joined))
      return verdict313("destructive", "git-push-force");
    if (sub === "branch" && /(^|\s)-D(\s|$)/.test(joined))
      return verdict313("destructive", "git-branch-force-delete");
    if (sub === "checkout" && /(^|\s)(--|\.)(\s|$)/.test(joined) && /\s\.\s*$/.test(" " + joined))
      return verdict313("destructive", "git-checkout-discard");
    return NONE313;
  }
  if (cmd === "docker" || cmd === "podman") {
    if (/\b(system|volume|image|container|network)\s+prune\b/.test(joined)
      || /\bvolume\s+rm\b/.test(joined) || /\brm\s+.*(-f|--force)/.test(joined))
      return verdict313("destructive", "container-prune", { target: joined });
    return NONE313;
  }
  if (cmd === "kubectl" && /^delete\b/.test(joined))
    return verdict313("destructive", "kubectl-delete", { target: joined });
  if (cmd === "kill" && /(^|\s)-9\s+-1(\s|$)/.test(" " + joined))
    return verdict313("catastrophic", "kill-all", { target: joined });
  if (cmd === "killall" || cmd === "pkill")
    return verdict313("destructive", "kill-processes", { target: joined });
  if ((cmd === "del" || cmd === "erase" || cmd === "rd" || cmd === "rmdir")
    && /\/(s|q)/i.test(joined)) {
    const targets = rest.filter((w) => !w.startsWith("/"));
    const worst = targets.some((t) => rmTargetLevel313(t) === "catastrophic")
      ? "catastrophic" : "destructive";
    return verdict313(worst, "windows-recursive-delete", { target: targets.join(" ") });
  }
  if (cmd === "remove-item" && /-recurse/i.test(joined) && /-force/i.test(joined))
    return verdict313("destructive", "powershell-recursive-delete", { target: joined });

  // SQL 毁灭句（段内出现即算：psql -c "DROP ..." 等形）。
  const sql = s.toUpperCase();
  if (/\bDROP\s+DATABASE\b/.test(sql))
    return verdict313("catastrophic", "sql-drop-database");
  if (/\bDROP\s+TABLE\b/.test(sql))
    return verdict313("destructive", "sql-drop-table");
  if (/\bTRUNCATE\s+(TABLE\s+)?\w/.test(sql))
    return verdict313("destructive", "sql-truncate");
  if (/\bDELETE\s+FROM\s+\w/.test(sql) && !/\bWHERE\b/.test(sql))
    return verdict313("destructive", "sql-delete-no-where");

  return NONE313;
}

/** 整条命令判定：按 ; && || | 换行分段，取最重一级。 */
export function classifyCommand313(command: unknown, depth = 0): DestructiveVerdict313 {
  if (typeof command !== "string" || !command.trim()) return NONE313;
  if (depth > 3) return NONE313;
  // fork 炸弹经典形（分段会拆散，先整串判）。
  if (/:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/.test(command))
    return verdict313("catastrophic", "fork-bomb");
  if (/>\s*\/dev\/(sd|nvme|hd|vd)[a-z0-9]*/.test(command))
    return verdict313("catastrophic", "redirect-raw-device");
  let worst = NONE313;
  for (const segment of command.split(/;|&&|\|\||\||\n/)) {
    const v = classifySegment313(segment, depth);
    if (v.level === "catastrophic") return v;
    if (v.level === "destructive") worst = v;
  }
  return worst;
}

/**
 * 一次工具调用的破坏性判定（管线真拦截的唯一判定源）。
 * 顺序：命令形（shell/code 的 command/code 字段）→ 删除类
 * 工具表 → action 破坏性取值 → 已声明 delete/irreversible
 * 效果不降级。垃圾输入落 none，不抛错。
 */
export function classifyDestructive313(input: unknown): DestructiveVerdict313 {
  if (!input || typeof input !== "object") return NONE313;
  const { tool, args, effect } = input as DestructiveInput313;
  const toolName = typeof tool === "string" ? tool : "";
  const a = args && typeof args === "object" ? (args as Record<string, unknown>) : {};

  for (const field of ["command", "code", "script", "cmd"]) {
    const v = classifyCommand313(a[field]);
    if (v.level !== "none") return v;
  }
  const table = DESTRUCTIVE_TOOLS313[toolName];
  if (table) {
    const target = typeof a.path === "string" ? a.path
      : typeof a.id === "string" ? a.id : toolName;
    return verdict313("destructive", "delete-tool", {
      irreversible: table.recoverable !== true,
      recoverable: table.recoverable, target,
    });
  }
  const action = typeof a.action === "string" ? a.action.trim().toLowerCase() : "";
  if (DESTRUCTIVE_ACTIONS313.has(action)) {
    return verdict313("destructive", "delete-action", {
      irreversible: true, recoverable: null, target: toolName || action,
    });
  }
  if (effect && typeof effect === "object") {
    const kind = typeof effect.kind === "string" ? effect.kind : "";
    if (kind === "delete" || effect.irreversible === true) {
      return verdict313("destructive", "declared-effect", {
        irreversible: effect.irreversible === true,
        recoverable: effect.irreversible === true ? false : null,
        target: typeof effect.target === "string" ? effect.target : toolName,
      });
    }
  }
  return NONE313;
}

/** 模型面注记：明示拦了什么、为什么、不许原样重试。 */
export function destructiveNote313(v: DestructiveVerdict313): string {
  if (v.level === "catastrophic") {
    return `Blocked by the destructive-action guard (${v.code}): this would destroy system-level or whole-disk state and was not run. Do not retry the same call. Narrow the target to the specific files or records the user named, prefer a recoverable path (trash, snapshot, backup first), and say plainly what you changed and why.`;
  }
  if (v.level === "destructive") {
    return `Destructive action (${v.code}): this deletes or irreversibly changes state, so it always asks the user first and is never auto-approved${v.recoverable === true ? "; a snapshot makes it recoverable, say so" : ""}. Name the exact target before acting; never widen the scope beyond what the user named.`;
  }
  return "";
}

/** 守卫纪律（主基线尾追加；模型面英文与既有基线同口径）。 */
export const DESTRUCTIVE313_DISCIPLINE =
  "Destructive actions are guarded: deleting, wiping, force-pushing, dropping data, or anything irreversible always asks the user first and is never auto-approved, and system-level destruction (whole-disk or root/home wipes, formatting, raw-device writes, shutdown) is blocked outright. Before any destructive step, name the exact target, prefer the recoverable path (trash, snapshot, or backup first), and never widen the scope beyond what the user named; if a call is blocked as destructive, do not retry it unchanged — narrow it and say what changed.";

/** 人面载荷再消毒：level/code/labelKey/forceAsk 自洽才收，防伪造。 */
export function cleanDestructive313(raw: unknown): DestructiveVerdict313 | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const level = v.level;
  if (level !== "none" && level !== "destructive" && level !== "catastrophic") return null;
  if (typeof v.code !== "string" || !v.code) return null;
  const expectLabel = level === "catastrophic" ? "dg313Block"
    : level === "destructive" ? "dg313Ask" : "dg313Title";
  if (v.labelKey !== expectLabel) return null;
  if (level === "none") {
    if (v.code !== "none" || v.forceAsk !== false || v.neverAuto !== false) return null;
    return { ...NONE313 };
  }
  if (v.forceAsk !== true || v.neverAuto !== true) return null;
  if (typeof v.irreversible !== "boolean") return null;
  if (v.recoverable !== true && v.recoverable !== false && v.recoverable !== null) return null;
  return {
    level, code: v.code, labelKey: expectLabel,
    irreversible: v.irreversible, recoverable: v.recoverable,
    forceAsk: true, neverAuto: true,
    ...(typeof v.target === "string" && v.target ? { target: v.target.slice(0, 120) } : {}),
  };
}

/** 汇总：各等级计数求和 = total（审查面用）。 */
export function summarizeDestructive313(inputs: unknown): {
  total: number; none: number; destructive: number; catastrophic: number;
} {
  const out = { total: 0, none: 0, destructive: 0, catastrophic: 0 };
  if (!Array.isArray(inputs)) return out;
  for (const input of inputs) {
    out.total++;
    out[classifyDestructive313(input).level]++;
  }
  return out;
}
