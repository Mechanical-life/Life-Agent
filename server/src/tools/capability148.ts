// loop148 capability batch: taxi_calc — deterministic taxi /
// ride-hailing fare arithmetic （打车费 网约车计价 起步价 含里程
// 里程单价 时长费 等待费 倍数 最低消费 方案对比 套餐划算
// 预算能走多远 实付反推 多次打车） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no
// file).
// Gap evidence: the 178-tool catalog prices parking
// (parking_calc), shipping (shipping_calc), rent, deals and
// dining bills, but nothing knows a taxi meter: grep 打车/出租车/
// 网约车/起步价 in every tool source is zero hits. "起步价 13 含
// 3 公里、之后每公里 2.3，跑 12 公里多少钱" / "时长费每分钟
// 0.5、开了 30 分钟、夜间 1.5 倍再加 10 块过路费" / "A 平台
// 起步 13 含 3 公里每公里 2.3、B 平台没起步价每公里 3，跑多远
// A 反而便宜" / "预算 50 按这个价能走多远" / "付了 33.7、按这个
// 价实际跑了多远" / "套餐 300、单次 25，一个月打几次才划算"
// fall back to the model doing flag-fall, included kilometres,
// time/waiting fees, multiplier order and minimum fare in its
// head, where one slip is money argued over with the driver.
// Rules (stated in results): NO city or platform tariff is built
// in — no customary flag-fall, included distance, per-km rate,
// time fee, night multiplier or minimum fare is ever defaulted
// or looked up. perKm （里程单价） is always required (it is the
// marginal rate every inversion needs; 0 is allowed and stated).
// flagFall needs includedKm with it (0 allowed, stated) — how
// much distance the flag-fall includes is the tariff's rule and
// is not guessed; absent flag-fall means perKm counts from 0 km
// and is said so. perMinute needs the trip durationMinutes (no
// speed is guessed); waitingMinutes and waitingPerMinute must
// come together; waiting is added on top of the time fee, so
// waiting already inside durationMinutes would double-count and
// the result says so. Absent multiplier means 1, absent minFare
// / extraFee / roundTo means none, all said so. Order of
// operations is fixed and stated: (flag-fall + distance + time
// + waiting) x multiplier + extraFee, then the minimum fare,
// then optional cash rounding to roundTo (which can land below
// the minimum, stated). Compare scans distance in 0.1 km steps
// to 300 km with duration/waiting held fixed as given (stated —
// a real trip's duration grows with distance); beyond the scan
// nothing is claimed. Budget inverts the monotone fare to
// 0.01 km and verifies the next 0.01 km exceeds. An implied
// effective per-km rate from a paid total cannot separate
// flag-fall, time fee or multiplier and the result says so;
// inverting a paid amount through a plan gives an exact distance
// only above the flag-fall/minimum plateau, otherwise the
// interval it must lie in, and refuses with roundTo (rounding
// makes the distance unrecoverable exactly). Unknown /
// credential-shaped / unrelated fields refuse by name (credential
// check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no advice on which platform or
// route to take, no fare lookup.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolShortLabel, toolCurrencyLabel, toolMoneyText, toolAllocateCents as allocateCents, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt148(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

const PLAN148 = ["flagFall", "includedKm", "perKm", "perMinute",
  "waitingPerMinute", "multiplier", "minFare", "extraFee", "roundTo"];
const TRIP148 = ["distanceKm", "durationMinutes", "waitingMinutes"];
const optionFields148 = (s: string): string[] =>
  [`option${s}Name`, ...PLAN148.map((n) => `${n}${s}`)];
interface OpDef148 { zh: string; fields: string[] }
const OPS148: Record<string, OpDef148> = {
  fare: { zh: "打车费", fields: [...TRIP148, ...PLAN148, "people", "currency"] },
  compare: { zh: "方案对比", fields: [...TRIP148, ...optionFields148("A"), ...optionFields148("B"), "currency"] },
  pass: { zh: "套餐划算", fields: ["passFee", "perTripFee", "tripsPerPeriod", "currency"] },
  budget: { zh: "预算能走多远", fields: ["budget", "durationMinutes", "waitingMinutes", ...PLAN148, "currency"] },
  implied: { zh: "实付反推", fields: ["paidAmount", ...TRIP148, ...PLAN148, "currency"] },
  trips: { zh: "多次打车", fields: ["trips", ...PLAN148, "currency"] },
};
const OP_ALIAS148: Record<string, string> = {
  fare: "fare", taxi_fare: "fare", "打车费": "fare", "打车多少钱": "fare", "车费计算": "fare", "网约车计价": "fare",
  compare: "compare", "方案对比": "compare", "哪个平台便宜": "compare", "打车对比": "compare",
  pass: "pass", "套餐划算": "pass", "打车套餐": "pass", "月卡划算": "pass",
  budget: "budget", "预算能走多远": "budget", "能走多远": "budget", "预算反推里程": "budget",
  implied: "implied", reverse: "implied", "实付反推": "implied", "折合每公里": "implied", "反推里程": "implied",
  trips: "trips", "多次打车": "trips", "一周打车费": "trips", "多次打车总价": "trips",
};

