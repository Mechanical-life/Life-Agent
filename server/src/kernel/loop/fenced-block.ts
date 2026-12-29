// chat-only fenced 块解析共享叶（D51 去重）：deduction（T-234）与
// suggestions（T-231）终答末尾 ```<tag> 块提取原各一份逐字副本
// （仅 tag 词不同），现收口本叶，两模块以原名薄包装保留导出面。
// 零相对 import，不进 kernel/loop/index.ts 公共面（内部接缝，同
// http-body 口径）；讨论保护/多块/未闭合口径逐字不变。

export type FencedBlockParse =
  | { kind: "none" }
  | { kind: "block"; raw: string; prose: string }
  | { kind: "malformed"; issues: string[]; prose: string };

/**
 * 从终答文本提取 ```<tag> 块。讨论保护：块在文末（其后只有
 * 空白）恒为产出尝试——真答复可以很长；块不在文末且块外
 * prose 长（>200 字且 >全文 20%）视为讨论协议本身的正文示例，
 * 不解析不剥离；块不在文末但 prose 短，仍按尝试解析剥离（位
 * 置放错不许把块漏上用户面）。多块/未闭合＝malformed。
 */
export function extractFencedBlock(text: string, tag: string): FencedBlockParse {
  if (typeof text !== "string") return { kind: "none" };
  // loop95: CRLF answers left \r on fence lines, so the closing fence
  // never matched and the block was reported unclosed.
  const lines = text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  interface Span {
    startLine: number;
    endLine: number; // exclusive; == lines.length when unclosed
    closed: boolean;
    body: string;
  }
  const spans: Span[] = [];
  let openAt = -1;
  let openFenceLen = 0;
  // loop95: a block quoted inside a longer outer fence (the answer
  // explaining the protocol) is an example, not a production.
  let outerFenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (openAt < 0 && outerFenceLen > 0) {
      const closeOuter = /^[ \t]{0,3}(`{3,})[ \t]*$/.exec(line);
      if (closeOuter && closeOuter[1]!.length >= outerFenceLen) outerFenceLen = 0;
      continue;
    }
    if (openAt < 0) {
      const open = /^[ \t]{0,3}(`{3,})([^`]*)$/.exec(line);
      if (open && open[2]!.trim().toLowerCase() === tag) {
        openAt = i;
        openFenceLen = open[1]!.length;
      } else if (open) {
        outerFenceLen = open[1]!.length;
      }
    } else {
      const close = /^[ \t]{0,3}(`{3,})[ \t]*$/.exec(line);
      if (close && close[1]!.length >= openFenceLen) {
        spans.push({
          startLine: openAt,
          endLine: i + 1,
          closed: true,
          body: lines.slice(openAt + 1, i).join("\n"),
        });
        openAt = -1;
      }
    }
  }
  if (openAt >= 0) {
    spans.push({
      startLine: openAt,
      endLine: lines.length,
      closed: false,
      body: lines.slice(openAt + 1).join("\n"),
    });
  }
  if (spans.length === 0) return { kind: "none" };
  const last = spans[spans.length - 1]!;
  const proseLines = lines.filter(
    (_, i) => !spans.some((span) => i >= span.startLine && i < span.endLine),
  );
  const prose = proseLines.join("\n").trim();
  const afterLast = lines.slice(last.endLine).join("\n").trim();
  const atEnd = afterLast.length === 0;
  if (!atEnd) {
    const proseLen = prose.length;
    if (proseLen > 200 && proseLen > text.length * 0.2) {
      return { kind: "none" };
    }
  }
  if (spans.length > 1) {
    return {
      kind: "malformed",
      issues: ["exactly one ```" + tag + " block is allowed, at the very end"],
      prose,
    };
  }
  if (!last.closed) {
    return {
      kind: "malformed",
      issues: ["the ```" + tag + " block is not closed"],
      prose,
    };
  }
  return { kind: "block", raw: last.body, prose };
}
