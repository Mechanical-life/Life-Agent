// loop124 capability batch: geometry_calc — deterministic plane/solid
// geometry （面积/周长/体积/表面积/勾股/扇形/正多边形/椭圆） — zero new
// dependencies, no credentials/cost/network, read-only (returns text,
// writes no file).
// Gap evidence: the 154-tool catalog has math_calc (arithmetic/stats/
// percent/split) and convert_units (unit conversion), but nothing
// knows a shape: "半径 30cm 的圆桌面积" / "长 4 宽 3 的房间多少平" /
// "圆柱水桶能装多少升" / "3-4-5 三角形角度" all fall back to the
// model recalling formulas and doing pi arithmetic in its head.
// Rules (stated in results): all dimensions share one unit (unit
// field, else the first dimension's written suffix, else 米 — said
// explicitly); a dimension written with its own suffix ("30cm") is
// converted into that unit and the conversion is stated; plain
// numbers are taken to already be in the unit. 椭圆周长 is the
// Ramanujan approximation and is labelled 近似； everything else is
// closed-form. 三角形底×高 mode cannot give perimeter/angles and
// says so instead of inventing sides; 梯形/平行四边形 without legs/
// side likewise. radius+diameter both given must agree (d=2r) or
// the call is refused. Unknown/credential-shaped/unrelated fields
// are refused by name, values never echoed for credential fields.
// Pick-not-type: no system-known candidate set (the user names the
// shape and dimensions), nothing auto-filled or auto-run; a missing
// shape is only inferred from an unambiguous field set and the
// inference is stated, ambiguous sets （只有 side / radius+height)
// are refused asking for the shape.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolOnlyFields, toolSpecField, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolDimsParse, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut. */
export function fmt124(n: number): string { return toolFmtNum(n); }

/* ---------- shapes ---------- */

interface ShapeDef124 {
  zh: string;
  /** dimension fields this shape may use */
  fields: string[];
  /** required groups: each inner list is an either/or group */
  required: string[][];
}
const SHAPES124: Record<string, ShapeDef124> = {
  rectangle: { zh: "长方形", fields: ["length", "width"], required: [["length"], ["width"]] },
  square: { zh: "正方形", fields: ["side"], required: [["side"]] },
  circle: { zh: "圆", fields: ["radius", "diameter"], required: [["radius", "diameter"]] },
  triangle: {
    zh: "三角形", fields: ["a", "b", "c", "base", "height"],
    required: [["a", "base"]],
  },
  right_triangle: {
    zh: "直角三角形（勾股）", fields: ["a", "b", "hypotenuse"],
    required: [["a"], ["b", "hypotenuse"]],
  },
  trapezoid: {
    zh: "梯形", fields: ["upper", "lower", "height", "legA", "legB"],
    required: [["upper"], ["lower"], ["height"]],
  },
  parallelogram: {
    zh: "平行四边形", fields: ["base", "height", "side"],
    required: [["base"], ["height"]],
  },
  ellipse: { zh: "椭圆", fields: ["semiMajor", "semiMinor"], required: [["semiMajor"], ["semiMinor"]] },
  regular_polygon: {
    zh: "正多边形", fields: ["sides", "side"], required: [["sides"], ["side"]],
  },
  sector: {
    zh: "扇形", fields: ["radius", "diameter", "angle"],
    required: [["radius", "diameter"], ["angle"]],
  },
  box: { zh: "长方体", fields: ["length", "width", "height"], required: [["length"], ["width"], ["height"]] },
  cube: { zh: "立方体（正方体）", fields: ["side"], required: [["side"]] },
  cylinder: {
    zh: "圆柱", fields: ["radius", "diameter", "height"],
    required: [["radius", "diameter"], ["height"]],
  },
  cone: {
    zh: "圆锥", fields: ["radius", "diameter", "height"],
    required: [["radius", "diameter"], ["height"]],
  },
  sphere: { zh: "球", fields: ["radius", "diameter"], required: [["radius", "diameter"]] },
  square_pyramid: {
    zh: "四棱锥（正四棱锥）", fields: ["baseSide", "height"],
    required: [["baseSide"], ["height"]],
  },
};
const SHAPE_ALIAS124: Record<string, string> = {
  rectangle: "rectangle", "长方形": "rectangle", "矩形": "rectangle",
  square: "square", "正方形": "square",
  circle: "circle", "圆": "circle", "圆形": "circle",
  triangle: "triangle", "三角形": "triangle",
  right_triangle: "right_triangle", "直角三角形": "right_triangle",
  "勾股": "right_triangle", "勾股定理": "right_triangle",
  trapezoid: "trapezoid", "梯形": "trapezoid",
  parallelogram: "parallelogram", "平行四边形": "parallelogram",
  ellipse: "ellipse", "椭圆": "ellipse", "椭圆形": "ellipse",
  regular_polygon: "regular_polygon", "正多边形": "regular_polygon",
  sector: "sector", "扇形": "sector",
  box: "box", "长方体": "box",
  cube: "cube", "立方体": "cube", "正方体": "cube",
  cylinder: "cylinder", "圆柱": "cylinder", "圆柱体": "cylinder",
  cone: "cone", "圆锥": "cone", "圆锥体": "cone",
  sphere: "sphere", "球": "sphere", "球体": "sphere",
  square_pyramid: "square_pyramid", "四棱锥": "square_pyramid",
  "正四棱锥": "square_pyramid", "金字塔": "square_pyramid",
};

