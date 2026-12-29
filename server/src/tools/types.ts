// tools 层公共类型：工具定义与执行分离（定义在注册表，执行经管线）。
import type { UnifiedContentBlock } from "../access/types.js";
import type { ActorRef } from "../kernel/events.js";
import type { RunImageCred, RunMode } from "../kernel/loop/run-types.js"; /* D22 */

export type { RunImageCred };
import type { RiskClass } from "../sandbox/policy.js";
import type { JsonSchema } from "./validate.js";
import type { ToolMeta } from "./tool-meta.js"; /* D27 */
import { CREDENTIAL_FIELD } from "./credential-field.js"; /* D85 */
import { aliasCanonTrimmed } from "./alias-canon.js"; /* D165 */
import { errorMessage } from "../runtime/value-checks.js"; /* D188 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import { newRegExp } from "../runtime/new-regexp.js"; /* D253 */
import { mathAbs } from "../runtime/math-abs.js"; /* D260 */
import { includesDot } from "../runtime/includes-dot.js"; /* D276 */

export type { ToolMeta };

export type ToolSource = "builtin" | "mcp" | "plugin";

/**
 * 效果描述（T-84 工作批二，规格稿 §1.3）：批准要绑「确切效果」
 * 而不只是参数。由工具的 effectOf 从参数派生；无派生函数的非
 * read 工具由管线缺省为 {kind:"other", target: 工具名,
 * irreversible:false}，不许静默当作无效果。
 */
export interface ApprovalEffect {
  /** 效果类别：external-write / payment / send / delete / publish / exec / sense-view / sense-speak / other。 */
  kind: string;
  /** 作用目标的人话标识（收款方、频道、文件路径等）。 */
  target: string;
  /** 金额类效果的量（可选）。 */
  amount?: { amount: string; currency: string };
  /** 不可逆标记：true 时审批卡须明示「不可撤销」。 */
  irreversible: boolean;
}

export interface ToolDef {
  /** 注册名：内置为裸名（file_read）；MCP 强制命名空间 mcp.<server>.<tool>；
   * 插件强制命名空间 plugin.<pluginId>.<tool>（批 7）。 */
  name: string;
  description: string;
  parameters: JsonSchema;
  source: ToolSource;
  riskClass: RiskClass;
  /** MCP 工具的来源服务器 id（仅 source=mcp）。 */
  serverId?: string;
  /** 插件工具的来源插件 id（仅 source=plugin）。 */
  pluginId?: string;
  /**
   * 是否触发模型（MCP 二期设计 §十一-6 标注）：执行本工具会不会
   * 引发我方模型推理——计费分流（§五「烧没烧到我方模型」逐跳
   * 判定）的声明面。缺省 false（纯工具不烧模型）；会调模型的
   * 工具（插件 AI 能力等）必须显式声明 true，目录面据此标注，
   * 不许靠工具名猜。
   */
  usesModel?: boolean;
  /**
   * 审批类（MCP 二期设计 §十一-6 标注）：none＝本工具不进审批
   * （只读类）；parked＝可能开审批卡、等待形态为 parked。缺省
   * 由 riskClass 派生（read→none、其余→parked，见
   * tool-invocations 的目录组装）——本字段只作声明覆盖，实际
   * 批不批仍由管线 policy/guard 逐次裁决，标注不构成预授权。
   */
  approvalClass?: "none" | "parked";
  /**
   * 效果派生函数（T-84 批二）：审批卡呈现与 consent binding 用；
   * 返回 undefined＝该次调用无可声明效果（管线按缺省口径处理）。
   */
  effectOf?: (args: Record<string, unknown>) => ApprovalEffect | undefined;
  /**
   * 能力位（T-84 批二，规格稿 §2.5；缺省 false＝fail-closed）：
   * 执行时接受并尊重我方 idempotencyKey。MCP 客户端当前无透传
   * 通道，MCP 工具恒缺省 false（待核结论见批二报告）。
   */
  supportsIdempotencyKey?: boolean;
  /**
   * 能力位：能按 idempotencyKey/providerRef 查动作状态，供动作
   * 账本的 unknown 探查。两项皆无的工具发生 unknown 时直接入
   * 人工队列，不许任何形式的自动重试。
   */
  supportsStatusProbe?: boolean;
  /**
   * 出参 schema（T-84 批十六，FM-07）：MCP 原始定义携带的
   * outputSchema 在转换时原样保留在此——出参校验的 schema 来源
   * 之一（管线以 jsonSchemaOutputGuardrail 自动挂上校验）；内部
   * ToolDef 转换不许把它丢掉，更不许无中生有。缺失＝该工具没有
   * 声明式出参 schema，出参面只许注册的确定性校验器。
   */
  outputSchema?: JsonSchema;
  /**
   * 永不晋升声明（T-84 批六，挣得的自治 §6）：本工具的动作类型
   * 命中永不晋升清单的声明类条目——production＝生产状态过渡
   * （N-3）、structural＝schema/批量数据变更（N-4）、credentials
   * ＝凭据与密钥操作（N-6）。声明随工具定义走，信任层在提议/
   * 授予/求值三面校验；未声明不等于安全，其余条目（动钱/不可逆
   * 删除发布/元动作/不可分类）由效果与工具名判定。
   */
  neverPromote?: readonly ("production" | "structural" | "credentials")[];
  /**
   * Async detach declaration (async tool tasks): true = this tool may
   * return a running receipt after the soft deadline and deliver its
   * result late under the same task/tool_use id; false = never detach
   * (interactive/presentation tools). Undefined = policy default
   * (tools/async-tool-tasks.ts resolveAsyncPolicy).
   */
  asyncDetach?: boolean;
  /**
   * Registry metadata (U0/B0): category/tags/formats/cost/declared
   * availability for tool-centre grouping, search and framework
   * knowledge (tools/registry-meta.ts). Builtins normally omit this
   * and are joined from BUILTIN_TOOL_META at catalog-export time;
   * MCP/plugin tools may declare it and are validated at register.
   * Metadata never changes approval/risk semantics.
   */
  meta?: ToolMeta;
}

