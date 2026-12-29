// loop114 capability batch: math_calc — deterministic arithmetic,
// statistics, percentages and ratio splitting — zero new
// dependencies, no credentials/cost/network, read-only (returns
// text, writes no file, evaluates no code: a hand-written parser,
// never eval/Function).
// Gap evidence: the 144-tool catalog has finance_calc (loans),
// number_format (wording/radix), convert_units, date_calc and
// ip_calc, but nothing for plain arithmetic — "1234*56+789/3,
// 0.1+0.2, 这组数的平均/中位数/标准差, 从 80 涨到 100 是百分之几,
// 1000 按 2:3:5 分" was computed by the model in its head (or via
// code_run, which is heavier and approval-gated), which drops
// carries, prints 0.30000000000000004 and rounds split shares so
// they no longer add up to the total.
// Exactness rules stated in results: decimal literals and
// + - * / mod integer powers are exact rational (BigInt)
// arithmetic — 0.1+0.2 is 0.3, 1/3 is shown as the fraction 1/3
// with an approximate decimal, never a silently rounded decimal.
// Transcendental functions (sqrt of non-squares, sin, ln, pi...)
// are floating point and marked approximate. "%" in an expression
// is postfix /100 only (200+10% is 200.1; a 10% rise is
// 200*(1+10%) or op=percent) — stated in the tool description so
// weak models do not relay the wrong reading. Trig is radians;
// sind/cosd/tand take degrees. Ratio-split shares are rounded by
// largest remainder so the rounded shares always sum to the
// (rounded) total, and that is stated. Division by zero, 0^0,
// sqrt/log domain errors, unknown variables/functions/fields and
// credential-shaped fields refuse by name, nothing guessed.
// Pick-not-type: no system-known candidate set here (the user
// supplies the numbers), so nothing is auto-filled or auto-run.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolOnlyFields, toolRefuseCredentialKey, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

/* ---------- exact rationals ---------- */

export interface Rat114 { n: bigint; d: bigint } // d > 0, reduced
export type Val114 =
  | { exact: true; rat: Rat114 }
  | { exact: false; approx: number };

const MAX_DIGITS114 = 10000;

function bgcd114(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a; b = b < 0n ? -b : b;
  while (b !== 0n) { const t = a % b; a = b; b = t; }
  return a;
}

export function rat114(n: bigint, d: bigint = 1n): Rat114 {
  if (d === 0n) throw new Error("division by zero");
  if (d < 0n) { n = -n; d = -d; }
  if (n === 0n) return { n: 0n, d: 1n };
  const g = bgcd114(n, d);
  const r = { n: n / g, d: d / g };
  if (r.n.toString().length > MAX_DIGITS114 || r.d.toString().length > MAX_DIGITS114)
    throw new Error(`result is too large (over ${MAX_DIGITS114} digits) — break the calculation into smaller steps`);
  return r;
}

const ratAdd114 = (a: Rat114, b: Rat114): Rat114 => rat114(a.n * b.d + b.n * a.d, a.d * b.d);
const ratSub114 = (a: Rat114, b: Rat114): Rat114 => rat114(a.n * b.d - b.n * a.d, a.d * b.d);
const ratMul114 = (a: Rat114, b: Rat114): Rat114 => rat114(a.n * b.n, a.d * b.d);
const ratDiv114 = (a: Rat114, b: Rat114): Rat114 => {
  if (b.n === 0n) throw new Error("division by zero — the divisor is 0, so the result is undefined");
  return rat114(a.n * b.d, a.d * b.n);
};
const ratCmp114 = (a: Rat114, b: Rat114): number => {
  const l = a.n * b.d, r = b.n * a.d;
  return l < r ? -1 : l > r ? 1 : 0;
};

/** Rational -> float without overflow for huge/tiny magnitudes. */
export function ratToFloat114(r: Rat114): number {
  if (r.n === 0n) return 0;
  const neg = r.n < 0n;
  const ns = (neg ? -r.n : r.n).toString();
  const ds = r.d.toString();
  const take = 17;
  const nHead = Number(ns.slice(0, take));
  const dHead = Number(ds.slice(0, take));
  const exp = (ns.length - Math.min(take, ns.length)) - (ds.length - Math.min(take, ds.length));
  const v = (nHead / dHead) * 10 ** exp;
  return neg ? -v : v;
}

const valFloat114 = (v: Val114): number => v.exact ? ratToFloat114(v.rat) : v.approx;
const exactVal114 = (r: Rat114): Val114 => ({ exact: true, rat: r });
function approxVal114(x: number, what = "result"): Val114 {
  if (Number.isNaN(x)) throw new Error(`${what} is undefined (not a number) for these inputs`);
  if (!Number.isFinite(x)) throw new Error(`${what} overflows — the magnitude is beyond floating-point range; break the calculation into smaller steps`);
  return { exact: false, approx: x };
}

/** Parse a plain decimal string (optional sign, fraction, exponent,
 *  万/亿 suffix, trailing %) into an exact rational. */
export function parseDecimal114(raw: string): Rat114 {
  let s = raw.trim().replace(/，/g, ",");
  if (s === "") throw new Error("empty number");
  let mult = 1n;
  let percent = false;
  if (s.endsWith("%") || s.endsWith("％")) { s = s.slice(0, -1).trim(); percent = true; }
  if (s.endsWith("万")) { s = s.slice(0, -1).trim(); mult = 10000n; }
  else if (s.endsWith("亿")) { s = s.slice(0, -1).trim(); mult = 100000000n; }
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (s.includes(",")) throw new Error(`"${raw.slice(0, 40)}" has a comma that is not a thousands separator (write 1000 or 1,000)`);
  const m = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(s);
  if (!m) throw new Error(`"${raw.slice(0, 40)}" is not a number — send a plain decimal like 1234.56, 3.5万 or 1.2e3`);
  const intPart = m[2] ?? "";
  const fracPart = m[3] ?? m[4] ?? "";
  if (intPart.length + fracPart.length > 200)
    throw new Error(`"${raw.slice(0, 40)}..." has over 200 digits — that is beyond what this calculator accepts`);
  let n = BigInt((intPart + fracPart) || "0");
  let d = 10n ** BigInt(fracPart.length);
  const exp = m[5] ? Number(m[5]) : 0;
  if (Math.abs(exp) > 10000) throw new Error(`exponent ${exp} is too large (cap 10000)`);
  if (exp > 0) n *= 10n ** BigInt(exp); else if (exp < 0) d *= 10n ** BigInt(-exp);
  if (m[1] === "-") n = -n;
  let r = rat114(n, d);
  if (mult !== 1n) r = ratMul114(r, rat114(mult));
  if (percent) r = ratDiv114(r, rat114(100n));
  return r;
}

