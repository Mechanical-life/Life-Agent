// loop110 capability batch: number_format — deterministic number
// wording/conversion (Chinese numerals, RMB formal amount 大写金额,
// Chinese-numeral parsing, Roman numerals, radix conversion), zero new
// dependencies, no credentials/cost/network.
// Gap evidence: the 140-tool catalog has convert_units (measures/zones),
// dev_util (hash/base64/hex encoding of text/JWT/UUID/cron) and
// text_stats, but nothing that writes a number the way a contract or
// invoice needs it — "12345.67 的大写金额 / 一万零一是多少 / 0xFF 是
// 十进制几 / 2026 的罗马数字" were answered from memory, and a single
// wrong formal digit （壹/拾/佰/仟） invalidates an invoice amount.
// Exactness rules stated in results: input is parsed as an exact
// decimal string (never through float arithmetic); amount refuses more
// than 2 decimal places instead of silently rounding money; Chinese
// plain reading uses 二 (not 两） and leading 十 (not 一十）; formal
// amount keeps 壹拾 and writes 角/分/整 by the invoice convention.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

const PLAIN_DIGITS110 = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
const FORMAL_DIGITS110 = ["零", "壹", "贰", "叁", "肆", "伍", "陆", "柒", "捌", "玖"];
const SMALL_PLAIN110 = ["", "十", "百", "千"];
const SMALL_FORMAL110 = ["", "拾", "佰", "仟"];
const BIG110 = ["", "万", "亿", "兆", "京"]; // section = 4 digits, up to 9999京

/** Integer digit string (no sign, no leading zeros except "0") -> Chinese.
 *  formal=true uses 壹拾佰仟 and keeps leading 壹拾; plain drops 一十->十. */
export function chineseInteger110(intDigits: string, formal: boolean): string {
  if (intDigits === "0") return "零";
  const digits = formal ? FORMAL_DIGITS110 : PLAIN_DIGITS110;
  const small = formal ? SMALL_FORMAL110 : SMALL_PLAIN110;
  const rev = [...intDigits].reverse(); // rev[pos], pos 0 = ones
  const sectionNonzero = (sec: number): boolean =>
    [0, 1, 2, 3].some((i) => (rev[sec * 4 + i] ?? "0") !== "0");
  let out = "";
  let zeroPending = false;
  for (let pos = rev.length - 1; pos >= 0; pos--) {
    const d = Number(rev[pos]);
    if (d === 0) {
      if (out) zeroPending = true;
    } else {
      if (zeroPending && out) out += "零";
      zeroPending = false;
      out += digits[d]! + small[pos % 4]!;
    }
    if (pos % 4 === 0 && pos > 0 && sectionNonzero(pos / 4)) {
      out += BIG110[pos / 4]!;
      zeroPending = false;
    }
  }
  if (!formal && out.startsWith("一十")) out = out.slice(1);
  return out;
}

export interface Decimal110 { negative: boolean; int: string; frac: string }

/** Exact decimal parse from string|number. Throws Error with reason. */
export function parseDecimal110(raw: unknown): Decimal110 {
  let s: string;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) throw new Error("value must be a finite number or a decimal string");
    s = String(raw);
    if (/[eE]/.test(s))
      throw new Error(`value ${s} is in exponent form — send it as an exact decimal string instead, e.g. "123450000000"`);
  } else if (typeof raw === "string") {
    s = raw.trim()
      .replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10))
      .replace(/．/g, ".").replace(/[－−]/g, "-")
      .replace(/^(人民币|RMB|¥|￥)\s*/i, "").replace(/\s*元$/, "");
    if (/^\$/.test(s))
      throw new Error("amount wording here is RMB （人民币）; a $ amount was given — convert the currency first or remove the $ if it is RMB");
    if (s.includes(",")) {
      if (!/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s))
        throw new Error(`value "${raw.slice(0, 40)}" has misplaced thousands commas — send plain digits, e.g. "12345.67"`);
      s = s.replace(/,/g, "");
    }
  } else {
    throw new Error("value must be a number or a decimal string, e.g. 12345.67 or \"12345.67\"");
  }
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new Error(`value "${String(raw).slice(0, 40)}" is not a plain decimal number (digits with an optional decimal point)`);
  const int = m[2]!.replace(/^0+(?=\d)/, "");
  const frac = (m[3] ?? "").replace(/0+$/, "");
  if (int.length > 20)
    throw new Error("integer part is beyond 9999京 (20 digits) — split it or check the value");
  if (frac.length > 20)
    throw new Error("more than 20 decimal places — send fewer digits");
  const negative = m[1] === "-" && !(int === "0" && frac === "");
  return { negative, int, frac };
}

