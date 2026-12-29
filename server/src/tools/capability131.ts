// loop131 capability batch: circuit_calc — deterministic electronics
// arithmetic （电路 欧姆定律 串联 并联 色环电阻 分压 LED限流电阻
// RC时间常数 谐振 电抗） — zero new dependencies, no credentials/
// cost/network, read-only (returns text, writes no file). Gap
// evidence: the 161-tool catalog converts bare units (convert_units)
// and does household electricity/battery math (energy_calc), but
// nothing computes a circuit: "12V 接 220 欧电流多大" / "红红棕金是
// 多少欧" / "5V 用 10k 和 10k 分压出多少" / "5V 点亮 2V 20mA 的
// LED 串多大电阻" / "10k 配 100uF 时间常数多少" all fall back to
// the model doing unit-prefix and E-series arithmetic in its head,
// exactly where a factor of 1000 gets dropped. Rules (stated in
// results): bare numbers read as V / A / ohm / W / uF / mH / Hz / s
// per field, stated; suffixed strings ("4.7kΩ", "20mA", "100nF")
// parse by suffix and an unknown or ambiguous suffix refuses rather
// than guessing; over-determined inputs are consistency-checked
// (1%) and conflicts refuse; the LED resistor is the exact value
// first, then the nearest E24 standard value at or above it (never
// below, so the current does not exceed the target), with the
// actual current and a general 2x power-rating suggestion stated
// as a rule of thumb, not a selection guarantee; resistor-code
// encoding names the nearest E24/E96 standard value and its error,
// never silently claiming equality. Divider and LED are scoped to
// low-voltage (<= 60V) electronics and refuse above that; every
// result states ideal-component formulas, no temperature/parasitics/
// ratings, and that this is not mains wiring or selection advice.
// Unknown/credential-shaped/unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed, parameter
// errors never echo the raw string. Pick-not-type: no system-known
// candidate set (the user gives their own circuit values), nothing
// auto-filled or auto-run; a missing op is only inferred from an
// unambiguous field set and the inference is stated.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolFmtR2 as r2, toolSafeEcho, toolQtyParser, toolOptFields, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt131(n: number): string { return toolFmtNum(n); }
/** 4-significant-digit display value. */
const sig = (n: number): string => fmt131(Number(n.toPrecision(4)));

interface OpDef131 { zh: string; fields: string[] }
const OPS131: Record<string, OpDef131> = {
  ohm: { zh: "欧姆定律", fields: ["voltage", "current", "resistance", "power"] },
  series_parallel: {
    zh: "串并联等效值",
    fields: ["component", "connection", "values"],
  },
  resistor_code: {
    zh: "色环电阻",
    fields: ["colors", "resistance", "bands", "tolerance"],
  },
  divider: {
    zh: "电阻分压",
    fields: ["inputVoltage", "outputVoltage", "r1", "r2", "loadResistance"],
  },
  led: {
    zh: "LED限流电阻",
    fields: ["supplyVoltage", "forwardVoltage", "current", "ledCount"],
  },
  rc: { zh: "RC时间常数", fields: ["resistance", "capacitance", "time"] },
  resonance: {
    zh: "谐振与电抗",
    fields: ["capacitance", "inductance", "frequency"],
  },
};
const OP_ALIAS131: Record<string, string> = {
  ohm: "ohm", "欧姆定律": "ohm", "欧姆": "ohm",
  series_parallel: "series_parallel", series: "series_parallel",
  parallel: "series_parallel", "串并联": "series_parallel",
  "串联": "series_parallel", "并联": "series_parallel",
  resistor_code: "resistor_code", color_code: "resistor_code",
  "色环电阻": "resistor_code", "色环": "resistor_code",
  divider: "divider", voltage_divider: "divider", "分压": "divider",
  "电阻分压": "divider",
  led: "led", led_resistor: "led", "LED限流": "led",
  "限流电阻": "led", "led限流电阻": "led",
  rc: "rc", "RC时间常数": "rc", "时间常数": "rc", "rc时间常数": "rc",
  resonance: "resonance", reactance: "resonance",
  "谐振": "resonance", "电抗": "resonance", "谐振频率": "resonance",
};

const SPEC131: Record<string, string[]> = {
  op: ["op", "操作", "类型", "mode_op"],
  voltage: ["voltage", "电压"],
  current: ["current", "电流", "ledCurrent", "目标电流", "正向电流"],
  resistance: ["resistance", "电阻", "阻值"],
  power: ["power", "功率"],
  component: ["component", "元件", "元件类型"],
  connection: ["connection", "连接", "连接方式", "串并联方式"],
  values: ["values", "数值列表", "元件值", "各元件值"],
  colors: ["colors", "色环", "颜色", "色环颜色"],
  bands: ["bands", "环数", "色环数"],
  tolerance: ["tolerance", "误差", "精度", "容差"],
  inputVoltage: ["inputVoltage", "输入电压"],
  outputVoltage: ["outputVoltage", "输出电压"],
  r1: ["r1", "R1", "上臂电阻", "上拉电阻"],
  r2: ["r2", "R2", "下臂电阻", "下拉电阻"],
  loadResistance: ["loadResistance", "负载电阻", "负载"],
  supplyVoltage: ["supplyVoltage", "电源电压", "供电电压"],
  forwardVoltage: ["forwardVoltage", "正向压降", "导通电压", "压降", "vf"],
  ledCount: ["ledCount", "LED个数", "灯珠数", "串联个数", "个数"],
  capacitance: ["capacitance", "电容", "电容量"],
  inductance: ["inductance", "电感", "电感量"],
  frequency: ["frequency", "频率"],
  time: ["time", "时间", "时长"],
};

