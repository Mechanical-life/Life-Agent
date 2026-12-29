// loop135 capability batch: matrix_calc — deterministic matrix /
// vector / linear-system arithmetic （矩阵 向量 线性方程组 行列式
// 逆矩阵 转置 秩 点积 叉积） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no
// file). Gap evidence: the 165-tool catalog's math_calc covers
// scalar arithmetic/stats and probability_calc distributions, but
// nothing knows a matrix product, determinant, inverse, rank or
// solving Ax=b: "解方程组 2x+y=5, x-y=1" / "这个矩阵的行列式/
// 逆矩阵是多少" fall back to the model doing Gaussian elimination
// in its head, where sign and pivot slips are routine.
// Rules (stated in results): every entry is parsed as an exact
// rational (decimal or "a/b" fraction, BigInt) and all arithmetic
// is exact — singularity / rank / no-solution / infinitely-many
// are decided exactly, never by an epsilon; results print as
// exact fractions (a decimal approximation is added only when it
// is finite and differs). A matrix is nested rows [[1,2],[3,4]]
// or "1 2; 3 4"; a flat array is refused for a matrix (row shape
// unknown, not guessed). Missing op is only inferred from an
// unambiguous field set and stated (matrixA+matrixB could be add,
// subtract or multiply and refuses). Unknown/credential-shaped/
// unrelated fields refuse by name (credential check via the D85
// toolSpecGuard core, which reads the credential-field leaf),
// credential values never echoed, parameter errors never echo
// the raw string.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt135(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

/* ---------- exact rationals (self-contained, tested vs known values) ---------- */
export interface Rat135 { n: bigint; d: bigint }
const gcd135 = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a; b = b < 0n ? -b : b;
  while (b) { const t = a % b; a = b; b = t; }
  return a;
};
export function rat135(n: bigint, d: bigint = 1n): Rat135 {
  if (d === 0n) throw new Error("rat135 zero denominator");
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd135(n, d) || 1n;
  return { n: n / g, d: d / g };
}
const R0: Rat135 = { n: 0n, d: 1n };
const rAdd = (a: Rat135, b: Rat135): Rat135 => rat135(a.n * b.d + b.n * a.d, a.d * b.d);
const rSub = (a: Rat135, b: Rat135): Rat135 => rat135(a.n * b.d - b.n * a.d, a.d * b.d);
const rMul = (a: Rat135, b: Rat135): Rat135 => rat135(a.n * b.n, a.d * b.d);
const rDiv = (a: Rat135, b: Rat135): Rat135 => rat135(a.n * b.d, a.d * b.n);
const rNeg = (a: Rat135): Rat135 => ({ n: -a.n, d: a.d });
const rIs0 = (a: Rat135): boolean => a.n === 0n;
export function ratStr135(a: Rat135): string {
  return a.d === 1n ? a.n.toString() : `${a.n}/${a.d}`;
}
const ratApprox = (a: Rat135): number => Number(a.n) / Number(a.d);
const ratShown = (a: Rat135): string => {
  const s = ratStr135(a);
  if (a.d === 1n) return s;
  const ap = ratApprox(a);
  return Number.isFinite(ap) ? `${s} (≈${fmt135(ap)})` : s;
};

type Mat = Rat135[][];
const matText = (m: Mat): string =>
  m.map((row) => `[${row.map(ratStr135).join(", ")}]`).join("\n");
const matExact = (m: Mat): string[][] => m.map((row) => row.map(ratStr135));
const matApprox = (m: Mat): (number | null)[][] =>
  m.map((row) => row.map((v) => { const x = ratApprox(v); return Number.isFinite(x) ? x : null; }));

