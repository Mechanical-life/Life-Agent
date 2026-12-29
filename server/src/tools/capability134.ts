// loop134 capability batch: probability_calc — deterministic
// probability and combinatorics （概率 排列组合 组合数 排列数
// 二项分布 泊松分布 超几何分布 几何分布 正态分布 期望 方差
// 贝叶斯 至少一次 赔率） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no
// file). Gap evidence: the 164-tool catalog's math_calc covers
// arithmetic/stats of given numbers and random_pick draws items
// (first-draw probability only), but nothing knows C(n,k), a
// binomial/Poisson/normal tail, a hypergeometric draw, Bayes'
// rule or an expected value: "10 个人选 3 个有多少种组合" /
// "抛 20 次硬币至少 15 次正面的概率" / "检测阳性后真患病概率
// 多少" all fall back to the model recalling formulas and doing
// factorials/tails in its head, where it drops terms.
// Rules (stated in results): a probability is written 0-1 or as
// a percent string ("30%"); a bare number above 1 refuses as
// ambiguous (30 could be 30% or a count) instead of guessing.
// Combination/permutation results are exact integers (BigInt;
// very long exact values are truncated in text with the digit
// count stated, full value in details). Distribution tails are
// summed in log space; a probability too small for a double is
// stated as about 10^x, never silently 0. Expected-value
// probabilities must sum to 1 (not silently normalised). A
// missing op is only inferred from an unambiguous field set and
// stated (n+k alone could be combination or permutation and
// refuses). Unknown/credential-shaped/unrelated fields refuse by
// name (credential check via the D85 toolSpecGuard core, which
// reads the credential-field leaf), credential values never
// echoed, parameter errors never echo the raw string. No
// gambling/lottery advice, no password/ID/card checks.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt134(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

/* ---------- numeric kernels (self-contained, tested vs known values) ---------- */
// Lanczos log-gamma (g=7), for log-space pmf sums.
const LG134 = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
  771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function lgamma134(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma134(1 - x);
  const z = x - 1;
  let acc = LG134[0]!;
  for (let i = 1; i < 9; i++) acc += LG134[i]! / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(acc);
}
const logChoose134 = (n: number, k: number): number =>
  lgamma134(n + 1) - lgamma134(k + 1) - lgamma134(n - k + 1);

