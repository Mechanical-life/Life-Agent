// loop132 capability batch: chem_calc — deterministic chemistry
// arithmetic （化学 摩尔质量 相对分子质量 元素质量分数 物质的量
// 溶液浓度 稀释 pH 理想气体 实验式 分子式） — zero new
// dependencies, no credentials/cost/network, read-only (returns
// text, writes no file). Gap evidence: the 162-tool catalog converts
// bare units (convert_units) and does generic arithmetic
// (math_calc), but nothing knows an element table or a formula:
// "H2O 的摩尔质量多少" / "5.85g NaCl 是多少摩尔" / "1mol/L 稀释到
// 0.1mol/L 配 100mL 取多少原液" / "0.01mol/L 盐酸 pH 多少" /
// "C 40% H 6.7% O 53.3% 实验式是什么" all fall back to the model
// recalling atomic weights and doing the arithmetic in its head.
// Rules (stated in results): element symbols are case-sensitive
// (Co is cobalt, CO is carbon monoxide) and an element outside the
// built-in conventional-atomic-weight table refuses by symbol
// rather than guessing a weight; bare numbers read as g / mol / L /
// mol/L / kPa per field, stated, suffixed strings parse by suffix
// and an unknown suffix refuses; temperature must carry its unit
// (°C or K) because a bare 25 vs 298 is exactly the ambiguity that
// must not be guessed; over-determined inputs are consistency-
// checked (1%, pH 0.05) and conflicts refuse. pH covers strong
// acid/base only at 25 °C (Kw = 1e-14, water auto-ionisation
// included so 1e-8 mol/L HCl is pH about 6.98, not 8); weak
// acid/base needs Ka and refuses by name. Dilution states volumes
// are only approximately additive (make up to the mark). No
// reaction balancing, synthesis/preparation, solubility or lab
// safety advice. Unknown/credential-shaped/unrelated fields refuse
// by name (credential check via the D85 toolSpecGuard core, which
// reads the credential-field leaf), credential values never
// echoed, parameter errors never echo the raw string. Pick-not-
// type: no system-known candidate set (the user gives their own
// formula/values), nothing auto-filled or auto-run; a missing op
// is only inferred from an unambiguous field set and stated.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolFmtR2 as r2, toolSafeEcho, toolQtyParser, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt132(n: number): string { return toolFmtNum(n); }
/** 4-significant-digit display value. */
const sig = (n: number): string => fmt132(Number(n.toPrecision(4)));
/** Scientific display for very small/large counts and concentrations. */
const sci = (n: number): string => {
  if (n !== 0 && (Math.abs(n) < 1e-3 || Math.abs(n) >= 1e7)) {
    const [m, e] = n.toExponential(3).split("e") as [string, string];
    return `${fmt132(Number(m))}×10^${Number(e)}`;
  }
  return sig(n);
};

/* Conventional standard atomic weights (CIAAW), common elements.
   An element not in this table refuses by symbol, never guessed. */
const ATOMIC_WEIGHT132: Record<string, number> = {
  H: 1.008, He: 4.003, Li: 6.94, Be: 9.012, B: 10.81, C: 12.011,
  N: 14.007, O: 15.999, F: 18.998, Ne: 20.180, Na: 22.990,
  Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06,
  Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078, Sc: 44.956,
  Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845,
  Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Ga: 69.723,
  Ge: 72.630, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798,
  Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224, Nb: 92.906,
  Mo: 95.95, Ru: 101.07, Rh: 102.91, Pd: 106.42, Ag: 107.868,
  Cd: 112.41, In: 114.818, Sn: 118.71, Sb: 121.760, Te: 127.60,
  I: 126.904, Xe: 131.293, Cs: 132.905, Ba: 137.327, La: 138.905,
  Ce: 140.116, Nd: 144.242, Sm: 150.36, Eu: 151.964, Gd: 157.25,
  Tb: 158.925, Dy: 162.50, Ho: 164.930, Er: 167.259, Yb: 173.045,
  Lu: 174.967, Hf: 178.49, Ta: 180.948, W: 183.84, Re: 186.207,
  Os: 190.23, Ir: 192.217, Pt: 195.084, Au: 196.967, Hg: 200.592,
  Tl: 204.38, Pb: 207.2, Bi: 208.980, Th: 232.038, U: 238.029,
};
const AVOGADRO132 = 6.02214076e23; // exact, per mol
const GAS_R132 = 8.31446261815324; // J/(mol·K)
const KW132 = 1e-14; // 25 °C

interface OpDef132 { zh: string; fields: string[] }
const OPS132: Record<string, OpDef132> = {
  molar_mass: { zh: "摩尔质量", fields: ["formula"] },
  amount: { zh: "物质的量换算", fields: ["formula", "mass", "moles", "particles"] },
  concentration: {
    zh: "溶液浓度",
    fields: ["formula", "mass", "moles", "volume", "concentration"],
  },
  dilution: {
    zh: "稀释",
    fields: ["stockConcentration", "targetConcentration",
      "stockVolume", "targetVolume"],
  },
  ph: { zh: "pH", fields: ["kind", "concentration", "ph"] },
  gas: { zh: "理想气体", fields: ["pressure", "volume", "moles", "temperature"] },
  empirical: {
    zh: "实验式与分子式",
    fields: ["compositionPercent", "elementMasses", "molarMass"],
  },
};
const OP_ALIAS132: Record<string, string> = {
  molar_mass: "molar_mass", "摩尔质量": "molar_mass",
  "相对分子质量": "molar_mass", "分子量": "molar_mass",
  amount: "amount", "物质的量": "amount", "物质的量换算": "amount",
  concentration: "concentration", "浓度": "concentration",
  "溶液浓度": "concentration", "摩尔浓度": "concentration",
  dilution: "dilution", "稀释": "dilution", "配制": "dilution",
  ph: "ph", "酸碱度": "ph",
  gas: "gas", ideal_gas: "gas", "理想气体": "gas", "气体": "gas",
  empirical: "empirical", empirical_formula: "empirical",
  "实验式": "empirical", "分子式": "empirical", "最简式": "empirical",
};

