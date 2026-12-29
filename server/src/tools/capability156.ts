// loop156 capability batch: aquarium_calc — deterministic aquarium
// quantities （鱼缸计算 水体体积 换水量 添加量 过滤流量 容积分配
// 底砂用量 鱼缸多少升）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 186-tool catalog prices subscriptions, transit,
// parking, taxi rides, mobile plans, shipping, rent, deals, dining
// bills, storage, garden, pet and 3D-print quantities, but nothing
// does aquarium quantities: grep aquarium/fish-tank/鱼缸/水族 in
// every tool source hits nothing. "60x30 水高 35 的缸多少升水"
// / "100 升每次换三成、换 3 次老水还剩多少、10 升桶提几桶"
// / "说明书每 10 升加 5 毫升、100 升加多少、一瓶 250 毫升
// 够几次" / "100 升想每小时循环 6 遍要多大流量、泵 800 升
// 每小时是几遍" / "按每条 10 升算 100 升能放几条、已有 6 条
// 还能加几条" / "60x30 铺 5 厘米底砂多少升、密度每升 1.6
// 公斤多少公斤买几袋" fall back to the model doing box-volume,
// sequential-dilution, floor/ceiling arithmetic in its head, where
// one slip is a wrong dose or a tank that runs short.
// Rules (stated in results): NO species or stocking density, water
// parameter, additive or medicine dose, water-change percent,
// filter turnover target, substrate depth or density, water
// density or price is built in — every rate, percent, density and
// price is the user's (read off the label, the manual or the
// shop), never a customary default (no litres-per-fish rule, no
// turnover rule, no 1 kg/L) looked up or assumed; a missing rate,
// density or price refuses instead of guessing one. This tool does
// arithmetic on the user's figures only: it does not judge whether
// a fish, dose, change or setup suits a tank, and says so. Units
// are named in the field and never converted silently (lengthCm
// centimetres, tankLiters litres, mlPer10Liters millilitres per
// 10 litres, pumpLitersPerHour litres per hour). Whole fish and
// whole doses from a container are a floor and buckets, containers
// and bags to buy a ceiling, both stated. Sequential water changes
// leave (1 - fraction)^times of the old water, stated, not a
// water-quality judgement. Unknown / credential-shaped / unrelated
// fields refuse by name (credential check via the D85 toolSpecGuard
// core, which reads the credential-field leaf), credential values
// never echoed, parameter errors never echo the raw string, names
// echo only in safe shape.
// Arithmetic only — no stocking, dosing or purchase advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt156(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef156 { zh: string; fields: string[] }
const OPS156: Record<string, OpDef156> = {
  volume: { zh: "水体体积", fields: ["lengthCm", "widthCm", "waterHeightCm", "displacementLiters", "densityKgPerLiter"] },
  change: { zh: "换水量", fields: ["tankLiters", "changePercent", "changeLiters", "times", "bucketLiters"] },
  dose: { zh: "添加量", fields: ["tankLiters", "mlPerLiter", "mlPer10Liters", "gramsPerLiter", "gramsPer10Liters", "bottleMl", "containerGrams", "pricePerContainer", "doses", "currency"] },
  flow: { zh: "过滤流量", fields: ["tankLiters", "turnoverPerHour", "pumpLitersPerHour", "pumpCount"] },
  stock: { zh: "容积分配", fields: ["tankLiters", "litersPerFish", "currentFish", "wantedFish"] },
  substrate: { zh: "底砂用量", fields: ["lengthCm", "widthCm", "depthCm", "densityKgPerLiter", "bagKg", "pricePerBag", "currency"] },
};
const OP_ALIAS156: Record<string, string> = {
  volume: "volume", "水体体积": "volume", "鱼缸多少升": "volume", "水量": "volume", "容积": "volume",
  change: "change", "换水量": "change", "换多少水": "change", "换水": "change",
  dose: "dose", "添加量": "dose", "加多少": "dose", "用量": "dose", "下药量": "dose",
  flow: "flow", "过滤流量": "flow", "流量": "flow", "循环几遍": "flow", "水泵流量": "flow",
  stock: "stock", "容积分配": "stock", "能放几条": "stock", "放几条鱼": "stock",
  substrate: "substrate", "底砂用量": "substrate", "底砂多少": "substrate", "铺砂": "substrate",
};

