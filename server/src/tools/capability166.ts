// loop166 capability batch: fishing_calc — deterministic
// fishing-trip quantities （钓鱼计算 饵料用量 一次用多少克饵料
// 要几包 鱼线用量 一副线组多少米要几盘 小件用量 一趟用几个
// 钩坠要几包 垂钓时长 几个钓点每点几分钟共多久 频次排期
// 每隔几天去一次 钓鱼支出 每月钓鱼多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 196-tool catalog covers laundry/cleaning/home-
// renovation/garden/pet/sewing/camping/moving/wedding/travel/baby
// quantities, but nothing does fishing quantities: grep
// fishing_calc/钓鱼计算 in every tool source hits nothing
// (camping_calc does camp quantities, pet_calc does pet label
// amounts, aquarium_calc does tank quantities).
// "一次用 150 克饵料、去 18 次、一包 500 克 20 块、家里还剩
// 300 克，要买几包多少钱" / "一副线组 80 米、共 6 副、一盘
// 150 米 45 块、家里还剩 100 米，要买几盘多少钱" / "一趟用
// 4 个小件、去 25 趟、一包 20 个 9 块、家里还剩 15 个，要买
// 几包多少钱" / "4 个钓点每点 45 分钟、3 个人轮、每周去
// 2 轮，共多久每人多少" / "每隔 6 天去一次、算 40 天、一次
// 240 分钟一次 120 块，共几次多久多少钱" / "饵料每月 60
// 渔具每月 90 路费每月 150 其他每月 25、一次花 400、算 8 个
// 月共多少" fall back to the model doing multiply-add-divide
// arithmetic in its head, where one slip is a pack or a spool short.
// Rules (stated in results): NO bait amount, line length, tackle
// use, fishing time, frequency, price, customary spend, catch
// expectation or any fishing regulation/limit is built in — every
// gram/metre/unit/spot/minute/day/price figure is the user's
// (their own bait recipe, their own rig, their own count), never
// a fishing recommendation or a market/customary default looked
// up or assumed; a missing figure refuses instead of guessing one
// (a pack price without the pack grams/units, a spool price
// without the spool metres, and a per-day figure without the
// user's days-per-month all refuse or are stated uncalculated,
// never defaulted to 30 days). This tool does arithmetic on the
// user's figures only: it does not judge whether an amount is
// right, whether anything will be caught, or whether a trip is
// safe, allowed or proper, and says so. Units are named in the
// field and never converted silently (gramsPerSession grams,
// metersPerRig metres, minutesPerSpot minutes); grams to
// kilograms and minutes to hours are same-unit arithmetic, stated.
// Frequency counts the first time at the start and then every
// given interval, stated in the result. Unknown / credential-
// shaped / unrelated fields refuse by name (credential check via
// the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed,
// parameter errors never
// echo the raw string, names echo only in safe shape.
// Arithmetic only — no fishing advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt166(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef166 { zh: string; fields: string[] }
const OPS166: Record<string, OpDef166> = {
  bait: { zh: "饵料用量", fields: ["gramsPerSession", "sessions", "packGrams", "pricePerPack", "alreadyHaveGrams", "currency"] },
  line: { zh: "鱼线用量", fields: ["metersPerRig", "rigs", "spoolMeters", "pricePerSpool", "alreadyHaveMeters", "currency"] },
  tackle: { zh: "小件用量", fields: ["unitsPerTrip", "trips", "unitsPerPack", "pricePerPack", "alreadyHaveUnits", "currency"] },
  time: { zh: "垂钓时长", fields: ["spots", "minutesPerSpot", "people", "roundsPerWeek"] },
  frequency: { zh: "频次排期", fields: ["everyDays", "totalDays", "minutesPerTime", "pricePerTime", "currency"] },
  budget: { zh: "钓鱼支出", fields: ["months", "baitPerMonth", "gearPerMonth", "travelPerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth", "currency"] },
};
const OP_ALIAS166: Record<string, string> = {
  bait: "bait", "饵料用量": "bait", "饵料要几包": "bait", "一次多少克饵料": "bait",
  line: "line", "鱼线用量": "line", "鱼线要几盘": "line", "一副线组多少米": "line",
  tackle: "tackle", "小件用量": "tackle", "钩坠要几包": "tackle", "小件要多少": "tackle",
  time: "time", "垂钓时长": "time", "钓鱼共多久": "time", "几个钓点共多久": "time",
  frequency: "frequency", "频次排期": "frequency", "每隔几天去一次": "frequency", "这段时间去几次": "frequency",
  budget: "budget", "钓鱼支出": "budget", "每月钓鱼多少钱": "budget", "钓鱼共花多少": "budget",
};