export interface ToolCallContext {
  sessionId: string;
  actor?: ActorRef;
  /** 本次调用 id（管线生成或由上层传入；审批决定与之绑定，单次有效）。 */
  callId: string;
  /**
   * 本次运行的装配 mode（管线自 assemblyFor 解析后注入，2026-11-23
   * 合并发版批）：无装配/解析不到时缺省。需要「有没有人在场」的
   * 执行器据此分流（如 ask_choice 在 unattended 下不许开中断等人
   * 答）；其余执行器无感知、行为不变。
   */
  mode?: RunMode;
  /**
   * 本次运行的驱动面（发送方自报，2026-11-23 回复呈现批）：如
   * "telegram"（TG 网关驱动）／"web"（网页托管驱动）。纯呈现口径
   * ——供「呈现形态随面而变」的执行器分流（如 shop_products 的
   * presentation 指引：能渲卡的面走卡面口径、其余面走文字摘要
   * 口径）；不参与权限/计费/路由判定。缺省＝未报，按最保守面
   * （不声称任何面专属呈现）处理。自报不可信：某个面只有在它
   * 的驱动确实按协议渲染了结构化载荷后才许报对应值（框架侧以
   * CARD_RENDERING_SURFACES 名单定哪些面值算数，名单外一律按
   * 不渲卡处理）。
   */
  surface?: string;
  /**
   * 本次调用所属 run 的作用域 id（T-139 富卡片批）：由内核循环在
   * 每次 run() 时铸造、经管线原样透传——同一 run 内所有工具调用
   * 同值、不同 run 必不同值。纯作用域口径：供「单 run 封顶」类
   * 执行器记数（如 present_card 单 run ≤3 张），不参与权限/计费/
   * 路由判定。非循环路径（插件/技能直调管线）不带此值＝无 run
   * 作用域，执行器按无封顶作用域处理并在各自文档里如实标注。
   */
  runId?: string;
  /**
   * 同 run 内先于本次调用完成的工具结果里出现过的 http(s) URL
   * 集合（T-139 富卡片批）：由内核循环在每个工具结局后从结果
   * 正文与 clientDetails 中提取累积、调用前以快照注入。供
   * present_card 校验 url 型 image 引用「必须出自同 run 工具
   * 结果」（设计 §六.4）的来源纪律；缺省＝调用路无 run 记录，
   * 校验器只做协议/形状校验（缺口在工具说明里明示）。
   */
  priorToolUrls?: ReadonlySet<string>;
  /**
   * Cancellation signal for detached (async) execution: aborted on
   * tool_task cancel / hard timeout. Executors doing long work should
   * honour it; ignoring it is tolerated (late settle is recorded).
   */
  signal?: AbortSignal;
  /**
   * 本 run 的用户自带生图凭据（2026-12-14）：只供 generate_image/
   * edit_image 消费；其余执行器不得读取、更不得回显/落账。内存
   * 形态随 run 消亡，不进事件/日志/模型面。
   */
  imageCred?: RunImageCred;
}

/** 执行器原始产出（整形前）。details 为结构化附加信息（不直接给模型）。 */
export interface ToolExecutionRaw {
  text: string;
  /**
   * 结构化内容块（T-230 U4）：产图工具的图片块等。text 恒为文本
   * 投影（含 ref 注记行，降级轨靠它），块只作适配器增量信息，
   * 两者同源生成不许漂移。出参护栏扣下/护栏异常时管线与
   * details/clientDetails 成对清空。外部工具（MCP/插件）的图片
   * 块由管线标 untrusted（与 outcome.untrusted 同源）。
   */
  contentBlocks?: UnifiedContentBlock[];
  details?: unknown;
  /**
   * 面向用户面的结构化载荷（2026-11-23 回复呈现批）：经协议事件
   * TOOL_CALL_RESULT.details 与状态投影 toolCards.details 下发给
   * 客户端渲染用（如商品卡数据）。与 details 分开存放、分开下发
   * ——执行器必须保证其中**不含任何写给模型的内部指引**（如
   * presentation 文本）与密钥/账本类内部字段；未提供＝该工具没有
   * 用户面结构化呈现，客户端只显示 clientSummary 人话行。出参被
   * 护栏扣下（output-withheld）时管线连带清空本字段（与 details
   * 的 RB-02 成对净化同纪律）。
   */
  clientDetails?: unknown;
  /**
   * 用户面的一句人话结果摘要（2026-11-23 回复呈现批）：过程面板
   * 的结果行只许显示它（或管线的状态兜底行），不许显示结果原文。
   * 执行器自报最准（如「找到 23 件商品，展示 5 件」）；未提供时
   * 消费端按状态给兜底文案。
   */
  clientSummary?: string;
}

export type ToolExecutor = (
  args: Record<string, unknown>,
  context: ToolCallContext,
) => Promise<ToolExecutionRaw>;

/** 预期内失败（参数语义不合、文件不存在等）：带机器码，管线转 error 终局。 */
export class ToolError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ToolError";
    this.code = code;
  }
}

/* D54: 工具参数纪律四件收口本底座（原 create-document/choice/
   personal/builtins 各一份副本，消费者本已 import 本模块）：
   别名折叠两形＋未知字段明拒＋bad-args 抛出，消费者以原名别名
   import、调用点零改。内部接缝，不进 tools/index 公共面。
   两形差异是语义、不是笔误：Present 形只略 undefined/null
   （"" 算在场、冲突按 JSON.stringify 判、回最后一个等值别名）；
   Folded 形另略 ""、字符串按 trim 后判冲突、回第一个在场值。
   goals/output/tasks 同族变体 D80 已并入下两核。 */
/* D80: alias/unknown 同族变体收口两核（D54 登记未并的
   goals/output/tasks＋builtins present97＋aux98＋personal
   unknown102＋choice unknown91＋create-document unknown90）：
   差异全是语义、opts 钉死不抹平——alias 核 excludeEmpty
   （94/98/folded 略 ""，92/93/97 "" 算在场）＋canon 各面
   原样传入（92 JSON 原样、93 可注入、94/folded trim、
   97 字符串原样、98 NFKC＋数/布拼写）；失败面各留原名
   包装（抛 bad-tasks/invalid-args/bad-args 或回 {error}）。
   unknown 核 countNull（91 略 null、余面 null 算未知）＋
   countUndefined（仅 90 连 undefined 也算）；文案/hints/
   错误码各面原样。rich-card unknownKeys89（纯校验器、
   errors 累积、不 import 本模块）不并。内部接缝，不进
   tools/index 公共面。 */
export function toolAliasChecked(args: Record<string, unknown>, names: string[], what: string,
  opts?: { excludeEmpty?: boolean; canon?: (v: unknown) => unknown }): { value?: unknown; error?: string } {
  const found = names.filter((n) => args[n] !== undefined && args[n] !== null && (!opts?.excludeEmpty || args[n] !== ""))
    .map((n) => [n, args[n]] as const);
  if (found.length > 1) {
    const canon = opts?.canon ?? ((v: unknown) => JSON.stringify(v) ?? "");
    const first = canon(found[0]![1]);
    if (found.some(([, v]) => canon(v) !== first))
      return { error: `conflicting ${what} fields ${found.map(([n]) => n).join("/")} carry different values; send one` };
  }
  return found.length ? { value: found[0]![1] } : {};
}
export function toolUnknownExtra(args: Record<string, unknown>, allowed: readonly string[],
  opts?: { countNull?: boolean; countUndefined?: boolean }): string[] {
  return Object.keys(args).filter((k) => !allowed.includes(k)
    && (opts?.countUndefined || args[k] !== undefined)
    && (opts?.countNull || args[k] !== null));
}
export function toolBadArgs(message: string): never { throw new ToolError("bad-args", message); }
export function toolUnknownFields(args: Record<string, unknown>, allowed: string[]): void {
  const extra = toolUnknownExtra(args, allowed, { countNull: true });
  if (extra.length) toolBadArgs(`unknown field(s) ${extra.join(", ")} — allowed: ${allowed.join(", ")}`);
}
export function toolAliasPresent(b: Record<string, unknown>, names: string[], field: string): unknown {
  let found: unknown; let foundName = "";
  for (const n of names) {
    const v = b[n];
    if (v === undefined || v === null) continue;
    if (foundName && JSON.stringify(v) !== JSON.stringify(found))
      throw new ToolError("bad-args", `${field}: conflicting ${foundName} and ${n} values; give one`);
    found = v; foundName = n;
  }
  return found;
}
export function toolAliasFolded(args: Record<string, unknown>, names: string[], what: string): unknown {
  const r = toolAliasChecked(args, names, what,
    { excludeEmpty: true, canon: aliasCanonTrimmed } /* D165 */);
  if (r.error) toolBadArgs(r.error);
  return r.value;
}


