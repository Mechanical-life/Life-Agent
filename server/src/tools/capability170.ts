// loop170 capability batch: running_calc — deterministic
// running quantities （跑步计算 每周量 每周几次每次多少公里
// 共几周 间歇量 几组每组多少米共多少米 长距离占比 一次长
// 距离多少公里占一周多少 跑鞋里程 共跑多少公里一双跑多少
// 公里要几双 用品用量 每次用几个共几次要几包 跑步支出 每
// 次跑步多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 200-tool catalog covers cycling/hiking/
// swimming/fishing/camping quantities and pace_calc does running
// pace/splits/cadence/treadmill, but nothing does running
// quantities: grep running_calc/跑鞋/间歇跑 in every stage file
// hits nothing (pace_calc running pace only, cycling_calc cycling
// quantities, swimming_calc swimming quantities).
// "每周跑 4 次、每次 8 公里 45 分钟、共 10 周，每周多少公里
// 共多少" / "间歇 8 组、每组 400 米、每组 100 秒、休息 7 次
// 每次 90 秒、热身 1000 米放松 800 米，共多少米共多久" /
// "一周共 40 公里、一次长距离 16 公里、其他跑 3 次，长距离
// 占多少其他每次多少" / "共跑 1500 公里、一双跑 600 公里、
// 一双 500 块、已有 1 双，要几双多少钱" / "每次用 2 个、共
// 30 次、一包 10 个、一包 60 块、已有 5 个，要几包多少钱" /
// "跑 20 次、每次报名 30 教练 50 交通 10 其他 5、一次花
// 300、2 个人，共多少钱每人多少" fall back to the model doing
// multiply-add-divide arithmetic in its head, where one slip is
// a week or a pair short.
// Rules (stated in results): NO weekly frequency or amount,
// interval size or rest pattern, long-run share standard, shoe
// life, supply use, price, customary spend or any running
// regulation/limit is built in — every run/kilometre/metre/
// second/minute/week/pair/unit/person/price figure is the
// user's (their own plan, their own count, their own measured
// figures), never a training recommendation or a market/
// customary default looked up or assumed; a missing figure
// refuses instead of guessing one (runs per week without
// kilometres per run, reps without metres per rep, rests
// without seconds per rest or the reverse, long run without
// weekly kilometres, total kilometres without kilometres per
// pair, pack price without units per pack all refuse).
// This tool does arithmetic on the user's figures only: it does
// not judge whether an amount or share is right, whether
// running is safe, allowed or proper, and says so. Pace is
// pace_calc, not recomputed here.
// Units are named in the field and never converted silently
// (kmPerRun kilometres, metersPerRep metres, secondsPerRep
// seconds, kmPerPair kilometres); metres to kilometres and
// seconds to minutes/hours are same-unit arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only
// in safe shape.
// Arithmetic only — no running advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt170(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef170 { zh: string; fields: string[] }
const OPS170: Record<string, OpDef170> = {
  weekly: { zh: "每周量", fields: ["runsPerWeek", "kmPerRun", "minutesPerRun", "weeks"] },
  intervals: { zh: "间歇量", fields: ["reps", "metersPerRep", "secondsPerRep", "rests", "restSecondsPerRest", "warmupMeters", "cooldownMeters"] },
  longrun: { zh: "长距离占比", fields: ["longRunKm", "weeklyKm", "otherRuns"] },
  shoes: { zh: "跑鞋里程", fields: ["totalKm", "kmPerPair", "pricePerPair", "pairsAtHome", "currency"] },
  supplies: { zh: "用品用量", fields: ["unitsPerRun", "runs", "unitsPerPack", "pricePerPack", "alreadyHaveUnits", "currency"] },
  budget: { zh: "跑步支出", fields: ["runs", "entryPerRun", "coachPerRun", "transportPerRun", "gearPerRun", "otherPerRun", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS170: Record<string, string> = {
  weekly: "weekly", "每周量": "weekly", "每周跑多少公里": "weekly", "每周几次每次多少公里": "weekly",
  intervals: "intervals", "间歇量": "intervals", "几组每组多少米": "intervals", "间歇共多少米": "intervals",
  longrun: "longrun", "长距离占比": "longrun", "长距离占一周多少": "longrun", "一次长距离多少公里": "longrun",
  shoes: "shoes", "跑鞋里程": "shoes", "一双跑多少公里要几双": "shoes", "跑鞋要几双": "shoes",
  supplies: "supplies", "用品用量": "supplies", "每次用几个要几包": "supplies", "跑步用品要几包": "supplies",
  budget: "budget", "跑步支出": "budget", "每次跑步多少钱": "budget", "跑步共花多少": "budget",
};

const SPEC170: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  runsPerWeek: ["runsPerWeek", "每周几次", "一周跑几次"],
  kmPerRun: ["kmPerRun", "每次跑多少公里", "一回多少公里"],
  minutesPerRun: ["minutesPerRun", "每次跑几分钟", "一回几分钟"],
  weeks: ["weeks", "共几周", "周数"],
  reps: ["reps", "几组", "间歇组数"],
  metersPerRep: ["metersPerRep", "每组多少米", "一组米数"],
  secondsPerRep: ["secondsPerRep", "每组几秒", "一组秒数"],
  rests: ["rests", "休息几次", "休息次数"],
  restSecondsPerRest: ["restSecondsPerRest", "每次休息几秒", "一歇几秒"],
  warmupMeters: ["warmupMeters", "热身多少米", "热身米数"],
  cooldownMeters: ["cooldownMeters", "放松多少米", "放松米数"],
  longRunKm: ["longRunKm", "长距离多少公里", "一次长距离公里数"],
  weeklyKm: ["weeklyKm", "一周共多少公里", "每周总公里数"],
  otherRuns: ["otherRuns", "其他跑几次", "其余次数"],
  totalKm: ["totalKm", "共跑多少公里", "总公里数"],
  kmPerPair: ["kmPerPair", "一双跑多少公里", "每双可用公里数"],
  pricePerPair: ["pricePerPair", "一双多少钱", "每双价格"],
  pairsAtHome: ["pairsAtHome", "已有几双", "家里还有几双"],
  unitsPerRun: ["unitsPerRun", "每次用几个", "一回用几个"],
  runs: ["runs", "共几次", "跑步次数"],
  unitsPerPack: ["unitsPerPack", "一包几个", "每包个数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHaveUnits: ["alreadyHaveUnits", "已有几个", "家里还有几个"],
  entryPerRun: ["entryPerRun", "每次报名多少钱", "报名每次支出"],
  coachPerRun: ["coachPerRun", "每次教练多少钱", "教练每次支出"],
  transportPerRun: ["transportPerRun", "每次交通多少钱", "交通每次支出"],
  gearPerRun: ["gearPerRun", "每次装备多少钱", "装备每次支出"],
  otherPerRun: ["otherPerRun", "每次其他多少钱", "其他每次支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  people: ["people", "几个人", "人数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability170Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const runningCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC170, "running_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC170, name, "running_calc", "json");
    const present = Object.keys(SPEC170).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS170[key] ?? OP_ALIAS170[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS170).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (running pace is pace_calc, cycling quantities are cycling_calc, swimming quantities are swimming_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("runsPerWeek", "kmPerRun", "minutesPerRun", "weeks") && subset(OPS170.weekly!.fields)) op = "weekly";
      else if (has("reps", "metersPerRep", "secondsPerRep", "rests", "restSecondsPerRest", "warmupMeters", "cooldownMeters") && subset(OPS170.intervals!.fields)) op = "intervals";
      else if (has("longRunKm", "weeklyKm", "otherRuns") && subset(OPS170.longrun!.fields)) op = "longrun";
      else if (has("kmPerPair", "pricePerPair", "pairsAtHome") && subset(OPS170.shoes!.fields)) op = "shoes";
      else if (has("unitsPerRun", "unitsPerPack", "pricePerPack", "alreadyHaveUnits") && subset(OPS170.supplies!.fields)) op = "supplies";
      else if (has("entryPerRun", "coachPerRun", "transportPerRun", "gearPerRun", "otherPerRun", "fixedTotal") && subset(OPS170.budget!.fields)) op = "budget";
      if (!op)
        bad(`running_calc needs op （类型，如 每周量/间歇量/长距离占比/跑鞋里程/用品用量/跑步支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS170[op!]!.zh}）`;
    }
    const def = OPS170[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt170(n)}; nothing was done`);
      return n;
    };
    const posOf = (name: string, zh: string, max: number): number => {
      const n = ranged(name, zh, 0, max);
      if (n <= 0)
        bad(`${name} (${zh}) must be above 0 — a zero ${zh} prices nothing here; nothing was done`);
      return n;
    };
    const optPos = (name: string, zh: string, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return posOf(name, zh, max);
    };
    const finite = (x: number, what: string): number => {
      if (!Number.isFinite(x) || Math.abs(x) > 1e15)
        bad(`the given ${what} run past what can be priced here; nothing was done`);
      return x;
    };
    const need = (names: string[], zh: string): void => {
      for (const nm of names) {
        if (field(nm) === undefined)
          bad(`op=${op} (${def.zh}) needs ${names.join(" + ")} together (${zh}) — a missing figure is yours to give and is never built in or guessed; nothing was done`);
      }
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "weekly": {
        need(["runsPerWeek", "kmPerRun"], "每周几次+每次跑多少公里");
        const runsPerWeek = intOf("runsPerWeek", "每周几次", 1, 1e9);
        const kmPerRun = posOf("kmPerRun", "每次跑多少公里", 1e12);
        const minutesPerRun = optPos("minutesPerRun", "每次跑几分钟", 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyKmTotal = finite(runsPerWeek * kmPerRun, "runs and kilometres");
        const extra: Record<string, unknown> = {};
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalKmSpan = finite(weeklyKmTotal * weeks, "weekly kilometres and weeks");
          const totalRuns = finite(runsPerWeek * weeks, "runs and weeks");
          Object.assign(extra, { weeks, totalKm: totalKmSpan, totalRuns });
          spanText = `；按你给的共 ${weeks} 周共跑 ${fmt170(totalRuns)} 次、共约 ${fmt170(totalKmSpan)} 公里`;
        }
        let minuteText = "（未给每次跑几分钟，每周几分钟未算并明说）";
        if (minutesPerRun !== undefined) {
          const weeklyMinutes = finite(runsPerWeek * minutesPerRun, "runs and minutes");
          extra.minutesPerRun = minutesPerRun;
          extra.weeklyMinutes = weeklyMinutes;
          minuteText = `；按你给的每次 ${fmt170(minutesPerRun)} 分钟，每周共约 ${fmt170(weeklyMinutes)} 分钟（约 ${fmt170(weeklyMinutes / 60)} 小时，分钟换小时是同单位直算）`;
          if (weeks !== undefined) {
            const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
            extra.totalMinutes = totalMinutes;
            minuteText += `、${weeks} 周共约 ${fmt170(totalMinutes)} 分钟`;
          }
        }
        Object.assign(details, { runsPerWeek, kmPerRun, weeklyKm: weeklyKmTotal,
          avgKmPerDay: weeklyKmTotal / 7, ...extra });
        lines.push(`按你给的每周跑 ${runsPerWeek} 次、每次 ${fmt170(kmPerRun)} 公里：每周共约 ${fmt170(weeklyKmTotal)} 公里（平均每天约 ${fmt170(weeklyKmTotal / 7)} 公里，一周七天直算）${spanText}${minuteText}`);
        lines.push("（每周几次、每次多少公里几分钟、共几周都由你给，不内置任何每周次数或跑量；跑得够不够、合不合适安不安全不判断）");
        break;
      }
      case "intervals": {
        need(["reps", "metersPerRep"], "几组+每组多少米");
        const reps = intOf("reps", "几组", 1, 1e9);
        const metersPerRep = posOf("metersPerRep", "每组多少米", 1e12);
        const secondsPerRep = optPos("secondsPerRep", "每组几秒", 1e9);
        if ((field("rests") === undefined) !== (field("restSecondsPerRest") === undefined))
          bad(`rests + restSecondsPerRest （休息几次+每次休息几秒） go together — how often and how long you rest is yours to give and no rest pattern is built in or guessed; nothing was done`);
        const rests = field("rests") === undefined ? undefined
          : intOf("rests", "休息几次", 0, 1e9);
        const restSecondsPerRest = optPos("restSecondsPerRest", "每次休息几秒", 1e9);
        const warmupMeters = optPos("warmupMeters", "热身多少米", 1e12);
        const cooldownMeters = optPos("cooldownMeters", "放松多少米", 1e12);
        const intervalMeters = finite(reps * metersPerRep, "reps and metres");
        const extraMeters = finite((warmupMeters ?? 0) + (cooldownMeters ?? 0), "warmup and cooldown metres");
        const totalMeters = finite(intervalMeters + extraMeters, "interval and extra metres");
        const extra: Record<string, unknown> = {};
        let timeText = "（未给每组几秒，间歇共几秒未算并明说）";
        let workSeconds: number | undefined;
        if (secondsPerRep !== undefined) {
          workSeconds = finite(reps * secondsPerRep, "reps and seconds");
          Object.assign(extra, { secondsPerRep, workSeconds });
          timeText = `；按你给的每组 ${fmt170(secondsPerRep)} 秒，间歇共约 ${fmt170(workSeconds)} 秒（约 ${fmt170(workSeconds / 60)} 分钟，秒换分钟是同单位直算）`;
        }
        let restText = "（未给休息几次每次几秒，休息未算并明说）";
        let restSeconds: number | undefined;
        if (rests !== undefined && restSecondsPerRest !== undefined) {
          restSeconds = finite(rests * restSecondsPerRest, "rests and seconds");
          Object.assign(extra, { rests, restSecondsPerRest, restSeconds });
          restText = `；按你给的休息 ${rests} 次、每次 ${fmt170(restSecondsPerRest)} 秒，休息共约 ${fmt170(restSeconds)} 秒`;
        }
        if (workSeconds !== undefined && restSeconds !== undefined) {
          const totalSeconds = finite(workSeconds + restSeconds, "work and rest seconds");
          extra.totalSeconds = totalSeconds;
          restText += `，间歇加休息共约 ${fmt170(totalSeconds)} 秒（约 ${fmt170(totalSeconds / 60)} 分钟）`;
        }
        const extraText = warmupMeters !== undefined || cooldownMeters !== undefined
          ? `；加你给的${warmupMeters !== undefined ? `热身 ${fmt170(warmupMeters)} 米` : ""}${warmupMeters !== undefined && cooldownMeters !== undefined ? "、" : ""}${cooldownMeters !== undefined ? `放松 ${fmt170(cooldownMeters)} 米` : ""}，全程共约 ${fmt170(totalMeters)} 米（约 ${fmt170(totalMeters / 1000)} 公里）`
          : "（未给热身/放松多少米，全程只算间歇并明说）";
        Object.assign(details, { reps, metersPerRep, intervalMeters,
          intervalKm: intervalMeters / 1000,
          ...(warmupMeters !== undefined ? { warmupMeters } : {}),
          ...(cooldownMeters !== undefined ? { cooldownMeters } : {}),
          extraMeters, totalMeters, totalKm: totalMeters / 1000, ...extra });
        lines.push(`按你给的间歇 ${reps} 组、每组 ${fmt170(metersPerRep)} 米：间歇共约 ${fmt170(intervalMeters)} 米（约 ${fmt170(intervalMeters / 1000)} 公里，米换公里是同单位直算）${extraText}${timeText}${restText}`);
        lines.push("（几组、每组多少米几秒、休息几次每次几秒、热身放松多少米都由你给，不内置任何间歇量或休息习惯；跑得对不对、安不安全合不合规不判断）");
        break;
      }
      case "longrun": {
        need(["longRunKm", "weeklyKm"], "长距离多少公里+一周共多少公里");
        const longRunKm = posOf("longRunKm", "长距离多少公里", 1e12);
        const weeklyKm = posOf("weeklyKm", "一周共多少公里", 1e12);
        if (longRunKm > weeklyKm)
          bad(`longRunKm （长距离多少公里） ${fmt170(longRunKm)} is more than weeklyKm （一周共多少公里） ${fmt170(weeklyKm)} — the long run is part of that same week here, so give figures for one week; nothing was done`);
        const otherRuns = field("otherRuns") === undefined ? undefined
          : intOf("otherRuns", "其他跑几次", 1, 1e9);
        const sharePercent = finite(longRunKm / weeklyKm * 100, "long run and weekly kilometres");
        const otherKm = finite(weeklyKm - longRunKm, "weekly and long run kilometres");
        const extra: Record<string, unknown> = {};
        let otherText = "（未给其他跑几次，其他每次多少未算并明说）";
        if (otherRuns !== undefined) {
          const avgOtherKm = otherKm / otherRuns;
          Object.assign(extra, { otherRuns, avgOtherKm });
          otherText = `；按你给的其他跑 ${otherRuns} 次，其他平均每次约 ${fmt170(avgOtherKm)} 公里`;
        }
        Object.assign(details, { longRunKm, weeklyKm, sharePercent, otherKm, ...extra });
        lines.push(`按你给的一周共 ${fmt170(weeklyKm)} 公里、一次长距离 ${fmt170(longRunKm)} 公里：长距离约占一周的 ${fmt170(sharePercent)}%，其余共约 ${fmt170(otherKm)} 公里${otherText}`);
        lines.push("（长距离多少公里、一周共多少公里、其他跑几次都由你给，不内置任何长距离占比标准；占比合不合适、安不安全不判断）");
        break;
      }
      case "shoes": {
        need(["totalKm", "kmPerPair"], "共跑多少公里+一双跑多少公里");
        const totalKm = posOf("totalKm", "共跑多少公里", 1e12);
        const kmPerPair = posOf("kmPerPair", "一双跑多少公里", 1e12);
        const pricePerPair = optRanged("pricePerPair", "一双多少钱", 0, 1e12);
        const pairsAtHome = field("pairsAtHome") === undefined ? undefined
          : intOf("pairsAtHome", "已有几双", 0, 1e9);
        const pairsExact = totalKm / kmPerPair;
        const pairsNeeded = Math.ceil(pairsExact);
        const coveredKm = finite(pairsNeeded * kmPerPair, "pairs and kilometres");
        const leftoverKm = finite(coveredKm - totalKm, "covered and total kilometres");
        const buyPairs = Math.max(pairsNeeded - (pairsAtHome ?? 0), 0);
        const extra: Record<string, unknown> = { pairsExact, pairsNeeded,
          coveredKm, leftoverKm, buyPairs };
        let costText = "（未给一双多少钱，共多少钱未算并明说）";
        if (pricePerPair !== undefined) {
          const cost = finite(buyPairs * pricePerPair, "pairs and price");
          Object.assign(extra, { pricePerPair, cost, costPerKm: cost / totalKm });
          costText = `；按你给的一双 ${toolMoneyText(pricePerPair, cur)}，要买的 ${buyPairs} 双共 ${toolMoneyText(cost, cur)}（摊到每公里约 ${toolMoneyText(cost / totalKm, cur)}）`;
        }
        Object.assign(details, { totalKm, kmPerPair,
          ...(pairsAtHome !== undefined ? { pairsAtHome } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的共跑 ${fmt170(totalKm)} 公里、一双跑 ${fmt170(kmPerPair)} 公里：约合 ${fmt170(pairsExact)} 双，要备 ${pairsNeeded} 双（向上取整），备齐约能跑 ${fmt170(coveredKm)} 公里、约剩 ${fmt170(leftoverKm)} 公里的量${pairsAtHome !== undefined ? `；按你给的已有 ${pairsAtHome} 双，还要买 ${buyPairs} 双` : `；未给已有几双、按全部要新买 ${buyPairs} 双算并明说`}${costText}`);
        lines.push("（共跑多少公里、一双跑多少公里、一双多少钱、已有几双都由你给，不内置任何跑鞋寿命或价表；穿得久不久、合不合适不判断）");
        break;
      }
      case "supplies": {
        need(["unitsPerRun", "runs"], "每次用几个+共几次");
        const unitsPerRun = posOf("unitsPerRun", "每次用几个", 1e12);
        const runs = intOf("runs", "共几次", 1, 1e9);
        const unitsPerPack = field("unitsPerPack") === undefined ? undefined
          : intOf("unitsPerPack", "一包几个", 1, 1e9);
        if (field("pricePerPack") !== undefined && unitsPerPack === undefined)
          bad(`pricePerPack （一包多少钱） needs unitsPerPack （一包几个） together — how many one pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHaveUnits = optRanged("alreadyHaveUnits", "已有几个", 0, 1e12);
        const totalUnits = finite(unitsPerRun * runs, "units and runs");
        const stillNeedUnits = Math.max(totalUnits - (alreadyHaveUnits ?? 0), 0);
        const extra: Record<string, unknown> = { totalUnits, stillNeedUnits };
        let packText = "（未给一包几个，要几包未算并明说）";
        if (unitsPerPack !== undefined) {
          const packsExact = stillNeedUnits / unitsPerPack;
          const packsNeeded = Math.ceil(packsExact);
          const coveredUnits = finite(packsNeeded * unitsPerPack, "packs and units");
          const leftoverUnits = finite(coveredUnits - stillNeedUnits, "covered and needed units");
          Object.assign(extra, { unitsPerPack, packsExact, packsNeeded,
            coveredUnits, leftoverUnits });
          packText = `；按你给的一包 ${unitsPerPack} 个，还差的约合 ${fmt170(packsExact)} 包、要买 ${packsNeeded} 包（向上取整），买齐约有 ${fmt170(coveredUnits)} 个、约剩 ${fmt170(leftoverUnits)} 个`;
          if (pricePerPack !== undefined) {
            const cost = finite(packsNeeded * pricePerPack, "packs and price");
            Object.assign(extra, { pricePerPack, cost, costPerRun: cost / runs });
            packText += `；按你给的一包 ${toolMoneyText(pricePerPack, cur)} 共 ${toolMoneyText(cost, cur)}（摊到每次约 ${toolMoneyText(cost / runs, cur)}）`;
          } else {
            packText += "（未给一包多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { unitsPerRun, runs,
          ...(alreadyHaveUnits !== undefined ? { alreadyHaveUnits } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每次用 ${fmt170(unitsPerRun)} 个、共跑 ${runs} 次：共约用 ${fmt170(totalUnits)} 个${alreadyHaveUnits !== undefined ? `，按你给的已有 ${fmt170(alreadyHaveUnits)} 个还差约 ${fmt170(stillNeedUnits)} 个` : "（未给已有几个，按全部要新备算并明说）"}${packText}`);
        lines.push("（每次用几个、共几次、一包几个、一包多少钱、已有几个都由你给，不内置任何用品用量、包规格或价表；用得对不对、合不合适不判断）");
        break;
      }
      case "budget": {
        need(["runs"], "共几次");
        const runs = intOf("runs", "共几次", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "entryPerRun", zh: "报名", totalKey: "entryTotal" },
          { name: "coachPerRun", zh: "教练", totalKey: "coachTotal" },
          { name: "transportPerRun", zh: "交通", totalKey: "transportTotal" },
          { name: "gearPerRun", zh: "装备", totalKey: "gearTotal" },
          { name: "otherPerRun", zh: "其他", totalKey: "otherTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perRun = posOf(c.name, `${c.zh}每次多少钱`, 1e12);
          const sub = finite(runs * perRun, "runs and per-run rate");
          total = finite(total + sub, "budget parts");
          components++;
          extra[c.name] = perRun;
          extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每次 ${toolMoneyText(perRun, cur)} 共 ${toolMoneyText(sub, cur)}`);
        }
        if (field("fixedTotal") !== undefined) {
          const fixed = posOf("fixedTotal", "一次花多少", 1e12);
          total = finite(total + fixed, "budget parts");
          components++;
          extra.fixedTotal = fixed;
          parts.push(`一次花的按你给的共 ${toolMoneyText(fixed, cur)}`);
        }
        if (!components)
          bad(`op=budget （跑步支出） needs at least one of entryPerRun/coachPerRun/transportPerRun/gearPerRun/otherPerRun/fixedTotal （每次报名/每次教练/每次交通/每次装备/每次其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const perRunAvg = total / runs;
        Object.assign(details, { runs, ...extra, total, perRunAvg,
          ...(people !== undefined ? { people,
            perPerson: total / people,
            perPersonPerRun: total / people / runs } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`跑 ${runs} 次：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每次约 ${toolMoneyText(perRunAvg, cur)}${people !== undefined ? `，按你给的 ${people} 个人平均分每人共约 ${toolMoneyText(total / people, cur)}、每人每次约 ${toolMoneyText(total / people / runs, cur)}` : "（未给几个人，每人多少未算并明说）"}`);
        lines.push("（共几次、每次各笔多少钱、一次花多少、几个人都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每周几次、每次多少公里几分钟、共几周、几组、每组多少米几秒、休息几次每次几秒、热身放松多少米、长距离多少公里、一周共多少公里、其他跑几次、共跑多少公里、一双跑多少公里一双多少钱、已有几双、每次用几个、共几次、一包几个一包多少钱、已有几个、每次各笔多少钱一律由你给，不内置任何每周次数或跑量、间歇量、休息习惯、长距离占比标准、跑鞋寿命、用品用量、包规格、价表或任何跑步规定限额；"
      + "单位都写在字段名里不偷换（公里是公里、米是米、秒是秒、分钟是分钟、次是次、组是组、双是双），米换公里、秒换分钟、分钟换小时是同单位直算；只算数，不判断跑得对不对或安不安全合不合规；跑步配速是 pace_calc、骑行是 cycling_calc、游泳是 swimming_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "running_calc",
    description: "Deterministic running quantities — never work out multiply-add-divide arithmetic in your head （跑步计算 每周量 每周几次每次多少公里共几周 间歇量 几组每组多少米共多少米 长距离占比 一次长距离多少公里占一周多少 跑鞋里程 共跑多少公里一双跑多少公里要几双 用品用量 每次用几个共几次要几包 跑步支出 每次跑步多少钱共多少）. No weekly frequency or amount, interval size, rest pattern, long-run share standard, shoe life, supply use, pack size, price, customary spend or any running regulation/limit built in: every run/kilometre/metre/second/minute/week/pair/unit/person/price figure is the user's, and a missing figure refuses instead of guessing (runs per week without kilometres per run, reps without metres per rep, rests without seconds per rest or the reverse, long run without weekly kilometres, total kilometres without kilometres per pair, pack price without units per pack all refuse). Arithmetic on the user's figures only — whether an amount or share is right, or whether running is safe, allowed or proper is not judged. Units are named in the field (kmPerRun kilometres, metersPerRep metres, secondsPerRep seconds, kmPerPair kilometres); metres to kilometres and seconds to minutes or hours are same-unit arithmetic. op=weekly runsPerWeek+kmPerRun (user-given, required) (+minutesPerRun, +weeks) -> weekly kilometres, average kilometres per day, total runs/kilometres over the weeks and weekly/total minutes. op=intervals reps+metersPerRep (user-given, required) (+secondsPerRep, +rests+restSecondsPerRest together, +warmupMeters, +cooldownMeters) -> interval metres and kilometres, total metres with warmup/cooldown, work seconds, rest seconds and combined seconds. op=longrun longRunKm+weeklyKm (user-given, required) (+otherRuns) -> long-run share percent of the week, other kilometres and average kilometres per other run. op=shoes totalKm+kmPerPair (user-given, required) (+pricePerPair, +pairsAtHome) -> pairs exact/needed rounded up, covered and leftover kilometres, pairs to buy and cost. op=supplies unitsPerRun+runs (user-given, required) (+unitsPerPack, +pricePerPack with unitsPerPack, +alreadyHaveUnits) -> total units, still needed, packs exact/needed rounded up, covered and leftover units and cost. op=budget runs plus at least one of entryPerRun/coachPerRun/transportPerRun/gearPerRun/otherPerRun/fixedTotal (+people) -> part subtotals, total, per run and per person. Missing op inferred only from an unambiguous field set. Running pace pace_calc, cycling cycling_calc, swimming swimming_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC170).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weekly 每周量， intervals 间歇量， longrun 长距离占比， shoes 跑鞋里程， supplies 用品用量， budget 跑步支出 (inferred from an unambiguous field set only)",
            runsPerWeek: "runs per week （每周几次， user-given) for op=weekly; never built in",
            kmPerRun: "kilometres per run （每次跑多少公里， user-given) for op=weekly",
            minutesPerRun: "minutes per run （每次跑几分钟， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            reps: "number of interval reps （几组， user-given) for op=intervals",
            metersPerRep: "metres per rep （每组多少米， user-given) for op=intervals; never built in",
            secondsPerRep: "seconds per rep （每组几秒， user-given) for op=intervals",
            rests: "number of rests （休息几次， user-given) for op=intervals; needs restSecondsPerRest",
            restSecondsPerRest: "seconds per rest （每次休息几秒， user-given) for op=intervals; needs rests",
            warmupMeters: "warmup metres （热身多少米， user-given) for op=intervals",
            cooldownMeters: "cooldown metres （放松多少米， user-given) for op=intervals",
            longRunKm: "long run kilometres （长距离多少公里， user-given) for op=longrun",
            weeklyKm: "weekly total kilometres （一周共多少公里， user-given) for op=longrun; never built in",
            otherRuns: "number of other runs （其他跑几次， user-given) for op=longrun",
            totalKm: "total kilometres （共跑多少公里， user-given) for op=shoes",
            kmPerPair: "kilometres one pair lasts （一双跑多少公里， user-given) for op=shoes; never built in",
            pricePerPair: "price per pair （一双多少钱， user-given) for op=shoes",
            pairsAtHome: "pairs already owned （已有几双， user-given) for op=shoes",
            unitsPerRun: "units used per run （每次用几个， user-given) for op=supplies; never built in",
            runs: "number of runs （共几次） for op=supplies/budget",
            unitsPerPack: "units per pack （一包几个， user-given) for op=supplies; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=supplies; needs unitsPerPack",
            alreadyHaveUnits: "units already owned （已有几个， user-given) for op=supplies",
            entryPerRun: "entry spend per run （每次报名多少钱， user-given) for op=budget; never built in",
            coachPerRun: "coach spend per run （每次教练多少钱， user-given) for op=budget; never built in",
            transportPerRun: "transport spend per run （每次交通多少钱， user-given) for op=budget; never built in",
            gearPerRun: "gear spend per run （每次装备多少钱， user-given) for op=budget; never built in",
            otherPerRun: "other spend per run （每次其他多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            people: "number of people （几个人） for op=budget",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, runningCalc);
}
