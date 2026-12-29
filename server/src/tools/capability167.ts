// loop167 capability batch: cycling_calc — deterministic cycling
// quantities （骑行计算 路线时长 多少公里时速多少共多久 备件用量
// 一次骑用几个备件要几包 链条里程 一条链条骑多少公里要几条
// 齿比展开 牙盘飞轮齿数轮周长踏频算速度 周计划 每周几次每次
// 多少公里算几周 骑行支出 每月骑行多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 197-tool catalog covers fishing/camping/pet/
// garden/sewing/laundry/cleaning quantities and pace_calc does
// running pace, but nothing does cycling quantities: grep
// cycling_calc/骑行计算 in every tool source hits nothing
// (fishing_calc does fishing quantities, camping_calc camp
// quantities, pace_calc pace only).
// "路线 60 公里、时速 20 公里、停 3 次每次 10 分钟，共多久" /
// "一次骑用 2 个备件、骑 18 次、一包 10 个 15 块、家里还剩
// 6 个，要买几包多少钱" / "一共骑 9000 公里、一条链条骑
// 3000 公里、一条 120 块、家里还有 1 条，要买几条多少钱" /
// "牙盘 44 齿、飞轮 11 齿、轮周长 2.1 米、踏频每分钟 80 转，
// 一脚蹬多远时速多少" / "每周骑 3 次、每次 40 公里每次
// 90 分钟、算 12 周，共几次多少公里多久" / "保养每月 50
// 装备每月 80 路费每月 30 其他每月 20、一次花 600、算 8 个
// 月共多少" fall back to the model doing multiply-add-divide
// arithmetic in its head, where one slip is a pack or a chain short.
// Rules (stated in results): NO speed, stop count, spare use,
// chain life, gearing, wheel size, cadence, weekly frequency,
// price, customary spend or any cycling regulation/limit is
// built in — every kilometre/hour/unit/tooth/metre/minute/price
// figure is the user's (their own route, their own count, their
// own measured wheel), never a cycling recommendation or a
// market/customary default looked up or assumed; a missing
// figure refuses instead of guessing one (a pack price without
// the pack units, stops without minutes per stop or the reverse,
// and a per-day figure without the user's days-per-month all
// refuse or are stated uncalculated, never defaulted to 30
// days). This tool does arithmetic on the user's figures only:
// it does not judge whether a speed or amount is right, whether
// a route is safe, allowed or proper, and says so. Units are
// named in the field and never converted silently (distanceKm
// kilometres, speedKmh kilometres per hour,
// wheelCircumferenceMeters metres); minutes to hours is
// same-unit arithmetic, stated. Unknown / credential-shaped /
// unrelated fields refuse by name (credential check via the D85
// toolSpecGuard core, which reads the credential-field leaf),
// credential values never echoed, parameter errors never echo
// the raw string, names echo only in safe shape.
// Arithmetic only — no cycling advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt167(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef167 { zh: string; fields: string[] }
const OPS167: Record<string, OpDef167> = {
  route: { zh: "路线时长", fields: ["distanceKm", "speedKmh", "stops", "minutesPerStop"] },
  supplies: { zh: "备件用量", fields: ["unitsPerRide", "rides", "unitsPerPack", "pricePerPack", "alreadyHaveUnits", "currency"] },
  chain: { zh: "链条里程", fields: ["totalKm", "kmPerChain", "pricePerChain", "chainsAtHome", "currency"] },
  gear: { zh: "齿比展开", fields: ["chainringTeeth", "cogTeeth", "wheelCircumferenceMeters", "cadenceRpm"] },
  weekly: { zh: "周计划", fields: ["ridesPerWeek", "kmPerRide", "weeks", "minutesPerRide"] },
  budget: { zh: "骑行支出", fields: ["months", "maintenancePerMonth", "gearPerMonth", "travelPerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth", "currency"] },
};
const OP_ALIAS167: Record<string, string> = {
  route: "route", "路线时长": "route", "骑行共多久": "route", "多少公里时速多少共多久": "route",
  supplies: "supplies", "备件用量": "supplies", "备件要几包": "supplies", "一次骑用几个备件": "supplies",
  chain: "chain", "链条里程": "chain", "链条要几条": "chain", "一条链条骑多少公里": "chain",
  gear: "gear", "齿比展开": "gear", "一脚蹬多远": "gear", "齿比算速度": "gear",
  weekly: "weekly", "周计划": "weekly", "每周骑几次共多少公里": "weekly", "几周共骑多少": "weekly",
  budget: "budget", "骑行支出": "budget", "每月骑行多少钱": "budget", "骑行共花多少": "budget",
};