/* D79: bool95/96/98/101 四副本收口本底座（消费者本已 import 本
   模块）：undefined 不给、boolean 直通、1/0、字符串
   true/yes/1/false/no/0（trim+小写），其余 bad-args
   `${what} must be true or false`。两处差异是语义、不是笔误，
   以 opts 钉死：zh=另认 是/否（96/98/101 有、95 无）；
   nfkc=先 NFKC 再 trim（98/101 有、95/96 无，全角 ｔｒｕｅ
   只在 98/101 认）。消费者各留一行原名绑定、调用点零改，
   auxBool98 导出名保留。choice bool91/tasks bool92 等同族
   变体 D81 已并入下核。内部接缝，不进 tools/index 公共面。 */
/* D81: bool 同族残留变体收口一核（D79 未并的 choice bool91＋
   tasks bool92，及 eye boolArg86、cap109 boolOpt、cap115/116
   boolField）：差异是语义、opts 钉死——nullAbsent（91/92）、
   emptyAbsent（仅 92）、numeric（86/115/116 连 1/0 也拒）、
   fold（缺省 trim+小写；91/115/116 精确串；D79 面 nfkc）、
   trueWords/falseWords 各面原词表（109 另认 on/off/真/假）；
   失败面各留原名包装。内联 bool 臂不并。内部接缝。 */
export function toolBoolChecked(v: unknown,
  opts?: { nullAbsent?: boolean; emptyAbsent?: boolean; numeric?: boolean;
    fold?: boolean | "nfkc"; trueWords?: string[]; falseWords?: string[] },
): { value?: boolean; error?: true } {
  if (v === undefined || (opts?.nullAbsent && v === null)
    || (opts?.emptyAbsent && v === "")) return {};
  if (typeof v === "boolean") return { value: v };
  if (opts?.numeric !== false && (v === 1 || v === 0)) return { value: v === 1 };
  if (typeof v === "string") {
    const t = opts?.fold === false ? v
      : (opts?.fold === "nfkc" ? v.normalize("NFKC") : v).trim().toLowerCase();
    if ((opts?.trueWords ?? ["true", "yes", "1"]).includes(t)) return { value: true };
    if ((opts?.falseWords ?? ["false", "no", "0"]).includes(t)) return { value: false };
  }
  return { error: true };
}
export function toolBoolArg(
  v: unknown, what: string, opts?: { zh?: boolean; nfkc?: boolean },
): boolean | undefined {
  const r = toolBoolChecked(v, { fold: opts?.nfkc ? "nfkc" : true,
    ...(opts?.zh ? { trueWords: ["true", "yes", "1", "是"],
      falseWords: ["false", "no", "0", "否"] } : {}) });
  if (r.error) return toolBadArgs(`${what} must be true or false`);
  return r.value;
}
/* D82: capability 数值字段族收口一核（intField 108/112/113/115/
   116/118/119、intOpt109、numField 117/118/120、numValue121）：
   差异是语义、opts 钉死——integer（整数 vs 有限小数）、signed
   （112/113 字符串不认正负号、余面认）、lo/hi（112/113 hi=Infinity
   只卡非负）；缺席/缺省/必填与失败文案（got 回显有无、108
   from_lunar 专用句、115 必填句）各留原名包装，调用点零改。
   内联数值臂（114 decimals/count、122/123 readYear 年后缀、
   111/124 单站等）不并。内部接缝，不进 tools/index 公共面。 */
export function toolNumChecked(v: unknown,
  opts: { integer?: boolean; signed?: boolean; lo: number; hi: number },
): { value: number } | { error: true } {
  const re = opts.integer
    ? (opts.signed === false ? /^\d+$/ : /^[+-]?\d+$/)
    : /^[+-]?\d+(\.\d+)?$/;
  const n = typeof v === "number" ? v
    : typeof v === "string" && re.test(v.trim()) ? Number(v.trim()) : NaN;
  const ok = (opts.integer ? Number.isInteger(n) : Number.isFinite(n))
    && n >= opts.lo && n <= opts.hi;
  return ok ? { value: n } : { error: true };
}
/* D92: capability127/128 num 后缀数值解析双副本收口本底座（两面
   本已 import 本模块，零新边）：field 读值、数直认、串认
   -?digits[.digits] + 可选后缀倍率（键长降序、正则转义、大小写
   回退查表含原型键原样）、有限/区间/整数判定与拒句逐字同原
   （fmt127/128 皆 toolFmtNum、bad 皆 bad-args）。消费者一行
   绑定 const num = toolNumSuffix(field)，调用点零改。内部接
   缝，不进 tools/index 公共面。 */
export function toolNumSuffix(field: (name: string) => unknown):
  (name: string, opts: { min: number; max: number; unit: string;
    integer?: boolean; suffix?: Record<string, number> }) => number | undefined {
  return (name, opts) => {
    const v = field(name);
    if (v === undefined) return undefined;
    let n = NaN;
    if (typeof v === "number") n = v;
    else if (typeof v === "string") {
      const suffix = opts.suffix ?? {};
      const alt = Object.keys(suffix).sort((x, y) => y.length - x.length)
        .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      const m = newRegExp(`^\\s*(-?\\d+(?:\\.\\d+)?)\\s*(${alt})?\\s*$`, "i").exec(v);
      if (m) n = Number(m[1]) * (m[2] ? suffix[m[2].toLowerCase()] ?? suffix[m[2]] ?? 1 : 1);
    }
    if (!Number.isFinite(n) || n < opts.min || n > opts.max
      || (opts.integer && !Number.isInteger(n)))
      toolBadArgs(`${name} must be ${opts.integer ? "a whole number " : ""}between ${toolFmtNum(opts.min)} and ${toolFmtNum(opts.max)} ${opts.unit}, got ${toolShowVal(v)}; nothing was done`);
    return n;
  };
}

/* D93: capability131/132 带单位量解析双副本收口本底座（两面本已 import
   本模块，零新边）：parseQty+qty 逐字同原（后缀查表含原型键、裸注记
   二次查表）；差异 opts 钉死——exponent（132 认指数形、131 不认）、
   ambiguous（131 拒句 unknown/ambiguous、132 仅 unknown）。dims 各面
   自持，消费者一行绑定、调用点零改。内部接缝，不进 index 公共面。 */
export interface ToolQtyDim {
  bareMult: number; bareLabel: string; units: Record<string, number>;
  min: number; max: number; hint: string;
}
export function toolQtyParser(
  field: (name: string) => unknown, dims: Record<string, ToolQtyDim>,
  opts: { exponent: boolean; ambiguous: boolean },
): {
  parseQty: (v: unknown, name: string, dim: string) => { si: number; bare: boolean };
  qty: (name: string, dim: string) => { si: number; note: string } | undefined;
} {
  const parseQty = (v: unknown, name: string, dim: string):
    { si: number; bare: boolean } => {
    const d = dims[dim]!;
    let si = NaN;
    let bare = false;
    if (typeof v === "number") { si = v * d.bareMult; bare = true; }
    else if (typeof v === "string") {
      const m = (opts.exponent
        ? /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*([^\d\s]+)?$/
        : /^(-?\d+(?:\.\d+)?)\s*([^\d\s]+)?$/).exec(v.trim());
      if (m) {
        const suffix = m[2] ?? "";
        if (suffix === "") { si = Number(m[1]) * d.bareMult; bare = true; }
        else {
          const mult = d.units[suffix] ?? d.units[suffix.toLowerCase()];
          if (mult !== undefined) si = Number(m[1]) * mult;
        }
      }
    }
    if (!Number.isFinite(si) || si < d.min || si > d.max)
      toolBadArgs(`${name} must be a positive quantity ${d.hint} (bare number = ${d.bareLabel}, stated; unknown${opts.ambiguous ? "/ambiguous" : ""} suffixes are refused, not guessed), got ${toolShowVal(v)}; nothing was done`);
    return { si, bare };
  };
  const qty = (name: string, dim: string):
    { si: number; note: string } | undefined => {
    const v = field(name);
    if (v === undefined) return undefined;
    const p = parseQty(v, name, dim);
    return {
      si: p.si,
      note: p.bare ? `（${name} 裸数字按 ${dims[dim]!.bareLabel} 计）` : "",
    };
  };
  return { parseQty, qty };
}

