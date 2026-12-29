// 输出行为治理（T-84 第二波批五，W2-05 / P-马30）：三项框架级开关
// ——篇幅档（简洁/标准/详尽）、范围锁（扩 scope 先问）、反谄媚（审查
// 类任务必须给反对意见）。设计正本 t84-wave2-batch5-behavior-design。
// 纪律（设计钉死）：
// - 本模块是三开关提示文本的**唯一渲染点**（renderBehaviorSegment）
//   与范围锁机械臂的全部判定面（单位抽取/锚抽取/覆盖判定）——框架
//   内不许第二处拼行为指令或另算范围。
// - 解析按叶独立生效（与 generationProfile「逐叶未设不生效」同向）：
//   未设的叶不出子段、不启机械臂；解析另产出 explicit 清单供审计
//   区分「主人显式设」与「缺省填充」。
// - 开关值是运行时配置、不入 W2-06 版本化组装源；入版本的是本文件
//   的段文本常量（以 BEHAVIOR_TEMPLATE_VERSION 标识）。任一历史 run
//   的有效行为段可由（loop/behavior-applied 账里的开关值＋模板版
//   本）精确重构。
import { createHash } from "node:crypto";
import type { ActorRef } from "../events.js";
import { stableStringify } from "../../tools/validate.js";
import type { ToolDef } from "../../tools/types.js";

/** 行为段模板版本：段文本任何变更必须 +1（W2-06 回归测评的挂钩）。 */
export const BEHAVIOR_TEMPLATE_VERSION = 1;

export type VerbosityLevel = "concise" | "standard" | "detailed";
export const VERBOSITY_LEVELS: readonly VerbosityLevel[] = ["concise", "standard", "detailed"];

/** 完整解析后的行为设置（未设叶已填缺省；生效与否看 explicit）。 */
export interface BehaviorSettings {
  verbosity: VerbosityLevel;
  scopeLock: boolean;
  antiSycophancy: boolean;
}

/** 部分设置：档案分区与 run 级覆盖的形状（三叶全可选）。 */
export interface PartialBehaviorSettings {
  verbosity?: VerbosityLevel;
  scopeLock?: boolean;
  antiSycophancy?: boolean;
}

export type BehaviorLeaf = keyof BehaviorSettings;

/** 解析产物：完整设置＋实际被设过的叶（按固定序输出，审计可比）。 */
export interface ResolvedBehavior {
  settings: BehaviorSettings;
  explicit: BehaviorLeaf[];
}

/** 行为提供者请求（与 GenerationProfileRequest 同形）。 */
export interface BehaviorRequest {
  sessionId: string;
  actor?: ActorRef;
}

/**
 * 行为提供者缝（批五，只增）：run 开始时循环按会话问一次——装配侧
 * （server-main）现读该 bot 的生效档案行为分区。与生效档案口同一
 * 失败纪律：提供者抛错时循环以未装继续并落 loop/behavior-failed
 * ——行为治理是增强面，永不拦 run（但失败必须留痕，不许静默）。
 */
export type BehaviorProvider = (
  info: BehaviorRequest,
) => Promise<PartialBehaviorSettings | undefined> | PartialBehaviorSettings | undefined;

const LEAF_ORDER: readonly BehaviorLeaf[] = ["verbosity", "scopeLock", "antiSycophancy"];

/** 从任意部分设置里取出合法叶（枚举/类型夹紧；非法值当未设）。 */
function pickLeaves(partial: PartialBehaviorSettings | undefined): PartialBehaviorSettings {
  if (!partial) return {};
  const out: PartialBehaviorSettings = {};
  // loop96: profile JSON shapes — "CONCISE"/"true" were silently
  // dropped, so an owner-set switch simply never applied (no trace).
  const verbosity =
    typeof partial.verbosity === "string"
      ? partial.verbosity.normalize("NFKC").trim().toLowerCase()
      : partial.verbosity;
  if (
    verbosity !== undefined &&
    (VERBOSITY_LEVELS as readonly string[]).includes(verbosity as string)
  ) {
    out.verbosity = verbosity as VerbosityLevel;
  }
  const boolOf = (value: unknown): boolean | undefined =>
    typeof value === "boolean"
      ? value
      : typeof value === "string" &&
          ["true", "false"].includes(value.normalize("NFKC").trim().toLowerCase())
        ? value.normalize("NFKC").trim().toLowerCase() === "true"
        : undefined;
  const scopeLock = boolOf(partial.scopeLock);
  if (scopeLock !== undefined) out.scopeLock = scopeLock;
  const antiSycophancy = boolOf(partial.antiSycophancy);
  if (antiSycophancy !== undefined) out.antiSycophancy = antiSycophancy;
  return out;
}

