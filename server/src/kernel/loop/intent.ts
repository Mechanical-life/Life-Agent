// 意图结构化层（「大脑和五感」层，2026-11-11 用户定版新增批，
// 非 SA 移植项）：回合管线内、模型分发之前，把用户原话自动分析
// 成结构化任务描述喂给主循环。无感口径三条钉死：
//   1. 默认全自动——用户不点任何按钮、不多一步操作；结构化结果
//      只在「思考与行动」呈现留一行可纠正的人话（understanding
//      line，「我的理解：…」），用户一句纠正即触发重构
//      （structureTurn 的 correction 形态）；
//   2. 原始措辞完整保留在历史中——结构化描述是附加的系统注记，
//      永不替换用户原话；
//   3. 降级纪律——结构化模型走网关既有供应商指派（装配侧以主
//      循环同引擎构造本层的模型口）；模型太弱/超时/失败/输出
//      不成形时**自动退回原始输入继续回合**，本层永不挡主流程
//      （structureTurn 永不抛错，一切失败收敛为 fallback 结果，
//      并由调用方落 intent/degraded 事件使降级可见）。
// 开关在治理策略层（GovernancePolicy.intentStructuring：
// BotWork 装配默认开、自由轨默认关），内核只认装配注入。
// 双侧复用：同一组件服务系统侧（assistSystemSide：bot 人设/
// Skill 模板生成辅助，那侧显式调用）。内部模板是版本化代码
// 资产（INTENT_TEMPLATES，版本见 INTENT_TEMPLATE_VERSION），
// 全部为本项目自研文本——参考项目 prompt-optimizer 只借鉴
// 「模糊输入→结构化」的形态，其模板与代码受 AGPL-3.0 约束，
// 一字不抄、一行不并。
//
// —— T-84 批四十四（辅助模块 A1：意图翻译深化，设计 §三）追加 ——
// 在既有层上补三件，不新立层：
//   1. 场景分类（scene）：chat＝闲聊轻理解（调用方不注入注记、
//      不产生理解行噪音）；task＝下任务全结构化；correction＝
//      纠错改口（既有 correction 形态，场景由纠正标记强制）。
//   2. 指代消解：候选集（近轮工具产出/附件/工作区文件/待批对象/
//      上一轮任务，由调用方组装传入）＋排序（最近性即列表序）；
//      序号指代（「第二个」/「the second one」）走确定性绑定，
//      模型给出的 candidateIds 经候选集校验后才算绑定，多命中
//      先经 tentative 习惯破平局（见 3），仍多解则落 ambiguous
//      交分级处置。绑定结果随 outcome 回给调用方落事件留痕。
//   3. 习惯注入：用户惯用说法→意图映射经习惯口（装配侧接
//      MemoryService 事实面）读入提示上下文——tentative 习惯
//      只作排序加权（破指代平局＋提示内标注弱先验），**不作硬
//      约束**；confirmed 才标注为可当显式指令。纠正轮把模型
//      抽出的新映射交 learn 口沉淀（出生 tentative 走记忆准入
//      既有纪律），上一轮被套用的习惯交 penalize 口降格/作废，
//      防一次误解固化成长期偏好。
// 边界分级（tier，与治理审批对齐、不另立一套）：A＝高置信＋
// 可逆→按最可能意图执行留痕；B＝多解但可逆→执行最可能解并
// 明示所选解读；C＝不可逆/涉钱/涉发送，或多命中且选错代价
// 高→回问一句（对话澄清，非第二套审批流；澄清后仍走既有
// 审批面）。分级由结构化字段（confidence/stakes）＋指代结果
// 确定性导出，不另烧模型调用。
// 多语言：输入 15 语＋混合语通吃（模板语言无关、钉死 JSON
// 形状）；理解行与注记沿用户本轮语言由模型产出，呈现脚手架
// 走客户端 i18n 词典（intent.* 键，15 语全真译）。

import { parseJsonObjectOutput } from "../../access/json-output.js";
import type { UnifiedRequest } from "../../access/types.js";
import type { ModelEngine } from "./types.js";
import type { ReferenceCandidate } from "./reference-candidate.js"; /* D25 */
export type { ReferenceCandidate }; /* D25: 定义迁 reference-candidate 叶，导出面不变 */

export const INTENT_TEMPLATE_VERSION = "intent-template-v3";

/** 结构化任务描述（喂给主循环的系统注记的原料）。 */
export interface StructuredTask {
  /** 意图一句话（用户到底想干什么）。 */
  intent: string;
  /** 结构化目标（做到什么算完成）。 */
  goal: string;
  /** 已知输入/素材（用户给了什么）。 */
  inputs: string[];
  /** 缺失信息（分析得出、值得在呈现行点名的）。 */
  missing: string[];
  /** 约束（边界、格式、禁区）。 */
  constraints: string[];
  /** 期望产出（交付物形态）。 */
  deliverable: string;
}

export type IntentFallbackReason = "model-error" | "timeout" | "bad-shape" | "weak-output";

/** 场景分类（批四十四）：闲聊轻理解／下任务／纠错改口。 */
export type IntentScene = "chat" | "task" | "correction";
/** 边界分级（批四十四）：A 执行留痕／B 执行并明示所选解读／C 先回问一句。 */
export type IntentTier = "A" | "B" | "C";
export type IntentConfidence = "high" | "low";
export type IntentStakes = "reversible" | "irreversible";

/** 指代绑定结果（落事件留痕；via 标明绑定路径）。 */
export interface ReferenceBinding {
  phrase: string;
  candidateId: string;
  candidateKind: ReferenceCandidate["kind"];
  candidateLabel: string;
  via: "ordinal" | "model" | "habit-tiebreak";
}

/** 指代多解未绑定（交分级处置：可逆 B 档执行首选、不可逆 C 档回问）。 */
export interface ReferenceAmbiguity {
  phrase: string;
  candidateIds: string[];
}

