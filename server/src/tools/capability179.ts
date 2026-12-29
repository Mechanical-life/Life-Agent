// loop179 capability batch: skating_calc — deterministic
// skating quantities （滑冰计算 每周量 每周滑几次每次几分
// 钟共几周 单日量 滑几圈每圈几分钟共多久 冰场费分摊 滑几
// 天每天冰场费多少钱租赁多少钱几个人分 滑冰用量 每天用几
// 个共几天要几包 磨刀次数 共滑几天磨刀一次能滑几天要磨刀
// 几次 滑冰支出 每天滑冰多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 209-tool catalog covers cycling/hiking/
// swimming/running/fishing/camping/badminton/tennis/golf/ski/
// basketball/football/volleyball/billiards quantities, but
// nothing does skating quantities: no skating_calc in
// tool-catalog, and grep skating/滑冰 in loop178/stage hits
// nothing at all (billiards_calc billiards quantities since
// loop178, volleyball_calc volleyball quantities, ski_calc ski
// quantities, golf_calc golf quantities, tennis_calc tennis
// quantities).
// "每周滑 3 次、每次 90 分钟、每次 20 圈、共 10 周，每周几
// 分钟共多少" / "滑 20 圈、每圈 2 分钟、中途歇 2 次每次 10
// 分钟、热身 15 分钟，共多久" / "滑 4 天、每天冰场费 200
// 块、每天租赁 50 块、5 个人，共多少钱每人多少" / "每天用
// 2 个、共 20 天、一包 12 个、一包 60 块、已有 10 个，要几
// 包多少钱" / "共滑 60 天、磨刀一次能滑 20 天、磨刀一次
// 120 块、已磨刀 1 次，要磨刀几次多少钱" / "滑 10 天、每天
// 冰场费 200 租赁 50 教练 150 交通 40 餐饮 60 其他 20、一
// 次花 800、5 个人，共多少钱每人多少" fall back to the model
// doing multiply-add-divide arithmetic in its head, where one
// slip is a pack or a service short.
// Rules (stated in results): NO weekly frequency or amount,
// laps per day, rink grade or lap rule, break pattern, rink
// fee or rental price, customary split, supply use or pack
// size, service (sharpening) life, price, customary spend or
// any skating rule/limit is built in — every session/minute/
// lap/day/unit/pack/person/price figure is the user's (their
// own plan, their own count, their own measured figures),
// never a training recommendation or a market/customary
// default looked up or assumed; a missing figure refuses
// instead of guessing one (sessions per week without minutes
// per session, laps without minutes per lap, breaks without
// minutes per break or the reverse, days without price per
// day, units per day without days, pack price without units
// per pack, total days without days per service all refuse).
// This tool does arithmetic on the user's figures only: it
// does not judge whether an amount is right, whether skating
// is safe, allowed or proper, and says so. No rink grade or
// lap rules are built in or recomputed here.
// Units are named in the field and never converted silently
// (minutesPerSession minutes, minutesPerLap minutes,
// unitsPerPack units); minutes to hours is same-unit
// arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by
// name (credential check via the D85 toolSpecGuard core, which
// reads the credential-field leaf), credential values never
// echoed, parameter errors never echo the raw string, names
// echo only in safe shape.
// Arithmetic only — no skating advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt179(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef179 { zh: string; fields: string[] }
const OPS179: Record<string, OpDef179> = {
  weekly: { zh: "每周量", fields: ["sessionsPerWeek", "minutesPerSession", "lapsPerSession", "weeks"] },
  day: { zh: "单日量", fields: ["laps", "minutesPerLap", "breaks", "breakMinutesPerBreak", "warmupMinutes"] },
  rinkfee: { zh: "冰场费分摊", fields: ["days", "pricePerDay", "rentalPerDay", "players", "currency"] },
  supplies: { zh: "滑冰用量", fields: ["unitsPerDay", "days", "unitsPerPack", "pricePerPack", "alreadyHaveUnits", "currency"] },
  service: { zh: "磨刀次数", fields: ["totalDays", "daysPerService", "pricePerService", "alreadyServices", "currency"] },
  budget: { zh: "滑冰支出", fields: ["days", "rinkPerDay", "rentalPerDay", "coachPerDay", "transportPerDay", "foodPerDay", "gearPerDay", "otherPerDay", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS179: Record<string, string> = {
  weekly: "weekly", "每周量": "weekly", "每周滑几次每次几分钟": "weekly", "每周滑冰几分钟": "weekly",
  day: "day", "单日量": "day", "几圈每圈几分钟": "day", "滑几圈共多久": "day",
  rinkfee: "rinkfee", "冰场费分摊": "rinkfee", "几天冰场费多少钱": "rinkfee", "冰场费每人多少": "rinkfee",
  supplies: "supplies", "滑冰用量": "supplies", "每天用几个要几包": "supplies", "滑冰用品要几包": "supplies",
  service: "service", "磨刀次数": "service", "磨刀一次能滑几天要磨刀几次": "service", "要磨刀几次": "service",
  budget: "budget", "滑冰支出": "budget", "每天滑冰多少钱": "budget", "滑冰共花多少": "budget",
};

const SPEC179: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  sessionsPerWeek: ["sessionsPerWeek", "每周滑几次", "一周滑几次"],
  minutesPerSession: ["minutesPerSession", "每次滑几分钟", "一回几分钟"],
  lapsPerSession: ["lapsPerSession", "每次滑几圈", "一回几圈"],
  weeks: ["weeks", "共几周", "周数"],
  laps: ["laps", "滑几圈", "圈数"],
  minutesPerLap: ["minutesPerLap", "每圈几分钟", "一圈分钟数"],
  breaks: ["breaks", "中途歇几次", "中途歇次数"],
  breakMinutesPerBreak: ["breakMinutesPerBreak", "每次中途歇几分钟", "一歇几分钟"],
  warmupMinutes: ["warmupMinutes", "热身几分钟", "热身分钟数"],
  days: ["days", "共滑几天", "滑冰天数"],
  pricePerDay: ["pricePerDay", "每天冰场费多少钱", "冰场费每天价格"],
  rentalPerDay: ["rentalPerDay", "每天租赁多少钱", "租赁每天支出"],
  players: ["players", "几个人分", "分摊人数"],
  unitsPerDay: ["unitsPerDay", "每天用几个", "一天用几个"],
  unitsPerPack: ["unitsPerPack", "一包几个", "每包个数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHaveUnits: ["alreadyHaveUnits", "已有几个", "家里还有几个"],
  totalDays: ["totalDays", "一共滑几天", "总天数"],
  daysPerService: ["daysPerService", "磨刀一次能滑几天", "一次磨刀可用天数"],
  pricePerService: ["pricePerService", "磨刀一次多少钱", "每次磨刀价格"],
  alreadyServices: ["alreadyServices", "已经磨刀了几次", "已磨刀次数"],
  rinkPerDay: ["rinkPerDay", "每天冰场费支出", "冰场费支出每天"],
  coachPerDay: ["coachPerDay", "每天教练多少钱", "教练每天支出"],
  transportPerDay: ["transportPerDay", "每天交通多少钱", "交通每天支出"],
  foodPerDay: ["foodPerDay", "每天餐饮多少钱", "餐饮每天支出"],
  gearPerDay: ["gearPerDay", "每天装备多少钱", "装备每天支出"],
  otherPerDay: ["otherPerDay", "每天其他多少钱", "其他每天支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  people: ["people", "几个人", "人数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability179Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const skatingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC179, "skating_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC179, name, "skating_calc", "json");
    const present = Object.keys(SPEC179).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS179[key] ?? OP_ALIAS179[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS179).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (billiards quantities are billiards_calc, volleyball quantities are volleyball_calc, football quantities are football_calc, basketball quantities are basketball_calc, ski quantities are ski_calc, golf quantities are golf_calc, tennis quantities are tennis_calc, badminton quantities are badminton_calc, swimming quantities are swimming_calc, running quantities are running_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("sessionsPerWeek", "minutesPerSession", "lapsPerSession", "weeks") && subset(OPS179.weekly!.fields)) op = "weekly";
      else if (has("laps", "minutesPerLap", "breaks", "breakMinutesPerBreak", "warmupMinutes") && subset(OPS179.day!.fields)) op = "day";
      else if (has("pricePerDay") && subset(OPS179.rinkfee!.fields)) op = "rinkfee";
      else if (has("unitsPerDay", "unitsPerPack", "pricePerPack", "alreadyHaveUnits") && subset(OPS179.supplies!.fields)) op = "supplies";
      else if (has("daysPerService", "pricePerService", "alreadyServices") && subset(OPS179.service!.fields)) op = "service";
      else if (has("rinkPerDay", "rentalPerDay", "coachPerDay", "transportPerDay", "foodPerDay", "gearPerDay", "otherPerDay", "fixedTotal") && subset(OPS179.budget!.fields)) op = "budget";
      if (!op)
        bad(`skating_calc needs op （类型，如 每周量/单日量/冰场费分摊/滑冰用量/磨刀次数/滑冰支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS179[op!]!.zh}）`;
    }
    const def = OPS179[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt179(n)}; nothing was done`);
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
        need(["sessionsPerWeek", "minutesPerSession"], "每周滑几次+每次滑几分钟");
        const sessionsPerWeek = intOf("sessionsPerWeek", "每周滑几次", 1, 1e9);
        const minutesPerSession = posOf("minutesPerSession", "每次滑几分钟", 1e9);
        const lapsPerSession = field("lapsPerSession") === undefined ? undefined
          : intOf("lapsPerSession", "每次滑几圈", 1, 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyMinutes = finite(sessionsPerWeek * minutesPerSession, "sessions and minutes");
        const extra: Record<string, unknown> = {};
        let lapsText = "（未给每次滑几圈，每周几圈未算并明说）";
        let weeklyLaps: number | undefined;
        if (lapsPerSession !== undefined) {
          weeklyLaps = finite(sessionsPerWeek * lapsPerSession, "sessions and laps");
          Object.assign(extra, { lapsPerSession, weeklyLaps });
          lapsText = `；按你给的每次 ${lapsPerSession} 圈，每周共 ${fmt179(weeklyLaps)} 圈`;
        }
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalSessions = finite(sessionsPerWeek * weeks, "sessions and weeks");
          const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
          Object.assign(extra, { weeks, totalSessions, totalMinutes });
          spanText = `；按你给的共 ${weeks} 周共滑 ${fmt179(totalSessions)} 次、共约 ${fmt179(totalMinutes)} 分钟（约 ${fmt179(totalMinutes / 60)} 小时）`;
          if (weeklyLaps !== undefined) {
            const totalLaps = finite(weeklyLaps * weeks, "weekly laps and weeks");
            extra.totalLaps = totalLaps;
            spanText += `、共 ${fmt179(totalLaps)} 圈`;
          }
        }
        Object.assign(details, { sessionsPerWeek, minutesPerSession, weeklyMinutes,
          avgMinutesPerDay: weeklyMinutes / 7, ...extra });
        lines.push(`按你给的每周滑 ${sessionsPerWeek} 次、每次 ${fmt179(minutesPerSession)} 分钟：每周共约 ${fmt179(weeklyMinutes)} 分钟（约 ${fmt179(weeklyMinutes / 60)} 小时，分钟换小时是同单位直算；平均每天约 ${fmt179(weeklyMinutes / 7)} 分钟，一周七天直算）${lapsText}${spanText}`);
        lines.push("（每周滑几次、每次几分钟几圈、共几周都由你给，不内置任何每周次数或滑冰量；滑得够不够、合不合适安不安全不判断）");
        break;
      }
      case "day": {
        need(["laps", "minutesPerLap"], "滑几圈+每圈几分钟");
        const laps = intOf("laps", "滑几圈", 1, 1e9);
        const minutesPerLap = posOf("minutesPerLap", "每圈几分钟", 1e9);
        if ((field("breaks") === undefined) !== (field("breakMinutesPerBreak") === undefined))
          bad(`breaks + breakMinutesPerBreak （中途歇几次+每次中途歇几分钟） go together — how often and how long you break is yours to give and no break pattern is built in or guessed; nothing was done`);
        const breaks = field("breaks") === undefined ? undefined
          : intOf("breaks", "中途歇几次", 0, 1e9);
        const breakMinutesPerBreak = optPos("breakMinutesPerBreak", "每次中途歇几分钟", 1e9);
        const warmupMinutes = optPos("warmupMinutes", "热身几分钟", 1e9);
        const skateMinutes = finite(laps * minutesPerLap, "laps and minutes");
        const extra: Record<string, unknown> = {};
        let breakText = "（未给中途歇几次每次几分钟，中途歇未算并明说）";
        let breakMinutes = 0;
        if (breaks !== undefined && breakMinutesPerBreak !== undefined) {
          breakMinutes = finite(breaks * breakMinutesPerBreak, "breaks and minutes");
          Object.assign(extra, { breaks, breakMinutesPerBreak, breakMinutes });
          breakText = `；按你给的中途歇 ${breaks} 次、每次 ${fmt179(breakMinutesPerBreak)} 分钟，中途歇共约 ${fmt179(breakMinutes)} 分钟`;
        }
        let warmupText = "（未给热身几分钟，热身未算并明说）";
        if (warmupMinutes !== undefined) {
          extra.warmupMinutes = warmupMinutes;
          warmupText = `；加你给的热身 ${fmt179(warmupMinutes)} 分钟`;
        }
        const totalMinutes = finite(skateMinutes + breakMinutes + (warmupMinutes ?? 0), "play, break and warmup minutes");
        Object.assign(details, { laps, minutesPerLap, skateMinutes,
          ...extra, totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的滑 ${laps} 圈、每圈 ${fmt179(minutesPerLap)} 分钟：滑行共约 ${fmt179(skateMinutes)} 分钟${breakText}${warmupText}，合计共约 ${fmt179(totalMinutes)} 分钟（约 ${fmt179(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`);
        lines.push("（滑几圈、每圈几分钟、中途歇几次每次几分钟、热身几分钟都由你给，不内置任何单日量、中途歇习惯或圈数、冰场等级或圈数规则；滑得对不对、安不安全合不合规不判断）");
        break;
      }
      case "rinkfee": {
        need(["days", "pricePerDay"], "共滑几天+每天冰场费多少钱");
        const days = intOf("days", "共滑几天", 1, 1e9);
        const pricePerDay = posOf("pricePerDay", "每天冰场费多少钱", 1e12);
        const rentalPerDay = optRanged("rentalPerDay", "每天租赁多少钱", 0, 1e12);
        const players = field("players") === undefined ? undefined
          : intOf("players", "几个人分", 1, 1e9);
        const rinkTotal = finite(days * pricePerDay, "days and rink price");
        const extra: Record<string, unknown> = { pricePerDay, rinkTotal };
        let rentalText = "（未给每天租赁多少钱，租赁未算并明说）";
        let rentalTotal = 0;
        if (rentalPerDay !== undefined) {
          rentalTotal = finite(days * rentalPerDay, "days and rental fee");
          Object.assign(extra, { rentalPerDay, rentalTotal });
          rentalText = `；按你给的每天租赁 ${toolMoneyText(rentalPerDay, cur)}，租赁共 ${toolMoneyText(rentalTotal, cur)}`;
        }
        const cost = finite(rinkTotal + rentalTotal, "rink and rental totals");
        extra.cost = cost;
        let splitText = "（未给几个人分，每人多少未算并明说）";
        if (players !== undefined) {
          extra.costPerPlayer = cost / players;
          splitText = `；按你给的 ${players} 个人平均分每人约 ${toolMoneyText(cost / players, cur)}`;
        }
        Object.assign(details, { days,
          ...(players !== undefined ? { players } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的共滑 ${days} 天、每天冰场费 ${toolMoneyText(pricePerDay, cur)}：冰场费共 ${toolMoneyText(rinkTotal, cur)}${rentalText}，合计共 ${toolMoneyText(cost, cur)}${splitText}`);
        lines.push("（共滑几天、每天冰场费多少钱、每天租赁多少钱、几个人分都由你给，不内置任何冰场费或租赁价表或分摊习俗；贵不贵、合不合适不判断）");
        break;
      }
      case "supplies": {
        need(["unitsPerDay", "days"], "每天用几个+共滑几天");
        const unitsPerDay = posOf("unitsPerDay", "每天用几个", 1e12);
        const days = intOf("days", "共滑几天", 1, 1e9);
        const unitsPerPack = field("unitsPerPack") === undefined ? undefined
          : intOf("unitsPerPack", "一包几个", 1, 1e9);
        if (field("pricePerPack") !== undefined && unitsPerPack === undefined)
          bad(`pricePerPack （一包多少钱） needs unitsPerPack （一包几个） together — how many one pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHaveUnits = optRanged("alreadyHaveUnits", "已有几个", 0, 1e12);
        const totalUnits = finite(unitsPerDay * days, "units and days");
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
          packText = `；按你给的一包 ${unitsPerPack} 个，还差的约合 ${fmt179(packsExact)} 包、要买 ${packsNeeded} 包（向上取整），买齐约有 ${fmt179(coveredUnits)} 个、约剩 ${fmt179(leftoverUnits)} 个`;
          if (pricePerPack !== undefined) {
            const cost = finite(packsNeeded * pricePerPack, "packs and price");
            Object.assign(extra, { pricePerPack, cost, costPerDay: cost / days });
            packText += `；按你给的一包 ${toolMoneyText(pricePerPack, cur)} 共 ${toolMoneyText(cost, cur)}（摊到每天约 ${toolMoneyText(cost / days, cur)}）`;
          } else {
            packText += "（未给一包多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { unitsPerDay, days,
          ...(alreadyHaveUnits !== undefined ? { alreadyHaveUnits } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每天用 ${fmt179(unitsPerDay)} 个、共滑 ${days} 天：共约用 ${fmt179(totalUnits)} 个${alreadyHaveUnits !== undefined ? `，按你给的已有 ${fmt179(alreadyHaveUnits)} 个还差约 ${fmt179(stillNeedUnits)} 个` : "（未给已有几个，按全部要新备算并明说）"}${packText}`);
        lines.push("（每天用几个、共滑几天、一包几个一包多少钱、已有几个都由你给，不内置任何用品用量、包规格或价表；用得对不对、合不合适不判断）");
        break;
      }
      case "service": {
        need(["totalDays", "daysPerService"], "一共滑几天+磨刀一次能滑几天");
        const totalDays = intOf("totalDays", "一共滑几天", 1, 1e9);
        const daysPerService = posOf("daysPerService", "磨刀一次能滑几天", 1e12);
        const pricePerService = optRanged("pricePerService", "磨刀一次多少钱", 0, 1e12);
        const alreadyServices = field("alreadyServices") === undefined ? undefined
          : intOf("alreadyServices", "已经磨刀了几次", 0, 1e9);
        const servicesExact = totalDays / daysPerService;
        const servicesNeeded = Math.ceil(servicesExact);
        const coveredDays = finite(servicesNeeded * daysPerService, "services and days");
        const leftoverDays = finite(coveredDays - totalDays, "covered and total days");
        const servicesToDo = Math.max(servicesNeeded - (alreadyServices ?? 0), 0);
        const extra: Record<string, unknown> = { servicesExact, servicesNeeded,
          coveredDays, leftoverDays, servicesToDo };
        let costText = "（未给磨刀一次多少钱，共多少钱未算并明说）";
        if (pricePerService !== undefined) {
          const cost = finite(servicesToDo * pricePerService, "services and price");
          Object.assign(extra, { pricePerService, cost, costPerDay: cost / totalDays });
          costText = `；按你给的磨刀一次 ${toolMoneyText(pricePerService, cur)}，还要磨刀的 ${servicesToDo} 次共 ${toolMoneyText(cost, cur)}（摊到每天滑行约 ${toolMoneyText(cost / totalDays, cur)}）`;
        }
        Object.assign(details, { totalDays, daysPerService,
          ...(alreadyServices !== undefined ? { alreadyServices } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一共滑 ${totalDays} 天、磨刀一次能滑 ${fmt179(daysPerService)} 天：约合 ${fmt179(servicesExact)} 次磨刀，要磨刀 ${servicesNeeded} 次（向上取整），磨刀齐约能滑 ${fmt179(coveredDays)} 天、约剩 ${fmt179(leftoverDays)} 天的量${alreadyServices !== undefined ? `；按你给的已经磨刀了 ${alreadyServices} 次，还要磨刀 ${servicesToDo} 次` : `；未给已经磨刀了几次、按全部要新磨刀 ${servicesToDo} 次算并明说`}${costText}`);
        lines.push("（一共滑几天、磨刀一次能滑几天、磨刀一次多少钱、已经磨刀了几次都由你给，不内置任何磨刀寿命或价表；磨刀频次合不合适不判断）");
        break;
      }
      case "budget": {
        need(["days"], "共滑几天");
        const days = intOf("days", "共滑几天", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "rinkPerDay", zh: "冰场费", totalKey: "rinkTotal" },
          { name: "rentalPerDay", zh: "租赁", totalKey: "rentalTotal" },
          { name: "coachPerDay", zh: "教练", totalKey: "coachTotal" },
          { name: "transportPerDay", zh: "交通", totalKey: "transportTotal" },
          { name: "foodPerDay", zh: "餐饮", totalKey: "foodTotal" },
          { name: "gearPerDay", zh: "装备", totalKey: "gearTotal" },
          { name: "otherPerDay", zh: "其他", totalKey: "otherTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perDay = posOf(c.name, `${c.zh}每天多少钱`, 1e12);
          const sub = finite(days * perDay, "days and per-day rate");
          total = finite(total + sub, "budget parts");
          components++;
          extra[c.name] = perDay;
          extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每天 ${toolMoneyText(perDay, cur)} 共 ${toolMoneyText(sub, cur)}`);
        }
        if (field("fixedTotal") !== undefined) {
          const fixed = posOf("fixedTotal", "一次花多少", 1e12);
          total = finite(total + fixed, "budget parts");
          components++;
          extra.fixedTotal = fixed;
          parts.push(`一次花的按你给的共 ${toolMoneyText(fixed, cur)}`);
        }
        if (!components)
          bad(`op=budget （滑冰支出） needs at least one of rinkPerDay/rentalPerDay/coachPerDay/transportPerDay/foodPerDay/gearPerDay/otherPerDay/fixedTotal （每天冰场费/每天租赁/每天教练/每天交通/每天餐饮/每天装备/每天其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const perDayAvg = total / days;
        Object.assign(details, { days, ...extra, total, perDayAvg,
          ...(people !== undefined ? { people,
            perPerson: total / people,
            perPersonPerDay: total / people / days } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`滑 ${days} 天：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每天约 ${toolMoneyText(perDayAvg, cur)}${people !== undefined ? `，按你给的 ${people} 个人平均分每人共约 ${toolMoneyText(total / people, cur)}、每人每天约 ${toolMoneyText(total / people / days, cur)}` : "（未给几个人，每人多少未算并明说）"}`);
        lines.push("（共滑几天、每天各笔多少钱、一次花多少、几个人都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每周滑几次、每次几分钟几圈、共几周、滑几圈、每圈几分钟、中途歇几次每次几分钟、热身几分钟、共滑几天、每天冰场费多少钱、每天租赁多少钱、几个人分、每天用几个、一包几个一包多少钱、已有几个、一共滑几天、磨刀一次能滑几天磨刀一次多少钱、已经磨刀了几次、每天各笔多少钱一律由你给，不内置任何每周次数或滑冰量、圈数、冰场等级或圈数规则、中途歇习惯、冰场费或租赁价表或分摊习俗、用品用量、包规格、磨刀寿命、价表或任何滑冰规定限额；"
      + "单位都写在字段名里不偷换（分钟是分钟、次是次、圈是圈、天是天、个是个、包是包），分钟换小时是同单位直算；只算数，不判断滑得对不对或安不安全合不合规；台球是 billiards_calc、排球是 volleyball_calc、足球是 football_calc、篮球是 basketball_calc、滑雪是 ski_calc、高尔夫是 golf_calc、网球是 tennis_calc、羽毛球是 badminton_calc、游泳是 swimming_calc、跑步是 running_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "skating_calc",
    description: "Deterministic skating quantities — never work out multiply-add-divide arithmetic in your head （滑冰计算 每周量 每周滑几次每次几分钟共几周 单日量 滑几圈每圈几分钟共多久 冰场费分摊 共滑几天每天冰场费多少钱租赁多少钱几个人分 滑冰用量 每天用几个共滑几天要几包 磨刀次数 一共滑几天磨刀一次能滑几天要磨刀几次 滑冰支出 每天滑冰多少钱共多少）. No weekly frequency or amount, laps per day, rink grade or lap rule, break pattern, rink fee or rental price, customary split, supply use, pack size, service life, price, customary spend or any skating rule/limit built in: every session/minute/lap/day/unit/pack/person/price figure is the user's, and a missing figure refuses instead of guessing (sessions per week without minutes per session, laps without minutes per lap, breaks without minutes per break or the reverse, days without price per day, units per day without days, pack price without units per pack, total days without days per service all refuse). Arithmetic on the user's figures only — whether an amount is right, or whether skating is safe, allowed or proper is not judged. Units are named in the field (minutesPerSession minutes, minutesPerLap minutes, unitsPerPack units); minutes to hours is same-unit arithmetic. op=weekly sessionsPerWeek+minutesPerSession (user-given, required) (+lapsPerSession, +weeks) -> weekly minutes and hours, average minutes per day, weekly laps and total sessions/minutes/laps over the weeks. op=day laps+minutesPerLap (user-given, required) (+breaks+breakMinutesPerBreak together, +warmupMinutes) -> skate minutes, break minutes and total minutes and hours. op=rinkfee days+pricePerDay (user-given, required) (+rentalPerDay, +players) -> rink total, rental total, combined cost and cost per player. op=supplies unitsPerDay+days (user-given, required) (+unitsPerPack, +pricePerPack with unitsPerPack, +alreadyHaveUnits) -> total units, still needed, packs exact/needed rounded up, covered and leftover units and cost. op=service totalDays+daysPerService (user-given, required) (+pricePerService, +alreadyServices) -> services exact/needed rounded up, covered and leftover days, services still to do and cost. op=budget days plus at least one of rinkPerDay/rentalPerDay/coachPerDay/transportPerDay/foodPerDay/gearPerDay/otherPerDay/fixedTotal (+people) -> part subtotals, total, per day and per person. Missing op inferred only from an unambiguous field set. Billiards billiards_calc, Volleyball volleyball_calc, Football football_calc, Basketball basketball_calc, ski ski_calc, golf golf_calc, tennis tennis_calc, badminton badminton_calc, swimming swimming_calc, running running_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC179).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weekly 每周量， day 单日量， rinkfee 冰场费分摊， supplies 滑冰用量， service 磨刀次数， budget 滑冰支出 (inferred from an unambiguous field set only)",
            sessionsPerWeek: "sessions per week （每周滑几次， user-given) for op=weekly; never built in",
            minutesPerSession: "minutes per session （每次滑几分钟， user-given) for op=weekly",
            lapsPerSession: "laps per session （每次滑几圈， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            laps: "number of laps （滑几圈， user-given) for op=day",
            minutesPerLap: "minutes per lap （每圈几分钟， user-given) for op=day; never built in",
            breaks: "number of breaks （中途歇几次， user-given) for op=day; needs breakMinutesPerBreak",
            breakMinutesPerBreak: "minutes per break （每次中途歇几分钟， user-given) for op=day; needs breaks",
            warmupMinutes: "warmup minutes （热身几分钟， user-given) for op=day",
            pricePerDay: "rink fee per day （每天冰场费多少钱， user-given) for op=rinkfee; never built in",
            rentalPerDay: "rental fee per day （每天租赁多少钱， user-given) for op=rinkfee/budget; never built in",
            players: "number of players sharing （几个人分， user-given) for op=rinkfee",
            unitsPerDay: "units used per day （每天用几个， user-given) for op=supplies; never built in",
            days: "number of days （共滑几天） for op=rinkfee/supplies/budget",
            unitsPerPack: "units per pack （一包几个， user-given) for op=supplies; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=supplies; needs unitsPerPack",
            alreadyHaveUnits: "units already owned （已有几个， user-given) for op=supplies",
            totalDays: "total days （一共滑几天， user-given) for op=service",
            daysPerService: "days one service lasts （磨刀一次能滑几天， user-given) for op=service; never built in",
            pricePerService: "price per service （磨刀一次多少钱， user-given) for op=service",
            alreadyServices: "services already done （已经磨刀了几次， user-given) for op=service",
            rinkPerDay: "rink fee spend per day （每天冰场费多少钱， user-given) for op=budget; never built in",
            coachPerDay: "coach spend per day （每天教练多少钱， user-given) for op=budget; never built in",
            transportPerDay: "transport spend per day （每天交通多少钱， user-given) for op=budget; never built in",
            foodPerDay: "food spend per day （每天餐饮多少钱， user-given) for op=budget; never built in",
            gearPerDay: "gear spend per day （每天装备多少钱， user-given) for op=budget; never built in",
            otherPerDay: "other spend per day （每天其他多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            people: "number of people （几个人） for op=budget",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, skatingCalc);
}