/* ---------- formatting ---------- */

function terminatingDecimal114(r: Rat114): string | null {
  let d = r.d;
  while (d % 2n === 0n) d /= 2n;
  while (d % 5n === 0n) d /= 5n;
  if (d !== 1n) return null;
  // scale to a power of ten
  let num = r.n, den = r.d, places = 0;
  while (den > 1n) {
    if (den % 2n === 0n) { den /= 2n; num *= 5n; }
    else { den /= 5n; num *= 2n; }
    places++;
  }
  const neg = num < 0n;
  let digits = (neg ? -num : num).toString();
  if (places === 0) return (neg ? "-" : "") + digits;
  digits = digits.padStart(places + 1, "0");
  const intPart = digits.slice(0, digits.length - places);
  const fracPart = digits.slice(digits.length - places).replace(/0+$/, "");
  return (neg ? "-" : "") + intPart + (fracPart ? "." + fracPart : "");
}

function approxDecimal114(x: number): string {
  if (x === 0) return "0";
  const s = x.toPrecision(12);
  if (s.includes("e") || s.includes("E")) {
    const [mant, exp] = s.split(/[eE]/);
    return `${mant!.replace(/\.?0+$/, "")}e${Number(exp)}`;
  }
  return s.replace(/\.?0+$/, "");
}

/** Round half away from zero to `decimals` places, exact for rationals. */
export function roundRat114(r: Rat114, decimals: number): Rat114 {
  const scale = 10n ** BigInt(decimals);
  const scaled = r.n * scale;
  let q = scaled / r.d; // truncates toward zero
  const rem = scaled % r.d;
  if ((rem < 0n ? -rem : rem) * 2n >= r.d) q += scaled < 0n ? -1n : 1n;
  return rat114(q, scale);
}

export function formatRat114(r: Rat114, decimals?: number): string {
  if (decimals !== undefined) {
    const rounded = roundRat114(r, decimals);
    const dec = terminatingDecimal114(rounded) ?? approxDecimal114(ratToFloat114(rounded));
    if (decimals === 0 || dec.includes("e")) return dec;
    const [i, f = ""] = dec.split(".");
    return `${i}.${f.padEnd(decimals, "0")}`;
  }
  const dec = terminatingDecimal114(r);
  if (dec !== null) return dec;
  return `${r.n}/${r.d} (≈ ${approxDecimal114(ratToFloat114(r))})`;
}

export function formatVal114(v: Val114, decimals?: number): string {
  if (v.exact) return formatRat114(v.rat, decimals);
  if (decimals !== undefined) {
    const f = 10 ** decimals;
    const rounded = Math.round((v.approx + Math.sign(v.approx) * Number.EPSILON) * f) / f;
    return rounded.toFixed(decimals);
  }
  return `≈ ${approxDecimal114(v.approx)}`;
}

/* ---------- expression parser (no eval) ---------- */

const FUNCTIONS114: Record<string, { min: number; max: number }> = {
  sqrt: { min: 1, max: 1 }, cbrt: { min: 1, max: 1 }, abs: { min: 1, max: 1 },
  floor: { min: 1, max: 1 }, ceil: { min: 1, max: 1 }, trunc: { min: 1, max: 1 },
  sign: { min: 1, max: 1 }, round: { min: 1, max: 2 },
  exp: { min: 1, max: 1 }, ln: { min: 1, max: 1 }, log10: { min: 1, max: 1 },
  log2: { min: 1, max: 1 }, log: { min: 1, max: 2 },
  sin: { min: 1, max: 1 }, cos: { min: 1, max: 1 }, tan: { min: 1, max: 1 },
  asin: { min: 1, max: 1 }, acos: { min: 1, max: 1 }, atan: { min: 1, max: 1 },
  atan2: { min: 2, max: 2 }, sinh: { min: 1, max: 1 }, cosh: { min: 1, max: 1 },
  tanh: { min: 1, max: 1 }, sind: { min: 1, max: 1 }, cosd: { min: 1, max: 1 },
  tand: { min: 1, max: 1 }, gcd: { min: 2, max: 64 }, lcm: { min: 2, max: 64 },
  mod: { min: 2, max: 2 }, fact: { min: 1, max: 1 }, factorial: { min: 1, max: 1 },
  min: { min: 1, max: 256 }, max: { min: 1, max: 256 },
  sum: { min: 1, max: 256 }, avg: { min: 1, max: 256 }, mean: { min: 1, max: 256 },
  hypot: { min: 2, max: 64 },
};
const CONSTANTS114: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

type Tok114 =
  | { t: "num"; rat: Rat114; raw: string }
  | { t: "ident"; name: string }
  | { t: "op"; op: string };

function tokenize114(srcRaw: string): Tok114[] {
  const src = srcRaw
    .replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10))
    .replace(/．/g, ".").replace(/＋/g, "+").replace(/[－−–]/g, "-")
    .replace(/[×✕·]/g, "*").replace(/÷/g, "/").replace(/％/g, "%")
    .replace(/（/g, "(").replace(/）/g, ")").replace(/，/g, ",")
    .replace(/π/g, " pi ").replace(/τ/g, " tau ");
  const toks: Tok114[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i;
      while (j < src.length && /[0-9_]/.test(src[j]!)) j++;
      if (src[j] === ".") { j++; while (j < src.length && /[0-9]/.test(src[j]!)) j++; }
      // exponent only when e is followed by digit or sign+digit (2e = 2*e)
      if ((src[j] === "e" || src[j] === "E") &&
          (/[0-9]/.test(src[j + 1] ?? "") || (/[+-]/.test(src[j + 1] ?? "") && /[0-9]/.test(src[j + 2] ?? "")))) {
        j++;
        if (/[+-]/.test(src[j] ?? "")) j++;
        while (j < src.length && /[0-9]/.test(src[j]!)) j++;
      }
      let raw = src.slice(i, j).replace(/_/g, "");
      if (src[j] === "万" || src[j] === "亿") { raw += src[j]; j++; }
      toks.push({ t: "num", rat: parseDecimal114(raw), raw });
      i = j; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j]!)) j++;
      toks.push({ t: "ident", name: src.slice(i, j) });
      i = j; continue;
    }
    if (c === "/" && src[i + 1] === "/") { toks.push({ t: "op", op: "//" }); i += 2; continue; }
    if (c === "*" && src[i + 1] === "*") { toks.push({ t: "op", op: "^" }); i += 2; continue; }
    if ("+-*/^%!(),".includes(c)) { toks.push({ t: "op", op: c }); i++; continue; }
    if (c === "√") { toks.push({ t: "ident", name: "sqrt" }); i++; continue; }
    if (c === "²") { toks.push({ t: "op", op: "^" }); toks.push({ t: "num", rat: rat114(2n), raw: "2" }); i++; continue; }
    if (c === "³") { toks.push({ t: "op", op: "^" }); toks.push({ t: "num", rat: rat114(3n), raw: "3" }); i++; continue; }
    if (c === "=") throw new Error("send just the expression, without \"=\" — e.g. \"1234*56+789/3\"");
    throw new Error(`unexpected character "${c}" at position ${i + 1} in the expression`);
  }
  return toks;
}

