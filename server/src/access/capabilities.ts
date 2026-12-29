// 能力注册表：按「厂商×轨道×型号」建模（能力挂在轨上不挂厂商，R6 §⑤-3）。
// 四态：supported / partial / unsupported / unknown（未明确）。
// fail-closed 口径（定版 §2.5＋硬条款 8）：unknown 与「条目缺失/已过期」
// 一律按不支持处理，调用方不得试探性调用；运行时回读只许生成修正建议
// （降级方向），永不自动升级（威胁面 T-2-07）。修正建议的消费口径
// （T-230 U4 第三段 R9 接线）：同键去重计数，单次观测只入账不生效
// （防一次抖动误降），count>=2 且未过期（TTL 7 天，与探针覆盖层
// 同口径）才在 lookup 叠加降级并带 viaCorrection 来源标记。

/** 统一能力枚举（对齐 R6 §②八类，细到子项）。 */
export const CapabilityKeys = [
  "tool-calling",
  "tool-parallel",
  "tool-strict",
  "tool-lazy-load",
  "hosted-search",
  "hosted-fetch",
  "hosted-code-interpreter",
  "file-retrieval",
  "citations",
  /**
   * @deprecated T-230 U4 第二段拆为 context-cache-managed /
   * context-cache-auto：旧键只保留联合类型兼容存量读面，种子
   * 停止登记、网关不再查它。新登记一律用拆分后的两键。
   */
  "context-cache",
  "server-session",
  "deep-research",
  "computer-use",
  "batch",
  "image-input",
  "streaming",
  /** 思考/推理内容（reasoning_content 等）：运行时回读校验以此为锚。 */
  "thinking",
  // —— 批十八（R-9/MF-15）追加：只增不改，旧条目缺键即 unknown ——
  /**
   * 思考「支持形」拆分之一：自适应形（Anthropic adaptive＋effort）。
   * thinking 是总闸（一家是否接线思考），本键与 thinking-enabled
   * 按型号记各自支持的成形——同一家不同代际支持形相反（一形
   * supported 另一形必 400），布尔/总闸表达不了，必须拆形登记。
   */
  "thinking-adaptive",
  /** 思考「支持形」拆分之二：手动预算形（Anthropic enabled＋budget_tokens）。 */
  "thinking-enabled",
  // —— T-31 F4（D5-1 诚实能力协议）追加：只增不改，旧条目缺键即 unknown ——
  /**
   * FIM 代码补全（前缀/后缀填空）：补全型模型的正格能力——没有它，
   * codegemma:2b 这类模型在本框架里连「如实登记为补全型」的格子
   * 都没有（arch-designs §5.1 缺口）。
   */
  "fim-completion",
  /**
   * 聊天模板形态（第 0 层模板检查的登记面）：supported＝模板含
   * 轮次结构（structured）；unsupported＝fim-only（只有补全标记、
   * 无轮次结构）；unknown＝读不到/判不了。钉死规则：fim-only 的
   * 模型 tool-calling 与多轮 chat 不得登记 supported，无论运行时
   * 自报 capabilities 如何（见 probing.ts 的覆盖层强制口径）。
   */
  "chat-template",
  // —— T-230 U1 追加：数值/枚举型能力项的登记面（值本体在条目
  // contextWindowTokens/tokenizerClass 字段；本键状态只表「已知/
  // 未知」，U3 消费窗口派生压缩阈值前不改变任何运行时行为）——
  "context-window",
  "tokenizer-class",
  // —— T-230 U4 追加：工具结果图片块（只增不改，旧条目缺键即
  // unknown fail-closed→注记降级）。与 image-input 分开登记：
  // 能看 user 图不等于 tool_result 里能带图（线形/上游支持面
  // 不同），不许拿 image-input 放行 tool 图。——
  "tool-result-image",
  // —— T-230 U4 第二段追加：上下文缓存拆形（只增不改，旧条目
  // 缺键即 unknown fail-closed）。旧 context-cache 一键混了两种
  // 机制：托管断点（调用方打 cache_control，Anthropic 形）与
  // 自动前缀缓存（厂商自理、调用方无动作，DeepSeek/Qwen 形）。
  // 网关提示缓存意图只对 managed 下发——给 auto 家下发意图
  // 无消费面、纯误导；auto 登记只作事实面（计量归一不依赖它）。
  /** 托管断点缓存：调用方显式打断点才生效（Anthropic cache_control）。 */
  "context-cache-managed",
  /** 自动前缀缓存：厂商自动命中前缀，调用方不打断点（DeepSeek/Qwen）。 */
  "context-cache-auto",
  // —— T-230 U5 追加：编辑格式登记面（值本体在条目 editFormat/
  // editBench 字段；本键状态只表「已测/未测」，仿 context-window
  // 双登记先例。supported＝edit-bench 双格式对照已跑且裁定落账，
  // unknown＝未测（缺省 search-replace，不阻塞 general 任务）。——
  "edit-format",
] as const;
export type CapabilityKey = (typeof CapabilityKeys)[number];

