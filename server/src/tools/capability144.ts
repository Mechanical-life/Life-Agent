// loop144 capability batch: rent_calc — deterministic rent /
// flat-share / lease arithmetic （合租分摊 按天折算 租期总成本
// 入住首付 涨租对比 水电分摊） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no
// file).
// Gap evidence: the 174-tool catalog splits a bare amount by
// proportion (math_calc split), does loans/compound money
// (finance_calc), renovation quantities (home_calc) and work pay
// (work_calc), but nothing knows a lease: "房租 4500 三个人按
// 房间面积 18/12/10 分摊、到分且加起来还得是 4500" / "月租
// 3000 这个月住了 17 天（这个月 31 天）该付多少" / "月租 2800
// 押金一个月、中介费 1400、预付 3 个月、签 12 个月，入住先
// 掏多少、一年总共多少" / "房东从 2800 涨到 3100，剩 8 个月
// 多花多少" / "水电费 386 按各人表读数差分" fall back to the
// model doing weighted shares, cent rounding that must still sum
// to the total, proration and lease totals in its head, where one
// slip makes flatmates argue over cents.
// Rules (stated in results): NO lease convention is built in —
// deposit size, agency fee, prepaid months and the proration
// month length are always given by the user, never defaulted (no
// 押一付三， no 30-day month assumed); a missing figure refuses
// instead of assuming one. Named shares allocate to whole cents
// by largest remainder so the rounded parts sum exactly to the
// rounded total, and both the exact and the cent figure are
// shown. A share weight means whatever the user weights by
// (room area, days lived, equal = 1) and is stated as such.
// Utility allocation is by meter-reading difference; a falling
// reading refuses (meter rollover/replacement is not guessed) and
// zero total usage refuses (use split with equal weights).
// Unknown/credential-shaped/unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no lease-law, deposit-refund or
// agency-fee advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolPlainNum, toolCurrencyLabel, toolMoneyText, toolAllocateCents as allocateCents, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt144(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef144 { zh: string; fields: string[] }
const OPS144: Record<string, OpDef144> = {
  split: { zh: "合租分摊", fields: ["totalAmount", "shares", "currency"] },
  prorate: { zh: "按天折算", fields: ["monthlyRent", "occupiedDays", "startDay", "endDay", "daysInMonth", "currency"] },
  lease: { zh: "租期总成本", fields: ["monthlyRent", "months", "depositAmount", "depositMonths", "agencyFee", "monthlyUtilities", "prepaidMonths", "currency"] },
  increase: { zh: "涨租对比", fields: ["currentRent", "newRent", "increasePercent", "monthsRemaining", "currency"] },
  utility: { zh: "水电分摊", fields: ["totalAmount", "readings", "currency"] },
};
const OP_ALIAS144: Record<string, string> = {
  split: "split", rent_split: "split", flat_share: "split", "合租分摊": "split", "分摊房租": "split", "合租": "split",
  prorate: "prorate", pro_rata: "prorate", "按天折算": "prorate", "折算房租": "prorate", "住了几天": "prorate",
  lease: "lease", lease_total: "lease", "租期总成本": "lease", "入住首付": "lease", "一年房租": "lease",
  increase: "increase", rent_increase: "increase", "涨租对比": "increase", "涨租": "increase", "房租涨了": "increase",
  utility: "utility", utilities: "utility", "水电分摊": "utility", "水电费分摊": "utility", "按表分摊": "utility",
};