/** C 档回问（批四十四）：一句关键缺口问题＋候选选项（对话澄清，非审批）。 */
export interface IntentClarify {
  question: string;
  options: string[];
}

/** 习惯映射（批四十四）：用户惯用说法→意图，lifecycle 沿记忆事实面。 */
export interface IntentHabit {
  phrase: string;
  meaning: string;
  lifecycle: "tentative" | "confirmed";
}

/**
 * 习惯口（批四十四，装配侧接 MemoryService 事实面）：内核只认
 * 本口，不直连记忆层。list 读当前习惯映射；learn 沉淀纠正轮
 * 抽出的新映射（出生层级由记忆准入决定，装配侧用 extraction
 * 来源＝tentative）；penalize 把上一轮被套用、随即被用户纠正
 * 的习惯降格/作废。任一口失败都被本层吞掉（习惯是增强面，
 * 永不挡结构化主流程）。
 */
export interface IntentHabitPorts {
  list?: (ctx: { sessionId?: string; botId?: string }) => Promise<IntentHabit[]>;
  learn?: (
    ctx: { sessionId?: string; botId?: string },
    entry: { phrase: string; meaning: string },
  ) => Promise<void>;
  penalize?: (ctx: { sessionId?: string; botId?: string }, phrase: string) => Promise<void>;
}

export type IntentOutcome =
  | {
      kind: "structured" | "revised";
      task: StructuredTask;
      understandingLine: string;
      /** 场景分类（批四十四）；systemSide/生图形态恒为 "task"。 */
      scene: IntentScene;
      /** 边界分级（批四十四）；chat 场景恒为 "A"（无动作可分级）。 */
      tier: IntentTier;
      /** 指代绑定（命中唯一时在场，落事件留痕）。 */
      reference?: ReferenceBinding;
      /** 指代多解未绑定（与 reference 互斥）。 */
      referenceAmbiguous?: ReferenceAmbiguity;
      /** 改口显式作废的旧约束（批四十四；已从 task.constraints 确定性剔除）。 */
      voidedConstraints: string[];
      /** 本轮实际套用的习惯（原文包含其 phrase 者；供纠正轮 penalize 回溯）。 */
      habitsApplied: IntentHabit[];
      /** C 档回问（模型给出时在场；缺省时调用方以 missing 首项兜底发问）。 */
      clarify?: IntentClarify;
    }
  | { kind: "fallback"; reason: IntentFallbackReason };

/**
 * 结构化模型口：装配侧以网关引擎实现（见 createEngineIntentModel），测试以夹具实现。
 * 第二参为取消信号（T-147）：结构化层超时/降级时经它真取消底层
 * 上游请求——旧形态只有 Promise.race，超时后请求继续跑、token
 * 照付、结果全丢（T-147 取证回合 7/8 实证）。实现方忽略信号时
 * 行为与旧形态一致（等结果被丢弃），不报错。
 */
export type IntentModelFn = (prompt: string, signal?: AbortSignal) => Promise<string>;

/* ---------------- templates (self-written assets, versioned) ---------------- */

const JSON_SHAPE =
  'Return ONLY a JSON object with exactly these keys: "intent" (one sentence: what the user wants), "goal" (one or two sentences: what done looks like), "inputs" (array of strings: materials/facts the user already gave), "missing" (array of strings: information that is absent and would change the work), "constraints" (array of strings: limits, formats, prohibitions the user stated or clearly implied), "deliverable" (one sentence: the artifact or result expected). No commentary outside the JSON.';

const JSON_EXTRAS =
  'When applicable, also include these keys: "scene" ("task", or "chat" when the message is small talk / a greeting with no work to do), "confidence" ("high", or "low" when the message plausibly means two or more different things), "stakes" ("irreversible" when carrying out the request would send, publish, pay for, delete or otherwise be hard to undo; otherwise "reversible"), "reference" (an object {"phrase": the pointing words the user used, "candidateIds": [ids from the reference candidate list below that the words most likely point at, best first]} — only when a candidate list is given below and the user points at one of them), "voidedConstraints" (array of strings copied from the previous understanding\'s constraints that the user is explicitly cancelling — corrections only), "habit" (an object {"phrase": the user\'s exact recurring wording, "meaning": what it means} — only on a correction that teaches a reusable shorthand for the future), "clarify" (an object {"question": one short question in the user\'s language, "options": [2 to 4 short options]} — only when stakes are irreversible, or a reference is ambiguous and a wrong guess would be costly). Write all string values in the same language the user wrote in.';

export const INTENT_TEMPLATES = {
  version: INTENT_TEMPLATE_VERSION,
  userTurn: [
    `[intent-structuring ${INTENT_TEMPLATE_VERSION}] You are the intent analysis step of an agent harness. The user wrote a message, possibly vague, possibly in any language or a mix of languages, possibly with typos. Analyze what they mean and what is missing, then restate it as a structured task description for the main agent. Do not answer the message yourself.`,
    JSON_SHAPE,
    JSON_EXTRAS,
    "User message:",
  ].join("\n"),
  correction: [
    `[intent-structuring ${INTENT_TEMPLATE_VERSION}] You are the intent analysis step of an agent harness. A previous structured understanding of the user's task exists, and the user has now corrected it. Revise the understanding so it matches the correction; keep everything the correction does not touch. Do not answer the message yourself.`,
    JSON_SHAPE,
    JSON_EXTRAS,
    "Previous understanding (JSON):",
  ].join("\n"),
  systemSide: [
    `[intent-structuring ${INTENT_TEMPLATE_VERSION}] You are the drafting assistant for agent configuration. A human is drafting a bot persona or a skill template and wrote rough notes. Analyze the notes into a structured brief the drafter can refine: intent = the role/purpose, goal = what the finished persona/skill must achieve, inputs = material already in the notes, missing = decisions the drafter still owes, constraints = limits stated or implied, deliverable = the document to produce. Do not write the persona/skill itself.`,
    JSON_SHAPE,
    "Drafter notes:",
  ].join("\n"),
  imagePrompt: [
    `[intent-structuring ${INTENT_TEMPLATE_VERSION}] You are the image-prompt structuring step of an agent harness. The user described a picture they want, possibly vaguely. Analyze it into a structured brief for an image model: intent = the main subject and scene in one sentence, goal = the mood, style and visual effect in one or two sentences, inputs = concrete elements the user already specified (objects, colors, setting, composition), missing = decisions the user did not make that would change the picture (style, aspect ratio, lighting, text in image), constraints = prohibitions or must-haves stated or clearly implied, deliverable = one sentence naming the final image. Do not generate the image or the final prompt yourself.`,
    JSON_SHAPE,
    "User image description:",
  ].join("\n"),
} as const;