/* ---------- quantity parsing (suffix units, bare stated) ---------- */
interface Dim131 {
  /** SI value of a bare number */
  bareMult: number;
  bareLabel: string;
  /** suffix -> multiplier to SI; matched case-sensitively first */
  units: Record<string, number>;
  min: number;
  max: number;
  /** display units, ascending [label, multiplier] */
  display: [string, number][];
  hint: string;
}
const DIMS131: Record<string, Dim131> = {
  V: {
    bareMult: 1, bareLabel: "V",
    units: { "µV": 1e-6, "uV": 1e-6, "微伏": 1e-6, "mV": 1e-3, "毫伏": 1e-3, "V": 1, "v": 1, "伏": 1, "kV": 1e3, "千伏": 1e3 },
    min: 1e-9, max: 1e5, hint: 'like 5, "3.3V" or "500mV"',
    display: [["µV", 1e-6], ["mV", 1e-3], ["V", 1], ["kV", 1e3]],
  },
  A: {
    bareMult: 1, bareLabel: "A",
    units: { "µA": 1e-6, "μA": 1e-6, "uA": 1e-6, "微安": 1e-6, "mA": 1e-3, "毫安": 1e-3, "A": 1, "a": 1, "安": 1, "安培": 1, "kA": 1e3 },
    min: 1e-12, max: 1e5, hint: 'like 0.02, "20mA" or "2A"',
    display: [["µA", 1e-6], ["mA", 1e-3], ["A", 1], ["kA", 1e3]],
  },
  R: {
    bareMult: 1, bareLabel: "Ω",
    units: {
      "mΩ": 1e-3, "Ω": 1, "ohm": 1, "ohms": 1, "欧": 1, "欧姆": 1,
      "k": 1e3, "K": 1e3, "kΩ": 1e3, "KΩ": 1e3, "kohm": 1e3, "千欧": 1e3,
      "M": 1e6, "MΩ": 1e6, "megohm": 1e6, "兆欧": 1e6,
      "G": 1e9, "GΩ": 1e9, "吉欧": 1e9,
    },
    min: 1e-6, max: 1e12, hint: 'like 220, "4.7kΩ", "10k" or "1MΩ"',
    display: [["mΩ", 1e-3], ["Ω", 1], ["kΩ", 1e3], ["MΩ", 1e6], ["GΩ", 1e9]],
  },
  W: {
    bareMult: 1, bareLabel: "W",
    units: { "µW": 1e-6, "uW": 1e-6, "mW": 1e-3, "毫瓦": 1e-3, "W": 1, "w": 1, "瓦": 1, "kW": 1e3, "千瓦": 1e3 },
    min: 1e-12, max: 1e9, hint: 'like 0.25, "60mW" or "2W"',
    display: [["µW", 1e-6], ["mW", 1e-3], ["W", 1], ["kW", 1e3]],
  },
  C: {
    bareMult: 1e-6, bareLabel: "µF",
    units: {
      "pF": 1e-12, "皮法": 1e-12, "nF": 1e-9, "纳法": 1e-9,
      "µF": 1e-6, "μF": 1e-6, "uF": 1e-6, "UF": 1e-6, "微法": 1e-6,
      "mF": 1e-3, "毫法": 1e-3, "F": 1, "法拉": 1, "法": 1,
    },
    min: 1e-15, max: 1e3, hint: 'like 100 (bare = µF), "100nF" or "10pF"',
    display: [["pF", 1e-12], ["nF", 1e-9], ["µF", 1e-6], ["mF", 1e-3], ["F", 1]],
  },
  L: {
    bareMult: 1e-3, bareLabel: "mH",
    units: {
      "nH": 1e-9, "µH": 1e-6, "μH": 1e-6, "uH": 1e-6, "微亨": 1e-6,
      "mH": 1e-3, "毫亨": 1e-3, "H": 1, "亨": 1, "亨利": 1,
    },
    min: 1e-12, max: 1e3, hint: 'like 10 (bare = mH), "100µH" or "1H"',
    display: [["nH", 1e-9], ["µH", 1e-6], ["mH", 1e-3], ["H", 1]],
  },
  Hz: {
    bareMult: 1, bareLabel: "Hz",
    units: { "Hz": 1, "hz": 1, "赫兹": 1, "kHz": 1e3, "千赫": 1e3, "MHz": 1e6, "兆赫": 1e6, "GHz": 1e9 },
    min: 1e-6, max: 1e12, hint: 'like 1000, "1kHz" or "2.4MHz"',
    display: [["Hz", 1], ["kHz", 1e3], ["MHz", 1e6], ["GHz", 1e9]],
  },
  s: {
    bareMult: 1, bareLabel: "秒",
    units: { "µs": 1e-6, "μs": 1e-6, "us": 1e-6, "微秒": 1e-6, "ms": 1e-3, "毫秒": 1e-3, "s": 1, "秒": 1, "min": 60, "分钟": 60 },
    min: 1e-12, max: 86400 * 365, hint: 'like 0.5, "200ms" or "2秒"',
    display: [["µs", 1e-6], ["ms", 1e-3], ["秒", 1]],
  },
};
function fmtQty131(dim: string, si: number): string {
  const units = DIMS131[dim]!.display;
  let pick = units[0]!;
  for (const u of units) if (si / u[1] >= 0.9995) pick = u;
  return `${sig(si / pick[1])} ${pick[0]}`;
}

