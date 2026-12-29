// 编程循环（批 4）公共类型：模型口、审批口、硬顶与终局形状。
// 循环不直连任何供应商：模型调用一律经 ModelEngine 口（生产实现＝
// gateway-engine.ts 走自研网关；测试以脚本化替身经真实网关全链路驱动）。
import type {
  ImageInputMode,
  ReasoningEffort,
  UnifiedMessage,
  UnifiedRequest,
  UnifiedResult,
} from "../../access/types.js";

export type { ImageInputMode, ReasoningEffort };
import type { ActorRef } from "../events.js";
import {
  sanitizeDeductionBudget,
  type DeductionBudget,
  type DeductionRole,
} from "./deduction.js";
import {
  sanitizeStandingDelegationGrants,
  type ComposerSegment,
  type StandingDelegationGrant,
} from "../composer-segments.js";
import type { ReferenceCandidate } from "./reference-candidate.js"; /* D25 */
import type { RunImageCred, RunMode } from "./run-types.js"; /* D22 */
export type { RunImageCred, RunMode }; /* D22: 定义迁 run-types 叶，导出面不变 */
import type { AuxCreds } from "../../access/model-cred.js";

export type { AuxCreds };

/**
 * 引擎归因快照（503 真兜底批）：一次成功调用实际由哪条链条目
 * served（与 gateway 的 ServedBy 同构，指纹级——keyRef 永不含钥
 * 本体）。**内部字段**：只许进 loop/finished 内部字段与日志，
 * 禁止进任何投影/标题/用户面（与 errorDetail 同契约）。
 * 唯一例外（T-169 F1，2026-12-02）：protocol 层经
 * servedUsageAttribution 白名单派生四个标量（servedEntryId/
 * servedModel/fallbackReason/servedPriorStatus）进完成载荷与
 * state 用量视图，供站点结算/归因消费——本对象原文（含 keyRef、
 * vendor、track、attempts）仍永不出，边界见 protocol/events.ts。
 */
export interface EngineServedBy {
  vendor: string;
  track: string;
  model: string;
  keyRef: string;
  chainIndex: number;
  attempts: number;
  direct: boolean;
  /** 条目 id（装配侧 ChainEntry.id；缺省由网关按下标派生）。 */
  entryId?: string;
}

/**
 * 一个 run 窗口内的引擎归因（503 真兜底批）：fallbackUsed 的判定
 * 式写死为「实际 served 的条目 id ≠ 链首条目 id」——同条目换钥
 * 不算切换了通道。fallbackReason＝主通道失败的 failureClass
 * （内部字段，供告警与成本监控，不进用户面）。
 */
export interface EngineRunAttribution {
  servedBy?: EngineServedBy;
  fallbackUsed: boolean;
  fallbackReason?: import("./failure-class.js").FailureClass;
}

/** 模型口：循环对模型面的唯一依赖（一轮请求→一轮结果）。 */
export interface ModelEngine {
  /** 引擎标识（日志与准入登记用，如 "ollama/local/qwen3"）。 */
  readonly id: string;
  complete(request: UnifiedRequest): Promise<UnifiedResult>;
  /**
   * 可选归因口（503 真兜底批）：run 开始时以 markAttribution 取
   * 游标，收尾时以 runAttributionSince 读本 run 窗口的归因——引擎
   * 实例按（会话, 凭据）缓存复用，窗口切分靠游标不靠实例新生。
   * 未实现本口的引擎（测试替身等）行为与既往逐字一致。
   */
  markAttribution?(): number;
  runAttributionSince?(mark: number): EngineRunAttribution | undefined;
  /**
   * 可选流式口（批 5 修复批）：一边经 sink 交付增量块一边收口为完整结果。
   * 契约：sink 只收到 text-delta / reasoning-delta（done 块由返回值承载）；
   * 返回结果与同请求 complete() 的结果同构（文本＝增量拼接）。循环在引擎
   * 提供本口时优先走流式；缺省引擎行为与批 4 完全一致。中途失败语义＝
   * 抛出（已交付增量不回收；网关层另有「已出流不切换」纪律，见网关文档）。
   */
  stream?(
    request: UnifiedRequest,
    sink: (chunk: { type: "text-delta" | "reasoning-delta"; text: string }) => void,
  ): Promise<UnifiedResult>;
}

/** 记忆上下文口（批 8 缝，只增）：run 开始时按任务取一段记忆文本，
 * 循环把它拼在本轮系统提示之后（本轮有效，不改循环的恒定前缀基线；
 * 指纹按拼接后的有效前缀计算，缓存观测据此如实反映记忆变化）。 */
export interface MemoryContextRequest {
  sessionId: string;
  actor?: ActorRef;
  task: string;
  /**
   * 本 run 的档位显示名（白标身份补强批）：发送方在 run 请求里自
   * 报的原样值、未经校验——严格三名校验在事实段侧
   * （platformFactsForUser）做，非法值永不进提示文本。缺省＝未传。
   */
  modelDisplayName?: string;
  /** User-own-API model identity for this run; sanitized in platform facts. */
  ownModelIdentity?: { provider?: string; model?: string };
  /**
   * 本 run 的会话语言锚（语言锚定批）：发送方自报的用户已知语言
   * 原样值、未经校验——严格 15 语 canonical 代码校验在事实段侧
   * 做，非法值永不进提示文本。缺省＝未传（按输入判断的旧口径）。
   */
  language?: string;
  /**
   * 本 run 是否轻回合（T-147）：循环按文本判定（isLightChatText
   * ＋纠正/指代/带图三闸）得出、原样透传——装配侧据此把平台事
   * 实/行为纪律段切到核心层（轻场景不注入全文层）。纯呈现口径：
   * 不参与任何权限/计费/路由判定。缺省＝未传（全文层口径）。
   */
  lightTurn?: boolean;
  /**
   * 本 run 的账号事实（账号事实喂给批，2026-11-28）：发送方按
   * 本账号实时组装的两份名单（已连接外部应用显示名＋可委派外
   * 部 agent 显示名），原样透传——严格清洗与渲染在事实段侧
   * （platformFactsForUser）做，非法/越界内容永不进提示文本。
   * 纯呈现口径：不参与任何权限/计费/路由判定。缺省＝未传。
   */
  accountFacts?: RunAccountFacts;
  /**
   * 本 run 的主人亲笔提及段（T-166 一期）：协议受理点已过形状
   * 卫生（sanitizeComposerSegments）的段列——只经 memoryContext
   * 钩子透传给事实段渲染为「亲笔段执行指令」（动态附加，不进
   * 稳定前缀）；发起门核对走装配登记的另一份底本，两处同源同
   * 一份受理卫生结果。缺省＝未传（本 run 无亲笔段）。
   */
  composerSegments?: ComposerSegment[];
  /**
   * 本 run 被主人逐助手关掉的内置工具名（tool-wiring slice 1）：
   * 循环原样透传给 memoryContext 钩子，装配侧据此从工具数事实句
   * 扣除并渲染「已关名单」附加段——关掉的工具不下发、不宣称。
   * 缺省＝未传（无禁用，组装逐字不变）。
   */
  disabledTools?: readonly string[];
}

/**
 * 账号事实的线上形状（账号事实喂给批）：只承载显示名——client
 * id、agent ref、任何凭据一概不在此结构里。两份名单各自独立
 * 可选：缺席＝发送方没报，在场（含空数组）＝事实。
 */
export interface RunAccountFacts {
  connectedApps?: string[];
  delegableAgents?: string[];
  /**
   * 本账号机器人显示名（互派一期 M5，2026-11-28）：与名册快照
   * 同源同批组装——事实段渲染的「本账号机器人」名单与 peer_fetch
   * 兄弟清单、委派 roster 内部段是同一份名册的三个投影，永不
   * 打架。只承载显示名（同上纪律）。缺席＝发送方没报。
   */
  bots?: string[];
}

/**
 * 记忆上下文的结构化回执（提示缓存阶段 1 拆分）：提供者能把段文
 * 按稳定性分开时返回本形——stable＝跨回合字节稳定的段（平台事
 * 实/行为规程等固定段），recall＝逐 run 可变的记忆召回。循环据此
 * 把稳定段提到动态段之前组装、给 Anthropic 轨留出可缓存前缀；
 * 返回字符串的旧提供者行为逐字不变（整段按旧序拼在基线之后、
 * 不拆分）。两字段都缺省＝本 run 无记忆段。
 */
export interface MemoryContextParts {
  recall?: string;
  stable?: string;
  /**
   * 事实段的动态附加（语言锚/档位句/工具数句等逐 run 可变的小
   * 段）：与 recall 同入动态桶（排在 recall 之后），不许混进
   * stable 污染缓存前缀。
   */
  dynamic?: string;
}

export type MemoryContextProvider = (
  info: MemoryContextRequest,
) => Promise<string | MemoryContextParts | undefined> | string | MemoryContextParts | undefined;

/** 技能上下文口（全量补迁接线，T-22）：run 开始时按会话取该 bot
 * 已启用技能的注入文本（SkillStore.skillsSystemText 的装配面），
 * 循环把它拼在记忆段之后——技能是常驻规程，先于本轮的意图注记。 */
export interface SkillsContextRequest {
  sessionId: string;
  actor?: ActorRef;
  task: string;
}

export type SkillsContextProvider = (
  info: SkillsContextRequest,
) => Promise<string | undefined> | string | undefined;