/** Reduced row echelon form (exact) + pivot columns. */
export function rref135(input: Mat): { m: Mat; pivots: number[] } {
  const m = input.map((row) => row.slice());
  const rows = m.length, cols = m[0]!.length;
  const pivots: number[] = [];
  let r = 0;
  for (let c = 0; c < cols && r < rows; c++) {
    let piv = -1;
    for (let i = r; i < rows; i++) if (!rIs0(m[i]![c]!)) { piv = i; break; }
    if (piv < 0) continue;
    [m[r], m[piv]] = [m[piv]!, m[r]!];
    const pv = m[r]![c]!;
    m[r] = m[r]!.map((v) => rDiv(v, pv));
    for (let i = 0; i < rows; i++) {
      if (i === r || rIs0(m[i]![c]!)) continue;
      const f = m[i]![c]!;
      m[i] = m[i]!.map((v, j) => rSub(v, rMul(f, m[r]![j]!)));
    }
    pivots.push(c);
    r++;
  }
  return { m, pivots };
}
/** Exact determinant via fraction-exact Gaussian elimination. */
export function det135(input: Mat): Rat135 {
  const n = input.length;
  const m = input.map((row) => row.slice());
  let det = rat135(1n);
  for (let c = 0; c < n; c++) {
    let piv = -1;
    for (let i = c; i < n; i++) if (!rIs0(m[i]![c]!)) { piv = i; break; }
    if (piv < 0) return R0;
    if (piv !== c) { [m[c], m[piv]] = [m[piv]!, m[c]!]; det = rNeg(det); }
    det = rMul(det, m[c]![c]!);
    for (let i = c + 1; i < n; i++) {
      if (rIs0(m[i]![c]!)) continue;
      const f = rDiv(m[i]![c]!, m[c]![c]!);
      for (let j = c; j < n; j++) m[i]![j] = rSub(m[i]![j]!, rMul(f, m[c]![j]!));
    }
  }
  return det;
}

interface OpDef135 { zh: string; fields: string[] }
const OPS135: Record<string, OpDef135> = {
  multiply: { zh: "矩阵乘法", fields: ["matrix", "matrixA", "matrixB"] },
  add: { zh: "矩阵加法", fields: ["matrix", "matrixA", "matrixB"] },
  subtract: { zh: "矩阵减法", fields: ["matrix", "matrixA", "matrixB"] },
  scalar_multiply: { zh: "数乘矩阵", fields: ["matrix", "matrixA", "scalar"] },
  transpose: { zh: "转置矩阵", fields: ["matrix", "matrixA"] },
  determinant: { zh: "行列式", fields: ["matrix", "matrixA"] },
  inverse: { zh: "逆矩阵", fields: ["matrix", "matrixA"] },
  rank: { zh: "矩阵的秩", fields: ["matrix", "matrixA"] },
  rref: { zh: "行最简形", fields: ["matrix", "matrixA"] },
  solve: { zh: "解线性方程组", fields: ["matrix", "matrixA", "vector"] },
  dot_product: { zh: "向量点积", fields: ["vectorA", "vectorB"] },
  cross_product: { zh: "向量叉积", fields: ["vectorA", "vectorB"] },
  vector_norm: { zh: "向量模长", fields: ["vector", "vectorA"] },
  angle: { zh: "向量夹角", fields: ["vectorA", "vectorB"] },
  projection: { zh: "向量投影", fields: ["vectorA", "vectorB"] },
};
const OP_ALIAS135: Record<string, string> = {
  multiply: "multiply", product: "multiply", "矩阵乘法": "multiply", "相乘": "multiply",
  add: "add", "矩阵加法": "add", "相加": "add",
  subtract: "subtract", "矩阵减法": "subtract", "相减": "subtract",
  scalar_multiply: "scalar_multiply", "数乘": "scalar_multiply", "数乘矩阵": "scalar_multiply",
  transpose: "transpose", "转置": "transpose", "转置矩阵": "transpose",
  determinant: "determinant", det: "determinant", "行列式": "determinant",
  inverse: "inverse", invert: "inverse", "逆矩阵": "inverse", "求逆": "inverse",
  rank: "rank", "秩": "rank", "矩阵的秩": "rank",
  rref: "rref", "行最简形": "rref", "行简化": "rref",
  solve: "solve", "解方程组": "solve", "解线性方程组": "solve", "方程组": "solve",
  dot_product: "dot_product", dot: "dot_product", "点积": "dot_product", "内积": "dot_product",
  cross_product: "cross_product", cross: "cross_product", "叉积": "cross_product", "外积": "cross_product",
  vector_norm: "vector_norm", norm: "vector_norm", "模长": "vector_norm", "向量模长": "vector_norm",
  angle: "angle", "夹角": "angle", "向量夹角": "angle",
  projection: "projection", "投影": "projection", "向量投影": "projection",
};

