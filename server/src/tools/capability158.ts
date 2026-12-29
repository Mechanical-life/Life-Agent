// loop158 capability batch: coffee_calc — deterministic coffee
// quantities （咖啡计算 粉水比 咖啡粉多少克 注水多少克 分段注水
// 每段注水多少 萃取率 TDS 稀释浓度 加水稀释 豆量天数 豆子够几天
// 买几包豆 单杯成本 一杯咖啡多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 188-tool catalog covers recipe scaling and
// baker's percentages, garden/pet/3D-print/aquarium/sewing
// quantities, transit, parking, taxi, telecom, shipping, rent,
// deals and dining bills, but nothing does coffee quantities:
// grep coffee/咖啡 in every tool source hits nothing. "20 克粉
// 按 1:15 注多少水、300 克水要多少粉" / "总水 300 分 4 段、
// 首段 60 后面每段多少、累计到多少" / "粉 20、液重 300、
// TDS 1.4% 萃取率多少、想要萃取率 21% 液重要多少" /
// "200 克咖啡液 TDS 2% 稀释到 1.25% 加多少水" / "250 克
// 一包、每杯 20 克一天 2 杯够几天、30 天买几包" / "一包
// 90 元 250 克、每杯 20 克一杯多少钱" fall back to the model
// doing ratio, pour-split, extraction-yield, dilution and
// bag-days arithmetic in its head, where one slip is a brew
// ratio quietly changed or a bag bought short.
// Rules (stated in results): NO brew ratio, first-pour (bloom)
// amount, TDS or extraction-yield target, dose, cups per day or
// price is built in — every ratio, pour, concentration, dose
// and price is the user's (their recipe, their refractometer
// reading, their bag label, their shop), never a customary
// default (no standard 1:15, no standard bloom, no standard
// TDS window) looked up or assumed; a missing ratio, first
// pour, TDS, dose or price refuses instead of guessing one.
// This tool does arithmetic on the user's figures only: it does
// not judge whether a ratio, concentration or bean suits the
// user, and says so. Units are named in the field and never
// converted silently (coffeeGrams grams, tdsPercent percent
// points, intervalSeconds seconds, pricePerBag price per bag);
// grams of water are never turned into millilitres. Whole cups
// from a bag are a floor and bags to buy a ceiling, both stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape.
// Arithmetic only — no recipe, bean or taste advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt158(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef158 { zh: string; fields: string[] }
const OPS158: Record<string, OpDef158> = {
  ratio: { zh: "粉水比", fields: ["coffeeGrams", "waterGrams", "ratioWaterPerCoffee"] },
  pour: { zh: "分段注水", fields: ["totalWaterGrams", "pourCount", "firstPourGrams", "intervalSeconds"] },
  yield: { zh: "萃取率", fields: ["doseGrams", "beverageGrams", "tdsPercent", "targetYieldPercent"] },
  dilute: { zh: "稀释浓度", fields: ["beverageGrams", "currentTdsPercent", "targetTdsPercent", "addWaterGrams"] },
  supply: { zh: "豆量天数", fields: ["bagGrams", "doseGramsPerCup", "cupsPerDay", "days", "pricePerBag", "currency"] },
  cost: { zh: "单杯成本", fields: ["bagPrice", "bagGrams", "doseGrams", "otherCostPerCup", "cupsPerDay", "days", "currency"] },
};
const OP_ALIAS158: Record<string, string> = {
  ratio: "ratio", "粉水比": "ratio", "咖啡粉多少克": "ratio", "注水多少克": "ratio",
  pour: "pour", "分段注水": "pour", "每段注水多少": "pour", "分段": "pour",
  yield: "yield", "萃取率": "yield", "萃取率多少": "yield", "tds": "yield",
  dilute: "dilute", "稀释浓度": "dilute", "加水稀释": "dilute", "稀释": "dilute",
  supply: "supply", "豆量天数": "supply", "豆子够几天": "supply", "买几包豆": "supply", "够几天": "supply",
  cost: "cost", "单杯成本": "cost", "一杯咖啡多少钱": "cost", "每杯成本": "cost",
};