/* ---------- resistor colour code tables ---------- */
const COLOR_DIGIT131: Record<string, number> = {
  black: 0, brown: 1, red: 2, orange: 3, yellow: 4, green: 5,
  blue: 6, violet: 7, purple: 7, grey: 8, gray: 8, white: 9,
};
const COLOR_ZH131: Record<string, string> = {
  "黑": "black", "棕": "brown", "红": "red", "橙": "orange",
  "黄": "yellow", "绿": "green", "蓝": "blue", "紫": "violet",
  "灰": "grey", "白": "white", "金": "gold", "银": "silver",
};
const COLOR_NAME_ZH131: Record<string, string> = {
  black: "黑", brown: "棕", red: "红", orange: "橙", yellow: "黄",
  green: "绿", blue: "蓝", violet: "紫", grey: "灰", white: "白",
  gold: "金", silver: "银",
};
const COLOR_MULT131: Record<string, number> = {
  silver: 0.01, gold: 0.1, black: 1, brown: 10, red: 100,
  orange: 1e3, yellow: 1e4, green: 1e5, blue: 1e6, violet: 1e7,
  grey: 1e8, white: 1e9,
};
const COLOR_TOL131: Record<string, number> = {
  brown: 1, red: 2, green: 0.5, blue: 0.25, violet: 0.1,
  grey: 0.05, gold: 5, silver: 10,
};
const COLOR_TEMPCO131: Record<string, number> = {
  black: 250, brown: 100, red: 50, orange: 15, yellow: 25,
  green: 20, blue: 10, violet: 5, grey: 1,
};
const E24_131 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7,
  3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
const E96_131 = [...new Set(Array.from({ length: 96 }, (_, i) =>
  Number(Math.pow(10, i / 96).toPrecision(3))))].sort((a, b) => a - b);
const DIGIT_COLOR131 = ["black", "brown", "red", "orange", "yellow",
  "green", "blue", "violet", "grey", "white"];
function multColor131(exp: number): string {
  for (const [c, m] of Object.entries(COLOR_MULT131))
    if (Math.abs(Math.log10(m) - exp) < 1e-9) return c;
  return "";
}
function tolColor131(tol: number): string {
  for (const [c, t] of Object.entries(COLOR_TOL131))
    if (Math.abs(t - tol) < 1e-12) return c;
  return "";
}