const SPEC166: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  gramsPerSession: ["gramsPerSession", "一次用多少克饵料", "一次饵料克数"],
  sessions: ["sessions", "去几次", "次数"],
  packGrams: ["packGrams", "一包多少克", "一包克数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHaveGrams: ["alreadyHaveGrams", "家里还剩多少克", "现有克数"],
  metersPerRig: ["metersPerRig", "一副线组多少米", "一副多少米"],
  rigs: ["rigs", "几副线组", "线组副数"],
  spoolMeters: ["spoolMeters", "一盘多少米", "一盘米数"],
  pricePerSpool: ["pricePerSpool", "一盘多少钱", "每盘价格"],
  alreadyHaveMeters: ["alreadyHaveMeters", "家里还剩多少米", "现有米数"],
  unitsPerTrip: ["unitsPerTrip", "一趟用几个", "一趟小件个数"],
  trips: ["trips", "去几趟", "趟数"],
  unitsPerPack: ["unitsPerPack", "一包几个", "一包个数"],
  alreadyHaveUnits: ["alreadyHaveUnits", "家里还剩几个", "现有个数"],
  spots: ["spots", "几个钓点", "钓点数"],
  minutesPerSpot: ["minutesPerSpot", "每点几分钟", "一个钓点几分钟"],
  people: ["people", "几个人轮", "人数"],
  roundsPerWeek: ["roundsPerWeek", "每周去几轮", "一周几轮"],
  everyDays: ["everyDays", "每隔几天一次", "间隔天数"],
  totalDays: ["totalDays", "一共算几天", "总天数"],
  minutesPerTime: ["minutesPerTime", "一次多少分钟", "每次几分钟"],
  pricePerTime: ["pricePerTime", "一次多少钱", "每次价格"],
  months: ["months", "月数", "算几个月"],
  baitPerMonth: ["baitPerMonth", "饵料每月多少钱", "饵料月支出"],
  gearPerMonth: ["gearPerMonth", "渔具每月多少钱", "渔具月支出"],
  travelPerMonth: ["travelPerMonth", "路费每月多少钱", "路费月支出"],
  otherPerMonth: ["otherPerMonth", "其他每月多少钱", "其他月支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  daysPerMonth: ["daysPerMonth", "每月按几天", "一个月几天"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability166Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const fishingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC166, "fishing_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC166, name, "fishing_calc", "json");
    const present = Object.keys(SPEC166).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS166[key] ?? OP_ALIAS166[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS166).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (camp quantities are camping_calc, pet label amounts are pet_calc, tank quantities are aquarium_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("gramsPerSession", "sessions", "packGrams", "alreadyHaveGrams") && subset(OPS166.bait!.fields)) op = "bait";
      else if (has("metersPerRig", "rigs", "spoolMeters", "pricePerSpool", "alreadyHaveMeters") && subset(OPS166.line!.fields)) op = "line";
      else if (has("unitsPerTrip", "trips", "unitsPerPack", "alreadyHaveUnits") && subset(OPS166.tackle!.fields)) op = "tackle";
      else if (has("spots", "minutesPerSpot", "roundsPerWeek") && subset(OPS166.time!.fields)) op = "time";
      else if (has("everyDays", "totalDays", "minutesPerTime", "pricePerTime") && subset(OPS166.frequency!.fields)) op = "frequency";
      else if (has("months", "baitPerMonth", "gearPerMonth", "travelPerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth") && subset(OPS166.budget!.fields)) op = "budget";
      if (!op)
        bad(`fishing_calc needs op （类型，如 饵料用量/鱼线用量/小件用量/垂钓时长/频次排期/钓鱼支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS166[op!]!.zh}）`;
    }
    const def = OPS166[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt166(n)}; nothing was done`);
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

    /* shared pack/spool arithmetic: total vs stock at home vs
       pack size (rounded up) vs pack price; nothing built in */
    const packCalc = (o: {
      total: number; already: number | undefined; packSize: number | undefined;
      price: number | undefined; unitZh: string; packZh: string;
      perDivisor: number; perZh: string;
      keys: { need: string; exact: string; needed: string; leftover: string; costPer: string };
    }): { extra: Record<string, unknown>; text: string } => {
      const needToBuy = Math.max(o.total - (o.already ?? 0), 0);
      const extra: Record<string, unknown> = { [o.keys.need]: needToBuy };
      if (o.packSize === undefined) {
        return { extra, text: o.already !== undefined
          ? `；家里按你给的还剩 ${fmt166(o.already)} ${o.unitZh}，还差约 ${fmt166(needToBuy)} ${o.unitZh}（未给一${o.packZh}多少${o.unitZh}，要几${o.packZh}未算并明说）`
          : `（未给一${o.packZh}多少${o.unitZh}，要几${o.packZh}未算并明说）` };
      }
      const exact = needToBuy / o.packSize;
      const needed = Math.ceil(exact);
      const leftover = finite((o.already ?? 0) + needed * o.packSize - o.total,
        "packs and amounts");
      Object.assign(extra, { [o.keys.exact]: exact, [o.keys.needed]: needed,
        [o.keys.leftover]: leftover });
      let text = `；按你给的一${o.packZh} ${fmt166(o.packSize)} ${o.unitZh}，${o.already !== undefined ? `家里还剩 ${fmt166(o.already)} ${o.unitZh}、还要备约 ${fmt166(needToBuy)} ${o.unitZh}，` : `未给家里还剩多少${o.unitZh}、按全部要新备算并明说，`}约合 ${fmt166(exact)} ${o.packZh}，要买 ${needed} ${o.packZh}（向上取整），备齐后约剩 ${fmt166(leftover)} ${o.unitZh}`;
      if (o.price !== undefined) {
        const cost = finite(needed * o.price, "packs and price");
        Object.assign(extra, { cost, [o.keys.costPer]: cost / o.perDivisor });
        text += `；按你给的一${o.packZh} ${toolMoneyText(o.price, cur)}，${needed} ${o.packZh}共 ${toolMoneyText(cost, cur)}（摊到${o.perZh}约 ${toolMoneyText(cost / o.perDivisor, cur)}）`;
      } else {
        text += `（未给一${o.packZh}多少钱，共多少钱未算并明说）`;
      }
      return { extra, text };
    };

    switch (op) {
      case "bait": {
        need(["gramsPerSession", "sessions"], "一次用多少克饵料+去几次");
        const gramsPerSession = posOf("gramsPerSession", "一次用多少克饵料", 1e12);
        const sessions = intOf("sessions", "去几次", 1, 1e9);
        if (field("pricePerPack") !== undefined && field("packGrams") === undefined)
          bad(`pricePerPack + packGrams （一包多少钱+一包多少克） go together — how many grams a pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const packGrams = optPos("packGrams", "一包多少克", 1e12);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHaveGrams = field("alreadyHaveGrams") === undefined ? undefined
          : ranged("alreadyHaveGrams", "家里还剩多少克", 0, 1e12);
        const totalGrams = finite(gramsPerSession * sessions, "grams and sessions");
        const pk = packCalc({ total: totalGrams, already: alreadyHaveGrams,
          packSize: packGrams, price: pricePerPack, unitZh: "克", packZh: "包",
          perDivisor: sessions, perZh: "每次",
          keys: { need: "needToBuyGrams", exact: "packsExact", needed: "packsNeeded",
            leftover: "leftoverGrams", costPer: "costPerSession" } });
        Object.assign(details, { gramsPerSession, sessions, totalGrams,
          totalKilograms: totalGrams / 1000,
          ...(packGrams !== undefined ? { packGrams } : {}),
          ...(pricePerPack !== undefined ? { pricePerPack } : {}),
          ...(alreadyHaveGrams !== undefined ? { alreadyHaveGrams } : {}),
          ...pk.extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一次用 ${fmt166(gramsPerSession)} 克饵料、共 ${sessions} 次：共约 ${fmt166(totalGrams)} 克（约 ${fmt166(totalGrams / 1000)} 千克，克换千克是同单位直算）${pk.text}`);
        lines.push("（一次用多少克饵料、去几次、一包多少克多少钱、家里还剩多少克都由你给，不内置任何饵料用量或价表；用得对不对、能不能上鱼不判断）");
        break;
      }
      case "line": {
        need(["metersPerRig", "rigs"], "一副线组多少米+几副线组");
        const metersPerRig = posOf("metersPerRig", "一副线组多少米", 1e12);
        const rigs = intOf("rigs", "几副线组", 1, 1e9);
        if (field("pricePerSpool") !== undefined && field("spoolMeters") === undefined)
          bad(`pricePerSpool + spoolMeters （一盘多少钱+一盘多少米） go together — how many metres a spool holds is yours to give and no spool size is built in or guessed; nothing was done`);
        const spoolMeters = optPos("spoolMeters", "一盘多少米", 1e12);
        const pricePerSpool = optRanged("pricePerSpool", "一盘多少钱", 0, 1e12);
        const alreadyHaveMeters = field("alreadyHaveMeters") === undefined ? undefined
          : ranged("alreadyHaveMeters", "家里还剩多少米", 0, 1e12);
        const totalMeters = finite(metersPerRig * rigs, "metres and rigs");
        const pk = packCalc({ total: totalMeters, already: alreadyHaveMeters,
          packSize: spoolMeters, price: pricePerSpool, unitZh: "米", packZh: "盘",
          perDivisor: rigs, perZh: "每副",
          keys: { need: "needToBuyMeters", exact: "spoolsExact", needed: "spoolsNeeded",
            leftover: "leftoverMeters", costPer: "costPerRig" } });
        Object.assign(details, { metersPerRig, rigs, totalMeters,
          ...(spoolMeters !== undefined ? { spoolMeters } : {}),
          ...(pricePerSpool !== undefined ? { pricePerSpool } : {}),
          ...(alreadyHaveMeters !== undefined ? { alreadyHaveMeters } : {}),
          ...pk.extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一副线组 ${fmt166(metersPerRig)} 米、共 ${rigs} 副：共约 ${fmt166(totalMeters)} 米${pk.text}`);
        lines.push("（一副线组多少米、几副、一盘多少米多少钱、家里还剩多少米都由你给，不内置任何线长或价表；线够不够强、合不合规不判断）");
        break;
      }
      case "tackle": {
        need(["unitsPerTrip", "trips"], "一趟用几个+去几趟");
        const unitsPerTrip = posOf("unitsPerTrip", "一趟用几个", 1e12);
        const trips = intOf("trips", "去几趟", 1, 1e9);
        if (field("pricePerPack") !== undefined && field("unitsPerPack") === undefined)
          bad(`pricePerPack + unitsPerPack （一包多少钱+一包几个） go together — how many units a pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const unitsPerPack = optPos("unitsPerPack", "一包几个", 1e12);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHaveUnits = field("alreadyHaveUnits") === undefined ? undefined
          : ranged("alreadyHaveUnits", "家里还剩几个", 0, 1e12);
        const totalUnits = finite(unitsPerTrip * trips, "units and trips");
        const pk = packCalc({ total: totalUnits, already: alreadyHaveUnits,
          packSize: unitsPerPack, price: pricePerPack, unitZh: "个", packZh: "包",
          perDivisor: trips, perZh: "每趟",
          keys: { need: "needToBuyUnits", exact: "packsExact", needed: "packsNeeded",
            leftover: "leftoverUnits", costPer: "costPerTrip" } });
        Object.assign(details, { unitsPerTrip, trips, totalUnits,
          ...(unitsPerPack !== undefined ? { unitsPerPack } : {}),
          ...(pricePerPack !== undefined ? { pricePerPack } : {}),
          ...(alreadyHaveUnits !== undefined ? { alreadyHaveUnits } : {}),
          ...pk.extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一趟用 ${fmt166(unitsPerTrip)} 个、共 ${trips} 趟：共约 ${fmt166(totalUnits)} 个${pk.text}`);
        lines.push("（一趟用几个、去几趟、一包几个多少钱、家里还剩几个都由你给，不内置任何小件用量或价表；用得费不费、够不够不判断）");
        break;
      }
      case "time": {
        need(["spots", "minutesPerSpot"], "几个钓点+每点几分钟");
        const spots = intOf("spots", "几个钓点", 1, 1e9);
        const minutesPerSpot = posOf("minutesPerSpot", "每点几分钟", 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人轮", 1, 1e9);
        const roundsPerWeek = field("roundsPerWeek") === undefined ? undefined
          : intOf("roundsPerWeek", "每周去几轮", 1, 1e9);
        const minutesPerRound = finite(spots * minutesPerSpot, "spots and minutes");
        const extra: Record<string, unknown> = {};
        let peopleText = "（未给几个人轮，每人多少未算并明说）";
        if (people !== undefined) {
          Object.assign(extra, { people, minutesPerPersonPerRound: minutesPerRound / people });
          peopleText = `；按你给的 ${people} 个人平均轮，每人每轮约 ${fmt166(minutesPerRound / people)} 分钟`;
        }
        let weekText = "（未给每周去几轮，每周共多久未算并明说）";
        if (roundsPerWeek !== undefined) {
          const minutesPerWeek = finite(minutesPerRound * roundsPerWeek, "minutes and rounds");
          Object.assign(extra, { roundsPerWeek, minutesPerWeek, hoursPerWeek: minutesPerWeek / 60,
            ...(people !== undefined ? { minutesPerPersonPerWeek: minutesPerWeek / people } : {}) });
          weekText = `；按你给的每周 ${roundsPerWeek} 轮，每周共约 ${fmt166(minutesPerWeek)} 分钟（约 ${fmt166(minutesPerWeek / 60)} 小时）${people !== undefined ? `，每人每周约 ${fmt166(minutesPerWeek / people)} 分钟` : ""}`;
        }
        Object.assign(details, { spots, minutesPerSpot, minutesPerRound,
          hoursPerRound: minutesPerRound / 60, ...extra });
        lines.push(`按你给的 ${spots} 个钓点、每点 ${fmt166(minutesPerSpot)} 分钟：一轮共约 ${fmt166(minutesPerRound)} 分钟（约 ${fmt166(minutesPerRound / 60)} 小时，分钟换小时是同单位直算）${peopleText}${weekText}`);
        lines.push("（几个钓点、每点几分钟、几个人轮、每周几轮都由你给，不内置任何垂钓时长或频率；这样排合不合理、能不能上鱼不判断）");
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
          timeText = `；按你给的一次 ${fmt166(minutesPerTime)} 分钟，共约 ${fmt166(totalMinutes)} 分钟（约 ${fmt166(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`;
        }
        let costText = "（未给一次多少钱，共多少钱未算并明说）";
        if (pricePerTime !== undefined) {
          const cost = finite(timesNeeded * pricePerTime, "times and price");
          Object.assign(extra, { pricePerTime, cost, costPerDay: cost / totalDays });
          costText = `；按你给的一次 ${toolMoneyText(pricePerTime, cur)}，共 ${toolMoneyText(cost, cur)}（摊到每天约 ${toolMoneyText(cost / totalDays, cur)}）`;
        }
        Object.assign(details, { everyDays, totalDays, timesExact, timesNeeded,
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每隔 ${everyDays} 天去一次、算 ${totalDays} 天（按第一天先去一次、之后每隔这么多天算并明说）：约合 ${fmt166(timesExact)} 次，要去 ${timesNeeded} 次（向上取整）${timeText}${costText}`);
        lines.push("（每隔几天去一次、一共算几天、一次多少分钟多少钱都由你给，不内置任何垂钓频率或价表；这样勤不勤、值不值不判断）");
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
          { name: "baitPerMonth", zh: "饵料", totalKey: "baitTotal" },
          { name: "gearPerMonth", zh: "渔具", totalKey: "gearTotal" },
          { name: "travelPerMonth", zh: "路费", totalKey: "travelTotal" },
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
          bad(`op=budget （钓鱼支出） needs at least one of baitPerMonth/gearPerMonth/travelPerMonth/otherPerMonth/fixedTotal （饵料每月/渔具每月/路费每月/其他每月/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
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
    const footer = "（一次用多少克饵料、去几次、一包多少克多少钱、家里还剩多少克、一副线组多少米、几副、一盘多少米多少钱、家里还剩多少米、一趟用几个、去几趟、一包几个、家里还剩几个、几个钓点、每点几分钟、几个人轮、每周几轮、每隔几天去一次、一共算几天、一次多少分钟多少钱、每月各笔多少钱一律由你给，不内置任何饵料用量、线长、小件用量、垂钓时长、频率、价表、渔获预期或任何钓鱼规定限额；"
      + "单位都写在字段名里不偷换（克是克、千克是千克、米是米、个是个、分钟是分钟、天是天），克换千克、分钟换小时是同单位直算；只算数，不判断用得对不对、能不能上鱼或安不安全合不合规；露营是 camping_calc、宠物标签量是 pet_calc、水族箱是 aquarium_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "fishing_calc",
    description: "Deterministic fishing-trip quantities — never work out multiply-add-divide arithmetic in your head （钓鱼计算 饵料用量 一次用多少克饵料要几包 鱼线用量 一副线组多少米要几盘 小件用量 一趟用几个钩坠要几包 垂钓时长 几个钓点每点几分钟共多久 频次排期 每隔几天去一次 钓鱼支出 每月钓鱼多少钱）. No bait amount, line length, tackle use, fishing time, frequency, price, customary spend, catch expectation or any fishing regulation/limit built in: every gram/metre/unit/spot/minute/day/price figure is the user's, and a missing figure refuses instead of guessing (pack price without pack grams/units and spool price without spool metres refuse, per-day without the user's days-per-month is stated uncalculated, never defaulted to 30). Arithmetic on the user's figures only — whether an amount is right, whether anything will be caught, or whether a trip is safe, allowed or proper is not judged. Units are named in the field (gramsPerSession grams, metersPerRig metres, minutesPerSpot minutes); grams to kilograms and minutes to hours are same-unit arithmetic. Frequency counts the first time at the start and then every given interval, stated. op=bait gramsPerSession+sessions (user-given, required) (+packGrams, +pricePerPack with packGrams, +alreadyHaveGrams) -> total grams and kilograms, still to buy, packs exact/needed rounded up, leftover and cost. op=line metersPerRig+rigs (user-given, required) (+spoolMeters, +pricePerSpool with spoolMeters, +alreadyHaveMeters) -> total metres, still to buy, spools exact/needed rounded up, leftover and cost. op=tackle unitsPerTrip+trips (user-given, required) (+unitsPerPack, +pricePerPack with unitsPerPack, +alreadyHaveUnits) -> total units, still to buy, packs exact/needed rounded up, leftover and cost. op=time spots+minutesPerSpot (user-given, required) (+people, +roundsPerWeek) -> minutes and hours per round, per-person split and weekly minutes. op=frequency everyDays+totalDays (user-given, required) (+minutesPerTime, +pricePerTime) -> times exact/needed rounded up, total minutes and cost. op=budget months plus at least one of baitPerMonth/gearPerMonth/travelPerMonth/otherPerMonth/fixedTotal (+daysPerMonth) -> part subtotals, total, per month and per day. Missing op inferred only from an unambiguous field set. Camping camping_calc, pet pet_calc, aquarium aquarium_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC166).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "bait 饵料用量， line 鱼线用量， tackle 小件用量， time 垂钓时长， frequency 频次排期， budget 钓鱼支出 (inferred from an unambiguous field set only)",
            gramsPerSession: "bait grams used per session （一次用多少克饵料， user-given) for op=bait; never built in",
            sessions: "number of fishing sessions （去几次） for op=bait",
            packGrams: "grams per bait pack （一包多少克， user-given) for op=bait; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=bait/tackle; needs packGrams or unitsPerPack",
            alreadyHaveGrams: "bait grams already at home （家里还剩多少克， user-given) for op=bait",
            metersPerRig: "line metres per rig （一副线组多少米， user-given) for op=line; never built in",
            rigs: "number of rigs （几副线组， user-given) for op=line",
            spoolMeters: "metres per spool （一盘多少米， user-given) for op=line; never built in",
            pricePerSpool: "price per spool （一盘多少钱， user-given) for op=line; needs spoolMeters",
            alreadyHaveMeters: "line metres already at home （家里还剩多少米， user-given) for op=line",
            unitsPerTrip: "tackle units used per trip （一趟用几个， user-given) for op=tackle; never built in",
            trips: "number of trips （去几趟） for op=tackle",
            unitsPerPack: "units per pack （一包几个， user-given) for op=tackle; never built in",
            alreadyHaveUnits: "tackle units already at home （家里还剩几个， user-given) for op=tackle",
            spots: "number of fishing spots （几个钓点， user-given) for op=time",
            minutesPerSpot: "minutes per spot （每点几分钟， user-given) for op=time; never built in",
            people: "people taking turns （几个人轮， user-given) for op=time",
            roundsPerWeek: "fishing rounds per week （每周去几轮， user-given) for op=time; never built in",
            everyDays: "days between trips （每隔几天一次， user-given) for op=frequency; never built in",
            totalDays: "total days counted （一共算几天， user-given) for op=frequency",
            minutesPerTime: "minutes per trip （一次多少分钟， user-given) for op=frequency; never built in",
            pricePerTime: "price per trip （一次多少钱， user-given) for op=frequency",
            months: "number of months （月数） for op=budget",
            baitPerMonth: "bait spend per month （饵料每月多少钱， user-given) for op=budget; never built in",
            gearPerMonth: "gear spend per month （渔具每月多少钱， user-given) for op=budget; never built in",
            travelPerMonth: "travel spend per month （路费每月多少钱， user-given) for op=budget; never built in",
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
  }, fishingCalc);
}
