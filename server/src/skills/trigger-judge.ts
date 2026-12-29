// 技能触发判定面（T-84 工作批二十三，R-2）：TriggerJudge 的生产
// 实现——批十一只落注入缝并预设「装配侧以真实技能发现路径实
// 现」，本批按调度裁定改走确定性口径，理由钉死在本文件头：
//
//   触发层不用模型判定。触发是准入面的一部分：同一个查询今天
//   触发、明天不触发，评测结论就不可复算、启用门（errSkill
//   TriggerEval）的证据就站不住。确定性判定＝同声明＋同查询恒
//   同结论，触发率在多次运行下收敛为 0/1（runTriggerEval 的阈
//   值语义不变，只是被测对象从「模型的倾向」换成「声明的质
//   量」——评测自此测的是 description/触发声明写得准不准，这
//   正是 K-75 功能关要管的事）。
//
// 判定依据＝技能 manifest 的触发声明，三路（权重自高而低）：
//   1. frontmatter 的 triggers/trigger 显式短语（短语命中即触发）；
//   2. frontmatter 的 description（SKILL.md 生态里触发责任的主载体）；
//   3. 正文「适用时机」段（teach 四段卡的触发面对位段）。
// 2/3 合成「触发面」做词元匹配：查询与触发面的内容词元交集
// ≥2 判触发；恰交集 1 个且该词元出自显式短语时亦判触发（显
// 式声明的词就是作者钉死的触发词）。URL 一律剔除后再比——同
// 站不同任务是 near-miss 负例的构造法，站点名不许成为触发理
// 由。每次判定产出理由（所用规则＋命中短语/词元），经 onDecision
// 出本模块入账（生产装配落 skill/trigger-decision 事件）；理由
// 记录失败不许翻转判定（与 store 的记账钩子同一纪律）。

import { parseSkillDoc, type ParsedSkillDoc } from "./doc.js";
import { parseTeachCardSections } from "./teach.js";
import type { TriggerJudge } from "./trigger-eval.js";

/** 触发声明：显式短语＋触发面文本（由一份 SKILL.md 确定性抽取）。 */
export interface TriggerDeclarations {
  phrases: string[];
  surface: string;
}

/** 一次判定的完整理由（入账形状；与 skill/trigger-decision 事件 data 对位）。 */
export interface TriggerDecision {
  skillName: string;
  query: string;
  runIndex: number;
  triggered: boolean;
  rule: "phrase" | "terms" | "distinctive-term" | "no-match" | "no-declarations";
  matchedPhrases: string[];
  matchedTokens: string[];
  queryTokens: number;
}

const EN_STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "at", "by", "for",
  "with", "from", "into", "as", "is", "are", "was", "were", "be", "been",
  "it", "its", "this", "that", "these", "those", "i", "you", "he", "she",
  "we", "they", "my", "your", "his", "her", "our", "their", "me", "him",
  "us", "them", "do", "does", "did", "can", "could", "should", "would",
  "will", "shall", "may", "might", "if", "then", "than", "so", "such",
  "no", "not", "only", "also", "just", "when", "what", "which", "who",
  "whom", "how", "why", "all", "any", "each", "per", "via", "etc", "use",
  "used", "using", "one", "two", "about", "over", "under",
]);

const CJK_STOP_CHARS = new Set([
  ..."的了是就在和与及对把被让给以用来去过吗呢吧啊呀么之其此那这那他你们我他她它们个",
]);

const CJK_RUN = /[㐀-䶿一-鿿豈-﫿]+/g;