function intRat114(v: Val114, what: string): bigint {
  if (!v.exact || v.rat.d !== 1n)
    throw new Error(`${what} needs an integer, got ${formatVal114(v)}`);
  return v.rat.n;
}

function powVal114(base: Val114, exp: Val114): Val114 {
  if (exp.exact && exp.rat.d === 1n) {
    const e = exp.rat.n;
    if (e === 0n) {
      if (base.exact && base.rat.n === 0n)
        throw new Error("0^0 is undefined — it has no agreed value, so it is refused instead of guessed");
      return exactVal114(rat114(1n));
    }
    if (base.exact) {
      if (base.rat.n === 0n) {
        if (e < 0n) throw new Error("0 raised to a negative power is division by zero — undefined");
        return exactVal114(rat114(0n));
      }
      const estDigits = Number(e < 0n ? -e : e) *
        Math.max(base.rat.n.toString().length, base.rat.d.toString().length);
      if (estDigits > MAX_DIGITS114)
        throw new Error(`that power would produce over ${MAX_DIGITS114} digits — refused before computing; use a smaller exponent`);
      const ae = e < 0n ? -e : e;
      const n = base.rat.n ** ae, d = base.rat.d ** ae;
      return exactVal114(e < 0n ? rat114(d, n) : rat114(n, d));
    }
  }
  const b = valFloat114(base), e = valFloat114(exp);
  if (b === 0 && e === 0) throw new Error("0^0 is undefined — refused instead of guessed");
  if (b < 0 && !Number.isInteger(e))
    throw new Error(`a negative base (${approxDecimal114(b)}) to a fractional power (${approxDecimal114(e)}) is not a real number`);
  if (b === 0 && e < 0) throw new Error("0 raised to a negative power is division by zero — undefined");
  return approxVal114(b ** e, "power result");
}

function applyFunction114(name: string, args: Val114[]): Val114 {
  const f = (x: number) => approxVal114(x, `${name} result`);
  const x = () => valFloat114(args[0]!);
  switch (name) {
    case "abs": return args[0]!.exact
      ? exactVal114(rat114(args[0]!.rat.n < 0n ? -args[0]!.rat.n : args[0]!.rat.n, args[0]!.rat.d))
      : f(Math.abs(x()));
    case "floor": case "ceil": case "trunc": {
      if (args[0]!.exact) {
        const { n, d } = args[0]!.rat;
        let q = n / d; const rem = n % d;
        if (rem !== 0n && name === "floor" && n < 0n) q -= 1n;
        if (rem !== 0n && name === "ceil" && n > 0n) q += 1n;
        return exactVal114(rat114(q));
      }
      return f(name === "floor" ? Math.floor(x()) : name === "ceil" ? Math.ceil(x()) : Math.trunc(x()));
    }
    case "sign": {
      const s = args[0]!.exact
        ? (args[0]!.rat.n > 0n ? 1 : args[0]!.rat.n < 0n ? -1 : 0) : Math.sign(x());
      return exactVal114(rat114(BigInt(s)));
    }
    case "round": {
      const dec = args.length > 1 ? Number(intRat114(args[1]!, "round decimals")) : 0;
      if (dec < -15 || dec > 15) throw new Error("round decimals must be between -15 and 15");
      if (args[0]!.exact) {
        if (dec >= 0) return exactVal114(roundRat114(args[0]!.rat, dec));
        const scale = rat114(10n ** BigInt(-dec));
        return exactVal114(ratMul114(roundRat114(ratDiv114(args[0]!.rat, scale), 0), scale));
      }
      const m = 10 ** dec;
      return f(Math.round(x() * m) / m);
    }
    case "sqrt": {
      if (args[0]!.exact) {
        const { n, d } = args[0]!.rat;
        if (n < 0n) throw new Error(`sqrt of a negative number (${formatVal114(args[0]!)}) is not a real number`);
        const isqrt = (v: bigint): bigint => {
          if (v < 2n) return v;
          let lo = 1n, hi = v;
          while (lo <= hi) { const mid = (lo + hi) / 2n; const sq = mid * mid;
            if (sq === v) return mid; if (sq < v) lo = mid + 1n; else hi = mid - 1n; }
          return -1n;
        };
        const sn = isqrt(n), sd = isqrt(d);
        if (sn >= 0n && sd >= 0n) return exactVal114(rat114(sn, sd));
      }
      if (x() < 0) throw new Error(`sqrt of a negative number (${approxDecimal114(x())}) is not a real number`);
      return f(Math.sqrt(x()));
    }
    case "cbrt": {
      if (args[0]!.exact) {
        const { n, d } = args[0]!.rat;
        const icbrt = (v: bigint): bigint => {
          const neg = v < 0n; const a = neg ? -v : v;
          let lo = 0n, hi = a;
          while (lo <= hi) { const mid = (lo + hi) / 2n; const cu = mid ** 3n;
            if (cu === a) return neg ? -mid : mid;
            if (cu < a) lo = mid + 1n; else hi = mid - 1n; }
          return neg ? 1n : -1n; // sentinel: no exact root (sign-flipped impossible value)
        };
        const cn = icbrt(n), cd = icbrt(d);
        if (cd > 0n && cn ** 3n === n) return exactVal114(rat114(cn, cd));
      }
      return f(Math.cbrt(x()));
    }
    case "exp": return f(Math.exp(x()));
    case "ln": case "log10": case "log2": case "log": {
      const base = name === "log" && args.length > 1 ? valFloat114(args[1]!) : undefined;
      if (x() <= 0) throw new Error(`${name} of ${approxDecimal114(x())} is undefined — the argument must be positive`);
      if (base !== undefined && (base <= 0 || base === 1))
        throw new Error(`log base must be positive and not 1, got ${approxDecimal114(base)}`);
      return f(name === "ln" || (name === "log" && base === undefined) ? Math.log(x())
        : name === "log10" ? Math.log10(x()) : name === "log2" ? Math.log2(x())
        : Math.log(x()) / Math.log(base!));
    }
    case "sin": return f(Math.sin(x())); case "cos": return f(Math.cos(x()));
    case "tan": return f(Math.tan(x()));
    case "sind": return f(Math.sin(x() * Math.PI / 180));
    case "cosd": return f(Math.cos(x() * Math.PI / 180));
    case "tand": return f(Math.tan(x() * Math.PI / 180));
    case "asin": case "acos": {
      if (x() < -1 || x() > 1) throw new Error(`${name} argument must be between -1 and 1, got ${approxDecimal114(x())}`);
      return f(name === "asin" ? Math.asin(x()) : Math.acos(x()));
    }
    case "atan": return f(Math.atan(x()));
    case "atan2": return f(Math.atan2(x(), valFloat114(args[1]!)));
    case "sinh": return f(Math.sinh(x())); case "cosh": return f(Math.cosh(x()));
    case "tanh": return f(Math.tanh(x()));
    case "hypot": return f(Math.hypot(...args.map(valFloat114)));
    case "gcd": case "lcm": {
      const ints = args.map((a, i) => intRat114(a, `${name} argument ${i + 1}`));
      if (name === "gcd") {
        if (ints.every((v) => v === 0n)) throw new Error("gcd(0, 0) is undefined — every number divides 0");
        return exactVal114(rat114(ints.reduce((g, v) => bgcd114(g, v), 0n)));
      }
      if (ints.some((v) => v === 0n)) return exactVal114(rat114(0n));
      let l = 1n;
      for (const v of ints) {
        l = (l / bgcd114(l, v)) * (v < 0n ? -v : v);
        if (l.toString().length > MAX_DIGITS114)
          throw new Error(`lcm result is too large (over ${MAX_DIGITS114} digits)`);
      }
      return exactVal114(rat114(l));
    }
    case "mod": {
      const [a, b] = args as [Val114, Val114];
      if (b.exact && b.rat.n === 0n) throw new Error("mod by zero is undefined — the divisor is 0");
      if (a.exact && b.exact) {
        const q = ratDiv114(a.rat, b.rat);
        let fl = q.n / q.d; if (q.n % q.d !== 0n && q.n < 0n) fl -= 1n;
        return exactVal114(ratSub114(a.rat, ratMul114(b.rat, rat114(fl))));
      }
      const bf = valFloat114(b);
      if (bf === 0) throw new Error("mod by zero is undefined — the divisor is 0");
      return f(((valFloat114(a) % bf) + bf) % bf);
    }
    case "fact": case "factorial": {
      const n = intRat114(args[0]!, "factorial");
      if (n < 0n) throw new Error(`factorial of a negative number (${n}) is undefined`);
      if (n > 500n) throw new Error("factorial is capped at 500! — larger factorials are refused, not approximated");
      let r = 1n; for (let k = 2n; k <= n; k++) r *= k;
      return exactVal114(rat114(r));
    }
    case "min": case "max": {
      if (args.every((a) => a.exact)) {
        let best = args[0]!.rat;
        for (const a of args.slice(1))
          if ((name === "min" && ratCmp114(a.rat, best) < 0) ||
              (name === "max" && ratCmp114(a.rat, best) > 0)) best = a.rat;
        return exactVal114(best);
      }
      const xs = args.map(valFloat114);
      return f(name === "min" ? Math.min(...xs) : Math.max(...xs));
    }
    case "sum": case "avg": case "mean": {
      if (args.every((a) => a.exact)) {
        const s = args.reduce((acc, a) => ratAdd114(acc, a.rat), rat114(0n));
        return exactVal114(name === "sum" ? s : ratDiv114(s, rat114(BigInt(args.length))));
      }
      const s = args.reduce((acc, a) => acc + valFloat114(a), 0);
      return f(name === "sum" ? s : s / args.length);
    }
    default: throw new Error(`unknown function "${name}"`);
  }
}

