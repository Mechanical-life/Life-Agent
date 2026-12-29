// loop178 capability batch: billiards_calc — deterministic
// billiards quantities （台球计算 每周量 每周打几次每次几分
// 钟共几周 单日量 打几局每局几分钟共多久 球台费分摊 打几
// 天每天球台费多少钱租赁多少钱几个人分 台球用量 每天用几
// 个共几天要几包 保养次数 共打几天保养一次能打几天要保养
// 几次 台球支出 每天台球多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 208-tool catalog covers cycling/hiking/
// swimming/running/fishing/camping/badminton/tennis/golf/ski/
// basketball/football/volleyball quantities, but nothing does
// billiards quantities: no billiards_calc in tool-catalog, and
// grep billiards/台球 in loop177/stage hits nothing at all
// (volleyball_calc volleyball quantities since loop177,
// football_calc football quantities, basketball_calc basketball
// quantities, golf_calc golf quantities, ski_calc ski
// quantities, tennis_calc tennis quantities).
// "每周打 3 次、每次 90 分钟、每次 2 局、共 10 周，每周几分
// 钟共多少" / "打 4 局、每局 25 分钟、中途歇 2 次每次 10 分
// 钟、热身 15 分钟，共多久" / "打 4 天、每天球台费 200 块、
// 每天租赁 50 块、5 个人，共多少钱每人多少" / "每天用 2 个、
// 共 20 天、一包 12 个、一包 60 块、已有 10 个，要几包多少
// 钱" / "共打 60 天、保养一次能打 20 天、保养一次 120 块、
// 已保养 1 次，要保养几次多少钱" / "打 10 天、每天球台费
// 200 租赁 50 教练 150 交通 40 餐饮 60 其他 20、一次花
// 800、5 个人，共多少钱每人多少" fall back to the model doing
// multiply-add-divide arithmetic in its head, where one slip is
// a pack or a service short.
// Rules (stated in results): NO weekly frequency or amount,
// games per day, table grade or game rule, break pattern,
// table fee or rental price, customary split, supply use or
// pack size, service life, price, customary spend or any
// billiards rule/limit is built in — every session/minute/
// game/day/unit/pack/person/price figure is the user's (their
// own plan, their own count, their own measured figures), never
// a training recommendation or a market/customary default
// looked up or assumed; a missing figure refuses instead of
// guessing one (sessions per week without minutes per session,
// games without minutes per game, breaks without minutes per
// break or the reverse, days without price per day, units per
// day without days, pack price without units per pack, total
// days without days per service all refuse).
// This tool does arithmetic on the user's figures only: it does
// not judge whether an amount is right, whether playing is
// safe, allowed or proper, and says so. No table grade or game
// rules are built in or recomputed here.
// Units are named in the field and never converted silently
// (minutesPerSession minutes, minutesPerGame minutes,
// unitsPerPack units); minutes to hours is same-unit
// arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only
// in safe shape.
// Arithmetic only — no billiards advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt178(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef178 { zh: string; fields: string[] }
const OPS178: Record<string, OpDef178> = {
  weekly: { zh: "每周量", fields: ["sessionsPerWeek", "minutesPerSession", "gamesPerSession", "weeks"] },
  day: { zh: "单日量", fields: ["games", "minutesPerGame", "breaks", "breakMinutesPerBreak", "warmupMinutes"] },
  tablefee: { zh: "球台费分摊", fields: ["days", "pricePerDay", "rentalPerDay", "players", "currency"] },
  supplies: { zh: "台球用量", fields: ["unitsPerDay", "days", "unitsPerPack", "pricePerPack", "alreadyHaveUnits", "currency"] },
  service: { zh: "保养次数", fields: ["totalDays", "daysPerService", "pricePerService", "alreadyServices", "currency"] },
  budget: { zh: "台球支出", fields: ["days", "tablePerDay", "rentalPerDay", "coachPerDay", "transportPerDay", "foodPerDay", "gearPerDay", "otherPerDay", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS178: Record<string, string> = {
  weekly: "weekly", "每周量": "weekly", "每周打几次每次几分钟": "weekly", "每周台球几分钟": "weekly",
  day: "day", "单日量": "day", "几局每局几分钟": "day", "打几局共多久": "day",
  tablefee: "tablefee", "球台费分摊": "tablefee", "几天球台费多少钱": "tablefee", "球台费每人多少": "tablefee",
  supplies: "supplies", "台球用量": "supplies", "每天用几个要几包": "supplies", "台球用品要几包": "supplies",
  service: "service", "保养次数": "service", "保养一次能打几天要保养几次": "service", "要保养几次": "service",
  budget: "budget", "台球支出": "budget", "每天台球多少钱": "budget", "台球共花多少": "budget",
};

const SPEC178: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  sessionsPerWeek: ["sessionsPerWeek", "每周打几次", "一周打几次"],
  minutesPerSession: ["minutesPerSession", "每次打几分钟", "一回几分钟"],
  gamesPerSession: ["gamesPerSession", "每次打几局", "一回几局"],
  weeks: ["weeks", "共几周", "周数"],
  games: ["games", "打几局", "局数"],
  minutesPerGame: ["minutesPerGame", "每局几分钟", "一局分钟数"],
  breaks: ["breaks", "中途歇几次", "中途歇次数"],
  breakMinutesPerBreak: ["breakMinutesPerBreak", "每次中途歇几分钟", "一歇几分钟"],
  warmupMinutes: ["warmupMinutes", "热身几分钟", "热身分钟数"],
  days: ["days", "共打几天", "台球天数"],
  pricePerDay: ["pricePerDay", "每天球台费多少钱", "球台费每天价格"],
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
  tablePerDay: ["tablePerDay", "每天球台费支出", "球台费支出每天"],
  coachPerDay: ["coachPerDay", "每天教练多少钱", "教练每天支出"],
  transportPerDay: ["transportPerDay", "每天交通多少钱", "交通每天支出"],
  foodPerDay: ["foodPerDay", "每天餐饮多少钱", "餐饮每天支出"],
  gearPerDay: ["gearPerDay", "每天装备多少钱", "装备每天支出"],
  otherPerDay: ["otherPerDay", "每天其他多少钱", "其他每天支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  people: ["people", "几个人", "人数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability178Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const billiardsCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC178, "billiards_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC178, name, "billiards_calc", "json");
    const present = Object.keys(SPEC178).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS178[key] ?? OP_ALIAS178[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS178).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (volleyball quantities are volleyball_calc, football quantities are football_calc, basketball quantities are basketball_calc, ski quantities are ski_calc, golf quantities are golf_calc, tennis quantities are tennis_calc, badminton quantities are badminton_calc, swimming quantities are swimming_calc, running quantities are running_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("sessionsPerWeek", "minutesPerSession", "gamesPerSession", "weeks") && subset(OPS178.weekly!.fields)) op = "weekly";
      else if (has("games", "minutesPerGame", "breaks", "breakMinutesPerBreak", "warmupMinutes") && subset(OPS178.day!.fields)) op = "day";
      else if (has("pricePerDay") && subset(OPS178.tablefee!.fields)) op = "tablefee";
      else if (has("unitsPerDay", "unitsPerPack", "pricePerPack", "alreadyHaveUnits") && subset(OPS178.supplies!.fields)) op = "supplies";
      else if (has("daysPerService", "pricePerService", "alreadyServices") && subset(OPS178.service!.fields)) op = "service";
      else if (has("tablePerDay", "rentalPerDay", "coachPerDay", "transportPerDay", "foodPerDay", "gearPerDay", "otherPerDay", "fixedTotal") && subset(OPS178.budget!.fields)) op = "budget";
      if (!op)
        bad(`billiards_calc needs op （类型，如 每周量/单日量/球台费分摊/台球用量/保养次数/台球支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS178[op!]!.zh}）`;
    }
    const def = OPS178[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt178(n)}; nothing was done`);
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
        const gamesPerSession = field("gamesPerSession") === undefined ? undefined
          : intOf("gamesPerSession", "每次打几局", 1, 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyMinutes = finite(sessionsPerWeek * minutesPerSession, "sessions and minutes");
        const extra: Record<string, unknown> = {};
        let gamesText = "（未给每次打几局，每周几局未算并明说）";
        let weeklyGames: number | undefined;
        if (gamesPerSession !== undefined) {
          weeklyGames = finite(sessionsPerWeek * gamesPerSession, "sessions and games");
          Object.assign(extra, { gamesPerSession, weeklyGames });
          gamesText = `；按你给的每次 ${gamesPerSession} 局，每周共 ${fmt178(weeklyGames)} 局`;
        }
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalSessions = finite(sessionsPerWeek * weeks, "sessions and weeks");
          const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
          Object.assign(extra, { weeks, totalSessions, totalMinutes });
          spanText = `；按你给的共 ${weeks} 周共打 ${fmt178(totalSessions)} 次、共约 ${fmt178(totalMinutes)} 分钟（约 ${fmt178(totalMinutes / 60)} 小时）`;
          if (weeklyGames !== undefined) {
            const totalGames = finite(weeklyGames * weeks, "weekly games and weeks");
            extra.totalGames = totalGames;
            spanText += `、共 ${fmt178(totalGames)} 局`;
          }
        }
        Object.assign(details, { sessionsPerWeek, minutesPerSession, weeklyMinutes,
          avgMinutesPerDay: weeklyMinutes / 7, ...extra });
        lines.push(`按你给的每周打 ${sessionsPerWeek} 次、每次 ${fmt178(minutesPerSession)} 分钟：每周共约 ${fmt178(weeklyMinutes)} 分钟（约 ${fmt178(weeklyMinutes / 60)} 小时，分钟换小时是同单位直算；平均每天约 ${fmt178(weeklyMinutes / 7)} 分钟，一周七天直算）${gamesText}${spanText}`);
        lines.push("（每周打几次、每次几分钟几局、共几周都由你给，不内置任何每周次数或台球量；打得够不够、合不合适安不安全不判断）");
        break;
      }
      case "day": {
        need(["games", "minutesPerGame"], "打几局+每局几分钟");
        const games = intOf("games", "打几局", 1, 1e9);
        const minutesPerGame = posOf("minutesPerGame", "每局几分钟", 1e9);
        if ((field("breaks") === undefined) !== (field("breakMinutesPerBreak") === undefined))
          bad(`breaks + breakMinutesPerBreak （中途歇几次+每次中途歇几分钟） go together — how often and how long you break is yours to give and no break pattern is built in or guessed; nothing was done`);
        const breaks = field("breaks") === undefined ? undefined
          : intOf("breaks", "中途歇几次", 0, 1e9);
        const breakMinutesPerBreak = optPos("breakMinutesPerBreak", "每次中途歇几分钟", 1e9);
        const warmupMinutes = optPos("warmupMinutes", "热身几分钟", 1e9);
        const playMinutes = finite(games * minutesPerGame, "games and minutes");
        const extra: Record<string, unknown> = {};
        let breakText = "（未给中途歇几次每次几分钟，中途歇未算并明说）";
        let breakMinutes = 0;
        if (breaks !== undefined && breakMinutesPerBreak !== undefined) {
          breakMinutes = finite(breaks * breakMinutesPerBreak, "breaks and minutes");
          Object.assign(extra, { breaks, breakMinutesPerBreak, breakMinutes });
          breakText = `；按你给的中途歇 ${breaks} 次、每次 ${fmt178(breakMinutesPerBreak)} 分钟，中途歇共约 ${fmt178(breakMinutes)} 分钟`;
        }
        let warmupText = "（未给热身几分钟，热身未算并明说）";
        if (warmupMinutes !== undefined) {
          extra.warmupMinutes = warmupMinutes;
          warmupText = `；加你给的热身 ${fmt178(warmupMinutes)} 分钟`;
        }
        const totalMinutes = finite(playMinutes + breakMinutes + (warmupMinutes ?? 0), "play, break and warmup minutes");
        Object.assign(details, { games, minutesPerGame, playMinutes,
          ...extra, totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的打 ${games} 局、每局 ${fmt178(minutesPerGame)} 分钟：打球共约 ${fmt178(playMinutes)} 分钟${breakText}${warmupText}，合计共约 ${fmt178(totalMinutes)} 分钟（约 ${fmt178(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`);
        lines.push("（打几局、每局几分钟、中途歇几次每次几分钟、热身几分钟都由你给，不内置任何单日量、中途歇习惯或局数、球台等级或比赛规则；打得对不对、安不安全合不合规不判断）");
        break;
      }
      case "tablefee": {
        need(["days", "pricePerDay"], "共打几天+每天球台费多少钱");
        const days = intOf("days", "共打几天", 1, 1e9);
        const pricePerDay = posOf("pricePerDay", "每天球台费多少钱", 1e12);
        const rentalPerDay = optRanged("rentalPerDay", "每天租赁多少钱", 0, 1e12);
        const players = field("players") === undefined ? undefined
          : intOf("players", "几个人分", 1, 1e9);
        const tableTotal = finite(days * pricePerDay, "days and pass price");
        const extra: Record<string, unknown> = { pricePerDay, tableTotal };
        let rentalText = "（未给每天租赁多少钱，租赁未算并明说）";
        let rentalTotal = 0;
        if (rentalPerDay !== undefined) {
          rentalTotal = finite(days * rentalPerDay, "days and rental fee");
          Object.assign(extra, { rentalPerDay, rentalTotal });
          rentalText = `；按你给的每天租赁 ${toolMoneyText(rentalPerDay, cur)}，租赁共 ${toolMoneyText(rentalTotal, cur)}`;
        }
        const cost = finite(tableTotal + rentalTotal, "pass and rental totals");
        extra.cost = cost;
        let splitText = "（未给几个人分，每人多少未算并明说）";
        if (players !== undefined) {
          extra.costPerPlayer = cost / players;
          splitText = `；按你给的 ${players} 个人平均分每人约 ${toolMoneyText(cost / players, cur)}`;
        }
        Object.assign(details, { days,
          ...(players !== undefined ? { players } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的共打 ${days} 天、每天球台费 ${toolMoneyText(pricePerDay, cur)}：球台费共 ${toolMoneyText(tableTotal, cur)}${rentalText}，合计共 ${toolMoneyText(cost, cur)}${splitText}`);
        lines.push("（共打几天、每天球台费多少钱、每天租赁多少钱、几个人分都由你给，不内置任何球台费或租赁价表或分摊习俗；贵不贵、合不合适不判断）");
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
          packText = `；按你给的一包 ${unitsPerPack} 个，还差的约合 ${fmt178(packsExact)} 包、要买 ${packsNeeded} 包（向上取整），买齐约有 ${fmt178(coveredUnits)} 个、约剩 ${fmt178(leftoverUnits)} 个`;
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
        lines.push(`按你给的每天用 ${fmt178(unitsPerDay)} 个、共打 ${days} 天：共约用 ${fmt178(totalUnits)} 个${alreadyHaveUnits !== undefined ? `，按你给的已有 ${fmt178(alreadyHaveUnits)} 个还差约 ${fmt178(stillNeedUnits)} 个` : "（未给已有几个，按全部要新备算并明说）"}${packText}`);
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
        lines.push(`按你给的一共打 ${totalDays} 天、保养一次能打 ${fmt178(daysPerService)} 天：约合 ${fmt178(servicesExact)} 次保养，要保养 ${servicesNeeded} 次（向上取整），保养齐约能打 ${fmt178(coveredDays)} 天、约剩 ${fmt178(leftoverDays)} 天的量${alreadyServices !== undefined ? `；按你给的已经保养了 ${alreadyServices} 次，还要保养 ${servicesToDo} 次` : `；未给已经保养了几次、按全部要新保养 ${servicesToDo} 次算并明说`}${costText}`);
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
          { name: "tablePerDay", zh: "球台费", totalKey: "tableTotal" },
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
          bad(`op=budget （台球支出） needs at least one of tablePerDay/rentalPerDay/coachPerDay/transportPerDay/foodPerDay/gearPerDay/otherPerDay/fixedTotal （每天球台费/每天租赁/每天教练/每天交通/每天餐饮/每天装备/每天其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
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
    const footer = "（每周打几次、每次几分钟几局、共几周、打几局、每局几分钟、中途歇几次每次几分钟、热身几分钟、共打几天、每天球台费多少钱、每天租赁多少钱、几个人分、每天用几个、一包几个一包多少钱、已有几个、一共打几天、保养一次能打几天保养一次多少钱、已经保养了几次、每天各笔多少钱一律由你给，不内置任何每周次数或台球量、局数、球台等级或比赛规则、中途歇习惯、球台费或租赁价表或分摊习俗、用品用量、包规格、保养寿命、价表或任何台球规定限额；"
      + "单位都写在字段名里不偷换（分钟是分钟、次是次、局是局、天是天、个是个、包是包），分钟换小时是同单位直算；只算数，不判断打得对不对或安不安全合不合规；排球是 volleyball_calc、足球是 football_calc、篮球是 basketball_calc、滑雪是 ski_calc、高尔夫是 golf_calc、网球是 tennis_calc、羽毛球是 badminton_calc、游泳是 swimming_calc、跑步是 running_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "billiards_calc",
    description: "Deterministic billiards quantities — never work out multiply-add-divide arithmetic in your head （台球计算 每周量 每周打几次每次几分钟共几周 单日量 打几局每局几分钟共多久 球台费分摊 共打几天每天球台费多少钱租赁多少钱几个人分 台球用量 每天用几个共打几天要几包 保养次数 一共打几天保养一次能打几天要保养几次 台球支出 每天台球多少钱共多少）. No weekly frequency or amount, games per day, table grade or game rule, break pattern, table fee or rental price, customary split, supply use, pack size, service life, price, customary spend or any billiards rule/limit built in: every session/minute/game/day/unit/pack/person/price figure is the user's, and a missing figure refuses instead of guessing (sessions per week without minutes per session, games without minutes per game, breaks without minutes per break or the reverse, days without price per day, units per day without days, pack price without units per pack, total days without days per service all refuse). Arithmetic on the user's figures only — whether an amount is right, or whether playing is safe, allowed or proper is not judged. Units are named in the field (minutesPerSession minutes, minutesPerGame minutes, unitsPerPack units); minutes to hours is same-unit arithmetic. op=weekly sessionsPerWeek+minutesPerSession (user-given, required) (+gamesPerSession, +weeks) -> weekly minutes and hours, average minutes per day, weekly games and total sessions/minutes/games over the weeks. op=day games+minutesPerGame (user-given, required) (+breaks+breakMinutesPerBreak together, +warmupMinutes) -> play minutes, break minutes and total minutes and hours. op=tablefee days+pricePerDay (user-given, required) (+rentalPerDay, +players) -> table total, rental total, combined cost and cost per player. op=supplies unitsPerDay+days (user-given, required) (+unitsPerPack, +pricePerPack with unitsPerPack, +alreadyHaveUnits) -> total units, still needed, packs exact/needed rounded up, covered and leftover units and cost. op=service totalDays+daysPerService (user-given, required) (+pricePerService, +alreadyServices) -> services exact/needed rounded up, covered and leftover days, services still to do and cost. op=budget days plus at least one of tablePerDay/rentalPerDay/coachPerDay/transportPerDay/foodPerDay/gearPerDay/otherPerDay/fixedTotal (+people) -> part subtotals, total, per day and per person. Missing op inferred only from an unambiguous field set. Volleyball volleyball_calc, Football football_calc, Basketball basketball_calc, ski ski_calc, golf golf_calc, tennis tennis_calc, badminton badminton_calc, swimming swimming_calc, running running_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC178).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weekly 每周量， day 单日量， tablefee 球台费分摊， supplies 台球用量， service 保养次数， budget 台球支出 (inferred from an unambiguous field set only)",
            sessionsPerWeek: "sessions per week （每周打几次， user-given) for op=weekly; never built in",
            minutesPerSession: "minutes per session （每次打几分钟， user-given) for op=weekly",
            gamesPerSession: "games per session （每次打几局， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            games: "number of games （打几局， user-given) for op=day",
            minutesPerGame: "minutes per game （每局几分钟， user-given) for op=day; never built in",
            breaks: "number of breaks （中途歇几次， user-given) for op=day; needs breakMinutesPerBreak",
            breakMinutesPerBreak: "minutes per break （每次中途歇几分钟， user-given) for op=day; needs breaks",
            warmupMinutes: "warmup minutes （热身几分钟， user-given) for op=day",
            pricePerDay: "table fee per day （每天球台费多少钱， user-given) for op=tablefee; never built in",
            rentalPerDay: "rental fee per day （每天租赁多少钱， user-given) for op=tablefee/budget; never built in",
            players: "number of players sharing （几个人分， user-given) for op=tablefee",
            unitsPerDay: "units used per day （每天用几个， user-given) for op=supplies; never built in",
            days: "number of days （共打几天） for op=tablefee/supplies/budget",
            unitsPerPack: "units per pack （一包几个， user-given) for op=supplies; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=supplies; needs unitsPerPack",
            alreadyHaveUnits: "units already owned （已有几个， user-given) for op=supplies",
            totalDays: "total days （一共打几天， user-given) for op=service",
            daysPerService: "days one service lasts （保养一次能打几天， user-given) for op=service; never built in",
            pricePerService: "price per service （保养一次多少钱， user-given) for op=service",
            alreadyServices: "services already done （已经保养了几次， user-given) for op=service",
            tablePerDay: "table fee spend per day （每天球台费多少钱， user-given) for op=budget; never built in",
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
  }, billiardsCalc);
}