/* D83: capability 无关字段守卫族收口一核（onlyFields 114–123
   十闭包＋124 shape/125/126 op stray 臂；126 为 loop126 新增、
   与 125 逐字同形，一并收）：差异是语义、参数钉死——always
   放行集（114 另放 decimals、115 另放 seed、124 的 dims 已
   滤 shape/unit 故空集、余面仅 op）、head（op=…／op=… (zh)／
   shape=… (zh)；114/115 的 opName 可为 undefined、原样拼
   undefined）、pick（op/shape）；stray 顺序=present 原序、
   文案逐字原句。消费者各留一行原名绑定或直调、调用点零改。
   capability56 stray79、browser strayText 异形不并。内部接
   缝，不进 tools/index 公共面。 */
export function toolOnlyFields(present: readonly string[],
  names: readonly string[], head: string, pick: string,
  always: readonly string[] = ["op"]): void {
  const stray = present.filter((n) => !always.includes(n) && !names.includes(n));
  if (stray.length)
    toolBadArgs(`${head} does not use field(s) ${stray.join(", ")} — it uses ${names.join(", ")}; remove the extra field(s) or pick the matching ${pick} (nothing was done)`);
}
/* D84: capability 别名字段解析族收口一核（field 107–127 二十一
   闭包；127 为 loop127 新增、一并收，另其 stray 臂改用 D83
   toolOnlyFields、不留第十四份）：差异是语义、mode 钉死——
   shapes（107/108 全 present JSON 形状集）、strict（109–111
   !== 首值，NaN 别名双给即冲突、对象只认同一引用）、json
   （112–127 逐个 JSON 与首值比，键序敏感、NaN 双给放行）；
   三算法逐字保留（含 shapes 成功后重取首别名、json 每轮重
   序列化首值、BigInt/环 JSON 抛错面），present=别名原序滤
   undefined/null、冲突文案逐字原句。消费者各留一行原名绑定、
   调用点零改。capability55 field(name,fallback) 异形不并。
   内部接缝，不进 tools/index 公共面。 */
export function toolSpecField(args: Record<string, unknown>,
  spec: Record<string, string[]>, name: string, tool: string,
  mode: "shapes" | "strict" | "json"): unknown {
  const present = spec[name]!.filter((n) => args[n] !== undefined && args[n] !== null);
  if (!present.length) return undefined;
  if (mode === "shapes") {
    const shapes = uniqueValues(present.map((n) => JSON.stringify(args[n])));
    if (shapes.length > 1)
      toolBadArgs(`${tool} got different ${name} values via ${present.join(", ")}; send one — nothing was done`);
    return args[present[0]!];
  }
  const first = args[present[0]!];
  if (present.some((n) => mode === "strict"
    ? args[n] !== first
    : JSON.stringify(args[n]) !== JSON.stringify(first)))
    toolBadArgs(`${tool} got different ${name} values via ${present.join(", ")}; send one — nothing was done`);
  return first;
}
/* D85: capability 序言守卫族收口一核（107–128 二十二执行器序言：
   参数对象形、凭据字段环、未知字段明拒；128 为 loop128 新增、
   一并收）+ showVal 124–128 五副本：差异是语义、opts 钉死——
   allowedText（107–110 硬编码 allowed 串、余面 Object.keys(spec)
   现拼）、credentialNote（仅 115 多 never-generates-passwords
   从句）、redactExtra（126–128 未知字段名 safeName 脱敏、
   107–125 原名直显）；凭据正则取 D78 共享叶 CREDENTIAL_FIELD
   （十八面序言为唯一引用、其 import 随之删，112/114/121/125
   嵌套环 D88 收口、import 随之删）。判定顺序、文案、slice(0, 8)、
   undefined 跳过、getter 读数逐字保留，返回原 args 对象
   （null/undefined 时新 {}，同原 (args ?? {})）。showVal 五体
   逐字同，消费者别名 import 原名、调用点零改。safeEcho
   127–130 四副本 D87 收口（见下）。内部接缝，不进
   tools/index 公共面。 */
export function toolShowVal(v: unknown): string {
  return typeof v === "string" ? `a string (${v.length} chars)` : String(JSON.stringify(v)).slice(0, 40);
}
/* D87: capability124–130 fmt 七副本逐字同（10 位有效数字、去尾
   零）+ r1（128–130）/r2（129/130）五站 + safeEcho127–130
   四副本收口本底座（七面本已 import 本模块，无新边无环）：
   safeEcho 差异是语义、extra 钉死——127 多 °ø、130 多 /.、
   128/129 无额外字符，字符集/20 帽/secret|token|password
   拒显/showVal 回退逐字保留，trim 与求值顺序不变。fmt 导出
   名各面一行包装保留（.name/length 不变），r1/r2/safeEcho
   别名 import 或一行绑定，调用点零改。fmt55/108/111 异形
   不并。内部接缝，不进 tools/index 公共面。 */
export function toolFmtNum(n: number): string {
  if (n === 0) return "0";
  const s = n.toPrecision(10);
  if (s.includes("e") || s.includes("E")) {
    const [m, e] = s.split(/[eE]/) as [string, string];
    return `${m.replace(/\.?0+$/, "")}e${Number(e)}`;
  }
  return includesDot(s, ".") ? s.replace(/\.?0+$/, "") : s;
}
export function toolFmtR1(n: number): string {
  return toolFmtNum(Math.round(n * 10) / 10);
}
export function toolFmtR2(n: number): string {
  return toolFmtNum(Math.round(n * 100) / 100);
}
export function toolSafeEcho(v: unknown, extra?: "°ø" | "/."): string {
  return typeof v === "string"
    && newRegExp(`^[\\p{L}\\p{N}_+${extra ?? ""} -]{1,20}$`, "u").test(v.trim())
    && !/secret|token|password/i.test(v) ? `"${v.trim()}"` : toolShowVal(v);
}
/* D97: capability137–140 解析器簇收口本底座（四面本已 import
   本模块，无新边无环）：numOf 四副本仅 fmtNNN（=toolFmtNum）
   与 tiny 尾注异（137 米制/138 克制/139·140 无尾注，尾注是
   语义、参数钉死）；posOf 四副本仅 fmtNNN 异，field/op/def.zh
   闭包改参数传入（op 原样透传、文案逐字）；139/140 timeOf
   仅示例时刻异（参数钉死）、labelOf/currencyOf/money 逐字同
   （money 的 cents139/140 逐字同、内联同式）。136 numOf 帽
   1e12/1e-12 异、134 正则/文案/无帽异、125 currency 正则异，
   均不并。bad 皆 ToolError("bad-args") = toolBadArgs。内部
   接缝，不进 tools/index 公共面。 */