export type CapabilityState = "supported" | "partial" | "unsupported" | "unknown";

/** token 口径类别（T-230 U1 登记、U3 消费）：估算分段口径的依据。 */
export type TokenizerClass = "cjk-aware" | "latin" | "unknown";

/**
 * 编辑格式（T-230 U5）：code_edit 的两种载荷形态。类型本体住
 * access 层（能力登记面），kernel/edit.ts re-export——避免
 * access→kernel 循环依赖。search-replace 为缺省主格式，
 * whole-file 只在 edit-bench 双格式对照胜出时登记。
 */
export type EditFormat = "search-replace" | "whole-file";

/** edit-bench 双格式对照成绩（T-230 U5）：裁定与准入的证据本体。 */
export interface EditBenchRecord {
  /** 基准版本（如 edit-bench/v2）；版本不符的成绩不作数、须重跑。 */
  version: string;
  /** search-replace 格式得分 0..1。 */
  srScore: number;
  /** whole-file 格式得分 0..1。 */
  wfScore: number;
  /** 测定时刻（epoch ms）；新鲜度窗口与探针覆盖层同口径另判。 */
  at: number;
}

/** 能力证据来源：静态先验 / 元数据探测 / 合成探针 / 探针＋先验合并 / 本地自省。 */
export type CapabilityEvidenceSource =
  | "static-prior"
  | "metadata"
  | "probe"
  | "probe+prior"
  | "ollama-show";

export interface CapabilityEntry {
  vendor: string;
  track: string;
  model: string;
  capabilities: Partial<Record<CapabilityKey, CapabilityState>>;
  /** 数据版本（如文档/定价页版本标记）。 */
  version: string;
  /** 核对日期（ISO 日期）。 */
  checkedAt: string;
  /** 有效期（天）：checkedAt + validDays 之后自动回落 unknown。 */
  validDays: number;
  note?: string;
  /** 上下文窗口（token，T-230 U1）：只在有证据时登记，缺席＝未知。 */
  contextWindowTokens?: number;
  /** token 口径类别（T-230 U1 登记、U3 消费）。 */
  tokenizerClass?: TokenizerClass;
  /** 编辑格式裁定（T-230 U5）：只在 edit-bench 实测后登记，缺席＝未测走缺省。 */
  editFormat?: EditFormat;
  /** edit-bench 双格式成绩（T-230 U5）：裁定与 coding 准入的证据。 */
  editBench?: EditBenchRecord;
  /** 证据来源（T-230 U1）：静态表为先验，探针/元数据为实测。 */
  evidenceSource?: CapabilityEvidenceSource;
}

export interface CapabilityVerdict {
  state: CapabilityState;
  /** 归一后的可用性：只有 supported 算完全可用；partial 需调用方显式接受。 */
  usable: boolean;
  /** 回落/缺失的原因（expired/missing/unknown/partial/correction），供日志与前端展示。 */
  reason?: string;
  entry?: CapabilityEntry;
  /**
   * 本 verdict 的 state 是运行时修正建议叠加降级的结果（R9）：
   * 登记值更高、观测 count 次（>=2）且未过期才生效。缺席＝登记
   * 值原样（或修正未达生效门槛/已过期）。
   */
  viaCorrection?: {
    count: number;
    lastAt: number;
    suggested: CapabilityState;
    registered: CapabilityState;
  };
}

