// loop168 capability batch: hiking_calc — deterministic hiking
// quantities （徒步计算 路线时长 多少公里时速多少爬升多少共多久
// 饮水用量 每人每小时多少毫升要几瓶 食物用量 每人每天多少克
// 要几包 负重分摊 一件多少公斤共多少公斤每人背多少 爬升坡度
// 多少公里爬升下降多少米平均坡度 徒步支出 每次徒步多少钱共
// 多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 198-tool catalog covers cycling/fishing/
// camping/pet/garden quantities and pace_calc does running pace,
// but nothing does hiking quantities: grep hiking_calc/徒步计算
// in every tool source hits nothing (cycling_calc does cycling
// quantities, camping_calc camp quantities, pace_calc pace only).
// "路线 12 公里、时速 4 公里、爬升 600 米每爬 100 米多 10
// 分钟、停 2 次每次 15 分钟，共多久" / "每人每小时 500 毫升、
// 走 6 小时 4 个人、一瓶 1000 毫升 3 块、家里还有 2000 毫升，
// 要买几瓶多少钱" / "每人每天 800 克、走 3 天 4 个人、一包
// 1000 克 20 块、家里还有 1600 克，要买几包多少钱" / "一件
// 0.5 公斤共 20 件、另有固定 6 公斤、4 个人分，每人背多少" /
// "12 公里爬升 600 米下降 450 米，每公里爬多少平均坡度多少" /
// "去 5 次、每次交通 100 食物 80 住宿 120 其他 20、一次花
// 500、2 个人，共多少钱每人多少" fall back to the model doing
// multiply-add-divide arithmetic in its head, where one slip is
// a bottle or a pack short.
// Rules (stated in results): NO walking speed, ascent rate,
// stop pattern, water or food amount, pack weight, grade
// judgement, price, customary spend or any hiking regulation/
// limit is built in — every kilometre/hour/millilitre/gram/
// kilogram/metre/minute/price figure is the user's (their own
// route, their own count, their own measured figures), never a
// hiking recommendation or a market/customary default looked up
// or assumed; a missing figure refuses instead of guessing one
// (a bottle or pack price without the bottle/pack size, stops
// without minutes per stop or the reverse, and ascent metres
// without minutes per 100 metres or the reverse all refuse).
// This tool does arithmetic on the user's figures only: it does
// not judge whether a speed, amount or load is right, whether a
// route is safe, allowed or proper, and says so. Units are
// named in the field and never converted silently (distanceKm
// kilometres, speedKmh kilometres per hour, ascentMeters
// metres, mlPerPersonPerHour millilitres, gramsPerPersonPerDay
// grams, kgPerItem kilograms); minutes to hours, millilitres
// to litres and grams to kilograms are same-unit arithmetic,
// stated. Unknown / credential-shaped / unrelated fields refuse
// by name (credential check via the D85 toolSpecGuard core,
// which reads the credential-field leaf), credential values
// never echoed, parameter errors never echo the raw string,
// names echo only in safe shape.
// Arithmetic only — no hiking advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt168(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef168 { zh: string; fields: string[] }
const OPS168: Record<string, OpDef168> = {
  route: { zh: "路线时长", fields: ["distanceKm", "speedKmh", "ascentMeters", "minutesPer100mAscent", "stops", "minutesPerStop"] },
  water: { zh: "饮水用量", fields: ["mlPerPersonPerHour", "hours", "people", "bottleMl", "pricePerBottle", "alreadyHaveMl", "currency"] },
  food: { zh: "食物用量", fields: ["gramsPerPersonPerDay", "days", "people", "packGrams", "pricePerPack", "alreadyHaveGrams", "currency"] },
  load: { zh: "负重分摊", fields: ["kgPerItem", "items", "fixedKg", "people"] },
  elevation: { zh: "爬升坡度", fields: ["distanceKm", "ascentMeters", "descentMeters"] },
  budget: { zh: "徒步支出", fields: ["trips", "transportPerTrip", "foodPerTrip", "lodgingPerTrip", "gearPerTrip", "otherPerTrip", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS168: Record<string, string> = {
  route: "route", "路线时长": "route", "徒步共多久": "route", "多少公里时速多少共多久": "route",
  water: "water", "饮水用量": "water", "饮水要几瓶": "water", "每人每小时多少毫升": "water",
  food: "food", "食物用量": "food", "食物要几包": "food", "每人每天多少克": "food",
  load: "load", "负重分摊": "load", "每人背多少公斤": "load", "共多少公斤": "load",
  elevation: "elevation", "爬升坡度": "elevation", "每公里爬升多少": "elevation", "平均坡度多少": "elevation",
  budget: "budget", "徒步支出": "budget", "每次徒步多少钱": "budget", "徒步共花多少": "budget",
};

const SPEC168: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  distanceKm: ["distanceKm", "路线多少公里", "距离公里"],
  speedKmh: ["speedKmh", "时速多少公里", "每小时多少公里"],
  ascentMeters: ["ascentMeters", "爬升多少米", "总爬升米"],
  minutesPer100mAscent: ["minutesPer100mAscent", "每爬100米多几分钟", "爬升100米分钟"],
  stops: ["stops", "停几次", "休息次数"],
  minutesPerStop: ["minutesPerStop", "每次停几分钟", "一停几分钟"],
  mlPerPersonPerHour: ["mlPerPersonPerHour", "每人每小时多少毫升", "一人一小时毫升"],
  hours: ["hours", "走几小时", "小时数"],
  people: ["people", "几个人", "人数"],
  bottleMl: ["bottleMl", "一瓶多少毫升", "一瓶毫升数"],
  pricePerBottle: ["pricePerBottle", "一瓶多少钱", "每瓶价格"],
  alreadyHaveMl: ["alreadyHaveMl", "家里还有多少毫升", "现有毫升数"],
  gramsPerPersonPerDay: ["gramsPerPersonPerDay", "每人每天多少克", "一人一天克数"],
  days: ["days", "走几天", "天数"],
  packGrams: ["packGrams", "一包多少克", "一包克数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHaveGrams: ["alreadyHaveGrams", "家里还有多少克", "现有克数"],
  kgPerItem: ["kgPerItem", "一件多少公斤", "每件公斤数"],
  items: ["items", "共几件", "件数"],
  fixedKg: ["fixedKg", "固定多少公斤", "另有公斤数"],
  descentMeters: ["descentMeters", "下降多少米", "总下降米"],
  trips: ["trips", "去几次", "次数"],
  transportPerTrip: ["transportPerTrip", "每次交通多少钱", "交通每次支出"],
  foodPerTrip: ["foodPerTrip", "每次食物多少钱", "食物每次支出"],
  lodgingPerTrip: ["lodgingPerTrip", "每次住宿多少钱", "住宿每次支出"],
  gearPerTrip: ["gearPerTrip", "每次装备多少钱", "装备每次支出"],
  otherPerTrip: ["otherPerTrip", "每次其他多少钱", "其他每次支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability168Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const hikingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC168, "hiking_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC168, name, "hiking_calc", "json");
    const present = Object.keys(SPEC168).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS168[key] ?? OP_ALIAS168[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS168).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (cycling quantities are cycling_calc, camp quantities are camping_calc, running pace is pace_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("speedKmh", "minutesPer100mAscent", "stops", "minutesPerStop") && subset(OPS168.route!.fields)) op = "route";
      else if (has("mlPerPersonPerHour", "hours", "bottleMl", "pricePerBottle", "alreadyHaveMl") && subset(OPS168.water!.fields)) op = "water";
      else if (has("gramsPerPersonPerDay", "days", "packGrams", "pricePerPack", "alreadyHaveGrams") && subset(OPS168.food!.fields)) op = "food";
      else if (has("kgPerItem", "items", "fixedKg") && subset(OPS168.load!.fields)) op = "load";
      else if (has("descentMeters") && subset(OPS168.elevation!.fields)) op = "elevation";
      else if (has("trips", "transportPerTrip", "foodPerTrip", "lodgingPerTrip", "gearPerTrip", "otherPerTrip", "fixedTotal") && subset(OPS168.budget!.fields)) op = "budget";
      if (!op)
        bad(`hiking_calc needs op （类型，如 路线时长/饮水用量/食物用量/负重分摊/爬升坡度/徒步支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS168[op!]!.zh}）`;
    }
    const def = OPS168[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt168(n)}; nothing was done`);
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
        if ((field("ascentMeters") === undefined) !== (field("minutesPer100mAscent") === undefined))
          bad(`ascentMeters + minutesPer100mAscent （爬升多少米+每爬100米多几分钟） go together — how much you climb and how long each 100 metres takes you is yours to give and no ascent rate is built in or guessed; nothing was done`);
        const stops = field("stops") === undefined ? undefined
          : intOf("stops", "停几次", 0, 1e9);
        const minutesPerStop = optPos("minutesPerStop", "每次停几分钟", 1e9);
        const ascentMeters = field("ascentMeters") === undefined ? undefined
          : ranged("ascentMeters", "爬升多少米", 0, 1e12);
        const minutesPer100mAscent = optPos("minutesPer100mAscent", "每爬100米多几分钟", 1e9);
        const walkingMinutes = finite(distanceKm / speedKmh * 60, "distance and speed");
        const ascentMinutes = ascentMeters !== undefined && minutesPer100mAscent !== undefined
          ? finite(ascentMeters / 100 * minutesPer100mAscent, "ascent and minutes") : undefined;
        const stopMinutes = stops !== undefined && minutesPerStop !== undefined
          ? finite(stops * minutesPerStop, "stops and minutes") : undefined;
        const totalMinutes = finite(walkingMinutes + (ascentMinutes ?? 0) + (stopMinutes ?? 0),
          "route minutes");
        Object.assign(details, { distanceKm, speedKmh, walkingMinutes,
          walkingHours: walkingMinutes / 60,
          ...(ascentMeters !== undefined ? { ascentMeters, minutesPer100mAscent, ascentMinutes } : {}),
          ...(stops !== undefined ? { stops, minutesPerStop, stopMinutes } : {}),
          totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的路线 ${fmt168(distanceKm)} 公里、时速 ${fmt168(speedKmh)} 公里：走路约 ${fmt168(walkingMinutes)} 分钟（约 ${fmt168(walkingMinutes / 60)} 小时，分钟换小时是同单位直算）${ascentMeters !== undefined ? `；按你给的爬升 ${fmt168(ascentMeters)} 米、每爬 100 米多 ${fmt168(minutesPer100mAscent!)} 分钟，爬升多约 ${fmt168(ascentMinutes!)} 分钟` : "（未给爬升多少米每爬 100 米多几分钟，爬升多多久未算并明说）"}${stops !== undefined ? `；按你给的停 ${stops} 次、每次 ${fmt168(minutesPerStop!)} 分钟，停留共约 ${fmt168(stopMinutes!)} 分钟` : "（未给停几次每次几分钟，停留未算并明说）"}，全程共约 ${fmt168(totalMinutes)} 分钟（约 ${fmt168(totalMinutes / 60)} 小时）`);
        lines.push("（路线多少公里、时速多少、爬升多少米每爬 100 米多几分钟、停几次每次几分钟都由你给，不内置任何步速、爬升速度或停留习惯；走得快不快、安不安全合不合规不判断）");
        break;
      }
      case "water": {
        need(["mlPerPersonPerHour", "hours", "people"], "每人每小时多少毫升+走几小时+几个人");
        const mlPerPersonPerHour = posOf("mlPerPersonPerHour", "每人每小时多少毫升", 1e12);
        const hours = posOf("hours", "走几小时", 1e9);
        const people = intOf("people", "几个人", 1, 1e9);
        if (field("pricePerBottle") !== undefined && field("bottleMl") === undefined)
          bad(`pricePerBottle + bottleMl （一瓶多少钱+一瓶多少毫升） go together — how many millilitres a bottle holds is yours to give and no bottle size is built in or guessed; nothing was done`);
        const bottleMl = optPos("bottleMl", "一瓶多少毫升", 1e12);
        const pricePerBottle = optRanged("pricePerBottle", "一瓶多少钱", 0, 1e12);
        const alreadyHaveMl = field("alreadyHaveMl") === undefined ? undefined
          : ranged("alreadyHaveMl", "家里还有多少毫升", 0, 1e12);
        const totalMl = finite(mlPerPersonPerHour * hours * people, "millilitres, hours and people");
        const needToBuyMl = Math.max(totalMl - (alreadyHaveMl ?? 0), 0);
        const extra: Record<string, unknown> = { needToBuyMl };
        let bottleText: string;
        if (bottleMl === undefined) {
          bottleText = alreadyHaveMl !== undefined
            ? `；家里按你给的还有 ${fmt168(alreadyHaveMl)} 毫升，还差约 ${fmt168(needToBuyMl)} 毫升（未给一瓶多少毫升，要几瓶未算并明说）`
            : "（未给一瓶多少毫升，要几瓶未算并明说）";
        } else {
          const bottlesExact = needToBuyMl / bottleMl;
          const bottlesNeeded = Math.ceil(bottlesExact);
          const leftoverMl = finite((alreadyHaveMl ?? 0) + bottlesNeeded * bottleMl - totalMl,
            "bottles and amounts");
          Object.assign(extra, { bottlesExact, bottlesNeeded, leftoverMl });
          bottleText = `；按你给的一瓶 ${fmt168(bottleMl)} 毫升，${alreadyHaveMl !== undefined ? `家里还有 ${fmt168(alreadyHaveMl)} 毫升、还要备约 ${fmt168(needToBuyMl)} 毫升，` : "未给家里还有多少毫升、按全部要新备算并明说，"}约合 ${fmt168(bottlesExact)} 瓶，要买 ${bottlesNeeded} 瓶（向上取整），备齐后约剩 ${fmt168(leftoverMl)} 毫升`;
          if (pricePerBottle !== undefined) {
            const cost = finite(bottlesNeeded * pricePerBottle, "bottles and price");
            Object.assign(extra, { cost, costPerPerson: cost / people });
            bottleText += `；按你给的一瓶 ${toolMoneyText(pricePerBottle, cur)}，${bottlesNeeded} 瓶共 ${toolMoneyText(cost, cur)}（摊到每人约 ${toolMoneyText(cost / people, cur)}）`;
          } else {
            bottleText += "（未给一瓶多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { mlPerPersonPerHour, hours, people, totalMl,
          totalLiters: totalMl / 1000,
          ...(bottleMl !== undefined ? { bottleMl } : {}),
          ...(pricePerBottle !== undefined ? { pricePerBottle } : {}),
          ...(alreadyHaveMl !== undefined ? { alreadyHaveMl } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每人每小时 ${fmt168(mlPerPersonPerHour)} 毫升、走 ${fmt168(hours)} 小时、${people} 个人：共约 ${fmt168(totalMl)} 毫升（约 ${fmt168(totalMl / 1000)} 升，毫升换升是同单位直算）${bottleText}`);
        lines.push("（每人每小时多少毫升、走几小时、几个人、一瓶多少毫升多少钱、家里还有多少毫升都由你给，不内置任何饮水量或价表；喝得够不够、安不安全不判断）");
        break;
      }
      case "food": {
        need(["gramsPerPersonPerDay", "days", "people"], "每人每天多少克+走几天+几个人");
        const gramsPerPersonPerDay = posOf("gramsPerPersonPerDay", "每人每天多少克", 1e12);
        const days = posOf("days", "走几天", 1e9);
        const people = intOf("people", "几个人", 1, 1e9);
        if (field("pricePerPack") !== undefined && field("packGrams") === undefined)
          bad(`pricePerPack + packGrams （一包多少钱+一包多少克） go together — how many grams a pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const packGrams = optPos("packGrams", "一包多少克", 1e12);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHaveGrams = field("alreadyHaveGrams") === undefined ? undefined
          : ranged("alreadyHaveGrams", "家里还有多少克", 0, 1e12);
        const totalGrams = finite(gramsPerPersonPerDay * days * people, "grams, days and people");
        const needToBuyGrams = Math.max(totalGrams - (alreadyHaveGrams ?? 0), 0);
        const extra: Record<string, unknown> = { needToBuyGrams };
        let packText: string;
        if (packGrams === undefined) {
          packText = alreadyHaveGrams !== undefined
            ? `；家里按你给的还有 ${fmt168(alreadyHaveGrams)} 克，还差约 ${fmt168(needToBuyGrams)} 克（未给一包多少克，要几包未算并明说）`
            : "（未给一包多少克，要几包未算并明说）";
        } else {
          const packsExact = needToBuyGrams / packGrams;
          const packsNeeded = Math.ceil(packsExact);
          const leftoverGrams = finite((alreadyHaveGrams ?? 0) + packsNeeded * packGrams - totalGrams,
            "packs and amounts");
          Object.assign(extra, { packsExact, packsNeeded, leftoverGrams });
          packText = `；按你给的一包 ${fmt168(packGrams)} 克，${alreadyHaveGrams !== undefined ? `家里还有 ${fmt168(alreadyHaveGrams)} 克、还要备约 ${fmt168(needToBuyGrams)} 克，` : "未给家里还有多少克、按全部要新备算并明说，"}约合 ${fmt168(packsExact)} 包，要买 ${packsNeeded} 包（向上取整），备齐后约剩 ${fmt168(leftoverGrams)} 克`;
          if (pricePerPack !== undefined) {
            const cost = finite(packsNeeded * pricePerPack, "packs and price");
            Object.assign(extra, { cost, costPerPerson: cost / people });
            packText += `；按你给的一包 ${toolMoneyText(pricePerPack, cur)}，${packsNeeded} 包共 ${toolMoneyText(cost, cur)}（摊到每人约 ${toolMoneyText(cost / people, cur)}）`;
          } else {
            packText += "（未给一包多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { gramsPerPersonPerDay, days, people, totalGrams,
          totalKg: totalGrams / 1000,
          ...(packGrams !== undefined ? { packGrams } : {}),
          ...(pricePerPack !== undefined ? { pricePerPack } : {}),
          ...(alreadyHaveGrams !== undefined ? { alreadyHaveGrams } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每人每天 ${fmt168(gramsPerPersonPerDay)} 克、走 ${fmt168(days)} 天、${people} 个人：共约 ${fmt168(totalGrams)} 克（约 ${fmt168(totalGrams / 1000)} 公斤，克换公斤是同单位直算）${packText}`);
        lines.push("（每人每天多少克、走几天、几个人、一包多少克多少钱、家里还有多少克都由你给，不内置任何食物量或价表；吃得够不够、安不安全不判断）");
        break;
      }
      case "load": {
        need(["kgPerItem", "items"], "一件多少公斤+共几件");
        const kgPerItem = posOf("kgPerItem", "一件多少公斤", 1e12);
        const items = intOf("items", "共几件", 1, 1e9);
        const fixedKg = field("fixedKg") === undefined ? undefined
          : ranged("fixedKg", "固定多少公斤", 0, 1e12);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const itemsKg = finite(kgPerItem * items, "kilograms and items");
        const totalKg = finite(itemsKg + (fixedKg ?? 0), "load parts");
        const extra: Record<string, unknown> = {};
        let splitText = "（未给几个人，每人背多少未算并明说）";
        if (people !== undefined) {
          const perPersonKg = totalKg / people;
          Object.assign(extra, { people, perPersonKg });
          splitText = `；按你给的 ${people} 个人平均分，每人约背 ${fmt168(perPersonKg)} 公斤`;
        }
        Object.assign(details, { kgPerItem, items, itemsKg,
          ...(fixedKg !== undefined ? { fixedKg } : {}),
          totalKg, ...extra });
        lines.push(`按你给的一件 ${fmt168(kgPerItem)} 公斤、共 ${items} 件：这些共约 ${fmt168(itemsKg)} 公斤${fixedKg !== undefined ? `，加你给的固定 ${fmt168(fixedKg)} 公斤` : "（未给固定多少公斤，只算这些件并明说）"}，总负重共约 ${fmt168(totalKg)} 公斤${splitText}`);
        lines.push("（一件多少公斤、共几件、固定多少公斤、几个人都由你给，不内置任何负重量；背得重不重、合不合适安不安全不判断）");
        break;
      }
      case "elevation": {
        need(["distanceKm", "ascentMeters", "descentMeters"], "路线多少公里+爬升多少米+下降多少米");
        const distanceKm = posOf("distanceKm", "路线多少公里", 1e12);
        const ascentMeters = ranged("ascentMeters", "爬升多少米", 0, 1e12);
        const descentMeters = ranged("descentMeters", "下降多少米", 0, 1e12);
        const ascentPerKm = finite(ascentMeters / distanceKm, "ascent and kilometres");
        const descentPerKm = finite(descentMeters / distanceKm, "descent and kilometres");
        const totalVerticalMeters = finite(ascentMeters + descentMeters, "ascent and descent");
        const avgAscentGradePercent = finite(ascentMeters / (distanceKm * 1000) * 100,
          "ascent and kilometres");
        Object.assign(details, { distanceKm, ascentMeters, descentMeters,
          ascentPerKm, descentPerKm, totalVerticalMeters, avgAscentGradePercent });
        lines.push(`按你给的路线 ${fmt168(distanceKm)} 公里、爬升 ${fmt168(ascentMeters)} 米、下降 ${fmt168(descentMeters)} 米：每公里约爬升 ${fmt168(ascentPerKm)} 米、约下降 ${fmt168(descentPerKm)} 米，爬升加下降共约 ${fmt168(totalVerticalMeters)} 米，平均爬升坡度约 ${fmt168(avgAscentGradePercent)}%（爬升米数除以路线米数，公里换米是同单位直算）`);
        lines.push("（路线多少公里、爬升下降多少米都由你给，不内置任何坡度标准；陡不陡、难不难安不安全不判断）");
        break;
      }
      case "budget": {
        need(["trips"], "去几次");
        const trips = intOf("trips", "去几次", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "transportPerTrip", zh: "交通", totalKey: "transportTotal" },
          { name: "foodPerTrip", zh: "食物", totalKey: "foodTotal" },
          { name: "lodgingPerTrip", zh: "住宿", totalKey: "lodgingTotal" },
          { name: "gearPerTrip", zh: "装备", totalKey: "gearTotal" },
          { name: "otherPerTrip", zh: "其他", totalKey: "otherTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perTrip = posOf(c.name, `${c.zh}每次多少钱`, 1e12);
          const sub = finite(trips * perTrip, "trips and per-trip rate");
          total = finite(total + sub, "budget parts");
          components++;
          extra[c.name] = perTrip;
          extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每次 ${toolMoneyText(perTrip, cur)} 共 ${toolMoneyText(sub, cur)}`);
        }
        if (field("fixedTotal") !== undefined) {
          const fixed = posOf("fixedTotal", "一次花多少", 1e12);
          total = finite(total + fixed, "budget parts");
          components++;
          extra.fixedTotal = fixed;
          parts.push(`一次花的按你给的共 ${toolMoneyText(fixed, cur)}`);
        }
        if (!components)
          bad(`op=budget （徒步支出） needs at least one of transportPerTrip/foodPerTrip/lodgingPerTrip/gearPerTrip/otherPerTrip/fixedTotal （每次交通/每次食物/每次住宿/每次装备/每次其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const perTripAvg = total / trips;
        Object.assign(details, { trips, ...extra, total, perTripAvg,
          ...(people !== undefined ? { people,
            perPerson: total / people,
            perPersonPerTrip: total / people / trips } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`去 ${trips} 次：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每次约 ${toolMoneyText(perTripAvg, cur)}${people !== undefined ? `，按你给的 ${people} 个人平均分每人共约 ${toolMoneyText(total / people, cur)}、每人每次约 ${toolMoneyText(total / people / trips, cur)}` : "（未给几个人，每人多少未算并明说）"}`);
        lines.push("（去几次、每次各笔多少钱、一次花多少、几个人都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（路线多少公里、时速多少、爬升多少米每爬 100 米多几分钟、停几次每次几分钟、每人每小时多少毫升、走几小时、几个人、一瓶多少毫升多少钱、家里还有多少毫升、每人每天多少克、走几天、一包多少克多少钱、家里还有多少克、一件多少公斤、共几件、固定多少公斤、下降多少米、去几次、每次各笔多少钱一律由你给，不内置任何步速、爬升速度、停留习惯、饮水量、食物量、负重量、坡度标准、价表或任何徒步规定限额；"
      + "单位都写在字段名里不偷换（公里是公里、时速是公里每小时、米是米、毫升是毫升、克是克、公斤是公斤、分钟是分钟），分钟换小时、毫升换升、克换公斤、公里换米是同单位直算；只算数，不判断走得对不对或安不安全合不合规；骑行是 cycling_calc、露营是 camping_calc、跑步配速是 pace_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "hiking_calc",
    description: "Deterministic hiking quantities — never work out multiply-add-divide arithmetic in your head （徒步计算 路线时长 多少公里时速多少爬升多少共多久 饮水用量 每人每小时多少毫升要几瓶 食物用量 每人每天多少克要几包 负重分摊 一件多少公斤共多少公斤每人背多少 爬升坡度 多少公里爬升下降多少米平均坡度 徒步支出 每次徒步多少钱共多少）. No walking speed, ascent rate, stop pattern, water or food amount, pack weight, grade standard, price, customary spend or any hiking regulation/limit built in: every kilometre/hour/millilitre/gram/kilogram/metre/minute/price figure is the user's, and a missing figure refuses instead of guessing (bottle or pack price without bottle/pack size, stops without minutes per stop or the reverse, and ascent metres without minutes per 100 metres or the reverse all refuse). Arithmetic on the user's figures only — whether a speed, amount or load is right, or whether a route is safe, allowed or proper is not judged. Units are named in the field (distanceKm kilometres, speedKmh kilometres per hour, ascentMeters metres, mlPerPersonPerHour millilitres, gramsPerPersonPerDay grams, kgPerItem kilograms); minutes to hours, millilitres to litres, grams to kilograms and kilometres to metres are same-unit arithmetic. op=route distanceKm+speedKmh (user-given, required) (+ascentMeters+minutesPer100mAscent together, +stops+minutesPerStop together) -> walking minutes and hours, ascent extra minutes, stop minutes and total. op=water mlPerPersonPerHour+hours+people (user-given, required) (+bottleMl, +pricePerBottle with bottleMl, +alreadyHaveMl) -> total millilitres and litres, still to buy, bottles exact/needed rounded up, leftover and cost. op=food gramsPerPersonPerDay+days+people (user-given, required) (+packGrams, +pricePerPack with packGrams, +alreadyHaveGrams) -> total grams and kilograms, still to buy, packs exact/needed rounded up, leftover and cost. op=load kgPerItem+items (user-given, required) (+fixedKg, +people) -> items kilograms, total kilograms and kilograms per person. op=elevation distanceKm+ascentMeters+descentMeters (user-given, required) -> ascent and descent metres per kilometre, total vertical metres and average ascent grade percent. op=budget trips plus at least one of transportPerTrip/foodPerTrip/lodgingPerTrip/gearPerTrip/otherPerTrip/fixedTotal (+people) -> part subtotals, total, per trip and per person. Missing op inferred only from an unambiguous field set. Cycling cycling_calc, camping camping_calc, running pace pace_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC168).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "route 路线时长， water 饮水用量， food 食物用量， load 负重分摊， elevation 爬升坡度， budget 徒步支出 (inferred from an unambiguous field set only)",
            distanceKm: "route distance in kilometres （路线多少公里， user-given) for op=route/elevation; never built in",
            speedKmh: "speed in kilometres per hour （时速多少公里， user-given) for op=route; never built in",
            ascentMeters: "total ascent in metres （爬升多少米， user-given) for op=route (needs minutesPer100mAscent) or op=elevation; never built in",
            minutesPer100mAscent: "extra minutes per 100 metres of ascent （每爬100米多几分钟， user-given) for op=route; needs ascentMeters, never built in",
            stops: "number of stops （停几次， user-given) for op=route; needs minutesPerStop",
            minutesPerStop: "minutes per stop （每次停几分钟， user-given) for op=route; needs stops",
            mlPerPersonPerHour: "millilitres per person per hour （每人每小时多少毫升， user-given) for op=water; never built in",
            hours: "hours walked （走几小时， user-given) for op=water",
            people: "number of people （几个人） for op=water/food/load/budget",
            bottleMl: "millilitres per bottle （一瓶多少毫升， user-given) for op=water; never built in",
            pricePerBottle: "price per bottle （一瓶多少钱， user-given) for op=water; needs bottleMl",
            alreadyHaveMl: "millilitres already at home （家里还有多少毫升， user-given) for op=water",
            gramsPerPersonPerDay: "grams per person per day （每人每天多少克， user-given) for op=food; never built in",
            days: "days walked （走几天， user-given) for op=food",
            packGrams: "grams per pack （一包多少克， user-given) for op=food; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=food; needs packGrams",
            alreadyHaveGrams: "grams already at home （家里还有多少克， user-given) for op=food",
            kgPerItem: "kilograms per item （一件多少公斤， user-given) for op=load; never built in",
            items: "number of items （共几件） for op=load",
            fixedKg: "fixed extra kilograms （固定多少公斤， user-given) for op=load",
            descentMeters: "total descent in metres （下降多少米， user-given) for op=elevation; never built in",
            trips: "number of trips （去几次） for op=budget",
            transportPerTrip: "transport spend per trip （每次交通多少钱， user-given) for op=budget; never built in",
            foodPerTrip: "food spend per trip （每次食物多少钱， user-given) for op=budget; never built in",
            lodgingPerTrip: "lodging spend per trip （每次住宿多少钱， user-given) for op=budget; never built in",
            gearPerTrip: "gear spend per trip （每次装备多少钱， user-given) for op=budget; never built in",
            otherPerTrip: "other spend per trip （每次其他多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, hikingCalc);
}
