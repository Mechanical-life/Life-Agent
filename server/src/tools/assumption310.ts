// 假设回显一键改（loop310，human-fit P2-12）：模糊默认执行时
// 系统明示假设、用户一键改，改后当轮生效。背景（human-fit
// 审计 A2/P2-12）：arg-repair 修复（loop298）与默认表（loop307）
// 已让系统替人补齐，但回显只到模型文本（formatArgRepairs）——
// 人面看不到「我按什么理解的」，改也要自己组织一句纠正话。
// 本叶把假设做成结构化回显件：
// - buildAssumptionEcho310：假设条目（来源 arg-repair/default/
//   interpretation）消毒、去重、封顶后成回显；普通假设
//   act-echo（先做+明示+可改），敏感/阻塞/不可逆/花钱/外发类
//   ask-one（不先做、一次只问一个、给 2-3 个选项，贴人纪律
//   loop302 的确定性形态）。
// - applyAssumptionChange310：一键改的落点——生成纠正句并经
//   既有纠正三落点（correction.ts loop301）判定：默认一次性
//   当轮重做不入库；明示 remember 才落长期偏好；敏感类永不
//   自动落默认（remember 被忽略并明示），与 correction 口径
//   一致，不另造记忆通道。
// - mergeAssumptionsIntoClientDetails310：回显进用户面
//   clientDetails（toolCards.details 下发、sites 渲染假设条），
//   既有 clientDetails 非普通对象时不覆盖、不吞（merged:false
//   如实回，details 侧 argRepairs 留痕仍在）。
// 红线：密钥形值永不回显（整条丢弃计数）；钱/删除/外发/密钥
// 形字段标 sensitive，ask-one 不先执行；值/选项控制符与 bidi
// 剥离、单行封顶，防回显件被当注入面。零模型、零网络。

import {
  detectCorrection301,
  type CorrectionPlan301,
} from "../kernel/loop/correction.js";
import type { ArgRepairNote } from "./arg-repair.js";

export type AssumptionSource310 = "arg-repair" | "default" | "interpretation";

export interface AssumptionInput310 {
  /** 参数路径或假设键，如 args.dueAt / timeZone。 */
  path: string;
  /** 人话标签；缺省由 path 末段派生（常见字段中文名）。 */
  label?: string;
  /** 用户原话/原值（回显「from → value」）；缺省不显 from。 */
  from?: unknown;
  /** 系统采用的假设值。 */
  value: unknown;
  kind?: string;
  source?: AssumptionSource310;
  /** 一键改的可选项（≤3，当前值自动排除）。 */
  options?: unknown[];
  sensitive?: boolean;
  /** 答案阻塞任务：不先做，先问。 */
  blocking?: boolean;
  irreversible?: boolean;
  costly?: boolean;
  external?: boolean;
}

export interface AssumptionItem310 {
  id: string;
  path: string;
  label: string;
  from?: string;
  value: string;
  kind: string;
  source: AssumptionSource310;
  options: string[];
  sensitive: boolean;
}

export interface AssumptionEcho310 {
  v: 1;
  /** act-echo：已按假设做、明示可改；ask-one：先问一个问题。 */
  mode: "act-echo" | "ask-one";
  items: AssumptionItem310[];
  /** ask-one 时唯一要问的条目与选项（含当前假设值，≤3）。 */
  question?: { itemId: string; options: string[]; allowFree: boolean };
  /** 超封顶被截断的条目数（明示，不静默丢）。 */
  truncated?: number;
  /** 密钥形值被整条丢弃的条目数（永不回显）。 */
  dropped?: number;
}

/** 回显条目封顶：假设条是省事面，不是参数倾倒面。 */
export const ASSUMPTION_MAX_ITEMS310 = 6;
export const ASSUMPTION_MAX_OPTIONS310 = 3;
const VALUE_MAX310 = 80;
const CHANGE_MAX310 = 120;

