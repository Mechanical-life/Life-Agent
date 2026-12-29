// loop149 capability batch: telecom_calc — deterministic mobile
// plan / phone-bill arithmetic （话费 流量套餐 月租费 包含流量
// 超出每GB 包含通话分钟 通话超出 套餐对比 加油包划算
// 预算能用多少 账单反推 多月账单） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no
// file).
// Gap evidence: the 179-tool catalog prices parking, taxi rides,
// shipping, rent, deals and dining bills, but nothing knows a
// mobile plan: grep 话费/流量包/套餐流量 in every tool source is
// zero hits. "月租 99 含 30GB、超出每 GB 5 块，这月用了 42GB
// 话费多少" / "A 套餐 99 含 30GB 超出 5/GB、B 套餐 129 含
// 60GB 超出 3/GB，用到多少 GB B 反而便宜" / "15 块 10GB 的
// 加油包、超出价 5/GB，预计超 2GB 买不买" / "预算 120 按这个
// 套餐最多能用多少流量" / "账单 159、按这个套餐实际用了多少
// GB" fall back to the model doing included-allowance, overage
// and discount arithmetic in its head, where one slip is money
// argued over with the carrier.
// Rules (stated in results): NO carrier plan is built in — no
// customary monthly fee, included data/minutes, overage rate,
// rollover rule or throttling rule is ever defaulted or looked
// up. monthlyFee （月租费） is always required (0 allowed,
// stated). Usage needs its allowance with it: usedDataGB needs
// includedDataGB (0 allowed) and, once usage passes the
// allowance, overagePerGB — whether overage is charged, throttled
// or cut off is the carrier's rule and is not guessed; an
// allowance or overage rate without the usage refuses the same
// way. Minutes pair the same. Absent extraFee/discountAmount/
// roundTo means none, stated. Order of operations is fixed and
// stated: monthly fee + data overage + minute overage + extraFee
// - discountAmount, floored at 0 (a discount larger than the
// bill only zeroes this bill here; whether the rest rolls over
// is not built in and not counted), then optional rounding to
// roundTo. Compare scans used data in 0.1 GB steps to 500 GB
// with minutes held fixed as given (stated); beyond the scan
// nothing is claimed, and both plans need an overage rate or the
// scan would price data nobody quoted. Budget inverts the
// monotone bill to 0.01 GB and verifies the next 0.01 GB
// exceeds. An implied effective per-GB rate from a paid total
// cannot separate monthly fee, minute overage or discount and
// the result says so; inverting a paid amount through a plan
// gives an exact usage only above the included-allowance
// plateau, otherwise the interval it must lie in, and refuses
// with roundTo. Add-on packs: expiry/rollover of the pack is
// not built in, only this period's maths; a pack whose fee
// exceeds its data at the overage rate can never pay and that
// is said. Multi-month rows reset the allowance every month
// (stated — unused-data rollover is not built in). Unknown /
// credential-shaped / unrelated fields refuse by name (credential
// check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no advice on which carrier or
// plan to sign, no bill lookup.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolShortLabel, toolCurrencyLabel, toolMoneyText, toolAllocateCents as allocateCents, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt149(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

const PLAN149 = ["monthlyFee", "includedDataGB", "overagePerGB",
  "includedMinutes", "overagePerMinute", "extraFee", "discountAmount", "roundTo"];
const USAGE149 = ["usedDataGB", "usedMinutes"];
const optionFields149 = (s: string): string[] =>
  [`option${s}Name`, ...PLAN149.map((n) => `${n}${s}`)];
interface OpDef149 { zh: string; fields: string[] }
const OPS149: Record<string, OpDef149> = {
  bill: { zh: "月费账单", fields: [...USAGE149, ...PLAN149, "people", "currency"] },
  compare: { zh: "套餐对比", fields: [...USAGE149, ...optionFields149("A"), ...optionFields149("B"), "currency"] },
  addon: { zh: "加油包划算", fields: ["addonFee", "addonDataGB", "overagePerGB", "expectedOverGB", "currency"] },
  budget: { zh: "预算能用多少", fields: ["budget", "usedMinutes", ...PLAN149, "currency"] },
  implied: { zh: "账单反推", fields: ["paidAmount", ...USAGE149, ...PLAN149, "currency"] },
  months: { zh: "多月账单", fields: ["months", ...PLAN149, "currency"] },
};
const OP_ALIAS149: Record<string, string> = {
  bill: "bill", phone_bill: "bill", "月费账单": "bill", "话费计算": "bill", "套餐月费": "bill", "话费多少": "bill",
  compare: "compare", "套餐对比": "compare", "哪个套餐便宜": "compare", "话费对比": "compare",
  addon: "addon", "加油包划算": "addon", "流量包划算": "addon", "加油包": "addon",
  budget: "budget", "预算能用多少": "budget", "预算反推流量": "budget", "能用多少流量": "budget",
  implied: "implied", reverse: "implied", "账单反推": "implied", "反推流量": "implied", "折合每GB": "implied",
  months: "months", "多月账单": "months", "每月话费": "months", "几个月话费": "months",
};

