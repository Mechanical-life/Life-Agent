// 工具证据标签（loop311，rede P0 工具可信度产品化）：工具中心
// 此前只有可用性徽章（ready/configured/needs_probe…）且成本徽章
// 被优先级吞掉——byok/unknown 只在 ready 且未锁定时才显，free/
// metered 从不显，用户看不出「这工具凭什么可信、会不会花钱」。
// 本叶把既有信号（registry-meta 可用性诚实口径 + tool-probe
// checkedAt/stale + costClass）收成用户可见的两件套，零新探测、
// 零模型、零网络，不改审批/执行语义：
//
// 证据四级（只许降级、不许夸大，注册 ≠ 可用）：
//   3 live       实测可用：availability=ready 且有合法 checkedAt
//                且未 stale（ready 本就是 probe 派生，见
//                deriveToolAvailability；无 checkedAt 的 ready
//                不算实测，降 2；stale 的 ready 降 2 并标 stale）
//   2 checked    已核查：configured（配置在、上游未实测，含
//                probe cap=configured），或上条降级来的 ready
//   1 declared   仅声明：needs_probe / needs_config /
//                not_connected / experimental 有分类行——状态
//                是声明的，未核实可用；experimental 封顶 1，
//                probe 再好不晋升（与 derive 同口径）
//   0 unverified 未核实：unknown / 无分类行 / probe error /
//                垃圾输入——什么都不声称
//
// 成本闸门（每行必显，不再被可用性徽章优先级吞）：
//   free    → allow    免费，不花额度
//   byok    → disclose 走你自己的 API 额度，明示不拦
//   metered → ask      计量收费，花钱前先问（askFirst）
//   unknown → ask      费用未定，不许静默花钱（askFirst）
//   垃圾 costClass 按 unknown 处理（fail-closed 到 ask）。
// 闸门是可见性+判定口径：askFirst 供审批/呈现面消费，本叶不
// 自己拦执行（既有 approval policy 仍是唯一执行闸）。

import type { ToolAvailability, ToolCostClass } from "./tool-meta.js";

export type EvidenceCode311 = "unverified" | "declared" | "checked" | "live";
export type CostGate311 = "allow" | "disclose" | "ask";

export interface EvidenceInput311 {
  /** 有分类行（registry-meta 行或 ToolDef.meta）；缺省按有行处理，
   * 显式 false = 无行，证据封顶 0。 */
  classified?: boolean;
  availability?: ToolAvailability | string;
  costClass?: ToolCostClass | string;
  /** probe 时间：ISO 字符串或 epoch ms；合法才支撑 live。 */
  checkedAt?: string | number | undefined;
  /** 上次检查已过期（tool-probe TTL 外仍保留的旧判定）。 */
  stale?: boolean;
  /** probe 原始态（有则参与判定：error 封顶 0、cap 封顶 2）。 */
  probeState?: string | undefined;
  probeCap?: string | undefined;
}

export interface EvidenceLabel311 {
  level: 0 | 1 | 2 | 3;
  code: EvidenceCode311;
  /** i18n 键（chat 命名空间 ev311*），呈现面取词。 */
  labelKey: string;
  stale: boolean;
  costClass: ToolCostClass;
  costGate: CostGate311;
  /** metered/unknown：花钱前先问用户。 */
  askFirst: boolean;
  costLabelKey: string;
}

const COST_CLASSES: ReadonlySet<string> = new Set([
  "free",
  "metered",
  "byok",
  "unknown",
]);

export function normalizeCostClass311(raw: unknown): ToolCostClass {
  return typeof raw === "string" && COST_CLASSES.has(raw)
    ? (raw as ToolCostClass)
    : "unknown";
}

export function costGate311(costClass: unknown): {
  costClass: ToolCostClass;
  costGate: CostGate311;
  askFirst: boolean;
  costLabelKey: string;
} {
  const cc = normalizeCostClass311(costClass);
  if (cc === "free")
    return { costClass: cc, costGate: "allow", askFirst: false, costLabelKey: "ev311CostFree" };
  if (cc === "byok")
    return { costClass: cc, costGate: "disclose", askFirst: false, costLabelKey: "ev311CostByok" };
  if (cc === "metered")
    return { costClass: cc, costGate: "ask", askFirst: true, costLabelKey: "ev311CostMetered" };
  return { costClass: cc, costGate: "ask", askFirst: true, costLabelKey: "ev311CostUnknown" };
}

function validCheckedAt311(v: string | number | undefined): boolean {
  if (typeof v === "number") return Number.isFinite(v) && v > 0;
  if (typeof v === "string" && v.trim()) {
    const t = Date.parse(v);
    return Number.isFinite(t) && t > 0;
  }
  return false;
}