export interface CorrectionSuggestion {
  vendor: string;
  track: string;
  model: string;
  capability: CapabilityKey;
  /** 注册表现值（归一后）。 */
  registered: CapabilityState;
  /** 运行时观测到的迹象。 */
  observed: string;
  /** 建议方向：本批只产生 downgrade 方向建议（回读永不自动升级）。 */
  suggested: CapabilityState;
  time: number;
  /** 同键累计观测次数（注册表去重计数后回填；入参缺省按 1）。 */
  count?: number;
  /** 最近一次观测时间（注册表回填；TTL 以此为准）。 */
  lastAt?: number;
  /** 是否已达生效门槛（注册表回填：count>=2；false＝仅建议）。 */
  applied?: boolean;
}

/** addCorrection 的落账结果：去重后的记录＋是否已达生效门槛。 */
export interface CorrectionOutcome extends CorrectionSuggestion {
  count: number;
  lastAt: number;
  /** count>=2（且未过期）＝lookup 已叠加此降级；false＝仅建议。 */
  applied: boolean;
}

/** 修正建议生效 TTL：7 天，与探针覆盖层同口径。 */
export const CORRECTION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** 修正建议生效门槛：同键至少观测 2 次（单次不生效防误降）。 */
export const CORRECTION_MIN_OBSERVATIONS = 2;
/** 修正记录封顶：超出按 lastAt 最旧淘汰（LRU）。 */
export const CORRECTION_MAX_RECORDS = 256;

const DAY_MS = 24 * 60 * 60 * 1000;
const STATE_RANK: Record<CapabilityState, number> = {
  supported: 3,
  partial: 2,
  unsupported: 1,
  unknown: 0,
};

export class CapabilityRegistry {
  private entries = new Map<string, CapabilityEntry>();
  /** 运行时覆盖层（探活填充，如 Ollama /api/show）：同样带过期。 */
  private overlays = new Map<string, CapabilityEntry>();
  /** 修正建议（同 vendor/track/model/capability 去重，Map 序＝LRU 序）。 */
  private corrections = new Map<string, CorrectionSuggestion & { count: number; lastAt: number }>();

  constructor(seed: readonly CapabilityEntry[] = []) {
    for (const entry of seed) this.register(entry);
  }

  private static key(vendor: string, track: string, model: string): string {
    return `${vendor}\u0000${track}\u0000${model}`;
  }

  register(entry: CapabilityEntry): void {
    this.entries.set(CapabilityRegistry.key(entry.vendor, entry.track, entry.model), entry);
  }

  /** 探活/回读写入运行时覆盖层（不改静态条目；见 probing.ts）。 */
  registerOverlay(entry: CapabilityEntry): void {
    this.overlays.set(CapabilityRegistry.key(entry.vendor, entry.track, entry.model), entry);
  }

  /**
   * 取条目（T-230 U1 新鲜度选择）：精确型号优先于轨级兜底，覆盖层
   * （探针/探活实测）优先于静态先验——但过期覆盖层不得遮住仍新鲜
   * 的静态条目（探针 7 天过期后静态先验若在窗内应继续生效，过期
   * 触发重探由 capability-runtime 负责）。全过期时回最具体的过期
   * 条目，供 lookup 报 expired 而非 missing。
   */
  getEntry(
    vendor: string,
    track: string,
    model: string,
    now: number = Date.now(),
  ): CapabilityEntry | undefined {
    const key = CapabilityRegistry.key(vendor, track, model);
    const wild = CapabilityRegistry.key(vendor, track, "*");
    const candidates = [
      this.overlays.get(key),
      this.entries.get(key),
      this.overlays.get(wild),
      this.entries.get(wild),
    ].filter((entry): entry is CapabilityEntry => entry !== undefined);
    return candidates.find((entry) => !this.isExpired(entry, now)) ?? candidates[0];
  }

