// —— 朗读意图定向（T-226，2026-12-05）——
//
// 网页对话「让念却只给文字」假死修复的判定层：speak 是延迟工具
// （tool_search 装配下不在核心面），模型对明确的朗读指令也可能
// 零检索、零调用，只回文字。本模块只做一件事：从用户任务原文里
// 识别**明确的朗读指令**——命令式「念/读 + 出来/给我听」构式与
// 各语种「大声读」的固定搭配。误报面纪律：只是提到声音/语音/
// 声线等话题词不算（讨论 TTS 本身不是让人朗读）；带否定的
// （不要/别/don't …）不算。命中后的装配提升、定向注记与确定性
// 兜底在 agent-loop.ts（搜索 speakIntent），本层纯函数零依赖、
// 可独立单测。词表扩展纪律：只加「祈使＋朗读」构式，不加话题词。

/** 朗读意图入账事件（命中 run 一条：模型自觉调用率统计的分母）。 */
export const LOOP_SPEAK_INTENT_EVENT = "loop/speak-intent";
/** 确定性兜底入账事件（触发即落：状态/spoken/产物 id 全记）。 */
export const LOOP_SPEAK_FALLBACK_EVENT = "loop/speak-fallback";

/** 定向要求注记：命中 run 的 user 消息尾附（与 FRUGAL_NOTE /
 * PLAN_ONLY_NOTE 同落点同纪律——模型看得见、历史里可查）。 */
export const SPEAK_DIRECTIVE_NOTE =
  "\n\n[Read-aloud request] The user explicitly asked for this reply to be read aloud. The speak tool is loaded and visible for this run: compose your reply, then call speak with the reply text so the user actually hears it. Speaking is a required part of this reply, not an optional extra — a text-only reply does not satisfy the request.";

interface SpeakIntentPattern {
  id: string;
  re: RegExp;
}

const PATTERNS: readonly SpeakIntentPattern[] = [
  // —— 中文（简/繁同构）：念/读 是无歧义的朗读动词，带「出来/
  // 出声/给我听」即祈使朗读；说/讲 太泛（「说出来」常指倾诉），
  // 必须再带「听」成分（说出来听听 / 说给我听）才算。
  {
    id: "zh-read-out",
    re: /(?:念|唸|读|讀)[^。！？!?；;，,]{0,6}?(?:出来|出來|出声|出聲|给我听|給我聽)/,
  },
  {
    id: "zh-say-for-me",
    re: /(?:说|說|讲|講|念|唸|读|讀|播)(?:给|給)(?:我|我们|我們)(?:听|聽)/,
  },
  {
    id: "zh-say-out-listen",
    re: /(?:说|說|讲|講)[^。！？!?；;，,]{0,4}?(?:出来|出來)[^。！？!?；;，,]{0,2}?(?:听听|聽聽)/,
  },
  // 朗读/播报 本身是朗读动词，但作名词话题（朗读功能/新闻播报）
  // 时不算：要求其后紧跟动词性成分或句末。
  {
    id: "zh-langdu",
    /* loop94: bare sentence-final 朗读 is usually a noun topic
       （这段文字的朗读）; imperative final form needs 请/麻烦. */
    re: /(?:朗读|朗讀)(?:一下|一遍|出来|出來|这|這|它|给|給|出|：|:)/,
  },
  { id: "zh-langdu-please", re: /(?:请|請|麻烦|麻煩|拜托|拜託)(?:你|您)?(?:朗读|朗讀)(?:一下|一遍)?(?:[。！？!?]|$)/ },
  {
    id: "zh-bobao",
    re: /(?:播报|播報)(?:一下|一遍|出来|出來|这|這|给|給)/,
  },
  { id: "zh-voice-verb", re: /用(?:语音|語音|声音|聲音)(?:说|說|读|讀|念|讲|講|播)/ },
  // —— 英文：read/speak/say … aloud|out loud；read … to me ——
  { id: "en-aloud", re: /\b(?:read|speak|say)\b[^.?!;\n]{0,24}?\b(?:aloud|out loud)\b/i },
  { id: "en-read-to-me", re: /\bread\b[^.?!;\n]{0,24}?\bto me\b/i },
  // —— 日 / 韩 ——
  { id: "ja-yomiage", re: /(?:読み上げ|音読(?:して|を|で)|声に出し|読み聞かせ)/ },
  { id: "ko-read-for-me", re: /(?:읽어\s?줘|읽어\s?주|낭독\s?(?:해|을|를|으로)|소리\s?내어)/ },
  // —— 欧系各语种「大声读」的固定搭配 ——
  { id: "es-voz-alta", re: /en voz alta/i },
  { id: "fr-voix-haute", re: /(?:à|a) voix haute|haute voix/i },
  { id: "de-vorlesen", re: /vorlesen|\blies\b[^.?!;\n]{0,24}?\bvor\b/i },
  { id: "ru-vsluh", re: /(?:вслух|озвуч(?:ь|ить|ьте|и))/i },
  { id: "pt-voz-alta", re: /em voz alta/i },
  { id: "it-alta-voce", re: /(?:ad alta voce|a voce alta)/i },
  // —— 阿拉伯 / 印地 / 印尼 / 越南 ——
  { id: "ar-aloud", re: /بصوت عال/ },
  { id: "hi-sunao", re: /(?:सुनाओ|ज़ोर से पढ़)/ },
  { id: "id-bacakan", re: /(?:bacakan|dibacakan|suara keras)/i },
  { id: "vi-doc-to", re: /(?:đọc to|đọc thành tiếng|đọc cho\s+\S+\s+nghe)/i },
];