const SPEC132: Record<string, string[]> = {
  op: ["op", "操作", "类型", "mode_op"],
  formula: ["formula", "化学式", "分子式"],
  mass: ["mass", "质量"],
  moles: ["moles", "物质的量", "摩尔数"],
  particles: ["particles", "粒子数", "分子数"],
  volume: ["volume", "体积", "溶液体积"],
  concentration: ["concentration", "浓度", "摩尔浓度"],
  stockConcentration: ["stockConcentration", "原液浓度", "母液浓度", "浓溶液浓度"],
  targetConcentration: ["targetConcentration", "目标浓度", "稀溶液浓度"],
  stockVolume: ["stockVolume", "原液体积", "取液体积", "取原液体积"],
  targetVolume: ["targetVolume", "目标体积", "定容体积", "配制体积"],
  kind: ["kind", "酸碱", "acidBase"],
  ph: ["ph", "pH", "PH", "酸碱度"],
  pressure: ["pressure", "压强", "压力", "气压"],
  temperature: ["temperature", "温度"],
  compositionPercent: ["compositionPercent", "元素质量分数", "质量百分比", "元素百分比"],
  elementMasses: ["elementMasses", "元素质量", "各元素质量"],
  molarMass: ["molarMass", "摩尔质量", "相对分子质量"],
};

/* ---------- quantity parsing (suffix units, bare stated) ---------- */
interface Dim132 {
  /** SI value of a bare number */
  bareMult: number;
  bareLabel: string;
  units: Record<string, number>;
  min: number;
  max: number;
  hint: string;
}
const DIMS132: Record<string, Dim132> = {
  g: {
    bareMult: 1, bareLabel: "g",
    units: {
      "µg": 1e-6, "μg": 1e-6, "ug": 1e-6, "微克": 1e-6,
      "mg": 1e-3, "毫克": 1e-3, "g": 1, "克": 1,
      "kg": 1e3, "千克": 1e3, "公斤": 1e3, "t": 1e6, "吨": 1e6,
    },
    min: 1e-12, max: 1e12, hint: 'like 5.85, "500mg" or "1kg"',
  },
  mol: {
    bareMult: 1, bareLabel: "mol",
    units: {
      "nmol": 1e-9, "µmol": 1e-6, "μmol": 1e-6, "umol": 1e-6, "微摩尔": 1e-6,
      "mmol": 1e-3, "毫摩尔": 1e-3, "mol": 1, "摩尔": 1, "kmol": 1e3,
    },
    min: 1e-18, max: 1e12, hint: 'like 0.1, "50mmol" or "2mol"',
  },
  count: {
    bareMult: 1, bareLabel: "个",
    units: { "个": 1, "万": 1e4, "亿": 1e8 },
    min: 1, max: 1e40, hint: 'like 6.02e23 or "3.01e23个"',
  },
  L: {
    bareMult: 1, bareLabel: "L",
    units: {
      "µL": 1e-6, "μL": 1e-6, "uL": 1e-6, "微升": 1e-6,
      "mL": 1e-3, "ml": 1e-3, "毫升": 1e-3, "L": 1, "l": 1, "升": 1,
      "cm3": 1e-3, "cm³": 1e-3, "m3": 1e3, "m³": 1e3, "立方米": 1e3,
    },
    min: 1e-12, max: 1e12, hint: 'like 0.5, "500mL" or "2L"',
  },
  molL: {
    bareMult: 1, bareLabel: "mol/L",
    units: {
      "nmol/L": 1e-9, "µmol/L": 1e-6, "μmol/L": 1e-6, "umol/L": 1e-6,
      "µM": 1e-6, "μM": 1e-6, "uM": 1e-6,
      "mmol/L": 1e-3, "mM": 1e-3, "mol/L": 1, "mol/l": 1, "M": 1,
    },
    min: 1e-18, max: 1e3, hint: 'like 0.1, "0.1mol/L", "0.1M" or "50mmol/L"',
  },
  Pa: {
    bareMult: 1e3, bareLabel: "kPa",
    units: {
      "Pa": 1, "pa": 1, "kPa": 1e3, "MPa": 1e6,
      "atm": 101325, "标准大气压": 101325, "bar": 1e5,
      "mmHg": 133.322, "torr": 133.322,
    },
    min: 1e-3, max: 1e10, hint: 'like 101.325 (bare = kPa), "1atm" or "100kPa"',
  },
  gmol: {
    bareMult: 1, bareLabel: "g/mol",
    units: { "g/mol": 1 },
    min: 1, max: 1e7, hint: 'like 180 or "180g/mol"',
  },
};
const fmtMass132 = (g: number): string =>
  g >= 1000 ? `${sig(g / 1000)} kg` : g >= 1 ? `${sig(g)} g`
    : g >= 1e-3 ? `${sig(g * 1e3)} mg` : `${sci(g)} g`;
const fmtVol132 = (l: number): string =>
  l >= 1 ? `${sig(l)} L` : l >= 1e-3 ? `${sig(l * 1e3)} mL`
    : `${sig(l * 1e6)} µL`;
const fmtConc132 = (c: number): string =>
  c >= 0.01 ? `${sig(c)} mol/L` : `${sci(c)} mol/L`;