// Standard normal cdf: Simpson integral of phi on [0,|z|] for
// |z| <= 6 (h <= 0.001, error far below 1e-12), asymptotic tail
// series beyond; log tail kept so tiny tails are stated, not 0.
const SQRT2PI134 = Math.sqrt(2 * Math.PI);
export function normPdf134(z: number): number {
  return Math.exp(-0.5 * z * z) / SQRT2PI134;
}
export function normLogTail134(z: number): number {
  // log Q(z) for z > 0 via Q ~ phi(z)/z * (1 - 1/z^2 + 3/z^4 - 15/z^6)
  const inv = 1 / (z * z);
  return -0.5 * z * z - Math.log(SQRT2PI134) - Math.log(z)
    + Math.log(Math.max(1e-300, 1 - inv + 3 * inv * inv - 15 * inv * inv * inv));
}
export function normCdf134(z: number): number {
  if (z === 0) return 0.5;
  const az = Math.abs(z);
  if (az > 6) {
    const q = Math.exp(normLogTail134(az));
    return z > 0 ? 1 - q : q;
  }
  let n = Math.max(200, Math.ceil(az / 0.001));
  if (n % 2) n++;
  const h = az / n;
  let s = normPdf134(0) + normPdf134(az);
  for (let i = 1; i < n; i++) s += normPdf134(i * h) * (i % 2 ? 4 : 2);
  const area = (s * h) / 3;
  return z > 0 ? 0.5 + area : 0.5 - area;
}
export function normQuantile134(p: number): number {
  let lo = -10, hi = 10;
  for (let i = 0; i < 90; i++) {
    const mid = (lo + hi) / 2;
    if (normCdf134(mid) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

interface OpDef134 { zh: string; fields: string[] }
const OPS134: Record<string, OpDef134> = {
  combination: { zh: "组合数", fields: ["n", "k", "withRepetition"] },
  permutation: { zh: "排列数", fields: ["n", "k", "withRepetition"] },
  binomial: { zh: "二项分布", fields: ["n", "trials", "p", "k"] },
  poisson: { zh: "泊松分布", fields: ["lambda", "k"] },
  hypergeometric: {
    zh: "超几何分布",
    fields: ["population", "populationSuccesses", "draws", "k"],
  },
  geometric: { zh: "几何分布", fields: ["p", "k"] },
  normal: {
    zh: "正态分布",
    fields: ["mean", "sd", "x", "lower", "upper", "quantileProb"],
  },
  expected_value: { zh: "期望与方差", fields: ["values", "probabilities"] },
  bayes: {
    zh: "贝叶斯定理",
    fields: ["prior", "sensitivity", "falsePositiveRate", "specificity"],
  },
  at_least_one: { zh: "至少发生一次", fields: ["p", "trials", "n"] },
  odds: { zh: "概率与赔率转换", fields: ["p", "odds"] },
};
const OP_ALIAS134: Record<string, string> = {
  combination: "combination", combinations: "combination", choose: "combination",
  "组合": "combination", "组合数": "combination",
  permutation: "permutation", permutations: "permutation",
  "排列": "permutation", "排列数": "permutation",
  binomial: "binomial", "二项分布": "binomial", "二项": "binomial",
  poisson: "poisson", "泊松分布": "poisson", "泊松": "poisson",
  hypergeometric: "hypergeometric", "超几何分布": "hypergeometric",
  "超几何": "hypergeometric",
  geometric: "geometric", "几何分布": "geometric",
  normal: "normal", gaussian: "normal", "正态分布": "normal", "正态": "normal",
  expected_value: "expected_value", expectation: "expected_value",
  "期望": "expected_value", "期望值": "expected_value", "期望与方差": "expected_value",
  bayes: "bayes", "贝叶斯": "bayes", "贝叶斯定理": "bayes",
  at_least_one: "at_least_one", "至少一次": "at_least_one",
  "至少发生一次": "at_least_one",
  odds: "odds", "赔率": "odds", "概率赔率转换": "odds",
};

const SPEC134: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作", "分布"],
  n: ["n", "total", "总数", "总个数"],
  k: ["k", "chosen", "select", "选取个数", "成功次数", "发生次数"],
  withRepetition: ["withRepetition", "repetition", "可重复", "允许重复"],
  trials: ["trials", "attempts", "尝试次数", "试验次数"],
  p: ["p", "probability", "successProbability", "概率", "成功概率", "单次概率"],
  lambda: ["lambda", "λ", "平均发生次数", "平均次数"],
  population: ["population", "N", "总体", "总体数", "总数量"],
  populationSuccesses: ["populationSuccesses", "successStates", "K",
    "总体成功数", "成功总数", "目标个数"],
  draws: ["draws", "drawCount", "抽取数", "抽样数", "抽取个数"],
  mean: ["mean", "mu", "μ", "均值"],
  sd: ["sd", "sigma", "σ", "standardDeviation", "标准差"],
  x: ["x", "value", "取值"],
  lower: ["lower", "lowerBound", "下限"],
  upper: ["upper", "upperBound", "上限"],
  quantileProb: ["quantileProb", "cumulativeProbability", "累积概率", "分位数概率"],
  values: ["values", "outcomes", "值列表", "取值列表"],
  probabilities: ["probabilities", "probs", "概率列表"],
  prior: ["prior", "priorProbability", "先验概率", "基础率", "患病率"],
  sensitivity: ["sensitivity", "truePositiveRate", "灵敏度", "真阳性率", "检出率"],
  falsePositiveRate: ["falsePositiveRate", "fpr", "假阳性率", "误报率"],
  specificity: ["specificity", "特异度", "真阴性率"],
  odds: ["odds", "赔率", "赔率比"],
};

export function registerCapability134Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const probabilityCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC134, "probability_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC134, name, "probability_calc", "json");
    const present = Object.keys(SPEC134).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS134[key] ?? OP_ALIAS134[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS134).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (plain arithmetic/stats of given numbers is math_calc, drawing items is random_pick; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.every((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (subset(["values", "probabilities"]) && dims.length) op = "expected_value";
      else if (subset(["prior", "sensitivity", "falsePositiveRate", "specificity"]) && dims.length) op = "bayes";
      else if (subset(["lambda", "k"]) && has("lambda")) op = "poisson";
      else if (subset(["population", "populationSuccesses", "draws", "k"]) && dims.length) op = "hypergeometric";
      else if (subset(["mean", "sd", "x", "lower", "upper", "quantileProb"]) && dims.length) op = "normal";
      else if (has("p", "k") && (has("n") || has("trials"))) op = "binomial";
      else if (has("p", "trials") && subset(["p", "trials"])) op = "at_least_one";
      else if (has("p", "n") && subset(["p", "n"])) op = "binomial";
      else if (has("p", "k") && subset(["p", "k"])) op = "geometric";
      else if (subset(["p", "odds"]) && dims.length) op = "odds";
      if (!op)
        bad(`probability_calc needs op （类型，如 组合数/排列数/二项分布/泊松分布/正态分布/期望/贝叶斯） — the given fields (${dims.join(", ") || "none"}) do not name one calculation unambiguously (n+k alone could be 组合数 combination or 排列数 permutation); nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS134[op!]!.zh}）`;
    }
    const def = OPS134[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string */
    const numOf = (v: unknown, name: string): number => {
      let n = NaN;
      if (typeof v === "number") n = v;
      else if (typeof v === "string" && /^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()))
        n = Number(v.trim());
      if (!Number.isFinite(n))
        bad(`${name} must be a finite number, got ${showVal(v)}; nothing was done`);
      return n;
    };
    const num = (name: string, lo: number, hi: number, unit = ""): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const n = numOf(v, name);
      if (n < lo || n > hi)
        bad(`${name} must be between ${fmt134(lo)} and ${fmt134(hi)}${unit}, got ${fmt134(n)}; nothing was done`);
      return n;
    };
    const needNum = (name: string, lo: number, hi: number, unit = ""): number => {
      const n = num(name, lo, hi, unit);
      if (n === undefined) bad(`op=${op} (${def.zh}) needs ${name}; nothing was done`);
      return n!;
    };
    const int = (name: string, lo: number, hi: number): number | undefined => {
      const n = num(name, lo, hi);
      if (n !== undefined && !Number.isInteger(n))
        bad(`${name} must be an integer, got ${fmt134(n)}; nothing was done`);
      return n;
    };
    const needInt = (name: string, lo: number, hi: number): number => {
      const n = int(name, lo, hi);
      if (n === undefined) bad(`op=${op} (${def.zh}) needs ${name}; nothing was done`);
      return n!;
    };
    /* probability: 0-1, or a percent string; bare >1 is ambiguous */
    const probOf = (v: unknown, name: string): number => {
      if (typeof v === "string") {
        const s = v.trim();
        const pm = /^(\d+(\.\d+)?|\.\d+)\s*[%％]$/.exec(s);
        if (pm) {
          const pct = Number(pm[1]);
          if (pct > 100)
            bad(`${name} percent must be at most 100%, got ${fmt134(pct)}%; nothing was done`);
          return pct / 100;
        }
      }
      const n = numOf(v, name);
      if (n < 0)
        bad(`${name} is a probability and cannot be negative, got ${fmt134(n)}; nothing was done`);
      if (n > 1)
        bad(`${name} ${fmt134(n)} is ambiguous as a probability — write it as ${fmt134(n / 100)} or "${fmt134(n)}%" if you mean ${fmt134(n)} percent; nothing was done`);
      return n;
    };
    const prob = (name: string): number | undefined => {
      const v = field(name);
      return v === undefined ? undefined : probOf(v, name);
    };
    const needProb = (name: string): number => {
      const n = prob(name);
      if (n === undefined) bad(`op=${op} (${def.zh}) needs ${name} （概率， 0-1 or "30%"); nothing was done`);
      return n!;
    };
    const bool = (name: string): boolean => {
      const v = field(name);
      if (v === undefined) return false;
      if (typeof v === "boolean") return v;
      if (typeof v === "string") {
        const s = v.trim().toLowerCase();
        if (["true", "yes", "1", "是", "可"].includes(s)) return true;
        if (["false", "no", "0", "否", "不可"].includes(s)) return false;
      }
      return bad(`${name} must be true or false, got ${showVal(v)}; nothing was done`);
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const put = (key: string, label: string, value: number, suffix = "") => {
      if (!Number.isFinite(value)) bad(`result overflow for ${def.zh}; inputs too large — nothing was done`);
      details[key] = value;
      lines.push(`${label}：${fmt134(value)}${suffix}`);
    };
    const putProb = (key: string, label: string, value: number, logValue?: number) => {
      const clamped = Math.min(1, Math.max(0, value));
      details[key] = clamped;
      if (clamped === 0 && logValue !== undefined && Number.isFinite(logValue) && logValue < -700)
        lines.push(`${label}：约 10^${fmt134(logValue / Math.LN10)}（极小，普通小数显示为 0）`);
      else
        lines.push(`${label}：${fmt134(clamped)}（${fmt134(clamped * 100)}%）`);
    };

    switch (op) {
      case "combination":
      case "permutation": {
        const n = needInt("n", 0, 10000);
        const k = needInt("k", 0, 10000);
        const rep = bool("withRepetition");
        let exact: bigint;
        let formula: string;
        if (op === "combination") {
          if (rep) {
            if (n < 1) bad(`combination with repetition needs n >= 1, got n=${n}; nothing was done`);
            if (n + k > 20001) bad(`n+k must be <= 20001 for an exact combination, got ${n + k}; nothing was done`);
            formula = `C(${n}+${k}-1, ${k})（可重复组合，隔板法）`;
            const N = n + k - 1, K = Math.min(k, N - k);
            exact = 1n;
            for (let i = 1; i <= K; i++) exact = (exact * BigInt(N - K + i)) / BigInt(i);
          } else {
            if (k > n)
              bad(`k=${k} cannot exceed n=${n} for a combination without repetition (send withRepetition=true if repeats are allowed); nothing was done`);
            formula = `C(${n}, ${k}) = ${n}!/(${k}!(${n - k})!)`;
            const K = Math.min(k, n - k);
            exact = 1n;
            for (let i = 1; i <= K; i++) exact = (exact * BigInt(n - K + i)) / BigInt(i);
          }
        } else if (rep) {
          if (n < 1) bad(`permutation with repetition needs n >= 1, got n=${n}; nothing was done`);
          formula = `${n}^${k}（可重复排列，每位 ${n} 种）`;
          const digitsEst = k === 0 ? 1 : Math.floor(k * Math.log10(n)) + 1;
          if (digitsEst > 10000) {
            const log10v = k * Math.log10(n);
            details.digits = digitsEst;
            details.log10 = log10v;
            lines.push(`${formula} 约 10^${fmt134(log10v)}（共 ${digitsEst} 位，超过 10000 位不展开精确值）`);
            break;
          }
          exact = BigInt(n) ** BigInt(k);
        } else {
          if (k > n)
            bad(`k=${k} cannot exceed n=${n} for a permutation without repetition (send withRepetition=true if repeats are allowed); nothing was done`);
          formula = `P(${n}, ${k}) = ${n}!/(${n - k})!`;
          exact = 1n;
          for (let i = 0; i < k; i++) exact *= BigInt(n - i);
        }
        const s = exact!.toString();
        details.exact = s;
        details.digits = s.length;
        if (s.length <= 120) lines.push(`${formula} = ${s}`);
        else lines.push(`${formula} = ${s.slice(0, 60)}…${s.slice(-20)}（共 ${s.length} 位，中间省略，完整值在 details.exact）`);
        if (exact! > 1n) {
          const log10v = (s.length - 1) + Math.log10(Number(s.slice(0, 15)) / 10 ** Math.min(14, s.length - 1));
          putProb("reciprocal", `随机抽中某一个特定${op === "combination" ? "组合" : "排列"}的概率 1/${s.length <= 20 ? s : "结果数"}`,
            Math.exp(-log10v * Math.LN10), -log10v * Math.LN10);
        } else {
          lines.push("（结果只有 1 种）");
        }
        break;
      }

      case "binomial": {
        const nField = int("n", 0, 10000);
        const trialsField = int("trials", 0, 10000);
        if (nField !== undefined && trialsField !== undefined && nField !== trialsField)
          bad(`n=${nField} and trials=${trialsField} disagree — send one trial count; nothing was done`);
        const n = nField ?? trialsField;
        if (n === undefined) bad(`op=binomial （二项分布） needs n （试验次数）; nothing was done`);
        const p = needProb("p");
        const k = int("k", 0, 10000);
        if (k !== undefined && k > n!)
          bad(`k=${k} cannot exceed n=${n} successes in ${n} trials; nothing was done`);
        lines.push(`二项分布 B(${n}, ${fmt134(p)})：${n} 次独立试验、每次成功概率 ${fmt134(p)}`);
        put("mean", "期望成功次数 np", n! * p);
        put("variance", "方差 np(1-p)", n! * p * (1 - p));
        put("sd", "标准差", Math.sqrt(n! * p * (1 - p)));
        put("mode", "最可能成功次数（众数）", Math.min(n!, Math.floor((n! + 1) * p)));
        if (k === undefined) {
          lines.push("（给 k 可算恰好 k 次、至多 k 次、至少 k 次的概率）");
          break;
        }
        const logPmf = (i: number): number => {
          if (p === 0) return i === 0 ? 0 : -Infinity;
          if (p === 1) return i === n ? 0 : -Infinity;
          return logChoose134(n!, i) + i * Math.log(p) + (n! - i) * Math.log(1 - p);
        };
        let cdf = 0, sf = 0;
        for (let i = 0; i <= k; i++) cdf += Math.exp(logPmf(i));
        for (let i = k; i <= n!; i++) sf += Math.exp(logPmf(i));
        putProb("pmf", `恰好 ${k} 次成功 P(X=${k})`, Math.exp(logPmf(k)), logPmf(k));
        putProb("cdf", `至多 ${k} 次成功 P(X≤${k})`, cdf);
        putProb("sf", `至少 ${k} 次成功 P(X≥${k})`, sf);
        break;
      }

      case "poisson": {
        const lambda = needNum("lambda", 0, 10000);
        const k = int("k", 0, 20000);
        lines.push(`泊松分布 Po(${fmt134(lambda)})：平均发生 ${fmt134(lambda)} 次（独立、速率恒定假设）`);
        put("mean", "期望次数 λ", lambda);
        put("variance", "方差 λ", lambda);
        put("sd", "标准差 √λ", Math.sqrt(lambda));
        if (k === undefined) {
          lines.push("（给 k 可算恰好 k 次、至多 k 次、至少 k 次的概率）");
          break;
        }
        const logPmf = (i: number): number => {
          if (lambda === 0) return i === 0 ? 0 : -Infinity;
          return -lambda + i * Math.log(lambda) - lgamma134(i + 1);
        };
        let cdf = 0;
        for (let i = 0; i <= k; i++) cdf += Math.exp(logPmf(i));
        let cdfBefore = 0;
        for (let i = 0; i < k; i++) cdfBefore += Math.exp(logPmf(i));
        putProb("pmf", `恰好 ${k} 次 P(X=${k})`, Math.exp(logPmf(k)), logPmf(k));
        putProb("cdf", `至多 ${k} 次 P(X≤${k})`, cdf);
        putProb("sf", `至少 ${k} 次 P(X≥${k})`, 1 - cdfBefore);
        break;
      }

      case "hypergeometric": {
        const N = needInt("population", 1, 1000000);
        const K = needInt("populationSuccesses", 0, 1000000);
        const draws = needInt("draws", 0, 10000);
        if (K > N)
          bad(`populationSuccesses=${K} cannot exceed population=${N}; nothing was done`);
        if (draws > N)
          bad(`draws=${draws} cannot exceed population=${N} (drawing without replacement); nothing was done`);
        const lo = Math.max(0, draws - (N - K));
        const hi = Math.min(draws, K);
        const k = int("k", 0, 10000);
        if (k !== undefined && (k < lo || k > hi))
          bad(`k=${k} is outside the possible range ${lo}-${hi} (draw ${draws} from ${N} containing ${K} targets, without replacement); nothing was done`);
        lines.push(`超几何分布：总体 ${N} 个含 ${K} 个目标，不放回抽 ${draws} 个`);
        const mean = draws * (K / N);
        const variance = N > 1
          ? draws * (K / N) * (1 - K / N) * ((N - draws) / (N - 1)) : 0;
        put("mean", "期望抽中目标数", mean);
        put("variance", "方差", variance);
        put("sd", "标准差", Math.sqrt(Math.max(0, variance)));
        if (k === undefined) {
          lines.push(`（抽中目标数可能范围 ${lo}-${hi}；给 k 可算恰好/至多/至少 k 个的概率）`);
          break;
        }
        const logPmf = (i: number): number =>
          logChoose134(K, i) + logChoose134(N - K, draws - i) - logChoose134(N, draws);
        let cdf = 0, sf = 0;
        for (let i = lo; i <= k; i++) cdf += Math.exp(logPmf(i));
        for (let i = k; i <= hi; i++) sf += Math.exp(logPmf(i));
        putProb("pmf", `恰好抽中 ${k} 个 P(X=${k})`, Math.exp(logPmf(k)), logPmf(k));
        putProb("cdf", `至多抽中 ${k} 个 P(X≤${k})`, cdf);
        putProb("sf", `至少抽中 ${k} 个 P(X≥${k})`, sf);
        break;
      }

      case "geometric": {
        const p = needProb("p");
        if (p === 0)
          bad("geometric p=0 means success never happens — no finite trial count; nothing was done");
        const k = needInt("k", 1, 1e12);
        lines.push(`几何分布：每次成功概率 ${fmt134(p)}，X = 首次成功所在的试验序号（从 1 数起）`);
        put("mean", "期望试验次数 1/p", 1 / p);
        put("variance", "方差 (1-p)/p²", (1 - p) / (p * p));
        const logPmf = (k - 1) * Math.log(1 - p) + Math.log(p);
        putProb("pmf", `第 ${k} 次才首次成功 P(X=${k})`,
          p === 1 ? (k === 1 ? 1 : 0) : Math.exp(logPmf), logPmf);
        putProb("cdf", `${k} 次内成功 P(X≤${k})`,
          p === 1 ? 1 : -Math.expm1(k * Math.log1p(-p)));
        putProb("sf", `${k} 次后仍未成功 P(X>${k})`,
          p === 1 ? 0 : Math.exp(k * Math.log1p(-p)), k * Math.log1p(-p));
        break;
      }

      case "normal": {
        const mean = num("mean", -1e12, 1e12) ?? 0;
        const sd = num("sd", 0, 1e12) ?? 1;
        if (sd <= 0) bad(`sd （标准差） must be > 0, got ${fmt134(sd)}; nothing was done`);
        const x = num("x", -1e12, 1e12);
        const lower = num("lower", -1e12, 1e12);
        const upper = num("upper", -1e12, 1e12);
        const qp = prob("quantileProb");
        const modes = [x !== undefined, lower !== undefined || upper !== undefined,
          qp !== undefined].filter(Boolean).length;
        if (modes === 0)
          bad("op=normal （正态分布） needs x （取值）, or lower/upper （区间）, or quantileProb （累积概率求分位数）; nothing was done");
        if (modes > 1)
          bad("op=normal got more than one of x / lower+upper / quantileProb — send one mode at a time; nothing was done");
        const defaults: string[] = [];
        if (field("mean") === undefined) defaults.push("mean 未给，按 0（标准正态）");
        if (field("sd") === undefined) defaults.push("sd 未给，按 1（标准正态）");
        lines.push(`正态分布 N(${fmt134(mean)}, ${fmt134(sd)}²)${defaults.length ? `（${defaults.join("；")}）` : ""}`);
        if (x !== undefined) {
          const z = (x - mean) / sd;
          put("z", `z 分数 (x-均值)/标准差`, z);
          put("pdf", `概率密度 f(${fmt134(x)})`, normPdf134(z) / sd);
          const cdf = normCdf134(z);
          putProb("cdf", `P(X≤${fmt134(x)})`, cdf,
            z < 0 ? normLogTail134(-z) : undefined);
          putProb("sf", `P(X≥${fmt134(x)})`, 1 - cdf,
            z > 0 ? normLogTail134(z) : undefined);
        } else if (qp !== undefined) {
          if (qp <= 0 || qp >= 1)
            bad(`quantileProb must be strictly between 0 and 1 (0/1 are at infinity), got ${fmt134(qp)}; nothing was done`);
          if (qp < 1e-12 || qp > 1 - 1e-12)
            bad(`quantileProb must be between 1e-12 and 1-1e-12, got ${fmt134(qp)}; nothing was done`);
          const z = normQuantile134(qp);
          put("z", "z 分位数", z);
          put("quantile", `累积概率 ${fmt134(qp)}（${fmt134(qp * 100)}%）对应的 x`, mean + z * sd);
        } else {
          if (lower !== undefined && upper !== undefined && lower >= upper)
            bad(`lower=${fmt134(lower)} must be below upper=${fmt134(upper)}; nothing was done`);
          const cdfLo = lower === undefined ? 0 : normCdf134((lower - mean) / sd);
          const cdfHi = upper === undefined ? 1 : normCdf134((upper - mean) / sd);
          if (lower !== undefined) put("zLower", "下限 z 分数", (lower - mean) / sd);
          if (upper !== undefined) put("zUpper", "上限 z 分数", (upper - mean) / sd);
          const label = lower !== undefined && upper !== undefined
            ? `P(${fmt134(lower)}≤X≤${fmt134(upper)})`
            : lower !== undefined ? `P(X≥${fmt134(lower)})` : `P(X≤${fmt134(upper!)})`;
          putProb("intervalProb", label, cdfHi - cdfLo);
        }
        break;
      }

      case "expected_value": {
        const listOf = (name: string): unknown[] => {
          const v = field(name);
          if (v === undefined) bad(`op=expected_value （期望） needs ${name}; nothing was done`);
          if (Array.isArray(v)) return v;
          if (typeof v === "string" && v.trim())
            return v.split(/[,，、\s]+/).filter(Boolean);
          return bad(`${name} must be an array or a comma-separated string, got ${showVal(v)}; nothing was done`);
        };
        const rawValues = listOf("values");
        const rawProbs = listOf("probabilities");
        if (rawValues.length !== rawProbs.length)
          bad(`values has ${rawValues.length} entries but probabilities has ${rawProbs.length} — they must pair up; nothing was done`);
        if (rawValues.length < 1 || rawValues.length > 1000)
          bad(`values/probabilities must have 1-1000 entries, got ${rawValues.length}; nothing was done`);
        const vals = rawValues.map((v, i) => {
          const n = numOf(v, `values[${i}]`);
          if (Math.abs(n) > 1e12) bad(`values[${i}] magnitude must be <= 1e12, got ${fmt134(n)}; nothing was done`);
          return n;
        });
        const probs = rawProbs.map((v, i) => probOf(v, `probabilities[${i}]`));
        const sum = probs.reduce((s, p) => s + p, 0);
        if (Math.abs(sum - 1) > 1e-6)
          bad(`probabilities sum to ${fmt134(sum)}, not 1 — fix them (not silently normalised; if these are counts/weights, divide by their total first); nothing was done`);
        let ev = 0, ev2 = 0;
        for (let i = 0; i < vals.length; i++) {
          ev += vals[i]! * probs[i]!;
          ev2 += vals[i]! * vals[i]! * probs[i]!;
        }
        const variance = Math.max(0, ev2 - ev * ev);
        lines.push(`离散分布 ${vals.length} 个取值，概率和 ${fmt134(sum)}`);
        put("expected", "期望 E(X)", ev);
        put("variance", "方差 Var(X)", variance);
        put("sd", "标准差", Math.sqrt(variance));
        put("min", "最小取值", Math.min(...vals));
        put("max", "最大取值", Math.max(...vals));
        break;
      }

      case "bayes": {
        const prior = needProb("prior");
        const sens = needProb("sensitivity");
        const fprField = prob("falsePositiveRate");
        const specField = prob("specificity");
        if (fprField !== undefined && specField !== undefined
          && Math.abs(fprField + specField - 1) > 1e-9)
          bad(`falsePositiveRate ${fmt134(fprField)} and specificity ${fmt134(specField)} must sum to 1; send one — nothing was done`);
        const fpr = fprField ?? (specField !== undefined ? 1 - specField : undefined);
        if (fpr === undefined)
          bad("op=bayes （贝叶斯） needs falsePositiveRate （假阳性率） or specificity （特异度）; nothing was done");
        const fprV = fpr!;
        const pPos = prior * sens + (1 - prior) * fprV;
        const pNeg = prior * (1 - sens) + (1 - prior) * (1 - fprV);
        if (pPos === 0)
          bad("a positive result is impossible under these rates (prior×sensitivity and (1-prior)×falsePositiveRate are both 0) — posterior undefined; nothing was done");
        lines.push(`贝叶斯：先验 ${fmt134(prior)}（${fmt134(prior * 100)}%）、灵敏度 ${fmt134(sens)}、假阳性率 ${fmt134(fprV)}`);
        putProb("pPositive", "阳性概率 P(+)", pPos);
        putProb("posteriorPositive", "阳性后真阳性概率 P(真|+)", (prior * sens) / pPos);
        if (pNeg === 0) {
          lines.push("（阴性结果在此参数下不可能，P(真|-) 无定义）");
        } else {
          putProb("posteriorNegative", "阴性后仍为真概率 P(真|-)", (prior * (1 - sens)) / pNeg);
        }
        break;
      }

      case "at_least_one": {
        const p = needProb("p");
        const trialsField = int("trials", 0, 1e12);
        const nField = int("n", 0, 1e12);
        if (trialsField !== undefined && nField !== undefined && trialsField !== nField)
          bad(`trials=${trialsField} and n=${nField} disagree — send one trial count; nothing was done`);
        const trials = trialsField ?? nField;
        if (trials === undefined)
          bad("op=at_least_one （至少一次） needs trials （尝试次数）; nothing was done");
        const trialsV = trials!;
        if (trialsV < 1) bad(`trials must be at least 1, got ${trialsV}; nothing was done`);
        lines.push(`单次概率 ${fmt134(p)}（${fmt134(p * 100)}%）、独立尝试 ${trialsV} 次`);
        put("expectedCount", "期望发生次数", trialsV * p);
        if (p === 1) {
          putProb("atLeastOne", "至少发生一次", 1);
          putProb("none", "一次都不发生", 0);
        } else {
          const logNone = trialsV * Math.log1p(-p);
          putProb("atLeastOne", "至少发生一次 1-(1-p)^n", -Math.expm1(logNone));
          putProb("none", "一次都不发生 (1-p)^n", Math.exp(logNone), logNone);
        }
        break;
      }

      case "odds": {
        const p = prob("p");
        const oddsRaw = field("odds");
        if (p !== undefined && oddsRaw !== undefined)
          bad("op=odds got both p and odds — send one to convert; nothing was done");
        if (p === undefined && oddsRaw === undefined)
          bad("op=odds （赔率转换） needs p （概率） or odds （赔率，如 3 或 \"3:1\"); nothing was done");
        let probVal: number;
        if (p !== undefined) {
          probVal = p;
        } else if (typeof oddsRaw === "string" && /^\d+(\.\d+)?\s*[:：]\s*\d+(\.\d+)?$/.test(oddsRaw.trim())) {
          const [aa, bb] = oddsRaw.trim().split(/[:：]/).map((s) => Number(s.trim())) as [number, number];
          if (aa === 0 && bb === 0)
            bad("odds \"0:0\" is undefined; nothing was done");
          probVal = aa / (aa + bb);
          lines.push(`（赔率 ${fmt134(aa)}:${fmt134(bb)} 按「发生:不发生」理解）`);
        } else {
          const o = numOf(oddsRaw, "odds");
          if (o < 0) bad(`odds cannot be negative, got ${fmt134(o)}; nothing was done`);
          if (o > 1e12) bad(`odds must be <= 1e12, got ${fmt134(o)}; nothing was done`);
          probVal = o / (1 + o);
          lines.push("（odds 按「发生:不发生」的比值理解，如 3 表示 3:1）");
        }
        putProb("probability", "概率", probVal);
        if (probVal === 0) {
          lines.push("发生赔率：0（不会发生）；不发生赔率：无穷大");
          details.oddsFor = 0;
        } else if (probVal === 1) {
          lines.push("发生赔率：无穷大（必然发生）；不发生赔率：0");
          details.oddsAgainst = 0;
        } else {
          put("oddsFor", "发生赔率 p/(1-p)（即该数:1）", probVal / (1 - probVal));
          put("oddsAgainst", "不发生赔率 (1-p)/p（即该数:1）", (1 - probVal) / probVal);
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（概率写 0-1 或 \"30%\"；纯算式/给定数据的统计用 math_calc，抽人抽奖用 random_pick；"
      + "本工具只算概率，不给博彩/彩票建议）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "probability_calc",
    description: "Deterministic probability and combinatorics — never recall formulas or sum tails in your head （概率 排列组合 组合数 排列数 二项分布 泊松分布 超几何分布 几何分布 正态分布 期望 方差 贝叶斯 阳性预测值 至少一次 赔率）. A probability is 0-1 or a percent string \"30%\"; a bare number above 1 refuses as ambiguous. op=combination 组合数 n+k (+withRepetition 可重复） -> exact C(n,k); op=permutation 排列数 n+k (+withRepetition -> n^k) -> exact P(n,k). op=binomial 二项分布 n 试验次数 + p 成功概率 (+k) -> mean/variance and P(X=k), P(X≤k), P(X≥k). op=poisson 泊松分布 lambda 平均发生次数 (+k). op=hypergeometric 超几何分布 population 总体 + populationSuccesses 目标个数 + draws 抽取数 (+k), without replacement. op=geometric 几何分布 p+k -> first success on trial k. op=normal 正态分布 mean 均值 (default 0 stated) + sd 标准差 (default 1 stated) with exactly one of x 取值 / lower+upper 区间 / quantileProb 累积概率求分位数. op=expected_value 期望 values 取值列表 + probabilities 概率列表 (must sum to 1, not normalised) -> E(X)/variance/sd. op=bayes 贝叶斯 prior 先验概率/患病率 + sensitivity 灵敏度 + falsePositiveRate 假阳性率 (or specificity 特异度） -> P（真|+), P（真|-). op=at_least_one 至少一次 p+trials 尝试次数 -> 1-(1-p)^n. op=odds 赔率 p or odds (3 or \"3:1\", read as 发生:不发生） -> probability and odds both ways. Missing op inferred only from an unambiguous field set, stated (n+k alone refuses). Plain arithmetic/stats is math_calc; drawing items is random_pick. No gambling advice.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC134).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "combination 组合数， permutation 排列数， binomial 二项分布， poisson 泊松分布， hypergeometric 超几何分布， geometric 几何分布， normal 正态分布， expected_value 期望， bayes 贝叶斯， at_least_one 至少一次， odds 赔率 (inferred from fields only when unambiguous)",
            n: "total count / trial count （总数/试验次数）",
            k: "chosen count / success count （选取个数/成功次数）",
            withRepetition: "true if repeats are allowed （可重复）",
            trials: "number of independent trials （尝试次数）",
            p: "probability, 0-1 or \"30%\" （概率/成功概率）",
            lambda: "Poisson mean occurrences （平均发生次数）",
            population: "hypergeometric population size （总体数）",
            populationSuccesses: "targets in the population （目标个数）",
            draws: "draws without replacement （抽取数）",
            mean: "normal mean, default 0 stated （均值）",
            sd: "normal standard deviation, default 1 stated （标准差）",
            x: "normal value to evaluate （取值）",
            lower: "normal interval lower bound （下限）",
            upper: "normal interval upper bound （上限）",
            quantileProb: "cumulative probability to invert, 0-1 or \"97.5%\" （累积概率）",
            values: "discrete outcomes, array or \"1,2,3\" （取值列表）",
            probabilities: "matching probabilities summing to 1 （概率列表）",
            prior: "prior probability / base rate, 0-1 or \"1%\" （先验概率/患病率）",
            sensitivity: "true positive rate （灵敏度/真阳性率）",
            falsePositiveRate: "false positive rate （假阳性率）",
            specificity: "true negative rate, alternative to falsePositiveRate （特异度）",
            odds: "odds for, a number (3) or ratio string \"3:1\" （赔率， 发生:不发生）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, probabilityCalc);
}
