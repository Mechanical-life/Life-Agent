// loop157 capability batch: sewing_calc — deterministic sewing and
// knitting quantities （缝纫编织计算 裁布用量 布料多少米 缩水换算
// 针数行数 起多少针 毛线用量 毛线几团 间距定位 纽扣间距
// 抽褶用量 抽褶布多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 187-tool catalog prices subscriptions, transit,
// parking, taxi rides, mobile plans, shipping, rent, deals, dining
// bills, storage, garden, pet, 3D-print and aquarium quantities,
// but nothing does sewing or knitting quantities: grep
// sewing/knitting/crochet/缝纫/编织/毛线/布料 in every tool
// source hits nothing. "50x40 的裁片 6 片、布幅 150、缝份 1
// 厘米要买多少米布" / "200 厘米缩水 5% 后多长、想要成品
// 190 要裁多长" / "宽 50 厘米、10 厘米 20 针、花样 12 针
// 一重复加 2 针边起多少针" / "50x40、试片 20x20 用了
// 10 米线共要几团" / "100 厘米钉 5 颗扣、两头各留
// 10 厘米间距多少、位置在哪" / "成品腰围 80、抽褶比
// 2.5 要多少布" fall back to the model doing layout floor/
// ceiling, shrink inversion, gauge-repeat rounding and spacing
// arithmetic in its head, where one slip is fabric bought short
// or a cast-on that misses the pattern repeat.
// Rules (stated in results): NO seam allowance, shrinkage rate,
// stitch or row gauge, pattern repeat, edge-stitch count, yarn
// per stitch, button margin, gather ratio or price is built in —
// every allowance, rate, gauge, margin, ratio and price is the
// user's (read off the pattern, the swatch, the label or the
// shop), never a customary default (no standard seam allowance,
// no standard gauge, no standard gather ratio) looked up or
// assumed; a missing allowance, rate, gauge or price refuses
// instead of guessing one. This tool does arithmetic on the
// user's figures only: it does not judge whether a fabric, yarn
// or fit suits a garment, and says so. Units are named in the
// field and never converted silently (pieceLengthCm centimetres,
// stitchesPer10Cm stitches per 10 centimetres, swatchMeters
// metres, pricePerMeter price per metre). Whole pieces across a
// fabric width are a floor and rows, repeats, stitches, rows and
// balls to buy a ceiling, both stated. Unknown /
// credential-shaped / unrelated fields refuse by name (credential
// check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape.
// Arithmetic only — no fabric, yarn or fit advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt157(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef157 { zh: string; fields: string[] }
const OPS157: Record<string, OpDef157> = {
  cut: { zh: "裁布用量", fields: ["pieceLengthCm", "pieceWidthCm", "pieces", "fabricWidthCm", "seamAllowanceCm", "extraPercent", "pricePerMeter", "currency"] },
  shrink: { zh: "缩水换算", fields: ["originalCm", "finishedCm", "shrinkPercent"] },
  gauge: { zh: "针数行数", fields: ["widthCm", "heightCm", "stitchesPer10Cm", "rowsPer10Cm", "repeatStitches", "edgeStitches"] },
  yarn: { zh: "毛线用量", fields: ["widthCm", "heightCm", "stitchesPer10Cm", "rowsPer10Cm", "swatchStitches", "swatchRows", "swatchMeters", "metersPerBall", "gramsPerBall", "extraPercent", "pricePerBall", "currency"] },
  spacing: { zh: "间距定位", fields: ["lengthCm", "count", "marginCm"] },
  gather: { zh: "抽褶用量", fields: ["finishedCm", "gatherRatio", "fabricCm", "pricePerMeter", "currency"] },
};
const OP_ALIAS157: Record<string, string> = {
  cut: "cut", "裁布用量": "cut", "布料多少米": "cut", "买多少布": "cut", "裁布": "cut",
  shrink: "shrink", "缩水换算": "shrink", "缩水后多长": "shrink", "缩水": "shrink",
  gauge: "gauge", "针数行数": "gauge", "起多少针": "gauge", "起针": "gauge", "针数": "gauge",
  yarn: "yarn", "毛线用量": "yarn", "毛线几团": "yarn", "用多少线": "yarn",
  spacing: "spacing", "间距定位": "spacing", "纽扣间距": "spacing", "间距": "spacing",
  gather: "gather", "抽褶用量": "gather", "抽褶布多少": "gather", "抽褶": "gather",
};

