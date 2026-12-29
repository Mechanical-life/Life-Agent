// Token 估算真尺（T-230 U3）：分段估算替代旧 chars/3 一把尺。
// 旧尺对中文系统性低估约 3 倍（中文 1 字≈1 token，chars/3 只记
// 1/3），压缩触发、种子裁剪、钱顶预检、出网预检全建在错尺上：
// 真实窗口先于估算阈值被打爆、上游报错收场。本模块是全仓唯一
// 估算口径（kernel 循环 / gateway 预算预检 / ollama 出网预检三处
// 同源），漏改一处即口径分裂。
//
// 选型裁定（2026-12-09 调研）：不内嵌 BPE 词表——o200k 单套约
// 1.1MB gzip 只对一家精确，对中文模型高估 14–66%、对无公开
// tokenizer 的家误差不可预测，且突破零依赖红线实质。分段估算把
// 系统性低估的来源逐项堵上（CJK、代码/JSON、不透明长串、
// emoji、图片、工具定义、system），剩余随机误差由循环侧 usage
// 回读锚定吸收（见 agent-loop 的 estimateScale）。
//
// 系数依据（宁高估勿低估，误差方向以安全侧为准）：
// - CJK（汉字/假名/谚文/全角）：1.0 token/字。中文模型实测
//   0.6–0.9/字（官方口径 0.6）、o200k 约 1.0–1.05/汉字；
//   tokenizer-class=cjk-aware 时 0.70（2026-12-09 实打校准：
//   0.85 对 DeepSeek/Claude 中文样本高估约 46–50%，0.70 落到
//   约 +20–24%，仍在官方 0.6–0.625 之上；Qwen 上界 0.9 的
//   低估风险靠 usage 锚定与阈值 40% 边距吸收）。cl100k 中文
//   约 1.3–1.47/字仍可能低估，靠锚定吸收。
// - 拉丁散文：chars/3.5（与厂商官方 3.5 chars/token 口径对齐，
//   比通行 chars/4 保守约 14%）。
// - 代码/JSON：chars/2.8（实测代码 2.8–3.21、JSON 2.10–2.64
//   chars/token，用 3.5 会低估 20–40%）。
// - 不透明长串（base64/UUID/URL/路径等无空格长 run）：chars/2.2。
// - emoji：3 token/码点（含 ZWJ 序列组成码点逐个计；双家复核
//   采纳——mixed 样本对 Claude 低估 28%，emoji/重音段是主因）。
// - 拉丁扩展（重音字母 À–ɏ）：1.0 token/字（BPE 里多为单 token，
//   按散文 chars/3.5 计系统性低估）。
// - 图片：1280/图（各家 1024×1024 落在 765–1369、默认桶约
//   1120；高清截图上界更高，靠锚定与阈值边距吸收）。旧口径
//   imageRefs 计 0 是系统性低估源之一。
// - 框架开销：+4 token/消息、工具定义每件 +8（消息框架与工具
//   声明的线协议开销，量级取通行口径）。
import type { TokenizerClass } from "./capabilities.js";
import type { UnifiedMessage, UnifiedRequest, UnifiedToolDef } from "./types.js";

export type { TokenizerClass };

export interface EstimateOptions {
  /** token 口径类别（能力证据派生）；缺席/unknown 按保守口径。 */
  tokenizerClass?: TokenizerClass;
  /**
   * 每图固定额覆写。缺省 IMAGE_TOKENS_PER_REF。适配器实际不发图
   * 的轨可传 0——预检只量真会出网的量，不为没发的图拒单
   * （ollama 自 U4 第二段真发图，已改回缺省额）。
   */
  imageTokensPerRef?: number;
}

export const IMAGE_TOKENS_PER_REF = 1280;
/** mention-only 模式只发文本注记，不发图：按注记量级计。 */
const IMAGE_MENTION_TOKENS = 16;
const MESSAGE_OVERHEAD_TOKENS = 4;
const TOOL_DEF_OVERHEAD_TOKENS = 8;

const CJK_RATE = 1.0;
const CJK_RATE_AWARE = 0.7;
const LATIN_DIVISOR = 3.5;
const CODE_DIVISOR = 2.8;
const OPAQUE_DIVISOR = 2.2;
const EMOJI_RATE = 3;
const LATIN_EXT_RATE = 1.0;

/** CJK 段判定（汉字/假名/谚文/全角/CJK 标点/扩展区）。 */
function isCjk(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x11ff) || // 谚文字母
    (cp >= 0x2e80 && cp <= 0x9fff) || // 部首/假名/汉字
    (cp >= 0xa960 && cp <= 0xa97f) || // 谚文字母扩展
    (cp >= 0xac00 && cp <= 0xd7a3) || // 谚文音节
    (cp >= 0xf900 && cp <= 0xfaff) || // 兼容汉字
    (cp >= 0xfe30 && cp <= 0xfe4f) || // CJK 兼容形式
    (cp >= 0xff00 && cp <= 0xff60) || // 全角
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x20000 && cp <= 0x2fa1f) // 扩展 B 及以后
  );
}

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

