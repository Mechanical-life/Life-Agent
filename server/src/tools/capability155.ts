// loop155 capability batch: print3d_calc — deterministic 3D-print
// quantities （3D打印计算 线材换算 一卷能打几个 打印耗时 单件成本
// 缩放尺寸 批量排产 耗材多少克）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 185-tool catalog prices subscriptions, transit,
// parking, taxi rides, mobile plans, shipping, rent, deals, dining
// bills, storage, garden and pet quantities, but nothing does
// 3D-print quantities: grep filament/3d-print/线材 in every tool
// source hits nothing. "切片说用 120 克、1.75 毫米线材密度 1.24
// 是多少米" / "还剩 750 克一卷、每件 120 克加一成损耗能打几个、
// 打 8 个还差多少" / "200 层每层 45 秒要多久" / "每公斤 200
// 块、120 克加 150 瓦打 2.5 小时电费六毛一度一件多少钱" /
// "100 毫米放大到 150 毫米、原来 80 克现在多少克" / "10 件
// 每件 90 分钟、3 台机器一起打多久、要几卷" fall back to the
// model doing cylinder-volume, floor/ceiling and cube-scaling
// arithmetic in its head, where one slip is a print that runs out
// of filament halfway.
// Rules (stated in results): NO filament diameter, material
// density, price, printer power, electricity tariff, print speed,
// layer time, waste or failure rate is built in — every diameter,
// density, price, wattage, tariff, speed and rate is the user's
// (read off the spool label, the slicer, the bill or the machine),
// never a customary default (no 1.75mm, no PLA density) looked up
// or assumed; a missing diameter/density/price/speed refuses
// instead of guessing one. This tool does arithmetic on the user's
// figures only: it does not judge whether a material, temperature
// or setting suits a print, and says so. Units are named in the
// field and never converted silently (diameterMm millimetres,
// densityGPerCm3 grams per cubic centimetre, gramsPerPrint grams,
// pricePerKwh per kilowatt-hour). Whole prints from a spool are a
// floor and spools to buy a ceiling, both stated. Scaled grams are
// cube-of-factor arithmetic, stated, not a slicer estimate (walls
// and infill do not scale that way in a real slice). Unknown /
// credential-shaped / unrelated fields refuse by name (credential
// check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed, parameter
// errors never echo the raw string, names echo only in safe shape.
// Arithmetic only — no material, settings or purchase advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt155(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef155 { zh: string; fields: string[] }
const OPS155: Record<string, OpDef155> = {
  filament: { zh: "线材换算", fields: ["grams", "lengthM", "diameterMm", "densityGPerCm3"] },
  spool: { zh: "一卷能打几个", fields: ["spoolGrams", "gramsPerPrint", "wastePercent", "wantedPrints", "fullSpoolGrams", "pricePerSpool", "currency"] },
  time: { zh: "打印耗时", fields: ["layers", "secondsPerLayer", "pathMeters", "speedMmPerSec", "overheadPercent", "copies"] },
  cost: { zh: "单件成本", fields: ["gramsPerPrint", "pricePerKg", "pricePerSpool", "spoolGrams", "printHours", "powerWatts", "pricePerKwh", "wastePercent", "copies", "currency"] },
  scale: { zh: "缩放尺寸", fields: ["scalePercent", "fromMm", "toMm", "lengthMm", "widthMm", "heightMm", "gramsAtOriginal"] },
  batch: { zh: "批量排产", fields: ["copies", "minutesPerPrint", "setupMinutesPerPrint", "printers", "gramsPerPrint", "spoolGrams"] },
};
const OP_ALIAS155: Record<string, string> = {
  filament: "filament", "线材换算": "filament", "多少米线材": "filament", "线材多少克": "filament", "克换米": "filament",
  spool: "spool", "一卷能打几个": "spool", "够不够打": "spool", "还剩多少克": "spool", "要买几卷": "spool",
  time: "time", "打印耗时": "time", "要打多久": "time", "打印时间": "time",
  cost: "cost", "单件成本": "cost", "一件多少钱": "cost", "打印成本": "cost",
  scale: "scale", "缩放尺寸": "scale", "放大缩小": "scale", "缩放比例": "scale",
  batch: "batch", "批量排产": "batch", "批量打印": "batch", "几台一起打": "batch",
};

