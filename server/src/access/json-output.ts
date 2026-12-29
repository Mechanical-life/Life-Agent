// T-230 U2：JSON 子流程两级降级的第一级——容错解析（纯函数）。
// plan/interview/intent/stall/extract/vision-evidence 六处子流程都让
// 模型出 JSON；弱模型常见毛病是语法层小伤（尾随逗号、单引号、未加
// 引号的键、截断、JSON 后跟散文把末个 } 取过头），为这种伤整轮
// 回喂重试（第一级）或静默降级（第二级）都太贵。本模块先做确定性
// 语法修复，修得好就直接用，修不好照旧回 issues 走既有重试/降级，
// 各子流程的降级语义一字不动。
// 纪律：修复只动语法层，绝不补造字段/值；截断补齐只闭合结构、
// 悬空片段（逗号/冒号/无值键）只删不 invent 内容。全部修复走小型
// 扫描器并跳过字符串字面量，字符串内的逗号/引号/括号永不误伤。
// 仅依赖 runtime/is-plain-object 叶（D75）、零厂商字面量：任何模型
// 接进来同一把尺（通用框架红线）。

import { isPlainObject } from "../runtime/is-plain-object.js"; /* D75 */

/** 输入长度上限（字符）：超限直接拒绝，防病态输入把扫描器拖死。 */
export const MAX_JSON_OUTPUT_CHARS = 256 * 1024;

export type JsonObjectOutputResult =
  | { ok: true; value: Record<string, unknown>; repaired: boolean }
  | { ok: false; issues: string[] };

export type JsonArrayOutputResult =
  | { ok: true; value: unknown[]; repaired: boolean }
  | { ok: false; issues: string[] };

/**
 * 平衡扫描：从 start 处的开括号出发，跳过字符串字面量（双/单引号
 * 都算，弱模型单引号串里的括号不该参与配平），返回根结构闭合处
 * 的下标；未闭合或括号错配回 -1。
 */
function balancedRootEnd(text: string, start: number): number {
  const stack: string[] = [];
  let quote: string | null = null;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (quote !== null) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "{" || ch === "[") {
      stack.push(ch);
    } else if (ch === "}" || ch === "]") {
      const open = stack.pop();
      if ((ch === "}" && open !== "{") || (ch === "]" && open !== "[")) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

/**
 * 修复①前置：单引号字符串转双引号（扫描器处理转义）。双引号串原样
 * 透传；两种串里的字面控制字符（裸换行等）转义成 JSON 合法形。
 * 未闭合串不在此补引号——留给截断补齐统一收口。
 */
function normalizeQuotes(candidate: string): { text: string; changed: boolean } {
  let out = "";
  let changed = false;
  let quote: string | null = null;
  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i]!;
    if (quote === null) {
      if (ch === "'") {
        out += '"';
        quote = "'";
        changed = true;
      } else {
        out += ch;
        if (ch === '"') quote = '"';
      }
      continue;
    }
    if (ch === "\\") {
      const next = candidate[i + 1];
      if (next === undefined) {
        out += ch; // 串尾悬空反斜杠：截断补齐时再处理
        continue;
      }
      i++;
      if (quote === "'") {
        changed = true;
        if (next === "'") out += "'";
        else if (next === '"') out += '\\"';
        else if (next === "\\") out += "\\\\";
        else if ('/bfnrtu'.includes(next)) out += `\\${next}`;
        else out += next; // \' 之外的未知转义按字面字符（JS 语义）
      } else {
        out += ch + next;
      }
      continue;
    }
    if (ch === quote) {
      out += '"';
      quote = null;
      continue;
    }
    if (quote === "'" && ch === '"') {
      out += '\\"';
      changed = true;
      continue;
    }
    if (ch < " ") {
      out += JSON.stringify(ch).slice(1, -1);
      changed = true;
      continue;
    }
    out += ch;
  }
  return { text: out, changed };
}