const SPEC149: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  usedDataGB: ["usedDataGB", "已用流量GB", "本月流量GB", "用了多少GB"],
  usedMinutes: ["usedMinutes", "已用通话分钟", "通话分钟"],
  monthlyFee: ["monthlyFee", "月租费", "套餐月费"],
  includedDataGB: ["includedDataGB", "包含流量GB", "套餐流量GB"],
  overagePerGB: ["overagePerGB", "超出每GB", "流量超出单价"],
  includedMinutes: ["includedMinutes", "包含通话分钟", "套餐通话分钟"],
  overagePerMinute: ["overagePerMinute", "通话超出每分钟"],
  extraFee: ["extraFee", "附加费", "增值业务费"],
  discountAmount: ["discountAmount", "优惠金额", "减免金额"],
  roundTo: ["roundTo", "取整到"],
  people: ["people", "分摊人数", "家庭成员数"],
  addonFee: ["addonFee", "加油包价格", "流量包价格"],
  addonDataGB: ["addonDataGB", "加油包流量GB", "流量包流量GB"],
  expectedOverGB: ["expectedOverGB", "预计超出流量GB", "预计超多少GB"],
  budget: ["budget", "话费预算", "预算"],
  paidAmount: ["paidAmount", "实付话费", "账单金额"],
  months: ["months", "每月用量", "多月记录"],
  currency: ["currency", "币种", "货币"],
};
for (const s of ["A", "B"]) {
  SPEC149[`option${s}Name`] = [`option${s}Name`, `方案${s}名称`];
  for (const n of PLAN149) SPEC149[`${n}${s}`] = [`${n}${s}`];
}