const SPEC155: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  grams: ["grams", "克数", "线材克"],
  lengthM: ["lengthM", "米数", "线材米"],
  diameterMm: ["diameterMm", "线径毫米", "直径毫米"],
  densityGPerCm3: ["densityGPerCm3", "密度", "每立方厘米克"],
  spoolGrams: ["spoolGrams", "一卷克", "整卷克数"],
  gramsPerPrint: ["gramsPerPrint", "每件克", "单件克数"],
  wastePercent: ["wastePercent", "损耗百分比", "损耗率"],
  wantedPrints: ["wantedPrints", "想打几个", "要打件数"],
  fullSpoolGrams: ["fullSpoolGrams", "新卷克", "满卷克数"],
  pricePerSpool: ["pricePerSpool", "每卷价格", "一卷多少钱"],
  layers: ["layers", "层数", "多少层"],
  secondsPerLayer: ["secondsPerLayer", "每层秒", "一层几秒"],
  pathMeters: ["pathMeters", "路径米", "挤出路径米"],
  speedMmPerSec: ["speedMmPerSec", "速度毫米每秒", "打印速度"],
  overheadPercent: ["overheadPercent", "额外百分比", "空走百分比"],
  copies: ["copies", "件数", "打几件"],
  pricePerKg: ["pricePerKg", "每公斤价格", "一公斤多少钱"],
  printHours: ["printHours", "打印小时", "打几小时"],
  powerWatts: ["powerWatts", "功率瓦", "机器瓦数"],
  pricePerKwh: ["pricePerKwh", "每度电价", "一度多少钱"],
  scalePercent: ["scalePercent", "缩放百分比", "缩放百分之几"],
  fromMm: ["fromMm", "原来毫米", "原尺寸毫米"],
  toMm: ["toMm", "目标毫米", "新尺寸毫米"],
  lengthMm: ["lengthMm", "长毫米", "长度毫米"],
  widthMm: ["widthMm", "宽毫米", "宽度毫米"],
  heightMm: ["heightMm", "高毫米", "高度毫米"],
  gramsAtOriginal: ["gramsAtOriginal", "原来克", "原尺寸克数"],
  minutesPerPrint: ["minutesPerPrint", "每件分钟", "单件分钟"],
  setupMinutesPerPrint: ["setupMinutesPerPrint", "每件准备分钟", "换盘分钟"],
  printers: ["printers", "机器台数", "几台机器"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability155Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const print3dCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC155, "print3d_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC155, name, "print3d_calc", "json");
    const present = Object.keys(SPEC155).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS155[key] ?? OP_ALIAS155[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS155).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (plain geometry is geometry_calc, electricity bills are energy_calc/tariff_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("diameterMm", "densityGPerCm3", "lengthM", "grams") && subset(OPS155.filament!.fields)) op = "filament";
      else if (has("scalePercent", "fromMm", "toMm", "lengthMm", "widthMm", "heightMm", "gramsAtOriginal") && subset(OPS155.scale!.fields)) op = "scale";
      else if (has("layers", "secondsPerLayer", "pathMeters", "speedMmPerSec", "overheadPercent") && subset(OPS155.time!.fields)) op = "time";
      else if (has("minutesPerPrint", "setupMinutesPerPrint", "printers") && subset(OPS155.batch!.fields)) op = "batch";
      else if (has("pricePerKg", "printHours", "powerWatts", "pricePerKwh") && subset(OPS155.cost!.fields)) op = "cost";
      else if (has("wantedPrints", "fullSpoolGrams") && subset(OPS155.spool!.fields)) op = "spool";
      if (!op)
        bad(`print3d_calc needs op （类型，如 线材换算/一卷能打几个/打印耗时/单件成本/缩放尺寸/批量排产） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS155[op!]!.zh}）`;
    }
    const def = OPS155[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt155(n)}; nothing was done`);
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
    const wasteFactor = (): { wastePercent: number; factor: number } => {
      const wastePercent = optRanged("wastePercent", "损耗百分比", 0, 10000) ?? 0;
      return { wastePercent, factor: 1 + wastePercent / 100 };
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);
    const strayCurrency = (priceNames: string[]): void => {
      if (field("currency") !== undefined && priceNames.every((nm) => field(nm) === undefined))
        bad(`currency with no ${priceNames.join("/")} has nothing to price — give a price or drop currency; nothing was done`);
    };

    switch (op) {
      case "filament": {
        const hasGrams = field("grams") !== undefined;
        const hasLength = field("lengthM") !== undefined;
        if (hasGrams && hasLength)
          bad(`give grams （克数，算米数） or lengthM （米数，算克数）, not both — which one governs is not guessed; nothing was done`);
        if (!hasGrams && !hasLength)
          bad(`op=filament （线材换算） needs grams （克数） or lengthM （米数）, with diameterMm （线径毫米） and densityGPerCm3 （密度）; nothing was done`);
        if (field("diameterMm") === undefined)
          bad(`op=filament （线材换算） needs diameterMm （线径毫米） — the filament diameter is read off your spool and is never built in (no 1.75 assumed); nothing was done`);
        if (field("densityGPerCm3") === undefined)
          bad(`op=filament （线材换算） needs densityGPerCm3 （密度，每立方厘米克） — the material density is read off your spool and is never built in (no material assumed); nothing was done`);
        const diameterMm = posOf("diameterMm", "线径毫米", 1e4);
        const density = posOf("densityGPerCm3", "密度", 1e4);
        const areaMm2 = Math.PI * (diameterMm / 2) ** 2;
        /* grams per metre: area(mm2) * 1000mm = mm3, /1000 = cm3, * density */
        const gramsPerMeter = finite(areaMm2 * density, "diameter and density");
        let grams: number, lengthM: number;
        if (hasGrams) {
          grams = posOf("grams", "克数", 1e12);
          lengthM = grams / gramsPerMeter;
        } else {
          lengthM = posOf("lengthM", "米数", 1e12);
          grams = finite(lengthM * gramsPerMeter, "length and density");
        }
        Object.assign(details, { form: hasGrams ? "grams-to-length" : "length-to-grams",
          diameterMm, densityGPerCm3: density, areaMm2, gramsPerMeter,
          grams, lengthM, volumeCm3: grams / density });
        lines.push(`线径 ${fmt155(diameterMm)} 毫米、你给的密度每立方厘米 ${fmt155(density)} 克：每米约 ${fmt155(gramsPerMeter)} 克，${hasGrams ? `${fmt155(grams)} 克约 ${fmt155(lengthM)} 米` : `${fmt155(lengthM)} 米约 ${fmt155(grams)} 克`}（体积约 ${fmt155(grams / density)} 立方厘米）`);
        lines.push("（线径和密度都由你给，不内置任何线径/材料密度；按实心圆柱算，线径公差、受潮、空心一律不内置）");
        break;
      }
      case "spool": {
        strayCurrency(["pricePerSpool"]);
        const spoolGrams = posOf("spoolGrams", "一卷克", 1e12);
        const gramsPerPrint = posOf("gramsPerPrint", "每件克", 1e12);
        const { wastePercent, factor } = wasteFactor();
        const effective = finite(gramsPerPrint * factor, "grams per print and waste");
        const wholePrints = floorEps(spoolGrams / effective);
        const leftoverGrams = spoolGrams - wholePrints * effective;
        const wantedPrints = optInt("wantedPrints", "想打几个", 1, 1000000);
        const fullSpoolGrams = optPos("fullSpoolGrams", "新卷克", 1e12);
        const pricePerSpool = optRanged("pricePerSpool", "每卷价格", 0, 1e9);
        if (pricePerSpool !== undefined && wantedPrints === undefined)
          bad(`pricePerSpool （每卷价格） needs wantedPrints （想打几个） — how many prints to price is not guessed; nothing was done`);
        if (pricePerSpool !== undefined && fullSpoolGrams === undefined)
          bad(`pricePerSpool （每卷价格） needs fullSpoolGrams （新卷克） — how much a new spool holds is not guessed; nothing was done`);
        let wantedText = "";
        const extra: Record<string, unknown> = {};
        if (wantedPrints !== undefined) {
          const neededGrams = finite(effective * wantedPrints, "prints and grams");
          const shortfallGrams = Math.max(0, neededGrams - spoolGrams);
          Object.assign(extra, { wantedPrints, neededGrams, shortfallGrams,
            enough: shortfallGrams === 0 });
          wantedText = shortfallGrams === 0
            ? `；打 ${wantedPrints} 个共需约 ${fmt155(neededGrams)} 克，够，还剩约 ${fmt155(spoolGrams - neededGrams)} 克`
            : `；打 ${wantedPrints} 个共需约 ${fmt155(neededGrams)} 克，还差约 ${fmt155(shortfallGrams)} 克`;
          if (fullSpoolGrams !== undefined && shortfallGrams > 0) {
            const spoolsToBuy = ceilEps(shortfallGrams / fullSpoolGrams);
            Object.assign(extra, { fullSpoolGrams, spoolsToBuy,
              ...(pricePerSpool !== undefined
                ? { pricePerSpool, totalPrice: spoolsToBuy * pricePerSpool,
                    ...(cur ? { currency: cur } : {}) } : {}) });
            wantedText += `，按新卷 ${fmt155(fullSpoolGrams)} 克要买 ${spoolsToBuy} 卷${pricePerSpool !== undefined ? `，共 ${toolMoneyText(spoolsToBuy * pricePerSpool, cur)}` : ""}`;
          } else if (fullSpoolGrams !== undefined) {
            Object.assign(extra, { fullSpoolGrams, spoolsToBuy: 0 });
          }
        } else if (fullSpoolGrams !== undefined) {
          bad(`fullSpoolGrams （新卷克） needs wantedPrints （想打几个） — how many prints to cover is not guessed; nothing was done`);
        }
        Object.assign(details, { spoolGrams, gramsPerPrint, wastePercent,
          effectiveGramsPerPrint: effective, wholePrints, leftoverGrams, ...extra });
        lines.push(`还剩 ${fmt155(spoolGrams)} 克、每件 ${fmt155(gramsPerPrint)} 克${wastePercent > 0 ? `加你给的 ${fmt155(wastePercent)}% 损耗（每件按 ${fmt155(effective)} 克）` : "（未给损耗，按零算并明说）"}：能打 ${wholePrints} 个整件，打完还剩约 ${fmt155(leftoverGrams)} 克${wantedText}`);
        lines.push("（整件数向下取整、要买卷数向上取整；损耗率由你给，不内置支撑/裙边/失败率，也不判断够不够你的设置）");
        break;
      }
      case "time": {
        const hasLayers = field("layers") !== undefined || field("secondsPerLayer") !== undefined;
        const hasPath = field("pathMeters") !== undefined || field("speedMmPerSec") !== undefined;
        if (hasLayers && hasPath)
          bad(`give layers + secondsPerLayer （层数+每层秒）, or pathMeters + speedMmPerSec （路径米+速度）, not both — which one governs is not guessed; nothing was done`);
        if (!hasLayers && !hasPath)
          bad(`op=time （打印耗时） needs layers + secondsPerLayer （层数+每层秒） or pathMeters + speedMmPerSec （路径米+速度毫米每秒） — speed and layer time are read off your slicer and are never built in; nothing was done`);
        let baseSeconds: number;
        let basisText: string;
        if (hasLayers) {
          if (field("secondsPerLayer") === undefined)
            bad(`op=time （打印耗时） needs secondsPerLayer （每层秒） with layers — the layer time is not guessed; nothing was done`);
          const layers = intOf("layers", "层数", 1, 10000000);
          const secondsPerLayer = posOf("secondsPerLayer", "每层秒", 1e9);
          baseSeconds = finite(layers * secondsPerLayer, "layers and layer time");
          basisText = `${layers} 层 × 每层 ${fmt155(secondsPerLayer)} 秒`;
          Object.assign(details, { form: "layers", layers, secondsPerLayer });
        } else {
          if (field("speedMmPerSec") === undefined)
            bad(`op=time （打印耗时） needs speedMmPerSec （速度毫米每秒） with pathMeters — the print speed is not guessed; nothing was done`);
          const pathMeters = posOf("pathMeters", "路径米", 1e12);
          const speedMmPerSec = posOf("speedMmPerSec", "速度毫米每秒", 1e9);
          baseSeconds = finite(pathMeters * 1000 / speedMmPerSec, "path and speed");
          basisText = `路径 ${fmt155(pathMeters)} 米 ÷ 你给的速度每秒 ${fmt155(speedMmPerSec)} 毫米`;
          Object.assign(details, { form: "path", pathMeters, speedMmPerSec });
        }
        const overheadPercent = optRanged("overheadPercent", "额外百分比", 0, 10000) ?? 0;
        const copies = optInt("copies", "件数", 1, 1000000) ?? 1;
        const secondsPerCopy = finite(baseSeconds * (1 + overheadPercent / 100), "base time and overhead");
        const totalSeconds = finite(secondsPerCopy * copies, "time and copies");
        Object.assign(details, { baseSeconds, overheadPercent, copies,
          secondsPerCopy, totalSeconds, totalMinutes: totalSeconds / 60,
          totalHours: totalSeconds / 3600 });
        lines.push(`${basisText}${overheadPercent > 0 ? `，加你给的 ${fmt155(overheadPercent)}% 额外时间` : "（未给额外百分比，按零算并明说）"}：每件约 ${fmt155(secondsPerCopy)} 秒（${fmt155(secondsPerCopy / 60)} 分钟、${fmt155(secondsPerCopy / 3600)} 小时）${copies > 1 ? `，${copies} 件共约 ${fmt155(totalSeconds / 60)} 分钟（${fmt155(totalSeconds / 3600)} 小时）` : ""}`);
        lines.push("（速度/每层秒/额外百分比都由你给，不内置任何机器速度、加减速、回抽、换料或加热时间；切片软件的预估以它为准）");
        break;
      }
      case "cost": {
        strayCurrency(["pricePerKg", "pricePerSpool", "pricePerKwh"]);
        const gramsPerPrint = posOf("gramsPerPrint", "每件克", 1e12);
        const pricePerKg = optRanged("pricePerKg", "每公斤价格", 0, 1e9);
        const pricePerSpool = optRanged("pricePerSpool", "每卷价格", 0, 1e9);
        const spoolGrams = optPos("spoolGrams", "一卷克", 1e12);
        if (pricePerKg !== undefined && pricePerSpool !== undefined)
          bad(`give pricePerKg （每公斤价格） or pricePerSpool + spoolGrams （每卷价格+一卷克）, not both — which one governs is not guessed; nothing was done`);
        if (pricePerKg === undefined && pricePerSpool === undefined)
          bad(`op=cost （单件成本） needs pricePerKg （每公斤价格） or pricePerSpool + spoolGrams （每卷价格+一卷克） — the filament price is yours and is never built in or looked up; nothing was done`);
        if (pricePerSpool !== undefined && spoolGrams === undefined)
          bad(`pricePerSpool （每卷价格） needs spoolGrams （一卷克） — how much a spool holds is not guessed; nothing was done`);
        if (spoolGrams !== undefined && pricePerSpool === undefined)
          bad(`spoolGrams （一卷克） needs pricePerSpool （每卷价格） in op=cost — a spool size alone prices nothing; nothing was done`);
        const { wastePercent, factor } = wasteFactor();
        const effectiveGrams = finite(gramsPerPrint * factor, "grams and waste");
        const materialPerCopy = pricePerKg !== undefined
          ? effectiveGrams / 1000 * pricePerKg
          : effectiveGrams / spoolGrams! * pricePerSpool!;
        const elecGiven = ["printHours", "powerWatts", "pricePerKwh"]
          .filter((nm) => field(nm) !== undefined);
        if (elecGiven.length > 0 && elecGiven.length < 3)
          bad(`electricity needs printHours + powerWatts + pricePerKwh together （打印小时+功率瓦+每度电价） — power and tariff are yours and are never built in; nothing was done`);
        let kwhPerCopy: number | undefined;
        let elecPerCopy = 0;
        const elecExtra: Record<string, unknown> = {};
        if (elecGiven.length === 3) {
          const printHours = posOf("printHours", "打印小时", 1e9);
          const powerWatts = posOf("powerWatts", "功率瓦", 1e9);
          const pricePerKwh = ranged("pricePerKwh", "每度电价", 0, 1e9);
          kwhPerCopy = finite(printHours * powerWatts / 1000, "hours and watts");
          elecPerCopy = kwhPerCopy * pricePerKwh;
          Object.assign(elecExtra, { printHours, powerWatts, pricePerKwh,
            kwhPerCopy, electricityPerCopy: elecPerCopy });
        }
        const copies = optInt("copies", "件数", 1, 1000000) ?? 1;
        const costPerCopy = materialPerCopy + elecPerCopy;
        const totalCost = finite(costPerCopy * copies, "cost and copies");
        Object.assign(details, { gramsPerPrint, wastePercent, effectiveGrams,
          ...(pricePerKg !== undefined ? { pricePerKg } : { pricePerSpool, spoolGrams }),
          materialPerCopy, ...elecExtra, copies, costPerCopy, totalCost,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`每件 ${fmt155(gramsPerPrint)} 克${wastePercent > 0 ? `加你给的 ${fmt155(wastePercent)}% 损耗（按 ${fmt155(effectiveGrams)} 克）` : "（未给损耗，按零算并明说）"}，材料约 ${toolMoneyText(materialPerCopy, cur)}${kwhPerCopy !== undefined ? `，电约 ${fmt155(kwhPerCopy)} 度约 ${toolMoneyText(elecPerCopy, cur)}` : "（未给打印小时/功率/电价，电费未算并明说）"}：每件共约 ${toolMoneyText(costPerCopy, cur)}${copies > 1 ? `，${copies} 件共约 ${toolMoneyText(totalCost, cur)}` : ""}`);
        lines.push("（价格/功率/电价/损耗都由你给，不内置任何耗材价、机器功率或电价、不查价；人工、折旧、失败重打一律未算）");
        break;
      }
      case "scale": {
        const hasPercent = field("scalePercent") !== undefined;
        const hasFromTo = field("fromMm") !== undefined || field("toMm") !== undefined;
        if (hasPercent && hasFromTo)
          bad(`give scalePercent （缩放百分比） or fromMm + toMm （原来毫米+目标毫米）, not both — which one governs is not guessed; nothing was done`);
        if (!hasPercent && !hasFromTo)
          bad(`op=scale （缩放尺寸） needs scalePercent （缩放百分比） or fromMm + toMm （原来毫米+目标毫米）; nothing was done`);
        let factor: number;
        let basisText: string;
        if (hasPercent) {
          const scalePercent = posOf("scalePercent", "缩放百分比", 1e9);
          factor = scalePercent / 100;
          basisText = `按你给的 ${fmt155(scalePercent)}% 缩放`;
          Object.assign(details, { form: "percent", scalePercent });
        } else {
          if (field("fromMm") === undefined || field("toMm") === undefined)
            bad(`op=scale （缩放尺寸） needs fromMm + toMm together （原来毫米+目标毫米）; nothing was done`);
          const fromMm = posOf("fromMm", "原来毫米", 1e12);
          const toMm = posOf("toMm", "目标毫米", 1e12);
          factor = toMm / fromMm;
          basisText = `从 ${fmt155(fromMm)} 毫米到 ${fmt155(toMm)} 毫米`;
          Object.assign(details, { form: "from-to", fromMm, toMm });
        }
        const dimsGiven = (["lengthMm", "widthMm", "heightMm"] as const)
          .filter((nm) => field(nm) !== undefined);
        const scaled: Record<string, unknown> = {};
        const dimTexts: string[] = [];
        const zhOf = { lengthMm: "长", widthMm: "宽", heightMm: "高" } as const;
        for (const nm of dimsGiven) {
          const v = posOf(nm, `${zhOf[nm]}毫米`, 1e12);
          scaled[nm] = v;
          scaled[`scaled${nm[0]!.toUpperCase()}${nm.slice(1)}`] = finite(v * factor, "dimension and factor");
          dimTexts.push(`${zhOf[nm]} ${fmt155(v)}→约 ${fmt155(v * factor)} 毫米`);
        }
        const volumeFactor = finite(factor ** 3, "scale factor");
        const gramsAtOriginal = optPos("gramsAtOriginal", "原来克", 1e12);
        const scaledGrams = gramsAtOriginal !== undefined
          ? finite(gramsAtOriginal * volumeFactor, "grams and volume factor") : undefined;
        Object.assign(details, { factor, scalePercentOut: factor * 100,
          areaFactor: factor ** 2, volumeFactor, ...scaled,
          ...(gramsAtOriginal !== undefined ? { gramsAtOriginal, scaledGrams } : {}) });
        lines.push(`${basisText}：倍率约 ${fmt155(factor)}（${fmt155(factor * 100)}%），面积约 ×${fmt155(factor ** 2)}、体积约 ×${fmt155(volumeFactor)}${dimTexts.length ? `；${dimTexts.join("、")}` : ""}${scaledGrams !== undefined ? `；原来 ${fmt155(gramsAtOriginal!)} 克按体积倍率直算约 ${fmt155(scaledGrams)} 克` : ""}`);
        lines.push("（克数是体积倍率（倍率立方）的直线直算、不是切片预估并明说：真实切片的壁厚/填充不这样缩放，以切片软件为准）");
        break;
      }
      case "batch": {
        const copies = intOf("copies", "件数", 1, 1000000);
        const minutesPerPrint = posOf("minutesPerPrint", "每件分钟", 1e12);
        const setup = optRanged("setupMinutesPerPrint", "每件准备分钟", 0, 1e12) ?? 0;
        const printers = optInt("printers", "机器台数", 1, 100000) ?? 1;
        const perPrintMinutes = minutesPerPrint + setup;
        const rounds = ceilEps(copies / printers);
        const wallMinutes = finite(rounds * perPrintMinutes, "rounds and minutes");
        const machineMinutes = finite(copies * perPrintMinutes, "copies and minutes");
        const gramsPerPrint = optPos("gramsPerPrint", "每件克", 1e12);
        const spoolGrams = optPos("spoolGrams", "一卷克", 1e12);
        if (spoolGrams !== undefined && gramsPerPrint === undefined)
          bad(`spoolGrams （一卷克） needs gramsPerPrint （每件克） in op=batch — a spool size alone counts nothing; nothing was done`);
        let materialText = "";
        const extra: Record<string, unknown> = {};
        if (gramsPerPrint !== undefined) {
          const totalGrams = finite(gramsPerPrint * copies, "grams and copies");
          Object.assign(extra, { gramsPerPrint, totalGrams });
          materialText = `；共约 ${fmt155(totalGrams)} 克`;
          if (spoolGrams !== undefined) {
            const spools = ceilEps(totalGrams / spoolGrams);
            Object.assign(extra, { spoolGrams, spools,
              leftoverGrams: spools * spoolGrams - totalGrams });
            materialText += `，按一卷 ${fmt155(spoolGrams)} 克要 ${spools} 卷（多出约 ${fmt155(spools * spoolGrams - totalGrams)} 克）`;
          }
        }
        Object.assign(details, { copies, minutesPerPrint,
          setupMinutesPerPrint: setup, printers, perPrintMinutes,
          rounds, wallMinutes, wallHours: wallMinutes / 60,
          machineMinutes, ...extra });
        lines.push(`${copies} 件、每件 ${fmt155(minutesPerPrint)} 分钟${setup > 0 ? `加每件准备 ${fmt155(setup)} 分钟` : "（未给准备分钟，按零算并明说）"}、${printers} 台机器：分 ${rounds} 轮，墙钟约 ${fmt155(wallMinutes)} 分钟（${fmt155(wallMinutes / 60)} 小时），机器总时长约 ${fmt155(machineMinutes)} 分钟${materialText}`);
        lines.push("（每件分钟/准备分钟/台数都由你给，不内置任何机器速度或失败率；轮次向上取整，最后一轮可能有机器空转）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（线径/密度/价格/功率/电价/速度/损耗一律由你给，不内置任何线径、材料密度、耗材价、机器功率、电价、速度或损耗率，不查价；"
      + "单位都写在字段名里不偷换（毫米/克/米/瓦/度）；只算数，不判断材料/温度/设置适不适合你的打印；裸几何是 geometry_calc、电费账单是 energy_calc/tariff_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "print3d_calc",
    description: "Deterministic 3D-print quantities — never work out cylinder-volume, floor/ceiling or cube-scaling arithmetic in your head (3D打印计算 线材换算 多少米线材 一卷能打几个 够不够打 打印耗时 要打多久 单件成本 一件多少钱 缩放尺寸 放大缩小 批量排产 耗材多少克）. No filament diameter, material density, price, printer power, electricity tariff, print speed, layer time or waste rate built in: every diameter, density, price, wattage, tariff, speed and rate is the user's (spool label, slicer, bill, machine), and a missing diameter/density/price/speed refuses instead of guessing (no 1.75mm or PLA assumed). Arithmetic on the user's figures only — material/settings suitability is not judged. Units are named in the field (diameterMm millimetres, densityGPerCm3 g/cm3, gramsPerPrint grams, pricePerKwh per kWh). op=filament grams xor lengthM, +diameterMm+densityGPerCm3 (both required) -> metres or grams, grams per metre, volume. op=spool spoolGrams+gramsPerPrint (+wastePercent, +wantedPrints, +fullSpoolGrams/+pricePerSpool) -> whole prints (floor), leftover, needed/shortfall for the wanted count, spools to buy (ceiling). op=time layers+secondsPerLayer xor pathMeters+speedMmPerSec (+overheadPercent, +copies) -> seconds/minutes/hours per copy and total. op=cost gramsPerPrint+pricePerKg xor pricePerSpool+spoolGrams (+wastePercent, +printHours+powerWatts+pricePerKwh all-or-none, +copies) -> material and electricity kWh/cost per copy and total. op=scale scalePercent xor fromMm+toMm (+lengthMm/widthMm/heightMm, +gramsAtOriginal) -> factor, scaled dimensions, area/volume factors, grams by cube arithmetic (stated, not a slicer estimate). op=batch copies+minutesPerPrint (+setupMinutesPerPrint, +printers, +gramsPerPrint/+spoolGrams) -> rounds, wall-clock and machine minutes, total grams and spools. Missing op inferred only from an unambiguous field set. Bare geometry geometry_calc, electricity bills energy_calc/tariff_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC155).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "filament 线材换算， spool 一卷能打几个， time 打印耗时， cost 单件成本， scale 缩放尺寸， batch 批量排产 (inferred from an unambiguous field set only)",
            grams: "filament grams （克数） for op=filament; xor lengthM",
            lengthM: "filament metres （米数） for op=filament; xor grams",
            diameterMm: "filament diameter in millimetres （线径毫米） for op=filament; read off the spool, required, never built in",
            densityGPerCm3: "material density, grams per cubic centimetre （密度） for op=filament; required, never built in",
            spoolGrams: "grams on the spool / per spool （一卷克）",
            gramsPerPrint: "grams per print from the slicer （每件克）",
            wastePercent: "waste percent （损耗百分比， user-given); absent = 0, stated",
            wantedPrints: "prints wanted （想打几个） for op=spool",
            fullSpoolGrams: "grams on a new full spool （新卷克） for op=spool spools-to-buy",
            pricePerSpool: "price per spool （每卷价格， user-given)",
            layers: "layer count （层数） for op=time",
            secondsPerLayer: "seconds per layer （每层秒） for op=time; required with layers",
            pathMeters: "extrusion path in metres （路径米） for op=time",
            speedMmPerSec: "print speed, mm per second （速度毫米每秒） for op=time; required with pathMeters, never built in",
            overheadPercent: "overhead percent （额外百分比， user-given); absent = 0, stated",
            copies: "number of copies （件数）; absent = 1 in time/cost, shown",
            pricePerKg: "filament price per kilogram （每公斤价格， user-given) for op=cost",
            printHours: "print hours （打印小时） for op=cost electricity; with powerWatts+pricePerKwh",
            powerWatts: "printer power in watts （功率瓦， user-given) for op=cost; never built in",
            pricePerKwh: "electricity price per kWh （每度电价， user-given) for op=cost; never built in",
            scalePercent: "scale percent like 150 （缩放百分比） for op=scale; xor fromMm+toMm",
            fromMm: "original size in millimetres （原来毫米） for op=scale",
            toMm: "target size in millimetres （目标毫米） for op=scale",
            lengthMm: "length in millimetres （长毫米） for op=scale",
            widthMm: "width in millimetres （宽毫米） for op=scale",
            heightMm: "height in millimetres （高毫米） for op=scale",
            gramsAtOriginal: "grams at original size （原来克） for op=scale cube arithmetic",
            minutesPerPrint: "minutes per print （每件分钟） for op=batch",
            setupMinutesPerPrint: "setup minutes per print （每件准备分钟， user-given); absent = 0, stated",
            printers: "printer count （机器台数） for op=batch; absent = 1, shown",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, print3dCalc);
}
