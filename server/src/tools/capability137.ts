// loop137 capability batch: home_calc — deterministic renovation
// material quantities （装修用量 油漆 瓷砖 地板 壁纸 混凝土 砖墙
// 石膏板 踢脚线） — zero new dependencies, no credentials/cost/
// network, read-only (returns text, writes no file).
// Gap evidence: the 167-tool catalog's geometry_calc does shapes and
// convert_units does units, but nothing turns a room into buyable
// quantities: "20平墙刷两遍要几升漆" / "卫生间贴 30x60 砖要几箱" /
// "壁纸几卷" / "地坪混凝土几方几袋" fall back to the model doing
// area x coats / coverage, grout pitch, pattern-repeat strip cuts
// and ceil-to-box in its head, where the ceil and the waste slip.
// Rules (stated in results): product figures (paint coverage,
// tile/plank/roll/sheet/brick size, per-box/per-bag yield) are
// always user-given label values — nothing is built in, because
// coverage varies by product and substrate. Lengths are metres
// unless the field name says Cm/Mm. waste is 0-1 or a percent
// string ("10%"); a bare number above 1 refuses as ambiguous.
// Defaults are stated, never silent: coats 2, waste 10% for
// tile/flooring/brick/drywall/concrete and 0 for paint/baseboard
// (leftover paint/baseboard is reusable/returnable, stated),
// grout/mortar joint only counted when given (tile) / 10mm
// stated (brick), wallpaper pattern repeat 0 stated, ceiling
// excluded unless includeCeiling=true. Area and dimensions given
// together refuse (which one wins is not guessed); openings are
// deducted only when given, and openings >= gross area refuse.
// Unknown/credential-shaped/unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string. Quantities only —
// no structural/load conclusion, no price.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolPlainNum, toolPosField, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt137(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");
// Ceil with float guard: 3.3/0.015 is 220.00000000000003 in doubles
// and must buy 220 bags, not 221.
export function ceil137(x: number): number { return Math.ceil(x - 1e-9); }

interface OpDef137 { zh: string; fields: string[] }
const OPS137: Record<string, OpDef137> = {
  paint: { zh: "油漆用量", fields: ["area", "length", "width", "height", "openingsArea", "openings", "includeCeiling", "coats", "coveragePerLiter", "canSizeLiters", "waste"] },
  tile: { zh: "瓷砖用量", fields: ["area", "length", "width", "openingsArea", "openings", "tileLengthCm", "tileWidthCm", "tileAreaM2", "groutMm", "tilesPerBox", "waste"] },
  flooring: { zh: "地板用量", fields: ["area", "length", "width", "openingsArea", "openings", "plankLengthM", "plankWidthM", "areaPerBox", "waste"] },
  wallpaper: { zh: "壁纸用量", fields: ["perimeter", "length", "width", "height", "rollWidthM", "rollLengthM", "patternRepeatM", "waste"] },
  concrete: { zh: "混凝土用量", fields: ["length", "width", "thicknessM", "volumeM3", "bagYieldM3", "waste"] },
  brick: { zh: "砖墙用量", fields: ["area", "length", "height", "openingsArea", "openings", "brickLengthCm", "brickHeightCm", "mortarMm", "bricksPerPallet", "waste"] },
  drywall: { zh: "石膏板用量", fields: ["area", "length", "height", "openingsArea", "openings", "sheetLengthM", "sheetWidthM", "waste"] },
  baseboard: { zh: "踢脚线用量", fields: ["perimeter", "length", "width", "doorWidths", "doorWidthTotalM", "pieceLengthM", "waste"] },
};
const OP_ALIAS137: Record<string, string> = {
  paint: "paint", paint_quantity: "paint", "油漆": "paint", "油漆用量": "paint", "乳胶漆": "paint", "刷漆": "paint",
  tile: "tile", tiles: "tile", "瓷砖": "tile", "瓷砖用量": "tile", "地砖": "tile", "墙砖": "tile",
  flooring: "flooring", floor: "flooring", "地板": "flooring", "地板用量": "flooring", "木地板": "flooring",
  wallpaper: "wallpaper", "壁纸": "wallpaper", "壁纸用量": "wallpaper", "墙纸": "wallpaper",
  concrete: "concrete", "混凝土": "concrete", "混凝土用量": "concrete", "地坪": "concrete",
  brick: "brick", bricks: "brick", "砖": "brick", "砖墙": "brick", "砖墙用量": "brick", "砌砖": "brick",
  drywall: "drywall", plasterboard: "drywall", "石膏板": "drywall", "石膏板用量": "drywall",
  baseboard: "baseboard", skirting: "baseboard", "踢脚线": "baseboard", "踢脚线用量": "baseboard",
};