/* ---------------- parsing & validation ---------------- */

/** Code-point slice: String.slice can split a surrogate pair (loop95). */
function cpSlice(text: string, max: number): string {
  const points = [...text];
  return points.length <= max ? text : points.slice(0, max).join("");
}

function coerceStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  // loop95: unbounded count/length let a weak model inflate the system
  // note without limit; cap both (50 items x 500 code points).
  return value
    .filter((v) => typeof v === "string" && v.trim())
    .slice(0, 50)
    .map((v) => cpSlice((v as string).trim(), 500));
}

/** 模型输出的可选深化字段（批四十四）：全部容错解析，缺失/坏值一律回落缺省。 */
export interface IntentExtras {
  scene?: IntentScene;
  confidence: IntentConfidence;
  stakes: IntentStakes;
  reference?: { phrase: string; candidateIds: string[] };
  voidedConstraints: string[];
  habit?: { phrase: string; meaning: string };
  clarify?: IntentClarify;
}

function parseExtras(rec: Record<string, unknown>): IntentExtras {
  const extras: IntentExtras = { confidence: "high", stakes: "reversible", voidedConstraints: [] };
  // loop95: "Irreversible"/"LOW"/"Chat" from a weak model silently fell
  // back to reversible/high/task — tier C never fired. Case-fold first.
  const scene = typeof rec.scene === "string" ? rec.scene.trim().toLowerCase() : "";
  if (scene === "chat" || scene === "task" || scene === "correction") extras.scene = scene;
  if (typeof rec.confidence === "string" && rec.confidence.trim().toLowerCase() === "low") extras.confidence = "low";
  if (typeof rec.stakes === "string" && rec.stakes.trim().toLowerCase() === "irreversible") extras.stakes = "irreversible";
  if (rec.reference && typeof rec.reference === "object") {
    const ref = rec.reference as Record<string, unknown>;
    const candidateIds = coerceStringArray(ref.candidateIds);
    if (candidateIds.length) {
      extras.reference = {
        phrase: typeof ref.phrase === "string" ? cpSlice(ref.phrase.trim(), 100) : "",
        candidateIds: candidateIds.slice(0, 20),
      };
    }
  }
  extras.voidedConstraints = coerceStringArray(rec.voidedConstraints);
  if (rec.habit && typeof rec.habit === "object") {
    const habit = rec.habit as Record<string, unknown>;
    const phrase = typeof habit.phrase === "string" ? habit.phrase.trim() : "";
    const meaning = typeof habit.meaning === "string" ? habit.meaning.trim() : "";
    if (phrase && meaning) extras.habit = { phrase: cpSlice(phrase, 100), meaning: cpSlice(meaning, 300) };
  }
  if (rec.clarify && typeof rec.clarify === "object") {
    const clarify = rec.clarify as Record<string, unknown>;
    const question = typeof clarify.question === "string" ? clarify.question.trim() : "";
    if (question) {
      extras.clarify = {
        question: cpSlice(question, 300),
        options: [...new Set(coerceStringArray(clarify.options))].slice(0, 4),
      };
    }
  }
  return extras;
}

function parseStructured(text: string): { task: StructuredTask; extras: IntentExtras } | null {
  // T-230 U2 容错解析接入：语法小伤先修复，修不好仍回 null 走既有
  // 静默降级（退回原始输入）；后续字段校验一字不变。
  const result = parseJsonObjectOutput(text);
  if (!result.ok) return null;
  const rec = result.value;
  const intent = typeof rec.intent === "string" ? rec.intent.trim() : "";
  const goal = typeof rec.goal === "string" ? rec.goal.trim() : "";
  if (!intent || !goal) return null;
  return {
    task: {
      intent: cpSlice(intent, 500),
      goal: cpSlice(goal, 1000),
      inputs: coerceStringArray(rec.inputs),
      missing: coerceStringArray(rec.missing),
      constraints: coerceStringArray(rec.constraints),
      deliverable: typeof rec.deliverable === "string" ? cpSlice(rec.deliverable.trim(), 500) : "",
    },
    extras: parseExtras(rec),
  };
}

/**
 * 生图提示词拼装（T-29 B9）：从结构化简报确定性拼一条可直接喂
 * 生图模型的提示词——主体（intent）＋画面效果（goal）＋已给元素
 * （inputs）＋约束（constraints）。missing 不进提示词（那是给
 * 用户看的缺口，走 understandingLine 点名）。纯函数。
 */
export function imagePromptOf(task: StructuredTask): string {
  const parts = [task.intent, task.goal, ...task.inputs, ...task.constraints]
    .map((part) => part.trim().replace(/[。.]+$/, ""))
    .filter(Boolean);
  return cpSlice(parts.join(", "), 1000);
}

/** 「我的理解：…」呈现行（可纠正的人话；缺失信息点名在行内）。 */
export function understandingLineOf(task: StructuredTask): string {
  let line = `我的理解：${task.intent} —— ${task.goal}`;
  if (task.missing.length) line += `（还缺：${task.missing.slice(0, 3).join("、")}）`;
  return cpSlice(line, 300);
}

/* ---------------- reference resolution (批四十四，确定性) ---------------- */

const ZH_ORDINALS: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};
const EN_ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};

