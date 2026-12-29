// loop147 capability batch: parking_calc — deterministic parking-fee
// arithmetic （停车费 停车场对比 月卡划算 封顶 免费时长 首段价
// 计费单位 预算能停多久 实付反推 多次停车） — zero new
// dependencies, no credentials/cost/network, read-only (returns
// text, writes no file).
// Gap evidence: the 177-tool catalog prices electricity/fuel
// (energy_calc), rent (rent_calc), deals (deal_calc), dining
// bills (bill_calc) and shipping (shipping_calc), but nothing
// knows a parking tariff: grep 停车 in every tool source is zero
// hits. "5 块一小时停了 3 小时 20 分多少钱" / "首小时 10 块之后
// 每半小时 2 块、免费 15 分钟、一天封顶 40，停两天多少" /
// "A 场 6 块一小时封顶 30、B 场 4 块一小时没封顶，停多久 B
// 反而贵" / "月卡 400、单次 25，一个月停几次才划算" / "预算
// 50 按这个价能停多久" / "停了 4 小时付了 38，折合每小时
// 多少、是不是封顶了" fall back to the model doing ceil-to-unit,
// free-minute, first-period and per-period cap arithmetic in its
// head, where one slip is money argued over at the exit gate.
// Rules (stated in results): NO parking tariff rule is built in —
// no customary hourly rate, free minutes, cap, billing unit or
// days-in-month is ever defaulted or looked up. The rate form
// must be stated: ratePerUnit with unitMinutes (charged per
// started unit, ceil) xor ratePerMinute (exact pro-rata); a
// per-unit rate without its unit minutes refuses instead of
// guessing "per hour". Free minutes / first-period price / cap
// the user did not mention are absent (0 / none) and said so,
// which is absence, not a built-in rule. A cap needs its period
// minutes (capPeriodMinutes) — "daily" is not guessed — and
// applies per consecutive period block from entry, stated, not
// per calendar day; free minutes and the first-period price
// apply once at entry, not again in later cap blocks, stated.
// Clock times: end at or before start refuses unless
// overnight=true states the exit is next day. Monthly break-even
// never assumes how many days a month has; without
// visitsPerMonth it reports the break-even count only. An
// implied rate from a paid total cannot separate a cap or
// first-period price from the unit rate and the result says so.
// Unknown/credential-shaped/unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no advice on where to park.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolShortLabel, toolCurrencyLabel, toolMoneyText, toolAllocateCents as allocateCents, toolClockMinutes, toolBoolArg, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt147(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

const PLAN147 = ["ratePerUnit", "unitMinutes", "ratePerMinute", "freeMinutes",
  "firstMinutes", "firstFee", "capAmount", "capPeriodMinutes"];
const DUR147 = ["durationMinutes", "startTime", "endTime", "overnight"];
const lotFields147 = (s: string): string[] =>
  [`lot${s}Name`, ...PLAN147.map((n) => `${n}${s}`)];
interface OpDef147 { zh: string; fields: string[] }
const OPS147: Record<string, OpDef147> = {
  fee: { zh: "停车费", fields: [...DUR147, ...PLAN147, "people", "currency"] },
  compare: { zh: "停车场对比", fields: [...DUR147, ...lotFields147("A"), ...lotFields147("B"), "currency"] },
  monthly: { zh: "月卡划算", fields: ["monthlyFee", "perVisitFee", "visitsPerMonth", "currency"] },
  budget: { zh: "预算能停多久", fields: ["budget", ...PLAN147, "currency"] },
  implied: { zh: "实付反推", fields: ["paidAmount", ...DUR147, "ratePerUnit", "unitMinutes", "ratePerMinute", "freeMinutes", "currency"] },
  visits: { zh: "多次停车", fields: ["visits", ...PLAN147, "currency"] },
};
const OP_ALIAS147: Record<string, string> = {
  fee: "fee", parking_fee: "fee", "停车费": "fee", "停车多少钱": "fee", "停车收费": "fee",
  compare: "compare", "停车场对比": "compare", "哪个停车场便宜": "compare", "对比停车场": "compare",
  monthly: "monthly", monthly_pass: "monthly", "月卡划算": "monthly", "月卡": "monthly", "包月划算": "monthly",
  budget: "budget", "预算能停多久": "budget", "能停多久": "budget", "预算反推时长": "budget",
  implied: "implied", reverse: "implied", "实付反推": "implied", "折合每小时": "implied", "反推单价": "implied",
  visits: "visits", "多次停车": "visits", "一周停车费": "visits", "多次停车总价": "visits",
};

