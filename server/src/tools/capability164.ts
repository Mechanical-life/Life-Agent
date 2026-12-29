// loop164 capability batch: laundry_calc — deterministic laundry
// quantities （洗衣计算 洗几筒 一共洗几筒 洗涤剂用量 一瓶洗衣液
// 用多久 水电用量 洗一次多少水多少电 晾晒烘干 晾几批烘干多久
// 洗涤排期 每周洗多久 洗衣支出 每月洗衣多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 194-tool catalog covers recipe/coffee/garden/
// pet/3D-print/aquarium/sewing/camping/moving/wedding/travel/baby
// quantities, but nothing does laundry quantities: grep laundry/
// 洗衣/洗涤/烘干/晾衣/detergent in every tool source hits nothing
// (home_calc does home quantities, energy_calc does appliance
// power and per-100km consumption, tariff_calc does tariff tiers,
// sewing_calc does fabric). "一共 23 公斤衣服、每筒装 5 公斤、
// 每筒洗 45 分钟，要洗几筒共多久" / "每筒用 30 毫升洗衣液、
// 洗 20 筒、一瓶 1000 毫升 45 块、家里还剩 200 毫升，要买几瓶
// 多少钱" / "洗 20 筒、每筒 50 升水 0.8 度电、水一升 0.005 块
// 电一度 0.6 块，共多少水多少电多少钱" / "47 件衣服、每批晾
// 12 件、每批 90 分钟、每天晾 2 批，要晾几批几天" / "每周洗
// 6 筒、每筒 45 分钟、3 个人分、算 4 周，共洗多久每人多少" /
// "洗涤剂每月 30 水电每月 80 外送洗每月 50 其他每月 20、一次
// 花 200、算 6 个月共多少" fall back to the model doing
// multiply-add-divide arithmetic in its head, where one slip is a
// load or a bottle short.
// Rules (stated in results): NO machine capacity, load size,
// detergent dose, water or electricity use, drying time, price or
// customary spend is built in — every kilogram/millilitre/litre/
// kilowatt-hour/item/minute/price figure is the user's (their
// machine plate, their detergent label, their meter reading, their
// own count), never a washing recommendation or a market/customary
// default looked up or assumed; a missing figure refuses instead
// of guessing one (a bottle price without the bottle volume, a
// water price without litres per load, an electricity price
// without kilowatt-hours per load, and a per-day figure without
// the user's days-per-month all refuse or are stated
// uncalculated, never defaulted to 30 days). This tool does
// arithmetic on the user's figures only: it does not judge whether
// a load is too full, a dose is right, or clothes are clean
// enough, and says so. Units are named in the field and never
// converted silently (totalKg kilograms, mlPerLoad millilitres,
// litersPerLoad litres, kwhPerLoad kilowatt-hours); millilitres
// to litres and minutes to hours are same-unit arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no laundry-care advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt164(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef164 { zh: string; fields: string[] }
const OPS164: Record<string, OpDef164> = {
  loads: { zh: "洗几筒", fields: ["totalKg", "kgPerLoad", "minutesPerLoad"] },
  detergent: { zh: "洗涤剂用量", fields: ["mlPerLoad", "loads", "bottleMl", "pricePerBottle", "alreadyHaveMl", "currency"] },
  utilities: { zh: "水电用量", fields: ["loads", "litersPerLoad", "pricePerLiter", "kwhPerLoad", "pricePerKwh", "currency"] },
  drying: { zh: "晾晒烘干", fields: ["items", "itemsPerBatch", "minutesPerBatch", "batchesPerDay"] },
  schedule: { zh: "洗涤排期", fields: ["loadsPerWeek", "minutesPerLoad", "weeks", "people"] },
  budget: { zh: "洗衣支出", fields: ["months", "detergentPerMonth", "waterElectricPerMonth", "servicePerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth", "currency"] },
};
const OP_ALIAS164: Record<string, string> = {
  loads: "loads", "洗几筒": "loads", "一共洗几筒": "loads", "要洗几筒": "loads",
  detergent: "detergent", "洗涤剂用量": "detergent", "一瓶洗衣液用多久": "detergent", "洗衣液要几瓶": "detergent",
  utilities: "utilities", "水电用量": "utilities", "洗一次多少水多少电": "utilities", "洗衣水电多少钱": "utilities",
  drying: "drying", "晾晒烘干": "drying", "晾几批": "drying", "烘干多久": "drying",
  schedule: "schedule", "洗涤排期": "schedule", "每周洗多久": "schedule", "洗衣共花多少时间": "schedule",
  budget: "budget", "洗衣支出": "budget", "每月洗衣多少钱": "budget", "洗衣共花多少": "budget",
};