/** 领域包注入点（T-84 批二十八）：resident＝会话常驻层（每步重渲染、
 * 压缩后天然在场）；turn＝每轮组装注入（run 开始渲染一次、run 内
 * 恒定）。两点都只进动态区、永不拼进系统提示链（设计 §3.1 纪律 1）。 */
export type PackageInjectionPoint = "resident" | "turn";

/** 注入 applied 逐包账目（D-8＝A：applied 按触发/按 run 汇总落事件，
 * chars 为含框架块头的渲染字符数——进上下文的真实体量）。 */
export interface PackageInjectionAppliedEntry {
  package: string;
  chars: number;
}

/** 注入失败逐包账目（D-8＝A：failed 逐条）：reason 为机器可读短码
 * （如 total-cap-exceeded），细节归呈现面后补（设计 §五推演 8）。 */
export interface PackageInjectionFailedEntry {
  package: string;
  point: PackageInjectionPoint;
  reason: string;
}

/** 注入挂起逐包账目：包有待确认更新时整包注入挂起（points 为该包
 * 声明的全部注入点）；更新裁决落定后下一 run 起恢复或换新。 */
export interface PackageInjectionSuspendedEntry {
  package: string;
  points: PackageInjectionPoint[];
}

/**
 * 一次 run 的领域包注入快照（批二十八）：run 开始由提供者按当前
 * 注册表状态取一次（同一 run 内只许一份快照——中途包更新不混注，
 * 设计 §五推演 10）；常驻块在 run 内每步按本快照重渲染（字节恒定），
 * 轮次块 run 内恒定。块正文已含逐包框架块头框定，循环只负责按钉死
 * 顺序放进动态区与落事件账，不读包内容本身。
 */
export interface PackageInjectionSnapshot {
  /** 快照的 bot 作用域（注册表按 botId 索引，循环不写死 bot 名）。 */
  botId: string;
  residentBlock: string | null;
  turnBlock: string | null;
  residentApplied: PackageInjectionAppliedEntry[];
  turnApplied: PackageInjectionAppliedEntry[];
  failed: PackageInjectionFailedEntry[];
  suspended: PackageInjectionSuspendedEntry[];
}

/** 领域包注入口（批二十八缝，只增）：run 开始时循环按会话问一次，
 * 提供者（装配侧 PackageInjector）现读注册表回快照。与技能口的区
 * 别在落点：技能段拼进有效系统提示（入指纹），包注入只进动态区
 * （不入指纹、不入历史）。提供者抛错时循环以无注入继续并逐条落
 * 失败事件——注入是增强面，永不拦 run（设计 §3.1 失败总则）。 */
export interface PackageInjectionRequest {
  sessionId: string;
  actor?: ActorRef;
}

export type PackageInjectionProvider = (
  info: PackageInjectionRequest,
) => Promise<PackageInjectionSnapshot | undefined> | PackageInjectionSnapshot | undefined;

/** 生效档案生成参数（T-84 批四十二，G-04）：run 开始解析一次的
 * 请求级生成参数——来源是生效档案（包面 4 默认＋Bot 自有档案的
 * 读取兜底合成，合成序与 precedence 在 packages/profile-defaults
 * 定死，本层只消费映射后的结果）。字段全部可选：undefined＝该
 * 参数不进引擎请求（与未接线时逐字一致）。botId 为解析作用域
 * （托管按 bot 隔离的凭据，进 loop/profile-applied 事件留痕）；
 * packageAppliedPaths 为其中来自包默认的叶路径（来源账）。 */
export interface GenerationProfile {
  botId?: string;
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  /** 档案 thinkingBudget 的字符串档映射（数字型预算无请求级表
   * 示，不映射——见 profile-defaults 的映射注释）。run 级
   * LoopRunOptions.effort 恒优先于本字段。 */
  reasoningEffort?: "off" | "light" | "medium" | "high" | "max";
  packageAppliedPaths?: string[];
}

/** 生效档案口（批四十二缝，只增）：run 开始时循环按会话问一次，
 * 提供者（装配侧）现读现算该 bot 的生效档案并映射成请求参数。
 * 与包注入口同一失败纪律：提供者抛错时循环以无参数继续并落
 * loop/profile-failed——档案是增强面，永不拦 run。 */
export interface GenerationProfileRequest {
  sessionId: string;
  actor?: ActorRef;
}

export type GenerationProfileProvider = (
  info: GenerationProfileRequest,
) => Promise<GenerationProfile | undefined> | GenerationProfile | undefined;

/** 项目上下文请求（T-84 特色批六）：run 开始时循环按会话问一
 * 次——会话归属哪个项目、按本轮任务取哪些资料，都由提供者
 * （装配侧 ProjectStore 适配）判定，循环不读项目表本身。 */
export interface ProjectContextRequest {
  sessionId: string;
  actor?: ActorRef;
  task: string;
}

/**
 * 一次 run 的项目上下文快照（特色批六）：run 开始取一次（run
 * 中途改项目/迁资料，下一 run 起生效，与包快照同一纪律）。
 * block 已含框定语与纳入的资料正文（项目指令＋资料，预算内全
 * 量、超限按相关性裁剪）；账目字段供循环落 project/context-
 * applied 事件——裁剪必须留痕，事件只记账目不记正文。
 */
export interface ProjectContextSnapshot {
  projectId: string;
  block: string;
  materialsIncluded: number;
  materialsTrimmed: number;
  truncated: boolean;
  filesUnavailable: number;
  chars: number;
}

/** 项目上下文口（特色批六缝，只增）：会话无项目时提供者回
 * undefined，循环零事件零块、组装逐字不变。与包注入口同一失
 * 败纪律：提供者抛错时循环以无项目上下文继续并落 project/
 * context-failed——项目是增强面，永不拦 run。 */
export type ProjectContextProvider = (
  info: ProjectContextRequest,
) => Promise<ProjectContextSnapshot | undefined> | ProjectContextSnapshot | undefined;

/** 研究运行请求（T-84 特色批八）：run 起点循环向台账开研究。 */
export interface ResearchRunRequest {
  sessionId: string;
  actor?: ActorRef;
  task: string;
}

/** 研究收尾汇总（特色批八）：台账 end 的回执，循环落 research/finished。 */
export interface ResearchRunSummary {
  searches: number;
  fetches: number;
  pins: number;
  capped: boolean;
  reportPath?: string;
}

/** 研究预算（特色批八）：begin 回执携带，循环落 research/started 账目。 */
export interface ResearchCaps {
  maxSearches: number;
  maxFetches: number;
}

/**
 * 研究 hooks 口（特色批八缝，只增）：begin 在 run 起点开研究并
 * 回协议块（块进组装动态区末位，不入指纹、不入历史）；end 在
 * finish 落账前收台账并回汇总。两口均为同步面（台账是纯内存
 * 同步状态机，finish 闭包同步收口的形状使然）。仅当 run 带
 * researchMode 时循环才问本口；缺省（未注入或本轮未开研究模
 * 式）组装与事件逐字不变。begin 抛错时循环以无协议块继续并
 * 落 research/failed（增强面纪律，与项目口同款）。
 */
export interface ResearchRunHooks {
  begin: (info: ResearchRunRequest) => { block: string; caps: ResearchCaps } | undefined;
  end: (info: ResearchRunRequest) => ResearchRunSummary | undefined;
}

/** 社会研究运行请求（T-84 第二波批二十七）：run 起点循环向社会台账开研究。 */
export interface SocialRunRequest {
  sessionId: string;
  actor?: ActorRef;
  task: string;
}

/** 社会研究收尾汇总（批二十七）：台账 end 的回执，循环落 social/finished。 */
export interface SocialRunSummary {
  scans: number;
  pins: number;
  capped: boolean;
  briefPath?: string;
}

/** 社会研究预算（批二十七）：begin 回执携带，循环落 social/started 账目。 */
export interface SocialCaps {
  maxScans: number;
  maxPostsPerPlatform: number;
  maxPins: number;
}

/**
 * 社会研究 hooks 口（批二十七缝，只增）：与 ResearchRunHooks 同
 * 式——begin 在 run 起点开台账并回协议块；end 在 finish 落账前
 * 收台账并回汇总。仅当 run 带 socialMode 时循环才问本口；与
 * researchMode 互斥（server 受理段 400 拒双开）。begin 抛错时
 * 循环以无协议块继续并落 social/failed（增强面纪律）。
 */
export interface SocialRunHooks {
  begin: (info: SocialRunRequest) => { block: string; caps: SocialCaps; windowDays: number } | undefined;
  end: (info: SocialRunRequest) => SocialRunSummary | undefined;
}

/** 图片转述口（T-29 B7）：vision-first/both 模式下，组装层在模型
 * 分发前把图片引用交给本口转成文本（装配侧接 OCR/看图槽位，
 * FunctionalRouter 的 ocr 槽位即其来源）。转述失败/未注入时循环
 * 降级为 inline 直发并落 loop/image-input 事件，永不挡回合。 */
export interface ImageDescribeRequest {
  sessionId: string;
  actor?: ActorRef;
  refs: string[];
}

export type ImageDescriber = (info: ImageDescribeRequest) => Promise<string>;

/** 回合来源（T-37 情绪批，只增）：interactive＝用户当面回合（过
 * 罢工闸、计情绪触发）；automation＝定时/自动化回合（不过闸、不计
 * 触发，罢工期间照常执行并落绕行账）；delegation＝被委托回合（与
 * automation 同口径）。缺省 interactive。来源只影响情绪层处置，
 * 不改变循环的任何其他语义。 */
