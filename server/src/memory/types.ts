// memory 层公共契约（批 8）：记忆块（Letta 式）＋双时态事实＋向量块
// ＋抽取候选＋provider 接口形状（Mem0 二期适配的定版占位）。
// 隔离纪律：一切读写都以 botId 为第一参数——记忆只属于一个 bot，
// 不存在「全 bot」查询口（威胁面 T-8-01）。
import type { ExternalMemoryScopeMode, ExternalRecallOutcome } from "./provider.js";

/** 证据引用（批 9 记忆准入 · 规格 §1.5）：一条事实由什么支撑——
 * 会话回合/图片/文件/外部来源的回指；随 source JSON 落盘，召回与
 * 晋级打分（证据量/来源多样性）都读它。ref 只是定位符，不是内容。 */
export interface MemoryEvidenceRef {
  kind: "turn" | "image" | "file" | "external";
  /** 定位符：回合＝`${sessionId}#turn-${n}`；图/文件/外链为其 id 或路径。 */
  ref: string;
  /** 内容摘要（防事后替换；可选）。 */
  digest?: string;
}

/** 记忆变更来源（溯源链的第一环；事实行 source 列存其 JSON 展开）。 */
export interface MemorySource {
  /** extraction＝抽取-对账管线；tool＝agent 自编辑工具；consolidation＝定时
   * 整合；manual＝装配/面板等人工面；seed＝装配种子。 */
  kind: "extraction" | "tool" | "consolidation" | "manual" | "seed";
  /** 产生本条记忆的会话（抽取/工具路径带；跨会话溯源靠它）。 */
  sessionId?: string;
  /** 抽取/整合所用模型键（vendor/track/model）。 */
  modelKey?: string;
  /** 自由注记（理由补充；裁决理由码在 FactChange.reason）。 */
  note?: string;
  /** 证据引用（批 9 新增，可选）：支撑本条事实的回合/图/文件回指。 */
  evidence?: MemoryEvidenceRef[];
  /** 同值重述者会话（批 9 新增）：duplicate 路径并入——本条还被哪些
   * 会话重复断言过（晋级打分的来源多样性读它）。 */
  alsoAttestedBy?: string[];
}

/* —— 记忆块（Letta 式契约） —— */