const SPEC147: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  durationMinutes: ["durationMinutes", "停车时长分钟", "时长分钟"],
  startTime: ["startTime", "入场时间", "开始时间"],
  endTime: ["endTime", "出场时间", "结束时间"],
  overnight: ["overnight", "跨夜", "次日出场"],
  ratePerUnit: ["ratePerUnit", "每单位费率", "单位价格"],
  unitMinutes: ["unitMinutes", "计费单位分钟", "单位分钟"],
  ratePerMinute: ["ratePerMinute", "每分钟费率"],
  freeMinutes: ["freeMinutes", "免费分钟", "免费时长分钟"],
  firstMinutes: ["firstMinutes", "首段分钟", "首段时长分钟"],
  firstFee: ["firstFee", "首段费用", "首段价格"],
  capAmount: ["capAmount", "封顶金额", "封顶价"],
  capPeriodMinutes: ["capPeriodMinutes", "封顶周期分钟"],
  people: ["people", "人数", "分摊人数"],
  monthlyFee: ["monthlyFee", "月卡费", "包月费"],
  perVisitFee: ["perVisitFee", "每次费用", "单次费用"],
  visitsPerMonth: ["visitsPerMonth", "每月次数", "月停次数"],
  budget: ["budget", "停车预算", "预算"],
  paidAmount: ["paidAmount", "实付金额", "已付停车费"],
  visits: ["visits", "停车记录", "每次时长"],
  currency: ["currency", "币种", "货币"],
};
for (const s of ["A", "B"]) {
  SPEC147[`lot${s}Name`] = [`lot${s}Name`, `停车场${s}名称`];
  for (const n of PLAN147) SPEC147[`${n}${s}`] = [`${n}${s}`];
}