export type TurnOrigin = "interactive" | "automation" | "delegation";

/** 情绪回合口（T-37，只增）：回合开始、拼装之前由循环问一次——
 * 罢工闸与心情注记出自同一提供者（设计 §2）。verdict 为 strike 时
 * 循环以 refused 收口（不进模型分发、不进工具管线）；proceed 时
 * note（若有）拼在意图注记之后。提供者永不抛错是引擎侧纪律；
 * 循环对抛错兜底为「无注记继续回合」＋emotion/degraded 入账。 */
export interface EmotionTurnRequest {
  sessionId: string;
  actor?: ActorRef;
  task: string;
  origin: TurnOrigin;
}

export type EmotionTurnVerdict =
  | { kind: "proceed"; note?: string }
  | { kind: "strike"; text: string; summary: string };

export interface EmotionTurnProvider {
  beginTurn(info: EmotionTurnRequest): Promise<EmotionTurnVerdict> | EmotionTurnVerdict;
}

/** 轮末通知口（批 8 缝，只增）：finish 落账后同步触发；钩子必须自理
 * 异步与错误（循环不等待、钩子抛错不影响 run 结果——抽取等后台工作
 * 在钩子内部入队自管）。 */
export interface TurnEndNotice {  sessionId: string;
  actor?: ActorRef;
  status: LoopRunStatus;
  /** 本 run 的完整历史（含本轮 user/assistant/tool 消息）。 */
  messages: readonly UnifiedMessage[];
  /** 本回合的答来自答复缓存回放（T-84 第二波批十四，W2-14）：
   * 记忆抽取等消费者据此跳过重复入队（同一问答已在源 run 抽取
   * 过）；缺省＝模型真跑的回合。 */
  cacheServed?: boolean;
  /** 本 run 的功能分槽凭据（model-slots batch1）：轮末消费者
   * （记忆抽取）据此用用户自己的槽钥出网；缺席＝未配置/已关闭，
   * 托管回合诚实跳过，绝不回落平台钥。只活内存。 */
  auxCreds?: AuxCreds;
}

export type TurnEndHook = (info: TurnEndNotice) => void;

/** 用户回合开始通知口（B-M03 第二批，只增）：仅用户来源回合
 * （origin 缺省/interactive）触发，automation/delegation 不触
 * 发。装配侧据此接「新消息抢话」类旁路动作（如打断同会话正在
 * 播的 utterance）。钩子同步触发、抛错被循环吞掉——旁路动作
 * 失败不许挡回合。 */
export interface UserTurnStartNotice {
  sessionId: string;
  actor?: ActorRef;
  origin: TurnOrigin;
}

export type UserTurnStartHook = (info: UserTurnStartNotice) => void;

/** 循环级审批者请求（管线 ApprovalRequest 的循环面投影＋原始参数）。 */
export interface LoopApprovalRequest {
  callId: string;
  tool: string;
  source: "builtin" | "mcp" | "plugin";
  args: Record<string, unknown>;
  argsDigest: string;
  summary: string;
  sessionId: string;
  actor?: ActorRef;
  /** 目标资源版本标识（T-84 双时钟第三机制）：管线探针给出时随行，审批面入卡面详情备查。 */
  resourceVersion?: string;
  /** 卡面摘要的摘要（T-84 批二 consent binding）：管线对将要呈现的摘要算定，随卡入账。 */
  summaryDigest?: string;
  /** 效果描述（T-84 批二）：工具 effectOf 派生或管线缺省，卡面呈现与绑定用。 */
  effect?: import("../../tools/types.js").ApprovalEffect;
  /** 运行模式（T-84 批七，U-1）：自运行装配清单派生携带——审批
   * 队列条目据此知道这张卡属于有人还是无人值守运行（无人值守的
   * 卡只可能是漏网 ask，处置口径见 U-7）。 */
  mode?: RunMode;
  /** 预审标注（T-84 批八，第十二批透传）：管线在确定开票后算出的
   * 确定性标注——只是建议，永不参与放行判定；此前在 gate 转换处
   * 被丢弃，卡面看不到。type-only 引用（与 agent-loop 既有引用同例）。 */
  preReview?: import("../../protocol/pre-review.js").ApprovalPreReview;
  /** 范围标记（T-84 第二波批五，W2-05）：范围锁的扩围问询带此字段
   * （值＝范围单位）——审批面/回放据此区分范围卡与工具卡，不靠
   * summary 文本猜。工具风险审批的请求永不带此字段。 */
  scopeUnit?: string;
}

export type LoopApprovalDecision =
  | { decision: "allow"; reason?: string; approver?: string }
  | {
      decision: "deny";
      reason: string;
      approver?: string;
      /** deadline 到点自解产生的拒绝（2026-11-28 超时算拒绝）：
       * 与审批者亲手拒绝区分——管线据此把落账 code 记
       * approval-timeout，reason 保持人话超时说明。 */
      timeoutRejected?: boolean;
    }
  | {
      decision: "allow-edited";
      editedArgs: Record<string, unknown>;
      reason?: string;
      approver?: string;
    };

/**
 * 循环级审批者：批 5 的审批卡通道实现它。未注入审批者时循环不给管线
 * 装闸——ask 类调用由管线 fail-closed 自动拒绝（批 3 语义，不放宽）。
 */
export interface LoopApprover {
  decide(request: LoopApprovalRequest): Promise<LoopApprovalDecision>;
}

/** 硬顶配置（定版三件套＋步数宽松兜底）。任一项缺省即不限（但建议全配）。 */
export interface LoopLimits {
  /** 钱顶：本 run 累计美元成本上限（按 PriceBook 折算）。 */
  maxCostUsd?: number;
  /** 调用顶：本 run 模型调用次数上限（含压缩/法官调用——都是真金白银）。 */
  maxModelCalls?: number;
  /** 时间顶：本 run 总时长上限（毫秒）。 */
  maxDurationMs?: number;
  /** 单命令时间顶（毫秒）：装配 tools 时应同值写入 BuiltinDeps.defaultTimeoutMs。 */
  perCommandTimeoutMs?: number;
  /** 步数顶：宽松防死循环兜底（一步＝一次模型调用＋其工具分发）。 */
  maxSteps?: number;
}

export type LoopCapKind = "money" | "calls" | "time" | "steps";

/**
 * run 终态原因码（T-84 第二波批二冻结，与 W2-17 共用；docs §15）：
 * loop/finished 恒带。派生与纪律见 run-terminal.ts——只增不改，
 * budget-circuit-break 只由框架熔断产生、泛 failed 永不由熔断产生。
 */
export type RunReasonCode =
  | "completed"
  | "cap-money"
  | "cap-calls"
  | "cap-time"
  | "cap-steps"
  | "budget-circuit-break"
  | "budget-quote-required"
  | "plan-deviation"
  | "stalled"
  | "refused-admission"
  | "refused-strike"
  | "cancelled"
  | "failed";

export type LoopRunStatus =
  | "completed"
  | "capped"
  | "stalled"
  | "refused"
  | "failed"
  /** 外部取消（T-32 G-7）：signal abort 后在最近步/工具边界收口。 */
  | "cancelled";

/**
 * 单 run 预算（T-84 第二波批二，W2-02）：任务前预估＋预留＋省着干。
 * reservationUsd＝用户/上层确认过的本 run 钱面硬顶（框架熔断以它
 * 为准，模型改不了）；estimate 一般不由调用方自带（预估必须出自
 * 框架，防自报低预估绕报价门）——仅装配侧先经 estimateRunCost 取
 * 得的快照可随 run 带来，循环原样采用并入账。
 */
export interface LoopBudgetOptions {
  reservationUsd?: number;
  frugal?: boolean;
  estimate?: import("./cost-estimate.js").CostEstimate;
}

/**
 * 装配级预算策略（T-84 第二波批二）：部署参数，经 server-main 的
 * AF_BUDGET_* env 录入。两字段都缺省＝策略未装（既有行为逐字不
 * 变）；任一生效即激活本 run 的预算段（估/门/留/熔断/同账）。
 */
export interface LoopBudgetPolicy {
  /** 报价门阈值（美元）：预估 expected 超过它且 run 未带已确认
   * 预留 → refused(budget-quote-required)，零花费先报价再确认。 */
  quoteThresholdUsd?: number;
  /** 自动预留系数（≥1）：run 未带预留时按预估派生预留——标准
   * 锚 high、frugal 锚 expected，再乘本系数。缺省＝不自动预留。 */
  autoReserveHeadroom?: number;
}

export interface LoopUsageTotals {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  /** 缓存写入输入 token（Anthropic 形 usage 单列；其余轨恒 0）。 */
  cacheWriteInputTokens: number;
  costUsd: number;
  /**
   * 本 run 内 video_parse 成功次数（机主 2026-11-20 令：解析动作本身
   * 不烧 API token，但按次与积分挂钩——结算面按此数加扣固定积分）。
   * 只认管线裁决的 ok 结局：解析失败一律抛 ToolError 走 error 结局，
   * 天然不入账；与 token 账分开记数，不折进 costUsd。
   */
  videoParseCount: number;
}