export function toolPlainNum(v: unknown, name: string, tinyNote: string): number {
  let n = NaN;
  if (typeof v === "number") n = v;
  else if (typeof v === "string" && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()))
    n = Number(v.trim());
  if (!Number.isFinite(n))
    toolBadArgs(`${name} must be a plain finite number, got ${toolShowVal(v)}; nothing was done`);
  if (mathAbs(n) > 1e9)
    toolBadArgs(`${name} magnitude must be <= 1e9, got ${toolFmtNum(n)}; nothing was done`);
  if (n !== 0 && mathAbs(n) < 1e-9)
    toolBadArgs(`${name} magnitude is below 1e-9 (too small to state here, not silently 0 — check the unit${tinyNote}); nothing was done`);
  return n;
}
export function toolPosField(field: (name: string) => unknown, op: string | undefined,
  defZh: string, tinyNote: string, name: string, zh: string, max: number): number {
  const v = field(name);
  if (v === undefined) toolBadArgs(`op=${op} (${defZh}) needs ${name} (${zh}); nothing was done`);
  const n = toolPlainNum(v, name, tinyNote);
  if (n <= 0 || n > max)
    toolBadArgs(`${name} (${zh}) must be > 0 and <= ${toolFmtNum(max)}, got ${toolFmtNum(n)}; nothing was done`);
  return n;
}
/* D100: capability141–143 ranged/optRanged/numIn 三副本收口本
   底座（REPORT143 登记 141×142 候选，loop143 新工具 143 带入
   第三份逐字副本；三面本已 import 本模块，零新边无环）：
   ranged 逐字同体（fmtNNN 皆 toolFmtNum、bad 皆 bad-args、
   numOf 皆 toolPlainNum tinyNote=""），142/143 numIn 逐字同体，
   141 optRanged 无 exclusiveMin 参（超集签名、其调用点零改，
   缺省 false 即原语义）；field/op/def.zh 闭包改参数传入（op
   原样透传、缺字段句逐字）。消费者一行绑定、调用点零改。
   内部接缝，不进 tools/index 公共面。 */
export function toolRangedParsers(field: (name: string) => unknown,
  op: string | undefined, defZh: string): {
  ranged: (name: string, zh: string, min: number, max: number,
    exclusiveMin?: boolean) => number;
  optRanged: (name: string, zh: string, min: number, max: number,
    exclusiveMin?: boolean) => number | undefined;
  numIn: (v: unknown, name: string, min: number, max: number,
    exclusiveMin?: boolean) => number;
} {
  const ranged = (name: string, zh: string, min: number, max: number, exclusiveMin = false): number => {
    const v = field(name);
    if (v === undefined) toolBadArgs(`op=${op} (${defZh}) needs ${name} (${zh}); nothing was done`);
    const n = toolPlainNum(v, name, "");
    if ((exclusiveMin ? n <= min : n < min) || n > max)
      toolBadArgs(`${name} (${zh}) must be ${exclusiveMin ? "> " : ">= "}${toolFmtNum(min)} and <= ${toolFmtNum(max)}, got ${toolFmtNum(n)}; nothing was done`);
    return n;
  };
  const optRanged = (name: string, zh: string, min: number, max: number, exclusiveMin = false): number | undefined => {
    if (field(name) === undefined) return undefined;
    return ranged(name, zh, min, max, exclusiveMin);
  };
  const numIn = (v: unknown, name: string, min: number, max: number, exclusiveMin = false): number => {
    const n = toolPlainNum(v, name, "");
    if ((exclusiveMin ? n <= min : n < min) || n > max)
      toolBadArgs(`${name} must be ${exclusiveMin ? "> " : ">= "}${toolFmtNum(min)} and <= ${toolFmtNum(max)}, got ${toolFmtNum(n)}; nothing was done`);
    return n;
  };
  return { ranged, optRanged, numIn };
}
/* D101: capability115/116/118/119 intField 四包装＋115/116
   boolField 双包装收口本底座（REPORT144 登记 115/116 候选，
   展开核：119 与 116 逐字同体、118 缺席回数值缺省、115 多
   required 必填臂；四面本已 import 本模块，零新边）：本体逐
   字同原（bad 皆 bad-args）；第 4 参联合以重载钉死（115 布
   尔/118 数值/116·119 省略，超集签名、调用点零改，115 必填
   句逐字，tool/op 改参数、op 绑定快照后四面皆不再赋）。
   109 intOpt/boolOpt 异句不并。内部接缝，不进 index。 */
export function toolIntBoolFields(field: (name: string) => unknown,
  tool: string, op: string | undefined): {
  intField: {
    (name: string, lo: number, hi: number, required?: boolean): number | undefined;
    (name: string, lo: number, hi: number, dflt: number): number;
  };
  boolField: (name: string) => boolean | undefined;
} {
  const intField = ((name: string, lo: number, hi: number,
    arg?: boolean | number): number | undefined => {
    const v = field(name);
    if (v === undefined) {
      if (typeof arg === "number") return arg;
      if (arg) return toolBadArgs(`${tool} op=${op} needs ${name} (an integer ${lo}-${hi}) — nothing was done`);
      return undefined;
    }
    const r = toolNumChecked(v, { integer: true, lo, hi });
    if ("error" in r)
      return toolBadArgs(`${name} must be an integer ${lo}-${hi}, got ${JSON.stringify(v)?.slice(0, 40)}`);
    return r.value;
  }) as {
    (name: string, lo: number, hi: number, required?: boolean): number | undefined;
    (name: string, lo: number, hi: number, dflt: number): number;
  };
  const boolField = (name: string): boolean | undefined => {
    const v = field(name);
    if (v === undefined) return undefined;
    const r = toolBoolChecked(v, { numeric: false, fold: false,
      trueWords: ["true"], falseWords: ["false"] });
    if (r.error) return toolBadArgs(`${name} must be true or false, got ${JSON.stringify(v)?.slice(0, 40)}`);
    return r.value;
  };
  return { intField, boolField };
}
/* D102: 112/113 intField 非负双副本（逐字同体）＋109 intOpt/
   boolOpt＋129/131 intField between 双副本收口本底座（REPORT145
   登记候选展开：129/131 手写 /^\d+$/ 与 toolNumChecked integer
   signed:false 逐项等价，仅拒句异、unit 钉死；六面本已 import
   本模块，零新边）：三 int 面共一 intOr 核（缺席/拒句参数钉死、
   拒句仅失败求值同原，109 signed 省略即 true），boolOpt 逐字，
   调用点零改。108/130/121 异形不并。内部接缝，不进 index。 */
