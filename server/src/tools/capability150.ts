// loop150 capability batch: transit_calc — deterministic public
// transit / commute fare arithmetic （公交地铁 通勤成本 单程票价
// 实付比例 每日封顶 每月封顶 方案对比 月卡划算 预算能坐多少
// 实付反推 多月通勤） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no
// file).
// Gap evidence: the 180-tool catalog prices parking, taxi rides,
// mobile plans, shipping, rent, deals and dining bills, but
// nothing knows a bus/metro commute: grep 公交/地铁/通勤 in every
// tool source is zero hits (月卡 there is the parking pass). "单程
// 6 块打 8 折、每天 2 趟一个月 22 天通勤多少钱" / "A 单程 5 块
// 没封顶、B 单程 6 块每月封顶 200，每天 2 趟坐多少天 B 反而
// 便宜" / "月卡 180、单程 5 块，一个月坐几次才回本" / "预算
// 200 单程 5 块最多坐多少趟" / "这个月刷了 220、单程 5 块坐了
// 多少趟" fall back to the model doing discount, daily/monthly
// cap and break-even arithmetic in its head, where one slip is
// the pass bought or not bought wrongly.
// Rules (stated in results): NO city's fare system is built in —
// no customary single fare, discount rate, transfer rule, daily
// or monthly cap, or pass price is ever defaulted or looked up.
// farePerRide （单程票价） is always required (0 allowed, stated).
// payRate is the fraction actually paid (8折 = 0.8, range 0..1);
// absent means full fare, stated. A dailyCap （每日封顶） only
// prices against a known rides-per-day shape — a bare total ride
// count with a daily cap refuses, because how the rides spread
// over days is the fare system's input, not guessed; a
// monthlyCap （每月封顶） likewise needs a one-period shape.
// Order of operations is fixed and stated: fare x payRate x
// rides per day, then the daily cap, then x days, then the
// monthly cap, then optional rounding to roundTo. Compare scans
// days 1..31 at the given rides per day (stated); beyond the
// scan nothing is claimed. Pass break-even is priced at the
// effective single fare only — daily caps and transfer discounts
// are not built into it and that is said; without an expected
// ride count no buy/don't-buy verdict is given. Budget inverts
// the monotone ride-cost function and verifies the next ride
// exceeds; a budget that already reaches the monthly cap has no
// maximum ride count and that is said instead of a fake cap. An
// implied effective per-ride rate from a paid total cannot
// separate discount, caps or a pass and the result says so;
// inverting a paid amount through a scheme gives the exact ride
// count, the cap-plateau interval it must lie in, or refuses
// when no ride count prices to the paid amount (and with
// roundTo). Multi-month rows price each month on its own (caps
// reset monthly, stated — unused pass value does not roll over
// here). Unknown / credential-shaped / unrelated fields refuse
// by name (credential check via the D85 toolSpecGuard core,
// which reads the credential-field leaf), credential values
// never echoed, parameter errors never echo the raw string,
// names echo only in safe shape. Arithmetic only — no advice on
// which line or pass to buy, no fare lookup.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolShortLabel, toolCurrencyLabel, toolMoneyText, toolAllocateCents as allocateCents, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt150(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

const SCHEME150 = ["farePerRide", "payRate", "dailyCap", "monthlyCap", "roundTo"];
const optionFields150 = (s: string): string[] =>
  [`option${s}Name`, ...SCHEME150.map((n) => `${n}${s}`)];
interface OpDef150 { zh: string; fields: string[] }
const OPS150: Record<string, OpDef150> = {
  fare: { zh: "通勤成本", fields: ["rides", "ridesPerDay", "days", ...SCHEME150, "people", "currency"] },
  compare: { zh: "方案对比", fields: ["ridesPerDay", "days", ...optionFields150("A"), ...optionFields150("B"), "currency"] },
  pass: { zh: "月卡划算", fields: ["passPrice", "farePerRide", "payRate", "expectedRides", "currency"] },
  budget: { zh: "预算能坐多少", fields: ["budget", "ridesPerDay", ...SCHEME150, "currency"] },
  implied: { zh: "实付反推", fields: ["paidAmount", "rides", "ridesPerDay", ...SCHEME150, "currency"] },
  months: { zh: "多月通勤", fields: ["months", "passPrice", ...SCHEME150, "currency"] },
};
const OP_ALIAS150: Record<string, string> = {
  fare: "fare", commute_cost: "fare", "通勤成本": "fare", "公交地铁费": "fare", "通勤多少钱": "fare", "每月通勤费": "fare",
  compare: "compare", "方案对比": "compare", "哪个方案便宜": "compare", "通勤对比": "compare",
  pass: "pass", "月卡划算": "pass", "月卡回本": "pass", "通勤月卡": "pass",
  budget: "budget", "预算能坐多少": "budget", "预算反推趟数": "budget", "能坐多少趟": "budget",
  implied: "implied", reverse: "implied", "实付反推": "implied", "反推趟数": "implied", "折合每趟": "implied",
  months: "months", "多月通勤": "months", "每月通勤": "months", "几个月通勤": "months",
};