  /** 精确型号条目（不含轨级兜底）：探针触发判定用。 */
  exactEntry(
    vendor: string,
    track: string,
    model: string,
    now: number = Date.now(),
  ): CapabilityEntry | undefined {
    const key = CapabilityRegistry.key(vendor, track, model);
    const candidates = [this.overlays.get(key), this.entries.get(key)].filter(
      (entry): entry is CapabilityEntry => entry !== undefined,
    );
    return candidates.find((entry) => !this.isExpired(entry, now)) ?? candidates[0];
  }

  listEntries(): CapabilityEntry[] {
    const merged = new Map<string, CapabilityEntry>();
    for (const entry of this.entries.values()) {
      merged.set(CapabilityRegistry.key(entry.vendor, entry.track, entry.model), entry);
    }
    for (const entry of this.overlays.values()) {
      merged.set(CapabilityRegistry.key(entry.vendor, entry.track, entry.model), entry);
    }
    return [...merged.values()];
  }

  /** 条目是否在有效窗内（checkedAt 不可解析按过期，fail-closed）。 */
  entryFresh(entry: CapabilityEntry, now: number = Date.now()): boolean {
    return !this.isExpired(entry, now);
  }

  private isExpired(entry: CapabilityEntry, now: number): boolean {
    const checked = Date.parse(entry.checkedAt);
    if (!Number.isFinite(checked)) return true;
    return now > checked + entry.validDays * DAY_MS;
  }

  /**
   * 查询一项能力（fail-closed）：条目缺失、已过期、或登记为 unknown，
   * 一律回 unsupported 语义的 verdict（state 保留真实原因供展示）。
   */
  lookup(
    vendor: string,
    track: string,
    model: string,
    capability: CapabilityKey,
    now: number = Date.now(),
  ): CapabilityVerdict {
    const entry = this.getEntry(vendor, track, model, now);
    if (!entry) {
      return { state: "unknown", usable: false, reason: "missing-entry" };
    }
    if (this.isExpired(entry, now)) {
      return { state: "unknown", usable: false, reason: "expired", entry };
    }
    const registered = entry.capabilities[capability] ?? "unknown";
    // R9 修正叠加：同键观测 count>=2 且 lastAt 在 TTL 内、且建议
    // 严格低于登记值时，lookup 按建议降级（取历次最低 suggested，
    // 见 addCorrection 的保留口径）。单次观测/过期/建议不更低一律
    // 不生效——登记值原样，防一次抖动误降、也防修正把能力抬高。
    const correction = this.corrections.get(
      CapabilityRegistry.correctionKey(vendor, track, model, capability),
    );
    if (
      correction &&
      correction.count >= CORRECTION_MIN_OBSERVATIONS &&
      now - correction.lastAt <= CORRECTION_TTL_MS &&
      STATE_RANK[correction.suggested] < STATE_RANK[registered]
    ) {
      const state = correction.suggested;
      return {
        state,
        usable: state === "supported",
        reason: "correction",
        entry,
        viaCorrection: {
          count: correction.count,
          lastAt: correction.lastAt,
          suggested: correction.suggested,
          registered,
        },
      };
    }
    const state = registered;
    if (state === "supported") return { state, usable: true, entry };
    if (state === "partial") return { state, usable: false, reason: "partial", entry };
    if (state === "unknown") return { state, usable: false, reason: "unknown", entry };
    return { state, usable: false, entry };
  }

  private static correctionKey(
    vendor: string,
    track: string,
    model: string,
    capability: CapabilityKey,
  ): string {
    return `${vendor}\u0000${track}\u0000${model}\u0000${capability}`;
  }

  /** 上下文窗口（token）：仅新鲜条目且有登记值时回值，否则 undefined（未知不猜）。 */
  contextWindowTokens(
    vendor: string,
    track: string,
    model: string,
    now: number = Date.now(),
  ): number | undefined {
    const entry = this.getEntry(vendor, track, model, now);
    if (!entry || this.isExpired(entry, now)) return undefined;
    return entry.contextWindowTokens;
  }

