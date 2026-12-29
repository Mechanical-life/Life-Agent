// 上下文组装与前缀稳定性观测（批 4；定版 §3 纪律 3：前缀稳定是效率
// 的仪表）。组装口径：系统提示＋工具定义是**字节级稳定的前缀**，每轮
// 原样前置；会话历史是动态区，在前缀之后。指纹＝前缀的 sha256，同一
// 会话多轮必须不变——变了即缓存全灭，要在观测面立刻可见。
// 缓存观测：逐次记录归一 usage 的缓存命中率，窗口均值跌落超阈值时
// 产出告警（由循环落 loop/cache-alert 事件，本文件只判定）。
import { createHash } from "node:crypto";
import type { UnifiedMessage, UnifiedToolDef } from "../../access/types.js";
import type { NormalizedUsage } from "../../gateway/billing.js";
import { inputCostUsd, type ModelRate } from "./pricing.js";
import { stableStringify } from "../../tools/validate.js";
import { compareStrings } from "../../runtime/value-checks.js"; /* D168 */

// Token 估算真尺（T-230 U3）：口径真源在 access/token-estimate.ts
// （分段估算：CJK/拉丁/代码/不透明串/emoji/图片分开计），此处
// 转出供循环内既有调用点同名使用——全仓一处口径，不许再分叉。
export {
  estimateCodeTokens,
  estimateMessagesTokens,
  estimateTextTokens,
  estimateToolDefsTokens,
  type EstimateOptions,
} from "../../access/token-estimate.js";

/** 工具定义按名排序后的规范形态（前缀的一部分，顺序不得漂移）。 */
export function canonicalToolDefs(defs: readonly UnifiedToolDef[]): UnifiedToolDef[] {
  return [...defs]
    .map((def) => ({
      name: def.name,
      ...(def.description ? { description: def.description } : {}),
      parameters: def.parameters,
    }))
    .sort((a, b) => compareStrings(a.name, b.name)); /* D168 */
}

/** 前缀指纹：系统提示＋工具定义的字节级哈希（同一会话内必须恒定）。 */
export function prefixFingerprint(systemPrompt: string, defs: readonly UnifiedToolDef[]): string {
  const canonical = stableStringify({
    system: systemPrompt,
    tools: canonicalToolDefs(defs),
  });
  return createHash("sha256").update(canonical).digest("hex");
}

export interface AssembledContext {
  messages: UnifiedMessage[];
  fingerprint: string;
  estimatedTokens: number;
}

export interface AssembleContextOptions {
  /**
   * 槽位块正文（T-84 批十七，C-24）：非空时作为动态区首条消息注入，
   * 位置在 system 前缀之后、历史之前。槽位块不进前缀指纹（指纹只含
   * system＋工具定义），不入历史消息列——压缩选材永远碰不到它，
   * 每轮按当前槽位表全量重渲染（见 slot-table.ts）。
   */
  slotBlock?: string | null;
  /**
   * 领域包常驻块（T-84 批二十八，注入点一）：动态区第二条，排槽位
   * 块之后（槽位是权威状态、常驻 rules 是指引，权威序由块头框定语
   * 写明）。与槽位块同纪律：不进前缀指纹、不入历史、每步按注册
   * 快照重渲染。缺省与旧版逐字一致。
   */
  residentBlock?: string | null;
  /**
   * 领域包轮次块（T-84 批二十八，注入点二）：动态区第三条，排常驻
   * 块之后、历史之前。run 开始取一次注册快照、run 内恒定，与常驻
   * 块同纪律（不进指纹、不入历史）。
   */
  turnBlock?: string | null;
  /**
   * 项目块（T-84 特色批六）：动态区第四条，排轮次块之后、历史
   * 之前——用户自备的项目指令与资料，离历史最近、权威性最低
   * （块头框定语写明其参考上下文地位）。run 开始取一次项目快
   * 照、run 内恒定，与包块同纪律（不进指纹、不入历史）。
   */
  projectBlock?: string | null;
  /**
   * 研究协议块（T-84 特色批八）：动态区第五条，排项目块之后、
   * 历史之前——本轮研究流程的操作规程（提纲→检索→取证→提
   * 交），只在 researchMode run 存在。run 开始由研究台账生成
   * 一次、run 内恒定，与项目块同纪律（不进指纹、不入历史）。
   */
  researchBlock?: string | null;
  /**
   * 社会研究协议块（T-84 第二波批二十七）：动态区第六条，排研
   * 究块之后、历史之前——只在 socialMode run 存在，与研究块互
   * 斥（同 run 永不同时出现）。纪律与研究块同（不进指纹、不入
   * 历史）。
   */
  socialBlock?: string | null;
  /**
   * 系统提示动态段（提示缓存阶段 1 拆分）：非空时 head 拆成两条
   * system 消息——第一条为稳定段（入参 systemPrompt 本体，打
   * cacheSegment:"stable" 标记）、第二条为本段（标记 "dynamic"）。
   * 拆分只在装配侧判定可拆时传入（见循环组装期纪律）；缺省/空时
   * head 与旧版逐字一致（单条 system、无标记）。标记消费口径
   * （T-230 U4 第三段）：Anthropic promptCache 路径把 dynamic 段
   * defer 到历史之后作 user 注记块（与槽位块同待遇，防逐 run
   * 变化作废历史前缀缓存；语义位置变化在 anthropic.ts 明示），
   * 非缓存轨（含 Anthropic 关缓存）按 1:1 映射照常读
   * role/content、内容与顺序逐字不变。指纹只吃 stable 段
   * （见 agent-loop 指纹口径），动态段变化不许动指纹。
   */
  systemDynamic?: string | null;
}