const SPEC164: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  totalKg: ["totalKg", "一共多少公斤衣服", "衣服总公斤"],
  kgPerLoad: ["kgPerLoad", "每筒装多少公斤", "一筒多少公斤"],
  minutesPerLoad: ["minutesPerLoad", "每筒洗几分钟", "一筒几分钟"],
  mlPerLoad: ["mlPerLoad", "每筒用多少毫升", "一筒洗衣液毫升"],
  loads: ["loads", "洗几筒数", "筒数"],
  bottleMl: ["bottleMl", "一瓶多少毫升", "一瓶毫升数"],
  pricePerBottle: ["pricePerBottle", "一瓶多少钱", "每瓶价格"],
  alreadyHaveMl: ["alreadyHaveMl", "家里还剩多少毫升", "现有毫升数"],
  litersPerLoad: ["litersPerLoad", "每筒多少升水", "一筒用水升"],
  pricePerLiter: ["pricePerLiter", "一升水多少钱", "每升水价格"],
  kwhPerLoad: ["kwhPerLoad", "每筒多少度电", "一筒用电度数"],
  pricePerKwh: ["pricePerKwh", "一度电多少钱", "每度电价格"],
  items: ["items", "一共几件衣服", "衣服件数"],
  itemsPerBatch: ["itemsPerBatch", "每批晾几件", "一批几件"],
  minutesPerBatch: ["minutesPerBatch", "每批几分钟", "一批晾几分钟"],
  batchesPerDay: ["batchesPerDay", "每天晾几批", "一天几批"],
  loadsPerWeek: ["loadsPerWeek", "每周洗几筒", "一周几筒"],
  weeks: ["weeks", "周数", "算几周"],
  people: ["people", "几个人分", "人数"],
  months: ["months", "月数", "算几个月"],
  detergentPerMonth: ["detergentPerMonth", "洗涤剂每月多少钱", "洗涤剂月支出"],
  waterElectricPerMonth: ["waterElectricPerMonth", "水电每月多少钱", "水电月支出"],
  servicePerMonth: ["servicePerMonth", "外送洗每月多少钱", "送洗月支出"],
  otherPerMonth: ["otherPerMonth", "其他每月多少钱", "其他月支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  daysPerMonth: ["daysPerMonth", "每月按几天", "一个月几天"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability164Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const laundryCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC164, "laundry_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC164, name, "laundry_calc", "json");
    const present = Object.keys(SPEC164).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS164[key] ?? OP_ALIAS164[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS164).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (home quantities are home_calc, appliance power is energy_calc, tariff tiers are tariff_calc, fabric is sewing_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("totalKg", "kgPerLoad") && subset(OPS164.loads!.fields)) op = "loads";
      else if (has("mlPerLoad", "bottleMl", "pricePerBottle", "alreadyHaveMl") && subset(OPS164.detergent!.fields)) op = "detergent";
      else if (has("litersPerLoad", "pricePerLiter", "kwhPerLoad", "pricePerKwh") && subset(OPS164.utilities!.fields)) op = "utilities";
      else if (has("items", "itemsPerBatch", "minutesPerBatch", "batchesPerDay") && subset(OPS164.drying!.fields)) op = "drying";
      else if (has("loadsPerWeek", "weeks", "people") && subset(OPS164.schedule!.fields)) op = "schedule";
      else if (has("months", "detergentPerMonth", "waterElectricPerMonth", "servicePerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth") && subset(OPS164.budget!.fields)) op = "budget";
      if (!op)
        bad(`laundry_calc needs op （类型，如 洗几筒/洗涤剂用量/水电用量/晾晒烘干/洗涤排期/洗衣支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS164[op!]!.zh}）`;
    }
    const def = OPS164[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt164(n)}; nothing was done`);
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
      case "loads": {
        need(["totalKg", "kgPerLoad"], "一共多少公斤衣服+每筒装多少公斤");
        const totalKg = posOf("totalKg", "一共多少公斤衣服", 1e12);
        const kgPerLoad = posOf("kgPerLoad", "每筒装多少公斤", 1e12);
        const minutesPerLoad = optPos("minutesPerLoad", "每筒洗几分钟", 1e9);
        const loadsExact = totalKg / kgPerLoad;
        const loadsNeeded = Math.ceil(loadsExact);
        const lastLoadKg = finite(totalKg - (loadsNeeded - 1) * kgPerLoad, "kilograms and loads");
        const spareCapacityKg = finite(loadsNeeded * kgPerLoad - totalKg, "loads and kilograms");
        const extra: Record<string, unknown> = {};
        let timeText = "（未给每筒洗几分钟，共洗多久未算并明说）";
        if (minutesPerLoad !== undefined) {
          const totalMinutes = finite(loadsNeeded * minutesPerLoad, "loads and minutes");
          Object.assign(extra, { minutesPerLoad, totalMinutes, totalHours: totalMinutes / 60 });
          timeText = `；按你给的每筒 ${fmt164(minutesPerLoad)} 分钟，一筒接一筒共约 ${fmt164(totalMinutes)} 分钟（约 ${fmt164(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`;
        }
        Object.assign(details, { totalKg, kgPerLoad, loadsExact, loadsNeeded,
          lastLoadKg, spareCapacityKg, ...extra });
        lines.push(`按你给的一共 ${fmt164(totalKg)} 公斤、每筒装 ${fmt164(kgPerLoad)} 公斤：约合 ${fmt164(loadsExact)} 筒，要洗 ${loadsNeeded} 筒（向上取整），最后一筒约 ${fmt164(lastLoadKg)} 公斤、这一筒还空约 ${fmt164(spareCapacityKg)} 公斤的量${timeText}`);
        lines.push("（一共多少公斤、每筒装多少公斤、每筒几分钟都由你给，不内置任何洗衣机容量或装载量；装得满不满、洗得净不净不判断）");
        break;
      }
      case "detergent": {
        need(["mlPerLoad", "loads"], "每筒用多少毫升+筒数");
        const mlPerLoad = posOf("mlPerLoad", "每筒用多少毫升", 1e12);
        const loads = intOf("loads", "筒数", 1, 1e9);
        if (field("pricePerBottle") !== undefined && field("bottleMl") === undefined)
          bad(`pricePerBottle + bottleMl （一瓶多少钱+一瓶多少毫升） go together — how many millilitres a bottle holds is yours to give and no bottle size is built in or guessed; nothing was done`);
        const bottleMl = optPos("bottleMl", "一瓶多少毫升", 1e12);
        const pricePerBottle = optRanged("pricePerBottle", "一瓶多少钱", 0, 1e12);
        const alreadyHaveMl = field("alreadyHaveMl") === undefined ? undefined
          : ranged("alreadyHaveMl", "家里还剩多少毫升", 0, 1e12);
        const totalMl = finite(mlPerLoad * loads, "millilitres and loads");
        const needToBuyMl = Math.max(totalMl - (alreadyHaveMl ?? 0), 0);
        const extra: Record<string, unknown> = {};
        let bottleText = "（未给一瓶多少毫升，要几瓶未算并明说）";
        if (bottleMl !== undefined) {
          const bottlesExact = needToBuyMl / bottleMl;
          const bottlesNeeded = Math.ceil(bottlesExact);
          const leftoverMl = finite((alreadyHaveMl ?? 0) + bottlesNeeded * bottleMl - totalMl,
            "bottles and millilitres");
          Object.assign(extra, { bottleMl, bottlesExact, bottlesNeeded, leftoverMl });
          bottleText = `；按你给的一瓶 ${fmt164(bottleMl)} 毫升，${alreadyHaveMl !== undefined ? `家里还剩 ${fmt164(alreadyHaveMl)} 毫升、还要备约 ${fmt164(needToBuyMl)} 毫升，` : "未给家里还剩多少毫升、按全部要新备算并明说，"}约合 ${fmt164(bottlesExact)} 瓶，要买 ${bottlesNeeded} 瓶（向上取整），备齐后约剩 ${fmt164(leftoverMl)} 毫升`;
          if (pricePerBottle !== undefined) {
            const cost = finite(bottlesNeeded * pricePerBottle, "bottles and price");
            Object.assign(extra, { pricePerBottle, cost, costPerLoad: cost / loads });
            bottleText += `；按你给的一瓶 ${toolMoneyText(pricePerBottle, cur)}，${bottlesNeeded} 瓶共 ${toolMoneyText(cost, cur)}（摊到每筒约 ${toolMoneyText(cost / loads, cur)}）`;
          } else {
            bottleText += "（未给一瓶多少钱，共多少钱未算并明说）";
          }
        } else if (alreadyHaveMl !== undefined) {
          bottleText = `；家里按你给的还剩 ${fmt164(alreadyHaveMl)} 毫升，还差约 ${fmt164(needToBuyMl)} 毫升（未给一瓶多少毫升，要几瓶未算并明说）`;
        }
        Object.assign(details, { mlPerLoad, loads, totalMl, totalLiters: totalMl / 1000,
          ...(alreadyHaveMl !== undefined ? { alreadyHaveMl } : {}),
          needToBuyMl, ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每筒 ${fmt164(mlPerLoad)} 毫升、共 ${loads} 筒：共约 ${fmt164(totalMl)} 毫升（约 ${fmt164(totalMl / 1000)} 升，毫升换升是同单位直算）${bottleText}`);
        lines.push("（每筒用多少毫升、筒数、一瓶多少毫升多少钱、家里还剩多少都由你给，不内置任何洗涤剂用量或价表；用得对不对、够不够不判断）");
        break;
      }
      case "utilities": {
        need(["loads"], "筒数");
        const loads = intOf("loads", "筒数", 1, 1e9);
        if (field("litersPerLoad") === undefined && field("kwhPerLoad") === undefined)
          bad(`op=utilities （水电用量） needs at least one of litersPerLoad/kwhPerLoad （每筒多少升水/每筒多少度电） — the per-load use is yours to give and no water or electricity use is built in or guessed; nothing was done`);
        if (field("pricePerLiter") !== undefined && field("litersPerLoad") === undefined)
          bad(`pricePerLiter + litersPerLoad （一升水多少钱+每筒多少升水） go together — how many litres a load uses is yours to give and no water use is built in or guessed; nothing was done`);
        if (field("pricePerKwh") !== undefined && field("kwhPerLoad") === undefined)
          bad(`pricePerKwh + kwhPerLoad （一度电多少钱+每筒多少度电） go together — how many kilowatt-hours a load uses is yours to give and no electricity use is built in or guessed; nothing was done`);
        const litersPerLoad = optPos("litersPerLoad", "每筒多少升水", 1e12);
        const kwhPerLoad = optPos("kwhPerLoad", "每筒多少度电", 1e12);
        const pricePerLiter = optRanged("pricePerLiter", "一升水多少钱", 0, 1e12);
        const pricePerKwh = optRanged("pricePerKwh", "一度电多少钱", 0, 1e12);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let totalCost = 0;
        let priced = 0;
        if (litersPerLoad !== undefined) {
          const totalLiters = finite(litersPerLoad * loads, "litres and loads");
          extra.litersPerLoad = litersPerLoad;
          extra.totalLiters = totalLiters;
          let part = `水按你给的每筒 ${fmt164(litersPerLoad)} 升共约 ${fmt164(totalLiters)} 升`;
          if (pricePerLiter !== undefined) {
            const waterCost = finite(totalLiters * pricePerLiter, "litres and price");
            extra.pricePerLiter = pricePerLiter;
            extra.waterCost = waterCost;
            totalCost = finite(totalCost + waterCost, "utility parts");
            priced++;
            part += `，按你给的一升 ${toolMoneyText(pricePerLiter, cur)} 共 ${toolMoneyText(waterCost, cur)}`;
          } else {
            part += "（未给一升水多少钱，水费未算并明说）";
          }
          parts.push(part);
        }
        if (kwhPerLoad !== undefined) {
          const totalKwh = finite(kwhPerLoad * loads, "kilowatt-hours and loads");
          extra.kwhPerLoad = kwhPerLoad;
          extra.totalKwh = totalKwh;
          let part = `电按你给的每筒 ${fmt164(kwhPerLoad)} 度共约 ${fmt164(totalKwh)} 度`;
          if (pricePerKwh !== undefined) {
            const electricCost = finite(totalKwh * pricePerKwh, "kilowatt-hours and price");
            extra.pricePerKwh = pricePerKwh;
            extra.electricCost = electricCost;
            totalCost = finite(totalCost + electricCost, "utility parts");
            priced++;
            part += `，按你给的一度 ${toolMoneyText(pricePerKwh, cur)} 共 ${toolMoneyText(electricCost, cur)}`;
          } else {
            part += "（未给一度电多少钱，电费未算并明说）";
          }
          parts.push(part);
        }
        Object.assign(details, { loads, ...extra,
          ...(priced ? { totalCost, costPerLoad: totalCost / loads } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`共 ${loads} 筒：${parts.join("；")}${priced ? `；已算部分共 ${toolMoneyText(totalCost, cur)}，摊到每筒约 ${toolMoneyText(totalCost / loads, cur)}` : ""}`);
        lines.push("（筒数、每筒多少升水多少度电、一升一度的价钱都由你给，不内置任何用水用电量或水电价表；费不费水电、贵不贵不判断，阶梯价是 tariff_calc）");
        break;
      }
      case "drying": {
        need(["items", "itemsPerBatch"], "一共几件衣服+每批晾几件");
        const items = intOf("items", "一共几件衣服", 1, 1e12);
        const itemsPerBatch = intOf("itemsPerBatch", "每批晾几件", 1, 1e12);
        const minutesPerBatch = optPos("minutesPerBatch", "每批几分钟", 1e9);
        const batchesPerDay = field("batchesPerDay") === undefined ? undefined
          : intOf("batchesPerDay", "每天晾几批", 1, 1e9);
        const batchesExact = items / itemsPerBatch;
        const batchesNeeded = Math.ceil(batchesExact);
        const lastBatchItems = items - (batchesNeeded - 1) * itemsPerBatch;
        const spareSlots = batchesNeeded * itemsPerBatch - items;
        const extra: Record<string, unknown> = {};
        let timeText = "（未给每批几分钟，一批接一批共多久未算并明说）";
        if (minutesPerBatch !== undefined) {
          const totalMinutes = finite(batchesNeeded * minutesPerBatch, "batches and minutes");
          Object.assign(extra, { minutesPerBatch, totalMinutes, totalHours: totalMinutes / 60 });
          timeText = `；按你给的每批 ${fmt164(minutesPerBatch)} 分钟，一批接一批共约 ${fmt164(totalMinutes)} 分钟（约 ${fmt164(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`;
        }
        let daysText = "（未给每天晾几批，要几天未算并明说）";
        if (batchesPerDay !== undefined) {
          const daysNeeded = Math.ceil(batchesNeeded / batchesPerDay);
          Object.assign(extra, { batchesPerDay, daysNeeded });
          daysText = `；按你给的每天 ${batchesPerDay} 批，要 ${daysNeeded} 天（向上取整）`;
        }
        Object.assign(details, { items, itemsPerBatch, batchesExact, batchesNeeded,
          lastBatchItems, spareSlots, ...extra });
        lines.push(`按你给的一共 ${items} 件、每批 ${itemsPerBatch} 件：约合 ${fmt164(batchesExact)} 批，要晾 ${batchesNeeded} 批（向上取整），最后一批 ${lastBatchItems} 件、这一批还空 ${spareSlots} 件的量${timeText}${daysText}`);
        lines.push("（一共几件、每批几件、每批几分钟、每天几批都由你给，不内置任何晾晒量或烘干时长；干没干透、这样晾行不行不判断）");
        break;
      }
      case "schedule": {
        need(["loadsPerWeek", "minutesPerLoad"], "每周洗几筒+每筒洗几分钟");
        const loadsPerWeek = intOf("loadsPerWeek", "每周洗几筒", 1, 1e9);
        const minutesPerLoad = posOf("minutesPerLoad", "每筒洗几分钟", 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "周数", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人分", 1, 1e9);
        const minutesPerWeek = finite(loadsPerWeek * minutesPerLoad, "loads and minutes");
        const extra: Record<string, unknown> = {};
        let periodText = "（未给周数，这段时间共洗多久未算并明说）";
        if (weeks !== undefined) {
          const loadsTotal = finite(loadsPerWeek * weeks, "loads and weeks");
          const minutesTotal = finite(minutesPerWeek * weeks, "minutes and weeks");
          Object.assign(extra, { weeks, loadsTotal, minutesTotal,
            hoursTotal: minutesTotal / 60 });
          periodText = `；按每周这个数算 ${weeks} 周，共 ${fmt164(loadsTotal)} 筒、约 ${fmt164(minutesTotal)} 分钟（约 ${fmt164(minutesTotal / 60)} 小时）`;
        }
        let peopleText = "（未给几个人分，每人多少未算并明说）";
        if (people !== undefined) {
          Object.assign(extra, { people,
            loadsPerPersonPerWeek: loadsPerWeek / people,
            minutesPerPersonPerWeek: minutesPerWeek / people });
          peopleText = `；按你给的 ${people} 个人平均分，每人每周约 ${fmt164(loadsPerWeek / people)} 筒、约 ${fmt164(minutesPerWeek / people)} 分钟`;
        }
        Object.assign(details, { loadsPerWeek, minutesPerLoad, minutesPerWeek,
          hoursPerWeek: minutesPerWeek / 60, ...extra });
        lines.push(`按你给的每周 ${loadsPerWeek} 筒、每筒 ${fmt164(minutesPerLoad)} 分钟：每周共约 ${fmt164(minutesPerWeek)} 分钟（约 ${fmt164(minutesPerWeek / 60)} 小时，分钟换小时是同单位直算）${periodText}${peopleText}`);
        lines.push("（每周几筒、每筒几分钟、周数、几个人分都由你给，不内置任何洗涤频率或时长；洗得勤不勤、排得合不合理不判断）");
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
          { name: "detergentPerMonth", zh: "洗涤剂", totalKey: "detergentTotal" },
          { name: "waterElectricPerMonth", zh: "水电", totalKey: "waterElectricTotal" },
          { name: "servicePerMonth", zh: "外送洗", totalKey: "serviceTotal" },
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
          bad(`op=budget （洗衣支出） needs at least one of detergentPerMonth/waterElectricPerMonth/servicePerMonth/otherPerMonth/fixedTotal （洗涤剂每月/水电每月/外送洗每月/其他每月/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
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
    const footer = "（一共多少公斤衣服、每筒装多少公斤、每筒洗几分钟、每筒用多少毫升、筒数、一瓶多少毫升多少钱、家里还剩多少毫升、每筒多少升水多少度电、一升一度的价钱、一共几件、每批几件几分钟、每天几批、每周几筒、周数、几个人分、每月各笔多少钱一律由你给，不内置任何洗衣机容量、装载量、洗涤剂用量、用水用电量、晾晒量、烘干时长或价表；"
      + "单位都写在字段名里不偷换（公斤是公斤、毫升是毫升、升是升、度是千瓦时、分钟是分钟），毫升换升、分钟换小时是同单位直算；只算数，不判断装得满不满、用得对不对或洗得净不净；家居用量是 home_calc、电器功率是 energy_calc、阶梯价是 tariff_calc、布料是 sewing_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "laundry_calc",
    description: "Deterministic laundry quantities — never work out multiply-add-divide arithmetic in your head （洗衣计算 洗几筒 一共洗几筒 洗涤剂用量 一瓶洗衣液用多久 水电用量 洗一次多少水多少电 晾晒烘干 晾几批烘干多久 洗涤排期 每周洗多久 洗衣支出 每月洗衣多少钱）. No machine capacity, load size, detergent dose, water or electricity use, drying time, price or customary spend built in: every kilogram/millilitre/litre/kilowatt-hour/item/minute/price figure is the user's, and a missing figure refuses instead of guessing (bottle price without bottle volume, water price without litres per load and electricity price without kilowatt-hours per load refuse, per-day without the user's days-per-month is stated uncalculated, never defaulted to 30). Arithmetic on the user's figures only — whether a load is too full, a dose is right, or clothes are clean enough is not judged. Units are named in the field (totalKg kilograms, mlPerLoad millilitres, litersPerLoad litres, kwhPerLoad kilowatt-hours); millilitres to litres and minutes to hours are same-unit arithmetic. op=loads totalKg+kgPerLoad (user-given, required) (+minutesPerLoad) -> loads exact/needed rounded up, last load kilograms, spare capacity and total minutes. op=detergent mlPerLoad+loads (user-given, required) (+bottleMl, +pricePerBottle with bottleMl, +alreadyHaveMl) -> total millilitres and litres, still to buy, bottles exact/needed rounded up, leftover and cost. op=utilities loads plus at least one of litersPerLoad/kwhPerLoad (user-given, required; +pricePerLiter with litersPerLoad, +pricePerKwh with kwhPerLoad) -> total litres and kilowatt-hours, part costs, total cost and cost per load. op=drying items+itemsPerBatch (user-given, required) (+minutesPerBatch, +batchesPerDay) -> batches exact/needed rounded up, last batch items, spare slots, total minutes and days needed. op=schedule loadsPerWeek+minutesPerLoad (user-given, required) (+weeks, +people) -> minutes and hours per week, period loads and minutes, per-person split. op=budget months plus at least one of detergentPerMonth/waterElectricPerMonth/servicePerMonth/otherPerMonth/fixedTotal (+daysPerMonth) -> part subtotals, total, per month and per day. Missing op inferred only from an unambiguous field set. Home quantities home_calc, appliance power energy_calc, tariff tiers tariff_calc, fabric sewing_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC164).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "loads 洗几筒， detergent 洗涤剂用量， utilities 水电用量， drying 晾晒烘干， schedule 洗涤排期， budget 洗衣支出 (inferred from an unambiguous field set only)",
            totalKg: "total laundry in kilograms （一共多少公斤衣服， user-given) for op=loads",
            kgPerLoad: "kilograms put in per load （每筒装多少公斤， user-given) for op=loads; never built in",
            minutesPerLoad: "minutes per load （每筒洗几分钟， user-given) for op=loads/schedule; never built in",
            mlPerLoad: "detergent millilitres per load （每筒用多少毫升， user-given) for op=detergent; never built in",
            loads: "number of loads （筒数） for op=detergent/utilities",
            bottleMl: "millilitres per bottle （一瓶多少毫升， user-given) for op=detergent; never built in",
            pricePerBottle: "price per bottle （一瓶多少钱， user-given) for op=detergent; needs bottleMl",
            alreadyHaveMl: "detergent millilitres already at home （家里还剩多少毫升， user-given) for op=detergent",
            litersPerLoad: "litres of water per load （每筒多少升水， user-given) for op=utilities; never built in",
            pricePerLiter: "price per litre of water （一升水多少钱， user-given) for op=utilities; needs litersPerLoad",
            kwhPerLoad: "kilowatt-hours per load （每筒多少度电， user-given) for op=utilities; never built in",
            pricePerKwh: "price per kilowatt-hour （一度电多少钱， user-given) for op=utilities; needs kwhPerLoad",
            items: "number of clothing items （一共几件衣服， user-given) for op=drying",
            itemsPerBatch: "items dried per batch （每批晾几件， user-given) for op=drying; never built in",
            minutesPerBatch: "minutes per drying batch （每批几分钟， user-given) for op=drying; never built in",
            batchesPerDay: "drying batches per day （每天晾几批， user-given) for op=drying",
            loadsPerWeek: "loads per week （每周洗几筒， user-given) for op=schedule; never built in",
            weeks: "number of weeks （周数） for op=schedule",
            people: "people sharing the laundry （几个人分， user-given) for op=schedule",
            months: "number of months （月数） for op=budget",
            detergentPerMonth: "detergent spend per month （洗涤剂每月多少钱， user-given) for op=budget; never built in",
            waterElectricPerMonth: "water and electricity spend per month （水电每月多少钱， user-given) for op=budget; never built in",
            servicePerMonth: "laundry-service spend per month （外送洗每月多少钱， user-given) for op=budget; never built in",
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
  }, laundryCalc);
}
