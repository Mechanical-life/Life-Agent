/**
 * 删减阶梯（loop312，Ponytail 方法 clean-room 借鉴，不抄文案）：
 * 写代码/做事前先逐级删减，停在第一个成立的台阶——要不要做 →
 * 复用已有 → 标准库/平台原生 → 能少写就少写 → 最后才写新代码。
 * 防过度工程，但校验/安全/无障碍/数据安全永不许当「过度工程」
 * 砍掉；故意留的简化必须登记（跳过了什么、何时回访）。
 *
 * 本叶是纯判定层：纪律文本进 agent-loop 双基线（段 0 稳定前缀，
 * 登记表 system-base 两槽自动同步，旧基线逐字为前缀）；判定函数
 * 供计划/审查面与 unit 消费，不自己拦执行——既有审批与安全门
 * 仍是唯一执行闸。垃圾输入不抛错、不静默丢弃用户请求：needed
 * 未知按「需要做」论（fail-safe，不许把没问清说成不用做）。
 */

export type LadderRung312 = "skip" | "reuse" | "native" | "shrink" | "build";

export type LadderGuardrail312 =
  | "validation"
  | "security"
  | "accessibility"
  | "data-safety";

/** 五级阶梯（顺序即判定序，order 小者先成立先停）。 */
export const LADDER312_STEPS: readonly {
  rung: LadderRung312;
  order: number;
  labelKey: string;
}[] = [
  { rung: "skip", order: 0, labelKey: "lad312Skip" },
  { rung: "reuse", order: 1, labelKey: "lad312Reuse" },
  { rung: "native", order: 2, labelKey: "lad312Native" },
  { rung: "shrink", order: 3, labelKey: "lad312Shrink" },
  { rung: "build", order: 4, labelKey: "lad312Build" },
];

/** 永不许删减的护栏（砍它们不是简化，是事故）。 */
export const LADDER312_GUARDRAILS: readonly LadderGuardrail312[] = [
  "validation",
  "security",
  "accessibility",
  "data-safety",
];

/** 阶梯核心（双基线共用；模型面英文，与既有基线同口径，
 * 回复语言仍跟用户走，见 HUMAN_FIT_CORE302）。 */
export const LADDER312_CORE =
  "Before building anything, walk the subtraction ladder in order and stop at the first rung that works: (1) does this need doing at all — if not, skip it and say so; (2) can existing code, a tool, or a skill already do it — reuse before writing; (3) can the standard library or the platform do it natively — prefer that over a new dependency or a hand-rolled copy; (4) can a smaller change, a config value, or a few lines do it — shrink before you build; (5) only then write new code, the least that fully does the job. Prefer deleting over adding, and boring over clever.";

/** 阶梯全形（核心＋护栏与捷径登记句，主基线用）。 */
export const LADDER312_DISCIPLINE =
  LADDER312_CORE +
  " Never subtract validation, security checks, accessibility, or data-safety to save effort — those are not over-engineering. If you deliberately take a shortcut, record it with note_create shortcut={what, why, revisit} (what you skipped, why, and what would make you revisit it) so the user can find it later, and say so in your reply; a shortcut that cuts validation, security, accessibility or data-safety is not a shortcut and must not be taken or recorded as one. An explicit user request for a fuller build, and any safety or correctness requirement, outrank this ladder."; /* loop331 捷径登记真接线 */

export interface LadderInput312 {
  /** 这件事到底要不要做；仅显式 false 才许 skip，未知按需要论。 */
  needed?: boolean | null;
  /** 已有代码/工具/技能能做（true 或其名字）。 */
  existing?: boolean | string | null;
  /** 标准库/平台原生能做（true 或其名字）。 */
  native?: boolean | string | null;
  /** 更小改动/配置/几行能做（true 或做法简述）。 */
  shrinkable?: boolean | string | null;
  /** 本方案打算砍掉的护栏（有则拦截，见 assessLadder312）。 */
  cutsGuardrail?: LadderGuardrail312 | string | readonly string[] | null;
}

export interface LadderVerdict312 {
  rung: LadderRung312;
  order: number;
  labelKey: string;
  /** 方案砍护栏＝true：该简化不许走，须保住护栏重做。 */
  blocked: boolean;
  guardrailsTouched: LadderGuardrail312[];
  /** 命中的复用/原生/缩小对象名（给了名字才有，否则空串）。 */
  via: string;
}

function viaName(v: boolean | string | null | undefined): string {
  return typeof v === "string" ? v.trim().slice(0, 120) : "";
}