export function registerCapability147Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const parkingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC147, "parking_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC147, name, "parking_calc", "json");
    const present = Object.keys(SPEC147).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS147[key] ?? OP_ALIAS147[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS147).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (fuel/electricity maths is energy_calc, dining bills are bill_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("monthlyFee", "perVisitFee", "visitsPerMonth") && subset(OPS147.monthly!.fields)) op = "monthly";
      else if (has("visits") && subset(OPS147.visits!.fields)) op = "visits";
      else if (has("budget") && subset(OPS147.budget!.fields)) op = "budget";
      else if (has("paidAmount") && subset(OPS147.implied!.fields)) op = "implied";
      else if (dims.some((nm) => /[AB]$/.test(nm) && nm !== "op") && subset(OPS147.compare!.fields)) op = "compare";
      else if (has(...DUR147, ...PLAN147, "people") && subset(OPS147.fee!.fields)) op = "fee";
      if (!op)
        bad(`parking_calc needs op （类型，如 停车费/停车场对比/月卡划算/预算能停多久/实付反推/多次停车） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS147[op!]!.zh}）`;
    }
    const def = OPS147[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt147(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };

    /* a tariff plan: every number is the user's; absent free /
       first-period / cap means none and is said so. The rate
       form must be stated — per-unit needs its unit minutes. */
    interface Plan147 {
      ratePerUnit?: number; unitMinutes?: number; ratePerMinute?: number;
      freeMinutes: number; firstMinutes?: number; firstFee?: number;
      capAmount?: number; capPeriodMinutes?: number; note: string;
    }
    const planOf = (suffix: string, label: string): Plan147 => {
      const f = (n: string): string => `${n}${suffix}`;
      const hasUnit = field(f("ratePerUnit")) !== undefined;
      const hasUnitMin = field(f("unitMinutes")) !== undefined;
      const hasPerMin = field(f("ratePerMinute")) !== undefined;
      if (hasUnit && !hasUnitMin)
        bad(`${f("ratePerUnit")} （每单位费率${label}） needs ${f("unitMinutes")} （计费单位分钟，如 60=按小时、30=按半小时） — which unit the rate is per is the lot's rule and is not guessed; nothing was done`);
      if (!hasUnit && hasUnitMin)
        bad(`${f("unitMinutes")} （计费单位分钟${label}） only applies with ${f("ratePerUnit")} （每单位费率）; give the rate or remove the unit; nothing was done`);
      if (hasUnit && hasPerMin)
        bad(`give exactly one rate form${label}: ${f("ratePerUnit")}+${f("unitMinutes")} （按单位向上取整） or ${f("ratePerMinute")} （按分钟比例）, not both; nothing was done`);
      if (!hasUnit && !hasPerMin)
        bad(`op=${op} (${def.zh}) needs a rate${label}: ${f("ratePerUnit")}+${f("unitMinutes")} （如 5 元/60 分钟） or ${f("ratePerMinute")} （每分钟费率） — no customary parking rate is built in; nothing was done`);
      const ratePerUnit = hasUnit ? ranged(f("ratePerUnit"), `每单位费率${label}`, 0, 1000000) : undefined;
      const unitMinutes = hasUnitMin ? ranged(f("unitMinutes"), `计费单位分钟${label}`, 0, 10080, true) : undefined;
      const ratePerMinute = hasPerMin ? ranged(f("ratePerMinute"), `每分钟费率${label}`, 0, 100000) : undefined;
      const freeMinutes = optRanged(f("freeMinutes"), `免费分钟${label}`, 0, 100000) ?? 0;
      const hasFirstMin = field(f("firstMinutes")) !== undefined;
      const hasFirstFee = field(f("firstFee")) !== undefined;
      if (hasFirstMin !== hasFirstFee)
        bad(`${f("firstMinutes")} （首段分钟${label}） and ${f("firstFee")} （首段费用${label}） must come together — a first-period price needs both its length and its price; nothing was done`);
      const firstMinutes = hasFirstMin ? ranged(f("firstMinutes"), `首段分钟${label}`, 0, 10080, true) : undefined;
      const firstFee = hasFirstFee ? ranged(f("firstFee"), `首段费用${label}`, 0, 1000000) : undefined;
      const hasCap = field(f("capAmount")) !== undefined;
      const hasCapPeriod = field(f("capPeriodMinutes")) !== undefined;
      if (hasCap && !hasCapPeriod)
        bad(`${f("capAmount")} （封顶金额${label}） needs ${f("capPeriodMinutes")} （封顶周期分钟，如 1440=每 24 小时） — whether the cap is per day or per stay is the lot's rule and is not guessed; nothing was done`);
      if (!hasCap && hasCapPeriod)
        bad(`${f("capPeriodMinutes")} （封顶周期分钟${label}） only applies with ${f("capAmount")} （封顶金额）; give the cap or remove the period; nothing was done`);
      const capAmount = hasCap ? ranged(f("capAmount"), `封顶金额${label}`, 0, 1000000, true) : undefined;
      const capPeriodMinutes = hasCapPeriod ? ranged(f("capPeriodMinutes"), `封顶周期分钟${label}`, 0, 525600, true) : undefined;
      const parts: string[] = [hasUnit
        ? `每 ${fmt147(unitMinutes!)} 分钟 ${fmt147(ratePerUnit!)}（不足一个单位按一个单位计）`
        : `每分钟 ${fmt147(ratePerMinute!)}（按分钟比例）`];
      parts.push(field(f("freeMinutes")) !== undefined
        ? `免费 ${fmt147(freeMinutes)} 分钟` : "未给免费时长、按 0 计（不是内置免费时长，是你没给这项）");
      if (hasFirstMin) parts.push(`首段 ${fmt147(firstMinutes!)} 分钟一口价 ${fmt147(firstFee!)}、之后按上面费率`);
      parts.push(hasCap
        ? `每 ${fmt147(capPeriodMinutes!)} 分钟封顶 ${fmt147(capAmount!)}（自入场起连续分段、不是按自然日；免费与首段价只在入场时算一次，后续分段不再重复）`
        : "未给封顶、按不封顶计（不是内置封顶，是你没给这项）");
      return {
        ...(ratePerUnit !== undefined ? { ratePerUnit } : {}),
        ...(unitMinutes !== undefined ? { unitMinutes } : {}),
        ...(ratePerMinute !== undefined ? { ratePerMinute } : {}),
        freeMinutes,
        ...(firstMinutes !== undefined ? { firstMinutes, firstFee: firstFee! } : {}),
        ...(capAmount !== undefined ? { capAmount, capPeriodMinutes: capPeriodMinutes! } : {}),
        note: parts.join("；"),
      };
    };
    const planDetails = (p: Plan147): Record<string, unknown> => ({
      ...(p.ratePerUnit !== undefined ? { ratePerUnit: p.ratePerUnit, unitMinutes: p.unitMinutes } : {}),
      ...(p.ratePerMinute !== undefined ? { ratePerMinute: p.ratePerMinute } : {}),
      freeMinutes: p.freeMinutes,
      ...(p.firstMinutes !== undefined ? { firstMinutes: p.firstMinutes, firstFee: p.firstFee } : {}),
      ...(p.capAmount !== undefined ? { capAmount: p.capAmount, capPeriodMinutes: p.capPeriodMinutes } : {}),
    });
    /* fee for a stay: free + first-period once at entry; with a
       cap, consecutive period blocks from entry are each capped
       (later blocks get no free/first again). Monotone in minutes. */
    const feeOf = (duration: number, p: Plan147): { fee: number; rawFee: number; billable: number; units?: number; capped: boolean } => {
      const rateFor = (mins: number): { amt: number; units?: number } => {
        if (mins <= 0) return { amt: 0, ...(p.unitMinutes !== undefined ? { units: 0 } : {}) };
        if (p.unitMinutes !== undefined) {
          const units = Math.ceil(mins / p.unitMinutes - 1e-9);
          return { amt: units * p.ratePerUnit!, units };
        }
        return { amt: mins * p.ratePerMinute! };
      };
      const firstBlock = (blockLen: number): { amt: number; units?: number } => {
        const billable = Math.max(0, blockLen - p.freeMinutes);
        if (billable <= 0) return { amt: 0, ...(p.unitMinutes !== undefined ? { units: 0 } : {}) };
        if (p.firstMinutes !== undefined) {
          const rest = rateFor(Math.max(0, billable - p.firstMinutes));
          return { amt: p.firstFee! + rest.amt, ...(rest.units !== undefined ? { units: rest.units } : {}) };
        }
        return rateFor(billable);
      };
      const billable = Math.max(0, duration - p.freeMinutes);
      if (p.capAmount === undefined) {
        const r = firstBlock(duration);
        return { fee: r.amt, rawFee: r.amt, billable, ...(r.units !== undefined ? { units: r.units } : {}), capped: false };
      }
      let fee = 0, rawFee = 0, units = 0, capped = false, left = duration, first = true;
      while (left > 0) {
        const blockLen = Math.min(left, p.capPeriodMinutes!);
        const r = first ? firstBlock(blockLen) : rateFor(blockLen);
        rawFee += r.amt;
        if (r.units !== undefined) units += r.units;
        if (r.amt > p.capAmount) capped = true;
        fee += Math.min(r.amt, p.capAmount);
        left -= blockLen;
        first = false;
      }
      return { fee, rawFee, billable, ...(p.unitMinutes !== undefined ? { units } : {}), capped };
    };
    /* duration: minutes, or entry/exit clock times (overnight stated) */
    const durationOf = (): { minutes: number; note: string } => {
      const hasDur = field("durationMinutes") !== undefined;
      const hasStart = field("startTime") !== undefined;
      const hasEnd = field("endTime") !== undefined;
      const overnight = toolBoolArg(field("overnight"), "overnight （跨夜）", { zh: true });
      if (hasDur && (hasStart || hasEnd))
        bad(`give exactly one duration form: durationMinutes （停车时长分钟） or startTime+endTime （入场/出场时间）, not both; nothing was done`);
      if (hasDur) {
        if (overnight !== undefined)
          bad(`overnight （跨夜） only applies with startTime+endTime clock times; remove overnight or give the clock times; nothing was done`);
        const minutes = ranged("durationMinutes", "停车时长分钟", 0, 525600, true);
        return { minutes, note: `停 ${fmt147(minutes)} 分钟（${fmt147(minutes / 60)} 小时）` };
      }
      if (!hasStart || !hasEnd)
        bad(`op=${op} (${def.zh}) needs durationMinutes （停车时长分钟） or startTime+endTime （入场/出场时间，如 "09:30" 到 "12:50"）; nothing was done`);
      const start = toolClockMinutes(field("startTime"), "startTime （入场时间）", false, '"09:30"');
      let end = toolClockMinutes(field("endTime"), "endTime （出场时间）", true, '"12:50" or "24:00"');
      if (overnight === true) end += 1440;
      else if (end <= start)
        bad(`endTime （出场时间） is not after startTime （入场时间） — if the exit is next day state overnight=true （跨夜）, otherwise fix the times; a same-time exit is not guessed as 0 or 24 hours; nothing was done`);
      const minutes = end - start;
      if (minutes > 525600)
        bad(`duration from startTime to endTime is ${fmt147(minutes)} minutes, above the 525600-minute (365-day) limit here; nothing was done`);
      return { minutes, note: `${safeEcho(field("startTime"))} 入场、${safeEcho(field("endTime"))} 出场${overnight === true ? "（次日）" : ""}，停 ${fmt147(minutes)} 分钟（${fmt147(minutes / 60)} 小时）` };
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "fee": {
        const dur = durationOf();
        const plan = planOf("", "");
        const r = feeOf(dur.minutes, plan);
        const people = optInt("people", "人数", 1, 1000);
        Object.assign(details, { durationMinutes: dur.minutes, ...planDetails(plan),
          billableMinutes: r.billable, ...(r.units !== undefined ? { units: r.units } : {}),
          fee: r.fee, rawFee: r.rawFee, capped: r.capped,
          ...(people !== undefined ? { people, perPersonExact: r.fee / people,
            sharesRounded: allocateCents(r.fee, Array(people).fill(1)) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`${dur.note}；计费口径按你给的：${plan.note}`);
        lines.push(`扣免费后计费 ${fmt147(r.billable)} 分钟${r.units !== undefined ? `，合 ${fmt147(r.units)} 个计费单位` : ""}，停车费 ${toolMoneyText(r.fee, cur)}${r.capped ? `（未封顶本应 ${toolMoneyText(r.rawFee, cur)}，已按封顶计）` : ""}`);
        if (people !== undefined && people > 1)
          lines.push(`${people} 人分摊人均 ${toolMoneyText(r.fee / people, cur)}（分配到分：${(details.sharesRounded as number[]).map((v) => toolMoneyText(v, cur)).join(" / ")}）`);
        break;
      }
      case "compare": {
        const dur = durationOf();
        const nameA = field("lotAName") !== undefined ? toolShortLabel(field("lotAName"), "lotAName") : "A场";
        const nameB = field("lotBName") !== undefined ? toolShortLabel(field("lotBName"), "lotBName") : "B场";
        const planA = planOf("A", "（A场）");
        const planB = planOf("B", "（B场）");
        const feeA = feeOf(dur.minutes, planA).fee;
        const feeB = feeOf(dur.minutes, planB).fee;
        const cheaper = Math.abs(feeA - feeB) <= 1e-9 ? "tie" : feeA < feeB ? "A" : "B";
        /* crossover scan, whole minutes up to 7 days: where the
           cheaper lot flips (beyond the horizon nothing is claimed) */
        const flips: { minute: number; cheaper: string }[] = [];
        let prevSign = 0;
        for (let m = 1; m <= 10080; m++) {
          const d = feeOf(m, planA).fee - feeOf(m, planB).fee;
          const sign = Math.abs(d) <= 1e-9 ? 0 : d < 0 ? -1 : 1;
          if (sign !== 0) {
            if (prevSign !== 0 && sign !== prevSign)
              flips.push({ minute: m, cheaper: sign < 0 ? "A" : "B" });
            prevSign = sign;
          }
        }
        Object.assign(details, { durationMinutes: dur.minutes,
          lotAName: nameA, lotBName: nameB, planA: planDetails(planA), planB: planDetails(planB),
          feeA, feeB, cheaper, diff: Math.abs(feeA - feeB),
          flips: flips.slice(0, 20), flipCount: flips.length, scanMinutes: 10080,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`${dur.note}`);
        lines.push(`${safeEcho(nameA)}：${planA.note} → ${toolMoneyText(feeA, cur)}`);
        lines.push(`${safeEcho(nameB)}：${planB.note} → ${toolMoneyText(feeB, cur)}`);
        lines.push(cheaper === "tie"
          ? `停这个时长两边一样，都是 ${toolMoneyText(feeA, cur)}`
          : `停这个时长 ${safeEcho(cheaper === "A" ? nameA : nameB)} 便宜 ${toolMoneyText(Math.abs(feeA - feeB), cur)}`);
        lines.push(flips.length
          ? `（按整分钟扫到 7 天：${flips.slice(0, 5).map((fl) => `停到 ${fmt147(fl.minute)} 分钟（${fmt147(fl.minute / 60)} 小时）起 ${safeEcho(fl.cheaper === "A" ? nameA : nameB)} 开始更便宜`).join("；")}${flips.length > 5 ? `；共翻转 ${flips.length} 次` : ""}；7 天以外不下结论）`
          : "（按整分钟扫到 7 天，便宜的一边没有翻转过；7 天以外不下结论）");
        break;
      }
      case "monthly": {
        const monthlyFee = ranged("monthlyFee", "月卡费", 0, 1000000, true);
        const perVisitFee = ranged("perVisitFee", "每次费用", 0, 1000000, true);
        const breakeven = monthlyFee / perVisitFee;
        const visitsToBeat = Math.floor(breakeven + 1e-9) + 1;
        const equalVisits = Math.abs(breakeven - Math.round(breakeven)) <= 1e-9
          ? Math.round(breakeven) : undefined;
        const visitsPerMonth = optInt("visitsPerMonth", "每月次数", 0, 1000);
        Object.assign(details, { monthlyFee, perVisitFee,
          breakevenVisits: breakeven, visitsToBeat,
          ...(equalVisits !== undefined ? { equalVisits } : {}),
          ...(visitsPerMonth !== undefined ? { visitsPerMonth,
            payAsYouGo: visitsPerMonth * perVisitFee,
            diff: visitsPerMonth * perVisitFee - monthlyFee,
            verdict: visitsPerMonth * perVisitFee > monthlyFee ? "monthly"
              : visitsPerMonth * perVisitFee < monthlyFee ? "pay_as_you_go" : "tie" } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`月卡 ${toolMoneyText(monthlyFee, cur)}、单次 ${toolMoneyText(perVisitFee, cur)}：每月停 ${fmt147(breakeven)} 次正好回本${equalVisits !== undefined ? `（停 ${equalVisits} 次两边一样）` : ""}，停到 ${visitsToBeat} 次起月卡开始更便宜`);
        if (visitsPerMonth !== undefined) {
          const payg = visitsPerMonth * perVisitFee;
          lines.push(`按你给的每月 ${visitsPerMonth} 次：单次付共 ${toolMoneyText(payg, cur)}，${payg > monthlyFee ? `月卡省 ${toolMoneyText(payg - monthlyFee, cur)}` : payg < monthlyFee ? `单次付省 ${toolMoneyText(monthlyFee - payg, cur)}，月卡不划算` : "两边一样"}`);
        } else {
          lines.push("（未给每月次数，只报回本次数、不判划不划算；每月按几天算由你定，这里不内置天数）");
        }
        break;
      }
      case "budget": {
        const budget = ranged("budget", "停车预算", 0, 1000000);
        const plan = planOf("", "");
        const marginal = plan.ratePerUnit ?? plan.ratePerMinute!;
        if (marginal <= 0)
          bad(`the rate given is 0 — at a zero marginal rate the fee never grows past the first-period price, so there is no maximum stay to compute; nothing was done`);
        const MAXM = 5256000; /* 10 years of minutes */
        if (feeOf(MAXM, plan).fee <= budget) {
          Object.assign(details, { budget, ...planDetails(plan),
            maxMinutesAtLeast: MAXM, feeAtMax: feeOf(MAXM, plan).fee,
            ...(cur ? { currency: cur } : {}) });
          lines.push(`预算 ${toolMoneyText(budget, cur)}；计费口径按你给的：${plan.note}`);
          lines.push(`按这个价停满 10 年（${MAXM} 分钟）也只要 ${toolMoneyText(feeOf(MAXM, plan).fee, cur)}，在预算内——上限超过这里的计算范围，不报一个假上限`);
          break;
        }
        let lo = 0, hi = MAXM;
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          if (feeOf(mid, plan).fee <= budget) lo = mid; else hi = mid - 1;
        }
        const feeAtMax = feeOf(lo, plan).fee;
        const nextFee = feeOf(lo + 1, plan).fee;
        Object.assign(details, { budget, ...planDetails(plan),
          maxMinutes: lo, maxHours: lo / 60, feeAtMax, nextMinuteFee: nextFee,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`预算 ${toolMoneyText(budget, cur)}；计费口径按你给的：${plan.note}`);
        lines.push(`最多停 ${fmt147(lo)} 分钟（${fmt147(lo / 60)} 小时），停车费 ${toolMoneyText(feeAtMax, cur)}；再多停 1 分钟要 ${toolMoneyText(nextFee, cur)}、超预算（按整分钟算，含免费时长）`);
        break;
      }
      case "implied": {
        const paid = ranged("paidAmount", "实付金额", 0, 1000000);
        const freeMinutes = optRanged("freeMinutes", "免费分钟", 0, 100000) ?? 0;
        const freeNote = field("freeMinutes") !== undefined
          ? `免费 ${fmt147(freeMinutes)} 分钟按你给的` : "未给免费时长、按 0 计";
        const hasDur = field("durationMinutes") !== undefined
          || field("startTime") !== undefined || field("endTime") !== undefined;
        const hasUnitRate = field("ratePerUnit") !== undefined;
        const hasUnitMin = field("unitMinutes") !== undefined;
        const hasPerMin = field("ratePerMinute") !== undefined;
        if (hasDur && (hasUnitRate || hasPerMin))
          bad(`op=implied （实付反推） with a duration takes paidAmount + duration (plus optional unitMinutes) — with a rate as well that is op=fee （停车费）; nothing was done`);
        if (hasDur) {
          const dur = durationOf();
          const billable = Math.max(0, dur.minutes - freeMinutes);
          if (billable <= 0 && paid > 0)
            bad(`paidAmount （实付金额） ${fmt147(paid)} but the whole stay is inside the free ${fmt147(freeMinutes)} minutes — the figures do not add up (the free rule may differ); nothing was done`);
          const perHour = paid / (dur.minutes / 60);
          Object.assign(details, { paidAmount: paid, durationMinutes: dur.minutes,
            freeMinutes, billableMinutes: billable, effectivePerHour: perHour,
            ...(cur ? { currency: cur } : {}) });
          lines.push(`${dur.note}，实付 ${toolMoneyText(paid, cur)}（${freeNote}），折合每小时 ${toolMoneyText(perHour, cur)}、计费时长 ${fmt147(billable)} 分钟`);
          if (hasUnitMin) {
            const unitMinutes = ranged("unitMinutes", "计费单位分钟", 0, 10080, true);
            if (billable <= 0)
              bad(`unitMinutes （计费单位分钟） given but billable minutes are 0 — there is no unit rate to imply; nothing was done`);
            const units = Math.ceil(billable / unitMinutes - 1e-9);
            Object.assign(details, { unitMinutes, units, impliedPerUnit: paid / units });
            lines.push(`按每 ${fmt147(unitMinutes)} 分钟一个单位合 ${fmt147(units)} 个单位，反推每单位 ${toolMoneyText(paid / units, cur)}（这是假设没有封顶和首段价的反推；若有封顶，实际单位价更高、只凭实付总数分不开，这里不猜）`);
          } else {
            lines.push("（只凭实付与时长分不开是单位价、封顶还是首段价在起作用；给 unitMinutes 可反推每单位价）");
          }
        } else if (hasUnitRate || hasUnitMin) {
          if (!hasUnitRate || !hasUnitMin)
            bad(`op=implied （实付反推） by unit rate needs ratePerUnit （每单位费率） and unitMinutes （计费单位分钟） together; nothing was done`);
          const ratePerUnit = ranged("ratePerUnit", "每单位费率", 0, 1000000, true);
          const unitMinutes = ranged("unitMinutes", "计费单位分钟", 0, 10080, true);
          const unitsExact = paid / ratePerUnit;
          if (Math.abs(unitsExact - Math.round(unitsExact)) > 1e-9)
            bad(`paidAmount （实付金额） ${fmt147(paid)} is not a whole number of units at ${fmt147(ratePerUnit)} per unit (${fmt147(unitsExact)} units) — a cap, first-period price or discount may be mixed in and is not guessed; nothing was done`);
          const units = Math.round(unitsExact);
          const lo = units === 0 ? 0 : freeMinutes + (units - 1) * unitMinutes;
          const hi = freeMinutes + units * unitMinutes;
          Object.assign(details, { paidAmount: paid, ratePerUnit, unitMinutes,
            freeMinutes, units, durationOverMinutes: lo, durationUpToMinutes: hi,
            ...(cur ? { currency: cur } : {}) });
          lines.push(units === 0
            ? `实付 0（${freeNote}）：停的时长在免费 ${fmt147(freeMinutes)} 分钟以内`
            : `实付 ${toolMoneyText(paid, cur)} 按每 ${fmt147(unitMinutes)} 分钟 ${toolMoneyText(ratePerUnit, cur)} 合 ${fmt147(units)} 个单位（${freeNote}）：实际停的时长在 ${fmt147(lo)} 分钟以上、${fmt147(hi)} 分钟以内（不足一个单位按一个单位计，所以只能定到这个区间；若有封顶或首段价，这个区间不成立）`);
        } else if (hasPerMin) {
          const ratePerMinute = ranged("ratePerMinute", "每分钟费率", 0, 100000, true);
          const billable = paid / ratePerMinute;
          Object.assign(details, { paidAmount: paid, ratePerMinute, freeMinutes,
            billableMinutes: billable, durationMinutes: freeMinutes + billable,
            ...(cur ? { currency: cur } : {}) });
          lines.push(`实付 ${toolMoneyText(paid, cur)} 按每分钟 ${toolMoneyText(ratePerMinute, cur)}（${freeNote}）：计费 ${fmt147(billable)} 分钟、共停 ${fmt147(freeMinutes + billable)} 分钟（${fmt147((freeMinutes + billable) / 60)} 小时；假设没有封顶和首段价）`);
        } else {
          bad(`op=implied （实付反推） needs paidAmount plus a duration (durationMinutes or startTime+endTime), or paidAmount plus ratePerUnit+unitMinutes, or paidAmount plus ratePerMinute; nothing was done`);
        }
        break;
      }
      case "visits": {
        const vv = field("visits");
        if (!Array.isArray(vv) || vv.length < 1 || vv.length > 200)
          bad(`op=visits （多次停车） needs visits like [["周一",180],["周二",240]] （标签，每次分钟） with at least 1 row, got ${showVal(vv)}; nothing was done`);
        const plan = planOf("", "");
        const labels: string[] = [];
        const fees: number[] = [];
        const minutesEach: number[] = [];
        let totalMinutes = 0, totalFee = 0;
        for (const [i, rawRow] of (vv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string")
            bad(`visits row ${i + 1} must be [标签，每次分钟]; nothing was done`);
          const label = toolShortLabel(row[0], `visits row ${i + 1} 标签`);
          const mins = numIn(row[1], `visits row ${i + 1} 分钟`, 0, 525600, true);
          const fee = feeOf(mins, plan).fee;
          labels.push(label);
          fees.push(fee);
          minutesEach.push(mins);
          totalMinutes += mins;
          totalFee += fee;
        }
        Object.assign(details, { visitCount: labels.length, labels,
          minutesEach,
          feesEach: fees, totalMinutes, totalFee,
          avgFee: totalFee / labels.length, maxFee: Math.max(...fees),
          ...planDetails(plan), ...(cur ? { currency: cur } : {}) });
        lines.push(`共 ${labels.length} 次、合计停 ${fmt147(totalMinutes)} 分钟（${fmt147(totalMinutes / 60)} 小时）；计费口径按你给的：${plan.note}（每次进场单独算，免费/首段/封顶每次重新起算）`);
        lines.push(labels.map((lb, i) =>
          `${safeEcho(lb)} ${toolMoneyText(fees[i]!, cur)}`).join("；"));
        lines.push(`总停车费 ${toolMoneyText(totalFee, cur)}，平均每次 ${toolMoneyText(totalFee / labels.length, cur)}，最贵一次 ${toolMoneyText(Math.max(...fees), cur)}`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（费率/计费单位/免费时长/首段价/封顶与封顶周期一律由你给，不内置任何停车场或城市的收费制度、不查价；"
      + "只算数，不建议停哪；油耗电费是 energy_calc、聚餐分账是 bill_calc、裸比例是 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "parking_calc",
    description: "Deterministic parking-fee maths — never work out ceil-to-billing-unit, free minutes, first-period price or per-period caps in your head （停车费 停车场对比 月卡划算 封顶 免费时长 首段价 计费单位 预算能停多久 实付反推 多次停车）. No parking tariff rule built in: no customary rate, free minutes, cap, billing unit or days-in-month is ever defaulted. The rate form must be stated: ratePerUnit+unitMinutes (per started unit, ceil) xor ratePerMinute (exact pro-rata); a per-unit rate without unitMinutes refuses instead of guessing per-hour. Free/first-period/cap not mentioned are absent and said so; a cap needs capPeriodMinutes and applies per consecutive period block from entry (stated, not per calendar day), free and first-period apply once at entry. op=fee durationMinutes xor startTime+endTime (+overnight=true for next-day exit) + rate plan (+freeMinutes/firstMinutes+firstFee/capAmount+capPeriodMinutes, +people) -> fee, billable minutes, units, capped or not, per-person split to the cent. op=compare duration + lot A plan fields (ratePerUnitA...) + lot B plan fields -> each fee, cheaper lot, and where the cheaper lot flips scanning whole minutes to 7 days. op=monthly monthlyFee + perVisitFee (+visitsPerMonth) -> break-even visits and, only if visits given, whether the pass pays. op=budget budget + rate plan -> maximum whole minutes that fit, verified by the next minute exceeding. op=implied paidAmount + duration (+unitMinutes) -> effective per-hour and implied per-unit rate (cap vs unit rate cannot be separated from a total and that is said); or paidAmount + rate -> the duration interval it must have been. op=visits visits [[label,minutes],...] + rate plan -> each fee (free/first/cap reset per entry, stated), total and average. Missing op inferred only from an unambiguous field set. Fuel/electricity energy_calc, dining bills bill_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC147).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "fee 停车费， compare 停车场对比， monthly 月卡划算， budget 预算能停多久， implied 实付反推， visits 多次停车 (inferred from an unambiguous field set only)",
            durationMinutes: "stay length in minutes （停车时长分钟）; xor startTime+endTime",
            startTime: "entry clock time like \"09:30\" （入场时间）",
            endTime: "exit clock time like \"12:50\" or \"24:00\" （出场时间）",
            overnight: "true states the exit is next day （跨夜）; required when endTime is not after startTime",
            ratePerUnit: "price per billing unit （每单位费率）; requires unitMinutes, xor ratePerMinute",
            unitMinutes: "billing unit length in minutes, e.g. 60 per hour / 30 per half hour （计费单位分钟）",
            ratePerMinute: "exact pro-rata price per minute （每分钟费率）; xor ratePerUnit",
            freeMinutes: "free minutes at entry given by the user （免费分钟）; absent = none, stated in result",
            firstMinutes: "first-period length in minutes （首段分钟）; requires firstFee",
            firstFee: "flat price for the first period （首段费用）; requires firstMinutes",
            capAmount: "cap per period （封顶金额）; requires capPeriodMinutes",
            capPeriodMinutes: "cap period in minutes, e.g. 1440 per 24h from entry （封顶周期分钟）",
            people: "headcount to split the fee among （人数）",
            monthlyFee: "monthly pass price （月卡费）",
            perVisitFee: "pay-as-you-go price per visit （每次费用）",
            visitsPerMonth: "visits per month given by the user （每月次数）; absent = break-even only, no verdict",
            budget: "parking budget （停车预算） for op=budget",
            paidAmount: "amount actually paid （实付金额） for op=implied",
            visits: "rows [[label,minutes],...] （停车记录） for op=visits",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? (name.endsWith("A") ? `Lot A plan field ${name} (same meaning as ${name.slice(0, -1)})`
            : name.endsWith("B") ? `Lot B plan field ${name} (same meaning as ${name.slice(0, -1)})` : name),
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, parkingCalc);
}