/**
 * 组装一轮请求消息：[system 前缀]＋（槽位块）＋（常驻块）＋（轮次
 * 块）＋（项目块）＋（研究块）＋历史动态区——动态区块序钉死
 * （D-2＝A 多消息分块：每类内容各一条消息，标记/框定/字符计量
 * 独立；特色批六项目块续钉在轮次块之后，特色批八研究块续钉在
 * 项目块之后）。前缀消息对象每轮新建但内容字节恒定（指
 * 纹可证）。缺省（无任何动态块）与旧版逐字一致。动态块沿摘要占
 * 位的既有形态：role 沿用 "user"，是动态区注记不是历史回合。
 */
export function assembleContext(
  systemPrompt: string,
  history: readonly UnifiedMessage[],
  options: AssembleContextOptions = {},
): UnifiedMessage[] {
  const head: UnifiedMessage[] = options.systemDynamic
    ? [
        { role: "system", content: systemPrompt, cacheSegment: "stable" },
        { role: "system", content: options.systemDynamic, cacheSegment: "dynamic" },
      ]
    : [{ role: "system", content: systemPrompt }];
  const dynamic: UnifiedMessage[] = [];
  // 槽位块逐 step 重渲染（其余动态块 run 内恒定）：标 cacheSegment
  // "dynamic"，缓存轨适配器据此把它的线位置挪到历史之后、断点
  // 之前不含它（T-230 U3，C-4）——否则槽位每变一次，历史前缀
  // 缓存整段作废。非缓存轨忽略标记、顺序逐字不变。
  if (options.slotBlock) {
    dynamic.push({ role: "user", content: options.slotBlock, cacheSegment: "dynamic" });
  }
  // 五块同标 dynamic（T-230 U4 第三段 C-9 收尾）：resident/turn/
  // project/research/social 虽 run 内恒定、跨 run 可变，恒排历史
  // 前会让每 run 的历史前缀缓存作废。标记只是组装提示——后移只
  // 发生在 Anthropic promptCache 路径（deferDynamic 把它们挪到
  // 历史之后、断点之外），非缓存轨忽略标记、顺序逐字不变。
  // recency 取舍明示：后移后 resident 的权威序位置从「历史前
  // 规则区」变「历史后注记区」，离当前轮更近（recency 更强），
  // 但与历史的相对权威序靠块头框定语维持（见 residentBlock
  // 注释的权威序），内容逐字不变；这是缓存命中换位置的自觉
  // 取舍，只在缓存轨成立。
  if (options.residentBlock) {
    dynamic.push({ role: "user", content: options.residentBlock, cacheSegment: "dynamic" });
  }
  if (options.turnBlock) {
    dynamic.push({ role: "user", content: options.turnBlock, cacheSegment: "dynamic" });
  }
  if (options.projectBlock) {
    dynamic.push({ role: "user", content: options.projectBlock, cacheSegment: "dynamic" });
  }
  if (options.researchBlock) {
    dynamic.push({ role: "user", content: options.researchBlock, cacheSegment: "dynamic" });
  }
  if (options.socialBlock) {
    dynamic.push({ role: "user", content: options.socialBlock, cacheSegment: "dynamic" });
  }
  if (dynamic.length === 0) return [...head, ...history];
  return [...head, ...dynamic, ...history];
}