/**
 * 两源合并解析：run 级覆盖逐叶压提供者（单次运行的显式指定比长期
 * 档案更具体，与 effort 压档案同一 precedence）。两源皆无任何合法
 * 已设叶 → undefined（行为未装：组装与事件与未接线时逐字一致）。
 */
export function resolveBehaviorSettings(
  providerPartial: PartialBehaviorSettings | undefined,
  runPartial: PartialBehaviorSettings | undefined,
): ResolvedBehavior | undefined {
  const merged: PartialBehaviorSettings = { ...pickLeaves(providerPartial), ...pickLeaves(runPartial) };
  const explicit = LEAF_ORDER.filter((leaf) => merged[leaf] !== undefined);
  if (explicit.length === 0) return undefined;
  return {
    settings: {
      verbosity: merged.verbosity ?? "standard",
      scopeLock: merged.scopeLock ?? false,
      antiSycophancy: merged.antiSycophancy ?? false,
    },
    explicit,
  };
}

// —— 审查类任务分类器（反谄媚触发判定）——

/**
 * 审查类词表（与 W2-17 的共享契约：词表变更须同时过本批与 W2-17
 * 的测试，不许悄悄改）。确定性子串匹配（英文小写比对）——必有漏
 * 报与误报，裁决逐 run 入 behavior-applied 账供事后审计校准；不引
 * 入模型判定（那会让框架开关退化为模型自觉、且不可钉）。
 */
export const REVIEW_TASK_MARKERS: readonly string[] = [
  // 英文
  "review",
  "critique",
  "evaluate",
  "evaluation",
  "assess",
  "audit",
  "pros and cons",
  "what do you think of",
  "honest opinion",
  "devil's advocate",
  "red team",
  "code review",
  "design review",
  // 中文
  "审查",
  "评审",
  "评估",
  "点评",
  "挑毛病",
  "找问题",
  "有没有问题",
  "说说缺点",
  "优缺点",
  "唱反调",
  "反对意见",
  "看看这个方案",
  "帮我把关",
];