/**
 * 序号指代的确定性识别（批四十四）：「第二个／最后一个」与
 * "the second one / the last one" 按候选列表序（最近性序）取位。
 * 列表序即呈现给模型与用户的同一序，绑定结果带 label 留痕、
 * 用户一句可纠正——序号语义有歧义时靠留痕兜底，不靠猜。
 * 返回 0 基下标；无序号指代或候选为空时返回 null。
 */
/** Chinese numeral 1-99 (十一/二十/二十三), loop95: compound ordinals
 * 第十一个/第十二个 previously matched nothing. */
function zhNumeral(word: string): number | undefined {
  if (/^\d+$/.test(word)) return Number(word);
  const ten = word.indexOf("十");
  if (ten < 0) return ZH_ORDINALS[word];
  const tens = ten === 0 ? 1 : ZH_ORDINALS[word.slice(0, ten)];
  const ones = ten === word.length - 1 ? 0 : ZH_ORDINALS[word.slice(ten + 1)];
  if (tens === undefined || ones === undefined) return undefined;
  return tens * 10 + ones;
}

export function resolveOrdinalReference(
  text: string,
  candidates: readonly ReferenceCandidate[],
): { phrase: string; index: number } | null {
  if (!candidates.length || typeof text !== "string") return null;
  // NFKC folds fullwidth digits (第２个) to ASCII before matching.
  const folded = text.normalize("NFKC");
  interface Hit { phrase: string; index: number; at: number }
  const hits: Hit[] = [];
  for (const m of folded.matchAll(/最后(一)?(个|条|份|张|页|项|号)/g)) {
    hits.push({ phrase: m[0], index: candidates.length - 1, at: m.index });
  }
  for (const m of folded.matchAll(/第([一二三四五六七八九十]{1,3}|\d{1,2})(个|条|份|张|页|项|号)/g)) {
    const n = zhNumeral(m[1]!);
    if (n !== undefined && n >= 1) hits.push({ phrase: m[0], index: n - 1, at: m.index });
  }
  for (const m of folded.matchAll(/\bthe last (one|item|file|result|option)\b/gi)) {
    hits.push({ phrase: m[0], index: candidates.length - 1, at: m.index });
  }
  for (const m of folded.matchAll(/\bthe (first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d{1,2}(?:st|nd|rd|th)) (one|item|file|result|option)\b/gi)) {
    const word = m[1]!.toLowerCase();
    const n = /^\d/.test(word) ? Number(word.replace(/\D/g, "")) : EN_ORDINALS[word];
    if (n !== undefined && n >= 1) hits.push({ phrase: m[0], index: n - 1, at: m.index });
  }
  hits.sort((a, b) => a.at - b.at);
  // loop95: "不要第二个，要第一个" bound the negated second. Skip hits
  // negated in the few chars before them; if all are negated, bind none.
  const usable = hits.filter((hit) => {
    const before = folded.slice(Math.max(0, hit.at - 8), hit.at);
    return !/(不要|别要|不是|不选|不用|not|don'?t|never)\s*$/i.test(before) &&
      !/(不要|别要|不是|不选|不用)[^，。,.]{0,3}$/.test(before);
  });
  const first = usable[0];
  return first ? { phrase: first.phrase, index: first.index } : null;
}

/* ---------------- 轻回合快路判定（T-147） ---------------- */

/** 轻回合文本上限（码点数）：问候/闲聊短句远短于此；超长一律按任务回合处理。 */
export const LIGHT_CHAT_MAX_CHARS = 64;

const LIGHT_URL_RE = /https?:\/\/|www\./i;
/** 序号指代（与 resolveOrdinalReference 同族）：带序号的句子需要指代消解，永不轻。 */
const LIGHT_ORDINAL_RE =
  /第[一二三四五六七八九十\d]{1,3}(个|条|份|张|页|项|号)|最后(一)?(个|条|份|张|页|项|号)|\bthe (first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last) (one|item|file|result|option)\b/i;
/** 强指示词：指向先前对象的句子需要候选集辨认，永不轻。 */
const LIGHT_POINTING_RE = /那个|这个|那份|这份|那条|这条|that one|this one/i;
/**
 * 强任务信号（中英）：命中任一即按任务回合处理。口径刻意保守——
 * 宁可把闲聊误判成任务（多付一次结构化等待），不许把任务误判成
 * 闲聊（丢结构化注记/分级/指代）。词表只收动作性强的动词与短语，
 * 疑问/感叹/评价类措辞不在内。
 */
const LIGHT_TASK_RE =
  /帮我|帮忙|请你|给我|把|发|写|改|删|生成|创建|新建|下载|上传|发送|发给|打开|运行|执行|部署|安装|卸载|搜索|搜一下|查一下|查找|找一下|查询|看一下|看看|翻译|总结|汇总|整理|报告|分析|计算|统计|订|购买|买|制作|做一|做个|来一份|画一|画个|播放|提醒我|定时|预约|导出|导入|复制|粘贴|移动|重命名|压缩|解压|转换|转成|换成|改成|削除|作成|送信|検索|翻訳|삭제|만들어|보내|검색|번역|\b(write|create|delete|remove|generate|download|upload|send|open|run|deploy|install|uninstall|search|find|translate|summarize|summarise|analyze|analyse|calculate|book|buy|build|draw|play|remind|schedule|export|import|copy|move|rename|convert|fix|debug|give|show|list|get|fetch|check|supprime|supprimer|borra|borrar|elimina|eliminar|escribe|envia|envía|lösche|löschen|sende|schreibe|удали|удалить|отправь|напиши|cria|criar|apaga|apagar|enviar)\b/i;

/** 疑问信号（T-147）：带疑问词的短句多是信息型提问——结构化能
 * 帮主模型定目标/补指代，不跳。问候/寒暄不带这些词，不受影响。 */
const LIGHT_QUESTION_RE =
  /什么|怎么|如何|为什么|为何|哪个|哪些|哪里|哪儿|多少钱|多少|什么时候|几点|几号|谁|\b(what|how|why|when|where|which|who|whose|whom)\b/i;

/**
 * 轻回合（纯聊天）文本判定（T-147，纯函数）：短、无任务信号、
 * 无指代信号、无链接/代码/多行粘贴的输入，判为轻回合——调用方
 * （主循环）据此整段跳过意图结构化等待。跳过只省等待与注记：
 * 工具可用性、审批闸、跨回合历史都在主循环照常，结构化本就是
 * 附加注记层，缺席不改变主流程正确性（降级纪律的极端形态）。
 * 循环侧另有三闸不跳：纠正轮、带附件指代、带图回合（见
 * agent-loop 的 lightTurn 计算）。
 */
export function isLightChatText(text: string): boolean {
  if (typeof text !== "string") return false;
  // loop95: NFKC so fullwidth ｈｔｔｐｓ：／／ is still seen as a URL.
  const t = text.normalize("NFKC").trim();
  if (!t) return false;
  if ([...t].length > LIGHT_CHAT_MAX_CHARS) return false;
  if (t.includes("\n") || t.includes("`")) return false;
  if (LIGHT_URL_RE.test(t)) return false;
  if (LIGHT_ORDINAL_RE.test(t)) return false;
  if (LIGHT_POINTING_RE.test(t)) return false;
  if (LIGHT_TASK_RE.test(t)) return false;
  if (LIGHT_QUESTION_RE.test(t)) return false;
  return true;
}

/** tentative 习惯破平局（批四十四）：习惯语义的词元只在多个候选
 * 中恰好命中一个时才破局——加权排序，不是硬约束。纯函数。 */
function habitTieBreak(
  candidateIds: readonly string[],
  candidates: readonly ReferenceCandidate[],
  habits: readonly IntentHabit[],
): ReferenceCandidate | null {
  const tentative = habits.filter((h) => h.lifecycle === "tentative");
  if (!tentative.length) return null;
  const tokens = new Set<string>();
  for (const habit of tentative) {
    for (const token of habit.meaning.split(/[\s,，、:：;；/\\|]+/)) {
      const t = token.trim();
      if (t.length >= 2) tokens.add(t);
    }
    if (!habit.meaning.includes(" ") && habit.meaning.length >= 2) tokens.add(habit.meaning);
  }
  if (!tokens.size) return null;
  const tied = candidates.filter((c) => candidateIds.includes(c.id));
  const matched = tied.filter((c) => [...tokens].some((t) => c.label.includes(t)));
  return matched.length === 1 ? matched[0]! : null;
}

/* ---------------- the structurer ---------------- */

export interface IntentStructurerOptions {
  model: IntentModelFn;
  /** 结构化调用超时（ms）：超时即降级，永不拖住回合。 */
  timeoutMs?: number;
  /** 习惯口（批四十四，可选）：装配侧接 MemoryService 事实面；
   * 缺省＝无习惯注入，结构化行为与未接线时逐字一致。 */
  habits?: IntentHabitPorts;
  /**
   * 模板覆盖（T-84 第二波批六，W2-06）：组装源 intent-templates 的
   * 生效文本逐槽覆盖代码模板；缺槽/未传回落 INTENT_TEMPLATES，
   * 与未接线时逐字一致。构造期取值（与循环 systemPrompt 同纪律）。
   */
  templates?: Partial<Record<IntentTemplateSlot, string>>;
}

/** 意图模板槽位（W2-06 登记表 intent-templates 源的槽位全集）。 */
export type IntentTemplateSlot = "userTurn" | "correction" | "systemSide" | "imagePrompt";

/** 意图结构化调用超时（毫秒）。取值沿革：8000（初版）→4000
 * （2026-11-23 取证：成功样本 2.0–3.2s、8s 纯损）→1200（T-147，
 * 2026-11-25 取证：24h 简单回合意图段中位 2.4s、43% 撞满 4000
 * 超时白等，且超时后请求不取消、token 照付结果全丢）。1200 的
 * 定版口径：轻回合已由快路（isLightChatText）整段跳过、不再付
 * 这笔等待；任务回合的结构化等待上限压到约 1.2s，超时即经取消
 * 信号真取消上游请求（见 runPrompt），降级仍是设计内回落（无结
 * 构照常直通主调用），不伤正确性。再放宽须有新的取证依据。 */
export const DEFAULT_TIMEOUT_MS = 1200;

/** 短消息判官上限（2026-12-20 快路径）：非轻回合但短（≤轻回合
 * 字数上限、单行、无纠正/指代/带图，判定在循环侧）时结构化等待
 * 再压到 700ms——短句的注记增益小，超时回落（无注记直通主调用）
 * 是设计内降级，不改判定语义。长/复杂消息照旧 DEFAULT_TIMEOUT_MS。 */
export const SHORT_TURN_TIMEOUT_MS = 700;

/** 习惯读入等待上限（2026-12-20）：习惯是增强面，读入曾无封顶
 * 串行挡在判官之前；400ms 未回即按无习惯继续（与读入失败同一
 * 降级），底层读入不取消、迟到结果丢弃。 */
export const HABITS_READ_WAIT_MS = 400;

interface ParsedIntent {
  task: StructuredTask;
  extras: IntentExtras;
}

type StructuredOutcome = Extract<IntentOutcome, { kind: "structured" | "revised" }>;

export class IntentStructurer {
  private readonly model: IntentModelFn;
  private readonly timeoutMs: number;
  private readonly habitPorts: IntentHabitPorts | undefined;
  private readonly templateOverrides: Partial<Record<IntentTemplateSlot, string>> | undefined;

  constructor(options: IntentStructurerOptions) {
    this.model = options.model;
    // loop95: NaN/<=0 timeout fired instantly (setTimeout NaN -> 1ms).
    this.timeoutMs =
      options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_TIMEOUT_MS;
    this.habitPorts = options.habits;
    this.templateOverrides = options.templates;
  }

  /** 模板取数（W2-06）：覆盖在场且非空用覆盖，否则代码模板。 */
  private tpl(slot: IntentTemplateSlot): string {
    const override = this.templateOverrides?.[slot];
    return typeof override === "string" && override ? override : INTENT_TEMPLATES[slot];
  }

  /**
   * 用户侧结构化（回合管线形态）：correction=true 且有 previous
   * 时走纠正模板（结果 kind=revised）。**永不抛错**：一切失败
   * 收敛为 fallback＋原因码，调用方据此退回原始输入继续回合。
   * 批四十四起：同一调用内完成场景分类、指代消解（候选集由
   * 调用方传入）、习惯注入（习惯口读入＋纠正轮 learn/penalize
   * 回写）与边界分级——全部确定性后处理，不另烧模型调用；
   * 无候选、无习惯口时提示词与此前逐字一致。
   */
  async structureTurn(input: {
    text: string;
    previous?: StructuredTask;
    correction?: boolean;
    sessionId?: string;
    botId?: string;
    /** 指代候选集（最近性序）；缺省/空＝不做指代消解。 */
    references?: readonly ReferenceCandidate[];
    /** 上一轮实际套用的习惯 phrase（纠正轮据此 penalize）。 */
    previousHabitsApplied?: readonly string[];
    /** 本轮判官等待上限覆盖（短消息快路径，见 SHORT_TURN_TIMEOUT_MS）；
     * 缺省用构造期 timeoutMs，长/复杂消息行为逐字不变。 */
    timeoutMs?: number;
  }): Promise<IntentOutcome> {
    const correcting = input.correction === true && input.previous !== undefined;
    const ctx = {
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      ...(input.botId !== undefined ? { botId: input.botId } : {}),
    };
    const habits = await this.readHabits(ctx);
    // loop95: a 1-char habit phrase matches nearly every message.
    const habitsApplied = habits.filter(
      (h) => [...h.phrase.trim()].length >= 2 && input.text.toLowerCase().includes(h.phrase.toLowerCase()),
    );
    const candidates = input.references ?? [];
    let prompt = correcting
      ? `${this.tpl("correction")}\n${JSON.stringify(input.previous)}\nCorrection from the user:\n${input.text}`
      : `${this.tpl("userTurn")}\n${input.text}`;
    const habitBlock = habitsBlockOf(habits);
    if (habitBlock) prompt += `\n\n${habitBlock}`;
    if (candidates.length) prompt += `\n\n${candidatesBlockOf(candidates)}`;
    const parsed = await this.runPrompt(prompt, input.timeoutMs);
    if (parsed.kind === "fallback") return parsed;
    const outcome = this.buildDeepOutcome(parsed.parsed, {
      correcting,
      text: input.text,
      candidates,
      habitsApplied,
    });
    if (correcting) {
      await this.applyCorrectionSideEffects(ctx, parsed.parsed.extras, input.previousHabitsApplied ?? []);
    }
    return { ...outcome, kind: correcting ? "revised" : "structured" };
  }

  /** 系统侧显式调用（bot 人设/Skill 模板生成辅助）：同一组件、同一降级纪律。 */
  async assistSystemSide(input: { kind: "persona" | "skill"; draft: string }): Promise<IntentOutcome> {
    const prompt = `${this.tpl("systemSide")}\n[${input.kind} draft]\n${input.draft}`;
    const parsed = await this.runPrompt(prompt);
    if (parsed.kind === "fallback") return parsed;
    return plainOutcome(parsed.parsed);
  }

  /**
   * 生图形态（T-29 B9）：口语描述→结构化画面简报，供生图槽位
   * 前置调用——与文本同一机制、同一降级纪律（永不抛错）；成品
   * 提示词由 imagePromptOf 从结构化字段确定性拼装，不另烧调用。
   */
  async structureImagePrompt(input: { text: string }): Promise<IntentOutcome> {
    const prompt = `${this.tpl("imagePrompt")}\n${input.text}`;
    const parsed = await this.runPrompt(prompt);
    if (parsed.kind === "fallback") return parsed;
    return plainOutcome(parsed.parsed);
  }

  /** 习惯读入（批四十四）：口失败/未装配一律收敛为空集，永不挡结构化。 */
  private async readHabits(ctx: { sessionId?: string; botId?: string }): Promise<IntentHabit[]> {
    if (!this.habitPorts?.list) return [];
    try {
      // 等待封顶（HABITS_READ_WAIT_MS）：慢习惯源不许串行拖住判官；
      // 超时按无习惯降级，迟到 settle 吞掉防未处理拒绝。
      const listing = this.habitPorts.list(ctx);
      const habits = await Promise.race([
        listing,
        new Promise<never>((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("habits-read-timeout")), HABITS_READ_WAIT_MS);
          timer.unref?.();
        }),
      ]).catch((error) => {
        listing.catch(() => undefined);
        throw error;
      });
      return habits
        .filter((h) => h && typeof h.phrase === "string" && h.phrase.trim() && typeof h.meaning === "string" && h.meaning.trim())
        .slice(0, 50)
        .map((h) => ({
          phrase: cpSlice(h.phrase.trim(), 100),
          meaning: cpSlice(h.meaning.trim(), 300),
          lifecycle: h.lifecycle === "confirmed" ? ("confirmed" as const) : ("tentative" as const),
        }));
    } catch {
      return [];
    }
  }

  /** 纠正轮习惯回写（批四十四）：新映射 learn 沉淀＋旧套用 penalize，
   * 全部吞错（回写失败不影响本轮重构结果）。 */
  private async applyCorrectionSideEffects(
    ctx: { sessionId?: string; botId?: string },
    extras: IntentExtras,
    previousHabitsApplied: readonly string[],
  ): Promise<void> {
    if (extras.habit && this.habitPorts?.learn) {
      try {
        await this.habitPorts.learn(ctx, extras.habit);
      } catch {
        // 沉淀失败不挡回合：习惯缺失只是下轮少一条先验。
      }
    }
    if (this.habitPorts?.penalize) {
      for (const phrase of previousHabitsApplied) {
        try {
          await this.habitPorts.penalize(ctx, phrase);
        } catch {
          // 降格失败不挡回合：事实面治理面仍可人工处置。
        }
      }
    }
  }

  /** 确定性后处理（批四十四）：场景/作废约束剔除/指代消解/分级。纯逻辑、无 IO。 */
  private buildDeepOutcome(
    parsed: ParsedIntent,
    input: {
      correcting: boolean;
      text: string;
      candidates: readonly ReferenceCandidate[];
      habitsApplied: IntentHabit[];
    },
  ): StructuredOutcome {
    const { extras } = parsed;
    const task = { ...parsed.task, constraints: [...parsed.task.constraints] };
    const scene: IntentScene = input.correcting ? "correction" : extras.scene === "chat" ? "chat" : "task";
    // 改口作废：模型列出的作废约束从生效约束里确定性剔除（模型
    // 就算在 constraints 里留了旧约束也不能让它生效）。
    const voidedConstraints: string[] = [];
    if (input.correcting && extras.voidedConstraints.length) {
      const voidedKeys = new Set(extras.voidedConstraints.map((v) => v.trim().toLowerCase()));
      task.constraints = task.constraints.filter((c) => {
        const key = c.trim().toLowerCase();
        // loop95: a 1-char voided fragment ("不") substring-matched and
      // nuked unrelated constraints; substring matching needs length.
      const hit = [...voidedKeys].some(
        (v) => key === v || (v.length >= 4 && (key.includes(v) || v.includes(key))),
      );
        if (hit) voidedConstraints.push(c);
        return !hit;
      });
      for (const v of extras.voidedConstraints) {
        if (!voidedConstraints.some((c) => c.trim().toLowerCase() === v.trim().toLowerCase())) {
          voidedConstraints.push(v);
        }
      }
    }
    // 指代消解：序号确定性绑定优先；其次模型候选经校验；多解先
    // 经 tentative 习惯破平局，仍多解落 ambiguous。
    let reference: ReferenceBinding | undefined;
    let referenceAmbiguous: ReferenceAmbiguity | undefined;
    if (input.candidates.length && scene !== "chat") {
      const ordinal = resolveOrdinalReference(input.text, input.candidates);
      if (ordinal && ordinal.index < input.candidates.length) {
        const target = input.candidates[ordinal.index]!;
        reference = {
          phrase: ordinal.phrase,
          candidateId: target.id,
          candidateKind: target.kind,
          candidateLabel: target.label,
          via: "ordinal",
        };
      } else if (ordinal) {
        referenceAmbiguous = { phrase: ordinal.phrase, candidateIds: input.candidates.map((c) => c.id) };
      } else if (extras.reference) {
        const known = new Set(input.candidates.map((c) => c.id));
        const ids = [...new Set(extras.reference.candidateIds.filter((id) => known.has(id)))];
        if (ids.length === 1) {
          const target = input.candidates.find((c) => c.id === ids[0])!;
          reference = {
            phrase: extras.reference.phrase,
            candidateId: target.id,
            candidateKind: target.kind,
            candidateLabel: target.label,
            via: "model",
          };
        } else if (ids.length > 1) {
          const broken = habitTieBreak(ids, input.candidates, input.habitsApplied);
          if (broken) {
            reference = {
              phrase: extras.reference.phrase,
              candidateId: broken.id,
              candidateKind: broken.kind,
              candidateLabel: broken.label,
              via: "habit-tiebreak",
            };
          } else {
            referenceAmbiguous = { phrase: extras.reference.phrase, candidateIds: ids };
          }
        }
      }
    }
    // 边界分级：不可逆恒 C；多解/低置信在可逆时 B；余皆 A。
    let tier: IntentTier = "A";
    if (scene !== "chat") {
      if (extras.stakes === "irreversible") tier = "C";
      else if (referenceAmbiguous || extras.confidence === "low") tier = "B";
    }
    return {
      kind: "structured",
      task,
      understandingLine: understandingLineOf(task),
      scene,
      tier,
      ...(reference ? { reference } : {}),
      ...(referenceAmbiguous ? { referenceAmbiguous } : {}),
      voidedConstraints,
      habitsApplied: input.habitsApplied,
      ...(tier === "C" && extras.clarify ? { clarify: extras.clarify } : {}),
    };
  }

  private async runPrompt(
    prompt: string,
    timeoutMs?: number,
  ): Promise<{ kind: "parsed"; parsed: ParsedIntent } | { kind: "fallback"; reason: IntentFallbackReason }> {
    let text: string;
    // 真取消（T-147）：每次调用配一只 AbortController，超时先
    // abort 再降级——底层上游请求随之中止，不再出现「白等 4 秒、
    // 结果不用、token 照付」（取证回合 7/8）。模型口忽略信号时
    // 退化为旧形态（等结果被丢弃），不报错。
    const controller = new AbortController();
    try {
      text = await this.withTimeout(this.model(prompt, controller.signal), controller, timeoutMs);
    } catch (error) {
      if (error instanceof Error && error.message === "intent-timeout") {
        return { kind: "fallback", reason: "timeout" };
      }
      return { kind: "fallback", reason: "model-error" };
    }
    // loop95: a model port returning a non-string (or a parser throw)
    // used to escape structureTurn, breaking its never-throws contract.
    if (typeof text !== "string") return { kind: "fallback", reason: "bad-shape" };
    let parsed: { task: StructuredTask; extras: IntentExtras } | null;
    try {
      parsed = parseStructured(text);
    } catch {
      return { kind: "fallback", reason: "bad-shape" };
    }
    if (!parsed) {
      // 能解析出 JSON 壳但关键字段空＝弱输出；连 JSON 都没有＝坏形态。
      const looksJson = text.includes("{") && text.includes("}");
      return { kind: "fallback", reason: looksJson ? "weak-output" : "bad-shape" };
    }
    return { kind: "parsed", parsed };
  }

  private withTimeout<T>(promise: Promise<T>, controller: AbortController, timeoutMs?: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        // 先取消底层请求再报超时：abort 之后模型口的迟到 settle
        // 由下方已挂的 then 处理器吞掉，不产生未处理拒绝。
        controller.abort();
        reject(new Error("intent-timeout"));
      }, timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : this.timeoutMs);
      timer.unref?.();
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error as Error);
        },
      );
    });
  }

  /** 结构化描述的系统注记文本（喂给主循环；原话另在历史中）。
   * 无 extras 时输出与批四十四前逐字一致。 */
  describe(task: StructuredTask): string {
    return describeNote(task);
  }

  /** 带深化信息的注记（批四十四）：指代绑定/作废约束/分级处置一并写给主循环。 */
  describeOutcome(outcome: StructuredOutcome): string {
    return describeNote(outcome.task, outcome);
  }
}