export interface MemoryBlock {
  id: string;
  botId: string;
  /** 块名（bot 内唯一）：persona／user_profile 为两个种子块，其余自建。 */
  label: string;
  /** 块的用途说明（给模型看的编辑指引，随契约一起呈现）。 */
  description: string;
  value: string;
  /** 字符上限（Letta 的 limit 口径，按字符计）。 */
  limit: number;
  /** 常驻上下文：true 的块每轮组装必进；false 按需经工具/检索取用。 */
  resident: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface BlockSpec {
  label: string;
  description?: string;
  limit?: number;
  resident?: boolean;
  initialValue?: string;
}

/** 块超限处置结果（明示且入日志，见 MemoryBlockOverflow 事件）。 */
export interface OverflowOutcome {
  strategy: "consolidate" | "truncate" | "none";
  /** 处置前字数。 */
  beforeChars: number;
  /** 处置后字数。 */
  afterChars: number;
  /** 被整合/截掉的字数（before - after，consolidate 时为净减）。 */
  reducedChars: number;
}

/* —— 双时态事实 —— */

/** 生命周期层级（批 9 · 规格 §2）：与双时态正交——validTo 管「这条
 * 事实在世界上何时为真」，lifecycle 管「系统现在多信它」。
 * tentative＝假设（抽取/工具缺省）；confirmed＝可作判断依据；
 * deprecated＝不再采信、保留备查（必带 deprecationReason）。 */
export type FactLifecycle = "tentative" | "confirmed" | "deprecated";

/** 准入裁决（批 9 · 规格 §1.2）：候选进 reconcile 前由准入闸给出。 */
export type AdmissionVerdict = "reject" | "hold" | "admit-tentative" | "admit-confirmed";

export interface MemoryFact {
  id: string;
  botId: string;
  subject: string;
  predicate: string;
  object: string;
  /** 事实为真的起始时刻（epoch 毫秒）。 */
  validFrom: number;
  /** 失效时刻；null＝当前仍为真。失效不删除（时点回溯靠它）。 */
  validTo: number | null;
  /** 取代本条的新事实 id（更新/合并时指向胜出条）。 */
  supersededBy: string | null;
  /** 失效理由（更新/合并/撤回的人话＋机器码，溯源链可查）。 */
  invalidatedReason: string | null;
  /** 被合并进本条的事实 id 列表（合并胜出条的溯源）。 */
  mergedFrom: string[];
  source: MemorySource;
  createdAt: number;
  /* —— 批 9（记忆准入/生命周期/衰减）新增列，与双时态正交 —— */
  /** 生命周期层级（见 FactLifecycle）。 */
  lifecycle: FactLifecycle;
  /** 证据量：出生＝证据引用条数（无引用时 manual/seed 记 1、其余 0，
   * 规格 §1.5）；同值重述（duplicate）每次 +1。晋级硬门读它。 */
  evidenceCount: number;
  /** 复现次数：本条被断言的次数（出生 1，duplicate +1）。 */
  assertionCount: number;
  /** 争议标记：有未决冲突账牵连本条时为 true（账本在 conflicts 表）。 */
  contested: boolean;
  /** 废止理由（lifecycle=deprecated 时必填，写清为什么错）。 */
  deprecationReason: string | null;
  /** 认知轴失效时刻（K-42）：系统「得知本条不再为真」的处理时刻；
   * 与 validTo（现实轴：事实上何时失效）分离。未失效为 null。 */
  expiredAt: number | null;
  /** 最近一次被召回命中的时刻（衰减/访问强化读它；未被召回过为 null）。 */
  lastAccessedAt: number | null;
  /** 最近一次被断言（含 duplicate 重述）的时刻（新鲜度维读它）。 */
  lastAssertedAt: number | null;
  /** 作用域标签（召回门查 1）：缺省 "general"；带 scope 的召回只放行
   * 同 scope 与 general。 */
  scope: string;
}

/** 对账四操作＋去重回声。 */
export type ReconcileOp = "add" | "update" | "invalidate" | "merge" | "duplicate";

export interface FactChange {
  op: ReconcileOp;
  /** 变更后处于「当前」的那条（invalidate 时为被失效条本身）。 */
  fact: MemoryFact;
  /** update/merge 时被失效的旧条 id 列表。 */
  retiredIds: string[];
  /** 裁决理由码（如 value-changed／retracted-by-source／duplicate-merged）。 */
  reason: string;
  /** 准入裁决（批 9）：assert 路径的变更带它；retract 不经准入闸、无此项。 */
  verdict?: AdmissionVerdict;
  /** 冲突开账时（批 9）的账本 id；reason="conflict-held" 时必带。 */
  conflictId?: string;
}

/** 抽取管线产出的候选（不可信数据，进对账前逐项校验，见 T-8-03）。 */
export interface FactCandidate {
  op: "assert" | "retract";
  subject: string;
  predicate: string;
  object?: string;
  /** 候选声称的生效时刻；缺省取对账时刻。 */
  validFrom?: number;
  /** 更新意图（批 9 · 规格 §3.4）：仅 manual/seed/tool 来源被尊重——
   * "update"＝写入者明确说「改」，走 supersede 直通不开冲突账；
   * extraction 的 intent 一律不被尊重（抽取不得自称显式更新）。 */
  intent?: "assert" | "update";
  /** 作用域标签（缺省 "general"）。 */
  scope?: string;
  /** 证据回合序号（K-42）：本候选由源会话的哪几回合支撑；reconcile 时
   * 结合 source.sessionId 生成 `${sessionId}#turn-${n}` 证据引用。 */
  evidenceTurns?: number[];
}

/* —— 冲突账本（批 9 · 规格 §3） —— */

export type ConflictStatus = "open" | "auto-resolved" | "human-resolved" | "dismissed";

/** 冲突账一行：同键异值不再静默覆盖，开账留痕、人裁可查。 */
export interface ConflictRecord {
  id: string;
  botId: string;
  /** 涉事事实 id（≥2；新涉事方并入既有账时追加）。 */
  factIds: string[];
  subjectKey: string;
  predicateKey: string;
  /** import＝可携带包导入检知（W2-21，裁决面同 reconcile 纪律）。 */
  detectedBy: "reconcile" | "consolidator-scan" | "recall-time" | "import";
  /** 分诊档位（规格 §3.3）：1 同值合并（不开账，仅计数口径）；
   * 2 两条都活；3 高影响冻结待人裁；4 扫描检知的存量冲突待人裁。
   * reconcile 检知的精确键冲突为 2（普通）或 3（高影响谓词）。 */
  tier: 2 | 3 | 4;
  status: ConflictStatus;
  /** 结案说明（胜出条/并存口径/人裁原话）。 */
  resolution: string | null;
  createdAt: number;
  resolvedAt: number | null;
  resolvedBy: string | null;
}

/* —— 晋级/降格（批 9 · 规格 §2） —— */

/** 晋级/降格/人裁的执行者标识：非写入者规则按 (sessionId, modelKey)
 * 与事实 source 的同对比较——两项皆同＝写入者本人，自昇拒绝。 */
export interface PromotionActor {
  kind: "human" | "consolidator" | "agent";
  id: string;
  sessionId?: string;
  modelKey?: string;
}

/** 晋级六维打分（规格 §2.4）：分数是评审输入、不是自动开关；
 * 唯一的自动成分是 eligible 的硬门（证据量下限＋无 open 冲突＋现态 tentative）。 */
export interface PromotionScore {
  factId: string;
  /** 证据量（evidenceCount 本体）。 */
  evidence: number;
  /** 来源多样性：支撑该事实的不同 session 数（来源会话＋证据回合会话＋合并来源）。 */
  sourceDiversity: number;
  /** 复现次数（assertionCount 本体）。 */
  recurrence: number;
  /** 新鲜度 0..1：lastAssertedAt 按事实半衰期衰减后的余量。 */
  freshness: number;
  /** 人工背书：manual/seed 出生，或曾被 manual 同值重述。 */
  humanEndorsement: boolean;
  /** 未决冲突数（>0 即硬门不过）。 */
  openConflicts: number;
  /** 硬门结论：可进入晋级评审。 */
  eligible: boolean;
  /** 不过硬门的理由码（self-explanatory，如 insufficient-evidence）。 */
  blockers: string[];
}

/** 晋级/降格动作结果：被拒不抛错、返回理由码并入账（规格 §6-3/§6-4）。 */
export interface LifecycleOutcome {
  ok: boolean;
  /** 结果/拒绝理由码（如 promoted／self-promotion／insufficient-evidence）。 */
  reasonCode: string;
  fact?: MemoryFact;
}

/* —— 向量块（派生索引，真源在事实/笔记） —— */

/** 文档块来源定位（W2-16）：span＝块在该页组装文本内的字符区间
 * （页文本由块按序拼装、切分确定性得出）；part＝块在页内序号
 * （0 起）；rows＝表格数据行区间（1 起、含表头为 0 的口径见
 * document-parse.renderTableRow）；block＝引擎产物块序（MinerU
 * content_list 下标，自带解析/OCR 为空）。page=null＝页码不可用
 * （纯文本/.md 回落），如实标注、绝不伪造。 */
export interface ChunkLocator {
  page: number | null;
  part: number;
  span: [number, number];
  rows?: [number, number];
  block?: number;
}

export interface MemoryChunk {
  id: string;
  botId: string;
  kind: "fact" | "note" | "doc";
  /** kind=fact 时指向事实 id；kind=note 时为 null（笔记本体即 text）；
   * kind=doc 时指向 documents 登记行 id（W2-16）。 */
  refId: string | null;
  text: string;
  /** 作用域（W2-16 chunks.scope 列）：doc 块为摄入时落定的文档
   * scope（general 或 project:<id>）；fact/note 块恒 "general"
   * （facts 的 scope 在 facts 表）。缺省（存量/旧构造）＝"general"。 */
  scope?: string;
  /** 来源定位（W2-16）：仅 doc 块有；fact/note 为 null。 */
  locator?: ChunkLocator | null;
  /** 嵌入模型标识；"none"＝无嵌入（仅近时窗口召回，不参与向量比）。 */
  model: string;
  /** 向量维度；model="none" 时为 0 且 embedding 为 null。 */
  dim: number;
  createdAt: number;
  /** 最近一次被召回命中的时刻（批 9：笔记衰减/访问强化读它）。 */
  lastAccessedAt?: number | null;
  /** 被召回命中的累计次数（批 9）。 */
  accessCount?: number;
}

/** 文档登记行（W2-16）：摄入文档的名册——ready 行与 chunks 整单
 * 同生同灭；failed 行零块、只记错误码供面板/账面响亮呈现。 */
export interface MemoryDocumentRecord {
  id: string;
  botId: string;
  name: string;
  /** 扩展名（小写、无点），如 "pdf"/"csv"。 */
  format: string;
  /** 实际解析方：mineru|paddleocr|builtin；failed 且未及解析时为 ""。 */
  engine: string;
  scope: string;
  pages: number;
  chunkCount: number;
  totalChars: number;
  sizeBytes: number;
  /** 溯源：摄入时的暂存 uploadId（暂存过期不影响已摄入块）。 */
  sourceUploadId: string | null;
  status: "ready" | "failed";
  error: string | null;
  warnings: string[];
  createdAt: number;
  /** Phase 4 knowledge expiry: epoch ms after which the document and its
   * chunks are purged on next read/retrieval; null = keep indefinitely. */
  expiresAt?: number | null;
}

export interface VectorHit {
  chunk: MemoryChunk;
  /** 余弦相似度（-1..1）。 */
  score: number;
}

/* —— 召回组装 —— */

/** 召回等级（批 9 · 规格 §4.2）：decision＝执行/决策上下文（只许
 * confirmed 且无争议）；reference＝一般参考（缺省，tentative/contested
 * 带标记呈现）。 */
export type RecallGrade = "decision" | "reference";

/** 搜索配方名（批 9 · K-36）：配方是可换可测的纯数据＋纯函数组合
 * （哪几路、怎么融合、阈值档），见 retrieve.ts 的 RECIPES。 */
export type SearchRecipeName = "hybrid-rrf" | "vector-only" | "bm25-only" | "decision-strict";

export interface RecallOptions {
  /** 向量路取多少条（缺省 5）；混合配方下为融合后的最终条数上限。 */
  vectorK?: number;
  /** 时点回溯：只召回该时刻为真的事实（缺省＝当前）。
   * 回溯语义优先于召回门：层级/争议过滤不作用于回溯（见规格 §4.2 例外通道）。 */
  at?: number;
  /** 近时笔记窗口条数（缺省 3）：无嵌入笔记与最新笔记的兜底召回路。 */
  recentNotes?: number;
  /** 召回等级（缺省 "reference"）。 */
  grade?: RecallGrade;
  /** 作用域过滤（召回门查 1）：给出时只放行同 scope 与 "general" 的事实。 */
  scope?: string;
  /** 搜索配方（缺省 "hybrid-rrf"；"decision-strict" 强制 decision 级）。 */
  recipe?: SearchRecipeName;
  /** 轻回合快路（2026-12-20）：纯聊天短回合的装配等待封顶——向量
   * 嵌入与外部供应商两路出网等待各压到 LIGHT_RECALL_WAIT_MS 内，
   * 超时按既有降级口径回落（向量不可用→最近事实＋近时笔记，paths
   * 如实标注），常驻块与 BM25 本地路照常。缺省关＝任务型回合，
   * 出网等待封顶 TASK_RECALL_WAIT_MS（loop130，此前冷嵌入独占
   * 装配约 11s）。背景取证：bge-m3 冷加载
   * 11.33s、热嵌入 0.10s，简单消息装配曾被冷嵌入独占 11.36s。 */
  fastPath?: boolean;
}

/** 召回门挡下计数（批 9 · 规格 §4.2）：被门挡掉的东西计数可见、不静默消失。 */
export interface RecallGatedOut {
  /** 向量路中相似度低于配方阈值 τ 被丢弃的命中数。 */
  belowThreshold: number;
  /** 层级过滤数（decision 级挡 tentative/deprecated 等）。 */
  tierFiltered: number;
  /** 争议排除数（decision 级挡 contested）。 */
  contestedExcluded: number;
  /** 旧笔记排除数（decision 级挡超保鲜期笔记）。 */
  staleNotes: number;
}

export interface RecallResult {
  /** 呈现给模型的完整文本（带数据分隔与来源标注，见 T-8-02）。 */
  text: string;
  blockLabels: string[];
  factIds: string[];
  chunkIds: string[];
  /** 本次实际走了哪几路（降级可见：向量不可用时不含 "vector"）。 */
  paths: ("blocks" | "facts" | "vector" | "bm25" | "notes")[];
  /** 因嵌入模型/维度不一致被跳过的向量行数（跨模型不混算，见 T-8-05）。 */
  vectorSkipped: number;
  /* —— 批 9 新增（可选字段：MemoryProvider 基础形状定版不动，
   * 自研 MemoryService 恒填；二期适配器可暂缺） —— */
  /** 召回门挡下计数（见 RecallGatedOut）。 */
  gatedOut?: RecallGatedOut;
  /** 本次实际使用的配方名。 */
  recipeUsed?: SearchRecipeName;
  /** 重排是否实际生效（装配了重排器且未回退）。 */
  rerankApplied?: boolean;
  /** 重排失败已回退融合序（K-35：重排挂了不许整路失败）。 */
  rerankFallback?: boolean;
  /* —— 批 10（G-61 外部供应商缝）新增（可选：未装配/未启用供应商时
   * 不出现；自研 MemoryService 在供应商启用时恒填） —— */
  /** 外部供应商召回结局：provider＝供应商 id；hits＝实际呈现条数
   * （融合排序后进入呈现的条数，非供应商原始返回数）。 */
  external?: { provider: string; outcome: ExternalRecallOutcome; hits: number };
}

/* —— 抽取与嵌入的模型面 —— */

/** 抽取器口：一段对话记录 → 事实候选。实现可以是小模型（生产）或
 * 脚本化替身（测试）；输出一律按不可信数据处理。 */
export interface FactExtractor {
  /** 实现标识（入账用，如 "llm:deepseek/chat/deepseek-chat"）。 */
  readonly id: string;
  extract(
    transcript: readonly { role: string; content: string }[],
    ctx: { botId: string; sessionId: string },
  ): Promise<FactCandidate[]>;
}

/** 嵌入器口：文本批量 → 等维向量。维度在构造时定版、运行期不变。 */
export interface EmbeddingProvider {
  /** 模型标识（写入 chunk.model，跨模型不混算的判据）。 */
  readonly id: string;
  readonly dimensions: number;
  embed(texts: readonly string[]): Promise<Float32Array[]>;
}

/** 块整合器口：超限/画像刷新时把旧值压成新值（小模型实现或确定性实现）。 */
export interface BlockConsolidator {
  readonly id: string;
  consolidate(input: {
    label: string;
    description: string;
    currentValue: string;
    incoming: string;
    limit: number;
  }): Promise<string>;
}

/* —— 记忆状态（降级可见面） —— */

/** 分型衰减配置（批 9 · K-51/K-52）：只压召回排序权重、永不删数据；
 * 参数经 status() 可查、经服务选项/开关可关（关时衰减因子恒 1）。 */
export interface MemoryDecayConfig {
  enabled: boolean;
  /** 事实半衰期（毫秒）：缺省 35 天（厂商博客口径、未独立验证，待定标）。 */
  factHalfLifeMs: number;
  /** 笔记半衰期（毫秒）：缺省 4.6 天（同上出处口径）。 */
  noteHalfLifeMs: number;
}

export interface MemoryStatus {
  schemaVersion: number;
  extraction: "on" | "off" | "unavailable";
  /** 抽取器标识；unavailable 时为 null。 */
  extractorId: string | null;
  embedder: "ready" | "unavailable";
  embedderId: string | null;
  /** 排队等待抽取的轮次数（全 bot 合计）。 */
  pendingExtractions: number;
  /** 累计被丢弃的抽取轮次（队列超限，见 T-8-06）。 */
  droppedExtractions: number;
  /** 画像刷新模板（Aru 参考面：日记式/清单式，见 service.consolidate）。 */
  profileTemplate: "diary" | "list";
  /* —— 批 9 新增（可选：旧状态消费者不受影响） —— */
  /** 分型衰减当前配置（可查）。 */
  decay?: MemoryDecayConfig;
  /** 晋级证据硬门阈值（evidenceCount 下限，可调）。 */
  promotionEvidenceThreshold?: number;
  /** 向量阈值 τ（reference/decision 两档，可调、待定标）。 */
  recallThresholds?: { reference: number; decision: number };
  /* —— 第二波批八（W2-08）新增（可选：未装配巩固选项时不出现） —— */
  /** 睡眠巩固状态：裁判可用性、单轮成本上限、最近一轮摘要与在跑
   * 标记（导出/蒸馏取快照边界的判据，见设计 D-5）。 */
  dreaming?: {
    judge: "ready" | "unavailable";
    judgeId: string | null;
    maxCostUsdPerRun: number;
    activeRunId: string | null;
    lastRun: {
      id: string;
      status: ConsolidationRunStatus;
      trigger: ConsolidationTrigger;
      finishedAt?: number;
      entries: number;
      costUsd: number;
    } | null;
  };
  /* —— 批 10（G-61）新增（可选：未装配供应商时不出现） —— */
  /** 外部语义记忆供应商状态：enabled＝当前是否启用（缺省关、显式开）；
   * scopeMode＝作用域档（缺省 isolated）；lastOutcome＝最近一次实际
   * 查询的结局（从未查询为 "none"；excluded/skipped 不是查询不计）。 */
  externalProvider?: {
    id: string;
    enabled: boolean;
    scopeMode: ExternalMemoryScopeMode;
    lastOutcome: ExternalRecallOutcome | "none";
  };
}

/* —— provider 接口形状（Mem0 二期适配定版占位） ——
 * 一期由自研 MemoryService 充当首个 provider 验证形状可用；二期 Mem0
 * 适配器实现同一接口即可替换，调用方（循环缝/工具/面板）不感知实现。 */
export interface MemoryProvider {
  /** 抽取：一段对话 → 候选事实（不直接落库，落库走 reconcile）。 */
  extractFacts(
    botId: string,
    sessionId: string,
    transcript: readonly { role: string; content: string }[],
  ): Promise<FactCandidate[]>;
  /** 对账落库：候选 → 变更清单（含裁决理由）。 */
  reconcile(
    botId: string,
    candidates: readonly FactCandidate[],
    source: MemorySource,
  ): Promise<FactChange[]>;
  /** 召回：组装可直接进上下文的记忆文本。 */
  recall(botId: string, query: string, options?: RecallOptions): Promise<RecallResult>;
  /** 块读（不存在返回 undefined）。 */
  getBlock(botId: string, label: string): MemoryBlock | undefined;
  /** 当前事实集（validTo 为空）。 */
  currentFacts(botId: string): MemoryFact[];
}

/* —— 治理扩展面（批 9）：准入/生命周期/冲突账本 ——
 * 不并入 MemoryProvider 基础形状：批 8 的 provider 契约已定版
 * （contract 测试钉死最小实现可独立成立），治理面作为扩展接口由
 * 支持准入语义的 provider 实现；二期适配器按需补齐。 */
export interface MemoryGovernance {
  /** 决策级事实集：当前、confirmed、无争议——执行面取数口（规格 §5.2）。 */
  decisionFacts(botId: string): MemoryFact[];
  /** 晋级打分（六维＋硬门结论；只读，不改状态）。 */
  promotionScore(botId: string, factId: string): PromotionScore | undefined;
  /** 昇格 tentative → confirmed：只能由非写入者执行且须过硬门。 */
  promoteFact(botId: string, factId: string, actor: PromotionActor): Promise<LifecycleOutcome>;
  /** 降格到 deprecated：必带非空理由；与时态退役正交（validTo 不动）。 */
  deprecateFact(
    botId: string,
    factId: string,
    actor: PromotionActor,
    reason: string,
  ): Promise<LifecycleOutcome>;
  /** 冲突账查询（缺省只回 open；status 给出时按状态过滤）。 */
  listConflicts(botId: string, status?: ConflictStatus): ConflictRecord[];
  /** 人裁队列：最老优先（FIFO）——老化保底的结构性保证（规格 §3.3），
   * 不按相似度/优先级排序，低显著冲突不会被饿死。 */
  conflictQueue(botId: string, limit: number): ConflictRecord[];
  /** 人裁结案：winner 胜出（败方以 refuted-by-conflict 退役并指向胜方）；
   * winner 为 null 表示并存/驳回（只清 contested，账结 dismissed）。 */
  resolveConflict(
    botId: string,
    conflictId: string,
    actor: PromotionActor,
    resolution: { winnerFactId: string | null; note: string },
  ): Promise<{ ok: boolean; reasonCode: string; conflict?: ConflictRecord }>;
}

/* —— 管理面（T-84 批一）：可视化管理＋真删 ——
 * 主人对自家 bot 记忆的受控写面：列/查/详情/改/删收口到服务层
 * 四方法（见 MemoryService），UI 与协议面只许走它、不许直捅 store。
 * 删除语义＝真删（裁决 2026-11-18）：穿透事实行与派生索引，审计侧
 * 只留无内容墓碑；删除≠永久封禁——保留期外同一事实被新对话重新
 * 断言＝新证据，正常入册。 */

/** 墓碑（schema v4）：真删后唯一的库内留痕——只存时间＋类别
 * （predicate 规范化键）＋三元组哈希＋操作者类型，**零原文**。
 * 双用途：「已删记录」列表＋复活抑制（保留期内同哈希候选静默丢弃）。 */
export interface MemoryTombstone {
  id: string;
  botId: string;
  /** 被删事实的 id（行已不存在，仅作对账定位符）。 */
  factId: string;
  /** 类别＝被删事实的 predicate 规范化键（如 "lives-in"）。 */
  categoryKey: string;
  /** sha256(subjectKey|predicateKey|objectKey)——只入哈希不存原文。 */
  keyHash: string;
  /** 操作者类型（PromotionActor.kind 口径：human/consolidator/agent）。 */
  actorKind: string;
  deletedAt: number;
}

/** 管理面事实检索面（分页/筛选/搜索；缺省只看当前事实）。 */
export interface FactSearchOptions {
  /** 关键词：subject/predicate/object 子串（大小写不敏感）。 */
  q?: string;
  lifecycle?: FactLifecycle;
  scope?: string;
  /** 来源种类过滤（MemorySource.kind）。 */
  sourceKind?: MemorySource["kind"];
  /** 缺省 true：只回当前事实（validTo 为空）；false 含历史。 */
  currentOnly?: boolean;
  offset?: number;
  limit?: number;
}

/* —— 睡眠巩固（T-84 第二波批八 · W2-08）：闲时第二遍加工＋变更单 ——
 * 巩固不是新写入路径：它是对已入册事实/笔记的加工（去重合并/同
 * 主题归并/过期淘汰/冲突标记/画像刷新/晋级提议），全部动作经
 * store 既有原语落账且逐条进变更单（consolidation 两表），逐条
 * 可回滚；永不真删（真删是管理面专属）、永不自动晋级（批 9 口
 * 径：分数是评审输入不是自动开关——巩固只产提议条目）。 */

/** 巩固裁判口：语义判读面（生产＝小模型经网关；测试＝脚本替身）。
 * 裁判只回判读结论，不回事实内容、无写库路径（设计 D-6）。 */
export interface ConsolidationJudge {
  /** 实现标识（入账用，如 "llm:deepseek/chat/deepseek-chat"）。 */
  readonly id: string;
  /** 判两条同键事实的 object 是否同义（同义才允许语义合并）。 */
  judgeSameMeaning(input: {
    subject: string;
    predicate: string;
    objectA: string;
    objectB: string;
  }): Promise<{ same: boolean; usage?: { inputTokens: number; outputTokens: number } }>;
  /** 把一簇同主题笔记合并成一条（产出文本经 addNote 入库）。 */
  mergeNotes(input: {
    texts: readonly string[];
  }): Promise<{ text: string; usage?: { inputTokens: number; outputTokens: number } }>;
}

/** 闲时门理由码：不过门即记 deferred 运行账、不抢前台资源。 */
export type DreamingDeferReason = "foreground-active" | "extraction-backlog" | "dreaming-active";

/** 模型遍（P2/P2b）结局：跳过/熔断/出错都明示，不许静默当完成。 */
export type DreamingModelOutcome =
  | "done"
  | "skipped-no-judge"
  | "skipped-no-pricebook"
  | "circuit-break"
  | "judge-error"
  | "not-run";

export type ConsolidationTrigger = "manual" | "scheduled";

export type ConsolidationRunStatus = "running" | "completed" | "deferred" | "failed";

export type ConsolidationEntryKind =
  | "merge"
  | "merge-semantic"
  | "note-merge"
  | "expire"
  | "note-expire"
  | "conflict-open"
  | "profile"
  | "promotion-proposed"
  | "rollback";

/** 巩固运行账（变更单的单头）：一轮一笔，含延期/失败的轮次。 */
export interface ConsolidationRun {
  id: string;
  botId: string;
  trigger: ConsolidationTrigger;
  status: ConsolidationRunStatus;
  deferReason?: DreamingDeferReason;
  startedAt: number;
  finishedAt?: number;
  /** 各 kind 条目数（完成时落账；rollback 条目另计不混入加工计数）。 */
  counts: Partial<Record<ConsolidationEntryKind, number>>;
  modelCalls: number;
  costUsd: number;
  modelOutcome: DreamingModelOutcome;
  /** 成本注记（近似口径/无 usage 按上界记账等，消费方原样呈现）。 */
  costNote?: string;
  error?: string;
}

/** 变更单条目：一项加工动作一行，before/after 为库内行快照
 * （事实行/块值/笔记块行；事件账零正文纪律不涉本表——本表是记
 * 忆库内账）。真删级联会把引用被删事实的条目快照擦除并置
 * rollbackBlocked，防内容借回滚复活。 */
export interface ConsolidationEntry {
  id: string;
  runId: string;
  botId: string;
  /** run 内序号（从 1 起，只进不退——回滚条目续号）。 */
  seq: number;
  kind: ConsolidationEntryKind;
  /** 涉及事实 id（note 类为空数组、走 chunkIds）。 */
  factIds: string[];
  /** 涉及笔记块 id（note 类条目）。 */
  chunkIds?: string[];
  /** conflict-open 条目的冲突账 id。 */
  conflictId?: string;
  /** rollback 条目指向被回滚的条目 id。 */
  refEntryId?: string;
  /** 理由码（duplicate-merged/semantic-merged/expired-unconfirmed/…）。 */
  reason: string;
  /** 加工前快照（被真删擦除后为 null）。形状随 kind：事实类＝
   * MemoryFact[]；profile＝{label, value}；note 类＝MemoryChunk[]。 */
  before: unknown;
  /** 加工后快照（形状同 before；promotion-proposed 与 before 同）。 */
  after: unknown;
  /** promotion-proposed 条目附的六维打分（评审输入）。 */
  score?: PromotionScore;
  rolledBackAt?: number;
  /** 回滚执行者（PromotionActor 口径的 `${kind}:${id}`）。 */
  rolledBackBy?: string;
  /** 真删擦除后置位：本条快照已抹、不可回滚。 */
  rollbackBlocked?: "tombstone";
  createdAt: number;
}

/** 回滚回执（被拒不抛错、返回理由码并入账——与 LifecycleOutcome 同例）。 */
export interface RollbackOutcome {
  ok: boolean;
  /** 结果/拒绝理由码（rolled-back／rollback-state-drift／
   * rollback-fact-missing／rollback-blocked-tombstone／
   * rollback-not-rollbackable／rollback-already-done／entry-not-found）。 */
  reasonCode: string;
  entry?: ConsolidationEntry;
}

/** 一轮巩固的结局回执（runDreaming 返回；deferred 不是错误）。 */
export interface DreamingOutcome {
  run: ConsolidationRun;
  entries: ConsolidationEntry[];
}

/** 事实详情（管理面）：事实全字段＋引用情况——删除前让主人看清
 * 这条事实还被谁引用、删了会摘掉哪些账。 */
export interface FactDetail {
  fact: MemoryFact;
  /** 派生索引块数（chunks kind=fact 指向本条的行数）。 */
  chunkCount: number;
  /** 牵连本条的 open 冲突账 id。 */
  openConflictIds: string[];
  /** supersededBy 指向的继任事实是否仍在库（false＝指针已悬空/无继任）。 */
  supersededByAlive: boolean;
  /** mergedFrom 中仍在库的条数。 */
  mergedFromAlive: number;
  /** 哪些事实的 mergedFrom 含本条（本条被合并进谁）。 */
  referencedBy: string[];
}