const LEVEL_CODE: readonly [EvidenceCode311, EvidenceCode311, EvidenceCode311, EvidenceCode311] = [
  "unverified",
  "declared",
  "checked",
  "live",
];
const LEVEL_KEY: readonly [string, string, string, string] = [
  "ev311Unverified",
  "ev311Declared",
  "ev311Checked",
  "ev311Live",
];

/** 单工具证据标签：纯派生，垃圾输入降 0 不抛。 */
export function evidenceLabel311(input: EvidenceInput311 | null | undefined): EvidenceLabel311 {
  const inp: EvidenceInput311 =
    input && typeof input === "object" ? input : {};
  const stale = inp.stale === true;
  const avail = typeof inp.availability === "string" ? inp.availability : "";
  let level: 0 | 1 | 2 | 3;
  if (inp.classified === false || inp.probeState === "error") {
    level = 0;
  } else if (avail === "ready") {
    // ready 无 checkedAt 或已 stale 都不是「实测可用」现行证据。
    level = validCheckedAt311(inp.checkedAt) && !stale ? 3 : 2;
    if (inp.probeCap === "configured" && level > 2) level = 2;
  } else if (avail === "configured") {
    level = 2;
  } else if (
    avail === "needs_probe" ||
    avail === "needs_config" ||
    avail === "not_connected" ||
    avail === "experimental"
  ) {
    level = 1;
  } else {
    level = 0;
  }
  const cost = costGate311(inp.costClass);
  return {
    level,
    code: LEVEL_CODE[level],
    labelKey: LEVEL_KEY[level],
    stale,
    ...cost,
  };
}

export interface EvidenceSummary311 {
  total: number;
  byLevel: Record<EvidenceCode311, number>;
  byGate: Record<CostGate311, number>;
  askFirst: number;
  stale: number;
}

/** 一批工具的证据/闸门汇总：四级与三闸各自求和 = total。 */
export function summarizeEvidence311(
  rows: readonly (EvidenceInput311 | null | undefined)[] | null | undefined,
): EvidenceSummary311 {
  const list = Array.isArray(rows) ? rows : [];
  const byLevel: Record<EvidenceCode311, number> = {
    unverified: 0,
    declared: 0,
    checked: 0,
    live: 0,
  };
  const byGate: Record<CostGate311, number> = { allow: 0, disclose: 0, ask: 0 };
  let askFirst = 0;
  let stale = 0;
  for (const row of list) {
    const label = evidenceLabel311(row);
    byLevel[label.code] += 1;
    byGate[label.costGate] += 1;
    if (label.askFirst) askFirst += 1;
    if (label.stale) stale += 1;
  }
  return { total: list.length, byLevel, byGate, askFirst, stale };
}

/**
 * 模型面注记：证据不足时不许声称工具可用/免费。live+allow 时
 * 返回空串（无注记、零噪音）；其余给一句确定性英文注记，口径
 * 与用户面标签同源，防模型把 declared 说成 ready、把 unknown
 * 成本说成免费。
 */
export function evidenceNote311(
  name: string,
  input: EvidenceInput311 | null | undefined,
): string {
  const label = evidenceLabel311(input);
  if (label.level === 3 && label.costGate === "allow") return "";
  const tool = typeof name === "string" && name.trim() ? name.trim() : "tool";
  const ev =
    label.level === 3
      ? "verified live"
      : label.level === 2
        ? "configuration checked, upstream not live-verified"
        : label.level === 1
          ? "declared only, not verified usable"
          : "unverified";
  const cost =
    label.costGate === "allow"
      ? "free"
      : label.costGate === "disclose"
        ? "spends the user's own API quota"
        : label.costClass === "metered"
          ? "metered cost — ask before spending"
          : "cost undecided — ask before spending, never call it free";
  return `[evidence311] ${tool}: ${ev}${label.stale ? " (stale check)" : ""}; cost: ${cost}. Do not claim more than this.`;
}

/** 人面载荷再消毒（sites 同口径镜像）：只认四级/三闸枚举。 */
export function cleanEvidence311(raw: unknown): EvidenceLabel311 | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const level = r.level;
  if (level !== 0 && level !== 1 && level !== 2 && level !== 3) return null;
  if (r.code !== LEVEL_CODE[level]) return null;
  const cost = costGate311(r.costClass);
  if (r.costGate !== cost.costGate || r.askFirst !== cost.askFirst) return null;
  return {
    level,
    code: LEVEL_CODE[level],
    labelKey: LEVEL_KEY[level],
    stale: r.stale === true,
    ...cost,
  };
}