const SPEC137: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  area: ["area", "areaM2", "面积", "面积平米"],
  length: ["length", "lengthM", "长", "长度"],
  width: ["width", "widthM", "宽", "宽度"],
  height: ["height", "heightM", "高", "高度", "层高"],
  perimeter: ["perimeter", "perimeterM", "周长"],
  openingsArea: ["openingsArea", "门窗面积", "洞口面积"],
  openings: ["openings", "门窗", "洞口"],
  includeCeiling: ["includeCeiling", "含天花板", "含顶面"],
  coats: ["coats", "遍数", "涂刷遍数"],
  coveragePerLiter: ["coveragePerLiter", "每升覆盖面积", "涂布率"],
  canSizeLiters: ["canSizeLiters", "每桶升数", "桶规格升"],
  tileLengthCm: ["tileLengthCm", "瓷砖长厘米"],
  tileWidthCm: ["tileWidthCm", "瓷砖宽厘米"],
  tileAreaM2: ["tileAreaM2", "单砖面积"],
  groutMm: ["groutMm", "砖缝毫米", "缝宽毫米"],
  tilesPerBox: ["tilesPerBox", "每箱片数"],
  plankLengthM: ["plankLengthM", "地板长米"],
  plankWidthM: ["plankWidthM", "地板宽米"],
  areaPerBox: ["areaPerBox", "每箱面积"],
  rollWidthM: ["rollWidthM", "卷宽米", "壁纸宽米"],
  rollLengthM: ["rollLengthM", "卷长米", "壁纸长米"],
  patternRepeatM: ["patternRepeatM", "对花距离米", "花距米"],
  thicknessM: ["thicknessM", "厚度米", "浇筑厚度米"],
  volumeM3: ["volumeM3", "体积立方米", "方量"],
  bagYieldM3: ["bagYieldM3", "每袋体积", "每袋方量"],
  brickLengthCm: ["brickLengthCm", "砖长厘米"],
  brickHeightCm: ["brickHeightCm", "砖高厘米"],
  mortarMm: ["mortarMm", "灰缝毫米"],
  bricksPerPallet: ["bricksPerPallet", "每托块数"],
  sheetLengthM: ["sheetLengthM", "石膏板长米"],
  sheetWidthM: ["sheetWidthM", "石膏板宽米"],
  doorWidths: ["doorWidths", "门洞宽列表"],
  doorWidthTotalM: ["doorWidthTotalM", "门洞总宽米"],
  pieceLengthM: ["pieceLengthM", "每根长度米", "单根长米"],
  waste: ["waste", "wasteRate", "损耗", "损耗率"],
};