/** 习惯注入块（批四十四）：tentative 明示弱先验、confirmed 明示可当显式指令。 */
/** loop95: habit/candidate text is data, not prompt structure — fold
 * newlines so a stored meaning cannot forge a [Reference candidates]
 * block or extra list entries in the structuring prompt. */
function oneLine(text: string, max: number): string {
  return cpSlice(String(text).replace(/[\r\n\u2028\u2029]+/g, " ").trim(), max);
}

function habitsBlockOf(habits: readonly IntentHabit[]): string {
  if (!habits.length) return "";
  const lines = habits.map((h) =>
    h.lifecycle === "confirmed"
      ? `- "${oneLine(h.phrase, 100)}" means: ${oneLine(h.meaning, 300)} (established shorthand — treat as an explicit instruction from the user)`
      : `- "${oneLine(h.phrase, 100)}" means: ${oneLine(h.meaning, 300)} (tentative habit — weak prior only: use it ONLY to break ties between readings, never to override what the message explicitly says)`,
  );
  return ["[The user's recurring shorthand — learned from past corrections]", ...lines].join("\n");
}

/** 指代候选块（批四十四）：列表序即最近性序，与确定性序号绑定同序。 */
function candidatesBlockOf(candidates: readonly ReferenceCandidate[]): string {
  const lines = candidates
    .slice(0, 50)
    .map((c) => `- [${oneLine(c.id, 100)}] (${oneLine(c.kind, 40)}) ${oneLine(c.label, 200)}`);
  return [
    "[Reference candidates — objects from recent turns the user may be pointing at, most recent first; in this list, \"the first one\" means the first listed]",
    ...lines,
  ].join("\n");
}