  /** token 口径类别：仅新鲜条目登记值，缺席/过期回 "unknown"。 */
  tokenizerClass(
    vendor: string,
    track: string,
    model: string,
    now: number = Date.now(),
  ): TokenizerClass {
    const entry = this.getEntry(vendor, track, model, now);
    if (!entry || this.isExpired(entry, now)) return "unknown";
    return entry.tokenizerClass ?? "unknown";
  }

  /**
   * 编辑格式裁定（T-230 U5）：仅新鲜条目且 editBench 版本与调用方
   * 期望版本一致时回裁定＋成绩，否则 undefined（未测/过期/旧版
   * 一律走缺省 search-replace，不拿旧成绩冒充现行裁定）。
   */
  editFormatVerdict(
    vendor: string,
    track: string,
    model: string,
    benchVersion: string,
    now: number = Date.now(),
  ): { format: EditFormat; bench: EditBenchRecord } | undefined {
    const entry = this.getEntry(vendor, track, model, now);
    if (!entry || this.isExpired(entry, now)) return undefined;
    if (!entry.editFormat || !entry.editBench) return undefined;
    if (entry.editBench.version !== benchVersion) return undefined;
    return { format: entry.editFormat, bench: entry.editBench };
  }

  /**
   * 硬门：能力不可用即抛错（调用方收到「不支持」而非试探性调用）。
   * partial 只有在调用方显式 acceptPartial 时才放行，且返回 verdict 供入账。
   */
  require(
    vendor: string,
    track: string,
    model: string,
    capability: CapabilityKey,
    options: { acceptPartial?: boolean; now?: number } = {},
  ): CapabilityVerdict {
    const verdict = this.lookup(vendor, track, model, capability, options.now);
    if (verdict.usable) return verdict;
    if (verdict.state === "partial" && options.acceptPartial) return verdict;
    const reason = verdict.reason ?? verdict.state;
    throw Object.assign(
      new Error(
        `capability unsupported: ${vendor}/${track}/${model} lacks "${capability}" (${reason})`,
      ),
      { code: "capability-unsupported", capability, verdict },
    );
  }

  /**
   * 记录一条修正建议（只降不升由 probing.ts 的判定保证）：
   * 同 vendor/track/model/capability 去重——只留最新一条观测
   * （registered/observed/time 以最新为准）、count 累计、lastAt
   * 记最近观测；suggested 保留历次最低（lookup 取最低降级，
   * 后来的温和建议不许把已观测到的更低形态抬回去）。上一条
   * 已过 TTL 时计数重置为 1（陈旧观测不与新观测拼凑生效）。
   * 记录封顶 CORRECTION_MAX_RECORDS，超出淘汰 lastAt 最旧者。
   * 返回落账结果（count/applied），供调用方事件载荷标明
   * 「建议」还是「已生效」。
   */
  addCorrection(suggestion: CorrectionSuggestion): CorrectionOutcome {
    const key = CapabilityRegistry.correctionKey(
      suggestion.vendor,
      suggestion.track,
      suggestion.model,
      suggestion.capability,
    );
    const previous = this.corrections.get(key);
    const fresh =
      previous !== undefined && suggestion.time - previous.lastAt <= CORRECTION_TTL_MS;
    const record: CorrectionSuggestion & { count: number; lastAt: number } = {
      ...suggestion,
      suggested:
        fresh && STATE_RANK[previous.suggested] < STATE_RANK[suggestion.suggested]
          ? previous.suggested
          : suggestion.suggested,
      count: fresh ? previous.count + 1 : 1,
      lastAt: suggestion.time,
    };
    // Map 删除再插入＝移到 LRU 尾；封顶淘汰队首（最旧）。
    this.corrections.delete(key);
    this.corrections.set(key, record);
    while (this.corrections.size > CORRECTION_MAX_RECORDS) {
      const oldest = this.corrections.keys().next().value;
      if (oldest === undefined) break;
      this.corrections.delete(oldest);
    }
    return {
      ...record,
      applied: record.count >= CORRECTION_MIN_OBSERVATIONS,
    };
  }

  listCorrections(): CorrectionSuggestion[] {
    return [...this.corrections.values()].map((record) => ({ ...record }));
  }
}