/* —— 运行完成四段清单（T-84 第二波批七，W2-07）：run 收尾时由装
 * 配侧注入的提供者派生（实现在 protocol/run-checklist.ts，只从
 * ActionLedger＋InterruptHub＋事件日志真实状态派生），随结果与
 * loop/finished 载荷同账（与 budget/plan 同账块同例）。内核只定
 * 形状，不知派生来源。 —— */

/** 已办/待发段的动作条目（ActionLedger 记录的投影）。 */
export interface RunChecklistActionItem {
  actionId: string;
  tool: string;
  /** ledger 状态原样：done/not-done/voided（已办）或 intent/executing（待发）。 */
  state: string;
  via?: string;
  intentAt: number;
  outcomeAt?: number;
  /** intentAt 早于本 run 起点＝上一 run 遗留（收尾快照如实区分）。 */
  carriedOver: boolean;
}

/** 已回段的裁决条目（protocol/resume 事件的投影）。 */
export interface RunChecklistAnswerItem {
  interruptId: string;
  kind: string;
  /** 类别派生（与待批堆同口径）：tool＝工具审批、scope＝范围外调用、confirm＝其余中断类。 */
  category: "tool" | "scope" | "confirm";
  decision: string;
  /** human＝人工裁决、timeout＝到点自动落定、invalidated＝作废——三者必须可区分。 */
  via: string;
  approver?: string;
  at: number;
}

/** 挂起段条目：仍等人的中断与结果不明的动作（人工队列）两源。 */
export interface RunChecklistHangingItem {
  source: "interrupt" | "action-unknown";
  interruptId?: string;
  actionId?: string;
  kind?: string;
  tool?: string;
  openedAt: number;
  deadline?: number;
  carriedOver?: boolean;
}

export interface RunChecklistSegment<T> {
  count: number;
  items: T[];
  /** items 被上限截断时＝count − items.length。 */
  truncated?: number;
}

export interface RunChecklist {
  /** 已办：本 run 窗口内办结的动作（终态三态分列计数，不粉饰）。 */
  done: RunChecklistSegment<RunChecklistActionItem> & {
    byState: { done: number; notDone: number; voided: number };
  };
  /** 已回：本 run 窗口内落定的裁决（含超时落定，via 区分）。 */
  answered: RunChecklistSegment<RunChecklistAnswerItem>;
  /** 待发：收尾时点已记账未执行的动作（intent/executing 快照）。 */
  toSend: RunChecklistSegment<RunChecklistActionItem>;
  /** 挂起：收尾时点仍等人的中断＋结果不明的动作。 */
  hanging: RunChecklistSegment<RunChecklistHangingItem>;
}

/** 清单提供者入参：run 的窗口坐标（起点墙钟＋会话 seq 下界）。 */
export interface RunChecklistContext {
  sessionId: string;
  actor?: ActorRef;
  startedAtMs: number;
  sinceSeq: number;
}

/**
 * 清单提供者（装配注入）：同步、无网络、无等待锁，成本以会话
 * 事件/账本条目数为界（契约见 AgentLoopOptions.runChecklist）。
 */
export type RunChecklistProvider = (ctx: RunChecklistContext) => RunChecklist | undefined;

export interface LoopRunResult {
  status: LoopRunStatus;
  sessionId: string;
  /**
   * 运行结果层收尾词（T-84 批七，U-6b）：仅无人值守运行落——
   * 存在未被替代的装配拒绝（改写 deny/无审批者 deny）时为
   * "incomplete"，否则 "success"。这是结果层派生词，不进
   * LoopRunStatus 枚举；落到动作账本时映射其 not-done 三态。
   */
  outcome?: "success" | "incomplete";
  /** completed 时的模型收尾文本。 */
  finalText?: string;
  /** capped 时触发的顶。 */
  cap?: LoopCapKind;
  /** 终态原因码（T-84 第二波批二）：finish 恒落，与 loop/finished 同值。 */
  reasonCode?: RunReasonCode;
  /** 撞墙信号（T-84 第二波批二十八，W2-28）：仅 failed 且错误经
   * run 尾 catch 分类的 run 带——正交元数据，不进 RunReasonCode
   * （接力不是终态，原 run 恒 failed＋"failed"）；协议层接力派发
   * 只读此字段判定，W2-17 只读不改判。与 loop/finished 同值。 */
  wallSignal?: import("./relay.js").RelayWallSignal;
  /** 撞墙原错误码（AccessError code 或 message 首行截断）：与
   * wallSignal 成对出现，留痕供分类表对账。 */
  wallCode?: string;
  /** 预算同账块（T-84 第二波批二）：仅预算激活的 run 带——预估/
   * 预留/实耗/偏差一处合拢，W2-17 成本台只读此块。 */
  budget?: import("./cost-estimate.js").BudgetOutcome;
  /** 计划同账块（T-84 第二波批三）：仅带已批准计划的 run 带——
   * 卡/消费/偏差一处合拢，W2-17 回放只读此块。 */
  plan?: import("./plan.js").PlanOutcome;
  /** 推演摘要同账块（T-234 D3）：仅本 run 有已接受 deduction
   * record 时带——判形/定卦方式/最高验证档，计划卡两栏与完成
   * 载荷的同源数据。无 record 整体缺省（不编造判形）。出口经
   * protocol 层 deductionFromFinished 白名单派生。 */
  deduction?: import("./deduction.js").DeductionRunSummary;
  /** 追问建议筹码（T-231 B1）：仅 completed 且本 run 有已接受
   * suggestions 时带（1–3 条，条数帽按推演预算档位 free≤2、其
   * 余≤3；每条 trim 后 2–80 码点、单行、无控制字符、不以
   * / $ # @ + 开头、已去重）。cancelled/failed/capped 与缓存
   * 命中服务回合不带；无字段不渲染。与 loop/finished 同值，
   * 出口经 protocol 层 suggestionsFromFinished 白名单派生。 */
  suggestions?: string[];
  /** 四段清单同账块（T-84 第二波批七）：仅装配注入了清单提供者
   * 且其成功派生时带——未注入/提供者回 undefined 时本字段与
   * checklistError 一并整体缺省（与未接线逐字一致）。 */
  checklist?: RunChecklist;
  /** 清单提供者抛错时的留痕（message 原文）：只带此字段、无
   * checklist——清单失败不许改写 run 终局，也不许静默吞。 */
  checklistError?: string;
  /**
   * 失败进度结转标记（TG 稳定性修复批，2026-11-23）：仅 failed 且
   * 本 run 清单里确有已办结动作（done.byState.done＞0）时置真——
   * 语义＝「这些已完成步骤会结转给下一轮」：下一轮 run 起点据此
   * 从本 run 的 loop/finished 载荷派生结转注记拼进其首条 user
   * 消息（已完成清单＋未竟动作），让重试是续跑不是重来。其余
   * 终局整体缺省（与未接线逐字一致）。与 loop/finished 同值。
   * 注意与 RunChecklistActionItem.carriedOver 区分：那是条目级
   * 「来自上一 run」的入账标记，本字段是 run 级「将结转给下一
   * run」的出账标记。
   */
  carriedOver?: boolean;
  /** 答复缓存同账块（T-84 第二波批十四，W2-14）：命中服务回合
   * 带 served 形（answeredAt/ageMs/keyHash），源 run 入账带
   * stored 形；其余 run 整体缺省。W2-17 成本台只读此块对位——
   * served 回合须显式单列、不进任何成本均值/偏差分母。 */
  cache?: import("./answer-cache.js").AnswerCacheOutcome;
  /** 上下文峰值同账块（T-84 第二波批十三，W2-13）：仅跑到过步
   * 循环的 run 带——本 run 历史 token 峰值＋按压缩阈值派生的
   * 等级，健康度读面只读此块定现行等级（protocol §26）。 */
  contextPeak?: {
    historyTokens: number;
    level: import("./context-health.js").ContextLevel;
    threshold: number | null;
  };
  /** 人话终局说明（capped/stalled/refused/failed 必带）。 */
  summary: string;
  /**
   * 失败分类码（503 真兜底批）：仅 run 尾 catch 收口的 failed 带
   * ——**用户面安全**（可随 summary 进标题/失败文案），五类枚举
   * 见 failure-class.ts。与 loop/finished 同值。
   */
  failureClass?: import("./failure-class.js").FailureClass;
  /**
   * 终局失败的 HTTP 状态（T-169 F1）：仅 run 尾 catch 收口的
   * failed 带——**内部字段**，契约同 errorDetail；唯一派生出口
   * 是 protocol 层 servedPriorStatus（见 events.ts 边界注）。
   * 无可读状态（网络类/无 status 错误）时缺省，不编数。
   */
  failureStatus?: number;
  /**
   * 原始错误全文（503 真兜底批）：仅 run 尾 catch 收口的 failed
   * 带——**内部专用**，只许进 loop/finished 事件的内部字段与
   * 日志，**禁止**进任何投影（protocol/state.ts）、run-view 快照、
   * 标题或任何用户面字段（投影层有断言钉死本契约）。写入前经
   * 既有 scrub＋apiKey/baseUrl 结构级剔除（errorDetailOf）。
   */
  errorDetail?: string;
  /**
   * 本 run 是否经备用通道完成（503 真兜底批）：判定式＝实际
   * served 条目 ≠ 链首条目（同条目换钥不算）。用户面安全（布尔
   * 值本身不含厂商/模型名），呈现层据此出固定脚注句。与
   * loop/finished 同值；引擎未提供归因口时整体缺省。
   */
  fallbackUsed?: boolean;
  /** 实际 served 的条目归因：**内部字段**，契约同 errorDetail
   * （F1 派生例外见 EngineServedBy 注）。 */
  servedBy?: EngineServedBy;
  /**
   * 主通道失败的 failureClass：**内部字段**（告警/成本监控），
   * 契约同 errorDetail。兜底成功时＝触发切换的那次失败的分类；
   * run 整体失败时＝本 run 的 failureClass。F1 起本码本身在五码
   * 白名单内可经 servedUsageAttribution 派生出协议面（码值与
   * summary 固定句式同集，本就用户面安全）。
   */
  fallbackReason?: import("./failure-class.js").FailureClass;
  /**
   * run 级 MCP 连接健康快照（T-170 链接器一期）：仅带 mcpServers
   * 下发的 loop 产出（装配经 mcpRunHealth 提供者注入）——**内部
   * 字段**，契约同 errorDetail：只进 loop/finished 事件内部字段
   * 与日志；唯一派生出口是 protocol 层 mcpRunHealthFromFinished
   * 白名单派生（id/status/errorClass/toolCount 四标量，连接名与
   * 端点永不出）。无 run 连接的 run 整体缺省、载荷与此前逐字一致。
   */
  mcpServersHealth?: import("../../tools/mcp-run.js").RunMcpServerHealth[];
  steps: number;
  usage: LoopUsageTotals;
  /** 本 run 建过的影子检查点 id（终局后仍可查、可用回滚）。 */
  checkpointIds: string[];
  /** stalled 时的待处置标记：停机不静默，处置入口在事件日志＋本结果。 */
  disposition?: "pending-human";
}