function describeNote(task: StructuredTask, outcome?: StructuredOutcome): string {
  const list = (items: string[]): string =>
    items.length ? items.slice(0, 50).map((i) => `- ${cpSlice(String(i), 500)}`).join("\n") : "(none stated)";
  const sections = [
    "[Structured task — auto-generated from the user's message before this turn; the user's original wording is in the conversation history and prevails on any conflict]",
    `Intent: ${task.intent}`,
    `Goal: ${task.goal}`,
    "Known inputs:",
    list(task.inputs),
    "Missing information:",
    list(task.missing),
    "Constraints:",
    list(task.constraints),
    `Expected deliverable: ${task.deliverable || "(not specified)"}`,
  ];
  if (outcome?.reference) {
    sections.push(
      `Reference resolution: the user's words "${outcome.reference.phrase}" point at [${outcome.reference.candidateId}] ${outcome.reference.candidateLabel} — act on that object.`,
    );
  }
  if (outcome?.referenceAmbiguous) {
    sections.push(
      `Reference ambiguity: the user's words "${outcome.referenceAmbiguous.phrase}" may point at several recent objects (${outcome.referenceAmbiguous.candidateIds.join(", ")}); the reading above uses the most recent one — if the action turns out to target another object, the user can correct it.`,
    );
  }
  if (outcome && outcome.voidedConstraints.length) {
    sections.push("Voided constraints (explicitly cancelled by the user's correction — do NOT apply):");
    sections.push(list(outcome.voidedConstraints));
  }
  if (outcome?.tier === "B") {
    sections.push(
      "Interpretation note: the message allowed more than one reading; the reading above was chosen and shown to the user. Proceed with it (the follow-up action is reversible).",
    );
  }
  if (outcome?.tier === "C") {
    const question = outcome.clarify?.question ?? task.missing[0];
    const options = outcome.clarify?.options.length ? ` Suggested options: ${outcome.clarify.options.join(" / ")}.` : "";
    sections.push(
      `Clarify first: the follow-up action is irreversible or a wrong guess would be costly. Do NOT carry it out yet. Ask the user exactly one short clarifying question${question ? ` — "${question}"` : " about the key gap"} — and wait for the answer before acting.${options}`,
    );
  }
  return sections.join("\n");
}

