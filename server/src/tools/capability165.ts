// loop165 capability batch: cleaning_calc — deterministic
// household-cleaning quantities （清洁计算 面积分次 一共多少平米
// 分几次打扫 清洁液用量 每平米用多少毫升 耗材用量 抹布手套
// 要多少 打扫时长 几个房间打扫多久 频次排期 每隔几天打扫一次
// 清洁支出 每月清洁多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 195-tool catalog covers laundry/home-
// renovation/garden/pet/sewing/camping/moving/wedding/travel/baby
// quantities, but nothing does everyday cleaning quantities:
// grep cleaning_calc/清洁计算/打扫时长 in every tool source hits
// nothing (laundry_calc does laundry loads, home_calc does
// renovation quantities, garden_calc does garden label rates).
// "一共 95 平米、一次打扫 20 平米、一次 40 分钟，要分几次共
// 多久" / "每平米用 2 毫升、打扫 90 平米、一瓶 500 毫升 30 块、
// 家里还剩 50 毫升，要买几瓶多少钱" / "一次用 3 个、打扫 20 次、
// 一包 24 个 12 块、家里还剩 10 个，要买几包多少钱" / "6 个
// 房间每间 25 分钟、3 个人分、每周打扫 2 轮，共多久每人多少" /
// "每隔 7 天打扫一次、算 30 天、一次 90 分钟一次 200 块，共
// 几次多久多少钱" / "耗材每月 40 请人每月 300 工具每月 15 其他
// 每月 10、一次花 120、算 6 个月共多少" fall back to the model
// doing multiply-add-divide arithmetic in its head, where one
// slip is a session or a bottle short.
// Rules (stated in results): NO area per session, cleaner dose,
// supply use, cleaning time, frequency, price or customary spend
// is built in — every square-metre/millilitre/unit/room/minute/
// day/price figure is the user's (their own floor plan, their
// cleaner label, their own count), never a cleaning recommendation
// or a market/customary default looked up or assumed; a missing
// figure refuses instead of guessing one (a bottle price without
// the bottle volume, a pack price without units per pack, and a
// per-day figure without the user's days-per-month all refuse or
// are stated uncalculated, never defaulted to 30 days). This tool
// does arithmetic on the user's figures only: it does not judge
// whether a dose is right, a surface is clean enough, or a
// frequency is proper, and says so. Units are named in the field
// and never converted silently (totalSqm square metres, mlPerSqm
// millilitres per square metre, minutesPerRoom minutes);
// millilitres to litres and minutes to hours are same-unit
// arithmetic, stated. Frequency counts the first time at the
// start and then every given interval, stated in the result.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no cleaning advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt165(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef165 { zh: string; fields: string[] }
const OPS165: Record<string, OpDef165> = {
  area: { zh: "面积分次", fields: ["totalSqm", "sqmPerSession", "minutesPerSession"] },
  solution: { zh: "清洁液用量", fields: ["mlPerSqm", "areaSqm", "bottleMl", "pricePerBottle", "alreadyHaveMl", "currency"] },
  supplies: { zh: "耗材用量", fields: ["unitsPerSession", "sessions", "unitsPerPack", "pricePerPack", "alreadyHaveUnits", "currency"] },
  time: { zh: "打扫时长", fields: ["rooms", "minutesPerRoom", "people", "roundsPerWeek"] },
  frequency: { zh: "频次排期", fields: ["everyDays", "totalDays", "minutesPerTime", "pricePerTime", "currency"] },
  budget: { zh: "清洁支出", fields: ["months", "suppliesPerMonth", "servicePerMonth", "toolsPerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth", "currency"] },
};
const OP_ALIAS165: Record<string, string> = {
  area: "area", "面积分次": "area", "分几次打扫": "area", "一共分几次": "area",
  solution: "solution", "清洁液用量": "solution", "清洁剂要几瓶": "solution", "一瓶清洁液用多久": "solution",
  supplies: "supplies", "耗材用量": "supplies", "抹布手套要多少": "supplies", "耗材要几包": "supplies",
  time: "time", "打扫时长": "time", "打扫共多久": "time", "几个房间打扫多久": "time",
  frequency: "frequency", "频次排期": "frequency", "每隔几天打扫一次": "frequency", "这段时间打扫几次": "frequency",
  budget: "budget", "清洁支出": "budget", "每月清洁多少钱": "budget", "清洁共花多少": "budget",
};

