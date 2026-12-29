// loop138 capability batch: recipe_calc — deterministic recipe
// scaling and baker's percentages （食谱缩放 烘焙百分比 含水量
// 面团分割 模具换算） — zero new dependencies, no credentials/cost/
// network, read-only (returns text, writes no file).
// Gap evidence: the 168-tool catalog's convert_units converts units
// and finance_calc does money, but nothing scales a whole ingredient
// list or turns it into baker's percentages: "这方子做1.5倍每样多少"
// / "面粉500水325盐10酵母5各占百分之几" / "65%含水量800克面团
// 粉水各多少" fall back to the model multiplying every row in its
// head, where a row slips. Rules (stated in results): weights are
// grams only — volume/count ingredients （杯/个） are never converted
// because no density or per-piece weight is built in; the user
// weighs or gives grams. Percentages are percentage points (65
// means 65%, also written "65%"), the baker's convention, stated.
// Baker's percent base is flour = 100%: baseIngredient names it, or
// exactly one flour-named ingredient is used and stated; several
// flour-like rows refuse instead of guessing. Pan scaling is area
// ratio only, batter depth assumed unchanged, stated. Hydration
// from total dough counts flour+water only, stated (salt/yeast
// ignored there). Unknown/credential-shaped/unrelated fields refuse
// by name (credential check via the D85 toolSpecGuard core, which
// reads the credential-field leaf), credential values and
// secret-shaped ingredient names never echoed, parameter errors
// never echo the raw string. Quantities only — no food-safety,
// nutrition or doneness conclusion.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolPlainNum, toolPosField, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt138(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");
/** Practical scale rounding: >=10g to 1g, below to 0.1g. */
export function round138(g: number): number {
  return g >= 10 ? Math.round(g) : Math.round(g * 10) / 10;
}

interface OpDef138 { zh: string; fields: string[] }
const OPS138: Record<string, OpDef138> = {
  scale: { zh: "食谱缩放", fields: ["ingredients", "factor", "targetTotalGrams", "targetIngredient", "targetGrams", "fromServings", "toServings"] },
  bakers_percent: { zh: "烘焙百分比", fields: ["ingredients", "baseIngredient"] },
  from_percent: { zh: "百分比还原克数", fields: ["flourGrams", "percents"] },
  hydration: { zh: "面团含水量", fields: ["flourGrams", "waterGrams", "hydrationPercent", "totalGrams"] },
  dough_split: { zh: "面团分割", fields: ["totalGrams", "pieces", "pieceGrams"] },
  pan_scale: { zh: "模具换算", fields: ["ingredients", "fromDiameterCm", "toDiameterCm", "fromLengthCm", "fromWidthCm", "toLengthCm", "toWidthCm"] },
};
const OP_ALIAS138: Record<string, string> = {
  scale: "scale", scaling: "scale", "缩放": "scale", "食谱缩放": "scale", "配方缩放": "scale", "倍量": "scale",
  bakers_percent: "bakers_percent", baker_percent: "bakers_percent", "烘焙百分比": "bakers_percent", "百分比": "bakers_percent",
  from_percent: "from_percent", "百分比还原": "from_percent", "百分比还原克数": "from_percent", "按百分比算克数": "from_percent",
  hydration: "hydration", "含水量": "hydration", "面团含水量": "hydration", "加水量": "hydration",
  dough_split: "dough_split", split: "dough_split", "面团分割": "dough_split", "分割": "dough_split", "分剂子": "dough_split",
  pan_scale: "pan_scale", pan: "pan_scale", "模具换算": "pan_scale", "换模具": "pan_scale", "模具": "pan_scale",
};