export function chinesePlain110(d: Decimal110): string {
  let out = chineseInteger110(d.int, false);
  if (d.frac) out += "点" + [...d.frac].map((c) => PLAIN_DIGITS110[Number(c)]!).join("");
  return (d.negative ? "负" : "") + out;
}

/** RMB formal amount. Refuses >2 significant decimal places (no silent
 *  rounding of money). */
export function chineseAmount110(d: Decimal110): string {
  if (d.frac.length > 2)
    throw new Error(`amount has ${d.frac.length} decimal places; RMB formal amount goes to 分 (2 places) — round it yourself first so the rounding is your decision, then retry`);
  const jiao = Number(d.frac[0] ?? "0");
  const fen = Number(d.frac[1] ?? "0");
  let out = chineseInteger110(d.int, true) + "元";
  if (jiao === 0 && fen === 0) out += "整";
  else if (fen === 0) out += FORMAL_DIGITS110[jiao]! + "角整";
  else if (jiao === 0) out += "零" + FORMAL_DIGITS110[fen]! + "分";
  else out += FORMAL_DIGITS110[jiao]! + "角" + FORMAL_DIGITS110[fen]! + "分";
  return (d.negative ? "负" : "") + out;
}

const DIGIT_VALUE110: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 两: 2, 贰: 2, 三: 3, 叁: 3, 四: 4, 肆: 4,
  五: 5, 伍: 5, 六: 6, 陆: 6, 七: 7, 柒: 7, 八: 8, 捌: 8, 九: 9, 玖: 9,
};
const SMALL_VALUE110: Record<string, bigint> = {
  十: 10n, 拾: 10n, 百: 100n, 佰: 100n, 千: 1000n, 仟: 1000n,
};
const BIG_VALUE110: Record<string, bigint> = {
  万: 10_000n, 亿: 100_000_000n, 兆: 1_000_000_000_000n, 京: 10_000_000_000_000_000n,
};

/** Chinese integer (plain or formal) -> BigInt. Strict about order and
 *  doubled digits/units so a mis-copied amount fails loudly. */
export function parseChineseInteger110(s: string): bigint {
  if (!s) throw new Error("empty Chinese numeral");
  let total = 0n, section = 0n;
  let pending: number | null = null; // digit awaiting a unit or the end
  let lastSmall: bigint | null = null;
  let lastBig: bigint | null = null;
  let sawAny = false;
  for (const ch of s) {
    if (ch in DIGIT_VALUE110) {
      const d = DIGIT_VALUE110[ch]!;
      if (pending !== null && pending !== 0)
        throw new Error(`"${s}" has two digits in a row near "${ch}" — a unit （十百千万…） is missing or a digit is duplicated`);
      if (pending === 0 && d === 0)
        throw new Error(`"${s}" has doubled 零`);
      pending = d; sawAny = true;
    } else if (ch in SMALL_VALUE110) {
      const unit = SMALL_VALUE110[ch]!;
      if (pending === null) {
        // Leading 十/拾 means 一十； anywhere else a unit needs its digit.
        if ((ch === "十" || ch === "拾") && !sawAny) pending = 1;
        else throw new Error(`"${s}": unit "${ch}" has no digit before it`);
      }
      if (pending === 0)
        throw new Error(`"${s}": 零 cannot take unit "${ch}"`);
      if (lastSmall !== null && unit >= lastSmall)
        throw new Error(`"${s}": units out of order near "${ch}" （千>百>十 within each 万/亿 section)`);
      section += BigInt(pending) * unit;
      pending = null; lastSmall = unit; sawAny = true;
    } else if (ch in BIG_VALUE110) {
      const unit = BIG_VALUE110[ch]!;
      if (lastBig !== null && unit >= lastBig)
        throw new Error(`"${s}": section units out of order or repeated near "${ch}" （京>兆>亿>万）`);
      section += BigInt(pending ?? 0);
      if (section === 0n)
        throw new Error(`"${s}": "${ch}" has no number before it`);
      total += section * unit;
      section = 0n; pending = null; lastSmall = null; lastBig = unit; sawAny = true;
    } else {
      throw new Error(`"${s}": character "${ch}" is not part of a Chinese numeral`);
    }
  }
  total += section + BigInt(pending ?? 0);
  if (total >= 10n ** 20n)
    throw new Error(`"${s}" is beyond 9999京`);
  return total;
}