export function evaluate114(expression: string, variables: Record<string, Rat114> = {}): Val114 {
  if (expression.trim() === "") throw new Error("empty expression — send something like \"1234*56+789/3\"");
  if (expression.length > 2000) throw new Error("expression is over 2000 characters — split it into smaller calculations");
  const toks = tokenize114(expression);
  let pos = 0;
  const peek = (): Tok114 | undefined => toks[pos];
  const isOp = (op: string): boolean => { const t = peek(); return !!t && t.t === "op" && t.op === op; };

  function parseExpr(): Val114 {
    let v = parseTerm();
    while (isOp("+") || isOp("-")) {
      const op = (toks[pos++] as { op: string }).op;
      const rhs = parseTerm();
      v = v.exact && rhs.exact
        ? exactVal114(op === "+" ? ratAdd114(v.rat, rhs.rat) : ratSub114(v.rat, rhs.rat))
        : approxVal114(op === "+" ? valFloat114(v) + valFloat114(rhs) : valFloat114(v) - valFloat114(rhs));
    }
    return v;
  }
  function parseTerm(): Val114 {
    let v = parseUnary();
    for (;;) {
      const t = peek();
      let op: string | null = null;
      if (t && t.t === "op" && (t.op === "*" || t.op === "/" || t.op === "//")) { op = t.op; pos++; }
      else if (t && t.t === "ident" && t.name === "mod") { op = "mod"; pos++; }
      else if (t && ((t.t === "op" && t.op === "(") || t.t === "ident")) {
        // implicit multiplication: 2pi, 2(3+4), (1+2)(3+4), 3x
        if (t.t === "ident" && !(t.name in CONSTANTS114) && !(t.name in variables) && !(t.name in FUNCTIONS114))
          throw new Error(`unknown name "${t.name}" — variables must be sent in the variables field, constants are pi/e/tau`);
        op = "*";
      } else break;
      const rhs = parseUnary();
      if (op === "*") v = v.exact && rhs.exact ? exactVal114(ratMul114(v.rat, rhs.rat))
        : approxVal114(valFloat114(v) * valFloat114(rhs));
      else if (op === "/") v = v.exact && rhs.exact ? exactVal114(ratDiv114(v.rat, rhs.rat))
        : (valFloat114(rhs) === 0
          ? (() => { throw new Error("division by zero — the divisor is 0, so the result is undefined"); })()
          : approxVal114(valFloat114(v) / valFloat114(rhs)));
      else if (op === "//") {
        const q = v.exact && rhs.exact ? exactVal114(ratDiv114(v.rat, rhs.rat))
          : approxVal114(valFloat114(v) / valFloat114(rhs));
        v = applyFunction114("floor", [q]);
      } else v = applyFunction114("mod", [v, rhs]);
    }
    return v;
  }
  function parseUnary(): Val114 {
    if (isOp("-")) { pos++; const v = parseUnary();
      return v.exact ? exactVal114(rat114(-v.rat.n, v.rat.d)) : approxVal114(-v.approx); }
    if (isOp("+")) { pos++; return parseUnary(); }
    return parsePower();
  }
  function parsePower(): Val114 {
    const base = parsePostfix();
    if (isOp("^")) { pos++; return powVal114(base, parseUnary()); }
    return base;
  }
  function parsePostfix(): Val114 {
    let v = parsePrimary();
    for (;;) {
      if (isOp("%")) {
        pos++;
        const t = peek();
        if (t && t.t === "num")
          throw new Error("\"%\" here is postfix percent (/100) — for a remainder use mod(a, b) or \"a mod b\", and for \"percent of\" use op=percent");
        v = v.exact ? exactVal114(ratDiv114(v.rat, rat114(100n))) : approxVal114(v.approx / 100);
      } else if (isOp("!")) {
        pos++;
        const t = peek();
        if (t && t.t === "num") throw new Error("unexpected number after \"!\" — write an operator between them, e.g. 3!*2");
        v = applyFunction114("fact", [v]);
      } else break;
    }
    return v;
  }
  function parsePrimary(): Val114 {
    const t = peek();
    if (!t) throw new Error("expression ends unexpectedly — an operator is missing its right-hand side");
    if (t.t === "num") { pos++; return exactVal114(t.rat); }
    if (t.t === "op" && t.op === "(") {
      pos++;
      const v = parseExpr();
      if (!isOp(")")) throw new Error("unbalanced parentheses — a \"(\" has no matching \")\"");
      pos++;
      return v;
    }
    if (t.t === "ident") {
      pos++;
      if (isOp("(")) {
        if (!(t.name in FUNCTIONS114))
          throw new Error(`unknown function "${t.name}" — supported: ${Object.keys(FUNCTIONS114).join(", ")}`);
        pos++;
        const args: Val114[] = [];
        if (!isOp(")")) {
          args.push(parseExpr());
          while (isOp(",")) { pos++; args.push(parseExpr()); }
        }
        if (!isOp(")")) throw new Error(`unbalanced parentheses in ${t.name}(...) — missing ")"`);
        pos++;
        const spec = FUNCTIONS114[t.name]!;
        if (args.length < spec.min || args.length > spec.max)
          throw new Error(`${t.name} takes ${spec.min === spec.max ? spec.min : `${spec.min}-${spec.max}`} argument(s), got ${args.length}`);
        return applyFunction114(t.name, args);
      }
      if (t.name in variables) return exactVal114(variables[t.name]!);
      if (t.name in CONSTANTS114) return approxVal114(CONSTANTS114[t.name]!);
      if (t.name in FUNCTIONS114)
        throw new Error(`"${t.name}" is a function — write ${t.name}(...) with parentheses`);
      const known = [...Object.keys(variables), ...Object.keys(CONSTANTS114)].join(", ");
      throw new Error(`unknown variable "${t.name}" — send it in the variables field (known here: ${known})`);
    }
    throw new Error(`unexpected "${t.t === "op" ? t.op : ""}" in the expression — check for a doubled or leading operator`);
  }

  const result = parseExpr();
  if (pos < toks.length) {
    const t = toks[pos]!;
    if (t.t === "num")
      throw new Error(`unexpected number "${t.raw}" — two numbers side by side need an operator (a mixed number like 1 1/2 must be written 1+1/2)`);
    if (t.t === "op" && t.op === ")") throw new Error("unbalanced parentheses — a \")\" has no matching \"(\"");
    throw new Error("could not parse the whole expression — check the operators and parentheses");
  }
  return result;
}