function isEmoji(cp: number, ch: string): boolean {
  if (cp === 0x200d || cp === 0xfe0f) return true; // ZWJ / VS16 组成码点
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return true; // 区域指示符（旗帜）
  if (cp < 0x2000) return false; // 快速路径：ASCII/拉丁扩展不可能是 emoji
  return PICTOGRAPHIC.test(ch);
}

/**
 * 一段文本的 token 估算（分段口径）。code=true 时拉丁段按代码/
 * JSON 密度计（工具定义、toolCalls 序列化、围栏代码块）。
 */
function ceilEstimate(value: number): number {
  // 分段率累加的浮点尾差（如 0.85×100000）不许把整数估算抬高 1。
  return Math.ceil(value - 1e-9);
}

export function estimateTextTokens(text: string, options: EstimateOptions = {}): number {
  return ceilEstimate(estimateTextRaw(text, options, false));
}

/** JSON/代码文本估算（拉丁段按代码密度）。 */
export function estimateCodeTokens(text: string, options: EstimateOptions = {}): number {
  return ceilEstimate(estimateTextRaw(text, options, true));
}

function estimateTextRaw(text: string, options: EstimateOptions, code: boolean): number {
  if (typeof text !== "string") {
    throw new TypeError("estimateTextTokens: text must be a string");
  }
  if (!text) return 0;
  const cjkRate = options.tokenizerClass === "cjk-aware" ? CJK_RATE_AWARE : CJK_RATE;
  // JSON 形正文（工具结果常见）：整段按代码密度。只认 {" / [{
  // 开头，散文与 [context-summary] 类标记不误伤。
  const jsonShaped = /^\s*(\{"|\[\{)/.test(text);
  // 先计数再乘率：逐字累加小数率会在长文本上漂移出浮点尾差，
  // 把本应整数的估算抬高 1（100k 汉字 ×0.85 实测）。
  let cjkCount = 0;
  let emojiCount = 0;
  let latinExtCount = 0;
  let proseChars = 0;
  let codeChars = 0;
  let opaqueChars = 0;
  // 围栏代码块分段：``` 内的拉丁段按代码密度。split 后奇数下标
  // 为围栏内（未闭合围栏的尾段同样按代码计，保守侧）。
  const segments = code ? [text] : text.split("```");
  for (let s = 0; s < segments.length; s++) {
    const segment = segments[s]!;
    const inFence = code || jsonShaped || s % 2 === 1;
    // 按空白切 chunk 判不透明长串；空白本身计入拉丁段（BPE 里
    // 空格多与后词合并，chars/3.5 已含此口径）。
    for (const chunk of segment.split(/(\s+)/)) {
      if (!chunk) continue;
      // 前缀散文＋无空格 JSON 大 chunk（工具结果常见形态）：含
      // JSON 结构标点的长 chunk 按代码密度计，不误判不透明串
      // （chars/2.2 对 JSON 高估约三成，2026-12-09 实打定位）。
      // base64/UUID/URL 不含花括号与 `":`，不误伤。
      const jsonChunk =
        !inFence &&
        chunk.length >= 32 &&
        (/[{}]/.test(chunk) || chunk.includes('":'));
      const opaque =
        !inFence &&
        !jsonChunk &&
        chunk.length >= 32 &&
        /[0-9/]/.test(chunk) &&
        /^[\x21-\x7e]+$/.test(chunk);
      for (const ch of chunk) {
        const cp = ch.codePointAt(0)!;
        if (isCjk(cp)) cjkCount++;
        else if (isEmoji(cp, ch)) emojiCount++;
        else if (cp >= 0xc0 && cp <= 0x24f) latinExtCount++;
        else if (inFence || jsonChunk) codeChars++;
        else if (opaque) opaqueChars++;
        else proseChars++;
      }
    }
  }
  return (
    cjkCount * cjkRate +
    emojiCount * EMOJI_RATE +
    latinExtCount * LATIN_EXT_RATE +
    proseChars / LATIN_DIVISOR +
    codeChars / CODE_DIVISOR +
    opaqueChars / OPAQUE_DIVISOR
  );
}

/**
 * 消息列估算：正文＋reasoning＋思考块（摘要文本＋签名按不透明串）
 * ＋toolCalls 序列化（代码密度）＋图片固定额＋每消息框架开销。
 * system 消息同口径计入（旧口径不计 system 是低估源之一；调用方
 * 传历史列时不含 system，传组装列时含——量的是实际出网量）。
 */
export function estimateMessagesTokens(
  messages: readonly UnifiedMessage[],
  options: EstimateOptions = {},
): number {
  const imageRate = options.imageTokensPerRef ?? IMAGE_TOKENS_PER_REF;
  // NaN/负/无穷图额原样进总账：NaN 让预算预检比较全 false
  // （fail-open）、负额凭空抵扣正文——构造口径响亮拒。
  if (!Number.isFinite(imageRate) || imageRate < 0) {
    throw new TypeError("estimateMessagesTokens: imageTokensPerRef must be finite and >= 0");
  }
  if (!Array.isArray(messages)) {
    throw new TypeError("estimateMessagesTokens: messages must be an array");
  }
  let total = 0;
  for (const message of messages) {
    if (!message || typeof message !== "object" || typeof message.content !== "string") {
      throw new TypeError("estimateMessagesTokens: each message needs string content");
    }
    total += MESSAGE_OVERHEAD_TOKENS;
    total += estimateTextRaw(message.content, options, false);
    if (message.reasoningContent) {
      total += estimateTextRaw(message.reasoningContent, options, false);
    }
    for (const block of message.thinkingBlocks ?? []) {
      if (!block || typeof block !== "object") {
        throw new TypeError("estimateMessagesTokens: thinkingBlocks entries must be objects");
      }
      if (block.text) total += estimateTextRaw(block.text, options, false);
      const opaque = block.signature ?? block.redactedData;
      if (opaque) {
        if (typeof opaque !== "string") {
          throw new TypeError("estimateMessagesTokens: thinking signature must be a string");
        }
        total += opaque.length / OPAQUE_DIVISOR;
      }
    }
    if (message.toolCalls?.length) {
      total += estimateTextRaw(JSON.stringify(message.toolCalls), options, true);
    }
    // U4：contentBlocks 图片块与 imageRefs 同额计入；防双计口径
    // ——按 ref 去重取并集（同一张图两面登记只计一份，不同图
    // 各计一份）。text 块不另计（content 已是其文本投影）。
    const imageRefSet = new Set<string>(message.imageRefs ?? []);
    for (const block of message.contentBlocks ?? []) {
      if (block.type === "image-ref") imageRefSet.add(block.ref);
    }
    if (imageRefSet.size) {
      total +=
        imageRefSet.size *
        (message.imageInputMode === "mention-only" ? IMAGE_MENTION_TOKENS : imageRate);
    }
  }
  return ceilEstimate(total);
}

/** 工具定义估算：序列化按代码密度＋每件声明开销。 */
export function estimateToolDefsTokens(
  defs: readonly UnifiedToolDef[],
  options: EstimateOptions = {},
): number {
  if (!Array.isArray(defs)) {
    throw new TypeError("estimateToolDefsTokens: defs must be an array");
  }
  if (!defs.length) return 0;
  let serialized: string;
  try {
    serialized = JSON.stringify(defs);
  } catch {
    throw new TypeError("estimateToolDefsTokens: defs are not JSON-serializable");
  }
  return ceilEstimate(
    estimateTextRaw(serialized, options, true) +
      defs.length * TOOL_DEF_OVERHEAD_TOKENS,
  );
}

/** 整请求估算（消息＋工具定义）：预算预检与出网预检共用口径。 */
export function estimateRequestTokens(
  request: UnifiedRequest,
  options: EstimateOptions = {},
): number {
  if (!request || typeof request !== "object") {
    throw new TypeError("estimateRequestTokens: request must be an object");
  }
  const total =
    estimateMessagesTokens(request.messages, options) +
    (request.tools?.length ? estimateToolDefsTokens(request.tools, options) : 0);
  return Math.max(1, total);
}

/** 窗口未知时的保守缺省（设计稿 §2.2）：不许猜大。 */
export const DEFAULT_CONTEXT_WINDOW_TOKENS = 32_000;
/** 历史压缩阈值封顶（limits1 已退役）：曾以 320k 作摘要调用的
 * 安全界——被压转录整段喂回同一模型做摘要。limits1 起摘要分块
 * 串行+层级合并，摘要调用自身不再整段吞转录，封顶失去理由；
 * 大窗口（1M）阈值按窗口派生全量。常量保留仅供旧引用兼容，
 * deriveMaxHistoryTokens 不再使用它。 */
export const MAX_HISTORY_TOKENS_CAP = 320_000;
/** 压缩阈值下限：极小窗口不退化成每步压缩。 */
export const MAX_HISTORY_TOKENS_FLOOR = 2_000;

/**
 * 压缩阈值窗口派生（设计稿 §2.2；limits1 去 320k 封顶）：
 * window × 0.6。0.6 给 system＋工具定义＋动态块＋输出预留留出
 * 40% 边距，吸收估算残余误差；窗口未知按 32k 保守值派生
 * （19,200）。用户 pct/显式阈值在 run 级覆盖本派生（agent-loop）。
 */
export function deriveMaxHistoryTokens(contextWindowTokens: number | undefined): number {
  const window =
    contextWindowTokens !== undefined &&
    Number.isFinite(contextWindowTokens) &&
    contextWindowTokens > 0
      ? contextWindowTokens
      : DEFAULT_CONTEXT_WINDOW_TOKENS;
  // 原下限 2000 在 window<3333 时反超 0.6 派生、window<2000
  // 时反超窗口本身，压缩永不在溢出前触发——极小窗口按派生
  // 值走（安全侧多压），下限常量保留仅供旧引用兼容。
  return Math.max(1, Math.floor(window * 0.6));
}