const SECRET_SHAPE310 = /^(sk-|ghp_|github_pat_|AKIA|xox[bap]-|AIza)/;
const SENSITIVE_PATH310 =
  /price|cost|amount|money|fee|balance|charge|pay|transfer|delete|remove|send|publish|key|token|secret|password|credential|recipient|钱|价|费|金额|预算|付款|转账|删除|外发|密钥|密码|令牌/i;
const LABEL_ZH310: Record<string, string> = {
  dueAt: "时间", time: "时间", when: "时间", at: "时间",
  timeZone: "时区", tz: "时区", timezone: "时区",
  repeat: "重复", snoozeMinutes: "稍后提醒（分钟）",
  limit: "数量", count: "数量", lang: "语言", language: "语言",
};

function clean310(raw: string, max: number): string {
  return raw
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function stringify310(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "string") return clean310(v, VALUE_MAX310) || undefined;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    const parts = v.map((x) => stringify310(x)).filter(Boolean);
    return parts.length ? clean310(parts.join(", "), VALUE_MAX310) : undefined;
  }
  return undefined; // 对象不回显（防结构倾倒/内部字段泄漏）
}

function labelOf310(path: string, label?: string): string {
  if (typeof label === "string" && clean310(label, 40)) return clean310(label, 40);
  const seg = path.replace(/^args\./, "").split(/[.[\]]/).filter(Boolean).pop() ?? path;
  return LABEL_ZH310[seg] ?? clean310(seg, 40);
}

/** arg-repair 留痕 → 假设输入（修复即假设：原话 → 理解值）。 */
export function assumptionsFromArgRepairs310(
  repairs: readonly ArgRepairNote[],
): AssumptionInput310[] {
  return repairs.map((r) => ({
    path: r.path,
    from: r.from,
    value: r.to,
    kind: r.kind,
    source: "arg-repair" as const,
  }));
}

/**
 * 组装回显件；无可回显条目回 null（调用方逐字不变）。
 * 同 path 后到覆盖先到（同轮多次修复以最终理解为准）。
 */
export function buildAssumptionEcho310(
  inputs: readonly AssumptionInput310[],
): AssumptionEcho310 | null {
  const byPath = new Map<string, { item: AssumptionItem310; ask: boolean }>();
  let dropped = 0;
  for (const input of inputs) {
    if (!input || typeof input.path !== "string" || !input.path.trim()) continue;
    const path = clean310(input.path, 80);
    const value = stringify310(input.value);
    if (value === undefined) continue;
    if (SECRET_SHAPE310.test(value)) { dropped++; continue; }
    const from = stringify310(input.from);
    if (from !== undefined && SECRET_SHAPE310.test(from)) { dropped++; continue; }
    const sensitive = input.sensitive === true || SENSITIVE_PATH310.test(path);
    const options: string[] = [];
    for (const o of input.options ?? []) {
      const s = stringify310(o);
      if (!s || s === value || options.includes(s) || SECRET_SHAPE310.test(s)) continue;
      options.push(s);
      if (options.length >= ASSUMPTION_MAX_OPTIONS310) break;
    }
    byPath.set(path, {
      item: {
        id: path,
        path,
        label: labelOf310(path, input.label),
        ...(from !== undefined && from !== value ? { from } : {}),
        value,
        kind: clean310(String(input.kind ?? ""), 32) || "assumption",
        source: input.source ?? "interpretation",
        options,
        sensitive,
      },
      ask: sensitive || input.blocking === true || input.irreversible === true ||
        input.costly === true || input.external === true,
    });
  }
  if (!byPath.size) return null;
  const all = [...byPath.values()];
  const kept = all.slice(0, ASSUMPTION_MAX_ITEMS310);
  const truncated = all.length - kept.length;
  const askFirst = kept.find((x) => x.ask);
  const echo: AssumptionEcho310 = {
    v: 1,
    mode: askFirst ? "ask-one" : "act-echo",
    items: kept.map((x) => x.item),
    ...(truncated > 0 ? { truncated } : {}),
    ...(dropped > 0 ? { dropped } : {}),
  };
  if (askFirst) {
    // 一次只问一个：问题只带该条目，选项=当前假设+备选（≤3），
    // 永远允许自由答（选项不是牢笼）。
    echo.question = {
      itemId: askFirst.item.id,
      options: [askFirst.item.value, ...askFirst.item.options]
        .slice(0, ASSUMPTION_MAX_OPTIONS310),
      allowFree: true,
    };
  }
  return echo;
}

