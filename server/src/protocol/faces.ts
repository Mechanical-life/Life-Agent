// T-33 剩余面协议面（G1–G10）：供应商配置/用量/ Bot 名册与档案/
// 工作区/技能/委托链/权限/领域包——与 server.ts 既有面同纪律：装配侧
// 可选注入，未注入的面一律 404（面不存在不假装）；密钥只写不读
// （视图只给 hasKey＋末 4 位掩码）；写路径全部经各自单一关口
// （ProviderConfigService/BotProfileStore/SkillStore 准入闸/
// ApprovalPolicy 覆写入口），本模块只做 HTTP 形态与错误映射。
import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync, readFileSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { ActorRef, SessionEvent } from "../kernel/events.js";
import type { EventLog } from "../kernel/event-log.js";
import { DelegationView } from "../kernel/delegation-view.js";
import { EventTypes } from "../kernel/events.js";
import { sanitizeDeductionBudget } from "../kernel/loop/deduction.js";
import {
  AUTOMATION_TAG_RE,
  hashHookSecret,
  type AutomationRecord,
  type AutomationStore,
  type AutomationTrigger,
} from "../kernel/automations.js";
import type { Router, RouterRecord } from "../kernel/router.js";
import type { OutboxService } from "../kernel/outbox.js";
import type { InterruptHub } from "./interrupts.js";
import { ExposureChangeError } from "./exposure-changes.js";
import {
  TrustError,
  defaultTrustScope,
  deriveTrustLedger,
  listAutoExecutions,
  neverPromoteReason,
  type ActionTypeKey,
  type TrustService,
  type TrustTier,
} from "./trust.js";
import { blastRadiusTier } from "./audit.js";
import type { ApprovalEffect } from "../tools/types.js";
import {
  ApprovalListError,
  type ApprovalListKind,
  type ApprovalListService,
} from "./lists.js";
import {
  approveSequentially,
  deriveApprovalQueue,
  interruptOpenedResolved,
  lastResumeSeqByInterrupt,
  presentApprovalQueue,
  type ApprovalQueueEntry,
} from "./queue.js";
import type { ApprovalPreReview } from "./pre-review.js";
import type { LineageRootResolver } from "./lineage.js";
import type { TaskClassGrantService } from "./task-class-grants.js";
import { isHostedUserId } from "./hosted-ticket.js";
import { validateModelCred, type RunModelCred } from "../access/model-cred.js";
import { handlePersonalFace, type PersonalStore, type FigmaPatStore44 } from "../tools/personal.js"; /* loopcont37; loopcont44 figma */
import {
  ProviderConfigError,
  ProviderConfigService,
  testProviderConnection,
} from "../access/index.js";
import { getProviderCatalogEntry } from "../access/catalog-data.js";
import type { ProviderLogoStore } from "../access/provider-logo.js";
import type { BillingEntry } from "../gateway/billing.js";
import {
  costFor,
  filterLedger,
  getPriceBook,
  ledgerCsv,
  priceFor,
  setPriceBook,
  type PlatformKv,
} from "../gateway/platform.js";
import {
  AVATAR_FILE_RE,
  AVATAR_MAX_BYTES,
  AVATAR_MIME,
  normalizeAvatar,
  resolveAvatarChain,
  sniffImageExt,
  type Avatar,
} from "../runtime/avatars.js";
import {
  sanitizeBotProfile,
  type BotProfileStore,
  type ExposureList,
} from "../runtime/bot-profiles.js";
import { exposureListsEqual } from "../runtime/exposure.js";
import type { BotRegistry } from "../runtime/bots.js";
import type { DeviceRegistry } from "../runtime/devices.js";
import {
  TrainingUploadError,
  type TrainingTurn,
  type TrainingUploadService,
} from "../runtime/training-upload.js";
import type { GoalBook, GoalStatus } from "../runtime/goals.js";
import type { Flywheel } from "../runtime/flywheel.js";
import type { IterationLedger } from "../runtime/iteration.js";
import type { EvalStore, EvalSuite } from "../runtime/evals.js";
import {
  WorkspaceBrowser,
  WorkspacePathError,
  workspaceInlineSafe,
} from "../runtime/workspace-browser.js";
import {
  WorkspaceWriter,
  WorkspaceWriterError,
} from "../runtime/workspace-writer.js";
import { SkillSaveScanError, type SkillStore, type SkillRecord } from "../skills/store.js";
import { reviewTaskDraft309, runTaskDraftTestRun324, taskDraftStarterEvalQueries324 } from "../skills/task-draft309.js"; /* loop319 + loop324 试跑/评测门 */
import { scanSkillSave } from "../skills/save-scan.js"; /* loop319 */
import type {
  PendingTaskDraft319,
  TaskDraftPendingStore319,
} from "../skills/task-draft-store319.js"; /* loop319 */
import { taskDraftReviewPriority342, taskDraftBulkDiscardEligible343, taskDraftReviewDigest344, taskDraftReviewFacets345, taskDraftExtendGate346, taskDraftBulkExtendGate347, taskDraftOrigin348 } from "../skills/task-draft-store319.js"; /* loop342 队列优先级 + loop343 批量清理门 + loop344 待审摘要 + loop345 筛选标 + loop346 续期门 + loop347 批量续期门 + loop348 来源分类 */
import { SkillReferenceError } from "../skills/reference-files.js";
import { parseSkillDoc, scanSkill, declaredPermissions } from "../skills/doc.js"; /* D19 skillInvocation 随叶 */
import {
  buildAgentPackage,
  validateAgentPackage,
  planImport,
  applyImportPlan,
  AgentPackageError,
  type ConflictStrategy,
  type ExistingState,
} from "../packages/agent-package.js";
import {
  ProjectError,
  type ProjectRecord,
  type ProjectStore,
} from "../runtime/projects.js";
import type { UploadStore } from "../runtime/uploads.js";
import {
  DictationError,
  type DictationService,
} from "../runtime/dictation.js";
import {
  SpeechError,
  type SpeechService,
} from "../runtime/speech.js";
import type { VisualBufferService } from "../runtime/visual-buffer.js";
import type { UtteranceService } from "../runtime/utterance.js";
import {
  CURATED_VOICES,
  VOICE_LANGUAGES,
  autoVoiceFor,
  coveredLanguages,
  detectAnchorLanguage,
  kokoroLangFor,
  parseVoiceId,
  sidLang,
  voiceLabel,
} from "../runtime/voice-catalog.js";
import { sniffImageFormat } from "../runtime/image-normalize.js";
import { PUSHED_SOURCE_KINDS } from "../runtime/pushed-sources.js";
import type { ResearchLedger } from "../runtime/research.js";
import { SOCIAL_WINDOW_DAYS, type SocialLedger } from "../runtime/social-research.js";
import type { VisionEvidenceService } from "../runtime/vision-evidence.js";
import {
  ShelfError,
  selfMcpDigest,
  selfSkillDigest,
  type ShelfService,
} from "../runtime/shelf.js";
import type { SidebarEntryView } from "../plugins/sidebar.js";
import { runSkillTestRun, type SkillStepExecutor } from "../skills/test-run.js";
import type { MemoryService } from "../memory/service.js";
import { buildDistilledSkillDoc } from "../memory/distill.js";
import { convertSkillToAutomation } from "../skills/to-automation.js";
import {
  EVAL_QUERIES_REL_PATH,
  parseEvalQueries,
  runTriggerEval,
  type EvalQuery,
  type TriggerJudge,
} from "../skills/trigger-eval.js";
import {
  scrubTeachEvent,
  starterEvalQueriesFromContent,
  type TeachRecorder,
} from "../skills/teach.js";
import type { ApprovalPolicy, PolicyDecision } from "../sandbox/policy.js";
import type { WorkspaceTier } from "../sandbox/workspace.js";
import type { GovernancePolicy } from "../runtime/policy.js";
import { CAPABILITY_SLOTS } from "../access/slots.js";
import {
  resolveBotProfileWithPackageDefaults,
  type PackageBundle,
  type PackageInjector,
  type PackageStore,
} from "../packages/index.js";

import {
  hostedApprovalRuleOwned,
  hostedApprovalScopeOwned,
  hostedFaceAccessAllowed,
} from "./faces-access.js";
export {
  hostedApprovalRuleOwned,
  hostedApprovalScopeOwned,
  hostedFaceAccessAllowed,
  isT33FacePath,
} from "./faces-access.js";
import {
  automationSourceLabel,
  automationStoreErrorStatus,
  automationTriggerError,
  automationView,
  billingRowsOf,
  deviceView,
  dictationErrorStatus,
  projectDetailView,
  projectErrorStatus,
  projectMaterialView,
  projectSummaryView,
  shelfErrorStatus,
  speechErrorStatus,
  trainingBatchView,
} from "./faces-views.js";
export { billingRowsOf } from "./faces-views.js";
import {
  teachSummaryView,
  teachDetailView,
  teachDraftName,
  skillView,
  skillGateView,} from "./faces-teach-skill-views.js"; /* D19/D20 */
import { packageView, shelfEntryView, shelfInstallView } from "./faces-package-shelf-views.js"; /* D21 */
import { readJsonObjectBody as readJsonBody, readRawBody, sendCaughtError, sendJson, sendJsonHandled, sendNotFound } from "./http-body.js"; /* D31+D35+D39+D40 */
import { getSessionId } from "../runtime/get-session-id.js"; /* D306 */
import { arrayReverse } from "../runtime/array-reverse.js"; /* D312 */

export interface T33FacesOptions {
  actor: ActorRef;
  /** G1：供应商配置服务（未注入 404）。 */
  providers?: ProviderConfigService;
  /**
   * 能力探针面（T-230 U1）：供应商测试带 capabilityProbe:true＋
   * pingModel 时显式跑探针组定级并回摘要。探针是真实计费调用，
   * 恒 opt-in、永不默认自动跑（首用懒触发是主路，见网关）。
   * 未注入时请求该项回 capabilityProbe:{status:"unavailable"}。
   */
  capabilityProbe?: (input: {
    catalogId: string;
    baseUrl: string;
    apiKey?: string;
    model: string;
    metadata?: unknown;
  }) => Promise<Record<string, unknown>>;
  /** 供应商/Bot logo 缓存（T-40 消费链；未注入时 logo 面 404、头像链走自家兜底）。 */
  logos?: { store: ProviderLogoStore; dir: string };
  /** G2：账本条目提供口＋平台 KV（价目表落此）。 */
  usage?: {
    entries: () => readonly BillingEntry[];
    kv: PlatformKv;
    botNameOf?: (botId: string) => string;
  };
  /** G3：Bot 名册＋五页签档案＋头像文件目录。 */
  bots?: {
    registry: BotRegistry;
    profiles: BotProfileStore;
    avatarDir: string;
    sessionCountOf?: (botId: string) => number;
    /** 头像链第二级要问的「当前线路供应商 id」（缺省取 bot 绑定）。 */
    defaultProviderId?: () => string | undefined;
    /** T-37：心情视图提供口（Bot 档案心情行；未注入或引擎未在活
     * 时字段为 null，客户端如实不渲染心情行）。 */
    emotionViewOf?: (botId: string) => unknown;
  };
  /**
   * 档案写后钩子（T-84 第二波批十九，W2-19）：PUT profile 落盘
   * 后回调（server 装配层据此重武装晨间简报调度）；未注入不调。
   */
  onBotProfileUpdated?: (botId: string) => void;
  /**
   * 暴露清单变更闸（T-84 第二波批二十，W2-20）：PUT profile 的
   * exposure 分区变更经此开审批票（批准才落盘）；未注入＝直落
   * （faces 独立装配的差异，真实装配经 createProtocolServer 恒
   * 注入，见 protocol §33）。propose 撞同 bot 在途提议时抛
   * ExposureChangeError，面回 409。
   */
  exposureGate?: {
    propose: (
      botId: string,
      proposed: ExposureList,
      actor?: ActorRef,
    ) => { interruptId: string; deadline: number };
  };
  /**
   * G4：工作区浏览器。T-108 批三十起可传解析函数：按逐请求 actor
   * 给出该租户的工作区浏览器（托管 actor 看租户根、本地回落默认
   * 根）；返回 undefined＝该 actor 无工作区面（404）。传实例则全
   * actor 共用（本地自用形态原样）。
   */
  workspace?: WorkspaceBrowser | ((actor: ActorRef) => WorkspaceBrowser | undefined);
  /**
   * G4 写侧（工作区持久存文件，2026-11-23）：与 workspace 同例的
   * 解析函数/实例——注入了才有 POST /api/workspace/upload、
   * DELETE /api/workspace/file、GET /api/workspace/usage 三动词，
   * 未注入时三动词 404、读面逐字不变。根同样由 actor 定死，写面
   * 只落该 actor 根的 inbox/，请求参数定不了根。
   */
  workspaceWriter?: WorkspaceWriter | ((actor: ActorRef) => WorkspaceWriter | undefined);
  /**
   * G5：技能库。judge/stepExecutor 是批二十三（R-2）的真实现接
   * 线：注入了才有 trigger-eval 端点与 sandbox 试跑；未注入时
   * test-run 仍可走 dry-run（结果自带 mode/simulated 标注，不冒
   * 充真实执行），trigger-eval 响亮 409 而不是拿占位判定冒充评测。
   * teach 是 T-84 TeachRecorder 立项批的录制底座：注入了才有
   * /api/skills/teach/* 端点，未注入时该组路径 404（与本组其余
   * 面同口径）；分级与本组同段同序——批四十三分级闸不放行
   * /api/skills，托管 actor 整组不可达，面内再按 actor.userId
   * 收口隔离（非本人录制 404 不泄露存在性）。
   */
  skills?: {
    store: SkillStore;
    judge?: TriggerJudge;
    stepExecutor?: SkillStepExecutor;
    teach?: TeachRecorder;
    /**
     * loop319 技能草稿待审表：注入了才有 /api/skills/task-drafts/*
     * 人审口（列表/详情/批准/拒绝/删除），未注入该组 404（与
     * teach 同口径）。待审≠入库≠启用：批准经 task-draft309 人
     * 审门后只按 draft 入册，启用仍走既有四闸；身份恒取贯通
     * actor，非本人待审件与不存在同码 404。
     */
    taskDrafts?: TaskDraftPendingStore319;
  };
  /**
   * W2-22 记忆蒸馏入口：注入 MemoryService 才有 POST /api/skills/
   * distill（把选定记忆生成技能草稿，过闸仍走 G5 既有四闸）；未
   * 注入该路径 404（与 teach 未注入同口径）。分级与 G5 同段——托
   * 管 actor 整组不可达，蒸馏是机主面动作（设计 §五/推演 6）。
   */
  memoryDistill?: { memory: MemoryService };
  /** G6：委托链查询面。 */
  delegation?: { view: DelegationView };
  /** 会话任务清单读面（ForgeMind 批）：update_tasks 的只读投影。 */
  tasks?: { list: (botId: string, sessionId?: string) => unknown[]; plan?: (botId: string, sessionId?: string) => unknown };
  /** G7：权限面（治理姿态只读＋审批覆写可写）。 */
  policy?: {
    approval: ApprovalPolicy;
    governance: GovernancePolicy;
    tier: WorkspaceTier;
    tools: () => { name: string; source: "builtin" | "mcp" | "plugin"; riskClass: "read" | "write" | "exec" | "external" }[];
  };
  /**
   * G8 治理呈现（第十二批）：信任台账与人工通道、精确名单写入面、
   * 待批队列呈现与逐票据顺序批准、装配清单查看面。四个服务须同源
   * 同一事件日志（与管线装配一致）；写动作的裁决身份一律取装配
   * actor（options.actor.userId），请求体自报身份不生效——与 G5
   * risk-confirm 的身份覆写纪律同例。未注入整组 404。
   */
  governance?: {
    log: EventLog;
    trust: TrustService;
    lists: ApprovalListService;
    hub: InterruptHub;
    /** 台账派生的工具定义口（与 TrustService 装配同一函数）：永不
     * 晋升红线标记靠它判定，缺了台账会与服务自身视图不一致。 */
    toolDefOf?: (tool: string) => import("../tools/types.js").ToolDef | undefined;
    /** 任务树血缘 provider（与管线咨询侧同一实例）：task 作用域落账归根用。 */
    lineage?: LineageRootResolver;
    /** N-8 类级任务授权服务（与管线同一实例）：N-8 卡的本任务/降级落账用。 */
    taskClassGrants?: TaskClassGrantService;
  };
  /**
   * G9 自动任务呈现（第十三批）：名册、Router 裁决记录、监视聚合
   * 计数（G-60 的 polls/unchanged/changed/errors）与预运行审批
   * （U-6a）的确认落点。全部是批七/批九既有能力的呈现与装配接
   * 线——判定零改动：确认只调 Router.confirmPreapproval（TTL 内
   * 才有效，过期已按 failed 收尾、此处只会得到未确认成）；未注
   * 入整组 404。
   */
  /* loopcont37: personal matters + KB face (own rows only). */
  personal?: { store: PersonalStore; figmaPat44?: FigmaPatStore44 }; /* loopcont44 */
  automations?: {
    store: AutomationStore;
    router: Router;
    /**
     * 停托管批：自动化自有凭据登记口（装配侧进程内表）。创建/
     * 更新请求可带 modelCred（发送方注入的账号钥）或显式 null
     * 清除；凭据只进内存表、永不落 automations.json、永不回显
     * （视图只投影 credConfigured 布尔）。进程重启后登记丢失，
     * 托管自动化触发时 fail-closed（byok-required）直至发送方
     * 重新注入（PATCH 一次即可）。未注入本口时 modelCred 入参
     * 响亮 400，不静默吞。
     */
    creds?: {
      register: (automationId: string, cred: RunModelCred | null) => void;
      configured: (automationId: string) => boolean;
    };
  };
  /**
   * outbox 跨进程投递面（M-05，2026-11-21）：外部渠道（如
   * telegram）的待投递拉取（GET /api/outbox/pending）与回执
   * （POST /api/outbox/:id/ack）——消费者领取后经自家 outbound
   * 真投递、回执落定走 OutboxService.settleSend 同源口径。bot
   * 作用域由 actor.botId 决定（claim 只取其名下、ack 归属在服
   * 务层复核）；未注入整组 404。
   */
  outbox?: {
    service: OutboxService;
  };
  /**
   * 设备名册（P-马15）：批 13 DeviceRegistry 的呈现与吊销落点。
   * 读面只投影名册视图（不回公钥 PEM 本体——指纹足够识别设备）；
   * 吊销走 registry.recordRevoked 落账即时生效。托管分级闸未列
   * 本组路径，租户票在本组分发前一律 404（机主信任面不给租户
   * 看）；未注入整组 404。
   */
  devices?: {
    registry: DeviceRegistry;
  };
  /**
   * 训练数据上传（T-71/M-11）：设备级同意与出箱的呈现/操作面。
   * 批次只投影摘要（样本正文永不出此面——确认卡纪律 §5.2 只给
   * 摘要与数字）；托管分级闸未列本组，租户票一律 404（设备级
   * 同意不给租户碰）；未注入整组 404。
   */
  trainingUpload?: {
    service: TrainingUploadService;
  };
  /**
   * G10 领域包呈现（T-84 批二十九）：包名册读面、注入状态读面、
   * 面 2/§十需求登记读面（capabilities＋versionFloor——都只登记、
   * advisory 自明不生效）、setup 读面、面 4 档案默认读取兜底视图。
   * 写面（T-84 批三十八补）：导入/更新裁决/启用/停用/卸载与进程内
   * 管线同一条路（PackageStore.importPackage/resolveUpdate/
   * setEnabled/uninstall），治理与 G5 技能写面同型——身份只取服务
   * 端贯通 actor（请求体自报 ownerId 不生效）、启用走 enableGate
   * 单一关口（包级 D-3 上限＋成员技能原闸，闸码 409 原样透出）、
   * 全部变更经 store 的 onPersist 落盘（批三十五）。profiles 是
   * 面 4 兜底合成的档案库入参（与 bots 组同一实例）；未注入整个
   * packages 组时本组路径 404。
   */
  packages?: { store: PackageStore; injector?: PackageInjector; profiles?: BotProfileStore };
  /**
   * G11 目标账本（T-84 批四十二，收普查 G-03）：GoalBook 的呈现与
   * 写入面——声明/子步推进/检查点挂接/结账全部经 GoalBook 既有
   * 变更方法（先校验后 append 再折叠，校验错误 400 原样带
   * message）；状态由事件日志折叠推导，本组不另存任何状态。
   * 未注入整组 404。
   */
  goals?: { book: GoalBook };
  /**
   * G12 飞轮与迭代账本（T-84 批四十二，收普查 G-03）：自检入口
   * 走 Flywheel.checkOutput 正式管线（套件由调用方传入——红线：
   * 评估标准永不由系统自备/自改，本组不内置任何 suite）；账本与
   * 评估存储只读呈现（entries/哈希链校验/产物/套件/结果）。未
   * 注入整组 404。
   */
  flywheel?: { flywheel: Flywheel; ledger: IterationLedger; evals: EvalStore };
  /**
   * G13 项目/知识库空间（T-84 特色批六，P-五02）：项目 CRUD、资
   * 料（笔记＋UploadStore 文件引用）与会话归属的呈现/写入面，
   * 全部经 ProjectStore 单一关口（归属校验在本组按贯通 actor
   * 收口：非本人项目与不存在同码 404）。uploads 是 file 资料挂
   * 接时的校验/快照面与详情可用性面（按 actor 绑定查暂存）；
   * 未注入 uploads 时 file 资料不可挂接（note 不受影响）。分级
   * 与 G5 技能组同段同序——批四十三分级闸不放行 /api/projects，
   * 托管 actor 整组不可达。未注入整组 404。
   */
  projects?: { store: ProjectStore; uploads?: UploadStore };
  /**
   * G14 离线语音听写（T-84 特色批七，P-五07）：就绪状态＋转写面，
   * 全部经 DictationService 单一关口（引擎缝/格式门/并发闸/临时
   * 清理都在服务内）；音频本体只收 uploadId——服务端经
   * UploadStore 按贯通 actor 绑定取件，查无/不符 404 不泄露存
   * 在性。分级：批七原裁定托管 actor 整组不可达（音频不出用户
   * 机器）；2026-11-22 用户亲令双端语音输入后，分级闸开语音
   * 输入窄口——带 botId 的托管票许 status 读＋transcribe 一件
   * （TG 语音的转写通道，理由见 hostedFaceAccessAllowed 头注），
   * 无 botId 的托管票与本地面板之外的消费方照旧不可达。未注
   * 入整组 404；服务在场但引擎未就绪时 status 如实回
   * ready:false、转写回 503，不许假装可用。
   */
  dictation?: { service: DictationService; uploads: UploadStore };
  /**
   * 深度研究呈现面（T-84 特色批八，G15）：只读 status——研究模
   * 式本体经 run 入口（server.ts）与工具面（web_search/
   * web_fetch/research_report）工作，本组只回答「本 actor 能否
   * 开研究模式＋预算上限」，供对话面开关渲染可用/禁用态。分
   * 级与 G5/G13/G14 同段同序——不进批四十三托管白名单，托管
   * actor 整组不可达；未注入整组 404。
   */
  research?: { ledger: ResearchLedger };
  /**
   * G19 社会信号研究（T-84 第二波批二十七，P-五20）：只读
   * status——社会模式本体经 run 入口（server.ts）与工具面
   * （social_scan/social_brief）工作，本组只回答「本 actor 能
   * 否开社会模式＋预算上限＋平台登记表」，供对话面开关渲染。
   * 分级与 G15 同段同序——不进托管白名单，托管 actor 整组不
   * 可达；未注入整组 404。
   */
  social?: { ledger: SocialLedger; platforms: readonly { id: string; kind: string }[] };
  /**
   * G20 限额接力状态（T-84 第二波批二十八，W2-28）：只读
   * status——接力本体经 run 收尾（server.ts 派发钩子）与档案
   * relay 分区工作，本组只回答「本 bot 名单是否已配＋派发/拒
   * 绝计数＋最近一条结论」，供面板渲染。status 由装配以档案
   * 店＋事件日志现折（注入才有）；分级与 G15/G19 同段同序——
   * 不进托管白名单，托管 actor 整组不可达；未注入整组 404。
   */
  relay?: {
    status: (botId: string | undefined) => {
      configured: boolean;
      targets: string[];
      maxDepth: number;
      dispatched: number;
      refused: number;
      last?: Record<string, unknown>;
    };
  };
  /**
   * G16 货架（T-84 特色批九，P-马09）：策展目录/预览/一键装、自备
   * 上架（确认门绑摘要）与卸载，全部经 ShelfService 单一关口（钉
   * 复算/两轨治理/台账/级联都在服务内）；身份恒取贯通 actor，请求
   * 体自报不生效。分级与 G13/G14/G15 同段同序——不进批四十三托管
   * 白名单：往宿主机装技能/包/MCP 端点是本机机主权动作，托管
   * actor 整组不可达。未注入整组 404。
   */
  shelf?: { service: ShelfService };
  /**
   * G17 视觉证据检视（T-84 特色批十，P-五04）：只读 status＋
   * evidence——证据由转述器（ImageDescriber 缝）在 run 组装时产
   * 出并落 vision/evidence 账，本组只按贯通 actor 查账呈现，不
   * 产证据、不调引擎。分级与 G13–G16 同段同序——不进批四十三
   * 托管白名单，托管 actor 整组不可达；未注入整组 404。
   */
  vision?: { service: VisionEvidenceService };
  /**
   * G22 工作台侧边栏扩展点（身体 B6-①，P-肢20）：只读一组——
   * 当前 actor 应看到的插件侧边栏条目投影，全部经
   * PluginSidebarService 单一关口折叠（启用＋ui 已授予＋可见性
   * ＋付费权益四闸都在服务内）。分级：本组是工作台呈现面，托
   * 管形态正是消费方——带 botId 的托管票开窄口仅许
   * GET /api/workbench/sidebar 一件（作用域恒为票据 bot 本人，
   * 投影在服务内按 actor 过滤，请求方自报身份不生效）；本地
   * actor 不经闸。未注入整组 404。
   */
  workbenchSidebar?: { listFor: (actor: ActorRef) => SidebarEntryView[] };
  /**
   * G18 离线本地 TTS 播报（T-84 第二波 W2-11，P-五17）：就绪
   * 状态＋合成面，全部经 SpeechService 单一关口（引擎缝/文本
   * 门/并发闸/临时清理都在服务内）；合成音频以响应体直接回
   * 请求方，不暂存、不落盘。分级：原裁定（G18）托管 actor 整
   * 组不可达（播报是本机能力、托管没有「用户的机器」在场）；
   * **五官一期（2026-11-28）推翻该裁定、开 speech 托管窄口**
   * （单独变更项，见 senses-phase1 报告专节）：带 botId 的托
   * 管票许 GET /api/speech/status＋POST /api/speech/synthesize
   * ——托管形态的「播报」不是机主机器的扬声器，而是把合成音
   * 频回给用户自己会话的网页面播放（网页语音条是一期落地面），
   * 音频不出用户自己的已认证通道、不新增出门面，与 G18 的保
   * 护目标（本机音频不出机器）不冲突。本地 actor 不经闸、行
   * 为逐字不变；回滚＝删分级闸里 speech 窄口两行，本地面板
   * 调用不受影响。未注入整组 404；服务在场但引擎未就绪时
   * status 如实回 ready:false、合成回 503，不许假装可用。
   */
  speech?: { service: SpeechService };
  /**
   * G21 五官状态面（五官一期，2026-11-28）：只读 status（在场
   * 指示骨架＋器官汇总）＋清缓冲一件＋打断一件，全部经
   * VisualBufferService／UtteranceService 单一关口；身份恒取贯
   * 通 actor（托管票 botId 即作用域，本地形态可用 ?botId= 选
   * 本机 bot）。分级：带 botId 的托管票许本组三面（自家 bot 的
   * 眼睛缓冲与嘴，与 dictation 窄口同理）；未注入整组 404。
   */
  senses?: {
    buffers: VisualBufferService;
    utterances: UtteranceService;
    /** 二期（2026-11-29）：看护订阅汇总（status 呈现，可选注入）。 */
    watch?: import("../runtime/eye-watch.js").EyeWatchService;
    /** 二期：敏感源/入群授权账（grants 面，可选注入；变更经账的 onChange 落审计）。 */
    grants?: import("../runtime/senses-grants.js").SensesGrants;
    /** 二期：推送型敏感源暂存（frames 推入面，可选注入）。 */
    pushedFrames?: import("../runtime/pushed-sources.js").PushedFrameStore;
  };
  /** 测试注入口（供应商连通性测试的 fetch 替身）。 */
  fetchImpl?: typeof fetch;
}