function guardrailsOf(
  v: LadderInput312["cutsGuardrail"],
): LadderGuardrail312[] {
  const raw = Array.isArray(v) ? v : v == null ? [] : [v];
  const out: LadderGuardrail312[] = [];
  for (const g of raw) {
    if (
      typeof g === "string" &&
      (LADDER312_GUARDRAILS as readonly string[]).includes(g) &&
      !out.includes(g as LadderGuardrail312)
    ) {
      out.push(g as LadderGuardrail312);
    }
  }
  return out;
}

/**
 * 阶梯判定：逐级停在第一个成立台阶。砍护栏不改变台阶归属，
 * 但 blocked=true 明示该走法不许执行（保住护栏后重判）。
 * 垃圾输入不抛错：needed 非显式 false 一律继续往下判。
 */
export function assessLadder312(
  input: LadderInput312 | null | undefined,
): LadderVerdict312 {
  const inp: LadderInput312 =
    input && typeof input === "object" ? input : {};
  const guardrailsTouched = guardrailsOf(inp.cutsGuardrail);
  const blocked = guardrailsTouched.length > 0;
  const pick = (rung: LadderRung312, via: string): LadderVerdict312 => {
    const step = LADDER312_STEPS.find((s) => s.rung === rung)!;
    return {
      rung,
      order: step.order,
      labelKey: step.labelKey,
      blocked,
      guardrailsTouched,
      via,
    };
  };
  const present = (v: boolean | string | null | undefined): boolean =>
    v === true || (typeof v === "string" && v.trim() !== "");
  if (inp.needed === false) return pick("skip", "");
  if (present(inp.existing)) return pick("reuse", viaName(inp.existing));
  if (present(inp.native)) return pick("native", viaName(inp.native));
  if (present(inp.shrinkable)) return pick("shrink", viaName(inp.shrinkable));
  return pick("build", "");
}

/** 模型面注记：把判定说成人话给模型，防把 skip 说成已做、
 * 把砍护栏说成简化。build 且无护栏问题时仍明示「写最少的」。 */
export function ladderNote312(v: LadderVerdict312): string {
  const via = v.via ? ` (${v.via})` : "";
  const head: Record<LadderRung312, string> = {
    skip: "Ladder: this does not need doing — skip it and say so plainly; do not build it anyway.",
    reuse: `Ladder: reuse what already exists${via} instead of writing new code.`,
    native: `Ladder: use the standard library / platform capability${via} instead of a new dependency or hand-rolled copy.`,
    shrink: `Ladder: a smaller change does it${via} — shrink before building anything bigger.`,
    build:
      "Ladder: nothing above applies — write new code, the least that fully does the job.",
  };
  const guard = v.blocked
    ? ` Blocked simplification: never cut ${v.guardrailsTouched.join(", ")} to save effort — keep the guardrail and re-plan.`
    : "";
  return head[v.rung] + guard;
}

export interface Shortcut312 {
  what: string;
  why: string;
  revisit: string;
}

/**
 * 捷径登记校验：故意简化必须写清跳过了什么、为什么、什么
 * 触发回访；砍护栏的「捷径」一律拒登记（那不是捷径）。
 * 返回消毒后的登记项或拒绝原因码，不抛错。
 */
export function shortcut312(
  input:
    | (Partial<Shortcut312> & { cutsGuardrail?: LadderInput312["cutsGuardrail"] })
    | null
    | undefined,
): { ok: boolean; entry: Shortcut312 | null; reason: string } {
  const inp = input && typeof input === "object" ? input : {};
  if (guardrailsOf(inp.cutsGuardrail).length > 0) {
    return { ok: false, entry: null, reason: "guardrail-cut" };
  }
  const clean = (v: unknown): string =>
    typeof v === "string" ? v.trim().slice(0, 200) : "";
  const entry: Shortcut312 = {
    what: clean(inp.what),
    why: clean(inp.why),
    revisit: clean(inp.revisit),
  };
  if (!entry.what) return { ok: false, entry: null, reason: "missing-what" };
  if (!entry.why) return { ok: false, entry: null, reason: "missing-why" };
  if (!entry.revisit) {
    return { ok: false, entry: null, reason: "missing-revisit" };
  }
  return { ok: true, entry, reason: "" };
}

/** 人面载荷再消毒：rung/order/labelKey 不一致整件拒（防伪造
 * 判定标签），blocked 与 guardrailsTouched 必须自洽。 */
export function cleanLadder312(
  payload: unknown,
): LadderVerdict312 | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const step = LADDER312_STEPS.find((s) => s.rung === p.rung);
  if (!step || p.order !== step.order || p.labelKey !== step.labelKey) {
    return null;
  }
  const guardrailsTouched = guardrailsOf(
    p.guardrailsTouched as LadderInput312["cutsGuardrail"],
  );
  if (p.blocked !== (guardrailsTouched.length > 0)) return null;
  return {
    rung: step.rung,
    order: step.order,
    labelKey: step.labelKey,
    blocked: guardrailsTouched.length > 0,
    guardrailsTouched,
    via: typeof p.via === "string" ? p.via.trim().slice(0, 120) : "",
  };
}