const SPEC144: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  totalAmount: ["totalAmount", "总金额", "房租总额", "水电费总额"],
  shares: ["shares", "分摊清单", "合租清单"],
  monthlyRent: ["monthlyRent", "月租", "每月房租"],
  occupiedDays: ["occupiedDays", "入住天数", "住了天数"],
  startDay: ["startDay", "入住日", "起始日"],
  endDay: ["endDay", "退房日", "结束日"],
  daysInMonth: ["daysInMonth", "当月天数", "这个月天数"],
  months: ["months", "租期月数", "签约月数"],
  depositAmount: ["depositAmount", "押金金额", "押金"],
  depositMonths: ["depositMonths", "押金月数"],
  agencyFee: ["agencyFee", "中介费"],
  monthlyUtilities: ["monthlyUtilities", "每月水电", "月均水电"],
  prepaidMonths: ["prepaidMonths", "预付月数", "预交月数"],
  currentRent: ["currentRent", "现房租", "原房租"],
  newRent: ["newRent", "新房租", "涨后房租"],
  increasePercent: ["increasePercent", "涨幅百分比", "涨幅"],
  monthsRemaining: ["monthsRemaining", "剩余月数", "还剩月数"],
  readings: ["readings", "表读数清单", "读数清单"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability144Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const rentCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC144, "rent_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC144, name, "rent_calc", "json");
    const present = Object.keys(SPEC144).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS144[key] ?? OP_ALIAS144[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS144).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (bare proportion split is math_calc, loans are finance_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("readings") && subset(OPS144.utility!.fields)) op = "utility";
      else if (has("shares") && subset(OPS144.split!.fields)) op = "split";
      else if (has("currentRent", "newRent", "increasePercent", "monthsRemaining") && subset(OPS144.increase!.fields)) op = "increase";
      else if (has("occupiedDays", "startDay", "endDay", "daysInMonth") && subset(OPS144.prorate!.fields)) op = "prorate";
      else if (has("months", "depositAmount", "depositMonths", "agencyFee", "monthlyUtilities", "prepaidMonths") && subset(OPS144.lease!.fields)) op = "lease";
      if (!op)
        bad(`rent_calc needs op （类型，如 合租分摊/按天折算/租期总成本/涨租对比/水电分摊） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS144[op!]!.zh}）`;
    }
    const def = OPS144[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D97 plain-num); errors never
       echo the raw string */
    const numOf = (v: unknown, name: string): number => toolPlainNum(v, name, "");
    const ranged = (name: string, zh: string, min: number, max: number, exclusiveMin = false): number => {
      const v = field(name);
      if (v === undefined) bad(`op=${op} (${def.zh}) needs ${name} (${zh}); nothing was done`);
      const n = numOf(v, name);
      if ((exclusiveMin ? n <= min : n < min) || n > max)
        bad(`${name} (${zh}) must be ${exclusiveMin ? "> " : ">= "}${fmt144(min)} and <= ${fmt144(max)}, got ${fmt144(n)}; nothing was done`);
      return n;
    };
    const optRanged = (name: string, zh: string, min: number, max: number, exclusiveMin = false): number | undefined => {
      if (field(name) === undefined) return undefined;
      return ranged(name, zh, min, max, exclusiveMin);
    };
    const numIn = (v: unknown, name: string, min: number, max: number, exclusiveMin = false): number => {
      const n = numOf(v, name);
      if ((exclusiveMin ? n <= min : n < min) || n > max)
        bad(`${name} must be ${exclusiveMin ? "> " : ">= "}${fmt144(min)} and <= ${fmt144(max)}, got ${fmt144(n)}; nothing was done`);
      return n;
    };
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt144(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };
    const moneyOf = (name: string, zh: string): number => ranged(name, zh, 0, 100000000, true);
    const optMoney = (name: string, zh: string): number | undefined =>
      optRanged(name, zh, 0, 100000000);

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "split": {
        const total = moneyOf("totalAmount", "总金额");
        const sv = field("shares");
        if (!Array.isArray(sv) || !sv.length || sv.length > 100)
          bad(`op=split （合租分摊） needs shares like [["小明",18],["小红",12],["阿强",10]] （名称，权重——权重可为房间面积/入住天数，均分都写 1), got ${showVal(sv)}; nothing was done`);
        const rows: { name?: string; weight: number }[] = [];
        for (const [i, rawRow] of (sv as unknown[]).entries()) {
          if (typeof rawRow === "number" || typeof rawRow === "string") {
            rows.push({ weight: numIn(rawRow, `shares row ${i + 1} 权重`, 0, 1000000, true) });
            continue;
          }
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string")
            bad(`shares row ${i + 1} must be [名称，权重] or a bare weight, got ${showVal(row)}; nothing was done`);
          rows.push({ name: row[0] as string, weight: numIn(row[1], `shares row ${i + 1} 权重`, 0, 1000000, true) });
        }
        const wSum = rows.reduce((s, r) => s + r.weight, 0);
        const exact = rows.map((r) => total * r.weight / wSum);
        const rounded = allocateCents(total, rows.map((r) => r.weight));
        const roundedTotal = rounded.reduce((s, v) => s + v, 0);
        Object.assign(details, { totalAmount: total, weightSum: wSum, count: rows.length,
          sharesExact: exact, sharesRounded: rounded, roundedSum: roundedTotal,
          percents: rows.map((r) => r.weight / wSum * 100),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`总金额 ${toolMoneyText(total, cur)}，${rows.length} 人按权重（面积/天数/均分=1，权重和 ${fmt144(wSum)}）分摊：`);
        lines.push(rows.map((r, i) =>
          `${r.name !== undefined ? safeEcho(r.name) : `第${i + 1}人`} 权重 ${fmt144(r.weight)}（${fmt144(r.weight / wSum * 100)}%）应付 ${toolMoneyText(rounded[i]!, cur)}`).join("；"));
        lines.push(`（已按最大余数法分配到分，各人取整后合计 ${toolMoneyText(roundedTotal, cur)}，与总额取整一致，不多不少）`);
        break;
      }
      case "prorate": {
        const rent = moneyOf("monthlyRent", "月租");
        if (field("daysInMonth") === undefined)
          bad(`op=prorate （按天折算） needs daysInMonth （当月天数） — no 30-day month is built in (give the actual days in that month, 28-31); nothing was done`);
        const daysInMonth = intOf("daysInMonth", "当月天数", 28, 31);
        const hasOccupied = field("occupiedDays") !== undefined;
        const hasSpan = field("startDay") !== undefined || field("endDay") !== undefined;
        if (hasOccupied && hasSpan)
          bad(`give occupiedDays （入住天数） or startDay+endDay （入住日+退房日，含两头）, not both — which span governs is not guessed; nothing was done`);
        let occupied: number;
        if (hasOccupied) {
          occupied = intOf("occupiedDays", "入住天数", 0, 31);
        } else if (hasSpan) {
          const start = intOf("startDay", "入住日", 1, 31);
          const end = intOf("endDay", "退房日", 1, 31);
          if (end < start)
            bad(`endDay （退房日） ${end} is before startDay （入住日） ${start} — a span crossing months is split per month, not guessed here; nothing was done`);
          if (end > daysInMonth)
            bad(`endDay （退房日） ${end} exceeds daysInMonth （当月天数） ${daysInMonth}; nothing was done`);
          occupied = end - start + 1;
        } else {
          bad(`op=prorate （按天折算） needs occupiedDays （入住天数） or startDay+endDay （入住日+退房日，含两头）; nothing was done`);
        }
        if (occupied! > daysInMonth)
          bad(`occupiedDays （入住天数） ${occupied!} exceeds daysInMonth （当月天数） ${daysInMonth}; nothing was done`);
        const daily = rent / daysInMonth;
        const due = daily * occupied!;
        const rest = rent - due;
        Object.assign(details, { monthlyRent: rent, daysInMonth, occupiedDays: occupied!,
          dailyRent: daily, dueAmount: due, remainingAmount: rest,
          remainingDays: daysInMonth - occupied!,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`月租 ${toolMoneyText(rent, cur)}，当月 ${daysInMonth} 天，日租 ${fmt144(daily)}${cur ? ` ${cur}` : ""}/天`);
        lines.push(`住 ${occupied!} 天应付 ${toolMoneyText(due, cur)}（整月余下 ${daysInMonth - occupied!} 天 ${toolMoneyText(rest, cur)}）`);
        break;
      }
      case "lease": {
        const rent = moneyOf("monthlyRent", "月租");
        const months = intOf("months", "租期月数", 1, 600);
        const hasDepositAmount = field("depositAmount") !== undefined;
        const hasDepositMonths = field("depositMonths") !== undefined;
        if (hasDepositAmount && hasDepositMonths)
          bad(`give depositAmount （押金金额） or depositMonths （押金月数）, not both — which deposit governs is not guessed; nothing was done`);
        const deposit = hasDepositAmount ? optMoney("depositAmount", "押金金额")!
          : hasDepositMonths ? rent * ranged("depositMonths", "押金月数", 0, 120, true)
          : undefined;
        const agency = optMoney("agencyFee", "中介费");
        const utilities = optMoney("monthlyUtilities", "每月水电");
        const prepaid = optInt("prepaidMonths", "预付月数", 0, 600);
        if (prepaid !== undefined && prepaid > months)
          bad(`prepaidMonths （预付月数） ${prepaid} exceeds months （租期月数） ${months}; nothing was done`);
        const rentTotal = rent * months;
        const utilitiesTotal = utilities === undefined ? undefined : utilities * months;
        const cashOut = rentTotal + (utilitiesTotal ?? 0) + (deposit ?? 0) + (agency ?? 0);
        const upfront = prepaid === undefined ? undefined
          : (deposit ?? 0) + (agency ?? 0) + rent * prepaid;
        Object.assign(details, { monthlyRent: rent, months, rentTotal,
          ...(deposit !== undefined ? { depositAmount: deposit } : {}),
          ...(agency !== undefined ? { agencyFee: agency } : {}),
          ...(utilities !== undefined ? { monthlyUtilities: utilities, utilitiesTotal } : {}),
          ...(prepaid !== undefined ? { prepaidMonths: prepaid, upfrontDue: upfront } : {}),
          totalCashOut: cashOut,
          ...(deposit !== undefined ? { totalExcludingDeposit: cashOut - deposit } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`月租 ${toolMoneyText(rent, cur)} x ${months} 个月，房租合计 ${toolMoneyText(rentTotal, cur)}`
          + (utilities !== undefined ? `，每月水电 ${toolMoneyText(utilities, cur)} 合计 ${toolMoneyText(utilitiesTotal!, cur)}` : ""));
        if (deposit !== undefined || agency !== undefined)
          lines.push(`${deposit !== undefined ? `押金 ${toolMoneyText(deposit, cur)}（你给的数，退不退/怎么退以合同为准，这里只算现金流）` : ""}`
            + `${deposit !== undefined && agency !== undefined ? "，" : ""}`
            + `${agency !== undefined ? `中介费 ${toolMoneyText(agency, cur)}` : ""}`);
        lines.push(`租期内现金流出合计 ${toolMoneyText(cashOut, cur)}`
          + (deposit !== undefined ? `（不含押金为 ${toolMoneyText(cashOut - deposit, cur)}）` : ""));
        if (upfront !== undefined)
          lines.push(`入住先付（押金+中介费+预付 ${prepaid} 个月房租，水电未计入首付）${toolMoneyText(upfront, cur)}`);
        else
          lines.push("（未给预付月数，不算入住首付——预付几个月由你/合同定，这里不默认押一付三）");
        break;
      }
      case "increase": {
        const current = moneyOf("currentRent", "现房租");
        const hasNew = field("newRent") !== undefined;
        const hasPct = field("increasePercent") !== undefined;
        if (hasNew && hasPct)
          bad(`give newRent （新房租） or increasePercent （涨幅百分比）, not both — which figure governs is not guessed; nothing was done`);
        if (!hasNew && !hasPct)
          bad(`op=increase （涨租对比） needs newRent （新房租） or increasePercent （涨幅百分比）; nothing was done`);
        const next = hasNew ? moneyOf("newRent", "新房租")
          : current * (1 + ranged("increasePercent", "涨幅百分比", -100, 10000, true) / 100);
        if (next <= 0)
          bad(`the resulting new rent must be > 0, got ${fmt144(next)}; nothing was done`);
        const diff = next - current;
        const pct = diff / current * 100;
        const remaining = optInt("monthsRemaining", "剩余月数", 0, 600);
        Object.assign(details, { currentRent: current, newRent: next,
          monthlyDiff: diff, increasePercent: pct, annualDiff: diff * 12,
          ...(remaining !== undefined ? { monthsRemaining: remaining, extraOverRemaining: diff * remaining } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`房租 ${toolMoneyText(current, cur)} -> ${toolMoneyText(next, cur)}，每月${diff >= 0 ? "多" : "少"} ${toolMoneyText(Math.abs(diff), cur)}（${diff >= 0 ? "+" : ""}${fmt144(pct)}%），一年${diff >= 0 ? "多" : "少"} ${toolMoneyText(Math.abs(diff * 12), cur)}`);
        if (remaining !== undefined)
          lines.push(`剩余 ${remaining} 个月${diff >= 0 ? "多花" : "省下"} ${toolMoneyText(Math.abs(diff * remaining), cur)}`);
        break;
      }
      case "utility": {
        const total = moneyOf("totalAmount", "水电费总额");
        const rv = field("readings");
        if (!Array.isArray(rv) || !rv.length || rv.length > 100)
          bad(`op=utility （水电分摊） needs readings like [["小明",120,165],["小红",80,110]] （名称，上期读数，本期读数）, got ${showVal(rv)}; nothing was done`);
        const rows: { name: string; usage: number }[] = [];
        for (const [i, rawRow] of (rv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== "string")
            bad(`readings row ${i + 1} must be [名称，上期读数，本期读数], got ${showVal(row)}; nothing was done`);
          const prev = numIn(row[1], `readings row ${i + 1} 上期读数`, 0, 1000000000);
          const now = numIn(row[2], `readings row ${i + 1} 本期读数`, 0, 1000000000);
          if (now < prev)
            bad(`readings row ${i + 1} 本期读数 ${fmt144(now)} is below 上期读数 ${fmt144(prev)} — meter rollover/replacement is not guessed; give the corrected usage via split weights instead; nothing was done`);
          rows.push({ name: row[0] as string, usage: now - prev });
        }
        const usageSum = rows.reduce((s, r) => s + r.usage, 0);
        if (usageSum <= 0)
          bad(`total usage from readings is 0 — there is nothing to allocate by; use op=split with equal weights for an even split; nothing was done`);
        const exact = rows.map((r) => total * r.usage / usageSum);
        const rounded = allocateCents(total, rows.map((r) => r.usage));
        const roundedTotal = rounded.reduce((s, v) => s + v, 0);
        Object.assign(details, { totalAmount: total, totalUsage: usageSum,
          impliedPerUnit: total / usageSum, count: rows.length,
          usages: rows.map((r) => r.usage), sharesExact: exact,
          sharesRounded: rounded, roundedSum: roundedTotal,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`水电费总额 ${toolMoneyText(total, cur)}，总用量 ${fmt144(usageSum)}（折合每单位 ${fmt144(total / usageSum)}${cur ? ` ${cur}` : ""}，仅为分摊折算、非单价认定），按各人读数差分摊：`);
        lines.push(rows.map((r, i) =>
          `${safeEcho(r.name)} 用量 ${fmt144(r.usage)}（${fmt144(r.usage / usageSum * 100)}%）应付 ${toolMoneyText(rounded[i]!, cur)}`).join("；"));
        lines.push(`（已按最大余数法分配到分，各人取整后合计 ${toolMoneyText(roundedTotal, cur)}，与总额取整一致；用量为 0 的人不付）`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（押金/中介费/预付月数/当月天数一律由你给，不内置押一付三、30 天月或任何地区的租赁惯例；"
      + "只算数，不判断押金该不该退、中介费合不合理与合同条款；裸比例分是 math_calc、贷款是 finance_calc、装修用量是 home_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "rent_calc",
    description: "Deterministic rent, flat-share and lease maths — never split rent by room weights, prorate a partial month or total a lease in your head （合租分摊 按天折算 租期总成本 入住首付 涨租对比 水电分摊）. No lease convention built in: deposit, agency fee, prepaid months and the proration month length are always the user's, never defaulted (no deposit-one-pay-three, no 30-day month). op=split totalAmount + shares [[name,weight],...] (weight = room area, days lived, equal = 1) -> each share allocated to whole cents by largest remainder, rounded parts summing exactly to the total. op=prorate monthlyRent + daysInMonth (actual 28-31, required) + occupiedDays or startDay+endDay inclusive -> daily rent and amount due. op=lease monthlyRent + months (+depositAmount xor depositMonths, +agencyFee, +monthlyUtilities, +prepaidMonths) -> rent total, cash out over the lease, upfront due when prepaid months are given. op=increase currentRent + newRent xor increasePercent (+monthsRemaining) -> monthly/annual difference. op=utility totalAmount + readings [[name,previous,current],...] -> allocation by meter-reading difference, cent-exact; falling readings and zero total usage refuse. Missing op inferred only from an unambiguous field set. Bare proportion split is math_calc, loans finance_calc, renovation home_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC144).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "split 合租分摊， prorate 按天折算， lease 租期总成本， increase 涨租对比， utility 水电分摊 (inferred from an unambiguous field set only)",
            totalAmount: "total amount to split （总金额）",
            shares: "rows [[name,weight],...] or bare weights; weight = room area / days lived / 1 for equal （分摊清单）",
            monthlyRent: "monthly rent （月租）",
            occupiedDays: "days occupied in that month （入住天数）",
            startDay: "first occupied day of month, inclusive （入住日）",
            endDay: "last occupied day of month, inclusive （退房日）",
            daysInMonth: "actual days in that month, 28-31, required — never assumed 30 （当月天数）",
            months: "lease length in months （租期月数）",
            depositAmount: "deposit amount given by the user （押金金额）; xor depositMonths",
            depositMonths: "deposit as months of rent given by the user （押金月数）; xor depositAmount",
            agencyFee: "agency fee given by the user （中介费）",
            monthlyUtilities: "average monthly utilities （每月水电）",
            prepaidMonths: "months of rent prepaid upfront given by the user （预付月数） -> upfront due",
            currentRent: "current monthly rent （现房租）",
            newRent: "new monthly rent （新房租）; xor increasePercent",
            increasePercent: "rent change in percent points, e.g. 10 = +10% （涨幅百分比）; xor newRent",
            monthsRemaining: "months left at the new rent （剩余月数） -> extra over the remainder",
            readings: "rows [[name,previousReading,currentReading],...] （表读数清单）",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, rentCalc);
}