const IDENT_START = /[\p{L}_$]/u;
const IDENT_RE = /[\p{L}_$][\p{L}\p{N}_$-]*/uy;

/**
 * 修复②③：尾随逗号删除＋未加引号的键加引号，一趟扫描完成。
 * 字符串字面量整段透传（串内逗号/冒号不误伤）；未加引号键只认
 * 「{ 或 , 之后、标识符后跟冒号」这一确定形态，不猜语义。
 */
function repairSyntax(candidate: string): { text: string; changed: boolean } {
  let out = "";
  let changed = false;
  let prevSignificant = "";
  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i]!;
    if (ch === '"') {
      // 字符串字面量整段透传（含转义），串内一律不动。
      let j = i + 1;
      while (j < candidate.length) {
        if (candidate[j] === "\\") j += 2;
        else if (candidate[j] === '"') {
          j++;
          break;
        } else j++;
      }
      out += candidate.slice(i, j);
      prevSignificant = '"';
      i = j - 1;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < candidate.length && /\s/.test(candidate[j]!)) j++;
      if (candidate[j] === "}" || candidate[j] === "]") {
        changed = true; // 尾随逗号：删逗号，空白与闭括号照常输出
        continue;
      }
      out += ch;
      prevSignificant = ch;
      continue;
    }
    if ((prevSignificant === "{" || prevSignificant === ",") && IDENT_START.test(ch)) {
      IDENT_RE.lastIndex = i;
      const match = IDENT_RE.exec(candidate);
      if (match) {
        let j = i + match[0].length;
        while (j < candidate.length && /\s/.test(candidate[j]!)) j++;
        if (candidate[j] === ":") {
          out += JSON.stringify(match[0]);
          changed = true;
          prevSignificant = '"';
          i = i + match[0].length - 1; // 空白与冒号由主循环照常输出
          continue;
        }
      }
    }
    out += ch;
    if (!/\s/.test(ch)) prevSignificant = ch;
  }
  return { text: out, changed };
}

interface ScanToken {
  kind: "{" | "[" | "}" | "]" | "," | ":" | "string" | "literal";
  start: number;
  /** 所在容器（栈顶开括号）；根层为 ""。区分键位/值位靠它。 */
  container: string;
}

interface ScanOutcome {
  tokens: ScanToken[];
  /** 根结构在串中途闭合的下标（其后是散文）；-1＝未闭合。 */
  rootEnd: number;
  /** 括号错配（} 配 [ 之类）：不修，parse 自然失败。 */
  mismatched: boolean;
  /** EOF 时未闭合字符串的悬空转义起点（\ 或 \u12 残片）；-1＝无。 */
  danglingEscapeStart: number;
  inStringAtEof: boolean;
}