const SPEC148: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  distanceKm: ["distanceKm", "里程公里", "距离公里", "公里数"],
  durationMinutes: ["durationMinutes", "行程时长分钟", "时长分钟"],
  waitingMinutes: ["waitingMinutes", "等待分钟", "等候分钟"],
  flagFall: ["flagFall", "起步价"],
  includedKm: ["includedKm", "起步含公里", "含里程公里"],
  perKm: ["perKm", "每公里价", "里程单价"],
  perMinute: ["perMinute", "每分钟时长费", "时长费每分钟"],
  waitingPerMinute: ["waitingPerMinute", "等待费每分钟"],
  multiplier: ["multiplier", "倍数", "加价倍数"],
  minFare: ["minFare", "最低消费"],
  extraFee: ["extraFee", "附加费", "过路费"],
  roundTo: ["roundTo", "取整到", "现金取整"],
  people: ["people", "人数", "分摊人数"],
  passFee: ["passFee", "套餐费", "套餐价格"],
  perTripFee: ["perTripFee", "单次车费", "每次车费"],
  tripsPerPeriod: ["tripsPerPeriod", "每期次数", "每月次数"],
  budget: ["budget", "打车预算", "预算"],
  paidAmount: ["paidAmount", "实付金额", "已付车费"],
  trips: ["trips", "打车记录", "每次里程"],
  currency: ["currency", "币种", "货币"],
};
for (const s of ["A", "B"]) {
  SPEC148[`option${s}Name`] = [`option${s}Name`, `方案${s}名称`];
  for (const n of PLAN148) SPEC148[`${n}${s}`] = [`${n}${s}`];
}