/** Parse a Chinese numeral or RMB formal amount -> exact decimal string. */
export function parseChinese110(raw: string): string {
  let s = raw.trim().replace(/\s+/g, "").replace(/^人民币/, "");
  if (!s) throw new Error("value is empty — send a Chinese numeral like 一万零一 or an amount like 壹万元整");
  let negative = false;
  if (s.startsWith("负")) { negative = true; s = s.slice(1); }
  let frac = "";
  if (s.includes("元")) {
    const [intPart, rest, ...more] = s.split("元");
    if (more.length) throw new Error(`"${raw.slice(0, 40)}" contains 元 more than once`);
    const tail = rest ?? "";
    let jiao = 0, fen = 0;
    if (tail === "整" || tail === "") { /* whole yuan */ }
    else {
      const m = /^(?:(.)角)?(?:整|(.)分)?$/.exec(tail);
      const m2 = /^零(.)分$/.exec(tail);
      if (m2) { fen = DIGIT_VALUE110[m2[1]!] ?? -1; }
      else if (m && (m[1] || m[2])) {
        if (m[1]) jiao = DIGIT_VALUE110[m[1]] ?? -1;
        if (m[2]) fen = DIGIT_VALUE110[m[2]] ?? -1;
      } else throw new Error(`amount tail "${tail}" is not 角/分/整 wording, e.g. 壹元伍角整 or 壹元零伍分`);
      if (jiao < 0 || fen < 0 || (tail.includes("角") && jiao === 0))
        throw new Error(`amount tail "${tail}" has a non-digit or 零角 — write 零X分 when 角 is zero`);
    }
    frac = (jiao || fen) ? `${jiao}${fen}`.replace(/0$/, "") : "";
    const intVal = parseChineseInteger110(intPart!);
    return `${negative && (intVal !== 0n || frac) ? "-" : ""}${intVal}${frac ? "." + frac : ""}`;
  }
  if (s.includes("点")) {
    const [intPart, fracPart, ...more] = s.split("点");
    if (more.length || !fracPart) throw new Error(`"${raw.slice(0, 40)}": 点 must be followed by decimal digits, e.g. 三点一四`);
    if (fracPart.length > 20) throw new Error("more than 20 decimal places");
    for (const ch of fracPart)
      if (!(ch in DIGIT_VALUE110))
        throw new Error(`decimal part "${fracPart}": "${ch}" is not a digit — after 点 each digit is read singly （三点一四）`);
    frac = [...fracPart].map((c) => String(DIGIT_VALUE110[c]!)).join("").replace(/0+$/, "");
    const intVal = parseChineseInteger110(intPart!);
    return `${negative && (intVal !== 0n || frac) ? "-" : ""}${intVal}${frac ? "." + frac : ""}`;
  }
  const intVal = parseChineseInteger110(s);
  return `${negative && intVal !== 0n ? "-" : ""}${intVal}`;
}

const ROMAN_TABLE110: Array<[number, string]> = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];
export function toRoman110(n: number): string {
  let out = "";
  for (const [v, sym] of ROMAN_TABLE110)
    while (n >= v) { out += sym; n -= v; }
  return out;
}
export function fromRoman110(s: string): number {
  const up = s.trim().toUpperCase();
  if (!/^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(up) || !up)
    throw new Error(`"${s.slice(0, 40)}" is not a canonical Roman numeral (1-3999, e.g. MMXXVI; IIII/VV/IL are not standard)`);
  let n = 0, rest = up;
  for (const [v, sym] of ROMAN_TABLE110)
    while (rest.startsWith(sym)) { n += v; rest = rest.slice(sym.length); }
  return n;
}