/** 截断补齐前的结构扫描：记 token 流与 EOF 状态（串已归一为双引号）。 */
function scanStructure(candidate: string): ScanOutcome {
  const tokens: ScanToken[] = [];
  const stack: string[] = [];
  let rootEnd = -1;
  let mismatched = false;
  let danglingEscapeStart = -1;
  let inStringAtEof = false;
  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i]!;
    if (ch === '"') {
      tokens.push({ kind: "string", start: i, container: stack[stack.length - 1] ?? "" });
      let j = i + 1;
      let closed = false;
      while (j < candidate.length) {
        const c = candidate[j]!;
        if (c === "\\") {
          const next = candidate[j + 1];
          if (next === undefined) {
            danglingEscapeStart = j;
            j = candidate.length;
            break;
          }
          if (next === "u") {
            let hex = 0;
            while (hex < 4 && /[0-9a-fA-F]/.test(candidate[j + 2 + hex] ?? "")) hex++;
            if (j + 2 + hex >= candidate.length && hex < 4) {
              danglingEscapeStart = j;
              j = candidate.length;
              break;
            }
            j += 2 + hex;
            continue;
          }
          j += 2;
          continue;
        }
        if (c === '"') {
          closed = true;
          j++;
          break;
        }
        j++;
      }
      if (!closed) inStringAtEof = true;
      i = j - 1;
      continue;
    }
    if (ch === "{" || ch === "[") {
      tokens.push({ kind: ch, start: i, container: stack[stack.length - 1] ?? "" });
      stack.push(ch);
    } else if (ch === "}" || ch === "]") {
      const open = stack.pop();
      if ((ch === "}" && open !== "{") || (ch === "]" && open !== "[")) {
        mismatched = true;
        break;
      }
      tokens.push({ kind: ch, start: i, container: stack[stack.length - 1] ?? "" });
      if (stack.length === 0) {
        rootEnd = i;
        break;
      }
    } else if (ch === "," || ch === ":") {
      tokens.push({ kind: ch, start: i, container: stack[stack.length - 1] ?? "" });
    } else if (!/\s/.test(ch)) {
      // 字面量/数字残片（true、123、tru…）：整段记一个 token。
      let j = i;
      while (j < candidate.length && !/[\s{}[\],:"]/.test(candidate[j]!)) j++;
      tokens.push({ kind: "literal", start: i, container: stack[stack.length - 1] ?? "" });
      i = j - 1;
    }
  }
  return { tokens, rootEnd, mismatched, danglingEscapeStart, inStringAtEof };
}

/**
 * 修复④：截断补齐。根已闭合而后面跟散文 → 截到根闭合处（治
 * 「末 } 取过头」）；未闭合 → 悬空片段（尾逗号、冒号连同其键、
 * 无值的键）先截掉，再按栈补闭合括号；字符串未闭合补引号
 * （悬空转义残片先删）。只闭合结构，不补造任何字段或值。
 */
function closeTruncation(candidate: string): { text: string; changed: boolean } {
  const scan = scanStructure(candidate);
  if (scan.mismatched) return { text: candidate, changed: false };
  if (scan.rootEnd >= 0) {
    const cut = candidate.slice(0, scan.rootEnd + 1);
    return { text: cut, changed: cut !== candidate };
  }
  let text = candidate;
  let changed = false;
  if (scan.inStringAtEof) {
    if (scan.danglingEscapeStart >= 0) text = text.slice(0, scan.danglingEscapeStart);
    text += '"';
    changed = true;
  }
  const tokens = [...scan.tokens];
  let cutStart = -1;
  for (;;) {
    const last = tokens[tokens.length - 1];
    if (!last) break;
    const prev = tokens[tokens.length - 2];
    if (last.kind === ",") {
      cutStart = last.start;
      tokens.pop();
      continue;
    }
    if (last.kind === ":") {
      // 冒号悬空：连同其键与前置逗号一起截掉（不 invent 值）。
      if (prev?.kind === "string" || prev?.kind === "literal") {
        const beforeKey = tokens[tokens.length - 3];
        cutStart = beforeKey?.kind === "," ? beforeKey.start : prev.start;
        tokens.length -= beforeKey?.kind === "," ? 3 : 2;
      } else {
        cutStart = last.start;
        tokens.pop();
      }
      continue;
    }
    if (
      (last.kind === "string" || last.kind === "literal") &&
      last.container === "{" &&
      (prev?.kind === "{" || prev?.kind === ",")
    ) {
      // 对象里无值的键悬空（{"a":1,"b 截断形）：截掉键与前置逗号。
      cutStart = prev.kind === "," ? prev.start : last.start;
      tokens.length -= prev.kind === "," ? 2 : 1;
      continue;
    }
    if (last.kind === "literal" && (prev?.kind === ":" || prev?.kind === "[" || prev?.kind === ",")) {
      // loop90：值位字面量/数字残片截断（{"a":tru、{"a":1e、[1,tru）：
      // 残片不是合法 JSON 值时整段删（连同键/前置逗号），不补造值；
      // 合法完整值（true/123）保留走原补齐。残片文本取 token 起点到
      // 当前 text 尾（其后只有空白/刚补的引号之外无内容）。
      const frag = text.slice(last.start, cutStart >= 0 ? cutStart : undefined).trim();
      const valid =
        frag === "true" || frag === "false" || frag === "null" ||
        /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(frag);
      if (!valid) {
        if (prev.kind === ":") {
          const key = tokens[tokens.length - 3];
          const beforeKey = tokens[tokens.length - 4];
          if (key?.kind === "string" || key?.kind === "literal") {
            cutStart = beforeKey?.kind === "," ? beforeKey.start : key.start;
            tokens.length -= beforeKey?.kind === "," ? 4 : 3;
          } else {
            cutStart = last.start;
            tokens.pop();
          }
        } else {
          cutStart = prev.kind === "," ? prev.start : last.start;
          tokens.length -= prev.kind === "," ? 2 : 1;
        }
        continue;
      }
    }
    break;
  }
  if (cutStart >= 0) {
    text = text.slice(0, cutStart);
    changed = true;
  }
  const stack: string[] = [];
  for (const token of tokens) {
    if (token.kind === "{" || token.kind === "[") stack.push(token.kind);
    else if (token.kind === "}" || token.kind === "]") stack.pop();
  }
  if (stack.length > 0) {
    text += stack
      .reverse()
      .map((open) => (open === "{" ? "}" : "]"))
      .join("");
    changed = true;
  }
  return { text, changed };
}