const SPEC158: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  coffeeGrams: ["coffeeGrams", "咖啡粉克", "粉克数"],
  waterGrams: ["waterGrams", "注水克", "水克数"],
  ratioWaterPerCoffee: ["ratioWaterPerCoffee", "粉水比倍数", "水是粉几倍"],
  totalWaterGrams: ["totalWaterGrams", "总水克", "总注水克"],
  pourCount: ["pourCount", "注水段数", "分几段"],
  firstPourGrams: ["firstPourGrams", "首段注水克", "第一段克"],
  intervalSeconds: ["intervalSeconds", "每段间隔秒", "间隔秒"],
  doseGrams: ["doseGrams", "粉量克", "每杯粉克"],
  beverageGrams: ["beverageGrams", "咖啡液克", "液重克"],
  tdsPercent: ["tdsPercent", "tds百分比", "浓度百分比"],
  targetYieldPercent: ["targetYieldPercent", "目标萃取率百分比", "目标萃取率"],
  currentTdsPercent: ["currentTdsPercent", "当前tds百分比", "当前浓度百分比"],
  targetTdsPercent: ["targetTdsPercent", "目标tds百分比", "目标浓度百分比"],
  addWaterGrams: ["addWaterGrams", "加水克", "加多少水克"],
  bagGrams: ["bagGrams", "一包克数", "每包多少克"],
  doseGramsPerCup: ["doseGramsPerCup", "每杯粉量克", "一杯用粉克"],
  cupsPerDay: ["cupsPerDay", "每天杯数", "一天几杯"],
  days: ["days", "天数", "喝多少天"],
  pricePerBag: ["pricePerBag", "每包价格", "一包多少钱"],
  bagPrice: ["bagPrice", "一包价格", "整包价格"],
  otherCostPerCup: ["otherCostPerCup", "每杯其他成本", "其他成本每杯"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability158Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const coffeeCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC158, "coffee_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC158, name, "coffee_calc", "json");
    const present = Object.keys(SPEC158).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS158[key] ?? OP_ALIAS158[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS158).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (recipe scaling is recipe_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("ratioWaterPerCoffee", "coffeeGrams", "waterGrams") && subset(OPS158.ratio!.fields)) op = "ratio";
      else if (has("totalWaterGrams", "pourCount", "firstPourGrams", "intervalSeconds") && subset(OPS158.pour!.fields)) op = "pour";
      else if (has("currentTdsPercent", "targetTdsPercent", "addWaterGrams") && subset(OPS158.dilute!.fields)) op = "dilute";
      else if (has("tdsPercent", "targetYieldPercent") && subset(OPS158.yield!.fields)) op = "yield";
      else if (has("doseGramsPerCup", "pricePerBag") && subset(OPS158.supply!.fields)) op = "supply";
      else if (has("bagPrice", "otherCostPerCup") && subset(OPS158.cost!.fields)) op = "cost";
      else if (has("bagGrams", "cupsPerDay") && subset(OPS158.supply!.fields)
        && !subset(OPS158.cost!.fields)) op = "supply";
      if (!op)
        bad(`coffee_calc needs op （类型，如 粉水比/分段注水/萃取率/稀释浓度/豆量天数/单杯成本） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS158[op!]!.zh}）`;
    }
    const def = OPS158[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt158(n)}; nothing was done`);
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
      case "ratio": {
        if (field("ratioWaterPerCoffee") === undefined)
          bad(`op=ratio （粉水比） needs ratioWaterPerCoffee （水是粉几倍，如 1:15 填 15） — the brew ratio is yours (your recipe) and is never built in; nothing was done`);
        const ratioWaterPerCoffee = posOf("ratioWaterPerCoffee", "水是粉几倍", 1e6);
        const hasCoffee = field("coffeeGrams") !== undefined;
        const hasWater = field("waterGrams") !== undefined;
        if (hasCoffee && hasWater)
          bad(`give coffeeGrams （咖啡粉克，算注水） or waterGrams （注水克，算粉量）, not both — which one governs is not guessed; nothing was done`);
        if (!hasCoffee && !hasWater)
          bad(`op=ratio （粉水比） needs coffeeGrams （咖啡粉克） or waterGrams （注水克） — the amount is not guessed; nothing was done`);
        let coffeeGrams: number;
        let waterGrams: number;
        if (hasCoffee) {
          coffeeGrams = posOf("coffeeGrams", "咖啡粉克", 1e12);
          waterGrams = finite(coffeeGrams * ratioWaterPerCoffee, "coffee and ratio");
          Object.assign(details, { form: "coffee-to-water" });
        } else {
          waterGrams = posOf("waterGrams", "注水克", 1e12);
          coffeeGrams = waterGrams / ratioWaterPerCoffee;
          Object.assign(details, { form: "water-to-coffee" });
        }
        Object.assign(details, { coffeeGrams, waterGrams,
          ratioWaterPerCoffee, totalGrams: coffeeGrams + waterGrams });
        lines.push(`按你给的粉水比 1:${fmt158(ratioWaterPerCoffee)}（水是粉的 ${fmt158(ratioWaterPerCoffee)} 倍）：咖啡粉约 ${fmt158(coffeeGrams)} 克，注水约 ${fmt158(waterGrams)} 克，粉加水共约 ${fmt158(coffeeGrams + waterGrams)} 克`);
        lines.push("（粉水比由你给，不内置任何标准粉水比；克是克，不替你换成毫升，吸水留液、最终液重一律不内置）");
        break;
      }
      case "pour": {
        for (const nm of ["totalWaterGrams", "pourCount"] as const) {
          if (field(nm) === undefined)
            bad(`op=pour （分段注水） needs totalWaterGrams + pourCount together （总水克+注水段数） — a missing total or count is not guessed; nothing was done`);
        }
        if (field("firstPourGrams") === undefined)
          bad(`op=pour （分段注水） needs firstPourGrams （首段注水克） — the first pour is yours (your recipe) and is never built in; nothing was done`);
        const totalWaterGrams = posOf("totalWaterGrams", "总水克", 1e12);
        const pourCount = intOf("pourCount", "注水段数", 2, 1000);
        const firstPourGrams = posOf("firstPourGrams", "首段注水克", 1e12);
        if (firstPourGrams >= totalWaterGrams)
          bad(`firstPourGrams （首段注水克） must be below totalWaterGrams （总水克） ${fmt158(totalWaterGrams)} grams — later pours would have nothing left here; nothing was done`);
        const restEachGrams = (totalWaterGrams - firstPourGrams) / (pourCount - 1);
        const poursGrams = Array.from({ length: pourCount },
          (_, i) => i === 0 ? firstPourGrams : restEachGrams);
        const cumulativeGrams: number[] = [];
        let acc = 0;
        for (const g of poursGrams) { acc += g; cumulativeGrams.push(acc); }
        const intervalSeconds = optPos("intervalSeconds", "每段间隔秒", 1e9);
        const extra: Record<string, unknown> = {};
        let timeText = "（未给每段间隔秒，时间未算并明说）";
        if (intervalSeconds !== undefined) {
          const spanSeconds = finite((pourCount - 1) * intervalSeconds,
            "pour count and interval");
          Object.assign(extra, { intervalSeconds, spanSeconds });
          timeText = `；按你给的每段间隔 ${fmt158(intervalSeconds)} 秒，首段到末段共隔约 ${fmt158(spanSeconds)} 秒（注水本身耗时不内置）`;
        }
        Object.assign(details, { totalWaterGrams, pourCount,
          firstPourGrams, restEachGrams, poursGrams, cumulativeGrams,
          ...extra });
        lines.push(`总水 ${fmt158(totalWaterGrams)} 克分 ${pourCount} 段、按你给的首段 ${fmt158(firstPourGrams)} 克：其余 ${pourCount - 1} 段每段约 ${fmt158(restEachGrams)} 克（等分直算），每段注水依次约 ${poursGrams.map((g) => fmt158(g)).join("、")} 克，累计依次约 ${cumulativeGrams.map((g) => fmt158(g)).join("、")} 克${timeText}`);
        lines.push("（首段量、段数、间隔都由你给，不内置任何标准闷蒸量或分段法；其余段等分是明说的直算，要不等分就逐段给数再核累计）");
        break;
      }
      case "yield": {
        if (field("doseGrams") === undefined)
          bad(`op=yield （萃取率） needs doseGrams （粉量克） — the dose is yours and is never built in; nothing was done`);
        if (field("tdsPercent") === undefined)
          bad(`op=yield （萃取率） needs tdsPercent （tds百分比，你的浓度读数） — the concentration is yours (your reading) and is never built in; nothing was done`);
        const doseGrams = posOf("doseGrams", "粉量克", 1e12);
        const tdsPercent = posOf("tdsPercent", "tds百分比", 100);
        if (tdsPercent >= 100)
          bad(`tdsPercent （tds百分比） must be below 100 — a beverage cannot be all dissolved solids here; nothing was done`);
        const hasBeverage = field("beverageGrams") !== undefined;
        const hasTarget = field("targetYieldPercent") !== undefined;
        if (hasBeverage && hasTarget)
          bad(`give beverageGrams （咖啡液克，算萃取率） or targetYieldPercent （目标萃取率百分比，算液重）, not both — which one governs is not guessed; nothing was done`);
        if (!hasBeverage && !hasTarget)
          bad(`op=yield （萃取率） needs beverageGrams （咖啡液克） or targetYieldPercent （目标萃取率百分比） — neither is guessed; nothing was done`);
        let beverageGrams: number;
        let yieldPercent: number;
        if (hasBeverage) {
          beverageGrams = posOf("beverageGrams", "咖啡液克", 1e12);
          yieldPercent = beverageGrams * tdsPercent / doseGrams;
          if (yieldPercent > 100)
            bad(`these figures give an extraction yield above 100 percent — extracted solids cannot exceed the dose here; check doseGrams, beverageGrams and tdsPercent; nothing was done`);
          Object.assign(details, { form: "beverage-to-yield" });
        } else {
          yieldPercent = posOf("targetYieldPercent", "目标萃取率百分比", 100);
          if (yieldPercent > 100)
            bad(`targetYieldPercent （目标萃取率百分比） must be at most 100 — extracted solids cannot exceed the dose here; nothing was done`);
          beverageGrams = finite(doseGrams * yieldPercent / tdsPercent,
            "dose, target yield and concentration");
          Object.assign(details, { form: "yield-to-beverage" });
        }
        const extractedGrams = beverageGrams * tdsPercent / 100;
        Object.assign(details, { doseGrams, beverageGrams, tdsPercent,
          extractedGrams, yieldPercent });
        lines.push(`粉量 ${fmt158(doseGrams)} 克、咖啡液约 ${fmt158(beverageGrams)} 克、按你给的 TDS ${fmt158(tdsPercent)}%：溶出物约 ${fmt158(extractedGrams)} 克，萃取率约 ${fmt158(yieldPercent)}%`);
        lines.push("（TDS、目标萃取率、粉量都由你给，不内置任何标准浓度或萃取率区间；只按液重乘浓度直算，不判断萃得好不好）");
        break;
      }
      case "dilute": {
        for (const nm of ["beverageGrams", "currentTdsPercent"] as const) {
          if (field(nm) === undefined)
            bad(`op=dilute （稀释浓度） needs beverageGrams + currentTdsPercent together （咖啡液克+当前tds百分比） — a missing amount or concentration is not guessed; nothing was done`);
        }
        const beverageGrams = posOf("beverageGrams", "咖啡液克", 1e12);
        const currentTdsPercent = posOf("currentTdsPercent", "当前tds百分比", 100);
        if (currentTdsPercent >= 100)
          bad(`currentTdsPercent （当前tds百分比） must be below 100 — a beverage cannot be all dissolved solids here; nothing was done`);
        const hasTarget = field("targetTdsPercent") !== undefined;
        const hasAdd = field("addWaterGrams") !== undefined;
        if (hasTarget && hasAdd)
          bad(`give targetTdsPercent （目标tds百分比，算加多少水） or addWaterGrams （加水克，算稀释后浓度）, not both — which one governs is not guessed; nothing was done`);
        if (!hasTarget && !hasAdd)
          bad(`op=dilute （稀释浓度） needs targetTdsPercent （目标tds百分比） or addWaterGrams （加水克） — the target concentration is yours and is never built in; nothing was done`);
        let targetTdsPercent: number;
        let addWaterGrams: number;
        let finalGrams: number;
        if (hasTarget) {
          targetTdsPercent = posOf("targetTdsPercent", "目标tds百分比", 100);
          if (targetTdsPercent >= currentTdsPercent)
            bad(`targetTdsPercent （目标tds百分比） must be below currentTdsPercent （当前tds百分比） ${fmt158(currentTdsPercent)} percent — adding water only lowers concentration here; nothing was done`);
          finalGrams = finite(beverageGrams * currentTdsPercent / targetTdsPercent,
            "beverage and concentrations");
          addWaterGrams = finalGrams - beverageGrams;
          Object.assign(details, { form: "target-to-add-water" });
        } else {
          addWaterGrams = posOf("addWaterGrams", "加水克", 1e12);
          finalGrams = beverageGrams + addWaterGrams;
          targetTdsPercent = beverageGrams * currentTdsPercent / finalGrams;
          Object.assign(details, { form: "add-water-to-target" });
        }
        Object.assign(details, { beverageGrams, currentTdsPercent,
          targetTdsPercent, addWaterGrams, finalGrams,
          extractedGrams: beverageGrams * currentTdsPercent / 100 });
        lines.push(`咖啡液 ${fmt158(beverageGrams)} 克、按你给的当前 TDS ${fmt158(currentTdsPercent)}%：加水约 ${fmt158(addWaterGrams)} 克后共约 ${fmt158(finalGrams)} 克，浓度约 ${fmt158(targetTdsPercent)}%（溶出物约 ${fmt158(beverageGrams * currentTdsPercent / 100)} 克不变直算）`);
        lines.push("（当前与目标浓度都由你给，不内置任何标准浓度；按溶出物不变、加水稀释直算，冰融化、蒸发一律不内置）");
        break;
      }
      case "supply": {
        strayCurrency(["pricePerBag"]);
        for (const nm of ["bagGrams", "doseGramsPerCup", "cupsPerDay"] as const) {
          if (field(nm) === undefined)
            bad(`op=supply （豆量天数） needs bagGrams + doseGramsPerCup + cupsPerDay together （一包克数+每杯粉量克+每天杯数） — a missing bag, dose or daily count is not guessed; nothing was done`);
        }
        const bagGrams = posOf("bagGrams", "一包克数", 1e12);
        const doseGramsPerCup = posOf("doseGramsPerCup", "每杯粉量克", 1e12);
        const cupsPerDay = posOf("cupsPerDay", "每天杯数", 1e6);
        const fullCupsPerBag = floorEps(bagGrams / doseGramsPerCup);
        const leftoverGramsPerBag = bagGrams - fullCupsPerBag * doseGramsPerCup;
        const gramsPerDay = finite(doseGramsPerCup * cupsPerDay, "dose and cups");
        const exactDaysPerBag = bagGrams / gramsPerDay;
        const days = optPos("days", "天数", 1e9);
        const pricePerBag = optRanged("pricePerBag", "每包价格", 0, 1e9);
        if (pricePerBag !== undefined && days === undefined)
          bad(`pricePerBag （每包价格） needs days （天数） — how many days to stock for is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let planText = "（未给天数，买几包未算并明说）";
        if (days !== undefined) {
          const needGrams = finite(gramsPerDay * days, "daily grams and days");
          const bags = ceilEps(needGrams / bagGrams);
          Object.assign(extra, { days, needGrams, bags,
            boughtGrams: bags * bagGrams,
            leftoverGrams: bags * bagGrams - needGrams,
            ...(pricePerBag !== undefined
              ? { pricePerBag, totalPrice: bags * pricePerBag,
                  ...(cur ? { currency: cur } : {}) } : {}) });
          planText = `；喝 ${fmt158(days)} 天共需约 ${fmt158(needGrams)} 克，要买 ${bags} 包（向上取整，多出约 ${fmt158(bags * bagGrams - needGrams)} 克）${pricePerBag !== undefined ? `，共 ${toolMoneyText(bags * pricePerBag, cur)}` : ""}`;
        }
        Object.assign(details, { bagGrams, doseGramsPerCup, cupsPerDay,
          fullCupsPerBag, leftoverGramsPerBag, gramsPerDay,
          exactDaysPerBag, daysForFullCups: fullCupsPerBag / cupsPerDay,
          ...extra });
        lines.push(`一包 ${fmt158(bagGrams)} 克、按你给的每杯 ${fmt158(doseGramsPerCup)} 克一天 ${fmt158(cupsPerDay)} 杯：每天用约 ${fmt158(gramsPerDay)} 克，一包够 ${fullCupsPerBag} 整杯（向下取整，剩约 ${fmt158(leftoverGramsPerBag)} 克），整杯够约 ${fmt158(fullCupsPerBag / cupsPerDay)} 天、按克数直算约 ${fmt158(exactDaysPerBag)} 天${planText}`);
        lines.push("（每杯粉量、每天杯数、包规格、价格都由你给，不内置任何标准粉量或包规格、不查价；损耗、养豆、过期一律不内置）");
        break;
      }
      case "cost": {
        strayCurrency(["bagPrice", "otherCostPerCup"]);
        for (const nm of ["bagPrice", "bagGrams", "doseGrams"] as const) {
          if (field(nm) === undefined)
            bad(`op=cost （单杯成本） needs bagPrice + bagGrams + doseGrams together （一包价格+一包克数+粉量克） — a missing price, bag or dose is not guessed; nothing was done`);
        }
        const bagPrice = ranged("bagPrice", "一包价格", 0, 1e12);
        const bagGrams = posOf("bagGrams", "一包克数", 1e12);
        const doseGrams = posOf("doseGrams", "粉量克", 1e12);
        const beanCostPerCup = finite(bagPrice / bagGrams * doseGrams,
          "bag price, bag grams and dose");
        const otherCostPerCup = optRanged("otherCostPerCup", "每杯其他成本", 0, 1e12) ?? 0;
        const totalCostPerCup = beanCostPerCup + otherCostPerCup;
        const hasCups = field("cupsPerDay") !== undefined;
        const hasDays = field("days") !== undefined;
        if (hasCups && !hasDays)
          bad(`cupsPerDay （每天杯数） needs days （天数） — the period is not guessed; nothing was done`);
        if (hasDays && !hasCups)
          bad(`days （天数） needs cupsPerDay （每天杯数） — the daily count is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let periodText = "";
        if (hasCups && hasDays) {
          const cupsPerDay = posOf("cupsPerDay", "每天杯数", 1e6);
          const days = posOf("days", "天数", 1e9);
          const periodCups = finite(cupsPerDay * days, "cups and days");
          Object.assign(extra, { cupsPerDay, days, periodCups,
            periodCost: finite(periodCups * totalCostPerCup, "cups and cost") });
          periodText = `；按一天 ${fmt158(cupsPerDay)} 杯喝 ${fmt158(days)} 天共 ${fmt158(periodCups)} 杯，约 ${toolMoneyText(periodCups * totalCostPerCup, cur)}`;
        }
        Object.assign(details, { bagPrice, bagGrams, doseGrams,
          beanCostPerCup, otherCostPerCup, totalCostPerCup,
          exactCupsPerBag: bagGrams / doseGrams,
          fullCupsPerBag: floorEps(bagGrams / doseGrams),
          ...(cur ? { currency: cur } : {}), ...extra });
        lines.push(`一包 ${toolMoneyText(bagPrice, cur)}（${fmt158(bagGrams)} 克）、按你给的每杯 ${fmt158(doseGrams)} 克：豆子每杯约 ${toolMoneyText(beanCostPerCup, cur)}${otherCostPerCup > 0 ? `，加你给的每杯其他成本 ${toolMoneyText(otherCostPerCup, cur)}，一杯共约 ${toolMoneyText(totalCostPerCup, cur)}` : "（未给每杯其他成本，按零算并明说）"}，一包按克数直算约 ${fmt158(bagGrams / doseGrams)} 杯、整杯 ${floorEps(bagGrams / doseGrams)} 杯（向下取整）${periodText}`);
        lines.push("（包价、包规格、粉量、其他成本都由你给，不内置任何价表、不查价；奶、水、电、滤纸要算就并进每杯其他成本，损耗一律不内置）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（粉水比/首段注水/TDS/目标萃取率/目标浓度/粉量/每天杯数/价格一律由你给，不内置任何标准粉水比、闷蒸量、浓度或萃取率区间、粉量、包规格或价表，不查价；"
      + "单位都写在字段名里不偷换（克/百分比/秒），克不替你换成毫升；只算数，不判断粉水比、浓度或豆子适不适合你；食谱缩放是 recipe_calc、聚餐分账是 bill_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "coffee_calc",
    description: "Deterministic coffee quantities — never work out brew-ratio, pour-split, extraction-yield, dilution or bag-days arithmetic in your head （咖啡计算 粉水比 咖啡粉多少克 注水多少克 分段注水 每段注水多少 萃取率 TDS 稀释浓度 加水稀释 豆量天数 豆子够几天 买几包豆 单杯成本 一杯咖啡多少钱）. No brew ratio, first-pour amount, TDS or extraction-yield target, dose, cups per day or price built in: every ratio, pour, concentration, dose and price is the user's (recipe, refractometer reading, bag label, shop), and a missing ratio/first-pour/TDS/dose/price refuses instead of guessing (no standard 1:15, bloom or TDS window assumed). Arithmetic on the user's figures only — whether a ratio, concentration or bean suits the user is not judged. Units are named in the field (coffeeGrams grams, tdsPercent percent points, intervalSeconds seconds, pricePerBag price per bag); grams of water are never turned into millilitres. op=ratio ratioWaterPerCoffee (user-given, required, 1:15 is 15) + coffeeGrams xor waterGrams -> coffee, water and total grams. op=pour totalWaterGrams+pourCount+firstPourGrams (user-given, required) (+intervalSeconds) -> equal later pours, every pour and cumulative grams, first-to-last span. op=yield doseGrams+tdsPercent (user reading, required) + beverageGrams xor targetYieldPercent -> extracted grams, extraction yield percent or beverage grams needed. op=dilute beverageGrams+currentTdsPercent + targetTdsPercent xor addWaterGrams -> water to add, final grams and concentration. op=supply bagGrams+doseGramsPerCup+cupsPerDay (+days, +pricePerBag) -> whole cups per bag (floor), leftover, days per bag, and for a given days grams needed and bags to buy (ceiling) and price. op=cost bagPrice+bagGrams+doseGrams (+otherCostPerCup, +cupsPerDay+days) -> bean cost and total cost per cup, cups per bag, period cups and cost. Missing op inferred only from an unambiguous field set. Recipe scaling recipe_calc, dining bills bill_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC158).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "ratio 粉水比， pour 分段注水， yield 萃取率， dilute 稀释浓度， supply 豆量天数， cost 单杯成本 (inferred from an unambiguous field set only)",
            coffeeGrams: "coffee grounds in grams （咖啡粉克） for op=ratio; xor waterGrams",
            waterGrams: "brew water in grams （注水克） for op=ratio; xor coffeeGrams",
            ratioWaterPerCoffee: "water per coffee like 15 for 1:15 （水是粉几倍， user-given) for op=ratio; required, never built in",
            totalWaterGrams: "total brew water in grams （总水克） for op=pour",
            pourCount: "number of pours, at least 2 （注水段数） for op=pour",
            firstPourGrams: "first pour in grams （首段注水克， user-given) for op=pour; required, never built in",
            intervalSeconds: "seconds between pours （每段间隔秒， user-given) for op=pour",
            doseGrams: "dose in grams （粉量克） for op=yield/cost",
            beverageGrams: "beverage weight in grams （咖啡液克） for op=yield/dilute",
            tdsPercent: "TDS in percent points like 1.4 （tds百分比， user reading) for op=yield; required, never built in",
            targetYieldPercent: "target extraction yield in percent points like 21 （目标萃取率百分比， user-given) for op=yield; xor beverageGrams",
            currentTdsPercent: "current TDS in percent points （当前tds百分比， user reading) for op=dilute",
            targetTdsPercent: "target TDS in percent points （目标tds百分比， user-given) for op=dilute; xor addWaterGrams, never built in",
            addWaterGrams: "water to add in grams （加水克） for op=dilute; xor targetTdsPercent",
            bagGrams: "grams per bag （一包克数， user label) for op=supply/cost",
            doseGramsPerCup: "dose per cup in grams （每杯粉量克， user-given) for op=supply; required, never built in",
            cupsPerDay: "cups per day （每天杯数， user-given) for op=supply/cost",
            days: "days to stock or drink for （天数） for op=supply/cost",
            pricePerBag: "price per bag （每包价格， user-given) for op=supply; needs days",
            bagPrice: "price of one bag （一包价格， user-given) for op=cost",
            otherCostPerCup: "other cost per cup like milk or filter （每杯其他成本， user-given) for op=cost; absent = 0, stated",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, coffeeCalc);
}