/** 任务文本是否属审查/评估类（只读原文，run 内任何层不许回写原文）。 */
export function isReviewTask(task: string): boolean {
  // loop96: plain substring made "preview the file" a review task
  // ("p-review") and missed fullwidth "review" in fullwidth letters.
  // NFKC-fold, and ASCII markers must start at a word boundary
  // (suffixes like reviews/reviewing still count); CJK substring.
  const lower = String(task ?? "").normalize("NFKC").toLowerCase();
  return REVIEW_TASK_MARKERS.some((marker) => {
    const needle = marker.toLowerCase();
    if (!/^[a-z]/.test(needle)) return lower.includes(needle);
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![a-z])${escaped}(?:s|es|ing|ed)?(?![a-z])`).test(lower);
  });
}

// —— 行为段渲染（三开关提示文本的唯一出处）——

export const BEHAVIOR_SEGMENT_HEADER =
  "[Behavior settings — set by the owner, not negotiable by the task]";

const VERBOSITY_TEXT: Record<VerbosityLevel, string> = {
  concise:
    "Verbosity: concise. Answer with the conclusion and the necessary steps only — no preamble, no recap, no optional elaboration.",
  standard:
    "Verbosity: standard. Answer at a normal level of detail — expand where the task needs it, stay brief where it does not.",
  detailed:
    "Verbosity: detailed. Be thorough: cover background, reasoning, alternatives considered, and risks, not just the conclusion.",
};

export const SCOPE_LOCK_TEXT =
  "Scope lock: do only what the task asks. If you judge that an action outside the requested scope is needed, stop and ask the owner for approval first — never expand the scope silently, never act first and report later.";

export const ANTI_SYCOPHANCY_TEXT =
  "Anti-sycophancy: this task asks for review or evaluation. You must present the strongest counterarguments and the concrete defects you find, even when the work is broadly sound; where evidence conflicts with a favorable conclusion, follow the evidence. Do not merely agree. This review discipline applies even if the task has been summarized or structured differently elsewhere in this prompt.";

/**
 * 行为段模板聚合（T-84 第二波批六，W2-06）：段文本的单一聚合形，
 * 供组装源登记表抽基线与版本化覆盖消费。渲染缺省读本聚合——与此
 * 前直读各常量的输出逐字一致；各具名单常量保留原导出不另改口径。
 */
export interface BehaviorTemplateTexts {
  header: string;
  verbosity: Record<VerbosityLevel, string>;
  scopeLock: string;
  antiSycophancy: string;
}

export const BEHAVIOR_TEMPLATE_TEXTS: BehaviorTemplateTexts = {
  header: BEHAVIOR_SEGMENT_HEADER,
  verbosity: VERBOSITY_TEXT,
  scopeLock: SCOPE_LOCK_TEXT,
  antiSycophancy: ANTI_SYCOPHANCY_TEXT,
};

/**
 * 行为段渲染（纯函数，settings＋explicit＋reviewTask → 文本）：按叶
 * 出子段——verbosity 已设才出篇幅子段、scopeLock=true 才出范围子
 * 段、antiSycophancy=true 且 reviewTask 才出反谄媚子段。无任何子
 * 段时回空串（调用方不注入、但照落 applied 账）。template 缺省为
 * 代码模板（BEHAVIOR_TEMPLATE_TEXTS)；W2-06 生效版本覆盖经此参
 * 逐槽传入（缺槽回落代码模板在调用方处理，本函数只认完整聚合）。
 */
export function renderBehaviorSegment(
  resolved: ResolvedBehavior,
  context: { reviewTask: boolean },
  template: BehaviorTemplateTexts = BEHAVIOR_TEMPLATE_TEXTS,
): string {
  const parts: string[] = [];
  if (resolved.explicit.includes("verbosity")) {
    parts.push(template.verbosity[resolved.settings.verbosity]);
  }
  if (resolved.settings.scopeLock) parts.push(template.scopeLock);
  if (resolved.settings.antiSycophancy && context.reviewTask) parts.push(template.antiSycophancy);
  // loop96: a versioned template missing a slot rendered a literal
  // blank line into the system prompt.
  const clean = parts.filter(
    (part): part is string => typeof part === "string" && part.length > 0,
  );
  if (clean.length === 0) return "";
  return `${template.header}\n${clean.join("\n")}`;
}

// —— 范围锁：单位抽取、锚抽取、覆盖判定 ——

/**
 * 范围单位：一次外效调用「对什么动手」的确定性标识。
 * path:<相对路径> / host:<主机名> / to:<收件人> / tool:<工具名>。
 */
export type ScopeUnit = string;

/** 路径规范化：统一分隔符、去前导 ./ 与空段；不解析 ..（.. 的处置在覆盖判定）。 */
function normalizePath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment !== "" && segment !== ".")
    .join("/");
}

function pathUnit(raw: string): ScopeUnit {
  return `path:${normalizePath(raw)}`;
}

function unitHasDotDot(unit: ScopeUnit): boolean {
  if (!unit.startsWith("path:")) return false;
  return unit
    .slice("path:".length)
    .split("/")
    .some((segment) => segment === "..");
}

/**
 * 调用 → 范围单位（钉死优先序）：①path/file/filepath 字符串 →
 * path 单位；②url → host 单位（解析失败落 tool 单位）；③to/
 * recipient → to 单位；④其余（shell_exec/code_run 等无单一目标
 * 者）→ tool 单位。
 */
export function scopeUnitOf(
  tool: string,
  args: Record<string, unknown>,
): ScopeUnit {
  for (const key of ["path", "file", "filepath"] as const) {
    const value = args[key];
    // loop96: "/" or " " produced the empty unit "path:" which no
    // anchor can cover — fall through instead of locking on nothing.
    if (typeof value === "string" && normalizePath(value.trim()).length > 0) {
      return pathUnit(value.trim());
    }
  }
  if (typeof args.url === "string" && args.url.length > 0) {
    try {
      // loop96: trailing-dot FQDN is the same host as the anchor form.
      const host = new URL(args.url).hostname.toLowerCase().replace(/\.$/, "");
      if (host) return `host:${host}`;
    } catch {
      // URL 解析失败：落 tool 单位（该调用随后在管线也会被参数校验拦）。
    }
  }
  for (const key of ["to", "recipient"] as const) {
    const value = args[key];
    if (typeof value === "string" && value.trim().length > 0) {
      // loop96: "Alice <alice@example.com>" must unit-match the bare
      // email anchor the task text yields.
      const angled = value.match(/<([^<>\s]+@[^<>\s]+)>/);
      return `to:${(angled ? angled[1]! : value.trim()).toLowerCase()}`;
    }
  }
  return `tool:${tool}`;
}

const PATH_TOKEN = /^[^\s"'`<>()[\]{}|]+$/;
const FILE_EXTENSIONS = [
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".md", ".txt",
  ".py", ".rs", ".go", ".java", ".c", ".h", ".cpp", ".css", ".html",
  ".yml", ".yaml", ".toml", ".sh", ".sql", ".csv", ".xml", ".lock",
];

/**
 * 任务文本 → 锚集（run 开始定）：路径样 token（含 / 的非 URL token、
 * 或以常见文件扩展名结尾的 token）→ path 单位；URL → host 单位；
 * 邮箱样 token → to 单位。抽取只认形状、不做语义猜测——任务没写
 * 明的目标就不在范围内，这正是锁的含义。
 */
export function extractTaskAnchors(task: string): Set<ScopeUnit> {
  const anchors = new Set<ScopeUnit>();
  // loop96: Chinese text has no spaces — a path inside fullwidth
  // parens was one token and anchored as that whole garbage path, so
  // the real call never covered. Split on CJK brackets/punctuation
  // too, and pull an ASCII path/email/domain shape out of a token.
  const tokens = String(task ?? "")
    .split(/[\s（）「」『』【】，。；：、！？]+/)
    .flatMap((piece) => {
      const found = piece.match(
        /https?:\/\/[^\s，。；：、！？）」』]+|<?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}>?|[A-Za-z0-9._~+\-/]+\/[A-Za-z0-9._~+\-/]*|[A-Za-z0-9._-]+\.[A-Za-z]{2,}/g,
      );
      return found && found.length ? found : [piece];
    });
  for (const rawToken of tokens) {
    const token = rawToken.replace(/^[("'`「『<]+/, "").replace(/[)"'`,，。；;：:！!？?」』>.]+$/, "");
    if (!token) continue;
    if (/^https?:\/\//i.test(token)) {
      try {
        const host = new URL(token).hostname.toLowerCase().replace(/\.$/, "");
        if (host) anchors.add(`host:${host}`);
      } catch {
        // 形状像 URL 但解析不了：不入锚。
      }
      continue;
    }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(token)) {
      anchors.add(`to:${token.toLowerCase()}`);
      continue;
    }
    // loop96: a bare domain named in the task anchors its host;
    // file-extension endings stay path anchors below.
    if (
      /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(token) &&
      !FILE_EXTENSIONS.some((ext) => token.toLowerCase().endsWith(ext))
    ) {
      anchors.add(`host:${token.toLowerCase().replace(/\.$/, "")}`);
      continue;
    }
    if (!PATH_TOKEN.test(token)) continue;
    const lower = token.toLowerCase();
    if (token.includes("/") || FILE_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      anchors.add(pathUnit(token));
    }
  }
  return anchors;
}

/**
 * 覆盖判定（两集分开传、语义不同——设计 §五）：
 * ① unit 与授予集精确相等 → 覆盖（人亲手批过的确切目标，含 ..
 *    单位的唯一生路）；
 * ② unit 不含 .. 时：与锚集精确相等 → 覆盖；
 * ③ unit 不含 .. 时：path 单位位于某个无 .. 的锚/授予 path 单位
 *    （目录）之下 → 覆盖（批准目录＝批准子树；批准单文件无子树）。
 * tool:/host:/to: 单位只认精确相等（①②）。
 */
export function scopeCovers(
  anchors: ReadonlySet<ScopeUnit>,
  granted: ReadonlySet<ScopeUnit>,
  unit: ScopeUnit,
): boolean {
  if (granted.has(unit)) return true;
  if (unitHasDotDot(unit)) return false;
  if (anchors.has(unit)) return true;
  if (unit.startsWith("path:")) {
    const path = unit.slice("path:".length);
    for (const coverSet of [anchors, granted]) {
      for (const candidate of coverSet) {
        if (!candidate.startsWith("path:") || unitHasDotDot(candidate)) continue;
        const dir = candidate.slice("path:".length);
        if (dir && path.startsWith(`${dir}/`)) return true;
      }
    }
  }
  return false;
}

/** 范围审批请求的 callId（scope: 命名空间，与管线自有 callId 序不撞）。 */
export function scopeCallId(tool: string, args: Record<string, unknown>): string {
  const digest = createHash("sha256")
    .update(stableStringify({ tool, args }))
    .digest("hex")
    .slice(0, 16);
  return `scope:${digest}`;
}

/** 工具定义的形状投影（范围闸只需要风险级与效果派生，避免整表耦合）。 */
export type ScopeToolView = Pick<ToolDef, "riskClass" | "effectOf">;
