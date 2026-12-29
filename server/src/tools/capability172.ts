// loop172 capability batch: tennis_calc — deterministic
// tennis quantities （网球计算 每周量 每周几次每次几分钟
// 共几周 盘次量 几盘每盘几分钟共多久 场地分摊 几片场每片几
// 小时每小时多少钱几个人分 网球用量 每次用几个球共几次要
// 几罐 拉线次数 共打几次拉一次线能打几次要拉几次 网球支
// 出 每次打球多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 202-tool catalog covers cycling/hiking/
// swimming/running/fishing/camping/badminton quantities, but
// nothing does tennis quantities: grep tennis_calc/网球 in
// every loop171/stage file hits nothing (swimming_calc
// swimming quantities, running_calc running quantities,
// badminton_calc badminton quantities).
// "每周打 3 次、每次 90 分钟、每次 3 盘、共 12 周，每周几分钟
// 共多少" / "打 3 盘、每盘 45 分钟、休息 8 次每次 2 分钟、
// 热身 10 分钟，共多久" / "订 2 片场、每片 2 小时、每小时
// 80 块、4 个人，共多少钱每人多少" / "每次用 6 个球、共
// 20 次、一罐 3 个、一罐 30 块、已有 10 个，要几罐多少钱"
// / "共打 80 次、拉一次线能打 20 次、拉一次 120 块、已拉
// 1 次，要拉几次多少钱" / "打 20 次、每次场地 60 教练 80
// 交通 10 用球 15 其他 5、一次花 500、2 个人，共多少钱每人
// 多少" fall back to the model doing multiply-add-divide
// arithmetic in its head, where one slip is a can or a
// stringing short.
// Rules (stated in results): NO weekly frequency or amount,
// set length or rest pattern, court price or customary split,
// ball use or can size, stringing life, price, customary
// spend or any tennis rule/limit is built in — every
// session/minute/set/court/hour/ball/can/person/price
// figure is the user's (their own plan, their own count, their
// own measured figures), never a training recommendation or a
// market/customary default looked up or assumed; a missing
// figure refuses instead of guessing one (sessions per week
// without minutes per session, sets without minutes per set,
// rests without minutes per rest or the reverse, courts without
// hours per court, balls per session without sessions, can
// price without balls per can, total sessions without
// sessions per stringing all refuse).
// This tool does arithmetic on the user's figures only: it does
// not judge whether an amount is right, whether playing is
// safe, allowed or proper, and says so. No scoring rules are
// built in or recomputed here.
// Units are named in the field and never converted silently
// (minutesPerSession minutes, hoursPerCourt hours,
// ballsPerCan balls); minutes to hours and hours to
// minutes are same-unit arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only
// in safe shape.
// Arithmetic only — no tennis advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt172(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef172 { zh: string; fields: string[] }
const OPS172: Record<string, OpDef172> = {
  weekly: { zh: "每周量", fields: ["sessionsPerWeek", "minutesPerSession", "setsPerSession", "weeks"] },
  sets: { zh: "盘次量", fields: ["sets", "minutesPerSet", "rests", "restMinutesPerRest", "warmupMinutes"] },
  court: { zh: "场地分摊", fields: ["courts", "hoursPerCourt", "pricePerHour", "players", "currency"] },
  balls: { zh: "网球用量", fields: ["ballsPerSession", "sessions", "ballsPerCan", "pricePerCan", "alreadyHaveBalls", "currency"] },
  stringing: { zh: "拉线次数", fields: ["totalSessions", "sessionsPerStringing", "pricePerStringing", "alreadyStringings", "currency"] },
  budget: { zh: "网球支出", fields: ["sessions", "courtPerSession", "coachPerSession", "transportPerSession", "ballPerSession", "gearPerSession", "otherPerSession", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS172: Record<string, string> = {
  weekly: "weekly", "每周量": "weekly", "每周打几次每次几分钟": "weekly", "每周打球几分钟": "weekly",
  sets: "sets", "盘次量": "sets", "几盘每盘几分钟": "sets", "打几盘共多久": "sets",
  court: "court", "场地分摊": "court", "几片场每小时多少钱": "court", "场地费每人多少": "court",
  balls: "balls", "网球用量": "balls", "每次用几个球要几罐": "balls", "网球要几罐": "balls",
  stringing: "stringing", "拉线次数": "stringing", "拉一次线能打几次要拉几次": "stringing", "要拉几次线": "stringing",
  budget: "budget", "网球支出": "budget", "每次打球多少钱": "budget", "打球共花多少": "budget",
};

const SPEC172: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  sessionsPerWeek: ["sessionsPerWeek", "每周打几次", "一周打几次"],
  minutesPerSession: ["minutesPerSession", "每次打几分钟", "一回几分钟"],
  setsPerSession: ["setsPerSession", "每次打几盘", "一回几盘"],
  weeks: ["weeks", "共几周", "周数"],
  sets: ["sets", "打几盘", "盘数"],
  minutesPerSet: ["minutesPerSet", "每盘几分钟", "一盘分钟数"],
  rests: ["rests", "休息几次", "休息次数"],
  restMinutesPerRest: ["restMinutesPerRest", "每次休息几分钟", "一歇几分钟"],
  warmupMinutes: ["warmupMinutes", "热身几分钟", "热身分钟数"],
  courts: ["courts", "订几片场", "场地片数"],
  hoursPerCourt: ["hoursPerCourt", "每片几小时", "一片小时数"],
  pricePerHour: ["pricePerHour", "每小时多少钱", "每小时价格"],
  players: ["players", "几个人分", "分摊人数"],
  ballsPerSession: ["ballsPerSession", "每次用几个球", "一回用几个球"],
  sessions: ["sessions", "共打几次", "打球次数"],
  ballsPerCan: ["ballsPerCan", "一罐几个球", "每罐个数"],
  pricePerCan: ["pricePerCan", "一罐多少钱", "每罐价格"],
  alreadyHaveBalls: ["alreadyHaveBalls", "已有几个球", "家里还有几个球"],
  totalSessions: ["totalSessions", "一共打几次", "总打球次数"],
  sessionsPerStringing: ["sessionsPerStringing", "拉一次线能打几次", "一次拉线可用次数"],
  pricePerStringing: ["pricePerStringing", "拉一次线多少钱", "每次拉线价格"],
  alreadyStringings: ["alreadyStringings", "已经拉了几次", "已拉线次数"],
  courtPerSession: ["courtPerSession", "每次场地多少钱", "场地每次支出"],
  coachPerSession: ["coachPerSession", "每次教练多少钱", "教练每次支出"],
  transportPerSession: ["transportPerSession", "每次交通多少钱", "交通每次支出"],
  ballPerSession: ["ballPerSession", "每次用球多少钱", "用球每次支出"],
  gearPerSession: ["gearPerSession", "每次装备多少钱", "装备每次支出"],
  otherPerSession: ["otherPerSession", "每次其他多少钱", "其他每次支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  people: ["people", "几个人", "人数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability172Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const tennisCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC172, "tennis_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC172, name, "tennis_calc", "json");
    const present = Object.keys(SPEC172).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS172[key] ?? OP_ALIAS172[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS172).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (badminton quantities are badminton_calc, swimming quantities are swimming_calc, running quantities are running_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("sessionsPerWeek", "minutesPerSession", "setsPerSession", "weeks") && subset(OPS172.weekly!.fields)) op = "weekly";
      else if (has("sets", "minutesPerSet", "rests", "restMinutesPerRest", "warmupMinutes") && subset(OPS172.sets!.fields)) op = "sets";
      else if (has("courts", "hoursPerCourt", "pricePerHour") && subset(OPS172.court!.fields)) op = "court";
      else if (has("ballsPerSession", "ballsPerCan", "pricePerCan", "alreadyHaveBalls") && subset(OPS172.balls!.fields)) op = "balls";
      else if (has("sessionsPerStringing", "pricePerStringing", "alreadyStringings") && subset(OPS172.stringing!.fields)) op = "stringing";
      else if (has("courtPerSession", "coachPerSession", "transportPerSession", "ballPerSession", "gearPerSession", "otherPerSession", "fixedTotal") && subset(OPS172.budget!.fields)) op = "budget";
      if (!op)
        bad(`tennis_calc needs op （类型，如 每周量/盘次量/场地分摊/网球用量/拉线次数/网球支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS172[op!]!.zh}）`;
    }
    const def = OPS172[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt172(n)}; nothing was done`);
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
        const setsPerSession = field("setsPerSession") === undefined ? undefined
          : intOf("setsPerSession", "每次打几盘", 1, 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyMinutes = finite(sessionsPerWeek * minutesPerSession, "sessions and minutes");
        const extra: Record<string, unknown> = {};
        let setsText = "（未给每次打几盘，每周几盘未算并明说）";
        let weeklySets: number | undefined;
        if (setsPerSession !== undefined) {
          weeklySets = finite(sessionsPerWeek * setsPerSession, "sessions and sets");
          Object.assign(extra, { setsPerSession, weeklySets });
          setsText = `；按你给的每次 ${setsPerSession} 盘，每周共 ${fmt172(weeklySets)} 盘`;
        }
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalSessions = finite(sessionsPerWeek * weeks, "sessions and weeks");
          const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
          Object.assign(extra, { weeks, totalSessions, totalMinutes });
          spanText = `；按你给的共 ${weeks} 周共打 ${fmt172(totalSessions)} 次、共约 ${fmt172(totalMinutes)} 分钟（约 ${fmt172(totalMinutes / 60)} 小时）`;
          if (weeklySets !== undefined) {
            const totalSets = finite(weeklySets * weeks, "weekly sets and weeks");
            extra.totalSets = totalSets;
            spanText += `、共 ${fmt172(totalSets)} 盘`;
          }
        }
        Object.assign(details, { sessionsPerWeek, minutesPerSession, weeklyMinutes,
          avgMinutesPerDay: weeklyMinutes / 7, ...extra });
        lines.push(`按你给的每周打 ${sessionsPerWeek} 次、每次 ${fmt172(minutesPerSession)} 分钟：每周共约 ${fmt172(weeklyMinutes)} 分钟（约 ${fmt172(weeklyMinutes / 60)} 小时，分钟换小时是同单位直算；平均每天约 ${fmt172(weeklyMinutes / 7)} 分钟，一周七天直算）${setsText}${spanText}`);
        lines.push("（每周打几次、每次几分钟几盘、共几周都由你给，不内置任何每周次数或打球量；打得够不够、合不合适安不安全不判断）");
        break;
      }
      case "sets": {
        need(["sets", "minutesPerSet"], "打几盘+每盘几分钟");
        const sets = intOf("sets", "打几盘", 1, 1e9);
        const minutesPerSet = posOf("minutesPerSet", "每盘几分钟", 1e9);
        if ((field("rests") === undefined) !== (field("restMinutesPerRest") === undefined))
          bad(`rests + restMinutesPerRest （休息几次+每次休息几分钟） go together — how often and how long you rest is yours to give and no rest pattern is built in or guessed; nothing was done`);
        const rests = field("rests") === undefined ? undefined
          : intOf("rests", "休息几次", 0, 1e9);
        const restMinutesPerRest = optPos("restMinutesPerRest", "每次休息几分钟", 1e9);
        const warmupMinutes = optPos("warmupMinutes", "热身几分钟", 1e9);
        const playMinutes = finite(sets * minutesPerSet, "sets and minutes");
        const extra: Record<string, unknown> = {};
        let restText = "（未给休息几次每次几分钟，休息未算并明说）";
        let restMinutes = 0;
        if (rests !== undefined && restMinutesPerRest !== undefined) {
          restMinutes = finite(rests * restMinutesPerRest, "rests and minutes");
          Object.assign(extra, { rests, restMinutesPerRest, restMinutes });
          restText = `；按你给的休息 ${rests} 次、每次 ${fmt172(restMinutesPerRest)} 分钟，休息共约 ${fmt172(restMinutes)} 分钟`;
        }
        let warmupText = "（未给热身几分钟，热身未算并明说）";
        if (warmupMinutes !== undefined) {
          extra.warmupMinutes = warmupMinutes;
          warmupText = `；加你给的热身 ${fmt172(warmupMinutes)} 分钟`;
        }
        const totalMinutes = finite(playMinutes + restMinutes + (warmupMinutes ?? 0), "play, rest and warmup minutes");
        Object.assign(details, { sets, minutesPerSet, playMinutes,
          ...extra, totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的打 ${sets} 盘、每盘 ${fmt172(minutesPerSet)} 分钟：打球共约 ${fmt172(playMinutes)} 分钟${restText}${warmupText}，合计共约 ${fmt172(totalMinutes)} 分钟（约 ${fmt172(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`);
        lines.push("（打几盘、每盘几分钟、休息几次每次几分钟、热身几分钟都由你给，不内置任何盘次量、休息习惯或计分规则；打得对不对、安不安全合不合规不判断）");
        break;
      }
      case "court": {
        need(["courts", "hoursPerCourt"], "订几片场+每片几小时");
        const courts = intOf("courts", "订几片场", 1, 1e9);
        const hoursPerCourt = posOf("hoursPerCourt", "每片几小时", 1e9);
        const pricePerHour = optRanged("pricePerHour", "每小时多少钱", 0, 1e12);
        const players = field("players") === undefined ? undefined
          : intOf("players", "几个人分", 1, 1e9);
        const totalCourtHours = finite(courts * hoursPerCourt, "courts and hours");
        const extra: Record<string, unknown> = {};
        let costText = "（未给每小时多少钱，场地共多少钱未算并明说）";
        if (pricePerHour !== undefined) {
          const cost = finite(totalCourtHours * pricePerHour, "court hours and price");
          Object.assign(extra, { pricePerHour, cost });
          costText = `；按你给的每小时 ${toolMoneyText(pricePerHour, cur)}，场地共 ${toolMoneyText(cost, cur)}`;
          if (players !== undefined) {
            extra.costPerPlayer = cost / players;
            costText += `，按你给的 ${players} 个人平均分每人约 ${toolMoneyText(cost / players, cur)}`;
          } else {
            costText += "（未给几个人分，每人多少未算并明说）";
          }
        } else if (players !== undefined) {
          costText += "（给了几个人分但未给每小时多少钱，每人多少未算并明说）";
        }
        Object.assign(details, { courts, hoursPerCourt, totalCourtHours,
          totalCourtMinutes: totalCourtHours * 60,
          ...(players !== undefined ? { players } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的订 ${courts} 片场、每片 ${fmt172(hoursPerCourt)} 小时：共约 ${fmt172(totalCourtHours)} 片·小时（约 ${fmt172(totalCourtHours * 60)} 片·分钟，小时换分钟是同单位直算）${costText}`);
        lines.push("（订几片场、每片几小时、每小时多少钱、几个人分都由你给，不内置任何场地价表或分摊习俗；贵不贵、合不合适不判断）");
        break;
      }
      case "balls": {
        need(["ballsPerSession", "sessions"], "每次用几个球+共打几次");
        const ballsPerSession = posOf("ballsPerSession", "每次用几个球", 1e12);
        const sessions = intOf("sessions", "共打几次", 1, 1e9);
        const ballsPerCan = field("ballsPerCan") === undefined ? undefined
          : intOf("ballsPerCan", "一罐几个球", 1, 1e9);
        if (field("pricePerCan") !== undefined && ballsPerCan === undefined)
          bad(`pricePerCan （一罐多少钱） needs ballsPerCan （一罐几个球） together — how many one can holds is yours to give and no can size is built in or guessed; nothing was done`);
        const pricePerCan = optRanged("pricePerCan", "一罐多少钱", 0, 1e12);
        const alreadyHaveBalls = optRanged("alreadyHaveBalls", "已有几个球", 0, 1e12);
        const totalBalls = finite(ballsPerSession * sessions, "balls and sessions");
        const stillNeedBalls = Math.max(totalBalls - (alreadyHaveBalls ?? 0), 0);
        const extra: Record<string, unknown> = { totalBalls, stillNeedBalls };
        let canText = "（未给一罐几个球，要几罐未算并明说）";
        if (ballsPerCan !== undefined) {
          const cansExact = stillNeedBalls / ballsPerCan;
          const cansNeeded = Math.ceil(cansExact);
          const coveredBalls = finite(cansNeeded * ballsPerCan, "cans and balls");
          const leftoverBalls = finite(coveredBalls - stillNeedBalls, "covered and needed balls");
          Object.assign(extra, { ballsPerCan, cansExact, cansNeeded,
            coveredBalls, leftoverBalls });
          canText = `；按你给的一罐 ${ballsPerCan} 个，还差的约合 ${fmt172(cansExact)} 罐、要买 ${cansNeeded} 罐（向上取整），买齐约有 ${fmt172(coveredBalls)} 个、约剩 ${fmt172(leftoverBalls)} 个`;
          if (pricePerCan !== undefined) {
            const cost = finite(cansNeeded * pricePerCan, "cans and price");
            Object.assign(extra, { pricePerCan, cost, costPerSession: cost / sessions });
            canText += `；按你给的一罐 ${toolMoneyText(pricePerCan, cur)} 共 ${toolMoneyText(cost, cur)}（摊到每次约 ${toolMoneyText(cost / sessions, cur)}）`;
          } else {
            canText += "（未给一罐多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { ballsPerSession, sessions,
          ...(alreadyHaveBalls !== undefined ? { alreadyHaveBalls } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每次用 ${fmt172(ballsPerSession)} 个球、共打 ${sessions} 次：共约用 ${fmt172(totalBalls)} 个${alreadyHaveBalls !== undefined ? `，按你给的已有 ${fmt172(alreadyHaveBalls)} 个还差约 ${fmt172(stillNeedBalls)} 个` : "（未给已有几个球，按全部要新备算并明说）"}${canText}`);
        lines.push("（每次用几个球、共打几次、一罐几个一罐多少钱、已有几个都由你给，不内置任何用球量、罐规格或价表；用得对不对、合不合适不判断）");
        break;
      }
      case "stringing": {
        need(["totalSessions", "sessionsPerStringing"], "一共打几次+拉一次线能打几次");
        const totalSessions = intOf("totalSessions", "一共打几次", 1, 1e9);
        const sessionsPerStringing = posOf("sessionsPerStringing", "拉一次线能打几次", 1e12);
        const pricePerStringing = optRanged("pricePerStringing", "拉一次线多少钱", 0, 1e12);
        const alreadyStringings = field("alreadyStringings") === undefined ? undefined
          : intOf("alreadyStringings", "已经拉了几次", 0, 1e9);
        const stringingsExact = totalSessions / sessionsPerStringing;
        const stringingsNeeded = Math.ceil(stringingsExact);
        const coveredSessions = finite(stringingsNeeded * sessionsPerStringing, "stringings and sessions");
        const leftoverSessions = finite(coveredSessions - totalSessions, "covered and total sessions");
        const stringingsToDo = Math.max(stringingsNeeded - (alreadyStringings ?? 0), 0);
        const extra: Record<string, unknown> = { stringingsExact, stringingsNeeded,
          coveredSessions, leftoverSessions, stringingsToDo };
        let costText = "（未给拉一次线多少钱，共多少钱未算并明说）";
        if (pricePerStringing !== undefined) {
          const cost = finite(stringingsToDo * pricePerStringing, "stringings and price");
          Object.assign(extra, { pricePerStringing, cost, costPerSession: cost / totalSessions });
          costText = `；按你给的拉一次 ${toolMoneyText(pricePerStringing, cur)}，还要拉的 ${stringingsToDo} 次共 ${toolMoneyText(cost, cur)}（摊到每次打球约 ${toolMoneyText(cost / totalSessions, cur)}）`;
        }
        Object.assign(details, { totalSessions, sessionsPerStringing,
          ...(alreadyStringings !== undefined ? { alreadyStringings } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一共打 ${totalSessions} 次、拉一次线能打 ${fmt172(sessionsPerStringing)} 次：约合 ${fmt172(stringingsExact)} 次拉线，要拉 ${stringingsNeeded} 次（向上取整），拉齐约能打 ${fmt172(coveredSessions)} 次、约剩 ${fmt172(leftoverSessions)} 次的量${alreadyStringings !== undefined ? `；按你给的已经拉了 ${alreadyStringings} 次，还要拉 ${stringingsToDo} 次` : `；未给已经拉了几次、按全部要新拉 ${stringingsToDo} 次算并明说`}${costText}`);
        lines.push("（一共打几次、拉一次线能打几次、拉一次多少钱、已经拉了几次都由你给，不内置任何拉线寿命或价表；线耐不耐用、合不合适不判断）");
        break;
      }
      case "budget": {
        need(["sessions"], "共打几次");
        const sessions = intOf("sessions", "共打几次", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "courtPerSession", zh: "场地", totalKey: "courtTotal" },
          { name: "coachPerSession", zh: "教练", totalKey: "coachTotal" },
          { name: "transportPerSession", zh: "交通", totalKey: "transportTotal" },
          { name: "ballPerSession", zh: "用球", totalKey: "ballTotal" },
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
          bad(`op=budget （网球支出） needs at least one of courtPerSession/coachPerSession/transportPerSession/ballPerSession/gearPerSession/otherPerSession/fixedTotal （每次场地/每次教练/每次交通/每次用球/每次装备/每次其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const perSessionAvg = total / sessions;
        Object.assign(details, { sessions, ...extra, total, perSessionAvg,
          ...(people !== undefined ? { people,
            perPerson: total / people,
            perPersonPerSession: total / people / sessions } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`打 ${sessions} 次：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每次约 ${toolMoneyText(perSessionAvg, cur)}${people !== undefined ? `，按你给的 ${people} 个人平均分每人共约 ${toolMoneyText(total / people, cur)}、每人每次约 ${toolMoneyText(total / people / sessions, cur)}` : "（未给几个人，每人多少未算并明说）"}`);
        lines.push("（共打几次、每次各笔多少钱、一次花多少、几个人都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每周打几次、每次几分钟几盘、共几周、打几盘、每盘几分钟、休息几次每次几分钟、热身几分钟、订几片场、每片几小时每小时多少钱、几个人分、每次用几个球、共打几次、一罐几个一罐多少钱、已有几个球、一共打几次、拉一次线能打几次拉一次多少钱、已经拉了几次、每次各笔多少钱一律由你给，不内置任何每周次数或打球量、盘次量、休息习惯、计分规则、场地价表或分摊习俗、用球量、罐规格、拉线寿命、价表或任何网球规定限额；"
      + "单位都写在字段名里不偷换（分钟是分钟、小时是小时、次是次、盘是盘、片是片、个是个、罐是罐），分钟换小时、小时换分钟是同单位直算；只算数，不判断打得对不对或安不安全合不合规；羽毛球是 badminton_calc、游泳是 swimming_calc、跑步是 running_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "tennis_calc",
    description: "Deterministic tennis quantities — never work out multiply-add-divide arithmetic in your head （网球计算 每周量 每周打几次每次几分钟共几周 盘次量 打几盘每盘几分钟共多久 场地分摊 订几片场每片几小时每小时多少钱几个人分 网球用量 每次用几个球共打几次要几罐 拉线次数 一共打几次拉一次线能打几次要拉几次 网球支出 每次打球多少钱共多少）. No weekly frequency or amount, set length, rest pattern, scoring rule, court price, customary split, ball use, can size, stringing life, price, customary spend or any tennis rule/limit built in: every session/minute/set/court/hour/ball/can/person/price figure is the user's, and a missing figure refuses instead of guessing (sessions per week without minutes per session, sets without minutes per set, rests without minutes per rest or the reverse, courts without hours per court, balls per session without sessions, can price without balls per can, total sessions without sessions per stringing all refuse). Arithmetic on the user's figures only — whether an amount is right, or whether playing is safe, allowed or proper is not judged. Units are named in the field (minutesPerSession minutes, hoursPerCourt hours, ballsPerCan balls); minutes to hours and hours to minutes are same-unit arithmetic. op=weekly sessionsPerWeek+minutesPerSession (user-given, required) (+setsPerSession, +weeks) -> weekly minutes and hours, average minutes per day, weekly sets and total sessions/minutes/sets over the weeks. op=sets sets+minutesPerSet (user-given, required) (+rests+restMinutesPerRest together, +warmupMinutes) -> play minutes, rest minutes and total minutes and hours. op=court courts+hoursPerCourt (user-given, required) (+pricePerHour, +players) -> court-hours and court-minutes, court cost and cost per player. op=balls ballsPerSession+sessions (user-given, required) (+ballsPerCan, +pricePerCan with ballsPerCan, +alreadyHaveBalls) -> total balls, still needed, cans exact/needed rounded up, covered and leftover balls and cost. op=stringing totalSessions+sessionsPerStringing (user-given, required) (+pricePerStringing, +alreadyStringings) -> stringings exact/needed rounded up, covered and leftover sessions, stringings still to do and cost. op=budget sessions plus at least one of courtPerSession/coachPerSession/transportPerSession/ballPerSession/gearPerSession/otherPerSession/fixedTotal (+people) -> part subtotals, total, per session and per person. Missing op inferred only from an unambiguous field set. Badminton badminton_calc, swimming swimming_calc, running running_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC172).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weekly 每周量， sets 盘次量， court 场地分摊， balls 网球用量， stringing 拉线次数， budget 网球支出 (inferred from an unambiguous field set only)",
            sessionsPerWeek: "sessions per week （每周打几次， user-given) for op=weekly; never built in",
            minutesPerSession: "minutes per session （每次打几分钟， user-given) for op=weekly",
            setsPerSession: "sets per session （每次打几盘， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            sets: "number of sets （打几盘， user-given) for op=sets",
            minutesPerSet: "minutes per set （每盘几分钟， user-given) for op=sets; never built in",
            rests: "number of rests （休息几次， user-given) for op=sets; needs restMinutesPerRest",
            restMinutesPerRest: "minutes per rest （每次休息几分钟， user-given) for op=sets; needs rests",
            warmupMinutes: "warmup minutes （热身几分钟， user-given) for op=sets",
            courts: "number of courts （订几片场， user-given) for op=court",
            hoursPerCourt: "hours per court （每片几小时， user-given) for op=court; never built in",
            pricePerHour: "price per court hour （每小时多少钱， user-given) for op=court; never built in",
            players: "number of players sharing （几个人分， user-given) for op=court",
            ballsPerSession: "balls used per session （每次用几个球， user-given) for op=balls; never built in",
            sessions: "number of sessions （共打几次） for op=balls/budget",
            ballsPerCan: "balls per can （一罐几个球， user-given) for op=balls; never built in",
            pricePerCan: "price per can （一罐多少钱， user-given) for op=balls; needs ballsPerCan",
            alreadyHaveBalls: "balls already owned （已有几个球， user-given) for op=balls",
            totalSessions: "total sessions （一共打几次， user-given) for op=stringing",
            sessionsPerStringing: "sessions one stringing lasts （拉一次线能打几次， user-given) for op=stringing; never built in",
            pricePerStringing: "price per stringing （拉一次线多少钱， user-given) for op=stringing",
            alreadyStringings: "stringings already done （已经拉了几次， user-given) for op=stringing",
            courtPerSession: "court spend per session （每次场地多少钱， user-given) for op=budget; never built in",
            coachPerSession: "coach spend per session （每次教练多少钱， user-given) for op=budget; never built in",
            transportPerSession: "transport spend per session （每次交通多少钱， user-given) for op=budget; never built in",
            ballPerSession: "ball spend per session （每次用球多少钱， user-given) for op=budget; never built in",
            gearPerSession: "gear spend per session （每次装备多少钱， user-given) for op=budget; never built in",
            otherPerSession: "other spend per session （每次其他多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            people: "number of people （几个人） for op=budget",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, tennisCalc);
}