export interface CacheObservation {
  /** 窗口内调用次数。 */
  calls: number;
  /** 窗口缓存命中率（cachedInput/input，0–1）；无输入记 0。 */
  hitRate: number;
  /**
   * 窗口输入成本节省率（1 − 实际输入成本/无缓存假设输入成本）：
   * 窗口内至少一次调用带了费率才有数，全程无费率记 null（不编数）。
   * 写侧按写价计入实际成本——短会话写多读少时可为负，如实报。
   */
  savingsRate: number | null;
  /** 相对上一窗口的跌幅（百分点，0–1）；首个窗口为 null。 */
  dropFromPrevious: number | null;
  /** 是否触发跌落告警（窗口调用数达门槛且跌幅超阈值）。 */
  alert: boolean;
}

/**
 * 缓存命中率观测器：按固定窗口（默认 4 次调用）聚合，窗口间比较跌幅。
 * 告警门槛：窗口内输入 token 达 minInputTokens 且跌幅 ≥ dropThreshold。
 */
export class CacheObserver {
  private readonly windowSize: number;
  private readonly dropThreshold: number;
  private readonly minInputTokens: number;
  private window: { input: number; cached: number } = { input: 0, cached: 0 };
  private windowCalls = 0;
  /** 窗口内带费率调用的成本累计（实际输入成本／无缓存假设成本）。 */
  private windowCost: { actual: number; uncached: number } = { actual: 0, uncached: 0 };
  private previousRate: number | null = null;
  private totalInput = 0;
  private totalCached = 0;
  private totalWrite = 0;
  private totalCalls = 0;
  private totalCost: { actual: number; uncached: number } = { actual: 0, uncached: 0 };

  constructor(
    options: { windowSize?: number; dropThreshold?: number; minInputTokens?: number } = {},
  ) {
    this.windowSize = options.windowSize ?? 4;
    this.dropThreshold = options.dropThreshold ?? 0.25;
    this.minInputTokens = options.minInputTokens ?? 1000;
  }

  /**
   * 记一次调用的归一 usage；窗口满时返回该窗口的观测，否则 null。
   * rate（该次调用型号的费率）可选：带上才折算成本节省率——命中率
   * 本身不依赖费率，无费率调用照常计入命中率分母。
   */
  record(usage: NormalizedUsage, rate?: ModelRate): CacheObservation | null {
    this.totalCalls++;
    this.totalInput += usage.inputTokens;
    this.totalCached += usage.cachedInputTokens;
    this.totalWrite += usage.cacheWriteInputTokens;
    this.window.input += usage.inputTokens;
    this.window.cached += usage.cachedInputTokens;
    this.windowCalls++;
    if (rate) {
      const actual = inputCostUsd(rate, usage);
      const uncached = (usage.inputTokens * rate.inputPer1M) / 1_000_000;
      this.windowCost.actual += actual;
      this.windowCost.uncached += uncached;
      this.totalCost.actual += actual;
      this.totalCost.uncached += uncached;
    }
    if (this.windowCalls < this.windowSize) return null;
    const rateNow = this.window.input > 0 ? this.window.cached / this.window.input : 0;
    const drop =
      this.previousRate !== null ? Math.max(0, this.previousRate - rateNow) : null;
    const observation: CacheObservation = {
      calls: this.windowCalls,
      hitRate: rateNow,
      savingsRate:
        this.windowCost.uncached > 0 ? 1 - this.windowCost.actual / this.windowCost.uncached : null,
      dropFromPrevious: drop,
      alert:
        drop !== null && drop >= this.dropThreshold && this.window.input >= this.minInputTokens,
    };
    this.previousRate = rateNow;
    this.window = { input: 0, cached: 0 };
    this.windowCost = { actual: 0, uncached: 0 };
    this.windowCalls = 0;
    return observation;
  }

  /** 全程命中率（验收「缓存命中率指标有数可读」的读数面）。 */
  overallHitRate(): number {
    return this.totalInput > 0 ? this.totalCached / this.totalInput : 0;
  }

  /** 全程输入成本节省率；无带费率调用时 null（不编数）。 */
  overallSavingsRate(): number | null {
    return this.totalCost.uncached > 0 ? 1 - this.totalCost.actual / this.totalCost.uncached : null;
  }

  /** 全程缓存写入 token（写侧体量与读侧分开看的读数面）。 */
  get writeTokens(): number {
    return this.totalWrite;
  }

  get calls(): number {
    return this.totalCalls;
  }
}