/* ---------- statistics / percent / split helpers ---------- */

export interface Stats114 {
  count: number; sum: Rat114; mean: Rat114; median: Rat114;
  modes: Rat114[]; min: Rat114; max: Rat114;
  varPop: Rat114; varSample: Rat114 | null; q1: Rat114; q3: Rat114;
}

export function stats114(values: Rat114[]): Stats114 {
  const sorted = [...values].sort(ratCmp114);
  const n = sorted.length;
  const sum = values.reduce((a, v) => ratAdd114(a, v), rat114(0n));
  const mean = ratDiv114(sum, rat114(BigInt(n)));
  const quantile = (pNum: bigint, pDen: bigint): Rat114 => {
    // type-7 linear interpolation (Excel / numpy default), exact
    const posNum = BigInt(n - 1) * pNum; // position * pDen
    const lo = Number(posNum / pDen);
    const frac = rat114(posNum % pDen, pDen);
    if (lo >= n - 1) return sorted[n - 1]!;
    const diff = ratSub114(sorted[lo + 1]!, sorted[lo]!);
    return ratAdd114(sorted[lo]!, ratMul114(diff, frac));
  };
  const freq = new Map<string, { v: Rat114; c: number }>();
  for (const v of values) {
    const k = `${v.n}/${v.d}`;
    const e = freq.get(k); if (e) e.c++; else freq.set(k, { v, c: 1 });
  }
  const maxFreq = Math.max(...[...freq.values()].map((e) => e.c));
  const modes = maxFreq > 1
    ? [...freq.values()].filter((e) => e.c === maxFreq).map((e) => e.v).sort(ratCmp114) : [];
  const sqDiffSum = values.reduce((a, v) => {
    const diff = ratSub114(v, mean);
    return ratAdd114(a, ratMul114(diff, diff));
  }, rat114(0n));
  return {
    count: n, sum, mean, median: quantile(1n, 2n), modes,
    min: sorted[0]!, max: sorted[n - 1]!,
    varPop: ratDiv114(sqDiffSum, rat114(BigInt(n))),
    varSample: n > 1 ? ratDiv114(sqDiffSum, rat114(BigInt(n - 1))) : null,
    q1: quantile(1n, 4n), q3: quantile(3n, 4n),
  };
}