/**
 * 暂停控制缝（T-84 批四）：循环只依赖这两问——「是否已请求暂停」
 * 与「等到恢复或取消」。等待必须对 signal 的 abort 响应（暂停中
 * 取消要立即生效，不许等恢复）；signal 缺省时只等恢复。
 */
export interface RunPauseControl {
  isPauseRequested(): boolean;
  waitWhilePaused(signal?: AbortSignal): Promise<void>;
}

/** 跨回合历史回灌的裁剪上限（T-147）：2026-12-19 无硬限制批后
 * 回合数缺省不限、token 预算按压缩阈值八成派生（见
 * SEED_HISTORY_DEFAULT_*）；显式传参仍可收紧。 */
export interface SeedHistoryOptions {
  /** 至多回灌的回合数（一回合＝一条 user 消息及其后的全部消息）。缺省不限。 */
  maxTurns?: number;
  /** 种子估算 token 上限（estimateMessagesTokens 口径）。缺省按阈值派生。 */
  maxTokens?: number;
}

export interface LoopRunOptions {
  sessionId: string;
  actor?: ActorRef;
  /** 任务正文（作为首条 user 消息）。 */
  task: string;
  /**
   * 任务类别：coding＝写代码任务（受编辑准入约束：模型未过基准拒接）；
   * general＝一般任务（不受准入约束）。
   */
  taskKind?: "coding" | "general";
  /**
   * 本条消息是对上一轮「我的理解：…」的纠正（意图结构化层）：
   * 循环据此走重构而非新建结构化。缺省 false。
   */
  intentCorrection?: boolean;
  /**
   * 本轮指代候选（T-84 批四十四，意图翻译深化）：接入层在本轮
   * run 前组装的具名对象（附件消费产物等），作为意图层指代消解
   * 候选集的一部分；循环另以历史工具产出与上一轮任务补齐候选。
   * 缺省＝只用循环自组装的候选。
   */
  intentReferences?: ReferenceCandidate[];
  /**
   * 跨回合历史回灌（T-147）：为真（或带 caps）时，run 起跑从本
   * 会话事件账以 rebuildHistoryFromEvents 折叠出先前回合原文，
   * 按回合边界裁剪后作本 run 的历史种子——治「先前回合根本不进
   * 提示」的失忆式答非所问（取证回合 7/8）。种子只入内存历史、
   * 不重复落账（原事件已在账，回放等价不变）；思考块/图片引用
   * 不回灌（签名与陈图不跨 run 重放，见 seedHistoryFromEvents）。
   * 缺省＝不回灌（历史从空起步、行为逐字不变）。
   */
  seedHistory?: boolean | SeedHistoryOptions;
  /**
   * 思考预算档位（T-29 B5）：随每次模型请求下发，由接入层映射
   * 各家参数。缺省＝不指定（适配器与供应商默认口径）。
   */
  effort?: ReasoningEffort;
  /**
   * loop179: 本 run 的用户生成参数（设置「生成与上下文」的温度/
   * top-p/最大回复 token，随槽位配置逐次下发）。逐叶压生效档案
   * （单次运行的用户设置比长期档案更具体，与 effort 同 precedence
   * 纪律）；缺省＝全看档案/厂商默认，行为逐字不变。maxOutputTokens
   * 只是用户自设上限，平台不另加硬限制。
   */
  genParams?: { temperature?: number; topP?: number; maxOutputTokens?: number };
  /**
   * limits1 用户生成参数（run 级）：temperature/topP/maxOutputTokens
   * 逐项覆盖档案参数进每次模型请求；contextWindowTokens 是用户
   * 自填/站点下发的真实窗口（自定义端点无从登记时以它为准派生
   * 压缩阈值与种子预算）。缺席字段＝跟随供应商/档案，平台不设帽。
   * 合法域在协议受理面校验（temp 0-2、topP 0-1、正整数 token）。
   */
  generation?: {
    temperature?: number;
    topP?: number;
    maxOutputTokens?: number;
    contextWindowTokens?: number;
  };
  /**
   * limits1 压缩偏好（run 级）：enabled=false 关自动压缩（stall
   * 强制干预仍在，属防打转安全面）；pct=触发百分比（50-95，
   * 按生效窗口派生阈值、不再被 320k 封顶）；maxHistoryTokens
   * 显式阈值恒覆盖派生。缺席＝装配口径（窗口×0.6 派生）。
   */
  condenser?: { enabled?: boolean; pct?: number; maxHistoryTokens?: number };
  /** limits1 步数顶可选透传：缺席＝装配兜底 1000（防失控，非回复限）。 */
  limits?: { maxSteps?: number };
  /** 取消信号（T-32 G-7）：abort 后循环在最近的步/工具边界停下，终局落 cancelled。 */
  signal?: AbortSignal;
  /**
   * 本 run 预算（T-84 第二波批二，W2-02）：带确认预留/省着干时
   * 激活预算段。缺省＝不带（是否激活看装配策略 budgetPolicy；
   * 两处都无则本 run 无任何预算行为与事件，与未接线时一致）。
   */
  budget?: LoopBudgetOptions;
  /**
   * 输出行为覆盖（T-84 第二波批五，W2-05）：逐叶压装配侧行为提供
   * 者（Bot 档案 behavior 分区）——单次运行的显式指定比长期档案
   * 更具体。缺省＝不带（全看提供者；两处皆无已设叶则行为未装，
   * 组装与事件与未接线时逐字一致）。
   */
  behavior?: import("./behavior.js").PartialBehaviorSettings;
  /**
   * 已批准计划（T-84 第二波批三，W2-03）：带则本 run 按卡执行——
   * 计划游标逐个校验工具调用，偏差响亮中止（failed＋plan-deviation）；
   * 卡上预估同时作预算段的预估快照（报价门视为已被计划批准满足）。
   * 缺省＝不带（无任何计划事件与行为，与未接线时逐字一致）。
   */
  plan?: import("./plan.js").ApprovedPlanSnapshot;
  /**
   * 计划模式（T-216，Antumi 快赢移植）：为真时本 run 只产计划、
   * 不执行——非 read 工具在循环分发面被硬闸拒绝（code plan-gated，
   * 不出审批卡、不进管线），模型面任务正文尾附计划注记；read 工
   * 具照常放行（可用于核实事实）。缺省不带＝行为逐字不变。
   */
  planOnly?: boolean;
  /**
   * 深度研究模式（T-84 特色批八）：为真且装配注入了研究 hooks
   * 时，本 run 走结构化研究流程（协议块＋检索/取证预算＋钉源
   * 引用纪律＋research_report 提交关口）；缺省关——普通 run 的
   * 组装、事件与工具行为逐字不变。与 taskKind 正交（coding 研
   * 究 run 仍受准入门约束）。
   */
  researchMode?: boolean;
  /**
   * 社会信号研究模式（T-84 第二波批二十七，W2-27）：为真且装
   * 配注入了社会 hooks 时，本 run 走社会信号流程（协议块＋扫
   * 描预算＋帖文钉引用纪律＋social_brief 提交关口）；缺省关。
   * 与 researchMode 互斥（受理段双开 400），同 run 至多一种研
   * 究模式——两台账的限流与活动账因此天然分开（计划推演⑦）。
   */
  socialMode?: boolean;
  /**
   * 暂停控制（T-84 批四，执行舱）：协作式步界暂停——循环在与取消
   * 相同的边界（主循环顶、每个工具分发前）过闸：置位则落
   * loop/paused 并等待恢复，在飞的模型调用/工具执行不打断（与
   * 取消同语义）。缺省＝无暂停面，行为逐字不变。实现方（协议面
   * RunPauseGate）只管置位与唤醒，循环只管在边界消费。
   */
  pauseControl?: RunPauseControl;
  /** 本轮随附的图片引用（T-29 B7）：挂在首条 user 消息上。 */
  imageRefs?: string[];
  /**
   * 本 run 的档位显示名（白标身份补强批）：发送方自报（如站点按
   * 其选档状态行同源给出），只经 memoryContext 钩子 info 透传给
   * 事实段作当前档位句——纯呈现口径，不参与权限/计费/路由判定；
   * 合法性（严格三名）在事实段侧校验，非法值在组装时被静默忽略。
   * 缺省＝未传（模型无档位可述、不许猜，事实段禁猜句覆盖）。
   */
  modelDisplayName?: string;
  /** User-own-API model identity for this run; sanitized in platform facts. */
  ownModelIdentity?: { provider?: string; model?: string };
  /**
   * 本 run 的会话语言锚（语言锚定批）：发送方自报的用户已知语言
   * （如网关按 TG language_code 解析出的 canonical 代码），只经
   * memoryContext 钩子 info 透传给事实段作语言锚句——纯呈现口
   * 径，不参与权限/计费/路由判定；合法性（严格 15 语 canonical
   * 代码）在事实段侧校验，非法值在组装时被静默忽略。缺省＝未传
   * （模型按输入判断语言，语言中性输入可能改判——锚的缺省态）。
   */
  language?: string;
  /** loopcont39: user/UI IANA time zone (presentation only); absent =
   *  loop defaults to Asia/Shanghai and says so for reminders. */
  timeZone?: string;
  /**
   * 本 run 的驱动面（2026-11-23 回复呈现批）：发送方自报（如
   * "telegram"／"web"），经管线注入 ToolCallContext.surface，供
   * 呈现随面分流的工具（如 shop_products）选口径——与
   * modelDisplayName 同纪律：纯呈现口径，不参与权限/计费/路由；
   * 缺省＝未报，工具按最保守面处理（不声称面专属呈现）。
   */
  surface?: string;
  /** 本 run 的用户自带生图凭据（见 RunImageCred）：经管线注入
   * ToolCallContext.imageCred，generate_image/edit_image 优先用它；
   * 缺省＝部署配置 AF_IMAGE_*（未配则工具响亮失败）。 */
  imageCred?: RunImageCred;
  /** 本 run 的功能分槽凭据（model-slots batch1，见 access/model-cred
   * AuxCreds）：副调用（记忆抽取等）按功能名取钥；回落链已由发送
   * 方解析，缺席槽位诚实停用。只活内存，永不落盘/入日志/进上下文。 */
  auxCreds?: AuxCreds;
  /**
   * 本 run 的账号事实（账号事实喂给批，2026-11-28）：发送方自报
   * 的本账号两份名单（已连接外部应用＋可委派外部 agent 的显示
   * 名），只经 memoryContext 钩子 info 透传给事实段作「账号连
   * 接」段——纯呈现口径，不参与权限/计费/路由判定；清洗与合
   * 法性在事实段侧定死，非法内容在组装时被静默丢弃。缺省＝未
   * 传（模型无连接事实可述、事实段禁猜句覆盖）。
   */
  accountFacts?: RunAccountFacts;
  /**
   * 本 run 的主人亲笔提及段（T-166 一期）：发送方自报、协议受理
   * 点已过形状卫生的段列，只经 memoryContext 钩子 info 透传给
   * 事实段渲染为执行指令（动态附加）；发起门档一的核对底本是
   * 装配登记的同一份段（onRunComposer），本字段只管呈现与执行
   * 指引、不单独构成授权。缺省＝未传。
   */
  composerSegments?: ComposerSegment[];
  /** 图片输入模式（缺省 inline；vision-first/both 经 ImageDescriber 缝变换）。 */
  imageInputMode?: ImageInputMode;
  /** 回合来源（T-37）：缺省 interactive；自动化/委托回合由装配侧
   * 标注，供情绪层分流（不过罢工闸、不计触发）。 */
  origin?: TurnOrigin;
  /**
   * 运行模式（T-84 批七，U-1）：显式指定优先（如委派子运行经
   * 分派单继承发起运行的 mode）；缺省按 origin 映射——
   * automation→unattended、interactive/delegation→attended。
   * mode 一经装配不可变，任何中途升级路径都不存在。
   */
  mode?: RunMode;
  /**
   * 工具面口径（MCP 二期 2C，待框架清单 #1）：缺省＝注册表全量
   * （既有行为不变）；"none"＝本 run 工具集构造性为空——组装期
   * 不向模型下发任何工具定义，分发期任何工具调用一律合成拒绝
   * 结局（模型幻觉出调用也执行不了），供 ask 类「只问不做」的
   * 调用方强制使用。强制点在循环本体（agent-loop 组装＋分发
   * 两处），不是提示词约定。
   */
  toolAccess?: "none";
  /**
   * 逐助手内置工具禁用集（tool-wiring slice 1，2026-12-16）：主人
   * 在站点侧为本助手关掉的内置工具名，受理面已过形状卫生
   * （sanitizeDisabledToolNames）。在场时组装期 faceDefs 剔除、
   * tool_search 延迟集随之不含、分发期同名调用合成 denied
   * （tool-disabled）不进管线；缺省/空＝注册表全量，行为逐字
   * 不变。快照语义：run 中途改开关不改本 run，下一 run 生效。
   * 只管内置工具面；MCP/插件的逐 bot 开关是各自既有机制。
   */
  disabledTools?: readonly string[];
  /**
   * 子代理预设白名单（loopcont43，REPORT42-exp A2）：在场时本 run
   * 工具面只剩名单内工具（组装期 faceDefs 过滤、tool_search 延迟
   * 集随之收窄、分发期名单外调用合成 denied 不进管线），与
   * disabledTools 叠加取交集、只收窄不放宽。tool_task 元工具
   * （查/等/取消本 run 后台任务）恒保留。缺省＝全量，行为不变。
   */
  toolAllowlist?: readonly string[];
  /**
   * 链归属打标（AGT-2D）：本 run 若是某条委派链的一跳，受理方
   * 把链标原样带入——链 id、代谁发起（主体 id）、实耗归属 agent。
   * 只入账与审计，不改变执行语义；链闸（深度/环/预算）在委派
   * 受理面（TeamDispatcher）判定，不在循环内。
   */
  chain?: DispatchChainMarks;
}