const SPEC124: Record<string, string[]> = {
  shape: ["shape", "op", "图形", "形状", "类型", "操作"],
  unit: ["unit", "单位"],
  length: ["length", "长", "长度"],
  width: ["width", "宽", "宽度"],
  side: ["side", "边长"],
  radius: ["radius", "r", "半径"],
  diameter: ["diameter", "d", "直径"],
  base: ["base", "底", "底边"],
  height: ["height", "h", "高", "高度"],
  a: ["a", "边a", "直角边a"],
  b: ["b", "边b", "直角边b"],
  c: ["c", "边c"],
  hypotenuse: ["hypotenuse", "hyp", "斜边"],
  upper: ["upper", "上底"],
  lower: ["lower", "下底"],
  legA: ["legA", "腰a", "左腰"],
  legB: ["legB", "腰b", "右腰"],
  semiMajor: ["semiMajor", "半长轴", "长半轴"],
  semiMinor: ["semiMinor", "半短轴", "短半轴"],
  sides: ["sides", "n", "边数"],
  angle: ["angle", "角度", "圆心角"],
  baseSide: ["baseSide", "底边长", "底面边长"],
};

export function registerCapability124Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const geometryCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC124, "geometry_calc");
    const field = (name: string): unknown => toolSpecField(a, SPEC124, name, "geometry_calc", "json");
    const present = Object.keys(SPEC124).filter((n) => field(n) !== undefined);
    const dims = present.filter((n) => n !== "shape" && n !== "unit");

    /* shape: named, or inferred from an unambiguous field set */
    const shapeRaw = field("shape");
    let shape: string | undefined;
    let shapeNote = "";
    if (shapeRaw !== undefined) {
      const key = typeof shapeRaw === "string" ? shapeRaw.trim() : "";
      shape = SHAPE_ALIAS124[key] ?? SHAPE_ALIAS124[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!shape)
        bad(`unknown shape ${typeof shapeRaw === "string" && /^[\p{L}\p{N}_ -]{1,20}$/u.test(shapeRaw.trim()) ? `"${shapeRaw.trim()}"` : showVal(shapeRaw)} — supported: ${Object.entries(SHAPES124).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.every((n) => dims.includes(n));
      const only = (...ns: string[]) => dims.length === ns.length && has(...ns);
      if (only("length", "width")) shape = "rectangle";
      else if (only("radius") || only("diameter") || only("radius", "diameter")) shape = "circle";
      else if (only("a", "b", "c")) shape = "triangle";
      else if (only("upper", "lower", "height")) shape = "trapezoid";
      else if (only("length", "width", "height")) shape = "box";
      else if (only("semiMajor", "semiMinor")) shape = "ellipse";
      else if (only("baseSide", "height")) shape = "square_pyramid";
      if (!shape)
        bad(`geometry_calc needs shape （图形，如 长方形/圆/三角形/圆柱/球） — the given fields (${dims.join(", ") || "none"}) do not name one shape unambiguously; nothing was done`);
      shapeNote = `（未指定 shape，按字段推断为${SHAPES124[shape!]!.zh}）`;
    }
    const def = SHAPES124[shape!]!;

    /* unrelated known fields for this shape */
    toolOnlyFields(dims, def.fields, `shape=${shape} (${def.zh})`, "shape", []);
    for (const group of def.required)
      if (!group.some((n) => dims.includes(n)))
        bad(`shape=${shape} (${def.zh}) needs ${group.join(" or ")}; nothing was done`);

    /* unit: field > first written suffix > 米 (stated) */
    const unitRaw = field("unit");
    const { U, unitNote, converted, rawDim, dim, has } = toolDimsParse(
      field, def.fields, unitRaw,
      { angleDegrees: false, dedupeConverted: false, unitEcho: showVal });
    const radiusOf = (): number => {
      if (has("radius") && has("diameter")) {
        const r = dim("radius"), d = dim("diameter");
        if (Math.abs(d - 2 * r) > 1e-9 * Math.max(d, 2 * r))
          bad(`radius ${fmt124(r)}${U} and diameter ${fmt124(d)}${U} disagree (diameter must be 2×radius); send one — nothing was done`);
        return r;
      }
      return has("radius") ? dim("radius") : dim("diameter") / 2;
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { shape, unit: U };
    const put = (key: string, label: string, value: number, unitLabel: string) => {
      if (!Number.isFinite(value)) bad(`result overflow for ${def.zh}; dimensions too large — nothing was done`);
      details[key] = value;
      lines.push(`${label}：${fmt124(value)} ${unitLabel}`);
    };
    const L = U, A2 = `${U}²`, V3 = `${U}³`;
    const deg = (rad: number) => (rad * 180) / Math.PI;

    switch (shape) {
      case "rectangle": {
        const l = dim("length"), w = dim("width");
        put("area", "面积", l * w, A2);
        put("perimeter", "周长", 2 * (l + w), L);
        put("diagonal", "对角线", Math.hypot(l, w), L);
        break;
      }
      case "square": {
        const s = dim("side");
        put("area", "面积", s * s, A2);
        put("perimeter", "周长", 4 * s, L);
        put("diagonal", "对角线", s * Math.SQRT2, L);
        break;
      }
      case "circle": {
        const r = radiusOf();
        put("radius", "半径", r, L);
        put("diameter", "直径", 2 * r, L);
        put("circumference", "周长", 2 * Math.PI * r, L);
        put("area", "面积", Math.PI * r * r, A2);
        break;
      }
      case "triangle": {
        const sidesMode = has("a") || has("b") || has("c");
        const baseMode = has("base") || has("height");
        if (sidesMode && baseMode)
          bad("triangle: give either three sides a/b/c or base+height, not both — nothing was done");
        if (sidesMode) {
          if (!(has("a") && has("b") && has("c")))
            bad("triangle with sides needs all of a, b, c （三边）; or use base+height — nothing was done");
          const [x, y, z] = [dim("a"), dim("b"), dim("c")];
          const [s1, s2, s3] = [x, y, z].sort((p, q) => p - q) as [number, number, number];
          if (s1 + s2 <= s3)
            bad(`sides ${fmt124(x)}, ${fmt124(y)}, ${fmt124(z)} cannot form a triangle (two shorter sides must sum to more than the longest); nothing was done`);
          const s = (x + y + z) / 2;
          const area = Math.sqrt(s * (s - x) * (s - y) * (s - z));
          put("area", "面积（海伦公式）", area, A2);
          put("perimeter", "周长", x + y + z, L);
          const ang = (opp: number, p: number, q: number) =>
            deg(Math.acos(Math.min(1, Math.max(-1, (p * p + q * q - opp * opp) / (2 * p * q)))));
          const angles = [ang(x, y, z), ang(y, x, z), ang(z, x, y)];
          details.anglesDeg = angles;
          lines.push(`三个角（对边 a/b/c）：${angles.map((t) => fmt124(t) + "°").join(" / ")}`);
          const kind = x === y && y === z ? "等边三角形"
            : Math.abs(s1 * s1 + s2 * s2 - s3 * s3) <= 1e-9 * s3 * s3 ? "直角三角形"
            : s1 * s1 + s2 * s2 > s3 * s3 ? "锐角三角形" : "钝角三角形";
          const iso = (x === y || y === z || x === z) && kind !== "等边三角形" ? "、等腰" : "";
          details.kind = kind + iso;
          lines.push(`类型：${kind}${iso}`);
          put("heightToLongest", "最长边上的高", (2 * area) / s3, L);
        } else {
          if (!(has("base") && has("height")))
            bad("triangle with base needs base+height （底+高）; or give three sides a/b/c — nothing was done");
          put("area", "面积（底×高÷2）", (dim("base") * dim("height")) / 2, A2);
          lines.push("（只给了底和高，周长与角度无法确定、不编；给三边 a/b/c 可算周长和角度）");
        }
        break;
      }
      case "right_triangle": {
        const legA = dim("a");
        let legB: number, hyp: number;
        if (has("b") && has("hypotenuse")) {
          legB = dim("b"); hyp = dim("hypotenuse");
          if (Math.abs(legA * legA + legB * legB - hyp * hyp) > 1e-9 * hyp * hyp)
            bad(`a=${fmt124(legA)}, b=${fmt124(legB)}, hypotenuse=${fmt124(hyp)} do not satisfy a²+b²=hypotenuse²; send any two — nothing was done`);
        } else if (has("b")) {
          legB = dim("b"); hyp = Math.hypot(legA, legB);
        } else {
          hyp = dim("hypotenuse");
          if (hyp <= legA)
            bad(`hypotenuse ${fmt124(hyp)}${U} must be longer than leg a ${fmt124(legA)}${U}; nothing was done`);
          legB = Math.sqrt(hyp * hyp - legA * legA);
        }
        put("legB", "另一条直角边 b", legB, L);
        put("hypotenuse", "斜边", hyp, L);
        put("area", "面积", (legA * legB) / 2, A2);
        put("perimeter", "周长", legA + legB + hyp, L);
        const angA = deg(Math.atan2(legA, legB));
        details.anglesDeg = [90, angA, 90 - angA];
        lines.push(`三个角：90° / ${fmt124(angA)}°（对边 a）/ ${fmt124(90 - angA)}°（对边 b）`);
        break;
      }
      case "trapezoid": {
        const up = dim("upper"), lo = dim("lower"), h = dim("height");
        put("area", "面积（(上底+下底)×高÷2）", ((up + lo) * h) / 2, A2);
        if (has("legA") && has("legB"))
          put("perimeter", "周长", up + lo + dim("legA") + dim("legB"), L);
        else if (has("legA") || has("legB"))
          lines.push("（只给了一条腰，周长无法确定、不编；两条腰 legA+legB 都给可算周长）");
        else
          lines.push("（没给两条腰 legA/legB，周长无法确定、不编）");
        break;
      }
      case "parallelogram": {
        const base = dim("base"), h = dim("height");
        put("area", "面积（底×高）", base * h, A2);
        if (has("side")) {
          const s = dim("side");
          if (h > s)
            bad(`height ${fmt124(h)}${U} cannot exceed side ${fmt124(s)}${U} in a parallelogram; nothing was done`);
          put("perimeter", "周长", 2 * (base + s), L);
        } else lines.push("（没给斜边 side，周长无法确定、不编）");
        break;
      }
      case "ellipse": {
        const A = dim("semiMajor"), B = dim("semiMinor");
        if (B > A)
          bad(`semiMinor ${fmt124(B)}${U} must not exceed semiMajor ${fmt124(A)}${U}; swap them if named the other way — nothing was done`);
        put("area", "面积（πab）", Math.PI * A * B, A2);
        const hR = ((A - B) / (A + B)) ** 2;
        const per = Math.PI * (A + B) * (1 + (3 * hR) / (10 + Math.sqrt(4 - 3 * hR)));
        put("perimeterApprox", "周长（Ramanujan 近似）", per, L);
        lines.push("（椭圆周长没有初等闭式，上为 Ramanujan 近似值；面积是精确式）");
        break;
      }
      case "regular_polygon": {
        const n = rawDim.get("sides")!.value;
        if (!Number.isInteger(n) || n < 3 || n > 1000)
          bad(`sides must be an integer 3-1000, got ${fmt124(n)}; nothing was done`);
        const s = dim("side");
        const area = (n * s * s) / (4 * Math.tan(Math.PI / n));
        put("area", `正${n}边形面积`, area, A2);
        put("perimeter", "周长", n * s, L);
        put("interiorAngleDeg", "内角", ((n - 2) * 180) / n, "°");
        put("circumradius", "外接圆半径", s / (2 * Math.sin(Math.PI / n)), L);
        put("inradius", "内切圆半径（边心距）", s / (2 * Math.tan(Math.PI / n)), L);
        break;
      }
      case "sector": {
        const r = radiusOf();
        const angle = rawDim.get("angle")!.value;
        if (angle <= 0 || angle > 360)
          bad(`angle must be > 0 and <= 360 degrees, got ${fmt124(angle)}; nothing was done`);
        const frac = angle / 360;
        put("area", "扇形面积", Math.PI * r * r * frac, A2);
        put("arcLength", "弧长", 2 * Math.PI * r * frac, L);
        if (angle === 360) lines.push("（圆心角 360° 就是整个圆，周长即圆周长）");
        else {
          put("chord", "弦长", 2 * r * Math.sin((angle * Math.PI) / 360), L);
          put("perimeter", "扇形周长（弧+两条半径）", 2 * Math.PI * r * frac + 2 * r, L);
        }
        break;
      }
      case "box": {
        const l = dim("length"), w = dim("width"), h = dim("height");
        put("volume", "体积", l * w * h, V3);
        put("surfaceArea", "表面积", 2 * (l * w + l * h + w * h), A2);
        put("spaceDiagonal", "空间对角线", Math.hypot(l, w, h), L);
        break;
      }
      case "cube": {
        const s = dim("side");
        put("volume", "体积", s ** 3, V3);
        put("surfaceArea", "表面积", 6 * s * s, A2);
        put("spaceDiagonal", "空间对角线", s * Math.sqrt(3), L);
        break;
      }
      case "cylinder": {
        const r = radiusOf(), h = dim("height");
        put("volume", "体积（π r² h）", Math.PI * r * r * h, V3);
        put("lateralArea", "侧面积", 2 * Math.PI * r * h, A2);
        put("surfaceArea", "表面积（含两底）", 2 * Math.PI * r * h + 2 * Math.PI * r * r, A2);
        put("baseArea", "底面积", Math.PI * r * r, A2);
        break;
      }
      case "cone": {
        const r = radiusOf(), h = dim("height");
        const slant = Math.hypot(r, h);
        put("volume", "体积（π r² h ÷ 3）", (Math.PI * r * r * h) / 3, V3);
        put("slantHeight", "母线长", slant, L);
        put("lateralArea", "侧面积", Math.PI * r * slant, A2);
        put("surfaceArea", "表面积（含底）", Math.PI * r * slant + Math.PI * r * r, A2);
        break;
      }
      case "sphere": {
        const r = radiusOf();
        put("volume", "体积（4/3 π r³）", (4 / 3) * Math.PI * r ** 3, V3);
        put("surfaceArea", "表面积（4 π r²）", 4 * Math.PI * r * r, A2);
        put("greatCircleArea", "大圆面积", Math.PI * r * r, A2);
        break;
      }
      case "square_pyramid": {
        const s = dim("baseSide"), h = dim("height");
        const slant = Math.hypot(h, s / 2);
        put("volume", "体积（底面积×高÷3）", (s * s * h) / 3, V3);
        put("slantHeight", "斜高（侧面三角形的高）", slant, L);
        put("lateralArea", "侧面积（四个侧面）", 2 * s * slant, A2);
        put("surfaceArea", "表面积（含底）", 2 * s * slant + s * s, A2);
        break;
      }
    }

    const head = `${def.zh}${shapeNote}${unitNote}`
      + `${converted.length ? `（已换算：${converted.join("；")}）` : ""}：`;
    const footer = "（尺寸同单位、结果单位随之平方/立方；单位换算本身用 convert_units，"
      + "纯算式用 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "geometry_calc",
    description: "Deterministic plane and solid geometry — never recall formulas or do pi arithmetic in your head （几何 面积 周长 体积 表面积 勾股 扇形 正多边形 椭圆 圆柱 圆锥 球）. shape （图形）: rectangle 长方形 length+width, square 正方形 side, circle 圆 radius/diameter, triangle 三角形 a+b+c (Heron area, angles, kind) or base+height (area only, said so), right_triangle 直角三角形/勾股 a+b or a+hypotenuse, trapezoid 梯形 upper+lower+height (+legA/legB for perimeter), parallelogram 平行四边形 base+height (+side), ellipse 椭圆 semiMajor+semiMinor (perimeter is Ramanujan approximation, labelled), regular_polygon 正多边形 sides+side, sector 扇形 radius+angle（度）, box 长方体 length+width+height, cube 立方体 side, cylinder 圆柱 radius+height, cone 圆锥 radius+height, sphere 球 radius, square_pyramid 四棱锥 baseSide+height. unit mm/cm/m/km/in/ft/yd (default: the unit written on a dimension like \"30cm\", else metres — stated); dimensions may carry their own suffix and are converted, stated. Missing shape is inferred only from an unambiguous field set, stated. For unit conversion alone use convert_units; for plain arithmetic use math_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC124).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            shape: "shape name, e.g. 长方形/圆/三角形/圆柱/球 or rectangle/circle/triangle/cylinder/sphere (inferred from fields only when unambiguous)",
            unit: "mm/cm/m/km/in/ft/yd （毫米/厘米/米/千米/英寸/英尺/码）; default: suffix written on a dimension, else m",
            length: "length （长）", width: "width （宽）", side: "side length （边长）",
            radius: "radius （半径）", diameter: "diameter （直径）",
            base: "base （底边）", height: "height （高）",
            a: "side a （边a / 直角边a)", b: "side b （边b / 直角边b)", c: "side c （边c)",
            hypotenuse: "hypotenuse （斜边， right_triangle)",
            upper: "trapezoid upper base （上底）", lower: "trapezoid lower base （下底）",
            legA: "trapezoid leg a （腰a)", legB: "trapezoid leg b （腰b)",
            semiMajor: "ellipse semi-major axis （半长轴）",
            semiMinor: "ellipse semi-minor axis （半短轴）",
            sides: "regular polygon side count 3-1000 （边数）",
            angle: "sector central angle in degrees 0-360 （圆心角）",
            baseSide: "square pyramid base side （底边长）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, geometryCalc);
}
