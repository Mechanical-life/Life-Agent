// loop109 capability batch: text_stats — deterministic text statistics
// (character/word counts, reading time, term frequency, substring
// occurrences), zero new dependencies, no credentials/cost/network.
// Gap evidence: the 139-tool catalog has text_diff (compare/patch),
// analyze_data (table columns) and dev_util (hash/encode/JWT/UUID/cron),
// but nothing that counts a piece of writing — "这篇多少字 / 读完要多久 /
// 哪个词出现最多 / 这个词出现几次" were answered by models eyeballing,
// which is wrong almost every time, especially for mixed Chinese/English.
// Counting rules are stated in every result: characters are Unicode code
// points; CJK/kana/hangul counted separately from Latin words; reading
// time assumes 400 CJK chars/min + 200 Latin words/min (speaking
// 240 + 150) — estimates, labelled as such, never presented as exact.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolOptFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

export const TEXT_CAP109 = 400_000; // UTF-16 units accepted per call
const CJK109 = /[㐀-䶿一-鿿豈-﫿぀-ゟ゠-ヿ가-힯]/u;
const LATIN_WORD109 = /[A-Za-z]+(?:['’-][A-Za-z]+)*/g;
const NUMBER109 = /\d+(?:[.,]\d+)?/g;

export interface TextStats109 {
  codePoints: number; utf16Units: number; utf8Bytes: number;
  noWhitespace: number; cjkChars: number; latinWords: number;
  uniqueLatinWords: number; numbers: number; punctuation: number;
  lines: number; paragraphs: number; sentences: number;
  avgSentenceChars: number; longestLineChars: number;
  readingMinutes: number; speakingMinutes: number;
}

export function analyze109(text: string): TextStats109 {
  const cps = [...text];
  let cjk = 0, punct = 0, noWs = 0;
  for (const ch of cps) {
    if (!/\s/u.test(ch)) noWs++;
    if (CJK109.test(ch)) cjk++;
    else if (/\p{P}/u.test(ch)) punct++;
  }
  const words = text.match(LATIN_WORD109) ?? [];
  const unique = new Set(words.map((w) => w.toLowerCase())).size;
  const numbers = (text.match(NUMBER109) ?? []).length;
  const lineArr = text === "" ? [] : text.split(/\r\n|\r|\n/);
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim() !== "").length;
  // Protect decimal points (45.6) from counting as sentence ends.
  const sentences = text.replace(/(\d)\.(\d)/g, "$1$2").split(/[。！？.!?…]+/u)
    .filter((s) => /[\p{L}\p{N}]/u.test(s)).length;
  const longest = lineArr.reduce((m, l) => Math.max(m, [...l].length), 0);
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return {
    codePoints: cps.length, utf16Units: text.length,
    utf8Bytes: new TextEncoder().encode(text).length,
    noWhitespace: noWs, cjkChars: cjk, latinWords: words.length,
    uniqueLatinWords: unique, numbers, punctuation: punct,
    lines: lineArr.length, paragraphs, sentences,
    avgSentenceChars: sentences ? round1(noWs / sentences) : 0,
    longestLineChars: longest,
    readingMinutes: round1(cjk / 400 + words.length / 200),
    speakingMinutes: round1(cjk / 240 + words.length / 150),
  };
}

/** Latin words (lowercased, length >= minLength) + CJK bigrams from
 *  consecutive CJK runs (a lone CJK char counts as itself). No stopword
 *  removal. Deterministic order: count desc, then term asc. */
export function frequency109(text: string, minLength: number):
  { terms: Array<{ term: string; count: number }>; totalTokens: number } {
  const counts = new Map<string, number>();
  let total = 0;
  const bump = (t: string) => { counts.set(t, (counts.get(t) ?? 0) + 1); total++; };
  for (const w of text.match(LATIN_WORD109) ?? []) {
    const lw = w.toLowerCase();
    if ([...lw].length >= minLength) bump(lw);
  }
  let run: string[] = [];
  const flush = () => {
    if (run.length === 1) bump(run[0]!);
    else for (let i = 0; i + 1 < run.length; i++) bump(run[i]! + run[i + 1]!);
    run = [];
  };
  for (const ch of text) {
    if (CJK109.test(ch)) run.push(ch);
    else if (run.length) flush();
  }
  if (run.length) flush();
  const terms = [...counts.entries()]
    .map(([term, count]) => ({ term, count }))
    .sort((x, y) => y.count - x.count || (x.term < y.term ? -1 : 1));
  return { terms, totalTokens: total };
}

export function countOccurrences109(text: string, target: string,
  caseSensitive: boolean, overlapping: boolean):
  { count: number; positions: number[] } {
  const hay = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? target : target.toLowerCase();
  let count = 0, idx = 0;
  const positions: number[] = [];
  for (;;) {
    const at = hay.indexOf(needle, idx);
    if (at < 0) break;
    count++;
    if (positions.length < 10) positions.push([...text.slice(0, at)].length);
    idx = at + (overlapping ? 1 : Math.max(1, needle.length));
  }
  return { count, positions };
}

const SPEC109: Record<string, string[]> = {
  op: ["op", "action", "mode"],
  text: ["text", "content", "input", "body"],
  topN: ["topN", "top", "limit", "n"],
  minLength: ["minLength", "min_length", "minLen"],
  target: ["target", "needle", "keyword", "word", "phrase"],
  caseSensitive: ["caseSensitive", "case_sensitive"],
  overlapping: ["overlapping", "overlap"],
};
const OP_FIELDS109: Record<string, string[]> = {
  stats: ["text"],
  frequency: ["text", "topN", "minLength"],
  count: ["text", "target", "caseSensitive", "overlapping"],
};

export function registerCapability109Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const textStats: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC109, "text_stats", { allowedText: "op, text, topN, minLength, target, caseSensitive, overlapping" });
    const field = (name: string): unknown => toolSpecField(a, SPEC109, name, "text_stats", "strict");
    const opRaw = field("op");
    let op = opRaw === undefined ? "stats"
      : typeof opRaw === "string" ? opRaw.trim().toLowerCase().replace(/[\s-]+/g, "_")
      : bad("op must be a string: stats, frequency, or count");
    if (["stat", "statistics", "count_chars", "字数", "统计", "字数统计"].includes(op)) op = "stats";
    if (["freq", "top_words", "keywords", "词频", "高频词", "关键词"].includes(op)) op = "frequency";
    if (["occurrences", "find", "出现次数", "计数"].includes(op)) op = "count";
    if (!OP_FIELDS109[op]) bad(`op must be stats, frequency, or count, got "${String(opRaw).slice(0, 40)}"`);
    for (const name of Object.keys(SPEC109)) {
      if (name === "op" || OP_FIELDS109[op]!.includes(name)) continue;
      if (field(name) !== undefined)
        bad(`${name} does not apply to op=${op}; op=${op} takes ${OP_FIELDS109[op]!.join(", ")}`);
    }
    const textRaw = field("text");
    if (typeof textRaw !== "string")
      bad(`op=${op} needs text (the string to measure); nothing was done`);
    const text = textRaw as string;
    if (text.length > TEXT_CAP109)
      bad(`text is ${text.length} UTF-16 units, beyond the ${TEXT_CAP109} limit — split it and measure in parts; nothing was done`);
    const { intOpt, boolOpt } = toolOptFields(field);

    if (op === "stats") {
      const s = analyze109(text);
      return {
        text: `Characters 字符 ${s.codePoints} (no-whitespace 不含空白 ${s.noWhitespace}; ` +
          `CJK/kana/hangul 中日韩字 ${s.cjkChars}; UTF-8 ${s.utf8Bytes} bytes). ` +
          `Latin words 英文词 ${s.latinWords} (unique 不重复 ${s.uniqueLatinWords}); numbers 数字串 ${s.numbers}; ` +
          `punctuation 标点 ${s.punctuation}. Lines 行 ${s.lines}; paragraphs 段落 ${s.paragraphs}; ` +
          `sentences 句子 ${s.sentences} (avg ${s.avgSentenceChars} chars/sentence); longest line 最长行 ${s.longestLineChars} chars. ` +
          `Estimated reading time 约 ${s.readingMinutes} min, speaking 约 ${s.speakingMinutes} min ` +
          `(assumes 400 CJK chars/min + 200 Latin words/min reading, 240 + 150 speaking — estimates, not exact).`,
        details: { op, ...s },
      };
    }
    if (op === "frequency") {
      const topN = intOpt("topN", 20, 1, 100);
      const minLength = intOpt("minLength", 2, 1, 10);
      const { terms, totalTokens } = frequency109(text, minLength);
      const top = terms.slice(0, topN);
      const shown = top.map((t) =>
        `${[...t.term].slice(0, 40).join("")}×${t.count}`).join(", ");
      return {
        text: terms.length
          ? `Top ${top.length} of ${terms.length} distinct terms (${totalTokens} tokens; ` +
            `Latin words lowercased, min length ${minLength}; CJK counted as bigrams 二字组合; no stopwords removed): ${shown}`
          : `No countable terms in this text (Latin words need length >= ${minLength}; CJK bigrams need consecutive CJK characters).`,
        details: { op, topN, minLength, distinctTerms: terms.length, totalTokens, top },
      };
    }
    // op=count
    const targetRaw = field("target");
    if (typeof targetRaw !== "string" || targetRaw === "")
      bad("op=count needs target (a non-empty string to count); nothing was done");
    const target = targetRaw as string;
    if (target.length > 1000) bad("target is longer than 1000 characters; send a shorter target");
    const caseSensitive = boolOpt("caseSensitive", false);
    const overlapping = boolOpt("overlapping", false);
    const { count, positions } = countOccurrences109(text, target, caseSensitive, overlapping);
    return {
      text: `"${[...target].slice(0, 60).join("")}" occurs ${count} time(s)` +
        `${caseSensitive ? " (case-sensitive)" : " (case-insensitive)"}` +
        `${overlapping ? " (overlapping matches counted)" : ""}` +
        `${positions.length ? `; first positions (code-point index): ${positions.join(", ")}` : ""}.`,
      details: { op, target, count, positions, caseSensitive, overlapping },
    };
  };

  registry.register({
    name: "text_stats",
    description: "Deterministic text statistics — never count characters or words by eye （字数 词数 阅读时长 词频 出现次数）. op=stats (default) text -> code-point characters, no-whitespace count, CJK chars, Latin words (unique too), numbers, punctuation, lines/paragraphs/sentences, longest line, estimated reading/speaking minutes (assumptions stated). op=frequency text (+topN 1-100 default 20, +minLength default 2) -> most frequent terms (Latin words lowercased; CJK as bigrams; no stopword removal). op=count text+target (+caseSensitive default false, +overlapping default false) -> exact occurrence count and first positions.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC109).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "stats (default), frequency, or count",
            text: "the text to measure",
            topN: "op=frequency: how many top terms, 1-100 (default 20)",
            minLength: "op=frequency: minimum Latin word length, 1-10 (default 2)",
            target: "op=count: string to count occurrences of",
            caseSensitive: "op=count: default false",
            overlapping: "op=count: count overlapping matches, default false",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, textStats);
}