/**
 * 链归属打标（AGT-2D，与站点/ext 侧同一套语义）：一条委派链自
 * 根发起方起逐跳携带——chainId 标识整条链、onBehalfOf 是最初
 * 发起主体（计费与归属的锚）、consumingAgent 是本跳实耗的
 * agent。将来 BotPay 结算只认这套标。字段全可选：本地单机
 * 形态缺省不打标，行为与既往一致。
 */
export interface DispatchChainMarks {
  chainId: string;
  onBehalfOf: string;
  consumingAgent: string;
}

/**
 * 分派单形状（裁决 8：按可映射 A2A 的形状定版，一期只留形不实现）。
 * 字段与 A2A Task/Message 的对应：id↔taskId、targetBotId↔目标 agent、
 * task↔指令文本、inputRefs↔输入产物引用、expectedOutput↔输出契约、
 * acceptance↔验收口径、budget/timeoutMs/maxRetries↔执行约束。
 */
export interface DispatchOrder {
  id: string;
  /** 目标 bot（分派的执行方）。 */
  targetBotId: string;
  /** 任务指令（人话＋约束）。 */
  task: string;
  /** 输入产物引用（文件路径/事件指针/外部引用，字符串化以便跨协议映射）。 */
  inputRefs: string[];
  /** 期望输出的 JSON Schema 形状（可缺省）。 */
  expectedOutputSchema?: Record<string, unknown>;
  /** 验收标准（人话条目，执行方与验收方共用）。 */
  acceptance: string[];
  /** 预算：美元顶＋token 顶（与循环硬顶同口径）。 */
  budget: { maxCostUsd?: number; maxTokens?: number };
  timeoutMs?: number;
  maxRetries?: number;
  /**
   * 运行模式继承（T-84 批七，U-1）：委派子运行继承发起运行的
   * mode 且不得升级——由分派桥按发起会话的装配记录原样抄入，
   * 执行侧透传给子运行的装配；缺省＝发起方未知模式，子运行按
   * 自身 origin 映射（见 LoopRunOptions.mode）。
   */
  mode?: RunMode;
  /** 链归属打标（AGT-2D）：见 DispatchChainMarks。 */
  chain?: DispatchChainMarks;
  /**
   * 工具面口径（待框架清单 #1 的委派面）：受理方要求本跳
   * tool-less 时置 "none"，执行侧透传 LoopRunOptions.toolAccess。
   * ask 类委派由 TeamDispatcher 构造性置位，不靠被派方自觉。
   */
  toolAccess?: "none";
  /**
   * 子代理预设白名单（loopcont43）：受理方要求本跳只用名单内工具
   * 时随单下发，执行侧透传 LoopRunOptions.toolAllowlist。外部
   * （A2A）目标无法强制，受理段对外部跳响亮拒绝带名单的单。
   */
  toolAllowlist?: string[];
  /**
   * 随单递送的视觉帧（C-X01）：图片字节内联（base64），出站经
   * A2A FilePart 递送、入站由执行侧转 LoopRunOptions.imageRefs
   * 喂目标 bot 的眼睛。封顶见 DISPATCH_MAX_FRAMES /
   * DISPATCH_MAX_FRAME_BYTES，校验在 validateDispatchOrder。
   */
  frames?: DispatchFrame[];
  /**
   * 推演角色（T-234 D5）：本跳在推演链中的分工（candidate 生
   * 成／falsify 证伪／blind-score 盲评）。受理段按链强制验证侧
   * 与候选侧不同机器人；执行侧透传子 run 规程段与留痕。缺省＝
   * 非推演委派，行为与既往一致。角色不产生任何派活权限——发
   * 起门/交接门/链三闸照常全过。
   */
  deductionRole?: DeductionRole;
  /**
   * 推演预算继承（T-234 D5）：父 run 的档位参数随单下发，子
   * run 不得升档（此前子 run 走自托管 Pro 缺省，free 父的孩子
   * 反而更宽）。内部跳由装配按根 run 登记解析；automations/
   * A2A 入站由受理面按主体档位填。缺省＝无继承源，子 run 按
   * 自托管 Pro 口径（设计稿 §6.5.3）。
   */
  deductionBudget?: DeductionBudget;
  /**
   * 常设委派授权快照（loopfix12，A2A 入站）：站点桥在自有 bot 的
   * A2A run 上以 params.metadata.delegationGrants 覆写下发（跨账号
   * 不带），受理面卫生后随单落账，执行侧登记进发起门（档三）。
   * 只带授权对、永不带主人原话——A2A 调用方文本不许冒充档一明令。
   * 缺省＝无快照，子 run 委派照常档二弹卡。
   */
  delegationGrants?: StandingDelegationGrant[];
}

