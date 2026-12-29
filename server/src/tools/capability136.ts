// loop136 capability batch: stats_calc — deterministic inferential
// statistics （统计推断 t分布 卡方分布 F分布 置信区间 t检验 卡方检验
// 相关系数 线性回归 方差分析 样本量） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no file).
// Gap evidence: the 166-tool catalog's math_calc covers descriptive
// stats of given numbers and probability_calc covers binomial /
// Poisson / normal / Bayes, but nothing knows a t / chi-square / F
// tail or critical value, a confidence interval, a t test, a
// chi-square test, correlation / regression inference, one-way
// ANOVA or a sample size: "这组数据均值的 95% 置信区间" / "两组差异
// 显著吗 p 值多少" / "自由度 10 的 t 临界值" fall back to the model
// recalling formulas and approximating tails in its head, where
// degrees of freedom and one/two-sided slips are routine.
// Rules (stated in results): confidence / alpha / probabilities are
// written 0-1 or as a percent string ("95%"); a bare number above 1
// refuses as ambiguous. Defaults are stated, never silent:
// confidence 95% (alpha 5%), alternative two-sided, two-sample
// Welch (unequal variances) unless equalVariance=true (pooled),
// summary sd is the sample sd (n-1) unless sigma (known population
// sd) is given, which switches the mean interval to z. Chi-square
// uses no continuity correction; expected counts below 5 are warned,
// not refused. Expected probabilities must sum to 1 and expected
// counts to the observed total — never silently normalised. A
// p-value too small for a double is stated as <1e-300, never 0.
// "Not significant" is stated as failing to reject, never as proof
// of the null. Missing op is only inferred from an unambiguous
// field set and stated (valuesA+valuesB could be two-sample or
// paired and refuses; x+y could be correlation or regression and
// refuses). Unknown/credential-shaped/unrelated fields refuse by
// name (credential check via the D85 toolSpecGuard core, which
// reads the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string. No password/ID/card
// checks, no medical/legal conclusion — numbers only.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt136(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

/* ---------- numeric kernels (self-contained, tested vs known values) ---------- */
// Lanczos log-gamma (g=7).
const LG136 = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
  771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function lgamma136(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma136(1 - x);
  const z = x - 1;
  let acc = LG136[0]!;
  for (let i = 1; i < 9; i++) acc += LG136[i]! / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(acc);
}
// Regularised incomplete beta I_x(a,b), continued fraction (Lentz).
export function betainc136(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma136(a + b) - lgamma136(a) - lgamma136(b)
    + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (aa: number, bb: number, xx: number): number => {
    const qab = aa + bb, qap = aa + 1, qam = aa - 1;
    let c = 1, d = 1 - (qab * xx) / qap;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= 500; m++) {
      const m2 = 2 * m;
      let coef = (m * (bb - m) * xx) / ((qam + m2) * (aa + m2));
      d = 1 + coef * d; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = 1 + coef / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; h *= d * c;
      coef = (-(aa + m) * (qab + m) * xx) / ((aa + m2) * (qap + m2));
      d = 1 + coef * d; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = 1 + coef / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < 1e-16) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2)
    ? (bt * cf(a, b, x)) / a
    : 1 - (bt * cf(b, a, 1 - x)) / b;
}
// Regularised lower incomplete gamma P(a,x): series / continued fraction.
export function gammaincP136(a: number, x: number): number {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let ap = a, sum = 1 / a, del = sum;
    for (let i = 0; i < 10000; i++) {
      ap += 1; del *= x / ap; sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-16) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - lgamma136(a));
  }
  return 1 - gammaincQ136(a, x);
}
export function gammaincQ136(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) return 1 - gammaincP136(a, x);
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i <= 10000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  return Math.exp(-x + a * Math.log(x) - lgamma136(a)) * h;
}
// Standard normal cdf via erf = sign * P(1/2, z^2/2); quantile by
// Acklam's rational start + Halley refinement against that cdf.
export function normCdf136(z: number): number {
  const q = gammaincQ136(0.5, (z * z) / 2);
  return z >= 0 ? 1 - q / 2 : q / 2;
}
export function normQuantile136(p: number): number {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285984469534e2,
    1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416];
  const plow = 0.02425;
  let z: number;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    z = (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!)
      / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  } else if (p <= 1 - plow) {
    const q = p - 0.5, r = q * q;
    z = (((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q
      / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    z = -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!)
      / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  for (let i = 0; i < 2; i++) {
    const e = normCdf136(z) - p;
    const u = e * Math.sqrt(2 * Math.PI) * Math.exp((z * z) / 2);
    z -= u / (1 + (z * u) / 2);
  }
  return z;
}
export function tCdf136(t: number, df: number): number {
  const x = df / (df + t * t);
  const ib = betainc136(x, df / 2, 0.5);
  return t >= 0 ? 1 - ib / 2 : ib / 2;
}
// t tail probabilities straight from the incomplete beta, so a
// large |t| keeps a tiny-but-nonzero p instead of 1-cdf rounding.
export function tP136(t: number, df: number, alt: string): number {
  const ib = betainc136(df / (df + t * t), df / 2, 0.5);
  if (alt === "two-sided") return ib;
  if (alt === "greater") return t >= 0 ? ib / 2 : 1 - ib / 2;
  return t <= 0 ? ib / 2 : 1 - ib / 2;
}
export function tPdf136(t: number, df: number): number {
  return Math.exp(lgamma136((df + 1) / 2) - lgamma136(df / 2)
    - 0.5 * Math.log(df * Math.PI) - ((df + 1) / 2) * Math.log(1 + (t * t) / df));
}
export function chi2Cdf136(x: number, df: number): number {
  return gammaincP136(df / 2, x / 2);
}
export function chi2Pdf136(x: number, df: number): number {
  if (x === 0) return df === 2 ? 0.5 : df > 2 ? 0 : Infinity;
  return Math.exp((df / 2 - 1) * Math.log(x) - x / 2
    - (df / 2) * Math.log(2) - lgamma136(df / 2));
}
export function fCdf136(x: number, df1: number, df2: number): number {
  if (x <= 0) return 0;
  return betainc136((df1 * x) / (df1 * x + df2), df1 / 2, df2 / 2);
}
export function fPdf136(x: number, df1: number, df2: number): number {
  if (x === 0) return df1 === 2 ? 1 : df1 > 2 ? 0 : Infinity;
  return Math.exp(lgamma136((df1 + df2) / 2) - lgamma136(df1 / 2) - lgamma136(df2 / 2)
    + (df1 / 2) * Math.log(df1 / df2) + (df1 / 2 - 1) * Math.log(x)
    - ((df1 + df2) / 2) * Math.log(1 + (df1 * x) / df2));
}
// Quantile by bisection on a monotone cdf (bracket expanded).
export function quantile136(cdf: (v: number) => number, p: number,
  lo: number, hi: number): number {
  let guard = 0;
  while (cdf(hi) < p && guard++ < 200) { lo = hi; hi = hi === 0 ? 1 : hi * 2; }
  guard = 0;
  while (cdf(lo) > p && guard++ < 200) { hi = lo; lo = lo === 0 ? -1 : lo * 2; }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (cdf(mid) < p) lo = mid; else hi = mid;
    if (hi - lo <= 1e-13 * Math.max(1, Math.abs(mid))) break;
  }
  return (lo + hi) / 2;
}

interface OpDef136 { zh: string; fields: string[] }
const OPS136: Record<string, OpDef136> = {
  t_distribution: { zh: "t 分布", fields: ["df", "x", "quantileProb"] },
  chi_square_distribution: { zh: "卡方分布", fields: ["df", "x", "quantileProb"] },
  f_distribution: { zh: "F 分布", fields: ["df1", "df2", "x", "quantileProb"] },
  ci_mean: { zh: "均值置信区间", fields: ["values", "mean", "sd", "sigma", "n", "confidence", "alpha"] },
  ci_proportion: { zh: "比例置信区间", fields: ["successes", "proportion", "n", "confidence", "alpha"] },
  one_sample_t: { zh: "单样本 t 检验", fields: ["values", "mean", "sd", "n", "mu0", "alternative", "alpha", "confidence"] },
  two_sample_t: { zh: "两样本 t 检验", fields: ["valuesA", "valuesB", "meanA", "meanB", "sdA", "sdB", "nA", "nB", "equalVariance", "alternative", "alpha", "confidence"] },
  paired_t: { zh: "配对 t 检验", fields: ["valuesA", "valuesB", "differences", "alternative", "alpha", "confidence"] },
  chi_square_test: { zh: "卡方检验", fields: ["observed", "expected", "expectedProbs", "alpha"] },
  correlation: { zh: "相关系数", fields: ["x", "y", "method", "alternative", "alpha", "confidence"] },
  linear_regression: { zh: "线性回归", fields: ["x", "y", "predictX", "confidence", "alpha"] },
  anova_oneway: { zh: "单因素方差分析", fields: ["groups", "alpha"] },
  sample_size_proportion: { zh: "比例样本量", fields: ["proportion", "margin", "confidence", "alpha", "population"] },
  sample_size_mean: { zh: "均值样本量", fields: ["sd", "margin", "confidence", "alpha", "population"] },
};
const OP_ALIAS136: Record<string, string> = {
  t_distribution: "t_distribution", t: "t_distribution", student_t: "t_distribution",
  "t分布": "t_distribution", "t 分布": "t_distribution",
  chi_square_distribution: "chi_square_distribution", chi_square: "chi_square_distribution",
  chisq: "chi_square_distribution", "卡方分布": "chi_square_distribution",
  f_distribution: "f_distribution", f: "f_distribution", "f分布": "f_distribution", "F分布": "f_distribution",
  ci_mean: "ci_mean", mean_ci: "ci_mean", "均值置信区间": "ci_mean", "均值的置信区间": "ci_mean",
  ci_proportion: "ci_proportion", proportion_ci: "ci_proportion",
  "比例置信区间": "ci_proportion", "比例的置信区间": "ci_proportion",
  one_sample_t: "one_sample_t", "单样本t检验": "one_sample_t", "单样本 t 检验": "one_sample_t",
  two_sample_t: "two_sample_t", independent_t: "two_sample_t",
  "两样本t检验": "two_sample_t", "两样本 t 检验": "two_sample_t", "独立样本t检验": "two_sample_t",
  paired_t: "paired_t", "配对t检验": "paired_t", "配对 t 检验": "paired_t",
  chi_square_test: "chi_square_test", "卡方检验": "chi_square_test", "卡方独立性检验": "chi_square_test",
  "拟合优度检验": "chi_square_test",
  correlation: "correlation", pearson: "correlation", spearman: "correlation",
  "相关系数": "correlation", "相关": "correlation", "皮尔逊相关": "correlation", "斯皮尔曼相关": "correlation",
  linear_regression: "linear_regression", regression: "linear_regression",
  "线性回归": "linear_regression", "回归": "linear_regression", "一元线性回归": "linear_regression",
  anova_oneway: "anova_oneway", anova: "anova_oneway",
  "方差分析": "anova_oneway", "单因素方差分析": "anova_oneway",
  sample_size_proportion: "sample_size_proportion", "比例样本量": "sample_size_proportion",
  sample_size_mean: "sample_size_mean", "均值样本量": "sample_size_mean",
  sample_size: "sample_size_proportion", "样本量": "sample_size_proportion",
};

const SPEC136: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  df: ["df", "自由度"],
  df1: ["df1", "分子自由度"],
  df2: ["df2", "分母自由度"],
  x: ["x", "xValues", "自变量", "x值", "取值"],
  y: ["y", "yValues", "因变量", "y值"],
  quantileProb: ["quantileProb", "cumulativeProbability", "累积概率", "分位数概率"],
  confidence: ["confidence", "confidenceLevel", "置信水平", "置信度"],
  alpha: ["alpha", "α", "显著性水平"],
  alternative: ["alternative", "direction", "备择假设", "检验方向", "方向"],
  values: ["values", "data", "sample", "数据", "样本数据"],
  valuesA: ["valuesA", "groupA", "a组数据", "甲组数据", "第一组"],
  valuesB: ["valuesB", "groupB", "b组数据", "乙组数据", "第二组"],
  differences: ["differences", "diffs", "差值", "配对差值"],
  mean: ["mean", "样本均值", "均值"],
  meanA: ["meanA", "a组均值", "甲组均值"],
  meanB: ["meanB", "b组均值", "乙组均值"],
  sd: ["sd", "standardDeviation", "样本标准差", "标准差"],
  sdA: ["sdA", "a组标准差", "甲组标准差"],
  sdB: ["sdB", "b组标准差", "乙组标准差"],
  sigma: ["sigma", "σ", "总体标准差", "已知总体标准差"],
  n: ["n", "sampleSize", "样本量", "样本数"],
  nA: ["nA", "a组样本量", "甲组样本量"],
  nB: ["nB", "b组样本量", "乙组样本量"],
  successes: ["successes", "successCount", "成功次数", "成功数"],
  proportion: ["proportion", "p", "样本比例", "比例"],
  mu0: ["mu0", "hypothesizedMean", "假设均值", "原假设均值"],
  observed: ["observed", "observedCounts", "观测频数", "列联表", "实际频数"],
  expected: ["expected", "expectedCounts", "期望频数"],
  expectedProbs: ["expectedProbs", "expectedProportions", "期望比例", "期望概率"],
  groups: ["groups", "分组数据", "各组数据"],
  method: ["method", "方法", "相关方法"],
  equalVariance: ["equalVariance", "pooled", "等方差", "方差齐性"],
  margin: ["margin", "marginOfError", "误差界", "边际误差", "允许误差"],
  population: ["population", "populationSize", "总体大小", "总体数"],
  predictX: ["predictX", "预测x", "预测值x"],
};

