// loop153 capability batch: garden_calc — deterministic garden
// quantities （园艺计算 用土量 菜畦用土 花盆土 株距 行距 能种几棵
// 浇水量 稀释配比 施肥量 播种量 发芽率 收获估算） — zero new
// dependencies, no credentials/cost/network, read-only (returns
// text, writes no file).
// Gap evidence: the 183-tool catalog prices subscriptions, transit,
// parking, taxi rides, mobile plans, shipping, rent, deals, dining
// bills and storage, home_calc does renovation quantities and
// geometry_calc/solid_calc do bare shapes, but nothing does garden
// quantities: grep 园艺/菜畦/花盆/株距/行距/播种/发芽/堆肥/草坪
// in every tool source hits only random_pick's seed. "2 米乘 1 米
// 菜畦铺 20 厘米土要多少升、50 升一袋买几袋" / "上口 30 下口 20
// 高 25 的花盆装多少土" / "3 米乘 1.2 米、行距 40 株距 30、边距
// 15 能种几棵" / "10 平方浇 5 毫米水是多少升、10 升每分钟浇多久"
// / "标签写每升水加 2 毫升、配 10 升要多少原液" / "想出 100 棵
// 苗、发芽率八成要播多少粒" / "20 棵每棵收 2.5 公斤一共多少"
// fall back to the model doing frustum, grid-count, millimetre-over-
// area and label-rate arithmetic in its head, where one slip is a
// bag of soil short or a bed planted a row too many.
// Rules (stated in results): NO planting calendar, species spacing,
// soil depth, watering depth, fertiliser/pesticide dose, seed rate,
// germination rate, yield figure or price list is built in — every
// dimension, spacing, edge margin, label rate, rate and price is
// the user's, never a customary default looked up or assumed; a
// missing label rate / spacing / margin / depth refuses instead of
// guessing one. Units are named in the field and never converted
// silently (lengthM/widthM/diameterM metres, depthCm/spacingCm
// centimetres, waterDepthMm millimetres over an area — 1 mm over
// 1 m2 is exactly 1 litre, stated). The spacing grid starts one
// edge margin in from one side and is not centred or spread out,
// stated, because centring changes the count. Dilution by label
// rate is per litre of water as written, stated; this tool does
// the arithmetic on the user's label figure only and does not judge
// whether a product, dose or timing suits a plant. Unknown /
// credential-shaped / unrelated fields refuse by name (credential
// check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed, parameter
// errors never echo the raw string, names echo only in safe shape.
// Arithmetic only — no planting, dosing or purchase advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt153(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef153 { zh: string; fields: string[] }
const OPS153: Record<string, OpDef153> = {
  soil: { zh: "用土量", fields: ["lengthM", "widthM", "diameterM", "depthCm", "topDiameterCm", "bottomDiameterCm", "heightCm", "count", "bagLiters", "pricePerBag", "currency"] },
  spacing: { zh: "株距排布", fields: ["lengthM", "widthM", "rowSpacingCm", "plantSpacingCm", "edgeMarginCm"] },
  watering: { zh: "浇水量", fields: ["areaM2", "lengthM", "widthM", "waterDepthMm", "potCount", "litersPerPot", "timesPerWeek", "flowLitersPerMin", "pricePerCubicMeter", "currency"] },
  dilution: { zh: "稀释配比", fields: ["labelRateMlPerLiter", "waterLiters", "labelRateGramsPerM2", "areaM2", "stockPercent", "targetPercent", "totalLiters"] },
  seed: { zh: "播种量", fields: ["areaM2", "seedRateGramsPerM2", "bagGrams", "targetSeedlings", "germinationRate", "seedsPerGram", "seedsSown", "germinatedCount"] },
  harvest: { zh: "收获估算", fields: ["plantCount", "yieldPerPlantKg", "targetKg", "areaM2", "pricePerKg", "currency"] },
};
const OP_ALIAS153: Record<string, string> = {
  soil: "soil", "用土量": "soil", "要多少土": "soil", "菜畦用土": "soil", "花盆土": "soil",
  spacing: "spacing", "株距排布": "spacing", "能种几棵": "spacing", "株距行距": "spacing",
  watering: "watering", "浇水量": "watering", "浇多少水": "watering", "浇多久": "watering",
  dilution: "dilution", "稀释配比": "dilution", "配多少原液": "dilution", "施肥量": "dilution",
  seed: "seed", "播种量": "seed", "发芽率": "seed", "播多少粒": "seed", "种子用量": "seed",
  harvest: "harvest", "收获估算": "harvest", "能收多少": "harvest", "产量估算": "harvest",
};