/** Largest-remainder rounding: rounded shares sum to rounded total. */
export function split114(total: Rat114, ratios: Rat114[], decimals: number):
  { shares: Rat114[]; rounded: Rat114[]; roundedTotal: Rat114 } {
  const ratioSum = ratios.reduce((a, r) => ratAdd114(a, r), rat114(0n));
  const shares = ratios.map((r) => ratDiv114(ratMul114(total, r), ratioSum));
  const scale = 10n ** BigInt(decimals);
  const totalUnits = roundRat114(ratMul114(total, rat114(scale)), 0).n;
  const floors = shares.map((s) => {
    const scaled = ratMul114(s, rat114(scale));
    return scaled.n / scaled.d; // shares are >= 0 here
  });
  const remainders = shares.map((s, i) =>
    ratSub114(ratMul114(s, rat114(scale)), rat114(floors[i]!)));
  let left = totalUnits - floors.reduce((a, v) => a + v, 0n);
  const order = remainders.map((r, i) => ({ r, i }))
    .sort((a, b) => ratCmp114(b.r, a.r) || a.i - b.i);
  const units = [...floors];
  for (const { i } of order) {
    if (left <= 0n) break;
    units[i] = units[i]! + 1n; left -= 1n;
  }
  return {
    shares,
    rounded: units.map((u) => rat114(u, scale)),
    roundedTotal: rat114(totalUnits, scale),
  };
}

/* ---------- tool registration ---------- */

const SPEC114: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation"],
  expression: ["expression", "expr", "formula", "calc"],
  variables: ["variables", "vars", "params"],
  values: ["values", "numbers", "list", "data"],
  part: ["part", "numerator"],
  whole: ["whole", "denominator", "base"],
  from: ["from", "before", "oldValue", "start"],
  to: ["to", "after", "newValue", "end"],
  value: ["value", "amount_value"],
  rate: ["rate", "percent", "percentage", "pct"],
  direction: ["direction", "changeType"],
  total: ["total", "amount", "sum_total"],
  ratios: ["ratios", "ratio", "weights", "shares_ratio"],
  count: ["count", "people", "parts", "n"],
  decimals: ["decimals", "digits", "precision", "decimalPlaces"],
};
const OP114: Record<string, string> = {
  eval: "eval", evaluate: "eval", calculate: "eval", calc: "eval",
  "计算": "eval", "求值": "eval", "算式": "eval",
  stats: "stats", statistics: "stats", "统计": "stats", "平均": "stats",
  percent: "percent", percentage: "percent", "百分比": "percent", "百分率": "percent", "涨跌幅": "percent",
  split: "split", divide: "split", allocate: "split",
  "分摊": "split", "按比例分": "split", "AA": "split", "aa": "split",
};