export function registerCapability137Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const homeCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC137, "home_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC137, name, "home_calc", "json");
    const present = Object.keys(SPEC137).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from a product-specific field */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS137[key] ?? OP_ALIAS137[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS137).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (shape areas are geometry_calc, unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("coveragePerLiter", "coats", "canSizeLiters") && subset(OPS137.paint!.fields)) op = "paint";
      else if (has("tileLengthCm", "tileWidthCm", "tileAreaM2", "tilesPerBox", "groutMm") && subset(OPS137.tile!.fields)) op = "tile";
      else if (has("rollWidthM", "rollLengthM", "patternRepeatM") && subset(OPS137.wallpaper!.fields)) op = "wallpaper";
      else if (has("thicknessM", "volumeM3", "bagYieldM3") && subset(OPS137.concrete!.fields)) op = "concrete";
      else if (has("brickLengthCm", "brickHeightCm", "bricksPerPallet", "mortarMm") && subset(OPS137.brick!.fields)) op = "brick";
      else if (has("sheetLengthM", "sheetWidthM") && subset(OPS137.drywall!.fields)) op = "drywall";
      else if (has("pieceLengthM", "doorWidths", "doorWidthTotalM") && subset(OPS137.baseboard!.fields)) op = "baseboard";
      else if (has("plankLengthM", "plankWidthM", "areaPerBox") && subset(OPS137.flooring!.fields)) op = "flooring";
      if (!op)
        bad(`home_calc needs op （类型，如 油漆/瓷砖/地板/壁纸/混凝土/砖墙/石膏板/踢脚线） — the given fields (${dims.join(", ") || "none"}) do not name one material unambiguously (length+width alone could be 瓷砖 tile, 地板 flooring or 混凝土 concrete); nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS137[op!]!.zh}）`;
    }
    const def = OPS137[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string */
    const numOf = (v: unknown, name: string): number => toolPlainNum(v, name, ", metres unless the field says Cm/Mm");
    const posOf = (name: string, zh: string, max: number): number =>
      toolPosField(field, op, def.zh, ", metres unless the field says Cm/Mm", name, zh, max);
    const optPos = (name: string, zh: string, max: number): number | undefined =>
      field(name) === undefined ? undefined : posOf(name, zh, max);
    const intOf = (v: unknown, name: string, min: number, max: number): number => {
      const n = numOf(v, name);
      if (!Number.isInteger(n) || n < min || n > max)
        bad(`${name} must be an integer between ${min} and ${max}, got ${fmt137(n)}; nothing was done`);
      return n;
    };
    const wasteOf = (dflt: number): { waste: number; note: string } => {
      const v = field("waste");
      if (v === undefined)
        return { waste: dflt, note: `（损耗率未给，按 ${fmt137(dflt * 100)}% 计算）` };
      let n = NaN;
      if (typeof v === "number") n = v;
      else if (typeof v === "string") {
        const s = v.trim();
        if (/^[+-]?(\d+(\.\d*)?|\.\d+)%$/.test(s)) n = Number(s.slice(0, -1)) / 100;
        else if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(s)) n = Number(s);
      }
      if (!Number.isFinite(n))
        bad(`waste must be 0-1 or a percent string like "10%", got ${showVal(v)}; nothing was done`);
      if (n > 1)
        bad(`waste = ${fmt137(n)} is above 1 — a bare number above 1 is ambiguous (10 could be 10% or 1000%); write 0.1 or "10%"; nothing was done`);
      if (n < 0)
        bad(`waste must be >= 0, got ${fmt137(n)}; nothing was done`);
      return { waste: n, note: "" };
    };
    const boolOf = (name: string, zh: string): boolean | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      if (typeof v === "boolean") return v;
      if (v === "true" || v === "是") return true;
      if (v === "false" || v === "否") return false;
      return bad(`${name} (${zh}) must be true/false, got ${showVal(v)}; nothing was done`);
    };
    /* openings: total area, or [[widthM,heightM],...] */
    const openingsOf = (): number => {
      const av = field("openingsArea"), ov = field("openings");
      if (av !== undefined && ov !== undefined)
        bad(`openingsArea and openings both given — send one (total 门窗面积 or the [[宽,高],...] list), not both; nothing was done`);
      if (av !== undefined) {
        const n = numOf(av, "openingsArea");
        if (n < 0 || n > 1e6) bad(`openingsArea must be between 0 and 1e6, got ${fmt137(n)}; nothing was done`);
        return n;
      }
      if (ov === undefined) return 0;
      if (!Array.isArray(ov) || !ov.length || ov.length > 200)
        bad(`openings must be a list of [widthM,heightM] pairs (1-200), got ${showVal(ov)}; nothing was done`);
      let sum = 0;
      (ov as unknown[]).forEach((pair, i) => {
        if (!Array.isArray(pair) || pair.length !== 2)
          bad(`openings[${i + 1}] must be [widthM,heightM], got ${showVal(pair)}; nothing was done`);
        const pr = pair as unknown[];
        const w = numOf(pr[0], `openings[${i + 1}][1]`), h = numOf(pr[1], `openings[${i + 1}][2]`);
        if (w <= 0 || w > 100 || h <= 0 || h > 100)
          bad(`openings[${i + 1}] sides must be > 0 and <= 100 m, got ${fmt137(w)} x ${fmt137(h)}; nothing was done`);
        sum += w * h;
      });
      return sum;
    };
    /* net area from area XOR length x (width|height), minus openings */
    const netAreaOf = (second: "width" | "height", secondZh: string): { gross: number; net: number; len?: number | undefined; sec?: number | undefined } => {
      const hasArea = field("area") !== undefined;
      const hasLen = field("length") !== undefined, hasSec = field(second) !== undefined;
      if (hasArea && (hasLen || hasSec))
        bad(`area and length/${second} both given — send one (面积 or 长x${secondZh}), which one wins is not guessed; nothing was done`);
      let gross: number, len: number | undefined, sec: number | undefined;
      if (hasArea) {
        gross = posOf("area", "面积 m²", 1e6);
      } else if (hasLen && hasSec) {
        len = posOf("length", "长 m", 1000);
        sec = posOf(second, secondZh + " m", 1000);
        gross = len * sec;
      } else {
        return bad(`op=${op} (${def.zh}) needs area （面积 m²) or length + ${second} （长 x ${secondZh}，米）; nothing was done`);
      }
      const open = openingsOf();
      if (open >= gross)
        bad(`openings area ${fmt137(open)} m² is not below the gross area ${fmt137(gross)} m² — nothing would be left to cover; check the figures; nothing was done`);
      return { gross, net: gross - open, len, sec };
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "paint": {
        const coverage = posOf("coveragePerLiter", "每升覆盖面积 m²/L（按产品标签）", 1000);
        const coatsV = field("coats");
        const coats = coatsV === undefined ? 2 : intOf(coatsV, "coats", 1, 10);
        const { waste, note } = wasteOf(0);
        let gross: number, net: number, how: string;
        const hasArea = field("area") !== undefined;
        const hasRoom = field("length") !== undefined && field("width") !== undefined && field("height") !== undefined;
        const hasWall = field("length") !== undefined && field("height") !== undefined && field("width") === undefined;
        if (hasArea && (field("length") !== undefined || field("width") !== undefined || field("height") !== undefined))
          bad(`area and length/width/height both given — send one （面积， or 长x高一面墙， or 长+宽+高整间）; nothing was done`);
        if (hasArea) {
          if (field("includeCeiling") !== undefined)
            bad(`includeCeiling only applies to the length+width+height room form, not a given area; nothing was done`);
          ({ gross, net } = netAreaOf("height", "高"));
          how = `涂刷面积 ${fmt137(net)} m²（毛面积 ${fmt137(gross)} m² 扣门窗后）`;
        } else if (hasRoom) {
          const L = posOf("length", "长 m", 1000), W = posOf("width", "宽 m", 1000), H = posOf("height", "高 m", 100);
          const ceil = boolOf("includeCeiling", "含天花板") ?? false;
          gross = 2 * (L + W) * H + (ceil ? L * W : 0);
          const open = openingsOf();
          if (open >= gross)
            bad(`openings area ${fmt137(open)} m² is not below the gross wall area ${fmt137(gross)} m²; nothing was done`);
          net = gross - open;
          how = `房间 ${fmt137(L)}x${fmt137(W)} m、高 ${fmt137(H)} m，四面墙${ceil ? "+天花板" : "（未含天花板）"}毛面积 ${fmt137(gross)} m²，扣门窗后 ${fmt137(net)} m²`;
          details.includeCeiling = ceil;
        } else if (hasWall) {
          ({ gross, net } = netAreaOf("height", "高"));
          how = `一面墙涂刷面积 ${fmt137(net)} m²（毛面积 ${fmt137(gross)} m² 扣门窗后）`;
        } else {
          return bad(`op=paint （油漆用量） needs area （面积）, or length+height （一面墙）, or length+width+height （整间四面墙）; nothing was done`);
        }
        const liters = (net * coats * (1 + waste)) / coverage;
        Object.assign(details, { grossAreaM2: gross, netAreaM2: net, coats, coveragePerLiter: coverage, waste, liters });
        lines.push(how);
        lines.push(`刷 ${coats} 遍${coatsV === undefined ? "（遍数未给，按 2 遍）" : ""}，每升覆盖 ${fmt137(coverage)} m²（按你给的标签值，实际随基材/颜色变化），损耗 ${fmt137(waste * 100)}%${note}`);
        lines.push(`需油漆约 ${fmt137(liters)} 升`);
        const can = optPos("canSizeLiters", "每桶升数", 1000);
        if (can !== undefined) {
          const cans = ceil137(liters / can);
          details.canSizeLiters = can; details.cans = cans;
          details.leftoverLiters = cans * can - liters;
          lines.push(`按每桶 ${fmt137(can)} 升买 ${cans} 桶（共 ${fmt137(cans * can)} 升，余约 ${fmt137(cans * can - liters)} 升）`);
        }
        break;
      }
      case "tile": {
        const { gross, net, len, sec } = netAreaOf("width", "宽");
        const { waste, note } = wasteOf(0.1);
        const hasDims = field("tileLengthCm") !== undefined || field("tileWidthCm") !== undefined;
        const hasTileArea = field("tileAreaM2") !== undefined;
        if (hasDims && hasTileArea)
          bad(`tileLengthCm/tileWidthCm and tileAreaM2 both given — send one （砖的长宽 or 单砖面积）; nothing was done`);
        if (field("groutMm") !== undefined && !hasDims)
          bad(`groutMm needs tileLengthCm+tileWidthCm (the joint adds to each tile's pitch); with tileAreaM2 alone the joint cannot be placed; nothing was done`);
        let tileArea: number, pitchL = 0, pitchW = 0, groutNote = "";
        if (hasDims) {
          const tl = posOf("tileLengthCm", "砖长 cm", 1000) / 100;
          const tw = posOf("tileWidthCm", "砖宽 cm", 1000) / 100;
          const grout = field("groutMm") === undefined ? 0 : numOf(field("groutMm"), "groutMm");
          if (grout < 0 || grout > 100) bad(`groutMm must be between 0 and 100, got ${fmt137(grout)}; nothing was done`);
          pitchL = tl + grout / 1000; pitchW = tw + grout / 1000;
          tileArea = pitchL * pitchW;
          groutNote = grout > 0 ? `，含 ${fmt137(grout)} mm 砖缝` : "（砖缝未给，未计缝宽）";
          details.tileLengthCm = tl * 100; details.tileWidthCm = tw * 100; details.groutMm = grout;
        } else if (hasTileArea) {
          tileArea = posOf("tileAreaM2", "单砖面积 m²", 100);
        } else {
          return bad(`op=tile （瓷砖用量） needs tileLengthCm+tileWidthCm （砖长宽，厘米） or tileAreaM2 （单砖面积）; nothing was done`);
        }
        const byArea = ceil137((net * (1 + waste)) / tileArea);
        let buy = byArea, gridNote = "";
        if (len !== undefined && sec !== undefined && pitchL > 0) {
          const grid = Math.min(ceil137(len / pitchL) * ceil137(sec / pitchW), ceil137(len / pitchW) * ceil137(sec / pitchL));
          const byGrid = ceil137(grid * (1 + waste));
          details.gridTiles = grid; details.tilesByGrid = byGrid;
          buy = Math.max(byArea, byGrid);
          gridNote = `；按整块网格排（含切边，取较省的铺贴方向）${grid} 片、加损耗 ${byGrid} 片，取两者大者`;
        }
        Object.assign(details, { grossAreaM2: gross, netAreaM2: net, tileAreaM2: tileArea, waste, tilesByArea: byArea, tiles: buy });
        lines.push(`铺贴面积 ${fmt137(net)} m²（毛面积 ${fmt137(gross)} m² 扣洞口后），单砖占 ${fmt137(tileArea)} m²${groutNote}，损耗 ${fmt137(waste * 100)}%${note}`);
        lines.push(`需瓷砖 ${buy} 片（按面积 ${byArea} 片${gridNote}）`);
        const perBoxV = field("tilesPerBox");
        if (perBoxV !== undefined) {
          const perBox = intOf(perBoxV, "tilesPerBox", 1, 100000);
          const boxes = ceil137(buy / perBox);
          details.tilesPerBox = perBox; details.boxes = boxes;
          details.leftoverTiles = boxes * perBox - buy;
          lines.push(`按每箱 ${perBox} 片买 ${boxes} 箱（共 ${boxes * perBox} 片，余 ${boxes * perBox - buy} 片）`);
        }
        break;
      }
      case "flooring": {
        const { gross, net } = netAreaOf("width", "宽");
        const { waste, note } = wasteOf(0.1);
        const hasPlank = field("plankLengthM") !== undefined || field("plankWidthM") !== undefined;
        const hasBox = field("areaPerBox") !== undefined;
        if (!hasPlank && !hasBox)
          bad(`op=flooring （地板用量） needs plankLengthM+plankWidthM （单板长宽，米） and/or areaPerBox （每箱面积）; nothing was done`);
        const need = net * (1 + waste);
        Object.assign(details, { grossAreaM2: gross, netAreaM2: net, waste, areaWithWasteM2: need });
        lines.push(`铺设面积 ${fmt137(net)} m²（毛面积 ${fmt137(gross)} m² 扣洞口后），损耗 ${fmt137(waste * 100)}%${note}，含损耗需 ${fmt137(need)} m²`);
        if (hasPlank) {
          const pl = posOf("plankLengthM", "板长 m", 100), pw = posOf("plankWidthM", "板宽 m", 100);
          const planks = ceil137(need / (pl * pw));
          details.plankAreaM2 = pl * pw; details.planks = planks;
          lines.push(`单板 ${fmt137(pl)}x${fmt137(pw)} m，需地板 ${planks} 块（按面积法，错缝排版的切边已含在损耗里）`);
        }
        if (hasBox) {
          const perBox = posOf("areaPerBox", "每箱面积 m²", 1000);
          const boxes = ceil137(need / perBox);
          details.areaPerBox = perBox; details.boxes = boxes;
          details.leftoverAreaM2 = boxes * perBox - need;
          lines.push(`按每箱 ${fmt137(perBox)} m² 买 ${boxes} 箱（共 ${fmt137(boxes * perBox)} m²，余约 ${fmt137(boxes * perBox - need)} m²）`);
        }
        break;
      }
      case "wallpaper": {
        const H = posOf("height", "高 m", 100);
        const rollW = posOf("rollWidthM", "卷宽 m", 100);
        const rollL = posOf("rollLengthM", "卷长 m", 1000);
        const { waste, note } = wasteOf(0);
        let perimeter: number;
        const hasPer = field("perimeter") !== undefined;
        const hasLW = field("length") !== undefined || field("width") !== undefined;
        if (hasPer && hasLW)
          bad(`perimeter and length/width both given — send one （周长 or 长+宽）; nothing was done`);
        if (hasPer) perimeter = posOf("perimeter", "周长 m", 10000);
        else if (field("length") !== undefined && field("width") !== undefined)
          perimeter = 2 * (posOf("length", "长 m", 1000) + posOf("width", "宽 m", 1000));
        else
          return bad(`op=wallpaper （壁纸用量） needs perimeter （周长） or length+width （长+宽）, plus height （高）; nothing was done`);
        const repeatV = field("patternRepeatM");
        const repeat = repeatV === undefined ? 0 : numOf(repeatV, "patternRepeatM");
        if (repeat < 0 || repeat > 10) bad(`patternRepeatM must be between 0 and 10, got ${fmt137(repeat)}; nothing was done`);
        const cut = repeat > 0 ? ceil137(H / repeat) * repeat : H;
        const stripsPerRoll = Math.floor(rollL / cut);
        if (stripsPerRoll < 1)
          bad(`roll length ${fmt137(rollL)} m cannot cut even one strip of ${fmt137(cut)} m (height ${fmt137(H)} m${repeat > 0 ? ` rounded up to the ${fmt137(repeat)} m pattern repeat` : ""}); nothing was done`);
        const strips = ceil137((perimeter * (1 + waste)) / rollW);
        const rolls = ceil137(strips / stripsPerRoll);
        Object.assign(details, { perimeterM: perimeter, heightM: H, rollWidthM: rollW, rollLengthM: rollL, patternRepeatM: repeat, cutLengthM: cut, stripsPerRoll, strips, waste, rolls });
        lines.push(`墙面周长 ${fmt137(perimeter)} m、高 ${fmt137(H)} m，卷规格 ${fmt137(rollW)}x${fmt137(rollL)} m${repeat > 0 ? `，对花距离 ${fmt137(repeat)} m，每幅裁长按 ${fmt137(cut)} m` : "（对花距离未给，按无对花、裁长=墙高）"}，损耗 ${fmt137(waste * 100)}%${note}`);
        lines.push(`需 ${strips} 幅，每卷可裁 ${stripsPerRoll} 幅，共买 ${rolls} 卷（门窗洞口未扣除，洞口处余料可补小面；同批号建议一次买齐）`);
        break;
      }
      case "concrete": {
        const { waste, note } = wasteOf(0.1);
        let volume: number, how: string;
        const hasVol = field("volumeM3") !== undefined;
        const hasSlab = field("length") !== undefined || field("width") !== undefined || field("thicknessM") !== undefined;
        if (hasVol && hasSlab)
          bad(`volumeM3 and length/width/thicknessM both given — send one （方量 or 长x宽x厚）; nothing was done`);
        if (hasVol) {
          volume = posOf("volumeM3", "体积 m³", 1e6);
          how = `体积 ${fmt137(volume)} m³`;
        } else if (field("length") !== undefined && field("width") !== undefined && field("thicknessM") !== undefined) {
          const L = posOf("length", "长 m", 1000), W = posOf("width", "宽 m", 1000), T = posOf("thicknessM", "厚度 m", 100);
          volume = L * W * T;
          how = `${fmt137(L)}x${fmt137(W)} m、厚 ${fmt137(T)} m，体积 ${fmt137(volume)} m³`;
        } else {
          return bad(`op=concrete （混凝土用量） needs length+width+thicknessM （长x宽x厚，米） or volumeM3 （方量）; nothing was done`);
        }
        const need = volume * (1 + waste);
        Object.assign(details, { volumeM3: volume, waste, volumeWithWasteM3: need });
        lines.push(`${how}，损耗 ${fmt137(waste * 100)}%${note}，含损耗需 ${fmt137(need)} m³（即 ${fmt137(need)} 方）`);
        const bag = optPos("bagYieldM3", "每袋体积 m³（按产品标签）", 100);
        if (bag !== undefined) {
          const bags = ceil137(need / bag);
          details.bagYieldM3 = bag; details.bags = bags;
          lines.push(`按每袋出 ${fmt137(bag)} m³ 买 ${bags} 袋（共 ${fmt137(bags * bag)} m³）`);
        } else {
          lines.push("（未给每袋方量，只报体积；袋数按产品标签的每袋体积再算）");
        }
        break;
      }
      case "brick": {
        const { gross, net } = netAreaOf("height", "高");
        const { waste, note } = wasteOf(0.1);
        const bl = posOf("brickLengthCm", "砖长 cm", 1000) / 100;
        const bh = posOf("brickHeightCm", "砖高 cm", 1000) / 100;
        const mortarV = field("mortarMm");
        const mortar = mortarV === undefined ? 10 : numOf(mortarV, "mortarMm");
        if (mortar < 0 || mortar > 100) bad(`mortarMm must be between 0 and 100, got ${fmt137(mortar)}; nothing was done`);
        const face = (bl + mortar / 1000) * (bh + mortar / 1000);
        const bricks = ceil137((net * (1 + waste)) / face);
        Object.assign(details, { grossAreaM2: gross, netAreaM2: net, brickLengthCm: bl * 100, brickHeightCm: bh * 100, mortarMm: mortar, waste, bricks });
        lines.push(`墙面 ${fmt137(net)} m²（毛面积 ${fmt137(gross)} m² 扣洞口后），砖 ${fmt137(bl * 100)}x${fmt137(bh * 100)} cm，灰缝 ${fmt137(mortar)} mm${mortarV === undefined ? "（灰缝未给，按 10 mm）" : ""}，损耗 ${fmt137(waste * 100)}%${note}`);
        lines.push(`需砖 ${bricks} 块（单层墙面面积法；墙厚/双层砌法按实际层数另乘，砂浆用量未计）`);
        const perPalletV = field("bricksPerPallet");
        if (perPalletV !== undefined) {
          const perPallet = intOf(perPalletV, "bricksPerPallet", 1, 1000000);
          const pallets = ceil137(bricks / perPallet);
          details.bricksPerPallet = perPallet; details.pallets = pallets;
          lines.push(`按每托 ${perPallet} 块买 ${pallets} 托（共 ${pallets * perPallet} 块，余 ${pallets * perPallet - bricks} 块）`);
        }
        break;
      }
      case "drywall": {
        const { gross, net } = netAreaOf("height", "高");
        const { waste, note } = wasteOf(0.1);
        const sl = posOf("sheetLengthM", "板长 m", 100), sw = posOf("sheetWidthM", "板宽 m", 100);
        const sheets = ceil137((net * (1 + waste)) / (sl * sw));
        Object.assign(details, { grossAreaM2: gross, netAreaM2: net, sheetLengthM: sl, sheetWidthM: sw, waste, sheets });
        lines.push(`墙面 ${fmt137(net)} m²（毛面积 ${fmt137(gross)} m² 扣洞口后），板规格 ${fmt137(sl)}x${fmt137(sw)} m，损耗 ${fmt137(waste * 100)}%${note}`);
        lines.push(`需石膏板 ${sheets} 张（单层面积法；双层/吊顶龙骨与螺钉未计）`);
        break;
      }
      case "baseboard": {
        const { waste, note } = wasteOf(0);
        let perimeter: number;
        const hasPer = field("perimeter") !== undefined;
        const hasLW = field("length") !== undefined || field("width") !== undefined;
        if (hasPer && hasLW)
          bad(`perimeter and length/width both given — send one （周长 or 长+宽）; nothing was done`);
        if (hasPer) perimeter = posOf("perimeter", "周长 m", 10000);
        else if (field("length") !== undefined && field("width") !== undefined)
          perimeter = 2 * (posOf("length", "长 m", 1000) + posOf("width", "宽 m", 1000));
        else
          return bad(`op=baseboard （踢脚线用量） needs perimeter （周长） or length+width （长+宽）; nothing was done`);
        let doorTotal = 0;
        const dwV = field("doorWidths"), dtV = field("doorWidthTotalM");
        if (dwV !== undefined && dtV !== undefined)
          bad(`doorWidths and doorWidthTotalM both given — send one （门洞宽列表 or 门洞总宽）; nothing was done`);
        if (dwV !== undefined) {
          if (!Array.isArray(dwV) || !dwV.length || dwV.length > 200)
            bad(`doorWidths must be a list of door widths in metres (1-200), got ${showVal(dwV)}; nothing was done`);
          (dwV as unknown[]).forEach((w, i) => {
            const n = numOf(w, `doorWidths[${i + 1}]`);
            if (n <= 0 || n > 100) bad(`doorWidths[${i + 1}] must be > 0 and <= 100 m, got ${fmt137(n)}; nothing was done`);
            doorTotal += n;
          });
        } else if (dtV !== undefined) {
          doorTotal = numOf(dtV, "doorWidthTotalM");
          if (doorTotal < 0 || doorTotal > 10000) bad(`doorWidthTotalM must be between 0 and 10000, got ${fmt137(doorTotal)}; nothing was done`);
        }
        if (doorTotal >= perimeter)
          bad(`door width total ${fmt137(doorTotal)} m is not below the perimeter ${fmt137(perimeter)} m — nothing would be left; nothing was done`);
        const netLen = (perimeter - doorTotal) * (1 + waste);
        Object.assign(details, { perimeterM: perimeter, doorWidthTotalM: doorTotal, waste, netLengthM: netLen });
        lines.push(`周长 ${fmt137(perimeter)} m，扣门洞 ${fmt137(doorTotal)} m${dwV === undefined && dtV === undefined ? "（门洞未给，未扣）" : ""}，损耗 ${fmt137(waste * 100)}%${note}，需踢脚线 ${fmt137(netLen)} m`);
        const piece = optPos("pieceLengthM", "每根长度 m", 100);
        if (piece !== undefined) {
          const pieces = ceil137(netLen / piece);
          details.pieceLengthM = piece; details.pieces = pieces;
          lines.push(`按每根 ${fmt137(piece)} m 买 ${pieces} 根（共 ${fmt137(pieces * piece)} m，余约 ${fmt137(pieces * piece - netLen)} m）`);
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（长度单位米，字段名带 Cm/Mm 的除外；损耗写 0-1 或 \"10%\"，裸数 >1 歧义明拒；"
      + "覆盖率/规格按产品标签给，本工具不内置；默认值均已明说；图形面积用 geometry_calc，单位换算用 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "home_calc",
    description: "Deterministic renovation material quantities — never do area x coats / coverage, grout pitch, pattern-repeat strip cuts or ceil-to-box in your head （装修用量 油漆 瓷砖 地板 壁纸 混凝土 砖墙 石膏板 踢脚线）. Product figures (coverage, sizes, per-box/bag yield) are user-given label values, never built in. Lengths are metres unless the field says Cm/Mm. waste is 0-1 or \"10%\"; a bare number above 1 refuses as ambiguous. Defaults stated: coats 2, waste 10% tile/flooring/brick/drywall/concrete and 0 paint/baseboard, brick mortar 10mm, wallpaper pattern repeat 0, ceiling excluded unless includeCeiling=true. op=paint area, or length+height wall, or length+width+height room (+openings/openingsArea deducted, coats, coveragePerLiter required, +canSizeLiters -> cans) -> litres. op=tile area or length+width, tileLengthCm+tileWidthCm (+groutMm pitch) or tileAreaM2 (+tilesPerBox -> boxes; grid count when dimensions given, larger wins). op=flooring area or length+width, plankLengthM+plankWidthM and/or areaPerBox -> planks/boxes. op=wallpaper perimeter or length+width, height, rollWidthM+rollLengthM (+patternRepeatM) -> strips/rolls, openings not deducted stated. op=concrete length+width+thicknessM or volumeM3 (+bagYieldM3 -> bags). op=brick area or length+height, brickLengthCm+brickHeightCm (+mortarMm, bricksPerPallet). op=drywall area or length+height, sheetLengthM+sheetWidthM -> sheets. op=baseboard perimeter or length+width (-doorWidths/doorWidthTotalM, +pieceLengthM -> pieces). Area and dimensions together refuse; missing op inferred only from a product-specific field. Shape areas are geometry_calc, unit conversion is convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC137).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "paint 油漆， tile 瓷砖， flooring 地板， wallpaper 壁纸， concrete 混凝土， brick 砖墙， drywall 石膏板， baseboard 踢脚线 (inferred from a product-specific field only when unambiguous)",
            area: "area in m² （面积） — not with length/width/height",
            length: "length in metres （长）",
            width: "width in metres （宽）",
            height: "height in metres （高/层高）",
            perimeter: "perimeter in metres （周长） — not with length+width",
            openingsArea: "total door/window area in m² to deduct （门窗面积）",
            openings: "door/window list [[widthM,heightM],...] to deduct （门窗）",
            includeCeiling: "paint room form: also paint the ceiling, default false stated （含天花板）",
            coats: "paint coats, integer 1-10, default 2 stated （遍数）",
            coveragePerLiter: "paint coverage m² per litre per coat, from the label, required （每升覆盖面积）",
            canSizeLiters: "paint can size in litres -> cans to buy （每桶升数）",
            tileLengthCm: "tile length in cm （砖长厘米）",
            tileWidthCm: "tile width in cm （砖宽厘米）",
            tileAreaM2: "area of one tile in m² （单砖面积） — not with tile dimensions",
            groutMm: "grout joint width in mm, added to tile pitch; not counted when absent, stated （砖缝毫米）",
            tilesPerBox: "tiles per box -> boxes to buy （每箱片数）",
            plankLengthM: "floor plank length in metres （板长米）",
            plankWidthM: "floor plank width in metres （板宽米）",
            areaPerBox: "flooring area per box in m² -> boxes to buy （每箱面积）",
            rollWidthM: "wallpaper roll width in metres （卷宽米）",
            rollLengthM: "wallpaper roll length in metres （卷长米）",
            patternRepeatM: "wallpaper pattern repeat in metres, default 0 stated （对花距离米）",
            thicknessM: "concrete slab thickness in metres （厚度米）",
            volumeM3: "concrete volume in m³ （方量） — not with length/width/thicknessM",
            bagYieldM3: "concrete volume per bag in m³, from the label -> bags （每袋方量）",
            brickLengthCm: "brick length in cm （砖长厘米）",
            brickHeightCm: "brick height in cm （砖高厘米）",
            mortarMm: "mortar joint in mm, default 10 stated （灰缝毫米）",
            bricksPerPallet: "bricks per pallet -> pallets to buy （每托块数）",
            sheetLengthM: "drywall sheet length in metres （板长米）",
            sheetWidthM: "drywall sheet width in metres （板宽米）",
            doorWidths: "door widths in metres to deduct from baseboard, e.g. [0.9,0.8] （门洞宽列表）",
            doorWidthTotalM: "total door width in metres to deduct （门洞总宽米）",
            pieceLengthM: "baseboard piece length in metres -> pieces to buy （每根长度米）",
            waste: "waste allowance 0-1 or \"10%\"; default stated per op (10% tile/flooring/brick/drywall/concrete, 0 paint/baseboard) （损耗率）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, homeCalc);
}