/** 否定回看：匹配点前同一小句内的否定词（不要念出来 / 请不要把
 * 这段念出来 / don't ever read it aloud / no en voz alta）。
 * loop94: negation need not be immediately adjacent — an object or
 * adverb may intervene — but it must be in the same clause, within
 * a short gap, and not reset by a contrastive （改成/但是/but). */
const NEGATION94 =
  /(不用|不要|别再|別再|别|別|无需|無需|不必|don'?t|do not|never|no need to|\bno\b|\bnot\b|\bnicht\b|\bnon\b|\bnão\b|не(?=\s))/gi;
function isNegatedAt(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 40), index);
  const clause = before.split(/[。！？!?；;，,\n]/).pop() ?? "";
  let last: RegExpExecArray | null = null;
  for (const m of clause.matchAll(NEGATION94)) last = m;
  if (!last) return false;
  const gap = clause.slice(last.index + last[0].length);
  if (gap.length > 16) return false;
  return !/(?:改成|改为|改為|但是|但|却|卻|\bbut\b|\binstead\b)/i.test(gap);
}

/** loop94: a quoted mention being asked about (“念出来”是什么意思）
 * is a topic, not an instruction. */
function isQuotedTopic94(text: string, index: number, matchLength: number): boolean {
  const prev = text[index - 1] ?? "";
  if (!"“「『\"'‘".includes(prev)) return false;
  const after = text.slice(index + matchLength, index + matchLength + 16);
  return /(?:是什么意思|什麼意思|什么意思|what does|meaning)/i.test(after);
}

/**
 * 命中的词表条目 id（未命中 undefined）。逐条目找未被否定的
 * 匹配：同一条目多处出现时，任一处未被否定即算命中。
 */
export function speakIntentPatternId(text: string): string | undefined {
  if (typeof text !== "string" || !text) return undefined;
  /* loop94: fold full-width forms and drop zero-width joiners so
     ｒｅａｄ ａｌｏｕｄ / 念\u200b出来 are seen like their plain forms. */
  const folded = text.normalize("NFKC").replace(/[\u200b-\u200d\ufeff]/g, "");
  for (const { id, re } of PATTERNS) {
    const global = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    for (const match of folded.matchAll(global)) {
      if (match.index === undefined) continue;
      if (isNegatedAt(folded, match.index)) continue;
      if (isQuotedTopic94(folded, match.index, match[0].length)) continue;
      return id;
    }
  }
  return undefined;
}

/** 用户任务原文是否带明确朗读意图。 */
export function detectSpeakIntent(text: string): boolean {
  return speakIntentPatternId(text) !== undefined;
}