const SPEC150: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  rides: ["rides", "总趟数", "乘坐趟数"],
  ridesPerDay: ["ridesPerDay", "每天趟数", "每日趟数"],
  days: ["days", "天数", "出行天数"],
  farePerRide: ["farePerRide", "单程票价", "单程价"],
  payRate: ["payRate", "实付比例", "折扣比例"],
  dailyCap: ["dailyCap", "每日封顶", "日封顶"],
  monthlyCap: ["monthlyCap", "每月封顶", "月封顶"],
  roundTo: ["roundTo", "取整到"],
  people: ["people", "分摊人数"],
  passPrice: ["passPrice", "月卡价格", "通勤月卡价"],
  expectedRides: ["expectedRides", "预计趟数", "预计乘坐趟数"],
  budget: ["budget", "通勤预算", "预算"],
  paidAmount: ["paidAmount", "实付金额", "刷卡金额"],
  months: ["months", "每月记录", "多月记录"],
  currency: ["currency", "币种", "货币"],
};
for (const s of ["A", "B"]) {
  SPEC150[`option${s}Name`] = [`option${s}Name`, `方案${s}名称`];
  for (const n of SCHEME150) SPEC150[`${n}${s}`] = [`${n}${s}`];
}

export function registerCapability150Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const transitCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC150, "transit_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC150, name, "transit_calc", "json");
    const present = Object.keys(SPEC150).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS150[key] ?? OP_ALIAS150[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS150).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (taxi fares are taxi_calc, parking is parking_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("months") && subset(OPS150.months!.fields)) op = "months";
      else if (has("budget") && subset(OPS150.budget!.fields)) op = "budget";
      else if (has("paidAmount") && subset(OPS150.implied!.fields)) op = "implied";
      else if (has("passPrice", "expectedRides") && subset(OPS150.pass!.fields)) op = "pass";
      else if (dims.some((nm) => /[AB]$/.test(nm)) && subset(OPS150.compare!.fields)) op = "compare";
      else if (has("rides", "ridesPerDay", "days", ...SCHEME150, "people") && subset(OPS150.fare!.fields)) op = "fare";
      if (!op)
        bad(`transit_calc needs op （类型，如 通勤成本/方案对比/月卡划算/预算能坐多少/实付反推/多月通勤） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS150[op!]!.zh}）`;
    }
    const def = OPS150[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt150(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };

    /* a fare scheme: every number is the user's. farePerRide is
       always required; payRate absent means full fare (stated),
       caps absent means no cap (stated) — no city's fare system
       is ever defaulted. */
    interface Scheme150 {
      farePerRide: number; payRate: number; effFare: number;
      dailyCap?: number; monthlyCap?: number; roundTo?: number; note: string;
    }
    const schemeOf = (suffix: string, label: string): Scheme150 => {
      const f = (n: string): string => `${n}${suffix}`;
      if (field(f("farePerRide")) === undefined)
        bad(`op=${op} (${def.zh}) needs ${f("farePerRide")} （单程票价${label}，可以是 0） — no city's fare is built in; nothing was done`);
      const farePerRide = ranged(f("farePerRide"), `单程票价${label}`, 0, 100000);
      const payRate = optRanged(f("payRate"), `实付比例${label}（8折填 0.8）`, 0, 1) ?? 1;
      const dailyCap = optRanged(f("dailyCap"), `每日封顶${label}`, 0, 1000000, true);
      const monthlyCap = optRanged(f("monthlyCap"), `每月封顶${label}`, 0, 10000000, true);
      const roundTo = optRanged(f("roundTo"), `取整到${label}`, 0, 10000, true);
      const parts: string[] = [`单程 ${fmt150(farePerRide)}`];
      parts.push(field(f("payRate")) !== undefined
        ? `实付比例 ${fmt150(payRate)}、折后每趟 ${fmt150(farePerRide * payRate)}`
        : "未给实付比例、按原价计");
      if (dailyCap !== undefined) parts.push(`每日封顶 ${fmt150(dailyCap)}`);
      if (monthlyCap !== undefined) parts.push(`每月封顶 ${fmt150(monthlyCap)}`);
      if (roundTo !== undefined)
        parts.push(`最后按 ${fmt150(roundTo)} 取整（四舍五入到最近的 ${fmt150(roundTo)}）`);
      return {
        farePerRide, payRate, effFare: farePerRide * payRate,
        ...(dailyCap !== undefined ? { dailyCap } : {}),
        ...(monthlyCap !== undefined ? { monthlyCap } : {}),
        ...(roundTo !== undefined ? { roundTo } : {}),
        note: parts.join("；"),
      };
    };
    const schemeDetails = (s: Scheme150): Record<string, unknown> => ({
      farePerRide: s.farePerRide, payRate: s.payRate, effFare: s.effFare,
      ...(s.dailyCap !== undefined ? { dailyCap: s.dailyCap } : {}),
      ...(s.monthlyCap !== undefined ? { monthlyCap: s.monthlyCap } : {}),
      ...(s.roundTo !== undefined ? { roundTo: s.roundTo } : {}),
    });
    const rounded = (v: number, s: Scheme150): number =>
      s.roundTo !== undefined ? Math.round(v / s.roundTo) * s.roundTo : v;
    /* one period priced by shape: effFare x ridesPerDay, daily
       cap, x days, monthly cap, rounding last. Monotone
       non-decreasing in days. */
    const periodCost = (ridesPerDay: number, days: number, s: Scheme150):
      { total: number; rawTotal: number; dayCost: number; dayCapped: boolean;
        monthCapped: boolean } => {
      const dayRaw = ridesPerDay * s.effFare;
      const dayCost = s.dailyCap !== undefined ? Math.min(dayRaw, s.dailyCap) : dayRaw;
      const monthRaw = dayCost * days;
      const rawTotal = s.monthlyCap !== undefined
        ? Math.min(monthRaw, s.monthlyCap) : monthRaw;
      return { total: rounded(rawTotal, s), rawTotal, dayCost,
        dayCapped: dayCost < dayRaw - 1e-9,
        monthCapped: rawTotal < monthRaw - 1e-9 };
    };
    /* rides priced as a run: full days at the day cost plus the
       remainder day, monthly cap over the whole run (one period),
       rounding last. Monotone non-decreasing in rides. Callers
       pair-check dailyCap against ridesPerDay first. */
    const ridesCost = (rides: number, ridesPerDay: number | undefined,
      s: Scheme150): number => {
      let base: number;
      if (s.dailyCap !== undefined && ridesPerDay !== undefined) {
        const dayCost = Math.min(ridesPerDay * s.effFare, s.dailyCap);
        const full = Math.floor(rides / ridesPerDay);
        const rem = rides - full * ridesPerDay;
        base = full * dayCost + Math.min(rem * s.effFare, s.dailyCap);
      } else {
        base = rides * s.effFare;
      }
      if (s.monthlyCap !== undefined) base = Math.min(base, s.monthlyCap);
      return rounded(base, s);
    };
    /* a daily cap prices only against a rides-per-day shape */
    const needShapeForCap = (s: Scheme150, suffix: string, label: string,
      ridesPerDay: number | undefined): void => {
      if (s.dailyCap !== undefined && ridesPerDay === undefined)
        bad(`${`dailyCap${suffix}`} （每日封顶${label}） needs ridesPerDay （每天趟数） — how the rides spread over days decides whether the cap bites and is not guessed; nothing was done`);
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "fare": {
        const scheme = schemeOf("", "");
        const rides = optInt("rides", "总趟数", 0, 1000000);
        const ridesPerDay = optInt("ridesPerDay", "每天趟数", 1, 1000);
        const days = optInt("days", "天数", 1, 3660);
        if (rides !== undefined && (ridesPerDay !== undefined || days !== undefined))
          bad(`op=fare （通勤成本） takes rides （总趟数） or ridesPerDay + days （每天趟数+天数）, not both; nothing was done`);
        if (rides === undefined && (ridesPerDay === undefined) !== (days === undefined))
          bad(`op=fare （通勤成本） needs ridesPerDay （每天趟数） and days （天数） together, or rides （总趟数） alone; nothing was done`);
        if (rides === undefined && ridesPerDay === undefined)
          bad(`op=fare （通勤成本） needs rides （总趟数） or ridesPerDay + days （每天趟数+天数） — how much you ride is not guessed; nothing was done`);
        let total: number, rawTotal: number, totalRides: number;
        let dayCost: number | undefined, dayCapped = false, monthCapped = false;
        if (rides !== undefined) {
          if (scheme.dailyCap !== undefined)
            bad(`dailyCap （每日封顶） with a bare rides （总趟数） cannot be priced — how the rides spread over days decides whether the cap bites; give ridesPerDay + days instead; nothing was done`);
          if (scheme.monthlyCap !== undefined)
            bad(`monthlyCap （每月封顶） with a bare rides （总趟数） cannot be priced — whether those rides fall in one month is not guessed; give ridesPerDay + days instead; nothing was done`);
          totalRides = rides;
          rawTotal = rides * scheme.effFare;
          total = rounded(rawTotal, scheme);
        } else {
          totalRides = ridesPerDay! * days!;
          const r = periodCost(ridesPerDay!, days!, scheme);
          total = r.total; rawTotal = r.rawTotal; dayCost = r.dayCost;
          dayCapped = r.dayCapped; monthCapped = r.monthCapped;
        }
        const people = optInt("people", "分摊人数", 1, 1000);
        Object.assign(details, {
          ...(rides !== undefined ? { rides } : { ridesPerDay, days }),
          totalRides, ...schemeDetails(scheme),
          ...(dayCost !== undefined ? { dayCost, dayCapped, monthCapped } : {}),
          rawTotal, total,
          ...(totalRides > 0 ? { effectivePerRide: total / totalRides } : {}),
          ...(people !== undefined ? { people, perPersonExact: total / people,
            sharesRounded: allocateCents(total, Array(people).fill(1)) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`${rides !== undefined ? `共 ${rides} 趟` : `每天 ${ridesPerDay} 趟、共 ${days} 天（${totalRides} 趟）`}；票价口径按你给的：${scheme.note}`);
        lines.push(`${dayCost !== undefined ? `每天 ${toolMoneyText(dayCost, cur)}${dayCapped ? "（已触每日封顶）" : ""}，` : ""}共 ${toolMoneyText(total, cur)}${monthCapped ? "（已触每月封顶）" : ""}${scheme.roundTo !== undefined && Math.abs(total - rawTotal) > 1e-9 ? `（取整前 ${toolMoneyText(rawTotal, cur)}）` : ""}${totalRides > 0 ? `，折合每趟 ${toolMoneyText(total / totalRides, cur)}` : ""}`);
        if (people !== undefined && people > 1)
          lines.push(`${people} 人分摊人均 ${toolMoneyText(total / people, cur)}（分配到分：${(details.sharesRounded as number[]).map((v) => toolMoneyText(v, cur)).join(" / ")}）`);
        break;
      }
      case "compare": {
        if (field("ridesPerDay") === undefined || field("days") === undefined)
          bad(`op=compare （方案对比） needs ridesPerDay （每天趟数） and days （天数） — the usage both schemes are priced at is not guessed; nothing was done`);
        const ridesPerDay = intOf("ridesPerDay", "每天趟数", 1, 1000);
        const days = intOf("days", "天数", 1, 3660);
        const nameA = field("optionAName") !== undefined ? toolShortLabel(field("optionAName"), "optionAName") : "A方案";
        const nameB = field("optionBName") !== undefined ? toolShortLabel(field("optionBName"), "optionBName") : "B方案";
        const schemeA = schemeOf("A", "（A方案）");
        const schemeB = schemeOf("B", "（B方案）");
        const totalA = periodCost(ridesPerDay, days, schemeA).total;
        const totalB = periodCost(ridesPerDay, days, schemeB).total;
        const cheaper = Math.abs(totalA - totalB) <= 1e-9 ? "tie" : totalA < totalB ? "A" : "B";
        /* crossover scan, days 1..31 at the given rides per day
           (stated); beyond the scan nothing is claimed */
        const flips: { days: number; cheaper: string }[] = [];
        let prevSign = 0;
        for (let d = 1; d <= 31; d++) {
          const diff = periodCost(ridesPerDay, d, schemeA).total
            - periodCost(ridesPerDay, d, schemeB).total;
          const sign = Math.abs(diff) <= 1e-9 ? 0 : diff < 0 ? -1 : 1;
          if (sign !== 0) {
            if (prevSign !== 0 && sign !== prevSign)
              flips.push({ days: d, cheaper: sign < 0 ? "A" : "B" });
            prevSign = sign;
          }
        }
        Object.assign(details, { ridesPerDay, days, totalRides: ridesPerDay * days,
          optionAName: nameA, optionBName: nameB,
          schemeA: schemeDetails(schemeA), schemeB: schemeDetails(schemeB),
          totalA, totalB, cheaper, diff: Math.abs(totalA - totalB),
          flips, flipCount: flips.length, scanDays: 31,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`同为每天 ${ridesPerDay} 趟、共 ${days} 天（${ridesPerDay * days} 趟）`);
        lines.push(`${safeEcho(nameA)}：${schemeA.note} → ${toolMoneyText(totalA, cur)}`);
        lines.push(`${safeEcho(nameB)}：${schemeB.note} → ${toolMoneyText(totalB, cur)}`);
        lines.push(cheaper === "tie"
          ? `这个用量两边一样，都是 ${toolMoneyText(totalA, cur)}`
          : `这个用量 ${safeEcho(cheaper === "A" ? nameA : nameB)} 便宜 ${toolMoneyText(Math.abs(totalA - totalB), cur)}`);
        lines.push(flips.length
          ? `（按天扫到 31 天、每天趟数固定按你给的不变：${flips.slice(0, 5).map((fl) => `坐到 ${fl.days} 天起 ${safeEcho(fl.cheaper === "A" ? nameA : nameB)} 开始更便宜`).join("；")}${flips.length > 5 ? `；共翻转 ${flips.length} 次` : ""}；31 天以外不下结论）`
          : "（按天扫到 31 天、每天趟数固定按你给的不变，便宜的一边没有翻转过；31 天以外不下结论）");
        break;
      }
      case "pass": {
        const passPrice = ranged("passPrice", "月卡价格", 0, 10000000);
        if (field("farePerRide") === undefined)
          bad(`op=pass （月卡划算） needs farePerRide （单程票价） — what a ride costs without the pass is not guessed; nothing was done`);
        const farePerRide = ranged("farePerRide", "单程票价", 0, 100000);
        const payRate = optRanged("payRate", "实付比例（8折填 0.8）", 0, 1) ?? 1;
        const effFare = farePerRide * payRate;
        if (effFare <= 0)
          bad(`farePerRide （单程票价） at the given payRate （实付比例） prices a ride at 0 — rides are free at that rate, so a pass has nothing to break even against; nothing was done`);
        const breakevenRides = Math.max(0, Math.ceil(passPrice / effFare - 1e-9));
        const expectedRides = optInt("expectedRides", "预计趟数", 0, 1000000);
        Object.assign(details, { passPrice, farePerRide, payRate, effFare,
          breakevenRides,
          ...(expectedRides !== undefined ? { expectedRides,
            payAsYouGo: expectedRides * effFare,
            diff: expectedRides * effFare - passPrice,
            verdict: expectedRides * effFare > passPrice ? "pass"
              : expectedRides * effFare < passPrice ? "pay_as_you_go" : "tie" } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`月卡 ${toolMoneyText(passPrice, cur)}，单程 ${toolMoneyText(farePerRide, cur)}${field("payRate") !== undefined ? `、实付比例 ${fmt150(payRate)}、折后每趟 ${toolMoneyText(effFare, cur)}` : "（未给实付比例、按原价计）"}：一个月坐满 ${breakevenRides} 趟起月卡开始不亏`);
        if (expectedRides !== undefined) {
          const payg = expectedRides * effFare;
          lines.push(`按你给的预计 ${expectedRides} 趟：按次付 ${toolMoneyText(payg, cur)}，月卡 ${toolMoneyText(passPrice, cur)}，${payg > passPrice ? `买月卡省 ${toolMoneyText(payg - passPrice, cur)}` : payg < passPrice ? `不买省 ${toolMoneyText(passPrice - payg, cur)}，月卡不划算` : "两边一样"}`);
        } else {
          lines.push("（未给预计趟数，只报回本趟数、不判买不买）");
        }
        lines.push("（回本按折后单程价算，每日封顶/换乘优惠未计——有封顶时实际回本趟数只会更高；月卡有效期与适用范围不内置）");
        break;
      }
      case "budget": {
        const budget = ranged("budget", "通勤预算", 0, 10000000);
        const ridesPerDay = optInt("ridesPerDay", "每天趟数", 1, 1000);
        const scheme = schemeOf("", "");
        needShapeForCap(scheme, "", "", ridesPerDay);
        if (scheme.effFare <= 0)
          bad(`farePerRide （单程票价） at the given payRate （实付比例） prices a ride at 0 — at a zero effective fare the cost never grows with rides, so there is no maximum ride count to compute; nothing was done`);
        lines.push(`预算 ${toolMoneyText(budget, cur)}${ridesPerDay !== undefined ? `、每天 ${ridesPerDay} 趟` : ""}；票价口径按你给的：${scheme.note}（按一个月的封顶口径算）`);
        if (scheme.monthlyCap !== undefined
          && rounded(scheme.monthlyCap, scheme) <= budget + 1e-9) {
          Object.assign(details, { budget,
            ...(ridesPerDay !== undefined ? { ridesPerDay } : {}),
            ...schemeDetails(scheme), unbounded: "monthly_cap",
            ...(cur ? { currency: cur } : {}) });
          lines.push(`预算已够触到每月封顶 ${toolMoneyText(scheme.monthlyCap, cur)}——封顶之后再多坐也不加钱，这个月内没有趟数上限，不报一个假上限`);
          break;
        }
        const MAXR = 1000000;
        if (ridesCost(MAXR, ridesPerDay, scheme) <= budget + 1e-9) {
          Object.assign(details, { budget,
            ...(ridesPerDay !== undefined ? { ridesPerDay } : {}),
            ...schemeDetails(scheme), maxRidesAtLeast: MAXR,
            feeAtMax: ridesCost(MAXR, ridesPerDay, scheme),
            ...(cur ? { currency: cur } : {}) });
          lines.push(`按这个票价坐满 ${MAXR} 趟也只要 ${toolMoneyText(ridesCost(MAXR, ridesPerDay, scheme), cur)}，在预算内——上限超过这里的计算范围，不报一个假上限`);
          break;
        }
        let lo = 0, hi = MAXR;
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          if (ridesCost(mid, ridesPerDay, scheme) <= budget + 1e-9) lo = mid;
          else hi = mid - 1;
        }
        const feeAtMax = ridesCost(lo, ridesPerDay, scheme);
        const nextFee = ridesCost(lo + 1, ridesPerDay, scheme);
        Object.assign(details, { budget,
          ...(ridesPerDay !== undefined ? { ridesPerDay } : {}),
          ...schemeDetails(scheme), maxRides: lo, feeAtMax,
          leftover: budget - feeAtMax, nextRideFee: nextFee,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`最多坐 ${lo} 趟，花 ${toolMoneyText(feeAtMax, cur)}、还剩 ${toolMoneyText(budget - feeAtMax, cur)}；再多坐 1 趟要 ${toolMoneyText(nextFee, cur)}、超预算`);
        break;
      }
      case "implied": {
        const paid = ranged("paidAmount", "实付金额", 0, 10000000);
        const rides = optInt("rides", "总趟数", 0, 1000000);
        const ridesPerDay = optInt("ridesPerDay", "每天趟数", 1, 1000);
        const hasScheme = SCHEME150.some((nm) => field(nm) !== undefined);
        if (rides !== undefined && hasScheme)
          bad(`op=implied （实付反推） takes paidAmount + rides （反推折合每趟） or paidAmount + a fare scheme （反推趟数）, not both — with rides and a scheme that is op=fare （通勤成本）; nothing was done`);
        if (rides !== undefined) {
          if (ridesPerDay !== undefined)
            bad(`ridesPerDay （每天趟数） with paidAmount + rides has nothing to price — drop it, or give a fare scheme to invert; nothing was done`);
          if (rides <= 0)
            bad(`rides （总趟数） must be above 0 to divide a paid amount by it; nothing was done`);
          Object.assign(details, { paidAmount: paid, rides,
            effectivePerRide: paid / rides,
            ...(cur ? { currency: cur } : {}) });
          lines.push(`共 ${rides} 趟，实付 ${toolMoneyText(paid, cur)}，折合每趟 ${toolMoneyText(paid / rides, cur)}`);
          lines.push("（只凭实付与趟数分不开是折扣、每日/每月封顶还是月卡在起作用；给票价口径可反推实际趟数）");
        } else if (hasScheme) {
          const scheme = schemeOf("", "");
          needShapeForCap(scheme, "", "", ridesPerDay);
          if (scheme.roundTo !== undefined)
            bad(`roundTo （取整到） given — a rounded paid amount cannot be inverted into an exact ride count; drop roundTo or use op=fare to price a known ride count; nothing was done`);
          if (scheme.effFare <= 0)
            bad(`farePerRide （单程票价） at the given payRate （实付比例） prices a ride at 0 — the cost does not grow with rides, so no ride count can be implied from the paid amount; nothing was done`);
          Object.assign(details, { paidAmount: paid,
            ...(ridesPerDay !== undefined ? { ridesPerDay } : {}),
            ...schemeDetails(scheme),
            ...(cur ? { currency: cur } : {}) });
          lines.push(`实付 ${toolMoneyText(paid, cur)}；票价口径按你给的：${scheme.note}（按一个月的封顶口径算）`);
          if (scheme.monthlyCap !== undefined
            && Math.abs(paid - scheme.monthlyCap) <= 1e-9) {
            /* monthly-cap plateau: rides at or past the cap point */
            let lo = 0, hi = 1000000;
            while (lo < hi) {
              const mid = Math.floor((lo + hi) / 2);
              if (ridesCost(mid, ridesPerDay, scheme) >= paid - 1e-9) hi = mid;
              else lo = mid + 1;
            }
            Object.assign(details, { ridesAtLeast: lo, plateau: "monthly_cap" });
            lines.push(`实付正好是每月封顶；实际趟数至少 ${lo} 趟（封顶之后再多坐也不加钱、只能定到这个下限；假设没有未给的减免）`);
            break;
          }
          if (scheme.monthlyCap !== undefined && paid > scheme.monthlyCap + 1e-9)
            bad(`paidAmount （实付金额） ${fmt150(paid)} is above the monthlyCap （每月封顶） ${fmt150(scheme.monthlyCap)} — the figures do not add up (the scheme may differ); nothing was done`);
          /* smallest ride count pricing at or past the paid amount */
          let lo = 0, hi = 1000000;
          if (ridesCost(hi, ridesPerDay, scheme) < paid - 1e-9)
            bad(`paidAmount （实付金额） ${fmt150(paid)} prices past 1000000 rides at this scheme — the figures do not add up (the scheme may differ); nothing was done`);
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (ridesCost(mid, ridesPerDay, scheme) >= paid - 1e-9) hi = mid;
            else lo = mid + 1;
          }
          const atLo = ridesCost(lo, ridesPerDay, scheme);
          if (Math.abs(atLo - paid) > 1e-9) {
            const below = lo > 0 ? ridesCost(lo - 1, ridesPerDay, scheme) : 0;
            bad(`paidAmount （实付金额） ${fmt150(paid)} does not price to a whole ride count at this scheme — ${lo - 1} 趟要 ${fmt150(below)}、${lo} 趟要 ${fmt150(atLo)}，实付夹在中间（可能有未给的减免或别的费用）；给 rides 可反推折合每趟； nothing was done`);
          }
          /* cap plateau: further rides at the same cost */
          let hiSame = lo;
          while (hiSame < 1000000
            && Math.abs(ridesCost(hiSame + 1, ridesPerDay, scheme) - paid) <= 1e-9)
            hiSame++;
          if (hiSame > lo) {
            Object.assign(details, { ridesFrom: lo, ridesTo: hiSame,
              plateau: "daily_cap" });
            lines.push(`实际趟数在 ${lo} 到 ${hiSame} 趟之间（每日封顶内多坐不加钱、只能定到这个区间；假设没有未给的减免）`);
          } else {
            Object.assign(details, { impliedRides: lo });
            lines.push(`反推实际 ${lo} 趟（假设没有未给的减免；回代 op=fare 应得实付数）`);
          }
        } else {
          bad(`op=implied （实付反推） needs paidAmount plus rides （反推折合每趟）, or paidAmount plus a fare scheme with farePerRide （反推趟数）; nothing was done`);
        }
        break;
      }
      case "months": {
        const vv = field("months");
        if (!Array.isArray(vv) || vv.length < 1 || vv.length > 200)
          bad(`op=months （多月通勤） needs months like [["1月",44],["2月",2,22]] （标签，每月趟数，或标签，每天趟数，天数） with at least 1 row, got ${showVal(vv)}; nothing was done`);
        const scheme = schemeOf("", "");
        const passPrice = optRanged("passPrice", "月卡价格", 0, 10000000);
        const labels: string[] = [];
        const totals: number[] = [];
        const ridesEach: number[] = [];
        let totalRides = 0, totalFare = 0;
        for (const [i, rawRow] of (vv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)
            || typeof row[0] !== "string")
            bad(`months row ${i + 1} must be [标签，每月趟数] or [标签，每天趟数，天数]; nothing was done`);
          const label = toolShortLabel(row[0], `months row ${i + 1} 标签`);
          let total: number, rowRides: number;
          if (row.length === 2) {
            if (scheme.dailyCap !== undefined)
              bad(`months row ${i + 1} gives a bare ride count but dailyCap （每日封顶） is given — how the rides spread over days decides whether the cap bites; use [标签，每天趟数，天数] rows; nothing was done`);
            if (scheme.monthlyCap !== undefined)
              bad(`months row ${i + 1} gives a bare ride count but monthlyCap （每月封顶） is given — use [标签，每天趟数，天数] rows so the month shape is known; nothing was done`);
            rowRides = numIn(row[1], `months row ${i + 1} 趟数`, 0, 1000000);
            if (!Number.isInteger(rowRides))
              bad(`months row ${i + 1} 趟数 must be a whole number; nothing was done`);
            total = rounded(rowRides * scheme.effFare, scheme);
          } else {
            const rpd = numIn(row[1], `months row ${i + 1} 每天趟数`, 1, 1000);
            const dys = numIn(row[2], `months row ${i + 1} 天数`, 1, 3660);
            if (!Number.isInteger(rpd) || !Number.isInteger(dys))
              bad(`months row ${i + 1} 每天趟数/天数 must be whole numbers; nothing was done`);
            rowRides = rpd * dys;
            total = periodCost(rpd, dys, scheme).total;
          }
          labels.push(label);
          totals.push(total);
          ridesEach.push(rowRides);
          totalRides += rowRides;
          totalFare += total;
        }
        Object.assign(details, { monthCount: labels.length, labels, ridesEach,
          totalsEach: totals, totalRides, totalFare,
          avgFare: totalFare / labels.length, maxFare: Math.max(...totals),
          ...schemeDetails(scheme),
          ...(passPrice !== undefined ? { passPrice,
            passTotal: passPrice * labels.length,
            mixedTotal: totals.reduce((acc, t) => acc + Math.min(t, passPrice), 0) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`共 ${labels.length} 个月、合计 ${totalRides} 趟；票价口径按你给的：${scheme.note}（每日/每月封顶每月重新起算，月卡没用完的价值不结转到下月、这里逐月算）`);
        lines.push(labels.map((lb, i) =>
          `${safeEcho(lb)} ${toolMoneyText(totals[i]!, cur)}`).join("；"));
        lines.push(`按次付总价 ${toolMoneyText(totalFare, cur)}，平均每月 ${toolMoneyText(totalFare / labels.length, cur)}，最贵一个月 ${toolMoneyText(Math.max(...totals), cur)}`);
        if (passPrice !== undefined)
          lines.push(`月卡每月 ${toolMoneyText(passPrice, cur)}：全买月卡共 ${toolMoneyText(passPrice * labels.length, cur)}，逐月在按次与月卡里取便宜的共 ${toolMoneyText(totals.reduce((acc, t) => acc + Math.min(t, passPrice), 0), cur)}（哪几个月买月卡由你定，这里只算数）`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（单程票价/实付比例/每日封顶/每月封顶/月卡价格一律由你给，不内置任何城市的票价制度、不查票价；"
      + "只算数，不建议买哪张卡；打车费是 taxi_calc、停车费是 parking_calc、话费套餐是 telecom_calc、裸比例是 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "transit_calc",
    description: "Deterministic public-transit / commute fare maths — never work out discount, daily/monthly cap or pass break-even arithmetic in your head （公交地铁 通勤成本 单程票价 实付比例 每日封顶 每月封顶 方案对比 月卡划算 预算能坐多少 实付反推 多月通勤）. No city's fare system built in: no customary single fare, discount rate, transfer rule, cap or pass price is ever defaulted. farePerRide is always required (0 allowed); payRate is the fraction actually paid (8折 = 0.8, 0..1), absent = full fare, stated; a dailyCap only prices against a rides-per-day shape and a bare total ride count with a cap refuses (how rides spread over days is not guessed), a monthlyCap likewise needs a one-period shape. Order: fare x payRate x rides per day, then daily cap, then x days, then monthly cap, then optional rounding to roundTo. op=fare rides, or ridesPerDay + days, + scheme (+people) -> commute cost with effective per-ride rate and per-person split to the cent. op=compare ridesPerDay + days + option A scheme fields (farePerRideA...) + option B scheme fields -> each cost, cheaper scheme, and where the cheaper one flips scanning days 1..31 at the given rides per day (stated). op=pass passPrice + farePerRide (+payRate, +expectedRides) -> break-even rides per month at the effective single fare (daily caps/transfer discounts not built into it, stated) and, only if expected rides given, whether the pass pays. op=budget budget + scheme (+ridesPerDay) -> maximum rides that fit, verified by the next ride exceeding; a budget reaching the monthly cap has no maximum and that is said. op=implied paidAmount + rides -> effective per-ride rate (discount/caps/pass cannot be separated from a total and that is said); or paidAmount + scheme -> the exact ride count, the cap-plateau interval it must lie in, or a refusal when no ride count prices to the paid amount. op=months months [[label,rides] or [label,ridesPerDay,days],...] + scheme (+passPrice) -> each month (caps reset monthly, unused pass value does not roll over, stated), total, average, and pass/mixed totals. Missing op inferred only from an unambiguous field set. Taxi taxi_calc, parking parking_calc, mobile plan telecom_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC150).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "fare 通勤成本， compare 方案对比， pass 月卡划算， budget 预算能坐多少， implied 实付反推， months 多月通勤 (inferred from an unambiguous field set only)",
            rides: "total rides in the period （总趟数）; with a daily/monthly cap use ridesPerDay + days instead",
            ridesPerDay: "rides per day （每天趟数）; required with days and with dailyCap",
            days: "days ridden in the period （天数）; required with ridesPerDay",
            farePerRide: "single-ride fare （单程票价）; always required, may be 0",
            payRate: "fraction actually paid, 8折 = 0.8, range 0..1 （实付比例）; absent = full fare",
            dailyCap: "daily fare cap （每日封顶）; requires a rides-per-day shape",
            monthlyCap: "monthly fare cap （每月封顶）; requires a one-period shape",
            roundTo: "rounding step applied last, e.g. 1 （取整到）; absent = no rounding",
            people: "headcount to split the cost among （分摊人数）",
            passPrice: "monthly pass price （月卡价格） for op=pass/months",
            expectedRides: "expected rides this month （预计趟数）; absent = break-even only, no verdict",
            budget: "commute budget （通勤预算） for op=budget",
            paidAmount: "amount actually paid （实付金额） for op=implied",
            months: "rows [[label,rides] or [label,ridesPerDay,days],...] （每月记录） for op=months",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? (name.endsWith("A") ? `Option A scheme field ${name} (same meaning as ${name.slice(0, -1)})`
            : name.endsWith("B") ? `Option B scheme field ${name} (same meaning as ${name.slice(0, -1)})` : name),
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, transitCalc);
}