/**
 * loop90 修复⓪：串外全角标点（：，）归一 + // 与 /* *\/ 注释剥除。
 * 弱模型（尤其中文语境）常见；扫描器跳过双/单引号串，串内全角与
 * // 原样保留。未闭合块注释剥到 EOF（截断形）。
 */
function normalizePunctAndComments(candidate: string): { text: string; changed: boolean } {
  let out = "";
  let changed = false;
  let quote: string | null = null;
  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i]!;
    if (quote !== null) {
      out += ch;
      if (ch === "\\" && i + 1 < candidate.length) out += candidate[++i];
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
    } else if (ch === "：" || ch === "，") {
      out += ch === "：" ? ":" : ",";
      changed = true;
    } else if (ch === "/" && candidate[i + 1] === "/") {
      changed = true;
      while (i < candidate.length && candidate[i] !== "\n") i++;
      i--; // 换行由主循环输出
    } else if (ch === "/" && candidate[i + 1] === "*") {
      changed = true;
      const end = candidate.indexOf("*/", i + 2);
      i = end < 0 ? candidate.length : end + 1;
      out += " ";
    } else {
      out += ch;
    }
  }
  return { text: out, changed };
}

/** 修复路全管线：全角/注释 → 引号归一 → 尾逗号/裸键 → 截断补齐。 */
function repairCandidate(candidate: string): { text: string; changed: boolean } {
  const punct = normalizePunctAndComments(candidate);
  const quoted = normalizeQuotes(punct.text);
  const syntax = repairSyntax(quoted.text);
  const closed = closeTruncation(syntax.text);
  return {
    text: closed.text,
    changed: punct.changed || quoted.changed || syntax.changed || closed.changed,
  };
}