export function registerCapability148Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const taxiCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC148, "taxi_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC148, name, "taxi_calc", "json");
    const present = Object.keys(SPEC148).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS148[key] ?? OP_ALIAS148[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS148).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (parking fees are parking_calc, parcel shipping is shipping_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("passFee", "perTripFee", "tripsPerPeriod") && subset(OPS148.pass!.fields)) op = "pass";
      else if (has("trips") && subset(OPS148.trips!.fields)) op = "trips";
      else if (has("budget") && subset(OPS148.budget!.fields)) op = "budget";
      else if (has("paidAmount") && subset(OPS148.implied!.fields)) op = "implied";
      else if (dims.some((nm) => /[AB]$/.test(nm)) && subset(OPS148.compare!.fields)) op = "compare";
      else if (has(...TRIP148, ...PLAN148, "people") && subset(OPS148.fare!.fields)) op = "fare";
      if (!op)
        bad(`taxi_calc needs op （类型，如 打车费/方案对比/套餐划算/预算能走多远/实付反推/多次打车） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS148[op!]!.zh}）`;
    }
    const def = OPS148[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt148(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };

    /* a tariff plan: every number is the user's. perKm is the
       marginal rate and always required; flagFall needs its
       includedKm; absent multiplier/minFare/extraFee/roundTo
       means 1/none and is said so. */
    interface Plan148 {
      flagFall?: number; includedKm: number; perKm: number;
      perMinute?: number; waitingPerMinute?: number;
      multiplier: number; minFare?: number; extraFee: number;
      roundTo?: number; note: string;
    }
    const planOf = (suffix: string, label: string): Plan148 => {
      const f = (n: string): string => `${n}${suffix}`;
      if (field(f("perKm")) === undefined)
        bad(`op=${op} (${def.zh}) needs ${f("perKm")} （里程单价，每公里多少钱；可以是 0） — no customary taxi rate is built in; nothing was done`);
      const perKm = ranged(f("perKm"), `里程单价${label}`, 0, 100000);
      const hasFlag = field(f("flagFall")) !== undefined;
      const hasIncl = field(f("includedKm")) !== undefined;
      if (hasFlag && !hasIncl)
        bad(`${f("flagFall")} （起步价${label}） needs ${f("includedKm")} （起步含公里，可以是 0） — how much distance the flag-fall includes is the tariff's rule and is not guessed; nothing was done`);
      if (!hasFlag && hasIncl)
        bad(`${f("includedKm")} （起步含公里${label}） only applies with ${f("flagFall")} （起步价）; give the flag-fall or remove the included distance; nothing was done`);
      const flagFall = hasFlag ? ranged(f("flagFall"), `起步价${label}`, 0, 1000000) : undefined;
      const includedKm = hasIncl ? ranged(f("includedKm"), `起步含公里${label}`, 0, 10000) : 0;
      const perMinute = optRanged(f("perMinute"), `每分钟时长费${label}`, 0, 100000);
      const waitingPerMinute = optRanged(f("waitingPerMinute"), `等待费每分钟${label}`, 0, 100000);
      const multiplier = optRanged(f("multiplier"), `倍数${label}`, 0, 1000, true) ?? 1;
      const minFare = optRanged(f("minFare"), `最低消费${label}`, 0, 1000000);
      const extraFee = optRanged(f("extraFee"), `附加费${label}`, 0, 1000000) ?? 0;
      const roundTo = optRanged(f("roundTo"), `取整到${label}`, 0, 10000, true);
      const parts: string[] = [hasFlag
        ? `起步价 ${fmt148(flagFall!)} 含 ${fmt148(includedKm)} 公里、超出每公里 ${fmt148(perKm)}`
        : `未给起步价、里程费从 0 公里起按每公里 ${fmt148(perKm)} 计（不是内置起步价，是你没给这项）`];
      parts.push(perMinute !== undefined
        ? `时长费每分钟 ${fmt148(perMinute)}` : "未给时长费、按没有计");
      if (waitingPerMinute !== undefined)
        parts.push(`等待费每分钟 ${fmt148(waitingPerMinute)}（在时长费之外另计，等待时长若已含在行程时长里请只给一处、免得重复计）`);
      parts.push(field(f("multiplier")) !== undefined
        ? `倍数 ${fmt148(multiplier)}（乘在起步+里程+时长+等待上，附加费在倍数之后加）`
        : "未给倍数、按 1 计");
      parts.push(minFare !== undefined
        ? `最低消费 ${fmt148(minFare)}（倍数与附加费之后再兜底）` : "未给最低消费、按没有计");
      if (field(f("extraFee")) !== undefined) parts.push(`附加费 ${fmt148(extraFee)}`);
      if (roundTo !== undefined)
        parts.push(`最后按 ${fmt148(roundTo)} 取整（四舍五入到最近的 ${fmt148(roundTo)}，取整在最低消费之后、可能低于最低消费）`);
      return {
        ...(flagFall !== undefined ? { flagFall } : {}),
        includedKm, perKm,
        ...(perMinute !== undefined ? { perMinute } : {}),
        ...(waitingPerMinute !== undefined ? { waitingPerMinute } : {}),
        multiplier,
        ...(minFare !== undefined ? { minFare } : {}),
        extraFee,
        ...(roundTo !== undefined ? { roundTo } : {}),
        note: parts.join("；"),
      };
    };
    const planDetails = (p: Plan148): Record<string, unknown> => ({
      ...(p.flagFall !== undefined ? { flagFall: p.flagFall } : {}),
      includedKm: p.includedKm, perKm: p.perKm,
      ...(p.perMinute !== undefined ? { perMinute: p.perMinute } : {}),
      ...(p.waitingPerMinute !== undefined ? { waitingPerMinute: p.waitingPerMinute } : {}),
      multiplier: p.multiplier,
      ...(p.minFare !== undefined ? { minFare: p.minFare } : {}),
      extraFee: p.extraFee,
      ...(p.roundTo !== undefined ? { roundTo: p.roundTo } : {}),
    });
    /* fare for one trip: (flag-fall + distance + time + waiting)
       x multiplier + extraFee, then minimum fare, then rounding.
       Monotone non-decreasing in distance when perKm >= 0. */
    const fareOf = (distanceKm: number, durationMinutes: number | undefined,
      waitingMinutes: number | undefined, p: Plan148):
      { fare: number; rawFare: number; distanceFee: number; timeFee: number;
        waitingFee: number; subtotal: number; minApplied: boolean } => {
      const distanceFee = (p.flagFall ?? 0) + p.perKm * Math.max(0, distanceKm - p.includedKm);
      const timeFee = p.perMinute !== undefined ? p.perMinute * (durationMinutes ?? 0) : 0;
      const waitingFee = p.waitingPerMinute !== undefined
        ? p.waitingPerMinute * (waitingMinutes ?? 0) : 0;
      const subtotal = distanceFee + timeFee + waitingFee;
      const beforeMin = subtotal * p.multiplier + p.extraFee;
      const minApplied = p.minFare !== undefined && beforeMin < p.minFare - 1e-9;
      const rawFare = minApplied ? p.minFare! : beforeMin;
      const fare = p.roundTo !== undefined
        ? Math.round(rawFare / p.roundTo) * p.roundTo : rawFare;
      return { fare, rawFare, distanceFee, timeFee, waitingFee, subtotal, minApplied };
    };
    /* trip inputs shared by fare/compare/budget/implied; the
       perMinute/duration and waiting pairs are checked per plan */
    const durationOpt = (): number | undefined =>
      optRanged("durationMinutes", "行程时长分钟", 0, 100000, true);
    const waitingOpt = (): number | undefined =>
      optRanged("waitingMinutes", "等待分钟", 0, 100000, true);
    const pairCheck = (p: Plan148, suffix: string, label: string,
      durationMinutes: number | undefined, waitingMinutes: number | undefined): void => {
      if (p.perMinute !== undefined && durationMinutes === undefined)
        bad(`${suffix ? `perMinute${suffix}` : "perMinute"} （每分钟时长费${label}） needs durationMinutes （行程时长分钟） — how long the trip takes is not guessed from the distance; nothing was done`);
      if (p.waitingPerMinute !== undefined && waitingMinutes === undefined)
        bad(`${suffix ? `waitingPerMinute${suffix}` : "waitingPerMinute"} （等待费每分钟${label}） needs waitingMinutes （等待分钟）; nothing was done`);
      if (waitingMinutes !== undefined && p.waitingPerMinute === undefined)
        bad(`waitingMinutes （等待分钟） needs ${suffix ? `waitingPerMinute${suffix}` : "waitingPerMinute"} （等待费每分钟${label}，可以是 0） — the waiting rate is not guessed; nothing was done`);
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "fare": {
        const distanceKm = ranged("distanceKm", "里程公里", 0, 100000, true);
        const durationMinutes = durationOpt();
        const waitingMinutes = waitingOpt();
        const plan = planOf("", "");
        pairCheck(plan, "", "", durationMinutes, waitingMinutes);
        const r = fareOf(distanceKm, durationMinutes, waitingMinutes, plan);
        const people = optInt("people", "人数", 1, 1000);
        Object.assign(details, { distanceKm,
          ...(durationMinutes !== undefined ? { durationMinutes,
            avgSpeedKmh: distanceKm / (durationMinutes / 60) } : {}),
          ...(waitingMinutes !== undefined ? { waitingMinutes } : {}),
          ...planDetails(plan),
          distanceFee: r.distanceFee, timeFee: r.timeFee, waitingFee: r.waitingFee,
          subtotal: r.subtotal, rawFare: r.rawFare, fare: r.fare, minApplied: r.minApplied,
          ...(people !== undefined ? { people, perPersonExact: r.fare / people,
            sharesRounded: allocateCents(r.fare, Array(people).fill(1)) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`跑 ${fmt148(distanceKm)} 公里${durationMinutes !== undefined ? `、行程 ${fmt148(durationMinutes)} 分钟（平均时速 ${fmt148(distanceKm / (durationMinutes / 60))} 公里/小时）` : ""}${waitingMinutes !== undefined ? `、等待 ${fmt148(waitingMinutes)} 分钟` : ""}；计费口径按你给的：${plan.note}`);
        lines.push(`起步+里程 ${toolMoneyText(r.distanceFee, cur)}${plan.perMinute !== undefined ? `、时长费 ${toolMoneyText(r.timeFee, cur)}` : ""}${plan.waitingPerMinute !== undefined ? `、等待费 ${toolMoneyText(r.waitingFee, cur)}` : ""}，小计 ${toolMoneyText(r.subtotal, cur)}，车费 ${toolMoneyText(r.fare, cur)}${r.minApplied ? `（倍数与附加费后本应 ${toolMoneyText(plan.multiplier * r.subtotal + plan.extraFee, cur)}，已按最低消费计）` : ""}${plan.roundTo !== undefined && Math.abs(r.fare - r.rawFare) > 1e-9 ? `（取整前 ${toolMoneyText(r.rawFare, cur)}）` : ""}`);
        if (people !== undefined && people > 1)
          lines.push(`${people} 人分摊人均 ${toolMoneyText(r.fare / people, cur)}（分配到分：${(details.sharesRounded as number[]).map((v) => toolMoneyText(v, cur)).join(" / ")}）`);
        break;
      }
      case "compare": {
        const distanceKm = ranged("distanceKm", "里程公里", 0, 100000, true);
        const durationMinutes = durationOpt();
        const waitingMinutes = waitingOpt();
        const nameA = field("optionAName") !== undefined ? toolShortLabel(field("optionAName"), "optionAName") : "A方案";
        const nameB = field("optionBName") !== undefined ? toolShortLabel(field("optionBName"), "optionBName") : "B方案";
        const planA = planOf("A", "（A方案）");
        const planB = planOf("B", "（B方案）");
        pairCheck(planA, "A", "（A方案）", durationMinutes, waitingMinutes);
        pairCheck(planB, "B", "（B方案）", durationMinutes, waitingMinutes);
        const fareA = fareOf(distanceKm, durationMinutes, waitingMinutes, planA).fare;
        const fareB = fareOf(distanceKm, durationMinutes, waitingMinutes, planB).fare;
        const cheaper = Math.abs(fareA - fareB) <= 1e-9 ? "tie" : fareA < fareB ? "A" : "B";
        /* crossover scan, 0.1 km steps to 300 km, duration and
           waiting held fixed as given (stated); beyond the
           horizon nothing is claimed */
        const flips: { distanceKm: number; cheaper: string }[] = [];
        let prevSign = 0;
        for (let i = 1; i <= 3000; i++) {
          const d = i / 10;
          const diff = fareOf(d, durationMinutes, waitingMinutes, planA).fare
            - fareOf(d, durationMinutes, waitingMinutes, planB).fare;
          const sign = Math.abs(diff) <= 1e-9 ? 0 : diff < 0 ? -1 : 1;
          if (sign !== 0) {
            if (prevSign !== 0 && sign !== prevSign)
              flips.push({ distanceKm: d, cheaper: sign < 0 ? "A" : "B" });
            prevSign = sign;
          }
        }
        Object.assign(details, { distanceKm,
          ...(durationMinutes !== undefined ? { durationMinutes } : {}),
          ...(waitingMinutes !== undefined ? { waitingMinutes } : {}),
          optionAName: nameA, optionBName: nameB,
          planA: planDetails(planA), planB: planDetails(planB),
          fareA, fareB, cheaper, diff: Math.abs(fareA - fareB),
          flips: flips.slice(0, 20), flipCount: flips.length, scanKm: 300, scanStepKm: 0.1,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`同跑 ${fmt148(distanceKm)} 公里${durationMinutes !== undefined ? `、行程 ${fmt148(durationMinutes)} 分钟` : ""}${waitingMinutes !== undefined ? `、等待 ${fmt148(waitingMinutes)} 分钟` : ""}`);
        lines.push(`${safeEcho(nameA)}：${planA.note} → ${toolMoneyText(fareA, cur)}`);
        lines.push(`${safeEcho(nameB)}：${planB.note} → ${toolMoneyText(fareB, cur)}`);
        lines.push(cheaper === "tie"
          ? `跑这个里程两边一样，都是 ${toolMoneyText(fareA, cur)}`
          : `跑这个里程 ${safeEcho(cheaper === "A" ? nameA : nameB)} 便宜 ${toolMoneyText(Math.abs(fareA - fareB), cur)}`);
        lines.push(flips.length
          ? `（按 0.1 公里步长扫到 300 公里、行程与等待时长固定按你给的不变：${flips.slice(0, 5).map((fl) => `跑到 ${fmt148(fl.distanceKm)} 公里起 ${safeEcho(fl.cheaper === "A" ? nameA : nameB)} 开始更便宜`).join("；")}${flips.length > 5 ? `；共翻转 ${flips.length} 次` : ""}；真实行程时长会随里程变，300 公里以外不下结论）`
          : "（按 0.1 公里步长扫到 300 公里、行程与等待时长固定按你给的不变，便宜的一边没有翻转过；300 公里以外不下结论）");
        break;
      }
      case "pass": {
        const passFee = ranged("passFee", "套餐费", 0, 1000000, true);
        const perTripFee = ranged("perTripFee", "单次车费", 0, 1000000, true);
        const breakeven = passFee / perTripFee;
        const tripsToBeat = Math.floor(breakeven + 1e-9) + 1;
        const equalTrips = Math.abs(breakeven - Math.round(breakeven)) <= 1e-9
          ? Math.round(breakeven) : undefined;
        const tripsPerPeriod = optInt("tripsPerPeriod", "每期次数", 0, 1000);
        Object.assign(details, { passFee, perTripFee,
          breakevenTrips: breakeven, tripsToBeat,
          ...(equalTrips !== undefined ? { equalTrips } : {}),
          ...(tripsPerPeriod !== undefined ? { tripsPerPeriod,
            payAsYouGo: tripsPerPeriod * perTripFee,
            diff: tripsPerPeriod * perTripFee - passFee,
            verdict: tripsPerPeriod * perTripFee > passFee ? "pass"
              : tripsPerPeriod * perTripFee < passFee ? "pay_as_you_go" : "tie" } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`套餐 ${toolMoneyText(passFee, cur)}、单次 ${toolMoneyText(perTripFee, cur)}：每期打 ${fmt148(breakeven)} 次正好回本${equalTrips !== undefined ? `（打 ${equalTrips} 次两边一样）` : ""}，打到 ${tripsToBeat} 次起套餐开始更便宜`);
        if (tripsPerPeriod !== undefined) {
          const payg = tripsPerPeriod * perTripFee;
          lines.push(`按你给的每期 ${tripsPerPeriod} 次：单次付共 ${toolMoneyText(payg, cur)}，${payg > passFee ? `套餐省 ${toolMoneyText(payg - passFee, cur)}` : payg < passFee ? `单次付省 ${toolMoneyText(passFee - payg, cur)}，套餐不划算` : "两边一样"}`);
        } else {
          lines.push("（未给每期次数，只报回本次次数、不判划不划算；一期按几天/几周算由你定，这里不内置周期）");
        }
        break;
      }
      case "budget": {
        const budget = ranged("budget", "打车预算", 0, 1000000);
        const durationMinutes = durationOpt();
        const waitingMinutes = waitingOpt();
        const plan = planOf("", "");
        pairCheck(plan, "", "", durationMinutes, waitingMinutes);
        if (plan.perKm <= 0)
          bad(`perKm （里程单价） given is 0 — at a zero per-km rate the fare never grows with distance, so there is no maximum distance to compute; nothing was done`);
        const feeAt = (d: number): number =>
          fareOf(d, durationMinutes, waitingMinutes, plan).fare;
        const feeAtZero = feeAt(0);
        lines.push(`预算 ${toolMoneyText(budget, cur)}${durationMinutes !== undefined ? `、行程 ${fmt148(durationMinutes)} 分钟` : ""}${waitingMinutes !== undefined ? `、等待 ${fmt148(waitingMinutes)} 分钟` : ""}；计费口径按你给的：${plan.note}`);
        if (feeAtZero > budget + 1e-9) {
          Object.assign(details, { budget,
            ...(durationMinutes !== undefined ? { durationMinutes } : {}),
            ...(waitingMinutes !== undefined ? { waitingMinutes } : {}),
            ...planDetails(plan), maxDistanceKm: 0, feeAtZero,
            ...(cur ? { currency: cur } : {}) });
          lines.push(`预算不够起步：还没跑里程、只算起步价/时长/等待/倍数/附加费/最低消费就要 ${toolMoneyText(feeAtZero, cur)}，超过预算——能走 0 公里`);
          break;
        }
        const MAXH = 10000000; /* 100000 km in 0.01 km steps */
        if (feeAt(MAXH / 100) <= budget + 1e-9) {
          Object.assign(details, { budget,
            ...(durationMinutes !== undefined ? { durationMinutes } : {}),
            ...(waitingMinutes !== undefined ? { waitingMinutes } : {}),
            ...planDetails(plan), maxDistanceKmAtLeast: MAXH / 100,
            feeAtMax: feeAt(MAXH / 100),
            ...(cur ? { currency: cur } : {}) });
          lines.push(`按这个价跑满 100000 公里也只要 ${toolMoneyText(feeAt(MAXH / 100), cur)}，在预算内——上限超过这里的计算范围，不报一个假上限`);
          break;
        }
        let lo = 0, hi = MAXH;
        while (lo < hi) {
          const mid = Math.floor((lo + hi + 1) / 2);
          if (feeAt(mid / 100) <= budget + 1e-9) lo = mid; else hi = mid - 1;
        }
        const maxDistanceKm = lo / 100;
        const feeAtMax = feeAt(maxDistanceKm);
        const nextFee = feeAt((lo + 1) / 100);
        Object.assign(details, { budget,
          ...(durationMinutes !== undefined ? { durationMinutes } : {}),
          ...(waitingMinutes !== undefined ? { waitingMinutes } : {}),
          ...planDetails(plan), maxDistanceKm, feeAtMax, nextStepFee: nextFee,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`最多走 ${fmt148(maxDistanceKm)} 公里，车费 ${toolMoneyText(feeAtMax, cur)}；再多走 0.01 公里要 ${toolMoneyText(nextFee, cur)}、超预算（按 0.01 公里算，行程与等待时长固定按你给的不变）`);
        break;
      }
      case "implied": {
        const paid = ranged("paidAmount", "实付金额", 0, 1000000);
        const durationMinutes = durationOpt();
        const waitingMinutes = waitingOpt();
        const hasDistance = field("distanceKm") !== undefined;
        const hasPlan = PLAN148.some((nm) => field(nm) !== undefined);
        if (hasDistance && hasPlan)
          bad(`op=implied （实付反推） takes paidAmount + distanceKm （反推折合每公里） or paidAmount + a rate plan （反推里程）, not both — with distance and a plan that is op=fare （打车费）; nothing was done`);
        if (hasDistance) {
          const distanceKm = ranged("distanceKm", "里程公里", 0, 100000, true);
          if (waitingMinutes !== undefined)
            bad(`waitingMinutes （等待分钟） without a rate plan says nothing here — give the plan to invert the distance, or drop waitingMinutes; nothing was done`);
          const perKmEff = paid / distanceKm;
          Object.assign(details, { paidAmount: paid, distanceKm,
            ...(durationMinutes !== undefined ? { durationMinutes,
              effectivePerMinute: paid / durationMinutes } : {}),
            effectivePerKm: perKmEff,
            ...(cur ? { currency: cur } : {}) });
          lines.push(`跑 ${fmt148(distanceKm)} 公里${durationMinutes !== undefined ? `、行程 ${fmt148(durationMinutes)} 分钟` : ""}，实付 ${toolMoneyText(paid, cur)}，折合每公里 ${toolMoneyText(perKmEff, cur)}${durationMinutes !== undefined ? `、折合每分钟 ${toolMoneyText(paid / durationMinutes, cur)}` : ""}`);
          lines.push("（只凭实付与里程分不开是起步价、里程单价、时长费还是倍数在起作用；给计费口径可反推实际里程）");
        } else if (hasPlan) {
          const plan = planOf("", "");
          pairCheck(plan, "", "", durationMinutes, waitingMinutes);
          if (plan.roundTo !== undefined)
            bad(`roundTo （取整到） given — a rounded paid amount cannot be inverted into an exact distance; drop roundTo or use op=fare to price a known distance; nothing was done`);
          if (plan.perKm <= 0)
            bad(`perKm （里程单价） given is 0 — the fare does not grow with distance, so no distance can be implied from the paid amount; nothing was done`);
          if (plan.minFare !== undefined && paid < plan.minFare - 1e-9)
            bad(`paidAmount （实付金额） ${fmt148(paid)} is below the minFare （最低消费） ${fmt148(plan.minFare)} given — the figures do not add up (the tariff may differ); nothing was done`);
          const base = (plan.flagFall ?? 0)
            + (plan.perMinute !== undefined ? plan.perMinute * durationMinutes! : 0)
            + (plan.waitingPerMinute !== undefined ? plan.waitingPerMinute * waitingMinutes! : 0);
          const core = (paid - plan.extraFee) / plan.multiplier;
          const plateauFee = base * plan.multiplier + plan.extraFee;
          Object.assign(details, { paidAmount: paid,
            ...(durationMinutes !== undefined ? { durationMinutes } : {}),
            ...(waitingMinutes !== undefined ? { waitingMinutes } : {}),
            ...planDetails(plan),
            ...(cur ? { currency: cur } : {}) });
          if (core < base - 1e-9
            && !(plan.minFare !== undefined && Math.abs(paid - plan.minFare) <= 1e-9))
            bad(`paidAmount （实付金额） ${fmt148(paid)} is below the flag-fall/time/waiting base ${fmt148(plateauFee)} at this tariff — the figures do not add up (the tariff may differ); nothing was done`);
          if (plan.minFare !== undefined && Math.abs(paid - plan.minFare) <= 1e-9
            && plateauFee <= plan.minFare + 1e-9) {
            /* paid exactly the minimum fare: every distance
               whose metered fare stays under the minimum pays
               the same, so only the interval is recoverable */
            const upTo = plan.includedKm
              + Math.max(0, (plan.minFare - plan.extraFee) / plan.multiplier - base) / plan.perKm;
            Object.assign(details, { distanceUpToKm: upTo, plateau: "min_fare" });
            lines.push(`实付 ${toolMoneyText(paid, cur)} 正好是最低消费；计费口径按你给的：${plan.note}`);
            lines.push(`实际里程在 0 到 ${fmt148(upTo)} 公里之间（这段里程内车费都被最低消费兜住、只能定到这个区间；假设没有优惠券之类未给的减免）`);
          } else if (Math.abs(core - base) <= 1e-9) {
            Object.assign(details, { distanceUpToKm: plan.includedKm, plateau: "flag_fall" });
            lines.push(`实付 ${toolMoneyText(paid, cur)} 正好是起步价那一档；计费口径按你给的：${plan.note}`);
            lines.push(plan.includedKm > 0
              ? `实际里程在 0 到 ${fmt148(plan.includedKm)} 公里之间（起步含里程内车费不变、只能定到这个区间；假设没有优惠券之类未给的减免）`
              : "实际里程是 0 公里（起步不含里程，实付只够起步那一档；假设没有优惠券之类未给的减免）");
          } else {
            const distanceKm = plan.includedKm + (core - base) / plan.perKm;
            Object.assign(details, { impliedDistanceKm: distanceKm });
            lines.push(`实付 ${toolMoneyText(paid, cur)}；计费口径按你给的：${plan.note}`);
            lines.push(`反推实际里程 ${fmt148(distanceKm)} 公里（假设没有优惠券之类未给的减免；回代 op=fare 应得实付数）`);
          }
        } else {
          bad(`op=implied （实付反推） needs paidAmount plus distanceKm （反推折合每公里）, or paidAmount plus a rate plan with perKm （反推里程）; nothing was done`);
        }
        break;
      }
      case "trips": {
        const vv = field("trips");
        if (!Array.isArray(vv) || vv.length < 1 || vv.length > 200)
          bad(`op=trips （多次打车） needs trips like [["上班",12],["机场",30,45]] （标签，每次公里，可选每次分钟） with at least 1 row, got ${showVal(vv)}; nothing was done`);
        const plan = planOf("", "");
        if (plan.waitingPerMinute !== undefined)
          bad(`waitingPerMinute （等待费每分钟） cannot apply to op=trips （多次打车） — trip rows carry no waiting minutes; price those trips one by one with op=fare; nothing was done`);
        const labels: string[] = [];
        const fares: number[] = [];
        const kmEach: number[] = [];
        let totalKm = 0, totalFare = 0;
        for (const [i, rawRow] of (vv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)
            || typeof row[0] !== "string")
            bad(`trips row ${i + 1} must be [标签，每次公里] or [标签，每次公里，每次分钟]; nothing was done`);
          const label = toolShortLabel(row[0], `trips row ${i + 1} 标签`);
          const km = numIn(row[1], `trips row ${i + 1} 公里`, 0, 100000, true);
          const mins = row.length === 3
            ? numIn(row[2], `trips row ${i + 1} 分钟`, 0, 100000, true) : undefined;
          if (plan.perMinute !== undefined && mins === undefined)
            bad(`trips row ${i + 1} needs its minutes as the third element — perMinute （每分钟时长费） is given and each trip's duration is not guessed; nothing was done`);
          if (plan.perMinute === undefined && mins !== undefined)
            bad(`trips row ${i + 1} gives minutes but no perMinute （每分钟时长费） is given — give the time rate or drop the minutes; nothing was done`);
          const fare = fareOf(km, mins, undefined, plan).fare;
          labels.push(label);
          fares.push(fare);
          kmEach.push(km);
          totalKm += km;
          totalFare += fare;
        }
        Object.assign(details, { tripCount: labels.length, labels, kmEach,
          faresEach: fares, totalKm, totalFare,
          avgFare: totalFare / labels.length, maxFare: Math.max(...fares),
          ...planDetails(plan), ...(cur ? { currency: cur } : {}) });
        lines.push(`共 ${labels.length} 次、合计跑 ${fmt148(totalKm)} 公里；计费口径按你给的：${plan.note}（每次上车单独算，起步价/最低消费/倍数每次重新起算）`);
        lines.push(labels.map((lb, i) =>
          `${safeEcho(lb)} ${toolMoneyText(fares[i]!, cur)}`).join("；"));
        lines.push(`总车费 ${toolMoneyText(totalFare, cur)}，平均每次 ${toolMoneyText(totalFare / labels.length, cur)}，最贵一次 ${toolMoneyText(Math.max(...fares), cur)}`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（起步价/含里程/里程单价/时长费/等待费/倍数/最低消费/附加费一律由你给，不内置任何城市或平台的计价制度、不查价；"
      + "只算数，不建议坐哪家走哪条路；停车费是 parking_calc、包裹运费是 shipping_calc、裸比例是 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "taxi_calc",
    description: "Deterministic taxi / ride-hailing fare maths — never work out flag-fall, included kilometres, time/waiting fees, multiplier order or minimum fare in your head （打车费 网约车计价 起步价 含里程 里程单价 时长费 等待费 倍数 最低消费 方案对比 套餐划算 预算能走多远 实付反推 多次打车）. No city or platform tariff built in: no customary flag-fall, included distance, per-km rate, time fee, night multiplier or minimum fare is ever defaulted. perKm is always required (0 allowed); flagFall needs includedKm with it (0 allowed, not guessed); absent flag-fall means perKm counts from 0 km, stated. perMinute needs durationMinutes (no speed guessed); waitingMinutes and waitingPerMinute come together and waiting is added on top of the time fee (stated, do not double-count). Absent multiplier means 1, absent minFare/extraFee/roundTo means none, stated. Order: (flag-fall + distance + time + waiting) x multiplier + extraFee, then minimum fare, then optional cash rounding to roundTo. op=fare distanceKm (+durationMinutes/waitingMinutes) + rate plan (+people) -> fare with components and per-person split to the cent. op=compare distance + option A plan fields (perKmA...) + option B plan fields -> each fare, cheaper option, and where the cheaper one flips scanning 0.1 km steps to 300 km with duration/waiting held fixed (stated). op=pass passFee + perTripFee (+tripsPerPeriod) -> break-even trips and, only if trips given, whether the pass pays. op=budget budget + rate plan -> maximum distance to 0.01 km that fits, verified by the next 0.01 km exceeding. op=implied paidAmount + distanceKm -> effective per-km rate (flag-fall/time/multiplier cannot be separated from a total and that is said); or paidAmount + rate plan -> the exact distance, or the flag-fall/minimum plateau interval it must lie in. op=trips trips [[label,km] or [label,km,minutes],...] + rate plan -> each fare (flag-fall/minimum reset per trip, stated), total and average. Missing op inferred only from an unambiguous field set. Parking parking_calc, parcels shipping_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC148).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "fare 打车费， compare 方案对比， pass 套餐划算， budget 预算能走多远， implied 实付反推， trips 多次打车 (inferred from an unambiguous field set only)",
            distanceKm: "trip distance in kilometres （里程公里）",
            durationMinutes: "trip duration in minutes （行程时长分钟）; required with perMinute",
            waitingMinutes: "waiting minutes （等待分钟）; requires waitingPerMinute",
            flagFall: "flag-fall / starting fare （起步价）; requires includedKm",
            includedKm: "kilometres included in the flag-fall, may be 0 （起步含公里）; requires flagFall",
            perKm: "price per kilometre beyond the included distance （里程单价）; always required, may be 0",
            perMinute: "time fee per minute （每分钟时长费）; requires durationMinutes",
            waitingPerMinute: "waiting fee per minute （等待费每分钟）; requires waitingMinutes",
            multiplier: "multiplier on flag-fall+distance+time+waiting, e.g. 1.5 night （倍数）; absent = 1",
            minFare: "minimum fare applied after multiplier and extraFee （最低消费）; absent = none",
            extraFee: "extra fee added after the multiplier, e.g. tolls （附加费/过路费）; absent = 0",
            roundTo: "cash rounding step applied last, e.g. 1 （取整到）; absent = no rounding",
            people: "headcount to split the fare among （人数）",
            passFee: "pass / package price （套餐费） for op=pass",
            perTripFee: "pay-as-you-go fare per trip （单次车费） for op=pass",
            tripsPerPeriod: "trips per period given by the user （每期次数）; absent = break-even only, no verdict",
            budget: "taxi budget （打车预算） for op=budget",
            paidAmount: "amount actually paid （实付金额） for op=implied",
            trips: "rows [[label,km] or [label,km,minutes],...] （打车记录） for op=trips",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? (name.endsWith("A") ? `Option A plan field ${name} (same meaning as ${name.slice(0, -1)})`
            : name.endsWith("B") ? `Option B plan field ${name} (same meaning as ${name.slice(0, -1)})` : name),
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, taxiCalc);
}