export function registerCapability114Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const mathCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC114, "math_calc");
    const field = (name: string): unknown => toolSpecField(a, SPEC114, name, "math_calc", "json");
    const presentFields = Object.keys(SPEC114).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    const op = opRaw === undefined ? "eval"
      : typeof opRaw === "string" ? OP114[opRaw.trim()] ?? OP114[opRaw.trim().toLowerCase()] : undefined;
    if (!op) bad(`op must be eval, stats, percent, or split, got "${String(opRaw).slice(0, 40)}"`);

    const decimalsRaw = field("decimals");
    let decimals: number | undefined;
    if (decimalsRaw !== undefined) {
      const n = typeof decimalsRaw === "number" ? decimalsRaw
        : typeof decimalsRaw === "string" && /^\d+$/.test(decimalsRaw.trim()) ? Number(decimalsRaw.trim()) : NaN;
      if (!Number.isInteger(n) || n < 0 || n > 15) bad("decimals must be an integer 0-15");
      decimals = n;
    }

    const onlyFields = (opName: string, names: string[]): void => toolOnlyFields(presentFields, names, `op=${opName}`, "op", ["op", "decimals"]);
    const numField = (name: string, required: boolean): Rat114 | undefined => {
      const v = field(name);
      if (v === undefined) {
        if (required) bad(`math_calc op=${op} needs ${name} (a number, e.g. 1234.56 or "3.5万") — nothing was done`);
        return undefined;
      }
      if (typeof v === "number") {
        if (!Number.isFinite(v)) bad(`${name} must be a finite number`);
        try { return parseDecimal114(String(v)); } catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
      }
      if (typeof v === "string") {
        try { return parseDecimal114(v); } catch (e) { return bad(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
      }
      return bad(`${name} must be a number or numeric string, got ${Array.isArray(v) ? "an array" : typeof v}`);
    };

    if (op === "eval") {
      onlyFields(op, ["expression", "variables"]);
      const exprRaw = field("expression");
      if (exprRaw === undefined)
        bad("math_calc op=eval needs expression, e.g. \"1234*56+789/3\" — nothing was done");
      if (typeof exprRaw !== "string") bad(`expression must be a string like "1234*56+789/3", got ${typeof exprRaw}`);
      const vars: Record<string, Rat114> = {};
      const varsRaw = field("variables");
      if (varsRaw !== undefined) {
        if (typeof varsRaw !== "object" || varsRaw === null || Array.isArray(varsRaw))
          bad("variables must be an object like {\"x\": 3.5, \"y\": \"2万\"}");
        const entries = Object.entries(varsRaw as Record<string, unknown>);
        if (entries.length > 32) bad(`variables has ${entries.length} entries — cap is 32 per call`);
        for (const [k, v] of entries) {
          toolRefuseCredentialKey(k, `variables: "${k}" looks like a credential — credentials never go in tool arguments or chat; remove it and retry (nothing was done)`);
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
            bad(`variable name "${k.slice(0, 30)}" is not usable in an expression — use letters/digits/underscore, not starting with a digit`);
          if (k in CONSTANTS114 || k in FUNCTIONS114 || k === "mod")
            bad(`variable name "${k}" collides with a built-in constant/function — rename it`);
          if (typeof v === "number" && Number.isFinite(v)) vars[k] = parseDecimal114(String(v));
          else if (typeof v === "string") {
            try { vars[k] = parseDecimal114(v); }
            catch (e) { bad(`variables.${k}: ${e instanceof Error ? e.message : String(e)}`); }
          } else bad(`variables.${k} must be a number or numeric string`);
        }
      }
      let result: Val114;
      try { result = evaluate114(exprRaw as string, vars); }
      catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
      const shown = formatVal114(result, decimals);
      const note = result.exact
        ? (result.rat.d !== 1n && terminatingDecimal114(result.rat) === null
          ? "（分数为精确值，小数为近似）" : "（精确计算）")
        : "（含无理数/超越函数，结果为浮点近似）";
      return {
        text: `${(exprRaw as string).trim()} = ${shown} ${note}`,
        details: {
          op, expression: (exprRaw as string).trim(), result: shown, exact: result.exact,
          ...(result.exact ? { fraction: `${result.rat.n}/${result.rat.d}` } : {}),
        },
      };
    }

    if (op === "stats") {
      onlyFields(op, ["values"]);
      const raw = field("values");
      if (raw === undefined)
        bad("math_calc op=stats needs values: an array of numbers or a string like \"1, 2, 3, 4\" — nothing was done");
      let items: unknown[];
      if (Array.isArray(raw)) items = raw;
      else if (typeof raw === "string")
        items = raw.split(/[,，、;；\s]+/).map((s) => s.trim()).filter(Boolean);
      else return bad("values must be an array of numbers or a comma/space separated string");
      if (!items.length) bad("values is empty — send at least one number");
      if (items.length > 10000) bad(`values has ${items.length} entries — cap is 10000 per call`);
      let sawPercent = false;
      const values: Rat114[] = items.map((x, i) => {
        if (typeof x === "string" && /[%％]\s*$/.test(x)) sawPercent = true;
        if (typeof x === "number" && Number.isFinite(x)) return parseDecimal114(String(x));
        if (typeof x === "string") {
          try { return parseDecimal114(x); }
          catch (e) { return bad(`values[${i}]: ${e instanceof Error ? e.message : String(e)}`); }
        }
        return bad(`values[${i}] must be a number, got ${typeof x}`);
      });
      const s = stats114(values);
      const fmt = (r: Rat114): string => formatRat114(r, decimals);
      const sdPop = approxDecimal114(Math.sqrt(Math.max(0, ratToFloat114(s.varPop))));
      const lines = [
        `共 ${s.count} 个数${sawPercent ? "（带 % 的已按 /100 换算）" : ""}：总和 ${fmt(s.sum)}，平均 ${fmt(s.mean)}，中位数 ${fmt(s.median)}`,
        `最小 ${fmt(s.min)}，最大 ${fmt(s.max)}，极差 ${fmt(ratSub114(s.max, s.min))}，四分位 Q1 ${fmt(s.q1)} / Q3 ${fmt(s.q3)}（线性插值）`,
        s.modes.length
          ? `众数 ${s.modes.map(fmt).join(", ")}`
          : "无众数（每个数出现次数相同）",
        `方差（总体）${fmt(s.varPop)}，标准差（总体）≈ ${sdPop}` +
          (s.varSample
            ? `；方差（样本）${fmt(s.varSample)}，标准差（样本）≈ ${approxDecimal114(Math.sqrt(Math.max(0, ratToFloat114(s.varSample))))}`
            : "（只有一个数，无样本方差）"),
      ];
      return {
        text: lines.join("\n"),
        details: {
          op, count: s.count, sum: fmt(s.sum), mean: fmt(s.mean), median: fmt(s.median),
          modes: s.modes.map(fmt), min: fmt(s.min), max: fmt(s.max),
          q1: fmt(s.q1), q3: fmt(s.q3), variancePopulation: fmt(s.varPop),
          varianceSample: s.varSample ? fmt(s.varSample) : null, stddevPopulation: sdPop,
        },
      };
    }

    if (op === "percent") {
      onlyFields(op, ["part", "whole", "from", "to", "value", "rate", "direction"]);
      const part = numField("part", false), whole = numField("whole", false);
      const from = numField("from", false), to = numField("to", false);
      const value = numField("value", false);
      let rate = numField("rate", false);
      const dirRaw = field("direction");
      const direction = dirRaw === undefined ? undefined
        : typeof dirRaw === "string"
          ? ({ increase: "increase", up: "increase", "涨": "increase", "增加": "increase", "上调": "increase",
               decrease: "decrease", down: "decrease", "降": "decrease", "减少": "decrease", "下调": "decrease",
               of: "of", "占": "of" } as Record<string, string>)[dirRaw.trim()] ??
            ({ increase: "increase", decrease: "decrease", of: "of" } as Record<string, string>)[dirRaw.trim().toLowerCase()]
          : undefined;
      if (dirRaw !== undefined && !direction)
        bad(`direction must be increase, decrease, or of, got "${String(dirRaw).slice(0, 30)}"`);
      // rate is in percent points: 10 means 10% (a trailing % was
      // already divided out by parseDecimal114, so undo that).
      const rateRaw = field("rate");
      if (rate !== undefined && typeof rateRaw === "string" && /[%％]\s*$/.test(rateRaw))
        rate = ratMul114(rate, rat114(100n));
      const combos = [
        part !== undefined || whole !== undefined,
        from !== undefined || to !== undefined,
        value !== undefined || rate !== undefined,
      ].filter(Boolean).length;
      if (combos !== 1)
        bad("op=percent needs exactly one of: part+whole （占百分之几）, from+to （涨跌幅）, or value+rate （百分之几是多少 / 涨降百分之几） — nothing was done");
      const fmt = (r: Rat114): string => formatRat114(r, decimals);
      if (part !== undefined || whole !== undefined) {
        if (part === undefined || whole === undefined) bad("part and whole must be sent together");
        if (whole!.n === 0n) bad("whole is 0 — a percentage of zero is undefined; nothing was done");
        const pct = ratMul114(ratDiv114(part!, whole!), rat114(100n));
        return {
          text: `${fmt(part!)} 占 ${fmt(whole!)} 的 ${fmt(pct)}%`,
          details: { op, mode: "of_whole", part: fmt(part!), whole: fmt(whole!), percent: fmt(pct), percentApprox: ratToFloat114(pct) },
        };
      }
      if (from !== undefined || to !== undefined) {
        if (from === undefined || to === undefined) bad("from and to must be sent together");
        if (from!.n === 0n) bad("from is 0 — growth from zero has no percentage (any increase is infinitely many percent); nothing was done");
        const diff = ratSub114(to!, from!);
        const denom = from!.n < 0n ? rat114(-from!.n, from!.d) : from!;
        const pct = ratMul114(ratDiv114(diff, denom), rat114(100n));
        const word = diff.n > 0n ? "涨" : diff.n < 0n ? "跌" : "不变";
        const absPct = pct.n < 0n ? rat114(-pct.n, pct.d) : pct;
        return {
          text: `从 ${fmt(from!)} 到 ${fmt(to!)}：${word}${diff.n === 0n ? "" : ` ${fmt(absPct)}%`}（变化 ${fmt(diff)}${from!.n < 0n ? "；基数为负，按 |from| 计算" : ""}）`,
          details: { op, mode: "change", from: fmt(from!), to: fmt(to!), change: fmt(diff), percent: fmt(pct), percentApprox: ratToFloat114(pct) },
        };
      }
      if (value === undefined || rate === undefined) bad("value and rate must be sent together");
      const delta = ratDiv114(ratMul114(value!, rate!), rat114(100n));
      if (!direction || direction === "of") {
        return {
          text: `${fmt(value!)} 的 ${fmt(rate!)}% 是 ${fmt(delta)}`,
          details: { op, mode: "of_value", value: fmt(value!), rate: fmt(rate!), result: fmt(delta) },
        };
      }
      const result = direction === "increase" ? ratAdd114(value!, delta) : ratSub114(value!, delta);
      return {
        text: `${fmt(value!)} ${direction === "increase" ? "涨" : "降"} ${fmt(rate!)}% 后是 ${fmt(result)}（${direction === "increase" ? "增加" : "减少"} ${fmt(delta.n < 0n ? rat114(-delta.n, delta.d) : delta)}）`,
        details: { op, mode: direction, value: fmt(value!), rate: fmt(rate!), result: fmt(result) },
      };
    }

    // split
    onlyFields(op as string, ["total", "ratios", "count"]);
    const total = numField("total", true)!;
    if (total.n < 0n)
      bad("total is negative — split the absolute amount and apply the sign yourself; nothing was done");
    const ratiosRaw = field("ratios");
    const countRaw = field("count");
    if (ratiosRaw !== undefined && countRaw !== undefined)
      bad("send ratios (e.g. [2,3,5] or \"2:3:5\") or count (equal split), not both — nothing was done");
    let ratios: Rat114[];
    if (ratiosRaw !== undefined) {
      const items = Array.isArray(ratiosRaw) ? ratiosRaw
        : typeof ratiosRaw === "string"
          ? ratiosRaw.split(/[:：,，、\s]+/).map((s) => s.trim()).filter(Boolean)
          : bad("ratios must be an array like [2,3,5] or a string like \"2:3:5\"");
      if (!(items as unknown[]).length) bad("ratios is empty — send at least one ratio");
      if ((items as unknown[]).length > 100) bad(`ratios has ${(items as unknown[]).length} entries — cap is 100 per call`);
      ratios = (items as unknown[]).map((x, i) => {
        const r = typeof x === "number" && Number.isFinite(x) ? parseDecimal114(String(x))
          : typeof x === "string" ? (() => { try { return parseDecimal114(x); }
              catch (e) { return bad(`ratios[${i}]: ${e instanceof Error ? e.message : String(e)}`); } })()
          : bad(`ratios[${i}] must be a number`);
        if ((r as Rat114).n <= 0n) bad(`ratios[${i}] must be positive, got ${formatRat114(r as Rat114)} — a zero/negative share is refused, not silently dropped`);
        return r as Rat114;
      });
    } else if (countRaw !== undefined) {
      const n = typeof countRaw === "number" ? countRaw
        : typeof countRaw === "string" && /^\d+$/.test(countRaw.trim()) ? Number(countRaw.trim()) : NaN;
      if (!Number.isInteger(n) || n < 1 || n > 10000) bad("count must be an integer 1-10000 (equal split)");
      ratios = Array.from({ length: n }, () => rat114(1n));
    } else {
      return bad("op=split needs ratios (e.g. [2,3,5]) or count (equal split, e.g. 3 people) — nothing was done");
    }
    const dec = decimals ?? 2;
    const { shares, rounded, roundedTotal } = split114(total, ratios, dec);
    const fmtD = (r: Rat114): string => formatRat114(r, dec);
    const totalNote = ratCmp114(roundedTotal, total) !== 0
      ? `（总额按 ${dec} 位小数记为 ${fmtD(roundedTotal)}）` : "";
    const list = rounded.map((r, i) =>
      `第 ${i + 1} 份（比例 ${formatRat114(ratios[i]!)}）：${fmtD(r)}`).join("\n");
    const exactNote = shares.some((s, i) => ratCmp114(s, rounded[i]!) !== 0)
      ? `\n精确份额：${shares.map((s) => formatRat114(s)).join(", ")}（已按最大余数法凑整、余数相同按顺序，凑整后合计恰为 ${fmtD(roundedTotal)}，不会多一分少一分）`
      : "";
    return {
      text: `总额 ${formatRat114(total)}${totalNote} 按 ${ratios.map((r) => formatRat114(r)).join(":")} 分成 ${ratios.length} 份：\n${list}${exactNote}`,
      details: {
        op, total: formatRat114(total), decimals: dec,
        ratios: ratios.map((r) => formatRat114(r)),
        shares: rounded.map(fmtD), exactShares: shares.map((s) => formatRat114(s)),
        roundedTotal: fmtD(roundedTotal),
      },
    };
  };

  registry.register({
    name: "math_calc",
    description: "Deterministic arithmetic — never compute these in your head （计算 算式 平均数 中位数 标准差 百分比 涨跌幅 按比例分 AA制）. op=eval (default) expression like \"1234*56+789/3\", \"(1+2)^10\", \"sqrt(2)\", \"3.5万*2\" (+variables {x:3.5}) -> exact rational result (0.1+0.2=0.3, 1/3 shown as fraction; pi/sin/ln marked approximate). Operators + - * / // mod ^ % (postfix /100 only: 200+10% is 200.1 — a 10% rise is 200*(1+10%) or op=percent) ! factorial, implicit multiplication 2pi/2(3+4), functions sqrt/cbrt/abs/floor/ceil/round/min/max/sum/avg/gcd/lcm/mod/fact/exp/ln/log10/log2/sin/cos/tan (radians; sind/cosd/tand degrees), constants pi/e/tau. op=stats values [numbers] or \"1,2,3\" -> sum/mean/median/mode/min/max/quartiles/variance/stddev. op=percent: part+whole （占百分之几）, from+to （涨跌幅）, or value+rate (+direction increase/decrease) — rate is percent points, 10 means 10%. op=split total+ratios [2,3,5] or total+count (equal) -> shares rounded by largest remainder so they sum exactly to the total (decimals default 2). Division by zero, 0^0, unknown variables/functions refuse by name; no code is executed.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC114).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "eval (default), stats, percent, or split",
            expression: "arithmetic expression, e.g. \"1234*56+789/3\" (op=eval)",
            variables: "object of variable values for the expression, e.g. {\"x\": 3.5} (op=eval)",
            values: "array of numbers or \"1,2,3\" string (op=stats)",
            part: "the part (op=percent with whole)",
            whole: "the whole (op=percent with part)",
            from: "starting value (op=percent with to)",
            to: "ending value (op=percent with from)",
            value: "base value (op=percent with rate)",
            rate: "percent points: 10 means 10% (op=percent with value)",
            direction: "increase, decrease, or of (op=percent value+rate)",
            total: "amount to split (op=split)",
            ratios: "array like [2,3,5] or \"2:3:5\" (op=split)",
            count: "equal split into this many shares (op=split)",
            decimals: "display rounding, 0-15 decimal places (split default 2)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, mathCalc);
}