const SPEC138: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  ingredients: ["ingredients", "材料", "配料", "原料"],
  percents: ["percents", "百分比列表", "配比百分比"],
  factor: ["factor", "倍数"],
  targetTotalGrams: ["targetTotalGrams", "目标总克数", "总克数目标"],
  targetIngredient: ["targetIngredient", "目标材料", "基准材料"],
  targetGrams: ["targetGrams", "目标克数"],
  fromServings: ["fromServings", "原份数"],
  toServings: ["toServings", "目标份数"],
  baseIngredient: ["baseIngredient", "面粉材料", "基准面粉"],
  flourGrams: ["flourGrams", "面粉克数", "粉克数"],
  waterGrams: ["waterGrams", "水克数", "加水克数"],
  hydrationPercent: ["hydrationPercent", "含水量百分比", "目标含水量"],
  totalGrams: ["totalGrams", "总克数", "面团总克数"],
  pieces: ["pieces", "个数", "剂子数", "份数"],
  pieceGrams: ["pieceGrams", "每个克数", "单剂克数"],
  fromDiameterCm: ["fromDiameterCm", "原模具直径厘米"],
  toDiameterCm: ["toDiameterCm", "新模具直径厘米"],
  fromLengthCm: ["fromLengthCm", "原模具长厘米"],
  fromWidthCm: ["fromWidthCm", "原模具宽厘米"],
  toLengthCm: ["toLengthCm", "新模具长厘米"],
  toWidthCm: ["toWidthCm", "新模具宽厘米"],
};

interface Row138 { name: string; grams: number }