/** 归一化：小写、剔 URL、非词元字符折为空格（短语子串比对与词元化的共同前处理）。 */
export function normalizeForTriggerMatch(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[^a-z0-9㐀-䶿一-鿿豈-﫿]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 词元化（确定性）：拉丁词（≥2 字符或含数字）去停用词；CJK 串
 * 取二元组（单字串取单字），双停用字组成的二元组丢弃。返回保
 * 序去重后的词元表。
 */
export function triggerTokens(text: string): string[] {
  const normalized = normalizeForTriggerMatch(text);
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (token: string) => {
    if (token && !seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  };
  for (const word of normalized.match(/[a-z0-9]+/g) ?? []) {
    if ((word.length >= 2 || /\d/.test(word)) && !EN_STOPWORDS.has(word)) push(word);
  }
  for (const run of normalized.match(CJK_RUN) ?? []) {
    if (run.length === 1) {
      if (!CJK_STOP_CHARS.has(run)) push(run);
      continue;
    }
    for (let i = 0; i + 1 < run.length; i++) {
      const bigram = run.slice(i, i + 2);
      const [a, b] = [bigram[0] as string, bigram[1] as string];
      if (CJK_STOP_CHARS.has(a) && CJK_STOP_CHARS.has(b)) continue;
      push(bigram);
    }
  }
  return out;
}

/** 从已解析的技能文档抽触发声明（frontmatter 显式短语＋description＋适用时机段）。 */
export function triggerDeclarationsFromDoc(doc: ParsedSkillDoc): TriggerDeclarations {
  const raw = doc.fm.triggers ?? doc.fm.trigger;
  const phrases = (Array.isArray(raw) ? raw : typeof raw === "string" && raw.trim() ? [raw] : [])
    .map((phrase) => String(phrase).trim())
    .filter(Boolean);
  const sections = parseTeachCardSections(doc.body);
  const surface = [doc.description, sections.whenToUse].filter(Boolean).join("\n");
  return { phrases, surface };
}

/** 从 SKILL.md 全文抽触发声明；解析失败返回 undefined（调用方据此回落到 description 面）。 */
export function triggerDeclarationsFromContent(content: string): TriggerDeclarations | undefined {
  try {
    return triggerDeclarationsFromDoc(parseSkillDoc(content));
  } catch {
    return undefined;
  }
}

/**
 * 纯判定（无副作用、可复算）：同一（声明，查询）恒得同一结论，
 * runIndex 只入账不入判定——确定性正是本实现与模型判定的分界。
 */
export function judgeTrigger(
  declarations: TriggerDeclarations,
  input: { skillName: string; query: string; runIndex: number },
): TriggerDecision {
  const base = { skillName: input.skillName, query: input.query, runIndex: input.runIndex };
  const normalizedQuery = normalizeForTriggerMatch(input.query);
  const queryTokens = triggerTokens(input.query);
  const matchedPhrases = declarations.phrases.filter((phrase) => {
    const normalizedPhrase = normalizeForTriggerMatch(phrase);
    return normalizedPhrase.length >= 4 && normalizedQuery.includes(normalizedPhrase);
  });
  if (matchedPhrases.length) {
    return {
      ...base,
      triggered: true,
      rule: "phrase",
      matchedPhrases,
      matchedTokens: [],
      queryTokens: queryTokens.length,
    };
  }
  const surfaceTokens = new Set(triggerTokens(declarations.surface));
  if (!surfaceTokens.size && !declarations.phrases.length) {
    return {
      ...base,
      triggered: false,
      rule: "no-declarations",
      matchedPhrases: [],
      matchedTokens: [],
      queryTokens: queryTokens.length,
    };
  }
  const matchedTokens = queryTokens.filter((token) => surfaceTokens.has(token));
  if (matchedTokens.length >= 2) {
    return {
      ...base,
      triggered: true,
      rule: "terms",
      matchedPhrases: [],
      matchedTokens,
      queryTokens: queryTokens.length,
    };
  }
  if (matchedTokens.length === 1) {
    const phraseTokens = new Set(declarations.phrases.flatMap((phrase) => triggerTokens(phrase)));
    if (phraseTokens.has(matchedTokens[0] as string)) {
      return {
        ...base,
        triggered: true,
        rule: "distinctive-term",
        matchedPhrases: [],
        matchedTokens,
        queryTokens: queryTokens.length,
      };
    }
  }
  return {
    ...base,
    triggered: false,
    rule: "no-match",
    matchedPhrases: [],
    matchedTokens,
    queryTokens: queryTokens.length,
  };
}

/**
 * 生产判定面工厂：resolve 按技能名取该技能当前的触发声明（装
 * 配侧接 SkillStore——声明随内容版本走，旧声明不残留）；取不到
 * 声明时回落到「仅 description」面（判定缝的入参本就带
 * description）。onDecision 逐次收理由（装配侧落事件日志）；
 * sink 抛错只吞不用——记账故障不许翻转判定。
 */
export function createManifestTriggerJudge(options: {
  resolve: (skillName: string, description: string) => TriggerDeclarations | undefined;
  onDecision?: (decision: TriggerDecision) => void;
}): TriggerJudge {
  return (input) => {
    const declarations =
      options.resolve(input.skillName, input.description) ?? {
        phrases: [],
        surface: input.description,
      };
    const decision = judgeTrigger(declarations, input);
    if (options.onDecision) {
      try {
        options.onDecision(decision);
      } catch {
        // 理由入账故障不回滚判定（事实源优先，与 store.emit 同纪律）。
      }
    }
    return decision.triggered;
  };
}