export interface AssumptionChangeResult310 {
  status: "applied" | "noop" | "rejected";
  reason?: string;
  /** 纠正句（用户面发送形；经 correction 三落点判定）。 */
  sentence?: string;
  /** 纠正计划：one-off 当轮 / preference 入库（敏感恒不入库）。 */
  correction?: CorrectionPlan301 | null;
  /** remember 被敏感口径忽略时明示（不静默）。 */
  rememberIgnored?: boolean;
  item?: AssumptionItem310;
}

/**
 * 一键改落点：校验新值 → 纠正句 → 既有纠正判定。
 * 当轮生效靠纠正句作为用户回合（落点①重做）；remember 明示
 * 才落长期偏好（落点②③）；敏感类 remember 忽略（钱/删除/
 * 外发/密钥不自动落默认，同 correction.ts 红线）。
 */
export function applyAssumptionChange310(
  echo: AssumptionEcho310,
  change: { id: string; value: unknown; remember?: boolean },
): AssumptionChangeResult310 {
  const item = echo?.items?.find((x) => x.id === change?.id);
  if (!item) return { status: "rejected", reason: "unknown-assumption" };
  const raw = typeof change.value === "string" ? change.value
    : typeof change.value === "number" || typeof change.value === "boolean"
      ? String(change.value) : "";
  const value = clean310(raw, CHANGE_MAX310);
  if (!value) return { status: "rejected", reason: "empty-value", item };
  if (SECRET_SHAPE310.test(value)) {
    return { status: "rejected", reason: "secret-shaped-value", item };
  }
  if (value === item.value) return { status: "noop", reason: "same-value", item };
  const remember = change.remember === true && !item.sensitive;
  const sentence =
    `不对，${item.label} 改成 ${value}，按这个重做` +
    (remember ? "。以后都这样，记住" : "");
  return {
    status: "applied",
    sentence,
    correction: detectCorrection301(sentence),
    ...(change.remember === true && item.sensitive
      ? { rememberIgnored: true } : {}),
    item,
  };
}

/** 模型面注记：明示假设口径（人面条由 clientDetails 渲染）。 */
export function assumptionNote310(echo: AssumptionEcho310): string {
  const parts = echo.items.map((x) =>
    `${x.label}: ${x.from !== undefined ? `${x.from} → ` : ""}${x.value}`);
  if (echo.mode === "ask-one" && echo.question) {
    const q = echo.items.find((x) => x.id === echo.question!.itemId);
    return `\n[assumption310: do not act on "${q?.label ?? echo.question.itemId}" yet — ` +
      `ask exactly one question about it, offering these options: ` +
      `${echo.question.options.join(" / ")} (free answers allowed). ` +
      `Other assumptions already applied: ${parts.join("; ")}.]`;
  }
  return `\n[assumption310: applied assumptions — ${parts.join("; ")}. ` +
    `Name them briefly in your reply; the user can change any of them in one tap ` +
    `on the assumption strip, or correct you in one line.]`;
}

/**
 * 回显进用户面 clientDetails：普通对象合并、缺席新建、其余
 * 形态不覆盖（merged:false，调用方留痕不丢既有载荷）。
 */
export function mergeAssumptionsIntoClientDetails310(
  existing: unknown,
  echo: AssumptionEcho310,
): { details: unknown; merged: boolean } {
  if (existing === undefined) return { details: { assumptions310: echo }, merged: true };
  if (typeof existing === "object" && existing !== null && !Array.isArray(existing)) {
    return {
      details: { ...(existing as Record<string, unknown>), assumptions310: echo },
      merged: true,
    };
  }
  return { details: existing, merged: false };
}