const SPEC165: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  totalSqm: ["totalSqm", "一共多少平米", "总面积平米"],
  sqmPerSession: ["sqmPerSession", "一次打扫多少平米", "一次多少平米"],
  minutesPerSession: ["minutesPerSession", "一次打扫几分钟", "一次几分钟"],
  mlPerSqm: ["mlPerSqm", "每平米用多少毫升", "一平米毫升数"],
  areaSqm: ["areaSqm", "打扫多少平米", "面积平米数"],
  bottleMl: ["bottleMl", "一瓶多少毫升", "一瓶毫升数"],
  pricePerBottle: ["pricePerBottle", "一瓶多少钱", "每瓶价格"],
  alreadyHaveMl: ["alreadyHaveMl", "家里还剩多少毫升", "现有毫升数"],
  unitsPerSession: ["unitsPerSession", "一次用几个", "一次耗材个数"],
  sessions: ["sessions", "打扫几次", "次数"],
  unitsPerPack: ["unitsPerPack", "一包几个", "一包个数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHaveUnits: ["alreadyHaveUnits", "家里还剩几个", "现有个数"],
  rooms: ["rooms", "几个房间", "房间数"],
  minutesPerRoom: ["minutesPerRoom", "每间打扫几分钟", "一间几分钟"],
  people: ["people", "几个人分", "人数"],
  roundsPerWeek: ["roundsPerWeek", "每周打扫几轮", "一周几轮"],
  everyDays: ["everyDays", "每隔几天一次", "间隔天数"],
  totalDays: ["totalDays", "一共算几天", "总天数"],
  minutesPerTime: ["minutesPerTime", "一次多少分钟", "每次几分钟"],
  pricePerTime: ["pricePerTime", "一次多少钱", "每次价格"],
  months: ["months", "月数", "算几个月"],
  suppliesPerMonth: ["suppliesPerMonth", "耗材每月多少钱", "耗材月支出"],
  servicePerMonth: ["servicePerMonth", "请人每月多少钱", "保洁月支出"],
  toolsPerMonth: ["toolsPerMonth", "工具每月多少钱", "工具月支出"],
  otherPerMonth: ["otherPerMonth", "其他每月多少钱", "其他月支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  daysPerMonth: ["daysPerMonth", "每月按几天", "一个月几天"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability165Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const cleaningCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC165, "cleaning_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC165, name, "cleaning_calc", "json");
    const present = Object.keys(SPEC165).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS165[key] ?? OP_ALIAS165[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS165).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (laundry loads are laundry_calc, renovation quantities are home_calc, garden label rates are garden_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("totalSqm", "sqmPerSession", "minutesPerSession") && subset(OPS165.area!.fields)) op = "area";
      else if (has("mlPerSqm", "areaSqm", "bottleMl", "pricePerBottle", "alreadyHaveMl") && subset(OPS165.solution!.fields)) op = "solution";
      else if (has("unitsPerSession", "sessions", "unitsPerPack", "pricePerPack", "alreadyHaveUnits") && subset(OPS165.supplies!.fields)) op = "supplies";
      else if (has("rooms", "minutesPerRoom", "roundsPerWeek") && subset(OPS165.time!.fields)) op = "time";
      else if (has("everyDays", "totalDays", "minutesPerTime", "pricePerTime") && subset(OPS165.frequency!.fields)) op = "frequency";
      else if (has("months", "suppliesPerMonth", "servicePerMonth", "toolsPerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth") && subset(OPS165.budget!.fields)) op = "budget";
      if (!op)
        bad(`cleaning_calc needs op （类型，如 面积分次/清洁液用量/耗材用量/打扫时长/频次排期/清洁支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS165[op!]!.zh}）`;
    }
    const def = OPS165[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt165(n)}; nothing was done`);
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
      case "area": {
        need(["totalSqm", "sqmPerSession"], "一共多少平米+一次打扫多少平米");
        const totalSqm = posOf("totalSqm", "一共多少平米", 1e12);
        const sqmPerSession = posOf("sqmPerSession", "一次打扫多少平米", 1e12);
        const minutesPerSession = optPos("minutesPerSession", "一次打扫几分钟", 1e9);
        const sessionsExact = totalSqm / sqmPerSession;
        const sessionsNeeded = Math.ceil(sessionsExact);
        const lastSessionSqm = finite(totalSqm - (sessionsNeeded - 1) * sqmPerSession, "square metres and sessions");
        const spareSqm = finite(sessionsNeeded * sqmPerSession - totalSqm, "sessions and square metres");
        const extra: Record<string, unknown> = {};
        let timeText = "（未给一次打扫几分钟，共打扫多久未算并明说）";
        if (minutesPerSession !== undefined) {
          const totalMinutes = finite(sessionsNeeded * minutesPerSession, "sessions and minutes");
          Object.assign(extra, { minutesPerSession, totalMinutes, totalHours: totalMinutes / 60 });
          timeText = `；按你给的一次 ${fmt165(minutesPerSession)} 分钟，一次接一次共约 ${fmt165(totalMinutes)} 分钟（约 ${fmt165(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`;
        }
        Object.assign(details, { totalSqm, sqmPerSession, sessionsExact, sessionsNeeded,
          lastSessionSqm, spareSqm, ...extra });
        lines.push(`按你给的一共 ${fmt165(totalSqm)} 平米、一次打扫 ${fmt165(sqmPerSession)} 平米：约合 ${fmt165(sessionsExact)} 次，要分 ${sessionsNeeded} 次（向上取整），最后一次约 ${fmt165(lastSessionSqm)} 平米、这一次还空约 ${fmt165(spareSqm)} 平米的量${timeText}`);
        lines.push("（一共多少平米、一次打扫多少平米、一次几分钟都由你给，不内置任何一次打扫面积或时长；这样分合不合理、打扫得干不干净不判断）");
        break;
      }
      case "solution": {
        need(["mlPerSqm", "areaSqm"], "每平米用多少毫升+打扫多少平米");
        const mlPerSqm = posOf("mlPerSqm", "每平米用多少毫升", 1e12);
        const areaSqm = posOf("areaSqm", "打扫多少平米", 1e12);
        if (field("pricePerBottle") !== undefined && field("bottleMl") === undefined)
          bad(`pricePerBottle + bottleMl （一瓶多少钱+一瓶多少毫升） go together — how many millilitres a bottle holds is yours to give and no bottle size is built in or guessed; nothing was done`);
        const bottleMl = optPos("bottleMl", "一瓶多少毫升", 1e12);
        const pricePerBottle = optRanged("pricePerBottle", "一瓶多少钱", 0, 1e12);
        const alreadyHaveMl = field("alreadyHaveMl") === undefined ? undefined
          : ranged("alreadyHaveMl", "家里还剩多少毫升", 0, 1e12);
        const totalMl = finite(mlPerSqm * areaSqm, "millilitres and square metres");
        const needToBuyMl = Math.max(totalMl - (alreadyHaveMl ?? 0), 0);
        const extra: Record<string, unknown> = {};
        let bottleText = "（未给一瓶多少毫升，要几瓶未算并明说）";
        if (bottleMl !== undefined) {
          const bottlesExact = needToBuyMl / bottleMl;
          const bottlesNeeded = Math.ceil(bottlesExact);
          const leftoverMl = finite((alreadyHaveMl ?? 0) + bottlesNeeded * bottleMl - totalMl,
            "bottles and millilitres");
          Object.assign(extra, { bottleMl, bottlesExact, bottlesNeeded, leftoverMl });
          bottleText = `；按你给的一瓶 ${fmt165(bottleMl)} 毫升，${alreadyHaveMl !== undefined ? `家里还剩 ${fmt165(alreadyHaveMl)} 毫升、还要备约 ${fmt165(needToBuyMl)} 毫升，` : "未给家里还剩多少毫升、按全部要新备算并明说，"}约合 ${fmt165(bottlesExact)} 瓶，要买 ${bottlesNeeded} 瓶（向上取整），备齐后约剩 ${fmt165(leftoverMl)} 毫升`;
          if (pricePerBottle !== undefined) {
            const cost = finite(bottlesNeeded * pricePerBottle, "bottles and price");
            Object.assign(extra, { pricePerBottle, cost, costPerSqm: cost / areaSqm });
            bottleText += `；按你给的一瓶 ${toolMoneyText(pricePerBottle, cur)}，${bottlesNeeded} 瓶共 ${toolMoneyText(cost, cur)}（摊到每平米约 ${toolMoneyText(cost / areaSqm, cur)}）`;
          } else {
            bottleText += "（未给一瓶多少钱，共多少钱未算并明说）";
          }
        } else if (alreadyHaveMl !== undefined) {
          bottleText = `；家里按你给的还剩 ${fmt165(alreadyHaveMl)} 毫升，还差约 ${fmt165(needToBuyMl)} 毫升（未给一瓶多少毫升，要几瓶未算并明说）`;
        }
        Object.assign(details, { mlPerSqm, areaSqm, totalMl, totalLiters: totalMl / 1000,
          ...(alreadyHaveMl !== undefined ? { alreadyHaveMl } : {}),
          needToBuyMl, ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每平米 ${fmt165(mlPerSqm)} 毫升、打扫 ${fmt165(areaSqm)} 平米：共约 ${fmt165(totalMl)} 毫升（约 ${fmt165(totalMl / 1000)} 升，毫升换升是同单位直算）${bottleText}`);
        lines.push("（每平米用多少毫升、打扫多少平米、一瓶多少毫升多少钱、家里还剩多少都由你给，不内置任何清洁液用量或价表；用得对不对、够不够、安不安全不判断）");
        break;
      }
      case "supplies": {
        need(["unitsPerSession", "sessions"], "一次用几个+打扫几次");
        const unitsPerSession = posOf("unitsPerSession", "一次用几个", 1e12);
        const sessions = intOf("sessions", "打扫几次", 1, 1e9);
        if (field("pricePerPack") !== undefined && field("unitsPerPack") === undefined)
          bad(`pricePerPack + unitsPerPack （一包多少钱+一包几个） go together — how many units a pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const unitsPerPack = optPos("unitsPerPack", "一包几个", 1e12);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHaveUnits = field("alreadyHaveUnits") === undefined ? undefined
          : ranged("alreadyHaveUnits", "家里还剩几个", 0, 1e12);
        const totalUnits = finite(unitsPerSession * sessions, "units and sessions");
        const needToBuyUnits = Math.max(totalUnits - (alreadyHaveUnits ?? 0), 0);
        const extra: Record<string, unknown> = {};
        let packText = "（未给一包几个，要几包未算并明说）";
        if (unitsPerPack !== undefined) {
          const packsExact = needToBuyUnits / unitsPerPack;
          const packsNeeded = Math.ceil(packsExact);
          const leftoverUnits = finite((alreadyHaveUnits ?? 0) + packsNeeded * unitsPerPack - totalUnits,
            "packs and units");
          Object.assign(extra, { unitsPerPack, packsExact, packsNeeded, leftoverUnits });
          packText = `；按你给的一包 ${fmt165(unitsPerPack)} 个，${alreadyHaveUnits !== undefined ? `家里还剩 ${fmt165(alreadyHaveUnits)} 个、还要备约 ${fmt165(needToBuyUnits)} 个，` : "未给家里还剩几个、按全部要新备算并明说，"}约合 ${fmt165(packsExact)} 包，要买 ${packsNeeded} 包（向上取整），备齐后约剩 ${fmt165(leftoverUnits)} 个`;
          if (pricePerPack !== undefined) {
            const cost = finite(packsNeeded * pricePerPack, "packs and price");
            Object.assign(extra, { pricePerPack, cost, costPerSession: cost / sessions });
            packText += `；按你给的一包 ${toolMoneyText(pricePerPack, cur)}，${packsNeeded} 包共 ${toolMoneyText(cost, cur)}（摊到每次约 ${toolMoneyText(cost / sessions, cur)}）`;
          } else {
            packText += "（未给一包多少钱，共多少钱未算并明说）";
          }
        } else if (alreadyHaveUnits !== undefined) {
          packText = `；家里按你给的还剩 ${fmt165(alreadyHaveUnits)} 个，还差约 ${fmt165(needToBuyUnits)} 个（未给一包几个，要几包未算并明说）`;
        }
        Object.assign(details, { unitsPerSession, sessions, totalUnits,
          ...(alreadyHaveUnits !== undefined ? { alreadyHaveUnits } : {}),
          needToBuyUnits, ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一次用 ${fmt165(unitsPerSession)} 个、共 ${sessions} 次：共约 ${fmt165(totalUnits)} 个${packText}`);
        lines.push("（一次用几个、打扫几次、一包几个多少钱、家里还剩几个都由你给，不内置任何耗材用量或价表；用得费不费、够不够不判断）");
        break;
      }
      case "time": {
        need(["rooms", "minutesPerRoom"], "几个房间+每间打扫几分钟");
        const rooms = intOf("rooms", "几个房间", 1, 1e9);
        const minutesPerRoom = posOf("minutesPerRoom", "每间打扫几分钟", 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人分", 1, 1e9);
        const roundsPerWeek = field("roundsPerWeek") === undefined ? undefined
          : intOf("roundsPerWeek", "每周打扫几轮", 1, 1e9);
        const minutesPerRound = finite(rooms * minutesPerRoom, "rooms and minutes");
        const extra: Record<string, unknown> = {};
        let peopleText = "（未给几个人分，每人多少未算并明说）";
        if (people !== undefined) {
          Object.assign(extra, { people, minutesPerPersonPerRound: minutesPerRound / people });
          peopleText = `；按你给的 ${people} 个人平均分，每人每轮约 ${fmt165(minutesPerRound / people)} 分钟`;
        }
        let weekText = "（未给每周打扫几轮，每周共多久未算并明说）";
        if (roundsPerWeek !== undefined) {
          const minutesPerWeek = finite(minutesPerRound * roundsPerWeek, "minutes and rounds");
          Object.assign(extra, { roundsPerWeek, minutesPerWeek, hoursPerWeek: minutesPerWeek / 60,
            ...(people !== undefined ? { minutesPerPersonPerWeek: minutesPerWeek / people } : {}) });
          weekText = `；按你给的每周 ${roundsPerWeek} 轮，每周共约 ${fmt165(minutesPerWeek)} 分钟（约 ${fmt165(minutesPerWeek / 60)} 小时）${people !== undefined ? `，每人每周约 ${fmt165(minutesPerWeek / people)} 分钟` : ""}`;
        }
        Object.assign(details, { rooms, minutesPerRoom, minutesPerRound,
          hoursPerRound: minutesPerRound / 60, ...extra });
        lines.push(`按你给的 ${rooms} 个房间、每间 ${fmt165(minutesPerRoom)} 分钟：一轮共约 ${fmt165(minutesPerRound)} 分钟（约 ${fmt165(minutesPerRound / 60)} 小时，分钟换小时是同单位直算）${peopleText}${weekText}`);
        lines.push("（几个房间、每间几分钟、几个人分、每周几轮都由你给，不内置任何打扫时长或频率；打扫得勤不勤、排得合不合理不判断）");
        break;
      }
      case "frequency": {
        need(["everyDays", "totalDays"], "每隔几天一次+一共算几天");
        const everyDays = intOf("everyDays", "每隔几天一次", 1, 1e9);
        const totalDays = intOf("totalDays", "一共算几天", 1, 1e9);
        const minutesPerTime = optPos("minutesPerTime", "一次多少分钟", 1e9);
        const pricePerTime = optRanged("pricePerTime", "一次多少钱", 0, 1e12);
        const timesExact = totalDays / everyDays;
        const timesNeeded = Math.ceil(timesExact);
        const extra: Record<string, unknown> = {};
        let timeText = "（未给一次多少分钟，共多久未算并明说）";
        if (minutesPerTime !== undefined) {
          const totalMinutes = finite(timesNeeded * minutesPerTime, "times and minutes");
          Object.assign(extra, { minutesPerTime, totalMinutes, totalHours: totalMinutes / 60 });
          timeText = `；按你给的一次 ${fmt165(minutesPerTime)} 分钟，共约 ${fmt165(totalMinutes)} 分钟（约 ${fmt165(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`;
        }
        let costText = "（未给一次多少钱，共多少钱未算并明说）";
        if (pricePerTime !== undefined) {
          const cost = finite(timesNeeded * pricePerTime, "times and price");
          Object.assign(extra, { pricePerTime, cost, costPerDay: cost / totalDays });
          costText = `；按你给的一次 ${toolMoneyText(pricePerTime, cur)}，共 ${toolMoneyText(cost, cur)}（摊到每天约 ${toolMoneyText(cost / totalDays, cur)}）`;
        }
        Object.assign(details, { everyDays, totalDays, timesExact, timesNeeded,
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每隔 ${everyDays} 天一次、算 ${totalDays} 天（按第一天先做一次、之后每隔这么多天算并明说）：约合 ${fmt165(timesExact)} 次，要做 ${timesNeeded} 次（向上取整）${timeText}${costText}`);
        lines.push("（每隔几天一次、一共算几天、一次多少分钟多少钱都由你给，不内置任何打扫频率或价表；这样勤不勤、值不值不判断）");
        break;
      }
      case "budget": {
        need(["months"], "月数");
        const months = intOf("months", "月数", 1, 1e6);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "suppliesPerMonth", zh: "耗材", totalKey: "suppliesTotal" },
          { name: "servicePerMonth", zh: "请人", totalKey: "serviceTotal" },
          { name: "toolsPerMonth", zh: "工具", totalKey: "toolsTotal" },
          { name: "otherPerMonth", zh: "其他", totalKey: "otherTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perMonth = posOf(c.name, `${c.zh}每月多少钱`, 1e12);
          const sub = finite(months * perMonth, "months and monthly rate");
          total = finite(total + sub, "budget parts");
          components++;
          extra[c.name] = perMonth;
          extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每月 ${toolMoneyText(perMonth, cur)} 共 ${toolMoneyText(sub, cur)}`);
        }
        if (field("fixedTotal") !== undefined) {
          const fixed = posOf("fixedTotal", "一次花多少", 1e12);
          total = finite(total + fixed, "budget parts");
          components++;
          extra.fixedTotal = fixed;
          parts.push(`一次花的按你给的共 ${toolMoneyText(fixed, cur)}`);
        }
        if (!components)
          bad(`op=budget （清洁支出） needs at least one of suppliesPerMonth/servicePerMonth/toolsPerMonth/otherPerMonth/fixedTotal （耗材每月/请人每月/工具每月/其他每月/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const daysPerMonth = field("daysPerMonth") === undefined ? undefined
          : intOf("daysPerMonth", "每月按几天", 1, 31);
        const perMonth = total / months;
        Object.assign(details, { months, ...extra, total, perMonth,
          ...(daysPerMonth !== undefined ? { daysPerMonth,
            perDay: perMonth / daysPerMonth } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`算 ${months} 个月：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每月约 ${toolMoneyText(perMonth, cur)}${daysPerMonth !== undefined ? `，按你给的每月 ${daysPerMonth} 天算平均每天约 ${toolMoneyText(perMonth / daysPerMonth, cur)}` : "（未给每月按几天，每天多少未算并明说，不默认 30 天）"}`);
        lines.push("（月数、每月各笔多少钱、一次花多少、每月按几天都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（一共多少平米、一次打扫多少平米几分钟、每平米用多少毫升、打扫多少平米、一瓶多少毫升多少钱、家里还剩多少毫升、一次用几个、打扫几次、一包几个多少钱、家里还剩几个、几个房间、每间几分钟、几个人分、每周几轮、每隔几天一次、一共算几天、一次多少分钟多少钱、每月各笔多少钱一律由你给，不内置任何一次打扫面积、清洁液用量、耗材用量、打扫时长、频率或价表；"
      + "单位都写在字段名里不偷换（平米是平方米、毫升是毫升、升是升、分钟是分钟、天是天），毫升换升、分钟换小时是同单位直算；只算数，不判断用得对不对、打扫得干不干净或这样勤不勤；洗衣是 laundry_calc、装修用量是 home_calc、园艺标签量是 garden_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "cleaning_calc",
    description: "Deterministic household-cleaning quantities — never work out multiply-add-divide arithmetic in your head （清洁计算 面积分次 一共多少平米分几次打扫 清洁液用量 每平米用多少毫升 耗材用量 抹布手套要多少 打扫时长 几个房间打扫多久 频次排期 每隔几天打扫一次 清洁支出 每月清洁多少钱）. No area per session, cleaner dose, supply use, cleaning time, frequency, price or customary spend built in: every square-metre/millilitre/unit/room/minute/day/price figure is the user's, and a missing figure refuses instead of guessing (bottle price without bottle volume and pack price without units per pack refuse, per-day without the user's days-per-month is stated uncalculated, never defaulted to 30). Arithmetic on the user's figures only — whether a dose is right, a surface is clean enough, or a frequency is proper is not judged. Units are named in the field (totalSqm square metres, mlPerSqm millilitres per square metre, minutesPerRoom minutes); millilitres to litres and minutes to hours are same-unit arithmetic. Frequency counts the first time at the start and then every given interval, stated. op=area totalSqm+sqmPerSession (user-given, required) (+minutesPerSession) -> sessions exact/needed rounded up, last session square metres, spare area and total minutes. op=solution mlPerSqm+areaSqm (user-given, required) (+bottleMl, +pricePerBottle with bottleMl, +alreadyHaveMl) -> total millilitres and litres, still to buy, bottles exact/needed rounded up, leftover and cost. op=supplies unitsPerSession+sessions (user-given, required) (+unitsPerPack, +pricePerPack with unitsPerPack, +alreadyHaveUnits) -> total units, still to buy, packs exact/needed rounded up, leftover and cost. op=time rooms+minutesPerRoom (user-given, required) (+people, +roundsPerWeek) -> minutes and hours per round, per-person split and weekly minutes. op=frequency everyDays+totalDays (user-given, required) (+minutesPerTime, +pricePerTime) -> times exact/needed rounded up, total minutes and cost. op=budget months plus at least one of suppliesPerMonth/servicePerMonth/toolsPerMonth/otherPerMonth/fixedTotal (+daysPerMonth) -> part subtotals, total, per month and per day. Missing op inferred only from an unambiguous field set. Laundry laundry_calc, renovation home_calc, garden garden_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC165).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "area 面积分次， solution 清洁液用量， supplies 耗材用量， time 打扫时长， frequency 频次排期， budget 清洁支出 (inferred from an unambiguous field set only)",
            totalSqm: "total area in square metres （一共多少平米， user-given) for op=area",
            sqmPerSession: "square metres cleaned per session （一次打扫多少平米， user-given) for op=area; never built in",
            minutesPerSession: "minutes per cleaning session （一次打扫几分钟， user-given) for op=area; never built in",
            mlPerSqm: "cleaner millilitres per square metre （每平米用多少毫升， user-given) for op=solution; never built in",
            areaSqm: "area cleaned in square metres （打扫多少平米， user-given) for op=solution",
            bottleMl: "millilitres per bottle （一瓶多少毫升， user-given) for op=solution; never built in",
            pricePerBottle: "price per bottle （一瓶多少钱， user-given) for op=solution; needs bottleMl",
            alreadyHaveMl: "cleaner millilitres already at home （家里还剩多少毫升， user-given) for op=solution",
            unitsPerSession: "supply units used per session （一次用几个， user-given) for op=supplies; never built in",
            sessions: "number of cleaning sessions （打扫几次） for op=supplies",
            unitsPerPack: "units per pack （一包几个， user-given) for op=supplies; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=supplies; needs unitsPerPack",
            alreadyHaveUnits: "supply units already at home （家里还剩几个， user-given) for op=supplies",
            rooms: "number of rooms （几个房间， user-given) for op=time",
            minutesPerRoom: "minutes per room （每间打扫几分钟， user-given) for op=time; never built in",
            people: "people sharing the cleaning （几个人分， user-given) for op=time",
            roundsPerWeek: "cleaning rounds per week （每周打扫几轮， user-given) for op=time; never built in",
            everyDays: "days between cleanings （每隔几天一次， user-given) for op=frequency; never built in",
            totalDays: "total days counted （一共算几天， user-given) for op=frequency",
            minutesPerTime: "minutes per cleaning time （一次多少分钟， user-given) for op=frequency; never built in",
            pricePerTime: "price per cleaning time （一次多少钱， user-given) for op=frequency",
            months: "number of months （月数） for op=budget",
            suppliesPerMonth: "supplies spend per month （耗材每月多少钱， user-given) for op=budget; never built in",
            servicePerMonth: "cleaning-service spend per month （请人每月多少钱， user-given) for op=budget; never built in",
            toolsPerMonth: "tools spend per month （工具每月多少钱， user-given) for op=budget; never built in",
            otherPerMonth: "other spend per month （其他每月多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            daysPerMonth: "days counted per month （每月按几天， user-given, 1-31) for op=budget; never defaulted to 30",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, cleaningCalc);
}