export function toolOptFields(field: (name: string) => unknown): {
  intField: (name: string) => number | undefined;
  intOpt: (name: string, def: number, lo: number, hi: number) => number;
  boolOpt: (name: string, def: boolean) => boolean;
  intBetween: (name: string, min: number, max: number, unit?: string) => number | undefined;
} {
  const intOr = (name: string, lo: number, hi: number, signed: boolean,
    absent: number | undefined, msg: (v: unknown) => string): number | undefined => {
    const v = field(name);
    if (v === undefined) return absent;
    const r = toolNumChecked(v, { integer: true, signed, lo, hi });
    if ("error" in r) return toolBadArgs(msg(v));
    return r.value;
  };
  const intField = (name: string) => intOr(name, 0, Infinity, false, undefined,
    () => `${name} must be a non-negative integer`);
  const intOpt = (name: string, def: number, lo: number, hi: number): number =>
    intOr(name, lo, hi, true, def, () => `${name} must be an integer ${lo}-${hi}`) as number;
  const boolOpt = (name: string, def: boolean): boolean => {
    const v = field(name);
    if (v === undefined) return def;
    const r = toolBoolChecked(v, { trueWords: ["true", "yes", "on", "1", "是", "真"],
      falseWords: ["false", "no", "off", "0", "否", "假"] });
    if (r.error) return toolBadArgs(`${name} must be a boolean`);
    return r.value!;
  };
  const intBetween = (name: string, min: number, max: number, unit?: string) =>
    intOr(name, min, max, false, undefined, (v) => unit === undefined
      ? `${name} must be an integer between ${min} and ${max}, got ${toolShowVal(v)}; nothing was done`
      : `${name} must be a whole number between ${min} and ${max} ${unit}, got ${toolShowVal(v)}; nothing was done`);
  return { intField, intOpt, boolOpt, intBetween };
}
/* D105: 108 intField 必填专用句 / 117 numField117 / 121
   numValue / 130 numField 小数 between 四包装收口本底座
   （REPORT148 登记梯队，展开核 117 与 121 逐字同句、仅缺席
   臂异，一并收；四面本已 import 本模块，零新边）：requiredInt
   为 toolNumChecked 整数形+专用必填句（op 参数钉死、缺席与
   坏形同句同原）；optNum/numValue 共一臂（句逐字、
   JSON.stringify 仅失败求值，117 导出名 numField117 保留一
   行包装供 118/120、签名不变）；between 转调 D92
   toolNumSuffix 无后缀形——原 trim+^-?digits[.digits]$ 与其
   ^\s*(同形)\s*()?\s*$ 等价（空后缀组恒 ''、倍率 1，
   \s 与 trim 同集），拒句逐字同（fmt130 即 toolFmtNum、
   showVal 即 toolShowVal）。消费者一行绑定、调用点零改。
   内部接缝，不进 tools/index 公共面。 */
export function toolCheckedParsers(field: (name: string) => unknown,
  requiredOp?: string): {
  requiredInt: (name: string, lo: number, hi: number) => number;
  optNum: (name: string, lo: number, hi: number) => number | undefined;
  numValue: (v: unknown, name: string, lo: number, hi: number) => number;
  between: (name: string, min: number, max: number, unit: string) => number | undefined;
} {
  const numValue = (v: unknown, name: string, lo: number, hi: number): number => {
    const r = toolNumChecked(v, { lo, hi });
    if ("error" in r)
      return toolBadArgs(`${name} must be a number ${lo} to ${hi}, got ${JSON.stringify(v)?.slice(0, 40)}`);
    return r.value;
  };
  const suffixNum = toolNumSuffix(field);
  return {
    requiredInt: (name, lo, hi) => {
      const r = toolNumChecked(field(name), { integer: true, lo, hi });
      if ("error" in r)
        return toolBadArgs(`op=${requiredOp} needs ${name} as an integer ${lo}-${hi}`);
      return r.value;
    },
    optNum: (name, lo, hi) => {
      const v = field(name);
      return v === undefined ? undefined : numValue(v, name, lo, hi);
    },
    numValue,
    between: (name, min, max, unit) => suffixNum(name, { min, max, unit }),
  };
}
export function toolClockMinutes(v: unknown, name: string, isEnd: boolean, examples: string): number {
  if (typeof v !== "string" || !/^(\d{1,2}):([0-5]\d)$/.test(v.trim()))
    toolBadArgs(`${name} must be a 24h time like ${examples}, got ${toolShowVal(v)}; nothing was done`);
  const m = /^(\d{1,2}):([0-5]\d)$/.exec((v as string).trim())!;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 24 || (h === 24 && (min !== 0 || !isEnd)))
    toolBadArgs(`${name} hour must be 0-23${isEnd ? ' (or "24:00" for midnight)' : ""}, got ${toolShowVal(v)}; nothing was done`);
  return h * 60 + min;
}
export function toolShortLabel(v: unknown, where: string): string {
  if (typeof v !== "string" || !v.trim() || v.trim().length > 40 || /[\u0000-\u001f\u007f]/.test(v))
    toolBadArgs(`${where} label must be a short text label (1-40 chars), got ${toolShowVal(v)}; nothing was done`);
  const nm = (v as string).trim();
  if (/secret|token|password|sk-|api[_-]?key/i.test(nm))
    toolBadArgs(`${where} label looks like a credential — credentials never go in tool arguments or chat; remove it and retry (nothing was done)`);
  return nm;
}
export function toolCurrencyLabel(field: (name: string) => unknown): string {
  const v = field("currency");
  if (v === undefined) return "";
  const c = toolShortLabel(v, "currency");
  if (c.length > 8) toolBadArgs(`currency must be a short label like CNY/USD/元， got ${toolShowVal(v)}; nothing was done`);
  return c;
}
export function toolMoneyText(n: number, cur: string): string {
  const r = Math.round(n * 100) / 100;
  return `${toolFmtNum(n)}${cur ? ` ${cur}` : ""}${mathAbs(r - n) > 1e-9 ? `（取整到分 ${toolFmtNum(r)}${cur ? ` ${cur}` : ""}）` : ""}`;
}
/* D103: capability144/145/146 allocateCents 三份逐字副本（各 16
   行、字节全等，REPORT146 登记候选）收口本底座（三面本已 import
   本模块，零新边）：最大余数法分配到分，取整后合计与总额取整
   一致、余数并列保持原序；函数体逐字（仅退一层缩进），消费者
   以 allocateCents 别名导入、七处调用点零改。内部接缝，不进
   index。 */
export function toolAllocateCents(total: number, weights: number[]): number[] {
  const totalCents = Math.round(total * 100);
  const wSum = weights.reduce((s, w) => s + w, 0);
  const exactCents = weights.map((w) => totalCents * w / wSum);
  const cents = exactCents.map((c) => Math.floor(c + 1e-9));
  let left = totalCents - cents.reduce((s, c) => s + c, 0);
  const order = exactCents
    .map((c, i) => ({ i, frac: c - Math.floor(c + 1e-9) }))
    .sort((x, y) => y.frac - x.frac || x.i - y.i);
  for (const { i } of order) {
    if (left <= 0) break;
    cents[i]! += 1;
    left -= 1;
  }
  return cents.map((c) => c / 100);
}
/* D104: capability145/146 totalOf 两份副本（各 18 行含注释，
   146 为 exclusiveMin 超集，REPORT147 登记候选）收口本底座
   （两面本已 import 本模块，零新边）：总额字段按基数封顶解析
   ——同 op 另一形态可达更高（finalPrice/totalDiscount/
   finalPayable 覆盖 price×quantity、budgetTotal 覆盖人均×
   人数、tipAmount/totalWithTip 覆盖账单×小费率），故不走
   toolPlainNum（其 1e9 帽正是 loop147 绕开的），平数形状/
   错误句逐字、仅帽改基数；本体为 146 超集逐字（fmt146 即
   toolFmtNum、showVal 即 toolShowVal、bad 即 toolBadArgs，
   exclusiveMin=false 即 145 原检查与原句），field/op/def.zh
   闭包改参数（op 绑定快照、两面绑定后皆不再赋），消费者一
   行绑定、六处调用点零改。内部接缝，不进 index。 */