/** 汇总：一批判定各台阶计数 + 被护栏拦截数，求和=total。 */
export function summarizeLadder312(
  rows: readonly (LadderInput312 | null | undefined)[] | null | undefined,
): {
  total: number;
  byRung: Record<LadderRung312, number>;
  blocked: number;
} {
  const byRung: Record<LadderRung312, number> = {
    skip: 0,
    reuse: 0,
    native: 0,
    shrink: 0,
    build: 0,
  };
  let blocked = 0;
  const list = Array.isArray(rows) ? rows : [];
  for (const r of list) {
    const v = assessLadder312(r);
    byRung[v.rung] += 1;
    if (v.blocked) blocked += 1;
  }
  return { total: list.length, byRung, blocked };
}

/* ---------- loop331 捷径登记真接线 ----------
 * 背景：loop312 只在基线纪律里要求「故意简化要说清跳过了
 * 什么、何时回访」，shortcut312 校验函数零调用方——登记
 * 不落任何可查面，用户事后无从找、模型下次无从读，等于
 * 没登记（agent-scan P0-1「捷径登记：故意留的简化记账
 * 可查」未真落地）。本段把登记做成确定性账目件：
 * shortcutLedger331 校验（what/why/revisit 三件齐、砍护栏
 * 明拒、未知字段明拒、超长明拒不静默截断、密钥形整件拒）
 * 并生成固定格式账目（标题/正文/标签），由 note_create
 * shortcut 形落进用户可见笔记面，note_search 以「捷径
 * 登记」/shortcut-ledger 可查回；格式由框架生成、非模型
 * 自由文本，缺回访触发的「登记」进不了账。不新造存储、
 * 不加工具。 */
export const SHORTCUT_LEDGER_TAG331 = "shortcut-ledger";
const SHORTCUT_FIELDS331 = ["what", "why", "revisit", "cutsGuardrail"];
const SHORTCUT_SECRET331 =
  /(sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[A-Z0-9]{12,}|xox[bap]-[A-Za-z0-9-]{8,}|AIza[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{12,})/;

export interface ShortcutLedger331 {
  ok: boolean;
  /** 拒绝原因码（ok 时空串）：not-object/unknown-field:<名>/
   *  guardrail-cut/missing-what|why|revisit/too-long:<名>/
   *  secret-shape。调用方译成人话明拒，不透传码面。 */
  reason: string;
  entry: Shortcut312 | null;
  title: string;
  body: string;
  tags: string;
}

function cleanShortcut331(v: unknown): string {
  return typeof v === "string"
    ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
        .replace(/\s+/g, " ").trim()
    : "";
}

/**
 * 捷径账目构建：三件齐才成账。超长（>200 字）明拒而非
 * shortcut312 的静默截断——账目被截掉回访触发等于假账；
 * 非字符串形（数字/对象）按缺失论，不 String() 冒充。
 */
export function shortcutLedger331(input: unknown): ShortcutLedger331 {
  const bad = (reason: string): ShortcutLedger331 =>
    ({ ok: false, reason, entry: null, title: "", body: "", tags: "" });
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return bad("not-object");
  }
  const inp = input as Record<string, unknown>;
  for (const k of Object.keys(inp)) {
    if (inp[k] !== undefined && !SHORTCUT_FIELDS331.includes(k)) {
      return bad("unknown-field:" + k);
    }
  }
  if (guardrailsOf(inp.cutsGuardrail as LadderInput312["cutsGuardrail"]).length > 0) {
    return bad("guardrail-cut");
  }
  const entry: Shortcut312 = {
    what: cleanShortcut331(inp.what),
    why: cleanShortcut331(inp.why),
    revisit: cleanShortcut331(inp.revisit),
  };
  for (const k of ["what", "why", "revisit"] as const) {
    if (!entry[k]) return bad("missing-" + k);
    if ([...entry[k]].length > 200) return bad("too-long:" + k);
    if (SHORTCUT_SECRET331.test(entry[k])) return bad("secret-shape");
  }
  const titleWhat = [...entry.what].slice(0, 80).join("");
  return {
    ok: true,
    reason: "",
    entry,
    title: `捷径登记：${titleWhat}`,
    body: [
      "捷径登记 / Shortcut ledger",
      `跳过了什么 / Skipped: ${entry.what}`,
      `为什么 / Why: ${entry.why}`,
      `回访触发 / Revisit when: ${entry.revisit}`,
    ].join("\n"),
    tags: `${SHORTCUT_LEDGER_TAG331}, 捷径登记`,
  };
}