export interface FaceContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  pathname: string;
  method: string;
  /**
   * 逐请求 actor（T-108 批三十）：协议服验票后贯通的请求身份；
   * 缺省（本地自用形态）回落 options.actor 装配身份。faces 的身份
   * 纪律不变——身份只取服务端贯通值，请求体自报一律不生效。
   */
  actor?: ActorRef;
}

/** 头像图删除的唯一口径：文件名必须过 AVATAR_FILE_RE 才拼路径。 */
function deleteAvatarFile(avatarDir: string, value: string): void {
  if (!AVATAR_FILE_RE.test(value)) return;
  try {
    unlinkSync(join(avatarDir, value));
  } catch {
    /* 文件不在不算失败（幂等清理） */
  }
}

function sendSkillWriteError(
  res: ServerResponse,
  error: unknown,
  fallback: string,
): void {
  if (error instanceof SkillSaveScanError) {
    sendJson(res, error.result.verdict === "block" ? 422 : 409, {
      error: error.result.verdict === "block" ? "skill-scan-blocked" : "skill-scan-confirm",
      findings: error.result.findings,
      counts: error.result.counts,
      contentHash: error.result.contentHash,
    });
    return;
  }
  if (error instanceof SkillReferenceError) {
    sendJson(res, 400, { error: "skill-references-invalid", errors: error.errors });
    return;
  }
  sendCaughtError(res, 400, fallback, error);
}

/** 建 bot 缺省技能集参数的条数上限（M-03）：防开通调用方滥发。 */
export const DEFAULT_SKILL_IDS_MAX = 16;

export interface DefaultSkillsReceipt {
  assigned: string[];
  skipped: { id: string; code: string }[];
}

/**
 * 建 bot 缺省技能集收口（M-03，2026-11-21）：只认「平台缺省行为
 * 规程类」＝sourceType==="bundled" 的出厂规程——类别是硬边界：
 * life-pack 播种为 draft 不预指派是既定红线，本参数无从把生活
 * 包/自学/蒸馏/官方包技能变成自动指派，一律 skipped 回执。条目
 * 先按 id 精确匹配，未命中再按 name 在 bundled 记录内精确匹配
 * （网关开通流程手里只有名字如 detective-method）；name 多义响
 * 亮 ambiguous-name。逐个独立判定、失败不回滚已建 bot，每件结
 * 果进回执（assigned 记规范 id、skipped 记原因码），审计走
 * store.assign 的落盘指派账（与指派端点同源，不另造事件）。
 */
export function applyDefaultSkills(
  store: SkillStore | undefined,
  entries: readonly unknown[],
  botId: string,
  userId: string,
): DefaultSkillsReceipt {
  const assigned: string[] = [];
  const skipped: { id: string; code: string }[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (typeof entry !== "string" || !entry) {
      skipped.push({ id: String(entry).slice(0, 128), code: "invalid-entry" });
      continue;
    }
    if (seen.has(entry)) continue;
    seen.add(entry);
    if (!store) {
      skipped.push({ id: entry, code: "skills-unavailable" });
      continue;
    }
    let record = store.get(entry);
    if (!record) {
      const byName = store.list().filter((r) => r.sourceType === "bundled" && r.name === entry);
      if (byName.length > 1) {
        skipped.push({ id: entry, code: "ambiguous-name" });
        continue;
      }
      record = byName[0];
    }
    if (!record) {
      skipped.push({ id: entry, code: "errSkillNotFound" });
      continue;
    }
    if (record.sourceType !== "bundled") {
      skipped.push({ id: record.id, code: "not-platform-default" });
      continue;
    }
    const gate = store.enableGate(record, userId);
    if (gate) {
      skipped.push({ id: record.id, code: gate });
      continue;
    }
    store.assign(record.id, botId, true);
    assigned.push(record.id);
  }
  return { assigned, skipped };
}

/* loop319 待审草稿呈现：列表只给摘要（正文在详情），详情带正文
 * 与保存扫描 findings（批准即对这份确切正文+扫描结论的确认，
 * warn 不许在人没看见 findings 时被自动确认掉）。 */
function taskDraftSummaryView319(record: PendingTaskDraft319, now = Date.now()) {
  const d = record.draft;
  /* loop342 老化/临期提醒字段（服务端单源计算，网关/前端只
     校验透传呈现，不各自再算一份免得口径漂移）。 */
  const p342 = taskDraftReviewPriority342(d, now);
  return {
    id: d.id, kind: d.kind, status: d.status, stored: false,
    deletable: true, sourceDetail: record.sourceDetail,
    createdAt: d.createdAt, expiresAt: d.expiresAt,
    contentHash: d.contentHash, sensitive: d.sensitive,
    scanVerdict: d.scanVerdict, summary: d.summary,
    reviewTier342: p342.tier, aging342: p342.aging,
    expiringSoon342: p342.expiringSoon,
    waitingDays342: p342.waitingDays, daysLeft342: p342.daysLeft,
    /* loop343 批量清理入选标记（服务端单源纯函数判定，
       网关/前端只校验透传，不各自再判免口径漂移）。 */
    bulkDiscardEligible343: taskDraftBulkDiscardEligible343(d, now),
    /* loop345 筛选标（服务端单源纯函数分类，网关/前端只
       校验透传按标筛选，不各自再判状态免口径漂移）。 */
    reviewFacets345: taskDraftReviewFacets345(d, now),
    /* loop346 续期入选标记（服务端单源续期门判定，网关/
       前端只校验透传呈现按钮，不各自再算窗口/上限）。 */
    extendEligible346: taskDraftExtendGate346(d, now).eligible,
    /* loop348 来源分类（服务端单源纯函数，网关与既有出处
       派生对账后透传，抽屉按来源筛选；原始 sourceDetail
       仍只到网关为止、不出门）。 */
    origin348: taskDraftOrigin348(record.sourceDetail),
    ...(d.pitfall ? { pitfall: d.pitfall } : {}),
  };
}
function taskDraftDetailView319(record: PendingTaskDraft319) {
  const scan = scanSkillSave({ content: record.draft.content, source: "task-draft309" });
  return {
    ...taskDraftSummaryView319(record),
    content: record.draft.content,
    scan: { verdict: scan.verdict, counts: scan.counts, findings: scan.findings },
  };
}