export function registerCapability131Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const circuitCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC131, "circuit_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC131, name, "circuit_calc", "json");
    const present = Object.keys(SPEC131).filter((n) => field(n) !== undefined);
    const has = (n: string) => present.includes(n);
    const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS131[key] ?? OP_ALIAS131[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS131).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      if (has("colors")) op = "resistor_code";
      else if (has("values") || has("component") || has("connection")) op = "series_parallel";
      else if (has("supplyVoltage") || has("forwardVoltage") || has("ledCount")) op = "led";
      else if (has("inputVoltage") || has("outputVoltage")
        || has("r1") || has("r2") || has("loadResistance")) op = "divider";
      else if (has("resistance") && (has("bands") || has("tolerance"))) op = "resistor_code";
      else if (has("bands") || has("tolerance")) op = "resistor_code";
      else if (has("inductance") && has("capacitance") && has("resistance"))
        bad("circuit_calc cannot tell RC时间常数 (rc) from 谐振 (resonance) when resistance+capacitance+inductance are all given — give op explicitly; nothing was done");
      else if (has("inductance") || (has("capacitance") && has("frequency"))) op = "resonance";
      else if (has("capacitance")) op = "rc";
      else if (has("voltage") || has("current") || has("power")) op = "ohm";
      if (!op)
        bad(`circuit_calc needs op （操作，如 欧姆定律/串并联/色环电阻/分压/LED限流/RC时间常数/谐振） — the given fields (${present.join(", ") || "none"}) do not name one op unambiguously (resistance or frequency alone could be several); nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS131[op!]!.zh}）`;
    }
    const def = OPS131[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op");

    /* ---- parsers; raw strings never echoed ---- */
    const { parseQty, qty } = toolQtyParser(field, DIMS131, { exponent: false, ambiguous: true });
    const { intBetween: intField } = toolOptFields(field);

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const disclaimer = "（理想元件公式参考，不含温度/寄生参数/实际额定；"
      + "不是市电施工或选型保证，高压大电流请找专业人员）";

    switch (op) {
      case "ohm": {
        const vQ = qty("voltage", "V");
        const iQ = qty("current", "A");
        const rQ = qty("resistance", "R");
        const pQ = qty("power", "W");
        const given = [vQ, iQ, rQ, pQ].filter((x) => x !== undefined).length;
        if (given < 2)
          bad("ohm needs two of voltage （电压） / current （电流） / resistance （电阻） / power （功率） — the rest are derived; nothing was done");
        let V: number, I: number;
        if (vQ && iQ) { V = vQ.si; I = iQ.si; }
        else if (vQ && rQ) { V = vQ.si; I = V / rQ.si; }
        else if (vQ && pQ) { V = vQ.si; I = pQ.si / V; }
        else if (iQ && rQ) { I = iQ.si; V = I * rQ.si; }
        else if (iQ && pQ) { I = iQ.si; V = pQ.si / I; }
        else { I = Math.sqrt(pQ!.si / rQ!.si); V = I * rQ!.si; }
        const R = V / I;
        const P = V * I;
        const checks: [string, number | undefined, number, string][] = [
          ["voltage", vQ?.si, V, "V"], ["current", iQ?.si, I, "A"],
          ["resistance", rQ?.si, R, "R"], ["power", pQ?.si, P, "W"],
        ];
        for (const [name, g, calc, dim] of checks)
          if (g !== undefined && Math.abs(g - calc) / calc > 0.01)
            bad(`the given values disagree: ${name}=${fmtQty131(dim, g)} but the others give ${fmtQty131(dim, calc)} (over 1% apart) — send two consistent values; nothing was done`);
        const notes = [vQ?.note, iQ?.note, rQ?.note, pQ?.note]
          .filter(Boolean).join("");
        lines.push(`${given > 2 ? "给定值一致（1% 内）：" : ""}电压 ${fmtQty131("V", V)}、电流 ${fmtQty131("A", I)}、电阻 ${fmtQty131("R", R)}、功率 ${fmtQty131("W", P)}${notes}。`);
        details.voltage = V; details.current = I;
        details.resistance = R; details.power = P;
        break;
      }
      case "series_parallel": {
        const compRaw = field("component");
        const compKey = typeof compRaw === "string" ? compRaw.trim() : "";
        const component = ({ resistor: "resistor", "电阻": "resistor",
          capacitor: "capacitor", "电容": "capacitor",
          inductor: "inductor", "电感": "inductor" } as Record<string, string>)[compKey]
          ?? ({ resistor: "resistor", capacitor: "capacitor",
            inductor: "inductor" } as Record<string, string>)[compKey.toLowerCase()];
        if (!component)
          bad(`series_parallel needs component resistor 电阻 / capacitor 电容 / inductor 电感， got ${safeEcho(compRaw)}; nothing was done`);
        const connRaw = field("connection");
        const connKey = typeof connRaw === "string" ? connRaw.trim() : "";
        const connection = ({ series: "series", "串联": "series",
          parallel: "parallel", "并联": "parallel" } as Record<string, string>)[connKey]
          ?? ({ series: "series", parallel: "parallel" } as Record<string, string>)[connKey.toLowerCase()];
        if (!connection)
          bad(`series_parallel needs connection series 串联 / parallel 并联， got ${safeEcho(connRaw)}; nothing was done`);
        const valuesRaw = field("values");
        const items: unknown[] = Array.isArray(valuesRaw) ? valuesRaw
          : typeof valuesRaw === "string"
            ? valuesRaw.split(/[,，、\s]+/).filter(Boolean) : [];
        if (items.length < 2 || items.length > 20)
          bad(`values must list 2 to 20 component values (array, or a comma-separated string), got ${showVal(valuesRaw)}; nothing was done`);
        const dim = component === "resistor" ? "R"
          : component === "capacitor" ? "C" : "L";
        const parsed = items.map((v, i) => parseQty(v, `values[${i}]`, dim));
        const vals = parsed.map((p) => p.si);
        const sum = vals.reduce((s, x) => s + x, 0);
        const recip = 1 / vals.reduce((s, x) => s + 1 / x, 0);
        // R/L: series sums, parallel reciprocals; C is the opposite.
        const total = (component === "capacitor")
          === (connection === "parallel") ? sum : recip;
        const compZh = component === "resistor" ? "电阻"
          : component === "capacitor" ? "电容" : "电感";
        const connZh = connection === "series" ? "串联" : "并联";
        const bareNote = parsed.some((p) => p.bare)
          ? `（裸数字按 ${DIMS131[dim]!.bareLabel} 计）` : "";
        lines.push(`${vals.length} 个${compZh}（${vals.map((x) => fmtQty131(dim, x)).join("、")}）${connZh}，等效值约 ${fmtQty131(dim, total)}${bareNote}。`);
        if (component === "capacitor")
          lines.push("（电容串联时各电容耐压/均压、电解电容极性不在本计算内）");
        if (component === "inductor")
          lines.push("（电感按无互感的理想值计，实际耦合会改变等效值）");
        details.component = component;
        details.connection = connection;
        details.total = total;
        details.count = vals.length;
        break;
      }
      case "resistor_code": {
        const colorsRaw = field("colors");
        if (colorsRaw !== undefined) {
          if (has("resistance") || has("bands") || has("tolerance"))
            bad("resistor_code takes either colors （色环解码） or resistance+bands+tolerance （反推色环）, not both; nothing was done");
          let names: string[] = [];
          if (Array.isArray(colorsRaw))
            names = colorsRaw.map((c) => typeof c === "string" ? c.trim() : "");
          else if (typeof colorsRaw === "string") {
            const s = colorsRaw.trim();
            names = /[,，、\s]/.test(s)
              ? s.split(/[,，、\s]+/).filter(Boolean)
              : [...s];
          }
          if (names.length < 4 || names.length > 6)
            bad(`colors must list 4, 5 or 6 bands (like "红红棕金" or ["red","red","brown","gold"]), got ${showVal(colorsRaw)}; nothing was done`);
          const colors = names.map((n) => {
            const c = COLOR_ZH131[n] ?? n.toLowerCase();
            if (!(c in COLOR_NAME_ZH131))
              bad(`unknown band colour ${safeEcho(n)} — use 黑棕红橙黄绿蓝紫灰白金银 or black/brown/red/orange/yellow/green/blue/violet/grey/white/gold/silver; nothing was done`);
            return c;
          });
          const digitCount = colors.length === 4 ? 2 : 3;
          const digits = colors.slice(0, digitCount);
          if (digits[0] === "black" || digits.some((c) => !(c in COLOR_DIGIT131)))
            bad("the digit bands cannot start with black （黑） or use gold/silver （金/银） — check the band order （从靠近端部的一端读起）; nothing was done");
          const multColor = colors[digitCount]!;
          if (!(multColor in COLOR_MULT131))
            bad(`band ${digitCount + 1} is the multiplier and cannot be ${COLOR_NAME_ZH131[multColor] ?? multColor}; nothing was done`);
          const tolColor = colors[digitCount + 1]!;
          if (!(tolColor in COLOR_TOL131))
            bad(`band ${digitCount + 2} is the tolerance and cannot be ${COLOR_NAME_ZH131[tolColor] ?? tolColor} （误差环只有棕/红/绿/蓝/紫/灰/金/银）; nothing was done`);
          const significand = digits.reduce(
            (s, c) => s * 10 + COLOR_DIGIT131[c]!, 0);
          const value = significand * COLOR_MULT131[multColor]!;
          const tol = COLOR_TOL131[tolColor]!;
          lines.push(`${colors.map((c) => COLOR_NAME_ZH131[c]).join("")}（${colors.length} 环）：阻值 ${fmtQty131("R", value)}，误差 ±${sig(tol)}%（实际范围约 ${fmtQty131("R", value * (1 - tol / 100))} – ${fmtQty131("R", value * (1 + tol / 100))}）。`);
          details.resistance = value;
          details.tolerancePercent = tol;
          details.bands = colors.length;
          if (colors.length === 6) {
            const tcColor = colors[5]!;
            if (!(tcColor in COLOR_TEMPCO131))
              bad(`band 6 is the temperature coefficient and cannot be ${COLOR_NAME_ZH131[tcColor] ?? tcColor}; nothing was done`);
            lines.push(`温度系数约 ${COLOR_TEMPCO131[tcColor]} ppm/K。`);
            details.tempcoPpmPerK = COLOR_TEMPCO131[tcColor];
          }
        } else {
          const rQ = qty("resistance", "R");
          if (!rQ)
            bad("resistor_code needs colors （色环，如 红红棕金） to decode, or resistance （阻值） to encode; nothing was done");
          const bands = intField("bands", 4, 6) ?? 4;
          if (bands === 6)
            bad("encoding to 6 bands needs a temperature coefficient this tool does not pick — give bands 4 or 5, or decode an existing 6-band resistor with colors; nothing was done");
          const tolRaw = field("tolerance");
          let tol = bands === 5 ? 1 : 5;
          let tolNote = `（误差未指定，${bands} 环按 ±${tol}% 计）`;
          if (tolRaw !== undefined) {
            const t = typeof tolRaw === "number" ? tolRaw
              : typeof tolRaw === "string"
                && /^\d+(?:\.\d+)?\s*%?$/.test(tolRaw.trim())
                ? Number(tolRaw.trim().replace("%", "")) : NaN;
            if (!Number.isFinite(t) || !tolColor131(t))
              bad(`tolerance must be one of 0.05/0.1/0.25/0.5/1/2/5/10 （百分数，如 5 或 "5%"; ±20% 无误差环不在本工具内）, got ${showVal(tolRaw)}; nothing was done`);
            tol = t;
            tolNote = "";
          }
          const R = rQ!.si;
          if (R < 0.1 || R > 9.9e10)
            bad(`resistance ${fmtQty131("R", R)} is outside the colour-code range 0.1 Ω – 99 GΩ; nothing was done`);
          const series = bands === 5 ? E96_131 : E24_131;
          let best = NaN;
          let bestMant = NaN;
          let bestK = 0;
          for (let k = -1; k <= 10; k++)
            for (const m of series) {
              const cand = m * Math.pow(10, k);
              if (!Number.isFinite(best)
                || Math.abs(Math.log(cand / R)) < Math.abs(Math.log(best / R))) {
                best = cand; bestMant = m; bestK = k;
              }
            }
          const digitCount = bands === 5 ? 3 : 2;
          const digitValue = Math.round(bestMant * Math.pow(10, digitCount - 1));
          const digitStr = String(digitValue).padStart(digitCount, "0");
          const exp = bestK - (digitCount - 1);
          const bandColors = [
            ...[...digitStr].map((d) => DIGIT_COLOR131[Number(d)]!),
            multColor131(exp),
            tolColor131(tol),
          ];
          const err = (best - R) / R * 100;
          lines.push(`${fmtQty131("R", R)}${rQ!.note} 用 ${bands} 环、误差 ±${sig(tol)}%${tolNote}：`
            + `${Math.abs(err) < 0.01
              ? `正好是标准值 ${fmtQty131("R", best)}`
              : `最接近的标准值是 ${fmtQty131("R", best)}（差 ${err >= 0 ? "+" : ""}${r2(err)}%，不是等值替换请留意）`}`
            + `，色环为 ${bandColors.map((c) => COLOR_NAME_ZH131[c]).join("")}（${bandColors.join(" ")}）。`);
          details.resistance = R;
          details.standardResistance = best;
          details.errorPercent = err;
          details.colors = bandColors;
          details.bands = bands;
          details.tolerancePercent = tol;
        }
        break;
      }
      case "divider": {
        const inQ = qty("inputVoltage", "V");
        const outQ = qty("outputVoltage", "V");
        const r1Q = qty("r1", "R");
        const r2Q = qty("r2", "R");
        const loadQ = qty("loadResistance", "R");
        if (inQ && inQ.si > 60)
          bad(`inputVoltage ${fmtQty131("V", inQ.si)} is above this tool's low-voltage scope (<= 60 V) — mains/high-voltage divider design is not covered; nothing was done`);
        if (outQ && inQ && outQ.si >= inQ.si)
          bad(`outputVoltage ${fmtQty131("V", outQ.si)} cannot reach or exceed inputVoltage ${fmtQty131("V", inQ.si)} in a passive resistor divider; nothing was done`);
        // effective lower arm: r2 alone, or r2 || load
        const effOf = (r2: number) => loadQ
          ? (r2 * loadQ.si) / (r2 + loadQ.si) : r2;
        let Vin: number, Vout: number, R1: number, R2: number;
        if (inQ && r1Q && r2Q) {
          Vin = inQ.si; R1 = r1Q.si; R2 = r2Q.si;
          Vout = Vin * effOf(R2) / (R1 + effOf(R2));
          if (outQ && Math.abs(outQ.si - Vout) / Vout > 0.01)
            bad(`the given values disagree: outputVoltage=${fmtQty131("V", outQ.si)} but input/r1/r2${loadQ ? "/load" : ""} give ${fmtQty131("V", Vout)} (over 1% apart); nothing was done`);
        } else if (inQ && outQ && r1Q) {
          Vin = inQ.si; Vout = outQ.si; R1 = r1Q.si;
          const eff = R1 * Vout / (Vin - Vout);
          if (loadQ) {
            if (eff >= loadQ.si)
              bad(`with a ${fmtQty131("R", loadQ.si)} load the output cannot be as high as ${fmtQty131("V", Vout)} from ${fmtQty131("V", Vin)} through r1=${fmtQty131("R", R1)} — the load alone already pulls it lower; nothing was done`);
            R2 = eff * loadQ.si / (loadQ.si - eff);
          } else R2 = eff;
        } else if (inQ && outQ && r2Q) {
          Vin = inQ.si; Vout = outQ.si; R2 = r2Q.si;
          R1 = effOf(R2) * (Vin - Vout) / Vout;
        } else if (outQ && r1Q && r2Q) {
          Vout = outQ.si; R1 = r1Q.si; R2 = r2Q.si;
          Vin = Vout * (R1 + effOf(R2)) / effOf(R2);
          if (Vin > 60)
            bad(`the derived input voltage ${fmtQty131("V", Vin)} is above this tool's low-voltage scope (<= 60 V); nothing was done`);
        } else {
          bad("divider needs inputVoltage （输入电压） + r1 （上臂电阻） + r2 （下臂电阻）, or input+output plus one of r1/r2, or output+r1+r2; loadResistance 负载电阻 optional; nothing was done");
        }
        const eff = effOf(R2!);
        const I = Vin! / (R1! + eff);
        const notes = [inQ?.note, outQ?.note, r1Q?.note, r2Q?.note,
          loadQ?.note].filter(Boolean).join("");
        lines.push(`输入 ${fmtQty131("V", Vin!)}、r1 ${fmtQty131("R", R1!)}、r2 ${fmtQty131("R", R2!)}${loadQ ? `、负载 ${fmtQty131("R", loadQ.si)}（与 r2 并联，等效下臂 ${fmtQty131("R", eff)}）` : "（无负载，按空载计；接上负载输出会降低）"}：输出约 ${fmtQty131("V", Vout!)}${notes}。`);
        lines.push(`分压电流约 ${fmtQty131("A", I)}；r1 功耗约 ${fmtQty131("W", I * I * R1!)}、r2 功耗约 ${fmtQty131("W", Vout! * Vout! / R2!)}${loadQ ? `、负载功耗约 ${fmtQty131("W", Vout! * Vout! / loadQ.si)}` : ""}（选电阻额定功率请留余量）。`);
        details.inputVoltage = Vin!;
        details.outputVoltage = Vout!;
        details.r1 = R1!;
        details.r2 = R2!;
        details.current = I;
        break;
      }
      case "led": {
        const supplyQ = qty("supplyVoltage", "V");
        const vfQ = qty("forwardVoltage", "V");
        const iQ = qty("current", "A");
        if (!supplyQ || !vfQ || !iQ)
          bad("led needs supplyVoltage （电源电压） + forwardVoltage （单颗正向压降） + current （目标电流，如 \"20mA\"); ledCount 串联个数 optional; nothing was done");
        if (supplyQ!.si > 60)
          bad(`supplyVoltage ${fmtQty131("V", supplyQ!.si)} is above this tool's low-voltage scope (<= 60 V); nothing was done`);
        if (iQ!.si > 20)
          bad(`current ${fmtQty131("A", iQ!.si)} is above this tool's LED scope (<= 20 A); nothing was done`);
        const count = intField("ledCount", 1, 100) ?? 1;
        const countNote = has("ledCount") ? "" : "（个数未指定，按 1 颗计）";
        const vfTotal = vfQ!.si * count;
        const headroom = supplyQ!.si - vfTotal;
        if (headroom <= 0)
          bad(`supplyVoltage ${fmtQty131("V", supplyQ!.si)} does not exceed the total forward voltage ${fmtQty131("V", vfTotal)} (${count} x ${fmtQty131("V", vfQ!.si)}) — no voltage is left for a limiting resistor; nothing was done`);
        const exact = headroom / iQ!.si;
        // nearest E24 at or above exact, so current stays <= target
        let std = NaN;
        for (let k = -2; k <= 9 && !Number.isFinite(std); k++)
          for (const m of E24_131) {
            const cand = m * Math.pow(10, k);
            if (cand >= exact * (1 - 1e-12)) { std = cand; break; }
          }
        const actualI = headroom / std;
        const pRes = headroom * actualI;
        const ratings = [0.125, 0.25, 0.5, 1, 2, 3, 5];
        const rating = ratings.find((x) => x >= 2 * pRes);
        const notes = [supplyQ!.note, vfQ!.note, iQ!.note].filter(Boolean).join("");
        lines.push(`电源 ${fmtQty131("V", supplyQ!.si)}、${count} 颗 LED 串联${countNote}（单颗压降 ${fmtQty131("V", vfQ!.si)}、总压降 ${fmtQty131("V", vfTotal)}）、目标电流 ${fmtQty131("A", iQ!.si)}${notes}：`);
        lines.push(`限流电阻精确值 ${fmtQty131("R", exact)}；取不小于它的 E24 标准值 ${fmtQty131("R", std)}（不取更小值，以免电流超过目标），实际电流约 ${fmtQty131("A", actualI)}。`);
        lines.push(`电阻功耗约 ${fmtQty131("W", pRes)}，按 2 倍余量的一般经验选额定功率${rating ? ` ${fmtQty131("W", rating)}` : `大于 ${fmtQty131("W", 2 * pRes)}`} 的电阻（经验值，温度/封装/散热不在内）；LED 总功耗约 ${fmtQty131("W", vfTotal * actualI)}。`);
        details.resistanceExact = exact;
        details.resistanceStandard = std;
        details.actualCurrent = actualI;
        details.resistorPower = pRes;
        details.ledCount = count;
        break;
      }
      case "rc": {
        const rQ = qty("resistance", "R");
        const cQ = qty("capacitance", "C");
        if (!rQ || !cQ)
          bad("rc needs resistance （电阻） + capacitance （电容，裸数字按 µF 计）; time 时间 optional; nothing was done");
        const tau = rQ!.si * cQ!.si;
        const fc = 1 / (2 * Math.PI * tau);
        const notes = [rQ!.note, cQ!.note].filter(Boolean).join("");
        lines.push(`电阻 ${fmtQty131("R", rQ!.si)}、电容 ${fmtQty131("C", cQ!.si)}${notes}：时间常数 τ = RC ≈ ${fmtQty131("s", tau)}。`);
        lines.push(`充电约 ${fmtQty131("s", tau)} 到 63.2%、${fmtQty131("s", 3 * tau)} 到约 95%、${fmtQty131("s", 5 * tau)} 到约 99.3%（按从 0 充电计）；RC 低通截止频率约 ${fmtQty131("Hz", fc)}。`);
        details.tauSeconds = tau;
        details.cutoffHz = fc;
        const tQ = qty("time", "s");
        if (tQ) {
          const charged = (1 - Math.exp(-tQ.si / tau)) * 100;
          const remaining = Math.exp(-tQ.si / tau) * 100;
          lines.push(`经过 ${fmtQty131("s", tQ.si)}${tQ.note}（约 ${sig(tQ.si / tau)}τ）：充电到约 ${r2(charged)}%；若是放电，还剩约 ${r2(remaining)}%。`);
          details.chargePercent = charged;
          details.remainingPercent = remaining;
        }
        break;
      }
      case "resonance": {
        const cQ = qty("capacitance", "C");
        const lQ = qty("inductance", "L");
        const fQ = qty("frequency", "Hz");
        const notes = [cQ?.note, lQ?.note, fQ?.note].filter(Boolean).join("");
        if (cQ && lQ) {
          const f0 = 1 / (2 * Math.PI * Math.sqrt(lQ.si * cQ!.si));
          lines.push(`电感 ${fmtQty131("L", lQ.si)}、电容 ${fmtQty131("C", cQ!.si)}${notes}：谐振频率约 ${fmtQty131("Hz", f0)}（谐振时感抗=容抗，约 ${fmtQty131("R", Math.sqrt(lQ.si / cQ!.si))}）。`);
          details.resonantHz = f0;
          if (fQ) {
            const xl = 2 * Math.PI * fQ.si * lQ.si;
            const xc = 1 / (2 * Math.PI * fQ.si * cQ!.si);
            lines.push(`在 ${fmtQty131("Hz", fQ.si)} 时感抗约 ${fmtQty131("R", xl)}、容抗约 ${fmtQty131("R", xc)}。`);
            details.inductiveReactance = xl;
            details.capacitiveReactance = xc;
          }
        } else if (fQ && lQ) {
          const xl = 2 * Math.PI * fQ.si * lQ.si;
          const cNeed = 1 / (Math.pow(2 * Math.PI * fQ.si, 2) * lQ.si);
          lines.push(`电感 ${fmtQty131("L", lQ.si)} 在 ${fmtQty131("Hz", fQ.si)}${notes}时感抗约 ${fmtQty131("R", xl)}；要在该频率谐振，配电容约 ${fmtQty131("C", cNeed)}。`);
          details.inductiveReactance = xl;
          details.capacitanceForResonance = cNeed;
        } else if (fQ && cQ) {
          const xc = 1 / (2 * Math.PI * fQ.si * cQ!.si);
          const lNeed = 1 / (Math.pow(2 * Math.PI * fQ.si, 2) * cQ!.si);
          lines.push(`电容 ${fmtQty131("C", cQ!.si)} 在 ${fmtQty131("Hz", fQ.si)}${notes}时容抗约 ${fmtQty131("R", xc)}；要在该频率谐振，配电感约 ${fmtQty131("L", lNeed)}。`);
          details.capacitiveReactance = xc;
          details.inductanceForResonance = lNeed;
        } else {
          bad("resonance needs inductance （电感，裸数字按 mH 计） + capacitance （电容，裸数字按 µF 计） for the resonant frequency, or frequency （频率） plus one of them for reactance; nothing was done");
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（纯单位换算用 convert_units，用电量/电费/电池容量用 "
      + "energy_calc，纯算术用 math_calc；本工具不做市电布线/线径/保护选型）";
    return { text: [head, ...lines, disclaimer, footer].join("\n"), details };
  };

  registry.register({
    name: "circuit_calc",
    description: "Deterministic electronics arithmetic — never do unit-prefix or E-series arithmetic in your head （电路 欧姆定律 电压 电流 电阻 功率 串联 并联 色环电阻 分压 LED限流电阻 RC时间常数 谐振 电抗）. Values accept suffixed strings (\"4.7kΩ\", \"20mA\", \"100nF\", \"10mH\") and bare numbers read as V/A/Ω/W/µF/mH/Hz/s per field, stated; unknown/ambiguous suffixes refuse. op=ohm 欧姆定律： two of voltage 电压 / current 电流 / resistance 电阻 / power 功率 -> the rest (over-determined inputs consistency-checked at 1%, conflicts refuse). op=series_parallel 串并联： component resistor 电阻/capacitor 电容/inductor 电感 + connection series 串联/parallel 并联 + values 2-20 -> equivalent value (capacitor rule is the opposite, handled). op=resistor_code 色环电阻： colors 色环 like \"红红棕金\" or [\"red\",\"red\",\"brown\",\"gold\"] (4/5/6 bands) -> resistance, tolerance range, tempco for 6 bands; or resistance 阻值 + bands 环数 4/5 + tolerance 误差 -> nearest E24/E96 standard value with its error stated, and the band colours. op=divider 分压： inputVoltage 输入电压 + r1 上臂电阻 + r2 下臂电阻 (+loadResistance 负载电阻） -> output voltage, divider current and per-resistor power; input+output+one resistor derives the other; low-voltage scope <= 60V stated. op=led LED限流： supplyVoltage 电源电压 + forwardVoltage 单颗正向压降 + current 目标电流 + ledCount 串联个数 (default 1 stated) -> exact limiting resistor, nearest E24 at or above it (never below, so current stays at or under target), actual current, resistor power and a general 2x rating suggestion stated as rule of thumb; <= 60V scope. op=rc RC时间常数： resistance + capacitance -> tau, 63/95/99.3% charge times, RC cutoff frequency; time optional -> charge/discharge percent. op=resonance 谐振与电抗： inductance + capacitance -> resonant frequency; frequency + one of them -> reactance and the matching component for resonance at that frequency. Missing op inferred only from an unambiguous field set, stated. Ideal-component formula reference only — not mains wiring, wire sizing or protection selection advice.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC131).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "ohm 欧姆定律， series_parallel 串并联， resistor_code 色环电阻， divider 分压， led LED限流， rc RC时间常数， resonance 谐振与电抗 (inferred from fields only when unambiguous)",
            voltage: "voltage, bare = V stated, suffixes mV/kV ok （电压）",
            current: "current, bare = A stated, suffixes mA/µA ok （电流）",
            resistance: "resistance, bare = Ω stated, suffixes kΩ/MΩ or \"10k\" ok （电阻）",
            power: "power, bare = W stated, suffixes mW/kW ok （功率）",
            component: "resistor 电阻 / capacitor 电容 / inductor 电感 （元件类型）",
            connection: "series 串联 / parallel 并联 （连接方式）",
            values: "2-20 component values, array or comma string; bare numbers read as Ω/µF/mH by component, stated （元件值）",
            colors: "band colours like \"红红棕金\" or [\"red\",\"red\",\"brown\",\"gold\"], 4/5/6 bands （色环）",
            bands: "band count 4 or 5 when encoding from resistance （环数）",
            tolerance: "tolerance percent like 5 or \"5%\", one of 0.05/0.1/0.25/0.5/1/2/5/10 （误差）",
            inputVoltage: "divider input voltage, <= 60V scope （输入电压）",
            outputVoltage: "divider output voltage （输出电压）",
            r1: "divider upper-arm resistor （上臂电阻）",
            r2: "divider lower-arm resistor （下臂电阻）",
            loadResistance: "load resistor across r2, optional （负载电阻）",
            supplyVoltage: "LED supply voltage, <= 60V scope （电源电压）",
            forwardVoltage: "forward voltage per LED （单颗正向压降）",
            ledCount: "LEDs in series, default 1 stated （串联个数）",
            capacitance: "capacitance, bare = µF stated, suffixes pF/nF/mF/F ok （电容）",
            inductance: "inductance, bare = mH stated, suffixes µH/H ok （电感）",
            frequency: "frequency, bare = Hz stated, suffixes kHz/MHz ok （频率）",
            time: "elapsed time, bare = seconds stated, suffixes ms ok （时间）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, circuitCalc);
}