export function registerCapability136Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const statsCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC136, "stats_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC136, name, "stats_calc", "json");
    const present = Object.keys(SPEC136).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS136[key] ?? OP_ALIAS136[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS136).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (descriptive stats of given numbers is math_calc, binomial/normal/Bayes is probability_calc; nothing was done)`);
      if ((key === "样本量" || key.toLowerCase() === "sample_size") && field("sd") !== undefined)
        op = "sample_size_mean";
      if ((key === "spearman" || key === "斯皮尔曼相关") && field("method") === undefined)
        a["method"] = "spearman";
    } else {
      const has = (...ns: string[]) => ns.every((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("groups") && subset(OPS136.anova_oneway!.fields)) op = "anova_oneway";
      else if (has("observed") && subset(OPS136.chi_square_test!.fields)) op = "chi_square_test";
      else if (has("differences") && subset(OPS136.paired_t!.fields)) op = "paired_t";
      else if (has("df1", "df2") && subset(OPS136.f_distribution!.fields)) op = "f_distribution";
      else if (has("values", "mu0") && subset(OPS136.one_sample_t!.fields)) op = "one_sample_t";
      else if (has("successes", "n") && subset(OPS136.ci_proportion!.fields)) op = "ci_proportion";
      else if (has("margin", "sd") && subset(OPS136.sample_size_mean!.fields)) op = "sample_size_mean";
      else if (has("margin", "proportion") && subset(OPS136.sample_size_proportion!.fields)) op = "sample_size_proportion";
      else if (has("mean", "n") && (has("sd") || has("sigma")) && subset(OPS136.ci_mean!.fields)) op = "ci_mean";
      if (!op)
        bad(`stats_calc needs op （类型，如 置信区间/t检验/卡方检验/相关系数/线性回归/方差分析/样本量） — the given fields (${dims.join(", ") || "none"}) do not name one calculation unambiguously (valuesA+valuesB could be 两样本 t 检验 two_sample_t or 配对 t 检验 paired_t; x+y could be 相关系数 correlation or 线性回归 linear_regression; df+x could be t 分布 or 卡方分布）; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS136[op!]!.zh}）`;
    }
    const def = OPS136[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string */
    const numOf = (v: unknown, name: string): number => {
      let n = NaN;
      if (typeof v === "number") n = v;
      else if (typeof v === "string" && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()))
        n = Number(v.trim());
      if (!Number.isFinite(n))
        bad(`${name} must be a plain finite number, got ${showVal(v)}; nothing was done`);
      if (Math.abs(n) > 1e12)
        bad(`${name} magnitude must be <= 1e12, got ${fmt136(n)}; nothing was done`);
      if (n !== 0 && Math.abs(n) < 1e-12)
        bad(`${name} magnitude is below 1e-12 (too small to state here, not silently 0 — scale the units up); nothing was done`);
      return n;
    };
    const probOf = (v: unknown, name: string, open: boolean): number => {
      let n = NaN;
      if (typeof v === "number") n = v;
      else if (typeof v === "string") {
        const s = v.trim();
        if (/^[+-]?(\d+(\.\d*)?|\.\d+)%$/.test(s)) n = Number(s.slice(0, -1)) / 100;
        else if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(s)) n = Number(s);
      }
      if (!Number.isFinite(n))
        bad(`${name} must be a probability 0-1 or a percent string like "95%", got ${showVal(v)}; nothing was done`);
      if (n > 1)
        bad(`${name} = ${fmt136(n)} is above 1 — a bare number above 1 is ambiguous (95 could be 95% or a count); write 0.95 or "95%"; nothing was done`);
      if (open ? (n <= 0 || n >= 1) : (n < 0 || n > 1))
        bad(`${name} must be ${open ? "strictly between 0 and 1" : "between 0 and 1"}, got ${fmt136(n)}; nothing was done`);
      return n;
    };
    const intOf = (v: unknown, name: string, min: number, max: number): number => {
      const n = numOf(v, name);
      if (!Number.isInteger(n) || n < min || n > max)
        bad(`${name} must be an integer between ${min} and ${max}, got ${fmt136(n)}; nothing was done`);
      return n;
    };
    const listOf = (name: string, minLen: number): number[] => {
      const v = field(name);
      if (v === undefined)
        bad(`op=${op} (${def.zh}) needs ${name} （数据列表，如 [1,2,3] 或 "1,2,3"); nothing was done`);
      let flat: unknown[];
      if (typeof v === "string") {
        flat = v.split(/[,\s，、;；\n]+/).filter(Boolean);
        if (!flat.length) bad(`${name} string is empty — write it like "1,2,3"; nothing was done`);
      } else if (Array.isArray(v)) {
        if (v.some((r) => Array.isArray(r)))
          bad(`${name} must be a flat list like [1,2,3], not nested rows; nothing was done`);
        flat = v;
      } else {
        return bad(`${name} must be a list like [1,2,3] or a string "1,2,3", got ${showVal(v)}; nothing was done`);
      }
      if (flat.length > 10000)
        bad(`${name} has ${flat.length} entries, at most 10000; nothing was done`);
      if (flat.length < minLen)
        bad(`${name} needs at least ${minLen} values, got ${flat.length}; nothing was done`);
      return flat.map((cell, i) => numOf(cell, `${name}[${i + 1}]`));
    };
    const rowsOf = (name: string): number[][] => {
      const v = field(name);
      if (v === undefined)
        bad(`op=${op} (${def.zh}) needs ${name} （嵌套行，如 [[10,20],[20,10]] 或 "10 20; 20 10"); nothing was done`);
      let raw: unknown[][];
      if (typeof v === "string") {
        const rows = v.split(/[;\n；]+/).map((r) => r.trim()).filter(Boolean);
        if (!rows.length) bad(`${name} string is empty — write rows like "10 20; 20 10"; nothing was done`);
        raw = rows.map((r) => r.split(/[,\s，、]+/).filter(Boolean));
      } else if (Array.isArray(v)) {
        if (!v.length) bad(`${name} is an empty array; nothing was done`);
        if (!v.every((r) => Array.isArray(r)))
          bad(`${name} must be nested rows like [[10,20],[20,10]] — a flat list's row shape is ambiguous and is not guessed; nothing was done`);
        raw = v as unknown[][];
      } else {
        return bad(`${name} must be nested rows [[10,20],[20,10]] or a string "10 20; 20 10", got ${showVal(v)}; nothing was done`);
      }
      if (raw.length > 50) bad(`${name} has ${raw.length} rows/groups, at most 50; nothing was done`);
      return raw.map((row, i) => {
        if (!row.length || row.length > 10000)
          bad(`${name} row/group ${i + 1} must have 1-10000 entries, got ${row.length}; nothing was done`);
        return row.map((cell, j) => numOf(cell, `${name}[${i + 1}][${j + 1}]`));
      });
    };
    const reqNum = (name: string, zh: string): number => {
      const v = field(name);
      if (v === undefined) bad(`op=${op} (${def.zh}) needs ${name} (${zh}); nothing was done`);
      return numOf(v, name);
    };
    const dfOf = (name: string, zh: string): number => {
      const d = reqNum(name, zh);
      if (d <= 0 || d > 1e6)
        bad(`${name} （自由度） must be > 0 and <= 1e6, got ${fmt136(d)}; nothing was done`);
      return d;
    };
    const confidenceOf = (): { conf: number; note: string } => {
      const cv = field("confidence"), av = field("alpha");
      if (cv !== undefined && av !== undefined) {
        const conf = probOf(cv, "confidence", true);
        const alpha = probOf(av, "alpha", true);
        if (Math.abs(conf + alpha - 1) > 1e-9)
          bad(`confidence (${fmt136(conf)}) and alpha (${fmt136(alpha)}) disagree — they must sum to 1; send one; nothing was done`);
        return { conf, note: "" };
      }
      if (cv !== undefined) return { conf: probOf(cv, "confidence", true), note: "" };
      if (av !== undefined) return { conf: 1 - probOf(av, "alpha", true), note: "" };
      return { conf: 0.95, note: "（置信水平未给，按 95% 计算）" };
    };
    const alphaOf = (): { alpha: number; note: string } => {
      const cv = field("confidence"), av = field("alpha");
      if (cv !== undefined && av !== undefined) {
        const conf = probOf(cv, "confidence", true);
        const alpha = probOf(av, "alpha", true);
        if (Math.abs(conf + alpha - 1) > 1e-9)
          bad(`confidence (${fmt136(conf)}) and alpha (${fmt136(alpha)}) disagree — they must sum to 1; send one; nothing was done`);
        return { alpha, note: "" };
      }
      if (av !== undefined) return { alpha: probOf(av, "alpha", true), note: "" };
      if (cv !== undefined) return { alpha: 1 - probOf(cv, "confidence", true), note: "" };
      return { alpha: 0.05, note: "（显著性水平 α 未给，按 0.05 判断）" };
    };
    const alternativeOf = (): { alt: string; note: string } => {
      const v = field("alternative");
      if (v === undefined) return { alt: "two-sided", note: "（检验方向未给，按双侧检验）" };
      const key = typeof v === "string" ? v.trim() : "";
      const map: Record<string, string> = {
        "two-sided": "two-sided", two_sided: "two-sided", "双侧": "two-sided", "双尾": "two-sided",
        greater: "greater", "大于": "greater", "单侧大于": "greater", "右尾": "greater",
        less: "less", "小于": "less", "单侧小于": "less", "左尾": "less",
      };
      const alt = map[key] ?? map[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!alt)
        bad(`unknown alternative ${safeEcho(v)} — use two-sided 双侧 / greater 大于 / less 小于； nothing was done`);
      return { alt: alt!, note: "" };
    };
    const meanSd = (vals: number[]): { mean: number; sd: number; n: number } => {
      const n = vals.length;
      const mean = vals.reduce((s, v) => s + v, 0) / n;
      const ss = vals.reduce((s, v) => s + (v - mean) * (v - mean), 0);
      return { mean, sd: n > 1 ? Math.sqrt(ss / (n - 1)) : 0, n };
    };
    const fmtP = (p: number): string =>
      p === 0 ? "<1e-300（双精度下溢，不是 0）" : fmt136(p);
    const pDetails = (details: Record<string, unknown>, key: string, p: number): void => {
      details[key] = p === 0 ? null : p;
      if (p === 0) details[key + "Bound"] = "<1e-300";
    };
    const verdict = (p: number, alpha: number): string =>
      p < alpha
        ? `p ${p === 0 ? "< 1e-300" : "= " + fmt136(p)} < α=${fmt136(alpha)}：在该显著性水平下拒绝原假设（差异/效应与原假设不相容；显著不等于效应大，也不证明因果）`
        : `p = ${fmt136(p)} ≥ α=${fmt136(alpha)}：不拒绝原假设（证据不足以判定差异/效应，这不是证明原假设为真）`;

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "t_distribution":
      case "chi_square_distribution":
      case "f_distribution": {
        const isT = op === "t_distribution", isChi = op === "chi_square_distribution";
        const df = isT || isChi ? dfOf("df", "自由度") : 0;
        const df1 = isT || isChi ? 0 : dfOf("df1", "分子自由度");
        const df2 = isT || isChi ? 0 : dfOf("df2", "分母自由度");
        const cdf = (v: number) => isT ? tCdf136(v, df) : isChi ? chi2Cdf136(v, df) : fCdf136(v, df1, df2);
        const pdf = (v: number) => isT ? tPdf136(v, df) : isChi ? chi2Pdf136(v, df) : fPdf136(v, df1, df2);
        const label = isT ? `t 分布（自由度 df=${fmt136(df)}）`
          : isChi ? `卡方分布（自由度 df=${fmt136(df)}）`
          : `F 分布（分子自由度 df1=${fmt136(df1)}，分母自由度 df2=${fmt136(df2)}）`;
        if (isT || isChi) details.df = df; else { details.df1 = df1; details.df2 = df2; }
        const xv = field("x"), qv = field("quantileProb");
        if (xv === undefined && qv === undefined)
          bad(`op=${op} (${def.zh}) needs x （取值） and/or quantileProb （累积概率，如 0.975 求临界值）; nothing was done`);
        lines.push(label);
        if (xv !== undefined) {
          const x = numOf(xv, "x");
          if (!isT && x < 0)
            bad(`x must be >= 0 for ${def.zh} (support is non-negative), got ${fmt136(x)}; nothing was done`);
          const c = cdf(x), sf = isT ? tP136(x, df, "greater") : isChi ? gammaincQ136(df / 2, x / 2) : betainc136(df2 / (df2 + df1 * x), df2 / 2, df1 / 2);
          const dens = pdf(x);
          details.x = x;
          if (x === 0 && !isT) { details.cdf = 0; details.survival = 1; }
          else { pDetails(details, "cdf", c); pDetails(details, "survival", sf); }
          details.pdf = Number.isFinite(dens) ? dens : null;
          lines.push(x === 0 && !isT ? "P(X ≤ 0) = 0（精确值，支撑集为非负），P(X > 0) = 1" : `P(X ≤ ${fmt136(x)}) = ${fmtP(c)}，P(X > ${fmt136(x)}) = ${fmtP(sf)}`);
          if (isT) {
            const two = tP136(x, df, "two-sided");
            pDetails(details, "twoSidedP", two);
            lines.push(`双侧尾概率 P(|T| ≥ ${fmt136(Math.abs(x))}) = ${fmtP(two)}`);
          }
          lines.push(Number.isFinite(dens)
            ? `密度 f(${fmt136(x)}) = ${fmt136(dens)}（密度不是概率）`
            : `密度 f(0) → ∞（自由度 < 2 时密度在 0 处无界；概率仍由累积分布给出）`);
        }
        if (qv !== undefined) {
          const q = probOf(qv, "quantileProb", true);
          const crit = isT ? quantile136(cdf, q, -1, 1) : quantile136(cdf, q, 0, 1);
          details.quantileProb = q;
          details.quantile = crit;
          lines.push(`累积概率 ${fmt136(q)} 的分位数（临界值）= ${fmt136(crit)}，即 P(X ≤ ${fmt136(crit)}) = ${fmt136(q)}`);
        }
        break;
      }
      case "ci_mean": {
        const { conf, note } = confidenceOf();
        let mean: number, n: number, half: number, how: string;
        const hasVals = field("values") !== undefined;
        const hasSummary = ["mean", "sd", "sigma", "n"].some((nm) => field(nm) !== undefined);
        if (hasVals && hasSummary)
          bad("send either values （原始数据） or mean+sd/sigma+n （汇总量）, not both — they could disagree; nothing was done");
        if (hasVals) {
          const vals = listOf("values", 2);
          const ms = meanSd(vals);
          mean = ms.mean; n = ms.n;
          const crit = quantile136((v) => tCdf136(v, n - 1), (1 + conf) / 2, 0, 1);
          half = crit * ms.sd / Math.sqrt(n);
          how = `样本均值 ${fmt136(mean)}，样本标准差 s=${fmt136(ms.sd)}（n-1 分母），n=${n}，t 临界值（df=${n - 1}）=${fmt136(crit)}`;
          details.sd = ms.sd; details.criticalValue = crit; details.df = n - 1;
          if (ms.sd === 0) how += "；数据全相同、s=0，区间退化为一点";
        } else {
          mean = reqNum("mean", "样本均值");
          n = intOf(field("n") ?? bad("op=ci_mean needs n （样本量）; nothing was done"), "n", 1, 1000000000);
          const hasSd = field("sd") !== undefined, hasSigma = field("sigma") !== undefined;
          if (hasSd && hasSigma)
            bad("sd （样本标准差） and sigma （已知总体标准差） both given — send one; nothing was done");
          if (!hasSd && !hasSigma)
            bad("op=ci_mean （均值置信区间） needs sd （样本标准差） or sigma （已知总体标准差）; nothing was done");
          if (hasSigma) {
            const sigma = reqNum("sigma", "已知总体标准差");
            if (sigma <= 0) bad(`sigma （总体标准差） must be > 0, got ${fmt136(sigma)}; nothing was done`);
            const crit = normQuantile136((1 + conf) / 2);
            half = crit * sigma / Math.sqrt(n);
            how = `样本均值 ${fmt136(mean)}，已知总体标准差 σ=${fmt136(sigma)}，n=${n}，z 临界值=${fmt136(crit)}`;
            details.sigma = sigma; details.criticalValue = crit;
          } else {
            if (n < 2) bad("ci_mean with sample sd needs n >= 2 (df = n-1); nothing was done");
            const sd = reqNum("sd", "样本标准差");
            if (sd < 0) bad(`sd （样本标准差） must be >= 0, got ${fmt136(sd)}; nothing was done`);
            const crit = quantile136((v) => tCdf136(v, n - 1), (1 + conf) / 2, 0, 1);
            half = crit * sd / Math.sqrt(n);
            how = `样本均值 ${fmt136(mean)}，样本标准差 s=${fmt136(sd)}（按 n-1 分母理解），n=${n}，t 临界值（df=${n - 1}）=${fmt136(crit)}`;
            details.sd = sd; details.criticalValue = crit; details.df = n - 1;
            if (sd === 0) how += "；s=0，区间退化为一点";
          }
        }
        details.mean = mean; details.n = n; details.confidence = conf;
        details.lower = mean - half; details.upper = mean + half; details.marginOfError = half;
        lines.push(`${how}${note}`);
        lines.push(`均值的 ${fmt136(conf * 100)}% 置信区间：[${fmt136(mean - half)}, ${fmt136(mean + half)}]（误差界 ±${fmt136(half)}）`);
        lines.push("（口径：重复抽样时约该比例的此类区间覆盖真均值；不是「真均值有该概率落在此区间」）");
        break;
      }
      case "ci_proportion": {
        const { conf, note } = confidenceOf();
        const n = intOf(field("n") ?? bad("op=ci_proportion needs n （样本量）; nothing was done"), "n", 1, 1000000000);
        const hasS = field("successes") !== undefined, hasP = field("proportion") !== undefined;
        if (hasS && hasP) {
          const s = intOf(field("successes"), "successes", 0, n);
          const p = probOf(field("proportion"), "proportion", false);
          if (Math.abs(s / n - p) > 0.5 / n + 1e-12)
            bad(`successes/n = ${fmt136(s / n)} and proportion = ${fmt136(p)} disagree — send one; nothing was done`);
        }
        if (!hasS && !hasP)
          bad("op=ci_proportion （比例置信区间） needs successes （成功次数） or proportion （样本比例）; nothing was done");
        const phat = hasS ? intOf(field("successes"), "successes", 0, n) / n
          : probOf(field("proportion"), "proportion", false);
        const z = normQuantile136((1 + conf) / 2);
        const den = 1 + (z * z) / n;
        const centre = (phat + (z * z) / (2 * n)) / den;
        const half = (z * Math.sqrt((phat * (1 - phat)) / n + (z * z) / (4 * n * n))) / den;
        const lo = Math.max(0, centre - half), hi = Math.min(1, centre + half);
        details.proportion = phat; details.n = n; details.confidence = conf;
        details.lower = lo; details.upper = hi; details.criticalValue = z;
        if (hasS) details.successes = intOf(field("successes"), "successes", 0, n);
        lines.push(`样本比例 p̂=${fmt136(phat)}（${hasS ? `${details.successes}/${n}` : `n=${n}`}），z 临界值=${fmt136(z)}${note}`);
        lines.push(`比例的 ${fmt136(conf * 100)}% 置信区间（Wilson 法）：[${fmt136(lo)}, ${fmt136(hi)}]，即约 [${fmt136(lo * 100)}%, ${fmt136(hi * 100)}%]`);
        break;
      }
      case "one_sample_t":
      case "paired_t": {
        const { alpha, note: aNote } = alphaOf();
        const { alt, note: altNote } = alternativeOf();
        let diffMean: number, sd: number, n: number, label: string, mu0 = 0;
        if (op === "paired_t") {
          const hasD = field("differences") !== undefined;
          const hasAB = field("valuesA") !== undefined || field("valuesB") !== undefined;
          if (hasD && hasAB)
            bad("send either differences （配对差值） or valuesA+valuesB （两组配对数据）, not both; nothing was done");
          let diffs: number[];
          if (hasD) diffs = listOf("differences", 2);
          else {
            const va = listOf("valuesA", 2), vb = listOf("valuesB", 2);
            if (va.length !== vb.length)
              bad(`paired_t needs equal lengths, valuesA has ${va.length} and valuesB has ${vb.length}; nothing was done`);
            diffs = va.map((v, i) => v - vb[i]!);
          }
          const ms = meanSd(diffs);
          diffMean = ms.mean; sd = ms.sd; n = ms.n;
          label = `配对差值（A-B）均值 ${fmt136(diffMean)}，差值样本标准差 ${fmt136(sd)}，配对数 n=${n}；原假设：差值总体均值 = 0`;
          details.meanDifference = diffMean;
        } else {
          mu0 = field("mu0") !== undefined ? reqNum("mu0", "假设均值") : 0;
          const hasVals = field("values") !== undefined;
          const hasSummary = ["mean", "sd", "n"].some((nm) => field(nm) !== undefined);
          if (hasVals && hasSummary)
            bad("send either values （原始数据） or mean+sd+n （汇总量）, not both; nothing was done");
          let mean: number;
          if (hasVals) {
            const ms = meanSd(listOf("values", 2));
            mean = ms.mean; sd = ms.sd; n = ms.n;
          } else {
            mean = reqNum("mean", "样本均值");
            sd = reqNum("sd", "样本标准差");
            n = intOf(field("n") ?? bad("op=one_sample_t needs n （样本量）; nothing was done"), "n", 2, 1000000000);
          }
          diffMean = mean - mu0;
          label = `样本均值 ${fmt136(mean)}，样本标准差 s=${fmt136(sd)}（n-1 分母），n=${n}；原假设：总体均值 = ${fmt136(mu0)}${field("mu0") === undefined ? "（mu0 未给，按 0）" : ""}`;
          details.mean = mean; details.mu0 = mu0;
        }
        if (sd <= 0)
          bad(`sample sd is 0 (all values identical) — the t statistic is undefined/infinite, not a finite p-value; nothing was done`);
        const df = n - 1;
        const t = diffMean / (sd / Math.sqrt(n));
        const p = tP136(t, df, alt);
        details.sd = sd; details.n = n; details.df = df; details.tStatistic = t;
        details.alternative = alt; details.alpha = alpha;
        pDetails(details, "pValue", p);
        lines.push(label);
        lines.push(`t 统计量 = ${fmt136(t)}，自由度 df=${df}，${alt === "two-sided" ? "双侧" : alt === "greater" ? "单侧（大于）" : "单侧（小于）"} p 值 = ${fmtP(p)}${altNote}${aNote}`);
        lines.push(verdict(p, alpha));
        break;
      }
      case "two_sample_t": {
        const { alpha, note: aNote } = alphaOf();
        const { alt, note: altNote } = alternativeOf();
        let meanA: number, meanB: number, sdA: number, sdB: number, nA: number, nB: number;
        const hasRaw = field("valuesA") !== undefined || field("valuesB") !== undefined;
        const hasSummary = ["meanA", "meanB", "sdA", "sdB", "nA", "nB"].some((nm) => field(nm) !== undefined);
        if (hasRaw && hasSummary)
          bad("send either valuesA+valuesB （两组原始数据） or meanA/sdA/nA+meanB/sdB/nB （汇总量）, not both; nothing was done");
        if (hasRaw) {
          const ma = meanSd(listOf("valuesA", 2)), mb = meanSd(listOf("valuesB", 2));
          meanA = ma.mean; sdA = ma.sd; nA = ma.n;
          meanB = mb.mean; sdB = mb.sd; nB = mb.n;
        } else {
          meanA = reqNum("meanA", "甲组均值"); meanB = reqNum("meanB", "乙组均值");
          sdA = reqNum("sdA", "甲组样本标准差"); sdB = reqNum("sdB", "乙组样本标准差");
          nA = intOf(field("nA") ?? bad("op=two_sample_t needs nA （甲组样本量）; nothing was done"), "nA", 2, 1000000000);
          nB = intOf(field("nB") ?? bad("op=two_sample_t needs nB （乙组样本量）; nothing was done"), "nB", 2, 1000000000);
        }
        if (sdA < 0 || sdB < 0)
          bad(`sdA/sdB （样本标准差） must be >= 0, got ${fmt136(sdA)} / ${fmt136(sdB)}; nothing was done`);
        let equal = false, eqNote = "（equalVariance 未给，按 Welch 不等方差）";
        const eqv = field("equalVariance");
        if (eqv !== undefined) {
          if (typeof eqv === "boolean") equal = eqv;
          else if (typeof eqv === "string" && ["true", "是", "等方差"].includes(eqv.trim().toLowerCase())) equal = true;
          else if (typeof eqv === "string" && ["false", "否", "不等方差"].includes(eqv.trim().toLowerCase())) equal = false;
          else bad(`equalVariance must be true/false （等方差/不等方差）, got ${showVal(eqv)}; nothing was done`);
          eqNote = equal ? "（合并方差 pooled）" : "（Welch 不等方差）";
        }
        let se: number, df: number;
        if (equal) {
          const sp2 = ((nA - 1) * sdA * sdA + (nB - 1) * sdB * sdB) / (nA + nB - 2);
          se = Math.sqrt(sp2 * (1 / nA + 1 / nB));
          df = nA + nB - 2;
          details.pooledSd = Math.sqrt(sp2);
        } else {
          const va = (sdA * sdA) / nA, vb = (sdB * sdB) / nB;
          se = Math.sqrt(va + vb);
          df = (va + vb) * (va + vb) / ((va * va) / (nA - 1) + (vb * vb) / (nB - 1));
        }
        if (!(se > 0))
          bad("both groups have sd 0 — the t statistic is undefined/infinite, not a finite p-value; nothing was done");
        const diff = meanA - meanB;
        const t = diff / se;
        const p = tP136(t, df, alt);
        const { conf } = confidenceOf();
        const crit = quantile136((v) => tCdf136(v, df), (1 + conf) / 2, 0, 1);
        Object.assign(details, { meanA, meanB, sdA, sdB, nA, nB, meanDifference: diff,
          standardError: se, df, tStatistic: t, alternative: alt, alpha,
          equalVariance: equal, confidence: conf,
          diffLower: diff - crit * se, diffUpper: diff + crit * se });
        pDetails(details, "pValue", p);
        lines.push(`甲组均值 ${fmt136(meanA)}（s=${fmt136(sdA)}, n=${nA}），乙组均值 ${fmt136(meanB)}（s=${fmt136(sdB)}, n=${nB}），均值差 A-B = ${fmt136(diff)}${eqNote}`);
        lines.push(`t 统计量 = ${fmt136(t)}，自由度 df=${fmt136(df)}，${alt === "two-sided" ? "双侧" : alt === "greater" ? "单侧（A>B）" : "单侧（A<B）"} p 值 = ${fmtP(p)}${altNote}${aNote}`);
        lines.push(`均值差的 ${fmt136(conf * 100)}% 置信区间：[${fmt136(diff - crit * se)}, ${fmt136(diff + crit * se)}]`);
        lines.push(verdict(p, alpha));
        break;
      }
      case "chi_square_test": {
        const { alpha, note: aNote } = alphaOf();
        const obsRaw = field("observed");
        if (obsRaw === undefined)
          bad("op=chi_square_test （卡方检验） needs observed （观测频数：列联表 [[10,20],[20,10]] 或一维 [10,20,30]); nothing was done");
        const isMatrix = Array.isArray(obsRaw) && obsRaw.length > 0 && obsRaw.every((r) => Array.isArray(r))
          || typeof obsRaw === "string" && /[;\n；]/.test(obsRaw);
        let chi2 = 0, df: number, expected: number[][], observed: number[][], kind: string;
        if (isMatrix) {
          if (field("expected") !== undefined || field("expectedProbs") !== undefined)
            bad("for a contingency table （列联表） expected counts come from the row/column totals — do not also send expected/expectedProbs; nothing was done");
          observed = rowsOf("observed");
          const rows = observed.length, cols = observed[0]!.length;
          if (rows < 2 || cols < 2)
            bad(`contingency table must be at least 2x2, got ${rows}x${cols} (one-dimensional counts go in as a flat list with expected/expectedProbs); nothing was done`);
          if (rows > 20 || cols > 20)
            bad(`contingency table is ${rows}x${cols}, at most 20x20; nothing was done`);
          if (observed.some((r) => r.length !== cols))
            bad("contingency table is ragged — every row must have the same number of columns; nothing was done");
          if (observed.some((r) => r.some((v) => v < 0)))
            bad("observed counts must be >= 0; nothing was done");
          const rowTot = observed.map((r) => r.reduce((s, v) => s + v, 0));
          const colTot = Array.from({ length: cols }, (_, j) => observed.reduce((s, r) => s + r[j]!, 0));
          const total = rowTot.reduce((s, v) => s + v, 0);
          if (total <= 0 || rowTot.some((v) => v <= 0) || colTot.some((v) => v <= 0))
            bad("every row and column total must be > 0 (an all-zero row/column carries no information — remove it); nothing was done");
          expected = observed.map((r, i) => r.map((_, j) => (rowTot[i]! * colTot[j]!) / total));
          df = (rows - 1) * (cols - 1);
          kind = `${rows}x${cols} 列联表独立性检验（期望频数 = 行合计×列合计/总计）`;
          details.total = total;
        } else {
          const obs = listOf("observed", 2);
          if (obs.length > 1000) bad(`observed has ${obs.length} categories, at most 1000; nothing was done`);
          if (obs.some((v) => v < 0)) bad("observed counts must be >= 0; nothing was done");
          const total = obs.reduce((s, v) => s + v, 0);
          if (total <= 0) bad("observed counts must sum to > 0; nothing was done");
          const hasE = field("expected") !== undefined, hasEP = field("expectedProbs") !== undefined;
          if (hasE && hasEP)
            bad("send either expected （期望频数） or expectedProbs （期望比例）, not both; nothing was done");
          let exp: number[];
          if (hasEP) {
            const probs = listOf("expectedProbs", 2);
            if (probs.length !== obs.length)
              bad(`expectedProbs has ${probs.length} entries but observed has ${obs.length}; nothing was done`);
            if (probs.some((v) => v <= 0 || v > 1))
              bad("each expectedProbs entry must be in (0, 1]; nothing was done");
            const ps = probs.reduce((s, v) => s + v, 0);
            if (Math.abs(ps - 1) > 1e-9)
              bad(`expectedProbs must sum to 1, got ${fmt136(ps)} — not silently normalised; nothing was done`);
            exp = probs.map((v) => v * total);
          } else if (hasE) {
            exp = listOf("expected", 2);
            if (exp.length !== obs.length)
              bad(`expected has ${exp.length} entries but observed has ${obs.length}; nothing was done`);
            const es = exp.reduce((s, v) => s + v, 0);
            if (Math.abs(es - total) > 1e-6 * Math.max(1, total))
              bad(`expected counts sum to ${fmt136(es)} but observed sum to ${fmt136(total)} — they must match, not silently rescaled; nothing was done`);
          } else {
            exp = obs.map(() => total / obs.length);
          }
          if (exp.some((v) => v <= 0))
            bad("every expected count must be > 0; nothing was done");
          observed = [obs]; expected = [exp];
          df = obs.length - 1;
          kind = hasE || hasEP ? "拟合优度检验（期望频数由给定比例/频数）"
            : "拟合优度检验（未给期望，按各类等概率）";
          details.total = total;
        }
        let minExp = Infinity;
        observed.forEach((r, i) => r.forEach((o, j) => {
          const e = expected[i]![j]!;
          chi2 += ((o - e) * (o - e)) / e;
          if (e < minExp) minExp = e;
        }));
        const p = gammaincQ136(df / 2, chi2 / 2);
        Object.assign(details, { chiSquare: chi2, df, alpha, minExpected: minExp,
          expected, observed });
        pDetails(details, "pValue", p);
        lines.push(kind);
        lines.push(`卡方统计量 χ² = ${fmt136(chi2)}，自由度 df=${df}，p 值 = ${fmtP(p)}（无连续性校正）${aNote}`);
        lines.push(`期望频数：${expected.map((r) => "[" + r.map((v) => fmt136(v)).join(", ") + "]").join(" ")}`);
        if (minExp < 5)
          lines.push(`（警告：最小期望频数 ${fmt136(minExp)} < 5，卡方近似可能不可靠——考虑合并类别或用精确检验；本结果未做校正）`);
        lines.push(verdict(p, alpha));
        break;
      }
      case "correlation":
      case "linear_regression": {
        const xs = listOf("x", 3), ys = listOf("y", 3);
        if (xs.length !== ys.length)
          bad(`x has ${xs.length} values but y has ${ys.length} — paired data must match; nothing was done`);
        const n = xs.length;
        const ranks = (vals: number[]): number[] => {
          const order = vals.map((v, i) => [v, i] as [number, number]).sort((p, q) => p[0] - q[0]);
          const out = new Array<number>(vals.length);
          let i = 0;
          while (i < order.length) {
            let j = i;
            while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
            const avg = (i + j) / 2 + 1;
            for (let k = i; k <= j; k++) out[order[k]![1]] = avg;
            i = j + 1;
          }
          return out;
        };
        let method = "pearson";
        if (op === "correlation") {
          const mv = field("method");
          if (mv !== undefined) {
            const key = typeof mv === "string" ? mv.trim() : "";
            const map: Record<string, string> = {
              pearson: "pearson", "皮尔逊": "pearson", spearman: "spearman", "斯皮尔曼": "spearman",
            };
            const m = map[key] ?? map[key.toLowerCase()];
            if (!m) bad(`unknown method ${safeEcho(mv)} — use pearson 皮尔逊 / spearman 斯皮尔曼； nothing was done`);
            method = m!;
          }
        }
        const px = method === "spearman" ? ranks(xs) : xs;
        const py = method === "spearman" ? ranks(ys) : ys;
        const mx = px.reduce((s, v) => s + v, 0) / n;
        const my = py.reduce((s, v) => s + v, 0) / n;
        let sxx = 0, syy = 0, sxy = 0;
        for (let i = 0; i < n; i++) {
          sxx += (px[i]! - mx) * (px[i]! - mx);
          syy += (py[i]! - my) * (py[i]! - my);
          sxy += (px[i]! - mx) * (py[i]! - my);
        }
        if (sxx <= 0 || syy <= 0)
          bad(`${sxx <= 0 ? "x" : "y"} is constant (all values identical) — correlation/regression slope is undefined; nothing was done`);
        const r = sxy / Math.sqrt(sxx * syy);
        details.n = n;
        if (op === "correlation") {
          const { alpha, note: aNote } = alphaOf();
          const { alt, note: altNote } = alternativeOf();
          const { conf } = confidenceOf();
          details.method = method; details.correlation = r; details.alpha = alpha;
          details.alternative = alt;
          lines.push(`${method === "pearson" ? "Pearson 皮尔逊" : "Spearman 斯皮尔曼（秩相关，并列取平均秩）"}相关系数 r = ${fmt136(r)}，n=${n} 对`);
          if (Math.abs(r) >= 1) {
            lines.push("（|r|=1：完全线性/单调相关，t 统计量无穷大、p 值趋于 0，不写成有限数）");
            details.pValue = null; details.pValueBound = "<1e-300";
          } else {
            const t = r * Math.sqrt((n - 2) / (1 - r * r));
            const p = tP136(t, n - 2, alt);
            details.tStatistic = t; details.df = n - 2;
            pDetails(details, "pValue", p);
            lines.push(`检验 r=0：t = ${fmt136(t)}，df=${n - 2}，${alt === "two-sided" ? "双侧" : alt === "greater" ? "单侧（正相关）" : "单侧（负相关）"} p 值 = ${fmtP(p)}${method === "spearman" ? "（t 近似）" : ""}${altNote}${aNote}`);
            lines.push(verdict(p, alpha));
            if (method === "pearson" && n > 3) {
              const zr = Math.atanh(r), se = 1 / Math.sqrt(n - 3);
              const crit = normQuantile136((1 + conf) / 2);
              const lo = Math.tanh(zr - crit * se), hi = Math.tanh(zr + crit * se);
              details.confidence = conf; details.lower = lo; details.upper = hi;
              lines.push(`r 的 ${fmt136(conf * 100)}% 置信区间（Fisher z 法）：[${fmt136(lo)}, ${fmt136(hi)}]`);
            } else if (method === "spearman") {
              lines.push("（Spearman 未给置信区间：Fisher 法只适用于 Pearson）");
            }
          }
          lines.push("（相关不等于因果；r 只量线性/单调关联强度）");
        } else {
          const { conf, note } = confidenceOf();
          const slope = sxy / sxx;
          const intercept = my - slope * mx;
          let sse = 0;
          for (let i = 0; i < n; i++) {
            const fit = intercept + slope * xs[i]!;
            sse += (ys[i]! - fit) * (ys[i]! - fit);
          }
          const df = n - 2;
          const mse = sse / df;
          const seSlope = Math.sqrt(mse / sxx);
          const seIntercept = Math.sqrt(mse * (1 / n + (mx * mx) / sxx));
          Object.assign(details, { slope, intercept, correlation: r, rSquared: r * r,
            residualSd: Math.sqrt(mse), df, confidence: conf,
            slopeStandardError: seSlope, interceptStandardError: seIntercept });
          lines.push(`最小二乘直线：y = ${fmt136(intercept)} + ${fmt136(slope)}·x，n=${n}`);
          lines.push(`相关系数 r = ${fmt136(r)}，决定系数 R² = ${fmt136(r * r)}（y 方差中被 x 线性解释的比例），残差标准差 = ${fmt136(Math.sqrt(mse))}（df=${df}）`);
          if (seSlope > 0) {
            const t = slope / seSlope;
            const p = tP136(t, df, "two-sided");
            const crit = quantile136((v) => tCdf136(v, df), (1 + conf) / 2, 0, 1);
            details.slopeTStatistic = t;
            pDetails(details, "slopePValue", p);
            details.slopeLower = slope - crit * seSlope;
            details.slopeUpper = slope + crit * seSlope;
            lines.push(`斜率标准误 ${fmt136(seSlope)}，检验斜率=0：t = ${fmt136(t)}，双侧 p 值 = ${fmtP(p)}；斜率的 ${fmt136(conf * 100)}% 置信区间 [${fmt136(slope - crit * seSlope)}, ${fmt136(slope + crit * seSlope)}]${note}`);
          } else {
            lines.push("（残差全为 0：数据恰在直线上，斜率标准误为 0、p 值趋于 0，不写成有限数）");
            details.slopePValue = null; details.slopePValueBound = "<1e-300";
          }
          const pv = field("predictX");
          if (pv !== undefined) {
            const x0 = numOf(pv, "predictX");
            const yhat = intercept + slope * x0;
            const crit = quantile136((v) => tCdf136(v, df), (1 + conf) / 2, 0, 1);
            const lev = 1 / n + ((x0 - mx) * (x0 - mx)) / sxx;
            const meanHalf = crit * Math.sqrt(mse * lev);
            const predHalf = crit * Math.sqrt(mse * (1 + lev));
            Object.assign(details, { predictX: x0, predictedY: yhat,
              meanResponseLower: yhat - meanHalf, meanResponseUpper: yhat + meanHalf,
              predictionLower: yhat - predHalf, predictionUpper: yhat + predHalf });
            const xmin = Math.min(...xs), xmax = Math.max(...xs);
            lines.push(`x=${fmt136(x0)} 处预测 ŷ = ${fmt136(yhat)}；均值响应的 ${fmt136(conf * 100)}% 置信区间 [${fmt136(yhat - meanHalf)}, ${fmt136(yhat + meanHalf)}]，单个新观测的 ${fmt136(conf * 100)}% 预测区间 [${fmt136(yhat - predHalf)}, ${fmt136(yhat + predHalf)}]（预测区间更宽）`);
            if (x0 < xmin || x0 > xmax)
              lines.push(`（警告：x=${fmt136(x0)} 在观测范围 [${fmt136(xmin)}, ${fmt136(xmax)}] 之外，这是外推，直线关系未必延续）`);
          }
        }
        break;
      }
      case "anova_oneway": {
        const { alpha, note: aNote } = alphaOf();
        const groups = rowsOf("groups");
        if (groups.length < 2)
          bad(`anova_oneway （单因素方差分析） needs at least 2 groups, got ${groups.length}; nothing was done`);
        const totalN = groups.reduce((s, g) => s + g.length, 0);
        if (totalN > 20000) bad(`groups hold ${totalN} values in total, at most 20000; nothing was done`);
        const k = groups.length;
        if (totalN <= k)
          bad(`total n=${totalN} must exceed the number of groups k=${k} (within-group df would be 0); nothing was done`);
        const means = groups.map((g) => g.reduce((s, v) => s + v, 0) / g.length);
        const grand = groups.reduce((s, g) => s + g.reduce((t, v) => t + v, 0), 0) / totalN;
        let ssb = 0, ssw = 0;
        groups.forEach((g, i) => {
          ssb += g.length * (means[i]! - grand) * (means[i]! - grand);
          g.forEach((v) => { ssw += (v - means[i]!) * (v - means[i]!); });
        });
        if (ssw <= 0)
          bad(ssb > 0
            ? "within-group variance is 0 while group means differ — F is infinite, not a finite p-value; nothing was done"
            : "all values are identical — F is undefined (0/0); nothing was done");
        const df1 = k - 1, df2 = totalN - k;
        const f = (ssb / df1) / (ssw / df2);
        const p = betainc136(df2 / (df2 + df1 * f), df2 / 2, df1 / 2);
        const eta2 = ssb / (ssb + ssw);
        Object.assign(details, { groupCount: k, totalN, groupMeans: means,
          groupSizes: groups.map((g) => g.length), grandMean: grand,
          ssBetween: ssb, ssWithin: ssw, df1, df2, fStatistic: f,
          etaSquared: eta2, alpha });
        pDetails(details, "pValue", p);
        lines.push(`${k} 组（n=${groups.map((g) => g.length).join("/") }），各组均值 [${means.map((m) => fmt136(m)).join(", ")}]，总均值 ${fmt136(grand)}`);
        lines.push(`组间平方和 SSB=${fmt136(ssb)}（df=${df1}），组内平方和 SSW=${fmt136(ssw)}（df=${df2}），F = ${fmt136(f)}，p 值 = ${fmtP(p)}，η² = ${fmt136(eta2)}（组别解释的方差比例）${aNote}`);
        lines.push(verdict(p, alpha));
        lines.push("（原假设：各组总体均值全相等；拒绝只说明至少一组不同，不指出哪两组——两两比较需另做并校正多重比较）");
        break;
      }
      case "sample_size_proportion":
      case "sample_size_mean": {
        const { conf, note } = confidenceOf();
        const margin = reqNum("margin", "误差界");
        if (margin <= 0) bad(`margin （误差界） must be > 0, got ${fmt136(margin)}; nothing was done`);
        const z = normQuantile136((1 + conf) / 2);
        let n0: number, how: string;
        if (op === "sample_size_proportion") {
          if (margin >= 1)
            bad(`margin for a proportion must be < 1 (e.g. 0.05 for ±5 个百分点）, got ${fmt136(margin)}; nothing was done`);
          const pv = field("proportion");
          const p = pv !== undefined ? probOf(pv, "proportion", true) : 0.5;
          n0 = (z * z * p * (1 - p)) / (margin * margin);
          how = `预期比例 p=${fmt136(p)}${pv === undefined ? "（未给，按最保守的 0.5，所需样本量最大）" : ""}，误差界 ±${fmt136(margin)}（即 ±${fmt136(margin * 100)} 个百分点）`;
          details.proportion = p;
        } else {
          const sd = reqNum("sd", "标准差");
          if (sd <= 0) bad(`sd （标准差） must be > 0, got ${fmt136(sd)}; nothing was done`);
          n0 = Math.pow((z * sd) / margin, 2);
          how = `标准差 σ≈${fmt136(sd)}（用预期/试点估计），误差界 ±${fmt136(margin)}`;
          details.sd = sd;
        }
        let nReq = Math.ceil(n0);
        let fpcNote = "";
        const popv = field("population");
        if (popv !== undefined) {
          const pop = intOf(popv, "population", 1, 1000000000000);
          const adj = n0 / (1 + (n0 - 1) / pop);
          nReq = Math.min(pop, Math.ceil(adj));
          details.population = pop;
          details.sampleSizeBeforeFpc = Math.ceil(n0);
          fpcNote = `；总体大小 N=${pop}，有限总体校正后 ${nReq}${nReq >= pop ? "（等于总体，即全查）" : ""}`;
        }
        Object.assign(details, { confidence: conf, margin, criticalValue: z,
          sampleSizeRaw: n0, sampleSize: nReq });
        lines.push(`${how}，置信水平 ${fmt136(conf * 100)}%（z=${fmt136(z)}）${note}`);
        lines.push(`所需样本量 n = ${nReq}（公式值 ${fmt136(n0)} 向上取整${fpcNote}）`);
        lines.push("（口径：正态近似；实际回收率/无应答需另行放大，比例法在 p 接近 0/1 时近似较差）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（概率/置信水平写 0-1 或 \"95%\"，裸数 >1 歧义明拒；默认值均已明说；"
      + "描述统计用 math_calc，二项/正态/贝叶斯用 probability_calc，矩阵用 matrix_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "stats_calc",
    description: "Deterministic inferential statistics — never recall critical values or approximate tails in your head （统计推断 t分布 卡方分布 F分布 置信区间 t检验 卡方检验 相关系数 线性回归 方差分析 样本量）. Probabilities/confidence are 0-1 or a percent string \"95%\"; a bare number above 1 refuses as ambiguous. Defaults are stated: confidence 95%, alternative two-sided, two-sample Welch unless equalVariance=true, summary sd is sample sd unless sigma (known population sd, z interval). op=t_distribution/chi_square_distribution df + x and/or quantileProb; op=f_distribution df1+df2 + x/quantileProb -> cdf, tail, density, critical value. op=ci_mean values, or mean+sd/sigma+n; op=ci_proportion successes/proportion+n (Wilson). op=one_sample_t values or mean+sd+n (+mu0, default 0 stated); op=two_sample_t valuesA+valuesB or summaries; op=paired_t valuesA+valuesB or differences (+alternative two-sided/greater/less, alpha). op=chi_square_test observed contingency [[10,20],[20,10]] (expected from totals) or flat observed + expected/expectedProbs (must sum to total/1, never normalised; expected<5 warned, no continuity correction). op=correlation x+y lists (method pearson/spearman, Fisher CI for Pearson); op=linear_regression x+y (+predictX -> mean CI and wider prediction interval, extrapolation warned). op=anova_oneway groups [[..],[..]] -> F, p, eta-squared. op=sample_size_proportion margin (+proportion, default 0.5 worst case stated, +population FPC); op=sample_size_mean sd+margin. Missing op inferred only when unambiguous (valuesA+valuesB and x+y refuse). Descriptive stats is math_calc, binomial/normal/Bayes is probability_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC136).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "t_distribution t分布， chi_square_distribution 卡方分布， f_distribution F分布， ci_mean 均值置信区间， ci_proportion 比例置信区间， one_sample_t 单样本t检验， two_sample_t 两样本t检验， paired_t 配对t检验， chi_square_test 卡方检验， correlation 相关系数， linear_regression 线性回归， anova_oneway 单因素方差分析， sample_size_proportion 比例样本量， sample_size_mean 均值样本量 (inferred from fields only when unambiguous)",
            df: "degrees of freedom （自由度）",
            df1: "numerator degrees of freedom （分子自由度）",
            df2: "denominator degrees of freedom （分母自由度）",
            x: "distribution value, or x list for correlation/regression （取值/自变量）",
            y: "y list for correlation/regression （因变量）",
            quantileProb: "cumulative probability for a critical value, 0-1 or \"97.5%\" （累积概率）",
            confidence: "confidence level 0-1 or \"95%\", default 0.95 stated （置信水平）",
            alpha: "significance level 0-1 or \"5%\", default 0.05 stated （显著性水平）",
            alternative: "two-sided 双侧 (default stated) / greater 大于 / less 小于",
            values: "raw data list [1,2,3] （样本数据）",
            valuesA: "group A data list （甲组数据）",
            valuesB: "group B data list （乙组数据）",
            differences: "paired differences list （配对差值）",
            mean: "sample mean （样本均值）",
            meanA: "group A mean （甲组均值）",
            meanB: "group B mean （乙组均值）",
            sd: "sample standard deviation, n-1 denominator （样本标准差）",
            sdA: "group A sample sd （甲组标准差）",
            sdB: "group B sample sd （乙组标准差）",
            sigma: "known population standard deviation （已知总体标准差）",
            n: "sample size （样本量）",
            nA: "group A sample size （甲组样本量）",
            nB: "group B sample size （乙组样本量）",
            successes: "success count （成功次数）",
            proportion: "sample/expected proportion 0-1 or \"40%\" （比例）",
            mu0: "hypothesised mean, default 0 stated （假设均值）",
            observed: "observed counts: contingency [[10,20],[20,10]] or flat [10,20,30] （观测频数/列联表）",
            expected: "expected counts, flat list summing to observed total （期望频数）",
            expectedProbs: "expected proportions summing to 1 （期望比例）",
            groups: "groups as nested lists [[1,2],[3,4]] （分组数据）",
            method: "pearson 皮尔逊 (default stated) / spearman 斯皮尔曼",
            equalVariance: "true = pooled equal-variance t; default false = Welch, stated （等方差）",
            margin: "margin of error （误差界）",
            population: "finite population size for sample-size correction （总体大小）",
            predictX: "x at which to predict y in regression （预测x）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, statsCalc);
}