const SPEC167: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  distanceKm: ["distanceKm", "路线多少公里", "距离公里"],
  speedKmh: ["speedKmh", "时速多少公里", "每小时多少公里"],
  stops: ["stops", "停几次", "休息次数"],
  minutesPerStop: ["minutesPerStop", "每次停几分钟", "一停几分钟"],
  unitsPerRide: ["unitsPerRide", "一次骑用几个", "一次备件个数"],
  rides: ["rides", "骑几次", "次数"],
  unitsPerPack: ["unitsPerPack", "一包几个", "一包个数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHaveUnits: ["alreadyHaveUnits", "家里还剩几个", "现有个数"],
  totalKm: ["totalKm", "一共骑多少公里", "总公里数"],
  kmPerChain: ["kmPerChain", "一条链条骑多少公里", "一条链条公里数"],
  pricePerChain: ["pricePerChain", "一条链条多少钱", "每条链条价格"],
  chainsAtHome: ["chainsAtHome", "家里还有几条链条", "现有链条条数"],
  chainringTeeth: ["chainringTeeth", "牙盘多少齿", "牙盘齿数"],
  cogTeeth: ["cogTeeth", "飞轮多少齿", "飞轮齿数"],
  wheelCircumferenceMeters: ["wheelCircumferenceMeters", "轮周长多少米", "轮子周长米"],
  cadenceRpm: ["cadenceRpm", "踏频每分钟几转", "每分钟踏频"],
  ridesPerWeek: ["ridesPerWeek", "每周骑几次", "一周几次"],
  kmPerRide: ["kmPerRide", "每次骑多少公里", "一次公里数"],
  weeks: ["weeks", "算几周", "周数"],
  minutesPerRide: ["minutesPerRide", "每次骑几分钟", "一次多少分钟"],
  months: ["months", "月数", "算几个月"],
  maintenancePerMonth: ["maintenancePerMonth", "保养每月多少钱", "保养月支出"],
  gearPerMonth: ["gearPerMonth", "装备每月多少钱", "装备月支出"],
  travelPerMonth: ["travelPerMonth", "路费每月多少钱", "路费月支出"],
  otherPerMonth: ["otherPerMonth", "其他每月多少钱", "其他月支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  daysPerMonth: ["daysPerMonth", "每月按几天", "一个月几天"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability167Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const cyclingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC167, "cycling_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC167, name, "cycling_calc", "json");
    const present = Object.keys(SPEC167).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS167[key] ?? OP_ALIAS167[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS167).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (fishing quantities are fishing_calc, camp quantities are camping_calc, running pace is pace_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("distanceKm", "speedKmh", "stops", "minutesPerStop") && subset(OPS167.route!.fields)) op = "route";
      else if (has("unitsPerRide", "rides", "unitsPerPack", "alreadyHaveUnits") && subset(OPS167.supplies!.fields)) op = "supplies";
      else if (has("totalKm", "kmPerChain", "pricePerChain", "chainsAtHome") && subset(OPS167.chain!.fields)) op = "chain";
      else if (has("chainringTeeth", "cogTeeth", "wheelCircumferenceMeters", "cadenceRpm") && subset(OPS167.gear!.fields)) op = "gear";
      else if (has("ridesPerWeek", "kmPerRide", "weeks", "minutesPerRide") && subset(OPS167.weekly!.fields)) op = "weekly";
      else if (has("months", "maintenancePerMonth", "gearPerMonth", "travelPerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth") && subset(OPS167.budget!.fields)) op = "budget";
      if (!op)
        bad(`cycling_calc needs op （类型，如 路线时长/备件用量/链条里程/齿比展开/周计划/骑行支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS167[op!]!.zh}）`;
    }
    const def = OPS167[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt167(n)}; nothing was done`);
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
      case "route": {
        need(["distanceKm", "speedKmh"], "路线多少公里+时速多少公里");
        const distanceKm = posOf("distanceKm", "路线多少公里", 1e12);
        const speedKmh = posOf("speedKmh", "时速多少公里", 1e9);
        if ((field("stops") === undefined) !== (field("minutesPerStop") === undefined))
          bad(`stops + minutesPerStop （停几次+每次停几分钟） go together — how often and how long you stop is yours to give and no stop pattern is built in or guessed; nothing was done`);
        const stops = field("stops") === undefined ? undefined
          : intOf("stops", "停几次", 0, 1e9);
        const minutesPerStop = optPos("minutesPerStop", "每次停几分钟", 1e9);
        const ridingMinutes = finite(distanceKm / speedKmh * 60, "distance and speed");
        const stopMinutes = stops !== undefined && minutesPerStop !== undefined
          ? finite(stops * minutesPerStop, "stops and minutes") : undefined;
        const totalMinutes = finite(ridingMinutes + (stopMinutes ?? 0), "route minutes");
        Object.assign(details, { distanceKm, speedKmh, ridingMinutes,
          ridingHours: ridingMinutes / 60,
          ...(stops !== undefined ? { stops, minutesPerStop, stopMinutes } : {}),
          totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的路线 ${fmt167(distanceKm)} 公里、时速 ${fmt167(speedKmh)} 公里：骑行约 ${fmt167(ridingMinutes)} 分钟（约 ${fmt167(ridingMinutes / 60)} 小时，分钟换小时是同单位直算）${stops !== undefined ? `；按你给的停 ${stops} 次、每次 ${fmt167(minutesPerStop!)} 分钟，停留共约 ${fmt167(stopMinutes!)} 分钟，全程共约 ${fmt167(totalMinutes)} 分钟（约 ${fmt167(totalMinutes / 60)} 小时）` : "（未给停几次每次几分钟，停留未算、全程只算骑行并明说）"}`);
        lines.push("（路线多少公里、时速多少、停几次每次几分钟都由你给，不内置任何速度或停留习惯；骑得快不快、安不安全合不合规不判断）");
        break;
      }
      case "supplies": {
        need(["unitsPerRide", "rides"], "一次骑用几个+骑几次");
        const unitsPerRide = posOf("unitsPerRide", "一次骑用几个", 1e12);
        const rides = intOf("rides", "骑几次", 1, 1e9);
        if (field("pricePerPack") !== undefined && field("unitsPerPack") === undefined)
          bad(`pricePerPack + unitsPerPack （一包多少钱+一包几个） go together — how many units a pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const unitsPerPack = optPos("unitsPerPack", "一包几个", 1e12);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHaveUnits = field("alreadyHaveUnits") === undefined ? undefined
          : ranged("alreadyHaveUnits", "家里还剩几个", 0, 1e12);
        const totalUnits = finite(unitsPerRide * rides, "units and rides");
        const needToBuyUnits = Math.max(totalUnits - (alreadyHaveUnits ?? 0), 0);
        const extra: Record<string, unknown> = { needToBuyUnits };
        let packText: string;
        if (unitsPerPack === undefined) {
          packText = alreadyHaveUnits !== undefined
            ? `；家里按你给的还剩 ${fmt167(alreadyHaveUnits)} 个，还差约 ${fmt167(needToBuyUnits)} 个（未给一包几个，要几包未算并明说）`
            : "（未给一包几个，要几包未算并明说）";
        } else {
          const packsExact = needToBuyUnits / unitsPerPack;
          const packsNeeded = Math.ceil(packsExact);
          const leftoverUnits = finite((alreadyHaveUnits ?? 0) + packsNeeded * unitsPerPack - totalUnits,
            "packs and amounts");
          Object.assign(extra, { packsExact, packsNeeded, leftoverUnits });
          packText = `；按你给的一包 ${fmt167(unitsPerPack)} 个，${alreadyHaveUnits !== undefined ? `家里还剩 ${fmt167(alreadyHaveUnits)} 个、还要备约 ${fmt167(needToBuyUnits)} 个，` : "未给家里还剩几个、按全部要新备算并明说，"}约合 ${fmt167(packsExact)} 包，要买 ${packsNeeded} 包（向上取整），备齐后约剩 ${fmt167(leftoverUnits)} 个`;
          if (pricePerPack !== undefined) {
            const cost = finite(packsNeeded * pricePerPack, "packs and price");
            Object.assign(extra, { cost, costPerRide: cost / rides });
            packText += `；按你给的一包 ${toolMoneyText(pricePerPack, cur)}，${packsNeeded} 包共 ${toolMoneyText(cost, cur)}（摊到每次约 ${toolMoneyText(cost / rides, cur)}）`;
          } else {
            packText += "（未给一包多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { unitsPerRide, rides, totalUnits,
          ...(unitsPerPack !== undefined ? { unitsPerPack } : {}),
          ...(pricePerPack !== undefined ? { pricePerPack } : {}),
          ...(alreadyHaveUnits !== undefined ? { alreadyHaveUnits } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一次骑用 ${fmt167(unitsPerRide)} 个、共 ${rides} 次：共约 ${fmt167(totalUnits)} 个${packText}`);
        lines.push("（一次骑用几个、骑几次、一包几个多少钱、家里还剩几个都由你给，不内置任何备件用量或价表；用得费不费、够不够不判断）");
        break;
      }
      case "chain": {
        need(["totalKm", "kmPerChain"], "一共骑多少公里+一条链条骑多少公里");
        const totalKm = posOf("totalKm", "一共骑多少公里", 1e12);
        const kmPerChain = posOf("kmPerChain", "一条链条骑多少公里", 1e12);
        const pricePerChain = optRanged("pricePerChain", "一条链条多少钱", 0, 1e12);
        const chainsAtHome = field("chainsAtHome") === undefined ? undefined
          : intOf("chainsAtHome", "家里还有几条链条", 0, 1e9);
        const chainsExact = totalKm / kmPerChain;
        const chainsNeededTotal = Math.ceil(chainsExact);
        const chainsToBuy = Math.max(chainsNeededTotal - (chainsAtHome ?? 0), 0);
        const spareKm = finite(chainsNeededTotal * kmPerChain - totalKm, "chains and kilometres");
        const extra: Record<string, unknown> = {};
        let costText = "（未给一条链条多少钱，共多少钱未算并明说）";
        if (pricePerChain !== undefined) {
          const cost = finite(chainsToBuy * pricePerChain, "chains and price");
          Object.assign(extra, { pricePerChain, cost, costPerKm: cost / totalKm });
          costText = `；按你给的一条 ${toolMoneyText(pricePerChain, cur)}，要买的 ${chainsToBuy} 条共 ${toolMoneyText(cost, cur)}（摊到每公里约 ${toolMoneyText(cost / totalKm, cur)}）`;
        }
        Object.assign(details, { totalKm, kmPerChain, chainsExact, chainsNeededTotal,
          ...(chainsAtHome !== undefined ? { chainsAtHome } : {}),
          chainsToBuy, spareKm, ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一共骑 ${fmt167(totalKm)} 公里、一条链条骑 ${fmt167(kmPerChain)} 公里：约合 ${fmt167(chainsExact)} 条，一共要 ${chainsNeededTotal} 条（向上取整）${chainsAtHome !== undefined ? `，家里按你给的还有 ${chainsAtHome} 条，还要买 ${chainsToBuy} 条` : `（未给家里还有几条、按全部要新买算并明说，要买 ${chainsToBuy} 条）`}，备齐后约多出 ${fmt167(spareKm)} 公里的链条里程${costText}`);
        lines.push("（一共骑多少公里、一条链条骑多少公里多少钱、家里还有几条都由你给，不内置任何链条寿命或价表；链条该不该换、安不安全不判断）");
        break;
      }
      case "gear": {
        need(["chainringTeeth", "cogTeeth", "wheelCircumferenceMeters"], "牙盘多少齿+飞轮多少齿+轮周长多少米");
        const chainringTeeth = intOf("chainringTeeth", "牙盘多少齿", 1, 1e6);
        const cogTeeth = intOf("cogTeeth", "飞轮多少齿", 1, 1e6);
        const wheelCircumferenceMeters = posOf("wheelCircumferenceMeters", "轮周长多少米", 1e6);
        const cadenceRpm = optPos("cadenceRpm", "踏频每分钟几转", 1e6);
        const gearRatio = chainringTeeth / cogTeeth;
        const metersPerTurn = finite(gearRatio * wheelCircumferenceMeters, "ratio and wheel");
        const extra: Record<string, unknown> = {};
        let speedText = "（未给踏频每分钟几转，时速未算并明说）";
        if (cadenceRpm !== undefined) {
          const speedKmh = finite(metersPerTurn * cadenceRpm * 60 / 1000, "turns and cadence");
          Object.assign(extra, { cadenceRpm, speedKmh });
          speedText = `；按你给的踏频每分钟 ${fmt167(cadenceRpm)} 转，时速约 ${fmt167(speedKmh)} 公里`;
        }
        Object.assign(details, { chainringTeeth, cogTeeth, wheelCircumferenceMeters,
          gearRatio, metersPerTurn, ...extra });
        lines.push(`按你给的牙盘 ${chainringTeeth} 齿、飞轮 ${cogTeeth} 齿、轮周长 ${fmt167(wheelCircumferenceMeters)} 米：齿比约 ${fmt167(gearRatio)}，蹬一圈约走 ${fmt167(metersPerTurn)} 米${speedText}`);
        lines.push("（牙盘飞轮齿数、轮周长、踏频都由你给，不内置任何轮径周长或齿比；这样配重不重、合不合适不判断）");
        break;
      }
      case "weekly": {
        need(["ridesPerWeek", "kmPerRide", "weeks"], "每周骑几次+每次骑多少公里+算几周");
        const ridesPerWeek = intOf("ridesPerWeek", "每周骑几次", 1, 1e9);
        const kmPerRide = posOf("kmPerRide", "每次骑多少公里", 1e12);
        const weeks = intOf("weeks", "算几周", 1, 1e9);
        const minutesPerRide = optPos("minutesPerRide", "每次骑几分钟", 1e9);
        const totalRides = finite(ridesPerWeek * weeks, "rides and weeks");
        const kmPerWeek = finite(ridesPerWeek * kmPerRide, "rides and kilometres");
        const totalKm = finite(totalRides * kmPerRide, "rides and kilometres");
        const extra: Record<string, unknown> = {};
        let timeText = "（未给每次骑几分钟，共多久未算并明说）";
        if (minutesPerRide !== undefined) {
          const minutesPerWeek = finite(ridesPerWeek * minutesPerRide, "rides and minutes");
          const totalMinutes = finite(totalRides * minutesPerRide, "rides and minutes");
          Object.assign(extra, { minutesPerRide, minutesPerWeek, totalMinutes,
            totalHours: totalMinutes / 60 });
          timeText = `；按你给的每次 ${fmt167(minutesPerRide)} 分钟，每周共约 ${fmt167(minutesPerWeek)} 分钟，${weeks} 周共约 ${fmt167(totalMinutes)} 分钟（约 ${fmt167(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`;
        }
        Object.assign(details, { ridesPerWeek, kmPerRide, weeks, totalRides,
          kmPerWeek, totalKm, ...extra });
        lines.push(`按你给的每周骑 ${ridesPerWeek} 次、每次 ${fmt167(kmPerRide)} 公里、算 ${weeks} 周：每周约 ${fmt167(kmPerWeek)} 公里，共 ${fmt167(totalRides)} 次、约 ${fmt167(totalKm)} 公里${timeText}`);
        lines.push("（每周骑几次、每次多少公里几分钟、算几周都由你给，不内置任何骑行频率或里程；这样排勤不勤、够不够不判断）");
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
          { name: "maintenancePerMonth", zh: "保养", totalKey: "maintenanceTotal" },
          { name: "gearPerMonth", zh: "装备", totalKey: "gearTotal" },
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
          bad(`op=budget （骑行支出） needs at least one of maintenancePerMonth/gearPerMonth/travelPerMonth/otherPerMonth/fixedTotal （保养每月/装备每月/路费每月/其他每月/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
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
    const footer = "（路线多少公里、时速多少、停几次每次几分钟、一次骑用几个、骑几次、一包几个多少钱、家里还剩几个、一共骑多少公里、一条链条骑多少公里多少钱、家里还有几条、牙盘飞轮齿数、轮周长、踏频、每周骑几次、每次多少公里几分钟、算几周、每月各笔多少钱一律由你给，不内置任何速度、停留习惯、备件用量、链条寿命、齿比、轮周长、踏频、骑行频率、价表或任何骑行规定限额；"
      + "单位都写在字段名里不偷换（公里是公里、时速是公里每小时、米是米、个是个、分钟是分钟、周是周），分钟换小时是同单位直算；只算数，不判断骑得对不对或安不安全合不合规；钓鱼是 fishing_calc、露营是 camping_calc、跑步配速是 pace_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "cycling_calc",
    description: "Deterministic cycling quantities — never work out multiply-add-divide arithmetic in your head （骑行计算 路线时长 多少公里时速多少共多久 备件用量 一次骑用几个备件要几包 链条里程 一条链条骑多少公里要几条 齿比展开 牙盘飞轮齿数轮周长踏频算速度 周计划 每周几次每次多少公里算几周 骑行支出 每月骑行多少钱）. No speed, stop pattern, spare use, chain life, gearing, wheel size, cadence, weekly frequency, price, customary spend or any cycling regulation/limit built in: every kilometre/hour/unit/tooth/metre/minute/price figure is the user's, and a missing figure refuses instead of guessing (pack price without pack units and stops without minutes per stop or the reverse refuse, per-day without the user's days-per-month is stated uncalculated, never defaulted to 30). Arithmetic on the user's figures only — whether a speed or amount is right, or whether a route is safe, allowed or proper is not judged. Units are named in the field (distanceKm kilometres, speedKmh kilometres per hour, wheelCircumferenceMeters metres); minutes to hours is same-unit arithmetic. op=route distanceKm+speedKmh (user-given, required) (+stops+minutesPerStop together) -> riding minutes and hours, stop minutes and total. op=supplies unitsPerRide+rides (user-given, required) (+unitsPerPack, +pricePerPack with unitsPerPack, +alreadyHaveUnits) -> total units, still to buy, packs exact/needed rounded up, leftover and cost. op=chain totalKm+kmPerChain (user-given, required) (+pricePerChain, +chainsAtHome) -> chains exact/needed total rounded up, chains to buy, spare kilometres and cost. op=gear chainringTeeth+cogTeeth+wheelCircumferenceMeters (user-given, required) (+cadenceRpm) -> gear ratio, metres per pedal turn and speed. op=weekly ridesPerWeek+kmPerRide+weeks (user-given, required) (+minutesPerRide) -> total rides, kilometres per week and total, weekly and total minutes. op=budget months plus at least one of maintenancePerMonth/gearPerMonth/travelPerMonth/otherPerMonth/fixedTotal (+daysPerMonth) -> part subtotals, total, per month and per day. Missing op inferred only from an unambiguous field set. Fishing fishing_calc, camping camping_calc, running pace pace_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC167).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "route 路线时长， supplies 备件用量， chain 链条里程， gear 齿比展开， weekly 周计划， budget 骑行支出 (inferred from an unambiguous field set only)",
            distanceKm: "route distance in kilometres （路线多少公里， user-given) for op=route; never built in",
            speedKmh: "speed in kilometres per hour （时速多少公里， user-given) for op=route; never built in",
            stops: "number of stops （停几次， user-given) for op=route; needs minutesPerStop",
            minutesPerStop: "minutes per stop （每次停几分钟， user-given) for op=route; needs stops",
            unitsPerRide: "spare units used per ride （一次骑用几个， user-given) for op=supplies; never built in",
            rides: "number of rides （骑几次） for op=supplies",
            unitsPerPack: "units per pack （一包几个， user-given) for op=supplies; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=supplies; needs unitsPerPack",
            alreadyHaveUnits: "spare units already at home （家里还剩几个， user-given) for op=supplies",
            totalKm: "total kilometres counted （一共骑多少公里， user-given) for op=chain",
            kmPerChain: "kilometres one chain lasts in the user's count （一条链条骑多少公里， user-given) for op=chain; never built in",
            pricePerChain: "price per chain （一条链条多少钱， user-given) for op=chain",
            chainsAtHome: "chains already at home （家里还有几条链条， user-given) for op=chain",
            chainringTeeth: "chainring teeth （牙盘多少齿， user-given) for op=gear; never built in",
            cogTeeth: "cog teeth （飞轮多少齿， user-given) for op=gear; never built in",
            wheelCircumferenceMeters: "wheel circumference in metres （轮周长多少米， user-given) for op=gear; never built in",
            cadenceRpm: "cadence in pedal turns per minute （踏频每分钟几转， user-given) for op=gear; never built in",
            ridesPerWeek: "rides per week （每周骑几次， user-given) for op=weekly; never built in",
            kmPerRide: "kilometres per ride （每次骑多少公里， user-given) for op=weekly",
            weeks: "number of weeks counted （算几周） for op=weekly",
            minutesPerRide: "minutes per ride （每次骑几分钟， user-given) for op=weekly; never built in",
            months: "number of months （月数） for op=budget",
            maintenancePerMonth: "maintenance spend per month （保养每月多少钱， user-given) for op=budget; never built in",
            gearPerMonth: "gear spend per month （装备每月多少钱， user-given) for op=budget; never built in",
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
  }, cyclingCalc);
}