export function registerCapability138Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const recipeCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC138, "recipe_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC138, name, "recipe_calc", "json");
    const present = Object.keys(SPEC138).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS138[key] ?? OP_ALIAS138[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS138).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("fromDiameterCm", "toDiameterCm", "fromLengthCm", "fromWidthCm", "toLengthCm", "toWidthCm") && subset(OPS138.pan_scale!.fields)) op = "pan_scale";
      else if (has("percents") && subset(OPS138.from_percent!.fields)) op = "from_percent";
      else if (has("pieces", "pieceGrams") && subset(OPS138.dough_split!.fields)) op = "dough_split";
      else if (has("waterGrams", "hydrationPercent") && subset(OPS138.hydration!.fields)) op = "hydration";
      else if (has("factor", "targetTotalGrams", "targetIngredient", "targetGrams", "fromServings", "toServings") && subset(OPS138.scale!.fields)) op = "scale";
      else if (has("ingredients") && subset(OPS138.bakers_percent!.fields)) op = "bakers_percent";
      if (!op)
        bad(`recipe_calc needs op （类型，如 食谱缩放/烘焙百分比/含水量/面团分割/模具换算） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS138[op!]!.zh}）`;
    }
    const def = OPS138[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string */
    const numOf = (v: unknown, name: string): number => toolPlainNum(v, name, ", grams unless the field says Cm");
    const posOf = (name: string, zh: string, max: number): number =>
      toolPosField(field, op, def.zh, ", grams unless the field says Cm", name, zh, max);
    const intOf = (v: unknown, name: string, min: number, max: number): number => {
      const n = numOf(v, name);
      if (!Number.isInteger(n) || n < min || n > max)
        bad(`${name} must be an integer between ${min} and ${max}, got ${fmt138(n)}; nothing was done`);
      return n;
    };
    /* percent in percentage points: 65 or "65%" both mean 65% (stated) */
    const pctOf = (v: unknown, name: string, max: number): number => {
      let n = NaN;
      if (typeof v === "number") n = v;
      else if (typeof v === "string") {
        const s = v.trim();
        if (/^[+-]?(\d+(\.\d*)?|\.\d+)%$/.test(s)) n = Number(s.slice(0, -1));
        else if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(s)) n = Number(s);
      }
      if (!Number.isFinite(n))
        bad(`${name} must be a percent in points like 65 or "65%", got ${showVal(v)}; nothing was done`);
      if (n < 0 || n > max)
        bad(`${name} must be between 0 and ${fmt138(max)} (percent points, 65 means 65%), got ${fmt138(n)}; nothing was done`);
      return n;
    };
    const nameOf = (v: unknown, where: string): string => {
      if (typeof v !== "string" || !v.trim() || v.trim().length > 40 || /[\u0000-\u001f\u007f]/.test(v))
        bad(`${where} ingredient name must be a short text label (1-40 chars), got ${showVal(v)}; nothing was done`);
      const nm = (v as string).trim();
      if (/secret|token|password|sk-|api[_-]?key/i.test(nm))
        bad(`${where} ingredient name looks like a credential — credentials never go in tool arguments or chat; remove it and retry (nothing was done)`);
      return nm;
    };
    /* ingredients: [[name,grams],...] or {name:grams,...} */
    const rowsOf = (fieldName: string, kind: "grams" | "pct"): Row138[] => {
      const v = field(fieldName);
      if (v === undefined)
        bad(`op=${op} (${def.zh}) needs ${fieldName} (${kind === "grams" ? "材料 [[名称,克数],...]" : "百分比列表 [[名称,百分比],...]"}); nothing was done`);
      let pairs: unknown[][];
      if (Array.isArray(v)) {
        if (!v.length || v.length > 100)
          bad(`${fieldName} must be a list of [name,${kind === "grams" ? "grams" : "percent"}] pairs (1-100), got ${showVal(v)}; nothing was done`);
        pairs = (v as unknown[]).map((p, i) => {
          if (!Array.isArray(p) || p.length !== 2)
            bad(`${fieldName}[${i + 1}] must be [name,${kind === "grams" ? "grams" : "percent"}], got ${showVal(p)}; nothing was done`);
          return p as unknown[];
        });
      } else if (typeof v === "object" && v !== null) {
        const entries = Object.entries(v as Record<string, unknown>);
        if (!entries.length || entries.length > 100)
          bad(`${fieldName} object must hold 1-100 name:${kind === "grams" ? "grams" : "percent"} entries, got ${showVal(v)}; nothing was done`);
        pairs = entries.map(([k, val]) => [k, val]);
      } else {
        return bad(`${fieldName} must be [[name,${kind === "grams" ? "grams" : "percent"}],...] or {name:${kind === "grams" ? "grams" : "percent"}}, got ${showVal(v)}; nothing was done`);
      }
      const seen = new Set<string>();
      return pairs.map(([nm, val], i) => {
        const name = nameOf(nm, `${fieldName}[${i + 1}]`);
        const key = name.toLowerCase();
        if (seen.has(key))
          bad(`${fieldName} lists ingredient ${safeEcho(name)} twice — merge the rows first, which one wins is not guessed; nothing was done`);
        seen.add(key);
        const grams = kind === "grams" ? numOf(val, `${fieldName}[${i + 1}] grams`) : pctOf(val, `${fieldName}[${i + 1}] percent`, 1000);
        if (kind === "grams" && (grams <= 0 || grams > 1e6))
          bad(`${fieldName}[${i + 1}] grams must be > 0 and <= 1e6 (weights are grams; volume/count are not converted, no density built in), got ${fmt138(grams)}; nothing was done`);
        return { name, grams };
      });
    };
    const totalOf = (rows: Row138[]): number => {
      const t = rows.reduce((s, r) => s + r.grams, 0);
      if (t > 1e7) bad(`ingredient total ${fmt138(t)} g is above 1e7 g — check the figures; nothing was done`);
      return t;
    };
    const scaledLines = (rows: Row138[], factor: number): string[] =>
      rows.map((r) => {
        const g = r.grams * factor;
        const rd = round138(g);
        return `${r.name} ${fmt138(g)} 克${Math.abs(rd - g) > 1e-9 ? `（秤上约 ${fmt138(rd)} 克）` : ""}`;
      });

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "scale": {
        const rows = rowsOf("ingredients", "grams");
        const total = totalOf(rows);
        const modes = [
          field("factor") !== undefined ? "factor" : "",
          field("targetTotalGrams") !== undefined ? "targetTotalGrams" : "",
          field("targetIngredient") !== undefined || field("targetGrams") !== undefined ? "targetIngredient" : "",
          field("fromServings") !== undefined || field("toServings") !== undefined ? "servings" : "",
        ].filter(Boolean);
        if (modes.length !== 1)
          bad(`op=scale （食谱缩放） needs exactly one of factor （倍数） / targetTotalGrams （目标总克数） / targetIngredient+targetGrams （某材料目标克数） / fromServings+toServings （份数）, got ${modes.join(", ") || "none"}; nothing was done`);
        let factor: number, how: string;
        if (modes[0] === "factor") {
          factor = posOf("factor", "倍数", 1000);
          how = `按 ${fmt138(factor)} 倍`;
        } else if (modes[0] === "targetTotalGrams") {
          const tgt = posOf("targetTotalGrams", "目标总克数", 1e7);
          factor = tgt / total;
          how = `总重 ${fmt138(total)} 克 → ${fmt138(tgt)} 克（${fmt138(factor)} 倍）`;
        } else if (modes[0] === "targetIngredient") {
          if (field("targetIngredient") === undefined || field("targetGrams") === undefined)
            bad(`targetIngredient and targetGrams must come together （目标材料 + 目标克数）; nothing was done`);
          const nm = nameOf(field("targetIngredient"), "targetIngredient");
          const row = rows.find((r) => r.name.toLowerCase() === nm.toLowerCase());
          if (!row)
            bad(`targetIngredient ${safeEcho(nm)} is not in ingredients (${rows.map((r) => r.name).join(", ")}); nothing was done`);
          const tgt = posOf("targetGrams", "目标克数", 1e6);
          factor = tgt / row!.grams;
          how = `${row!.name} ${fmt138(row!.grams)} 克 → ${fmt138(tgt)} 克（${fmt138(factor)} 倍）`;
        } else {
          if (field("fromServings") === undefined || field("toServings") === undefined)
            bad(`fromServings and toServings must come together （原份数 + 目标份数）; nothing was done`);
          const from = intOf(field("fromServings"), "fromServings", 1, 100000);
          const to = intOf(field("toServings"), "toServings", 1, 100000);
          factor = to / from;
          how = `${from} 份 → ${to} 份（${fmt138(factor)} 倍）`;
        }
        if (factor > 1000 || total * factor > 1e7)
          bad(`scaled total ${fmt138(total * factor)} g is above 1e7 g — check the figures; nothing was done`);
        Object.assign(details, { factor, originalTotalGrams: total, scaledTotalGrams: total * factor, ingredients: rows.map((r) => ({ name: r.name, grams: r.grams * factor })) });
        lines.push(`${how}，缩放后总重 ${fmt138(total * factor)} 克：`);
        lines.push(...scaledLines(rows, factor));
        break;
      }
      case "bakers_percent": {
        const rows = rowsOf("ingredients", "grams");
        const total = totalOf(rows);
        let base: Row138, baseNote = "";
        if (field("baseIngredient") !== undefined) {
          const nm = nameOf(field("baseIngredient"), "baseIngredient");
          const row = rows.find((r) => r.name.toLowerCase() === nm.toLowerCase());
          if (!row)
            bad(`baseIngredient ${safeEcho(nm)} is not in ingredients (${rows.map((r) => r.name).join(", ")}); nothing was done`);
          base = row!;
        } else {
          const flours = rows.filter((r) => /面粉|高筋|中筋|低筋|全麦粉|flour/i.test(r.name));
          if (flours.length !== 1)
            bad(`bakers_percent needs baseIngredient （基准面粉） — ${flours.length ? "several flour-like rows" : "no flour-named row"} in ingredients, which one is 100% is not guessed; nothing was done`);
          base = flours[0]!;
          baseNote = `（未指定基准，按唯一面粉行「${base.name}」=100%）`;
        }
        Object.assign(details, { baseIngredient: base.name, baseGrams: base.grams, totalGrams: total, percents: rows.map((r) => ({ name: r.name, percent: (r.grams / base.grams) * 100 })) });
        lines.push(`基准 ${base.name} ${fmt138(base.grams)} 克 = 100%${baseNote}，总重 ${fmt138(total)} 克：`);
        for (const r of rows)
          lines.push(`${r.name} ${fmt138(r.grams)} 克 = ${fmt138((r.grams / base.grams) * 100)}%`);
        break;
      }
      case "from_percent": {
        const flour = posOf("flourGrams", "面粉克数", 1e6);
        const rows = rowsOf("percents", "pct");
        const grams = rows.map((r) => ({ name: r.name, grams: (flour * r.grams) / 100 }));
        const total = flour + grams.reduce((s, r) => s + r.grams, 0);
        if (total > 1e7) bad(`result total ${fmt138(total)} g is above 1e7 g — check the figures; nothing was done`);
        Object.assign(details, { flourGrams: flour, totalGrams: total, ingredients: grams });
        lines.push(`面粉 ${fmt138(flour)} 克 = 100%，按百分比（百分点，65 即 65%）还原，总重 ${fmt138(total)} 克（含面粉）：`);
        lines.push(`面粉 ${fmt138(flour)} 克`);
        lines.push(...scaledLines(grams, 1));
        break;
      }
      case "hydration": {
        const hasFlour = field("flourGrams") !== undefined;
        const hasWater = field("waterGrams") !== undefined;
        const hasPct = field("hydrationPercent") !== undefined;
        const hasTotal = field("totalGrams") !== undefined;
        if (hasFlour && hasWater && !hasPct && !hasTotal) {
          const flour = posOf("flourGrams", "面粉克数", 1e6);
          const water = posOf("waterGrams", "水克数", 1e6);
          const pct = (water / flour) * 100;
          Object.assign(details, { flourGrams: flour, waterGrams: water, hydrationPercent: pct, totalGrams: flour + water });
          lines.push(`面粉 ${fmt138(flour)} 克 + 水 ${fmt138(water)} 克，含水量 ${fmt138(pct)}%（水/面粉），粉水合计 ${fmt138(flour + water)} 克（盐/酵母等未计）`);
        } else if (hasFlour && hasPct && !hasWater && !hasTotal) {
          const flour = posOf("flourGrams", "面粉克数", 1e6);
          const pct = pctOf(field("hydrationPercent"), "hydrationPercent", 300);
          const water = (flour * pct) / 100;
          Object.assign(details, { flourGrams: flour, waterGrams: water, hydrationPercent: pct, totalGrams: flour + water });
          lines.push(`面粉 ${fmt138(flour)} 克按含水量 ${fmt138(pct)}%（百分点）加水 ${fmt138(water)} 克，粉水合计 ${fmt138(flour + water)} 克（盐/酵母等未计）`);
        } else if (hasTotal && hasPct && !hasFlour && !hasWater) {
          const total = posOf("totalGrams", "面团总克数", 1e7);
          const pct = pctOf(field("hydrationPercent"), "hydrationPercent", 300);
          const flour = total / (1 + pct / 100);
          const water = total - flour;
          Object.assign(details, { flourGrams: flour, waterGrams: water, hydrationPercent: pct, totalGrams: total });
          lines.push(`面团总重 ${fmt138(total)} 克、含水量 ${fmt138(pct)}%（百分点）：面粉 ${fmt138(flour)} 克 + 水 ${fmt138(water)} 克（只按粉+水拆，盐/酵母等未计，实际粉量略少）`);
        } else {
          bad(`op=hydration （面团含水量） needs one of flourGrams+waterGrams （算含水量） / flourGrams+hydrationPercent （算加水） / totalGrams+hydrationPercent （拆粉水） — the given combination is not one of them; nothing was done`);
        }
        break;
      }
      case "dough_split": {
        const total = posOf("totalGrams", "面团总克数", 1e7);
        const hasPieces = field("pieces") !== undefined;
        const hasPiece = field("pieceGrams") !== undefined;
        if (hasPieces === hasPiece)
          bad(`op=dough_split （面团分割） needs exactly one of pieces （个数） / pieceGrams （每个克数）; nothing was done`);
        if (hasPieces) {
          const pieces = intOf(field("pieces"), "pieces", 1, 100000);
          const each = total / pieces;
          Object.assign(details, { totalGrams: total, pieces, pieceGrams: each });
          lines.push(`面团 ${fmt138(total)} 克分 ${pieces} 个，每个 ${fmt138(each)} 克${Math.abs(round138(each) - each) > 1e-9 ? `（秤上约 ${fmt138(round138(each))} 克，最后一个补差）` : ""}`);
        } else {
          const piece = posOf("pieceGrams", "每个克数", 1e6);
          if (piece > total)
            bad(`pieceGrams ${fmt138(piece)} g is above the total ${fmt138(total)} g — not even one piece; nothing was done`);
          const pieces = Math.floor(total / piece + 1e-9);
          const rest = total - pieces * piece;
          Object.assign(details, { totalGrams: total, pieces, pieceGrams: piece, remainderGrams: rest });
          lines.push(`面团 ${fmt138(total)} 克按每个 ${fmt138(piece)} 克分 ${pieces} 个，余 ${fmt138(rest)} 克`);
        }
        break;
      }
      case "pan_scale": {
        const round = field("fromDiameterCm") !== undefined || field("toDiameterCm") !== undefined;
        const rect = ["fromLengthCm", "fromWidthCm", "toLengthCm", "toWidthCm"].some((nm) => field(nm) !== undefined);
        if (round === rect)
          bad(`op=pan_scale （模具换算） needs one of fromDiameterCm+toDiameterCm （圆模直径） / fromLengthCm+fromWidthCm+toLengthCm+toWidthCm （方模长宽）; nothing was done`);
        let factor: number, how: string;
        if (round) {
          if (field("fromDiameterCm") === undefined || field("toDiameterCm") === undefined)
            bad(`fromDiameterCm and toDiameterCm must come together （原/新模具直径厘米）; nothing was done`);
          const from = posOf("fromDiameterCm", "原模具直径厘米", 1000);
          const to = posOf("toDiameterCm", "新模具直径厘米", 1000);
          factor = (to / from) ** 2;
          how = `圆模直径 ${fmt138(from)} cm → ${fmt138(to)} cm，面积比 ${fmt138(factor)} 倍`;
        } else {
          const missing = ["fromLengthCm", "fromWidthCm", "toLengthCm", "toWidthCm"].filter((nm) => field(nm) === undefined);
          if (missing.length)
            bad(`pan_scale rectangle form needs fromLengthCm+fromWidthCm+toLengthCm+toWidthCm, missing ${missing.join(", ")}; nothing was done`);
          const fl = posOf("fromLengthCm", "原模具长厘米", 1000), fw = posOf("fromWidthCm", "原模具宽厘米", 1000);
          const tl = posOf("toLengthCm", "新模具长厘米", 1000), tw = posOf("toWidthCm", "新模具宽厘米", 1000);
          factor = (tl * tw) / (fl * fw);
          how = `方模 ${fmt138(fl)}x${fmt138(fw)} cm → ${fmt138(tl)}x${fmt138(tw)} cm，面积比 ${fmt138(factor)} 倍`;
        }
        if (factor > 1000) bad(`pan area ratio ${fmt138(factor)} is above 1000 — check the figures; nothing was done`);
        details.factor = factor;
        lines.push(`${how}（只按底面积比，面糊厚度不变假设；模高/烘烤时间未计）`);
        if (field("ingredients") !== undefined) {
          const rows = rowsOf("ingredients", "grams");
          const total = totalOf(rows);
          if (total * factor > 1e7) bad(`scaled total ${fmt138(total * factor)} g is above 1e7 g — check the figures; nothing was done`);
          Object.assign(details, { originalTotalGrams: total, scaledTotalGrams: total * factor, ingredients: rows.map((r) => ({ name: r.name, grams: r.grams * factor })) });
          lines.push(`材料按 ${fmt138(factor)} 倍，总重 ${fmt138(total)} 克 → ${fmt138(total * factor)} 克：`);
          lines.push(...scaledLines(rows, factor));
        } else {
          lines.push(`未给 ingredients，只报倍数；给材料列表可直接算每样克数`);
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（重量一律克，杯/个等体积计数不换算——无密度/单重内置，请称重或给克数；"
      + "百分比是百分点，65 即 65%；单位换算用 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "recipe_calc",
    description: "Deterministic recipe scaling and baker's percentages — never multiply every ingredient row or work out flour=100% percentages in your head （食谱缩放 烘焙百分比 含水量 面团分割 模具换算）. Weights are grams only: volume/count （杯/个） are never converted (no density or per-piece weight built in), the user gives grams. Percentages are percentage points (65 means 65%, or \"65%\"). op=scale ingredients [[name,grams],...] (or {name:grams}) with exactly one of factor / targetTotalGrams / targetIngredient+targetGrams / fromServings+toServings -> every row scaled with practical scale rounding. op=bakers_percent ingredients (+baseIngredient; or exactly one flour-named row stated, several flour-like rows refuse) -> each row as % of flour=100%. op=from_percent flourGrams + percents [[name,percent],...] -> grams. op=hydration flourGrams+waterGrams -> %, or flourGrams+hydrationPercent -> water, or totalGrams+hydrationPercent -> flour/water split (flour+water only stated). op=dough_split totalGrams + pieces -> each, or + pieceGrams -> count and remainder. op=pan_scale fromDiameterCm+toDiameterCm or rectangle length/width pairs (+ingredients) -> area-ratio factor (batter depth unchanged stated) and scaled rows. Missing op inferred only from an unambiguous field set. Unit conversion is convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC138).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "scale 食谱缩放， bakers_percent 烘焙百分比， from_percent 百分比还原克数， hydration 面团含水量， dough_split 面团分割， pan_scale 模具换算 (inferred from an unambiguous field set only)",
            ingredients: "ingredient rows [[name,grams],...] or {name:grams} （材料，克） — grams only, volume/count not converted",
            percents: "percent rows [[name,percentPoints],...] or {name:percent} （百分比列表，65 means 65%)",
            factor: "scale factor （倍数） — exactly one scale mode",
            targetTotalGrams: "scale to this total weight in grams （目标总克数）",
            targetIngredient: "scale so this ingredient reaches targetGrams （目标材料）",
            targetGrams: "target grams for targetIngredient （目标克数）",
            fromServings: "original servings （原份数）, with toServings",
            toServings: "target servings （目标份数）, with fromServings",
            baseIngredient: "baker's percent base row = 100%, normally the flour （基准面粉）; omitted only when exactly one flour-named row, stated",
            flourGrams: "flour weight in grams （面粉克数）",
            waterGrams: "water weight in grams （水克数）",
            hydrationPercent: "hydration in percent points, 65 means 65% （含水量百分比）",
            totalGrams: "total dough weight in grams （面团总克数）",
            pieces: "number of pieces to split into （个数）",
            pieceGrams: "grams per piece （每个克数） — not with pieces",
            fromDiameterCm: "original round pan diameter in cm （原模具直径厘米）, with toDiameterCm",
            toDiameterCm: "new round pan diameter in cm （新模具直径厘米）",
            fromLengthCm: "original rectangle pan length in cm （原模具长厘米）",
            fromWidthCm: "original rectangle pan width in cm （原模具宽厘米）",
            toLengthCm: "new rectangle pan length in cm （新模具长厘米）",
            toWidthCm: "new rectangle pan width in cm （新模具宽厘米）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, recipeCalc);
}