export function radixConvert110(value: string, fromBase: number, toBase: number):
  { decimal: string; result: string } {
  const digits = "0123456789abcdefghijklmnopqrstuvwxyz";
  let s = value.trim().toLowerCase().replace(/_/g, "");
  let negative = false;
  if (s.startsWith("-") || s.startsWith("+")) { negative = s[0] === "-"; s = s.slice(1); }
  const prefixBase = s.startsWith("0x") ? 16 : s.startsWith("0b") ? 2 : s.startsWith("0o") ? 8 : null;
  if (prefixBase !== null) {
    if (prefixBase !== fromBase)
      throw new Error(`value has a 0${s[1]} prefix (base ${prefixBase}) but fromBase=${fromBase} — make them agree`);
    s = s.slice(2);
  }
  if (!s) throw new Error("value has no digits");
  if (s.length > 4096) throw new Error("value is longer than 4096 digits");
  let n = 0n;
  for (const ch of s) {
    const d = digits.indexOf(ch);
    if (d < 0 || d >= fromBase)
      throw new Error(`digit "${ch}" is not valid in base ${fromBase}`);
    n = n * BigInt(fromBase) + BigInt(d);
  }
  const sign = negative && n !== 0n ? "-" : "";
  return { decimal: sign + n.toString(10), result: sign + n.toString(toBase) };
}

const SPEC110: Record<string, string[]> = {
  op: ["op", "action", "mode"],
  value: ["value", "number", "amount", "input", "text"],
  fromBase: ["fromBase", "from_base", "base", "from"],
  toBase: ["toBase", "to_base", "targetBase", "to"],
};
const OP_FIELDS110: Record<string, string[]> = {
  chinese: ["value"],
  amount: ["value"],
  parse: ["value"],
  roman: ["value"],
  radix: ["value", "fromBase", "toBase"],
};