/** 随分派单递送的一帧图片（C-X01）。 */
export interface DispatchFrame {
  mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  dataBase64: string;
  name?: string;
}

/** 递帧封顶：一单至多 4 帧、单帧解码后至多 2MiB（与眼睛 std 档量级对齐）。 */
export const DISPATCH_MAX_FRAMES = 4;
export const DISPATCH_MAX_FRAME_BYTES = 2 * 1024 * 1024;

const DISPATCH_FRAME_MEDIA_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** 递帧形状校验（validateDispatchOrder 与 A2A 入站 FilePart 解析共用）。 */
export function validateDispatchFrames(value: unknown): string[] {
  const issues: string[] = [];
  if (!Array.isArray(value)) return ["frames must be an array"];
  if (value.length > DISPATCH_MAX_FRAMES) {
    issues.push(`frames must contain at most ${DISPATCH_MAX_FRAMES} frames`);
  }
  value.forEach((frame, index) => {
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) {
      issues.push(`frames[${index}] must be an object`);
      return;
    }
    const rec = frame as Record<string, unknown>;
    if (!(DISPATCH_FRAME_MEDIA_TYPES as readonly string[]).includes(String(rec.mediaType))) {
      issues.push(`frames[${index}].mediaType must be one of ${DISPATCH_FRAME_MEDIA_TYPES.join("/")}`);
    }
    if (typeof rec.dataBase64 !== "string" || !rec.dataBase64) {
      issues.push(`frames[${index}].dataBase64 must be a non-empty base64 string`);
    } else {
      // 先按字符数粗筛（base64 每 4 字符 ≈ 3 字节），避免对超限
      // 巨串做完整解码；通过粗筛再精确验字节数与字符集。
      const maxChars = Math.ceil(DISPATCH_MAX_FRAME_BYTES / 3) * 4 + 4;
      if (rec.dataBase64.length > maxChars) {
        issues.push(`frames[${index}] exceeds the ${DISPATCH_MAX_FRAME_BYTES}-byte frame cap`);
      } else if (!/^[A-Za-z0-9+/]+={0,2}$/.test(rec.dataBase64)) {
        issues.push(`frames[${index}].dataBase64 is not valid base64`);
      } else if (Buffer.from(rec.dataBase64, "base64").length > DISPATCH_MAX_FRAME_BYTES) {
        issues.push(`frames[${index}] exceeds the ${DISPATCH_MAX_FRAME_BYTES}-byte frame cap`);
      }
    }
    if (rec.name !== undefined && (typeof rec.name !== "string" || rec.name.length > 128)) {
      issues.push(`frames[${index}].name must be a string of at most 128 chars when present`);
    }
  });
  return issues;
}

const DISPATCH_ORDER_KEYS = [
  "id",
  "targetBotId",
  "task",
  "inputRefs",
  "expectedOutputSchema",
  "acceptance",
  "budget",
  "timeoutMs",
  "maxRetries",
  "mode",
  "chain",
  "toolAccess",
  "toolAllowlist", /* loopcont43 */
  "frames",
  "deductionRole",
  "deductionBudget",
  "delegationGrants",
] as const;

export type DispatchOrderVerdict =
  | { ok: true; order: DispatchOrder }
  | { ok: false; issues: string[] };

/** 分派单形状校验（契约层锁定；只验形状不执行——分派实现在二期）。 */
export function validateDispatchOrder(value: unknown): DispatchOrderVerdict {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issues: ["dispatch order must be a plain object"] };
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(DISPATCH_ORDER_KEYS as readonly string[]).includes(key)) {
      issues.push(`unknown key "${key}"`);
    }
  }
  if (typeof record.id !== "string" || !record.id) issues.push("id must be a non-empty string");
  if (typeof record.targetBotId !== "string" || !record.targetBotId) {
    issues.push("targetBotId must be a non-empty string");
  }
  if (typeof record.task !== "string" || !record.task) issues.push("task must be a non-empty string");
  if (
    !Array.isArray(record.inputRefs) ||
    record.inputRefs.some((ref) => typeof ref !== "string")
  ) {
    issues.push("inputRefs must be an array of strings");
  }
  if (
    record.expectedOutputSchema !== undefined &&
    (typeof record.expectedOutputSchema !== "object" ||
      record.expectedOutputSchema === null ||
      Array.isArray(record.expectedOutputSchema))
  ) {
    issues.push("expectedOutputSchema must be an object when present");
  }
  if (
    !Array.isArray(record.acceptance) ||
    record.acceptance.some((item) => typeof item !== "string" || !item)
  ) {
    issues.push("acceptance must be an array of non-empty strings");
  }
  const budget = record.budget;
  if (!budget || typeof budget !== "object" || Array.isArray(budget)) {
    issues.push("budget must be an object");
  } else {
    for (const [key, val] of Object.entries(budget)) {
      if (key !== "maxCostUsd" && key !== "maxTokens") issues.push(`unknown budget key "${key}"`);
      else if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) {
        issues.push(`budget.${key} must be a positive finite number`);
      }
    }
  }
  if (
    record.timeoutMs !== undefined &&
    (!Number.isInteger(record.timeoutMs) || (record.timeoutMs as number) <= 0)
  ) {
    issues.push("timeoutMs must be a positive integer when present");
  }
  if (
    record.maxRetries !== undefined &&
    (!Number.isInteger(record.maxRetries) || (record.maxRetries as number) < 0)
  ) {
    issues.push("maxRetries must be a non-negative integer when present");
  }
  if (
    record.mode !== undefined &&
    record.mode !== "attended" &&
    record.mode !== "unattended"
  ) {
    issues.push('mode must be "attended" or "unattended" when present');
  }
  if (record.chain !== undefined) {
    const chain = record.chain;
    if (
      !chain ||
      typeof chain !== "object" ||
      Array.isArray(chain) ||
      typeof (chain as Record<string, unknown>).chainId !== "string" ||
      !(chain as Record<string, unknown>).chainId ||
      typeof (chain as Record<string, unknown>).onBehalfOf !== "string" ||
      !(chain as Record<string, unknown>).onBehalfOf ||
      typeof (chain as Record<string, unknown>).consumingAgent !== "string" ||
      !(chain as Record<string, unknown>).consumingAgent
    ) {
      issues.push("chain must be {chainId, onBehalfOf, consumingAgent} non-empty strings when present");
    }
  }
  if (record.toolAccess !== undefined && record.toolAccess !== "none") {
    issues.push('toolAccess must be "none" when present');
  }
  if (record.toolAllowlist !== undefined) {
    const list = record.toolAllowlist;
    if (!Array.isArray(list) || list.length === 0 || list.length > 64
      || list.some((n) => typeof n !== "string" || !/^[a-z][a-z0-9_]*$/.test(n))) {
      issues.push("toolAllowlist must be 1-64 tool names when present");
    }
  }
  if (record.frames !== undefined) {
    issues.push(...validateDispatchFrames(record.frames));
  }
  if (
    record.deductionRole !== undefined &&
    record.deductionRole !== "candidate" &&
    record.deductionRole !== "falsify" &&
    record.deductionRole !== "blind-score"
  ) {
    issues.push('deductionRole must be "candidate", "falsify" or "blind-score" when present');
  }
  if (
    record.deductionBudget !== undefined &&
    !sanitizeDeductionBudget(record.deductionBudget)
  ) {
    issues.push("deductionBudget must be a valid deduction budget when present");
  }
  if (
    record.delegationGrants !== undefined &&
    !sanitizeStandingDelegationGrants(record.delegationGrants)
  ) {
    issues.push("delegationGrants must be a valid standing-grant snapshot when present");
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, order: value as DispatchOrder };
}

