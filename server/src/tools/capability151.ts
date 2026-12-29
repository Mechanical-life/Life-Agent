// loop151 capability batch: subscription_calc — deterministic
// membership / subscription arithmetic （会员订阅 订阅总账 每月
// 折合 周期对比 月付年付 用几次回本 预算够不够 实付反推 多期
// 续费 涨价） — zero new dependencies, no credentials/cost/
// network, read-only (returns text, writes no file).
// Gap evidence: the 181-tool catalog prices parking, taxi rides,
// mobile plans, transit passes, shipping, rent, deals and dining
// bills, but nothing totals a person's subscriptions: grep
// 会员订阅/自动续费 in every tool source is zero hits （订阅 there
// is the RSS feed sense). "视频月付 20、音乐年付 180、云盘季付
// 30，一个月折合多少、一年多少" / "月付 20、年付 180，用几个
// 月年付才划算" / "年付 180、单次买 10 块，一个月用几次回本" /
// "订阅预算每月 40，现在超了多少、停掉哪一个就够" / "这一年
// 订阅一共扣了 540，折合每月多少" / "年付 180 连订 3 期、每期
// 涨一成一共多少" fall back to the model doing period conversion,
// whole-period cash, break-even and compounding arithmetic in its
// head, where one slip is a year bought for eight months of use.
// Rules (stated in results): NO platform's price list is built
// in — no customary monthly/annual price, trial term, auto-renew
// rule, refund or proration policy is ever defaulted or looked
// up. Every price and every period length in months is the
// user's; a period is never assumed to be a month or a year.
// Monthly-equivalent figures are amortised （折合） arithmetic,
// stated as such — they are not the cash that leaves the account
// in any one month, whose timing depends on renewal dates this
// tool does not know and does not guess. Whole-period cash in
// compare/renewals prices renewing whole periods with no refund
// for the unused tail, and that assumption is stated; a platform
// that refunds or prorates is not modelled. Budget arithmetic
// reports the excess and which single removal would arithmeti-
// cally fit — which subscription is worth keeping is the user's
// value judgement and is never decided here. An implied monthly
// rate from a paid total cannot separate price changes, discounts
// or overlapping periods and the result says so. A price-increase
// rate is only ever the user's own assumption, compounded per
// period and stated; absent means priced at today's price, which
// is stated and is not a forecast. Unknown / credential-shaped /
// unrelated fields refuse by name (credential check via the D85
// toolSpecGuard core, which reads the credential-field leaf),
// credential values never echoed, parameter errors never echo the
// raw string, names echo only in safe shape. Arithmetic only — no
// advice on which subscription to keep or cancel, no price lookup.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolShortLabel, toolCurrencyLabel, toolMoneyText, toolAllocateCents as allocateCents, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt151(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef151 { zh: string; fields: string[] }
const OPS151: Record<string, OpDef151> = {
  total: { zh: "订阅总账", fields: ["items", "horizonMonths", "people", "currency"] },
  compare: { zh: "周期对比", fields: ["optionAName", "priceA", "periodMonthsA", "optionBName", "priceB", "periodMonthsB", "monthsUse", "currency"] },
  breakeven: { zh: "用几次回本", fields: ["periodPrice", "periodMonths", "payPerUse", "expectedUsesPerMonth", "currency"] },
  budget: { zh: "预算够不够", fields: ["budgetPerMonth", "items", "currency"] },
  implied: { zh: "实付反推", fields: ["paidAmount", "periodPrice", "periodMonths", "coveredMonths", "currency"] },
  renewals: { zh: "多期续费", fields: ["periodPrice", "periodMonths", "periods", "increaseRate", "people", "currency"] },
};
const OP_ALIAS151: Record<string, string> = {
  total: "total", "订阅总账": "total", "每月订阅多少钱": "total", "订阅一年多少钱": "total", "会员总账": "total",
  compare: "compare", "周期对比": "compare", "月付年付哪个划算": "compare", "年付划算吗": "compare",
  breakeven: "breakeven", "用几次回本": "breakeven", "会员回本": "breakeven", "订阅回本": "breakeven",
  budget: "budget", "预算够不够": "budget", "订阅预算": "budget", "超预算多少": "budget",
  implied: "implied", reverse: "implied", "实付反推": "implied", "折合每月": "implied", "反推期数": "implied",
  renewals: "renewals", "多期续费": "renewals", "连订几期": "renewals", "续费总价": "renewals",
};