const SPEC157: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  pieceLengthCm: ["pieceLengthCm", "裁片长厘米", "片长厘米"],
  pieceWidthCm: ["pieceWidthCm", "裁片宽厘米", "片宽厘米"],
  pieces: ["pieces", "裁片数", "几片"],
  fabricWidthCm: ["fabricWidthCm", "布幅厘米", "布宽厘米"],
  seamAllowanceCm: ["seamAllowanceCm", "缝份厘米", "缝边厘米"],
  extraPercent: ["extraPercent", "多备百分比", "余量百分比"],
  pricePerMeter: ["pricePerMeter", "每米价格", "一米多少钱"],
  originalCm: ["originalCm", "缩水前厘米", "原长厘米"],
  finishedCm: ["finishedCm", "成品厘米", "成品长厘米"],
  shrinkPercent: ["shrinkPercent", "缩水百分比", "缩百分之几"],
  widthCm: ["widthCm", "宽厘米", "目标宽厘米"],
  heightCm: ["heightCm", "高厘米", "目标高厘米"],
  stitchesPer10Cm: ["stitchesPer10Cm", "十厘米针数", "每十厘米针"],
  rowsPer10Cm: ["rowsPer10Cm", "十厘米行数", "每十厘米行"],
  repeatStitches: ["repeatStitches", "花样针数", "一重复针数"],
  edgeStitches: ["edgeStitches", "边针数", "两侧边针"],
  swatchStitches: ["swatchStitches", "试片针数", "小样针数"],
  swatchRows: ["swatchRows", "试片行数", "小样行数"],
  swatchMeters: ["swatchMeters", "试片用线米", "小样用线米"],
  metersPerBall: ["metersPerBall", "一团米数", "每团多少米"],
  gramsPerBall: ["gramsPerBall", "一团克数", "每团多少克"],
  pricePerBall: ["pricePerBall", "每团价格", "一团多少钱"],
  lengthCm: ["lengthCm", "总长厘米", "长厘米"],
  count: ["count", "个数", "几颗"],
  marginCm: ["marginCm", "边距厘米", "两头留厘米"],
  gatherRatio: ["gatherRatio", "抽褶比", "褶比"],
  fabricCm: ["fabricCm", "布长厘米", "用布厘米"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability157Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const sewingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC157, "sewing_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC157, name, "sewing_calc", "json");
    const present = Object.keys(SPEC157).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS157[key] ?? OP_ALIAS157[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS157).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (bare geometry is geometry_calc, renovation quantities are home_calc, recipe quantities are recipe_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("pieceLengthCm", "pieceWidthCm", "pieces", "fabricWidthCm", "seamAllowanceCm") && subset(OPS157.cut!.fields)) op = "cut";
      else if (has("shrinkPercent", "originalCm") && subset(OPS157.shrink!.fields)) op = "shrink";
      else if (has("swatchStitches", "swatchRows", "swatchMeters", "metersPerBall", "gramsPerBall", "pricePerBall") && subset(OPS157.yarn!.fields)) op = "yarn";
      else if (has("repeatStitches", "edgeStitches") && subset(OPS157.gauge!.fields)) op = "gauge";
      else if (has("stitchesPer10Cm", "rowsPer10Cm") && subset(OPS157.gauge!.fields)) op = "gauge";
      else if (has("lengthCm", "count", "marginCm") && subset(OPS157.spacing!.fields)) op = "spacing";
      else if (has("gatherRatio", "fabricCm") && subset(OPS157.gather!.fields)) op = "gather";
      if (!op)
        bad(`sewing_calc needs op （类型，如 裁布用量/缩水换算/针数行数/毛线用量/间距定位/抽褶用量） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS157[op!]!.zh}）`;
    }
    const def = OPS157[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt157(n)}; nothing was done`);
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
      case "cut": {
        strayCurrency(["pricePerMeter"]);
        for (const nm of ["pieceLengthCm", "pieceWidthCm", "pieces", "fabricWidthCm"] as const) {
          if (field(nm) === undefined)
            bad(`op=cut （裁布用量） needs pieceLengthCm + pieceWidthCm + pieces + fabricWidthCm together （裁片长厘米+裁片宽厘米+裁片数+布幅厘米） — a missing size is not guessed; nothing was done`);
        }
        if (field("seamAllowanceCm") === undefined)
          bad(`op=cut （裁布用量） needs seamAllowanceCm （缝份厘米） — the seam allowance is yours (give 0 for none) and is never built in; nothing was done`);
        const pieceLengthCm = posOf("pieceLengthCm", "裁片长厘米", 1e9);
        const pieceWidthCm = posOf("pieceWidthCm", "裁片宽厘米", 1e9);
        const pieces = intOf("pieces", "裁片数", 1, 1000000);
        const fabricWidthCm = posOf("fabricWidthCm", "布幅厘米", 1e9);
        const seamAllowanceCm = ranged("seamAllowanceCm", "缝份厘米", 0, 1e9);
        const cutWidthCm = pieceWidthCm + 2 * seamAllowanceCm;
        const cutLengthCm = pieceLengthCm + 2 * seamAllowanceCm;
        const across = floorEps(fabricWidthCm / cutWidthCm);
        if (across < 1)
          bad(`one cut piece ${fmt157(cutWidthCm)} centimetres wide (piece plus seam allowance both sides) does not fit the ${fmt157(fabricWidthCm)} centimetre fabric width — a wider fabric or a turned layout is yours to choose, not guessed; nothing was done`);
        const rows = ceilEps(pieces / across);
        const slots = rows * across;
        const fabricLengthCm = finite(rows * cutLengthCm, "rows and cut length");
        const extraPercent = optRanged("extraPercent", "多备百分比", 0, 1e6) ?? 0;
        const buyLengthCm = finite(fabricLengthCm * (1 + extraPercent / 100), "fabric length and extra");
        const buyMeters = buyLengthCm / 100;
        const pricePerMeter = optRanged("pricePerMeter", "每米价格", 0, 1e9);
        const extra: Record<string, unknown> = {};
        let priceText = "";
        if (pricePerMeter !== undefined) {
          Object.assign(extra, { pricePerMeter, totalPrice: buyMeters * pricePerMeter,
            ...(cur ? { currency: cur } : {}) });
          priceText = `，共 ${toolMoneyText(buyMeters * pricePerMeter, cur)}`;
        }
        Object.assign(details, { pieceLengthCm, pieceWidthCm, pieces,
          fabricWidthCm, seamAllowanceCm, cutWidthCm, cutLengthCm,
          across, rows, slots, spareSlots: slots - pieces,
          leftoverWidthCm: fabricWidthCm - across * cutWidthCm,
          fabricLengthCm, extraPercent, buyLengthCm, buyMeters,
          utilizationPercent: pieces * cutWidthCm * cutLengthCm
            / (fabricWidthCm * fabricLengthCm) * 100, ...extra });
        lines.push(`裁片 ${fmt157(pieceLengthCm)}×${fmt157(pieceWidthCm)} 厘米 × ${pieces} 片、布幅 ${fmt157(fabricWidthCm)} 厘米、按你给的缝份 ${fmt157(seamAllowanceCm)} 厘米（四边各加）：每片裁 ${fmt157(cutLengthCm)}×${fmt157(cutWidthCm)} 厘米，一幅横排 ${across} 片（向下取整，幅边剩 ${fmt157(fabricWidthCm - across * cutWidthCm)} 厘米），排 ${rows} 行（向上取整${slots > pieces ? `，多出 ${slots - pieces} 个空位` : ""}），布长约 ${fmt157(fabricLengthCm)} 厘米${extraPercent > 0 ? `，加你给的多备 ${fmt157(extraPercent)}% 要买约 ${fmt157(buyLengthCm)} 厘米（${fmt157(buyMeters)} 米）` : `（未给多备百分比，按零算并明说，要买约 ${fmt157(buyMeters)} 米）`}${priceText}`);
        lines.push("（缝份、多备百分比、每米价格都由你给，不内置任何标准缝份或损耗率、不查价；按同向直排直算，布纹方向、对花、斜裁一律不内置）");
        break;
      }
      case "shrink": {
        if (field("shrinkPercent") === undefined)
          bad(`op=shrink （缩水换算） needs shrinkPercent （缩水百分比） — the shrinkage rate is yours (label or your own wash test) and is never built in; nothing was done`);
        const shrinkPercent = ranged("shrinkPercent", "缩水百分比", 0, 100);
        if (shrinkPercent >= 100)
          bad(`shrinkPercent （缩水百分比） must be below 100 — a cloth cannot shrink away entirely here; nothing was done`);
        const hasOriginal = field("originalCm") !== undefined;
        const hasFinished = field("finishedCm") !== undefined;
        if (hasOriginal && hasFinished)
          bad(`give originalCm （缩水前厘米，算缩后） or finishedCm （成品厘米，算要裁多长）, not both — which one governs is not guessed; nothing was done`);
        if (!hasOriginal && !hasFinished)
          bad(`op=shrink （缩水换算） needs originalCm （缩水前厘米） or finishedCm （成品厘米） — the length is not guessed; nothing was done`);
        const keep = 1 - shrinkPercent / 100;
        let originalCm: number;
        let finishedCm: number;
        if (hasOriginal) {
          originalCm = posOf("originalCm", "缩水前厘米", 1e12);
          finishedCm = originalCm * keep;
          Object.assign(details, { form: "original-to-finished" });
        } else {
          finishedCm = posOf("finishedCm", "成品厘米", 1e12);
          originalCm = finite(finishedCm / keep, "finished length and shrink rate");
          Object.assign(details, { form: "finished-to-original" });
        }
        Object.assign(details, { shrinkPercent, originalCm, finishedCm,
          lossCm: originalCm - finishedCm });
        lines.push(`按你给的缩水 ${fmt157(shrinkPercent)}%：缩水前 ${fmt157(originalCm)} 厘米，缩水后约 ${fmt157(finishedCm)} 厘米，缩掉约 ${fmt157(originalCm - finishedCm)} 厘米`);
        lines.push("（缩水率由你给，不内置任何面料缩率；经纬缩率不同就各算一次，只做直线换算，不判断面料该不该预缩）");
        break;
      }
      case "gauge": {
        const widthCm = posOf("widthCm", "宽厘米", 1e9);
        if (field("stitchesPer10Cm") === undefined)
          bad(`op=gauge （针数行数） needs stitchesPer10Cm （十厘米针数） — the gauge is yours (your swatch) and is never built in; nothing was done`);
        const stitchesPer10Cm = posOf("stitchesPer10Cm", "十厘米针数", 1e6);
        const rawStitches = finite(widthCm * stitchesPer10Cm / 10, "width and gauge");
        const repeatStitches = optInt("repeatStitches", "花样针数", 1, 1000000);
        const edgeStitches = optInt("edgeStitches", "边针数", 0, 1000000) ?? 0;
        if (edgeStitches > 0 && repeatStitches === undefined)
          bad(`edgeStitches （边针数） needs repeatStitches （花样针数） — edge stitches are the extra beyond whole repeats here; give the repeat or drop the edge count; nothing was done`);
        let castOnStitches: number;
        let repeats: number | undefined;
        if (repeatStitches !== undefined) {
          if (edgeStitches >= rawStitches && rawStitches > 0 && edgeStitches > 0
            && ceilEps((rawStitches - edgeStitches) / repeatStitches) < 1)
            bad(`edgeStitches （边针数） ${edgeStitches} already meets the raw ${fmt157(rawStitches)} stitches for this width — no whole repeat fits beside them; nothing was done`);
          repeats = Math.max(1, ceilEps((rawStitches - edgeStitches) / repeatStitches));
          castOnStitches = repeats * repeatStitches + edgeStitches;
        } else {
          castOnStitches = ceilEps(rawStitches);
        }
        const actualWidthCm = castOnStitches * 10 / stitchesPer10Cm;
        const extra: Record<string, unknown> = {};
        let rowText = "";
        const hasHeight = field("heightCm") !== undefined;
        const hasRows = field("rowsPer10Cm") !== undefined;
        if (hasHeight && !hasRows)
          bad(`heightCm （高厘米） needs rowsPer10Cm （十厘米行数） — the row gauge is yours (your swatch) and is never built in; nothing was done`);
        if (hasRows && !hasHeight)
          bad(`rowsPer10Cm （十厘米行数） needs heightCm （高厘米） — the target height is not guessed; nothing was done`);
        if (hasHeight && hasRows) {
          const heightCm = posOf("heightCm", "高厘米", 1e9);
          const rowsPer10Cm = posOf("rowsPer10Cm", "十厘米行数", 1e6);
          const rows = ceilEps(heightCm * rowsPer10Cm / 10);
          Object.assign(extra, { heightCm, rowsPer10Cm, rows,
            actualHeightCm: rows * 10 / rowsPer10Cm });
          rowText = `；高 ${fmt157(heightCm)} 厘米、按你给的十厘米 ${fmt157(rowsPer10Cm)} 行，要织 ${rows} 行（向上取整），织出来约 ${fmt157(rows * 10 / rowsPer10Cm)} 厘米高`;
        }
        Object.assign(details, { widthCm, stitchesPer10Cm, rawStitches,
          ...(repeatStitches !== undefined ? { repeatStitches, repeats } : {}),
          edgeStitches, castOnStitches, actualWidthCm, ...extra });
        lines.push(`宽 ${fmt157(widthCm)} 厘米、按你给的十厘米 ${fmt157(stitchesPer10Cm)} 针：裸针数约 ${fmt157(rawStitches)} 针${repeatStitches !== undefined ? `，按花样 ${repeatStitches} 针一重复${edgeStitches > 0 ? `加边针 ${edgeStitches} 针` : ""}，要 ${repeats} 个重复（向上取整），起 ${castOnStitches} 针` : `，起 ${castOnStitches} 针（向上取整）`}，织出来约 ${fmt157(actualWidthCm)} 厘米宽${rowText}`);
        lines.push("（针数密度、行数密度、花样针数、边针都由你给，不内置任何标准密度；向上取整保证不窄于目标宽，松紧手劲一律不内置）");
        break;
      }
      case "yarn": {
        strayCurrency(["pricePerBall"]);
        for (const nm of ["widthCm", "heightCm", "stitchesPer10Cm", "rowsPer10Cm"] as const) {
          if (field(nm) === undefined)
            bad(`op=yarn （毛线用量） needs widthCm + heightCm + stitchesPer10Cm + rowsPer10Cm together （宽厘米+高厘米+十厘米针数+十厘米行数） — a missing size or gauge is not guessed; nothing was done`);
        }
        for (const nm of ["swatchStitches", "swatchRows", "swatchMeters"] as const) {
          if (field(nm) === undefined)
            bad(`op=yarn （毛线用量） needs swatchStitches + swatchRows + swatchMeters together （试片针数+试片行数+试片用线米） — yarn per stitch comes from your swatch and is never built in; nothing was done`);
        }
        const widthCm = posOf("widthCm", "宽厘米", 1e9);
        const heightCm = posOf("heightCm", "高厘米", 1e9);
        const stitchesPer10Cm = posOf("stitchesPer10Cm", "十厘米针数", 1e6);
        const rowsPer10Cm = posOf("rowsPer10Cm", "十厘米行数", 1e6);
        const swatchStitches = intOf("swatchStitches", "试片针数", 1, 1000000);
        const swatchRows = intOf("swatchRows", "试片行数", 1, 1000000);
        const swatchMeters = posOf("swatchMeters", "试片用线米", 1e12);
        const stitches = ceilEps(widthCm * stitchesPer10Cm / 10);
        const rows = ceilEps(heightCm * rowsPer10Cm / 10);
        const totalStitchRows = finite(stitches * rows, "stitches and rows");
        const meters = finite(totalStitchRows / (swatchStitches * swatchRows) * swatchMeters,
          "stitch-rows and swatch");
        const extraPercent = optRanged("extraPercent", "多备百分比", 0, 1e6) ?? 0;
        const buyMeters = finite(meters * (1 + extraPercent / 100), "metres and extra");
        const metersPerBall = optPos("metersPerBall", "一团米数", 1e12);
        const gramsPerBall = optPos("gramsPerBall", "一团克数", 1e12);
        const pricePerBall = optRanged("pricePerBall", "每团价格", 0, 1e9);
        if (gramsPerBall !== undefined && metersPerBall === undefined)
          bad(`gramsPerBall （一团克数） needs metersPerBall （一团米数） — how many metres a ball holds is read off your label and is never built in; nothing was done`);
        if (pricePerBall !== undefined && metersPerBall === undefined)
          bad(`pricePerBall （每团价格） needs metersPerBall （一团米数） — how many metres a ball holds is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let ballText = "（未给一团米数，团数未算并明说）";
        if (metersPerBall !== undefined) {
          const balls = ceilEps(buyMeters / metersPerBall);
          Object.assign(extra, { metersPerBall, balls,
            leftoverMeters: balls * metersPerBall - buyMeters,
            ...(gramsPerBall !== undefined
              ? { gramsPerBall, totalGrams: balls * gramsPerBall } : {}),
            ...(pricePerBall !== undefined
              ? { pricePerBall, totalPrice: balls * pricePerBall,
                  ...(cur ? { currency: cur } : {}) } : {}) });
          ballText = `；按一团 ${fmt157(metersPerBall)} 米，要买 ${balls} 团（向上取整，多出约 ${fmt157(balls * metersPerBall - buyMeters)} 米）${gramsPerBall !== undefined ? `，共约 ${fmt157(balls * gramsPerBall)} 克` : ""}${pricePerBall !== undefined ? `，共 ${toolMoneyText(balls * pricePerBall, cur)}` : ""}`;
        }
        Object.assign(details, { widthCm, heightCm, stitchesPer10Cm,
          rowsPer10Cm, stitches, rows, totalStitchRows,
          swatchStitches, swatchRows, swatchMeters,
          meters, extraPercent, buyMeters, ...extra });
        lines.push(`${fmt157(widthCm)}×${fmt157(heightCm)} 厘米、按你给的十厘米 ${fmt157(stitchesPer10Cm)} 针 ${fmt157(rowsPer10Cm)} 行：${stitches} 针 × ${rows} 行（都向上取整）；按你试片 ${swatchStitches} 针 × ${swatchRows} 行用了 ${fmt157(swatchMeters)} 米线等比放大，共约 ${fmt157(meters)} 米${extraPercent > 0 ? `，加你给的多备 ${fmt157(extraPercent)}% 要备约 ${fmt157(buyMeters)} 米` : "（未给多备百分比，按零算并明说）"}${ballText}`);
        lines.push("（密度、试片用线、一团米数克数、价格都由你给，不内置任何每针用线量或团规格、不查价；按试片等比直算，起收针、接线头、留线尾一律不内置）");
        break;
      }
      case "spacing": {
        const lengthCm = posOf("lengthCm", "总长厘米", 1e12);
        const count = intOf("count", "个数", 2, 100000);
        if (field("marginCm") === undefined)
          bad(`op=spacing （间距定位） needs marginCm （边距厘米） — the end margin is yours (give 0 for flush ends) and is never built in; nothing was done`);
        const marginCm = ranged("marginCm", "边距厘米", 0, 1e12);
        if (2 * marginCm >= lengthCm)
          bad(`marginCm （边距厘米） twice must be below lengthCm （总长厘米） ${fmt157(lengthCm)} centimetres — the two end margins cannot meet in the middle here; nothing was done`);
        const spanCm = lengthCm - 2 * marginCm;
        const spacingCm = spanCm / (count - 1);
        const positionsCm = Array.from({ length: count },
          (_, i) => marginCm + i * spacingCm);
        Object.assign(details, { lengthCm, count, marginCm, spanCm,
          spacingCm, positionsCm });
        lines.push(`总长 ${fmt157(lengthCm)} 厘米、${count} 个、按你给的两头各留 ${fmt157(marginCm)} 厘米：首尾跨 ${fmt157(spanCm)} 厘米，相邻中心距约 ${fmt157(spacingCm)} 厘米，位置依次在 ${positionsCm.map((p) => fmt157(p)).join("、")} 厘米处`);
        lines.push("（边距、个数都由你给，不内置任何标准边距；位置从一头量起、按中心点直算，扣眼长度一律不内置）");
        break;
      }
      case "gather": {
        strayCurrency(["pricePerMeter"]);
        const finishedCm = posOf("finishedCm", "成品厘米", 1e12);
        const hasRatio = field("gatherRatio") !== undefined;
        const hasFabric = field("fabricCm") !== undefined;
        if (hasRatio && hasFabric)
          bad(`give gatherRatio （抽褶比，算要多少布） or fabricCm （布长厘米，算抽褶比）, not both — which one governs is not guessed; nothing was done`);
        if (!hasRatio && !hasFabric)
          bad(`op=gather （抽褶用量） needs gatherRatio （抽褶比） or fabricCm （布长厘米） — the gather ratio is yours and is never built in; nothing was done`);
        let gatherRatio: number;
        let fabricCm: number;
        if (hasRatio) {
          gatherRatio = posOf("gatherRatio", "抽褶比", 1e6);
          if (gatherRatio < 1)
            bad(`gatherRatio （抽褶比） must be at least 1 — gathered fabric cannot be shorter than the finished length here; nothing was done`);
          fabricCm = finite(finishedCm * gatherRatio, "finished length and ratio");
          Object.assign(details, { form: "ratio-to-fabric" });
        } else {
          fabricCm = posOf("fabricCm", "布长厘米", 1e12);
          if (fabricCm < finishedCm)
            bad(`fabricCm （布长厘米） must be at least finishedCm （成品厘米） ${fmt157(finishedCm)} centimetres — gathered fabric cannot be shorter than the finished length here; nothing was done`);
          gatherRatio = fabricCm / finishedCm;
          Object.assign(details, { form: "fabric-to-ratio" });
        }
        const fabricMeters = fabricCm / 100;
        const pricePerMeter = optRanged("pricePerMeter", "每米价格", 0, 1e9);
        const extra: Record<string, unknown> = {};
        let priceText = "";
        if (pricePerMeter !== undefined) {
          Object.assign(extra, { pricePerMeter,
            totalPrice: fabricMeters * pricePerMeter,
            ...(cur ? { currency: cur } : {}) });
          priceText = `，共 ${toolMoneyText(fabricMeters * pricePerMeter, cur)}`;
        }
        Object.assign(details, { finishedCm, gatherRatio, fabricCm,
          fabricMeters, extraCm: fabricCm - finishedCm, ...extra });
        lines.push(`成品 ${fmt157(finishedCm)} 厘米、抽褶比 ${fmt157(gatherRatio)}：要用布约 ${fmt157(fabricCm)} 厘米（${fmt157(fabricMeters)} 米），比成品多出约 ${fmt157(fabricCm - finishedCm)} 厘米${priceText}`);
        lines.push("（抽褶比、每米价格都由你给，不内置任何标准抽褶比、不查价；缝份、卷边一律不内置，要加就先加进成品或布长再算）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（缝份/缩水率/针行密度/花样针数/试片用线/边距/抽褶比/价格一律由你给，不内置任何标准缝份、面料缩率、编织密度、每针用线量、纽扣边距、抽褶比或价表，不查价；"
      + "单位都写在字段名里不偷换（厘米/米/十厘米针数/十厘米行数）；只算数，不判断布料、毛线或版型适不适合你；裸几何是 geometry_calc、装修用量是 home_calc、烘焙用量是 recipe_calc、园艺用量是 garden_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "sewing_calc",
    description: "Deterministic sewing and knitting quantities — never work out layout floor/ceiling, shrink inversion, gauge-repeat rounding or spacing arithmetic in your head (缝纫编织计算 裁布用量 布料多少米 买多少布 缩水换算 缩水后多长 针数行数 起多少针 起针 毛线用量 毛线几团 用多少线 间距定位 纽扣间距 抽褶用量 抽褶布多少）. No seam allowance, shrinkage rate, stitch or row gauge, pattern repeat, edge-stitch count, yarn per stitch, button margin, gather ratio or price built in: every allowance, rate, gauge, margin, ratio and price is the user's (pattern, swatch, label, shop), and a missing allowance/rate/gauge/price refuses instead of guessing (no standard seam allowance, gauge or gather ratio assumed). Arithmetic on the user's figures only — whether a fabric, yarn or fit suits a garment is not judged. Units are named in the field (pieceLengthCm centimetres, stitchesPer10Cm stitches per 10 centimetres, swatchMeters metres, pricePerMeter price per metre). op=cut pieceLengthCm+pieceWidthCm+pieces+fabricWidthCm+seamAllowanceCm (user-given, required, 0 allowed) (+extraPercent, +pricePerMeter) -> cut size, pieces across (floor), rows (ceiling), fabric length and metres to buy and price. op=shrink shrinkPercent (user-given, required) + originalCm xor finishedCm -> length before/after shrinking and loss. op=gauge widthCm+stitchesPer10Cm (user swatch, required) (+repeatStitches/+edgeStitches, +heightCm+rowsPer10Cm) -> cast-on stitches (ceiling, whole repeats), actual width, rows and actual height. op=yarn widthCm+heightCm+stitchesPer10Cm+rowsPer10Cm+swatchStitches+swatchRows+swatchMeters (user swatch, required) (+metersPerBall/+gramsPerBall/+extraPercent/+pricePerBall) -> stitches, rows, metres by swatch scaling, balls (ceiling), grams and price. op=spacing lengthCm+count+marginCm (user-given, required, 0 allowed) -> centre spacing and every position from one end. op=gather finishedCm+gatherRatio xor fabricCm (+pricePerMeter) -> fabric centimetres/metres needed or the ratio, extra over finished, price. Missing op inferred only from an unambiguous field set. Bare geometry geometry_calc, renovation home_calc, baking recipe_calc, garden garden_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC157).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "cut 裁布用量， shrink 缩水换算， gauge 针数行数， yarn 毛线用量， spacing 间距定位， gather 抽褶用量 (inferred from an unambiguous field set only)",
            pieceLengthCm: "finished piece length in centimetres （裁片长厘米） for op=cut",
            pieceWidthCm: "finished piece width in centimetres （裁片宽厘米） for op=cut",
            pieces: "number of pieces （裁片数） for op=cut",
            fabricWidthCm: "fabric width in centimetres （布幅厘米） for op=cut",
            seamAllowanceCm: "seam allowance per side in centimetres （缝份厘米， user-given) for op=cut; required, 0 allowed, never built in",
            extraPercent: "extra percent to buy like 10 （多备百分比， user-given) for op=cut/yarn; absent = 0, stated",
            pricePerMeter: "price per metre of fabric （每米价格， user-given) for op=cut/gather",
            originalCm: "length before shrinking in centimetres （缩水前厘米） for op=shrink; xor finishedCm",
            finishedCm: "finished length in centimetres （成品厘米） for op=shrink/gather",
            shrinkPercent: "shrinkage percent like 5 （缩水百分比， user-given) for op=shrink; required, never built in",
            widthCm: "target width in centimetres （宽厘米） for op=gauge/yarn",
            heightCm: "target height in centimetres （高厘米） for op=gauge/yarn",
            stitchesPer10Cm: "stitch gauge, stitches per 10 centimetres （十厘米针数， user swatch) for op=gauge/yarn; required, never built in",
            rowsPer10Cm: "row gauge, rows per 10 centimetres （十厘米行数， user swatch) for op=gauge/yarn",
            repeatStitches: "pattern repeat in stitches （花样针数， user-given) for op=gauge",
            edgeStitches: "edge stitches beyond whole repeats （边针数， user-given) for op=gauge; needs repeatStitches",
            swatchStitches: "swatch stitch count （试片针数） for op=yarn; required",
            swatchRows: "swatch row count （试片行数） for op=yarn; required",
            swatchMeters: "metres of yarn the swatch used （试片用线米， user-given) for op=yarn; required, never built in",
            metersPerBall: "metres per ball （一团米数， user label) for op=yarn balls",
            gramsPerBall: "grams per ball （一团克数） for op=yarn; needs metersPerBall",
            pricePerBall: "price per ball （每团价格， user-given) for op=yarn; needs metersPerBall",
            lengthCm: "total length in centimetres （总长厘米） for op=spacing",
            count: "number of buttons or marks, at least 2 （个数） for op=spacing",
            marginCm: "end margin each side in centimetres （边距厘米， user-given) for op=spacing; required, 0 allowed, never built in",
            gatherRatio: "gather ratio, fabric over finished like 2.5 （抽褶比， user-given) for op=gather; xor fabricCm",
            fabricCm: "fabric length in centimetres （布长厘米） for op=gather; xor gatherRatio",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, sewingCalc);
}
