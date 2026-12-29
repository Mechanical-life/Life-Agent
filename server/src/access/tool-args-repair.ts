// loopcont39: deterministic tool-argument repair, level 1 (extraction
// + structure only — never invents values, never renames parameters).
// Weak/dialect models wrap args in prose or code fences, use single
// quotes / trailing commas / full-width punctuation, stringify the
// JSON, or truncate the closing braces. Repairing here means the
// pipeline (and any approval card for exec/external tools) sees the
// REPAIRED arguments — an approval never covers different parameters
// than the ones shown.
// loop90: normalize 改串感知扫描——旧全局正则会改写字符串内容本身
// （串内 ：，→:,、弯引号→直引号、", //" 截断 cmd），审批卡看到的
// 参数与模型所发不一致。串内逐字保留，只动串外结构；另加 Python
// 字面量、块注释、散文伪括号后续 span、json-output 截断兜底。

import { parseJsonObjectOutput } from "./json-output.js";

export interface ArgsRepair39 {
  args: Record<string, unknown>;
  repaired: boolean;
}

function asObject(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function tryParse(text: string): Record<string, unknown> | null {
  try { return asObject(JSON.parse(text) as unknown); } catch { return null; }
}

/** Balanced {...} span from `from`, string-aware (double quotes). */
function objectSpanFrom(text: string, from: number): { span: string; end: number } | null {
  const start = text.indexOf("{", from);
  if (start < 0) return null;
  // loop90: 单/弯引号串内的 } 不得提前闭合 span（{'cmd':'a,}b'}）。
  let depth = 0; let quote: string | null = null; let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (quote !== null) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "“") quote = "”";
    else if (c === "‘") quote = "’";
    else if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return { span: text.slice(start, i + 1), end: i + 1 }; }
  }
  return { span: text.slice(start), end: text.length }; // truncated
}

/** Decode a single/curly-quoted string body starting after the opener. */
function readQuoted(text: string, start: number, closer: string): { value: string; next: number } {
  let value = "";
  let i = start;
  for (; i < text.length; i++) {
    const c = text[i]!;
    if (c === "\\" && i + 1 < text.length) {
      const n = text[++i]!;
      if (n === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) {
        value += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16));
        i += 4;
      } else {
        value += n === "n" ? "\n" : n === "t" ? "\t" : n === "r" ? "\r"
          : n === "b" ? "\b" : n === "f" ? "\f" : n;
      }
      continue;
    }
    if (c === closer) { i++; break; }
    value += c;
  }
  return { value, next: i };
}

/**
 * String-aware normalization: only structure outside strings changes.
 * Double-quoted strings pass through verbatim; single/curly-quoted
 * strings are re-encoded with content preserved character for
 * character; full-width punctuation, trailing commas, comments and
 * Python literals are handled outside strings only.
 */
function normalize39(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      // verbatim double-quoted string (incl. escapes / truncation)
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "\\") j += 2;
        else if (text[j] === '"') { j++; break; }
        else j++;
      }
      out += text.slice(i, j);
      i = j - 1;
      continue;
    }
    if (c === "'" || c === "‘") {
      const { value, next } = readQuoted(text, i + 1, c === "'" ? "'" : "’");
      out += JSON.stringify(value);
      i = next - 1;
      continue;
    }
    if (c === "“") {
      const { value, next } = readQuoted(text, i + 1, "”");
      out += JSON.stringify(value);
      i = next - 1;
      continue;
    }
    if (c === "：") { out += ":"; continue; }
    if (c === "，") { out += ","; continue; }
    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      i--;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
      out += " ";
      continue;
    }
    if (c === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j]!)) j++;
      if (text[j] === "}" || text[j] === "]") continue; // trailing comma
      out += c;
      continue;
    }
    const py = /^(True|False|None)(?![\w$])/.exec(text.slice(i, i + 6));
    if (py && !/[\w$]/.test(text[i - 1] ?? "")) {
      out += py[1] === "True" ? "true" : py[1] === "False" ? "false" : "null";
      i += py[1]!.length - 1;
      continue;
    }
    out += c;
  }
  return out;
}

function completeBraces39(text: string): string {
  const stack: string[] = [];
  let inStr = false; let esc = false;
  for (const c of text) {
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") stack.push(c);
    else if (c === "}" || c === "]") stack.pop();
  }
  let t = text.replace(/,\s*$/, "");
  if (inStr) {
    // dangling escape fragment (\ or \u12) at EOF: drop, then close
    const frag = /\\u[0-9a-fA-F]{0,3}$/.exec(t);
    const tail = /\\+$/.exec(t);
    if (frag && ((/\\+$/.exec(t.slice(0, frag.index))?.[0].length ?? 0) % 2 === 0)) {
      t = t.slice(0, frag.index);
    } else if (tail && tail[0].length % 2 === 1) {
      t = t.slice(0, -1);
    }
    t += '"';
  }
  t += stack.reverse().map((o) => (o === "{" ? "}" : "]")).join("");
  return t;
}

export function repairToolArgs39(raw: string): ArgsRepair39 | null {
  const text = String(raw ?? "").trim();
  if (!text) return { args: {}, repaired: false };
  const direct = tryParse(text);
  if (direct) {
    // stringified JSON: "{\"a\":1}" parsed once gives a string, not here;
    // an object whose single value is a JSON object string stays as-is.
    return { args: direct, repaired: false };
  }
  // Stringified object: "\"{...}\"" or "'{...}'"
  try {
    const inner = JSON.parse(text) as unknown;
    if (typeof inner === "string") {
      const reparsed = repairToolArgs39(inner);
      if (reparsed) return { args: reparsed.args, repaired: true };
    }
  } catch { /* continue */ }
  const unfenced = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  // First span, then (prose pseudo-brace case) spans after its close.
  let from = 0;
  for (let attempt = 0; attempt < 9; attempt++) {
    const found = objectSpanFrom(unfenced, from);
    if (!found) return null;
    const normalized = normalize39(found.span);
    for (const candidate of [found.span, normalized, completeBraces39(normalized)]) {
      const parsed = tryParse(candidate);
      if (parsed) return { args: parsed, repaired: true };
    }
    // json-output fallback: unquoted keys / dangling key-or-literal
    // truncation share one discipline (drop dangling, never invent).
    const viaJson = parseJsonObjectOutput(normalized);
    if (viaJson.ok) return { args: viaJson.value, repaired: true };
    if (found.end >= unfenced.length) return null;
    from = found.end;
  }
  return null;
}