export function toolTotalField(field: (name: string) => unknown,
  op: string | undefined, defZh: string,
  name: string, zh: string, max: number, exclusiveMin = false): number {
  const v = field(name);
  if (v === undefined) toolBadArgs(`op=${op} (${defZh}) needs ${name} (${zh}); nothing was done`);
  let n = NaN;
  if (typeof v === "number") n = v;
  else if (typeof v === "string" && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) n = Number(v.trim());
  if (!Number.isFinite(n)) toolBadArgs(`${name} must be a plain finite number, got ${toolShowVal(v)}; nothing was done`);
  if (n !== 0 && mathAbs(n) < 1e-9) toolBadArgs(`${name} magnitude is below 1e-9 (too small to state here, not silently 0 — check the unit); nothing was done`);
  if ((exclusiveMin ? n <= 0 : n < 0) || n > max)
    toolBadArgs(`${name} (${zh}) must be ${exclusiveMin ? "> 0" : ">= 0"} and <= ${toolFmtNum(max)}, got ${toolFmtNum(n)}; nothing was done`);
  return n;
}
function toolSafeFieldName(k: string): string {
  return /^[\p{L}\p{N}_-]{1,32}$/u.test(k) && !/secret|token|password|sk-/i.test(k)
    ? k : "(redacted field name)";
}
export function toolSpecGuard(args: unknown, spec: Record<string, string[]>,
  tool: string, opts?: { allowedText?: string; credentialNote?: string;
    redactExtra?: boolean }): Record<string, unknown> {
  const a = (args ?? {}) as Record<string, unknown>;
  if (typeof a !== "object" || Array.isArray(a)) toolBadArgs(`${tool} arguments must be an object`);
  for (const k of Object.keys(a)) {
    if (a[k] === undefined) continue;
    if (CREDENTIAL_FIELD.test(k))
      toolBadArgs(`${tool}: "${k}" looks like a credential — credentials never go in tool arguments or chat${opts?.credentialNote ?? ""}; remove it and retry (nothing was done)`);
  }
  const allowed = objectValues(spec).flat();
  const extra = Object.keys(a).filter((k) => !allowed.includes(k) && a[k] !== undefined);
  if (extra.length)
    toolBadArgs(`${tool} unknown field(s) ${extra.slice(0, 8).map(opts?.redactExtra ? toolSafeFieldName : (k) => k).join(", ")} — allowed: ${opts?.allowedText ?? Object.keys(spec).join(", ")} (plus aliases); nothing was done`);
  return a;
}
/* D88: 嵌套凭据环四站收口本底座（112 filter/121 places/125
   tiers 凭据+未知双检环、114 variables 单键检）：句式各异是
   语义、文案回调逐字保留，不抹平；逐键交错顺序（凭据检先于
   同键未知检、键间原序）不变——114 逐 entry 交错名/值检，
   故只绑单键原语、不预扫全键。四面本已 import 本模块，
   credential-field 直引随之清零（本模块为唯一引用），边
   净减 4、无新边无环。内部接缝，不进 tools/index 公共面。 */
export function toolRefuseCredentialKey(k: string, message: string): void {
  if (CREDENTIAL_FIELD.test(k)) toolBadArgs(message);
}
export function toolNestedKeysGuard(keys: readonly string[], allowed: readonly string[],
  credentialMessage: (k: string) => string, unknownMessage: (k: string) => string): void {
  for (const k of keys) {
    toolRefuseCredentialKey(k, credentialMessage(k));
    if (!allowed.includes(k)) toolBadArgs(unknownMessage(k));
  }
}
/* D55: desktop/eye loop86 四件收口本底座（消费者本已 import 本
   模块）：单行清洗/错误文本/参数对象/未知键明拒。两面差异只有
   默认上限（clean 120/160、err 200/240）——上限在本底座为必填
   参，消费者各留一行原名绑定钉死自家默认值，调用点零改；
   argsObject/rejectUnknown 体逐字同，原名别名 import。内部接缝，
   不进 tools/index 公共面。 */