/* ---------- formula parsing ---------- */
interface Formula132 {
  counts: Map<string, number>;
  molarMass: number;
  normalized: string;
  chargeNote: string;
  hydrateNote: string;
  coefficient: number;
}
const SUBSCRIPT132: Record<string, string> = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
};

export function registerCapability132Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const chemCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC132, "chem_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC132, name, "chem_calc", "json");
    const present = Object.keys(SPEC132).filter((n) => field(n) !== undefined);
    const has = (n: string) => present.includes(n);
    const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS132[key] ?? OP_ALIAS132[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS132).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      if (has("compositionPercent") || has("elementMasses")) op = "empirical";
      else if (has("stockConcentration") || has("targetConcentration")
        || has("stockVolume") || has("targetVolume")) op = "dilution";
      else if (has("ph") || has("kind")) op = "ph";
      else if (has("pressure") || has("temperature")) op = "gas";
      else if (has("volume") && (has("formula") || has("mass")
        || has("moles") || has("concentration"))) op = "concentration";
      else if (has("formula") && !has("mass") && !has("moles")
        && !has("particles")) op = "molar_mass";
      else if (has("mass") || has("moles") || has("particles")) op = "amount";
      if (!op)
        bad(`chem_calc needs op （操作，如 摩尔质量/物质的量换算/溶液浓度/稀释/pH/理想气体/实验式） — the given fields (${present.join(", ") || "none"}) do not name one op unambiguously (concentration or volume alone could be several); nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS132[op!]!.zh}）`;
    }
    const def = OPS132[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op");

    /* ---- parsers; raw strings never echoed ---- */
    const { parseQty, qty } = toolQtyParser(field, DIMS132, { exponent: true, ambiguous: false });
    const parseFormula = (v: unknown): Formula132 => {
      if (typeof v !== "string" || v.trim() === "" || v.length > 200)
        bad(`formula must be a chemical formula string like "H2O", "Ca(OH)2" or "CuSO4·5H2O" (element symbols, case-sensitive), got ${showVal(v)}; nothing was done`);
      let s = (v as string).replace(/\s+/g, "")
        .replace(/[₀-₉]/g, (c) => SUBSCRIPT132[c]!)
        .replace(/⁺/g, "+").replace(/⁻/g, "-");
      if (/^\[/.test(s) && /\d[A-Z]/.test(s))
        bad("isotope notation like [13C] is not covered — give the ordinary formula; nothing was done");
      let chargeNote = "";
      const singleIon = /^([A-Z][a-z]?)(\d+)([+-])$/.exec(s);
      const caretCharge = /\^(\d*)([+-])$/.exec(s);
      if (singleIon && singleIon[1]! in ATOMIC_WEIGHT132) {
        chargeNote = `（按 ${singleIon[1]}${singleIon[2]}${singleIon[3]} 离子计，电荷对质量的影响忽略）`;
        s = singleIon[1]!;
      } else if (caretCharge) {
        chargeNote = "（带电荷的离子式，电荷对质量的影响忽略）";
        s = s.slice(0, caretCharge.index);
      } else if (/[+-]$/.test(s)) {
        chargeNote = "（带电荷的离子式，电荷对质量的影响忽略）";
        s = s.slice(0, -1);
      }
      const segments = s.split(/[·•.*]/);
      if (segments.some((x) => x === ""))
        bad(`formula is malformed around a hydrate dot — write it like "CuSO4·5H2O", got ${showVal(v)}; nothing was done`);
      const counts = new Map<string, number>();
      let coefficient = 1;
      const parseSegment = (seg: string, segIndex: number): void => {
        let i = 0;
        let mult = 1;
        const lead = /^\d+/.exec(seg);
        if (lead) {
          mult = Number(lead[0]);
          if (mult < 1 || mult > 10000)
            bad(`formula coefficient must be between 1 and 10000, got ${showVal(v)}; nothing was done`);
          i = lead[0].length;
          if (segIndex === 0 && segments.length === 1) coefficient = mult;
        }
        const readSubscript = (): number => {
          const num = /^\d+/.exec(seg.slice(i));
          const sub = num ? Number(num[0]) : 1;
          if (sub < 1 || sub > 10000)
            bad(`formula subscript must be between 1 and 10000, got ${showVal(v)}; nothing was done`);
          if (num) i += num[0].length;
          return sub;
        };
        const parseGroup = (depth: number): Map<string, number> => {
          if (depth > 10)
            bad(`formula brackets nest deeper than 10 levels, got ${showVal(v)}; nothing was done`);
          const local = new Map<string, number>();
          let items = 0;
          while (i < seg.length) {
            const ch = seg[i]!;
            if (ch === ")" || ch === "]" || ch === "}") break;
            if (ch === "(" || ch === "[" || ch === "{") {
              const close = ch === "(" ? ")" : ch === "[" ? "]" : "}";
              i++;
              const inner = parseGroup(depth + 1);
              if (inner.size === 0 || seg[i] !== close)
                bad(`formula has an empty or unclosed bracket group — check the brackets, got ${showVal(v)}; nothing was done`);
              i++;
              const gMult = readSubscript();
              for (const [el, n] of inner)
                local.set(el, (local.get(el) ?? 0) + n * gMult);
              items++;
              continue;
            }
            const elMatch = /^[A-Z][a-z]?/.exec(seg.slice(i));
            if (!elMatch)
              bad(`formula must use element symbols with a capital first letter (Co is cobalt, CO is carbon monoxide; lowercase or unknown characters are refused), got ${showVal(v)}; nothing was done`);
            const el = elMatch![0];
            if (!(el in ATOMIC_WEIGHT132))
              bad(`element ${safeEcho(el)} is not in this tool's built-in atomic-weight table, so its weight is not guessed — check the symbol's capitalisation (Co vs CO); nothing was done`);
            i += el.length;
            const sub = readSubscript();
            local.set(el, (local.get(el) ?? 0) + sub);
            items++;
          }
          if (items === 0 && depth === 0)
            bad(`formula has an empty part, got ${showVal(v)}; nothing was done`);
          return local;
        };
        const segCounts = parseGroup(0);
        if (i !== seg.length)
          bad(`formula has an unmatched closing bracket, got ${showVal(v)}; nothing was done`);
        for (const [el, n] of segCounts)
          counts.set(el, (counts.get(el) ?? 0) + n * mult);
      };
      segments.forEach((seg, idx) => parseSegment(seg, idx));
      let totalAtoms = 0;
      let molarMass = 0;
      for (const [el, n] of counts) {
        totalAtoms += n;
        molarMass += n * ATOMIC_WEIGHT132[el]!;
      }
      if (totalAtoms > 1e6 || !Number.isFinite(molarMass))
        bad(`formula is too large (over 1000000 atoms in total), got ${showVal(v)}; nothing was done`);
      return {
        counts, molarMass, normalized: s, chargeNote,
        hydrateNote: segments.length > 1
          ? "（结晶水按化学式一并计入）" : "",
        coefficient,
      };
    };
    const formulaField = (): Formula132 | undefined => {
      const v = field("formula");
      return v === undefined ? undefined : parseFormula(v);
    };
    const consistent = (name: string, given: number, calc: number,
      fmt: (n: number) => string): void => {
      if (Math.abs(given - calc) / calc > 0.01)
        bad(`the given values disagree: ${name}=${fmt(given)} but the others give ${fmt(calc)} (over 1% apart) — send consistent values; nothing was done`);
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const disclaimer = "（原子量用常规标准原子量近似，同位素组成不同会有小差异；"
      + "不做反应配平/合成制备/溶解度判断，实际操作安全请按规范）";

    switch (op) {
      case "molar_mass": {
        const f = formulaField();
        if (!f)
          bad("molar_mass needs formula （化学式，如 H2O、Ca(OH)2、CuSO4·5H2O）; nothing was done");
        const perUnit = f!.molarMass / f!.coefficient;
        lines.push(`${f!.normalized}${f!.chargeNote}${f!.hydrateNote}：摩尔质量约 ${fmt132(f!.molarMass)} g/mol`
          + `${f!.coefficient > 1 ? `（按 ${f!.coefficient} 个化学式单位计，单个约 ${fmt132(perUnit)} g/mol）` : ""}`
          + `，相对分子质量数值相同（无单位）。`);
        const parts = [...f!.counts.entries()]
          .map(([el, n]) => ({ el, n, mass: n * ATOMIC_WEIGHT132[el]! }))
          .sort((x, y) => y.mass - x.mass);
        lines.push("元素组成：" + parts.map((p) =>
          `${p.el}×${fmt132(p.n)}（${r2(p.mass / f!.molarMass * 100)}%）`)
          .join("、") + "。");
        details.formula = f!.normalized;
        details.molarMass = f!.molarMass;
        details.composition = Object.fromEntries(parts.map((p) => [p.el, {
          count: p.n, massPercent: p.mass / f!.molarMass * 100,
        }]));
        break;
      }
      case "amount": {
        const f = formulaField();
        const massQ = qty("mass", "g");
        const molesQ = qty("moles", "mol");
        const partQ = qty("particles", "count");
        if (!massQ && !molesQ && !partQ)
          bad("amount needs one of mass （质量） / moles （物质的量） / particles （粒子数）, plus formula （化学式） when mass is involved; nothing was done");
        if (massQ && !f)
          bad("mass cannot become moles without formula （化学式） — the molar mass is needed; give formula, or give moles/particles directly; nothing was done");
        let moles: number;
        if (molesQ) moles = molesQ.si;
        else if (massQ) moles = massQ.si / f!.molarMass;
        else moles = partQ!.si / AVOGADRO132;
        if (massQ && f)
          consistent("mass", massQ.si, moles * f.molarMass, fmtMass132);
        if (partQ)
          consistent("particles", partQ.si, moles * AVOGADRO132, sci);
        const notes = [massQ?.note, molesQ?.note, partQ?.note]
          .filter(Boolean).join("");
        lines.push(`${f ? `${f.normalized}（摩尔质量约 ${fmt132(f.molarMass)} g/mol）` : "（未给化学式，只在物质的量与粒子数之间换算）"}：`
          + `物质的量约 ${sci(moles)} mol，粒子数约 ${sci(moles * AVOGADRO132)} 个`
          + `${f ? `，质量约 ${fmtMass132(moles * f.molarMass)}` : ""}${notes}。`);
        lines.push("（粒子数按化学式单位/分子计，阿伏伽德罗常数取 6.02214076×10^23 /mol）");
        details.moles = moles;
        details.particles = moles * AVOGADRO132;
        if (f) {
          details.formula = f.normalized;
          details.molarMass = f.molarMass;
          details.massGrams = moles * f.molarMass;
        }
        break;
      }
      case "concentration": {
        const f = formulaField();
        const massQ = qty("mass", "g");
        const molesQ = qty("moles", "mol");
        const volQ = qty("volume", "L");
        const concQ = qty("concentration", "molL");
        let moles: number | undefined = molesQ?.si;
        if (moles === undefined && massQ && f)
          moles = massQ.si / f.molarMass;
        if (moles !== undefined && massQ && f)
          consistent("mass", massQ.si, moles * f.molarMass, fmtMass132);
        let volume: number | undefined = volQ?.si;
        let conc: number | undefined = concQ?.si;
        if (conc === undefined && moles !== undefined && volume !== undefined)
          conc = moles / volume;
        if (moles === undefined && conc !== undefined && volume !== undefined)
          moles = conc * volume;
        if (volume === undefined && moles !== undefined && conc !== undefined)
          volume = moles / conc;
        if (conc !== undefined && moles !== undefined && volume !== undefined)
          consistent("concentration", conc, moles / volume, fmtConc132);
        const notes = [massQ?.note, molesQ?.note, volQ?.note, concQ?.note]
          .filter(Boolean).join("");
        if (conc === undefined) {
          if (massQ && volume !== undefined && !f) {
            const gPerL = massQ.si / volume;
            lines.push(`质量 ${fmtMass132(massQ.si)}、溶液体积 ${fmtVol132(volume)}${notes}：质量浓度约 ${sig(gPerL)} g/L。`);
            lines.push("（未给化学式，不能换算成 mol/L；给 formula 即可）");
            details.massConcentrationGPerL = gPerL;
            details.volumeLiters = volume;
            break;
          }
          bad("concentration needs volume （溶液体积） plus one of concentration （浓度） / moles （物质的量） / mass+formula （质量+化学式）, or concentration plus moles/mass+formula to derive the volume; nothing was done");
        }
        const mass = f && moles !== undefined ? moles * f.molarMass
          : massQ?.si;
        lines.push(`${f ? `${f.normalized}（摩尔质量约 ${fmt132(f.molarMass)} g/mol）` : "（未给化学式）"}：`
          + `浓度约 ${fmtConc132(conc!)}`
          + `${volume !== undefined ? `，溶液体积 ${fmtVol132(volume)}` : ""}`
          + `${moles !== undefined ? `，物质的量约 ${sci(moles)} mol` : ""}`
          + `${mass !== undefined ? `，溶质质量约 ${fmtMass132(mass)}` : ""}`
          + `${mass !== undefined && volume !== undefined ? `，质量浓度约 ${sig(mass / volume)} g/L` : ""}${notes}。`);
        lines.push("（体积按溶液的定容体积计，不是溶剂体积；能不能溶、溶解度不在本计算内）");
        details.concentrationMolPerL = conc;
        if (volume !== undefined) details.volumeLiters = volume;
        if (moles !== undefined) details.moles = moles;
        if (mass !== undefined) details.massGrams = mass;
        if (f) { details.formula = f.normalized; details.molarMass = f.molarMass; }
        break;
      }
      case "dilution": {
        const c1Q = qty("stockConcentration", "molL");
        const c2Q = qty("targetConcentration", "molL");
        const v1Q = qty("stockVolume", "L");
        const v2Q = qty("targetVolume", "L");
        const given = [c1Q, c2Q, v1Q, v2Q].filter((x) => x !== undefined).length;
        if (given < 3)
          bad("dilution needs three of stockConcentration （原液浓度） / targetConcentration （目标浓度） / stockVolume （取原液体积） / targetVolume （定容体积） — C1V1=C2V2 derives the fourth; nothing was done");
        let c1: number, c2: number, v1: number, v2: number;
        if (c1Q && c2Q && v2Q) { c1 = c1Q.si; c2 = c2Q.si; v2 = v2Q.si; v1 = c2 * v2 / c1; }
        else if (c1Q && c2Q && v1Q) { c1 = c1Q.si; c2 = c2Q.si; v1 = v1Q.si; v2 = c1 * v1 / c2; }
        else if (c1Q && v1Q && v2Q) { c1 = c1Q.si; v1 = v1Q.si; v2 = v2Q.si; c2 = c1 * v1 / v2; }
        else { c2 = c2Q!.si; v1 = v1Q!.si; v2 = v2Q!.si; c1 = c2 * v2 / v1; }
        if (c2 > c1 * (1 + 1e-12))
          bad(`targetConcentration ${fmtConc132(c2)} is higher than stockConcentration ${fmtConc132(c1)} — dilution cannot concentrate a solution; nothing was done`);
        if (given === 4)
          consistent("stockVolume", v1Q!.si, c2 * v2 / c1, fmtVol132);
        const notes = [c1Q?.note, c2Q?.note, v1Q?.note, v2Q?.note]
          .filter(Boolean).join("");
        lines.push(`原液 ${fmtConc132(c1)} 稀释到 ${fmtConc132(c2)}、定容 ${fmtVol132(v2)}：取原液约 ${fmtVol132(v1)}，加溶剂约 ${fmtVol132(Math.max(0, v2 - v1))}${notes}。`);
        lines.push("（按 C1V1=C2V2 计；混合体积只是近似可加，实际应定容到刻度；浓酸稀释等操作安全不在本计算内）");
        details.stockConcentration = c1;
        details.targetConcentration = c2;
        details.stockVolumeLiters = v1;
        details.targetVolumeLiters = v2;
        details.solventVolumeLiters = Math.max(0, v2 - v1);
        break;
      }
      case "ph": {
        const kindRaw = field("kind");
        let kind: string | undefined;
        if (kindRaw !== undefined) {
          const k = typeof kindRaw === "string" ? kindRaw.trim() : "";
          if (/弱/.test(k))
            bad("weak acid/base （弱酸/弱碱） pH needs its Ka/Kb and is not covered — this tool does strong acid/base （强酸/强碱） only; nothing was done");
          kind = ({ acid: "acid", "强酸": "acid", "酸": "acid",
            base: "base", alkali: "base", "强碱": "base", "碱": "base",
          } as Record<string, string>)[k]
            ?? ({ acid: "acid", base: "base", alkali: "base" } as Record<string, string>)[k.toLowerCase()];
          if (!kind)
            bad(`kind must be acid 强酸 or base 强碱， got ${safeEcho(kindRaw)}; nothing was done`);
        }
        const concQ = qty("concentration", "molL");
        const phRaw = field("ph");
        let phGiven: number | undefined;
        if (phRaw !== undefined) {
          const n = typeof phRaw === "number" ? phRaw
            : typeof phRaw === "string"
              && /^-?\d+(?:\.\d+)?$/.test(phRaw.trim())
              ? Number(phRaw.trim()) : NaN;
          if (!Number.isFinite(n) || n < -2 || n > 16)
            bad(`ph must be a number between -2 and 16, got ${showVal(phRaw)}; nothing was done`);
          phGiven = n;
        }
        if (concQ && concQ.si > 20)
          bad(`concentration ${fmtConc132(concQ.si)} is above this tool's pH scope (<= 20 mol/L); nothing was done`);
        if (concQ && !kind)
          bad("ph from concentration needs kind acid 强酸 or base 强碱 — the same concentration gives opposite pH; nothing was done");
        if (!concQ && phGiven === undefined)
          bad("ph needs concentration （浓度） + kind （强酸/强碱）, or a ph value to convert; nothing was done");
        let h: number;
        let conc: number | undefined;
        if (concQ) {
          conc = concQ.si;
          // include water auto-ionisation: x = (C + sqrt(C^2 + 4Kw)) / 2
          const x = (conc + Math.sqrt(conc * conc + 4 * KW132)) / 2;
          h = kind === "acid" ? x : KW132 / x;
          const phCalc = -Math.log10(h);
          if (phGiven !== undefined && Math.abs(phCalc - phGiven) > 0.05)
            bad(`the given values disagree: ph=${r2(phGiven)} but ${kind === "acid" ? "强酸" : "强碱"} ${fmtConc132(conc)} gives pH about ${r2(phCalc)} (over 0.05 apart); nothing was done`);
        } else {
          h = Math.pow(10, -phGiven!);
          if (kind === "acid") {
            conc = h - KW132 / h;
            if (conc <= 0)
              bad(`pH ${r2(phGiven!)} is not acidic, so it cannot come from a strong acid alone at 25 °C; nothing was done`);
          } else if (kind === "base") {
            conc = KW132 / h - h;
            if (conc <= 0)
              bad(`pH ${r2(phGiven!)} is not alkaline, so it cannot come from a strong base alone at 25 °C; nothing was done`);
          }
        }
        const ph = -Math.log10(h);
        const oh = KW132 / h;
        const nature = ph < 6.99 ? "酸性" : ph > 7.01 ? "碱性" : "约中性";
        lines.push(`${kind ? `${kind === "acid" ? "强酸" : "强碱"}${conc !== undefined ? ` ${fmtConc132(conc)}` : ""}：` : ""}`
          + `pH 约 ${r2(ph)}（${nature}），[H+] 约 ${sci(h)} mol/L，[OH-] 约 ${sci(oh)} mol/L${concQ?.note ?? ""}。`);
        lines.push("（25 °C、Kw=1×10^-14、活度按浓度近似；只算强酸/强碱完全电离，弱酸弱碱需 Ka 不在本工具内；极稀时已计入水的自电离）");
        details.ph = ph;
        details.hydrogenConcentration = h;
        details.hydroxideConcentration = oh;
        if (kind) details.kind = kind;
        if (conc !== undefined) details.concentrationMolPerL = conc;
        break;
      }
      case "gas": {
        const pQ = qty("pressure", "Pa");
        const vQ = qty("volume", "L");
        const nQ = qty("moles", "mol");
        const tRaw = field("temperature");
        let tempK: number | undefined;
        let tempNote = "";
        if (tRaw !== undefined) {
          const m = typeof tRaw === "string"
            ? /^(-?\d+(?:\.\d+)?)\s*(°C|℃|摄氏度|K|开尔文)$/.exec(tRaw.trim())
            : null;
          if (!m)
            bad(`temperature must carry its unit, like "25°C" or "298.15K" — a bare number is refused rather than guessing Celsius vs Kelvin, got ${showVal(tRaw)}; nothing was done`);
          const val = Number(m![1]);
          tempK = /K|开尔文/.test(m![2]!) ? val : val + 273.15;
          if (!Number.isFinite(tempK) || tempK <= 0 || tempK > 20000)
            bad(`temperature must be above 0 K (above -273.15 °C) and at most 20000 K, got ${showVal(tRaw)}; nothing was done`);
          tempNote = `（${sig(tempK)} K = ${sig(tempK - 273.15)} °C）`;
        }
        const given = [pQ, vQ, nQ, tempK].filter((x) => x !== undefined).length;
        if (given < 3)
          bad("gas needs three of pressure （压强，裸数字按 kPa 计） / volume （体积） / moles （物质的量） / temperature （温度，须带 °C 或 K) — PV=nRT derives the fourth; nothing was done");
        let P: number, V: number, n: number, T: number; // Pa, L, mol, K
        if (pQ && vQ && nQ) { P = pQ.si; V = vQ.si; n = nQ.si; T = P * (V / 1000) / (n * GAS_R132); }
        else if (pQ && vQ && tempK !== undefined) { P = pQ.si; V = vQ.si; T = tempK; n = P * (V / 1000) / (GAS_R132 * T); }
        else if (pQ && nQ && tempK !== undefined) { P = pQ.si; n = nQ.si; T = tempK; V = n * GAS_R132 * T / P * 1000; }
        else { V = vQ!.si; n = nQ!.si; T = tempK!; P = n * GAS_R132 * T / (V / 1000); }
        if (T! <= 0 || T! > 20000)
          bad(`the derived temperature ${sig(T!)} K is outside the covered range (0-20000 K); nothing was done`);
        if (given === 4)
          consistent("pressure", pQ!.si, n! * GAS_R132 * T! / (V! / 1000),
            (x) => `${sig(x / 1000)} kPa`);
        const notes = [pQ?.note, vQ?.note, nQ?.note].filter(Boolean).join("");
        lines.push(`压强约 ${sig(P! / 1000)} kPa（${sig(P! / 101325)} atm）、体积 ${fmtVol132(V!)}、物质的量约 ${sci(n!)} mol、温度 ${sig(T!)} K（${sig(T! - 273.15)} °C）${tempNote}${notes}。`);
        lines.push(`该条件下气体摩尔体积约 ${sig(V! / n!)} L/mol（按 PV=nRT 理想气体计${P! > 1e7 ? "；压强较高，真实气体偏差可能明显" : "，高压/低温下真实气体会有偏差"}；条件已明示，不默认套 STP）`);
        details.pressurePa = P!;
        details.volumeLiters = V!;
        details.moles = n!;
        details.temperatureK = T!;
        details.molarVolumeLPerMol = V! / n!;
        break;
      }
      case "empirical": {
        const pctRaw = field("compositionPercent");
        const massRaw = field("elementMasses");
        if (pctRaw !== undefined && massRaw !== undefined)
          bad("empirical takes either compositionPercent （元素质量百分比） or elementMasses （各元素质量）, not both; nothing was done");
        if (pctRaw === undefined && massRaw === undefined)
          bad("empirical needs compositionPercent （如 {\"C\":40,\"H\":6.7,\"O\":53.3} 或 \"C 40%, H 6.7%, O 53.3%\") or elementMasses （各元素质量）; molarMass 摩尔质量 optional for the molecular formula; nothing was done");
        const raw = pctRaw ?? massRaw;
        const entries: [string, number][] = [];
        const pushEntry = (el: string, val: unknown): void => {
          if (!(el in ATOMIC_WEIGHT132))
            bad(`element ${safeEcho(el)} is not in this tool's built-in atomic-weight table, so its weight is not guessed — check the symbol's capitalisation (Co vs CO); nothing was done`);
          const num = typeof val === "number" ? val
            : typeof val === "string"
              && /^\d+(?:\.\d+)?\s*%?$/.test(val.trim())
              ? Number(val.trim().replace("%", "")) : NaN;
          if (!Number.isFinite(num) || num <= 0 || num > 1e9)
            bad(`the amount for element ${el} must be a positive number, got ${showVal(val)}; nothing was done`);
          if (entries.some(([e]) => e === el))
            bad(`element ${el} is given twice — combine it into one entry; nothing was done`);
          entries.push([el, num]);
        };
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          for (const [el, val] of Object.entries(raw as Record<string, unknown>))
            pushEntry(el.trim(), val);
        } else if (typeof raw === "string") {
          for (const part of raw.split(/[,，、;；]+/).map((x) => x.trim()).filter(Boolean)) {
            const m = /^([A-Z][a-z]?)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%?$/.exec(part);
            if (!m)
              bad(`composition entries must look like "C 40%" or "C:40" per element, got ${showVal(raw)}; nothing was done`);
            pushEntry(m![1]!, Number(m![2]));
          }
        } else {
          bad(`compositionPercent/elementMasses must be an object like {"C":40,"H":6.7,"O":53.3} or a string like "C 40%, H 6.7%, O 53.3%", got ${showVal(raw)}; nothing was done`);
        }
        if (entries.length < 2 || entries.length > 12)
          bad(`empirical needs 2 to 12 elements, got ${entries.length}; nothing was done`);
        let sumNote = "";
        if (pctRaw !== undefined) {
          const sum = entries.reduce((s, [, v]) => s + v, 0);
          if (sum < 90 || sum > 110)
            bad(`the percentages add up to ${sig(sum)}%, not about 100% — if these are masses in grams, use elementMasses instead; nothing was done`);
          if (Math.abs(sum - 100) > 0.5)
            sumNote = `（百分比合计 ${sig(sum)}%，已按比例归一）`;
        }
        const ratios = entries.map(([el, v]) => ({
          el, ratio: v / ATOMIC_WEIGHT132[el]!,
        }));
        const minRatio = Math.min(...ratios.map((x) => x.ratio));
        // smallest multiplier first: a large multiplier can force
        // almost any percentages near whole numbers, which would
        // invent a formula the data does not support
        let bestMult = 0;
        for (let mult = 1; mult <= 12 && !bestMult; mult++) {
          const dev = Math.max(...ratios.map((x) => {
            const scaled = x.ratio / minRatio * mult;
            return Math.abs(scaled - Math.round(scaled));
          }));
          if (dev <= 0.05) bestMult = mult;
        }
        if (!bestMult)
          bad("the element ratios do not come out near whole numbers (within 0.05) for any multiplier up to 12 — check the percentages/masses; nothing was done");
        const empCounts = new Map(ratios.map((x) => [
          x.el, Math.round(x.ratio / minRatio * bestMult),
        ]));
        if ([...empCounts.values()].some((n) => n < 1 || n > 60))
          bad("the derived atom counts are out of the covered range (1-60 per element); nothing was done");
        const hill = (counts: Map<string, number>): string => {
          const els = [...counts.keys()];
          const ordered = els.includes("C")
            ? ["C", ...(els.includes("H") ? ["H"] : []),
              ...els.filter((e) => e !== "C" && e !== "H").sort()]
            : els.sort();
          return ordered.map((el) =>
            el + (counts.get(el)! > 1 ? counts.get(el)! : "")).join("");
        };
        const empMass = [...empCounts.entries()].reduce(
          (s, [el, n]) => s + n * ATOMIC_WEIGHT132[el]!, 0);
        lines.push(`实验式（最简式）约 ${hill(empCounts)}，实验式量约 ${fmt132(empMass)} g/mol${sumNote}。`);
        details.empiricalFormula = hill(empCounts);
        details.empiricalMass = empMass;
        const mmQ = qty("molarMass", "gmol");
        if (mmQ) {
          const mult = Math.round(mmQ.si / empMass);
          if (mult < 1 || Math.abs(mult * empMass - mmQ.si) / mmQ.si > 0.02)
            bad(`molarMass ${fmt132(mmQ.si)} g/mol is not a whole multiple of the empirical mass ${fmt132(empMass)} g/mol (within 2%) — check both values; nothing was done`);
          const molCounts = new Map([...empCounts.entries()]
            .map(([el, n]) => [el, n * mult] as [string, number]));
          lines.push(`摩尔质量约 ${fmt132(mmQ.si)} g/mol${mmQ.note} 是实验式量的 ${mult} 倍，分子式约 ${hill(molCounts)}（摩尔质量约 ${fmt132(mult * empMass)} g/mol）。`);
          details.molecularFormula = hill(molCounts);
          details.molecularMass = mult * empMass;
          details.multiplier = mult;
        } else {
          lines.push("（未给摩尔质量，只到实验式；给 molarMass 可推分子式）");
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（纯单位换算用 convert_units，纯算术用 math_calc，"
      + "用电量/电费/电池容量用 energy_calc；本工具不做反应配平、合成制备或溶解度判断）";
    return { text: [head, ...lines, disclaimer, footer].join("\n"), details };
  };

  registry.register({
    name: "chem_calc",
    description: "Deterministic chemistry arithmetic — never recall atomic weights or do this arithmetic in your head （化学 摩尔质量 相对分子质量 元素质量分数 物质的量 质量 粒子数 溶液浓度 稀释 pH 强酸 强碱 理想气体 实验式 分子式 最简式）. Element symbols are case-sensitive (Co cobalt vs CO carbon monoxide); formulas accept brackets and hydrates like \"Ca(OH)2\", \"CuSO4·5H2O\", ion charges like \"SO4^2-\" (charge mass ignored, stated); an element outside the built-in conventional-atomic-weight table refuses by symbol. Values accept suffixed strings (\"500mg\", \"50mmol\", \"500mL\", \"0.1mol/L\", \"1atm\") and bare numbers read as g/mol/L/mol-per-L/kPa per field, stated; temperature must carry °C or K (bare refused, not guessed). op=molar_mass 摩尔质量： formula 化学式 -> molar mass g/mol and element mass percents. op=amount 物质的量换算： formula + one of mass 质量 / moles 物质的量 / particles 粒子数 -> the rest (Avogadro exact). op=concentration 溶液浓度： volume 溶液体积 (solution volume, stated) plus concentration 浓度 / moles / mass+formula -> mol/L, g/L, solute mass; mass+volume without formula gives g/L only, stated. op=dilution 稀释： three of stockConcentration 原液浓度 / targetConcentration 目标浓度 / stockVolume 取原液体积 / targetVolume 定容体积 -> the fourth by C1V1=C2V2, solvent volume stated as approximate (make up to the mark). op=ph: kind acid 强酸/base 强碱 + concentration -> pH at 25 °C including water auto-ionisation (1e-8 mol/L HCl is about 6.98, not 8); or ph -> [H+]/[OH-]; weak acid/base needs Ka and refuses by name. op=gas 理想气体： three of pressure 压强 / volume 体积 / moles / temperature 温度 -> the fourth by PV=nRT plus molar volume at those conditions (no default STP). op=empirical 实验式与分子式： compositionPercent 元素质量百分比 {\"C\":40,\"H\":6.7,\"O\":53.3} or elementMasses 各元素质量 -> empirical formula (Hill order); + molarMass 摩尔质量 -> molecular formula, whole-multiple checked. Missing op inferred only from an unambiguous field set, stated. Over-determined inputs consistency-checked (1%), conflicts refuse. No reaction balancing, synthesis/preparation, solubility or lab-safety advice.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC132).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "molar_mass 摩尔质量， amount 物质的量换算， concentration 溶液浓度， dilution 稀释， ph, gas 理想气体， empirical 实验式与分子式 (inferred from fields only when unambiguous)",
            formula: "chemical formula like \"H2O\", \"Ca(OH)2\", \"CuSO4·5H2O\"; element symbols case-sensitive （化学式）",
            mass: "mass, bare = g stated, suffixes mg/kg ok （质量）",
            moles: "amount of substance, bare = mol stated, suffixes mmol ok （物质的量）",
            particles: "particle count, like 6.02e23 （粒子数）",
            volume: "solution/gas volume, bare = L stated, suffixes mL ok （体积）",
            concentration: "concentration, bare = mol/L stated, suffixes mmol/L or M ok （浓度）",
            stockConcentration: "stock concentration before dilution （原液浓度）",
            targetConcentration: "target concentration after dilution （目标浓度）",
            stockVolume: "volume of stock to take （取原液体积）",
            targetVolume: "final made-up volume （定容体积）",
            kind: "acid 强酸 / base 强碱 (strong only; weak needs Ka, refused)",
            ph: "pH value -2 to 16 （酸碱度）",
            pressure: "gas pressure, bare = kPa stated, suffixes Pa/atm/bar/mmHg ok （压强）",
            temperature: "temperature with unit, like \"25°C\" or \"298.15K\"; bare number refused （温度）",
            compositionPercent: "element mass percents like {\"C\":40,\"H\":6.7,\"O\":53.3} or \"C 40%, H 6.7%, O 53.3%\" （元素质量百分比）",
            elementMasses: "element masses in grams, object or string like compositionPercent （各元素质量）",
            molarMass: "molar mass g/mol for deriving the molecular formula （摩尔质量）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, chemCalc);
}