/* —— A2A 接入位补形（总验收预备批小修） ——
 * 定版（裁决 8＝B）要求「能力发现与任务委派的接口先留形状」：分派单
 * 契约之外，接入位还差两半，在此补齐——① 任务委派执行口
 * DispatchExecutor：将来 A2A 适配器（或本地分派运行时）实现此口，
 * 消费 DispatchOrder、回 DispatchResult（字段对应 A2A Task 的
 * id/status/artifacts 与用量回执）；② 能力发现形状
 * AgentCapabilityDescriptor：与 A2A AgentCard 对齐
 * （name/description/skills[].{id,name,inputModes,outputModes}）。
 * 一期无任何实现注册此口；形状由 contract 层锁定，接入时只补适配层，
 * 不改分派单与本节形状。
 * ——T-31 F5 已按裁定 D4-1 落地最小实现（src/dispatch/）：本地分派
 * 运行时实现新异步口 DispatchTaskExecutor、A2A 双片（入站 JSON-RPC
 * 三方法＋Card 签名、出站发现与派发）实现同一执行口；分派单与
 * descriptor 形状未改，只 DispatchResult 多了 canceled 终局态。 */

export interface DispatchResult {
  orderId: string;
  /**
   * 解析后的目标 id（loop100）：按名字派活时记录/呈现面记 id 不记
   * 名字串（与 delegateTask 返回 order.targetBotId 同口径）；受理
   * 拒绝（未解析出目标）时缺省。
   */
  targetBotId?: string;
  /**
   * 终局四态（T-31 F5 契约扩展，经裁定 D4-1）：completed/failed/
   * rejected 沿一期三态；canceled 为 A2A CANCELED 的对应态——
   * 调用方主动取消（CancelTask/本地 cancel）后落此态，与 failed
   * （执行出错）严格区分，不许混报。
   *
   * running（出站真机修复批，2026-11-28）是唯一的非终局值，且
   * 只有一个产地：同步等待面（TeamDispatcher 的外部 ask 等待）
   * 在等待窗到点、而远端任务仍在进行时回此态＋pending 句柄。
   * 执行面（本地运行时/远程终局结果）永不产此值；消费方见此
   * 值应呈现「仍在进行、可凭句柄取回」，不许记为失败。
   */
  status: "completed" | "failed" | "rejected" | "canceled" | "running";
  /** 产出引用（文件路径/事件指针/外部引用，字符串化以便跨协议映射）。 */
  outputRefs: string[];
  /**
   * 本跳实耗（链回账面）：costUsd/tokens 为既有口径；model 为
   * 互派一期（M3）新增——本跳实际使用的模型 id（执行口按目标
   * bot 档位解析出的凭据模型，或缺省引擎模型），供站点按跳落
   * 账与对账（委派记录 usage 与子 run 事件账可对账）。执行口未
   * 提供时缺省，结算侧按未知模型处理，不许猜。
   */
  usage?: { costUsd?: number; tokens?: number; model?: string };
  /** status 为 failed/rejected 时的人话原因。 */
  error?: string;
  /**
   * status=running 时的在飞句柄（出站真机修复批）：远端任务 id
   * 与最后所见状态——凭 taskId 经 delegation_result /
   * TeamDispatcher.delegationStatus 取回终局。waitingOn 细分等
   * 待归因（远端停在等其所有者审批时为 "remote-approval"，
   * 本方补入通道解不了、不许回传凭据解锁）。
   */
  pending?: {
    taskId: string;
    state: DispatchTaskState;
    /**
     * 等待归因：外部跳＝"remote-approval"（等对方所有者审批）；
     * 内部跳＝"owner-approval"（互派一期 M2：子 run 停在等本账号
     * 主人的审批卡——卡只落主人托管审批收件箱，发起方解不了、
     * 不许重试硬撞）。两者同形不同源，呈现面必须分开说。
     */
    waitingOn?: "remote-approval" | "owner-approval";
    inputPrompt?: string;
  };
  /**
   * 执行方收尾正文（AGT-2D）：completed 时被派 run 的最终答复
   * 文本——委派的「结果」本体（outputRefs 只是引用面）。既往
   * 本地 runner 只回引用、把正文丢在子会话账里，同步委派因此
   * 拿不到答复；本字段补齐，向后兼容（缺省＝执行方未提供）。
   */
  summary?: string;
}

/** 任务委派执行口（只留形：一期不实现、不注册）。 */
export interface DispatchExecutor {
  submit(order: DispatchOrder): Promise<DispatchResult>;
}

/* —— T-31 F5（裁定 D4-1）异步执行口 ——
 * 同步口 submit 撑不起 WORKING/INPUT_REQUIRED 的异步生命周期，
 * 故新增异步口：submit 只受理并回句柄，状态经 getStatus 轮询，
 * cancel 落 canceled 终局。旧同步口保留为轮询适配（见 dispatch
 * 运行时）。本地分派运行时与 A2A 远程适配器实现同一新口——A2A
 * 只是执行口的一个 transport 实现，不另立分派语义。 */

/** A2A TaskState 的本方子集（九态取七：AUTH_REQUIRED 不实现、UNSPECIFIED 不产）。 */
export type DispatchTaskState =
  | "submitted"
  | "working"
  | "input-required"
  | "completed"
  | "failed"
  | "canceled"
  | "rejected";

export interface DispatchTaskHandle {
  taskId: string;
  orderId: string;
}

export interface DispatchTaskStatus {
  taskId: string;
  orderId: string;
  state: DispatchTaskState;
  /** state=input-required 时，等待补入的问题（人话）。 */
  inputPrompt?: string;
  /**
   * 等待归因（A2A 出站）：state=input-required 且等待发生在对端
   * 所有者的审批面（AUTH_REQUIRED 投影）时置 "remote-approval"。
   * 本方补入通道解不了它——provideInput 不许拿它当续行口（更不
   * 许回传任何凭据解锁），呈现面据此如实说明「在等对方审批」。
   * 内部跳的对偶值 "owner-approval"（互派一期 M2）：子 run 停在
   * 等本账号主人的审批（卡在主人托管审批收件箱，带链归属标
   * 注）——同样不是补入通道能解的，呈现面据此说明「在等主人
   * 审批」。产地＝本地分派运行时的装配钩子（waitingOnOf）。
   */
  waitingOn?: "remote-approval" | "owner-approval";
  /** 终局时（completed/failed/canceled/rejected）的执行结果。 */
  result?: DispatchResult;
}

export interface DispatchTaskExecutor {
  submit(order: DispatchOrder): Promise<DispatchTaskHandle>;
  getStatus(taskId: string): Promise<DispatchTaskStatus>;
  cancel(taskId: string): Promise<DispatchTaskStatus>;
  /**
   * INPUT_REQUIRED 续行：把补入的消息送回同一 task 的挂起处
   * （与协议层 resume 是同一条内部通道的两个对外面）。
   */
  provideInput?(taskId: string, message: string): Promise<DispatchTaskStatus>;
}

export interface AgentSkillDescriptor {
  id: string;
  name: string;
  description?: string;
  inputModes?: string[];
  outputModes?: string[];
}

/** 能力发现形状（对应 A2A AgentCard 的核心面）。 */
export interface AgentCapabilityDescriptor {
  /** 被发现方的稳定标识，与分派单的 targetBotId 对应。 */
  botId: string;
  name: string;
  description?: string;
  skills: AgentSkillDescriptor[];
}

export type AgentCapabilityVerdict =
  | { ok: true; descriptor: AgentCapabilityDescriptor }
  | { ok: false; issues: string[] };

const CAPABILITY_KEYS = ["botId", "name", "description", "skills"] as const;
const SKILL_KEYS = ["id", "name", "description", "inputModes", "outputModes"] as const;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** 能力发现形状校验（契约层锁定；只验形状不执行）。 */
export function validateAgentCapabilityDescriptor(
  value: unknown,
): AgentCapabilityVerdict {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issues: ["capability descriptor must be a plain object"] };
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(CAPABILITY_KEYS as readonly string[]).includes(key)) {
      issues.push(`unknown key "${key}"`);
    }
  }
  if (typeof record.botId !== "string" || !record.botId) {
    issues.push("botId must be a non-empty string");
  }
  if (typeof record.name !== "string" || !record.name) {
    issues.push("name must be a non-empty string");
  }
  if (record.description !== undefined && typeof record.description !== "string") {
    issues.push("description must be a string when present");
  }
  if (!Array.isArray(record.skills)) {
    issues.push("skills must be an array");
  } else {
    record.skills.forEach((skill, index) => {
      if (!skill || typeof skill !== "object" || Array.isArray(skill)) {
        issues.push(`skills[${index}] must be a plain object`);
        return;
      }
      const entry = skill as Record<string, unknown>;
      for (const key of Object.keys(entry)) {
        if (!(SKILL_KEYS as readonly string[]).includes(key)) {
          issues.push(`skills[${index}] unknown key "${key}"`);
        }
      }
      if (typeof entry.id !== "string" || !entry.id) {
        issues.push(`skills[${index}].id must be a non-empty string`);
      }
      if (typeof entry.name !== "string" || !entry.name) {
        issues.push(`skills[${index}].name must be a non-empty string`);
      }
      if (entry.description !== undefined && typeof entry.description !== "string") {
        issues.push(`skills[${index}].description must be a string when present`);
      }
      if (entry.inputModes !== undefined && !isStringArray(entry.inputModes)) {
        issues.push(`skills[${index}].inputModes must be an array of strings when present`);
      }
      if (entry.outputModes !== undefined && !isStringArray(entry.outputModes)) {
        issues.push(`skills[${index}].outputModes must be an array of strings when present`);
      }
    });
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, descriptor: value as AgentCapabilityDescriptor };
}