export function toolCleanLine(value: unknown, max: number): string {
  const text = typeof value === "string" ? value : String(value ?? "");
  const flat = collapseWhitespace(text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/g, " ")) /* D192 */.trim();
  if (flat.length <= max) return flat;
  let cut = flat.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut}…`;
}
/* D111: osint/peer-fetch loop85 cleanLine 双副本收口本底座
   (两面本已 import 本模块, 零新边零新文件; 同 D55 口径):
   单行清洗+默认帽 200, 消费者改名 import 回原名 cleanLine,
   调用点零改。异形不并入 toolCleanLine (D55 desktop/eye):
   那形多剥 C1 控制 \u0080-\u009f 且截断回退孤高代理, 本形
   两者都保留原样 (C1 留存、slice 可劈代理对) —— 口径逐字
   保留不借去重收紧。async cleanLine80 (无省略号硬切)、
   aux/trend/shop 等 slice 形同理不并。内部接缝, 不进
   tools/index 公共面。 */
export function toolCleanLine85(value: unknown, max = 200): string {
  const text = typeof value === "string" ? value : value == null ? "" : String(value);
  const flat = collapseWhitespace(text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")) /* D192 */.trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
export function toolErrText(error: unknown, max: number): string {
  return toolCleanLine(errorMessage(error) /* D188 */, max);
}
export function toolArgsObject(args: unknown, tool: string): Record<string, unknown> {
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    throw new ToolError("invalid-args", `${tool} arguments must be an object`);
  }
  return args as Record<string, unknown>;
}
export function toolRejectUnknown(args: Record<string, unknown>, allowed: string[], tool: string): void {
  const extra = Object.keys(args).filter((k) => !allowed.includes(k));
  if (extra.length > 0) {
    throw new ToolError(
      "invalid-args",
      `${tool} does not accept argument(s): ${extra.slice(0, 8).map((k) => toolCleanLine(k, 40)).join(", ")}`,
    );
  }
}

/* D91: capability124/133 尺寸单位簇双副本收口本底座（两面本已
   import 本模块，零新边）：UNITS 表（mm/cm/m/km/in/ft/yd＋中文
   别名、因子到米）＋后缀串＋unit 解析（field > 首个尺寸后缀 >
   米，注记明示）＋尺寸解析（sides/angle 纯数、其余数/带后缀
   串、>0 且 <=1e12）＋dim 换算/converted 记录/has。差异是语
   义、opts 钉死——angleDegrees（133 angle 拒句多 " of
   degrees"、124 无）、dedupeConverted（133 同名换算只记一
   条、124 每次 dim 都记）、unitEcho（124 showVal、133
   safeEcho 回显 unit 原值）；其余判定序/文案逐字同原，
   unitRaw 由消费者在原点读入后传入、def.fields 逐个
   field(name) 读取序不变。内部接缝，不进 tools/index 公共面。 */
const TOOL_DIM_UNITS: Record<string, { factor: number; label: string }> = {
  mm: { factor: 0.001, label: "mm" }, "毫米": { factor: 0.001, label: "mm" },
  cm: { factor: 0.01, label: "cm" }, "厘米": { factor: 0.01, label: "cm" },
  m: { factor: 1, label: "m" }, "米": { factor: 1, label: "m" },
  km: { factor: 1000, label: "km" }, "千米": { factor: 1000, label: "km" },
  "公里": { factor: 1000, label: "km" },
  in: { factor: 0.0254, label: "in" }, inch: { factor: 0.0254, label: "in" },
  "英寸": { factor: 0.0254, label: "in" },
  ft: { factor: 0.3048, label: "ft" }, foot: { factor: 0.3048, label: "ft" },
  feet: { factor: 0.3048, label: "ft" }, "英尺": { factor: 0.3048, label: "ft" },
  yd: { factor: 0.9144, label: "yd" }, "码": { factor: 0.9144, label: "yd" },
};
const TOOL_DIM_UNIT_SUFFIX = Object.keys(TOOL_DIM_UNITS)
  .sort((x, y) => y.length - x.length)
  .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
const TOOL_DIM_MAX = 1e12;
export interface ToolDimsParsed {
  U: string;
  unitNote: string;
  converted: string[];
  rawDim: Map<string, { value: number; suffix?: string }>;
  dim: (name: string) => number;
  has: (name: string) => boolean;
}
export function toolDimsParse(
  field: (name: string) => unknown,
  fields: readonly string[],
  unitRaw: unknown,
  opts: { angleDegrees: boolean; dedupeConverted: boolean;
    unitEcho: (v: unknown) => string },
): ToolDimsParsed {
  let unit: { factor: number; label: string } | undefined;
  let unitNote = "";
  if (unitRaw !== undefined) {
    const key = typeof unitRaw === "string" ? unitRaw.trim() : "";
    unit = TOOL_DIM_UNITS[key] ?? TOOL_DIM_UNITS[key.toLowerCase()];
    if (!unit)
      toolBadArgs(`unit must be one of mm/cm/m/km/in/ft/yd （毫米/厘米/米/千米/英寸/英尺/码）, got ${opts.unitEcho(unitRaw)}; nothing was done`);
  }
  const rawDim = new Map<string, { value: number; suffix?: string }>();
  for (const name of fields) {
    const v = field(name);
    if (v === undefined) continue;
    if (name === "sides" || name === "angle") {
      const n = typeof v === "number" ? v
        : typeof v === "string" && (name === "angle"
            ? /^\d+(\.\d+)?\s*(°|度)?$/.test(v.trim())
            : /^\d+(\.\d+)?$/.test(v.trim()))
          ? Number(v.trim().replace(/\s*(°|度)$/, "")) : NaN;
      if (!Number.isFinite(n))
        toolBadArgs(`${name} must be a plain number${opts.angleDegrees && name === "angle" ? " of degrees" : ""}, got ${toolShowVal(v)}; nothing was done`);
      rawDim.set(name, { value: n });
      continue;
    }
    let value = NaN;
    let suffix: string | undefined;
    if (typeof v === "number") value = v;
    else if (typeof v === "string") {
      const m = newRegExp(`^\\s*(\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\s*(${TOOL_DIM_UNIT_SUFFIX})?\\s*$`).exec(v);
      if (m) { value = Number(m[1]); suffix = m[2]; }
    }
    if (!Number.isFinite(value))
      toolBadArgs(`${name} must be a positive number (optionally with a unit suffix like "30cm"), got ${toolShowVal(v)}; nothing was done`);
    if (value <= 0 || value > TOOL_DIM_MAX)
      toolBadArgs(`${name} must be > 0 and <= ${TOOL_DIM_MAX}, got ${toolFmtNum(value)}; nothing was done`);
    rawDim.set(name, suffix ? { value, suffix } : { value });
  }
  if (!unit) {
    const firstSuffix = [...rawDim.values()].find((d) => d.suffix)?.suffix;
    if (firstSuffix) {
      unit = TOOL_DIM_UNITS[firstSuffix] ?? TOOL_DIM_UNITS[firstSuffix.toLowerCase()]!;
      unitNote = `（unit 未指定，按尺寸里写的单位 ${unit.label} 计）`;
    } else {
      unit = TOOL_DIM_UNITS["m"]!;
      unitNote = "（unit 未指定，尺寸按米 m 计；要别的单位给 unit=cm 等）";
    }
  }
  const U = unit.label;
  const converted: string[] = [];
  const dim = (name: string): number => {
    const d = rawDim.get(name)!;
    if (!d.suffix) return d.value;
    const from = TOOL_DIM_UNITS[d.suffix] ?? TOOL_DIM_UNITS[d.suffix.toLowerCase()]!;
    if (from.label === U) return d.value;
    const out = (d.value * from.factor) / unit!.factor;
    if (!opts.dedupeConverted || !converted.some((s) => s.startsWith(name + " ")))
      converted.push(`${name} ${toolFmtNum(d.value)}${from.label} = ${toolFmtNum(out)}${U}`);
    return out;
  };
  const has = (name: string) => rawDim.has(name);
  return { U, unitNote, converted, rawDim, dim, has };
}

export type ToolOutcomeStatus = "ok" | "error" | "denied";

export interface ToolOutcome {
  status: ToolOutcomeStatus;
  tool: string;
  callId: string;
  /** 给模型的正文（已整形；denied/error 时为结构化理由句）。 */
  text: string;
  /**
   * 结构化内容块（U4，执行器 contentBlocks 经管线透传）：只在
   * status=ok 且未被出参护栏扣下/护栏异常时出现。isError 不进
   * 本结构——loop 按 status 派生（status 已是真源）。
   */
  contentBlocks?: UnifiedContentBlock[];
  /** denied/error 的机器原因码。 */
  code?: string;
  /** 内容来自外部工具（不可信包裹已加）。 */
  untrusted?: boolean;
  truncated?: boolean;
  filtered?: boolean;
  originalRef?: string;
  /** 旁路引用（W2-15）：feed 全文已入 OutputVault，正文只含预览＋引用块。 */
  bypassRef?: string;
  /**
   * 出参被护栏拒绝（T-84 批十六，K-20 余项 tripwire 态）：status
   * 仍为 ok（动作已执行、账本已 done），text 是占位文案——原文不
   * 在本结果里、不进历史/记忆。本字段记裁决出处（护栏名/档位/
   * 理由），与 tool/output-withheld 事件同据。异常态（护栏抛错）
   * 不走本字段：那是 status=error＋code="output-guardrail-error"。
   */
  outputWithheld?: { guardrail: string; tier: string; reason?: string };
  /**
   * 运行级失败（T-84 批十六，H2-07）：执行载体以退出码非零/超时/
   * 信号/内存超限收尾——轨迹消费者（法官/打转/编辑者）据此字段
   * 判定失败，不许解析输出正文页脚。status 不因此改变（命令非零
   * 退出是模型可自纠的正常回执），失败标记与状态分开记。
   */
  runFailure?: {
    exitCode: number | null;
    signal: string | null;
    timedOut: boolean;
    memoryExceeded: boolean;
  };
  /**
   * 用户面结构化载荷（执行器 clientDetails 经管线原样转交，见
   * ToolExecutionRaw.clientDetails 的纪律）：只在 status=ok 且未被
   * 出参护栏扣下时出现。
   */
  clientDetails?: unknown;
  /** 用户面一句人话结果摘要（见 ToolExecutionRaw.clientSummary）。 */
  clientSummary?: string;
  durationMs: number;
  /**
   * Async detach receipt marker: status is "ok" and code is
   * "tool-running", but the tool has NOT finished — text is the
   * running receipt. Consumers must not treat it as a final result
   * (no plan-cursor advance, no slot/canvas/billing accounting).
   */
  asyncTask?: { taskId: string; state: "running"; phase: string; modelToolCallId?: string };
}