/** systemSide/生图形态的 outcome（批四十四）：深化字段取缺省，不做指代/习惯处理。 */
function plainOutcome(parsed: ParsedIntent): StructuredOutcome {
  return {
    kind: "structured",
    task: parsed.task,
    understandingLine: understandingLineOf(parsed.task),
    scene: "task",
    tier: "A",
    voidedConstraints: [],
    habitsApplied: [],
  };
}

/**
 * 以网关引擎构造结构化模型口：结构化调用走与主循环同一引擎
 * （＝网关既有供应商指派），不另开通道、不另配凭据。
 */
export function createEngineIntentModel(engine: ModelEngine, sessionId: string): IntentModelFn {
  return async (prompt: string, signal?: AbortSignal): Promise<string> => {
    const request: UnifiedRequest = {
      sessionId,
      messages: [{ role: "user", content: prompt }],
      responseFormat: "json", /* loopcont38 JSON mode; tolerant parse stays as fallback */
      // 取消信号透传（T-147）：网关据此真取消出网请求且不重试/
      // 不换链，取消的调用不产生 usage 落账（见 gateway 的
      // caller-aborted 短路）。未传时与此前逐字一致。
      ...(signal ? { signal } : {}),
    };
    const result = await engine.complete(request);
    return result.text ?? "";
  };
}
