// loop133 capability batch: solid_calc — deterministic solid
// geometry beyond geometry_calc （立体几何 圆台 正四棱台 正棱柱
// 三棱柱 半球 球冠 弓形 圆环体 椭球 体积 表面积 侧面积） — zero
// new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file). Gap evidence: the 163-tool
// catalog's geometry_calc covers 长方体/立方体/圆柱/圆锥/球/四棱锥
// and plane shapes, but nothing knows a frustum, prism, cap,
// segment, torus or ellipsoid: "上底半径 10cm 下底半径 20cm 高
// 30cm 的圆台体积多少" / "半径 50cm 冠高 10cm 的球冠能装多少" /
// "环半径 30cm 管半径 5cm 的圆环体积" all fall back to the model
// recalling formulas and doing pi arithmetic in its head.
// Rules (stated in results): all dimensions share one unit (unit
// field, else the first dimension's written suffix, else 米 —
// said explicitly); a dimension written with its own suffix
// ("30cm") is converted into that unit and the conversion is
// stated; plain numbers are taken to already be in the unit.
// Everything is closed-form except 椭球表面积 (no elementary
// closed form; Knud Thomsen approximation, labelled 近似）.
// Radius+diameter pairs must agree (d=2r); over-determined 球冠
// (sphereRadius+capHeight+capBaseRadius) and 弓形 chord are
// consistency-checked (1%) and conflicts refuse. 弓形 needs the
// central angle: radius+chord alone has two segments （劣弓/优弓）
// and refuses rather than guessing. 圆环体 with majorRadius <
// minorRadius is a self-intersecting spindle torus and refuses;
// equal radii (horn torus, hole closed) is stated. Unknown/
// credential-shaped/unrelated fields refuse by name (credential
// check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string. Pick-not-type: no
// system-known candidate set (the user names the solid and its
// dimensions), nothing auto-filled or auto-run; a missing shape
// is only inferred from an unambiguous field set and stated
// (radius alone is ambiguous — 半球 or 弓形 — and refuses).
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolDimsParse, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt133(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

/* ---------- shapes ---------- */
interface ShapeDef133 { zh: string; fields: string[] }
const SHAPES133: Record<string, ShapeDef133> = {
  frustum_cone: {
    zh: "圆台",
    fields: ["lowerRadius", "lowerDiameter", "upperRadius", "upperDiameter", "height"],
  },
  square_frustum: {
    zh: "正四棱台",
    fields: ["lowerSide", "upperSide", "height"],
  },
  regular_prism: {
    zh: "正棱柱",
    fields: ["sides", "side", "height"],
  },
  triangular_prism: {
    zh: "三棱柱",
    fields: ["a", "b", "c", "length"],
  },
  hemisphere: {
    zh: "半球",
    fields: ["radius", "diameter"],
  },
  spherical_cap: {
    zh: "球冠",
    fields: ["sphereRadius", "capHeight", "capBaseRadius"],
  },
  circular_segment: {
    zh: "弓形",
    fields: ["radius", "diameter", "angle", "chord"],
  },
  torus: {
    zh: "圆环体",
    fields: ["majorRadius", "minorRadius"],
  },
  ellipsoid: {
    zh: "椭球",
    fields: ["semiA", "semiB", "semiC"],
  },
};
const SHAPE_ALIAS133: Record<string, string> = {
  frustum_cone: "frustum_cone", conical_frustum: "frustum_cone",
  "圆台": "frustum_cone", "截头圆锥": "frustum_cone",
  square_frustum: "square_frustum", "正四棱台": "square_frustum",
  "四棱台": "square_frustum", "棱台": "square_frustum",
  regular_prism: "regular_prism", "正棱柱": "regular_prism",
  triangular_prism: "triangular_prism", "三棱柱": "triangular_prism",
  hemisphere: "hemisphere", "半球": "hemisphere", "半球体": "hemisphere",
  spherical_cap: "spherical_cap", "球冠": "spherical_cap",
  circular_segment: "circular_segment", "弓形": "circular_segment",
  torus: "torus", "圆环体": "torus", "圆环": "torus", "环面体": "torus",
  ellipsoid: "ellipsoid", "椭球": "ellipsoid", "椭球体": "ellipsoid",
};

const SPEC133: Record<string, string[]> = {
  shape: ["shape", "op", "图形", "形状", "类型", "操作"],
  unit: ["unit", "单位"],
  lowerRadius: ["lowerRadius", "下底半径", "大底半径"],
  lowerDiameter: ["lowerDiameter", "下底直径"],
  upperRadius: ["upperRadius", "上底半径", "小底半径"],
  upperDiameter: ["upperDiameter", "上底直径"],
  height: ["height", "h", "高", "高度"],
  lowerSide: ["lowerSide", "下底边长"],
  upperSide: ["upperSide", "上底边长"],
  sides: ["sides", "n", "边数", "棱数"],
  side: ["side", "边长", "底边长"],
  a: ["a", "边a"],
  b: ["b", "边b"],
  c: ["c", "边c"],
  length: ["length", "柱长", "棱长", "长"],
  radius: ["radius", "r", "半径"],
  diameter: ["diameter", "d", "直径"],
  sphereRadius: ["sphereRadius", "球半径", "母球半径"],
  capHeight: ["capHeight", "冠高", "球冠高"],
  capBaseRadius: ["capBaseRadius", "冠底半径", "底圆半径"],
  angle: ["angle", "角度", "圆心角"],
  chord: ["chord", "弦长"],
  majorRadius: ["majorRadius", "环半径", "环心半径", "中心半径"],
  minorRadius: ["minorRadius", "管半径", "截面半径"],
  semiA: ["semiA", "半轴a", "半轴A"],
  semiB: ["semiB", "半轴b", "半轴B"],
  semiC: ["semiC", "半轴c", "半轴C"],
};

export function registerCapability133Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const solidCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC133, "solid_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC133, name, "solid_calc", "json");
    const present = Object.keys(SPEC133).filter((n) => field(n) !== undefined);
    const dims = present.filter((n) => n !== "shape" && n !== "unit");

    /* shape: named, or inferred from an unambiguous field set */
    const shapeRaw = field("shape");
    let shape: string | undefined;
    let shapeNote = "";
    if (shapeRaw !== undefined) {
      const key = typeof shapeRaw === "string" ? shapeRaw.trim() : "";
      shape = SHAPE_ALIAS133[key] ?? SHAPE_ALIAS133[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!shape)
        bad(`unknown shape ${safeEcho(shapeRaw)} — supported: ${Object.entries(SHAPES133).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (basic 长方体/圆柱/圆锥/球/四棱锥 are geometry_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.every((n) => dims.includes(n));
      const only = (...ns: string[]) => dims.length === ns.length && has(...ns);
      const subset = (ns: string[]) => dims.every((n) => ns.includes(n));
      if (only("semiA", "semiB", "semiC")) shape = "ellipsoid";
      else if (only("majorRadius", "minorRadius")) shape = "torus";
      else if (subset(["sphereRadius", "capHeight", "capBaseRadius"])
        && has("capHeight") && (has("sphereRadius") || has("capBaseRadius")))
        shape = "spherical_cap";
      else if (subset(["lowerRadius", "lowerDiameter", "upperRadius", "upperDiameter", "height"])
        && has("height")
        && (has("lowerRadius") || has("lowerDiameter"))
        && (has("upperRadius") || has("upperDiameter")))
        shape = "frustum_cone";
      else if (only("lowerSide", "upperSide", "height")) shape = "square_frustum";
      else if (only("sides", "side", "height")) shape = "regular_prism";
      else if (only("a", "b", "c", "length")) shape = "triangular_prism";
      else if (subset(["radius", "diameter", "angle", "chord"])
        && has("angle") && (has("radius") || has("diameter")))
        shape = "circular_segment";
      if (!shape)
        bad(`solid_calc needs shape （图形，如 圆台/正棱柱/半球/球冠/弓形/圆环体/椭球） — the given fields (${dims.join(", ") || "none"}) do not name one solid unambiguously (radius alone could be 半球 or 弓形）; nothing was done`);
      shapeNote = `（未指定 shape，按字段推断为${SHAPES133[shape!]!.zh}）`;
    }
    const def = SHAPES133[shape!]!;

    /* unrelated known fields for this shape */
    toolOnlyFields(present, def.fields, `shape=${shape} (${def.zh})`, "shape", ["shape", "unit"]);

    /* unit: field > first written suffix > 米 (stated) */
    const unitRaw = field("unit");
    const { U, unitNote, converted, rawDim, dim, has } = toolDimsParse(
      field, def.fields, unitRaw,
      { angleDegrees: true, dedupeConverted: true, unitEcho: safeEcho });
    const need = (...names: string[]) => {
      for (const n of names)
        if (!has(n)) bad(`shape=${shape} (${def.zh}) needs ${n}; nothing was done`);
    };
    /* radius/diameter pair: either or both, both must agree d=2r */
    const pairOf = (rName: string, dName: string, label: string): number => {
      if (!has(rName) && !has(dName))
        bad(`shape=${shape} (${def.zh}) needs ${rName} or ${dName} (${label}); nothing was done`);
      if (has(rName) && has(dName)) {
        const r = dim(rName), d = dim(dName);
        if (Math.abs(d - 2 * r) > 1e-9 * Math.max(d, 2 * r))
          bad(`${rName} ${fmt133(r)}${U} and ${dName} ${fmt133(d)}${U} disagree (diameter must be 2×radius); send one — nothing was done`);
        return r;
      }
      return has(rName) ? dim(rName) : dim(dName) / 2;
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { shape, unit: U };
    const put = (key: string, label: string, value: number, unitLabel: string) => {
      if (!Number.isFinite(value)) bad(`result overflow for ${def.zh}; dimensions too large — nothing was done`);
      details[key] = value;
      lines.push(`${label}：${fmt133(value)} ${unitLabel}`);
    };
    const L = U, A2 = `${U}²`, V3 = `${U}³`;

    switch (shape) {
      case "frustum_cone": {
        const R = pairOf("lowerRadius", "lowerDiameter", "下底半径");
        const r = pairOf("upperRadius", "upperDiameter", "上底半径");
        need("height");
        const h = dim("height");
        const slant = Math.hypot(h, R - r);
        put("volume", "体积（πh(R²+Rr+r²)/3）", (Math.PI * h * (R * R + R * r + r * r)) / 3, V3);
        put("slantHeight", "母线长", slant, L);
        put("lateralArea", "侧面积（π(R+r)×母线）", Math.PI * (R + r) * slant, A2);
        put("surfaceArea", "表面积（含上下两底）",
          Math.PI * (R + r) * slant + Math.PI * R * R + Math.PI * r * r, A2);
        put("lowerBaseArea", "下底面积", Math.PI * R * R, A2);
        put("upperBaseArea", "上底面积", Math.PI * r * r, A2);
        if (R === r) lines.push("（上下底半径相等，这其实是圆柱，公式退化一致）");
        else if (r > R) lines.push("（上底半径大于下底，按给的上下方向算；体积/侧面积与互换上下相同）");
        break;
      }
      case "square_frustum": {
        need("lowerSide", "upperSide", "height");
        const A = dim("lowerSide"), B = dim("upperSide"), h = dim("height");
        const slant = Math.hypot(h, (A - B) / 2);
        put("volume", "体积（h(下底面积+上底面积+√两者乘积）/3）",
          (h * (A * A + B * B + A * B)) / 3, V3);
        put("slantHeight", "斜高（侧面梯形的高）", slant, L);
        put("lateralArea", "侧面积（四个侧面）", 2 * (A + B) * slant, A2);
        put("surfaceArea", "表面积（含上下两底）", 2 * (A + B) * slant + A * A + B * B, A2);
        if (A === B) lines.push("（上下底边长相等，这其实是正四棱柱，公式退化一致）");
        else if (B > A) lines.push("（上底边长大于下底，按给的上下方向算；体积/侧面积与互换上下相同）");
        break;
      }
      case "regular_prism": {
        need("sides", "side", "height");
        const n = rawDim.get("sides")!.value;
        if (!Number.isInteger(n) || n < 3 || n > 1000)
          bad(`sides must be an integer 3-1000, got ${fmt133(n)}; nothing was done`);
        const s = dim("side"), h = dim("height");
        const baseArea = (n * s * s) / (4 * Math.tan(Math.PI / n));
        put("baseArea", `底面积（正${n}边形）`, baseArea, A2);
        put("volume", "体积（底面积×高）", baseArea * h, V3);
        put("lateralArea", "侧面积（底面周长×高）", n * s * h, A2);
        put("surfaceArea", "表面积（含两底）", n * s * h + 2 * baseArea, A2);
        put("circumradius", "底面外接圆半径", s / (2 * Math.sin(Math.PI / n)), L);
        put("inradius", "底面边心距", s / (2 * Math.tan(Math.PI / n)), L);
        break;
      }
      case "triangular_prism": {
        need("a", "b", "c", "length");
        const [x, y, z] = [dim("a"), dim("b"), dim("c")];
        const len = dim("length");
        const sorted = [x, y, z].sort((p, q) => p - q) as [number, number, number];
        if (sorted[0] + sorted[1] <= sorted[2])
          bad(`sides ${fmt133(x)}, ${fmt133(y)}, ${fmt133(z)} cannot form a triangle (two shorter sides must sum to more than the longest); nothing was done`);
        const sp = (x + y + z) / 2;
        const baseArea = Math.sqrt(sp * (sp - x) * (sp - y) * (sp - z));
        put("baseArea", "底面积（三角形，海伦公式）", baseArea, A2);
        put("volume", "体积（底面积×柱长）", baseArea * len, V3);
        put("lateralArea", "侧面积（底面周长×柱长）", (x + y + z) * len, A2);
        put("surfaceArea", "表面积（含两底）", (x + y + z) * len + 2 * baseArea, A2);
        lines.push("（柱长 length 指两三角形底面之间的距离，侧棱与底面垂直的直三棱柱）");
        break;
      }
      case "hemisphere": {
        const r = pairOf("radius", "diameter", "半径");
        put("radius", "半径", r, L);
        put("volume", "体积（2π r³/3）", (2 / 3) * Math.PI * r ** 3, V3);
        put("curvedArea", "曲面面积（2π r²）", 2 * Math.PI * r * r, A2);
        put("baseArea", "底圆面积", Math.PI * r * r, A2);
        put("surfaceArea", "表面积（含底圆）", 3 * Math.PI * r * r, A2);
        break;
      }
      case "spherical_cap": {
        need("capHeight");
        const h = dim("capHeight");
        let R: number, baseR: number;
        if (has("sphereRadius") && has("capBaseRadius")) {
          R = dim("sphereRadius"); baseR = dim("capBaseRadius");
          if (h > 2 * R)
            bad(`capHeight ${fmt133(h)}${U} cannot exceed the sphere diameter ${fmt133(2 * R)}${U}; nothing was done`);
          const expectSq = h * (2 * R - h);
          if (Math.abs(baseR * baseR - expectSq) > 0.01 * Math.max(baseR * baseR, expectSq))
            bad(`sphereRadius ${fmt133(R)}${U}, capHeight ${fmt133(h)}${U} and capBaseRadius ${fmt133(baseR)}${U} disagree (capBaseRadius² must equal capHeight×(2×sphereRadius−capHeight), within 1%); send any two — nothing was done`);
        } else if (has("sphereRadius")) {
          R = dim("sphereRadius");
          if (h > 2 * R)
            bad(`capHeight ${fmt133(h)}${U} cannot exceed the sphere diameter ${fmt133(2 * R)}${U}; nothing was done`);
          baseR = Math.sqrt(h * (2 * R - h));
        } else if (has("capBaseRadius")) {
          baseR = dim("capBaseRadius");
          R = (baseR * baseR + h * h) / (2 * h);
        } else {
          bad("shape=spherical_cap （球冠） needs capHeight plus sphereRadius or capBaseRadius; nothing was done");
        }
        put("sphereRadius", "母球半径", R!, L);
        put("capBaseRadius", "冠底圆半径", baseR!, L);
        put("volume", "体积（πh²(R−h/3)）", Math.PI * h * h * (R! - h / 3), V3);
        put("curvedArea", "曲面面积（2πRh）", 2 * Math.PI * R! * h, A2);
        put("baseArea", "冠底圆面积", Math.PI * baseR! * baseR!, A2);
        put("surfaceArea", "表面积（含冠底圆）",
          2 * Math.PI * R! * h + Math.PI * baseR! * baseR!, A2);
        if (h === 2 * R!) lines.push("（冠高等于母球直径，这其实是整个球）");
        else if (h > R!) lines.push("（冠高大于母球半径，这是超过半球的大球冠）");
        break;
      }
      case "circular_segment": {
        const r = pairOf("radius", "diameter", "半径");
        if (!has("angle"))
          bad("shape=circular_segment （弓形） needs angle （圆心角，度） — radius+chord alone has two segments （劣弓/优弓）, not guessed; nothing was done");
        const angle = rawDim.get("angle")!.value;
        if (angle <= 0 || angle >= 360)
          bad(`angle must be > 0 and < 360 degrees for a segment (360 is the whole circle, geometry_calc), got ${fmt133(angle)}; nothing was done`);
        const theta = (angle * Math.PI) / 180;
        const chord = 2 * r * Math.sin(theta / 2);
        if (has("chord")) {
          const given = dim("chord");
          if (Math.abs(given - chord) > 0.01 * Math.max(given, chord))
            bad(`chord ${fmt133(given)}${U} disagrees with radius ${fmt133(r)}${U} and angle ${fmt133(angle)}° (chord should be about ${fmt133(chord)}${U}, within 1%); send radius+angle — nothing was done`);
        }
        put("area", "弓形面积（r²(θ−sinθ)/2，θ 为弧度）",
          (r * r * (theta - Math.sin(theta))) / 2, A2);
        put("arcLength", "弧长", r * theta, L);
        put("chord", "弦长", chord, L);
        put("sagitta", "弓高（矢高）", r * (1 - Math.cos(theta / 2)), L);
        put("perimeter", "弓形周长（弧+弦）", r * theta + chord, L);
        if (angle > 180) lines.push("（圆心角大于 180°，这是优弓形，面积大于半圆）");
        else if (angle === 180) lines.push("（圆心角 180°，这正好是半圆）");
        break;
      }
      case "torus": {
        need("majorRadius", "minorRadius");
        const R = dim("majorRadius"), r = dim("minorRadius");
        if (R < r)
          bad(`majorRadius ${fmt133(R)}${U} is smaller than minorRadius ${fmt133(r)}${U} — that is a self-intersecting spindle torus, not covered; nothing was done`);
        put("volume", "体积（2π²Rr²）", 2 * Math.PI * Math.PI * R * r * r, V3);
        put("surfaceArea", "表面积（4π²Rr）", 4 * Math.PI * Math.PI * R * r, A2);
        put("outerDiameter", "外径（2(R+r)）", 2 * (R + r), L);
        put("innerDiameter", "内径/孔径（2(R−r)）", 2 * (R - r), L);
        lines.push("（环半径 majorRadius 指环心到管截面圆心的距离，管半径 minorRadius 指截面圆半径）");
        if (R === r) lines.push("（环半径等于管半径，中间孔正好闭合）");
        break;
      }
      case "ellipsoid": {
        need("semiA", "semiB", "semiC");
        const A = dim("semiA"), B = dim("semiB"), C = dim("semiC");
        put("volume", "体积（4πabc/3）", (4 / 3) * Math.PI * A * B * C, V3);
        const p = 1.6075;
        const surf = 4 * Math.PI
          * (((A * B) ** p + (A * C) ** p + (B * C) ** p) / 3) ** (1 / p);
        put("surfaceAreaApprox", "表面积（Knud Thomsen 近似）", surf, A2);
        lines.push("（椭球表面积没有初等闭式，上为 Knud Thomsen 近似值，误差约 1% 内；体积是精确式。半轴 a/b/c 顺序不影响结果）");
        break;
      }
    }

    const head = `${def.zh}${shapeNote}${unitNote}`
      + `${converted.length ? `（已换算：${converted.join("；")}）` : ""}：`;
    const footer = "（尺寸同单位、结果单位随之平方/立方；长方体/圆柱/圆锥/球/四棱锥与平面图形用 geometry_calc，"
      + "单位换算本身用 convert_units，纯算式用 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "solid_calc",
    description: "Deterministic solid geometry beyond geometry_calc — never recall formulas or do pi arithmetic in your head （立体几何 圆台 正四棱台 棱台 正棱柱 三棱柱 半球 球冠 弓形 圆环体 椭球 体积 表面积 侧面积 母线）. shape （图形）: frustum_cone 圆台 lowerRadius 下底半径 + upperRadius 上底半径 (or lowerDiameter/upperDiameter) + height 高 -> volume, slant 母线， lateral/surface area; square_frustum 正四棱台 lowerSide 下底边长 + upperSide 上底边长 + height; regular_prism 正棱柱 sides 边数 + side 边长 + height; triangular_prism 三棱柱 a+b+c （底面三角形三边） + length 柱长； hemisphere 半球 radius 半径/diameter 直径； spherical_cap 球冠 capHeight 冠高 + sphereRadius 球半径 or capBaseRadius 冠底半径 (all three consistency-checked 1%); circular_segment 弓形 radius + angle 圆心角度 (+chord 弦长 checked 1%; radius+chord without angle refuses — two segments); torus 圆环体 majorRadius 环半径（环心到管心） + minorRadius 管半径 (major<minor refuses, spindle); ellipsoid 椭球 semiA/semiB/semiC 三半轴 -> exact volume, surface is Knud Thomsen approximation labelled 近似. unit mm/cm/m/km/in/ft/yd (default: the unit written on a dimension like \"30cm\", else metres — stated); dimensions may carry their own suffix and are converted, stated. Missing shape is inferred only from an unambiguous field set, stated (radius alone refuses). Basic 长方体/圆柱/圆锥/球/四棱锥 and plane shapes are geometry_calc; unit conversion alone is convert_units; plain arithmetic is math_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC133).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            shape: "solid name, e.g. 圆台/正棱柱/半球/球冠/弓形/圆环体/椭球 or frustum_cone/regular_prism/hemisphere/spherical_cap/circular_segment/torus/ellipsoid (inferred from fields only when unambiguous)",
            unit: "mm/cm/m/km/in/ft/yd （毫米/厘米/米/千米/英寸/英尺/码）; default: suffix written on a dimension, else m",
            lowerRadius: "frustum lower base radius （下底半径）",
            lowerDiameter: "frustum lower base diameter （下底直径）",
            upperRadius: "frustum upper base radius （上底半径）",
            upperDiameter: "frustum upper base diameter （上底直径）",
            height: "height （高）",
            lowerSide: "square frustum lower base side （下底边长）",
            upperSide: "square frustum upper base side （上底边长）",
            sides: "regular prism base side count 3-1000 （边数）",
            side: "regular prism base side length （边长）",
            a: "triangular prism base side a （边a)",
            b: "triangular prism base side b （边b)",
            c: "triangular prism base side c （边c)",
            length: "triangular prism length between the two triangular faces （柱长）",
            radius: "radius （半径， hemisphere/circular_segment)",
            diameter: "diameter （直径， hemisphere/circular_segment)",
            sphereRadius: "radius of the sphere the cap is cut from （球半径）",
            capHeight: "spherical cap height （冠高）",
            capBaseRadius: "spherical cap base circle radius （冠底半径）",
            angle: "circular segment central angle in degrees, 0-360 exclusive （圆心角）",
            chord: "circular segment chord length, consistency-checked （弦长）",
            majorRadius: "torus major radius, ring centre to tube centre （环半径）",
            minorRadius: "torus minor (tube) radius （管半径）",
            semiA: "ellipsoid semi-axis a （半轴a)",
            semiB: "ellipsoid semi-axis b （半轴b)",
            semiC: "ellipsoid semi-axis c （半轴c)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, solidCalc);
}
