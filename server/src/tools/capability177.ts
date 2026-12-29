// loop177 capability batch: volleyball_calc — deterministic
// volleyball quantities （排球计算 每周量 每周打几次每次几分
// 钟共几周 单日量 打几场每场几分钟共多久 球场费分摊 打几
// 天每天球场费多少钱租赁多少钱几个人分 排球用量 每天用几
// 个共几天要几包 保养次数 共打几天保养一次能打几天要保养
// 几次 排球支出 每天排球多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 207-tool catalog covers cycling/hiking/
// swimming/running/fishing/camping/badminton/tennis/golf/ski/
// basketball/football quantities, but nothing does volleyball
// quantities: no volleyball_calc in tool-catalog, and grep
// volleyball/排球 in loop176/stage hits only the grep-evidence
// comment inside capability176.ts (football_calc football
// quantities since loop176, basketball_calc basketball
// quantities, golf_calc golf quantities, ski_calc ski
// quantities, tennis_calc tennis quantities).
// "每周打 3 次、每次 90 分钟、每次 2 场、共 10 周，每周几分
// 钟共多少" / "打 4 场、每场 25 分钟、中途歇 2 次每次 10 分
// 钟、热身 15 分钟，共多久" / "打 4 天、每天球场费 200 块、
// 每天租赁 50 块、5 个人，共多少钱每人多少" / "每天用 2 个、
// 共 20 天、一包 12 个、一包 60 块、已有 10 个，要几包多少
// 钱" / "共打 60 天、保养一次能打 20 天、保养一次 120 块、
// 已保养 1 次，要保养几次多少钱" / "打 10 天、每天球场费
// 200 租赁 50 教练 150 交通 40 餐饮 60 其他 20、一次花
// 800、5 个人，共多少钱每人多少" fall back to the model doing
// multiply-add-divide arithmetic in its head, where one slip is
// a pack or a service short.
// Rules (stated in results): NO weekly frequency or amount,
// matches per day, court grade or match rule, break pattern,
// court fee or rental price, customary split, supply use or
// pack size, service life, price, customary spend or any
// volleyball rule/limit is built in — every session/minute/
// match/day/unit/pack/person/price figure is the user's (their
// own plan, their own count, their own measured figures), never
// a training recommendation or a market/customary default
// looked up or assumed; a missing figure refuses instead of
// guessing one (sessions per week without minutes per session,
// matches without minutes per match, breaks without minutes per
// break or the reverse, days without price per day, units per
// day without days, pack price without units per pack, total
// days without days per service all refuse).
// This tool does arithmetic on the user's figures only: it does
// not judge whether an amount is right, whether playing is
// safe, allowed or proper, and says so. No court grade or match
// rules are built in or recomputed here.
// Units are named in the field and never converted silently
// (minutesPerSession minutes, minutesPerMatch minutes,
// unitsPerPack units); minutes to hours is same-unit
// arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only
// in safe shape.
// Arithmetic only — no volleyball advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt177(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef177 { zh: string; fields: string[] }
const OPS177: Record<string, OpDef177> = {
  weekly: { zh: "每周量", fields: ["sessionsPerWeek", "minutesPerSession", "matchesPerSession", "weeks"] },
  day: { zh: "单日量", fields: ["matches", "minutesPerMatch", "breaks", "breakMinutesPerBreak", "warmupMinutes"] },
  courtfee: { zh: "球场费分摊", fields: ["days", "pricePerDay", "rentalPerDay", "players", "currency"] },
  supplies: { zh: "排球用量", fields: ["unitsPerDay", "days", "unitsPerPack", "pricePerPack", "alreadyHaveUnits", "currency"] },
  service: { zh: "保养次数", fields: ["totalDays", "daysPerService", "pricePerService", "alreadyServices", "currency"] },
  budget: { zh: "排球支出", fields: ["days", "courtPerDay", "rentalPerDay", "coachPerDay", "transportPerDay", "foodPerDay", "gearPerDay", "otherPerDay", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS177: Record<string, string> = {
  weekly: "weekly", "每周量": "weekly", "每周打几次每次几分钟": "weekly", "每周排球几分钟": "weekly",
  day: "day", "单日量": "day", "几场每场几分钟": "day", "打几场共多久": "day",
  courtfee: "courtfee", "球场费分摊": "courtfee", "几天球场费多少钱": "courtfee", "球场费每人多少": "courtfee",
  supplies: "supplies", "排球用量": "supplies", "每天用几个要几包": "supplies", "排球用品要几包": "supplies",
  service: "service", "保养次数": "service", "保养一次能打几天要保养几次": "service", "要保养几次": "service",
  budget: "budget", "排球支出": "budget", "每天排球多少钱": "budget", "排球共花多少": "budget",
};

const SPEC177: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  sessionsPerWeek: ["sessionsPerWeek", "每周打几次", "一周打几次"],
  minutesPerSession: ["minutesPerSession", "每次打几分钟", "一回几分钟"],
  matchesPerSession: ["matchesPerSession", "每次打几场", "一回几场"],
  weeks: ["weeks", "共几周", "周数"],
  matches: ["matches", "打几场", "场数"],
  minutesPerMatch: ["minutesPerMatch", "每场几分钟", "一场分钟数"],
  breaks: ["breaks", "中途歇几次", "中途歇次数"],
  breakMinutesPerBreak: ["breakMinutesPerBreak", "每次中途歇几分钟", "一歇几分钟"],
  warmupMinutes: ["warmupMinutes", "热身几分钟", "热身分钟数"],
  days: ["days", "共打几天", "排球天数"],
  pricePerDay: ["pricePerDay", "每天球场费多少钱", "球场费每天价格"],
  rentalPerDay: ["rentalPerDay", "每天租赁多少钱", "租赁每天支出"],
  players: ["players", "几个人分", "分摊人数"],
  unitsPerDay: ["unitsPerDay", "每天用几个", "一天用几个"],
  unitsPerPack: ["unitsPerPack", "一包几个", "每包个数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHaveUnits: ["alreadyHaveUnits", "已有几个", "家里还有几个"],
  totalDays: ["totalDays", "一共打几天", "总天数"],
  daysPerService: ["daysPerService", "保养一次能打几天", "一次保养可用天数"],
  pricePerService: ["pricePerService", "保养一次多少钱", "每次保养价格"],
  alreadyServices: ["alreadyServices", "已经保养了几次", "已保养次数"],
  courtPerDay: ["courtPerDay", "每天球场费支出", "球场费支出每天"],
  coachPerDay: ["coachPerDay", "每天教练多少钱", "教练每天支出"],
  transportPerDay: ["transportPerDay", "每天交通多少钱", "交通每天支出"],
  foodPerDay: ["foodPerDay", "每天餐饮多少钱", "餐饮每天支出"],
  gearPerDay: ["gearPerDay", "每天装备多少钱", "装备每天支出"],
  otherPerDay: ["otherPerDay", "每天其他多少钱", "其他每天支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  people: ["people", "几个人", "人数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability177Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const volleyballCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC177, "volleyball_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC177, name, "volleyball_calc", "json");
    const present = Object.keys(SPEC177).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS177[key] ?? OP_ALIAS177[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS177).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (football quantities are football_calc, basketball quantities are basketball_calc, ski quantities are ski_calc, golf quantities are golf_calc, tennis quantities are tennis_calc, badminton quantities are badminton_calc, swimming quantities are swimming_calc, running quantities are running_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("sessionsPerWeek", "minutesPerSession", "matchesPerSession", "weeks") && subset(OPS177.weekly!.fields)) op = "weekly";
      else if (has("matches", "minutesPerMatch", "breaks", "breakMinutesPerBreak", "warmupMinutes") && subset(OPS177.day!.fields)) op = "day";
      else if (has("pricePerDay") && subset(OPS177.courtfee!.fields)) op = "courtfee";
      else if (has("unitsPerDay", "unitsPerPack", "pricePerPack", "alreadyHaveUnits") && subset(OPS177.supplies!.fields)) op = "supplies";
      else if (has("daysPerService", "pricePerService", "alreadyServices") && subset(OPS177.service!.fields)) op = "service";
      else if (has("courtPerDay", "rentalPerDay", "coachPerDay", "transportPerDay", "foodPerDay", "gearPerDay", "otherPerDay", "fixedTotal") && subset(OPS177.budget!.fields)) op = "budget";
      if (!op)
        bad(`volleyball_calc needs op （类型，如 每周量/单日量/球场费分摊/排球用量/保养次数/排球支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS177[op!]!.zh}）`;
    }
    const def = OPS177[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt177(n)}; nothing was done`);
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
        need(["sessionsPerWeek", "minutesPerSession"], "每周打几次+每次打几分钟");
        const sessionsPerWeek = intOf("sessionsPerWeek", "每周打几次", 1, 1e9);
        const minutesPerSession = posOf("minutesPerSession", "每次打几分钟", 1e9);
        const matchesPerSession = field("matchesPerSession") === undefined ? undefined
          : intOf("matchesPerSession", "每次打几场", 1, 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyMinutes = finite(sessionsPerWeek * minutesPerSession, "sessions and minutes");
        const extra: Record<string, unknown> = {};
        let matchesText = "（未给每次打几场，每周几场未算并明说）";
        let weeklyMatches: number | undefined;
        if (matchesPerSession !== undefined) {
          weeklyMatches = finite(sessionsPerWeek * matchesPerSession, "sessions and matches");
          Object.assign(extra, { matchesPerSession, weeklyMatches });
          matchesText = `；按你给的每次 ${matchesPerSession} 场，每周共 ${fmt177(weeklyMatches)} 场`;
        }
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalSessions = finite(sessionsPerWeek * weeks, "sessions and weeks");
          const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
          Object.assign(extra, { weeks, totalSessions, totalMinutes });
          spanText = `；按你给的共 ${weeks} 周共打 ${fmt177(totalSessions)} 次、共约 ${fmt177(totalMinutes)} 分钟（约 ${fmt177(totalMinutes / 60)} 小时）`;
          if (weeklyMatches !== undefined) {
            const totalMatches = finite(weeklyMatches * weeks, "weekly matches and weeks");
            extra.totalMatches = totalMatches;
            spanText += `、共 ${fmt177(totalMatches)} 场`;
          }
        }
        Object.assign(details, { sessionsPerWeek, minutesPerSession, weeklyMinutes,
          avgMinutesPerDay: weeklyMinutes / 7, ...extra });
        lines.push(`按你给的每周打 ${sessionsPerWeek} 次、每次 ${fmt177(minutesPerSession)} 分钟：每周共约 ${fmt177(weeklyMinutes)} 分钟（约 ${fmt177(weeklyMinutes / 60)} 小时，分钟换小时是同单位直算；平均每天约 ${fmt177(weeklyMinutes / 7)} 分钟，一周七天直算）${matchesText}${spanText}`);
        lines.push("（每周打几次、每次几分钟几场、共几周都由你给，不内置任何每周次数或排球量；打得够不够、合不合适安不安全不判断）");
        break;
      }
      case "day": {
        need(["matches", "minutesPerMatch"], "打几场+每场几分钟");
        const matches = intOf("matches", "打几场", 1, 1e9);
        const minutesPerMatch = posOf("minutesPerMatch", "每场几分钟", 1e9);
        if ((field("breaks") === undefined) !== (field("breakMinutesPerBreak") === undefined))
          bad(`breaks + breakMinutesPerBreak （中途歇几次+每次中途歇几分钟） go together — how often and how long you break is yours to give and no break pattern is built in or guessed; nothing was done`);
        const breaks = field("breaks") === undefined ? undefined
          : intOf("breaks", "中途歇几次", 0, 1e9);
        const breakMinutesPerBreak = optPos("breakMinutesPerBreak", "每次中途歇几分钟", 1e9);
        const warmupMinutes = optPos("warmupMinutes", "热身几分钟", 1e9);
        const playMinutes = finite(matches * minutesPerMatch, "matches and minutes");
        const extra: Record<string, unknown> = {};
        let breakText = "（未给中途歇几次每次几分钟，中途歇未算并明说）";
        let breakMinutes = 0;
        if (breaks !== undefined && breakMinutesPerBreak !== undefined) {
          breakMinutes = finite(breaks * breakMinutesPerBreak, "breaks and minutes");
          Object.assign(extra, { breaks, breakMinutesPerBreak, breakMinutes });
          breakText = `；按你给的中途歇 ${breaks} 次、每次 ${fmt177(breakMinutesPerBreak)} 分钟，中途歇共约 ${fmt177(breakMinutes)} 分钟`;
        }
        let warmupText = "（未给热身几分钟，热身未算并明说）";
        if (warmupMinutes !== undefined) {
          extra.warmupMinutes = warmupMinutes;
          warmupText = `；加你给的热身 ${fmt177(warmupMinutes)} 分钟`;
        }
        const totalMinutes = finite(playMinutes + breakMinutes + (warmupMinutes ?? 0), "play, break and warmup minutes");
        Object.assign(details, { matches, minutesPerMatch, playMinutes,
          ...extra, totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的打 ${matches} 场、每场 ${fmt177(minutesPerMatch)} 分钟：打球共约 ${fmt177(playMinutes)} 分钟${breakText}${warmupText}，合计共约 ${fmt177(totalMinutes)} 分钟（约 ${fmt177(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`);
        lines.push("（打几场、每场几分钟、中途歇几次每次几分钟、热身几分钟都由你给，不内置任何单日量、中途歇习惯或场数、球场等级或比赛规则；打得对不对、安不安全合不合规不判断）");
        break;
      }
      case "courtfee": {
        need(["days", "pricePerDay"], "共打几天+每天球场费多少钱");
        const days = intOf("days", "共打几天", 1, 1e9);
        const pricePerDay = posOf("pricePerDay", "每天球场费多少钱", 1e12);
        const rentalPerDay = optRanged("rentalPerDay", "每天租赁多少钱", 0, 1e12);
        const players = field("players") === undefined ? undefined
          : intOf("players", "几个人分", 1, 1e9);
        const courtTotal = finite(days * pricePerDay, "days and pass price");
        const extra: Record<string, unknown> = { pricePerDay, courtTotal };
        let rentalText = "（未给每天租赁多少钱，租赁未算并明说）";
        let rentalTotal = 0;
        if (rentalPerDay !== undefined) {
          rentalTotal = finite(days * rentalPerDay, "days and rental fee");
          Object.assign(extra, { rentalPerDay, rentalTotal });
          rentalText = `；按你给的每天租赁 ${toolMoneyText(rentalPerDay, cur)}，租赁共 ${toolMoneyText(rentalTotal, cur)}`;
        }
        const cost = finite(courtTotal + rentalTotal, "pass and rental totals");
        extra.cost = cost;
        let splitText = "（未给几个人分，每人多少未算并明说）";
        if (players !== undefined) {
          extra.costPerPlayer = cost / players;
          splitText = `；按你给的 ${players} 个人平均分每人约 ${toolMoneyText(cost / players, cur)}`;
        }
        Object.assign(details, { days,
          ...(players !== undefined ? { players } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的共打 ${days} 天、每天球场费 ${toolMoneyText(pricePerDay, cur)}：球场费共 ${toolMoneyText(courtTotal, cur)}${rentalText}，合计共 ${toolMoneyText(cost, cur)}${splitText}`);
        lines.push("（共打几天、每天球场费多少钱、每天租赁多少钱、几个人分都由你给，不内置任何球场费或租赁价表或分摊习俗；贵不贵、合不合适不判断）");
        break;
      }
      case "supplies": {
        need(["unitsPerDay", "days"], "每天用几个+共打几天");
        const unitsPerDay = posOf("unitsPerDay", "每天用几个", 1e12);
        const days = intOf("days", "共打几天", 1, 1e9);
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
          packText = `；按你给的一包 ${unitsPerPack} 个，还差的约合 ${fmt177(packsExact)} 包、要买 ${packsNeeded} 包（向上取整），买齐约有 ${fmt177(coveredUnits)} 个、约剩 ${fmt177(leftoverUnits)} 个`;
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
        lines.push(`按你给的每天用 ${fmt177(unitsPerDay)} 个、共打 ${days} 天：共约用 ${fmt177(totalUnits)} 个${alreadyHaveUnits !== undefined ? `，按你给的已有 ${fmt177(alreadyHaveUnits)} 个还差约 ${fmt177(stillNeedUnits)} 个` : "（未给已有几个，按全部要新备算并明说）"}${packText}`);
        lines.push("（每天用几个、共打几天、一包几个一包多少钱、已有几个都由你给，不内置任何用品用量、包规格或价表；用得对不对、合不合适不判断）");
        break;
      }
      case "service": {
        need(["totalDays", "daysPerService"], "一共打几天+保养一次能打几天");
        const totalDays = intOf("totalDays", "一共打几天", 1, 1e9);
        const daysPerService = posOf("daysPerService", "保养一次能打几天", 1e12);
        const pricePerService = optRanged("pricePerService", "保养一次多少钱", 0, 1e12);
        const alreadyServices = field("alreadyServices") === undefined ? undefined
          : intOf("alreadyServices", "已经保养了几次", 0, 1e9);
        const servicesExact = totalDays / daysPerService;
        const servicesNeeded = Math.ceil(servicesExact);
        const coveredDays = finite(servicesNeeded * daysPerService, "services and days");
        const leftoverDays = finite(coveredDays - totalDays, "covered and total days");
        const servicesToDo = Math.max(servicesNeeded - (alreadyServices ?? 0), 0);
        const extra: Record<string, unknown> = { servicesExact, servicesNeeded,
          coveredDays, leftoverDays, servicesToDo };
        let costText = "（未给保养一次多少钱，共多少钱未算并明说）";
        if (pricePerService !== undefined) {
          const cost = finite(servicesToDo * pricePerService, "services and price");
          Object.assign(extra, { pricePerService, cost, costPerDay: cost / totalDays });
          costText = `；按你给的保养一次 ${toolMoneyText(pricePerService, cur)}，还要保养的 ${servicesToDo} 次共 ${toolMoneyText(cost, cur)}（摊到每天打球约 ${toolMoneyText(cost / totalDays, cur)}）`;
        }
        Object.assign(details, { totalDays, daysPerService,
          ...(alreadyServices !== undefined ? { alreadyServices } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一共打 ${totalDays} 天、保养一次能打 ${fmt177(daysPerService)} 天：约合 ${fmt177(servicesExact)} 次保养，要保养 ${servicesNeeded} 次（向上取整），保养齐约能打 ${fmt177(coveredDays)} 天、约剩 ${fmt177(leftoverDays)} 天的量${alreadyServices !== undefined ? `；按你给的已经保养了 ${alreadyServices} 次，还要保养 ${servicesToDo} 次` : `；未给已经保养了几次、按全部要新保养 ${servicesToDo} 次算并明说`}${costText}`);
        lines.push("（一共打几天、保养一次能打几天、保养一次多少钱、已经保养了几次都由你给，不内置任何保养寿命或价表；保养频次合不合适不判断）");
        break;
      }
      case "budget": {
        need(["days"], "共打几天");
        const days = intOf("days", "共打几天", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "courtPerDay", zh: "球场费", totalKey: "courtTotal" },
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
          bad(`op=budget （排球支出） needs at least one of courtPerDay/rentalPerDay/coachPerDay/transportPerDay/foodPerDay/gearPerDay/otherPerDay/fixedTotal （每天球场费/每天租赁/每天教练/每天交通/每天餐饮/每天装备/每天其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const perDayAvg = total / days;
        Object.assign(details, { days, ...extra, total, perDayAvg,
          ...(people !== undefined ? { people,
            perPerson: total / people,
            perPersonPerDay: total / people / days } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`打 ${days} 天：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每天约 ${toolMoneyText(perDayAvg, cur)}${people !== undefined ? `，按你给的 ${people} 个人平均分每人共约 ${toolMoneyText(total / people, cur)}、每人每天约 ${toolMoneyText(total / people / days, cur)}` : "（未给几个人，每人多少未算并明说）"}`);
        lines.push("（共打几天、每天各笔多少钱、一次花多少、几个人都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每周打几次、每次几分钟几场、共几周、打几场、每场几分钟、中途歇几次每次几分钟、热身几分钟、共打几天、每天球场费多少钱、每天租赁多少钱、几个人分、每天用几个、一包几个一包多少钱、已有几个、一共打几天、保养一次能打几天保养一次多少钱、已经保养了几次、每天各笔多少钱一律由你给，不内置任何每周次数或排球量、场数、球场等级或比赛规则、中途歇习惯、球场费或租赁价表或分摊习俗、用品用量、包规格、保养寿命、价表或任何排球规定限额；"
      + "单位都写在字段名里不偷换（分钟是分钟、次是次、场是场、天是天、个是个、包是包），分钟换小时是同单位直算；只算数，不判断打得对不对或安不安全合不合规；足球是 football_calc、篮球是 basketball_calc、滑雪是 ski_calc、高尔夫是 golf_calc、网球是 tennis_calc、羽毛球是 badminton_calc、游泳是 swimming_calc、跑步是 running_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "volleyball_calc",
    description: "Deterministic volleyball quantities — never work out multiply-add-divide arithmetic in your head （排球计算 每周量 每周打几次每次几分钟共几周 单日量 打几场每场几分钟共多久 球场费分摊 共打几天每天球场费多少钱租赁多少钱几个人分 排球用量 每天用几个共打几天要几包 保养次数 一共打几天保养一次能打几天要保养几次 排球支出 每天排球多少钱共多少）. No weekly frequency or amount, matches per day, court grade or match rule, break pattern, court fee or rental price, customary split, supply use, pack size, service life, price, customary spend or any volleyball rule/limit built in: every session/minute/match/day/unit/pack/person/price figure is the user's, and a missing figure refuses instead of guessing (sessions per week without minutes per session, matches without minutes per match, breaks without minutes per break or the reverse, days without price per day, units per day without days, pack price without units per pack, total days without days per service all refuse). Arithmetic on the user's figures only — whether an amount is right, or whether playing is safe, allowed or proper is not judged. Units are named in the field (minutesPerSession minutes, minutesPerMatch minutes, unitsPerPack units); minutes to hours is same-unit arithmetic. op=weekly sessionsPerWeek+minutesPerSession (user-given, required) (+matchesPerSession, +weeks) -> weekly minutes and hours, average minutes per day, weekly matches and total sessions/minutes/matches over the weeks. op=day matches+minutesPerMatch (user-given, required) (+breaks+breakMinutesPerBreak together, +warmupMinutes) -> play minutes, break minutes and total minutes and hours. op=courtfee days+pricePerDay (user-given, required) (+rentalPerDay, +players) -> court total, rental total, combined cost and cost per player. op=supplies unitsPerDay+days (user-given, required) (+unitsPerPack, +pricePerPack with unitsPerPack, +alreadyHaveUnits) -> total units, still needed, packs exact/needed rounded up, covered and leftover units and cost. op=service totalDays+daysPerService (user-given, required) (+pricePerService, +alreadyServices) -> services exact/needed rounded up, covered and leftover days, services still to do and cost. op=budget days plus at least one of courtPerDay/rentalPerDay/coachPerDay/transportPerDay/foodPerDay/gearPerDay/otherPerDay/fixedTotal (+people) -> part subtotals, total, per day and per person. Missing op inferred only from an unambiguous field set. Football football_calc, Basketball basketball_calc, ski ski_calc, golf golf_calc, tennis tennis_calc, badminton badminton_calc, swimming swimming_calc, running running_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC177).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weekly 每周量， day 单日量， courtfee 球场费分摊， supplies 排球用量， service 保养次数， budget 排球支出 (inferred from an unambiguous field set only)",
            sessionsPerWeek: "sessions per week （每周打几次， user-given) for op=weekly; never built in",
            minutesPerSession: "minutes per session （每次打几分钟， user-given) for op=weekly",
            matchesPerSession: "matches per session （每次打几场， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            matches: "number of matches （打几场， user-given) for op=day",
            minutesPerMatch: "minutes per match （每场几分钟， user-given) for op=day; never built in",
            breaks: "number of breaks （中途歇几次， user-given) for op=day; needs breakMinutesPerBreak",
            breakMinutesPerBreak: "minutes per break （每次中途歇几分钟， user-given) for op=day; needs breaks",
            warmupMinutes: "warmup minutes （热身几分钟， user-given) for op=day",
            pricePerDay: "court fee per day （每天球场费多少钱， user-given) for op=courtfee; never built in",
            rentalPerDay: "rental fee per day （每天租赁多少钱， user-given) for op=courtfee/budget; never built in",
            players: "number of players sharing （几个人分， user-given) for op=courtfee",
            unitsPerDay: "units used per day （每天用几个， user-given) for op=supplies; never built in",
            days: "number of days （共打几天） for op=courtfee/supplies/budget",
            unitsPerPack: "units per pack （一包几个， user-given) for op=supplies; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=supplies; needs unitsPerPack",
            alreadyHaveUnits: "units already owned （已有几个， user-given) for op=supplies",
            totalDays: "total days （一共打几天， user-given) for op=service",
            daysPerService: "days one service lasts （保养一次能打几天， user-given) for op=service; never built in",
            pricePerService: "price per service （保养一次多少钱， user-given) for op=service",
            alreadyServices: "services already done （已经保养了几次， user-given) for op=service",
            courtPerDay: "court fee spend per day （每天球场费多少钱， user-given) for op=budget; never built in",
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
  }, volleyballCalc);
}