export function registerCapability149Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const telecomCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC149, "telecom_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC149, name, "telecom_calc", "json");
    const present = Object.keys(SPEC149).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS149[key] ?? OP_ALIAS149[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS149).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (electricity tariffs are tariff_calc, taxi fares are taxi_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("addonFee", "addonDataGB", "expectedOverGB") && subset(OPS149.addon!.fields)) op = "addon";
      else if (has("months") && subset(OPS149.months!.fields)) op = "months";
      else if (has("budget") && subset(OPS149.budget!.fields)) op = "budget";
      else if (has("paidAmount") && subset(OPS149.implied!.fields)) op = "implied";
      else if (dims.some((nm) => /[AB]$/.test(nm)) && subset(OPS149.compare!.fields)) op = "compare";
      else if (has(...USAGE149, ...PLAN149, "people") && subset(OPS149.bill!.fields)) op = "bill";
      if (!op)
        bad(`telecom_calc needs op （类型，如 月费账单/套餐对比/加油包划算/预算能用多少/账单反推/多月账单） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS149[op!]!.zh}）`;
    }
    const def = OPS149[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt149(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };

    /* a plan: every number is the user's. monthlyFee is always
       required; an overage rate needs its allowance with it (how
       much the plan includes is the carrier's rule, not guessed);
       absent extraFee/discountAmount/roundTo means none, said so. */
    interface Plan149 {
      monthlyFee: number; includedDataGB?: number; overagePerGB?: number;
      includedMinutes?: number; overagePerMinute?: number;
      extraFee: number; discountAmount: number; roundTo?: number; note: string;
    }
    const planOf = (suffix: string, label: string): Plan149 => {
      const f = (n: string): string => `${n}${suffix}`;
      if (field(f("monthlyFee")) === undefined)
        bad(`op=${op} (${def.zh}) needs ${f("monthlyFee")} （月租费${label}，可以是 0） — no carrier plan price is built in; nothing was done`);
      const monthlyFee = ranged(f("monthlyFee"), `月租费${label}`, 0, 1000000);
      const includedDataGB = optRanged(f("includedDataGB"), `包含流量GB${label}`, 0, 1000000);
      const overagePerGB = optRanged(f("overagePerGB"), `超出每GB${label}`, 0, 100000);
      if (overagePerGB !== undefined && includedDataGB === undefined)
        bad(`${f("overagePerGB")} （超出每GB${label}） needs ${f("includedDataGB")} （包含流量GB，可以是 0） — how much data the plan includes before overage starts is the carrier's rule and is not guessed; nothing was done`);
      const includedMinutes = optRanged(f("includedMinutes"), `包含通话分钟${label}`, 0, 10000000);
      const overagePerMinute = optRanged(f("overagePerMinute"), `通话超出每分钟${label}`, 0, 10000);
      if (overagePerMinute !== undefined && includedMinutes === undefined)
        bad(`${f("overagePerMinute")} （通话超出每分钟${label}） needs ${f("includedMinutes")} （包含通话分钟，可以是 0） — how many minutes the plan includes is not guessed; nothing was done`);
      const extraFee = optRanged(f("extraFee"), `附加费${label}`, 0, 1000000) ?? 0;
      const discountAmount = optRanged(f("discountAmount"), `优惠金额${label}`, 0, 1000000) ?? 0;
      const roundTo = optRanged(f("roundTo"), `取整到${label}`, 0, 10000, true);
      const parts: string[] = [`月租费 ${fmt149(monthlyFee)}`];
      parts.push(includedDataGB !== undefined
        ? `含流量 ${fmt149(includedDataGB)} GB${overagePerGB !== undefined ? `、超出每 GB ${fmt149(overagePerGB)}` : "、未给超出单价"}`
        : "未给包含流量");
      if (includedMinutes !== undefined)
        parts.push(`含通话 ${fmt149(includedMinutes)} 分钟${overagePerMinute !== undefined ? `、超出每分钟 ${fmt149(overagePerMinute)}` : "、未给通话超出单价"}`);
      if (field(f("extraFee")) !== undefined) parts.push(`附加费 ${fmt149(extraFee)}`);
      if (field(f("discountAmount")) !== undefined)
        parts.push(`优惠减 ${fmt149(discountAmount)}（在月租+超出费+附加费之后减，应付最低算到 0、超出部分下月怎么算不内置未计）`);
      if (roundTo !== undefined)
        parts.push(`最后按 ${fmt149(roundTo)} 取整（四舍五入到最近的 ${fmt149(roundTo)}）`);
      return {
        monthlyFee,
        ...(includedDataGB !== undefined ? { includedDataGB } : {}),
        ...(overagePerGB !== undefined ? { overagePerGB } : {}),
        ...(includedMinutes !== undefined ? { includedMinutes } : {}),
        ...(overagePerMinute !== undefined ? { overagePerMinute } : {}),
        extraFee, discountAmount,
        ...(roundTo !== undefined ? { roundTo } : {}),
        note: parts.join("；"),
      };
    };
    const planDetails = (p: Plan149): Record<string, unknown> => ({
      monthlyFee: p.monthlyFee,
      ...(p.includedDataGB !== undefined ? { includedDataGB: p.includedDataGB } : {}),
      ...(p.overagePerGB !== undefined ? { overagePerGB: p.overagePerGB } : {}),
      ...(p.includedMinutes !== undefined ? { includedMinutes: p.includedMinutes } : {}),
      ...(p.overagePerMinute !== undefined ? { overagePerMinute: p.overagePerMinute } : {}),
      extraFee: p.extraFee, discountAmount: p.discountAmount,
      ...(p.roundTo !== undefined ? { roundTo: p.roundTo } : {}),
    });
    /* bill for one period: monthly + data overage + minute
       overage + extraFee - discountAmount, floored at 0, then
       rounding. Monotone non-decreasing in data when the
       overage rate is >= 0. Callers pair-check usage first. */
    const billOf = (usedDataGB: number | undefined,
      usedMinutes: number | undefined, p: Plan149):
      { total: number; rawTotal: number; dataOverGB: number; dataFee: number;
        minuteOver: number; minuteFee: number; subtotal: number;
        discountCapped: boolean } => {
      const dataOverGB = usedDataGB !== undefined && p.includedDataGB !== undefined
        ? Math.max(0, usedDataGB - p.includedDataGB) : 0;
      const dataFee = dataOverGB * (p.overagePerGB ?? 0);
      const minuteOver = usedMinutes !== undefined && p.includedMinutes !== undefined
        ? Math.max(0, usedMinutes - p.includedMinutes) : 0;
      const minuteFee = minuteOver * (p.overagePerMinute ?? 0);
      const subtotal = p.monthlyFee + dataFee + minuteFee + p.extraFee;
      const beforeFloor = subtotal - p.discountAmount;
      const discountCapped = beforeFloor < -1e-9;
      const rawTotal = Math.max(0, beforeFloor);
      const total = p.roundTo !== undefined
        ? Math.round(rawTotal / p.roundTo) * p.roundTo : rawTotal;
      return { total, rawTotal, dataOverGB, dataFee, minuteOver, minuteFee,
        subtotal, discountCapped };
    };
    /* usage/allowance pairing: usage needs its allowance (and an
       overage rate once past it — charged vs throttled vs cut
       off is not guessed); an allowance/rate without the usage
       refuses the same way. */
    const pairData = (p: Plan149, suffix: string, label: string,
      usedDataGB: number | undefined): void => {
      const f = (n: string): string => `${n}${suffix}`;
      if (usedDataGB !== undefined) {
        if (p.includedDataGB === undefined)
          bad(`usedDataGB （已用流量GB） needs ${f("includedDataGB")} （包含流量GB${label}，可以是 0） — how much the plan includes is not guessed; nothing was done`);
        if (usedDataGB > p.includedDataGB! && p.overagePerGB === undefined)
          bad(`usedDataGB （已用流量GB） ${fmt149(usedDataGB)} passes the included ${fmt149(p.includedDataGB!)} GB${label} but no ${f("overagePerGB")} （超出每GB） is given — whether overage is charged, throttled or cut off is the carrier's rule and is not guessed; nothing was done`);
      } else if (p.includedDataGB !== undefined || p.overagePerGB !== undefined) {
        bad(`${f("includedDataGB")} （包含流量GB${label}） needs usedDataGB （已用流量GB） — without the usage the overage cannot be priced; nothing was done`);
      }
    };
    const pairMinutes = (p: Plan149, suffix: string, label: string,
      usedMinutes: number | undefined): void => {
      const f = (n: string): string => `${n}${suffix}`;
      if (usedMinutes !== undefined) {
        if (p.includedMinutes === undefined)
          bad(`usedMinutes （已用通话分钟） needs ${f("includedMinutes")} （包含通话分钟${label}，可以是 0） — how many minutes the plan includes is not guessed; nothing was done`);
        if (usedMinutes > p.includedMinutes! && p.overagePerMinute === undefined)
          bad(`usedMinutes （已用通话分钟） ${fmt149(usedMinutes)} passes the included ${fmt149(p.includedMinutes!)} 分钟${label} but no ${f("overagePerMinute")} （通话超出每分钟） is given — the overage minute rate is not guessed; nothing was done`);
      } else if (p.includedMinutes !== undefined || p.overagePerMinute !== undefined) {
        bad(`${f("includedMinutes")} （包含通话分钟${label}） needs usedMinutes （已用通话分钟） — without the usage the minute overage cannot be priced; nothing was done`);
      }
    };
    /* ops that scan/invert data need the full data tariff */
    const needDataTariff = (p: Plan149, suffix: string, label: string): void => {
      const f = (n: string): string => `${n}${suffix}`;
      if (p.includedDataGB === undefined)
        bad(`op=${op} (${def.zh}) needs ${f("includedDataGB")} （包含流量GB${label}，可以是 0） — how much the plan includes is not guessed; nothing was done`);
      if (p.overagePerGB === undefined)
        bad(`op=${op} (${def.zh}) needs ${f("overagePerGB")} （超出每GB${label}） — data past the allowance cannot be priced without it (charged vs throttled is not guessed); nothing was done`);
    };
    const usedDataOpt = (): number | undefined =>
      optRanged("usedDataGB", "已用流量GB", 0, 1000000);
    const usedMinutesOpt = (): number | undefined =>
      optRanged("usedMinutes", "已用通话分钟", 0, 10000000);

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "bill": {
        const usedDataGB = usedDataOpt();
        const usedMinutes = usedMinutesOpt();
        const plan = planOf("", "");
        pairData(plan, "", "", usedDataGB);
        pairMinutes(plan, "", "", usedMinutes);
        const r = billOf(usedDataGB, usedMinutes, plan);
        const people = optInt("people", "分摊人数", 1, 1000);
        Object.assign(details, {
          ...(usedDataGB !== undefined ? { usedDataGB } : {}),
          ...(usedMinutes !== undefined ? { usedMinutes } : {}),
          ...planDetails(plan),
          dataOverGB: r.dataOverGB, dataFee: r.dataFee,
          minuteOver: r.minuteOver, minuteFee: r.minuteFee,
          subtotal: r.subtotal, rawTotal: r.rawTotal, total: r.total,
          discountCapped: r.discountCapped,
          ...(usedDataGB !== undefined && usedDataGB > 0
            ? { effectivePerGB: r.total / usedDataGB } : {}),
          ...(people !== undefined ? { people, perPersonExact: r.total / people,
            sharesRounded: allocateCents(r.total, Array(people).fill(1)) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`${usedDataGB !== undefined ? `用流量 ${fmt149(usedDataGB)} GB` : "未给流量用量、流量超出费未计"}${usedMinutes !== undefined ? `、通话 ${fmt149(usedMinutes)} 分钟` : ""}；套餐口径按你给的：${plan.note}`);
        lines.push(`月租 ${toolMoneyText(plan.monthlyFee, cur)}${plan.includedDataGB !== undefined ? `、流量超出 ${fmt149(r.dataOverGB)} GB 计 ${toolMoneyText(r.dataFee, cur)}` : ""}${plan.includedMinutes !== undefined ? `、通话超出 ${fmt149(r.minuteOver)} 分钟计 ${toolMoneyText(r.minuteFee, cur)}` : ""}${plan.extraFee > 0 ? `、附加费 ${toolMoneyText(plan.extraFee, cur)}` : ""}${plan.discountAmount > 0 ? `、优惠减 ${toolMoneyText(plan.discountAmount, cur)}` : ""}，应付 ${toolMoneyText(r.total, cur)}${r.discountCapped ? "（优惠已超过应付、本月按 0 计，超出部分下月怎么算不内置未计）" : ""}${plan.roundTo !== undefined && Math.abs(r.total - r.rawTotal) > 1e-9 ? `（取整前 ${toolMoneyText(r.rawTotal, cur)}）` : ""}${usedDataGB !== undefined && usedDataGB > 0 ? `，折合每 GB ${toolMoneyText(r.total / usedDataGB, cur)}（含月租在内）` : ""}`);
        if (people !== undefined && people > 1)
          lines.push(`${people} 人分摊人均 ${toolMoneyText(r.total / people, cur)}（分配到分：${(details.sharesRounded as number[]).map((v) => toolMoneyText(v, cur)).join(" / ")}）`);
        break;
      }
      case "compare": {
        if (field("usedDataGB") === undefined)
          bad(`op=compare （套餐对比） needs usedDataGB （已用流量GB） — the usage both plans are priced at is not guessed; nothing was done`);
        const usedDataGB = ranged("usedDataGB", "已用流量GB", 0, 1000000);
        const usedMinutes = usedMinutesOpt();
        const nameA = field("optionAName") !== undefined ? toolShortLabel(field("optionAName"), "optionAName") : "A套餐";
        const nameB = field("optionBName") !== undefined ? toolShortLabel(field("optionBName"), "optionBName") : "B套餐";
        const planA = planOf("A", "（A套餐）");
        const planB = planOf("B", "（B套餐）");
        needDataTariff(planA, "A", "（A套餐）");
        needDataTariff(planB, "B", "（B套餐）");
        pairMinutes(planA, "A", "（A套餐）", usedMinutes);
        pairMinutes(planB, "B", "（B套餐）", usedMinutes);
        const totalA = billOf(usedDataGB, usedMinutes, planA).total;
        const totalB = billOf(usedDataGB, usedMinutes, planB).total;
        const cheaper = Math.abs(totalA - totalB) <= 1e-9 ? "tie" : totalA < totalB ? "A" : "B";
        /* crossover scan, 0.1 GB steps to 500 GB, minutes held
           fixed as given (stated); beyond the horizon nothing
           is claimed */
        const flips: { usedDataGB: number; cheaper: string }[] = [];
        let prevSign = 0;
        for (let i = 1; i <= 5000; i++) {
          const d = i / 10;
          const diff = billOf(d, usedMinutes, planA).total
            - billOf(d, usedMinutes, planB).total;
          const sign = Math.abs(diff) <= 1e-9 ? 0 : diff < 0 ? -1 : 1;
          if (sign !== 0) {
            if (prevSign !== 0 && sign !== prevSign)
              flips.push({ usedDataGB: d, cheaper: sign < 0 ? "A" : "B" });
            prevSign = sign;
          }
        }
        Object.assign(details, { usedDataGB,
          ...(usedMinutes !== undefined ? { usedMinutes } : {}),
          optionAName: nameA, optionBName: nameB,
          planA: planDetails(planA), planB: planDetails(planB),
          totalA, totalB, cheaper, diff: Math.abs(totalA - totalB),
          flips: flips.slice(0, 20), flipCount: flips.length,
          scanGB: 500, scanStepGB: 0.1,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`同用流量 ${fmt149(usedDataGB)} GB${usedMinutes !== undefined ? `、通话 ${fmt149(usedMinutes)} 分钟` : ""}`);
        lines.push(`${safeEcho(nameA)}：${planA.note} → ${toolMoneyText(totalA, cur)}`);
        lines.push(`${safeEcho(nameB)}：${planB.note} → ${toolMoneyText(totalB, cur)}`);
        lines.push(cheaper === "tie"
          ? `这个用量两边一样，都是 ${toolMoneyText(totalA, cur)}`
          : `这个用量 ${safeEcho(cheaper === "A" ? nameA : nameB)} 便宜 ${toolMoneyText(Math.abs(totalA - totalB), cur)}`);
        lines.push(flips.length
          ? `（按 0.1 GB 步长扫到 500 GB、通话分钟固定按你给的不变：${flips.slice(0, 5).map((fl) => `用到 ${fmt149(fl.usedDataGB)} GB 起 ${safeEcho(fl.cheaper === "A" ? nameA : nameB)} 开始更便宜`).join("；")}${flips.length > 5 ? `；共翻转 ${flips.length} 次` : ""}；500 GB 以外不下结论）`
          : "（按 0.1 GB 步长扫到 500 GB、通话分钟固定按你给的不变，便宜的一边没有翻转过；500 GB 以外不下结论）");
        break;
      }
      case "addon": {
        const addonFee = ranged("addonFee", "加油包价格", 0, 1000000, true);
        const addonDataGB = ranged("addonDataGB", "加油包流量GB", 0, 1000000, true);
        if (field("overagePerGB") === undefined)
          bad(`op=addon （加油包划算） needs overagePerGB （超出每GB） — what overage costs without the pack is not guessed; nothing was done`);
        const overagePerGB = ranged("overagePerGB", "超出每GB", 0, 100000);
        if (overagePerGB <= 0)
          bad(`overagePerGB （超出每GB） given is 0 — overage data is free at that rate, so an add-on pack has nothing to break even against; nothing was done`);
        const breakevenOverGB = addonFee / overagePerGB;
        const neverPays = breakevenOverGB > addonDataGB + 1e-9;
        const expectedOverGB = optRanged("expectedOverGB", "预计超出流量GB", 0, 1000000);
        Object.assign(details, { addonFee, addonDataGB, overagePerGB,
          breakevenOverGB, neverPays,
          addonPerGB: addonFee / addonDataGB,
          ...(expectedOverGB !== undefined ? { expectedOverGB,
            payAsYouGo: expectedOverGB * overagePerGB,
            costWithAddon: addonFee + Math.max(0, expectedOverGB - addonDataGB) * overagePerGB,
            diff: expectedOverGB * overagePerGB
              - (addonFee + Math.max(0, expectedOverGB - addonDataGB) * overagePerGB),
            verdict: expectedOverGB * overagePerGB
                > addonFee + Math.max(0, expectedOverGB - addonDataGB) * overagePerGB ? "addon"
              : expectedOverGB * overagePerGB
                < addonFee + Math.max(0, expectedOverGB - addonDataGB) * overagePerGB
                ? "pay_as_you_go" : "tie" } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`加油包 ${toolMoneyText(addonFee, cur)} 给 ${fmt149(addonDataGB)} GB（折合每 GB ${toolMoneyText(addonFee / addonDataGB, cur)}），套餐超出每 GB ${toolMoneyText(overagePerGB, cur)}：预计超出超过 ${fmt149(breakevenOverGB)} GB 起买包开始划算${neverPays ? `——但包只有 ${fmt149(addonDataGB)} GB、回本点在包容量之外，按这个价加油包永远不划算` : ""}`);
        if (expectedOverGB !== undefined) {
          const payg = expectedOverGB * overagePerGB;
          const withAddon = addonFee + Math.max(0, expectedOverGB - addonDataGB) * overagePerGB;
          lines.push(`按你给的预计超出 ${fmt149(expectedOverGB)} GB：不买包超出费 ${toolMoneyText(payg, cur)}，买包共 ${toolMoneyText(withAddon, cur)}${expectedOverGB > addonDataGB ? `（包用完后还超 ${fmt149(expectedOverGB - addonDataGB)} GB 照超出价计）` : expectedOverGB < addonDataGB ? `（包还剩 ${fmt149(addonDataGB - expectedOverGB)} GB 没用上）` : ""}，${payg > withAddon ? `买包省 ${toolMoneyText(payg - withAddon, cur)}` : payg < withAddon ? `不买省 ${toolMoneyText(withAddon - payg, cur)}，加油包不划算` : "两边一样"}`);
        } else {
          lines.push("（未给预计超出流量，只报回本点、不判买不买；加油包有效期与结转规则不内置，这里只算本期）");
        }
        break;
      }
      case "budget": {
        const budget = ranged("budget", "话费预算", 0, 1000000);
        const usedMinutes = usedMinutesOpt();
        const plan = planOf("", "");
        needDataTariff(plan, "", "");
        pairMinutes(plan, "", "", usedMinutes);
        if (plan.overagePerGB! <= 0)
          bad(`overagePerGB （超出每GB） given is 0 — at a zero overage rate the bill never grows with data, so there is no maximum usage to compute; nothing was done`);
        const feeAt = (d: number): number =>
          billOf(d, usedMinutes, plan).total;
        const feeAtZero = feeAt(0);
        lines.push(`预算 ${toolMoneyText(budget, cur)}${usedMinutes !== undefined ? `、通话 ${fmt149(usedMinutes)} 分钟` : ""}；套餐口径按你给的：${plan.note}`);
        if (feeAtZero > budget + 1e-9) {
          Object.assign(details, { budget,
            ...(usedMinutes !== undefined ? { usedMinutes } : {}),
            ...planDetails(plan), maxDataGB: 0, feeAtZero,
            ...(cur ? { currency: cur } : {}) });
          lines.push(`预算不够固定部分：还没用流量、只算月租/通话超出/附加费/优惠就要 ${toolMoneyText(feeAtZero, cur)}，超过预算——能用 0 GB`);
          break;
        }
        const MAXH = 10000000; /* 100000 GB in 0.01 GB steps */
        if (feeAt(MAXH / 100) <= budget + 1e-9) {
          Object.assign(details, { budget,
            ...(usedMinutes !== undefined ? { usedMinutes } : {}),
            ...planDetails(plan), maxDataGBAtLeast: MAXH / 100,
            feeAtMax: feeAt(MAXH / 100),
            ...(cur ? { currency: cur } : {}) });
          lines.push(`按这个套餐用满 100000 GB 也只要 ${toolMoneyText(feeAt(MAXH / 100), cur)}，在预算内——上限超过这里的计算范围，不报一个假上限`);
          break;
        }
        let lo = 0, hi = MAXH;
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          if (feeAt(mid / 100) <= budget + 1e-9) lo = mid; else hi = mid - 1;
        }
        const maxDataGB = lo / 100;
        const feeAtMax = feeAt(maxDataGB);
        const nextFee = feeAt((lo + 1) / 100);
        Object.assign(details, { budget,
          ...(usedMinutes !== undefined ? { usedMinutes } : {}),
          ...planDetails(plan), maxDataGB, feeAtMax, nextStepFee: nextFee,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`最多用 ${fmt149(maxDataGB)} GB，应付 ${toolMoneyText(feeAtMax, cur)}；再多用 0.01 GB 要 ${toolMoneyText(nextFee, cur)}、超预算（按 0.01 GB 算，通话分钟固定按你给的不变）`);
        break;
      }
      case "implied": {
        const paid = ranged("paidAmount", "实付话费", 0, 1000000);
        const usedDataGB = usedDataOpt();
        const usedMinutes = usedMinutesOpt();
        const hasPlan = PLAN149.some((nm) => field(nm) !== undefined);
        if (usedDataGB !== undefined && hasPlan)
          bad(`op=implied （账单反推） takes paidAmount + usedDataGB （反推折合每GB） or paidAmount + a plan （反推用量）, not both — with usage and a plan that is op=bill （月费账单）; nothing was done`);
        if (usedDataGB !== undefined || (usedMinutes !== undefined && !hasPlan)) {
          if (usedDataGB !== undefined && usedDataGB <= 0)
            bad(`usedDataGB （已用流量GB） must be above 0 to divide a paid amount by it; nothing was done`);
          if (usedMinutes !== undefined && usedMinutes <= 0)
            bad(`usedMinutes （已用通话分钟） must be above 0 to divide a paid amount by it; nothing was done`);
          Object.assign(details, { paidAmount: paid,
            ...(usedDataGB !== undefined ? { usedDataGB,
              effectivePerGB: paid / usedDataGB } : {}),
            ...(usedMinutes !== undefined ? { usedMinutes,
              effectivePerMinute: paid / usedMinutes } : {}),
            ...(cur ? { currency: cur } : {}) });
          lines.push(`${usedDataGB !== undefined ? `用流量 ${fmt149(usedDataGB)} GB` : ""}${usedMinutes !== undefined ? `${usedDataGB !== undefined ? "、" : ""}通话 ${fmt149(usedMinutes)} 分钟` : ""}，实付 ${toolMoneyText(paid, cur)}${usedDataGB !== undefined ? `，折合每 GB ${toolMoneyText(paid / usedDataGB, cur)}` : ""}${usedMinutes !== undefined ? `、折合每分钟 ${toolMoneyText(paid / usedMinutes, cur)}` : ""}`);
          lines.push("（只凭实付与用量分不开是月租费、流量超出、通话超出还是优惠在起作用；给套餐口径可反推实际用量）");
        } else if (hasPlan) {
          const plan = planOf("", "");
          needDataTariff(plan, "", "");
          pairMinutes(plan, "", "", usedMinutes);
          if (plan.roundTo !== undefined)
            bad(`roundTo （取整到） given — a rounded paid amount cannot be inverted into an exact usage; drop roundTo or use op=bill to price a known usage; nothing was done`);
          if (plan.overagePerGB! <= 0)
            bad(`overagePerGB （超出每GB） given is 0 — the bill does not grow with data, so no usage can be implied from the paid amount; nothing was done`);
          const minuteFee = usedMinutes !== undefined && plan.includedMinutes !== undefined
            ? Math.max(0, usedMinutes - plan.includedMinutes) * (plan.overagePerMinute ?? 0) : 0;
          const base = plan.monthlyFee + minuteFee + plan.extraFee - plan.discountAmount;
          if (base < -1e-9)
            bad(`discountAmount （优惠金额） ${fmt149(plan.discountAmount)} already covers the fixed part of this plan, so a paid amount cannot be inverted into one usage; nothing was done`);
          Object.assign(details, { paidAmount: paid,
            ...(usedMinutes !== undefined ? { usedMinutes } : {}),
            ...planDetails(plan),
            ...(cur ? { currency: cur } : {}) });
          if (paid < base - 1e-9)
            bad(`paidAmount （实付话费） ${fmt149(paid)} is below the fixed part ${fmt149(base)} at this plan （月租+通话超出+附加费-优惠） — the figures do not add up (the plan may differ); nothing was done`);
          if (Math.abs(paid - base) <= 1e-9) {
            Object.assign(details, { dataUpToGB: plan.includedDataGB, plateau: "included_data" });
            lines.push(`实付 ${toolMoneyText(paid, cur)} 正好是固定部分；套餐口径按你给的：${plan.note}`);
            lines.push(plan.includedDataGB! > 0
              ? `实际流量在 0 到 ${fmt149(plan.includedDataGB!)} GB 之间（包含流量内应付不变、只能定到这个区间；假设没有未给的减免）`
              : "实际流量是 0 GB（套餐不含流量，实付只够固定部分；假设没有未给的减免）");
          } else {
            const impliedGB = plan.includedDataGB! + (paid - base) / plan.overagePerGB!;
            Object.assign(details, { impliedDataGB: impliedGB });
            lines.push(`实付 ${toolMoneyText(paid, cur)}；套餐口径按你给的：${plan.note}`);
            lines.push(`反推实际流量 ${fmt149(impliedGB)} GB（假设没有未给的减免；回代 op=bill 应得实付数）`);
          }
        } else {
          bad(`op=implied （账单反推） needs paidAmount plus usedDataGB （反推折合每GB）, or paidAmount plus a plan with monthlyFee/includedDataGB/overagePerGB （反推用量）; nothing was done`);
        }
        break;
      }
      case "months": {
        const vv = field("months");
        if (!Array.isArray(vv) || vv.length < 1 || vv.length > 200)
          bad(`op=months （多月账单） needs months like [["1月",42],["2月",35,120]] （标签，每月流量GB，可选每月通话分钟） with at least 1 row, got ${showVal(vv)}; nothing was done`);
        const plan = planOf("", "");
        if (plan.includedDataGB === undefined)
          bad(`op=months （多月账单） needs includedDataGB （包含流量GB，可以是 0） — how much the plan includes each month is not guessed; nothing was done`);
        const labels: string[] = [];
        const totals: number[] = [];
        const gbEach: number[] = [];
        let totalGB = 0, totalBill = 0;
        for (const [i, rawRow] of (vv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)
            || typeof row[0] !== "string")
            bad(`months row ${i + 1} must be [标签，每月流量GB] or [标签，每月流量GB，每月通话分钟]; nothing was done`);
          const label = toolShortLabel(row[0], `months row ${i + 1} 标签`);
          const gb = numIn(row[1], `months row ${i + 1} 流量GB`, 0, 1000000);
          const mins = row.length === 3
            ? numIn(row[2], `months row ${i + 1} 通话分钟`, 0, 10000000) : undefined;
          if (gb > plan.includedDataGB! && plan.overagePerGB === undefined)
            bad(`months row ${i + 1} uses ${fmt149(gb)} GB past the included ${fmt149(plan.includedDataGB!)} GB but no overagePerGB （超出每GB） is given — whether overage is charged or throttled is not guessed; nothing was done`);
          if (plan.includedMinutes !== undefined && mins === undefined)
            bad(`months row ${i + 1} needs its minutes as the third element — includedMinutes （包含通话分钟） is given and each month's minutes are not guessed; nothing was done`);
          if (plan.includedMinutes === undefined && mins !== undefined)
            bad(`months row ${i + 1} gives minutes but no includedMinutes （包含通话分钟） is given — give the minute allowance or drop the minutes; nothing was done`);
          if (mins !== undefined && plan.includedMinutes !== undefined
            && mins > plan.includedMinutes && plan.overagePerMinute === undefined)
            bad(`months row ${i + 1} minutes pass the included ${fmt149(plan.includedMinutes)} but no overagePerMinute （通话超出每分钟） is given; nothing was done`);
          const total = billOf(gb, mins, plan).total;
          labels.push(label);
          totals.push(total);
          gbEach.push(gb);
          totalGB += gb;
          totalBill += total;
        }
        Object.assign(details, { monthCount: labels.length, labels, gbEach,
          totalsEach: totals, totalGB, totalBill,
          avgBill: totalBill / labels.length, maxBill: Math.max(...totals),
          ...planDetails(plan), ...(cur ? { currency: cur } : {}) });
        lines.push(`共 ${labels.length} 个月、合计用流量 ${fmt149(totalGB)} GB；套餐口径按你给的：${plan.note}（包含流量/分钟每月重新起算，未用完的结转规则不内置、这里不结转）`);
        lines.push(labels.map((lb, i) =>
          `${safeEcho(lb)} ${toolMoneyText(totals[i]!, cur)}`).join("；"));
        lines.push(`总话费 ${toolMoneyText(totalBill, cur)}，平均每月 ${toolMoneyText(totalBill / labels.length, cur)}，最贵一个月 ${toolMoneyText(Math.max(...totals), cur)}`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（月租费/包含流量/超出单价/包含分钟/附加费/优惠一律由你给，不内置任何运营商的套餐制度、不查账单；"
      + "只算数，不建议办哪家哪个套餐；分时电费是 tariff_calc、打车费是 taxi_calc、裸比例是 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "telecom_calc",
    description: "Deterministic mobile plan / phone-bill maths — never work out included allowance, overage, discount order or add-on break-even in your head （话费 流量套餐 月租费 包含流量 超出每GB 包含通话分钟 通话超出 套餐对比 加油包划算 预算能用多少 账单反推 多月账单）. No carrier plan built in: no customary monthly fee, included data/minutes, overage rate, rollover or throttling rule is ever defaulted. monthlyFee is always required (0 allowed); usage needs its allowance with it (usedDataGB needs includedDataGB, 0 allowed, and past the allowance overagePerGB — charged vs throttled vs cut off is not guessed), minutes pair the same, and an allowance without usage refuses. Absent extraFee/discountAmount/roundTo means none, stated. Order: monthly fee + data overage + minute overage + extraFee - discountAmount, floored at 0 (discount beyond the bill only zeroes this bill, rollover not counted), then optional rounding to roundTo. op=bill usedDataGB/usedMinutes + plan (+people) -> bill with components, effective per-GB and per-person split to the cent. op=compare usedDataGB (+usedMinutes) + option A plan fields (monthlyFeeA...) + option B plan fields -> each bill, cheaper plan, and where the cheaper one flips scanning 0.1 GB steps to 500 GB with minutes held fixed (stated). op=addon addonFee + addonDataGB + overagePerGB (+expectedOverGB) -> break-even overage GB (a pack that can never pay at that rate is called out) and, only if expected overage given, whether the pack pays; pack expiry/rollover not built in. op=budget budget + plan -> maximum data to 0.01 GB that fits, verified by the next 0.01 GB exceeding. op=implied paidAmount + usedDataGB -> effective per-GB rate (monthly fee/overage/discount cannot be separated from a total and that is said); or paidAmount + plan -> the exact usage, or the included-allowance plateau interval it must lie in. op=months months [[label,GB] or [label,GB,minutes],...] + plan -> each month (allowance resets monthly, no rollover built in, stated), total and average. Missing op inferred only from an unambiguous field set. Electricity tariff_calc, taxi taxi_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC149).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "bill 月费账单， compare 套餐对比， addon 加油包划算， budget 预算能用多少， implied 账单反推， months 多月账单 (inferred from an unambiguous field set only)",
            usedDataGB: "data used this period in GB （已用流量GB）; requires includedDataGB",
            usedMinutes: "call minutes used （已用通话分钟）; requires includedMinutes",
            monthlyFee: "plan monthly fee （月租费）; always required, may be 0",
            includedDataGB: "data included in the plan in GB, may be 0 （包含流量GB）; required with usedDataGB/overagePerGB",
            overagePerGB: "price per GB past the allowance （超出每GB）; requires includedDataGB",
            includedMinutes: "call minutes included, may be 0 （包含通话分钟）; required with usedMinutes/overagePerMinute",
            overagePerMinute: "price per minute past the allowance （通话超出每分钟）; requires includedMinutes",
            extraFee: "extra fee added before discount, e.g. value-added services （附加费）; absent = 0",
            discountAmount: "discount subtracted after overage and extraFee, bill floored at 0 （优惠金额）; absent = 0",
            roundTo: "rounding step applied last, e.g. 1 （取整到）; absent = no rounding",
            people: "headcount to split the bill among （分摊人数）",
            addonFee: "add-on data pack price （加油包价格） for op=addon",
            addonDataGB: "add-on pack data in GB （加油包流量GB） for op=addon",
            expectedOverGB: "expected overage GB this period （预计超出流量GB）; absent = break-even only, no verdict",
            budget: "phone-bill budget （话费预算） for op=budget",
            paidAmount: "amount actually paid （实付话费） for op=implied",
            months: "rows [[label,GB] or [label,GB,minutes],...] （每月用量） for op=months",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? (name.endsWith("A") ? `Option A plan field ${name} (same meaning as ${name.slice(0, -1)})`
            : name.endsWith("B") ? `Option B plan field ${name} (same meaning as ${name.slice(0, -1)})` : name),
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, telecomCalc);
}