const SPEC151: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  items: ["items", "订阅清单", "会员清单"],
  horizonMonths: ["horizonMonths", "折算月数", "统计月数"],
  people: ["people", "分摊人数"],
  optionAName: ["optionAName", "方案A名称"],
  priceA: ["priceA", "方案A价格"],
  periodMonthsA: ["periodMonthsA", "方案A周期月数"],
  optionBName: ["optionBName", "方案B名称"],
  priceB: ["priceB", "方案B价格"],
  periodMonthsB: ["periodMonthsB", "方案B周期月数"],
  monthsUse: ["monthsUse", "预计使用月数", "使用月数"],
  periodPrice: ["periodPrice", "每期价格", "订阅价"],
  periodMonths: ["periodMonths", "周期月数", "每期月数"],
  payPerUse: ["payPerUse", "单次价格", "按次价"],
  expectedUsesPerMonth: ["expectedUsesPerMonth", "预计每月次数", "每月使用次数"],
  budgetPerMonth: ["budgetPerMonth", "每月预算", "订阅预算"],
  paidAmount: ["paidAmount", "实付金额", "扣费总额"],
  coveredMonths: ["coveredMonths", "覆盖月数", "实付月数"],
  periods: ["periods", "续费期数", "期数"],
  increaseRate: ["increaseRate", "每期涨幅", "涨价比例"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability151Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const subscriptionCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC151, "subscription_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC151, name, "subscription_calc", "json");
    const present = Object.keys(SPEC151).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS151[key] ?? OP_ALIAS151[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS151).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (mobile plans are telecom_calc, transit passes are transit_calc, dining bills are bill_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("budgetPerMonth") && subset(OPS151.budget!.fields)) op = "budget";
      else if (has("paidAmount") && subset(OPS151.implied!.fields)) op = "implied";
      else if (has("priceA", "priceB", "periodMonthsA", "periodMonthsB") && subset(OPS151.compare!.fields)) op = "compare";
      else if (has("payPerUse", "expectedUsesPerMonth") && subset(OPS151.breakeven!.fields)) op = "breakeven";
      else if (has("periods", "increaseRate") && subset(OPS151.renewals!.fields)) op = "renewals";
      else if (has("items") && subset(OPS151.total!.fields)) op = "total";
      if (!op)
        bad(`subscription_calc needs op （类型，如 订阅总账/周期对比/用几次回本/预算够不够/实付反推/多期续费） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS151[op!]!.zh}）`;
    }
    const def = OPS151[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt151(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };

    /* a subscription list: every price and period length is the
       user's — a period is never assumed monthly or yearly. */
    interface Item151 { label: string; price: number; periodMonths: number; monthly: number }
    const itemsOf = (): Item151[] => {
      const vv = field("items");
      if (!Array.isArray(vv) || vv.length < 1 || vv.length > 200)
        bad(`op=${op} (${def.zh}) needs items like [["视频",20,1],["音乐",180,12]] （标签，每期价格，周期月数） with at least 1 row, got ${showVal(vv)}; nothing was done`);
      const out: Item151[] = [];
      for (const [i, rawRow] of (vv as unknown[]).entries()) {
        const row = rawRow as unknown[];
        if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== "string")
          bad(`items row ${i + 1} must be [标签，每期价格，周期月数] — the period length is not guessed; nothing was done`);
        const label = toolShortLabel(row[0], `items row ${i + 1} 标签`);
        const price = numIn(row[1], `items row ${i + 1} 每期价格`, 0, 10000000);
        const periodMonths = numIn(row[2], `items row ${i + 1} 周期月数`, 1, 120);
        if (!Number.isInteger(periodMonths))
          bad(`items row ${i + 1} 周期月数 must be a whole number of months; nothing was done`);
        out.push({ label, price, periodMonths, monthly: price / periodMonths });
      }
      return out;
    };
    const itemDetails = (items: Item151[]): Record<string, unknown> => ({
      itemCount: items.length,
      labels: items.map((it) => it.label),
      pricesEach: items.map((it) => it.price),
      periodMonthsEach: items.map((it) => it.periodMonths),
      monthlyEach: items.map((it) => it.monthly),
    });
    /* whole-period cash for a span of use: renew whole periods,
       no refund for the unused tail (stated wherever used). */
    const cashFor = (price: number, periodMonths: number, monthsUse: number): number =>
      Math.ceil(monthsUse / periodMonths) * price;

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "total": {
        const items = itemsOf();
        const monthlyTotal = items.reduce((s, it) => s + it.monthly, 0);
        const horizonMonths = optInt("horizonMonths", "折算月数", 1, 1200);
        const people = optInt("people", "分摊人数", 1, 1000);
        const biggest = items.reduce((m, it) => (it.monthly > m.monthly ? it : m), items[0]!);
        Object.assign(details, { ...itemDetails(items), monthlyTotal,
          yearlyTotal: monthlyTotal * 12,
          biggestLabel: biggest.label, biggestMonthly: biggest.monthly,
          ...(monthlyTotal > 0 ? { biggestShare: biggest.monthly / monthlyTotal } : {}),
          ...(horizonMonths !== undefined
            ? { horizonMonths, horizonAmortised: monthlyTotal * horizonMonths } : {}),
          ...(people !== undefined ? { people,
            perPersonMonthlyExact: monthlyTotal / people,
            sharesRounded: allocateCents(monthlyTotal, Array(people).fill(1)) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(items.map((it) =>
          `${safeEcho(it.label)} 每 ${it.periodMonths} 个月 ${toolMoneyText(it.price, cur)}、折合每月 ${toolMoneyText(it.monthly, cur)}`).join("；"));
        lines.push(`折合每月共 ${toolMoneyText(monthlyTotal, cur)}，一年折合 ${toolMoneyText(monthlyTotal * 12, cur)}${horizonMonths !== undefined ? `，${horizonMonths} 个月折合 ${toolMoneyText(monthlyTotal * horizonMonths, cur)}` : ""}；最贵一项是 ${safeEcho(biggest.label)}、折合每月 ${toolMoneyText(biggest.monthly, cur)}${monthlyTotal > 0 ? `、占 ${fmt151(biggest.monthly / monthlyTotal * 100)}%` : ""}`);
        lines.push("（折合是把每期价格摊到每个月的口径，不是某一个月实际扣的现金——实际扣费月份取决于各订阅的续费日，这里不知道、也不猜）");
        if (people !== undefined && people > 1)
          lines.push(`${people} 人分摊折合每月人均 ${toolMoneyText(monthlyTotal / people, cur)}（分配到分：${(details.sharesRounded as number[]).map((v) => toolMoneyText(v, cur)).join(" / ")}；谁实际付哪一期由你们定）`);
        break;
      }
      case "compare": {
        if (field("priceA") === undefined || field("periodMonthsA") === undefined
          || field("priceB") === undefined || field("periodMonthsB") === undefined)
          bad(`op=compare （周期对比） needs priceA + periodMonthsA and priceB + periodMonthsB （两边每期价格与周期月数） — neither side's price or period is guessed; nothing was done`);
        const nameA = field("optionAName") !== undefined ? toolShortLabel(field("optionAName"), "optionAName") : "A方案";
        const nameB = field("optionBName") !== undefined ? toolShortLabel(field("optionBName"), "optionBName") : "B方案";
        const priceA = ranged("priceA", "方案A价格", 0, 10000000);
        const periodA = intOf("periodMonthsA", "方案A周期月数", 1, 120);
        const priceB = ranged("priceB", "方案B价格", 0, 10000000);
        const periodB = intOf("periodMonthsB", "方案B周期月数", 1, 120);
        const monthlyA = priceA / periodA, monthlyB = priceB / periodB;
        const monthsUse = optInt("monthsUse", "预计使用月数", 1, 1200);
        const cashA = monthsUse !== undefined ? cashFor(priceA, periodA, monthsUse) : undefined;
        const cashB = monthsUse !== undefined ? cashFor(priceB, periodB, monthsUse) : undefined;
        const cheaperMonthly = Math.abs(monthlyA - monthlyB) <= 1e-9 ? "tie"
          : monthlyA < monthlyB ? "A" : "B";
        const cheaperCash = cashA === undefined || cashB === undefined ? undefined
          : Math.abs(cashA - cashB) <= 1e-9 ? "tie" : cashA < cashB ? "A" : "B";
        /* crossover scan, months of use 1..120 on whole-period
           cash (stated); beyond the scan nothing is claimed */
        const flips: { months: number; cheaper: string }[] = [];
        let prevSign = 0;
        for (let m = 1; m <= 120; m++) {
          const diff = cashFor(priceA, periodA, m) - cashFor(priceB, periodB, m);
          const sign = Math.abs(diff) <= 1e-9 ? 0 : diff < 0 ? -1 : 1;
          if (sign !== 0) {
            if (prevSign !== 0 && sign !== prevSign)
              flips.push({ months: m, cheaper: sign < 0 ? "A" : "B" });
            prevSign = sign;
          }
        }
        Object.assign(details, { optionAName: nameA, optionBName: nameB,
          priceA, periodMonthsA: periodA, monthlyA,
          priceB, periodMonthsB: periodB, monthlyB, cheaperMonthly,
          ...(monthsUse !== undefined
            ? { monthsUse, cashA, cashB, cheaperCash,
                cashDiff: Math.abs(cashA! - cashB!) } : {}),
          flips, flipCount: flips.length, scanMonths: 120,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`${safeEcho(nameA)}：每 ${periodA} 个月 ${toolMoneyText(priceA, cur)}、折合每月 ${toolMoneyText(monthlyA, cur)}`);
        lines.push(`${safeEcho(nameB)}：每 ${periodB} 个月 ${toolMoneyText(priceB, cur)}、折合每月 ${toolMoneyText(monthlyB, cur)}`);
        lines.push(cheaperMonthly === "tie"
          ? "折合每月两边一样"
          : `折合每月 ${safeEcho(cheaperMonthly === "A" ? nameA : nameB)} 便宜 ${toolMoneyText(Math.abs(monthlyA - monthlyB), cur)}`);
        if (monthsUse !== undefined)
          lines.push(`按你给的预计使用 ${monthsUse} 个月、整期续费且没用完的尾巴不退款算：${safeEcho(nameA)} 现金共 ${toolMoneyText(cashA!, cur)}，${safeEcho(nameB)} 现金共 ${toolMoneyText(cashB!, cur)}，${cheaperCash === "tie" ? "两边一样" : `${safeEcho(cheaperCash === "A" ? nameA : nameB)} 便宜 ${toolMoneyText(Math.abs(cashA! - cashB!), cur)}`}`);
        else
          lines.push("（未给预计使用月数，只比折合每月、不判实际现金哪边便宜——用不满一整期时折合便宜的一边现金可能反而贵）");
        lines.push(flips.length
          ? `（按使用月数扫到 120 个月、整期续费不退款：${flips.slice(0, 5).map((fl) => `用到 ${fl.months} 个月起 ${safeEcho(fl.cheaper === "A" ? nameA : nameB)} 开始更便宜`).join("；")}${flips.length > 5 ? `；共翻转 ${flips.length} 次` : ""}；120 个月以外不下结论）`
          : "（按使用月数扫到 120 个月、整期续费不退款，现金便宜的一边没有翻转过；120 个月以外不下结论）");
        lines.push("（试用期、自动续费规则、退款/按比例退费一律不内置——平台若能退没用完的部分，现金数会比这里低）");
        break;
      }
      case "breakeven": {
        const periodPrice = ranged("periodPrice", "每期价格", 0, 10000000);
        const periodMonths = intOf("periodMonths", "周期月数", 1, 120);
        if (field("payPerUse") === undefined)
          bad(`op=breakeven （用几次回本） needs payPerUse （单次价格） — what one use costs without the subscription is not guessed; nothing was done`);
        const payPerUse = ranged("payPerUse", "单次价格", 0, 10000000);
        if (payPerUse <= 0)
          bad(`payPerUse （单次价格） is 0 — single uses are free at that price, so a subscription has nothing to break even against; nothing was done`);
        const usesPerPeriod = Math.max(0, Math.ceil(periodPrice / payPerUse - 1e-9));
        const expected = optRanged("expectedUsesPerMonth", "预计每月次数", 0, 100000);
        const paygPerPeriod = expected !== undefined
          ? expected * periodMonths * payPerUse : undefined;
        Object.assign(details, { periodPrice, periodMonths,
          monthlyEquiv: periodPrice / periodMonths, payPerUse,
          usesPerPeriod, usesPerMonthExact: periodPrice / payPerUse / periodMonths,
          ...(expected !== undefined ? { expectedUsesPerMonth: expected,
            payPerUsePerPeriod: paygPerPeriod,
            diff: paygPerPeriod! - periodPrice,
            verdict: paygPerPeriod! > periodPrice ? "subscription"
              : paygPerPeriod! < periodPrice ? "pay_per_use" : "tie" } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`每 ${periodMonths} 个月 ${toolMoneyText(periodPrice, cur)}（折合每月 ${toolMoneyText(periodPrice / periodMonths, cur)}），单次 ${toolMoneyText(payPerUse, cur)}：每期用满 ${usesPerPeriod} 次起订阅开始不亏（折合每月 ${fmt151(periodPrice / payPerUse / periodMonths)} 次）`);
        if (expected !== undefined)
          lines.push(`按你给的预计每月 ${fmt151(expected)} 次：按次付每期 ${toolMoneyText(paygPerPeriod!, cur)}，订阅每期 ${toolMoneyText(periodPrice, cur)}，${paygPerPeriod! > periodPrice ? `订阅省 ${toolMoneyText(paygPerPeriod! - periodPrice, cur)}` : paygPerPeriod! < periodPrice ? `按次付省 ${toolMoneyText(periodPrice - paygPerPeriod!, cur)}，订阅不划算` : "两边一样"}`);
        else
          lines.push("（未给预计每月次数，只报回本次数、不判订不订）");
        lines.push("（回本只按价格算，订阅附带的其他权益、单次购买有没有效期一律不内置）");
        break;
      }
      case "budget": {
        const budgetPerMonth = ranged("budgetPerMonth", "每月预算", 0, 10000000);
        const items = itemsOf();
        const monthlyTotal = items.reduce((s, it) => s + it.monthly, 0);
        const diff = monthlyTotal - budgetPerMonth;
        const sorted = [...items].sort((x, y) => y.monthly - x.monthly);
        const singleFit = items
          .filter((it) => monthlyTotal - it.monthly <= budgetPerMonth + 1e-9)
          .map((it) => it.label);
        Object.assign(details, { budgetPerMonth, ...itemDetails(items),
          monthlyTotal, diff, over: diff > 1e-9,
          sortedLabels: sorted.map((it) => it.label),
          sortedMonthly: sorted.map((it) => it.monthly),
          singleRemovalFits: singleFit,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`每月预算 ${toolMoneyText(budgetPerMonth, cur)}，现在 ${items.length} 项折合每月共 ${toolMoneyText(monthlyTotal, cur)}（${sorted.map((it) => `${safeEcho(it.label)} ${toolMoneyText(it.monthly, cur)}`).join("、")}，按折合每月从高到低）`);
        if (diff > 1e-9) {
          lines.push(`超预算 ${toolMoneyText(diff, cur)}/月（一年折合超 ${toolMoneyText(diff * 12, cur)}）`);
          lines.push(singleFit.length
            ? `（只停掉一项就够回预算内的有：${singleFit.map((lb) => safeEcho(lb)).join("、")}——这是纯算术，哪一项值得留由你定，这里不替你选）`
            : "（只停掉任何一项都还超预算，至少要停两项或换更便宜的周期——哪几项值得留由你定，这里不替你选）");
        } else if (diff < -1e-9) {
          lines.push(`在预算内，还剩 ${toolMoneyText(-diff, cur)}/月`);
        } else {
          lines.push("正好等于预算，一分不剩");
        }
        lines.push("（预算与折合都是每月摊销口径，不是某一个月实际扣的现金）");
        break;
      }
      case "implied": {
        const paid = ranged("paidAmount", "实付金额", 0, 100000000);
        const hasPeriod = field("periodPrice") !== undefined;
        const hasCovered = field("coveredMonths") !== undefined;
        if (hasPeriod && hasCovered)
          bad(`op=implied （实付反推） takes paidAmount + periodPrice （反推期数） or paidAmount + coveredMonths （反推折合每月）, not both; nothing was done`);
        if (!hasPeriod && !hasCovered)
          bad(`op=implied （实付反推） needs paidAmount plus periodPrice （反推期数）, or paidAmount plus coveredMonths （反推折合每月）; nothing was done`);
        if (field("periodMonths") !== undefined && !hasPeriod)
          bad(`periodMonths （周期月数） with paidAmount + coveredMonths has nothing to price — drop it, or give periodPrice to invert into periods; nothing was done`);
        if (hasCovered) {
          const coveredMonths = intOf("coveredMonths", "覆盖月数", 1, 1200);
          Object.assign(details, { paidAmount: paid, coveredMonths,
            monthlyEquiv: paid / coveredMonths,
            ...(cur ? { currency: cur } : {}) });
          lines.push(`实付 ${toolMoneyText(paid, cur)}、覆盖 ${coveredMonths} 个月，折合每月 ${toolMoneyText(paid / coveredMonths, cur)}`);
          lines.push("（只凭实付总数与月数分不开是涨价、折扣还是几项订阅叠在一起；给每期价格可反推期数）");
        } else {
          const periodPrice = ranged("periodPrice", "每期价格", 0, 10000000);
          if (periodPrice <= 0)
            bad(`periodPrice （每期价格） is 0 — the paid amount does not grow with periods, so no period count can be implied from it; nothing was done`);
          const periodMonths = optInt("periodMonths", "周期月数", 1, 120);
          const ratio = paid / periodPrice;
          const periodsImplied = Math.round(ratio);
          if (Math.abs(periodsImplied * periodPrice - paid) > 1e-9 * Math.max(1, paid)) {
            const below = Math.floor(ratio);
            bad(`paidAmount （实付金额） ${fmt151(paid)} does not price to a whole number of periods at ${fmt151(periodPrice)} a period — ${below} 期要 ${fmt151(below * periodPrice)}、${below + 1} 期要 ${fmt151((below + 1) * periodPrice)}，实付夹在中间（可能有涨价、折扣或别的扣费）；给 coveredMonths 可反推折合每月； nothing was done`);
          }
          Object.assign(details, { paidAmount: paid, periodPrice,
            periodsImplied,
            ...(periodMonths !== undefined
              ? { periodMonths, monthsCovered: periodsImplied * periodMonths,
                  monthlyEquiv: periodPrice / periodMonths } : {}),
            ...(cur ? { currency: cur } : {}) });
          lines.push(`实付 ${toolMoneyText(paid, cur)}、每期 ${toolMoneyText(periodPrice, cur)}，反推 ${periodsImplied} 期${periodMonths !== undefined ? `（每期 ${periodMonths} 个月、共覆盖 ${periodsImplied * periodMonths} 个月，折合每月 ${toolMoneyText(periodPrice / periodMonths, cur)}）` : "（未给周期月数，只定期数、不猜覆盖几个月）"}`);
          lines.push("（假设每期价格没变、没有未给的折扣或别的扣费；回代 op=renewals 应得实付数）");
        }
        break;
      }
      case "renewals": {
        const periodPrice = ranged("periodPrice", "每期价格", 0, 10000000);
        const periodMonths = intOf("periodMonths", "周期月数", 1, 120);
        const periods = intOf("periods", "续费期数", 1, 240);
        const increaseRate = optRanged("increaseRate", "每期涨幅（涨一成填 0.1）", -0.5, 1);
        const r = increaseRate ?? 0;
        const total = r === 0 ? periodPrice * periods
          : periodPrice * (Math.pow(1 + r, periods) - 1) / r;
        const lastPrice = periodPrice * Math.pow(1 + r, periods - 1);
        if (!Number.isFinite(total) || !Number.isFinite(lastPrice) || total > 1e15)
          bad(`periodPrice （每期价格） compounded at the given increaseRate （每期涨幅） over ${periods} periods runs past what can be priced here — the figures do not add up to a usable total; nothing was done`);
        const monthsTotal = periods * periodMonths;
        const people = optInt("people", "分摊人数", 1, 1000);
        Object.assign(details, { periodPrice, periodMonths, periods,
          ...(increaseRate !== undefined ? { increaseRate } : {}),
          monthsTotal, total, lastPeriodPrice: lastPrice,
          monthlyEquiv: total / monthsTotal,
          ...(people !== undefined ? { people,
            perPersonExact: total / people,
            sharesRounded: allocateCents(total, Array(people).fill(1)) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`每 ${periodMonths} 个月 ${toolMoneyText(periodPrice, cur)}、连订 ${periods} 期（共 ${monthsTotal} 个月）${increaseRate !== undefined ? `，按你给的每期涨幅 ${fmt151(increaseRate)} 复利涨价、最后一期 ${toolMoneyText(lastPrice, cur)}` : "，未给涨幅、按现价不变算（这不是预测，平台涨不涨这里不知道）"}：现金共 ${toolMoneyText(total, cur)}，折合每月 ${toolMoneyText(total / monthsTotal, cur)}`);
        if (people !== undefined && people > 1)
          lines.push(`${people} 人分摊人均 ${toolMoneyText(total / people, cur)}（分配到分：${(details.sharesRounded as number[]).map((v) => toolMoneyText(v, cur)).join(" / ")}；谁实际付哪一期由你们定）`);
        lines.push("（整期续费口径，没用完的尾巴不退款；试用期与自动续费规则不内置）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每期价格/周期月数/单次价格/预算/涨幅一律由你给，不内置任何平台的价格表、试用期或自动续费/退款规则，不查价；"
      + "只算数，不替你决定订哪项停哪项；话费套餐是 telecom_calc、通勤月卡是 transit_calc、聚餐分账是 bill_calc、裸比例是 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "subscription_calc",
    description: "Deterministic membership / subscription maths — never work out period conversion, whole-period cash, break-even or compounding arithmetic in your head （会员订阅 订阅总账 每月折合 周期对比 月付年付 用几次回本 预算够不够 实付反推 多期续费 涨价）. No platform's price list built in: no customary monthly/annual price, trial term, auto-renew, refund or proration rule is ever defaulted. Every price and period length in months is the user's; a period is never assumed monthly or yearly. Monthly-equivalent figures are amortised and stated as such, not the cash leaving the account in one month. op=total items [[label,price,periodMonths],...] (+horizonMonths, +people) -> monthly-equivalent total, yearly, biggest item and share, per-person split to the cent. op=compare priceA + periodMonthsA vs priceB + periodMonthsB (+monthsUse) -> monthly equivalents and, only if expected months of use given, whole-period cash for each (no refund for the unused tail, stated) plus where the cheaper one flips scanning months of use 1..120. op=breakeven periodPrice + periodMonths + payPerUse (+expectedUsesPerMonth) -> uses per period/month to break even and, only if expected uses given, whether subscribing pays. op=budget budgetPerMonth + items -> monthly-equivalent total vs budget, the excess, and which single removal would arithmetically fit (which to keep is never decided here). op=implied paidAmount + coveredMonths -> monthly-equivalent rate (price changes/discounts/overlap cannot be separated from a total and that is said); or paidAmount + periodPrice (+periodMonths) -> the exact period count, or a refusal when no whole period count prices to the paid amount. op=renewals periodPrice + periodMonths + periods (+increaseRate as the user's own per-period assumption, compounded and stated; absent = today's price, stated, not a forecast; +people) -> whole-period cash total, last period price, monthly equivalent, per-person split. Missing op inferred only from an unambiguous field set. Mobile plan telecom_calc, transit pass transit_calc, dining bill bill_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC151).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "total 订阅总账， compare 周期对比， breakeven 用几次回本， budget 预算够不够， implied 实付反推， renewals 多期续费 (inferred from an unambiguous field set only)",
            items: "rows [[label,pricePerPeriod,periodMonths],...] （订阅清单） for op=total/budget; period length always given, never assumed",
            horizonMonths: "months to amortise the total over （折算月数） for op=total",
            people: "headcount to split among （分摊人数）",
            optionAName: "option A label （方案A名称）",
            priceA: "option A price per period （方案A价格）",
            periodMonthsA: "option A period length in months （方案A周期月数）",
            optionBName: "option B label （方案B名称）",
            priceB: "option B price per period （方案B价格）",
            periodMonthsB: "option B period length in months （方案B周期月数）",
            monthsUse: "expected months of use （预计使用月数）; absent = monthly equivalents only, no cash verdict",
            periodPrice: "price per period （每期价格）",
            periodMonths: "period length in months （周期月数）; never assumed",
            payPerUse: "price of one use without subscribing （单次价格） for op=breakeven",
            expectedUsesPerMonth: "expected uses per month （预计每月次数）; absent = break-even only, no verdict",
            budgetPerMonth: "monthly subscription budget （每月预算） for op=budget",
            paidAmount: "amount actually paid （实付金额） for op=implied",
            coveredMonths: "months the paid amount covered （覆盖月数） for op=implied",
            periods: "number of periods renewed （续费期数） for op=renewals",
            increaseRate: "assumed price change per period as a fraction, 涨一成 = 0.1 （每期涨幅）; absent = today's price, not a forecast",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, subscriptionCalc);
}
