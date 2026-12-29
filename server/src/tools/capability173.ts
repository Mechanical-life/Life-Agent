// loop173 capability batch: golf_calc — deterministic golf
// quantities （高尔夫计算 每周量 每周打几次每次几分钟共几周
// 单轮量 打几洞每洞几分钟共多久 果岭费分摊 打几轮每轮果岭
// 费多少钱球车多少钱几个人分 高尔夫用量 每轮用几个球共几
// 轮要几盒 保养次数 共打几轮保养一次能打几轮要保养几次
// 高尔夫支出 每轮打球多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 203-tool catalog covers cycling/hiking/
// swimming/running/fishing/camping/badminton/tennis quantities,
// but nothing does golf quantities: grep golf_calc/高尔夫 in
// every loop172/stage file hits nothing (tennis_calc tennis
// quantities, badminton_calc badminton quantities).
// "每周打 2 次、每次 240 分钟、每次 9 洞、共 10 周，每周几分钟
// 共多少" / "打 9 洞、每洞 15 分钟、中途歇 2 次每次 5 分钟、
// 热身 20 分钟，共多久" / "打 4 轮、每轮果岭费 400 块、每轮
// 球车 100 块、2 个人，共多少钱每人多少" / "每轮用 3 个球、
// 共 20 轮、一盒 12 个、一盒 240 块、已有 10 个，要几盒多少
// 钱" / "共打 60 轮、保养一次能打 20 轮、保养一次 150 块、
// 已保养 1 次，要保养几次多少钱" / "打 10 轮、每轮果岭费
// 400 球车 100 教练 200 交通 50 用球 30 其他 20、一次花
// 1000、2 个人，共多少钱每人多少" fall back to the model doing
// multiply-add-divide arithmetic in its head, where one slip is
// a box or a service short.
// Rules (stated in results): NO weekly frequency or amount,
// holes per round, par, handicap or scoring rule, break
// pattern, green fee or cart price, customary split, ball use
// or box size, service life, price, customary spend or any
// golf rule/limit is built in — every session/minute/hole/
// round/ball/box/person/price figure is the user's (their own
// plan, their own count, their own measured figures), never a
// training recommendation or a market/customary default looked
// up or assumed; a missing figure refuses instead of guessing
// one (sessions per week without minutes per session, holes
// without minutes per hole, breaks without minutes per break
// or the reverse, rounds without fee per round, balls per
// round without rounds, box price without balls per box, total
// rounds without rounds per service all refuse).
// This tool does arithmetic on the user's figures only: it does
// not judge whether an amount is right, whether playing is
// safe, allowed or proper, and says so. No scoring, par or
// handicap rules are built in or recomputed here.
// Units are named in the field and never converted silently
// (minutesPerSession minutes, minutesPerHole minutes,
// ballsPerBox balls); minutes to hours is same-unit
// arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only
// in safe shape.
// Arithmetic only — no golf advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt173(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef173 { zh: string; fields: string[] }
const OPS173: Record<string, OpDef173> = {
  weekly: { zh: "每周量", fields: ["sessionsPerWeek", "minutesPerSession", "holesPerSession", "weeks"] },
  round: { zh: "单轮量", fields: ["holes", "minutesPerHole", "breaks", "breakMinutesPerBreak", "warmupMinutes"] },
  greenfee: { zh: "果岭费分摊", fields: ["rounds", "feePerRound", "cartPerRound", "players", "currency"] },
  balls: { zh: "高尔夫用量", fields: ["ballsPerRound", "rounds", "ballsPerBox", "pricePerBox", "alreadyHaveBalls", "currency"] },
  service: { zh: "保养次数", fields: ["totalRounds", "roundsPerService", "pricePerService", "alreadyServices", "currency"] },
  budget: { zh: "高尔夫支出", fields: ["rounds", "greenfeePerRound", "cartPerRound", "coachPerRound", "transportPerRound", "ballPerRound", "gearPerRound", "otherPerRound", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS173: Record<string, string> = {
  weekly: "weekly", "每周量": "weekly", "每周打几次每次几分钟": "weekly", "每周打球几分钟": "weekly",
  round: "round", "单轮量": "round", "几洞每洞几分钟": "round", "打几洞共多久": "round",
  greenfee: "greenfee", "果岭费分摊": "greenfee", "几轮果岭费多少钱": "greenfee", "果岭费每人多少": "greenfee",
  balls: "balls", "高尔夫用量": "balls", "每轮用几个球要几盒": "balls", "高尔夫球要几盒": "balls",
  service: "service", "保养次数": "service", "保养一次能打几轮要保养几次": "service", "要保养几次": "service",
  budget: "budget", "高尔夫支出": "budget", "每轮打球多少钱": "budget", "打球共花多少": "budget",
};

const SPEC173: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  sessionsPerWeek: ["sessionsPerWeek", "每周打几次", "一周打几次"],
  minutesPerSession: ["minutesPerSession", "每次打几分钟", "一回几分钟"],
  holesPerSession: ["holesPerSession", "每次打几洞", "一回几洞"],
  weeks: ["weeks", "共几周", "周数"],
  holes: ["holes", "打几洞", "洞数"],
  minutesPerHole: ["minutesPerHole", "每洞几分钟", "一洞分钟数"],
  breaks: ["breaks", "中途歇几次", "中途歇次数"],
  breakMinutesPerBreak: ["breakMinutesPerBreak", "每次中途歇几分钟", "一歇几分钟"],
  warmupMinutes: ["warmupMinutes", "热身几分钟", "热身分钟数"],
  rounds: ["rounds", "共打几轮", "打球轮数"],
  feePerRound: ["feePerRound", "每轮果岭费多少钱", "果岭费每轮价格"],
  cartPerRound: ["cartPerRound", "每轮球车多少钱", "球车每轮支出"],
  players: ["players", "几个人分", "分摊人数"],
  ballsPerRound: ["ballsPerRound", "每轮用几个球", "一轮用几个球"],
  ballsPerBox: ["ballsPerBox", "一盒几个球", "每盒个数"],
  pricePerBox: ["pricePerBox", "一盒多少钱", "每盒价格"],
  alreadyHaveBalls: ["alreadyHaveBalls", "已有几个球", "家里还有几个球"],
  totalRounds: ["totalRounds", "一共打几轮", "总轮数"],
  roundsPerService: ["roundsPerService", "保养一次能打几轮", "一次保养可用轮数"],
  pricePerService: ["pricePerService", "保养一次多少钱", "每次保养价格"],
  alreadyServices: ["alreadyServices", "已经保养了几次", "已保养次数"],
  greenfeePerRound: ["greenfeePerRound", "每轮果岭费支出", "果岭费支出每轮"],
  coachPerRound: ["coachPerRound", "每轮教练多少钱", "教练每轮支出"],
  transportPerRound: ["transportPerRound", "每轮交通多少钱", "交通每轮支出"],
  ballPerRound: ["ballPerRound", "每轮用球多少钱", "用球每轮支出"],
  gearPerRound: ["gearPerRound", "每轮装备多少钱", "装备每轮支出"],
  otherPerRound: ["otherPerRound", "每轮其他多少钱", "其他每轮支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  people: ["people", "几个人", "人数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability173Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const golfCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC173, "golf_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC173, name, "golf_calc", "json");
    const present = Object.keys(SPEC173).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS173[key] ?? OP_ALIAS173[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS173).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (tennis quantities are tennis_calc, badminton quantities are badminton_calc, swimming quantities are swimming_calc, running quantities are running_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("sessionsPerWeek", "minutesPerSession", "holesPerSession", "weeks") && subset(OPS173.weekly!.fields)) op = "weekly";
      else if (has("holes", "minutesPerHole", "breaks", "breakMinutesPerBreak", "warmupMinutes") && subset(OPS173.round!.fields)) op = "round";
      else if (has("feePerRound") && subset(OPS173.greenfee!.fields)) op = "greenfee";
      else if (has("ballsPerRound", "ballsPerBox", "pricePerBox", "alreadyHaveBalls") && subset(OPS173.balls!.fields)) op = "balls";
      else if (has("roundsPerService", "pricePerService", "alreadyServices") && subset(OPS173.service!.fields)) op = "service";
      else if (has("greenfeePerRound", "cartPerRound", "coachPerRound", "transportPerRound", "ballPerRound", "gearPerRound", "otherPerRound", "fixedTotal") && subset(OPS173.budget!.fields)) op = "budget";
      if (!op)
        bad(`golf_calc needs op （类型，如 每周量/单轮量/果岭费分摊/高尔夫用量/保养次数/高尔夫支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS173[op!]!.zh}）`;
    }
    const def = OPS173[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt173(n)}; nothing was done`);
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
        const holesPerSession = field("holesPerSession") === undefined ? undefined
          : intOf("holesPerSession", "每次打几洞", 1, 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyMinutes = finite(sessionsPerWeek * minutesPerSession, "sessions and minutes");
        const extra: Record<string, unknown> = {};
        let holesText = "（未给每次打几洞，每周几洞未算并明说）";
        let weeklyHoles: number | undefined;
        if (holesPerSession !== undefined) {
          weeklyHoles = finite(sessionsPerWeek * holesPerSession, "sessions and holes");
          Object.assign(extra, { holesPerSession, weeklyHoles });
          holesText = `；按你给的每次 ${holesPerSession} 洞，每周共 ${fmt173(weeklyHoles)} 洞`;
        }
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalSessions = finite(sessionsPerWeek * weeks, "sessions and weeks");
          const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
          Object.assign(extra, { weeks, totalSessions, totalMinutes });
          spanText = `；按你给的共 ${weeks} 周共打 ${fmt173(totalSessions)} 次、共约 ${fmt173(totalMinutes)} 分钟（约 ${fmt173(totalMinutes / 60)} 小时）`;
          if (weeklyHoles !== undefined) {
            const totalHoles = finite(weeklyHoles * weeks, "weekly holes and weeks");
            extra.totalHoles = totalHoles;
            spanText += `、共 ${fmt173(totalHoles)} 洞`;
          }
        }
        Object.assign(details, { sessionsPerWeek, minutesPerSession, weeklyMinutes,
          avgMinutesPerDay: weeklyMinutes / 7, ...extra });
        lines.push(`按你给的每周打 ${sessionsPerWeek} 次、每次 ${fmt173(minutesPerSession)} 分钟：每周共约 ${fmt173(weeklyMinutes)} 分钟（约 ${fmt173(weeklyMinutes / 60)} 小时，分钟换小时是同单位直算；平均每天约 ${fmt173(weeklyMinutes / 7)} 分钟，一周七天直算）${holesText}${spanText}`);
        lines.push("（每周打几次、每次几分钟几洞、共几周都由你给，不内置任何每周次数或打球量；打得够不够、合不合适安不安全不判断）");
        break;
      }
      case "round": {
        need(["holes", "minutesPerHole"], "打几洞+每洞几分钟");
        const holes = intOf("holes", "打几洞", 1, 1e9);
        const minutesPerHole = posOf("minutesPerHole", "每洞几分钟", 1e9);
        if ((field("breaks") === undefined) !== (field("breakMinutesPerBreak") === undefined))
          bad(`breaks + breakMinutesPerBreak （中途歇几次+每次中途歇几分钟） go together — how often and how long you break is yours to give and no break pattern is built in or guessed; nothing was done`);
        const breaks = field("breaks") === undefined ? undefined
          : intOf("breaks", "中途歇几次", 0, 1e9);
        const breakMinutesPerBreak = optPos("breakMinutesPerBreak", "每次中途歇几分钟", 1e9);
        const warmupMinutes = optPos("warmupMinutes", "热身几分钟", 1e9);
        const playMinutes = finite(holes * minutesPerHole, "holes and minutes");
        const extra: Record<string, unknown> = {};
        let breakText = "（未给中途歇几次每次几分钟，中途歇未算并明说）";
        let breakMinutes = 0;
        if (breaks !== undefined && breakMinutesPerBreak !== undefined) {
          breakMinutes = finite(breaks * breakMinutesPerBreak, "breaks and minutes");
          Object.assign(extra, { breaks, breakMinutesPerBreak, breakMinutes });
          breakText = `；按你给的中途歇 ${breaks} 次、每次 ${fmt173(breakMinutesPerBreak)} 分钟，中途歇共约 ${fmt173(breakMinutes)} 分钟`;
        }
        let warmupText = "（未给热身几分钟，热身未算并明说）";
        if (warmupMinutes !== undefined) {
          extra.warmupMinutes = warmupMinutes;
          warmupText = `；加你给的热身 ${fmt173(warmupMinutes)} 分钟`;
        }
        const totalMinutes = finite(playMinutes + breakMinutes + (warmupMinutes ?? 0), "play, break and warmup minutes");
        Object.assign(details, { holes, minutesPerHole, playMinutes,
          ...extra, totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的打 ${holes} 洞、每洞 ${fmt173(minutesPerHole)} 分钟：打球共约 ${fmt173(playMinutes)} 分钟${breakText}${warmupText}，合计共约 ${fmt173(totalMinutes)} 分钟（约 ${fmt173(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`);
        lines.push("（打几洞、每洞几分钟、中途歇几次每次几分钟、热身几分钟都由你给，不内置任何单轮量、中途歇习惯或洞数、标准杆、差点或计分规则；打得对不对、安不安全合不合规不判断）");
        break;
      }
      case "greenfee": {
        need(["rounds", "feePerRound"], "共打几轮+每轮果岭费多少钱");
        const rounds = intOf("rounds", "共打几轮", 1, 1e9);
        const feePerRound = posOf("feePerRound", "每轮果岭费多少钱", 1e12);
        const cartPerRound = optRanged("cartPerRound", "每轮球车多少钱", 0, 1e12);
        const players = field("players") === undefined ? undefined
          : intOf("players", "几个人分", 1, 1e9);
        const feeTotal = finite(rounds * feePerRound, "rounds and fee");
        const extra: Record<string, unknown> = { feePerRound, feeTotal };
        let cartText = "（未给每轮球车多少钱，球车未算并明说）";
        let cartTotal = 0;
        if (cartPerRound !== undefined) {
          cartTotal = finite(rounds * cartPerRound, "rounds and cart fee");
          Object.assign(extra, { cartPerRound, cartTotal });
          cartText = `；按你给的每轮球车 ${toolMoneyText(cartPerRound, cur)}，球车共 ${toolMoneyText(cartTotal, cur)}`;
        }
        const cost = finite(feeTotal + cartTotal, "fee and cart totals");
        extra.cost = cost;
        let splitText = "（未给几个人分，每人多少未算并明说）";
        if (players !== undefined) {
          extra.costPerPlayer = cost / players;
          splitText = `；按你给的 ${players} 个人平均分每人约 ${toolMoneyText(cost / players, cur)}`;
        }
        Object.assign(details, { rounds,
          ...(players !== undefined ? { players } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的共打 ${rounds} 轮、每轮果岭费 ${toolMoneyText(feePerRound, cur)}：果岭费共 ${toolMoneyText(feeTotal, cur)}${cartText}，合计共 ${toolMoneyText(cost, cur)}${splitText}`);
        lines.push("（共打几轮、每轮果岭费多少钱、每轮球车多少钱、几个人分都由你给，不内置任何果岭费或球车价表或分摊习俗；贵不贵、合不合适不判断）");
        break;
      }
      case "balls": {
        need(["ballsPerRound", "rounds"], "每轮用几个球+共打几轮");
        const ballsPerRound = posOf("ballsPerRound", "每轮用几个球", 1e12);
        const rounds = intOf("rounds", "共打几轮", 1, 1e9);
        const ballsPerBox = field("ballsPerBox") === undefined ? undefined
          : intOf("ballsPerBox", "一盒几个球", 1, 1e9);
        if (field("pricePerBox") !== undefined && ballsPerBox === undefined)
          bad(`pricePerBox （一盒多少钱） needs ballsPerBox （一盒几个球） together — how many one box holds is yours to give and no box size is built in or guessed; nothing was done`);
        const pricePerBox = optRanged("pricePerBox", "一盒多少钱", 0, 1e12);
        const alreadyHaveBalls = optRanged("alreadyHaveBalls", "已有几个球", 0, 1e12);
        const totalBalls = finite(ballsPerRound * rounds, "balls and rounds");
        const stillNeedBalls = Math.max(totalBalls - (alreadyHaveBalls ?? 0), 0);
        const extra: Record<string, unknown> = { totalBalls, stillNeedBalls };
        let boxText = "（未给一盒几个球，要几盒未算并明说）";
        if (ballsPerBox !== undefined) {
          const boxesExact = stillNeedBalls / ballsPerBox;
          const boxesNeeded = Math.ceil(boxesExact);
          const coveredBalls = finite(boxesNeeded * ballsPerBox, "boxes and balls");
          const leftoverBalls = finite(coveredBalls - stillNeedBalls, "covered and needed balls");
          Object.assign(extra, { ballsPerBox, boxesExact, boxesNeeded,
            coveredBalls, leftoverBalls });
          boxText = `；按你给的一盒 ${ballsPerBox} 个，还差的约合 ${fmt173(boxesExact)} 盒、要买 ${boxesNeeded} 盒（向上取整），买齐约有 ${fmt173(coveredBalls)} 个、约剩 ${fmt173(leftoverBalls)} 个`;
          if (pricePerBox !== undefined) {
            const cost = finite(boxesNeeded * pricePerBox, "boxes and price");
            Object.assign(extra, { pricePerBox, cost, costPerRound: cost / rounds });
            boxText += `；按你给的一盒 ${toolMoneyText(pricePerBox, cur)} 共 ${toolMoneyText(cost, cur)}（摊到每轮约 ${toolMoneyText(cost / rounds, cur)}）`;
          } else {
            boxText += "（未给一盒多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { ballsPerRound, rounds,
          ...(alreadyHaveBalls !== undefined ? { alreadyHaveBalls } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每轮用 ${fmt173(ballsPerRound)} 个球、共打 ${rounds} 轮：共约用 ${fmt173(totalBalls)} 个${alreadyHaveBalls !== undefined ? `，按你给的已有 ${fmt173(alreadyHaveBalls)} 个还差约 ${fmt173(stillNeedBalls)} 个` : "（未给已有几个球，按全部要新备算并明说）"}${boxText}`);
        lines.push("（每轮用几个球、共打几轮、一盒几个一盒多少钱、已有几个都由你给，不内置任何用球量、盒规格或价表；用得对不对、合不合适不判断）");
        break;
      }
      case "service": {
        need(["totalRounds", "roundsPerService"], "一共打几轮+保养一次能打几轮");
        const totalRounds = intOf("totalRounds", "一共打几轮", 1, 1e9);
        const roundsPerService = posOf("roundsPerService", "保养一次能打几轮", 1e12);
        const pricePerService = optRanged("pricePerService", "保养一次多少钱", 0, 1e12);
        const alreadyServices = field("alreadyServices") === undefined ? undefined
          : intOf("alreadyServices", "已经保养了几次", 0, 1e9);
        const servicesExact = totalRounds / roundsPerService;
        const servicesNeeded = Math.ceil(servicesExact);
        const coveredRounds = finite(servicesNeeded * roundsPerService, "services and rounds");
        const leftoverRounds = finite(coveredRounds - totalRounds, "covered and total rounds");
        const servicesToDo = Math.max(servicesNeeded - (alreadyServices ?? 0), 0);
        const extra: Record<string, unknown> = { servicesExact, servicesNeeded,
          coveredRounds, leftoverRounds, servicesToDo };
        let costText = "（未给保养一次多少钱，共多少钱未算并明说）";
        if (pricePerService !== undefined) {
          const cost = finite(servicesToDo * pricePerService, "services and price");
          Object.assign(extra, { pricePerService, cost, costPerRound: cost / totalRounds });
          costText = `；按你给的保养一次 ${toolMoneyText(pricePerService, cur)}，还要保养的 ${servicesToDo} 次共 ${toolMoneyText(cost, cur)}（摊到每轮打球约 ${toolMoneyText(cost / totalRounds, cur)}）`;
        }
        Object.assign(details, { totalRounds, roundsPerService,
          ...(alreadyServices !== undefined ? { alreadyServices } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一共打 ${totalRounds} 轮、保养一次能打 ${fmt173(roundsPerService)} 轮：约合 ${fmt173(servicesExact)} 次保养，要保养 ${servicesNeeded} 次（向上取整），保养齐约能打 ${fmt173(coveredRounds)} 轮、约剩 ${fmt173(leftoverRounds)} 轮的量${alreadyServices !== undefined ? `；按你给的已经保养了 ${alreadyServices} 次，还要保养 ${servicesToDo} 次` : `；未给已经保养了几次、按全部要新保养 ${servicesToDo} 次算并明说`}${costText}`);
        lines.push("（一共打几轮、保养一次能打几轮、保养一次多少钱、已经保养了几次都由你给，不内置任何保养寿命或价表；保养频次合不合适不判断）");
        break;
      }
      case "budget": {
        need(["rounds"], "共打几轮");
        const rounds = intOf("rounds", "共打几轮", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "greenfeePerRound", zh: "果岭费", totalKey: "greenfeeTotal" },
          { name: "cartPerRound", zh: "球车", totalKey: "cartTotal" },
          { name: "coachPerRound", zh: "教练", totalKey: "coachTotal" },
          { name: "transportPerRound", zh: "交通", totalKey: "transportTotal" },
          { name: "ballPerRound", zh: "用球", totalKey: "ballTotal" },
          { name: "gearPerRound", zh: "装备", totalKey: "gearTotal" },
          { name: "otherPerRound", zh: "其他", totalKey: "otherTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perRound = posOf(c.name, `${c.zh}每轮多少钱`, 1e12);
          const sub = finite(rounds * perRound, "rounds and per-round rate");
          total = finite(total + sub, "budget parts");
          components++;
          extra[c.name] = perRound;
          extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每轮 ${toolMoneyText(perRound, cur)} 共 ${toolMoneyText(sub, cur)}`);
        }
        if (field("fixedTotal") !== undefined) {
          const fixed = posOf("fixedTotal", "一次花多少", 1e12);
          total = finite(total + fixed, "budget parts");
          components++;
          extra.fixedTotal = fixed;
          parts.push(`一次花的按你给的共 ${toolMoneyText(fixed, cur)}`);
        }
        if (!components)
          bad(`op=budget （高尔夫支出） needs at least one of greenfeePerRound/cartPerRound/coachPerRound/transportPerRound/ballPerRound/gearPerRound/otherPerRound/fixedTotal （每轮果岭费/每轮球车/每轮教练/每轮交通/每轮用球/每轮装备/每轮其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const perRoundAvg = total / rounds;
        Object.assign(details, { rounds, ...extra, total, perRoundAvg,
          ...(people !== undefined ? { people,
            perPerson: total / people,
            perPersonPerRound: total / people / rounds } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`打 ${rounds} 轮：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每轮约 ${toolMoneyText(perRoundAvg, cur)}${people !== undefined ? `，按你给的 ${people} 个人平均分每人共约 ${toolMoneyText(total / people, cur)}、每人每轮约 ${toolMoneyText(total / people / rounds, cur)}` : "（未给几个人，每人多少未算并明说）"}`);
        lines.push("（共打几轮、每轮各笔多少钱、一次花多少、几个人都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每周打几次、每次几分钟几洞、共几周、打几洞、每洞几分钟、中途歇几次每次几分钟、热身几分钟、共打几轮、每轮果岭费多少钱、每轮球车多少钱、几个人分、每轮用几个球、一盒几个一盒多少钱、已有几个球、一共打几轮、保养一次能打几轮保养一次多少钱、已经保养了几次、每轮各笔多少钱一律由你给，不内置任何每周次数或打球量、洞数、标准杆、差点或计分规则、中途歇习惯、果岭费或球车价表或分摊习俗、用球量、盒规格、保养寿命、价表或任何高尔夫规定限额；"
      + "单位都写在字段名里不偷换（分钟是分钟、次是次、洞是洞、轮是轮、个是个、盒是盒），分钟换小时是同单位直算；只算数，不判断打得对不对或安不安全合不合规；网球是 tennis_calc、羽毛球是 badminton_calc、游泳是 swimming_calc、跑步是 running_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "golf_calc",
    description: "Deterministic golf quantities — never work out multiply-add-divide arithmetic in your head （高尔夫计算 每周量 每周打几次每次几分钟共几周 单轮量 打几洞每洞几分钟共多久 果岭费分摊 共打几轮每轮果岭费多少钱球车多少钱几个人分 高尔夫用量 每轮用几个球共打几轮要几盒 保养次数 一共打几轮保养一次能打几轮要保养几次 高尔夫支出 每轮打球多少钱共多少）. No weekly frequency or amount, holes per round, par, handicap or scoring rule, break pattern, green fee or cart price, customary split, ball use, box size, service life, price, customary spend or any golf rule/limit built in: every session/minute/hole/round/ball/box/person/price figure is the user's, and a missing figure refuses instead of guessing (sessions per week without minutes per session, holes without minutes per hole, breaks without minutes per break or the reverse, rounds without fee per round, balls per round without rounds, box price without balls per box, total rounds without rounds per service all refuse). Arithmetic on the user's figures only — whether an amount is right, or whether playing is safe, allowed or proper is not judged. Units are named in the field (minutesPerSession minutes, minutesPerHole minutes, ballsPerBox balls); minutes to hours is same-unit arithmetic. op=weekly sessionsPerWeek+minutesPerSession (user-given, required) (+holesPerSession, +weeks) -> weekly minutes and hours, average minutes per day, weekly holes and total sessions/minutes/holes over the weeks. op=round holes+minutesPerHole (user-given, required) (+breaks+breakMinutesPerBreak together, +warmupMinutes) -> play minutes, break minutes and total minutes and hours. op=greenfee rounds+feePerRound (user-given, required) (+cartPerRound, +players) -> fee total, cart total, combined cost and cost per player. op=balls ballsPerRound+rounds (user-given, required) (+ballsPerBox, +pricePerBox with ballsPerBox, +alreadyHaveBalls) -> total balls, still needed, boxes exact/needed rounded up, covered and leftover balls and cost. op=service totalRounds+roundsPerService (user-given, required) (+pricePerService, +alreadyServices) -> services exact/needed rounded up, covered and leftover rounds, services still to do and cost. op=budget rounds plus at least one of greenfeePerRound/cartPerRound/coachPerRound/transportPerRound/ballPerRound/gearPerRound/otherPerRound/fixedTotal (+people) -> part subtotals, total, per round and per person. Missing op inferred only from an unambiguous field set. Tennis tennis_calc, badminton badminton_calc, swimming swimming_calc, running running_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC173).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weekly 每周量， round 单轮量， greenfee 果岭费分摊， balls 高尔夫用量， service 保养次数， budget 高尔夫支出 (inferred from an unambiguous field set only)",
            sessionsPerWeek: "sessions per week （每周打几次， user-given) for op=weekly; never built in",
            minutesPerSession: "minutes per session （每次打几分钟， user-given) for op=weekly",
            holesPerSession: "holes per session （每次打几洞， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            holes: "number of holes （打几洞， user-given) for op=round",
            minutesPerHole: "minutes per hole （每洞几分钟， user-given) for op=round; never built in",
            breaks: "number of breaks （中途歇几次， user-given) for op=round; needs breakMinutesPerBreak",
            breakMinutesPerBreak: "minutes per break （每次中途歇几分钟， user-given) for op=round; needs breaks",
            warmupMinutes: "warmup minutes （热身几分钟， user-given) for op=round",
            feePerRound: "green fee per round （每轮果岭费多少钱， user-given) for op=greenfee; never built in",
            cartPerRound: "cart fee per round （每轮球车多少钱， user-given) for op=greenfee/budget; never built in",
            players: "number of players sharing （几个人分， user-given) for op=greenfee",
            ballsPerRound: "balls used per round （每轮用几个球， user-given) for op=balls; never built in",
            rounds: "number of rounds （共打几轮） for op=greenfee/balls/budget",
            ballsPerBox: "balls per box （一盒几个球， user-given) for op=balls; never built in",
            pricePerBox: "price per box （一盒多少钱， user-given) for op=balls; needs ballsPerBox",
            alreadyHaveBalls: "balls already owned （已有几个球， user-given) for op=balls",
            totalRounds: "total rounds （一共打几轮， user-given) for op=service",
            roundsPerService: "rounds one service lasts （保养一次能打几轮， user-given) for op=service; never built in",
            pricePerService: "price per service （保养一次多少钱， user-given) for op=service",
            alreadyServices: "services already done （已经保养了几次， user-given) for op=service",
            greenfeePerRound: "green fee spend per round （每轮果岭费多少钱， user-given) for op=budget; never built in",
            coachPerRound: "coach spend per round （每轮教练多少钱， user-given) for op=budget; never built in",
            transportPerRound: "transport spend per round （每轮交通多少钱， user-given) for op=budget; never built in",
            ballPerRound: "ball spend per round （每轮用球多少钱， user-given) for op=budget; never built in",
            gearPerRound: "gear spend per round （每轮装备多少钱， user-given) for op=budget; never built in",
            otherPerRound: "other spend per round （每轮其他多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            people: "number of people （几个人） for op=budget",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, golfCalc);
}