function parseJsonOutput(
  text: string,
  kind: "object" | "array",
): { ok: true; value: unknown; repaired: boolean } | { ok: false; issues: string[] } {
  const label = kind === "object" ? "object" : "array";
  if (text.length > MAX_JSON_OUTPUT_CHARS) {
    return {
      ok: false,
      issues: [`output exceeds the ${MAX_JSON_OUTPUT_CHARS}-character limit for JSON parsing`],
    };
  }
  const open = kind === "object" ? "{" : "[";
  const close = kind === "object" ? "}" : "]";
  const start = text.indexOf(open);
  if (start < 0) {
    return { ok: false, issues: [`no JSON ${label} found in the output`] };
  }
  if (kind === "object") {
    // 顶层是数组（[ 出现在首个 { 之前且把 { 包在里面）不是对象，
    // 不许抠内层对象冒充；散文里的 [注] 在 { 前已闭合则不算。
    const bracket = text.indexOf("[");
    if (bracket >= 0 && bracket < start) {
      const bracketEnd = balancedRootEnd(text, bracket);
      if (bracketEnd < 0 || bracketEnd > start) {
        return { ok: false, issues: ["output must be a JSON object"] };
      }
    }
  }
  const matches = (value: unknown): boolean =>
    kind === "object" ? isPlainObject(value) : Array.isArray(value);
  // 严格路：首开括号到末闭括号（容忍围栏/散文包裹的既有口径）。
  const lastClose = text.lastIndexOf(close);
  const strictSlice = lastClose > start ? text.slice(start, lastClose + 1) : null;
  let firstError: string | null = null;
  if (strictSlice !== null) {
    try {
      const value: unknown = JSON.parse(strictSlice);
      if (matches(value)) return { ok: true, value, repaired: false };
      return { ok: false, issues: [`output must be a JSON ${label}`] };
    } catch (error) {
      firstError = error instanceof Error ? error.message : String(error);
    }
  }
  // 修复路候选：平衡提取（治 JSON 后跟散文）→ 严格切片 → 全尾
  // （截断形没有末闭括号；尾部代码围栏先剥）。逐个修复尝试，
  // 首个 parse 得过且类型对的胜出；任一修复生效 repaired=true。
  const candidates: string[] = [];
  const rootEnd = balancedRootEnd(text, start);
  if (rootEnd > start) candidates.push(text.slice(start, rootEnd + 1));
  if (strictSlice !== null) candidates.push(strictSlice);
  candidates.push(text.slice(start).replace(/\s*```\s*$/, ""));
  // loop90：散文里先出现伪括号（see {example} then {...}）时首起点
  // 修复必败，其闭合之后续开括号逐个作候选起点（封顶 8 个）。
  // 首根未闭合时不抠内层对象冒充（截断的真 JSON 走补齐路）。
  let scanFrom = rootEnd > start ? rootEnd + 1 : text.length;
  for (let extra = 0; extra < 8; extra++) {
    const next = text.indexOf(open, scanFrom);
    if (next < 0) break;
    scanFrom = next + 1;
    const end = balancedRootEnd(text, next);
    if (end > next) candidates.push(text.slice(next, end + 1));
    candidates.push(text.slice(next).replace(/\s*```\s*$/, ""));
  }
  const tried = new Set<string>();
  for (const candidate of candidates) {
    if (tried.has(candidate)) continue;
    tried.add(candidate);
    const repaired = repairCandidate(candidate);
    try {
      const value: unknown = JSON.parse(repaired.text);
      if (!matches(value)) continue;
      return {
        ok: true,
        value,
        repaired: repaired.changed || candidate !== strictSlice,
      };
    } catch (error) {
      firstError ??= error instanceof Error ? error.message : String(error);
    }
  }
  return {
    ok: false,
    issues: [`output is not valid JSON: ${firstError ?? "unparseable"}`],
  };
}

/**
 * 从模型输出里取 JSON 对象：严格路先行，失败走确定性语法修复。
 * 结果必须是普通对象（数组/标量顶层拒绝）；issues 人话、可直接
 * 回喂模型重试。repaired 标记是否动过修复（入账/观测用）。
 */
export function parseJsonObjectOutput(text: string): JsonObjectOutputResult {
  const result = parseJsonOutput(text, "object");
  if (!result.ok) return result;
  return { ok: true, value: result.value as Record<string, unknown>, repaired: result.repaired };
}

/**
 * 数组形同核版（extract 子流程的输出是 JSON 数组）：同一套严格路
 * 与修复管线，顶层必须是数组。
 */
export function parseJsonArrayOutput(text: string): JsonArrayOutputResult {
  const result = parseJsonOutput(text, "array");
  if (!result.ok) return result;
  return { ok: true, value: result.value as unknown[], repaired: result.repaired };
}