const SPEC156: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  lengthCm: ["lengthCm", "长厘米", "缸长厘米"],
  widthCm: ["widthCm", "宽厘米", "缸宽厘米"],
  waterHeightCm: ["waterHeightCm", "水高厘米", "水位厘米"],
  displacementLiters: ["displacementLiters", "占水升", "造景占水升"],
  densityKgPerLiter: ["densityKgPerLiter", "每升公斤", "密度每升公斤"],
  tankLiters: ["tankLiters", "缸升数", "水体升"],
  changePercent: ["changePercent", "换水百分比", "换百分之几"],
  changeLiters: ["changeLiters", "换水升", "每次换升"],
  times: ["times", "换几次", "次数"],
  bucketLiters: ["bucketLiters", "桶升", "一桶多少升"],
  mlPerLiter: ["mlPerLiter", "每升毫升", "一升加毫升"],
  mlPer10Liters: ["mlPer10Liters", "每十升毫升", "十升加毫升"],
  gramsPerLiter: ["gramsPerLiter", "每升克", "一升加克"],
  gramsPer10Liters: ["gramsPer10Liters", "每十升克", "十升加克"],
  bottleMl: ["bottleMl", "一瓶毫升", "瓶装毫升"],
  containerGrams: ["containerGrams", "一罐克", "包装克数"],
  pricePerContainer: ["pricePerContainer", "每瓶价格", "每罐价格"],
  doses: ["doses", "加几次", "添加次数"],
  turnoverPerHour: ["turnoverPerHour", "每小时遍数", "循环遍数"],
  pumpLitersPerHour: ["pumpLitersPerHour", "泵每小时升", "流量升每小时"],
  pumpCount: ["pumpCount", "泵台数", "几台泵"],
  litersPerFish: ["litersPerFish", "每条升", "一条鱼多少升"],
  currentFish: ["currentFish", "已有条数", "现有鱼数"],
  wantedFish: ["wantedFish", "想放条数", "目标条数"],
  depthCm: ["depthCm", "铺厚厘米", "底砂厚厘米"],
  bagKg: ["bagKg", "一袋公斤", "每袋公斤"],
  pricePerBag: ["pricePerBag", "每袋价格", "一袋多少钱"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability156Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const aquariumCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC156, "aquarium_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC156, name, "aquarium_calc", "json");
    const present = Object.keys(SPEC156).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS156[key] ?? OP_ALIAS156[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS156).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (bare box geometry is geometry_calc/solid_calc, pet quantities are pet_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("waterHeightCm", "displacementLiters") && subset(OPS156.volume!.fields)) op = "volume";
      else if (has("depthCm", "bagKg", "pricePerBag") && subset(OPS156.substrate!.fields)) op = "substrate";
      else if (has("changePercent", "changeLiters", "bucketLiters") && subset(OPS156.change!.fields)) op = "change";
      else if (has("mlPerLiter", "mlPer10Liters", "gramsPerLiter", "gramsPer10Liters", "bottleMl", "containerGrams", "pricePerContainer") && subset(OPS156.dose!.fields)) op = "dose";
      else if (has("turnoverPerHour", "pumpLitersPerHour", "pumpCount") && subset(OPS156.flow!.fields)) op = "flow";
      else if (has("litersPerFish", "currentFish", "wantedFish") && subset(OPS156.stock!.fields)) op = "stock";
      if (!op)
        bad(`aquarium_calc needs op （类型，如 水体体积/换水量/添加量/过滤流量/容积分配/底砂用量） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS156[op!]!.zh}）`;
    }
    const def = OPS156[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt156(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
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
    const ceilEps = (x: number): number => Math.ceil(x - 1e-9);
    const floorEps = (x: number): number => Math.floor(x + 1e-9);
    const finite = (x: number, what: string): number => {
      if (!Number.isFinite(x) || Math.abs(x) > 1e15)
        bad(`the given ${what} run past what can be priced here; nothing was done`);
      return x;
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);
    const strayCurrency = (priceNames: string[]): void => {
      if (field("currency") !== undefined && priceNames.every((nm) => field(nm) === undefined))
        bad(`currency with no ${priceNames.join("/")} has nothing to price — give a price or drop currency; nothing was done`);
    };

    switch (op) {
      case "volume": {
        for (const nm of ["lengthCm", "widthCm", "waterHeightCm"] as const) {
          if (field(nm) === undefined)
            bad(`op=volume （水体体积） needs lengthCm + widthCm + waterHeightCm together （长厘米+宽厘米+水高厘米） — a missing side is not guessed; nothing was done`);
        }
        const lengthCm = posOf("lengthCm", "长厘米", 1e9);
        const widthCm = posOf("widthCm", "宽厘米", 1e9);
        const waterHeightCm = posOf("waterHeightCm", "水高厘米", 1e9);
        const grossLiters = finite(lengthCm * widthCm * waterHeightCm / 1000, "tank dimensions");
        const displacementLiters = optRanged("displacementLiters", "占水升", 0, 1e12) ?? 0;
        if (displacementLiters >= grossLiters)
          bad(`displacementLiters （占水升） must be below the gross ${fmt156(grossLiters)} litres — decor cannot displace the whole tank; nothing was done`);
        const netLiters = grossLiters - displacementLiters;
        const densityKgPerLiter = optPos("densityKgPerLiter", "每升公斤", 1e6);
        const weightKg = densityKgPerLiter !== undefined
          ? finite(netLiters * densityKgPerLiter, "litres and density") : undefined;
        Object.assign(details, { lengthCm, widthCm, waterHeightCm,
          grossLiters, displacementLiters, netLiters,
          cubicMeters: netLiters / 1000,
          surfaceSquareMeters: lengthCm * widthCm / 10000,
          ...(densityKgPerLiter !== undefined ? { densityKgPerLiter, weightKg } : {}) });
        lines.push(`长 ${fmt156(lengthCm)} 厘米、宽 ${fmt156(widthCm)} 厘米、水高 ${fmt156(waterHeightCm)} 厘米：毛容积约 ${fmt156(grossLiters)} 升${displacementLiters > 0 ? `，减你给的造景/底砂占水 ${fmt156(displacementLiters)} 升，净水约 ${fmt156(netLiters)} 升` : "（未给占水升，按零算并明说）"}（约 ${fmt156(netLiters / 1000)} 立方米，水面约 ${fmt156(lengthCm * widthCm / 10000)} 平方米）${weightKg !== undefined ? `；按你给的每升 ${fmt156(densityKgPerLiter!)} 公斤，水重约 ${fmt156(weightKg)} 公斤` : "（未给每升公斤，水重未算并明说，不假设每升一公斤）"}`);
        lines.push("（按长方体直算：玻璃厚度、缸体弧度、过滤仓水量一律不内置；占水升和每升公斤都由你给，不判断承重够不够）");
        break;
      }
      case "change": {
        const tankLiters = posOf("tankLiters", "缸升数", 1e12);
        const hasPercent = field("changePercent") !== undefined;
        const hasLiters = field("changeLiters") !== undefined;
        if (hasPercent && hasLiters)
          bad(`give changePercent （换水百分比） or changeLiters （换水升）, not both — which one governs is not guessed; nothing was done`);
        if (!hasPercent && !hasLiters)
          bad(`op=change （换水量） needs changePercent （换水百分比） or changeLiters （换水升） — how much to change is yours and is never built in; nothing was done`);
        let fraction: number;
        let perChangeLiters: number;
        if (hasPercent) {
          const changePercent = posOf("changePercent", "换水百分比", 100);
          fraction = changePercent / 100;
          perChangeLiters = tankLiters * fraction;
          Object.assign(details, { form: "percent", changePercent });
        } else {
          perChangeLiters = posOf("changeLiters", "换水升", 1e12);
          if (perChangeLiters > tankLiters)
            bad(`changeLiters （换水升） must not exceed tankLiters （缸升数） ${fmt156(tankLiters)} litres; nothing was done`);
          fraction = perChangeLiters / tankLiters;
          Object.assign(details, { form: "liters", changeLiters: perChangeLiters });
        }
        const times = optInt("times", "换几次", 1, 1000000) ?? 1;
        const bucketLiters = optPos("bucketLiters", "桶升", 1e12);
        const totalChangedLiters = finite(perChangeLiters * times, "change and times");
        const oldWaterRemainingPercent = (1 - fraction) ** times * 100;
        const extra: Record<string, unknown> = {};
        let bucketText = "";
        if (bucketLiters !== undefined) {
          const bucketsPerChange = ceilEps(perChangeLiters / bucketLiters);
          Object.assign(extra, { bucketLiters, bucketsPerChange,
            totalBuckets: bucketsPerChange * times });
          bucketText = `；按一桶 ${fmt156(bucketLiters)} 升，每次提 ${bucketsPerChange} 桶（向上取整）${times > 1 ? `，共 ${bucketsPerChange * times} 桶` : ""}`;
        }
        Object.assign(details, { tankLiters, fraction,
          changePercentOut: fraction * 100, perChangeLiters, times,
          totalChangedLiters, oldWaterRemainingPercent, ...extra });
        lines.push(`${fmt156(tankLiters)} 升水、每次换 ${fmt156(fraction * 100)}%：每次约 ${fmt156(perChangeLiters)} 升${times > 1 ? `，换 ${times} 次共换出约 ${fmt156(totalChangedLiters)} 升` : ""}，换完老水约剩 ${fmt156(oldWaterRemainingPercent)}%${bucketText}`);
        lines.push("（换多少、换几次都由你给，不内置任何换水比例或频率；老水剩余是每次换完混匀再换的直线直算（1-比例）的次数次方，不是水质判断）");
        break;
      }
      case "dose": {
        strayCurrency(["pricePerContainer"]);
        const tankLiters = posOf("tankLiters", "缸升数", 1e12);
        const rateNames = ["mlPerLiter", "mlPer10Liters", "gramsPerLiter", "gramsPer10Liters"] as const;
        const given = rateNames.filter((nm) => field(nm) !== undefined);
        if (given.length === 0)
          bad(`op=dose （添加量） needs one label rate: mlPerLiter / mlPer10Liters / gramsPerLiter / gramsPer10Liters （每升毫升/每十升毫升/每升克/每十升克） — the dose rate is read off your label and is never built in; nothing was done`);
        if (given.length > 1)
          bad(`give one label rate only (${given.join(", ")} given) — which one governs is not guessed; nothing was done`);
        const rateName = given[0]!;
        const isMl = rateName.startsWith("ml");
        const per10 = rateName.includes("10");
        const rate = posOf(rateName, isMl ? "标签毫升率" : "标签克率", 1e12);
        const perDose = finite(tankLiters * rate / (per10 ? 10 : 1), "tank litres and rate");
        const unit = isMl ? "毫升" : "克";
        const bottleMl = optPos("bottleMl", "一瓶毫升", 1e12);
        const containerGrams = optPos("containerGrams", "一罐克", 1e12);
        if (isMl && containerGrams !== undefined)
          bad(`containerGrams （一罐克） does not match a millilitre rate — give bottleMl （一瓶毫升） or a gram rate; units are not swapped silently; nothing was done`);
        if (!isMl && bottleMl !== undefined)
          bad(`bottleMl （一瓶毫升） does not match a gram rate — give containerGrams （一罐克） or a millilitre rate; units are not swapped silently; nothing was done`);
        const containerSize = isMl ? bottleMl : containerGrams;
        const pricePerContainer = optRanged("pricePerContainer", "每瓶/罐价格", 0, 1e9);
        if (pricePerContainer !== undefined && containerSize === undefined)
          bad(`pricePerContainer （每瓶/罐价格） needs ${isMl ? "bottleMl （一瓶毫升）" : "containerGrams （一罐克）"} — how much a container holds is not guessed; nothing was done`);
        const doses = optInt("doses", "加几次", 1, 1000000) ?? 1;
        const totalAmount = finite(perDose * doses, "per-dose amount and doses");
        const extra: Record<string, unknown> = {};
        let containerText = "";
        if (containerSize !== undefined) {
          const containersNeeded = ceilEps(totalAmount / containerSize);
          const dosesPerContainer = floorEps(containerSize / perDose);
          Object.assign(extra, { containerSize, containersNeeded,
            dosesPerContainer,
            ...(pricePerContainer !== undefined
              ? { pricePerContainer, totalPrice: containersNeeded * pricePerContainer,
                  ...(cur ? { currency: cur } : {}) } : {}) });
          containerText = `；按一${isMl ? "瓶" : "罐"} ${fmt156(containerSize)} ${unit}，一${isMl ? "瓶" : "罐"}够整 ${dosesPerContainer} 次（向下取整），${doses} 次要 ${containersNeeded} ${isMl ? "瓶" : "罐"}（向上取整）${pricePerContainer !== undefined ? `，共 ${toolMoneyText(containersNeeded * pricePerContainer, cur)}` : ""}`;
        }
        Object.assign(details, { tankLiters, rateName, rate,
          unit: isMl ? "ml" : "g", perDose, doses, totalAmount, ...extra });
        lines.push(`${fmt156(tankLiters)} 升水、按你给的标签率每${per10 ? "十升" : "升"} ${fmt156(rate)} ${unit}：每次约 ${fmt156(perDose)} ${unit}${doses > 1 ? `，${doses} 次共约 ${fmt156(totalAmount)} ${unit}` : ""}${containerText}`);
        lines.push("（标签率、瓶罐量、价格都由你给，不内置任何添加剂/药物用量、不查价；只按你的标签数算术，不判断该不该加、加多少合适）");
        break;
      }
      case "flow": {
        const tankLiters = posOf("tankLiters", "缸升数", 1e12);
        const hasTurnover = field("turnoverPerHour") !== undefined;
        const hasPump = field("pumpLitersPerHour") !== undefined;
        if (hasTurnover && hasPump)
          bad(`give turnoverPerHour （每小时遍数，算要多大流量） or pumpLitersPerHour （泵每小时升，算循环几遍）, not both — which one governs is not guessed; nothing was done`);
        if (!hasTurnover && !hasPump)
          bad(`op=flow （过滤流量） needs turnoverPerHour （每小时遍数） or pumpLitersPerHour （泵每小时升） — the turnover target is yours and is never built in; nothing was done`);
        const pumpCount = optInt("pumpCount", "泵台数", 1, 100000) ?? 1;
        let turnover: number;
        let totalFlow: number;
        let basisText: string;
        if (hasTurnover) {
          turnover = posOf("turnoverPerHour", "每小时遍数", 1e9);
          totalFlow = finite(tankLiters * turnover, "tank litres and turnover");
          basisText = `${fmt156(tankLiters)} 升、按你给的每小时循环 ${fmt156(turnover)} 遍`;
          Object.assign(details, { form: "turnover-to-flow" });
        } else {
          const pumpLitersPerHour = posOf("pumpLitersPerHour", "泵每小时升", 1e12);
          totalFlow = finite(pumpLitersPerHour * pumpCount, "pump flow and count");
          turnover = totalFlow / tankLiters;
          basisText = `${fmt156(tankLiters)} 升、泵每小时 ${fmt156(pumpLitersPerHour)} 升${pumpCount > 1 ? ` × ${pumpCount} 台` : ""}`;
          Object.assign(details, { form: "flow-to-turnover", pumpLitersPerHour });
        }
        const minutesPerTurnover = 60 / turnover;
        Object.assign(details, { tankLiters, turnoverPerHour: turnover,
          totalLitersPerHour: totalFlow, pumpCount,
          perPumpLitersPerHour: totalFlow / pumpCount, minutesPerTurnover });
        lines.push(`${basisText}：总流量约每小时 ${fmt156(totalFlow)} 升${pumpCount > 1 ? `，每台约每小时 ${fmt156(totalFlow / pumpCount)} 升` : ""}，循环一遍约 ${fmt156(minutesPerTurnover)} 分钟`);
        lines.push("（遍数、泵流量都由你给，不内置任何过滤倍数标准；扬程损耗、滤材堵塞一律不内置，铭牌流量以实测为准）");
        break;
      }
      case "stock": {
        const tankLiters = posOf("tankLiters", "缸升数", 1e12);
        if (field("litersPerFish") === undefined)
          bad(`op=stock （容积分配） needs litersPerFish （每条升） — the litres-per-fish figure is yours and is never built in (no stocking rule assumed); nothing was done`);
        const litersPerFish = posOf("litersPerFish", "每条升", 1e12);
        const currentFish = optInt("currentFish", "已有条数", 0, 1000000) ?? 0;
        const wantedFish = optInt("wantedFish", "想放条数", 1, 1000000);
        const maxFish = floorEps(tankLiters / litersPerFish);
        const canAdd = Math.max(0, maxFish - currentFish);
        const overBy = Math.max(0, currentFish - maxFish);
        const usedLiters = finite(currentFish * litersPerFish, "fish and litres per fish");
        const extra: Record<string, unknown> = {};
        let wantedText = "";
        if (wantedFish !== undefined) {
          const neededLiters = finite(wantedFish * litersPerFish, "wanted fish and litres");
          const shortfallLiters = Math.max(0, neededLiters - tankLiters);
          Object.assign(extra, { wantedFish, neededLiters, shortfallLiters,
            enough: shortfallLiters === 0 });
          wantedText = shortfallLiters === 0
            ? `；放 ${wantedFish} 条共需约 ${fmt156(neededLiters)} 升，够，还剩约 ${fmt156(tankLiters - neededLiters)} 升`
            : `；放 ${wantedFish} 条共需约 ${fmt156(neededLiters)} 升，还差约 ${fmt156(shortfallLiters)} 升`;
        }
        Object.assign(details, { tankLiters, litersPerFish, currentFish,
          maxFish, canAdd, overBy, usedLiters,
          remainingLiters: tankLiters - usedLiters, ...extra });
        lines.push(`${fmt156(tankLiters)} 升、按你给的每条 ${fmt156(litersPerFish)} 升：最多整 ${maxFish} 条（向下取整）${currentFish > 0 ? `，已有 ${currentFish} 条占约 ${fmt156(usedLiters)} 升，${overBy > 0 ? `已超出 ${overBy} 条` : `还能加 ${canAdd} 条`}` : "（未给已有条数，按零算并明说）"}${wantedText}`);
        lines.push("（每条多少升由你给，不内置任何鱼种/放养密度标准；只做容积除法，不判断能不能混养、适不适合你的缸）");
        break;
      }
      case "substrate": {
        strayCurrency(["pricePerBag"]);
        for (const nm of ["lengthCm", "widthCm", "depthCm"] as const) {
          if (field(nm) === undefined)
            bad(`op=substrate （底砂用量） needs lengthCm + widthCm + depthCm together （长厘米+宽厘米+铺厚厘米） — the depth is yours and is never built in; nothing was done`);
        }
        const lengthCm = posOf("lengthCm", "长厘米", 1e9);
        const widthCm = posOf("widthCm", "宽厘米", 1e9);
        const depthCm = posOf("depthCm", "铺厚厘米", 1e9);
        const volumeLiters = finite(lengthCm * widthCm * depthCm / 1000, "tank footprint and depth");
        const densityKgPerLiter = optPos("densityKgPerLiter", "每升公斤", 1e6);
        const bagKg = optPos("bagKg", "一袋公斤", 1e12);
        const pricePerBag = optRanged("pricePerBag", "每袋价格", 0, 1e9);
        if (bagKg !== undefined && densityKgPerLiter === undefined)
          bad(`bagKg （一袋公斤） needs densityKgPerLiter （每升公斤） — the substrate density is read off your bag and is never built in; nothing was done`);
        if (pricePerBag !== undefined && bagKg === undefined)
          bad(`pricePerBag （每袋价格） needs bagKg （一袋公斤） — how much a bag holds is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let weightText = "（未给每升公斤，公斤数未算并明说，不假设任何底砂密度）";
        if (densityKgPerLiter !== undefined) {
          const weightKg = finite(volumeLiters * densityKgPerLiter, "litres and density");
          Object.assign(extra, { densityKgPerLiter, weightKg });
          weightText = `；按你给的每升 ${fmt156(densityKgPerLiter)} 公斤，约 ${fmt156(weightKg)} 公斤`;
          if (bagKg !== undefined) {
            const bags = ceilEps(weightKg / bagKg);
            Object.assign(extra, { bagKg, bags,
              leftoverKg: bags * bagKg - weightKg,
              ...(pricePerBag !== undefined
                ? { pricePerBag, totalPrice: bags * pricePerBag,
                    ...(cur ? { currency: cur } : {}) } : {}) });
            weightText += `，按一袋 ${fmt156(bagKg)} 公斤要买 ${bags} 袋（向上取整，多出约 ${fmt156(bags * bagKg - weightKg)} 公斤）${pricePerBag !== undefined ? `，共 ${toolMoneyText(bags * pricePerBag, cur)}` : ""}`;
          }
        }
        Object.assign(details, { lengthCm, widthCm, depthCm,
          volumeLiters, ...extra });
        lines.push(`长 ${fmt156(lengthCm)} 厘米、宽 ${fmt156(widthCm)} 厘米、铺厚 ${fmt156(depthCm)} 厘米：底砂约 ${fmt156(volumeLiters)} 升${weightText}`);
        lines.push("（铺厚、每升公斤、袋重、价格都由你给，不内置任何底砂厚度或密度、不查价；坡度造型、压实沉降一律不内置）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每条升数/标签率/换水比例/循环遍数/密度/价格一律由你给，不内置任何鱼种放养密度、水质参数、添加剂或药物用量、换水比例、过滤倍数、底砂厚度密度或价表，不查价；"
      + "单位都写在字段名里不偷换（厘米/升/毫升/克/每小时升）；只算数，不判断鱼、用量或设置适不适合你的缸；裸几何是 geometry_calc/solid_calc、宠物用量是 pet_calc、园艺用量是 garden_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "aquarium_calc",
    description: "Deterministic aquarium quantities — never work out box-volume, sequential-dilution or floor/ceiling arithmetic in your head (鱼缸计算 水体体积 鱼缸多少升 换水量 换多少水 添加量 加多少 下药量 过滤流量 循环几遍 容积分配 能放几条 底砂用量 底砂多少）. No species or stocking density, water parameter, additive or medicine dose, water-change percent, filter turnover target, substrate depth or density, water density or price built in: every rate, percent, density and price is the user's (label, manual, shop), and a missing rate/density/price refuses instead of guessing (no litres-per-fish rule, turnover rule or 1 kg/L assumed). Arithmetic on the user's figures only — whether a fish, dose or setup suits a tank is not judged. Units are named in the field (lengthCm centimetres, tankLiters litres, mlPer10Liters ml per 10 litres, pumpLitersPerHour litres per hour). op=volume lengthCm+widthCm+waterHeightCm (+displacementLiters, +densityKgPerLiter for weight) -> gross/net litres, cubic metres, surface. op=change tankLiters+changePercent xor changeLiters (+times, +bucketLiters) -> litres per change, total changed, old-water percent left after sequential changes, buckets (ceiling). op=dose tankLiters+exactly one label rate mlPerLiter/mlPer10Liters/gramsPerLiter/gramsPer10Liters (+bottleMl/containerGrams matching the unit, +pricePerContainer, +doses) -> amount per dose and total, whole doses per container (floor), containers needed (ceiling) and price. op=flow tankLiters+turnoverPerHour xor pumpLitersPerHour (+pumpCount) -> required or actual litres per hour, per-pump flow, minutes per turnover. op=stock tankLiters+litersPerFish (user-given, required) (+currentFish, +wantedFish) -> whole fish that fit (floor), can-add/over-by, litres used/needed/shortfall. op=substrate lengthCm+widthCm+depthCm (+densityKgPerLiter for kilograms, +bagKg/+pricePerBag) -> substrate litres, kilograms, bags (ceiling) and price. Missing op inferred only from an unambiguous field set. Bare geometry geometry_calc/solid_calc, pet quantities pet_calc, garden quantities garden_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC156).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "volume 水体体积， change 换水量， dose 添加量， flow 过滤流量， stock 容积分配， substrate 底砂用量 (inferred from an unambiguous field set only)",
            lengthCm: "tank length in centimetres （长厘米） for op=volume/substrate",
            widthCm: "tank width in centimetres （宽厘米） for op=volume/substrate",
            waterHeightCm: "water height in centimetres （水高厘米） for op=volume",
            displacementLiters: "litres displaced by decor/substrate （占水升， user-given) for op=volume; absent = 0, stated",
            densityKgPerLiter: "density, kilograms per litre （每升公斤， user-given); required for any weight, never built in",
            tankLiters: "tank water volume in litres （缸升数）",
            changePercent: "percent changed each time like 30 （换水百分比， user-given) for op=change; xor changeLiters",
            changeLiters: "litres changed each time （换水升） for op=change; xor changePercent",
            times: "number of sequential changes （换几次） for op=change; absent = 1, shown",
            bucketLiters: "bucket size in litres （桶升） for op=change buckets",
            mlPerLiter: "label rate, ml per litre （每升毫升， user-given) for op=dose; one rate only",
            mlPer10Liters: "label rate, ml per 10 litres （每十升毫升， user-given) for op=dose; one rate only",
            gramsPerLiter: "label rate, grams per litre （每升克， user-given) for op=dose; one rate only",
            gramsPer10Liters: "label rate, grams per 10 litres （每十升克， user-given) for op=dose; one rate only",
            bottleMl: "bottle size in millilitres （一瓶毫升） for op=dose ml rates",
            containerGrams: "container size in grams （一罐克） for op=dose gram rates",
            pricePerContainer: "price per bottle/container （每瓶/罐价格， user-given) for op=dose",
            doses: "number of doses （加几次） for op=dose; absent = 1, shown",
            turnoverPerHour: "target turnovers per hour （每小时遍数， user-given) for op=flow; xor pumpLitersPerHour",
            pumpLitersPerHour: "pump flow, litres per hour （泵每小时升） for op=flow; xor turnoverPerHour",
            pumpCount: "pump count （泵台数） for op=flow; absent = 1, shown",
            litersPerFish: "litres per fish （每条升， user-given) for op=stock; required, never built in",
            currentFish: "fish already in the tank （已有条数） for op=stock; absent = 0, stated",
            wantedFish: "fish wanted in total （想放条数） for op=stock",
            depthCm: "substrate depth in centimetres （铺厚厘米， user-given) for op=substrate",
            bagKg: "bag size in kilograms （一袋公斤） for op=substrate; needs densityKgPerLiter",
            pricePerBag: "price per bag （每袋价格， user-given) for op=substrate",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, aquariumCalc);
}
