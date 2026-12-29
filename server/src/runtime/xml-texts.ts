// xmlTexts 共享叶（D144 去重）：同一 xmlTexts 骨架原在 tools/
// personal 两处（xlsxSheetTsv40 内、extractKbFile38 内）与
// protocol/server 一处（extractDocText35 内）逐字同体——按 tag
// 正则抽文本、剥内嵌标签、再 decodeEnt。decodeEnt 三面异形不并：
// personal 两面同体（无 hex 实体），protocol 面多 &#x..; hex 实体
// 且顺序在前，故 decodeEnt 作参数注入、原定义留原面，口径逐字
// 不变。零 import（不进 runtime/index.ts 公共面，内部接缝，同
// D52 crc32 / D74 sha256-hex 口径）。D166 再收 PDF 字面串转义
// 解码字符映射 pdfLiteralEscapeChar（protocol/server
// extractDocText35 与 tools/personal extractKbFile38 内联双副本
// 逐字同体；两面本已 import 本叶，零新边）。异形不并：
// tools/capability49 的 n/N/;/,/\\ 形（cap 禁触、语义异），
// 留原面登记。D253：new RegExp 构造收口
// runtime/new-regexp 叶，本面加一条出边。
import { newRegExp } from "./new-regexp.js"; /* D253 */

export function xmlTexts(
  xml: string,
  tag: string,
  decodeEnt: (t: string) => string,
): string[] {
  const out: string[] = [];
  const re = newRegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(decodeEnt(m[1]!.replace(/<[^>]+>/g, "")));
  return out;
}

/** PDF literal-string escape char (D166): n/r/t map to the
 * control chars, every other escaped char (b/f/(/)/backslash in
 * the callers' [nrtbf()\\] class) passes through as itself --
 * verbatim the inline map formerly duplicated in protocol/server
 * extractDocText35 and tools/personal extractKbFile38. */
export function pdfLiteralEscapeChar(c: string): string {
  return c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c;
}
