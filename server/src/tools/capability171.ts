// loop171 capability batch: badminton_calc — deterministic
// badminton quantities （羽毛球计算 每周量 每周几次每次几分钟
// 共几周 场次量 几场每场几分钟共多久 场地分摊 几片场每片几
// 小时每小时多少钱几个人分 羽毛球用量 每次用几个球共几次要
// 几筒 拉线次数 共打几次拉一次线能打几次要拉几次 羽毛球支
// 出 每次打球多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 201-tool catalog covers cycling/hiking/
// swimming/running/fishing/camping quantities, but nothing does
// badminton quantities: grep badminton_calc/羽毛球 in every
// loop170/stage file hits nothing (swimming_calc swimming
// quantities, running_calc running quantities).
// "每周打 3 次、每次 90 分钟、每次 6 场、共 12 周，每周几分钟
// 共多少" / "打 8 场、每场 15 分钟、休息 7 次每次 3 分钟、
// 热身 10 分钟，共多久" / "订 2 片场、每片 2 小时、每小时
// 60 块、6 个人，共多少钱每人多少" / "每次用 3 个球、共
// 30 次、一筒 12 个、一筒 80 块、已有 10 个，要几筒多少钱"
// / "共打 100 次、拉一次线能打 25 次、拉一次 80 块、已拉
// 1 次，要拉几次多少钱" / "打 20 次、每次场地 40 教练 50
// 交通 10 用球 15 其他 5、一次花 400、2 个人，共多少钱每人
// 多少" fall back to the model doing multiply-add-divide
// arithmetic in its head, where one slip is a tube or a
// stringing short.
// Rules (stated in results): NO weekly frequency or amount,
// game length or rest pattern, court price or customary split,
// shuttle use or tube size, stringing life, price, customary
// spend or any badminton rule/limit is built in — every
// session/minute/game/court/hour/shuttle/tube/person/price
// figure is the user's (their own plan, their own count, their
// own measured figures), never a training recommendation or a
// market/customary default looked up or assumed; a missing
// figure refuses instead of guessing one (sessions per week
// without minutes per session, games without minutes per game,
// rests without minutes per rest or the reverse, courts without
// hours per court, shuttles per session without sessions, tube
// price without shuttles per tube, total sessions without
// sessions per stringing all refuse).
// This tool does arithmetic on the user's figures only: it does
// not judge whether an amount is right, whether playing is
// safe, allowed or proper, and says so. No scoring rules are
// built in or recomputed here.
// Units are named in the field and never converted silently
// (minutesPerSession minutes, hoursPerCourt hours,
// shuttlesPerTube shuttles); minutes to hours and hours to
// minutes are same-unit arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only
// in safe shape.
// Arithmetic only — no badminton advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt171(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef171 { zh: string; fields: string[] }
const OPS171: Record<string, OpDef171> = {
  weekly: { zh: "每周量", fields: ["sessionsPerWeek", "minutesPerSession", "gamesPerSession", "weeks"] },
  games: { zh: "场次量", fields: ["games", "minutesPerGame", "rests", "restMinutesPerRest", "warmupMinutes"] },
  court: { zh: "场地分摊", fields: ["courts", "hoursPerCourt", "pricePerHour", "players", "currency"] },
  shuttles: { zh: "羽毛球用量", fields: ["shuttlesPerSession", "sessions", "shuttlesPerTube", "pricePerTube", "alreadyHaveShuttles", "currency"] },
  stringing: { zh: "拉线次数", fields: ["totalSessions", "sessionsPerStringing", "pricePerStringing", "alreadyStringings", "currency"] },
  budget: { zh: "羽毛球支出", fields: ["sessions", "courtPerSession", "coachPerSession", "transportPerSession", "shuttlePerSession", "gearPerSession", "otherPerSession", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS171: Record<string, string> = {
  weekly: "weekly", "每周量": "weekly", "每周打几次每次几分钟": "weekly", "每周打球几分钟": "weekly",
  games: "games", "场次量": "games", "几场每场几分钟": "games", "打几场共多久": "games",
  court: "court", "场地分摊": "court", "几片场每小时多少钱": "court", "场地费每人多少": "court",
  shuttles: "shuttles", "羽毛球用量": "shuttles", "每次用几个球要几筒": "shuttles", "羽毛球要几筒": "shuttles",
  stringing: "stringing", "拉线次数": "stringing", "拉一次线能打几次要拉几次": "stringing", "要拉几次线": "stringing",
  budget: "budget", "羽毛球支出": "budget", "每次打球多少钱": "budget", "打球共花多少": "budget",
};

const SPEC171: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  sessionsPerWeek: ["sessionsPerWeek", "每周打几次", "一周打几次"],
  minutesPerSession: ["minutesPerSession", "每次打几分钟", "一回几分钟"],
  gamesPerSession: ["gamesPerSession", "每次打几场", "一回几场"],
  weeks: ["weeks", "共几周", "周数"],
  games: ["games", "打几场", "场数"],
  minutesPerGame: ["minutesPerGame", "每场几分钟", "一场分钟数"],
  rests: ["rests", "休息几次", "休息次数"],
  restMinutesPerRest: ["restMinutesPerRest", "每次休息几分钟", "一歇几分钟"],
  warmupMinutes: ["warmupMinutes", "热身几分钟", "热身分钟数"],
  courts: ["courts", "订几片场", "场地片数"],
  hoursPerCourt: ["hoursPerCourt", "每片几小时", "一片小时数"],
  pricePerHour: ["pricePerHour", "每小时多少钱", "每小时价格"],
  players: ["players", "几个人分", "分摊人数"],
  shuttlesPerSession: ["shuttlesPerSession", "每次用几个球", "一回用几个球"],
  sessions: ["sessions", "共打几次", "打球次数"],
  shuttlesPerTube: ["shuttlesPerTube", "一筒几个球", "每筒个数"],
  pricePerTube: ["pricePerTube", "一筒多少钱", "每筒价格"],
  alreadyHaveShuttles: ["alreadyHaveShuttles", "已有几个球", "家里还有几个球"],
  totalSessions: ["totalSessions", "一共打几次", "总打球次数"],
  sessionsPerStringing: ["sessionsPerStringing", "拉一次线能打几次", "一次拉线可用次数"],
  pricePerStringing: ["pricePerStringing", "拉一次线多少钱", "每次拉线价格"],
  alreadyStringings: ["alreadyStringings", "已经拉了几次", "已拉线次数"],
  courtPerSession: ["courtPerSession", "每次场地多少钱", "场地每次支出"],
  coachPerSession: ["coachPerSession", "每次教练多少钱", "教练每次支出"],
  transportPerSession: ["transportPerSession", "每次交通多少钱", "交通每次支出"],
  shuttlePerSession: ["shuttlePerSession", "每次用球多少钱", "用球每次支出"],
  gearPerSession: ["gearPerSession", "每次装备多少钱", "装备每次支出"],
  otherPerSession: ["otherPerSession", "每次其他多少钱", "其他每次支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  people: ["people", "几个人", "人数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability171Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const badmintonCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC171, "badminton_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC171, name, "badminton_calc", "json");
    const present = Object.keys(SPEC171).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS171[key] ?? OP_ALIAS171[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS171).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (swimming quantities are swimming_calc, running quantities are running_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("sessionsPerWeek", "minutesPerSession", "gamesPerSession", "weeks") && subset(OPS171.weekly!.fields)) op = "weekly";
      else if (has("games", "minutesPerGame", "rests", "restMinutesPerRest", "warmupMinutes") && subset(OPS171.games!.fields)) op = "games";
      else if (has("courts", "hoursPerCourt", "pricePerHour") && subset(OPS171.court!.fields)) op = "court";
      else if (has("shuttlesPerSession", "shuttlesPerTube", "pricePerTube", "alreadyHaveShuttles") && subset(OPS171.shuttles!.fields)) op = "shuttles";
      else if (has("sessionsPerStringing", "pricePerStringing", "alreadyStringings") && subset(OPS171.stringing!.fields)) op = "stringing";
      else if (has("courtPerSession", "coachPerSession", "transportPerSession", "shuttlePerSession", "gearPerSession", "otherPerSession", "fixedTotal") && subset(OPS171.budget!.fields)) op = "budget";
      if (!op)
        bad(`badminton_calc needs op （类型，如 每周量/场次量/场地分摊/羽毛球用量/拉线次数/羽毛球支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS171[op!]!.zh}）`;
    }
    const def = OPS171[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt171(n)}; nothing was done`);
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
          : intOf("gamesPerSession", "每次打几场", 1, 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyMinutes = finite(sessionsPerWeek * minutesPerSession, "sessions and minutes");
        const extra: Record<string, unknown> = {};
        let gamesText = "（未给每次打几场，每周几场未算并明说）";
        let weeklyGames: number | undefined;
        if (gamesPerSession !== undefined) {
          weeklyGames = finite(sessionsPerWeek * gamesPerSession, "sessions and games");
          Object.assign(extra, { gamesPerSession, weeklyGames });
          gamesText = `；按你给的每次 ${gamesPerSession} 场，每周共 ${fmt171(weeklyGames)} 场`;
        }
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalSessions = finite(sessionsPerWeek * weeks, "sessions and weeks");
          const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
          Object.assign(extra, { weeks, totalSessions, totalMinutes });
          spanText = `；按你给的共 ${weeks} 周共打 ${fmt171(totalSessions)} 次、共约 ${fmt171(totalMinutes)} 分钟（约 ${fmt171(totalMinutes / 60)} 小时）`;
          if (weeklyGames !== undefined) {
            const totalGames = finite(weeklyGames * weeks, "weekly games and weeks");
            extra.totalGames = totalGames;
            spanText += `、共 ${fmt171(totalGames)} 场`;
          }
        }
        Object.assign(details, { sessionsPerWeek, minutesPerSession, weeklyMinutes,
          avgMinutesPerDay: weeklyMinutes / 7, ...extra });
        lines.push(`按你给的每周打 ${sessionsPerWeek} 次、每次 ${fmt171(minutesPerSession)} 分钟：每周共约 ${fmt171(weeklyMinutes)} 分钟（约 ${fmt171(weeklyMinutes / 60)} 小时，分钟换小时是同单位直算；平均每天约 ${fmt171(weeklyMinutes / 7)} 分钟，一周七天直算）${gamesText}${spanText}`);
        lines.push("（每周打几次、每次几分钟几场、共几周都由你给，不内置任何每周次数或打球量；打得够不够、合不合适安不安全不判断）");
        break;
      }
      case "games": {
        need(["games", "minutesPerGame"], "打几场+每场几分钟");
        const games = intOf("games", "打几场", 1, 1e9);
        const minutesPerGame = posOf("minutesPerGame", "每场几分钟", 1e9);
        if ((field("rests") === undefined) !== (field("restMinutesPerRest") === undefined))
          bad(`rests + restMinutesPerRest （休息几次+每次休息几分钟） go together — how often and how long you rest is yours to give and no rest pattern is built in or guessed; nothing was done`);
        const rests = field("rests") === undefined ? undefined
          : intOf("rests", "休息几次", 0, 1e9);
        const restMinutesPerRest = optPos("restMinutesPerRest", "每次休息几分钟", 1e9);
        const warmupMinutes = optPos("warmupMinutes", "热身几分钟", 1e9);
        const playMinutes = finite(games * minutesPerGame, "games and minutes");
        const extra: Record<string, unknown> = {};
        let restText = "（未给休息几次每次几分钟，休息未算并明说）";
        let restMinutes = 0;
        if (rests !== undefined && restMinutesPerRest !== undefined) {
          restMinutes = finite(rests * restMinutesPerRest, "rests and minutes");
          Object.assign(extra, { rests, restMinutesPerRest, restMinutes });
          restText = `；按你给的休息 ${rests} 次、每次 ${fmt171(restMinutesPerRest)} 分钟，休息共约 ${fmt171(restMinutes)} 分钟`;
        }
        let warmupText = "（未给热身几分钟，热身未算并明说）";
        if (warmupMinutes !== undefined) {
          extra.warmupMinutes = warmupMinutes;
          warmupText = `；加你给的热身 ${fmt171(warmupMinutes)} 分钟`;
        }
        const totalMinutes = finite(playMinutes + restMinutes + (warmupMinutes ?? 0), "play, rest and warmup minutes");
        Object.assign(details, { games, minutesPerGame, playMinutes,
          ...extra, totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的打 ${games} 场、每场 ${fmt171(minutesPerGame)} 分钟：打球共约 ${fmt171(playMinutes)} 分钟${restText}${warmupText}，合计共约 ${fmt171(totalMinutes)} 分钟（约 ${fmt171(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`);
        lines.push("（打几场、每场几分钟、休息几次每次几分钟、热身几分钟都由你给，不内置任何场次量、休息习惯或计分规则；打得对不对、安不安全合不合规不判断）");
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
        lines.push(`按你给的订 ${courts} 片场、每片 ${fmt171(hoursPerCourt)} 小时：共约 ${fmt171(totalCourtHours)} 片·小时（约 ${fmt171(totalCourtHours * 60)} 片·分钟，小时换分钟是同单位直算）${costText}`);
        lines.push("（订几片场、每片几小时、每小时多少钱、几个人分都由你给，不内置任何场地价表或分摊习俗；贵不贵、合不合适不判断）");
        break;
      }
      case "shuttles": {
        need(["shuttlesPerSession", "sessions"], "每次用几个球+共打几次");
        const shuttlesPerSession = posOf("shuttlesPerSession", "每次用几个球", 1e12);
        const sessions = intOf("sessions", "共打几次", 1, 1e9);
        const shuttlesPerTube = field("shuttlesPerTube") === undefined ? undefined
          : intOf("shuttlesPerTube", "一筒几个球", 1, 1e9);
        if (field("pricePerTube") !== undefined && shuttlesPerTube === undefined)
          bad(`pricePerTube （一筒多少钱） needs shuttlesPerTube （一筒几个球） together — how many one tube holds is yours to give and no tube size is built in or guessed; nothing was done`);
        const pricePerTube = optRanged("pricePerTube", "一筒多少钱", 0, 1e12);
        const alreadyHaveShuttles = optRanged("alreadyHaveShuttles", "已有几个球", 0, 1e12);
        const totalShuttles = finite(shuttlesPerSession * sessions, "shuttles and sessions");
        const stillNeedShuttles = Math.max(totalShuttles - (alreadyHaveShuttles ?? 0), 0);
        const extra: Record<string, unknown> = { totalShuttles, stillNeedShuttles };
        let tubeText = "（未给一筒几个球，要几筒未算并明说）";
        if (shuttlesPerTube !== undefined) {
          const tubesExact = stillNeedShuttles / shuttlesPerTube;
          const tubesNeeded = Math.ceil(tubesExact);
          const coveredShuttles = finite(tubesNeeded * shuttlesPerTube, "tubes and shuttles");
          const leftoverShuttles = finite(coveredShuttles - stillNeedShuttles, "covered and needed shuttles");
          Object.assign(extra, { shuttlesPerTube, tubesExact, tubesNeeded,
            coveredShuttles, leftoverShuttles });
          tubeText = `；按你给的一筒 ${shuttlesPerTube} 个，还差的约合 ${fmt171(tubesExact)} 筒、要买 ${tubesNeeded} 筒（向上取整），买齐约有 ${fmt171(coveredShuttles)} 个、约剩 ${fmt171(leftoverShuttles)} 个`;
          if (pricePerTube !== undefined) {
            const cost = finite(tubesNeeded * pricePerTube, "tubes and price");
            Object.assign(extra, { pricePerTube, cost, costPerSession: cost / sessions });
            tubeText += `；按你给的一筒 ${toolMoneyText(pricePerTube, cur)} 共 ${toolMoneyText(cost, cur)}（摊到每次约 ${toolMoneyText(cost / sessions, cur)}）`;
          } else {
            tubeText += "（未给一筒多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { shuttlesPerSession, sessions,
          ...(alreadyHaveShuttles !== undefined ? { alreadyHaveShuttles } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每次用 ${fmt171(shuttlesPerSession)} 个球、共打 ${sessions} 次：共约用 ${fmt171(totalShuttles)} 个${alreadyHaveShuttles !== undefined ? `，按你给的已有 ${fmt171(alreadyHaveShuttles)} 个还差约 ${fmt171(stillNeedShuttles)} 个` : "（未给已有几个球，按全部要新备算并明说）"}${tubeText}`);
        lines.push("（每次用几个球、共打几次、一筒几个一筒多少钱、已有几个都由你给，不内置任何用球量、筒规格或价表；用得对不对、合不合适不判断）");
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
        lines.push(`按你给的一共打 ${totalSessions} 次、拉一次线能打 ${fmt171(sessionsPerStringing)} 次：约合 ${fmt171(stringingsExact)} 次拉线，要拉 ${stringingsNeeded} 次（向上取整），拉齐约能打 ${fmt171(coveredSessions)} 次、约剩 ${fmt171(leftoverSessions)} 次的量${alreadyStringings !== undefined ? `；按你给的已经拉了 ${alreadyStringings} 次，还要拉 ${stringingsToDo} 次` : `；未给已经拉了几次、按全部要新拉 ${stringingsToDo} 次算并明说`}${costText}`);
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
          { name: "shuttlePerSession", zh: "用球", totalKey: "shuttleTotal" },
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
          bad(`op=budget （羽毛球支出） needs at least one of courtPerSession/coachPerSession/transportPerSession/shuttlePerSession/gearPerSession/otherPerSession/fixedTotal （每次场地/每次教练/每次交通/每次用球/每次装备/每次其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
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
    const footer = "（每周打几次、每次几分钟几场、共几周、打几场、每场几分钟、休息几次每次几分钟、热身几分钟、订几片场、每片几小时每小时多少钱、几个人分、每次用几个球、共打几次、一筒几个一筒多少钱、已有几个球、一共打几次、拉一次线能打几次拉一次多少钱、已经拉了几次、每次各笔多少钱一律由你给，不内置任何每周次数或打球量、场次量、休息习惯、计分规则、场地价表或分摊习俗、用球量、筒规格、拉线寿命、价表或任何羽毛球规定限额；"
      + "单位都写在字段名里不偷换（分钟是分钟、小时是小时、次是次、场是场、片是片、个是个、筒是筒），分钟换小时、小时换分钟是同单位直算；只算数，不判断打得对不对或安不安全合不合规；游泳是 swimming_calc、跑步是 running_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "badminton_calc",
    description: "Deterministic badminton quantities — never work out multiply-add-divide arithmetic in your head （羽毛球计算 每周量 每周打几次每次几分钟共几周 场次量 打几场每场几分钟共多久 场地分摊 订几片场每片几小时每小时多少钱几个人分 羽毛球用量 每次用几个球共打几次要几筒 拉线次数 一共打几次拉一次线能打几次要拉几次 羽毛球支出 每次打球多少钱共多少）. No weekly frequency or amount, game length, rest pattern, scoring rule, court price, customary split, shuttle use, tube size, stringing life, price, customary spend or any badminton rule/limit built in: every session/minute/game/court/hour/shuttle/tube/person/price figure is the user's, and a missing figure refuses instead of guessing (sessions per week without minutes per session, games without minutes per game, rests without minutes per rest or the reverse, courts without hours per court, shuttles per session without sessions, tube price without shuttles per tube, total sessions without sessions per stringing all refuse). Arithmetic on the user's figures only — whether an amount is right, or whether playing is safe, allowed or proper is not judged. Units are named in the field (minutesPerSession minutes, hoursPerCourt hours, shuttlesPerTube shuttles); minutes to hours and hours to minutes are same-unit arithmetic. op=weekly sessionsPerWeek+minutesPerSession (user-given, required) (+gamesPerSession, +weeks) -> weekly minutes and hours, average minutes per day, weekly games and total sessions/minutes/games over the weeks. op=games games+minutesPerGame (user-given, required) (+rests+restMinutesPerRest together, +warmupMinutes) -> play minutes, rest minutes and total minutes and hours. op=court courts+hoursPerCourt (user-given, required) (+pricePerHour, +players) -> court-hours and court-minutes, court cost and cost per player. op=shuttles shuttlesPerSession+sessions (user-given, required) (+shuttlesPerTube, +pricePerTube with shuttlesPerTube, +alreadyHaveShuttles) -> total shuttles, still needed, tubes exact/needed rounded up, covered and leftover shuttles and cost. op=stringing totalSessions+sessionsPerStringing (user-given, required) (+pricePerStringing, +alreadyStringings) -> stringings exact/needed rounded up, covered and leftover sessions, stringings still to do and cost. op=budget sessions plus at least one of courtPerSession/coachPerSession/transportPerSession/shuttlePerSession/gearPerSession/otherPerSession/fixedTotal (+people) -> part subtotals, total, per session and per person. Missing op inferred only from an unambiguous field set. Swimming swimming_calc, running running_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC171).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weekly 每周量， games 场次量， court 场地分摊， shuttles 羽毛球用量， stringing 拉线次数， budget 羽毛球支出 (inferred from an unambiguous field set only)",
            sessionsPerWeek: "sessions per week （每周打几次， user-given) for op=weekly; never built in",
            minutesPerSession: "minutes per session （每次打几分钟， user-given) for op=weekly",
            gamesPerSession: "games per session （每次打几场， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            games: "number of games （打几场， user-given) for op=games",
            minutesPerGame: "minutes per game （每场几分钟， user-given) for op=games; never built in",
            rests: "number of rests （休息几次， user-given) for op=games; needs restMinutesPerRest",
            restMinutesPerRest: "minutes per rest （每次休息几分钟， user-given) for op=games; needs rests",
            warmupMinutes: "warmup minutes （热身几分钟， user-given) for op=games",
            courts: "number of courts （订几片场， user-given) for op=court",
            hoursPerCourt: "hours per court （每片几小时， user-given) for op=court; never built in",
            pricePerHour: "price per court hour （每小时多少钱， user-given) for op=court; never built in",
            players: "number of players sharing （几个人分， user-given) for op=court",
            shuttlesPerSession: "shuttles used per session （每次用几个球， user-given) for op=shuttles; never built in",
            sessions: "number of sessions （共打几次） for op=shuttles/budget",
            shuttlesPerTube: "shuttles per tube （一筒几个球， user-given) for op=shuttles; never built in",
            pricePerTube: "price per tube （一筒多少钱， user-given) for op=shuttles; needs shuttlesPerTube",
            alreadyHaveShuttles: "shuttles already owned （已有几个球， user-given) for op=shuttles",
            totalSessions: "total sessions （一共打几次， user-given) for op=stringing",
            sessionsPerStringing: "sessions one stringing lasts （拉一次线能打几次， user-given) for op=stringing; never built in",
            pricePerStringing: "price per stringing （拉一次线多少钱， user-given) for op=stringing",
            alreadyStringings: "stringings already done （已经拉了几次， user-given) for op=stringing",
            courtPerSession: "court spend per session （每次场地多少钱， user-given) for op=budget; never built in",
            coachPerSession: "coach spend per session （每次教练多少钱， user-given) for op=budget; never built in",
            transportPerSession: "transport spend per session （每次交通多少钱， user-given) for op=budget; never built in",
            shuttlePerSession: "shuttle spend per session （每次用球多少钱， user-given) for op=budget; never built in",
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
  }, badmintonCalc);
}
