// loop169 capability batch: swimming_calc — deterministic
// swimming quantities （游泳计算 趟数距离 游几趟一趟多少米共
// 多少米 配速时长 游多少米几分钟每100米几分钟 每周量 每周
// 几次每次多少米共几周 用品用量 一件用几次要几件 泳道分摊
// 几个人几条泳道每道几个人 游泳支出 每次游泳多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 199-tool catalog covers cycling/hiking/
// fishing/camping quantities and pace_calc does running pace,
// but nothing does swimming quantities: grep swimming_calc/
// 游泳计算/泳池 in every stage file hits nothing (cycling_calc
// does cycling quantities, hiking_calc hiking quantities,
// pace_calc running pace only).
// "游 40 趟、一趟 25 米、目标 1200 米，共多少米还要几趟" /
// "游 1500 米用 30 分钟、休息 2 次每次 2 分钟，每 100 米
// 几分钟共多久" / "每周游 3 次、每次 1500 米 45 分钟、共
// 8 周，每周多少米共多少米" / "共游 35 次、一件用 10 次、
// 一件 20 块、已有 1 件，要买几件多少钱" / "24 个人、6 条
// 泳道、一场 60 分钟、一条泳道按 5 个人算，每道几个人要
// 几条道" / "游 20 次、每次门票 30 教练 50 交通 10 其他
// 5、一次花 200、2 个人，共多少钱每人多少" fall back to the
// model doing multiply-add-divide arithmetic in its head, where
// one slip is a lap or an item short.
// Rules (stated in results): NO pool/lap length, pace, weekly
// frequency or amount, item life, lane capacity, price,
// customary spend or any swimming regulation/limit is built
// in — every lap/metre/minute/session/person/lane/price
// figure is the user's (their own pool, their own count, their
// own measured figures), never a swimming recommendation or a
// market/customary default looked up or assumed; a missing
// figure refuses instead of guessing one (laps without metres
// per lap, distance without minutes, rests without minutes per
// rest or the reverse, and sessions without sessions per item
// all refuse).
// This tool does arithmetic on the user's figures only: it does
// not judge whether a pace, amount or lane split is right,
// whether swimming is safe, allowed or proper, and says so.
// Units are named in the field and never converted silently
// (poolLengthMeters metres per lap, distanceMeters metres,
// swimMinutes minutes, metersPerSession metres); metres to
// kilometres and minutes to seconds/hours are same-unit
// arithmetic, stated. Unknown / credential-shaped / unrelated
// fields refuse by name (credential check via the D85
// toolSpecGuard core, which reads the credential-field leaf),
// credential values never echoed, parameter errors never echo
// the raw string, names echo only in safe shape.
// Arithmetic only — no swimming advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt169(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef169 { zh: string; fields: string[] }
const OPS169: Record<string, OpDef169> = {
  distance: { zh: "趟数距离", fields: ["laps", "poolLengthMeters", "targetMeters"] },
  pace: { zh: "配速时长", fields: ["distanceMeters", "swimMinutes", "rests", "minutesPerRest"] },
  weekly: { zh: "每周量", fields: ["sessionsPerWeek", "metersPerSession", "minutesPerSession", "weeks"] },
  supplies: { zh: "用品用量", fields: ["sessions", "sessionsPerItem", "pricePerItem", "alreadyHaveItems", "currency"] },
  lanes: { zh: "泳道分摊", fields: ["people", "lanes", "sessionMinutes", "capacityPerLane"] },
  budget: { zh: "游泳支出", fields: ["sessions", "ticketPerSession", "coachPerSession", "transportPerSession", "gearPerSession", "otherPerSession", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS169: Record<string, string> = {
  distance: "distance", "趟数距离": "distance", "游几趟共多少米": "distance", "一趟多少米": "distance",
  pace: "pace", "配速时长": "pace", "每100米几分钟": "pace", "游多少米几分钟": "pace",
  weekly: "weekly", "每周量": "weekly", "每周游多少米": "weekly", "每周几次每次多少米": "weekly",
  supplies: "supplies", "用品用量": "supplies", "一件用几次要几件": "supplies", "游泳用品要几件": "supplies",
  lanes: "lanes", "泳道分摊": "lanes", "每条泳道几个人": "lanes", "几个人几条泳道": "lanes",
  budget: "budget", "游泳支出": "budget", "每次游泳多少钱": "budget", "游泳共花多少": "budget",
};

const SPEC169: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  laps: ["laps", "游几趟", "趟数"],
  poolLengthMeters: ["poolLengthMeters", "一趟多少米", "泳池一趟米数"],
  targetMeters: ["targetMeters", "目标多少米", "想游多少米"],
  distanceMeters: ["distanceMeters", "游了多少米", "距离米数"],
  swimMinutes: ["swimMinutes", "游了几分钟", "游泳分钟数"],
  rests: ["rests", "休息几次", "休息次数"],
  minutesPerRest: ["minutesPerRest", "每次休息几分钟", "一歇几分钟"],
  sessionsPerWeek: ["sessionsPerWeek", "每周几次", "一周游几次"],
  metersPerSession: ["metersPerSession", "每次游多少米", "一回多少米"],
  minutesPerSession: ["minutesPerSession", "每次游几分钟", "一回几分钟"],
  weeks: ["weeks", "共几周", "周数"],
  sessions: ["sessions", "共几次", "游泳次数"],
  sessionsPerItem: ["sessionsPerItem", "一件用几次", "每件可用次数"],
  pricePerItem: ["pricePerItem", "一件多少钱", "每件价格"],
  alreadyHaveItems: ["alreadyHaveItems", "已有几件", "家里还有几件"],
  people: ["people", "几个人", "人数"],
  lanes: ["lanes", "几条泳道", "泳道数"],
  sessionMinutes: ["sessionMinutes", "一场几分钟", "每场分钟数"],
  capacityPerLane: ["capacityPerLane", "一条泳道几个人", "每道人数"],
  ticketPerSession: ["ticketPerSession", "每次门票多少钱", "门票每次支出"],
  coachPerSession: ["coachPerSession", "每次教练多少钱", "教练每次支出"],
  transportPerSession: ["transportPerSession", "每次交通多少钱", "交通每次支出"],
  gearPerSession: ["gearPerSession", "每次装备多少钱", "装备每次支出"],
  otherPerSession: ["otherPerSession", "每次其他多少钱", "其他每次支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability169Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const swimmingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC169, "swimming_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC169, name, "swimming_calc", "json");
    const present = Object.keys(SPEC169).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS169[key] ?? OP_ALIAS169[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS169).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (running pace is pace_calc, cycling quantities are cycling_calc, hiking quantities are hiking_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("laps", "poolLengthMeters", "targetMeters") && subset(OPS169.distance!.fields)) op = "distance";
      else if (has("distanceMeters", "swimMinutes", "rests", "minutesPerRest") && subset(OPS169.pace!.fields)) op = "pace";
      else if (has("sessionsPerWeek", "metersPerSession", "minutesPerSession", "weeks") && subset(OPS169.weekly!.fields)) op = "weekly";
      else if (has("lanes", "sessionMinutes", "capacityPerLane") && subset(OPS169.lanes!.fields)) op = "lanes";
      else if (has("sessionsPerItem", "pricePerItem", "alreadyHaveItems") && subset(OPS169.supplies!.fields)) op = "supplies";
      else if (has("ticketPerSession", "coachPerSession", "transportPerSession", "gearPerSession", "otherPerSession", "fixedTotal") && subset(OPS169.budget!.fields)) op = "budget";
      if (!op)
        bad(`swimming_calc needs op （类型，如 趟数距离/配速时长/每周量/用品用量/泳道分摊/游泳支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS169[op!]!.zh}）`;
    }
    const def = OPS169[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt169(n)}; nothing was done`);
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
      case "distance": {
        need(["laps", "poolLengthMeters"], "游几趟+一趟多少米");
        const laps = intOf("laps", "游几趟", 1, 1e9);
        const poolLengthMeters = posOf("poolLengthMeters", "一趟多少米", 1e12);
        const targetMeters = optPos("targetMeters", "目标多少米", 1e12);
        const totalMeters = finite(laps * poolLengthMeters, "laps and metres per lap");
        const extra: Record<string, unknown> = {};
        let targetText = "（未给目标多少米，还要几趟未算并明说）";
        if (targetMeters !== undefined) {
          const lapsExact = targetMeters / poolLengthMeters;
          const lapsNeeded = Math.ceil(lapsExact);
          const actualMeters = finite(lapsNeeded * poolLengthMeters, "laps needed and metres");
          const extraMeters = finite(actualMeters - targetMeters, "actual and target metres");
          const remainingMeters = Math.max(targetMeters - totalMeters, 0);
          const remainingLaps = Math.ceil(remainingMeters / poolLengthMeters);
          Object.assign(extra, { targetMeters, lapsExact, lapsNeeded,
            actualMeters, extraMeters, remainingMeters, remainingLaps });
          targetText = `；按你给的目标 ${fmt169(targetMeters)} 米约合 ${fmt169(lapsExact)} 趟、要游 ${lapsNeeded} 趟（向上取整）共约 ${fmt169(actualMeters)} 米、比目标多约 ${fmt169(extraMeters)} 米，你给的 ${laps} 趟离目标还差约 ${fmt169(remainingMeters)} 米、还要约 ${remainingLaps} 趟`;
        }
        Object.assign(details, { laps, poolLengthMeters, totalMeters,
          totalKm: totalMeters / 1000, ...extra });
        lines.push(`按你给的游 ${laps} 趟、一趟 ${fmt169(poolLengthMeters)} 米：共约 ${fmt169(totalMeters)} 米（约 ${fmt169(totalMeters / 1000)} 公里，米换公里是同单位直算）${targetText}`);
        lines.push("（游几趟、一趟多少米、目标多少米都由你给，不内置任何泳池或一趟长度；游得够不够、合不合适安不安全不判断）");
        break;
      }
      case "pace": {
        need(["distanceMeters", "swimMinutes"], "游了多少米+游了几分钟");
        const distanceMeters = posOf("distanceMeters", "游了多少米", 1e12);
        const swimMinutes = posOf("swimMinutes", "游了几分钟", 1e9);
        if ((field("rests") === undefined) !== (field("minutesPerRest") === undefined))
          bad(`rests + minutesPerRest （休息几次+每次休息几分钟） go together — how often and how long you rest is yours to give and no rest pattern is built in or guessed; nothing was done`);
        const rests = field("rests") === undefined ? undefined
          : intOf("rests", "休息几次", 0, 1e9);
        const minutesPerRest = optPos("minutesPerRest", "每次休息几分钟", 1e9);
        const minutesPer100m = finite(swimMinutes / (distanceMeters / 100), "minutes and metres");
        const metersPerMinute = finite(distanceMeters / swimMinutes, "metres and minutes");
        const restMinutes = rests !== undefined && minutesPerRest !== undefined
          ? finite(rests * minutesPerRest, "rests and minutes") : undefined;
        const totalMinutes = finite(swimMinutes + (restMinutes ?? 0), "swim and rest minutes");
        Object.assign(details, { distanceMeters, swimMinutes, minutesPer100m,
          secondsPer100m: minutesPer100m * 60, metersPerMinute,
          speedKmh: metersPerMinute * 60 / 1000,
          ...(rests !== undefined ? { rests, minutesPerRest, restMinutes } : {}),
          totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的游 ${fmt169(distanceMeters)} 米、用 ${fmt169(swimMinutes)} 分钟：每 100 米约 ${fmt169(minutesPer100m)} 分钟（约 ${fmt169(minutesPer100m * 60)} 秒，分钟换秒是同单位直算），每分钟约 ${fmt169(metersPerMinute)} 米、约合时速 ${fmt169(metersPerMinute * 60 / 1000)} 公里${rests !== undefined ? `；按你给的休息 ${rests} 次、每次 ${fmt169(minutesPerRest!)} 分钟，休息共约 ${fmt169(restMinutes!)} 分钟` : "（未给休息几次每次几分钟，休息未算并明说）"}，全程共约 ${fmt169(totalMinutes)} 分钟（约 ${fmt169(totalMinutes / 60)} 小时）`);
        lines.push("（游了多少米、游了几分钟、休息几次每次几分钟都由你给，不内置任何配速或休息习惯；游得快不快、安不安全合不合规不判断）");
        break;
      }
      case "weekly": {
        need(["sessionsPerWeek", "metersPerSession"], "每周几次+每次游多少米");
        const sessionsPerWeek = intOf("sessionsPerWeek", "每周几次", 1, 1e9);
        const metersPerSession = posOf("metersPerSession", "每次游多少米", 1e12);
        const minutesPerSession = optPos("minutesPerSession", "每次游几分钟", 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyMeters = finite(sessionsPerWeek * metersPerSession, "sessions and metres");
        const extra: Record<string, unknown> = {};
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalMeters = finite(weeklyMeters * weeks, "weekly metres and weeks");
          const totalSessions = finite(sessionsPerWeek * weeks, "sessions and weeks");
          Object.assign(extra, { weeks, totalMeters, totalKm: totalMeters / 1000,
            totalSessions });
          spanText = `；按你给的共 ${weeks} 周共游 ${fmt169(totalSessions)} 次、共约 ${fmt169(totalMeters)} 米（约 ${fmt169(totalMeters / 1000)} 公里）`;
        }
        let minuteText = "（未给每次游几分钟，每周几分钟未算并明说）";
        if (minutesPerSession !== undefined) {
          const weeklyMinutes = finite(sessionsPerWeek * minutesPerSession, "sessions and minutes");
          extra.minutesPerSession = minutesPerSession;
          extra.weeklyMinutes = weeklyMinutes;
          minuteText = `；按你给的每次 ${fmt169(minutesPerSession)} 分钟，每周共约 ${fmt169(weeklyMinutes)} 分钟`;
          if (weeks !== undefined) {
            const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
            extra.totalMinutes = totalMinutes;
            minuteText += `、${weeks} 周共约 ${fmt169(totalMinutes)} 分钟`;
          }
        }
        Object.assign(details, { sessionsPerWeek, metersPerSession, weeklyMeters,
          weeklyKm: weeklyMeters / 1000, avgMetersPerDay: weeklyMeters / 7, ...extra });
        lines.push(`按你给的每周游 ${sessionsPerWeek} 次、每次 ${fmt169(metersPerSession)} 米：每周共约 ${fmt169(weeklyMeters)} 米（约 ${fmt169(weeklyMeters / 1000)} 公里，平均每天约 ${fmt169(weeklyMeters / 7)} 米，一周七天直算）${spanText}${minuteText}`);
        lines.push("（每周几次、每次多少米几分钟、共几周都由你给，不内置任何每周次数或游量；游得够不够、合不合适安不安全不判断）");
        break;
      }
      case "supplies": {
        need(["sessions", "sessionsPerItem"], "共几次+一件用几次");
        const sessions = intOf("sessions", "共几次", 1, 1e9);
        const sessionsPerItem = intOf("sessionsPerItem", "一件用几次", 1, 1e9);
        const pricePerItem = optRanged("pricePerItem", "一件多少钱", 0, 1e12);
        const alreadyHaveItems = field("alreadyHaveItems") === undefined ? undefined
          : intOf("alreadyHaveItems", "已有几件", 0, 1e9);
        const itemsExact = sessions / sessionsPerItem;
        const itemsNeeded = Math.ceil(itemsExact);
        const coveredSessions = finite(itemsNeeded * sessionsPerItem, "items and uses");
        const leftoverSessions = finite(coveredSessions - sessions, "covered and sessions");
        const buyItems = Math.max(itemsNeeded - (alreadyHaveItems ?? 0), 0);
        const extra: Record<string, unknown> = { itemsExact, itemsNeeded,
          coveredSessions, leftoverSessions, buyItems };
        let costText = "（未给一件多少钱，共多少钱未算并明说）";
        if (pricePerItem !== undefined) {
          const cost = finite(buyItems * pricePerItem, "items and price");
          Object.assign(extra, { pricePerItem, cost, costPerSession: cost / sessions });
          costText = `；按你给的一件 ${toolMoneyText(pricePerItem, cur)}，要买的 ${buyItems} 件共 ${toolMoneyText(cost, cur)}（摊到每次约 ${toolMoneyText(cost / sessions, cur)}）`;
        }
        Object.assign(details, { sessions, sessionsPerItem,
          ...(alreadyHaveItems !== undefined ? { alreadyHaveItems } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的共游 ${sessions} 次、一件用 ${sessionsPerItem} 次：约合 ${fmt169(itemsExact)} 件，要备 ${itemsNeeded} 件（向上取整），备齐约能用 ${fmt169(coveredSessions)} 次、约剩 ${fmt169(leftoverSessions)} 次的量${alreadyHaveItems !== undefined ? `；按你给的已有 ${alreadyHaveItems} 件，还要买 ${buyItems} 件` : `；未给已有几件、按全部要新买 ${buyItems} 件算并明说`}${costText}`);
        lines.push("（共几次、一件用几次、一件多少钱、已有几件都由你给，不内置任何用品寿命或价表；用得久不久、合不合适不判断）");
        break;
      }
      case "lanes": {
        need(["people", "lanes"], "几个人+几条泳道");
        const people = intOf("people", "几个人", 1, 1e9);
        const lanes = intOf("lanes", "几条泳道", 1, 1e9);
        const sessionMinutes = optPos("sessionMinutes", "一场几分钟", 1e9);
        const capacityPerLane = field("capacityPerLane") === undefined ? undefined
          : intOf("capacityPerLane", "一条泳道几个人", 1, 1e9);
        const peoplePerLane = people / lanes;
        const extra: Record<string, unknown> = {};
        let capacityText = "（未给一条泳道按几个人算，要几条道未算并明说）";
        if (capacityPerLane !== undefined) {
          const totalCapacity = finite(lanes * capacityPerLane, "lanes and capacity");
          const lanesNeeded = Math.ceil(people / capacityPerLane);
          const sparePlaces = Math.max(totalCapacity - people, 0);
          const shortPlaces = Math.max(people - totalCapacity, 0);
          const spareLanes = Math.max(lanes - lanesNeeded, 0);
          Object.assign(extra, { capacityPerLane, totalCapacity, lanesNeeded,
            sparePlaces, shortPlaces, spareLanes });
          capacityText = `；按你给的一条泳道 ${capacityPerLane} 个人算，${lanes} 条道共约容 ${fmt169(totalCapacity)} 个人、${people} 个人要 ${lanesNeeded} 条道（向上取整），${shortPlaces > 0 ? `还差约 ${fmt169(shortPlaces)} 个人的位置` : `约空 ${fmt169(sparePlaces)} 个人的位置、约空 ${spareLanes} 条道`}`;
        }
        let minuteText = "（未给一场几分钟，道分钟未算并明说）";
        if (sessionMinutes !== undefined) {
          const laneMinutes = finite(lanes * sessionMinutes, "lanes and minutes");
          const personMinutes = finite(people * sessionMinutes, "people and minutes");
          Object.assign(extra, { sessionMinutes, laneMinutes, personMinutes });
          minuteText = `；按你给的一场 ${fmt169(sessionMinutes)} 分钟，${lanes} 条道共约 ${fmt169(laneMinutes)} 道分钟、${people} 个人共约 ${fmt169(personMinutes)} 人分钟`;
        }
        Object.assign(details, { people, lanes, peoplePerLane, ...extra });
        lines.push(`按你给的 ${people} 个人、${lanes} 条泳道平均分：每条道约 ${fmt169(peoplePerLane)} 个人${capacityText}${minuteText}`);
        lines.push("（几个人、几条泳道、一场几分钟、一条泳道按几个人算都由你给，不内置任何泳道容量；挤不挤、安不安全合不合规不判断）");
        break;
      }
      case "budget": {
        need(["sessions"], "共几次");
        const sessions = intOf("sessions", "共几次", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "ticketPerSession", zh: "门票", totalKey: "ticketTotal" },
          { name: "coachPerSession", zh: "教练", totalKey: "coachTotal" },
          { name: "transportPerSession", zh: "交通", totalKey: "transportTotal" },
          { name: "gearPerSession", zh: "装备", totalKey: "gearTotal" },
          { name: "otherPerSession", zh: "其他", totalKey: "otherTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perSession = posOf(c.name, `${c.zh}每次多少钱`, 1e12);
          const sub = finite(sessions * perSession, "sessions and per-session rate");
          total = finite(total + sub, "budget parts");
          components++;
          extra[c.name] = perSession;
          extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每次 ${toolMoneyText(perSession, cur)} 共 ${toolMoneyText(sub, cur)}`);
        }
        if (field("fixedTotal") !== undefined) {
          const fixed = posOf("fixedTotal", "一次花多少", 1e12);
          total = finite(total + fixed, "budget parts");
          components++;
          extra.fixedTotal = fixed;
          parts.push(`一次花的按你给的共 ${toolMoneyText(fixed, cur)}`);
        }
        if (!components)
          bad(`op=budget （游泳支出） needs at least one of ticketPerSession/coachPerSession/transportPerSession/gearPerSession/otherPerSession/fixedTotal （每次门票/每次教练/每次交通/每次装备/每次其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const perSessionAvg = total / sessions;
        Object.assign(details, { sessions, ...extra, total, perSessionAvg,
          ...(people !== undefined ? { people,
            perPerson: total / people,
            perPersonPerSession: total / people / sessions } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`游 ${sessions} 次：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每次约 ${toolMoneyText(perSessionAvg, cur)}${people !== undefined ? `，按你给的 ${people} 个人平均分每人共约 ${toolMoneyText(total / people, cur)}、每人每次约 ${toolMoneyText(total / people / sessions, cur)}` : "（未给几个人，每人多少未算并明说）"}`);
        lines.push("（共几次、每次各笔多少钱、一次花多少、几个人都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（游几趟、一趟多少米、目标多少米、游了多少米几分钟、休息几次每次几分钟、每周几次、每次多少米几分钟、共几周、共几次、一件用几次一件多少钱、已有几件、几个人、几条泳道、一场几分钟、一条泳道按几个人算、每次各笔多少钱一律由你给，不内置任何泳池或一趟长度、配速、休息习惯、每周次数或游量、用品寿命、泳道容量、价表或任何游泳规定限额；"
      + "单位都写在字段名里不偷换（米是米、分钟是分钟、次是次、趟是趟、道是道），米换公里、分钟换秒或小时是同单位直算；只算数，不判断游得对不对或安不安全合不合规；跑步配速是 pace_calc、骑行是 cycling_calc、徒步是 hiking_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "swimming_calc",
    description: "Deterministic swimming quantities — never work out multiply-add-divide arithmetic in your head （游泳计算 趟数距离 游几趟一趟多少米共多少米 配速时长 游多少米几分钟每100米几分钟 每周量 每周几次每次多少米共几周 用品用量 一件用几次要几件 泳道分摊 几个人几条泳道每道几个人 游泳支出 每次游泳多少钱共多少）. No pool or lap length, pace, rest pattern, weekly frequency or amount, item life, lane capacity, price, customary spend or any swimming regulation/limit built in: every lap/metre/minute/session/person/lane/price figure is the user's, and a missing figure refuses instead of guessing (laps without metres per lap, distance without minutes, rests without minutes per rest or the reverse, and sessions without sessions per item all refuse). Arithmetic on the user's figures only — whether a pace, amount or lane split is right, or whether swimming is safe, allowed or proper is not judged. Units are named in the field (poolLengthMeters metres per lap, distanceMeters metres, swimMinutes minutes, metersPerSession metres); metres to kilometres and minutes to seconds or hours are same-unit arithmetic. op=distance laps+poolLengthMeters (user-given, required) (+targetMeters) -> total metres and kilometres, laps exact/needed rounded up for the target, actual and extra metres, remaining metres and laps. op=pace distanceMeters+swimMinutes (user-given, required) (+rests+minutesPerRest together) -> minutes and seconds per 100 metres, metres per minute, kilometres per hour, rest minutes and total. op=weekly sessionsPerWeek+metersPerSession (user-given, required) (+minutesPerSession, +weeks) -> weekly metres and kilometres, average metres per day, total sessions/metres over the weeks and weekly/total minutes. op=supplies sessions+sessionsPerItem (user-given, required) (+pricePerItem, +alreadyHaveItems) -> items exact/needed rounded up, covered and leftover sessions, items to buy and cost. op=lanes people+lanes (user-given, required) (+sessionMinutes, +capacityPerLane) -> people per lane, total capacity, lanes needed rounded up, spare or short places, lane-minutes and person-minutes. op=budget sessions plus at least one of ticketPerSession/coachPerSession/transportPerSession/gearPerSession/otherPerSession/fixedTotal (+people) -> part subtotals, total, per session and per person. Missing op inferred only from an unambiguous field set. Running pace pace_calc, cycling cycling_calc, hiking hiking_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC169).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "distance 趟数距离， pace 配速时长， weekly 每周量， supplies 用品用量， lanes 泳道分摊， budget 游泳支出 (inferred from an unambiguous field set only)",
            laps: "number of laps （游几趟， user-given) for op=distance",
            poolLengthMeters: "metres per lap （一趟多少米， user-given) for op=distance; never built in",
            targetMeters: "target metres （目标多少米， user-given) for op=distance",
            distanceMeters: "metres swum （游了多少米， user-given) for op=pace",
            swimMinutes: "minutes swum （游了几分钟， user-given) for op=pace",
            rests: "number of rests （休息几次， user-given) for op=pace; needs minutesPerRest",
            minutesPerRest: "minutes per rest （每次休息几分钟， user-given) for op=pace; needs rests",
            sessionsPerWeek: "sessions per week （每周几次， user-given) for op=weekly; never built in",
            metersPerSession: "metres per session （每次游多少米， user-given) for op=weekly",
            minutesPerSession: "minutes per session （每次游几分钟， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            sessions: "number of sessions （共几次） for op=supplies/budget",
            sessionsPerItem: "sessions one item lasts （一件用几次， user-given) for op=supplies; never built in",
            pricePerItem: "price per item （一件多少钱， user-given) for op=supplies",
            alreadyHaveItems: "items already owned （已有几件， user-given) for op=supplies",
            people: "number of people （几个人） for op=lanes/budget",
            lanes: "number of lanes （几条泳道， user-given) for op=lanes",
            sessionMinutes: "minutes per session （一场几分钟， user-given) for op=lanes",
            capacityPerLane: "people per lane as you count it （一条泳道几个人， user-given) for op=lanes; never built in",
            ticketPerSession: "ticket spend per session （每次门票多少钱， user-given) for op=budget; never built in",
            coachPerSession: "coach spend per session （每次教练多少钱， user-given) for op=budget; never built in",
            transportPerSession: "transport spend per session （每次交通多少钱， user-given) for op=budget; never built in",
            gearPerSession: "gear spend per session （每次装备多少钱， user-given) for op=budget; never built in",
            otherPerSession: "other spend per session （每次其他多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, swimmingCalc);
}