const SPEC135: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  matrix: ["matrix", "矩阵"],
  matrixA: ["matrixA", "aMatrix", "矩阵A", "矩阵甲"],
  matrixB: ["matrixB", "bMatrix", "矩阵B", "矩阵乙"],
  vector: ["vector", "b", "rhs", "常数项", "常数向量", "右端向量"],
  vectorA: ["vectorA", "向量A", "向量甲"],
  vectorB: ["vectorB", "向量B", "向量乙"],
  scalar: ["scalar", "标量", "倍数", "系数"],
};

export function registerCapability135Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const matrixCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC135, "matrix_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC135, name, "matrix_calc", "json");
    const present = Object.keys(SPEC135).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS135[key] ?? OP_ALIAS135[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS135).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (scalar arithmetic is math_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.every((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("vector") && (has("matrix") || has("matrixA")) && subset(["matrix", "matrixA", "vector"])) op = "solve";
      else if (has("scalar") && (has("matrix") || has("matrixA")) && subset(["matrix", "matrixA", "scalar"])) op = "scalar_multiply";
      if (!op)
        bad(`matrix_calc needs op （类型，如 矩阵乘法/行列式/逆矩阵/解方程组/点积/叉积） — the given fields (${dims.join(", ") || "none"}) do not name one calculation unambiguously (matrixA+matrixB could be 矩阵加法 add, 矩阵减法 subtract or 矩阵乘法 multiply; a lone matrix could be 行列式/逆矩阵/转置/秩）; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS135[op!]!.zh}）`;
    }
    const def = OPS135[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string; exact rationals */
    const entry = (v: unknown, where: string): Rat135 => {
      let s: string;
      if (typeof v === "number") {
        if (!Number.isFinite(v)) bad(`${where} must be a finite number, got ${showVal(v)}; nothing was done`);
        s = String(v);
      } else if (typeof v === "string") {
        s = v.trim();
      } else {
        return bad(`${where} must be a number or a numeric string like "1.5" or "3/4", got ${showVal(v)}; nothing was done`);
      }
      let out: Rat135 | undefined;
      const frac = /^([+-]?\d+)\s*\/\s*([+-]?\d+)$/.exec(s);
      const dec = /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d+))?$/.exec(s);
      if (frac) {
        const den = BigInt(frac[2]!);
        if (den === 0n) bad(`${where} fraction denominator is 0; nothing was done`);
        if (frac[1]!.replace(/[+-]/g, "").length > 15 || frac[2]!.replace(/[+-]/g, "").length > 15)
          bad(`${where} fraction has too many digits (at most 15 each side); nothing was done`);
        out = rat135(BigInt(frac[1]!), den);
      } else if (dec) {
        const exp = dec[3] ? Number(dec[3]) : 0;
        if (Math.abs(exp) > 12) bad(`${where} exponent magnitude must be <= 12; nothing was done`);
        const digits = dec[2]!.replace(".", "").replace(/^0+/, "");
        if (digits.length > 15) bad(`${where} has too many significant digits (at most 15); nothing was done`);
        const [ip, fp = ""] = dec[2]!.split(".");
        let num = BigInt((ip || "0") + fp);
        let den = 10n ** BigInt(fp.length);
        if (exp >= 0) num *= 10n ** BigInt(exp); else den *= 10n ** BigInt(-exp);
        out = rat135(dec[1] === "-" ? -num : num, den);
      }
      if (!out) return bad(`${where} is not a plain number or fraction like "1.5" / "3/4", got ${showVal(v)}; nothing was done`);
      const ap = Math.abs(ratApprox(out));
      if (ap > 1e6) bad(`${where} magnitude must be <= 1000000, got ${ratShown(out)}; nothing was done`);
      if (ap > 0 && ap < 1e-12) bad(`${where} magnitude is below 1e-12 (too small to state exactly here, not silently 0); nothing was done`);
      return out;
    };
    const parseMatrix = (name: string): Mat => {
      const v = field(name);
      if (v === undefined) bad(`op=${op} (${def.zh}) needs ${name} （矩阵，如 [[1,2],[3,4]] 或 "1 2; 3 4"); nothing was done`);
      let rowsRaw: unknown[][];
      if (typeof v === "string") {
        const rows = v.split(/[;\n；]+/).map((r) => r.trim()).filter(Boolean);
        if (!rows.length) bad(`${name} string is empty — write rows like "1 2; 3 4"; nothing was done`);
        rowsRaw = rows.map((r) => r.split(/[,\s，、]+/).filter(Boolean));
      } else if (Array.isArray(v)) {
        if (!v.length) bad(`${name} is an empty array — a matrix needs at least one row; nothing was done`);
        if (!v.every((r) => Array.isArray(r)))
          bad(`${name} must be nested rows like [[1,2],[3,4]] — a flat array's row shape is ambiguous and is not guessed (a lone vector goes in vector/vectorA); nothing was done`);
        rowsRaw = v as unknown[][];
      } else {
        return bad(`${name} must be nested rows [[1,2],[3,4]] or a string "1 2; 3 4", got ${showVal(v)}; nothing was done`);
      }
      if (rowsRaw.length > 12) bad(`${name} has ${rowsRaw.length} rows, at most 12; nothing was done`);
      const cols = rowsRaw[0]!.length;
      if (cols < 1 || cols > 12) bad(`${name} rows must have 1-12 entries, first row has ${cols}; nothing was done`);
      return rowsRaw.map((row, i) => {
        if (row.length !== cols)
          bad(`${name} is ragged: row 1 has ${cols} entries but row ${i + 1} has ${row.length}; nothing was done`);
        return row.map((cell, j) => entry(cell, `${name}[${i + 1}][${j + 1}]`));
      });
    };
    const parseVector = (name: string): Rat135[] => {
      const v = field(name);
      if (v === undefined) bad(`op=${op} (${def.zh}) needs ${name} （向量，如 [1,2,3] 或 "1,2,3"); nothing was done`);
      let flat: unknown[];
      if (typeof v === "string") {
        flat = v.split(/[,\s，、;；\n]+/).filter(Boolean);
        if (!flat.length) bad(`${name} string is empty — write it like "1,2,3"; nothing was done`);
      } else if (Array.isArray(v)) {
        if (!v.length) bad(`${name} is an empty array — a vector needs at least one entry; nothing was done`);
        if (v.every((r) => Array.isArray(r))) {
          const rows = v as unknown[][];
          if (rows.length === 1) flat = rows[0]!;
          else if (rows.every((r) => r.length === 1)) flat = rows.map((r) => r[0]);
          else return bad(`${name} nested shape is neither one row nor one column — send a flat vector like [1,2,3]; nothing was done`);
        } else if (v.some((r) => Array.isArray(r))) {
          return bad(`${name} mixes rows and scalars — send a flat vector like [1,2,3]; nothing was done`);
        } else flat = v;
      } else {
        return bad(`${name} must be an array like [1,2,3] or a string "1,2,3", got ${showVal(v)}; nothing was done`);
      }
      if (flat.length > 12) bad(`${name} has ${flat.length} entries, at most 12; nothing was done`);
      return flat.map((cell, i) => entry(cell, `${name}[${i + 1}]`));
    };
    const matrixOf = (): Mat => {
      const hasM = field("matrix") !== undefined, hasA = field("matrixA") !== undefined;
      if (hasM && hasA) {
        const m1 = parseMatrix("matrix"), m2 = parseMatrix("matrixA");
        if (JSON.stringify(matExact(m1)) !== JSON.stringify(matExact(m2)))
          bad("matrix and matrixA disagree — send one matrix; nothing was done");
        return m1;
      }
      return parseMatrix(hasA ? "matrixA" : "matrix");
    };
    const shape = (m: Mat): string => `${m.length}×${m[0]!.length}`;
    const square = (m: Mat): void => {
      if (m.length !== m[0]!.length)
        bad(`op=${op} (${def.zh}) needs a square matrix, got ${shape(m)}; nothing was done`);
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const putMat = (key: string, label: string, m: Mat) => {
      details[key] = matExact(m);
      details[key + "Approx"] = matApprox(m);
      lines.push(`${label}（${shape(m)}，精确值）：\n${matText(m)}`);
    };
    const putVec = (key: string, label: string, v: Rat135[]) => {
      details[key] = v.map(ratStr135);
      details[key + "Approx"] = v.map((x) => { const n = ratApprox(x); return Number.isFinite(n) ? n : null; });
      lines.push(`${label}：[${v.map(ratStr135).join(", ")}]`);
    };

    switch (op) {
      case "add":
      case "subtract":
      case "multiply": {
        const A = matrixOf();
        const B = parseMatrix("matrixB");
        details.shapeA = shape(A); details.shapeB = shape(B);
        if (op === "multiply") {
          if (A[0]!.length !== B.length)
            bad(`cannot multiply ${shape(A)} by ${shape(B)}: A's columns (${A[0]!.length}) must equal B's rows (${B.length}); nothing was done`);
          const C = A.map((row) => B[0]!.map((_, j) =>
            row.reduce((s, v, k) => rAdd(s, rMul(v, B[k]![j]!)), R0)));
          lines.push(`A（${shape(A)}）× B（${shape(B)}），顺序不可交换`);
          putMat("result", "A×B", C);
        } else {
          if (A.length !== B.length || A[0]!.length !== B[0]!.length)
            bad(`cannot ${op} ${shape(A)} and ${shape(B)}: shapes must match exactly; nothing was done`);
          const C = A.map((row, i) => row.map((v, j) =>
            op === "add" ? rAdd(v, B[i]![j]!) : rSub(v, B[i]![j]!)));
          putMat("result", op === "add" ? "A+B" : "A−B", C);
        }
        break;
      }
      case "scalar_multiply": {
        const A = matrixOf();
        const sv = field("scalar");
        if (sv === undefined) bad(`op=scalar_multiply （数乘矩阵） needs scalar （标量）; nothing was done`);
        const s = entry(sv, "scalar");
        details.scalar = ratStr135(s); details.shapeA = shape(A);
        putMat("result", `${ratStr135(s)} × A`, A.map((row) => row.map((v) => rMul(s, v))));
        break;
      }
      case "transpose": {
        const A = matrixOf();
        details.shapeA = shape(A);
        putMat("result", "A 的转置 Aᵀ", A[0]!.map((_, j) => A.map((row) => row[j]!)));
        break;
      }
      case "determinant": {
        const A = matrixOf();
        square(A);
        const d = det135(A);
        const { pivots } = rref135(A);
        let trace = R0;
        for (let i = 0; i < A.length; i++) trace = rAdd(trace, A[i]![i]!);
        details.determinant = ratStr135(d);
        details.determinantApprox = Number.isFinite(ratApprox(d)) ? ratApprox(d) : null;
        details.rank = pivots.length;
        details.trace = ratStr135(trace);
        lines.push(`${shape(A)} 矩阵行列式 det(A) = ${ratShown(d)}`);
        lines.push(`秩 rank(A) = ${pivots.length}，迹 trace(A)（对角和）= ${ratShown(trace)}`);
        if (rIs0(d)) lines.push("（行列式为 0：矩阵奇异、不可逆，方程组 Ax=b 不会有唯一解）");
        break;
      }
      case "inverse": {
        const A = matrixOf();
        square(A);
        const n = A.length;
        const d = det135(A);
        if (rIs0(d))
          bad(`matrix is singular (determinant exactly 0, rank ${rref135(A).pivots.length} < ${n}) — no inverse exists; nothing was done`);
        const aug = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => rat135(i === j ? 1n : 0n))]);
        const { m } = rref135(aug);
        details.determinant = ratStr135(d);
        lines.push(`det(A) = ${ratShown(d)}（非零，可逆）`);
        putMat("result", "逆矩阵 A⁻¹", m.map((row) => row.slice(n)));
        break;
      }
      case "rank":
      case "rref": {
        const A = matrixOf();
        const { m, pivots } = rref135(A);
        details.shapeA = shape(A);
        details.rank = pivots.length;
        details.pivotColumns = pivots.map((c) => c + 1);
        lines.push(`${shape(A)} 矩阵的秩 rank(A) = ${pivots.length}（主元列 ${pivots.map((c) => c + 1).join(", ") || "无"}，列从 1 数）`);
        putMat("rref", "行最简形 RREF(A)", m);
        break;
      }
      case "solve": {
        const A = matrixOf();
        const b = parseVector("vector");
        if (b.length !== A.length)
          bad(`vector （常数项） has ${b.length} entries but matrix has ${A.length} rows — one constant per equation; nothing was done`);
        const n = A[0]!.length;
        const aug = A.map((row, i) => [...row, b[i]!]);
        const { m, pivots } = rref135(aug);
        details.shapeA = shape(A);
        details.rank = pivots.filter((c) => c < n).length;
        const inconsistent = m.some((row) => row.slice(0, n).every(rIs0) && !rIs0(row[n]!));
        if (inconsistent) {
          details.solutionType = "none";
          lines.push(`${A.length} 个方程、${n} 个未知数 x1..x${n}：无解（化简出现 0 = 非零常数，方程互相矛盾）`);
          putMat("rref", "增广矩阵行最简形 [A|b]", m);
          break;
        }
        const pivotCols = pivots.filter((c) => c < n);
        const freeCols = Array.from({ length: n }, (_, j) => j).filter((j) => !pivotCols.includes(j));
        const particular: Rat135[] = Array.from({ length: n }, () => R0);
        pivotCols.forEach((c, i) => { particular[c] = m[i]![n]!; });
        if (!freeCols.length) {
          details.solutionType = "unique";
          lines.push(`${A.length} 个方程、${n} 个未知数：唯一解`);
          putVec("solution", "解 [x1..x" + n + "]", particular);
          lines.push(particular.map((v, i) => `x${i + 1} = ${ratShown(v)}`).join("，"));
        } else {
          details.solutionType = "infinite";
          details.freeVariables = freeCols.map((c) => "x" + (c + 1));
          lines.push(`${A.length} 个方程、${n} 个未知数：无穷多解（自由变量 ${freeCols.map((c) => "x" + (c + 1)).join(", ")} 可任意取）`);
          putVec("particular", "一个特解（自由变量全取 0）", particular);
          const basis = freeCols.map((fc) => {
            const v: Rat135[] = Array.from({ length: n }, () => R0);
            v[fc] = rat135(1n);
            pivotCols.forEach((c, i) => { v[c] = rNeg(m[i]![fc]!); });
            return v;
          });
          details.basis = basis.map((v) => v.map(ratStr135));
          basis.forEach((v, i) =>
            lines.push(`齐次方向 ${i + 1}（x${freeCols[i]! + 1} 取 1、其余自由变量取 0 时的增量）：[${v.map(ratStr135).join(", ")}]`));
          lines.push("通解 = 特解 + 各齐次方向的任意倍数之和");
        }
        break;
      }
      case "dot_product":
      case "cross_product":
      case "angle":
      case "projection": {
        const va = parseVector("vectorA");
        const vb = parseVector("vectorB");
        if (va.length !== vb.length)
          bad(`vectorA has ${va.length} entries but vectorB has ${vb.length} — lengths must match; nothing was done`);
        const dot = va.reduce((s, v, i) => rAdd(s, rMul(v, vb[i]!)), R0);
        if (op === "dot_product") {
          details.dot = ratStr135(dot);
          details.dotApprox = Number.isFinite(ratApprox(dot)) ? ratApprox(dot) : null;
          lines.push(`${va.length} 维向量点积 A·B = ${ratShown(dot)}`);
          if (rIs0(dot)) lines.push("（点积为 0：两向量垂直，或其一为零向量）");
        } else if (op === "cross_product") {
          if (va.length !== 3)
            bad(`cross_product （叉积） is defined for 3-dimensional vectors only, got ${va.length} dimensions; nothing was done`);
          const c = [
            rSub(rMul(va[1]!, vb[2]!), rMul(va[2]!, vb[1]!)),
            rSub(rMul(va[2]!, vb[0]!), rMul(va[0]!, vb[2]!)),
            rSub(rMul(va[0]!, vb[1]!), rMul(va[1]!, vb[0]!)),
          ];
          putVec("result", "叉积 A×B（右手系，垂直于 A 与 B）", c);
        } else if (op === "angle") {
          const na2 = va.reduce((s, v) => rAdd(s, rMul(v, v)), R0);
          const nb2 = vb.reduce((s, v) => rAdd(s, rMul(v, v)), R0);
          if (rIs0(na2) || rIs0(nb2))
            bad("angle with a zero vector is undefined; nothing was done");
          const cos = ratApprox(dot) / Math.sqrt(ratApprox(na2) * ratApprox(nb2));
          const deg = Math.acos(Math.min(1, Math.max(-1, cos))) * 180 / Math.PI;
          details.cosine = cos; details.angleDegrees = deg;
          details.angleRadians = deg * Math.PI / 180;
          lines.push(`夹角 cosθ = ${fmt135(cos)}，θ ≈ ${fmt135(deg)}°（≈ ${fmt135(deg * Math.PI / 180)} rad，0–180° 取值）`);
        } else {
          const nb2 = vb.reduce((s, v) => rAdd(s, rMul(v, v)), R0);
          if (rIs0(nb2))
            bad("projection onto a zero vector is undefined; nothing was done");
          const coeff = rDiv(dot, nb2);
          details.coefficient = ratStr135(coeff);
          lines.push(`A 在 B 上的投影 = (${ratShown(coeff)}) × B`);
          putVec("result", "投影向量", vb.map((v) => rMul(coeff, v)));
        }
        break;
      }
      case "vector_norm": {
        const hasV = field("vector") !== undefined, hasA = field("vectorA") !== undefined;
        let v: Rat135[];
        if (hasV && hasA) {
          const v1 = parseVector("vector"), v2 = parseVector("vectorA");
          if (JSON.stringify(v1.map(ratStr135)) !== JSON.stringify(v2.map(ratStr135)))
            bad("vector and vectorA disagree — send one vector; nothing was done");
          v = v1;
        } else v = parseVector(hasA ? "vectorA" : "vector");
        const sq = v.reduce((s, x) => rAdd(s, rMul(x, x)), R0);
        details.normSquared = ratStr135(sq);
        const isSquare = (x: bigint): bigint | null => {
          if (x < 0n) return null;
          if (x < 2n) return x;
          let r = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
          for (;;) { const y = (r + x / r) / 2n; if (y >= r) break; r = y; }
          return r * r === x ? r : null;
        };
        const rn = isSquare(sq.n), rd = isSquare(sq.d);
        if (rn !== null && rd !== null) {
          const norm = rat135(rn, rd);
          details.norm = ratStr135(norm);
          lines.push(`${v.length} 维向量模长 |v| = ${ratShown(norm)}（精确值，|v|² = ${ratStr135(sq)}）`);
          if (!rIs0(norm)) putVec("unit", "单位向量 v/|v|", v.map((x) => rDiv(x, norm)));
          else lines.push("（零向量没有单位向量）");
        } else {
          const norm = Math.sqrt(ratApprox(sq));
          details.normApprox = norm;
          lines.push(`${v.length} 维向量模长 |v| = √(${ratStr135(sq)}) ≈ ${fmt135(norm)}`);
          putVec("unitApproxBase", "v（单位向量 = v/|v|，各分量除以模长）", v);
          const unitApprox = v.map((x) => ratApprox(x) / norm);
          details.unitApprox = unitApprox;
          lines.push(`单位向量 ≈ [${unitApprox.map((x) => fmt135(x)).join(", ")}]`);
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（条目按精确分数计算：小数或 \"3/4\" 都可，结果是精确值不是四舍五入；"
      + "纯算式/统计用 math_calc，概率分布用 probability_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "matrix_calc",
    description: "Deterministic matrix, vector and linear-system arithmetic with exact fractions — never do Gaussian elimination in your head （矩阵 向量 线性方程组 行列式 逆矩阵 转置 秩 行最简形 点积 叉积 模长 夹角 投影）. A matrix is nested rows [[1,2],[3,4]] or \"1 2; 3 4\" (flat arrays refuse: row shape unknown); entries are numbers, decimals or fraction strings \"3/4\", all computed exactly (BigInt rationals), so singular/rank/no-solution are exact, never epsilon guesses. op=multiply 矩阵乘法 matrixA+matrixB; op=add/subtract 矩阵加减法 (shapes must match); op=scalar_multiply 数乘 matrix+scalar; op=transpose 转置 matrix; op=determinant 行列式 matrix (square; also rank+trace); op=inverse 逆矩阵 matrix (singular refuses); op=rank 秩 / op=rref 行最简形 matrix; op=solve 解线性方程组 matrix+vector 常数项 -> unique solution, or no solution, or infinitely many with a particular solution + homogeneous basis (free variables named); op=dot_product 点积 vectorA+vectorB; op=cross_product 叉积 (3D only); op=vector_norm 模长 vector (+unit vector); op=angle 夹角 vectorA+vectorB (degrees); op=projection 投影 A onto B. Missing op inferred only when unambiguous (matrix+vector=solve, matrix+scalar=scalar_multiply; matrixA+matrixB alone refuses). Scalar arithmetic/stats is math_calc, probability is probability_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC135).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "multiply 矩阵乘法， add 矩阵加法， subtract 矩阵减法， scalar_multiply 数乘， transpose 转置， determinant 行列式， inverse 逆矩阵， rank 秩， rref 行最简形， solve 解方程组， dot_product 点积， cross_product 叉积， vector_norm 模长， angle 夹角， projection 投影 (inferred from fields only when unambiguous)",
            matrix: "matrix as nested rows [[1,2],[3,4]] or \"1 2; 3 4\" （矩阵）",
            matrixA: "first matrix, same shapes as matrix （矩阵A）",
            matrixB: "second matrix, same shapes as matrix （矩阵B）",
            vector: "constant vector for solve / vector for norm, [1,2,3] or \"1,2,3\" （常数项）",
            vectorA: "first vector [1,2,3] （向量A）",
            vectorB: "second vector [1,2,3] （向量B）",
            scalar: "scalar multiplier, number or \"3/4\" （标量）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, matrixCalc);
}