export function registerCapability110Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const numberFormat: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC110, "number_format", { allowedText: "op, value, fromBase, toBase" });
    const field = (name: string): unknown => toolSpecField(a, SPEC110, name, "number_format", "strict");
    const opRaw = field("op");
    let op = opRaw === undefined ? "chinese"
      : typeof opRaw === "string" ? opRaw.trim().toLowerCase().replace(/[\s-]+/g, "_")
      : bad("op must be a string: chinese, amount, parse, roman, or radix");
    if (["zh", "chinese_number", "中文", "中文数字", "读数"].includes(op)) op = "chinese";
    if (["rmb", "formal", "大写", "大写金额", "金额大写", "人民币", "发票大写"].includes(op)) op = "amount";
    if (["from_chinese", "中文转数字", "解析", "反读"].includes(op)) op = "parse";
    if (["罗马", "罗马数字"].includes(op)) op = "roman";
    if (["base", "进制", "进制转换"].includes(op)) op = "radix";
    if (!OP_FIELDS110[op])
      bad(`op must be chinese, amount, parse, roman, or radix, got "${String(opRaw).slice(0, 40)}"`);
    for (const name of Object.keys(SPEC110)) {
      if (name === "op" || OP_FIELDS110[op]!.includes(name)) continue;
      if (field(name) !== undefined)
        bad(`${name} does not apply to op=${op}; op=${op} takes ${OP_FIELDS110[op]!.join(", ")}`);
    }
    const value = field("value");
    if (value === undefined)
      bad(`op=${op} needs value; nothing was done`);
    const run = <T,>(fn: () => T): T => {
      try { return fn(); } catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
    };

    if (op === "chinese" || op === "amount") {
      const d = run(() => parseDecimal110(value));
      const plain = chinesePlain110(d);
      const decimal = `${d.negative ? "-" : ""}${d.int}${d.frac ? "." + d.frac : ""}`;
      if (op === "amount") {
        const formal = run(() => chineseAmount110(d));
        return {
          text: `${decimal} 元的大写金额：人民币${formal} (formal RMB amount; 角/分/整 by invoice convention, no rounding applied).`,
          details: { op, decimal, chinese: plain, amountFormal: `人民币${formal}` },
        };
      }
      let formal: string | null = null;
      try { formal = chineseAmount110(d); } catch { formal = null; }
      return {
        text: `${decimal} 的中文读法：${plain}` +
          (formal ? `；大写金额：人民币${formal}。` : ` (more than 2 decimal places, so no 大写金额）.`) +
          ` Plain reading uses 二 not 两， leading 十 not 一十.`,
        details: { op, decimal, chinese: plain, amountFormal: formal ? `人民币${formal}` : null },
      };
    }
    if (op === "parse") {
      if (typeof value !== "string")
        bad("op=parse needs value as a Chinese numeral string, e.g. \"一万零一\" or \"壹万元整\"");
      const decimal = run(() => parseChinese110(value as string));
      return {
        text: `「${(value as string).trim().slice(0, 60)}」= ${decimal} (exact decimal; formal 壹拾佰仟 and plain 一十百千 both accepted, order strictly checked).`,
        details: { op, decimal },
      };
    }
    if (op === "roman") {
      const s = typeof value === "number" ? String(value)
        : typeof value === "string" ? value.trim() : bad("op=roman needs value as an integer 1-3999 or a Roman numeral string");
      if (/^\d+$/.test(s as string)) {
        const n = Number(s);
        if (n < 1 || n > 3999)
          bad(`Roman numerals here cover 1-3999 (no zero, no negatives); got ${s}`);
        return {
          text: `${n} in Roman numerals: ${toRoman110(n)} (canonical form).`,
          details: { op, decimal: String(n), roman: toRoman110(n) },
        };
      }
      const n = run(() => fromRoman110(s as string));
      return {
        text: `${(s as string).toUpperCase()} = ${n} (canonical Roman numeral checked).`,
        details: { op, decimal: String(n), roman: (s as string).toUpperCase() },
      };
    }
    // op=radix
    const baseOpt = (name: string): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const n = typeof v === "number" ? v
        : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isInteger(n) || n < 2 || n > 36)
        bad(`${name} must be an integer base 2-36`);
      return n;
    };
    let valueStr = "";
    if (typeof value === "number") {
      if (!Number.isSafeInteger(value))
        bad("op=radix with a numeric value needs a safe integer — send large or fractional values as a string");
      valueStr = String(value);
    } else if (typeof value === "string") valueStr = value;
    else bad("op=radix needs value as a digit string, e.g. \"0xFF\" or \"1010\"");
    const probe = (valueStr as string).trim().toLowerCase().replace(/^[+-]/, "");
    const detected = probe.startsWith("0x") ? 16 : probe.startsWith("0b") ? 2 : probe.startsWith("0o") ? 8 : 10;
    const fromBase = baseOpt("fromBase") ?? detected;
    const toBase = baseOpt("toBase") ?? 16;
    const { decimal, result } = run(() => radixConvert110(valueStr as string, fromBase, toBase));
    const mag = BigInt(decimal.replace("-", ""));
    const sign = decimal.startsWith("-") ? "-" : "";
    return {
      text: `${(valueStr as string).trim().slice(0, 60)} (base ${fromBase}) = ${result} (base ${toBase}); ` +
        `decimal ${decimal}, binary ${sign}${mag.toString(2)}, octal ${sign}${mag.toString(8)}, hex ${sign}${mag.toString(16)} (exact BigInt arithmetic, digits beyond the base are refused).`,
      details: {
        op, fromBase, toBase, result, decimal,
        binary: sign + mag.toString(2), octal: sign + mag.toString(8), hex: sign + mag.toString(16),
      },
    };
  };

  registry.register({
    name: "number_format",
    description: "Deterministic number wording and base conversion — never write these from memory （大写金额 中文数字 罗马数字 进制转换）. op=chinese (default) value -> Chinese reading plus RMB formal amount when it fits 2 decimal places. op=amount value -> 人民币大写金额 for invoices/contracts （壹拾佰仟， 角/分/整； refuses >2 decimal places instead of rounding money). op=parse value=Chinese numeral or formal amount string -> exact decimal (strict order check catches mis-copied amounts). op=roman value=1-3999 or Roman string -> the other form (canonical only). op=radix value (+fromBase/toBase 2-36, 0x/0b/0o prefixes detected) -> converted digits plus decimal/binary/octal/hex, exact for big integers. Send value as a string for exact decimals, e.g. \"12345.67\".",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC110).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "chinese (default), amount, parse, roman, or radix",
            value: "the number (string for exact decimals) or, for op=parse, the Chinese numeral string",
            fromBase: "op=radix: source base 2-36 (default: 0x/0b/0o prefix, else 10)",
            toBase: "op=radix: target base 2-36 (default 16)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, numberFormat);
}