export function createT33FaceRouter(options: T33FacesOptions): (ctx: FaceContext) => Promise<boolean> {

  const avatarResolvedFor = (botId: string): Record<string, unknown> => {
    const bots = options.bots!;
    const profile = bots.profiles.get(botId);
    const record = bots.registry.get(botId);
    const providerId = record?.providerId ?? bots.defaultProviderId?.() ?? undefined;
    let logoFile: string | undefined;
    if (providerId && options.logos) {
      const hit = options.logos.store.cached(providerId);
      if (hit) logoFile = basename(hit.file);
    }
    const resolved = resolveAvatarChain({
      custom: profile.avatar,
      providerId: providerId ?? null,
      providerLogoAvailable: Boolean(logoFile),
    });
    if (resolved.source === "custom") {
      const avatar = resolved.avatar as Avatar;
      if (avatar.kind === "image") {
        return { source: "custom", kind: "image", url: `/api/avatars/${avatar.value}` };
      }
      return { source: "custom", kind: avatar.kind, value: avatar.value };
    }
    if (resolved.source === "provider") {
      return { source: "provider", providerId, url: `/api/provider-logos/${logoFile}` };
    }
    return { source: "house", url: "/assets/botwork-logo.jpg" };
  };

  return async (ctx: FaceContext): Promise<boolean> => {
    const { req, res, url, pathname, method } = ctx;
    // 逐请求身份贯通（T-108 批三十）：验票请求以票据 actor 为准，
    // 无票（本地自用）回落装配 actor——与批二十九 §九衔接点一致，
    // faces 不另长第二套身份。
    const actor = ctx.actor ?? options.actor;
    // 托管分级闸（批四十三，G-05）：托管 actor 只许白名单面
    // （hostedFaceAccessAllowed），其余在本组分发之前一律 404——
    // 与未注入组同形态，不泄露装配构成。本地 actor 不经此闸。
    if (
      isHostedUserId(actor.userId) &&
      !hostedFaceAccessAllowed(method, pathname, url, actor, typeof options.workspace === "function")
    ) {
      return sendNotFound(res, pathname);
    }
    try {
      /* ————————————————— G1 供应商 ————————————————— */
      if (pathname === "/api/providers" || pathname.startsWith("/api/providers/")) {
        const svc = options.providers;
        if (!svc) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/providers") return sendJsonHandled(res, 200, {
            providers: svc.catalogViews(),
            defaultInstanceId: svc.defaultId ?? null,
            vaultReady: svc.vaultReady,
            slots: {
              catalog: CAPABILITY_SLOTS.map((id) => ({ id })),
              table: svc.slotTable(),
              resolved: svc.resolveSlots(),
            },
          });
        if (method === "POST" && pathname === "/api/providers/default") {
          const body = await readJsonBody(req);
          const id = typeof body.instanceId === "string" && body.instanceId ? body.instanceId : undefined;
          svc.setDefaultInstance(id);
          return sendJsonHandled(res, 200, { defaultInstanceId: svc.defaultId ?? null });
        }
        if (method === "POST" && pathname === "/api/providers/instances") {
          const body = await readJsonBody(req);
          const view = await svc.upsertInstance({
            catalogId: String(body.catalogId ?? ""),
            label: String(body.label ?? ""),
            ...(typeof body.baseUrl === "string" ? { baseUrl: body.baseUrl } : {}),
            ...(typeof body.appid === "string" ? { appid: body.appid } : {}),
            ...(typeof body.project === "string" ? { project: body.project } : {}),
            ...(typeof body.location === "string" ? { location: body.location } : {}),
            ...(Array.isArray(body.models) ? { models: body.models.map(String) } : {}),
            ...(typeof body.apiKey === "string" ? { apiKey: body.apiKey } : {}),
          });
          return sendJsonHandled(res, 201, { instance: view });
        }
        // 保存前先验（草稿测试）：不落盘，只验端点/key/模型。
        if (method === "POST" && pathname === "/api/providers/test") {
          const body = await readJsonBody(req);
          const entry = getProviderCatalogEntry(String(body.catalogId ?? ""));
          if (!entry) return sendJsonHandled(res, 400, { error: "unknown-catalog" });
          const baseUrl = (typeof body.baseUrl === "string" && body.baseUrl) || entry.baseUrl;
          if (!baseUrl) return sendJsonHandled(res, 400, { error: "endpoint-required" });
          const result = await runConnectionTest({
            baseUrl,
            ...(typeof body.apiKey === "string" && body.apiKey ? { apiKey: body.apiKey } : {}),
            ...(typeof body.pingModel === "string" && body.pingModel ? { pingModel: body.pingModel } : {}),
            ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
          });
          const capabilityProbe =
            body.capabilityProbe === true &&
            typeof body.pingModel === "string" &&
            body.pingModel
              ? options.capabilityProbe
                ? await options.capabilityProbe({
                    catalogId: entry.id,
                    baseUrl,
                    ...(typeof body.apiKey === "string" && body.apiKey
                      ? { apiKey: body.apiKey }
                      : {}),
                    model: body.pingModel,
                    metadata: (result.modelMetadata as { id: string }[] | undefined)?.find(
                      (meta) => meta.id === body.pingModel,
                    ),
                  })
                : { status: "unavailable" }
              : undefined;
          return sendJsonHandled(res, 200, {
            ...result,
            ...(capabilityProbe ? { capabilityProbe } : {}),
          });
        }
        const instanceMatch = pathname.match(/^\/api\/providers\/instances\/([^/]+)(?:\/(models|test|logo))?$/);
        if (instanceMatch) {
          const id = decodeURIComponent(instanceMatch[1]!);
          const action = instanceMatch[2];
          const instance = svc.getInstance(id);
          if (method === "PUT" && !action) {
            if (!instance) return sendJsonHandled(res, 404, { error: "instance-not-found" });
            const body = await readJsonBody(req);
            if (typeof body.catalogId === "string" && body.catalogId !== instance.catalogId) return sendJsonHandled(res, 400, { error: "catalog-immutable" });
            const view = await svc.upsertInstance({
              id,
              catalogId: instance.catalogId,
              label: typeof body.label === "string" ? body.label : instance.label,
              ...(typeof body.baseUrl === "string" ? { baseUrl: body.baseUrl } : {}),
              ...(typeof body.appid === "string" ? { appid: body.appid } : {}),
              ...(typeof body.project === "string" ? { project: body.project } : {}),
              ...(typeof body.location === "string" ? { location: body.location } : {}),
              ...(Array.isArray(body.models) ? { models: body.models.map(String) } : {}),
              ...(typeof body.apiKey === "string" ? { apiKey: body.apiKey } : {}),
            });
            return sendJsonHandled(res, 200, { instance: view });
          }
          if (method === "DELETE" && !action) {
            const removed = await svc.removeInstance(id);
            return sendJsonHandled(res, removed ? 200 : 404, removed ? { removed: true } : { error: "instance-not-found" });
          }
          if (!instance) return sendJsonHandled(res, 404, { error: "instance-not-found" });
          if (method === "GET" && action === "models") {
            const call = svc.callFor(instance);
            const apiKey = svc.keyForInstance(instance);
            const result = await testProviderConnection({
              baseUrl: call.baseUrl,
              ...(apiKey ? { apiKey } : {}),
              ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
            });
            return sendJsonHandled(res, result.ok ? 200 : 502, {
              models: result.models,
              ...(result.ok ? {} : { error: result.error, code: result.code }),
              latencyMs: result.latencyMs,
            });
          }
          if (method === "POST" && action === "test") {
            const body = await readJsonBody(req);
            const call = svc.callFor(instance);
            const apiKey = svc.keyForInstance(instance);
            const result = await runConnectionTest({
              baseUrl: call.baseUrl,
              ...(apiKey ? { apiKey } : {}),
              ...(typeof body.pingModel === "string" && body.pingModel ? { pingModel: body.pingModel } : {}),
              ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
            });
            const capabilityProbe =
              body.capabilityProbe === true &&
              typeof body.pingModel === "string" &&
              body.pingModel
                ? options.capabilityProbe
                  ? await options.capabilityProbe({
                      catalogId: instance.catalogId,
                      baseUrl: call.baseUrl,
                      ...(apiKey ? { apiKey } : {}),
                      model: body.pingModel,
                      metadata: (result.modelMetadata as { id: string }[] | undefined)?.find(
                        (meta) => meta.id === body.pingModel,
                      ),
                    })
                  : { status: "unavailable" }
                : undefined;
            return sendJsonHandled(res, 200, {
              ...result,
              ...(capabilityProbe ? { capabilityProbe } : {}),
            });
          }
          if (method === "POST" && action === "logo") {
            if (!options.logos) return sendJsonHandled(res, 404, { error: "logo-store-unavailable" });
            const call = svc.callFor(instance);
            const result = await options.logos.store.ensure({
              providerId: instance.catalogId,
              ...(call.baseUrl ? { baseUrl: call.baseUrl } : {}),
            });
            return sendJsonHandled(res, 200, {
              logo:
                result.status === "ready"
                  ? { status: "ready", url: `/api/provider-logos/${basename(result.file)}`, via: result.via }
                  : { status: "missing", reason: result.reason },
            });
          }
        }
        return sendNotFound(res, pathname);
      }

      if (pathname === "/api/slots" || pathname.startsWith("/api/slots/")) {
        const svc = options.providers;
        if (!svc) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/slots") return sendJsonHandled(res, 200, {
            catalog: CAPABILITY_SLOTS.map((id) => ({ id })),
            table: svc.slotTable(),
            resolved: svc.resolveSlots(),
          });
        const slotMatch = pathname.match(/^\/api\/slots\/([^/]+)$/);
        if (method === "PUT" && slotMatch) {
          const providerId = decodeURIComponent(slotMatch[1]!);
          const body = await readJsonBody(req);
          const clean = svc.setSlotsFor(providerId, body.caps ?? body);
          return sendJsonHandled(res, 200, { providerId, caps: clean, table: svc.slotTable(), resolved: svc.resolveSlots() });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G2 用量与价目 ————————————————— */
      if (pathname.startsWith("/api/usage") || pathname === "/api/prices") {
        const usage = options.usage;
        if (!usage) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/prices") return sendJsonHandled(res, 200, { prices: getPriceBook(usage.kv) });
        if (method === "PUT" && pathname === "/api/prices") {
          const body = await readJsonBody(req);
          const prices = setPriceBook(usage.kv, Array.isArray(body.prices) ? (body.prices as never[]) : []);
          return sendJsonHandled(res, 200, { prices });
        }
        const rows = billingRowsOf(usage.entries());
        const book = getPriceBook(usage.kv);
        if (method === "GET" && pathname === "/api/usage/requests") {
          const botId = url.searchParams.get("botId") ?? "";
          const total = filterLedger(rows, { botId, limit: 1_000_000, offset: 0 }).length;
          const page = filterLedger(rows, {
            botId,
            limit: Number(url.searchParams.get("limit") ?? 100),
            offset: Number(url.searchParams.get("offset") ?? 0),
          });
          return sendJsonHandled(res, 200, {
            total,
            rows: page.map((row) => ({
              ...row,
              cost: costFor({ prompt: row.prompt, completion: row.completion }, priceFor({ model: row.model, providerId: row.providerId }, book)),
            })),
          });
        }
        if (method === "GET" && pathname === "/api/usage/summary") {
          const botId = url.searchParams.get("botId") ?? "";
          const scoped = botId ? rows.filter((row) => row.botId === botId) : rows;
          const totals = { input: 0, output: 0, cached: 0, reasoning: 0, total: 0 };
          let malformed = 0;
          let costTotal = 0;
          let costKnown = 0;
          const byProvider = new Map<string, { providerId: string; model: string; requests: number; tokens: number; cost: number | null }>();
          for (const row of scoped) {
            totals.input += row.prompt;
            totals.output += row.completion;
            totals.cached += row.cachedInputTokens;
            totals.reasoning += row.reasoningTokens;
            totals.total += row.total;
            if (row.malformed) malformed++;
            const cost = costFor(
              { prompt: row.prompt, completion: row.completion },
              priceFor({ model: row.model, providerId: row.providerId }, book),
            );
            if (cost !== null) {
              costTotal += cost;
              costKnown++;
            }
            const key = `${row.providerId}\0${row.model}`;
            const bucket = byProvider.get(key) ?? {
              providerId: row.providerId,
              model: row.model,
              requests: 0,
              tokens: 0,
              cost: null as number | null,
            };
            bucket.requests++;
            bucket.tokens += row.total;
            if (cost !== null) bucket.cost = (bucket.cost ?? 0) + cost;
            byProvider.set(key, bucket);
          }
          return sendJsonHandled(res, 200, {
            requests: scoped.length,
            tokens: totals,
            malformed,
            inputReuseRate: totals.input > 0 ? totals.cached / totals.input : 0,
            cost: {
              total: Math.round(costTotal * 1e6) / 1e6,
              pricedRequests: costKnown,
              unpricedRequests: scoped.length - costKnown,
            },
            byProvider: [...byProvider.values()].sort((a, b) => b.tokens - a.tokens),
          });
        }
        if (method === "GET" && pathname === "/api/usage/export.csv") {
          const botId = url.searchParams.get("botId") ?? "";
          const scoped = botId ? rows.filter((row) => row.botId === botId) : rows;
          const csv = ledgerCsv(scoped, usage.botNameOf ?? (() => ""));
          res.writeHead(200, {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": "attachment; filename=\"usage.csv\"",
          });
          res.end(csv);
          return true;
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G3 Bots 与档案 ————————————————— */
      if (pathname === "/api/bots" || pathname.startsWith("/api/bots/")) {
        const bots = options.bots;
        if (!bots) return sendNotFound(res, pathname);
        const botView = (botId: string): Record<string, unknown> | undefined => {
          const record = bots.registry.get(botId);
          if (!record) return undefined;
          return {
            ...record,
            profile: bots.profiles.get(botId),
            avatarResolved: avatarResolvedFor(botId),
            ...(bots.sessionCountOf ? { sessionCount: bots.sessionCountOf(botId) } : {}),
            ...(bots.emotionViewOf ? { emotion: bots.emotionViewOf(botId) ?? null } : {}),
          };
        };
        if (method === "GET" && pathname === "/api/bots") return sendJsonHandled(res, 200, {
            bots: bots.registry.list().map((record) => botView(record.botId)),
          });
        if (method === "POST" && pathname === "/api/bots") {
          const body = await readJsonBody(req);
          // 托管建 bot 收窄（T-118）：托管 actor 只能经开通窄口到达
          // 此处（无 botId 票），其建 bot 不采信调用方指定的 botId
          // 与 workspaceDir——id 恒服务端生成、工作区恒按 actor
          // 派生，开通票无从占位他人 id 或把工作区指向租户根之外。
          // 本地 actor 行为逐字不变。
          const hostedCreate = isHostedUserId(actor.userId);
          // 缺省技能集参数（M-03）：形状先验——非数组/超上限在建
          // bot 之前响亮 400，不留半成品；条目级失败走回执逐个
          // skipped、不回滚建 bot（见 applyDefaultSkills）。
          const defaultSkillIds = body.defaultSkillIds;
          if (
            defaultSkillIds !== undefined &&
            (!Array.isArray(defaultSkillIds) || defaultSkillIds.length > DEFAULT_SKILL_IDS_MAX)
          ) {
            return sendJsonHandled(res, 400, { error: "invalid-default-skills" });
          }
          try {
            const record = bots.registry.create({
              ...(!hostedCreate && typeof body.botId === "string" && body.botId ? { botId: body.botId } : {}),
              name: String(body.name ?? ""),
              ...(typeof body.persona === "string" ? { persona: body.persona } : {}),
              ...(typeof body.providerId === "string" ? { providerId: body.providerId } : {}),
              ...(typeof body.model === "string" ? { model: body.model } : {}),
              ...(!hostedCreate && typeof body.workspaceDir === "string" ? { workspaceDir: body.workspaceDir } : {}),
            });
            sendJson(res, 201, {
              bot: botView(record.botId),
              // 无参数时响应逐字不变；带参数才附逐件回执。
              ...(defaultSkillIds !== undefined
                ? {
                    defaultSkills: applyDefaultSkills(
                      options.skills?.store,
                      defaultSkillIds,
                      record.botId,
                      actor.userId ?? "web",
                    ),
                  }
                : {}),
            });
          } catch (error) {
            sendJson(res, 400, { error: "bot-create-failed", message: error instanceof Error ? error.message : String(error) });
          }
          return true;
        }
        const botMatch = pathname.match(/^\/api\/bots\/([^/]+)(?:\/(profile|avatar|avatar\/image))?$/);
        if (botMatch) {
          const botId = decodeURIComponent(botMatch[1]!);
          const action = botMatch[2];
          const record = bots.registry.get(botId);
          if (!record) return sendJsonHandled(res, 404, { error: "bot-not-found" });
          if (method === "GET" && !action) return sendJsonHandled(res, 200, { bot: botView(botId) });
          if (method === "PUT" && !action) {
            const body = await readJsonBody(req);
            // 托管改档收窄（与 T-118 建 bot 同纪律）：托管 actor 的
            // PUT 只到自家 bot（分级闸已钉路径 id＝票据 botId），且
            // 不采信 workspaceDir——工作区恒按 actor 派生，防把自家
            // bot 的工作区指向租户根之外。本地 actor 行为逐字不变。
            const hostedUpdate = isHostedUserId(actor.userId);
            try {
              const updated = bots.registry.update(botId, {
                ...(typeof body.name === "string" ? { name: body.name } : {}),
                ...(typeof body.persona === "string" ? { persona: body.persona } : {}),
                ...(typeof body.providerId === "string" ? { providerId: body.providerId } : {}),
                ...(typeof body.model === "string" ? { model: body.model } : {}),
                ...(!hostedUpdate && typeof body.workspaceDir === "string" ? { workspaceDir: body.workspaceDir } : {}),
              });
              sendJson(res, 200, { bot: botView(updated.botId) });
            } catch (error) {
              sendJson(res, 400, { error: "bot-update-failed", message: error instanceof Error ? error.message : String(error) });
            }
            return true;
          }
          if (method === "DELETE" && !action) {
            const removed = bots.registry.remove(botId);
            bots.profiles.remove(botId);
            return sendJsonHandled(res, 200, { bot: removed });
          }
          if (method === "GET" && action === "profile") return sendJsonHandled(res, 200, { profile: bots.profiles.get(botId) });
          if (method === "PUT" && action === "profile") {
            const body = (await readJsonBody(req)) as Record<string, unknown>;
            // —— 暴露清单变更闸（W2-20，protocol §33）：exposure
            // 分区变更不直落——经 gate 开审批票，批准才应用；其
            // 余分区照常落盘。无 gate 注入的装配维持直落旧行为。
            if (options.exposureGate && body && typeof body === "object" && "exposure" in body) {
              const currentProfile = bots.profiles.get(botId);
              const proposedProfile = sanitizeBotProfile(botId, body, currentProfile);
              if (!exposureListsEqual(currentProfile.exposure, proposedProfile.exposure)) {
                let ticket: { interruptId: string; deadline: number };
                try {
                  ticket = options.exposureGate.propose(botId, proposedProfile.exposure, actor);
                } catch (error) {
                  if (error instanceof ExposureChangeError) return sendJsonHandled(res, 409, { error: error.code, interruptId: error.interruptId });
                  throw error;
                }
                const rest: Record<string, unknown> = { ...body };
                delete rest.exposure;
                let profile = currentProfile;
                if (Object.keys(rest).length > 0) {
                  profile = bots.profiles.update(botId, rest);
                  options.onBotProfileUpdated?.(botId);
                }
                return sendJsonHandled(res, 202, {
                  profile,
                  exposureChange: {
                    status: "pending-approval",
                    interruptId: ticket.interruptId,
                    deadline: ticket.deadline,
                  },
                });
              }
            }
            const profile = bots.profiles.update(botId, body);
            options.onBotProfileUpdated?.(botId);
            return sendJsonHandled(res, 200, { profile });
          }
          if (method === "GET" && action === "avatar") return sendJsonHandled(res, 200, { avatar: avatarResolvedFor(botId), custom: bots.profiles.get(botId).avatar ?? null });
          if (method === "PUT" && action === "avatar") {
            const body = await readJsonBody(req);
            const avatar = body.avatar === null ? null : normalizeAvatar(body.avatar);
            if (body.avatar !== null && body.avatar !== undefined && !avatar) return sendJsonHandled(res, 400, { error: "invalid-avatar" });
            if (avatar?.kind === "image") return sendJsonHandled(res, 400, { error: "image-avatar-via-upload", message: "upload image bytes to avatar/image instead" });
            const previous = bots.profiles.get(botId).avatar;
            const profile = bots.profiles.update(botId, { avatar: avatar ?? null });
            // 若原自定义是图片而新档案已不是图片：旧图文件清掉，不
            // 留孤儿（文件名已经过 AVATAR_FILE_RE 校验，路径不可污染）。
            if (previous?.kind === "image" && profile.avatar?.kind !== "image") {
              deleteAvatarFile(bots.avatarDir, previous.value);
            }
            return sendJsonHandled(res, 200, { profile, avatar: avatarResolvedFor(botId) });
          }
          if (method === "POST" && action === "avatar/image") {
            let bytes: Buffer;
            try {
              bytes = await readRawBody(req, AVATAR_MAX_BYTES);
            } catch {
              return sendJsonHandled(res, 413, { error: "avatar-too-large", cap: AVATAR_MAX_BYTES });
            }
            const ext = sniffImageExt(bytes);
            if (!ext) return sendJsonHandled(res, 400, { error: "avatar-not-image", message: "only PNG/JPEG/WebP images are accepted" });
            mkdirSync(bots.avatarDir, { recursive: true });
            // 文件名须合 AVATAR_FILE_RE（av_＋32 位 hex＋栅格扩展名）。
            const file = `av_${randomBytes(16).toString("hex")}.${ext}`;
            writeFileSync(join(bots.avatarDir, file), bytes);
            const previous = bots.profiles.get(botId).avatar;
            const profile = bots.profiles.update(botId, { avatar: { kind: "image", value: file } });
            if (previous?.kind === "image" && previous.value !== file) {
              deleteAvatarFile(bots.avatarDir, previous.value);
            }
            return sendJsonHandled(res, 200, { profile, avatar: avatarResolvedFor(botId), mime: AVATAR_MIME[ext] });
          }
        }
        return sendNotFound(res, pathname);
      }

      if (pathname.startsWith("/api/avatars/")) {
        const bots = options.bots;
        if (!bots) return sendNotFound(res, pathname);
        const file = decodeURIComponent(pathname.slice("/api/avatars/".length));
        if (method === "GET" && AVATAR_FILE_RE.test(file)) {
          const path = join(bots.avatarDir, file);
          if (existsSync(path)) {
            const ext = file.split(".").pop() as keyof typeof AVATAR_MIME;
            res.writeHead(200, {
              "content-type": AVATAR_MIME[ext] ?? "application/octet-stream",
              "cache-control": "private, max-age=300",
              "x-content-type-options": "nosniff",
            });
            res.end(readFileSync(path));
            return true;
          }
        }
        return sendJsonHandled(res, 404, { error: "avatar-not-found" });
      }

      if (pathname.startsWith("/api/provider-logos/")) {
        if (!options.logos) return sendNotFound(res, pathname);
        const file = decodeURIComponent(pathname.slice("/api/provider-logos/".length));
        if (method === "GET" && /^[a-z0-9-]+\.(png|jpe?g|webp|ico)$/.test(file)) {
          const path = join(options.logos.dir, file);
          if (existsSync(path)) {
            const ext = file.split(".").pop()!;
            const mime =
              ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "ico" ? "image/x-icon" : "image/jpeg";
            res.writeHead(200, {
              "content-type": mime,
              "cache-control": "public, max-age=3600",
              "x-content-type-options": "nosniff",
            });
            res.end(readFileSync(path));
            return true;
          }
        }
        return sendJsonHandled(res, 404, { error: "logo-not-found" });
      }

      /* ————————————————— G4 工作区 ————————————————— */
      if (pathname === "/api/workspace" || pathname.startsWith("/api/workspace/")) {
        const browser =
          typeof options.workspace === "function" ? options.workspace(actor) : options.workspace;
        if (!browser) return sendNotFound(res, pathname);
        try {
          if (method === "GET" && pathname === "/api/workspace/list") return sendJsonHandled(res, 200, browser.list(url.searchParams.get("path") ?? ""));
          if (method === "GET" && pathname === "/api/workspace/file") return sendJsonHandled(res, 200, { file: browser.fileMeta(url.searchParams.get("path") ?? "") });
          if (method === "GET" && pathname === "/api/workspace/download") {
            const file = await browser.readFile(url.searchParams.get("path") ?? "");
            const inline = workspaceInlineSafe(file.name);
            res.writeHead(200, {
              "content-type": file.mime,
              "content-length": file.bytes.length,
              "x-content-type-options": "nosniff",
              /* loop114: inline workspace files (text/image/audio)
                 render in a sandbox; an attachment html/svg is
                 inert either way. */
              "content-security-policy": "default-src 'none'; sandbox",
              "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
              "cache-control": "private, no-store",
            });
            res.end(file.bytes);
            return true;
          }
          // —— G4 写侧（持久存文件，2026-11-23）：writer 未注入时
          // 三动词整组 404（落到块尾 not-found），读面逐字不变。
          const writer =
            typeof options.workspaceWriter === "function"
              ? options.workspaceWriter(actor)
              : options.workspaceWriter;
          if (writer && method === "GET" && pathname === "/api/workspace/usage") return sendJsonHandled(res, 200, writer.usage());
          if (writer && method === "POST" && pathname === "/api/workspace/upload") {
            let bytes: Buffer;
            try {
              bytes = await readRawBody(req, writer.config.maxFileBytes);
            } catch {
              return sendJsonHandled(res, 413, {
                error: "upload-too-large",
                cap: writer.config.maxFileBytes,
              });
            }
            const nameHeader = req.headers["x-file-name"];
            /* loop114: malformed %-escape is a 400, not a 500. */
            let name = "file";
            if (typeof nameHeader === "string" && nameHeader) {
              try {
                name = decodeURIComponent(nameHeader);
              } catch {
                return sendJsonHandled(res, 400, { error: "upload-name-invalid" });
              }
            }
            const mimeHeader = req.headers["content-type"];
            const stored = writer.store({
              name,
              ...(typeof mimeHeader === "string" && mimeHeader
                ? { mime: mimeHeader.split(";")[0]!.trim() }
                : {}),
              bytes,
            });
            return sendJsonHandled(res, 201, stored);
          }
          if (writer && method === "DELETE" && pathname === "/api/workspace/file") {
            const removed = writer.remove(url.searchParams.get("path") ?? "");
            return sendJsonHandled(res, 200, removed);
          }
        } catch (error) {
          if (error instanceof WorkspacePathError) {
            /* loop59: a missing file is 404 file_not_found, not a
               generic 400; escapes/bad paths stay 400. */
            if (error.message === "path does not exist")
              sendJson(res, 404, { error: "file_not_found", message: error.message });
            else sendJson(res, 400, { error: error.code, message: error.message });
            return true;
          }
          if (error instanceof WorkspaceWriterError) return sendJsonHandled(res, error.status, {
              error: error.code,
              message: error.message,
              ...(error.cap !== undefined ? { cap: error.cap } : {}),
            });
          throw error;
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— Agent 包导出/导入 —————————————————
       * 包只带技能＋指令＋MCP 配置（无凭据）；记忆/聊天/工作区
       * 文件格式层排除。导入技能恒 draft，启用仍走既有四闸；
       * MCP 只回 pending 清单，由站点侧建停用连接、主人重填凭据
       * 并测试后才启用。 */
      if (pathname.startsWith("/api/agent-packages/")) {
        const store = options.skills?.store;
        if (!store || method !== "POST") return sendNotFound(res, pathname);
        const kv = options.usage?.kv;
        const packagesOf = (ownerId: string): { id: string; version: string; contentHash: string }[] => {
          try {
            const raw = kv?.get(`agent-packages:${ownerId}`);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
          } catch { return []; }
        };
        const existingOf = (ownerId: string, botId: string, mcp: unknown): ExistingState => ({
          packages: packagesOf(ownerId),
          skills: store.list({ ownerId }).map((r) => ({
            id: r.id,
            name: r.name,
            contentHash: r.contentHash,
            ...(r.sourceType === "agent-package" && r.sourceDetail.startsWith("agent-package:")
              ? { packageId: r.sourceDetail.slice("agent-package:".length).split("@")[0] }
              : {}),
          })),
          mcpServers: Array.isArray(mcp)
            ? (mcp as Record<string, unknown>[]).map((m) => ({
                id: String(m.id ?? ""), name: String(m.name ?? ""), url: String(m.url ?? ""),
                hasCredential: m.hasCredential === true,
              })).filter((m) => m.id && m.url)
            : [],
          instructions: botId ? (options.bots?.registry.get(botId)?.persona ?? null) : null,
        });
        const scanHook = (units: readonly { source: string; text: string }[]) => {
          const findings: { level: "high" | "warn"; why: string; source: string; category?: "standard" | "supervision" }[] = [];
          for (const unit of units) {
            try {
              const parsed = parseSkillDoc(unit.text);
              const scan = scanSkill(unit.text, declaredPermissions(parsed.fm));
              for (const f of scan.findings) {
                findings.push({
                  level: f.level,
                  why: f.why,
                  source: unit.source,
                  ...(f.category === "supervision" ? { category: "supervision" as const } : {}),
                });
              }
            } catch {
              // 非技能文档单元（指令/README）：交给包内建扫描的形状
              // 在 validate 侧已覆盖；此处不因解析失败误报。
            }
          }
          return {
            level: findings.some((f) => f.level === "high") ? "high" as const
              : findings.length ? "warn" as const : "ok" as const,
            findings,
          };
        };
        try {
          if (pathname === "/api/agent-packages/export") {
            const body = await readJsonBody(req);
            const ownerId = typeof body.ownerId === "string" && body.ownerId ? body.ownerId : (actor.userId ?? "web");
            const botId = typeof body.botId === "string" ? body.botId : "";
            const skillIds = Array.isArray(body.skillIds) ? body.skillIds.filter((x): x is string => typeof x === "string") : [];
            const skills = [];
            for (const id of skillIds.slice(0, 50)) {
              const record = store.get(id);
              if (!record || (record.ownerId !== ownerId && record.ownerId !== "botwork")) return sendJsonHandled(res, 404, { error: "errSkillNotFound" });
              skills.push({
                content: store.contentOf(id) ?? "",
                files: [
                  ...record.files.map((f) => ({ name: f.name, content: f.content })),
                  ...(record.references ?? []).map((r) => ({ name: r.name, content: r.content })),
                ],
                ...(record.sourcePin ? { sourcePin: { commit: record.sourcePin.commit, source: record.sourcePin.source } } : {}),
              });
            }
            const result = buildAgentPackage({
              id: String(body.id ?? ""),
              name: String(body.name ?? ""),
              version: String(body.version ?? "1.0.0"),
              ...(typeof body.description === "string" ? { description: body.description } : {}),
              /* loopcont49 P2: explicit instructions text is
                 supported (secret-scanned in buildAgentPackage);
                 it used to be silently swallowed by every face. */
              instructions: typeof body.instructions === "string" && body.instructions
                ? body.instructions
                : body.includeInstructions === true && botId
                  ? (options.bots?.registry.get(botId)?.persona ?? null)
                  : null,
              skills,
              mcpServers: Array.isArray(body.mcpServers) ? body.mcpServers as never[] : [],
            });
            return sendJsonHandled(res, 200, {
              filename: result.filename,
              warnings: result.warnings,
              manifest: result.manifest,
              zipBase64: result.zip.toString("base64"),
            });
          }
          if (pathname === "/api/agent-packages/validate" || pathname === "/api/agent-packages/import") {
            const ownerId = url.searchParams.get("ownerId") || (actor.userId ?? "web");
            const botId = url.searchParams.get("botId") || "";
            const strategyRaw = url.searchParams.get("strategy") || "fail";
            const strategy = (["fail", "skip", "rename", "replace"].includes(strategyRaw)
              ? strategyRaw : "fail") as ConflictStrategy;
            let existingMcp: unknown = [];
            try {
              const hdr = req.headers["x-bw-existing-mcp"];
              if (typeof hdr === "string" && hdr) {
                existingMcp = JSON.parse(Buffer.from(hdr, "base64url").toString("utf8"));
              }
            } catch { existingMcp = []; }
            const zip = await readRawBody(req, 12 * 1024 * 1024);
            const verdict = validateAgentPackage(zip, { scanHook });
            if (!verdict.ok) return sendJsonHandled(res, 422, { error: verdict.code, issues: verdict.issues });
            const plan = planImport(verdict.pkg, existingOf(ownerId, botId, existingMcp), { conflictStrategy: strategy });
            const summary = {
              manifest: {
                id: verdict.pkg.manifest.id,
                name: verdict.pkg.manifest.name,
                version: verdict.pkg.manifest.version,
                description: verdict.pkg.manifest.description ?? "",
                excludes: verdict.pkg.manifest.excludes,
              },
              signature: verdict.pkg.signature,
              scan: verdict.pkg.scan,
              warnings: verdict.pkg.warnings,
              skills: verdict.pkg.skills.map((s) => ({ name: s.decl.name, files: s.files.map((f) => f.name) })),
              mcpServers: verdict.pkg.mcpServers,
              hasInstructions: verdict.pkg.instructions !== null,
              plan,
            };
            if (pathname.endsWith("/validate")) return sendJsonHandled(res, 200, summary);
            const planHash = url.searchParams.get("planHash") || "";
            if (!planHash || planHash !== plan.planHash) return sendJsonHandled(res, 409, { error: "approval_mismatch", plan });
            const pendingMcp: unknown[] = [];
            const splitRefs = (content: string, files: { name: string; content: string }[]) => {
              let declared: string[] = [];
              try {
                const fm = parseSkillDoc(content).fm.references;
                declared = (Array.isArray(fm) ? fm : fm ? [fm] : []).map(String);
              } catch { declared = []; }
              const declaredSet = new Set(declared.map((d) => d.toLowerCase()));
              return {
                references: files.filter((f) => declaredSet.has(f.name.toLowerCase())),
                files: files.filter((f) => !declaredSet.has(f.name.toLowerCase())),
              };
            };
            const applied = await applyImportPlan(plan, verdict.pkg, {
              importSkill: (input) => {
                const split = splitRefs(input.content, input.files);
                const record = store.importSkill({
                  ownerId,
                  content: input.content,
                  files: split.files,
                  references: split.references,
                  sourceType: "agent-package",
                  sourceDetail: `agent-package:${input.packageId}@${verdict.pkg.manifest.version}`,
                  status: "draft",
                  ...(input.sourcePin ? { sourcePin: input.sourcePin } : {}),
                });
                return { id: record.id };
              },
              updateSkill: (input) => {
                const existing = store.list({ ownerId }).find((r) => r.name === input.name)
                  ?? store.list({ ownerId }).find((r) => r.sourceDetail.startsWith(`agent-package:${input.packageId}@`));
                if (!existing) throw new Error(`skill to update not found: ${input.name}`);
                const split = splitRefs(input.content, input.files);
                const updated = store.updateContent(existing.id, input.content, Date.now(), {
                  references: split.references,
                });
                return { id: updated.id };
              },
              createMcpServer: (input) => {
                pendingMcp.push(input);
                return { id: input.id };
              },
              updateMcpServer: (input) => {
                pendingMcp.push({ ...input, update: true });
                return { id: input.id };
              },
              setInstructions: (text) => {
                if (!botId || !options.bots?.registry.get(botId)) throw new Error("target bot not found for instructions");
                options.bots.registry.update(botId, { persona: text });
              },
              recordPackage: (input) => {
                if (!kv) return;
                const rows = packagesOf(ownerId).filter((r) => r.id !== input.id);
                rows.push(input);
                kv.set(`agent-packages:${ownerId}`, JSON.stringify(rows.slice(-100)));
              },
            }, { planHash, approvedBy: ownerId });
            return sendJsonHandled(res, 200, { ...summary, applied, pendingMcp });
          }
        } catch (error) {
          if (error instanceof AgentPackageError) return sendJsonHandled(res, 422, { error: error.code, issues: error.issues });
          if (error instanceof SkillSaveScanError) {
            sendSkillWriteError(res, error, "agent-package-import-failed");
            return true;
          }
          sendCaughtError(res, 400, "agent-package-failed", error);
          return true;
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G5 技能 ————————————————— */
      if (pathname === "/api/skills" || pathname.startsWith("/api/skills/")) {
        const skills = options.skills;
        if (!skills) return sendNotFound(res, pathname);
        const store = skills.store;
        if (method === "GET" && pathname === "/api/skills") {
          const botId = url.searchParams.get("botId") ?? undefined;
          const filter = {
            ...(url.searchParams.get("ownerId") ? { ownerId: url.searchParams.get("ownerId")! } : {}),
            ...(url.searchParams.get("tag") ? { tag: url.searchParams.get("tag")! } : {}),
            ...(url.searchParams.get("category") ? { category: url.searchParams.get("category")! } : {}),
            ...(url.searchParams.get("q") ? { q: url.searchParams.get("q")! } : {}),
          };
          const paged = url.searchParams.has("page") || url.searchParams.has("pageSize");
          const pageResult = paged
            ? store.listPage(filter, Number(url.searchParams.get("page") ?? "1"), Number(url.searchParams.get("pageSize") ?? "20"))
            : null;
          const all = pageResult ? pageResult.items : store.list(filter);
          return sendJsonHandled(res, 200, {
            ...(pageResult ? { total: pageResult.total, page: pageResult.page, pageSize: pageResult.pageSize } : {}),
            skills: all.map((skill) => ({
              ...skillGateView(store, skill),
              ...(botId ? { autoApply: store.autoApplyFor(botId, skill.id) } : {}),
            })),
            counts: {
              total: all.length,
              active: all.filter((skill) => skill.status === "active").length,
              draft: all.filter((skill) => skill.status === "draft").length,
            },
            ...(botId ? { assignments: store.assignmentsForBot(botId) } : {}),
          });
        }
        if (method === "POST" && pathname === "/api/skills/import") {
          const body = await readJsonBody(req);
          if (typeof body.content !== "string" || !body.content.trim()) return sendJsonHandled(res, 400, { error: "content-required" });
          try {
            const record = store.importSkill({
              ownerId: typeof body.ownerId === "string" && body.ownerId ? body.ownerId : (actor.userId ?? "web"),
              content: body.content,
              ...(Array.isArray(body.files) ? { files: body.files as never[] } : {}),
              ...(Array.isArray(body.references) ? { references: body.references as never[] } : {}),
              ...(body.autoApply !== undefined ? { autoApply: body.autoApply } : {}),
              ...(body.scanConfirm && typeof body.scanConfirm === "object"
                ? { scanConfirmation: body.scanConfirm as { confirmed: boolean; contentHash: string } }
                : {}),
              ...(typeof body.sourceType === "string" ? { sourceType: body.sourceType } : {}),
              ...(typeof body.sourceDetail === "string" ? { sourceDetail: body.sourceDetail } : {}),
              ...(body.status === "draft" || body.status === "active" ? { status: body.status } : {}),
            });
            sendJson(res, 201, { skill: skillGateView(store, record) });
          } catch (error) {
            sendSkillWriteError(res, error, "skill-import-failed");
          }
          return true;
        }
        /* —— 记忆蒸馏（T-84 第二波批二十二，W2-22）：把选定记忆
         * 生成技能草稿。置于 skillMatch 之前（字面段 distill 不与
         * 技能 id 相撞的纪律同 teach）。纪律：须显式 confirm；选
         * 源走 MemoryService.distillSource（只当前/未废止/未
         * contested，R-DISTILL-1）；生成后先 dry-run 预检（R-
         * DISTILL-8），不过不建草稿；建草稿≠过闸——status/风险
         * 确认/试跑/评测四闸由主人经既有端点逐个走（R-DISTILL-7）。 —— */
        if (method === "POST" && pathname === "/api/skills/distill") {
          const distillFace = options.memoryDistill;
          if (!distillFace) return sendNotFound(res, pathname);
          const body = await readJsonBody(req);
          if (body.confirm !== true) return sendJsonHandled(res, 400, { error: "confirmation-required" });
          const name = typeof body.name === "string" ? body.name.trim() : "";
          if (!name) return sendJsonHandled(res, 400, { error: "name-required" });
          const botId = typeof body.botId === "string" && body.botId ? body.botId : (actor.botId ?? "web");
          const selection = distillFace.memory.distillSource(botId, {
            ...(Array.isArray(body.factIds) ? { factIds: body.factIds.filter((x): x is string => typeof x === "string") } : {}),
            ...(Array.isArray(body.noteIds) ? { noteIds: body.noteIds.filter((x): x is string => typeof x === "string") } : {}),
            ...(typeof body.scope === "string" && body.scope ? { scope: body.scope } : {}),
            ...(typeof body.subject === "string" && body.subject ? { subject: body.subject } : {}),
          });
          if (!selection.facts.length && !selection.notes.length) return sendJsonHandled(res, 400, { error: "distill-source-empty" });
          const topic = typeof body.topic === "string" && body.topic.trim() ? body.topic.trim() : name;
          const built = buildDistilledSkillDoc({ name, topic, facts: selection.facts, notes: selection.notes });
          const preflight = await runSkillTestRun({ skillName: name, content: built.content });
          if (!preflight.passed) return sendJsonHandled(res, 400, {
              error: "distill-preflight-failed",
              message: "generated skill draft does not pass the dry-run shape check; nothing was created",
              testRun: preflight,
            });
          try {
            const record = store.importSkill({
              ownerId: actor.userId ?? "web",
              content: built.content,
              files: [{ name: EVAL_QUERIES_REL_PATH, content: JSON.stringify(built.queries, null, 2) }],
              sourceType: "memory-distill",
              sourceDetail: `memory-distill:${botId}`,
              // 蒸馏产物恒以草稿入册：status 本身就是四闸之一，
              // 由主人审阅后经 status 端点转 active（R-DISTILL-5）。
              status: "draft",
            });
            distillFace.memory.noteDistilled(botId, {
              skillName: record.name,
              factsUsed: selection.facts.length,
              notesUsed: selection.notes.length,
              excludedContested: selection.excludedContested,
              stepsHarvested: built.stepsHarvested,
              stepsDemoted: built.stepsDemoted,
            });
            sendJson(res, 201, {
              skill: skillGateView(store, record),
              distill: {
                factsUsed: selection.facts.length,
                notesUsed: selection.notes.length,
                excludedContested: selection.excludedContested,
                excludedInactive: selection.excludedInactive,
                stepsHarvested: built.stepsHarvested,
                stepsDemoted: built.stepsDemoted,
                queriesGenerated: built.queries.length,
              },
            });
          } catch (error) {
            sendJson(res, 400, { error: "skill-import-failed", message: error instanceof Error ? error.message : String(error) });
          }
          return true;
        }
        /* —— Teach 录制底座（T-84 立项批）：开始/喂事件/停止/状态，
         * 置于 skillMatch 之前——技能 id 恒 skill-<uuid> 形状，字面
         * 段 teach 不与任何技能 id 相撞。身份恒取贯通 actor（请求
         * 体自报 userId 不生效，与 G5 import 的 ownerId 纪律同
         * 例）；隔离在 recorder 读口（listForUser）与本组归属校验
         * 两层钉死：非本人录制与不存在同码 404，不泄露存在性。 —— */
        if (pathname === "/api/skills/teach" || pathname.startsWith("/api/skills/teach/")) {
          const recorder = skills.teach;
          if (!recorder) return sendNotFound(res, pathname);
          const userId = actor.userId ?? "web";
          if (method === "POST" && pathname === "/api/skills/teach/recordings") {
            const body = await readJsonBody(req);
            const record = recorder.start({
              userId,
              botId:
                typeof body.botId === "string" && body.botId ? body.botId : (actor.botId ?? "web"),
              stageId: typeof body.stageId === "string" ? body.stageId : "web",
            });
            return sendJsonHandled(res, 201, { recording: teachSummaryView(record) });
          }
          if (method === "GET" && pathname === "/api/skills/teach/recordings") {
            const statusRaw = url.searchParams.get("status");
            const mine = recorder.listForUser(userId, {
              ...(url.searchParams.get("botId") ? { botId: url.searchParams.get("botId")! } : {}),
              ...(url.searchParams.get("stageId")
                ? { stageId: url.searchParams.get("stageId")! }
                : {}),
              ...(statusRaw === "recording" || statusRaw === "stopped"
                ? { status: statusRaw }
                : {}),
            });
            return sendJsonHandled(res, 200, {
              recordings: mine.map(teachSummaryView),
              counts: {
                total: mine.length,
                recording: mine.filter((r) => r.status === "recording").length,
                stopped: mine.filter((r) => r.status === "stopped").length,
              },
            });
          }
          const teachMatch = pathname.match(
            /^\/api\/skills\/teach\/recordings\/([^/]+)(?:\/(events|stop|draft))?$/,
          );
          if (teachMatch) {
            const id = decodeURIComponent(teachMatch[1]!);
            const action = teachMatch[2];
            const record = recorder.get(id);
            if (!record || record.userId !== userId) return sendJsonHandled(res, 404, { error: "recording-not-found" });
            if (method === "GET" && !action) return sendJsonHandled(res, 200, { recording: teachDetailView(record) });
            if (method === "POST" && action === "events") {
              if (record.status !== "recording") return sendJsonHandled(res, 409, { error: "recording-not-active" });
              const body = await readJsonBody(req);
              // accepted 与 recorder 入册判定同源同函数：同一输入过
              // scrubTeachEvent 的结论即入册结论（recorder 内部再
              // 洗一遍是其自身纪律，本面不复制判定）。
              const accepted = scrubTeachEvent(body.event) !== null;
              const updated = recorder.recordEvent(id, body.event) ?? record;
              return sendJsonHandled(res, 200, { recording: teachSummaryView(updated), accepted });
            }
            if (method === "POST" && action === "stop") {
              // 幂等：已 stopped 回现状态，不再调 stop 刷新 stoppedAt。
              const updated = record.status === "stopped" ? record : (recorder.stop(id) ?? record);
              return sendJsonHandled(res, 200, { recording: teachSummaryView(updated) });
            }
            if (method === "POST" && action === "draft") {
              // 录制→草稿（T-84 施工批五）：草稿是快照决策点——录
              // 制中不对移动目标生成（先停）、空录制不生成（零步
              // 骤草稿永远过不了试跑，生成即噪声）。正文只来自已
              // 清洗事件（录制时 scrub＋恢复复洗），入册走 import
              // 同一路：status=draft（未审阅不得启用由名册闸守）、
              // sourceType/sourceDetail 记明出处可溯。
              if (record.status !== "stopped") return sendJsonHandled(res, 409, { error: "recording-still-active" });
              if (!record.events.length) return sendJsonHandled(res, 400, { error: "recording-empty" });
              const body = await readJsonBody(req);
              try {
                const content = recorder.recordingToSkillDraft(
                  record,
                  teachDraftName(record, body.name),
                );
                const skill = store.importSkill({
                  ownerId: userId,
                  content,
                  status: "draft",
                  sourceType: "teach",
                  sourceDetail: `teach-recording:${record.id}`,
                });
                sendJson(res, 201, { skill: skillGateView(store, skill) });
              } catch (error) {
                sendCaughtError(res, 400, "skill-import-failed", error);
              }
              return true;
            }
          }
          return sendNotFound(res, pathname);
        }
        /* —— loop319 技能草稿人审口：置于 skillMatch 之前（字面
         * 段 task-drafts 不与技能 id 相撞，同 teach 纪律）。批准
         * 只把草稿按 draft 入册（批准≠启用，四闸照旧），入库成
         * 功才移除待审件；入库失败待审件原样保留可重试/拒绝。
         * 审阅人恒取贯通 actor，请求体自报 reviewer 不生效。 —— */
        if (pathname === "/api/skills/task-drafts" || pathname.startsWith("/api/skills/task-drafts/")) {
          const pending = skills.taskDrafts;
          if (!pending) return sendNotFound(res, pathname);
          /* loop320 人审 UI 接线：站点网关在回环受信面（与 skills
           * 网关同一接缝：无票＝本地受信、网关自做登录与 CSRF
           * 校验）以 x-bw-task-draft-owner 头断言审阅账号（框架
           * actor 形 "bw:<站点uid>"，网关按当前登录用户钉入、绝
           * 不接受前端传入，同 x-bw-external-owner 纪律）。托管
           * 票请求在分级闸已整组 404，浏览器永远到不了这一跳；
           * 无头＝本地形态（actor.userId ?? "web"，loop319 语义
           * 逐字不变）。头形状非法回 400，不静默回落到 web 把
           * 别人的待审件串给本地面。 */
          const draftOwnerRaw = req.headers["x-bw-task-draft-owner"];
          const draftOwner = Array.isArray(draftOwnerRaw) ? draftOwnerRaw[0] : draftOwnerRaw;
          if (
            draftOwner !== undefined &&
            !/^bw:[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(draftOwner)
          ) {
            return sendJsonHandled(res, 400, { error: "invalid-owner-header" });
          }
          const userId = draftOwner ?? actor.userId ?? "web";
          if (method === "GET" && pathname === "/api/skills/task-drafts") {
            const now342 = Date.now();
            const mine = pending.listForOwner(userId, now342);
            return sendJsonHandled(res, 200, {
              taskDrafts: mine.map((r) => taskDraftSummaryView319(r, now342)),
              /* loop344 待审摘要（服务端单源纯函数，与列表同一
                 now；只数件数/状态不带正文，网关校验后透传，
                 抽屉呈现人话+复制清单）。 */
              digest344: taskDraftReviewDigest344(mine, now342),
              /* loop347 批量续期门（服务端单源纯函数，与列表
                 同一 now；只给入选 id 与分类计数不带正文，
                 网关整组校验后透传，抽屉一次确认逐件续）。 */
              bulkExtend347: taskDraftBulkExtendGate347(mine, now342),
              counts: {
                total: mine.length,
                pendingReview: mine.filter((r) => r.draft.status === "pending-review").length,
                blocked: mine.filter((r) => r.draft.status === "blocked").length,
              },
            });
          }
          const draftMatch = pathname.match(/^\/api\/skills\/task-drafts\/([^/]+)(?:\/(review))?$/);
          if (draftMatch) {
            const id = decodeURIComponent(draftMatch[1]!);
            const record = pending.getForOwner(id, userId, Date.now());
            if (!record) return sendJsonHandled(res, 404, { error: "task-draft-not-found" });
            if (method === "GET" && !draftMatch[2]) {
              return sendJsonHandled(res, 200, { taskDraft: taskDraftDetailView319(record) });
            }
            if (method === "POST" && draftMatch[2] === "review") {
              const body = await readJsonBody(req);
              const decision = body.decision;
              if (decision !== "approve" && decision !== "reject" && decision !== "delete" && decision !== "extend") {
                return sendJsonHandled(res, 400, { error: "decision-required" });
              }
              /* loop346 主人手动续期：只改到期日（再留 30 天、
                 总寿命封顶 90 天，门在 taskDraftExtendGate346），
                 不经人审批准门、不入库不启用；门拒收 409 明示
                 原因，草稿原样保留。 */
              if (decision === "extend") {
                const ext346 = pending.extendForOwner(id, userId, Date.now());
                if (!ext346.ok) {
                  return sendJsonHandled(res, 409, {
                    error: `draft-extend-${ext346.reason}`,
                    status: record.draft.status,
                  });
                }
                return sendJsonHandled(res, 200, {
                  extended: true,
                  expiresAt: ext346.expiresAt,
                  taskDraft: taskDraftSummaryView319(ext346.record),
                });
              }
              const verdict = reviewTaskDraft309(record.draft, {
                decision,
                reviewer: userId,
                ...(typeof body.contentHash === "string" ? { contentHash: body.contentHash } : {}),
                ...(body.confirmSensitive === true ? { confirmSensitive: true } : {}),
                now: Date.now(),
              });
              if (!verdict.allowed) {
                return sendJsonHandled(res, 409, { error: verdict.reason, status: verdict.status });
              }
              if (verdict.status === "discarded") {
                pending.removeForOwner(id, userId);
                return sendJsonHandled(res, 200, { discarded: true, status: "discarded" });
              }
              try {
                const scan = scanSkillSave({ content: verdict.content!, source: "task-draft309" });
                const skill = store.importSkill({
                  ownerId: userId,
                  content: verdict.content!,
                  status: "draft",
                  sourceType: "task-draft309",
                  sourceDetail: record.sourceDetail,
                  scanConfirmation: { confirmed: true, contentHash: scan.contentHash },
                });
                pending.removeForOwner(id, userId);
                sendJson(res, 201, {
                  skill: skillGateView(store, skill),
                  taskDraft: { id, status: "approved-for-store", storedAs: "draft", enabled: false },
                });
              } catch (error) {
                sendSkillWriteError(res, error, "skill-import-failed");
              }
              return true;
            }
          }
          return sendNotFound(res, pathname);
        }
        const skillMatch = pathname.match(/^\/api\/skills\/([^/]+)(?:\/(assign|risk-confirm|status|return-to-draft|test-run|trigger-eval|content|to-automation|rollback|auto-apply|references))?$/);
        if (skillMatch) {
          const id = decodeURIComponent(skillMatch[1]!);
          const action = skillMatch[2];
          const record = store.get(id);
          if (!record) return sendJsonHandled(res, 404, { error: "errSkillNotFound" });
          if (method === "GET" && !action) return sendJsonHandled(res, 200, { skill: { ...skillGateView(store, record), content: store.contentOf(id) ?? "" } });
          if (method === "DELETE" && !action) {
            // 弃用（T-84 施工批五）：remove 连带清指派与三本绑定
            // 账（库既有语义），不留孤儿绑定；与自动化组 DELETE
            // 同纹路。
            store.remove(id);
            return sendJsonHandled(res, 200, { removed: true });
          }
          if (method === "POST" && action === "content") {
            // 审阅编辑（T-84 施工批五）：走 updateContent 新版本
            // 语义——重解析/重扫描/重算准入，旧风险确认/试跑/评
            // 测结论按（版本＋指纹）自动失效（审阅闸的组成部
            // 分）。正文非法响亮 400，不吞不猜。
            const body = await readJsonBody(req);
            if (typeof body.content !== "string" || !body.content.trim()) return sendJsonHandled(res, 400, { error: "content-required" });
            try {
              const updated = store.updateContent(id, body.content, Date.now(), {
                ...(Array.isArray(body.references) ? { references: body.references as never[] } : {}),
                ...(body.scanConfirm && typeof body.scanConfirm === "object"
                  ? { scanConfirmation: body.scanConfirm as { confirmed: boolean; contentHash: string } }
                  : {}),
              });
              sendJson(res, 200, { skill: skillGateView(store, updated) });
            } catch (error) {
              sendSkillWriteError(res, error, "skill-content-invalid");
            }
            return true;
          }
          if (method === "POST" && action === "auto-apply") {
            const body = await readJsonBody(req);
            try {
              const botId = typeof body.botId === "string" && body.botId ? body.botId : undefined;
              const updated = store.setAutoApply(id, body.config ?? body, botId);
              sendJson(res, 200, {
                skill: { ...skillGateView(store, updated), autoApply: botId ? store.autoApplyFor(botId, id) : updated.autoApply },
              });
            } catch (error) {
              sendJson(res, 400, { error: "auto-apply-invalid", message: error instanceof Error ? error.message : String(error) });
            }
            return true;
          }
          if (method === "POST" && action === "references") {
            const body = await readJsonBody(req);
            const content = store.contentOf(id);
            if (content === undefined || !Array.isArray(body.references)) return sendJsonHandled(res, 400, { error: "references-required" });
            try {
              const updated = store.updateContent(id, content, Date.now(), {
                references: body.references as never[],
                ...(body.scanConfirm && typeof body.scanConfirm === "object"
                  ? { scanConfirmation: body.scanConfirm as { confirmed: boolean; contentHash: string } }
                  : {}),
              });
              sendJson(res, 200, { skill: skillGateView(store, updated) });
            } catch (error) {
              sendSkillWriteError(res, error, "skill-references-invalid");
            }
            return true;
          }
          if (method === "POST" && action === "assign") {
            const body = await readJsonBody(req);
            // M-03 托管指派收口（2026-11-21）：分级闸放行本端点后
            // 在此复核——技能须本人所有或 bundled 出厂规程，其余
            // 按不存在处理（不泄露他人技能存在性）；目标 bot 恒
            // 票据 botId，请求体自报 botId 对托管不采信。本地路
            // 径口径逐字不变。
            const hostedAssign = isHostedUserId(actor.userId) ? actor : undefined;
            if (
              hostedAssign &&
              record.ownerId !== hostedAssign.userId &&
              record.sourceType !== "bundled"
            ) {
              return sendJsonHandled(res, 404, { error: "errSkillNotFound" });
            }
            const botId = hostedAssign
              ? (hostedAssign.botId as string)
              : typeof body.botId === "string" && body.botId
                ? body.botId
                : (actor.botId ?? "web");
            const enabled = body.enabled === true;
            if (enabled) {
              // 准入闸是单一关口：草稿/未确认风险的技能不许绕过面直接启用。
              const gate = store.enableGate(record, actor.userId ?? "web");
              if (gate) return sendJsonHandled(res, 409, { error: gate });
            }
            const assignments = store.assign(id, botId, enabled);
            return sendJsonHandled(res, 200, { botId, assignments });
          }
          if (method === "POST" && action === "risk-confirm") {
            store.recordRiskConfirm(id, actor.userId ?? "web");
            return sendJsonHandled(res, 200, { confirmed: true, needsConfirm: store.get(id)?.needsConfirm ?? false });
          }
          if (method === "POST" && action === "rollback") {
            // Phase 3 registry rollback: back to the previous pinned
            // version. Owner console only (hosted grading admits
            // assign alone); a foreign skill answers as missing.
            // Content hash changes with the version, so prior risk
            // confirms/test runs bound to the newer bytes stop
            // matching — the gates re-apply on next enable.
            const owner = actor.userId ?? "web";
            if (record.ownerId !== owner && record.ownerId !== "botwork" && record.ownerId !== "web") return sendJsonHandled(res, 404, { error: "errSkillNotFound" });
            try {
              const rolled = store.rollback(id);
              sendJson(res, 200, { skill: skillGateView(store, rolled), rolledBackTo: rolled.currentVersion });
            } catch (error) {
              sendCaughtError(res, 409, "skill-no-earlier-version", error);
            }
            return true;
          }
          if (method === "POST" && action === "status") {
            const body = await readJsonBody(req);
            const status = body.status === "active" ? "active" : body.status === "draft" ? "draft" : undefined;
            if (!status) return sendJsonHandled(res, 400, { error: "invalid-status" });
            return sendJsonHandled(res, 200, { skill: skillGateView(store, store.setStatus(id, status)) });
          }
          /* loop326 退回草稿面：与 status 面分开——status 只改
             状态、指派行 enabled 原样保留（再激活复活）；本面
             走 returnToDraft326 连带停用全部指派，专供已批准
             active 残态退回草稿后编辑/删除/重跑检查。须显式
             confirm 真值（网关确认弹窗后才转发），缺确认响亮
             400 不执行。归属闸在网关（同 status 面口径）。 */
          if (method === "POST" && action === "return-to-draft") {
            const body = await readJsonBody(req);
            if (body.confirm !== true)
              return sendJsonHandled(res, 400, { error: "confirmation-required" });
            const returned326 = store.returnToDraft326(id);
            return sendJsonHandled(res, 200, {
              skill: skillGateView(store, returned326.record),
              disabledAssignments: returned326.disabledAssignments,
            });
          }
          if (method === "POST" && action === "to-automation") {
            // 转例程（T-84 第二波批一，P-肢14 余项收尾）：转换库
            // （skills/to-automation）早已落盘，本端点只做面——依
            // 赖未接线响亮 404（与自动化组未注入同口径）；触发先
            // 过 G9 同一预校验助手；watch 须显式确认（与 G9 创建
            // 面同纪律）。转换是搬运不是背书：走库缺省（停用＋
            // 预运行审批开），请求体自报 enabled/requiresApproval
            // 一律不读；例程 userId 与限额按技能 ownerId（库语
            // 义），botId 只定例程的 bot 字段（assign 同表达式）。
            const auto = options.automations;
            if (!auto) return sendNotFound(res, pathname);
            if (!store.contentOf(id)) return sendJsonHandled(res, 400, { error: "skill-content-missing" });
            const body = await readJsonBody(req);
            const triggerError = automationTriggerError(
              body.trigger,
              auto.store.limitValues.minWatchIntervalMinutes,
            );
            if (triggerError) return sendJsonHandled(res, 400, { error: triggerError });
            const trigger = body.trigger as AutomationTrigger;
            if (trigger.type === "watch" && body.confirmWatch !== true) return sendJsonHandled(res, 409, { error: "watch-confirmation-required" });
            const botId = typeof body.botId === "string" && body.botId ? body.botId : (actor.botId ?? "web");
            const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : undefined;
            try {
              const automation = convertSkillToAutomation(store, auto.store, id, {
                id: `auto-${randomBytes(6).toString("hex")}`,
                botId,
                trigger,
                ...(name ? { name } : {}),
              });
              sendJson(res, 200, { automation });
            } catch (error) {
              const mapped = automationStoreErrorStatus(error as Error);
              sendJson(res, mapped.status, { error: mapped.code, message: (error as Error).message });
            }
            return true;
          }
          if (method === "POST" && action === "test-run") {
            // 试跑（批二十三接线）：注入了执行面走沙箱真重演，未注入走
            // dry-run——mode 与逐条 simulated 标注在结果里自明，呈现面
            // 不许把 dry-run 说成真实执行。结论按内容指纹记账。
            // 蒸馏类钉死 dry-run（W2-22 R-DISTILL-5③）：知识型技能
            // 无实时页面可重演，生成器已剔除含 URL 的步骤行——此
            // 处对蒸馏类不传执行面，类级钉、无逐技能豁免口；dry-
            // run 的形状＋秘密形状校验仍真实执行。生活包类同钉
            // （W2-23 R-LIFE-4，理由见下方 lifePack 处）。
            const content = store.contentOf(id);
            if (content === undefined) return sendJsonHandled(res, 404, { error: "errSkillNotFound" });
            const distilled = store.isDistilledSkill(record);
            // 生活包类同钉 dry-run（W2-23 R-LIFE-4）：步骤是第三方
            // API 的 URL 规程，真实执行面是运行时 web_fetch 而非沙
            // 箱浏览器；且浏览器重演会真实消耗按 IP 共享的公共限
            // 额（OpenSky 匿名 400 credits/日、Nominatim 1 次/秒）。
            const lifePack = store.isLifePackSkill(record);
            // 官方包类同钉 dry-run（W2-24 R-OFF-4）：内容源自第三
            // 方规程且多件驱动 shell/脚本类动作，沙箱真重演＝在启
            // 用决策前先执行未确认的第三方步骤，与闸序倒置。
            const officialPack = store.isOfficialPackSkill(record);
            // 任务后草稿类同钉 dry-run（loop324）：步骤是自然语
            // 言规程（含工具名），无可重演的动作形状，沙箱执行
            // 等于启用前先跑未确认规程；走该类自己的结构/安全
            // dry-run（四段齐全＋步骤无秘密形状），结论同按内
            // 容指纹记账，启用闸据此放行/拦下。
            const taskDraft324 = store.isTaskDraftSkill(record);
            const result = taskDraft324
              ? runTaskDraftTestRun324({ skillName: record.name, content })
              : await runSkillTestRun({
                  skillName: record.name,
                  content,
                  ...(!distilled && !lifePack && !officialPack && skills.stepExecutor ? { executor: skills.stepExecutor } : {}),
                });
            try {
              store.recordTestRun(id, record.contentHash, result);
            } catch (error) {
              return sendJsonHandled(res, 409, { error: "skill-test-run-stale", message: error instanceof Error ? error.message : String(error) });
            }
            return sendJsonHandled(res, 200, { testRun: result, skill: skillGateView(store, store.get(id) ?? record) });
          }
          if (method === "POST" && action === "trigger-eval") {
            // 触发评测（批二十三接线）：没有判定面就没有评测——409 响亮
            // 拒绝，不许拿占位判定产出「通过」。查询集优先取随附文件
            // evals/eval_queries.json；teach 草稿无随附文件时从正文派生
            // 起步集（与录制面同形状，结论里 queriesSource 自明来源）。
            if (!skills.judge) return sendJsonHandled(res, 409, { error: "trigger-judge-not-wired" });
            const body = await readJsonBody(req);
            let queries: EvalQuery[] | undefined;
            let queriesSource = "";
            const evalFile =
              record.files.find((file) => file.name === EVAL_QUERIES_REL_PATH) ??
              record.files.find((file) => file.name.endsWith("eval_queries.json"));
            if (evalFile) {
              try {
                queries = parseEvalQueries(evalFile.content);
                queriesSource = "attached-file";
              } catch (error) {
                return sendJsonHandled(res, 400, { error: "eval-queries-invalid", message: error instanceof Error ? error.message : String(error) });
              }
            } else if (store.isTeachDraft(record)) {
              queries = starterEvalQueriesFromContent(store.contentOf(id) ?? "");
              queriesSource = "teach-starter";
            } else if (store.isTaskDraftSkill(record)) {
              // loop324：任务后草稿无随附评测文件时由「适用时
              // 机」声明派生起步集（queriesSource 自明来源）；
              // 声明缺失派生不出即下方响亮拒绝，不冒充评测过。
              queries = taskDraftStarterEvalQueries324(store.contentOf(id) ?? "");
              queriesSource = "task-draft-starter";
            }
            if (!queries || !queries.length) return sendJsonHandled(res, 400, {
                error: "eval-queries-missing",
                message: `attach ${EVAL_QUERIES_REL_PATH} to the skill (or evaluate a teach draft) before running a trigger evaluation`,
              });
            const runs =
              typeof body.runs === "number" && Number.isFinite(body.runs)
                ? Math.min(10, Math.max(1, Math.floor(body.runs)))
                : undefined;
            const threshold =
              typeof body.threshold === "number" && Number.isFinite(body.threshold) && body.threshold > 0 && body.threshold < 1
                ? body.threshold
                : undefined;
            const result = await runTriggerEval({
              skillName: record.name,
              description: record.description,
              queries,
              judge: skills.judge,
              ...(runs !== undefined ? { runs } : {}),
              ...(threshold !== undefined ? { threshold } : {}),
            });
            try {
              store.recordTriggerEval(id, record.contentHash, result);
            } catch (error) {
              return sendJsonHandled(res, 409, { error: "skill-trigger-eval-stale", message: error instanceof Error ? error.message : String(error) });
            }
            return sendJsonHandled(res, 200, { triggerEval: result, queriesSource, skill: skillGateView(store, store.get(id) ?? record) });
          }
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G10 领域包 ————————————————— */
      if (pathname === "/api/packages" || pathname.startsWith("/api/packages/")) {
        const packages = options.packages;
        if (!packages) return sendNotFound(res, pathname);
        const store = packages.store;
        if (method === "GET" && pathname === "/api/packages") {
          const botId = url.searchParams.get("botId") ?? undefined;
          const all = store.list();
          return sendJsonHandled(res, 200, {
            packages: all.map((record) => {
              const view: { botId?: string; injector?: PackageInjector } = {};
              if (botId) {
                view.botId = botId;
                if (packages.injector) view.injector = packages.injector;
              }
              return packageView(store, record, view);
            }),
            counts: {
              total: all.length,
              installed: all.filter((r) => r.status === "installed").length,
              uninstalled: all.filter((r) => r.status === "uninstalled").length,
              pendingUpdates: all.filter((r) => r.pendingUpdate !== undefined).length,
            },
          });
        }
        if (method === "GET" && pathname === "/api/packages/effective-profile") {
          // 面 4 读取兜底视图：包默认只在读取时合成、永不落盘——
          // 本端点给合成结果与来源账（applied/ignored）；Bot 自有
          // 档案端点（/api/bots/:id/profile）保持只回自有档案，
          // 防编辑器把合成值回写成用户设置（不落盘纪律的下游面）。
          const botId = url.searchParams.get("botId");
          if (!botId) return sendJsonHandled(res, 400, { error: "botId-required" });
          const profiles = packages.profiles ?? options.bots?.profiles;
          if (!profiles) return sendJsonHandled(res, 404, { error: "profiles-not-wired", path: pathname });
          return sendJsonHandled(res, 200, resolveBotProfileWithPackageDefaults(store, profiles, botId));
        }
        if (method === "POST" && pathname === "/api/packages/import") {
          const body = await readJsonBody(req);
          // 束形状先行分类（管线 prepare 仍是判定兜底）：清单须为对
          // 象、README 须为字符串、成员表须为对象，缺一即 400。
          if (
            !body.manifest ||
            typeof body.manifest !== "object" ||
            Array.isArray(body.manifest) ||
            typeof body.readme !== "string" ||
            !body.members ||
            typeof body.members !== "object" ||
            Array.isArray(body.members)
          ) {
            return sendJsonHandled(res, 400, {
              error: "bundle-invalid",
              message: "a package bundle needs a manifest object, a readme string and a members object",
            });
          }
          const bundle: PackageBundle = {
            manifest: body.manifest,
            readme: body.readme,
            members: body.members as PackageBundle["members"],
            ...(body.files && typeof body.files === "object" && !Array.isArray(body.files)
              ? { files: body.files as Record<string, string> }
              : {}),
            ...(body.sourcePin && typeof body.sourcePin === "object" && !Array.isArray(body.sourcePin)
              ? { sourcePin: body.sourcePin as { commit: string; source?: string } }
              : {}),
            ...(typeof body.sourceDetail === "string" ? { sourceDetail: body.sourceDetail } : {}),
          };
          // 所有权钉服务端贯通 actor：请求体自报 ownerId 不生效——
          // 与 G5 技能 import 的 ownerId 纪律同例（供应链动作的治理
          // 强度不低于技能钉源面：sourcePin 的 commit 校验在管线内）。
          const outcome = store.importPackage(bundle, { ownerId: actor.userId ?? "web" });
          if (!outcome.ok) return sendJsonHandled(res, 400, {
              error: outcome.code ?? "package-import-failed",
              message: outcome.message ?? "",
              issues: outcome.issues ?? [],
              warnings: outcome.warnings,
            });
          return sendJsonHandled(res, outcome.created ? 201 : 200, {
            package: packageView(store, outcome.record!, { detail: true }),
            created: outcome.created === true,
            ...(outcome.staged ? { staged: outcome.staged } : {}),
            warnings: outcome.warnings,
          });
        }
        const packageMatch = pathname.match(/^\/api\/packages\/([^/]+)$/);
        if (method === "GET" && packageMatch) {
          const id = decodeURIComponent(packageMatch[1]!);
          const record = store.get(id);
          if (!record) return sendJsonHandled(res, 404, { error: "errPackageNotFound" });
          const botId = url.searchParams.get("botId") ?? undefined;
          const view: { detail?: boolean; botId?: string; injector?: PackageInjector } = { detail: true };
          if (botId) {
            view.botId = botId;
            if (packages.injector) view.injector = packages.injector;
          }
          return sendJsonHandled(res, 200, { package: packageView(store, record, view) });
        }
        const packageActionMatch = pathname.match(
          /^\/api\/packages\/([^/]+)\/(enable|disable|uninstall|resolve-update)$/,
        );
        if (method === "POST" && packageActionMatch) {
          const id = decodeURIComponent(packageActionMatch[1]!);
          const action = packageActionMatch[2]!;
          const existing = store.get(id);
          if (!existing) return sendJsonHandled(res, 404, { error: "errPackageNotFound" });
          if (action === "enable" || action === "disable") {
            const body = await readJsonBody(req);
            // botId 缺省取 actor 的 bot（与 G5 assign 同型）；裁决身份
            // 只取服务端贯通 actor，请求体自报不生效。
            const botId =
              typeof body.botId === "string" && body.botId ? body.botId : (actor.botId ?? "web");
            const result = store.setEnabled(botId, id, action === "enable", actor.userId ?? "web");
            if (!result.ok) {
              // 启用闸响亮透出（包级 D-3 上限在前、成员复用技能原闸
              // 顺序——errSkillDraft 等原样），与技能 assign 面的
              // 409＋闸码同型；停用无闸，不会走到这里。
              return sendJsonHandled(res, 409, {
                error: result.code ?? "package-enable-refused",
                ...(result.member !== undefined ? { member: result.member } : {}),
              });
            }
            const view: { detail?: boolean; botId?: string; injector?: PackageInjector } = {
              detail: true,
              botId,
            };
            if (packages.injector) view.injector = packages.injector;
            return sendJsonHandled(res, 200, { package: packageView(store, store.get(id) ?? existing, view) });
          }
          if (action === "uninstall") {
            // D-5＝A：停用＋注销注入＋成员保留 draft，全在 store 管线内。
            const outcome = store.uninstall(id);
            if (!outcome.ok) return sendJsonHandled(res, outcome.code === "already-uninstalled" ? 409 : 400, {
                error: outcome.code ?? "package-uninstall-failed",
                message: outcome.message ?? "",
              });
            return sendJsonHandled(res, 200, {
              package: packageView(store, outcome.record!, { detail: true }),
              warnings: outcome.warnings,
            });
          }
          // resolve-update：挂起更新的接受/拒绝裁决（整包原子替换在
          // store 内，接受失败现行包与候选都原样保留）。
          const body = await readJsonBody(req);
          if (typeof body.accept !== "boolean") return sendJsonHandled(res, 400, { error: "invalid-accept" });
          const outcome = store.resolveUpdate(id, body.accept);
          if (!outcome.ok) return sendJsonHandled(res, 409, {
              error: outcome.code ?? "package-update-resolve-failed",
              message: outcome.message ?? "",
            });
          return sendJsonHandled(res, 200, {
            package: packageView(store, outcome.record!, { detail: true }),
            warnings: outcome.warnings,
          });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G11 目标账本（批四十二，G-03） ————————————————— */
      if (pathname === "/api/goals" || pathname.startsWith("/api/goals/")) {
        const goals = options.goals;
        if (!goals) return sendNotFound(res, pathname);
        const book = goals.book;
        if (method === "GET" && pathname === "/api/goals") {
          const statusParam = url.searchParams.get("status");
          const taskType = url.searchParams.get("taskType") ?? undefined;
          const filter: { status?: GoalStatus; taskType?: string } = {};
          if (
            statusParam === "open" ||
            statusParam === "active" ||
            statusParam === "completed" ||
            statusParam === "failed"
          ) {
            filter.status = statusParam;
          }
          if (taskType !== undefined) filter.taskType = taskType;
          const all = book.list();
          return sendJsonHandled(res, 200, {
            goals: book.list(filter),
            counts: {
              total: all.length,
              open: all.filter((g) => g.status === "open").length,
              active: all.filter((g) => g.status === "active").length,
              completed: all.filter((g) => g.status === "completed").length,
              failed: all.filter((g) => g.status === "failed").length,
            },
          });
        }
        if (method === "POST" && pathname === "/api/goals") {
          const body = await readJsonBody(req);
          try {
            const goal = book.declare({
              ...(typeof body.id === "string" ? { id: body.id } : {}),
              title: body.title as string,
              ...(typeof body.taskType === "string" ? { taskType: body.taskType } : {}),
              ...(typeof body.sessionId === "string" ? { sessionId: body.sessionId } : {}),
              ...(Array.isArray(body.steps)
                ? {
                    steps: body.steps.map((raw) => {
                      const step = (raw ?? {}) as Record<string, unknown>;
                      return {
                        ...(typeof step.id === "string" ? { id: step.id } : {}),
                        title: step.title as string,
                      };
                    }),
                  }
                : {}),
            });
            sendJson(res, 201, { goal });
          } catch (error) {
            sendCaughtError(res, 400, "goal-declare-failed", error);
          }
          return true;
        }
        const goalMatch = pathname.match(/^\/api\/goals\/([^/]+)$/);
        if (method === "GET" && goalMatch) {
          const goal = book.get(decodeURIComponent(goalMatch[1]!));
          if (!goal) return sendJsonHandled(res, 404, { error: "errGoalNotFound" });
          return sendJsonHandled(res, 200, { goal });
        }
        const goalActionMatch = pathname.match(/^\/api\/goals\/([^/]+)\/(step|checkpoint|close)$/);
        if (method === "POST" && goalActionMatch) {
          const id = decodeURIComponent(goalActionMatch[1]!);
          const action = goalActionMatch[2]!;
          if (!book.get(id)) return sendJsonHandled(res, 404, { error: "errGoalNotFound" });
          const body = await readJsonBody(req);
          try {
            if (action === "step") {
              const goal = book.setStep(id, body.stepId as string, body.status as "active", {
                ...(typeof body.note === "string" ? { note: body.note } : {}),
                ...(typeof body.checkpointId === "string"
                  ? { checkpointId: body.checkpointId }
                  : {}),
                ...(typeof body.sessionId === "string" ? { sessionId: body.sessionId } : {}),
              });
              return sendJsonHandled(res, 200, { goal });
            }
            if (action === "checkpoint") {
              const goal = book.linkCheckpoint(
                id,
                body.checkpointId as string,
                typeof body.stepId === "string" ? body.stepId : undefined,
              );
              return sendJsonHandled(res, 200, { goal });
            }
            const goal = book.close(
              id,
              body.outcome as "completed",
              typeof body.summary === "string" ? body.summary : undefined,
            );
            sendJson(res, 200, { goal });
          } catch (error) {
            sendCaughtError(res, 400, "goal-write-failed", error);
          }
          return true;
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G12 飞轮/迭代账本（批四十二，G-03） ————————————————— */
      if (pathname === "/api/flywheel" || pathname.startsWith("/api/flywheel/")) {
        const flywheelGroup = options.flywheel;
        if (!flywheelGroup) return sendNotFound(res, pathname);
        const { flywheel, ledger, evals } = flywheelGroup;
        if (method === "POST" && pathname === "/api/flywheel/check") {
          const body = await readJsonBody(req);
          // 束形状先行分类（checkOutput 内的校验仍是兜底）：产出
          // 三元与 suite 须在场；suite 内容只校验不改写（红线：
          // 评估标准由调用方给，系统永不自备）。
          if (
            typeof body.name !== "string" ||
            !body.name ||
            typeof body.version !== "string" ||
            !body.version ||
            typeof body.content !== "string" ||
            !body.suite ||
            typeof body.suite !== "object" ||
            Array.isArray(body.suite)
          ) {
            return sendJsonHandled(res, 400, {
              error: "check-invalid",
              message: "a flywheel check needs name, version, content and a caller-supplied suite object",
            });
          }
          try {
            const check = await flywheel.checkOutput({
              name: body.name,
              version: body.version,
              ...(typeof body.parentVersion === "string"
                ? { parentVersion: body.parentVersion }
                : {}),
              content: body.content,
              suite: body.suite as EvalSuite,
              ...(typeof body.passScore === "number" ? { passScore: body.passScore } : {}),
              ...(typeof body.sessionId === "string" ? { sessionId: body.sessionId } : {}),
              ...(body.provenance &&
              typeof body.provenance === "object" &&
              !Array.isArray(body.provenance)
                ? {
                    provenance: body.provenance as {
                      runId?: string;
                      trajectorySessionId?: string;
                    },
                  }
                : {}),
            });
            sendJson(res, 200, { check, artifact: ledger.get(check.artifactId) });
          } catch (error) {
            sendCaughtError(res, 400, "flywheel-check-failed", error);
          }
          return true;
        }
        if (method === "GET" && pathname === "/api/flywheel/ledger") return sendJsonHandled(res, 200, { entries: ledger.entries(), chain: ledger.verifyChain() });
        const artifactMatch = pathname.match(/^\/api\/flywheel\/artifacts\/([^/]+)$/);
        if (method === "GET" && artifactMatch) {
          const artifact = ledger.get(decodeURIComponent(artifactMatch[1]!));
          if (!artifact) return sendJsonHandled(res, 404, { error: "errArtifactNotFound" });
          return sendJsonHandled(res, 200, { artifact });
        }
        const suiteMatch = pathname.match(/^\/api\/flywheel\/suites\/([^/]+)$/);
        if (method === "GET" && suiteMatch) {
          try {
            const suite = evals.loadSuite(decodeURIComponent(suiteMatch[1]!));
            if (!suite) return sendJsonHandled(res, 404, { error: "errSuiteNotFound" });
            sendJson(res, 200, { suite });
          } catch (error) {
            sendCaughtError(res, 400, "suite-load-failed", error);
          }
          return true;
        }
        if (method === "GET" && pathname === "/api/flywheel/results") {
          const suiteId = url.searchParams.get("suiteId");
          if (!suiteId) return sendJsonHandled(res, 400, { error: "suiteId-required" });
          try {
            sendJson(res, 200, { results: evals.listResults(suiteId) });
          } catch (error) {
            sendCaughtError(res, 400, "results-load-failed", error);
          }
          return true;
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G13 项目/知识库空间（T-84 特色批六） —————————————————
       * 归属纪律：身份恒取服务端贯通 actor（botId/userId 均不采
       * 信请求体——项目归属键必须与 run 消费侧逐 run 核对的
       * actor 同源）；非本人项目与不存在同码 404，不泄露存在
       * 性。写动作全经 ProjectStore 单一关口，错误码经
       * projectErrorStatus 映射。file 资料只收 uploadId：服务
       * 端经 UploadStore 按 actor 绑定校验并快照元数据，查无/
       * 不符回 400 upload-not-found（与暂存面自身的拒绝形态同
       * 口径）。 */
      if (pathname === "/api/projects" || pathname.startsWith("/api/projects/")) {
        const projects = options.projects;
        if (!projects) return sendNotFound(res, pathname);
        const store = projects.store;
        const uploads = projects.uploads;
        const userId = actor.userId ?? "web";
        const botId = actor.botId ?? "web";
        const binding = { botId, userId };
        const ownProject = (id: string): ProjectRecord | undefined => {
          const record = store.get(id);
          return record && record.botId === botId && record.ownerId === userId ? record : undefined;
        };
        const failProject = (error: unknown): void => {
          if (error instanceof ProjectError) {
            sendJson(res, projectErrorStatus(error.code), { error: error.code });
          } else {
            sendCaughtError(res, 400, "project-op-failed", error);
          }
        };
        if (method === "GET" && pathname === "/api/projects") {
          const mine = store.listForOwner(botId, userId);
          return sendJsonHandled(res, 200, {
            projects: mine.map(projectSummaryView),
            counts: { total: mine.length },
          });
        }
        if (method === "POST" && pathname === "/api/projects") {
          const body = await readJsonBody(req);
          try {
            /* loopcont30: idempotencyKey (body or Idempotency-Key
               header) — a create retried after a dropped
               connection answers the same project (200 +
               deduped:true) instead of minting a duplicate. */
            const idemHeader = req.headers["idempotency-key"];
            const idemKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey
              : typeof body.clientId === "string" ? body.clientId
              : typeof idemHeader === "string" ? idemHeader : undefined;
            const { record, created } = store.createIdempotent({
              botId,
              ownerId: userId,
              name: typeof body.name === "string" ? body.name : "",
              ...(typeof body.instructions === "string" ? { instructions: body.instructions } : {}),
              ...(idemKey ? { idempotencyKey: idemKey } : {}),
            });
            sendJson(res, created ? 201 : 200, {
              project: projectDetailView(record, uploads, binding),
              ...(created ? {} : { deduped: true }),
            });
          } catch (error) {
            failProject(error);
          }
          return true;
        }
        const projectMatch = pathname.match(
          /^\/api\/projects\/([^/]+)(?:\/(materials|sessions)(?:\/([^/]+))?)?$/,
        );
        if (projectMatch) {
          const id = decodeURIComponent(projectMatch[1]!);
          const section = projectMatch[2];
          const subId = projectMatch[3] ? decodeURIComponent(projectMatch[3]) : undefined;
          const record = ownProject(id);
          if (!record) return sendJsonHandled(res, 404, { error: "project-not-found" });
          if (method === "GET" && !section) return sendJsonHandled(res, 200, { project: projectDetailView(record, uploads, binding) });
          if (method === "POST" && !section) {
            const body = await readJsonBody(req);
            try {
              const updated = store.update(id, {
                ...(typeof body.name === "string" ? { name: body.name } : {}),
                ...(typeof body.instructions === "string" ? { instructions: body.instructions } : {}),
              });
              sendJson(res, 200, { project: projectDetailView(updated, uploads, binding) });
            } catch (error) {
              failProject(error);
            }
            return true;
          }
          if (method === "DELETE" && !section) {
            const outcome = store.remove(id);
            return sendJsonHandled(res, 200, {
              deleted: true,
              sessionsDetached: outcome?.sessionsDetached ?? 0,
              materialsRemoved: outcome?.materialsRemoved ?? 0,
            });
          }
          if (method === "POST" && section === "materials" && !subId) {
            const body = await readJsonBody(req);
            try {
              if (body.kind === "file") {
                if (!uploads || typeof body.uploadId !== "string" || !body.uploadId) return sendJsonHandled(res, 400, { error: "upload-not-found" });
                const staged = uploads.lookup(body.uploadId, binding);
                if (!staged) return sendJsonHandled(res, 400, { error: "upload-not-found" });
                const material = store.addFileRef(id, {
                  uploadId: staged.uploadId,
                  name: staged.name,
                  mime: staged.mime,
                  size: staged.size,
                  disposition: staged.classification.disposition,
                  stagedAt: staged.at,
                });
                return sendJsonHandled(res, 201, {
                  material: projectMaterialView(material, uploads, binding),
                  project: projectDetailView(store.get(id) ?? record, uploads, binding),
                });
              }
              const material = store.addNote(id, {
                title: typeof body.title === "string" ? body.title : "",
                text: typeof body.text === "string" ? body.text : "",
              });
              sendJson(res, 201, {
                material: projectMaterialView(material, uploads, binding),
                project: projectDetailView(store.get(id) ?? record, uploads, binding),
              });
            } catch (error) {
              failProject(error);
            }
            return true;
          }
          if (method === "DELETE" && section === "materials" && subId) {
            try {
              const removed = store.removeMaterial(id, subId);
              if (!removed) return sendJsonHandled(res, 404, { error: "material-not-found" });
              sendJson(res, 200, {
                removed: true,
                project: projectDetailView(store.get(id) ?? record, uploads, binding),
              });
            } catch (error) {
              failProject(error);
            }
            return true;
          }
          if (method === "POST" && section === "sessions" && !subId) {
            const body = await readJsonBody(req);
            try {
              const outcome = store.assignSession(
                id,
                typeof body.sessionId === "string" ? body.sessionId : "",
              );
              sendJson(res, 200, {
                project: projectDetailView(store.get(id) ?? record, uploads, binding),
                ...(outcome.movedFrom ? { movedFrom: outcome.movedFrom } : {}),
              });
            } catch (error) {
              failProject(error);
            }
            return true;
          }
          if (method === "DELETE" && section === "sessions" && subId) {
            try {
              const removed = store.unassignSession(id, subId);
              if (!removed) return sendJsonHandled(res, 404, { error: "session-not-assigned" });
              sendJson(res, 200, {
                removed: true,
                project: projectDetailView(store.get(id) ?? record, uploads, binding),
              });
            } catch (error) {
              failProject(error);
            }
            return true;
          }
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G14 离线语音听写（T-84 特色批七，P-五07） —————————————————
       * 身份纪律与 G13 同例：绑定恒取服务端贯通 actor，请求体
       * 自报一律不生效。音频只收 uploadId：经 UploadStore 按绑
       * 定 lookup＋read，查无/不符同码 404 upload-not-found（与
       * 暂存面自身拒绝形态一致、不泄露存在性）。引擎未就绪时
       * status 回 200＋ready:false（面板据此渲染禁用态），转写
       * 回 503——两面都不许假装可用。转写不消费暂存件（同一段
       * 音频可重转），暂存生命周期仍归上传面 TTL 单一口径。 */
      if (pathname === "/api/dictation" || pathname.startsWith("/api/dictation/")) {
        const dictation = options.dictation;
        if (!dictation) return sendNotFound(res, pathname);
        const service = dictation.service;
        if (method === "GET" && pathname === "/api/dictation/status") {
          const status = service.status();
          return sendJsonHandled(res, 200, {
            ready: status.ready,
            engine: status.engine,
            detail: status.detail,
            model: status.model,
          });
        }
        if (method === "POST" && pathname === "/api/dictation/transcribe") {
          const body = await readJsonBody(req);
          const binding = { botId: actor.botId ?? "web", userId: actor.userId ?? "web" };
          const uploadId = typeof body.uploadId === "string" ? body.uploadId : "";
          const staged = uploadId ? dictation.uploads.lookup(uploadId, binding) : undefined;
          const bytes = staged ? dictation.uploads.read(uploadId, binding) : undefined;
          if (!staged || !bytes) return sendJsonHandled(res, 404, { error: "upload-not-found" });
          try {
            const result = await service.transcribe({
              bytes,
              name: staged.name,
              ...(typeof body.language === "string" ? { language: body.language } : {}),
            });
            sendJson(res, 200, {
              text: result.text,
              segments: result.segments,
              language: result.language,
              engine: result.engine,
              audio: { name: staged.name, size: staged.size },
            });
          } catch (error) {
            if (error instanceof DictationError) {
              sendJson(res, dictationErrorStatus(error.code), {
                error: error.code,
                message: error.message,
              });
            } else {
              sendCaughtError(res, 500, "dictation-failed", error);
            }
          }
          return true;
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G15 深度研究状态 —————————————————
       * 只读一组：研究模式的可用性与预算上限，供对话面开关渲染。
       * available＝台账在场且 actor 非托管（研究 run 在协议层对
       * 托管关闭、报告落本机工作区——见 server.ts 裁定）；台账
       * 未注入整组 404（与 G13/G14 同形态）。 */
      if (pathname === "/api/research" || pathname.startsWith("/api/research/")) {
        const research = options.research;
        if (!research) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/research/status") {
          const caps = research.ledger.limits;
          return sendJsonHandled(res, 200, {
            available: !isHostedUserId(actor.userId),
            maxSearches: caps.maxSearches,
            maxFetches: caps.maxFetches,
          });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G19 社会信号研究状态 —————————————————
       * 只读一组：社会模式的可用性、预算上限与平台登记表，供对
       * 话面开关渲染。available＝台账在场且 actor 非托管（社会
       * run 在协议层对托管关闭、简报落本机工作区——见 server.ts
       * 裁定）；台账未注入整组 404（与 G15 同形态）。 */
      if (pathname === "/api/social" || pathname.startsWith("/api/social/")) {
        const social = options.social;
        if (!social) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/social/status") {
          const caps = social.ledger.limits;
          return sendJsonHandled(res, 200, {
            available: !isHostedUserId(actor.userId),
            maxScans: caps.maxScans,
            maxPostsPerPlatform: caps.maxPostsPerPlatform,
            maxPins: caps.maxPins,
            windowDays: SOCIAL_WINDOW_DAYS,
            platforms: social.platforms.map((p) => ({ id: p.id, kind: p.kind })),
          });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G20 限额接力状态（W2-28） —————————————————
       * 只读一组：本 bot 的接力名单配置与结论计数，供面板渲染
       * 「已配/未配＋最近结论」。available＝装配已注入且 actor
       * 非托管（接力对托管 run 在协议层恒拒、见 §41）；未注入
       * 整组 404（与 G15/G19 同形态）。 */
      if (pathname === "/api/relay" || pathname.startsWith("/api/relay/")) {
        const relay = options.relay;
        if (!relay) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/relay/status") return sendJsonHandled(res, 200, {
            available: !isHostedUserId(actor.userId),
            ...relay.status(actor.botId),
          });
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G16 货架（T-84 特色批九，P-马09） —————————————————
       * 身份纪律与 G13 同例：属主与 bot 恒取服务端贯通 actor，请
       * 求体自报一律不生效。全部动作经 ShelfService 单一关口（钉
       * 复算/确认门/端点关/级联都在服务内），本组只做 HTTP 形态
       * 与错误映射。自备确认摘要由服务端同式复算（POST
       * /api/shelf/self/digest），前端不复制摘要算法——确认绑的
       * 是服务端将要安装的那份字节。 */
      if (pathname === "/api/shelf" || pathname.startsWith("/api/shelf/")) {
        const shelf = options.shelf;
        if (!shelf) return sendNotFound(res, pathname);
        const service = shelf.service;
        const userId = actor.userId ?? "web";
        const botId = actor.botId ?? "web";
        const failShelf = (error: unknown): void => {
          if (error instanceof ShelfError) {
            sendJson(res, shelfErrorStatus(error.code), { error: error.code, message: error.message });
          } else {
            sendCaughtError(res, 400, "shelf-op-failed", error);
          }
        };
        if (method === "GET" && pathname === "/api/shelf") {
          const entries = service.listCatalog().map((entry) => shelfEntryView(service, entry, userId));
          const installs = service.listForOwner(userId).map((record) => shelfInstallView(service, record));
          return sendJsonHandled(res, 200, { entries, installs });
        }
        const entryMatch = pathname.match(/^\/api\/shelf\/entries\/([^/]+)(\/install)?$/);
        if (entryMatch) {
          const entryId = decodeURIComponent(entryMatch[1]!);
          if (method === "GET" && !entryMatch[2]) {
            try {
              const { entry, pinOk } = service.preview(entryId);
              sendJson(res, 200, { entry: shelfEntryView(service, entry, userId), pinOk });
            } catch (error) {
              failShelf(error);
            }
            return true;
          }
          if (method === "POST" && entryMatch[2] === "/install") {
            try {
              const outcome = await service.installCurated(entryId, { userId, botId });
              sendJson(res, 201, {
                install: shelfInstallView(service, outcome.install),
                ...(outcome.gate ? { gate: outcome.gate } : {}),
                ...(outcome.warnings ? { warnings: outcome.warnings } : {}),
              });
            } catch (error) {
              failShelf(error);
            }
            return true;
          }
        }
        if (method === "POST" && pathname === "/api/shelf/self/digest") {
          const body = await readJsonBody(req);
          try {
            if (body.kind === "skill") {
              const digest = selfSkillDigest(
                typeof body.content === "string" ? body.content : "",
                Array.isArray(body.files) ? (body.files as never[]) : undefined,
              );
              return sendJsonHandled(res, 200, { digest });
            }
            if (body.kind === "mcp") {
              const digest = selfMcpDigest({
                name: typeof body.name === "string" ? body.name : "",
                transport: body.transport === "stdio" ? "stdio" : "http",
                ...(typeof body.url === "string" ? { url: body.url } : {}),
                ...(typeof body.command === "string" ? { command: body.command } : {}),
                ...(Array.isArray(body.args) ? { args: body.args as string[] } : {}),
                ...(body.authType === "token" ? { authType: "token" as const } : {}),
                ...(typeof body.credentialRef === "string" ? { credentialRef: body.credentialRef } : {}),
              });
              return sendJsonHandled(res, 200, { digest });
            }
            sendJson(res, 400, { error: "shelf-spec-invalid", message: "digest kind must be \"skill\" or \"mcp\"" });
          } catch (error) {
            failShelf(error);
          }
          return true;
        }
        if (method === "POST" && pathname === "/api/shelf/self/mcp") {
          const body = await readJsonBody(req);
          try {
            const outcome = await service.installSelfMcp(
              {
                name: typeof body.name === "string" ? body.name : "",
                transport: body.transport === "stdio" ? "stdio" : "http",
                ...(typeof body.url === "string" ? { url: body.url } : {}),
                ...(typeof body.command === "string" ? { command: body.command } : {}),
                ...(Array.isArray(body.args) ? { args: body.args as string[] } : {}),
                ...(body.authType === "token" ? { authType: "token" as const } : {}),
                ...(typeof body.credentialRef === "string" ? { credentialRef: body.credentialRef } : {}),
                ...(body.confirmRisk === true ? { confirmRisk: true } : {}),
                ...(typeof body.digest === "string" ? { digest: body.digest } : {}),
              },
              { userId, botId },
            );
            sendJson(res, 201, { install: shelfInstallView(service, outcome.install) });
          } catch (error) {
            failShelf(error);
          }
          return true;
        }
        if (method === "POST" && pathname === "/api/shelf/self/skill") {
          const body = await readJsonBody(req);
          try {
            const outcome = await service.installSelfSkill(
              {
                content: typeof body.content === "string" ? body.content : "",
                ...(Array.isArray(body.files) ? { files: body.files as never[] } : {}),
                ...(body.confirmRisk === true ? { confirmRisk: true } : {}),
                ...(typeof body.digest === "string" ? { digest: body.digest } : {}),
              },
              { userId, botId },
            );
            sendJson(res, 201, {
              install: shelfInstallView(service, outcome.install),
              ...(outcome.gate ? { gate: outcome.gate } : {}),
            });
          } catch (error) {
            failShelf(error);
          }
          return true;
        }
        const installMatch = pathname.match(/^\/api\/shelf\/installs\/([^/]+)$/);
        if (method === "DELETE" && installMatch) {
          const installId = decodeURIComponent(installMatch[1]!);
          try {
            const outcome = await service.uninstall(installId, { userId, botId });
            sendJson(res, 200, { install: shelfInstallView(service, outcome.install), detached: outcome.detached });
          } catch (error) {
            failShelf(error);
          }
          return true;
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G17 视觉证据检视（T-84 特色批十，P-五04） —————————————————
       * 只读一组：证据桥的槽位就绪态＋本 actor 的 vision/evidence
       * 账目（EventLog 按服务端贯通 actor 绑定查询，请求方自报身
       * 份不生效——与全仓 faces 同纪律）。证据本体由转述器在 run
       * 组装时产出并落账，本组不产证据、不调引擎。分级与 G13–G16
       * 同段同序——不进批四十三托管白名单，托管 actor 整组不可
       * 达（检视面是机主面）；未注入整组 404。 */
      if (pathname === "/api/vision" || pathname.startsWith("/api/vision/")) {
        const vision = options.vision;
        if (!vision) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/vision/status") return sendJsonHandled(res, 200, vision.service.status());
        if (method === "GET" && pathname === "/api/vision/evidence") {
          const sessionId = getSessionId(url.searchParams, "sessionId") ?? undefined;
          const limitRaw = Number(url.searchParams.get("limit") ?? "");
          const records = vision.service.listEvidence(actor, {
            ...(sessionId ? { sessionId } : {}),
            ...(Number.isFinite(limitRaw) && limitRaw > 0 ? { limit: limitRaw } : {}),
          });
          return sendJsonHandled(res, 200, { records, counts: { total: records.length } });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G22 工作台侧边栏扩展点（身体 B6-①，P-肢20） —————————————————
       * 只读一件：当前 actor 的插件侧边栏条目投影。折叠四闸
       * （启用/ui 已授予/可见性/付费权益）在 PluginSidebarService
       * 内，本组只做 HTTP 形态。分级：带 botId 的托管票经分级
       * 闸窄口可达（工作台呈现面，消费方就是托管站点）；本地
       * actor 不经闸；未注入整组 404。 */
      if (pathname === "/api/workbench" || pathname.startsWith("/api/workbench/")) {
        const workbenchSidebar = options.workbenchSidebar;
        if (!workbenchSidebar) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/workbench/sidebar") {
          const entries = workbenchSidebar.listFor(actor);
          return sendJsonHandled(res, 200, { entries, counts: { total: entries.length } });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G18 离线本地 TTS 播报（T-84 第二波 W2-11，P-五17） —————————————————
       * 与 G14 听写成对的「说」：文本由请求体给出（播报文本无
       * 归属存储可回查，给定即播，门在 SpeechService 内：空/
       * NUL/超长/参数越界逐项响亮拒绝），合成音频以响应体直
       * 接回请求方本机面板播放——不暂存、不落盘、不落事件。
       * 引擎未就绪时 status 回 200＋ready:false（面板据此渲染
       * 禁用态），合成回 503——两面都不许假装可用。分级与
       * G14 同段同序：托管 actor 整组不可达（设计裁定）。 */
      if (pathname === "/api/speech" || pathname.startsWith("/api/speech/")) {
        const speech = options.speech;
        if (!speech) return sendNotFound(res, pathname);
        const service = speech.service;
        if (method === "GET" && pathname === "/api/speech/status") {
          const status = service.status();
          return sendJsonHandled(res, 200, {
            ready: status.ready,
            engine: status.engine,
            detail: status.detail,
            model: status.model,
            // 双包就绪态（语音实现批，加法字段）：逐包 ready 与成因。
            packs: service.packStatuses().map((p) => ({ pack: p.pack, ready: p.ready, detail: p.detail, model: p.model })),
          });
        }
        if (method === "GET" && pathname === "/api/speech/voices") {
          // 声线目录面（语音实现批）：设置面据此按语言分组渲染
          // 精选声线＋Auto 缺省；覆盖集合与逐包就绪态同源于目
          // 录表与服务实况，不另抄一份。
          const packReady = new Map(service.packStatuses().map((p) => [p.pack, p.ready]));
          return sendJsonHandled(res, 200, {
            languages: VOICE_LANGUAGES.map((info) => {
              const voices = CURATED_VOICES.filter((v) => v.lang === info.lang);
              const auto = autoVoiceFor(info.lang);
              return {
                lang: info.lang,
                label: info.label,
                ...(info.provisional ? { provisional: true } : {}),
                auto: auto ? { ref: `${auto.pack}:${auto.sid}`, name: auto.name } : null,
                voices: voices.map((v) => ({
                  ref: `${v.pack}:${v.sid}`,
                  name: v.name,
                  gender: v.gender,
                  pack: v.pack,
                  sid: v.sid,
                  auto: v.auto === true,
                  ...(v.provisional ? { provisional: true } : {}),
                  packReady: packReady.get(v.pack) ?? false,
                })),
              };
            }),
            covered: coveredLanguages(),
            uncovered: ["ko", "de", "ru", "ar", "id", "vi"],
            packs: service.packStatuses().map((p) => ({ pack: p.pack, ready: p.ready, detail: p.detail, model: p.model })),
          });
        }
        if (method === "POST" && pathname === "/api/speech/synthesize") {
          const body = await readJsonBody(req);
          try {
            // 声线路由（语音实现批）：body.voice 与档案 voiceId
            // 同语法（名字/ref/auto/legacy 号）。单发面只做锚定
            // 语言级路由——逐段混语分段在发声队列层（speak 工
            // 具），本面是整段一次合成。voice 在场时优先于裸
            // speaker；都不给时落主包引擎缺省（旧行为）。
            let pack: string | undefined;
            let speaker = body.speaker;
            let lang: string | undefined;
            let routedVoice: string | undefined;
            if (typeof body.voice === "string" && body.voice.trim()) {
              const parsed = parseVoiceId(body.voice);
              if (!parsed) return sendJsonHandled(res, 400, { error: "speech-invalid", message: `unknown voice "${body.voice}" (use a curated voice name, a pack:sid ref, or "auto")` });
              if (parsed.kind === "legacy") {
                speaker = parsed.sid;
              } else {
                const text = typeof body.text === "string" ? body.text : "";
                const anchor = detectAnchorLanguage(text);
                let ref = parsed.kind === "voice" ? parsed.voice : parsed.kind === "ref" ? parsed.ref : undefined;
                if (parsed.kind === "auto") {
                  if (!anchor || anchor === "und" || !autoVoiceFor(anchor)) return sendJsonHandled(res, 422, {
                      error: "speech-uncovered-language",
                      message: `the text's main language (${anchor ?? "unknown"}) has no voice coverage — per the standing rule it is answered in English text and not spoken`,
                    });
                  ref = autoVoiceFor(anchor)!;
                }
                if (ref) {
                  // 英文回落：目标包未就绪且主包就绪时落 af_sol（与队列层同口径）。
                  const refLang = sidLang(ref.pack, ref.sid);
                  if (refLang === "en" && ref.pack !== "v11" && !service.packStatus(ref.pack)?.ready && service.packStatus("v11")?.ready) {
                    ref = { pack: "v11", sid: 1 };
                  }
                  pack = ref.pack;
                  speaker = ref.sid;
                  lang = refLang ? kokoroLangFor(refLang) : undefined;
                  routedVoice = voiceLabel(ref);
                }
              }
            }
            const result = await service.synthesize({
              text: body.text,
              speaker,
              speed: body.speed,
              ...(pack !== undefined ? { pack } : {}),
              ...(lang !== undefined ? { lang } : {}),
            });
            res.writeHead(200, {
              "content-type": "audio/wav",
              "content-length": result.bytes.length,
              "x-content-type-options": "nosniff",
              "cache-control": "no-store",
              ...(routedVoice ? { "x-speech-voice": routedVoice } : {}),
              ...(result.pack ? { "x-speech-pack": result.pack } : {}),
            });
            res.end(result.bytes);
          } catch (error) {
            if (error instanceof SpeechError) {
              sendJson(res, speechErrorStatus(error.code), {
                error: error.code,
                message: error.message,
              });
            } else {
              sendCaughtError(res, 500, "synthesis-failed", error);
            }
          }
          return true;
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G21 五官状态面（五官一期） —————————————————
       * 在场指示骨架＋设置面一键清缓冲＋发声打断的框架侧接口。
       * 作用域纪律：botKey 恒取贯通 actor 的 botId（托管票即本人，
       * 请求自报不生效）；本地形态 actor 无 botId 时许 ?botId=
       * 选本机 bot、再缺省落 "local"。未注入整组 404。 */
      if (pathname === "/api/senses" || pathname.startsWith("/api/senses/")) {
        const senses = options.senses;
        if (!senses) return sendNotFound(res, pathname);
        const botKey = actor.botId ?? url.searchParams.get("botId") ?? "local";
        if (method === "GET" && pathname === "/api/senses/status") return sendJsonHandled(res, 200, {
            eye: {
              presence: senses.buffers.presence(botKey),
              ...senses.buffers.organSummary(botKey),
              ...(senses.watch ? { watch: senses.watch.organSummary(botKey) } : {}),
            },
            mouth: {
              ...senses.utterances.backendSummary(),
              speaking: senses.utterances.isSpeaking(botKey),
              // 播放参考（B-M03）：采集端 AEC/VAD 对位信号——正在
              // 播的 utterance id/起始时刻/当前句序；未播时缺席。
              ...(senses.utterances.playbackReference(botKey)
                ? { playback: senses.utterances.playbackReference(botKey) }
                : {}),
            },
            ...(senses.grants
              ? {
                  grants: {
                    sources: senses.grants.sourceGrants(botKey),
                    groups: senses.grants.groupGrants(),
                  },
                }
              : {}),
          });
        if (method === "POST" && pathname === "/api/senses/buffer/clear") {
          const cleared = senses.buffers.clearBuffers(botKey);
          return sendJsonHandled(res, 200, { ok: true, cleared });
        }
        if (method === "POST" && pathname === "/api/senses/speak/interrupt") {
          // B-M03：body 可带 reason——"voice-activity"＝采集端 VAD
          // 判定用户开口抢话（全双工信号入口）；缺省＝显式打断。
          // body 可缺省（旧调用方无 body 照常）。
          let reason: string | undefined;
          try {
            const body = await readJsonBody(req);
            if (body && typeof body.reason === "string" && body.reason) reason = body.reason.slice(0, 64);
          } catch {
            // 无 body/坏 JSON 按显式打断处理，不拦打断本身。
          }
          const interrupted = senses.utterances.interrupt(botKey, reason);
          return sendJsonHandled(res, 200, { ok: true, interrupted, ...(reason ? { reason } : {}) });
        }
        // —— 五官二期（2026-11-29）：帧推入＋授权账面 ——
        // 帧推入：所在面（网页面/本地运行时/设备通道）在用户当
        // 场授权后把敏感源帧推入暂存；入缓冲与观看仍走 eye 工
        // 具路径并过授权账判定——推入不产生观看权。字节上限与
        // UploadStore 同口径（10MB），格式以嗅探为准、自报
        // mediaType 不算数。
        if (method === "POST" && pathname === "/api/senses/frames") {
          if (!senses.pushedFrames) return sendNotFound(res, pathname);
          const body = await readJsonBody(req);
          const source = typeof body.source === "string" ? body.source : "";
          if (!(PUSHED_SOURCE_KINDS as readonly string[]).includes(source)) return sendJsonHandled(res, 400, { error: "invalid-source", detail: `source must be one of ${PUSHED_SOURCE_KINDS.join("/")}` });
          const dataBase64 = typeof body.dataBase64 === "string" ? body.dataBase64 : "";
          const bytes = dataBase64 ? Buffer.from(dataBase64, "base64") : Buffer.alloc(0);
          if (bytes.length === 0 || bytes.length > 10 * 1024 * 1024) return sendJsonHandled(res, 400, { error: "invalid-frame", detail: "dataBase64 must decode to 1 byte – 10MB" });
          const format = sniffImageFormat(bytes);
          const mediaType =
            format === "png" ? "image/png"
            : format === "jpeg" ? "image/jpeg"
            : format === "gif" ? "image/gif"
            : format === "webp" ? "image/webp"
            : format === "bmp" ? "image/bmp"
            : undefined;
          if (!mediaType) return sendJsonHandled(res, 400, { error: "invalid-frame", detail: "frame bytes are not a recognized image (png/jpeg/gif/webp/bmp)" });
          senses.pushedFrames.push(source, { bytes, mediaType });
          return sendJsonHandled(res, 200, { ok: true, source, mediaType, bytes: bytes.length });
        }
        // 授权账面（设置面手翻路径，via=face）：source grant 只
        // 许 always（task 档绑会话、只能经对话内审批产生）；授
        // 予/撤销都经账的 onChange 落 senses/grant 审计。
        if (method === "GET" && pathname === "/api/senses/grants") {
          if (!senses.grants) return sendNotFound(res, pathname);
          // 群 grant 已生效：Q8 站点消费批已接通——BW 群上下文
          // 组装经 groupFrameAllowed 判定点读本账，登记即产生放
          // 行效果，回执原样返回账面，不再带任何待消费标记。
          return sendJsonHandled(res, 200, {
            sources: senses.grants.sourceGrants(botKey),
            groups: senses.grants.groupGrants(),
          });
        }
        if (method === "POST" && pathname === "/api/senses/grants/source") {
          if (!senses.grants) return sendNotFound(res, pathname);
          const body = await readJsonBody(req);
          const sourceId = typeof body.sourceId === "string" ? body.sourceId : "";
          if (!sourceId) return sendJsonHandled(res, 400, { error: "invalid-grant", detail: "sourceId is required" });
          if (body.scope !== undefined && body.scope !== "always") return sendJsonHandled(res, 400, { error: "invalid-grant", detail: "the settings surface can only grant scope=always; task-scope grants are created in-conversation via eye_enable_source approval" });
          const grant = senses.grants.grantSource({ botId: botKey, sourceId, scope: "always", via: "face" });
          return sendJsonHandled(res, 200, { ok: true, grant });
        }
        if (method === "POST" && pathname === "/api/senses/grants/source/revoke") {
          if (!senses.grants) return sendNotFound(res, pathname);
          const body = await readJsonBody(req);
          const sourceId = typeof body.sourceId === "string" ? body.sourceId : "";
          const revoked = sourceId ? senses.grants.revokeSource(botKey, sourceId) : false;
          return sendJsonHandled(res, 200, { ok: true, revoked });
        }
        if (method === "POST" && pathname === "/api/senses/grants/group") {
          if (!senses.grants) return sendNotFound(res, pathname);
          const body = await readJsonBody(req);
          const groupId = typeof body.groupId === "string" ? body.groupId : "";
          const sourceId = typeof body.sourceId === "string" ? body.sourceId : "";
          if (!groupId || !sourceId) return sendJsonHandled(res, 400, { error: "invalid-grant", detail: "groupId and sourceId are required" });
          const grant = senses.grants.grantGroup({ groupId, sourceId, via: "face" });
          return sendJsonHandled(res, 200, { ok: true, grant });
        }
        if (method === "POST" && pathname === "/api/senses/grants/group/revoke") {
          if (!senses.grants) return sendNotFound(res, pathname);
          const body = await readJsonBody(req);
          const groupId = typeof body.groupId === "string" ? body.groupId : "";
          const sourceId = typeof body.sourceId === "string" ? body.sourceId : "";
          const revoked = groupId && sourceId ? senses.grants.revokeGroup(groupId, sourceId) : false;
          return sendJsonHandled(res, 200, { ok: true, revoked });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— 任务清单读面（ForgeMind） ————————————————— */
      if (pathname === "/api/tasks") {
        if (!options.tasks) return sendNotFound(res, pathname);
        if (method === "GET") {
          const hosted = isHostedUserId(actor.userId);
          const botId = hosted ? actor.botId : (url.searchParams.get("botId") ?? actor.botId);
          if (!botId) { sendJson(res, 404, { error: "not-found", path: pathname }); return true; }
          const taskSessionId = getSessionId(url.searchParams, "sessionId") ?? undefined; /* loopcont36 per-session */
          return sendJsonHandled(res, 200, { botId, ...(taskSessionId ? { sessionId: taskSessionId } : {}),
            tasks: options.tasks.list(botId, taskSessionId),
            ...(options.tasks.plan ? { plan: options.tasks.plan(botId, taskSessionId) } : {}) });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G6 委托链 ————————————————— */
      if (pathname === "/api/delegation" || pathname.startsWith("/api/delegation/")) {
        const delegation = options.delegation;
        if (!delegation) return sendNotFound(res, pathname);
        const view = delegation.view;
        const hostedDeleg = isHostedUserId(actor.userId)
          ? { botId: actor.botId, userId: actor.userId }
          : null;
        if (method === "GET" && pathname === "/api/delegation/tree") return sendJsonHandled(res, 200, hostedDeleg ? view.treeFor(hostedDeleg) : view.tree());
        if (method === "GET" && pathname === "/api/delegation/by-bot") return sendJsonHandled(res, 200, { byBot: hostedDeleg ? view.byBotFor(hostedDeleg) : view.byBot() });
        const subMatch = pathname.match(/^\/api\/delegation\/(subtree|chain)\/([^/]+)$/);
        if (method === "GET" && subMatch) {
          const runId = decodeURIComponent(subMatch[2]!);
          if (subMatch[1] === "subtree") {
            const node = view.subtree(runId);
            if (!node) return sendJsonHandled(res, 404, { error: "run-not-found" });
            return sendJsonHandled(res, 200, { node });
          }
          const chain = view.chainTo(runId);
          if (!chain.length) return sendJsonHandled(res, 404, { error: "run-not-found" });
          return sendJsonHandled(res, 200, { chain });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G7 权限 ————————————————— */
      if (pathname === "/api/policy" || pathname.startsWith("/api/policy/")) {
        const policy = options.policy;
        if (!policy) return sendNotFound(res, pathname);
        const toolViews = (): Record<string, unknown>[] => {
          const overrides = policy.approval.snapshot().overrides;
          return policy.tools().map((tool) => {
            const verdict = policy.approval.evaluate({
              tool: tool.name,
              source: tool.source,
              riskClass: tool.riskClass,
              tier: policy.tier,
            });
            return {
              ...tool,
              ...(overrides[tool.name] ? { override: overrides[tool.name] } : {}),
              effective: { decision: verdict.decision, by: verdict.by, code: verdict.code },
            };
          });
        };
        if (method === "GET" && pathname === "/api/policy") return sendJsonHandled(res, 200, {
            governance: policy.governance,
            workspaceTier: policy.tier,
            overrides: policy.approval.snapshot().overrides,
            tools: toolViews(),
          });
        if (method === "PUT" && pathname === "/api/policy/overrides") {
          const body = await readJsonBody(req);
          const tool = typeof body.tool === "string" ? body.tool : "";
          const known = policy.tools().some((item) => item.name === tool);
          if (!known) return sendJsonHandled(res, 404, { error: "tool-not-found" });
          const decision = body.decision;
          if (decision !== null && decision !== "allow" && decision !== "ask" && decision !== "deny") return sendJsonHandled(res, 400, { error: "invalid-decision" });
          policy.approval.setOverride(tool, (decision as PolicyDecision | null) ?? undefined);
          return sendJsonHandled(res, 200, {
            overrides: policy.approval.snapshot().overrides,
            tools: toolViews(),
          });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— G8 治理呈现（第十二批） —————————————————
       * 信任台账/人工通道、精确名单、待批队列、装配清单：全部是
       * 批六/七/八既有协议层能力的呈现接线——判定逻辑零改动，写
       * 动作一律经原服务方法落事件，裁决身份只取装配 actor。 */
      if (
        pathname === "/api/trust" ||
        pathname.startsWith("/api/trust/") ||
        pathname === "/api/approval-lists" ||
        pathname.startsWith("/api/approval-lists/") ||
        pathname === "/api/approval-queue" ||
        pathname.startsWith("/api/approval-queue/") ||
        pathname === "/api/assemblies" ||
        pathname.startsWith("/api/assemblies/")
      ) {
        const gov = options.governance;
        if (!gov) return sendNotFound(res, pathname);
        const decider = actor.userId ?? "web";
        const keyOf = (value: unknown): ActionTypeKey | undefined => {
          if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
          const record = value as Record<string, unknown>;
          if (typeof record.tool !== "string" || !record.tool) return undefined;
          if (typeof record.source !== "string" || !record.source) return undefined;
          if (typeof record.effectKind !== "string" || !record.effectKind) return undefined;
          return { tool: record.tool, source: record.source, effectKind: record.effectKind };
        };

        if (pathname === "/api/trust" || pathname.startsWith("/api/trust/")) {
          const trust = gov.trust;
          if (method === "GET" && pathname === "/api/trust") return sendJsonHandled(res, 200, {
              ledger: deriveTrustLedger(gov.log, {
                ...(gov.toolDefOf ? { toolDefOf: gov.toolDefOf } : {}),
              }),
              proposals: trust.proposals(),
              autoExecutions: arrayReverse(listAutoExecutions(gov.log).slice(-100)),
            });
          const decideMatch = /^\/api\/trust\/proposals\/([^/]+)\/decide$/.exec(pathname);
          if (method === "POST" && decideMatch) {
            const body = await readJsonBody(req);
            const decision = body.decision;
            if (decision !== "grant" && decision !== "deny") return sendJsonHandled(res, 400, { error: "invalid-decision" });
            const outcome = trust.decideProposal(decodeURIComponent(decideMatch[1]!), {
              decision,
              grantedBy: decider,
              ...(typeof body.sampleRate === "number" ? { sampleRate: body.sampleRate } : {}),
              ...(body.envelope && typeof body.envelope === "object" && !Array.isArray(body.envelope)
                ? { envelope: body.envelope as never }
                : {}),
              ...(typeof body.note === "string" ? { note: body.note } : {}),
              ...(typeof body.reason === "string" ? { reason: body.reason } : {}),
            });
            return sendJsonHandled(res, 200, outcome);
          }
          if (
            method === "POST" &&
            (pathname === "/api/trust/demote" ||
              pathname === "/api/trust/freeze" ||
              pathname === "/api/trust/unfreeze")
          ) {
            const body = await readJsonBody(req);
            const key = keyOf(body.key);
            const scope = typeof body.scope === "string" ? body.scope : "";
            if (!key || !scope) return sendJsonHandled(res, 400, { error: "invalid-key-or-scope" });
            const reasonCode = typeof body.reasonCode === "string" ? body.reasonCode : undefined;
            // 服务方法返回的是本次 TrustTransition；回执给「动作后
            // 新状态＋这条 transition」——卡面刷新与审计回指都要。
            let transition: unknown;
            if (pathname === "/api/trust/demote") {
              const toTier =
                body.toTier === "T0" || body.toTier === "T1" ? (body.toTier as TrustTier) : undefined;
              transition = trust.demote(key, scope, {
                by: decider,
                ...(toTier ? { toTier } : {}),
                ...(reasonCode ? { reasonCode } : {}),
              });
            } else if (pathname === "/api/trust/freeze") {
              transition = trust.freeze(key, scope, {
                by: decider,
                ...(reasonCode ? { reasonCode } : {}),
              });
            } else {
              transition = trust.unfreeze(key, scope, { by: decider });
            }
            return sendJsonHandled(res, 200, { state: trust.stateOf(key, scope), transition });
          }
          if (method === "POST" && pathname === "/api/trust/reversions") {
            const body = await readJsonBody(req);
            const key = keyOf(body.key);
            const scope = typeof body.scope === "string" ? body.scope : "";
            const callId = typeof body.callId === "string" ? body.callId : "";
            if (!key || !scope || !callId) return sendJsonHandled(res, 400, { error: "invalid-reversion" });
            trust.recordReversion({
              key,
              scope,
              callId,
              by: decider,
              ...(typeof body.reason === "string" ? { reason: body.reason } : {}),
            });
            return sendJsonHandled(res, 200, { ok: true });
          }
          return sendNotFound(res, pathname);
        }

        if (pathname === "/api/approval-lists" || pathname.startsWith("/api/approval-lists/")) {
          const lists = gov.lists;
          // 托管 actor 经分级闸名单窄口到达（1.6.4）：闸只放行路
          // 径，归属在此逐端点复核——名单是全租户共折叠的一本
          // 账、规则本体不带归属字段，非本人规则读面过滤、写面
          // 按不存在处理（与 grant 的中断归属口径一致，不泄露
          // 存在性）。本地 actor 不进这些分支，行为逐字不变。
          const hostedActor = isHostedUserId(actor.userId) ? actor : undefined;
          if (method === "GET" && pathname === "/api/approval-lists") {
            const all = lists.rules();
            return sendJsonHandled(res, 200, {
              rules: hostedActor
                ? all.filter((rule) => hostedApprovalRuleOwned(rule, hostedActor, gov.log))
                : all,
            });
          }
          if (method === "POST" && pathname === "/api/approval-lists") {
            const body = await readJsonBody(req);
            if (body.kind !== "allow" && body.kind !== "block") return sendJsonHandled(res, 400, { error: "invalid-rule" });
            const rule = lists.addRule({
              kind: body.kind as ApprovalListKind,
              ...(typeof body.tool === "string" ? { tool: body.tool } : {}),
              ...(typeof body.site === "string" ? { site: body.site } : {}),
              ...(typeof body.scope === "string" ? { scope: body.scope } : {}),
              ...(typeof body.reason === "string" ? { reason: body.reason } : {}),
              createdBy: decider,
              actor,
            });
            return sendJsonHandled(res, 200, { rule });
          }
          // 审批卡作用域授权落点（卡面「本任务都允许／始终允许」）：
          // 授权对象只认事件日志里的中断本体——工具/效果/作用域全由
          // 服务端从开票事件派生，请求体只带 interruptId＋scopeKind，
          // 杜绝自报工具名绕门。落账前过三道排除（与管线同口径）：
          // 非工具审批（confirm 类/scope 类）、高风险档（blastRadius
          // high）、永不晋升清单（neverPromoteReason 全量，含资金
          // N-1/凭据 N-6/元动作 N-5/不可逆 N-2·N-7/外部来源封顶）；
          // 命中回 422 带原因码，呈现方据此向用户说明。授权本体仍是
          // ApprovalListService 的 allow 规则（事件溯源、可撤销、管线
          // 在开票前命中即免问，每次命中落 by=list 审计事件）。
          if (method === "POST" && pathname === "/api/approval-lists/grant-from-interrupt") {
            const body = await readJsonBody(req);
            const interruptId = typeof body.interruptId === "string" ? body.interruptId : "";
            const scopeKind = body.scopeKind;
            if (!interruptId || (scopeKind !== "session" && scopeKind !== "always")) return sendJsonHandled(res, 400, { error: "invalid-grant" });
            // 中断本体定位（与 pending-stack 派生同法：protocol/
            // interrupt 开、protocol/resume 落定）。不存在/已落定
            // 统一 404——归属不符亦同（不泄露存在性）。
            // 配对口径（2026-11-21 修正）：interruptId 只在单个会
            // 话内唯一，进程重启后会被复用——旧实现按裸 id 全日志
            // 配对，长寿日志里同名 id 早有 resume 时，本次待批件
            // 被误判已落定、grant 恒 404（生产全天 t/e 零成功即
            // 此故）。现行：先按归属过滤候选（不符按不存在），取
            // 本人最近一次打开，再以 (会话, id)＋打开后落定序判
            // 其是否已落定。
            const ownedCandidates: SessionEvent[] = [];
            for (const event of gov.log.queryAudit({ type: EventTypes.ProtocolInterrupt })) {
              const d = event.data as { interruptId?: string };
              if (d.interruptId !== interruptId) continue;
              const evActor = event.actor;
              if (evActor && actor) {
                const userMismatch =
                  evActor.userId !== undefined && actor.userId !== undefined && evActor.userId !== actor.userId;
                const botMismatch =
                  evActor.botId !== undefined && actor.botId !== undefined && evActor.botId !== actor.botId;
                if (userMismatch || botMismatch) continue;
              }
              ownedCandidates.push(event);
            }
            const opened = ownedCandidates[ownedCandidates.length - 1];
            if (
              !opened ||
              interruptOpenedResolved(lastResumeSeqByInterrupt(gov.log), opened, interruptId)
            ) {
              return sendJsonHandled(res, 404, { error: "interrupt-not-found" });
            }
            const evActor = opened.actor;
            const data = opened.data as {
              kind?: string;
              detail?: Record<string, unknown>;
            };
            const detail = data.detail ?? {};
            const tool = typeof detail.tool === "string" ? detail.tool : "";
            const pipelineCallId =
              typeof detail.pipelineCallId === "string" ? detail.pipelineCallId : "";
            if (data.kind !== "approval" || !tool || pipelineCallId.startsWith("scope:")) return sendJsonHandled(res, 422, {
                error: "grant-excluded",
                reason:
                  data.kind !== "approval"
                    ? "not-approval"
                    : pipelineCallId.startsWith("scope:")
                      ? "scope-approval"
                      : "no-tool",
              });
            const effect = detail.effect as ApprovalEffect | undefined;
            if (blastRadiusTier(effect) === "high") return sendJsonHandled(res, 422, { error: "grant-excluded", reason: "high-tier" });
            const key: ActionTypeKey = {
              tool,
              source:
                typeof detail.source === "string" && detail.source ? detail.source : "builtin",
              effectKind: effect?.kind ?? "other",
            };
            const toolDef = gov.toolDefOf ? gov.toolDefOf(tool) : undefined;
            let promoteReason = neverPromoteReason({
              key,
              ...(toolDef ? { toolDef } : {}),
              ...(effect ? { effect } : {}),
            });
            // User-connected MCP exact-tool card grant (2026-12-14):
            // source cap prevents trust/governance autonomy, but it must
            // not make explicit session/always choices unsavable.
            // Re-evaluate every other red line with source neutralised;
            // payment/meta/declared/irreversible reasons still refuse.
            // N-8/none lands an exact-tool revocable rule below (never
            // a site/global/class grant).
            if (promoteReason === "external-source-cap" && key.source === "mcp") {
              const secondary = neverPromoteReason({
                key: { ...key, source: "builtin" },
                ...(toolDef ? { toolDef } : {}),
                ...(effect ? { effect } : {}),
              });
              if (secondary !== undefined && secondary !== "N-8") return sendJsonHandled(res, 422, { error: "grant-excluded", reason: secondary });
              promoteReason = undefined;
            }
            // 任务树根键归一（task 作用域）：已登记后代取根、未登记
            // 以中断会话为根——子卡点 t 落整棵树；bot 作用域不归一。
            const rootSessionId = gov.lineage?.rootScopeOf(opened.sessionId) ?? opened.sessionId;
            if (promoteReason === "N-8") {
              // N-8 类级任务授权（2026-11-22 拍板）：不落单工具持久
              // 规则，只落类级任务授权（作用域＝任务树根、根 run 终
              // 结失效）。「始终允许」降级落账：requestedScope=always
              // 与 landedScope=session 双记于事件与回执，持久名单无记录。
              if (!gov.taskClassGrants) return sendJsonHandled(res, 422, { error: "grant-excluded", reason: promoteReason });
              const taskClassGrant = gov.taskClassGrants.grant({
                rootSessionId,
                rootRunId: rootSessionId,
                grantedBy: decider,
                sourceTool: tool,
                requestedScope: scopeKind === "always" ? "always" : "session",
                actor,
              });
              return sendJsonHandled(res, 200, {
                taskClassGrant,
                scope: `session:${rootSessionId}`,
                requestedScope: scopeKind === "always" ? "always" : "session",
                landedScope: "session",
                // 网关呈现批口径：实际落账作用域类别——N-8 恒落本任务（含降级）。
                recordedScope: "task",
                ...(scopeKind === "always" ? { downgraded: true } : {}),
              });
            }
            if (promoteReason) return sendJsonHandled(res, 422, { error: "grant-excluded", reason: promoteReason });
            let scope: string;
            if (scopeKind === "session") {
              scope = `session:${rootSessionId}`;
            } else {
              // 持久作用域取中断本人的信任作用域（有 bot 档案即
              // bot:<id>＝账号+机器人）；落回 session 说明无持久面。
              scope = defaultTrustScope({ actor: evActor ?? actor, sessionId: opened.sessionId });
              if (scope.startsWith("session:")) return sendJsonHandled(res, 422, { error: "grant-excluded", reason: "no-persistent-scope" });
            }
            const rule = lists.addRule({
              kind: "allow",
              tool,
              scope,
              createdBy: decider,
              reason: `card-grant:${scopeKind}`,
              rootSessionId,
              ...(evActor?.botId ?? actor?.botId ? { grantedBotId: (evActor?.botId ?? actor?.botId)! } : {}),
              actor,
            });
            return sendJsonHandled(res, 200, {
              rule,
              scope,
              requestedScope: scopeKind,
              landedScope: scopeKind,
              // 网关呈现批口径：本任务落账＝"task"、持久（bot）落账＝"bot"。
              recordedScope: scopeKind === "session" ? "task" : "bot",
            });
          }
          // 按作用域整批撤销：会话轮换时清掉旧会话的「本任务」授权
          // （best-effort，scope 由调用方明示自己刚轮换掉的会话）。
          if (method === "POST" && pathname === "/api/approval-lists/revoke-scope") {
            const body = await readJsonBody(req);
            const scope = typeof body.scope === "string" ? body.scope : "";
            if (!scope) return sendJsonHandled(res, 400, { error: "invalid-scope" });
            // 托管复核：scope 由调用方明示，只许清本人作用域
            // （自家 bot／自家会话），他人与 global 按不存在处理
            // ——防自报作用域整批抹掉他人规则。
            if (hostedActor && !hostedApprovalScopeOwned(scope, hostedActor, gov.log)) return sendNotFound(res, pathname);
            const removed = lists.removeRulesForScope(scope, { by: decider, actor });
            return sendJsonHandled(res, 200, { removed });
          }
          const removeMatch = /^\/api\/approval-lists\/([^/]+)$/.exec(pathname);
          if (method === "DELETE" && removeMatch) {
            const ruleId = decodeURIComponent(removeMatch[1]!);
            // 托管复核：规则 id 是顺序号、可枚举，非本人规则按
            // 不存在处理——防凭 id 删他人规则（网关撤销前有自家
            // 作用域复核，此为框架侧的第二道）。
            if (hostedActor) {
              const target = lists.rules().find((rule) => rule.id === ruleId);
              if (!target || !hostedApprovalRuleOwned(target, hostedActor, gov.log)) return sendNotFound(res, pathname);
            }
            const rule = lists.removeRule(ruleId, {
              by: decider,
              actor,
            });
            return sendJsonHandled(res, 200, { rule });
          }
          return sendNotFound(res, pathname);
        }

        if (pathname === "/api/approval-queue" || pathname.startsWith("/api/approval-queue/")) {
          if (method === "GET" && pathname === "/api/approval-queue") {
            // 全量预审标注（理由＋依据）按 (会话, 摘要摘要) 回连补齐——
            // 队列派生本身只带建议枚举，理由面在呈现层组装，不改 queue.ts。
            const annotations = new Map<string, Record<string, unknown>>();
            for (const event of gov.log.queryAudit({ type: EventTypes.ApprovalPreReview })) {
              const data = (event.data ?? {}) as Record<string, unknown>;
              if (typeof data.summaryDigest === "string") {
                annotations.set(`${event.sessionId}::${data.summaryDigest}`, {
                  advice: data.advice,
                  reasons: data.reasons,
                  basis: data.basis,
                });
              }
            }
            const withNotes = (entry: ApprovalQueueEntry): Record<string, unknown> => {
              const note = entry.summaryDigest
                ? annotations.get(`${entry.sessionId}::${entry.summaryDigest}`)
                : undefined;
              return { ...entry, ...(note ? { preReview: note } : {}) };
            };
            const presented = presentApprovalQueue(
              deriveApprovalQueue(gov.log, { ...(gov.toolDefOf ? { toolDefOf: gov.toolDefOf } : {}) }),
            );
            return sendJsonHandled(res, 200, {
              hanging: presented.hanging.map(withNotes),
              waiting: presented.waiting.map(withNotes),
            });
          }
          if (method === "POST" && pathname === "/api/approval-queue/approve-sequence") {
            const body = await readJsonBody(req);
            if (!Array.isArray(body.items)) return sendJsonHandled(res, 400, { error: "items-required" });
            // 逐件标定表：只有被人逐件标了裁决的条目才进队列，顺序＝
            // 提交顺序；未标定条目根本不进 decide。approveSequentially
            // 逐件独立 resume、一件失效不连坐——UI 不许把它做成整堆放行。
            const marked = new Map<string, "approve" | "reject">();
            const order: string[] = [];
            for (const item of body.items as unknown[]) {
              if (!item || typeof item !== "object" || Array.isArray(item)) continue;
              const record = item as Record<string, unknown>;
              if (typeof record.interruptId !== "string") continue;
              if (record.decision !== "approve" && record.decision !== "reject") continue;
              if (!marked.has(record.interruptId)) order.push(record.interruptId);
              marked.set(record.interruptId, record.decision);
            }
            const pending = new Map(
              deriveApprovalQueue(gov.log, { ...(gov.toolDefOf ? { toolDefOf: gov.toolDefOf } : {}) }).map(
                (entry) => [entry.interruptId, entry],
              ),
            );
            const queue: ApprovalQueueEntry[] = [];
            const skipped: string[] = [];
            for (const id of order) {
              const entry = pending.get(id);
              if (entry) queue.push(entry);
              else skipped.push(id);
            }
            const result = await approveSequentially(gov.hub, queue, (entry) => {
              const decision = marked.get(entry.interruptId);
              if (!decision) return undefined;
              return { decision, approver: decider };
            });
            return sendJsonHandled(res, 200, { ...result, skipped });
          }
          return sendNotFound(res, pathname);
        }

        if (pathname === "/api/assemblies") {
          if (method === "GET") {
            const sessionFilter = getSessionId(url.searchParams, "sessionId") ?? undefined;
            const assemblies = gov.log
              .queryAudit({ type: EventTypes.RunAssembled })
              .filter((event) => !sessionFilter || event.sessionId === sessionFilter)
              .map((event) => {
                const manifest = (event.data ?? {}) as Record<string, unknown>;
                return {
                  sessionId: event.sessionId,
                  seq: event.seq,
                  mode: manifest.mode ?? null,
                  assembledAt: typeof manifest.assembledAt === "number" ? manifest.assembledAt : null,
                  rewrites: Array.isArray(manifest.rewrites) ? manifest.rewrites : [],
                  excluded: Array.isArray(manifest.excluded) ? manifest.excluded : [],
                  declarations: Array.isArray(manifest.declarations) ? manifest.declarations : [],
                  policyPresetId: manifest.policyPresetId ?? null,
                  trustView: manifest.trustView ?? null,
                };
              })
              .sort((a, b) => (b.assembledAt ?? 0) - (a.assembledAt ?? 0));
            return sendJsonHandled(res, 200, { assemblies });
          }
          return sendNotFound(res, pathname);
        }

        return sendNotFound(res, pathname);
      }

      /* ————————————————— G9 自动任务呈现＋管理（第十三批／批二十二） —————————————————
       * 呈现只读派生（store.list／snapshotStore.allStats／listRecords
       * 都是既有观测口）；预运行审批确认只调 Router.confirmPreapproval，
       * TTL 语义与分派链全在 Router，本层不复制判定。未注入整组 404
       * （与 G8 同例）。
       * 批二十二增量：①R-6 名册管理面——创建/修改/删除/启停全经
       * AutomationStore 单一关口（校验、启用限额、watch 钉死都在
       * store 内，faces 不许绕）；身份只取装配 actor（userId 强制
       * 覆写，请求体自报不生效，与 G8 同纪律）；watch 目标的创建/
       * 修改须带 confirmWatch 显式确认（G-60「创建/修改监视目标属
       * 要人确认的动作」在管理面的落点——无确认 409，不许静默
       * 落成）。②R-7 运行面——runs 视图（RB-05：聚合计数＋
       * origin/status/自动化/时间过滤；RB-06：来源标识经定义面
       * join，定义按记录所打版本优先取快照）；单条重跑（FM-13）
       * 只调 Router.rerun，全治理路径在 Router，本层只做归属校验
       * 与错误映射。 */
      /* —— 训练数据上传（T-71/M-11）：设备级同意＋出箱操作面。
       * 错误分码：同意关/被排除/未配置 intake 409、筛空 422（带
       * 脱敏报告）、形状坏 400。批次回执只给摘要投影。 —— */
      if (pathname === "/api/training-upload" || pathname.startsWith("/api/training-upload/")) {
        const tu = options.trainingUpload;
        if (!tu) return sendNotFound(res, pathname);
        const svc = tu.service;
        const tuFail = (error: unknown): true => {
          if (error instanceof TrainingUploadError) {
            const status =
              error.code === "empty-after-scrub" ? 422
              : error.code === "consent-off" || error.code === "bot-excluded" || error.code === "intake-not-configured" ? 409
              : 400;
            sendJson(res, status, { error: error.code, message: error.message });
          } else {
            sendJson(res, 500, { error: "training-upload-failed", message: error instanceof Error ? error.message : String(error) });
          }
          return true;
        };
        if (method === "GET" && pathname === "/api/training-upload") return sendJsonHandled(res, 200, { status: svc.status(), batches: svc.listBatches().map(trainingBatchView) });
        if (method === "POST" && pathname === "/api/training-upload/consent") {
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.enabled !== "boolean") return sendJsonHandled(res, 400, { error: "enabled-required" });
          svc.setEnabled(body.enabled);
          return sendJsonHandled(res, 200, { status: svc.status() });
        }
        if (method === "POST" && pathname === "/api/training-upload/exclusions") {
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.botId !== "string" || !body.botId || typeof body.excluded !== "boolean") return sendJsonHandled(res, 400, { error: "bot-exclusion-shape" });
          svc.setBotExcluded(body.botId, body.excluded);
          return sendJsonHandled(res, 200, { status: svc.status() });
        }
        if (method === "POST" && pathname === "/api/training-upload/shares") {
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          if (typeof body.botId !== "string" || typeof body.sessionId !== "string" || !Array.isArray(body.turns)) return sendJsonHandled(res, 400, { error: "share-shape" });
          try {
            const created = svc.createShare({
              botId: body.botId,
              sessionId: body.sessionId,
              turns: body.turns as TrainingTurn[],
            });
            sendJson(res, 201, {
              groupId: created.groupId,
              batchIds: created.batchIds,
              keptTurns: created.scrub.kept.length,
              droppedTurns: created.scrub.dropped.length,
              dropReasons: created.scrub.dropReasons,
              batches: svc.listBatches().filter((b) => created.batchIds.includes(b.id)).map(trainingBatchView),
            });
          } catch (error) {
            return tuFail(error);
          }
          return true;
        }
        if (method === "POST" && pathname === "/api/training-upload/deletion") {
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          try {
            await svc.requestDeletion({
              ...(typeof body.batchId === "string" && body.batchId ? { batchId: body.batchId } : {}),
              ...(body.all === true ? { all: true } : {}),
            });
            sendJson(res, 200, { status: svc.status() });
          } catch (error) {
            return tuFail(error);
          }
          return true;
        }
        const batchMatch = /^\/api\/training-upload\/batches\/([^/]+)\/(confirm|cancel|retry)$/.exec(pathname);
        if (method === "POST" && batchMatch) {
          const id = decodeURIComponent(batchMatch[1]!);
          const action = batchMatch[2]!;
          if (!svc.listBatches().some((b) => b.id === id || b.groupId === id)) return sendJsonHandled(res, 404, { error: "batch-not-found" });
          try {
            if (action === "cancel") {
              svc.cancel(id);
              sendJson(res, 200, { batches: svc.listBatches().map(trainingBatchView) });
            } else if (action === "confirm") {
              const body = (await readJsonBody(req)) as Record<string, unknown>;
              const done = await svc.confirmAndSend(id, { rememberBot: body.rememberBot === true });
              sendJson(res, 200, { batches: done.map(trainingBatchView) });
            } else {
              const done = await svc.retry(id);
              sendJson(res, 200, { batches: done.map(trainingBatchView) });
            }
          } catch (error) {
            return tuFail(error);
          }
          return true;
        }
        const discardMatch = /^\/api\/training-upload\/batches\/([^/]+)$/.exec(pathname);
        if (method === "DELETE" && discardMatch) {
          const id = decodeURIComponent(discardMatch[1]!);
          if (!svc.listBatches().some((b) => b.id === id || b.groupId === id)) return sendJsonHandled(res, 404, { error: "batch-not-found" });
          svc.discard(id);
          return sendJsonHandled(res, 200, { batches: svc.listBatches().map(trainingBatchView) });
        }
        return sendNotFound(res, pathname);
      }

      /* —— 设备名册（P-马15）：机主信任面。读面前先 sync 重折叠
       * （配对/吊销可能由同日志的其他进程落账）；吊销响亮分码：
       * 未知 404、已吊销 409，不静默成功。 —— */
      if (pathname === "/api/devices" || pathname.startsWith("/api/devices/")) {
        const devices = options.devices;
        if (!devices) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/devices") {
          devices.registry.sync();
          // 租户隔离纵深：托管 actor 只见自家设备（分级闸当前
          // 整组拒托管，此为闸放行后的第二道）；本机机主见全册。
          const visible = isHostedUserId(actor.userId)
            ? devices.registry.listForOwner(actor.userId!)
            : devices.registry.list();
          return sendJsonHandled(res, 200, { devices: visible.map(deviceView) });
        }
        const revokeMatch = /^\/api\/devices\/([^/]+)\/revoke$/.exec(pathname);
        if (method === "POST" && revokeMatch) {
          const id = decodeURIComponent(revokeMatch[1]!);
          devices.registry.sync();
          const existing = devices.registry.get(id);
          if (!existing || (isHostedUserId(actor.userId) && existing.ownerUserId !== actor.userId)) return sendJsonHandled(res, 404, { error: "device-not-found" });
          if (existing.status === "revoked") return sendJsonHandled(res, 409, { error: "device-already-revoked" });
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const reason =
            typeof body.reason === "string" && body.reason ? body.reason.slice(0, 200) : undefined;
          const record =
            reason !== undefined
              ? devices.registry.recordRevoked(id, reason)
              : devices.registry.recordRevoked(id);
          return sendJsonHandled(res, 200, { device: deviceView(record) });
        }
        return sendNotFound(res, pathname);
      }

      if (pathname === "/api/personal" || pathname.startsWith("/api/personal/")) { /* loopcont37 */
        const personal = options.personal;
        if (!personal) return sendNotFound(res, pathname);
        /* loopcont44: PUT/PATCH reminder/todo updates carry a body too. */
        const body = (method === "POST" || method === "PUT" || method === "PATCH")
          ? await readJsonBody(req) : {};
        const result = await handlePersonalFace(
          personal.store, method, pathname, url, body, actor, isHostedUserId(actor.userId),
          personal.figmaPat44,
        );
        if (result) { sendJson(res, result.status, result.json); return true; }
        return sendNotFound(res, pathname);
      }

      if (pathname === "/api/automations" || pathname.startsWith("/api/automations/")) {
        const auto = options.automations;
        if (!auto) return sendNotFound(res, pathname);
        // 停托管批：解析可选 modelCred（对象＝注入/轮换，null＝
        // 清除，缺省＝不动）。非法整请求 400 model-cred-invalid，
        // 先于任何 store 副作用；未装配登记口同样响亮拒绝。
        const parseAutomationCred = (
          body: Record<string, unknown>,
        ): { ok: true; cred: RunModelCred | null | undefined } | { ok: false } => {
          if (body.modelCred === undefined) return { ok: true, cred: undefined };
          if (!auto.creds) {
            sendJson(res, 400, { error: "automation-cred-unavailable" });
            return { ok: false };
          }
          if (body.modelCred === null) return { ok: true, cred: null };
          const verdict = validateModelCred(body.modelCred);
          if (!verdict.ok) {
            sendJson(res, 400, { error: verdict.code, issues: verdict.issues });
            return { ok: false };
          }
          return { ok: true, cred: verdict.cred };
        };
        const automationViewWithCred = (record: AutomationRecord): Record<string, unknown> => ({
          ...automationView(record),
          ...(auto.creds ? { credConfigured: auto.creds.configured(record.id) } : {}),
        });
        // M-05 托管分支标记（2026-11-21）：分级闸只放行 POST/GET
        // 本体与 DELETE 单件到此，归属在此逐端点收口——POST 强
        // 制票据 botId、GET 只回自家、DELETE 非本人按不存在。
        // T-216 补：PATCH 单件（启停）同经分级闸放行、同样在此
        // 按非本人不存在收口。
        const hostedAuto = isHostedUserId(actor.userId) ? actor : undefined;
        const ownAutoIds = hostedAuto
          ? new Set(auto.store.list().filter((a) => a.botId === hostedAuto.botId).map((a) => a.id))
          : new Set<string>();
        if (method === "GET" && pathname === "/api/automations") {
          const filterOrigin = url.searchParams.get("origin");
          const filterStatus = url.searchParams.get("status");
          const filterAutomationId = url.searchParams.get("automationId");
          const sinceParam = url.searchParams.get("since");
          const untilParam = url.searchParams.get("until");
          const since = sinceParam === null ? null : Number(sinceParam);
          const until = untilParam === null ? null : Number(untilParam);
          const limitRaw = Number(url.searchParams.get("limit"));
          const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.trunc(limitRaw), 1000) : 200;
          const runsAll = arrayReverse(auto.router
            .listRecords({
              ...(filterAutomationId ? { automationId: filterAutomationId } : {}),
              ...(filterStatus ? { decision: filterStatus as RouterRecord["decision"] } : {}),
            })
            .filter((record) => !filterOrigin || record.origin === filterOrigin)
            .filter((record) => since === null || !Number.isFinite(since) || record.at >= since)
            .filter((record) => until === null || !Number.isFinite(until) || record.at <= until));
          // M-05：托管只见自家 automation 的裁决记录（汇总随之为
          // 自家口径）；本地路径不经过滤，行为逐字不变。
          const visibleRuns = hostedAuto
            ? runsAll.filter(
                (record) => record.automationId !== undefined && ownAutoIds.has(record.automationId),
              )
            : runsAll;
          const byDecision: Record<string, number> = {};
          const byOrigin: Record<string, number> = {};
          for (const record of visibleRuns) {
            byDecision[record.decision] = (byDecision[record.decision] ?? 0) + 1;
            byOrigin[record.origin] = (byOrigin[record.origin] ?? 0) + 1;
          }
          const runs = visibleRuns.slice(0, limit).map((record) => {
            // 来源 join 的定义解析：记录打了版本 → 先取当时快照
            // （标签是「触发当时哪个目标」）；快照已淘汰再回现行。
            const definition = record.automationId
              ? (record.definitionVersion !== undefined
                  ? (auto.store.snapshotOf(record.automationId, record.definitionVersion) ??
                    auto.store.get(record.automationId))
                  : auto.store.get(record.automationId))
              : undefined;
            return {
              ...record,
              ...(definition ? { automationName: definition.name } : {}),
              sourceLabel: automationSourceLabel(record, definition),
            };
          });
          return sendJsonHandled(res, 200, {
            automations: (hostedAuto
              ? auto.store.list().filter((a) => a.botId === hostedAuto.botId)
              : auto.store.list()
            ).map(automationViewWithCred),
            // 全局聚合键是跨租户事实：托管响应整键不回（M-05）。
            ...(hostedAuto
              ? {}
              : {
                  watchStats: auto.router.snapshotStore.allStats(),
                  pendingPreapprovals: auto.router.pendingPreapprovals(),
                }),
            records: arrayReverse((hostedAuto
              ? auto.router
                  .listRecords()
                  .filter((r) => r.automationId !== undefined && ownAutoIds.has(r.automationId))
              : auto.router.listRecords()
            )
              .slice(-100)),
            runs,
            runsSummary: { total: visibleRuns.length, byDecision, byOrigin },
          });
        }
        const confirmMatch = /^\/api\/automations\/([^/]+)\/confirm-preapproval$/.exec(pathname);
        if (method === "POST" && confirmMatch) {
          const confirmed = auto.router.confirmPreapproval(
            decodeURIComponent(confirmMatch[1]!),
            Date.now(),
          );
          if (!confirmed) return sendJsonHandled(res, 409, { error: "preapproval-not-pending" });
          return sendJsonHandled(res, 200, { confirmed: true });
        }
        /* Webhook 入站口（T-84 第二波批二十九，W2-29）：外部系统
         * （CI/监控/第三方回调）带密钥 POST 进来，事件经
         * Router.ingest 走全治理（合并/预过滤/目标判噪/限额/
         * 审批），不新开旁路。校验顺序冻结（404 同形靠它成立）：
         * id 存在 → webhook 触发 → enabled → 已配密钥，四步任一
         * 不过一律 404 不可区分；密钥比对走 SHA-256 现算＋
         * timingSafeEqual，错/缺头 401；载荷非法 400。语义：密钥
         * 绑在具名自动化上作入站凭据，事件进该 bot 的渠道流、
         * 匹配仍按 bot 内全部 webhook 型自动化（与邮件渠道同
         * 语义）。本端点在 /api/automations 段内，托管形态下先
         * 过 resolveRequestActor 票据门，无票请求到不了这里、
         * 不为 webhook 另开口（protocol §42）。 */
        const hookMatch = /^\/api\/automations\/([^/]+)\/hook$/.exec(pathname);
        if (method === "POST" && hookMatch) {
          const target = auto.store.get(decodeURIComponent(hookMatch[1]!));
          if (!target || target.trigger.type !== "webhook" || !target.enabled || !target.hookSecretHash) return sendJsonHandled(res, 404, { error: "not-found" });
          const presented = req.headers["x-bw-hook-secret"];
          const presentedText = typeof presented === "string" ? presented : "";
          const presentedHash = Buffer.from(hashHookSecret(presentedText), "hex");
          const storedHash = Buffer.from(target.hookSecretHash, "hex");
          if (
            !presentedText ||
            presentedHash.length !== storedHash.length ||
            !timingSafeEqual(presentedHash, storedHash)
          ) {
            return sendJsonHandled(res, 401, { error: "hook-unauthorized" });
          }
          const body = await readJsonBody(req);
          const text = typeof body.text === "string" ? body.text : "";
          if (!text.trim() || text.length > 20_000) return sendJsonHandled(res, 400, { error: "invalid-hook-payload" });
          const eventId = `hook-${randomBytes(6).toString("hex")}`;
          auto.router.ingest({
            id: eventId,
            source: "webhook",
            botId: target.botId,
            userId: target.userId,
            ...(typeof body.from === "string" && body.from ? { from: body.from.slice(0, 500) } : {}),
            ...(typeof body.subject === "string" && body.subject
              ? { subject: body.subject.slice(0, 500) }
              : {}),
            text,
            at: Date.now(),
            ref: `hook:${target.id}`,
          });
          return sendJsonHandled(res, 202, { accepted: true, eventId });
        }
        if (method === "POST" && pathname === "/api/automations") {
          const body = await readJsonBody(req);
          const name = typeof body.name === "string" ? body.name.trim() : "";
          const prompt = typeof body.prompt === "string" ? body.prompt : "";
          if (!name || !prompt.trim()) return sendJsonHandled(res, 400, { error: "invalid-automation" });
          // W2-29 两字段的形态门：present 但非字符串先于 store 校验
          // 响亮 400（store 只收字符串口径，映射见 automationStoreErrorStatus）。
          if (body.goal !== undefined && typeof body.goal !== "string") return sendJsonHandled(res, 400, { error: "invalid-goal" });
          if (body.hookSecret !== undefined && typeof body.hookSecret !== "string") return sendJsonHandled(res, 400, { error: "invalid-hook-secret" });
          // 推演预算（T-234 D5）：受理面按主体档位下发随记录保存；
          // 非法响亮 400，不静默降级缺省。
          const deductionBudget =
            body.deductionBudget !== undefined
              ? sanitizeDeductionBudget(body.deductionBudget)
              : undefined;
          if (body.deductionBudget !== undefined && !deductionBudget) return sendJsonHandled(res, 400, { error: "invalid-deduction-budget" });
          // 机读标签（T-216）：非字符串或不合正则一律 400 invalid-tag。
          if (
            body.tag !== undefined &&
            (typeof body.tag !== "string" || !AUTOMATION_TAG_RE.test(body.tag))
          ) {
            return sendJsonHandled(res, 400, { error: "invalid-tag" });
          }
          const triggerError = automationTriggerError(
            body.trigger,
            auto.store.limitValues.minWatchIntervalMinutes,
          );
          if (triggerError) return sendJsonHandled(res, 400, { error: triggerError });
          const credParse = parseAutomationCred(body);
          if (!credParse.ok) return true;
          const trigger = body.trigger as AutomationTrigger;
          if (trigger.type === "watch" && body.confirmWatch !== true) return sendJsonHandled(res, 409, { error: "watch-confirmation-required" });
          try {
            const created = auto.store.create({
              id: `auto-${randomBytes(6).toString("hex")}`,
              // 身份覆写纪律：userId 只取装配 actor，请求体自报不生效。
              userId: actor.userId ?? "web",
              // M-05：托管创建强制票据 botId——请求体自报的 botId
              // 对托管不采信（本地路径口径不变）。
              botId: hostedAuto
                ? (hostedAuto.botId as string)
                : typeof body.botId === "string" && body.botId
                  ? body.botId
                  : (actor.botId ?? "web"),
              name,
              prompt,
              trigger,
              enabled: body.enabled !== false,
              requiresApproval: body.requiresApproval === true,
              // W2-29：判噪目标与入站密钥明文透传 store 单一关口收敛。
              ...(typeof body.goal === "string" ? { goal: body.goal } : {}),
              ...(typeof body.hookSecret === "string" ? { hookSecret: body.hookSecret } : {}),
              // 机读标签（T-216）：已过上方形态门，合法才透传 store。
              ...(typeof body.tag === "string" ? { tag: body.tag } : {}),
              ...(deductionBudget ? { deductionBudget } : {}),
            });
            if (credParse.cred !== undefined) auto.creds?.register(created.id, credParse.cred);
            sendJson(res, 200, { automation: automationViewWithCred(created) });
          } catch (error) {
            const mapped = automationStoreErrorStatus(error as Error);
            sendJson(res, mapped.status, { error: mapped.code, message: (error as Error).message });
          }
          return true;
        }
        const rerunMatch = /^\/api\/automations\/([^/]+)\/rerun$/.exec(pathname);
        if (method === "POST" && rerunMatch) {
          const automationId = decodeURIComponent(rerunMatch[1]!);
          const body = await readJsonBody(req);
          if (typeof body.recordId !== "string" || !body.recordId) return sendJsonHandled(res, 400, { error: "record-id-required" });
          if (body.bind !== "original" && body.bind !== "current") return sendJsonHandled(res, 400, { error: "invalid-bind" });
          // 归属校验：记录必须属于路径上的这条自动化，别人的记录
          // 在此路径按不存在处理（不泄露、不代跑）。
          const owned = auto.router
            .listRecords({ automationId })
            .some((record) => record.id === body.recordId);
          if (!owned) return sendJsonHandled(res, 404, { error: "unknown-record" });
          const result = auto.router.rerun(body.recordId, body.bind, Date.now());
          if (!result.ok) {
            const status =
              result.code === "unknown-record"
                ? 404
                : result.code === "record-not-rerunnable"
                  ? 400
                  : 409;
            return sendJsonHandled(res, status, { error: result.code });
          }
          return sendJsonHandled(res, 200, { rerun: true });
        }
        /* 一键修复（T-84 第二波批九，W2-09）：只执行记录落账诊
         * 断（RouterRecord.diagnosis）开出的可逆动作——服务端按
         * 记录重验动作在册，客户端不许自 invent；无诊断的记录
         * 不现场补算（diagnosis-unavailable，R-3）。执行全走既
         * 有可逆面：rerun-* 走 Router.rerun 全治理路径、
         * enable-automation 走 AutomationStore.update 单一关
         * 口。本端点在 /api/automations 段内，托管分级与整组同
         * 命运（分发前闸 404），不新增托管面。 */
        const repairMatch = /^\/api\/automations\/([^/]+)\/repair$/.exec(pathname);
        if (method === "POST" && repairMatch) {
          const automationId = decodeURIComponent(repairMatch[1]!);
          const body = await readJsonBody(req);
          if (typeof body.recordId !== "string" || !body.recordId) return sendJsonHandled(res, 400, { error: "record-id-required" });
          if (
            body.action !== "rerun-original" &&
            body.action !== "rerun-current" &&
            body.action !== "enable-automation"
          ) {
            return sendJsonHandled(res, 400, { error: "invalid-repair-action" });
          }
          const action = body.action as "rerun-original" | "rerun-current" | "enable-automation";
          const target = auto.router
            .listRecords({ automationId })
            .find((record) => record.id === body.recordId);
          if (!target) return sendJsonHandled(res, 404, { error: "unknown-record" });
          if (!target.diagnosis) return sendJsonHandled(res, 409, { error: "diagnosis-unavailable" });
          if (!target.diagnosis.repairs.includes(action)) return sendJsonHandled(res, 409, { error: "repair-not-offered" });
          if (action === "enable-automation") {
            const current = auto.store.get(automationId);
            if (!current) return sendJsonHandled(res, 404, { error: "unknown-automation" });
            if (current.enabled) return sendJsonHandled(res, 409, { error: "repair-not-applicable" });
            try {
              auto.store.update(automationId, { enabled: true });
            } catch (error) {
              const mapped = automationStoreErrorStatus(error as Error);
              return sendJsonHandled(res, mapped.status, { error: mapped.code, message: (error as Error).message });
            }
            return sendJsonHandled(res, 200, { repaired: true, action });
          }
          const result = auto.router.rerun(
            body.recordId,
            action === "rerun-original" ? "original" : "current",
            Date.now(),
          );
          if (!result.ok) {
            const status =
              result.code === "unknown-record"
                ? 404
                : result.code === "record-not-rerunnable"
                  ? 400
                  : 409;
            return sendJsonHandled(res, status, { error: result.code });
          }
          return sendJsonHandled(res, 200, { repaired: true, action });
        }
        const oneMatch = /^\/api\/automations\/([^/]+)$/.exec(pathname);
        if (oneMatch && method === "GET") {
          const id = decodeURIComponent(oneMatch[1]!);
          const found = auto.store.get(id);
          if (!found) return sendJsonHandled(res, 404, { error: "unknown-automation" });
          return sendJsonHandled(res, 200, {
            automation: automationViewWithCred(found),
            watchStats: auto.router.snapshotStore.stats(id),
          });
        }
        if (oneMatch && method === "PATCH") {
          const id = decodeURIComponent(oneMatch[1]!);
          const existing = auto.store.get(id);
          // M-05/T-216：托管改非本人 automation 按不存在处理，
          // 与 DELETE 同口径（PATCH 经分级闸放行后在此收口）。
          if (!existing || (hostedAuto && existing.botId !== hostedAuto.botId)) return sendJsonHandled(res, 404, { error: "unknown-automation" });
          const body = await readJsonBody(req);
          if (body.goal !== undefined && typeof body.goal !== "string") return sendJsonHandled(res, 400, { error: "invalid-goal" });
          if (body.hookSecret !== undefined && typeof body.hookSecret !== "string") return sendJsonHandled(res, 400, { error: "invalid-hook-secret" });
          const credParse = parseAutomationCred(body);
          if (!credParse.ok) return true;
          const patch: Partial<
            Pick<AutomationRecord, "name" | "prompt" | "trigger" | "enabled" | "requiresApproval" | "goal" | "deductionBudget">
          > & { hookSecret?: string } = {};
          if (body.deductionBudget !== undefined) {
            const refreshed = sanitizeDeductionBudget(body.deductionBudget);
            if (!refreshed) return sendJsonHandled(res, 400, { error: "invalid-deduction-budget" });
            patch.deductionBudget = refreshed;
          }
          if (typeof body.name === "string") {
            if (!body.name.trim()) return sendJsonHandled(res, 400, { error: "invalid-automation" });
            patch.name = body.name.trim();
          }
          if (typeof body.prompt === "string") {
            if (!body.prompt.trim()) return sendJsonHandled(res, 400, { error: "invalid-automation" });
            patch.prompt = body.prompt;
          }
          if (body.trigger !== undefined) {
            const triggerError = automationTriggerError(
              body.trigger,
              auto.store.limitValues.minWatchIntervalMinutes,
            );
            if (triggerError) return sendJsonHandled(res, 400, { error: triggerError });
            patch.trigger = body.trigger as AutomationTrigger;
          }
          if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
          if (typeof body.requiresApproval === "boolean") patch.requiresApproval = body.requiresApproval;
          // W2-29：goal 透传（""＝清除，store 收敛）；hookSecret 透传
          // 明文（新值＝轮换、""＝清除、缺省＝不动，store 内哈希）。
          if (typeof body.goal === "string") patch.goal = body.goal;
          if (typeof body.hookSecret === "string") patch.hookSecret = body.hookSecret;
          // G-60 确认门：结果是 watch 型且触发（目标）与现行不同
          // ——即监视目标被新建/改动——须带显式确认。比较走序列化
          // 串：键序差异只会多要一次确认（fail-safe 方向），不会漏。
          const nextTrigger = patch.trigger ?? existing.trigger;
          const triggerChanged =
            patch.trigger !== undefined &&
            JSON.stringify(patch.trigger) !== JSON.stringify(existing.trigger);
          if (nextTrigger.type === "watch" && triggerChanged && body.confirmWatch !== true) return sendJsonHandled(res, 409, { error: "watch-confirmation-required" });
          try {
            const updated = auto.store.update(id, patch);
            if (credParse.cred !== undefined) auto.creds?.register(id, credParse.cred);
            sendJson(res, 200, { automation: automationViewWithCred(updated) });
          } catch (error) {
            const mapped = automationStoreErrorStatus(error as Error);
            sendJson(res, mapped.status, { error: mapped.code, message: (error as Error).message });
          }
          return true;
        }
        if (oneMatch && method === "DELETE") {
          const id = decodeURIComponent(oneMatch[1]!);
          const existingAuto = auto.store.get(id);
          // M-05：托管删非本人 automation 按不存在处理（不泄露
          // 他人定义存在性），与名单窄口同口径。
          if (!existingAuto || (hostedAuto && existingAuto.botId !== hostedAuto.botId)) return sendJsonHandled(res, 404, { error: "unknown-automation" });
          auto.store.remove(id);
          auto.creds?.register(id, null);
          // 监视快照随定义同生共死：定义删除即清基线与计数，
          // 不留孤儿快照（WatchSnapshotStore.forget 的装配口）。
          auto.router.snapshotStore.forget(id);
          return sendJsonHandled(res, 200, { removed: true });
        }
        return sendNotFound(res, pathname);
      }

      /* ————————————————— outbox 跨进程投递面（M-05，2026-11-21） —————————————————
       * 外部渠道（externalChannels，如 telegram）的待投递由跨进
       * 程消费者领取投递：GET /api/outbox/pending 领取（claim，
       * 只回遮盖版）、POST /api/outbox/:id/ack 回执落定。bot 作
       * 用域双复核：claim 只取 actor.botId 名下（不读查询参数的
       * botId）、ack 经 OutboxService 按归属判 not-found；actor
       * 无 botId（本地装配未钉 bot 时）响亮 400，不静默回空。未
       * 注入整组 404，与各组同口径。 */
      if (pathname === "/api/outbox" || pathname.startsWith("/api/outbox/")) {
        const outboxFace = options.outbox;
        if (!outboxFace) return sendNotFound(res, pathname);
        if (method === "GET" && pathname === "/api/outbox/pending") {
          if (!actor.botId) return sendJsonHandled(res, 400, { error: "bot-scope-required" });
          const limitRaw = Number(url.searchParams.get("limit"));
          const items = outboxFace.service.claimPending({
            botId: actor.botId,
            ...(Number.isFinite(limitRaw) && limitRaw > 0 ? { limit: Math.trunc(limitRaw) } : {}),
          });
          return sendJsonHandled(res, 200, { items });
        }
        const ackMatch = /^\/api\/outbox\/([^/]+)\/ack$/.exec(pathname);
        if (method === "POST" && ackMatch) {
          if (!actor.botId) return sendJsonHandled(res, 400, { error: "bot-scope-required" });
          const body = await readJsonBody(req);
          if (typeof body.ok !== "boolean") return sendJsonHandled(res, 400, { error: "invalid-ack" });
          const outcome = body.ok
            ? {
                ok: true as const,
                ...(typeof body.remoteId === "string" && body.remoteId ? { remoteId: body.remoteId } : {}),
              }
            : {
                ok: false as const,
                code: typeof body.code === "string" && body.code ? body.code : "send-failed",
                disposition: (body.disposition === "permanent" ? "permanent" : "retryable") as
                  | "retryable"
                  | "permanent",
              };
          const result = outboxFace.service.ackClaimed(
            decodeURIComponent(ackMatch[1]!),
            actor.botId,
            outcome,
          );
          if (!result.ok) return sendJsonHandled(res, result.code === "not-found" ? 404 : 409, { error: result.code });
          return sendJsonHandled(res, 200, { acked: true, status: result.status });
        }
        return sendNotFound(res, pathname);
      }

      return false;
    } catch (error) {
      if (error instanceof ProviderConfigError) {
        const status =
          error.code === "unknown-instance" || error.code === "unknown-catalog"
            ? 404
            : error.code === "vault-unavailable"
              ? 409
              : 400;
        return sendJsonHandled(res, status, { error: error.code, message: error.message });
      }
      if (error instanceof TrustError) {
        const status =
          error.code === "unknown-proposal"
            ? 404
            : error.code === "proposal-not-pending" ||
                error.code === "proposal-expired" ||
                error.code === "already-frozen" ||
                error.code === "not-frozen"
              ? 409
              : 400;
        return sendJsonHandled(res, status, { error: error.code, message: error.message });
      }
      if (error instanceof ApprovalListError) {
        const status = error.code === "unknown-rule" ? 404 : 400;
        return sendJsonHandled(res, status, { error: error.code, message: error.message });
      }
      if (error instanceof Error && error.message === "body-too-large") return sendJsonHandled(res, 413, { error: "body-too-large" });
      if (error instanceof SyntaxError) return sendJsonHandled(res, 400, { error: "invalid-json" });
      throw error;
    }
  };
}

/** 分项连通性测试：端点可达/模型清单/对话 ping 三段分开报。 */
async function runConnectionTest(input: {
  baseUrl: string;
  apiKey?: string;
  pingModel?: string;
  fetchImpl?: typeof fetch;
}): Promise<Record<string, unknown>> {
  const first = await testProviderConnection({
    baseUrl: input.baseUrl,
    ...(input.apiKey ? { apiKey: input.apiKey } : {}),
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  if (!first.ok) {
    return {
      ok: false,
      endpoint: { ok: false, error: first.error, code: first.code, latencyMs: first.latencyMs },
      models: { ok: false, count: 0, sample: [] },
      chat: { ok: false, skipped: true },
    };
  }
  const models = { ok: true, count: first.models.length, sample: first.models.slice(0, 50) };
  const modelMetadata = first.modelMetadata;
  if (!input.pingModel) {
    return {
      ok: true,
      endpoint: { ok: true, latencyMs: first.latencyMs },
      models,
      ...(modelMetadata ? { modelMetadata } : {}),
      chat: { ok: false, skipped: true },
    };
  }
  const pinged = await testProviderConnection({
    baseUrl: input.baseUrl,
    ...(input.apiKey ? { apiKey: input.apiKey } : {}),
    pingModel: input.pingModel,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  return {
    ok: pinged.ok,
    endpoint: { ok: true, latencyMs: first.latencyMs },
    models,
    ...(modelMetadata ? { modelMetadata } : {}),
    chat: pinged.ok
      ? { ok: true, skipped: false, latencyMs: pinged.latencyMs }
      : { ok: false, skipped: false, error: pinged.error, code: pinged.code },
  };
}