const SPEC153: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  lengthM: ["lengthM", "长米", "长度米"],
  widthM: ["widthM", "宽米", "宽度米"],
  diameterM: ["diameterM", "直径米", "圆直径米"],
  depthCm: ["depthCm", "土层厘米", "深度厘米"],
  topDiameterCm: ["topDiameterCm", "上口直径厘米", "盆口厘米"],
  bottomDiameterCm: ["bottomDiameterCm", "下口直径厘米", "盆底厘米"],
  heightCm: ["heightCm", "高厘米", "盆高厘米"],
  count: ["count", "个数", "块数"],
  bagLiters: ["bagLiters", "每袋升", "一袋多少升"],
  pricePerBag: ["pricePerBag", "每袋价格", "一袋多少钱"],
  rowSpacingCm: ["rowSpacingCm", "行距厘米", "行距"],
  plantSpacingCm: ["plantSpacingCm", "株距厘米", "株距"],
  edgeMarginCm: ["edgeMarginCm", "边距厘米", "边距"],
  areaM2: ["areaM2", "面积平方米", "面积平"],
  waterDepthMm: ["waterDepthMm", "浇水毫米", "水深毫米"],
  potCount: ["potCount", "盆数", "花盆个数"],
  litersPerPot: ["litersPerPot", "每盆升", "一盆多少升"],
  timesPerWeek: ["timesPerWeek", "每周次数", "一周几次"],
  flowLitersPerMin: ["flowLitersPerMin", "流量升每分钟", "每分钟多少升"],
  pricePerCubicMeter: ["pricePerCubicMeter", "每立方米水价", "水价每方"],
  labelRateMlPerLiter: ["labelRateMlPerLiter", "标签每升毫升", "每升水加毫升"],
  waterLiters: ["waterLiters", "水升", "配水升"],
  labelRateGramsPerM2: ["labelRateGramsPerM2", "标签每平克", "每平方米克"],
  stockPercent: ["stockPercent", "原液浓度百分比", "原液百分比"],
  targetPercent: ["targetPercent", "目标浓度百分比", "目标百分比"],
  totalLiters: ["totalLiters", "总量升", "配总量升"],
  seedRateGramsPerM2: ["seedRateGramsPerM2", "播种每平克", "种子每平克"],
  bagGrams: ["bagGrams", "每袋克", "一袋种子克"],
  targetSeedlings: ["targetSeedlings", "想要苗数", "目标苗数"],
  germinationRate: ["germinationRate", "发芽率比例", "出苗率"],
  seedsPerGram: ["seedsPerGram", "每克粒数", "一克多少粒"],
  seedsSown: ["seedsSown", "播下粒数", "播了多少粒"],
  germinatedCount: ["germinatedCount", "发芽粒数", "出了多少棵"],
  plantCount: ["plantCount", "棵数", "株数"],
  yieldPerPlantKg: ["yieldPerPlantKg", "每棵公斤", "单株产量公斤"],
  targetKg: ["targetKg", "目标公斤", "想收公斤"],
  pricePerKg: ["pricePerKg", "每公斤价格", "一公斤多少钱"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability153Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const gardenCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC153, "garden_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC153, name, "garden_calc", "json");
    const present = Object.keys(SPEC153).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS153[key] ?? OP_ALIAS153[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS153).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (renovation quantities are home_calc, bare shapes geometry_calc/solid_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("rowSpacingCm", "plantSpacingCm", "edgeMarginCm") && subset(OPS153.spacing!.fields)) op = "spacing";
      else if (has("labelRateMlPerLiter", "waterLiters", "labelRateGramsPerM2", "stockPercent", "targetPercent", "totalLiters") && subset(OPS153.dilution!.fields)) op = "dilution";
      else if (has("seedRateGramsPerM2", "bagGrams", "targetSeedlings", "germinationRate", "seedsPerGram", "seedsSown", "germinatedCount") && subset(OPS153.seed!.fields)) op = "seed";
      else if (has("plantCount", "yieldPerPlantKg", "targetKg", "pricePerKg") && subset(OPS153.harvest!.fields)) op = "harvest";
      else if (has("waterDepthMm", "potCount", "litersPerPot", "timesPerWeek", "flowLitersPerMin", "pricePerCubicMeter") && subset(OPS153.watering!.fields)) op = "watering";
      else if (has("diameterM", "depthCm", "topDiameterCm", "bottomDiameterCm", "heightCm", "count", "bagLiters", "pricePerBag") && subset(OPS153.soil!.fields)) op = "soil";
      if (!op)
        bad(`garden_calc needs op （类型，如 用土量/株距排布/浇水量/稀释配比/播种量/收获估算） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS153[op!]!.zh}）`;
    }
    const def = OPS153[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt153(n)}; nothing was done`);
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
    const finite = (x: number, what: string): number => {
      if (!Number.isFinite(x) || Math.abs(x) > 1e15)
        bad(`the given ${what} run past what can be priced here; nothing was done`);
      return x;
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);
    const strayCurrency = (priceName: string): void => {
      if (field("currency") !== undefined && field(priceName) === undefined)
        bad(`currency with no ${priceName} has nothing to price — give ${priceName} or drop currency; nothing was done`);
    };

    switch (op) {
      case "soil": {
        strayCurrency("pricePerBag");
        const hasRect = field("lengthM") !== undefined || field("widthM") !== undefined;
        const hasCircle = field("diameterM") !== undefined;
        const hasPot = field("topDiameterCm") !== undefined
          || field("bottomDiameterCm") !== undefined || field("heightCm") !== undefined;
        const shapes = [hasRect, hasCircle, hasPot].filter(Boolean).length;
        if (shapes !== 1)
          bad(`op=soil （用土量） needs exactly one shape: lengthM + widthM + depthCm （方形菜畦）, or diameterM + depthCm （圆形菜畦）, or topDiameterCm + bottomDiameterCm + heightCm （花盆圆台） — which shape is meant is not guessed; nothing was done`);
        const count = optInt("count", "个数", 1, 100000) ?? 1;
        let shape: string;
        let shapeText: string;
        let areaM2: number | undefined;
        let volumePerLiters: number;
        if (hasPot) {
          if (field("depthCm") !== undefined)
            bad(`depthCm with topDiameterCm/bottomDiameterCm/heightCm has nothing to price — a pot's height is heightCm, depthCm is for a bed; nothing was done`);
          const topCm = posOf("topDiameterCm", "上口直径厘米", 1e6);
          const bottomCm = posOf("bottomDiameterCm", "下口直径厘米", 1e6);
          const heightCm = posOf("heightCm", "高厘米", 1e6);
          const rTop = topCm / 2, rBottom = bottomCm / 2;
          volumePerLiters = finite(
            Math.PI * heightCm / 3 * (rTop * rTop + rTop * rBottom + rBottom * rBottom) / 1000,
            "pot dimensions");
          shape = "pot";
          shapeText = `上口直径 ${fmt153(topCm)} 厘米、下口直径 ${fmt153(bottomCm)} 厘米、高 ${fmt153(heightCm)} 厘米的花盆`;
          Object.assign(details, { topDiameterCm: topCm, bottomDiameterCm: bottomCm,
            heightCm, topAreaM2: Math.PI * (topCm / 200) ** 2 });
        } else {
          if (field("depthCm") === undefined)
            bad(`op=soil （用土量） needs depthCm （土层厘米） — how deep the soil layer is is not guessed; nothing was done`);
          const depthCm = posOf("depthCm", "土层厘米", 1e6);
          if (hasRect) {
            const lengthM = posOf("lengthM", "长米", 1e6);
            const widthM = posOf("widthM", "宽米", 1e6);
            areaM2 = finite(lengthM * widthM, "bed dimensions");
            shape = "rect";
            shapeText = `${fmt153(lengthM)} 米 × ${fmt153(widthM)} 米菜畦铺 ${fmt153(depthCm)} 厘米土`;
            Object.assign(details, { lengthM, widthM, depthCm });
          } else {
            const diameterM = posOf("diameterM", "直径米", 1e6);
            areaM2 = finite(Math.PI * (diameterM / 2) ** 2, "bed dimensions");
            shape = "circle";
            shapeText = `直径 ${fmt153(diameterM)} 米圆形菜畦铺 ${fmt153(depthCm)} 厘米土`;
            Object.assign(details, { diameterM, depthCm });
          }
          volumePerLiters = finite(areaM2 * depthCm * 10, "bed dimensions and depth");
        }
        const totalLiters = finite(volumePerLiters * count, "volume and count");
        const bagLiters = optPos("bagLiters", "每袋升", 1e9);
        const pricePerBag = optRanged("pricePerBag", "每袋价格", 0, 1e9);
        if (pricePerBag !== undefined && bagLiters === undefined)
          bad(`pricePerBag （每袋价格） needs bagLiters （每袋升） — how much soil a bag holds is not guessed; nothing was done`);
        const bags = bagLiters !== undefined ? ceilEps(totalLiters / bagLiters) : undefined;
        Object.assign(details, { shape, count,
          ...(areaM2 !== undefined ? { areaM2 } : {}),
          volumePerLiters, totalLiters, totalCubicMeters: totalLiters / 1000,
          ...(bagLiters !== undefined ? { bagLiters, bags,
            leftoverLiters: bags! * bagLiters - totalLiters } : {}),
          ...(pricePerBag !== undefined ? { pricePerBag,
            totalPrice: bags! * pricePerBag, ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push(`${shapeText}，共 ${count} 个：每个约 ${fmt153(volumePerLiters)} 升土${areaM2 !== undefined ? `（面积 ${fmt153(areaM2)} 平方米）` : ""}，一共约 ${fmt153(totalLiters)} 升（${fmt153(totalLiters / 1000)} 立方米）${bags !== undefined ? `；每袋 ${fmt153(bagLiters!)} 升要买 ${bags} 袋（多出约 ${fmt153(bags * bagLiters! - totalLiters)} 升）${pricePerBag !== undefined ? `，共 ${toolMoneyText(bags * pricePerBag, cur)}` : ""}` : ""}`);
        lines.push("（按给的尺寸算满格体积；盆壁厚度、排水层、土压实/沉降、畦边坡度一律不内置，实际装土会比这里少一点；土层多深由你给，不替你定）");
        break;
      }
      case "spacing": {
        const lengthM = posOf("lengthM", "长米", 1e6);
        const widthM = posOf("widthM", "宽米", 1e6);
        const rowSpacingCm = posOf("rowSpacingCm", "行距厘米", 1e6);
        const plantSpacingCm = posOf("plantSpacingCm", "株距厘米", 1e6);
        if (field("edgeMarginCm") === undefined)
          bad(`op=spacing （株距排布） needs edgeMarginCm （边距厘米） — how far the first plant sits from the edge changes the count and is not guessed (give 0 to plant right at the edge); nothing was done`);
        const edgeMarginCm = ranged("edgeMarginCm", "边距厘米", 0, 1e6);
        const lengthCm = lengthM * 100, widthCm = widthM * 100;
        if (2 * edgeMarginCm > lengthCm || 2 * edgeMarginCm > widthCm)
          bad(`edgeMarginCm ${fmt153(edgeMarginCm)} on both sides leaves no room in a ${fmt153(lengthM)} 米 × ${fmt153(widthM)} 米 bed; nothing was done`);
        const plantsPerRow = Math.floor((lengthCm - 2 * edgeMarginCm) / plantSpacingCm + 1e-9) + 1;
        const rows = Math.floor((widthCm - 2 * edgeMarginCm) / rowSpacingCm + 1e-9) + 1;
        const totalPlants = finite(plantsPerRow * rows, "spacing");
        const areaM2 = lengthM * widthM;
        Object.assign(details, { lengthM, widthM, rowSpacingCm, plantSpacingCm,
          edgeMarginCm, rows, plantsPerRow, totalPlants, areaM2,
          plantsPerM2: totalPlants / areaM2,
          spanLengthCm: (plantsPerRow - 1) * plantSpacingCm,
          spanWidthCm: (rows - 1) * rowSpacingCm });
        lines.push(`${fmt153(lengthM)} 米 × ${fmt153(widthM)} 米、行距 ${fmt153(rowSpacingCm)} 厘米、株距 ${fmt153(plantSpacingCm)} 厘米、边距 ${fmt153(edgeMarginCm)} 厘米：${rows} 行 × 每行 ${plantsPerRow} 棵 = 共 ${totalPlants} 棵（面积 ${fmt153(areaM2)} 平方米，约 ${fmt153(totalPlants / areaM2)} 棵/平方米）`);
        lines.push("（模型明说：行沿长边走、行距跨宽排；首棵距边一个边距起排，另一侧剩余可能比边距大，不自动居中均分；行距株距边距一律由你给，不内置任何作物的株行距）");
        break;
      }
      case "watering": {
        strayCurrency("pricePerCubicMeter");
        const hasDepth = field("waterDepthMm") !== undefined;
        const hasPots = field("potCount") !== undefined || field("litersPerPot") !== undefined;
        if (hasDepth && hasPots)
          bad(`op=watering （浇水量） takes areaM2 (or lengthM + widthM) + waterDepthMm （按面积浇）, or potCount + litersPerPot （按盆浇）, not both; nothing was done`);
        if (!hasDepth && !hasPots)
          bad(`op=watering （浇水量） needs areaM2 (or lengthM + widthM) + waterDepthMm （浇水毫米）, or potCount + litersPerPot （每盆升） — how much water is not guessed; nothing was done`);
        let liters: number;
        let basisText: string;
        if (hasDepth) {
          if (field("areaM2") !== undefined
            && (field("lengthM") !== undefined || field("widthM") !== undefined))
            bad(`give areaM2 or lengthM + widthM, not both — which area wins is not guessed; nothing was done`);
          let areaM2: number;
          if (field("areaM2") !== undefined) {
            areaM2 = posOf("areaM2", "面积平方米", 1e9);
          } else {
            const lengthM = posOf("lengthM", "长米", 1e6);
            const widthM = posOf("widthM", "宽米", 1e6);
            areaM2 = finite(lengthM * widthM, "dimensions");
            Object.assign(details, { lengthM, widthM });
          }
          const waterDepthMm = posOf("waterDepthMm", "浇水毫米", 1e6);
          liters = finite(areaM2 * waterDepthMm, "area and depth");
          basisText = `${fmt153(areaM2)} 平方米浇 ${fmt153(waterDepthMm)} 毫米水`;
          Object.assign(details, { areaM2, waterDepthMm });
        } else {
          if (field("areaM2") !== undefined || field("lengthM") !== undefined
            || field("widthM") !== undefined)
            bad(`areaM2/lengthM/widthM with potCount + litersPerPot has nothing to price — drop them, or give waterDepthMm to price by area; nothing was done`);
          const potCount = intOf("potCount", "盆数", 1, 1000000);
          const litersPerPot = posOf("litersPerPot", "每盆升", 1e9);
          liters = finite(potCount * litersPerPot, "pot count and volume");
          basisText = `${potCount} 盆 × 每盆 ${fmt153(litersPerPot)} 升`;
          Object.assign(details, { potCount, litersPerPot });
        }
        const timesPerWeek = optInt("timesPerWeek", "每周次数", 1, 1000);
        const flow = optPos("flowLitersPerMin", "流量升每分钟", 1e9);
        const pricePerCubicMeter = optRanged("pricePerCubicMeter", "每立方米水价", 0, 1e9);
        const weeklyLiters = timesPerWeek !== undefined ? liters * timesPerWeek : undefined;
        const minutes = flow !== undefined ? liters / flow : undefined;
        const cost = pricePerCubicMeter !== undefined
          ? liters / 1000 * pricePerCubicMeter : undefined;
        Object.assign(details, { litersPerWatering: liters,
          ...(timesPerWeek !== undefined ? { timesPerWeek, weeklyLiters } : {}),
          ...(flow !== undefined ? { flowLitersPerMin: flow, minutesPerWatering: minutes } : {}),
          ...(pricePerCubicMeter !== undefined ? { pricePerCubicMeter,
            costPerWatering: cost,
            ...(weeklyLiters !== undefined
              ? { weeklyCost: weeklyLiters / 1000 * pricePerCubicMeter } : {}),
            ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push(`${basisText}：每次约 ${fmt153(liters)} 升水${weeklyLiters !== undefined ? `，每周 ${timesPerWeek} 次共约 ${fmt153(weeklyLiters)} 升` : ""}${minutes !== undefined ? `；流量 ${fmt153(flow!)} 升/分钟约浇 ${fmt153(minutes)} 分钟` : ""}${cost !== undefined ? `；水费每次约 ${toolMoneyText(cost, cur)}${weeklyLiters !== undefined ? `、每周约 ${toolMoneyText(weeklyLiters / 1000 * pricePerCubicMeter!, cur)}` : ""}` : ""}`);
        lines.push("（1 毫米水深摊在 1 平方米上正好是 1 升；浇多深、每盆多少、每周几次一律由你给，不内置任何作物的浇水量，蒸发/渗漏不内置）");
        break;
      }
      case "dilution": {
        const hasLiquid = field("labelRateMlPerLiter") !== undefined
          || field("waterLiters") !== undefined;
        const hasDry = field("labelRateGramsPerM2") !== undefined;
        const hasPercent = field("stockPercent") !== undefined
          || field("targetPercent") !== undefined || field("totalLiters") !== undefined;
        const forms = [hasLiquid, hasDry, hasPercent].filter(Boolean).length;
        if (forms !== 1)
          bad(`op=dilution （稀释配比） needs exactly one form: labelRateMlPerLiter + waterLiters （按标签每升水加多少毫升）, or labelRateGramsPerM2 + areaM2 （按标签每平方米多少克）, or stockPercent + targetPercent + totalLiters （原液稀释到目标浓度） — the label figure is read off your product and is never built in; nothing was done`);
        if (hasLiquid) {
          if (field("areaM2") !== undefined)
            bad(`areaM2 with labelRateMlPerLiter + waterLiters has nothing to price — drop it, or give labelRateGramsPerM2 to price by area; nothing was done`);
          const rate = posOf("labelRateMlPerLiter", "标签每升毫升", 1e9);
          const waterLiters = posOf("waterLiters", "水升", 1e9);
          const concentrateMl = finite(rate * waterLiters, "label rate and water");
          Object.assign(details, { form: "liquid", labelRateMlPerLiter: rate,
            waterLiters, concentrateMl, concentrateLiters: concentrateMl / 1000,
            totalLiters: waterLiters + concentrateMl / 1000 });
          lines.push(`按你给的标签每升水加 ${fmt153(rate)} 毫升、配 ${fmt153(waterLiters)} 升水：原液约 ${fmt153(concentrateMl)} 毫升（${fmt153(concentrateMl / 1000)} 升），配好约 ${fmt153(waterLiters + concentrateMl / 1000)} 升`);
          lines.push("（按「每升水加多少」算；若你的标签是每升配好液体的用量，结果会有出入，按标签原话核对；只按你给的标签数算术，不判断这个产品/用量适不适合你的植物）");
        } else if (hasDry) {
          const rate = posOf("labelRateGramsPerM2", "标签每平克", 1e9);
          const areaM2 = posOf("areaM2", "面积平方米", 1e9);
          const grams = finite(rate * areaM2, "label rate and area");
          Object.assign(details, { form: "dry", labelRateGramsPerM2: rate,
            areaM2, grams, kilograms: grams / 1000 });
          lines.push(`按你给的标签每平方米 ${fmt153(rate)} 克、面积 ${fmt153(areaM2)} 平方米：约 ${fmt153(grams)} 克（${fmt153(grams / 1000)} 公斤）`);
          lines.push("（只按你给的标签数算术；不内置任何肥料/药剂的用量，不判断这个用量适不适合你的植物或土壤）");
        } else {
          if (field("areaM2") !== undefined)
            bad(`areaM2 with stockPercent/targetPercent/totalLiters has nothing to price — drop it; nothing was done`);
          const stockPercent = posOf("stockPercent", "原液浓度百分比", 100);
          const targetPercent = posOf("targetPercent", "目标浓度百分比", 100);
          const totalLiters = posOf("totalLiters", "总量升", 1e9);
          if (targetPercent > stockPercent)
            bad(`targetPercent ${fmt153(targetPercent)} is above stockPercent ${fmt153(stockPercent)} — diluting cannot concentrate; nothing was done`);
          const stockLiters = totalLiters * targetPercent / stockPercent;
          const waterLiters = totalLiters - stockLiters;
          Object.assign(details, { form: "percent", stockPercent, targetPercent,
            totalLiters, stockLiters, waterLiters });
          lines.push(`${fmt153(stockPercent)}% 原液稀释到 ${fmt153(targetPercent)}%、配 ${fmt153(totalLiters)} 升：原液约 ${fmt153(stockLiters)} 升，加水约 ${fmt153(waterLiters)} 升`);
          lines.push("（按浓度守恒算，体积直接相加；混合体积收缩、温度影响不内置；只算数，不判断这个浓度适不适合你的植物）");
        }
        break;
      }
      case "seed": {
        const hasRate = field("seedRateGramsPerM2") !== undefined;
        const hasTarget = field("targetSeedlings") !== undefined
          || field("germinationRate") !== undefined;
        const hasObserved = field("seedsSown") !== undefined
          || field("germinatedCount") !== undefined;
        const forms = [hasRate, hasTarget, hasObserved].filter(Boolean).length;
        if (forms !== 1)
          bad(`op=seed （播种量） needs exactly one form: areaM2 + seedRateGramsPerM2 （按标签每平方米播多少克）, or targetSeedlings + germinationRate （想要多少苗、发芽率几成）, or seedsSown + germinatedCount （播了多少粒、出了多少） — seed rate and germination rate are yours (packet or your own test), never built in; nothing was done`);
        if (hasRate) {
          if (field("seedsPerGram") !== undefined)
            bad(`seedsPerGram with seedRateGramsPerM2 has nothing to price — drop it, or give targetSeedlings + germinationRate to price by count; nothing was done`);
          const areaM2 = posOf("areaM2", "面积平方米", 1e9);
          const rate = posOf("seedRateGramsPerM2", "播种每平克", 1e9);
          const grams = finite(areaM2 * rate, "area and seed rate");
          const bagGrams = optPos("bagGrams", "每袋克", 1e9);
          const bags = bagGrams !== undefined ? ceilEps(grams / bagGrams) : undefined;
          Object.assign(details, { form: "rate", areaM2, seedRateGramsPerM2: rate,
            grams, kilograms: grams / 1000,
            ...(bagGrams !== undefined ? { bagGrams, bags,
              leftoverGrams: bags! * bagGrams - grams } : {}) });
          lines.push(`${fmt153(areaM2)} 平方米按你给的每平方米 ${fmt153(rate)} 克播种：约 ${fmt153(grams)} 克种子（${fmt153(grams / 1000)} 公斤）${bags !== undefined ? `；每袋 ${fmt153(bagGrams!)} 克要买 ${bags} 袋（多出约 ${fmt153(bags * bagGrams! - grams)} 克）` : ""}`);
          lines.push("（播种量由你给的标签/经验数算；不内置任何作物的播种量，间苗/补播不内置）");
        } else if (hasTarget) {
          if (field("areaM2") !== undefined || field("bagGrams") !== undefined)
            bad(`areaM2/bagGrams with targetSeedlings + germinationRate has nothing to price — drop them, or give seedRateGramsPerM2 to price by area; nothing was done`);
          const targetSeedlings = intOf("targetSeedlings", "想要苗数", 1, 100000000);
          if (field("germinationRate") === undefined)
            bad(`op=seed （播种量） needs germinationRate （发芽率比例，八成填 0.8） — how well the seed germinates is not guessed; nothing was done`);
          const germinationRate = ranged("germinationRate", "发芽率比例（八成填 0.8）", 0, 1);
          if (germinationRate <= 0)
            bad(`germinationRate （发芽率） is 0 — seed that never germinates reaches no seedling count; nothing was done`);
          const seedsNeeded = ceilEps(targetSeedlings / germinationRate);
          const seedsPerGram = optPos("seedsPerGram", "每克粒数", 1e9);
          Object.assign(details, { form: "target", targetSeedlings, germinationRate,
            seedsNeeded, expectedSeedlings: seedsNeeded * germinationRate,
            ...(seedsPerGram !== undefined ? { seedsPerGram,
              gramsNeeded: seedsNeeded / seedsPerGram } : {}) });
          lines.push(`想要 ${targetSeedlings} 棵苗、按你给的发芽率 ${fmt153(germinationRate * 100)}%：至少播 ${seedsNeeded} 粒（期望出苗约 ${fmt153(seedsNeeded * germinationRate)} 棵）${seedsPerGram !== undefined ? `，按每克 ${fmt153(seedsPerGram)} 粒约 ${fmt153(seedsNeeded / seedsPerGram)} 克` : ""}`);
          lines.push("（发芽率是你给的数、按期望值算，实际出苗有波动；不内置任何种子的发芽率，留苗/间苗余量自己加）");
        } else {
          if (field("areaM2") !== undefined || field("bagGrams") !== undefined
            || field("seedsPerGram") !== undefined)
            bad(`areaM2/bagGrams/seedsPerGram with seedsSown + germinatedCount has nothing to price — drop them; nothing was done`);
          const seedsSown = intOf("seedsSown", "播下粒数", 1, 100000000);
          const germinatedCount = intOf("germinatedCount", "发芽粒数", 0, 100000000);
          if (germinatedCount > seedsSown)
            bad(`germinatedCount ${germinatedCount} is above seedsSown ${seedsSown} — more cannot germinate than were sown; nothing was done`);
          const rate = germinatedCount / seedsSown;
          Object.assign(details, { form: "observed", seedsSown, germinatedCount,
            germinationRate: rate, germinationPercent: rate * 100 });
          lines.push(`播下 ${seedsSown} 粒、出了 ${germinatedCount} 棵：发芽率约 ${fmt153(rate * 100)}%`);
          lines.push("（这是你这次的实测比例；样本越少波动越大，不拿它替你保证下一批）");
        }
        break;
      }
      case "harvest": {
        strayCurrency("pricePerKg");
        if (field("yieldPerPlantKg") === undefined)
          bad(`op=harvest （收获估算） needs yieldPerPlantKg （每棵公斤） — what one plant yields is not guessed; nothing was done`);
        const yieldPerPlantKg = posOf("yieldPerPlantKg", "每棵公斤", 1e9);
        const hasPlants = field("plantCount") !== undefined;
        const hasTarget = field("targetKg") !== undefined;
        if (hasPlants && hasTarget)
          bad(`give plantCount （棵数） or targetKg （目标公斤）, not both — which one is the given and which the answer is not guessed; nothing was done`);
        if (!hasPlants && !hasTarget)
          bad(`op=harvest （收获估算） needs plantCount （棵数） or targetKg （目标公斤） with yieldPerPlantKg （每棵公斤）; nothing was done`);
        const areaM2 = optPos("areaM2", "面积平方米", 1e9);
        const pricePerKg = optRanged("pricePerKg", "每公斤价格", 0, 1e9);
        let plants: number;
        let totalKg: number;
        if (hasPlants) {
          plants = intOf("plantCount", "棵数", 1, 100000000);
          totalKg = finite(plants * yieldPerPlantKg, "plant count and yield");
          Object.assign(details, { plantCount: plants });
          lines.push(`${plants} 棵 × 每棵 ${fmt153(yieldPerPlantKg)} 公斤：约收 ${fmt153(totalKg)} 公斤${areaM2 !== undefined ? `（${fmt153(areaM2)} 平方米，约 ${fmt153(totalKg / areaM2)} 公斤/平方米）` : ""}${pricePerKg !== undefined ? `，按每公斤 ${toolMoneyText(pricePerKg, cur)} 约值 ${toolMoneyText(totalKg * pricePerKg, cur)}` : ""}`);
        } else {
          const targetKg = posOf("targetKg", "目标公斤", 1e9);
          plants = ceilEps(targetKg / yieldPerPlantKg);
          totalKg = finite(plants * yieldPerPlantKg, "plant count and yield");
          Object.assign(details, { targetKg, plantsNeeded: plants,
            surplusKg: totalKg - targetKg });
          lines.push(`想收 ${fmt153(targetKg)} 公斤、每棵 ${fmt153(yieldPerPlantKg)} 公斤：至少种 ${plants} 棵（期望约收 ${fmt153(totalKg)} 公斤，多出约 ${fmt153(totalKg - targetKg)} 公斤）${areaM2 !== undefined ? `；${fmt153(areaM2)} 平方米约 ${fmt153(plants / areaM2)} 棵/平方米` : ""}${pricePerKg !== undefined ? `，按每公斤 ${toolMoneyText(pricePerKg, cur)} 约值 ${toolMoneyText(totalKg * pricePerKg, cur)}` : ""}`);
        }
        Object.assign(details, { yieldPerPlantKg, totalKg,
          ...(areaM2 !== undefined ? { areaM2, kgPerM2: totalKg / areaM2,
            plantsPerM2: plants / areaM2 } : {}),
          ...(pricePerKg !== undefined ? { pricePerKg,
            totalValue: totalKg * pricePerKg, ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push("（每棵收多少是你给的估算、按期望值直乘，这不是产量预测；病虫害、天气、损耗一律不内置，价格由你给、不查价）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（尺寸/株行距/边距/浇水深/标签用量/发芽率/单株产量/价格一律由你给，不内置种植日历、作物株行距、土层或浇水深度、肥料药剂用量、播种量、发芽率、产量或价表，不查价；"
      + "单位都写在字段名里不偷换（米/厘米/毫米/升/克/公斤）；只算数，不替你决定种什么、施什么、买哪袋；装修用量是 home_calc、裸形状是 geometry_calc/solid_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "garden_calc",
    description: "Deterministic garden quantities — never work out frustum, grid-count, millimetre-over-area or label-rate arithmetic in your head （园艺计算 用土量 菜畦用土 花盆土 要多少土 株距 行距 能种几棵 浇水量 浇多少水 稀释配比 配多少原液 施肥量 播种量 发芽率 播多少粒 收获估算 能收多少）. No planting calendar, species spacing, soil or watering depth, fertiliser/pesticide dose, seed rate, germination rate, yield figure or price list built in: every dimension, spacing, edge margin, label rate, rate and price is the user's, and a missing label rate/spacing/margin/depth refuses instead of guessing. Units are named in the field (lengthM/widthM/diameterM metres, depthCm/spacingCm centimetres, waterDepthMm millimetres — 1 mm over 1 m2 is exactly 1 litre). op=soil lengthM+widthM+depthCm (rectangular bed) or diameterM+depthCm (round bed) or topDiameterCm+bottomDiameterCm+heightCm (pot frustum), +count, +bagLiters (+pricePerBag) -> soil litres, bags to buy and leftover (wall thickness, drainage layer and settling not modelled, stated). op=spacing lengthM+widthM+rowSpacingCm+plantSpacingCm+edgeMarginCm (margin required, 0 plants at the edge) -> rows, plants per row, total and density; the grid starts one margin in from one side and is not centred, stated. op=watering areaM2 xor lengthM+widthM with waterDepthMm, or potCount+litersPerPot, +timesPerWeek/+flowLitersPerMin/+pricePerCubicMeter -> litres per watering and per week, minutes, cost. op=dilution exactly one of labelRateMlPerLiter+waterLiters (per litre of water, stated), labelRateGramsPerM2+areaM2, or stockPercent+targetPercent+totalLiters -> concentrate/grams/stock and water to add; arithmetic on the user's label figure only, suitability not judged. op=seed exactly one of areaM2+seedRateGramsPerM2 (+bagGrams), targetSeedlings+germinationRate (+seedsPerGram), or seedsSown+germinatedCount -> seed grams/bags, seeds to sow, or observed germination percent. op=harvest yieldPerPlantKg with plantCount xor targetKg (+areaM2, +pricePerKg) -> total kg or plants needed; the per-plant yield is the user's estimate, not a forecast. Missing op inferred only from an unambiguous field set. Renovation home_calc, bare shapes geometry_calc/solid_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC153).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "soil 用土量， spacing 株距排布， watering 浇水量， dilution 稀释配比， seed 播种量， harvest 收获估算 (inferred from an unambiguous field set only)",
            lengthM: "length in metres （长米） for op=soil/spacing/watering",
            widthM: "width in metres （宽米） for op=soil/spacing/watering",
            diameterM: "round bed diameter in metres （直径米） for op=soil; xor lengthM+widthM and pot diameters",
            depthCm: "soil layer depth in centimetres （土层厘米） for a bed; never defaulted",
            topDiameterCm: "pot top diameter in centimetres （上口直径厘米） for op=soil",
            bottomDiameterCm: "pot bottom diameter in centimetres （下口直径厘米） for op=soil",
            heightCm: "pot height in centimetres （高厘米） for op=soil",
            count: "number of beds or pots （个数）; absent = 1, shown in the result",
            bagLiters: "soil per bag in litres （每袋升） for op=soil",
            pricePerBag: "price per soil bag （每袋价格， user-given); needs bagLiters",
            rowSpacingCm: "row spacing in centimetres （行距厘米） for op=spacing; never defaulted",
            plantSpacingCm: "plant spacing in centimetres （株距厘米） for op=spacing; never defaulted",
            edgeMarginCm: "edge margin in centimetres （边距厘米） for op=spacing; required, 0 plants at the edge",
            areaM2: "area in square metres （面积平方米）",
            waterDepthMm: "watering depth in millimetres （浇水毫米） for op=watering; 1 mm over 1 m2 = 1 litre",
            potCount: "number of pots （盆数） for op=watering by pot",
            litersPerPot: "litres per pot （每盆升） for op=watering by pot",
            timesPerWeek: "waterings per week （每周次数） for op=watering",
            flowLitersPerMin: "flow in litres per minute （流量升每分钟） for op=watering",
            pricePerCubicMeter: "water price per cubic metre （每立方米水价， user-given) for op=watering",
            labelRateMlPerLiter: "label rate, ml of concentrate per litre of water （标签每升毫升） for op=dilution; read off the product, never built in",
            waterLiters: "litres of water to mix （水升） for op=dilution liquid form",
            labelRateGramsPerM2: "label rate, grams per square metre （标签每平克） for op=dilution dry form",
            stockPercent: "stock concentration percent （原液浓度百分比） for op=dilution percent form",
            targetPercent: "target concentration percent （目标浓度百分比） for op=dilution percent form",
            totalLiters: "total litres to mix （总量升） for op=dilution percent form",
            seedRateGramsPerM2: "seed rate, grams per square metre （播种每平克） for op=seed; from the packet, never built in",
            bagGrams: "seed per bag in grams （每袋克） for op=seed rate form",
            targetSeedlings: "seedlings wanted （想要苗数） for op=seed",
            germinationRate: "germination fraction, 八成 = 0.8 （发芽率比例） for op=seed; never defaulted",
            seedsPerGram: "seeds per gram （每克粒数） for op=seed target form",
            seedsSown: "seeds sown （播下粒数） for op=seed observed form",
            germinatedCount: "seeds germinated （发芽粒数） for op=seed observed form",
            plantCount: "number of plants （棵数） for op=harvest; xor targetKg",
            yieldPerPlantKg: "yield per plant in kg （每棵公斤） for op=harvest; the user's estimate, never defaulted",
            targetKg: "harvest wanted in kg （目标公斤） for op=harvest; xor plantCount",
            pricePerKg: "price per kg （每公斤价格， user-given) for op=harvest",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, gardenCalc);
}
