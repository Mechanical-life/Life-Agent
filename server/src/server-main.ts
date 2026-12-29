// 进程入口（批 5）：协议服务器——PWA 壳＋AG-UI 事件 SSE＋会话/run/
// 中断/状态 API。装配：事件日志＋模型接入＋自研网关＋工具体系＋协议层
// 全部经批 1 能力缝挂载；模型引擎经 env 选定（AF_VENDOR/AF_TRACK/
// AF_MODEL），未配置时服务照常启动但 run 请求 fail-closed 回 503。
// 环境变量：AF_DATA_DIR（默认 data）、AF_WORKSPACE（默认 workspace）
// ——两者在入口处一律 resolve() 成绝对路径（相对值按进程 CWD 解读）
// 再交给下游：WorkspaceGuard 只收绝对根，相对路径直传必崩（T-67）；
// AF_PORT（默认 8787）、AF_HOST（默认 127.0.0.1）、
// AF_APPROVAL_TIMEOUT_MS（默认 1800000＝30 分钟，T-84 批三放长）、AF_MEMORY_MODEL（抽取/整合模型，
// 缺省同主模型）、AF_EMBED_MODEL＋AF_EMBED_DIM（本地 Ollama 嵌入）、
// AF_MEMORY_CONSOLIDATE_MS（定时整合间隔，0＝关）、
// AF_UNATTENDED_DECLARATIONS（无人值守分级声明 JSON 数组，缺省空表）、
// AF_ROUTER_TICK_MS（Router 调度 tick 间隔，默认 30000）、
// AF_HOSTED_TICKET_KEY（T-108 批三十：托管票据 HMAC 密钥，与 sites
// 网关签发侧同值；设了才开逐请求验票，托管 actor＝bw:<uid>，
// 工作区按 tenants/<botId> 分根；不设＝纯本地自用形态）。
// AF_HOSTED_APPROVAL_TIMEOUT_MS（批三十三：托管形态审批等待窗，
// 缺省 1800000＝30 分钟（T-84 批三放长）；只对托管 actor 的审批
// 生效，本地形态仍走 AF_APPROVAL_TIMEOUT_MS／1800000 缺省链；
// 写错的值响亮报错回落缺省）。
// 批二十四接线面：AF_BOT_MAIL_DOMAIN（bot 邮箱域，缺省 bots.local
// 占位）、AF_ROUTER_PREFILTER_RULES（预过滤运营规则 JSON，缺省无
// 规则）、AF_ROUTER_JUDGE_MODEL（预过滤轻量判定模型，缺省同
// AF_MEMORY_MODEL 再缺省同主模型）、AF_ACCESS_ALLOWED_HOSTS（出网
// 白名单 env 追加面，逗号分隔）、AF_SOURCE_PIN_RECHECK_MS（钉源
// 周期复核间隔，缺省 6 小时，0＝关）、AF_SOURCE_PIN_GITHUB_API
// （钉源拉取的 GitHub API 基址，缺省官方）、
// AF_OPENROUTER_RECONCILE_MS（OpenRouter 对账间隔，缺省 6 小时，
// 0＝关）、AF_OPENROUTER_KEY_URL（对账 /key 端点，缺省官方）。
// Prompt Sift 合规面（2026-12-02）：AF_WAFFO_MERCHANT_ID＋
// AF_WAFFO_PRIVATE_KEY（Waffo 商户凭据，与站点 HQ 同一把；两件齐
// 备才启用生成前内容安全筛查，缺任一不接）、AF_PROMPT_SIFT_SEMANTIC
// （off/shadow/enforce，缺省 enforce）、AF_WAFFO_API_BASE（端点基
// 址，缺省 https://api.waffo.ai）。
// 批四十六接线面：AF_YTDLP_PATH（辅助模块 F2 外部件 yt-dlp 的命令
// 路径，缺省命令名 yt-dlp 走 PATH 探测；yt-dlp 不随包分发、用户
// 本机自备）、AF_YTDLP_SHA256（可选摘要钉，配了则探测不符响亮
// 拒用）。
// 特色批七接线面：AF_WHISPER_PATH（whisper-cli 命令名或路径，缺
// 省 whisper-cli 走 PATH 探测）、AF_WHISPER_MODEL（ggml 模型文件
// 路径，未配即听写未就绪；whisper 与模型均不随包分发、部署环境
// 自备）、AF_WHISPER_LANG（缺省转写语言，请求侧优先）、
// AF_WHISPER_VAD_MODEL（可选 VAD 模型，配了启用 --vad 抑制静音
// 幻觉）、AF_WHISPER_TIMEOUT_MS（单次转写超时，缺省 120000、硬
// 顶 600000）、AF_FFMPEG_PATH（非 WAV 音频的转换器，缺省不配＝
// 非 WAV 输入如实拒绝）。
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { planEffectOf } from "./kernel/loop/plan.js";
import { createPromptSiftGate } from "./kernel/loop/prompt-sift.js";
import {
  CapabilityRegistry,
  REGISTRY_SEED,
  createAllAdapters,
  fetchTransport,
  repairTransport,
  DomainAllowlist,
  guardTransport,
  registryAllowlistEntries,
  KeyQuotaLedger,
  OpenRouterKeyReconciler,
  OpenRouterReconcileAuthLatch,
  createOpenRouterKeyInfoFetcher,
  isPlausibleOpenRouterKey,
  keyFingerprint,
  countApiKeys,
  resolveApiKey,
  safeHost,
  VENDOR_SPECS,
  modelCredChainEntry,
  modelCredModelKey,
  mcpServersFingerprint,
  type RunMcpServersPayload,
  type RunModelCred,
  type VendorAdapter,
} from "./access/index.js";
import {
  PersistentVault,
  ProviderConfigService,
} from "./access/index.js";
import { createProviderLogoStore } from "./access/provider-logo.js";
import { ensureCapabilityEvidence, peekCapabilityForm48, registerEditBenchEvidence } from "./access/capability-runtime.js";
import { parseModelKey } from "./access/model-key.js";
import { getProviderCatalogEntry } from "./access/catalog-data.js";
import type { ExecutionForm } from "./access/execution-form.js";
import { runWithCredEndpoints } from "./access/domain-allowlist.js";
import { gatewayPlugin } from "./gateway/plugin.js";
import { FilePlatformKv } from "./gateway/platform.js";
import { type ChainEntry } from "./gateway/gateway.js";
import { modelAccessPlugin } from "./access/index.js";
import { createSitesEntitlementRefresher } from "./plugins/entitlement-refresh.js";
import { generateSignerKeyPair, signManifest, type TrustList } from "./plugins/signature.js";
import { pluginsPlugin } from "./plugins/plugin.js";
import {
  LlmBlockConsolidator,
  LlmConsolidationJudge,
  LlmFactExtractor,
  OllamaEmbeddingProvider,
  memoryPlugin,
  USER_PROFILE_LABEL,
  type MemoryService,
} from "./memory/index.js";
import { createCorrectionSink301 } from "./kernel/loop/correction.js"; /* loop301 纠正三落点 */
import { EGRESS_LOG_SESSION, normalizeEgressHost } from "./kernel/egress.js";
import { EventLog } from "./kernel/event-log.js";
import { EventTypes, type ActorRef } from "./kernel/events.js";
import { Host } from "./kernel/host.js";
import { JobRegistry } from "./kernel/jobs.js";
import { Scheduler } from "./kernel/scheduler.js";
import { ScheduleFireStats, scheduleLogRecorder } from "./kernel/schedule-fire-stats.js";
import { Prefilter, type PrefilterRules } from "./kernel/prefilter.js";
import { createModelPrefilterJudge } from "./kernel/prefilter-judge.js";
import { createModelGoalJudge } from "./kernel/goal-judge.js";
import {
  SourcePinRechecker,
  createGithubHeadFetcher,
  type SourcePinRecheckTarget,
} from "./kernel/source-pin-recheck.js";
import { type DeductionBudget } from "./kernel/loop/deduction.js";
import {
  ANSWER_CACHE_DEFAULT_TTL_MS,
  AnswerCacheStore,
  answerCacheContextPrint,
  answerCacheKey,
  answerCacheOwnerHash,
  answerCacheProfileDigest,
  answerCacheScopeHash,
  clampAnswerCacheTtlHours,
  normalizeQuestion,
  sha256Hex,
  type AnswerCacheLookupInput,
  type AnswerCacheProvider,
  type AnswerCacheScope,
} from "./kernel/loop/answer-cache.js";
import { AgentLoop } from "./kernel/loop/agent-loop.js";
import { DelegationView, InMemoryDelegationRecordSource } from "./kernel/delegation-view.js";
import {
  EMOTION_PLUGIN_ID,
  EmotionEngine,
  emotionPluginManifest,
  resolveEmotionSettings,
} from "./kernel/loop/emotion.js";
import { GatewayModelEngine } from "./kernel/loop/gateway-engine.js";
import { IntentStructurer, createEngineIntentModel, type IntentHabitPorts } from "./kernel/loop/intent.js";
import { PromptVersionStore } from "./kernel/loop/prompt-versions.js";
import {
  ActionLedger,
  ApprovalGuard,
  ApprovalListService,
  ApprovalPushNotifier,
  AssemblyService,
  DispatchLineageProvider,
  DelegationGateService,
  PreReviewService,
  TaskClassGrantService,
  ProtocolStore,
  ToolInvocationService,
  PushService,
  PushSubscriptionStore,
  ReviewNoteStore,
  TrustService,
  createProtocolServer,
  createRunChecklistProvider,
  isHostedIdSegment,
  isHostedUserId,
  isMarathonShadowSessionId,
  isValidRiskClass,
  loadOrCreateVapidKeys,
  protocolPlugin,
  pushActorKey,
  registerRenderTool,
  type ExternalToolDeclaration,
  type RunAccountRosterEntry,
} from "./protocol/index.js";
import { AutomationStore, WatchSnapshotStore } from "./kernel/automations.js";
import { ChannelBindingStore, OutboxService, OutboxStore } from "./kernel/outbox.js";
import { InboxStore } from "./kernel/inbox.js";
import { Router, createLocalWatchProbe, type RouterDispatchFn } from "./kernel/router.js";
import { createSandboxWatchProbe } from "./kernel/watch-probe.js";
import { TeamDispatcher } from "./kernel/team-dispatch.js";
import {
  PersistentDispatchRuntime,
  DispatchTaskNotFoundError,
  ExternalAgentRegistry,
  dispatchExecutorOf,
  type DispatchRunner,
  type DispatchTaskStore,
} from "./dispatch/index.js";
import { OutputShaper } from "./tools/output.js";
import { OutputVault } from "./tools/output-vault.js";
import { createFetchOsintProbe, registerOsintTool } from "./tools/osint.js";
import { createMcpToolsChangedHandler } from "./tools/mcp-change-handler.js";
import { SessionTaskLists, registerUpdateTasksTool } from "./tools/tasks.js";
import { registerAskTeammateTool } from "./tools/team.js";
import { registerDelegateTools } from "./tools/team-delegate.js";
import { registerGoalTools } from "./tools/goals.js";
import { registerImageGenTools, imageGenConfigFromEnv } from "./tools/image-gen.js";
import { registerChoiceTool, registerAskUserTool } from "./tools/choice.js";
import { registerPluginMarketTools } from "./tools/plugin-market.js";
import { registerPeerFetchTool } from "./tools/peer-fetch.js";
import { registerEyeTools } from "./tools/eye.js";
import { registerSpeakTool } from "./tools/speak.js";
import { registerPresentCardTool } from "./tools/present-card.js";
import { registerPhoneTools } from "./tools/phone.js";
import { registerShopProductsTool } from "./tools/shop.js";
import { registerTrendHotTool } from "./tools/trend-hot.js";
import { registerDownloadLinkTool } from "./tools/download-link.js";
import { registerExtAppsTools } from "./tools/ext-apps.js";
import { PersonalStore, registerPersonalTools, personalUserKey /* loopcont38 */ } from "./tools/personal.js";
import { toolsPlugin } from "./tools/plugin.js";
import { decideViaLoopApprover } from "./tools/pipeline.js"; /* D89 */
import { setHookRuleProvider } from "./kernel/hooks38.js"; /* loopcont38 */
import type { OsintSiteEntry } from "./access/osint-sites-data.js";
import {
  BrowserError,
  browserPlugin,
  resolveChromiumExecutable,
  type RemoteBrowserConfig,
  type SiteCredential,
} from "./browser/index.js";
import {
  loadSkillStore,
  persistSkillStore,
  loadTeachRecorder,
  persistTeachRecorder,
  loadTaskDraftPending319, /* loop319 */
  persistTaskDraftPending319, /* loop319 */
  TeachAutoFeed,
  seedBundledSkills,
  seedLifePackSkills,
  seedOfficialPackSkills, /* loopcont38 */
  createManifestTriggerJudge,
  triggerDeclarationsFromContent,
  createPipelineStepExecutor,
} from "./skills/index.js";
import {
  PackageInjector,
  PACKAGE_SESSION,
  effectiveGenerationParams,
  loadPackageStore,
  persistPackageStore,
  resolveBotProfileWithPackageDefaults,
} from "./packages/index.js";
import { UploadStore } from "./runtime/uploads.js";
import { TrainingUploadService } from "./runtime/training-upload.js";
import { PROJECT_FILE_TEXT_MAX_CHARS } from "./runtime/projects.js";
import { loadProjectStore, persistProjectStore } from "./runtime/projects-persistence.js";
import { guardPersist, registryFlush } from "./runtime/persist-guard.js"; /* D33 */
import { DictationService, WhisperCppEngine } from "./runtime/dictation.js";
import { OpenAiTranscriptionEngine } from "./runtime/dictation-cloud.js";
import { KokoroEngine, SpeechService } from "./runtime/speech.js";
import { UtteranceService } from "./runtime/utterance.js";
import { VisualBufferService } from "./runtime/visual-buffer.js";
import { EyeWatchService, type WatchDelivery } from "./runtime/eye-watch.js";
import { SensesGrants } from "./runtime/senses-grants.js";
import { PushedFrameStore } from "./runtime/pushed-sources.js";
import { CloudTtsEngine, LazySlotBackendMap, SlotSpeechBackend } from "./runtime/speech-backends.js";
import { createSensesVisionRelay, pluginSpeechBackendResolver } from "./runtime/senses-plugin-backends.js";
import { WorkspaceGuard, WorkspaceError } from "./sandbox/workspace.js";
import {
  DOC_PARSE_MAX_TIMEOUT_MS,
  DocumentParseService,
  MineruEngine,
  PaddleOcrEngine,
} from "./runtime/document-parse.js";
import { DocumentIngestionService } from "./memory/document-ingest.js";
import { platformFactsDigest, platformFactsPartsForUser } from "./runtime/platform-facts.js";
import { decideVisionRoute, type VisionCapability } from "./runtime/vision-routing.js";
import { SHELF_SESSION } from "./runtime/shelf.js";
import { loadShelfService, persistShelfService } from "./runtime/shelf-persistence.js";
import { connectRunMcpServers, type RunMcpConnectionSet } from "./tools/mcp-run.js";
import { attachMcpAuthHub, McpClient, StdioMcpTransport, createHttpMcpTransport } from "./tools/mcp.js";
import { registerSkillLoadTool } from "./tools/skill-load.js"; /* loopcont39 */
import { registerCapability49Tools } from "./tools/capability49.js"; /* loopcont49 G1+G2+G9 */
import { registerCapability50Tools } from "./tools/capability50.js"; /* loopcont50 mail/vcard/zip */
import { registerCapability55Tools } from "./tools/capability55.js"; /* loop55 subtitle/feed/convert */
import { registerCapability56Tools } from "./tools/capability56.js"; /* loop56 qr */
import { registerCapability59Tools } from "./tools/capability59.js"; /* loop59 barcode */
import { registerCapability61Tools } from "./tools/capability61.js"; /* loop61 text_diff/dev_util/epub_ops */
import { registerCapability62Tools } from "./tools/capability62.js"; /* loop62 json_query/geo_track/color_tool/regex_test */
import { registerCapability107Tools } from "./tools/capability107.js"; /* loop107 image_exif */
import { registerCapability108Tools } from "./tools/capability108.js"; /* loop108 date_calc */
import { registerCapability109Tools } from "./tools/capability109.js"; /* loop109 text_stats */
import { registerCapability110Tools } from "./tools/capability110.js"; /* loop110 number_format */
import { registerCapability111Tools } from "./tools/capability111.js"; /* loop111 finance_calc */
import { registerCapability112Tools } from "./tools/capability112.js"; /* loop112 table_ops */
import { registerCapability113Tools } from "./tools/capability113.js"; /* loop113 ip_calc */
import { registerCapability114Tools } from "./tools/capability114.js"; /* loop114 math_calc */
import { registerCapability115Tools } from "./tools/capability115.js"; /* loop115 random_pick */
import { registerCapability116Tools } from "./tools/capability116.js"; /* loop116 world_clock */
import { registerCapability117Tools } from "./tools/capability117.js"; /* loop117 sun_times */
import { registerCapability118Tools } from "./tools/capability118.js"; /* loop118 moon_times */
import { registerCapability119Tools } from "./tools/capability119.js"; /* loop119 solar_terms */
import { registerCapability120Tools } from "./tools/capability120.js"; /* loop120 sun_position */
import { registerCapability121Tools } from "./tools/capability121.js"; /* loop121 geo_distance */
import { registerCapability122Tools } from "./tools/capability122.js"; /* loop122 almanac_periods */
import { registerCapability123Tools } from "./tools/capability123.js"; /* loop123 lunar_festivals */
import { registerCapability124Tools } from "./tools/capability124.js"; /* loop124 geometry_calc */
import { registerCapability125Tools } from "./tools/capability125.js"; /* loop125 energy_calc */
import { registerCapability126Tools } from "./tools/capability126.js"; /* loop126 pace_calc */
import { registerCapability127Tools } from "./tools/capability127.js"; /* loop127 music_calc */
import { registerCapability128Tools } from "./tools/capability128.js"; /* loop128 body_calc */
import { registerCapability129Tools } from "./tools/capability129.js"; /* loop129 strength_calc */
import { registerCapability130Tools } from "./tools/capability130.js"; /* loop130 photo_calc */
import { registerCapability131Tools } from "./tools/capability131.js"; /* loop131 circuit_calc */
import { registerCapability132Tools } from "./tools/capability132.js"; /* loop132 chem_calc */
import { registerCapability133Tools } from "./tools/capability133.js"; /* loop133 solid_calc */
import { registerCapability134Tools } from "./tools/capability134.js"; /* loop134 probability_calc */
import { registerCapability135Tools } from "./tools/capability135.js"; /* loop135 matrix_calc */
import { registerCapability136Tools } from "./tools/capability136.js"; /* loop136 stats_calc */
import { registerCapability137Tools } from "./tools/capability137.js"; /* loop137 home_calc */
import { registerCapability138Tools } from "./tools/capability138.js"; /* loop138 recipe_calc */
import { registerCapability139Tools } from "./tools/capability139.js"; /* loop139 work_calc */
import { registerCapability140Tools } from "./tools/capability140.js"; /* loop140 tariff_calc */
import { registerCapability141Tools } from "./tools/capability141.js"; /* loop141 leave_calc */
import { registerCapability142Tools } from "./tools/capability142.js"; /* loop142 grade_calc */
import { registerCapability143Tools } from "./tools/capability143.js"; /* loop143 shipping_calc */
import { registerCapability144Tools } from "./tools/capability144.js"; /* loop144 rent_calc */
import { registerCapability145Tools } from "./tools/capability145.js"; /* loop145 deal_calc */
import { registerCapability146Tools } from "./tools/capability146.js"; /* loop146 bill_calc */
import { registerCapability147Tools } from "./tools/capability147.js"; /* loop147 parking_calc */
import { registerCapability148Tools } from "./tools/capability148.js"; /* loop148 taxi_calc */
import { registerCapability149Tools } from "./tools/capability149.js"; /* loop149 telecom_calc */
import { registerCapability150Tools } from "./tools/capability150.js"; /* loop150 transit_calc */
import { registerCapability151Tools } from "./tools/capability151.js"; /* loop151 subscription_calc */
import { registerCapability152Tools } from "./tools/capability152.js"; /* loop152 storage_calc */
import { registerCapability153Tools } from "./tools/capability153.js"; /* loop153 garden_calc */
import { registerCapability154Tools } from "./tools/capability154.js"; /* loop154 pet_calc */
import { registerCapability155Tools } from "./tools/capability155.js"; /* loop155 print3d_calc */
import { registerCapability156Tools } from "./tools/capability156.js"; /* loop156 aquarium_calc */
import { registerCapability157Tools } from "./tools/capability157.js"; /* loop157 sewing_calc */
import { registerCapability158Tools } from "./tools/capability158.js"; /* loop158 coffee_calc */
import { registerCapability159Tools } from "./tools/capability159.js"; /* loop159 camping_calc */
import { registerCapability160Tools } from "./tools/capability160.js"; /* loop160 moving_calc */
import { registerCapability161Tools } from "./tools/capability161.js"; /* loop161 wedding_calc */
import { registerCapability162Tools } from "./tools/capability162.js"; /* loop162 travel_calc */
import { registerCapability163Tools } from "./tools/capability163.js"; /* loop163 baby_calc */
import { registerCapability164Tools } from "./tools/capability164.js"; /* loop164 laundry_calc */
import { registerCapability165Tools } from "./tools/capability165.js"; /* loop165 cleaning_calc */
import { registerCapability166Tools } from "./tools/capability166.js"; /* loop166 fishing_calc */
import { registerCapability167Tools } from "./tools/capability167.js"; /* loop167 cycling_calc */
import { registerCapability168Tools } from "./tools/capability168.js"; /* loop168 hiking_calc */
import { registerCapability169Tools } from "./tools/capability169.js"; /* loop169 swimming_calc */
import { registerCapability170Tools } from "./tools/capability170.js"; /* loop170 running_calc */
import { registerCapability171Tools } from "./tools/capability171.js"; /* loop171 badminton_calc */
import { registerCapability172Tools } from "./tools/capability172.js"; /* loop172 tennis_calc */
import { registerCapability173Tools } from "./tools/capability173.js"; /* loop173 golf_calc */
import { registerCapability174Tools } from "./tools/capability174.js"; /* loop174 ski_calc */
import { registerCapability175Tools } from "./tools/capability175.js"; /* loop175 basketball_calc */
import { registerCapability176Tools } from "./tools/capability176.js"; /* loop176 football_calc */
import { registerCapability177Tools } from "./tools/capability177.js"; /* loop177 volleyball_calc */
import { registerCapability178Tools } from "./tools/capability178.js"; /* loop178 billiards_calc */
import { registerCapability179Tools } from "./tools/capability179.js"; /* loop179 skating_calc */
import { registerCapability180Tools } from "./tools/capability180.js"; /* loop180 climbing_calc */
import { registerCapability181Tools } from "./tools/capability181.js"; /* loop181 boxing_calc */
import { registerCapability182Tools } from "./tools/capability182.js"; /* loop182 yoga_calc */
import { registerCapability183Tools } from "./tools/capability183.js"; /* loop183 archery_calc */
import { registerCapability184Tools } from "./tools/capability184.js"; /* loop184 kayaking_calc */
import { registerCapability185Tools } from "./tools/capability185.js"; /* loop185 rowing_calc */
import { registerCapability186Tools } from "./tools/capability186.js"; /* loop186 surfing_calc */
import { registerCapability187Tools } from "./tools/capability187.js"; /* loop187 paddleboarding_calc */
import { registerCapability188Tools } from "./tools/capability188.js"; /* loop188 sailing_calc */
import { registerCapability189Tools } from "./tools/capability189.js"; /* loop189 snorkeling_calc */
import { registerCapability190Tools } from "./tools/capability190.js"; /* loop190 freediving_calc */
import { registerCapability191Tools } from "./tools/capability191.js"; /* loop191 skateboarding_calc */
import { registerCapability192Tools } from "./tools/capability192.js"; /* loop192 equestrian_calc */
import { registerCapability193Tools } from "./tools/capability193.js"; /* loop193 fencing_calc */
import { registerCapability194Tools } from "./tools/capability194.js"; /* loop194 squash_calc */
import { registerCapability195Tools } from "./tools/capability195.js"; /* loop195 tabletennis_calc */
import { registerCapability196Tools } from "./tools/capability196.js"; /* loop196 handball_calc */
import { registerCapability197Tools } from "./tools/capability197.js"; /* loop197 rugby_calc */
import { registerCapability198Tools } from "./tools/capability198.js"; /* loop198 bowling_calc */
import { registerCapability199Tools } from "./tools/capability199.js"; /* loop199 darts_calc */
import { registerCapability200Tools } from "./tools/capability200.js"; /* loop200 orienteering_calc */
import { registerCapability201Tools } from "./tools/capability201.js"; /* loop201 triathlon_calc */
import { registerCapability202Tools } from "./tools/capability202.js"; /* loop202 gymnastics_calc */
import { registerCapability203Tools } from "./tools/capability203.js"; /* loop203 weightlifting_calc */
import { registerCapability204Tools } from "./tools/capability204.js"; /* loop204 baseball_calc */
import { registerCapability205Tools } from "./tools/capability205.js"; /* loop205 cricket_calc */
import { registerCapability206Tools } from "./tools/capability206.js"; /* loop206 hockey_calc */
import { registerCapability207Tools } from "./tools/capability207.js"; /* loop207 lacrosse_calc */
import { registerCapability208Tools } from "./tools/capability208.js"; /* loop208 waterpolo_calc */
import { registerCapability209Tools } from "./tools/capability209.js"; /* loop209 softball_calc */
import { registerCapability210Tools } from "./tools/capability210.js"; /* loop210 frisbee_calc */
import { registerCapability211Tools } from "./tools/capability211.js"; /* loop211 curling_calc */
import { registerCapability212Tools } from "./tools/capability212.js"; /* loop212 judo_calc */
import { registerCapability213Tools } from "./tools/capability213.js"; /* loop213 karate_calc */
import { registerCapability214Tools } from "./tools/capability214.js"; /* loop214 taekwondo_calc */
import { registerCapability215Tools } from "./tools/capability215.js"; /* loop215 aikido_calc */
import { registerCapability216Tools } from "./tools/capability216.js"; /* loop216 kendo_calc */
import { registerCapability217Tools } from "./tools/capability217.js"; /* loop217 wushu_calc */
import { registerCapability218Tools } from "./tools/capability218.js"; /* loop218 capoeira_calc */
import { registerCapability219Tools } from "./tools/capability219.js"; /* loop219 sambo_calc */
import { registerCapability220Tools } from "./tools/capability220.js"; /* loop220 kickboxing_calc */
import { registerCapability221Tools } from "./tools/capability221.js"; /* loop221 muaythai_calc */
import { registerCapability222Tools } from "./tools/capability222.js"; /* loop222 mma_calc */
import { registerCapability223Tools } from "./tools/capability223.js"; /* loop223 wrestling_calc */
import { registerCapability224Tools } from "./tools/capability224.js"; /* loop224 sumo_calc */
import { registerCapability225Tools } from "./tools/capability225.js"; /* loop225 sanda_calc */
import { registerCapability226Tools } from "./tools/capability226.js"; /* loop226 wingchun_calc */
import { registerCapability227Tools } from "./tools/capability227.js"; /* loop227 taichi_calc */
import { registerCapability228Tools } from "./tools/capability228.js"; /* loop228 qigong_calc */
import { registerCapability229Tools } from "./tools/capability229.js"; /* loop229 meditation_calc */
import { registerCapability230Tools } from "./tools/capability230.js"; /* loop230 pilates_calc */
import { registerCapability231Tools } from "./tools/capability231.js"; /* loop231 stretching_calc */
import { registerCapability232Tools } from "./tools/capability232.js"; /* loop232 calisthenics_calc */
import { registerCapability233Tools } from "./tools/capability233.js"; /* loop233 parkour_calc */
import { registerCapability234Tools } from "./tools/capability234.js"; /* loop234 ballet_calc */
import { registerCapability235Tools } from "./tools/capability235.js"; /* loop235 flamenco_calc */
import { registerCapability236Tools } from "./tools/capability236.js"; /* loop236 tango_calc */
import { registerCapability237Tools } from "./tools/capability237.js"; /* loop237 salsa_calc */
import { registerCapability238Tools } from "./tools/capability238.js"; /* loop238 rumba_calc */
import { registerCapability239Tools } from "./tools/capability239.js"; /* loop239 foxtrot_calc */
import { registerCapability240Tools } from "./tools/capability240.js"; /* loop240 waltz_calc */
import { registerCapability241Tools } from "./tools/capability241.js"; /* loop241 samba_calc */
import { registerCapability242Tools } from "./tools/capability242.js"; /* loop242 bouldering_calc */
import { registerCapability243Tools } from "./tools/capability243.js"; /* loop243 snowboard_calc */
import { registerCapability244Tools } from "./tools/capability244.js"; /* loop244 pickleball_calc */
import { registerCapability245Tools } from "./tools/capability245.js"; /* loop245 padel_calc */
import { registerCapability246Tools } from "./tools/capability246.js"; /* loop246 floorball_calc */
import { registerCapability247Tools } from "./tools/capability247.js"; /* loop247 dodgeball_calc */
import { registerCapability248Tools } from "./tools/capability248.js"; /* loop248 korfball_calc */
import { registerCapability249Tools } from "./tools/capability249.js"; /* loop249 netball_calc */
import { registerCapability250Tools } from "./tools/capability250.js"; /* loop250 tchoukball_calc */
import { registerCapability251Tools } from "./tools/capability251.js"; /* loop251 sepaktakraw_calc */
import { registerCapability252Tools } from "./tools/capability252.js"; /* loop252 fistball_calc */
import { registerCapability253Tools } from "./tools/capability253.js"; /* loop253 faustball_calc */
import { registerCapability254Tools } from "./tools/capability254.js"; /* loop254 teqball_calc */
import { registerCapability255Tools } from "./tools/capability255.js"; /* loop255 footvolley_calc */
import { registerCapability256Tools } from "./tools/capability256.js"; /* loop256 kabaddi_calc */
import { registerCapability257Tools } from "./tools/capability257.js"; /* loop257 spikeball_calc */
import { registerCapability258Tools } from "./tools/capability258.js"; /* loop258 footgolf_calc */
import { registerCapability259Tools } from "./tools/capability259.js"; /* loop259 discgolf_calc */
import { registerCapability260Tools } from "./tools/capability260.js"; /* loop260 croquet_calc */
import { registerCapability261Tools } from "./tools/capability261.js"; /* loop261 bocce_calc */
import { registerCapability262Tools } from "./tools/capability262.js"; /* loop262 petanque_calc */
import { registerCapability263Tools } from "./tools/capability263.js"; /* loop263 cornhole_calc */
import { registerCapability264Tools } from "./tools/capability264.js"; /* loop264 shuffleboard_calc */
import { registerCapability265Tools } from "./tools/capability265.js"; /* loop265 kubb_calc */
import { registerCapability266Tools } from "./tools/capability266.js"; /* loop266 kinball_calc */
import { registerCapability267Tools } from "./tools/capability267.js"; /* loop267 molkky_calc */
import { registerCapability268Tools } from "./tools/capability268.js"; /* loop268 bandy_calc */
import { registerCapability269Tools } from "./tools/capability269.js"; /* loop269 kickball_calc */
import { registerCapability270Tools } from "./tools/capability270.js"; /* loop270 wiffleball_calc */
import { registerCapability271Tools } from "./tools/capability271.js"; /* loop271 goalball_calc */
import { registerCapability272Tools } from "./tools/capability272.js"; /* loop272 boccia_calc */
import { registerCapability273Tools } from "./tools/capability273.js"; /* loop273 bossaball_calc */
import { registerCapability274Tools } from "./tools/capability274.js"; /* loop274 futsal_calc */
import { registerCapability275Tools } from "./tools/capability275.js"; /* loop275 slackline_calc */
import { registerCapability276Tools } from "./tools/capability276.js"; /* loop276 luge_calc */
import { registerCapability277Tools } from "./tools/capability277.js"; /* loop277 bobsleigh_calc */
import { registerCapability278Tools } from "./tools/capability278.js"; /* loop278 biathlon_calc */
import { registerCapability279Tools } from "./tools/capability279.js"; /* loop279 nordic_combined_calc */
import { registerCapability280Tools } from "./tools/capability280.js"; /* loop280 ski_jumping_calc */
import { registerCapability281Tools } from "./tools/capability281.js"; /* loop281 short_track_calc */
import { registerCapability282Tools } from "./tools/capability282.js"; /* loop282 speed_skating_calc */
import { registerCapability283Tools } from "./tools/capability283.js"; /* loop283 figure_skating_calc */
import { registerCapability284Tools } from "./tools/capability284.js"; /* loop284 skeleton_calc */
import { registerCapability285Tools } from "./tools/capability285.js"; /* loop285 snowshoeing_calc */
import { registerCapability286Tools } from "./tools/capability286.js"; /* loop286 cross_country_skiing_calc */
import { registerCapability287Tools } from "./tools/capability287.js"; /* loop287 freestyle_skiing_calc */
import { registerCapability288Tools } from "./tools/capability288.js"; /* loop288 alpine_skiing_calc */
import { registerCapability289Tools } from "./tools/capability289.js"; /* loop289 ice_climbing_calc */
import { registerCapability290Tools } from "./tools/capability290.js"; /* loop290 paragliding_calc */
import { registerCapability291Tools } from "./tools/capability291.js"; /* loop291 hang_gliding_calc */
import { registerCapability292Tools } from "./tools/capability292.js"; /* loop292 kitesurfing_calc */
import { registerCapability293Tools } from "./tools/capability293.js"; /* loop293 windsurfing_calc */
import { registerCapability294Tools } from "./tools/capability294.js"; /* loop294 wakeboarding_calc */
import { registerCapability295Tools } from "./tools/capability295.js"; /* loop295 rafting_calc */
import { registerCapability296Tools } from "./tools/capability296.js"; /* loop296 canyoning_calc */
import { registerCapability297Tools } from "./tools/capability297.js"; /* loop297 via_ferrata_calc */
import { createToolProbe } from "./tools/tool-probe.js";
import { EditFormatRegistry, registerCodeEditTool } from "./kernel/loop/edit.js";
import {
  EditBenchStore,
  ModelAdmissionRegistry,
  editBenchRecordOf,
  runEditFormatBenchmark,
} from "./kernel/loop/benchmark.js";
import { AGENT_DESKTOP_ENV_PASSTHROUGH, AGENT_DESKTOP_SERVER_ID, buildStdioEnv, createPresetTransport, getMcpServerPreset } from "./tools/mcp-presets.js";
import { desktopMcpHooks, parseDesktopEnvelope, registerDesktopTools } from "./tools/desktop.js";
import { DesktopControl } from "./runtime/desktop-control.js";
import type { McpTransport } from "./tools/mcp.js";
import { ResearchLedger } from "./runtime/research.js";
import { SocialLedger } from "./runtime/social-research.js";
import { SOCIAL_PLATFORMS } from "./tools/aux-social.js";
import {
  VisionEvidenceService,
  createGatewayVisionEngine,
  createVisionEvidenceDescriber,
  visionTraceSink,
} from "./runtime/vision-evidence.js";
import {
  BOTWORK_VERSION,
  BotProfileStore,
  BotRegistry,
  DeviceRegistry,
  consolidationBotIds,
  EvalStore,
  FileIterationLedger,
  Flywheel,
  GoalBook,
  PhoneActions,
  PhoneApprovals,
  PhoneTaskError,
  PhoneTasks,
  PROMPT_REGRESSION_SUITE,
  RUNTIME_SESSION_ID,
  createExposureReadChecks,
  runPromptVersionEval,
  WorkspaceBrowser,
  WorkspaceWriter,
  storeBytesInInbox,
  workspacePersistConfigFromEnv,
  assessVersionFloor,
  loadBotMailStore,
  mailDomain,
  persistBotMailStore,
  readVersionFloorFile,
  type BotProfile,
} from "./runtime/index.js";
import { governancePolicyForPosture } from "./runtime/policy.js";
import {
  normalizeInlineImage,
  sniffImageDimensions,
  sniffImageFormat,
} from "./runtime/image-normalize.js";
import { resolveSitesBaseUrl } from "./endpoints.js"; // decouple D15
import { errorMessage, isPositiveFinite } from "./runtime/value-checks.js"; /* D188 D190 */
import { stripTrailingSlashes } from "./runtime/strip-trailing-slashes.js"; /* D191 */
import { splitLines } from "./runtime/split-lines.js"; /* D202 */
import { abortSignalTimeout } from "./runtime/abort-signal-timeout.js"; /* D204 */
import { objectKeyCount } from "./runtime/object-key-count.js"; /* D206 */
import { isoFromMs } from "./runtime/iso-from-ms.js"; /* D207 */
import { booleanValue } from "./runtime/boolean-value.js"; /* D209 */
import { objectFreeze } from "./runtime/object-freeze.js"; /* D220 */
import { promiseRace } from "./runtime/promise-race.js"; /* D222 */
import { promiseResolve } from "./runtime/promise-resolve.js"; /* D223 */

const env = process.env;
/* decouple D1b (loop58) + D15: the sites internal-face base URL
   chain (entitlement refresher, shop/download/ext-apps/trend tools,
   shop-bridge ping) resolves via endpoints.ts resolveSitesBaseUrl;
   env override order and default are byte-identical to before. */
// T-67 根治：数据/工作区路径在入口统一 absolutize。默认值与显式
// 相对值都按 CWD 解析成绝对路径，下游（WorkspaceGuard、EventLog、
// 各 store）只见绝对根，部署时照示例 env 填相对值不再启动即崩。
const dataDir = resolve(env.AF_DATA_DIR ?? "data");
const workspace = resolve(env.AF_WORKSPACE ?? "workspace");
const port = Number(env.AF_PORT ?? 8787);
const host = env.AF_HOST ?? "127.0.0.1";
const vendor = env.AF_VENDOR;
const track = env.AF_TRACK ?? "chat";
const model = env.AF_MODEL;
const modelKey = vendor && model ? `${vendor}/${track}/${model}` : "unconfigured/none/none";

mkdirSync(workspace, { recursive: true });
const logDir = join(dataDir, "events");
const log = new EventLog(logDir).init();

// T-84 批二（FW-01）：协议持久状态库——审批票据/未决中断/动作
// 账本/作业记录统一落表（data/protocol/protocol.db）。审批守卫与
// 动作账本在此建实例，启动即对账：上次进程死在执行中的动作转
// unknown 进人工队列（永不自动重跑），计数响亮打到启动日志。
const protocolStore = new ProtocolStore(join(dataDir, "protocol"));
const approvalGuard = new ApprovalGuard({
  // 第一只钟与 InterruptHub 的等待超时同源（AF_APPROVAL_TIMEOUT_MS
  // 是既有运维旋钮，此前只喂了 hub——两钟异值时待批会先被守卫作废
  // 而 hub 还在等，T-84 批十三在此并轨）：设了就同值注入守卫，
  // 未设时守卫与 hub 同缺省 1800000（30 分钟）。Router 预运行审批
  // TTL 再从守卫实例读生效值（effectivePendingTtlMs），三面真同钟。
  ...(env.AF_APPROVAL_TIMEOUT_MS
    ? { pendingTtlMs: Number(env.AF_APPROVAL_TIMEOUT_MS) }
    : {}),
  persistence: {
    save: (ticket) => protocolStore.saveTicket(ticket),
    loadAll: () => protocolStore.loadTickets(),
  },
});
// 托管形态审批等待窗（批三十三）：只喂审批通道与循环管线的形态
// 解析（approval-timeout.ts），本地形态永不读此值。写错的值响亮
// 报错并回落缺省 1800000——不许静默把托管审批窗改没。
const hostedApprovalTimeoutMs = ((): number | undefined => {
  const raw = env.AF_HOSTED_APPROVAL_TIMEOUT_MS;
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    console.error(
      `AF_HOSTED_APPROVAL_TIMEOUT_MS="${raw}" is not a positive number of milliseconds; falling back to the hosted approval default (1800000)`,
    );
    return undefined;
  }
  return parsed;
})();
// 治理姿态装配（T-84 批四十一，收普查 G-01）：姿态自 env
// AF_GOVERNANCE_POSTURE 读（governed/free），缺省 governed——与
// 此前装配写死 GOVERNED_POLICY 的行为逐字一致；写错的值由
// governancePolicyForPosture 在启动期响亮抛错，绝不静默按另一
// 轨启动。全装配共用这一份策略对象：工具管线（审批旋钮/名单轨
// 门）、MCP 定义变更作废、沙箱缺省档、插件验签、意图结构化开
// 关、faces 呈现都读它——换轨＝改 env 重启，不是改代码。自由轨
// 生效时启动日志响亮打全旋钮值（风险自担在装配层明示，规划 §3）。
const governancePolicy = governancePolicyForPosture(env.AF_GOVERNANCE_POSTURE);
if (governancePolicy.posture === "free") {
  console.error(
    `governance posture: FREE track (approval=${governancePolicy.approval}, sandbox=${governancePolicy.sandbox}, signature=${governancePolicy.signature}, versionFloor=${governancePolicy.versionFloor}); red lines unchanged (credentials never logged, outputs auditable/rollbackable, evaluation standards and permission boundaries human-only)`,
  );
}
// 预算策略（T-84 第二波批二，W2-02）：AF_BUDGET_QUOTE_THRESHOLD_USD
// （报价门阈值，美元）＋AF_BUDGET_AUTO_RESERVE_HEADROOM（自动预留
// 系数 ≥1）。都未配＝策略未装（循环无预算段，既有行为不变）。
// 配错收紧（与交接声明表同纪律）：阈值非法 → 响亮报错并按 0 装
// 门（一切 run 须带确认预留，运维立刻可见）；系数非法 → 响亮报
// 错并禁用自动预留。生效值逐条打启动日志。
const budgetPolicy = ((): import("./kernel/loop/types.js").LoopBudgetPolicy | undefined => {
  const thresholdRaw = env.AF_BUDGET_QUOTE_THRESHOLD_USD;
  const headroomRaw = env.AF_BUDGET_AUTO_RESERVE_HEADROOM;
  if (!thresholdRaw && !headroomRaw) return undefined;
  const policy: { quoteThresholdUsd?: number; autoReserveHeadroom?: number } = {};
  if (thresholdRaw) {
    const parsed = Number(thresholdRaw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      console.error(
        `AF_BUDGET_QUOTE_THRESHOLD_USD="${thresholdRaw}" is not a positive USD amount; installing the quote gate at $0 (every run needs a confirmed reservation) — fix the env value`,
      );
      policy.quoteThresholdUsd = 0;
    } else {
      policy.quoteThresholdUsd = parsed;
    }
    console.error(`budget policy: quote threshold $${policy.quoteThresholdUsd} (runs estimating above it need a confirmed reservation)`);
  }
  if (headroomRaw) {
    const parsed = Number(headroomRaw);
    if (!Number.isFinite(parsed) || parsed < 1) {
      console.error(
        `AF_BUDGET_AUTO_RESERVE_HEADROOM="${headroomRaw}" is not a number >= 1; auto-reserve disabled`,
      );
    } else {
      policy.autoReserveHeadroom = parsed;
      console.error(`budget policy: auto-reserve headroom ×${parsed} (standard anchors the estimate high end, frugal anchors the expected value)`);
    }
  }
  return policy;
})();
const actionLedger = new ActionLedger(protocolStore);
const ledgerRecovery = actionLedger.recover();
if (ledgerRecovery.turnedUnknown.length > 0 || ledgerRecovery.manualQueue.length > 0) {
  console.error(
    `action ledger recovery: ${ledgerRecovery.turnedUnknown.length} action(s) turned unknown (crash-during-exec), ${ledgerRecovery.manualQueue.length} action(s) waiting in the manual queue; none were re-run`,
  );
}

const kernel = new Host();
kernel.provideRoot("event-log", log);
// 能力注册表单实例（视觉路由批，2026-11-21）：在此显式构造并经
// access 插件的既有 registry 选项注入——access 服务持有它、网关经
// gateway/plugin 以 access.registry 拿到它、视觉路由 resolver 也查
// 它，三方同一对象；严禁另造第二份（覆盖层注册须对决策即时可见，
// 同一实例由集成测试断言钉死）。U3 起本地轨适配器也读它派生
// num_ctx，故构造提前到适配器表之前。
const capabilityRegistry = new CapabilityRegistry(REGISTRY_SEED);
// 编辑格式/准入单例（T-230 U5）：此前 buildLoop 不传 formats/
// admission、每 loop 新建空注册表——格式登记恒 search-replace、
// coding 准入恒拒。现进程单例＋edit-bench 成绩落盘店，启动自
// 店回填（现行版本记录），buildLoop 首用懒触发双格式对照现测。
const admissionRegistry = new ModelAdmissionRegistry();
const editFormatRegistry = new EditFormatRegistry();
const editBenchStore = new EditBenchStore(join(dataDir, "edit-bench.json"));
for (const stored of editBenchStore.all()) {
  if (!editBenchStore.fresh(stored.scopeKey)) continue;
  editFormatRegistry.register(stored.scopeKey, stored.format);
  admissionRegistry.record({
    modelKey: stored.scopeKey,
    version: stored.bench.version,
    format: stored.format,
    score: Math.max(stored.bench.srScore, stored.bench.wfScore),
    passed: stored.passed,
    time: stored.bench.at,
    srScore: stored.bench.srScore,
    wfScore: stored.bench.wfScore,
  });
}
const editBenchInFlight = new Map<string, Promise<void>>();
const editBenchCooldownUntil = new Map<string, number>();
/**
 * 确保 edit-bench 成绩可用（T-230 U5）：新鲜落盘成绩直用并登
 * 记能力证据；缺失/过期/旧版现跑双格式对照（12 次小调用、关
 * 思考限输出，与能力探针同口径——BYOK 花用户钥匙，配置期一
 * 次性、30 天新鲜窗）。引擎垫片直连主条目适配器（防网关
 * failover 测错模型）。失败冷却 15 分钟不落账；并发去重。
 * 作用域键含端点（官方/自定义隔离，防跨租户污染）。
 */
function ensureEditBench(deps: {
  target: { vendor: string; track: string; model: string };
  adapter: VendorAdapter;
  baseUrl: string;
  apiKey?: string;
}): Promise<void> {
  const modelKey = `${deps.target.vendor}/${deps.target.track}/${deps.target.model}`;
  const official =
    stripTrailingSlashes(deps.baseUrl) /* D191 */ ===
    stripTrailingSlashes(deps.adapter.officialBaseUrl) /* D191 */;
  const scopeKey = `${modelKey}|${official ? "official" : stripTrailingSlashes(deps.baseUrl) /* D191 */}`;
  const fresh = editBenchStore.fresh(scopeKey);
  if (fresh) {
    editFormatRegistry.register(scopeKey, fresh.format);
    admissionRegistry.record({
      modelKey: scopeKey,
      version: fresh.bench.version,
      format: fresh.format,
      score: Math.max(fresh.bench.srScore, fresh.bench.wfScore),
      passed: fresh.passed,
      time: fresh.bench.at,
      srScore: fresh.bench.srScore,
      wfScore: fresh.bench.wfScore,
    });
    registerEditBenchEvidence({
      registry: capabilityRegistry,
      target: deps.target,
      baseUrl: deps.baseUrl,
      officialBaseUrl: deps.adapter.officialBaseUrl,
      format: fresh.format,
      bench: fresh.bench,
    });
    return promiseResolve();
  }
  const existing = editBenchInFlight.get(scopeKey);
  if (existing) return existing;
  if (Date.now() < (editBenchCooldownUntil.get(scopeKey) ?? 0)) {
    return promiseResolve();
  }
  const promise = (async () => {
    try {
      const engine = {
        id: modelKey,
        complete: (request: Parameters<VendorAdapter["complete"]>[1]) =>
          deps.adapter.complete(
            deps.target.model,
            request,
            {
              ...(deps.apiKey ? { apiKey: deps.apiKey } : {}),
              timeoutMs: 60_000,
            },
            guardedTransport,
            deps.baseUrl,
          ),
      };
      const result = await runEditFormatBenchmark({ engine });
      const bench = editBenchRecordOf(result);
      editBenchStore.record({
        scopeKey,
        modelKey,
        format: result.format,
        bench,
        passed: result.passed,
      });
      editFormatRegistry.register(scopeKey, result.format);
      admissionRegistry.record({
        modelKey: scopeKey,
        version: result.version,
        format: result.format,
        score: result.score,
        passed: result.passed,
        time: result.time,
        srScore: result.srScore,
        wfScore: result.wfScore,
      });
      registerEditBenchEvidence({
        registry: capabilityRegistry,
        target: deps.target,
        baseUrl: deps.baseUrl,
        officialBaseUrl: deps.adapter.officialBaseUrl,
        format: result.format,
        bench,
      });
      log.append("edit-bench", EventTypes.LoopAdmission, {
        modelKey,
        version: result.version,
        format: result.format,
        score: result.score,
        srScore: result.srScore,
        wfScore: result.wfScore,
        passed: result.passed,
        endpointScope: official ? "official" : "custom",
      });
    } catch {
      // 现测失败不落账、冷却后重试（与探针失败纪律同族）。
      editBenchCooldownUntil.set(scopeKey, Date.now() + 15 * 60 * 1000);
    } finally {
      editBenchInFlight.delete(scopeKey);
    }
  })();
  editBenchInFlight.set(scopeKey, promise);
  return promise;
}
// 适配器表自建并共享：批 7 供应商插件在启用时往同一张表增删条目，
// 网关经 model-access 读到的正是这张表。
const adapters = createAllAdapters({
  ollamaCapabilityFor: (model) => {
    const contextWindowTokens = capabilityRegistry.contextWindowTokens(
      "ollama",
      "local",
      model,
    );
    return {
      ...(contextWindowTokens !== undefined ? { contextWindowTokens } : {}),
      tokenizerClass: capabilityRegistry.tokenizerClass("ollama", "local", model),
    };
  },
});
// —— 出网域名白名单（T-84 批二十四，R-8；收批七 U-10.4 登记项）——
// 三路来源（见 access/domain-allowlist.ts）：注册表固定面（全部
// 适配器 officialBaseUrl)＋运营者实例改写面（动态视图，配置服务
// 在装配后段才打开，先以可变绑定占位、打开后回填——请求只在
// listen 之后发生，视图届时已活）＋env 追加面
// AF_ACCESS_ALLOWED_HOSTS。生产传输一律经守卫：名单外域名在
// 请求发出前被拒（fail-closed），拒绝逐条响亮打到 stderr。
let providerConfigService: ProviderConfigService | undefined;
const accessAllowlist = new DomainAllowlist({
  staticEntries: [
    ...registryAllowlistEntries(adapters),
    ...(env.AF_ACCESS_ALLOWED_HOSTS ?? "").split(","),
  ],
  dynamicEntries: () =>
    (providerConfigService?.registry.list() ?? [])
      .map((instance) => instance.baseUrl ?? "")
      .filter((baseUrl) => baseUrl !== ""),
});
if (accessAllowlist.ignoredStaticCount > 0) {
  console.error(
    `access domain allowlist: ${accessAllowlist.ignoredStaticCount} static entr(ies) ignored (not parseable as a host)`,
  );
}
const guardedTransport = repairTransport(guardTransport(fetchTransport, accessAllowlist, { /* loopcont36 compat self-heal outer */
  // 凭据端点定向放行（2026-11-18 政策定版）：托管 cred run 的端点
  // 由网关按 run 作用域声明，只放行其精确公网主机、私网恒拦。
  allowCredEndpoints: true,
  onDenied: (url) => {
    console.error(
      `access domain allowlist: DENIED outbound request to ${safeHost(url)} (host not allowlisted)`,
    );
  },
  // 出网足迹（W2-26）：SSRF 硬线本体在闸点发账，落 "egress" 伪
  // 会话——足迹与闸同源，不另起自报账。只记 host，不记 URL。
  onEgress: (info) => {
    log.append(EGRESS_LOG_SESSION, EventTypes.NetEgress, {
      channel: "model-access",
      host: info.host,
      outcome: info.outcome,
      via: info.via,
    });
  },
}));
const accessFiber = kernel.plugin(
  modelAccessPlugin(kernel, {
    transport: guardedTransport,
    adapters,
    registry: capabilityRegistry,
  }),
);
await accessFiber.await();
// 租户工作区根（T-108 批三十，H-3 每 bot 一根）：托管 actor
// （bw:<uid>）的 bot 在 AF_WORKSPACE/tenants/<botId> 落根；站长自家
// actor 与无 bot 调用返回 undefined＝缺省根（本地形态原样）。工具
// 面（toolsPlugin）与 faces 工作区面共用同一解析，两面同根。
const tenantWorkspaceRoot = (actor: ActorRef): string | undefined => {
  if (!isHostedUserId(actor.userId) || !actor.botId) return undefined;
  if (!isHostedIdSegment(actor.botId)) return undefined;
  return join(workspace, "tenants", actor.botId);
};
// 深度研究台账（T-84 特色批八，P-肢01）：进程内单例——工具面
// （web_search 检索闸/web_fetch 钉源/research_report 校验）、
// 循环 hooks（buildLoop 的 research 口）与 faces G15 状态面共
// 用同一本账。事件经 sink 落本进程日志（source-pinned/cap-
// reached/report-saved 三件由台账发，started/finished 由循环
// 落）；台账纯内存不落盘，重启即清（与执行舱口径一致），已落
// 盘报告是工作区文件不受影响。
const researchLedger = new ResearchLedger({
  onEvent: (sessionId, type, data, actor) => {
    log.append(sessionId, type as (typeof EventTypes)[keyof typeof EventTypes], data, actor);
  },
});
// 社会信号研究台账（T-84 第二波批二十七，W2-27）：进程内单例——
// 工具面（social_scan 扫描闸/成钉、social_brief 校验）、循环
// hooks（buildLoop 的 social 口）与 faces G19 状态面共用同一本
// 账；与研究台账互斥开账（受理段拒双开），活动账严格分开（计
// 划推演⑦）。纯内存不落盘，重启即清；已落盘简报不受影响。
const socialLedger = new SocialLedger({
  onEvent: (sessionId, type, data, actor) => {
    log.append(sessionId, type as (typeof EventTypes)[keyof typeof EventTypes], data, actor);
  },
});
// —— 输出旁路装配（T-84 第二波批十五，W2-15）：env AF_OUTPUT_BYPASS
// =on 才装（未配＝两条管线维持各自缺省整形器、现行截断行为逐字
// 不变，与 AF_ANSWER_CACHE 同族纪律）。vault 与 shaper 都是进程
// 单例：同一 shaper 实例经 toolsPlugin options 与 buildLoop 的
// AgentLoopOptions 双路注入两条管线——vault 若分裂，旁路与取回
// 面各存各的、引用块承诺即断链。
const outputBypassEnabled = env.AF_OUTPUT_BYPASS === "on";
// —— 暴露清单 readCheck（T-84 第二波批二十，W2-20 回填 §28.4）：
// profileOf 迟绑定——档案店（botProfiles）与包店（packageStore）
// 在本文件下方才构造；readCheck 只在 run 期被调用（装配完成
// 后），闭包届时读已就绪的解析口（与 run 同一口、含包默认合
// 成）。vault 与文档摄入两面共用同一组校验函数（runtime/
// exposure.ts），逐调用现读档案，清单经审批变更后即时生效。
let exposureProfileOf: ((botId: string) => BotProfile | undefined) | undefined;
const exposureReadChecks = createExposureReadChecks((botId) => exposureProfileOf?.(botId));
const outputVault = outputBypassEnabled
  ? new OutputVault({ dir: join(dataDir, "output-vault"), readCheck: exposureReadChecks.vault })
  : undefined;
const outputShaper = outputVault ? new OutputShaper({ vault: outputVault }) : undefined;
if (outputVault) {
  console.error(
    `output bypass: enabled (vault at ${outputVault.directory}, ${outputVault.status().entries} stored output(s)); readCheck wired to bot exposure lists (W2-20)`,
  );
}
let pdfPrinterHolder36: ((html: string) => Promise<Buffer>) | undefined; /* loopcont36 late-bound Korea Chrome */
/* loopcont44: providerVault is built after toolsPlugin; figma_read
   resolves the per-user PAT through this late-bound holder. */
const figmaVaultHolder44: { get?: (ref: string) => string | undefined } = {};
const toolsHandle = toolsPlugin(kernel, {
  pdfPrinter: async (html: string) => {
    if (!pdfPrinterHolder36) throw new Error("pdf printer not wired yet");
    return pdfPrinterHolder36(html);
  },
  workspaceRoot: workspace,
  workspaceRootForActor: tenantWorkspaceRoot,
  figmaResolveSecret: (ref) => figmaVaultHolder44.get?.(ref), /* loopcont44 */
  // 五官具名免卡政策（五官一期，2026-11-28，治理定版）：
  // 「说不逐次弹卡」（senses-speak-no-card）——speak/speak_stop
  // 是 external 类，但发声只交付用户自己会话的面、不外发，故按
  // 名覆写为 allow；治理只落 senses/speak 审计留痕（2026-11-29
  // 器官恒开定版：voice 启用闸已摘除，嘴无开关）。眼睛六工具是
  // read 类、缺省表即 allow，不需覆写
  // （「看不逐次弹卡」senses-look-no-card）。
  policyOverrides: { speak: "allow", speak_stop: "allow",
    /* loopcont37: own-data personal writes are reversible and the user
       asked in plain words; device_intent carries its own confirm card. */
    reminder_create: "allow", reminder_update: "allow",
    note_create: "allow", note_update: "allow",
    todo_create: "allow", todo_update: "allow",
    kb_ingest: "allow", kb_delete: "allow", device_intent: "allow" },
  // 输出旁路（W2-15）：同一单例 shaper/vault 注入服务管线＋取回
  // 工具注册；循环管线的一份经 buildLoop 透传（见下方）。
  ...(outputShaper ? { shaper: outputShaper } : {}),
  ...(outputVault ? { outputVault } : {}),
  // 特色批八：研究台账注入工具面；检索端点经 env 选 SearXNG
  // （缺省 DuckDuckGo HTML，两者都走同一取页注入出网）。
  researchLedger,
  // 批二十七：社会台账注入工具面（social_scan/social_brief）。
  socialLedger,
  ...(process.env.AF_SEARCH_ENDPOINT ? { auxSearchEndpoint: process.env.AF_SEARCH_ENDPOINT } : {}),
  // Tavily 兜底检索（2026-11-24）：key 只经 env 过手装配；未设
  // 时不传，插件侧构造回 null、兜底静默禁用、行为与从前一致。
  ...(process.env.TAVILY_API_KEY ? { auxSearchTavilyApiKey: process.env.TAVILY_API_KEY } : {}),
  // 治理策略（批四十一）：tools 插件消费 sandbox 旋钮（执行面
  // 缺省网络档）；审批旋钮经 buildLoop 的 governancePolicy 透传。
  governancePolicy,
  // 辅助模块 A3（批四十六）：F2 外部件 yt-dlp 装配配置经 env 注入
  // （AF_YTDLP_PATH/AF_YTDLP_SHA256）；两者皆缺省时不传——工具面
  // 以缺省命令名探测本机自备件，不在场诚实回 module-missing。
  ...(process.env.AF_YTDLP_PATH || process.env.AF_YTDLP_SHA256
    ? {
        auxYtdlp: {
          ...(process.env.AF_YTDLP_PATH ? { command: process.env.AF_YTDLP_PATH } : {}),
          ...(process.env.AF_YTDLP_SHA256 ? { sha256: process.env.AF_YTDLP_SHA256 } : {}),
        },
      }
    : {}),
  // github_create_pr（全量能力执行线第三波）：传输用装配守卫传输
  // （出网足迹走 model-access 账；api.github.com 须运营者在
  // AF_ACCESS_ALLOWED_HOSTS 里放行，未放行时守卫在请求发出前响亮
  // 拒——fail-closed）；令牌经 env AF_GITHUB_TOKEN 按调用现取
  // （运营者在部署环境配置，框架不落盘）；未配置时 tokenProvider
  // 回 null、工具诚实报 github-token-missing。
  githubPr: {
    transport: guardedTransport,
    tokenProvider: () => {
      const token = process.env.AF_GITHUB_TOKEN?.trim();
      return token ? token : null;
    },
  },
  // ssh_exec（专用 SSH 诊断，2026-12-11 选项 C）：宿主侧执行、永不进
  // 沙箱；目标与命令白名单钉死在 tools/ssh-exec.ts（只许两台运营服
  // 务器、只许只读诊断命令＋四个点名 example 部署脚本）。私钥是本工
  // 具专用密钥 /path/to/configured-file（0600，宿主自备件口径，
  // 与 yt-dlp 同例：不在场时工具诚实报 ssh-key-missing）；密钥内容
  // 永不进沙箱 env、模型上下文、日志与返回值。riskClass=exec，策略
  // 层缺省逐次审批；沙箱策略与治理档一律不动。
  sshExec: {
    keyPath: "/path/to/configured-file",
    knownHostsPath: "/path/to/configured-file",
  },
  // 辅助模块 A4（T-84 批四十七）：批量采集去重账本落盘于
  // data/aux-archive.json——与 skills.json/packages.json/botmail
  // .json 同级，备份迁移须一并带走（四份名册成对关系）；账本在
  // tools 插件装配期载入，坏文件响亮拒启动（口径见 aux-archive）。
  auxArchiveFile: join(dataDir, "aux-archive.json"),
  asyncToolTasksFile: join(dataDir, "async-tool-tasks.json"),
  jobStore: {
    save: (record) => protocolStore.saveJobRecord(record),
    loadAll: () => protocolStore.loadJobRecords(),
  },
});
const toolsFiber = kernel.plugin(toolsHandle.options);
await toolsFiber.await();
const tools = toolsHandle.service();

// 挣得的自治（T-84 批六）：信任档位由同一事件日志派生——服务在
// 此建单例（订阅证据事件做自动收紧、折叠 trust/* 事件重建档位）；
// toolDefOf 走注册表活查，后注册工具的永不晋升声明同样生效。
// 档位只在管线 ask 分支被咨询，不绕过策略层；人的授予/降级面
// （decideProposal 等）是协议层集成缝，本装配先行只接求值面。
const trustService = new TrustService({
  log,
  toolDefOf: (name) => tools.registry.get(name)?.def,
});

// 无人值守装配（T-84 批七）：装配服务与信任服务同为日志派生单
// 例——每次运行装配期判定 mode、产出清单；分级声明表缺省为空
// （无声明的 external 工具在无人值守下不准入，U-5 保守缺省）。
// 启动先行 U-7 重启处置：上一进程遗留的、无人值守运行名下
// pending 票据直接落 deny（不等 TTL），计数响亮打到启动日志；
// InterruptHub 侧的同名处置在协议插件装配后另行接线（见下文
// protocol 装配处，T-84 批十三补接）。
//
// —— 分级声明表的运营录入面（T-84 批十三，收批七 §5.3）——
// 录入口＝env AF_UNATTENDED_DECLARATIONS（JSON 数组，元素形状即
// ExternalToolDeclaration），与 AF_PLUGIN_TRUSTED_KEYS /
// AF_BROWSER_CREDENTIALS 同为本入口的 JSON 注入先例。不配＝空表
// （批七保守缺省不变）。坏 JSON 整表作废＋响亮报错（fail-closed）；
// 单条形状不合规只丢该条并逐条响亮报错——丢条的方向是「该工具
// 不被声明」即无人值守不准入，仍在收紧侧。生效声明逐条打到启动
// 日志（工具/来源/级别/依据），且每次运行的装配清单
// （run/assembled 事件）本就带声明表，双面可审计。
function parseDeclarationEntry(entry: unknown, index: number): ExternalToolDeclaration | null {
  const reject = (problem: string): null => {
    console.error(
      `AF_UNATTENDED_DECLARATIONS entry ${index} rejected (${problem}); the tool stays undeclared and is not admitted unattended`,
    );
    return null;
  };
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return reject("not an object");
  const rec = entry as Record<string, unknown>;
  if (typeof rec.tool !== "string" || !rec.tool) return reject("tool missing");
  if (typeof rec.basis !== "string" || !rec.basis) return reject("basis missing");
  const riskClass = rec.riskClass;
  if (!isValidRiskClass(riskClass)) return reject(`riskClass invalid: ${String(riskClass)}`);
  const serverId = typeof rec.serverId === "string" && rec.serverId ? rec.serverId : undefined;
  const pluginId = typeof rec.pluginId === "string" && rec.pluginId ? rec.pluginId : undefined;
  if ((serverId === undefined) === (pluginId === undefined)) {
    return reject("exactly one of serverId/pluginId is required");
  }
  return {
    tool: rec.tool,
    riskClass,
    basis: rec.basis,
    ...(serverId !== undefined ? { serverId } : { pluginId: pluginId as string }),
  };
}
function loadUnattendedDeclarations(): ExternalToolDeclaration[] {
  const raw = env.AF_UNATTENDED_DECLARATIONS;
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.error(
      "AF_UNATTENDED_DECLARATIONS is not valid JSON; unattended declaration table starts empty (fail-closed)",
    );
    return [];
  }
  if (!Array.isArray(parsed)) {
    console.error(
      "AF_UNATTENDED_DECLARATIONS is not a JSON array; unattended declaration table starts empty (fail-closed)",
    );
    return [];
  }
  const out: ExternalToolDeclaration[] = [];
  parsed.forEach((entry, index) => {
    const decl = parseDeclarationEntry(entry, index);
    if (decl) out.push(decl);
  });
  return out;
}
const unattendedDeclarations = loadUnattendedDeclarations();
const assemblyService = new AssemblyService({
  log,
  ...(unattendedDeclarations.length > 0 ? { declarations: unattendedDeclarations } : {}),
});
for (const decl of unattendedDeclarations) {
  console.error(
    `unattended declaration: tool "${decl.tool}" (${decl.serverId !== undefined ? `server ${decl.serverId}` : `plugin ${decl.pluginId}`}) declared ${decl.riskClass} — ${decl.basis}`,
  );
}

// 审批后续（T-84 批八）：精确名单与预审标注同为日志派生单例——
// 名单由 approval/list-changed 事件流折叠重建（变更只能经名单服
// 务的人工/装配通道落账，本装配先行只接管线求值面：Block 硬拦
// 与 governed＋attended 的 Allow 减问）；预审是纯派生计算面
// （确定性规则读审计/信任计数），只产卡面标注、永不放行。
const approvalListService = new ApprovalListService({ log });
const preReviewService = new PreReviewService({ log });
// 任务树 grant 批（2026-11-22）：血缘 provider 与 N-8 类授权服务各
// 建单一实例，同时注入管线咨询侧（buildLoop）与 faces 落账侧、以及
// 分派登记侧（teamDispatcher）——三侧同一对象、同一根键。
const dispatchLineageProvider = new DispatchLineageProvider({ log });
const taskClassGrantService = new TaskClassGrantService({ log });
// 发起门三档判定（T-166 一期）：单一实例注入管线咨询侧
// （buildLoop）、两件委派工具的执行器侧与协议层 run 登记侧
// （onRunComposer）——三侧同一对象、同一份 run 登记。目标清单
// 与根解析经回调晚绑定到 teamDispatcher（装配在下方才建成，
// 回调只在判定/登记时求值，届时实例已就绪）。
const delegationGateService = new DelegationGateService({
  rootOf: (sessionId) => teamDispatcher.rootOfSession(sessionId),
  targetsOf: (userId, sessionId) => teamDispatcher.delegableTargets(userId, sessionId),
});
const recoveredTickets = assemblyService.denyRecoveredUnattendedTickets({
  guard: approvalGuard,
});
if (recoveredTickets.guardVoided.length > 0) {
  console.error(
    `assembly recovery: ${recoveredTickets.guardVoided.length} pending approval ticket(s) from unattended runs denied on restart (U-7); attended tickets untouched`,
  );
}

// T-34 OSINT 用户名存在性检索：内置工具（external 档——策略默认
// 逐次审批），探测走生产 fetch 实现。工作区可选放扩展注册表
// osint-sites.local.json（同名覆盖内置表）：文件坏了响亮报错并
// 按空扩展装配，绝不静默吞、也绝不拖垮启动。
function loadOsintLocalSites(): OsintSiteEntry[] {
  const path = join(workspace, "osint-sites.local.json");
  if (!existsSync(path)) return [];
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!Array.isArray(parsed)) throw new Error("top level is not an array");
    return parsed as OsintSiteEntry[];
  } catch (error) {
    console.error(
      `osint-sites.local.json is not usable (${errorMessage(error) /* D188 */}); starting with the built-in registry only`,
    );
    return [];
  }
}
registerOsintTool(tools.registry, {
  probe: createFetchOsintProbe(),
  extraSites: loadOsintLocalSites(),
});

// —— T-37 一方签名者：BotWork 自签插件（情绪包）的密钥对持久化
// 在 data/plugins/botwork-signer.json（不存在则生成）；公钥以
// signer 名 "botwork" 并入信任名单。私钥只落本机数据目录（与
// 保险库同信任级），永不经任何面流出。
const emotionSignerFile = join(dataDir, "plugins", "botwork-signer.json");
let emotionSigner: { publicKeyPem: string; privateKeyPem: string } | undefined;
try {
  if (existsSync(emotionSignerFile)) {
    emotionSigner = JSON.parse(readFileSync(emotionSignerFile, "utf8")) as {
      publicKeyPem: string;
      privateKeyPem: string;
    };
  } else {
    emotionSigner = generateSignerKeyPair();
    mkdirSync(dirname(emotionSignerFile), { recursive: true });
    writeFileSync(emotionSignerFile, JSON.stringify(emotionSigner), "utf8");
  }
} catch (error) {
  console.error(
    `botwork signer unavailable (${errorMessage(error) /* D188 */}); first-party plugin packages cannot be materialized`,
  );
  emotionSigner = undefined;
}

// 批 7 插件面：信任名单经 AF_PLUGIN_TRUSTED_KEYS（JSON：signer→Ed25519
// 公钥 PEM）注入，缺省空名单＝一切安装拒（fail-closed；批四十一
// 后唯一的关验签路径是治理策略 signature=off，即自由轨装配，
// 不再是某个面自己的开关）；
// 插件密钥经 AF_PLUGIN_SECRET_<NAME> 注入（宿主代调用，插件只见名）；
const pluginTrust: TrustList = (() => {
  const entries: Record<string, string> = {};
  if (env.AF_PLUGIN_TRUSTED_KEYS) {
    try {
      Object.assign(entries, JSON.parse(env.AF_PLUGIN_TRUSTED_KEYS) as Record<string, string>);
    } catch {
      console.error("AF_PLUGIN_TRUSTED_KEYS is not valid JSON; plugin trust list starts empty");
    }
  }
  if (emotionSigner) entries["botwork"] = emotionSigner.publicKeyPem;
  return new Map(Object.entries(entries));
})();
const pluginPackagesDir = join(dataDir, "plugin-packages");
mkdirSync(pluginPackagesDir, { recursive: true });
// T-37 情绪包物化：签名 bundle 落本地安装根（用户在插件面自选
// 安装——可选插件不自动安装、不自动启用）。内容变了才重写。
if (emotionSigner) {
  const manifest = emotionPluginManifest(`http://127.0.0.1:${port}/internal/emotion`);
  const bundle = JSON.stringify(
    { manifest, signature: signManifest(manifest, "botwork", emotionSigner.privateKeyPem) },
    null,
    2,
  );
  const packageFile = join(pluginPackagesDir, "me.example.emotion.json");
  if (!existsSync(packageFile) || readFileSync(packageFile, "utf8") !== bundle) {
    writeFileSync(packageFile, bundle, "utf8");
  }
}
// —— 托管面插件启用窄口批 A（2026-11-22）装配常量：市场基址与
// 五工具共用同一 env（AF_MARKET_BASE_URL，缺省官方市场）；平台
// 域名单＝市场基址主机名（托管闸的端点域校验）；权益密钥槽
// AF_PLUGIN_ENTITLEMENT_SECRET 独立于托管票钥，未配＝调用期权
// 益强制关（窄口缺省关口径，余项照常）。——
const marketBaseUrl = env.AF_MARKET_BASE_URL ?? "https://plugin.example.com";
const marketPlatformHosts: string[] = (() => {
  try {
    return [new URL(marketBaseUrl).hostname.toLowerCase()];
  } catch {
    return [];
  }
})();
const pluginEntitlementSecret = env.AF_PLUGIN_ENTITLEMENT_SECRET || undefined;

// —— 权益断言刷新接线（窄口点亮收尾小批，2026-11-22）：断言 TTL
// 30 分钟，过期后付费件调用原本只能重装恢复；本接线让 host 在过
// 期时经站点内部刷新面自动续签（POST /internal/plugins/
// entitlement-refresh，批 B 已上线）。内部面口径与商店目录面逐
// 字同源：同一把内部密钥（AF_SHOP_INTERNAL_SECRET／
// BW_SHOP_INTERNAL_SECRET，与站点 BOTSWORK_SHOP_INTERNAL_SECRET
// 同值）、同一基址链（AF_SHOP_CATALOG_URL／BW_SITES_URL／缺省
// 127.0.0.1:8899）。密钥缺省＝不构造 refresher（host 无刷新能
// 力、过期即拒），行为与未接线时逐字一致。——
const entitlementRefreshSecret = env.AF_SHOP_INTERNAL_SECRET || env.BW_SHOP_INTERNAL_SECRET || "";
const pluginEntitlementRefresh = entitlementRefreshSecret
  ? createSitesEntitlementRefresher({
      baseUrl: resolveSitesBaseUrl(env),
      secret: entitlementRefreshSecret,
    })
  : undefined;
if (pluginEntitlementRefresh) {
  console.log("plugins: entitlement refresher wired to sites internal face");
}

const pluginsHandle = pluginsPlugin(kernel, {
  dataDir,
  trustList: pluginTrust,
  // 治理策略（批四十一）：PluginHost 消费 signature 旋钮。
  governancePolicy,
  adapters: adapters as Map<string, VendorAdapter>,
  secrets: (name) => env[`AF_PLUGIN_SECRET_${name.toUpperCase()}`],
  localInstallRoots: [pluginPackagesDir],
  // 窄口四动作面：2026-11-22 随 1.8.3 点亮（B 批站点接线＋断言
  // 密钥双边同值注入已齐）。A 批期间曾按主会话裁定全暗（不传
  // marketBaseUrl、四动作面不构造）；闸的 hosted 维度与漏检关闭
  // 在工具面与策略闸内，与本装配无关。
  marketBaseUrl,
  platformHosts: marketPlatformHosts,
  ...(pluginEntitlementSecret ? { entitlementSecret: pluginEntitlementSecret } : {}),
  ...(pluginEntitlementRefresh ? { entitlementRefresh: pluginEntitlementRefresh } : {}),
});
const pluginsFiber = kernel.plugin(pluginsHandle.options);
await pluginsFiber.await();
const pluginsService = pluginsHandle.service();

// —— AI 自装插件批（2026-11-21）：市场工具五件注册进共享注册表——
// browse/install（策略闸封顶的自装快路）/install_with_approval
// （管线审批卡）/list_installed/uninstall。市场基址经
// AF_MARKET_BASE_URL 注入（缺省官方市场 plugin.example.com；
// 自托管可指自家镜像，盒测指测试副本）。设计正本
// ai-plugin-autoinstall-design-2026-11-21.md。
registerPluginMarketTools(tools.registry, {
  host: pluginsService.host,
  store: pluginsService.store,
  trustList: pluginTrust,
  log,
  marketBaseUrl,
  // 窄口批 A：托管 actor 走闸时的端点域名单与权益密钥槽。
  platformHosts: marketPlatformHosts,
  ...(pluginEntitlementSecret ? { entitlementSecret: pluginEntitlementSecret } : {}),
});

// —— T-37 情绪引擎装配：引擎本体进程内（订阅日志＋循环缝＋投影
// 文件），启用门读插件 me.example.emotion 的记录——未装/停用时
// gate 回 undefined，引擎恒沉默（不落事件、beginTurn 恒 proceed），
// 循环行为与未接情绪层逐字节一致。可选插件：不自动安装/启用。
const emotionEngine = new EmotionEngine({
  log,
  stateFile: join(dataDir, "plugins", "emotion-state.json"),
  gate: () => {
    const record = pluginsService.host.get(EMOTION_PLUGIN_ID);
    if (!record) return undefined;
    const live =
      record.state === "enabled" ||
      (record.state === "update-pending" && record.pendingUpdate?.prevState === "enabled");
    if (!live) return undefined;
    return resolveEmotionSettings(record.settings);
  },
});
emotionEngine.start();

// —— T-33 G1 装配演进：供应商配置库 ——
// 保险库：AF_VAULT_PASSWORD 给出时打开（不存在则创建）data/vault.json
// 并解锁；缺省/失败时配置面照常工作，但带 key 的保存响亮拒绝
// （vault-unavailable），密钥永不落明文。默认实例可映射到原生
// 供应商时，网关路由与凭据解析改走配置库（eff* 变量）；否则与
// 此前 env 装配逐字节一致。custom 类默认实例（端点只在实例行
// 上、三元组装不下）由下方钉链解析喂入 run 引擎（方案 B），不
// 经 eff* 三元组。
let providerVault: PersistentVault | undefined;
if (env.AF_VAULT_PASSWORD) {
  try {
    const vaultPath = join(dataDir, "vault.json");
    providerVault = existsSync(vaultPath)
      ? PersistentVault.open(vaultPath)
      : PersistentVault.create(vaultPath, env.AF_VAULT_PASSWORD);
    if (providerVault.locked) providerVault.unlock(env.AF_VAULT_PASSWORD);
  } catch (error) {
    console.error(
      `credential vault unavailable (${errorMessage(error) /* D188 */}); provider keys cannot be saved until this is fixed`,
    );
    providerVault = undefined;
  }
}
/* loopcont44: bind figma PAT resolution once the vault exists. */
figmaVaultHolder44.get = (ref) => providerVault?.get(ref);
const providerConfigDir = join(dataDir, "providers");
mkdirSync(providerConfigDir, { recursive: true });
const providerConfig = await ProviderConfigService.open({
  dir: providerConfigDir,
  ...(providerVault ? { vault: providerVault } : {}),
  // Vertex 令牌交换出网足迹（W2-26 补覆盖）：与模型出网同账同伪
  // 会话，只记 host——交换端点是运营者配置的实例带出来的。
  onVertexEgress: (info) => {
    log.append(EGRESS_LOG_SESSION, EventTypes.NetEgress, {
      channel: "model-access",
      host: info.host,
      outcome: info.outcome,
      via: info.via,
    });
  },
});
providerConfigService = providerConfig;
// Vertex 直连预热：为已配置的 vertex 实例换取首枚访问令牌（凭据
// 解析面 keyForInstance 是同步的，只能读托管缓存——预热必须赶在
// 默认实例钉链解析之前）。失败逐行响亮记账、不连坐其余装配；令
// 牌一小时过期，另起 5 分钟定时刷新（进程同寿、unref 不拦退出）。
const vertexPrime = await providerConfig.primeVertexTokens();
for (const row of vertexPrime) {
  if (row.ok) {
    console.log(`access: vertex instance ${row.instanceId} token primed for ${row.detail}`);
  } else {
    console.error(`access: vertex instance ${row.instanceId} unavailable: ${row.detail}`);
  }
}
if (vertexPrime.length > 0) {
  const vertexRefreshTimer = setInterval(() => {
    void providerConfig.refreshVertexTokens();
  }, 5 * 60 * 1000);
  vertexRefreshTimer.unref?.();
}
console.log(
  `access: domain allowlist active (${accessAllowlist.entries().length} entries: ${accessAllowlist.entries().join(", ")})`,
);
const defaultRoute = providerConfig.defaultRoute();
const effVendor = defaultRoute?.vendor ?? vendor;
const effTrack = defaultRoute?.track ?? track;
const effModel = defaultRoute?.model ?? model;
const effModelKey =
  effVendor && effModel ? `${effVendor}/${effTrack}/${effModel}` : "unconfigured/none/none";

// —— 默认实例钉链（Fable 默认路由批，方案 B）——
// 默认实例若是 custom 类（目录条目无 nativeVendor、厂商不在
// VENDOR_SPECS），defaultRoute() 恒为 undefined：实例的 baseUrl
// 没有通道进平台 run（provider-config 的厂商门是刻意红线，不
// 弯）。此处用配置服务的现成 public 面（defaultId/getInstance/
// callFor/keyForInstance）把默认实例解析成与 modelCredChainEntry
// 同形的凭据式条目（vendor 恒 openai-compatible），无凭据 run 与
// 装配内副调用（判官/审查员/提示词评测）在原生路由缺位时钉这
// 条链出网——复用网关既有 cred 机器（端点按尝试作用域放行、不
// 查平台凭据解析、不进平台钥账本，与 modelCred 同口径）。准入
// 四条缺一不钉：defaultRoute 无路由、厂商不在 VENDOR_SPECS、
// 端点与钥齐备、模型清单非空；不满足即回落既有 env/503 语义。
// 无默认实例、或默认实例能走 defaultRoute（原生厂商）时恒为
// undefined，装配行为与此前逐字节一致。
interface DefaultInstancePin {
  entry: { vendor: string; track: string; model: string; apiKey: string; baseUrl: string };
  modelKey: string;
  models: readonly string[];
  instanceId: string;
}
const resolveDefaultInstancePin = (
  onKeyMissing?: (instanceId: string) => void,
): DefaultInstancePin | undefined => {
  if (providerConfig.defaultRoute()) return undefined;
  const id = providerConfig.defaultId;
  if (!id) return undefined;
  const instance = providerConfig.getInstance(id);
  if (!instance) return undefined;
  const call = (() => {
    try {
      return providerConfig.callFor(instance);
    } catch {
      return undefined;
    }
  })();
  if (!call || VENDOR_SPECS[call.vendor] || !call.baseUrl) return undefined;
  const apiKey = providerConfig.keyForInstance(instance);
  if (!apiKey) {
    // 已走到这里＝custom 类默认实例端点齐备、只差钥读不到（保
    // 险库未解锁/钥缺失）：装配期经回调响亮告警，不静默回落。
    onKeyMissing?.(id);
    return undefined;
  }
  const model = call.models[0];
  if (!model) return undefined;
  // 快照冻结（双家审计硬化）：entry 被 run 引擎/判官/审查员/评
  // 测多方共享同一引用，冻结防任何消费方误改端点/钥；变更只经
  // 重启换快照，与 eff* 快照纪律一致。Vertex 实例是唯一例外：
  // 其钥是托管换出的短期令牌（一小时过期），冻结装配期那一枚
  // 等于一小时后全链 401——apiKey 改访问器现读托管缓存（端点/
  // 模型仍是冻结快照），读不到时回空串让本次调用诚实失败。
  const entry: DefaultInstancePin["entry"] = objectFreeze(
    providerConfig.isVertexInstance(instance)
      ? {
          vendor: "openai-compatible",
          track: call.track,
          model,
          baseUrl: call.baseUrl,
          get apiKey(): string {
            return providerConfig.keyForInstance(instance) ?? "";
          },
        }
      : {
          vendor: "openai-compatible",
          track: call.track,
          model,
          apiKey,
          baseUrl: call.baseUrl,
        },
  );
  return objectFreeze({
    entry,
    modelKey: `${entry.vendor}/${entry.track}/${model}`,
    models: call.models,
    instanceId: id,
  });
};
const defaultPin = resolveDefaultInstancePin((instanceId) =>
  console.error(
    `access: default provider instance ${instanceId} has an endpoint but no readable key (credential vault locked or key missing); credential-less runs fall back to the env route / engine-unavailable until this is fixed`,
  ),
);
if (defaultPin) {
  console.log(
    `access: default provider instance ${defaultPin.instanceId} pinned as credential chain (openai-compatible, model ${defaultPin.entry.model})`,
  );
}

// Key 配额账本单例（T-84 批二十四装配普查补接）：批二十 MF-10
// 的记账/停用/冷却挂在 Gateway 的 keyLedger 槽上，但网关插件工
// 厂此前没透传该槽、生产装配从未建过账本实例——本批建单例注
// 入网关；同一实例另喂 OpenRouter 对账器（对账比的正是网关自
// 家的分发计数，两处两本账则对账恒假）。
const keyQuotaLedger = new KeyQuotaLedger();
let gateway: ReturnType<typeof gatewayPlugin>["gateway"] | undefined;
// 网关恒装配（托管结合批改动）：此前仅在 env/默认实例路由可得时
// 才建——run 级凭据（用户自带钥）不依赖平台配置也须能出网，故网关
// 本体改为恒建；无路由时 routes 以「解析即空链」兜底，非凭据调用
// 在网关以 route-empty fail-closed（buildLoop 对无凭据 run 仍先行
// 以 engine-unavailable 拒，口径不变）。其余消费点（Router 判官/
// 记忆/对账）各自的 effVendor/effModel 守卫不变，行为逐字一致。
{
  const handle = gatewayPlugin(kernel, {
    transport: guardedTransport,
    routes:
      effVendor && effModel
        ? [{ vendor: effVendor, track: effTrack, model: effModel }]
        : () => [],
    env,
    credentialResolver: (vendorId: string) =>
      providerConfig.credentialFor(vendorId) ?? pluginsService.host.credentialResolver(vendorId),
    keyLedger: keyQuotaLedger,
  });
  const fiber = kernel.plugin(handle.options);
  await fiber.await();
  gateway = handle.gateway;
  console.log("gateway: key quota ledger wired (MF-10 auth-failure bookkeeping active)");
}

const protocolHandle = protocolPlugin(kernel, {
  modelKey: effModelKey,
  store: protocolStore,
  ...(env.AF_APPROVAL_TIMEOUT_MS
    ? { approvalTimeoutMs: Number(env.AF_APPROVAL_TIMEOUT_MS) }
    : {}),
  ...(hostedApprovalTimeoutMs !== undefined ? { hostedApprovalTimeoutMs } : {}),
});
const protocolFiber = kernel.plugin(protocolHandle.options);
await protocolFiber.await();
const protocol = protocolHandle.service();
// 服务管线审批闸接线（T-84 批二十三收尾点名修复）：tools 插件
// 装配时 hub 尚不存在，服务管线（tools.pipeline）此前恒无闸——
// 经它出手的 ask 类调用一律 approval-unavailable fail-closed，
// 批二十三绑到此管线的 SkillStepExecutor 因此在生产装配下沙箱
// 试跑的 write 类步全拒、启用门不可达（e2e 实证，见批二十三报
// 告第七节）。在此把与循环同一只 ProtocolApprover（同一 hub、
// 同一审批队列面）经 attachGate 晚绑定挂上：ask 照常开票问人，
// 未挂窗口与 fail-closed 语义不变。请求/裁决转换与 AgentLoop
// 循环闸同式（allow-edited 归一为 allow＋editedArgs；D89 收口
// pipeline decideViaLoopApprover，本面不透传 timeoutRejected）。
tools.attachGate({
  decide: (request) => decideViaLoopApprover(request, protocol.approver),
});
// U-7 重启处置的 hub 侧（T-84 批十三补接，收批七 §5.1）：hub 由
// 协议插件持有，装配到此才拿到实例——插件构造时已 recover() 收回
// 上次进程的未决中断，此时把其中属于无人值守运行的待批直接落
// deny（与守卫侧同一 AssemblyService 处置面，两面同口径；守卫侧
// 已在装配前段接线，此处不重复传 guard，处置天然幂等）。计数响
// 亮打到启动日志。attended 运行的中断一律不动。
const hubRecovered = assemblyService.denyRecoveredUnattendedTickets({
  hub: protocol.hub,
});
if (hubRecovered.hubDenied.length > 0) {
  console.error(
    `assembly recovery: ${hubRecovered.hubDenied.length} pending interrupt(s) from unattended runs denied on restart (U-7, interrupt hub); attended interrupts untouched`,
  );
}
// R-1 双面作废接线（T-84 批十六，收批十三 R-1）：MCP 工具定义
// 哈希 diff 触发时，同点作废信任授予与未决审批卡。此前两边只有
// 定义＋测试、无生产调用点——工具中途变定义时旧卡不会作废、旧
// 授予不会回 T0，是在线风险面，本装配在此收口。处理器经 tools
// 插件的 attach 晚绑定（trust/hub 此时才存在，与 U-7 hub 侧同
// 例）；作废纪律按装配策略的 approval 旋钮行事（批四十一贯
// 通）——default＝治理轨作废重出（我方自选纪律，比主流静默刷
// 新更严，不称行业通例，见 mcp-change-handler），relaxed＝自由
// 轨只落账静默刷新。
tools.attachMcpToolsChangedHandler(
  createMcpToolsChangedHandler({
    log,
    trust: trustService,
    hub: protocol.hub,
    policy: governancePolicy,
  }),
);
registerRenderTool(tools.registry, { catalog: protocol.catalog, log });
// 对话选择工具 ask_choice（2026-11-22 选项按钮化批）：与 render 工具
// 同点晚绑定——hub 由协议插件持有、装配到此才存在。模型列选项改调
// 本工具开 choice 中断挂起等点选（行为规程在 platform-facts 行为段），
// 与审批共用 hub 的到期自解/恢复/审计语义，但不带任何授权含义。
registerChoiceTool(tools.registry, { hub: protocol.hub });
registerAskUserTool(tools.registry, { hub: protocol.hub }); /* loopcont36 */
// MCP 授权卡（2026-12-14）：URL elicitation park 到同一 hub 出
// 审批卡；presentUrl 只进内存保险库、经归属校验一次性揭示，
// 永不入卡面 detail/日志（见 tools/mcp.ts 授权卡段）。
attachMcpAuthHub(protocol.hub);

// 批 6 浏览器面：保险库种子经 AF_BROWSER_CREDENTIALS（JSON 数组
// [{ref,domain,username,password}]）注入，缺省空库（凭据永不落盘于框架侧）。
let browserCredentials: SiteCredential[] = [];
if (env.AF_BROWSER_CREDENTIALS) {
  try {
    const parsed = JSON.parse(env.AF_BROWSER_CREDENTIALS) as SiteCredential[];
    if (Array.isArray(parsed)) browserCredentials = parsed;
  } catch {
    console.error("AF_BROWSER_CREDENTIALS is not valid JSON; browser vault starts empty");
  }
}
// 远程浏览器后端（T-155 接线批）：AF_BROWSER_REMOTE_URL 配了才
// 启用（host-b 分配服务，如 http://browser-allocator.example.invalid:8901）；令牌不走
// env 值、走文件——AF_BROWSER_REMOTE_TOKEN_FILE 指向 0600 令牌
// 文件（生产副本 /path/to/configured-file），启动时读入内存、永不
// 入日志。URL 配了但令牌读不到：响亮告警＋照常装配，分配时由分
// 配器以 remote-browser-misconfigured 明确报错（不静默降级）。
let browserRemote: RemoteBrowserConfig | undefined;
if (env.AF_BROWSER_REMOTE_URL) {
  const tokenFile = env.AF_BROWSER_REMOTE_TOKEN_FILE;
  let token = "";
  if (tokenFile) {
    try {
      token = readFileSync(tokenFile, "utf8").trim();
    } catch {
      token = "";
    }
  }
  if (!token) {
    console.error(
      `browser: AF_BROWSER_REMOTE_URL is set but no token could be loaded (AF_BROWSER_REMOTE_TOKEN_FILE=${tokenFile ?? "(unset)"}); remote browser allocations will fail loudly until this is fixed`,
    );
  }
  browserRemote = { apiBase: env.AF_BROWSER_REMOTE_URL, token };
  console.log(
    `browser: remote backend configured at ${env.AF_BROWSER_REMOTE_URL} (token ${token ? "loaded from file" : "MISSING"})`,
  );
}
const browserHandle = browserPlugin(kernel, {
  attachmentsDir: join(dataDir, "attachments"),
  credentials: browserCredentials,
  ...(browserRemote ? { remote: browserRemote } : {}),
  manager: {
    ...(env.AF_BROWSER_IDLE_MS ? { idleMs: Number(env.AF_BROWSER_IDLE_MS) } : {}),
    ...(env.AF_BROWSER_MAX ? { maxConcurrent: Number(env.AF_BROWSER_MAX) } : {}),
  },
});
const browserFiber = kernel.plugin(browserHandle.options);
await browserFiber.await();
const browser = browserHandle.service();
// 事实段浏览器后端形态（T-155 接线批）：远程配了报 remote；本地
// 仅在本机真有 Chromium 可执行时报 local；两者皆无不喂——没浏
// 览器时不许对模型声称有，事实段组装逐字不变。
const browserBackendForFacts: "remote" | "local" | undefined =
  browser.manager.backendKind === "remote"
    ? "remote"
    : resolveChromiumExecutable()
      ? "local"
      : undefined;
browser.manager.attachHub(protocol.hub);
pdfPrinterHolder36 = (html: string) => browser.manager.printHtmlToPdf(html); /* loopcont36 */
// 桌面控制权（身体 B3）：per-bot 单控制者，与浏览器接管同语义；
// hub 同源晚绑定。装配恒构造（无桌面连接时闸/钩子不触发），
// faces 接管面经 protocol options.desktop 消费。
const desktopControl = new DesktopControl({ log });
desktopControl.attachHub(protocol.hub);
console.log("desktop: control service wired (takeover via faces /api/desktop/control)");
browser.manager.viewerLinkHook = ({ linkId, url, expiresAt }) => {
  protocol.bridge.noteViewerLink(linkId, url, expiresAt);
};
browser.registerTools(tools.registry);
// 媒体工具图片发布面（1.6.5）：view_image 与 browser_screenshot
// 共用同一附件面（AttachmentStore）——browser 在装配序上后于
// tools 建成，故经 attachMediaPublisher 晚绑定（与 attachGate
// 同例）。发布前先经内联归一化（与 1.6.3 上传消费同口径）：
// bmp/ico 转码为真 PNG、可视四格式按真实类型原样登记、avif/
// 未知格式不发布（回 undefined，view_image 走诚实回落）；引用
// 尺寸以头部嗅探为准，嗅不到回 0（仅元信息缺失、本体照常）。
tools.attachMediaPublisher((_absPath, bytes) => {
  const normalized = normalizeInlineImage(bytes);
  if (!normalized.ok) return undefined;
  const dims = sniffImageDimensions(normalized.bytes) ?? { width: 0, height: 0 };
  const ref = browser.attachments.put(normalized.bytes, dims, {
    contentType: normalized.mediaType,
  });
  return { ref: ref.ref, url: ref.url };
});
// U4 工具结果图解析缝晚绑定：网关在装配序上先于 browser 建成，
// 附件面就绪后把 AttachmentStore 读面接上——出网前网关按链能力
// （tool-result-image）把 att-* 图片块解析成 data URL；引用失效
// （LRU 清理）回 undefined 走注记降级＋gateway/degraded 留痕。
gateway().attachToolImageResolver((ref) => {
  const bytes = browser.attachments.read(ref);
  if (!bytes) return undefined;
  const mediaType = browser.attachments.contentType(ref);
  return { bytes, ...(mediaType ? { mediaType } : {}) };
});

// 项目名册（T-84 特色批六，P-五02）：落盘于 data/projects.json，
// 纪律与技能/Teach 名册同纹路（启动载入、结构非法响亮拒启、变更
// 后整表原子落盘、关停再存）。装配序刻意在记忆面之前：记忆钩子
// 的 scopeForSession 闭包按会话反查本名册的项目归属（钩子只在
// run 时调用，届时名册早已落定）。消费面＝faces G13 项目组
// （/api/projects/*）＋loopFactory 的 projectContext 口（run 注
// 入）＋记忆 scope（见下方 loopHooks 接线）。
const projectsFile = join(dataDir, "projects.json");
const flushProjectStore = registryFlush("projects registry", projectsFile, persistProjectStore);
const projectStore = loadProjectStore(projectsFile, { onPersist: flushProjectStore });
const restoredProjectCount = projectStore.snapshot().projects.length;
if (restoredProjectCount > 0) {
  console.log(`projects: ${restoredProjectCount} project(s) restored from disk registry`);
}

// 批 8 记忆面：抽取/整合经网关调小模型（AF_MEMORY_MODEL 缺省同主模型，
// 计费与日志在网关层；未配网关时抽取 unavailable、工具＋整合仍可用）；
// 嵌入走本地 Ollama 通道（AF_EMBED_MODEL＋AF_EMBED_DIM 齐备才启用）；
// 定时整合经 AF_MEMORY_CONSOLIDATE_MS 开启（0/缺省＝只手动）。
// 睡眠巩固（W2-08）：裁判与抽取同链；闲时门读 runActivity（协议面
// onRunActivityChange 回填的在飞 run 数）；AF_MEMORY_DREAMING=1 时
// 定时整合改走睡眠巩固（带变更单），缺省仍走既有兜底整合。
const runActivity = { active: 0 };
// Per-bot 记忆抽取闸（1.6.3）：记忆装配早于 botProfiles 构造，
// 先以持有者占位（与 runActivity 同法），档案库就绪后回填判定
// ——档案 memory.extractFacts=false 的 bot 关闭轮末抽取。
const botExtractionGate: { disabledForBot?: (botId: string) => boolean } = {};
let memoryService: MemoryService | undefined;
let sessionTaskListsHolder36: SessionTaskLists | undefined; /* loopcont36 reconcile late-bind */
let embedderHolder37: OllamaEmbeddingProvider | undefined; /* loopcont37 KB reuse */
let memoryHooks: ReturnType<MemoryService["loopHooks"]> | undefined;
{
  const extractor =
    vendor && model
      ? new LlmFactExtractor(
          new GatewayModelEngine({
            gateway: gateway(),
            attribution: { userId: "web", botId: "web", runId: "slot:memory:extract" },
            chain: [{ vendor, track, model: env.AF_MEMORY_MODEL ?? model }],
          }),
        )
      : undefined;
  const consolidator =
    vendor && model
      ? new LlmBlockConsolidator(
          new GatewayModelEngine({
            gateway: gateway(),
            attribution: { userId: "web", botId: "web", runId: "slot:memory:consolidate" },
            chain: [{ vendor, track, model: env.AF_MEMORY_MODEL ?? model }],
          }),
        )
      : undefined;
  const embedder =
    env.AF_EMBED_MODEL && Number(env.AF_EMBED_DIM) > 0
      ? new OllamaEmbeddingProvider({
          ...(env.AF_OLLAMA_BASE ? { baseUrl: env.AF_OLLAMA_BASE } : {}),
          model: env.AF_EMBED_MODEL,
          dimensions: Number(env.AF_EMBED_DIM),
          transport: guardedTransport,
        })
      : undefined;
  embedderHolder37 = embedder; /* loopcont37 */
  /* loop58 KB embedding warm-up/probe: the first kb_search after a
     restart used to eat the Ollama cold load inside its 8s race and
     degrade to keyword-only (TEST50: 8.18s, embedding_unavailable,
     semantic 0 hits). Warm the local model at boot and keep it
     resident (keep_alive is 30m; probe every 25m). Local Ollama =
     zero provider cost; failure only logs — search degradation stays
     honestly flagged, never hidden. */
  if (embedder) {
    const warm58 = () => {
      embedder.embed(["warmup"]).then(
        () => console.log("kb: embedding warm-up ok"),
        (e) => console.log(`kb: embedding warm-up failed (${errorMessage(e) /* D188 */})`),
      );
    };
    warm58();
    const warmTimer58 = setInterval(warm58, 25 * 60 * 1000);
    warmTimer58.unref?.();
  }
  const consolidateMs = Number(env.AF_MEMORY_CONSOLIDATE_MS ?? 0);
  const dreamingJudge =
    vendor && model
      ? new LlmConsolidationJudge(
          new GatewayModelEngine({
            gateway: gateway(),
            attribution: { userId: "web", botId: "web", runId: "slot:memory:dream" },
            chain: [{ vendor, track, model: env.AF_MEMORY_MODEL ?? model }],
          }),
        )
      : undefined;
  const dreamingMaxCostRaw = Number(env.AF_MEMORY_DREAMING_MAX_COST_USD ?? 0);
  const memoryHandle = memoryPlugin(kernel, {
    dataDir,
    ...(extractor ? { extractor } : {}),
    extractionDisabledForBot: (botId) => botExtractionGate.disabledForBot?.(botId) ?? false,
    ...(consolidator ? { consolidator } : {}),
    ...(embedder ? { embedder } : {}),
    dreaming: {
      ...(dreamingJudge ? { judge: dreamingJudge } : {}),
      ...(vendor && model
        ? { modelKey: `${vendor}/${track}/${env.AF_MEMORY_MODEL ?? model}` }
        : {}),
      ...(dreamingMaxCostRaw > 0 ? { maxCostUsdPerRun: dreamingMaxCostRaw } : {}),
      idleCheck: () => (runActivity.active > 0 ? "foreground-active" : undefined),
    },
    ...(consolidateMs > 0
      ? {
          consolidation: {
            everyMs: consolidateMs,
            // M-04（收网关波移交 spec）：名单按名册装配期生成——
            // 全部在册 botId＋"web"，替换原写死 ["web"]。记忆装配
            // 早于主名册构造，consolidationBotIds 以只读折叠现算
            // （见 runtime/bots.ts）；节奏仍由 AF_MEMORY_CONSOLIDATE_MS 决定。
            botIds: consolidationBotIds(log),
            ...(env.AF_MEMORY_DREAMING === "1" ? { dreaming: true } : {}),
          },
        }
      : {}),
  });
  const memoryFiber = kernel.plugin(memoryHandle.options);
  await memoryFiber.await();
  const memoryFace = memoryHandle.service();
  memoryService = memoryFace.memory;
  memoryService.ensureSeedBlocks("web");
  // 项目 scope 接线（特色批六）：项目会话的召回按 project:<id>
  // 收窄、抽取强制打标同 scope——归属解析在装配侧（本闭包），
  // MemoryService 保持项目无知。非项目会话回 undefined＝不带
  // scope，钩子行为与此前逐字一致。
  memoryHooks = memoryService.loopHooks({
    scopeForSession: ({ sessionId }) => projectStore.scopeForSession(sessionId),
  });
  memoryFace.registerTools(tools.registry);
}

// 全量补迁接线（T-22）：技能库与上传暂存的产品装配实例——技能面
// 经 loopFactory 的 skillsContext 口进 AgentLoop（T-108 批三十起
// 按 run 的 actor 逐 bot 取值，本地形态回落产品面的 "web"）；上传
// 面进协议服务器（绑定逐请求 actor）。
// 技能名册持久化（T-84 批三十四，批二十九缺口②的装配接线）：
// 名册落盘于 data/skills.json——启动时载入并逐条复算 contentHash
// （篡改/损坏响亮抛错、拒绝带病启动，与 PluginStore.load 同纪律，
// 此处刻意不 catch）；运行期每次变更后整表原子落盘（写失败响亮
// 记录、内存名册不回滚，下一次变更整表重写自愈）；优雅关停时再
// 存一次（见文件末信号处理）。落盘形状即批二十九定的
// SkillStoreSnapshot（记录＋版本正文表＋指派＋确认/试跑/评测三
// 本绑定账）。空盘首启＝空表＋随后播种，与未接线前行为一致。
const skillsFile = join(dataDir, "skills.json");
const flushSkillStore = registryFlush("skills registry", skillsFile, persistSkillStore);
const skillStore = loadSkillStore(skillsFile, { onPersist: flushSkillStore });
const restoredSkillCount = skillStore.list().length;
if (restoredSkillCount > 0) {
  console.log(`skills: ${restoredSkillCount} skill(s) restored from disk registry`);
}
// Teach 录制表（T-84 TeachRecorder 立项批，深探账外缺口的生产接
// 线）：此前 recorder 只有库与测试——本装配之前生产进程里不存在
// 录制，UI 无从发起。落盘于 data/teach-recordings.json，纪律与技
// 能名册同纹路：启动时载入（结构层非法响亮抛错、拒绝带病启动，
// 此处刻意不 catch）；恢复时仍在 recording 态的录制由 restoreFrom
// 收尾为 stopped（舞台已随旧进程消失，已录事件保留）；运行期每
// 次变更后整表原子落盘（写失败响亮记录、内存录制不回滚，下一次
// 变更整表重写自愈）；优雅关停时再存一次（见文件末信号处理）。
// 消费面＝faces 的 G5 技能组 /api/skills/teach/*（见下方 faces 装
// 配），分级与技能组同段同序（托管整组不可达）。
const teachFile = join(dataDir, "teach-recordings.json");
const flushTeachRecorder = registryFlush("teach recordings", teachFile, persistTeachRecorder);
const teachRecorder = loadTeachRecorder(teachFile, { onPersist: flushTeachRecorder });
const restoredTeachCount = teachRecorder.snapshot().recordings.length;
if (restoredTeachCount > 0) {
  console.log(`teach: ${restoredTeachCount} recording(s) restored from disk`);
}
// Teach 舞台自动喂事件（T-84 施工批五）：录制开启期间，本会话
// 的浏览器工具调用经事件流旁路缝（EventLog.subscribe）自动入
// 录——两段提交（tool/result ok 才入）、停止即断、绑定 (user,
// bot) 最新 recording 态录制，纪律见 skills/teach-autofeed.ts。
// 桥是纯旁路：订阅者异常由 EventLog 计数兜底、桥内再自吞，
// 不侵入 loop 主链。
const teachAutoFeed = new TeachAutoFeed(teachRecorder);
teachAutoFeed.attach(log);
console.log("teach: auto-feed wired (session browser tool calls feed the active recording)");
// loop319 技能草稿待审表：落盘 data/task-drafts.json，纪律与技
// 能名册/teach 同纹路（坏表响亮抛错不 catch、变更整表原子落盘、
// 关停再存）。生产者＝ask_teammate 专家团 draftSkill opt-in，人
// 审面＝faces G5 /api/skills/task-drafts/*；待审≠入库≠启用。
const taskDraftsFile = join(dataDir, "task-drafts.json");
const flushTaskDraftPending = registryFlush("task draft pending", taskDraftsFile, persistTaskDraftPending319);
const taskDraftPending = loadTaskDraftPending319(taskDraftsFile, { onPersist: flushTaskDraftPending });
console.log("skills: task-draft pending-review store wired (expert-team draftSkill -> human review -> draft skill)");
// 领域包名册（T-84 批二十七，D-1＝A 一等记录）：与技能名册并列的包
// 数据面——导入/更新/卸载/启用集/包钉只在此实例上发生；包事件经
// note 桥落 "packages" 会话。注入运行时由批二十八的 packageInjector
// 经 loopFactory 的 packagesContext 口接线（见 buildLoop）；呈现读
// 面（名册/需求登记/setup/注入状态＋面 4 档案兜底视图）由批二十九
// 经 faces 的 packages 组接线（见下方 faces 装配）。
// 包名册持久化（T-84 批三十五，批三十四 §四登记的同型未接线）：
// 名册落盘于 data/packages.json——启动时在技能名册恢复之后载入
// （restoreFrom 对成员引用做结构对位，技能未恢复会响亮拒收，装
// 配序不许颠倒）并逐包复算包指纹（篡改/损坏响亮抛错、拒绝带病
// 启动，与技能名册同纪律，此处刻意不 catch）；运行期每次变更后
// 整表原子落盘（写失败响亮记录、内存名册不回滚，下一次变更整
// 表重写自愈）；优雅关停时再存一次（见文件末信号处理）。空盘
// 首启＝空表，与未接线前行为一致。
const packagesFile = join(dataDir, "packages.json");
const flushPackageStore = registryFlush("package registry", packagesFile, persistPackageStore);
const packageStore = loadPackageStore(packagesFile, {
  skills: skillStore,
  note: (type, data) => {
    log.append(PACKAGE_SESSION, type, data, { userId: "web", botId: "web" });
  },
  onPersist: flushPackageStore,
});
const restoredPackageCount = packageStore.list().length;
if (restoredPackageCount > 0) {
  console.log(`packages: ${restoredPackageCount} package(s) restored from disk registry`);
}
// 领域包注入器（T-84 批二十八）：注册表按 botId 索引现读名册，注入
// 器本身不写死任何 bot 名；botId 逐 run 由循环 actor 给定（产品面
// 恒为 "web"，团队分派子 run 为目标 bot），无 actor 时回落 "web"
// 与 skillsContext 的产品口径一致。
const packageInjector = new PackageInjector(packageStore);
// T-34 随附技能播种：侦查方法论（detective-method）随框架出厂，
// 启动时入册并指派给产品 bot；幂等，用户改过的版本不被覆盖。
seedBundledSkills(skillStore, { botId: "web" });
// W2-23 生活服务技能包播种：四件 draft 入册、不预指派——启用须
// 用户在面板逐件走完 life-pack 全闸（风险确认/试跑/触发评测）。
seedLifePackSkills(skillStore);
// loopcont38 官方技能包目录播种：14 件 draft 入册、不预指派，启用走全闸。
seedOfficialPackSkills(skillStore);
// R-2 真实现装配（T-84 批二十三）：触发判定面＝按技能当前内容
// 的 manifest 触发声明做确定性判定（不用模型判定；理由逐次落
// skill/trigger-decision 事件到专用会话，评测结论可复算）；
// 步骤执行面＝经工具管线 invoke 走既有治理链重演（审批/账本/
// 事件与日常工具调用同形，会话用技能专属沙箱 id）。
const skillTriggerJudge = createManifestTriggerJudge({
  resolve: (skillName) => {
    const record = skillStore.list().find((candidate) => candidate.name === skillName);
    const content = record ? skillStore.contentOf(record.id) : undefined;
    return content ? triggerDeclarationsFromContent(content) : undefined;
  },
  onDecision: (decision) => {
    log.append(
      "skill-trigger-evals",
      EventTypes.SkillTriggerDecision,
      { ...decision },
      { userId: "web", botId: "web" },
    );
  },
});
const skillStepExecutor = createPipelineStepExecutor({
  invoke: (name, args, context) => tools.pipeline.invoke(name, args, context),
  actor: { userId: "web", botId: "web" },
});
console.log("skills: manifest trigger judge + pipeline step executor wired (R-2)");
// 货架台账（T-84 特色批九，P-马09）：落盘于 data/shelf.json——与
// skills.json/packages.json 同级，备份迁移须一并带走（三份名册＋
// 本台账成对关系）。纪律与名册同纹路：启动载入（台账内部完整性
// 非法响亮拒启）、变更后整表原子落盘、关停再存；但台账是引用型
// ——目标侧合法漂移不拦启动（视图层呈 drifted/detached，设计
// §六）。MCP 连接面在此装配：策展预设走 createPresetTransport
// 原路（凭据经保险库 ref 解析，无保险库/缺 ref 响亮失败）；自备
// http 走同一 HTTP 传输工厂、token 同样只认保险库 ref；stdio 走
// StdioMcpTransport（无 shell、受限 env）。消费面＝faces G16
// 货架组（/api/shelf/*），分级与 G13/G14/G15 同段同序、托管整
// 组不可达。启动毕重连已装 MCP：逐条失败只落事件＋标 failed、
// 不拒启（端点未开是运维状态）。
const shelfFile = join(dataDir, "shelf.json");
const flushShelfService = registryFlush("shelf ledger", shelfFile, persistShelfService);
// 出网足迹（W2-26）：MCP 连接出网发账钩子（channel＝mcp，落
// "egress" 伪会话）；stdio 传输无 HTTP host，不在此列（未覆盖面）。
const mcpEgressHook = (info: {
  host: string;
  outcome: "allowed" | "denied";
  via: "operator-config";
}): void => {
  log.append(EGRESS_LOG_SESSION, EventTypes.NetEgress, {
    channel: "mcp",
    host: info.host,
    outcome: info.outcome,
    via: info.via,
  });
};
const shelfMcpClients = new Map<string, McpClient>();
const shelfService = loadShelfService(shelfFile, {
  skills: skillStore,
  packages: packageStore,
  mcp: {
    connect: async (spec) => {
      let transport: McpTransport;
      if (spec.presetId) {
        const preset = getMcpServerPreset(spec.presetId);
        if (!preset) throw new Error(`unknown MCP preset "${spec.presetId}"`);
        transport = createPresetTransport(preset, {
          resolveSecret: (ref) => providerVault?.get(ref),
          // args 占位（如 filesystem 预设的 {workspaceDir}）按本
          // 实例工作区根解析（身体 B2）；未给值的占位在工厂侧响亮
          // 拒绝，不许字面占位当路径传下去。
          argVars: { workspaceDir: workspace },
          onEgress: mcpEgressHook,
          // 桌面之手（身体 B3）：agent-desktop 操作的正是本机图形
          // 会话，须透传会话 env 才找得到桌面；仅此预设，名单是
          // mcp-presets 的钉死常量（契约测试钉住，不许在此加键）。
          ...(spec.presetId === AGENT_DESKTOP_SERVER_ID
            ? { envPassthrough: AGENT_DESKTOP_ENV_PASSTHROUGH }
            : {}),
        });
      } else if (spec.transport === "stdio") {
        if (!spec.command) throw new Error(`MCP server "${spec.id}": stdio spec needs a command`);
        transport = new StdioMcpTransport({
          command: spec.command,
          args: spec.args ?? [],
          // 自备规格与预设同一条 env 纪律（buildStdioEnv 共用）：
          // 字面 env 原样、envRefs 经保险库解析、缺凭据响亮拒绝。
          env: buildStdioEnv(spec, (ref) => providerVault?.get(ref)),
        });
      } else {
        if (!spec.url) throw new Error(`MCP server "${spec.id}": http spec needs a url`);
        const headers: Record<string, string> = {};
        if (spec.authType === "token") {
          if (!spec.credentialRef) {
            throw new Error(`MCP server "${spec.id}": token auth needs a credentialRef`);
          }
          const secret = providerVault?.get(spec.credentialRef);
          if (!secret) {
            throw new Error(
              `MCP server "${spec.id}": credential "${spec.credentialRef}" is not in the vault — refusing to connect without it`,
            );
          }
          headers.authorization = `Bearer ${secret}`;
        }
        transport = createHttpMcpTransport(spec.url, { headers, serverId: spec.id, onEgress: mcpEgressHook });
      }
      const client = new McpClient(transport);
      try {
        // 桌面之手（身体 B3）：agent-desktop 预设挂策展分类＋
        // 接管闸＋轨迹落定钩子；其余服务器逐字走缺省口径。
        // MCP 图像块发布面（身体接续批，Fable P2-6）：两路都接
        // 同一附件发布面（publishSenseImage 定义在本装配之后，
        // 闭包在调用时才求值——与 delivery 面同例）；未接此面
        // 时 registerToolSet 会在回执里响亮注明图像未呈现。
        const mcpImagePublisher = (bytes: Buffer): { ref: string; url: string } | undefined =>
          publishSenseImage(bytes);
        const registered =
          spec.presetId === AGENT_DESKTOP_SERVER_ID
            ? await tools.registerMcpServer(client, spec.id, {
                ...desktopMcpHooks({ control: desktopControl, log }),
                publishImage: mcpImagePublisher,
              })
            : await tools.registerMcpServer(client, spec.id, { publishImage: mcpImagePublisher });
        shelfMcpClients.set(spec.id, client);
        return { tools: registered.map((tool) => tool.name) };
      } catch (error) {
        await client.close().catch(() => {});
        throw error;
      }
    },
    disconnect: async (serverId) => {
      for (const def of tools.registry.list()) {
        if (def.source === "mcp" && def.serverId === serverId) tools.registry.unregister(def.name);
      }
      const client = shelfMcpClients.get(serverId);
      shelfMcpClients.delete(serverId);
      if (client) await client.close().catch(() => {});
    },
  },
  note: (type, data) => {
    log.append(SHELF_SESSION, type as (typeof EventTypes)[keyof typeof EventTypes], data, {
      userId: "web",
      botId: "web",
    });
  },
  onPersist: flushShelfService,
});
const restoredShelfCount = shelfService.snapshot().installs.length;
if (restoredShelfCount > 0) {
  console.log(`shelf: ${restoredShelfCount} install record(s) restored from disk ledger`);
}
const shelfReconnect = await shelfService.restoreConnections();
if (shelfReconnect.connected > 0 || shelfReconnect.failed > 0) {
  console.log(
    `shelf: MCP reconnect — ${shelfReconnect.connected} connected, ${shelfReconnect.failed} failed (failures are marked on the shelf, boot continues)`,
  );
}
// 安全记分卡下架留痕（W2-25 R-SC-11）：已装行所属策展条目若已
// 下架，逐条落 shelf/scorecard-delisted 事件——目录/规则变更必经
// 重启，启动时审一遍即完备（进程内下架集恒定）。
const shelfDelistedCount = shelfService.auditDelistedInstalls();
if (shelfDelistedCount > 0) {
  console.log(
    `shelf: ${shelfDelistedCount} installed item(s) belong to delisted catalog entries (scorecard audit events recorded; installs are flagged on the shelf)`,
  );
}
const uploadStore = new UploadStore(join(dataDir, "uploads"));
// 训练数据上传（T-71 设计 §2 一方内置模块）：服务恒装配，同意默认
// 关；平台侧 intake 端点另立设计、尚未落地，故此处不注入传输——
// 模块如实报 intake-not-configured（U-12），同意/精选/出箱/审计全
// 部本地可用，intake 就绪后在此注入 TrainingUploadTransport 即通。
const trainingUploadService = new TrainingUploadService({
  statePath: join(dataDir, "training-upload.json"),
  log,
});
console.log(
  `training-upload: consent ${trainingUploadService.status().enabled ? "on" : "off"} (device-level, default off), intake not configured`,
);
// 设备名册（批 13 注册表，P-马15 呈现面）：状态由事件日志折叠，
// 本实例只作 faces 的读写落点（读面前 sync、吊销落账）。
const deviceRegistry = new DeviceRegistry(log, RUNTIME_SESSION_ID);
deviceRegistry.sync();
// 离线语音听写（T-84 特色批七，P-五07）：whisper.cpp 引擎与模型
// 由部署环境自备、经 env 注入（AF_WHISPER_PATH/AF_WHISPER_MODEL/
// AF_WHISPER_LANG/AF_WHISPER_VAD_MODEL/AF_WHISPER_TIMEOUT_MS，
// 非 WAV 音频的转换器 AF_FFMPEG_PATH）——框架不下载、不随包分
// 发。服务恒装配：未配齐时 faces G14 的 status 如实回
// ready:false、转写 503（与模型未配时 run 回 503 同一诚实口
// 径），启动日志一行报明就绪态与成因。
const whisperTimeoutRaw = env.AF_WHISPER_TIMEOUT_MS;
const whisperTimeoutMs = whisperTimeoutRaw ? Number(whisperTimeoutRaw) : undefined;
if (
  whisperTimeoutRaw &&
  !(isPositiveFinite(whisperTimeoutMs) /* D190 */)
) {
  console.error(
    `AF_WHISPER_TIMEOUT_MS="${whisperTimeoutRaw}" is not a positive number of milliseconds; falling back to the dictation default (120000)`,
  );
}
// 引擎选择（语音输入批，2026-11-22）：缺省 whisper.cpp 本机
// 引擎（自托管形态的耳朵，配置面 AF_WHISPER_* 不变）；
// AF_STT_ENGINE=openai 时换云端转写端点（Whisper API 形态：
// AF_STT_BASE_URL/AF_STT_API_KEY/AF_STT_MODEL/AF_STT_
// TIMEOUT_MS）——托管服务器上没有本地 whisper 资产时用它，
// 引擎缝之上（听写面/轮次预处理）无感知。AF_STT_ENGINE 给了
// 未知值如实报错并回落 whisper.cpp，绝不静默换引擎。
const sttEngineKind = (env.AF_STT_ENGINE ?? "").trim().toLowerCase();
if (sttEngineKind && sttEngineKind !== "whisper" && sttEngineKind !== "openai") {
  console.error(
    `AF_STT_ENGINE="${env.AF_STT_ENGINE}" is not a known transcription engine (whisper|openai); falling back to whisper.cpp`,
  );
}
const sttTimeoutRaw = env.AF_STT_TIMEOUT_MS;
const sttTimeoutMs = sttTimeoutRaw ? Number(sttTimeoutRaw) : undefined;
if (
  sttTimeoutRaw &&
  !(isPositiveFinite(sttTimeoutMs) /* D190 */)
) {
  console.error(
    `AF_STT_TIMEOUT_MS="${sttTimeoutRaw}" is not a positive number of milliseconds; falling back to the cloud transcription default (120000)`,
  );
}
const dictationService = new DictationService({
  engine:
    sttEngineKind === "openai"
      ? new OpenAiTranscriptionEngine({
          ...(env.AF_STT_BASE_URL ? { baseUrl: env.AF_STT_BASE_URL } : {}),
          ...(env.AF_STT_API_KEY ? { apiKey: env.AF_STT_API_KEY } : {}),
          ...(env.AF_STT_MODEL ? { model: env.AF_STT_MODEL } : {}),
          ...(isPositiveFinite(sttTimeoutMs) /* D190 */
            ? { timeoutMs: sttTimeoutMs }
            : {}),
        })
      : new WhisperCppEngine({
          ...(env.AF_WHISPER_PATH ? { command: env.AF_WHISPER_PATH } : {}),
          ...(env.AF_WHISPER_MODEL ? { modelPath: env.AF_WHISPER_MODEL } : {}),
          ...(env.AF_WHISPER_LANG ? { language: env.AF_WHISPER_LANG } : {}),
          ...(env.AF_WHISPER_VAD_MODEL ? { vadModelPath: env.AF_WHISPER_VAD_MODEL } : {}),
          ...(isPositiveFinite(whisperTimeoutMs) /* D190 */
            ? { timeoutMs: whisperTimeoutMs }
            : {}),
        }),
  ...(env.AF_FFMPEG_PATH ? { ffmpegPath: env.AF_FFMPEG_PATH } : {}),
});
const dictationStatus = dictationService.status();
console.log(
  dictationStatus.ready
    ? `dictation: ${dictationStatus.engine} ready (model ${dictationStatus.model})`
    : `dictation: not ready (${dictationStatus.detail})`,
);
// 离线本地 TTS 播报（T-84 第二波 W2-11，P-五17）：与听写成对
// 的「说」——sherpa-onnx-offline-tts 二进制与 Kokoro 模型组文
// 件由部署环境自备、经 env 注入（AF_KOKORO_PATH/AF_KOKORO_
// MODEL_DIR 或单项 AF_KOKORO_MODEL/VOICES/TOKENS/DATA_DIR/
// LEXICON/RULE_FSTS，缺省声线 AF_KOKORO_SID，超时 AF_KOKORO_
// TIMEOUT_MS）——框架不下载、不随包分发。多语第二包（v1_0）
// 经 AF_KOKORO_MODEL_DIR_V10 等 *_V10 键并列注入（语音实现
// 批，2026-11-30），路由按（包, sid）走、sid 不许跨包混用。服务恒装配：未配齐
// 时 faces G18 的 status 如实回 ready:false、合成 503（与听
// 写同一诚实口径），启动日志一行报明就绪态与成因。
const kokoroTimeoutRaw = env.AF_KOKORO_TIMEOUT_MS;
const kokoroTimeoutMs = kokoroTimeoutRaw ? Number(kokoroTimeoutRaw) : undefined;
if (
  kokoroTimeoutRaw &&
  !(isPositiveFinite(kokoroTimeoutMs) /* D190 */)
) {
  console.error(
    `AF_KOKORO_TIMEOUT_MS="${kokoroTimeoutRaw}" is not a positive number of milliseconds; falling back to the speech default (120000)`,
  );
}
const kokoroSidRaw = env.AF_KOKORO_SID;
const kokoroSid = kokoroSidRaw ? Number(kokoroSidRaw) : undefined;
if (
  kokoroSidRaw &&
  !(typeof kokoroSid === "number" && Number.isInteger(kokoroSid) && kokoroSid >= 0 && kokoroSid <= 999)
) {
  console.error(
    `AF_KOKORO_SID="${kokoroSidRaw}" is not an integer speaker id between 0 and 999; falling back to speaker 0`,
  );
}
const kokoroThreadsRaw = env.AF_KOKORO_NUM_THREADS;
const kokoroThreads = kokoroThreadsRaw ? Number(kokoroThreadsRaw) : undefined;
if (
  kokoroThreadsRaw &&
  !(typeof kokoroThreads === "number" && Number.isInteger(kokoroThreads) && kokoroThreads >= 1 && kokoroThreads <= 8)
) {
  console.error(
    `AF_KOKORO_NUM_THREADS="${kokoroThreadsRaw}" is not an integer between 1 and 8; falling back to the speech default (2)`,
  );
}
const splitEnvList = (raw: string | undefined): string[] | undefined =>
  raw
    ? raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    : undefined;
const kokoroLexicon = splitEnvList(env.AF_KOKORO_LEXICON);
const kokoroRuleFsts = splitEnvList(env.AF_KOKORO_RULE_FSTS);
const kokoroSpeakerOpts = {
  ...(typeof kokoroSid === "number" && Number.isInteger(kokoroSid) && kokoroSid >= 0 && kokoroSid <= 999
    ? { defaultSpeaker: kokoroSid }
    : {}),
  ...(isPositiveFinite(kokoroTimeoutMs) /* D190 */
    ? { timeoutMs: kokoroTimeoutMs }
    : {}),
  ...(typeof kokoroThreads === "number" && Number.isInteger(kokoroThreads) && kokoroThreads >= 1 && kokoroThreads <= 8
    ? { numThreads: kokoroThreads }
    : {}),
};
const kokoroPrimaryEngine = new KokoroEngine({
  ...(env.AF_KOKORO_PATH ? { command: env.AF_KOKORO_PATH } : {}),
  ...(env.AF_KOKORO_MODEL_DIR ? { modelDir: env.AF_KOKORO_MODEL_DIR } : {}),
  ...(env.AF_KOKORO_MODEL ? { modelPath: env.AF_KOKORO_MODEL } : {}),
  ...(env.AF_KOKORO_VOICES ? { voicesPath: env.AF_KOKORO_VOICES } : {}),
  ...(env.AF_KOKORO_TOKENS ? { tokensPath: env.AF_KOKORO_TOKENS } : {}),
  ...(env.AF_KOKORO_DATA_DIR ? { dataDir: env.AF_KOKORO_DATA_DIR } : {}),
  ...(kokoroLexicon ? { lexiconPaths: kokoroLexicon } : {}),
  ...(kokoroRuleFsts ? { ruleFsts: kokoroRuleFsts } : {}),
  ...kokoroSpeakerOpts,
});
// 多语包 v1_0（语音实现批，2026-11-30）：与主包并列的第二包
//（英主路由＋日/西/法/意/葡/印地），经 AF_KOKORO_MODEL_DIR_
// V10（或单项 AF_KOKORO_MODEL_V10/VOICES_V10/TOKENS_V10/
// DATA_DIR_V10/LEXICON_V10）注入；任一 V10 键在场才装配，缺
// 席时服务只有主包——路由层对 v10 独占语言如实报包未装配。
// 二进制与主包共用（AF_KOKORO_PATH）。sid 是包内命名空间：
// 两包同号 sid 是完全不同的声线，路由恒按（包, sid）走
// SpeechService 的 packs 映射，不许混用。
const kokoroV10Configured = booleanValue(
  env.AF_KOKORO_MODEL_DIR_V10 || env.AF_KOKORO_MODEL_V10 || env.AF_KOKORO_VOICES_V10 || env.AF_KOKORO_TOKENS_V10,
);
const kokoroV10Lexicon = splitEnvList(env.AF_KOKORO_LEXICON_V10);
const kokoroV10Engine = kokoroV10Configured
  ? new KokoroEngine({
      ...(env.AF_KOKORO_PATH ? { command: env.AF_KOKORO_PATH } : {}),
      ...(env.AF_KOKORO_MODEL_DIR_V10 ? { modelDir: env.AF_KOKORO_MODEL_DIR_V10 } : {}),
      ...(env.AF_KOKORO_MODEL_V10 ? { modelPath: env.AF_KOKORO_MODEL_V10 } : {}),
      ...(env.AF_KOKORO_VOICES_V10 ? { voicesPath: env.AF_KOKORO_VOICES_V10 } : {}),
      ...(env.AF_KOKORO_TOKENS_V10 ? { tokensPath: env.AF_KOKORO_TOKENS_V10 } : {}),
      ...(env.AF_KOKORO_DATA_DIR_V10 ? { dataDir: env.AF_KOKORO_DATA_DIR_V10 } : {}),
      ...(kokoroV10Lexicon ? { lexiconPaths: kokoroV10Lexicon } : {}),
      ...kokoroSpeakerOpts,
    })
  : undefined;
const speechService = new SpeechService({
  engine: kokoroPrimaryEngine,
  packs: new Map([
    ["v11", kokoroPrimaryEngine],
    ...(kokoroV10Engine ? [["v10", kokoroV10Engine] as const] : []),
  ]),
  primaryPack: "v11",
});
const speechStatus = speechService.status();
console.log(
  speechStatus.ready
    ? `speech: kokoro ready (model ${speechStatus.model})`
    : `speech: not ready (${speechStatus.detail})`,
);
if (kokoroV10Engine) {
  const v10Status = kokoroV10Engine.readiness();
  console.log(
    v10Status.ready
      ? `speech: kokoro pack v10 ready (model ${v10Status.model})`
      : `speech: kokoro pack v10 not ready (${v10Status.detail})`,
  );
}
// 五官一期（2026-11-28）：眼＝滚动视觉缓冲（纯内存、120 秒窗
// 口、永不落盘）；嘴＝发声队列层坐在 SpeechService 之上（分句
// 队列/标记回执/显式打断）。两服务恒装配：眼睛工具与 speak 工
// 具在下方浏览器装配后注册（依赖附件发布面与浏览器管理器）。
// —— 五官二期装配（2026-11-29）——
// 授权账：落盘 data/senses-grants.json（与 automations 同形
// 态：写失败只记日志不拖垮主流程）；每次变更经 onChange 落
// senses/grant 事件（账本级记录、会话固定 "senses"；对话内审
// 批路径另有会话内同名事件，两处同源一事实、审计冗余可接
// 受）。恢复时脏行丢弃偏拒（SensesGrants.restore 纪律）。
const sensesGrantsPath = join(dataDir, "senses-grants.json");
const sensesGrantHooks = {
  onChange: (change: { kind: string; source?: unknown; group?: unknown }) => {
    try {
      writeFileSync(sensesGrantsPath, sensesGrants.serialize(), "utf8");
    } catch (error) {
      console.error(`senses: failed to persist grants: ${errorMessage(error) /* D188 */}`);
    }
    log.append("senses", EventTypes.SensesGrant, { ...change }, { userId: "system" });
  },
};
let sensesGrants: SensesGrants;
try {
  sensesGrants = existsSync(sensesGrantsPath)
    ? SensesGrants.restore(readFileSync(sensesGrantsPath, "utf8"), sensesGrantHooks)
    : new SensesGrants(sensesGrantHooks);
  console.log(`senses: grants ledger ready (${sensesGrants.groupGrants().length} group grant(s) on file)`);
} catch (error) {
  console.error(`senses: failed to restore grants (starting empty): ${errorMessage(error) /* D188 */}`);
  sensesGrants = new SensesGrants(sensesGrantHooks);
}
// 推送型敏感源暂存（screen/camera/phone）：所在面经 faces 推
// 入、眼睛经 captureNow 消费（敏感门在消费侧判，推入不产生
// 观看权）。
const pushedFrames = new PushedFrameStore();
// 看护订阅投递：变化帧/到期回执都经会话主循环投递一个
// automation 轮次（routerDispatch 先例）。deliver 闭包按运行
// 时引用 buildLoop/publishSenseImage（两者定义在本装配之
// 后，服务构造只存函数、装配期不调用）。
const deliverWatchTurn = async (delivery: WatchDelivery): Promise<void> => {
  const sub = delivery.subscription;
  const actor: ActorRef = { userId: sub.actor?.userId ?? "web", ...(sub.botId ? { botId: sub.botId } : {}) };
  let task: string;
  let imageRefs: string[] | undefined;
  if (delivery.kind === "expired") {
    task =
      `[eye_watch subscription ended] Subscription ${sub.id} (source ${sub.sourceId}) has ended: ` +
      (delivery.expiredReason === "budget"
        ? "its delivery budget (60 turns) is exhausted"
        : "its 30-minute lease expired") +
      `. It delivered ${delivery.budget.delivered} turn(s) in total. Tell the user the watch has ended and why, and offer to re-subscribe with eye_watch if they want it to continue. Do not re-subscribe on your own.`;
  } else {
    const published = delivery.frame ? publishSenseImage(delivery.frame.bytes) : undefined;
    if (published) imageRefs = [published.ref];
    task =
      `[eye_watch delivery] A changed keyframe arrived from watched source ${sub.sourceId}. Look at the attached frame and tell the user what changed and whether it needs their attention. ` +
      `Budget after this delivery: ${delivery.budget.remaining} of ${delivery.budget.maxDeliveries} turns left; the lease runs until ${isoFromMs(delivery.budget.leaseExpiresAt)}.` +
      (delivery.warning ? ` Budget warning: ${delivery.warning}` : "");
  }
  // 停托管：watch 投递复用根 run 登记的自有凭据（订阅在 BYOK
  // run 内创建、租约 30 分钟在登记 TTL 内）；托管租户无登记
  // 凭据时 buildLoop 闸响亮拒绝，不烧平台钥。
  const watchContext = runAccountContextFor(sub.sessionId);
  if (isHostedUserId(actor.userId) && !watchContext?.rootModelCreds && !watchContext?.rootModelCred) {
    throw new Error("byok-required: watch delivery has no registered own-API credential");
  }
  const loop = watchContext?.rootModelCreds
    ? await buildLoop(sub.sessionId, actor, undefined, undefined, watchContext.rootModelCreds)
    : watchContext?.rootModelCred
      ? await buildLoop(sub.sessionId, actor, watchContext.rootModelCred)
      : await buildLoop(sub.sessionId, actor);
  await loop.run({
    sessionId: sub.sessionId,
    actor,
    task,
    origin: "automation",
    // 看护投递轮继承该会话根 run 登记的推演预算（T-234 D5 同构面）。
    ...(runAccountContextFor(sub.sessionId)?.deductionBudget
      ? { deductionBudget: runAccountContextFor(sub.sessionId)!.deductionBudget! }
      : {}),
    ...(imageRefs ? { imageRefs } : {}),
  });
};
let eyeWatchService: EyeWatchService;
const visualBuffers = new VisualBufferService({
  grants: sensesGrants,
  onFrameKept: (botId, sourceId, frame, diff) => {
    eyeWatchService?.handleFrameKept(botId, sourceId, frame, diff);
  },
});
// 推送源 provider 由 registerEyeTools 在 deps.pushedFrames
// 在场时统一注册（单一注册点，避免双注册语义漂移）。
eyeWatchService = new EyeWatchService({
  buffers: visualBuffers,
  deliver: deliverWatchTurn,
  onEvent: (event) => {
    log.append("senses", EventTypes.SensesWatch, event, { userId: "system" });
  },
});
// 高级语音后端（二期，Q5/B3）：slot 档——voice 能力槽指派了
// 云端 TTS 供应商时可用（钥在调用当刻经凭据仓现解，不进配
// 置文件）；费率由部署 env 给定（缺省 1 积分/千字，须 >0）。
// 注册采懒解析（与 vision 槽位逐调用现解析同口径）：指派在
// 设置面改了，下一次 speak 即生效、不必重启；未指派时 get
// 回 undefined，speak 如实报 backend-not-wired。费率非法时
// 同样不注册并响亮记日志（只记一次）。
// plugin 档后端经同一注册表注册（契约 PluginToolSpeechBackend，
// Q5 权利声明＋费率缺一拒注册）：注册点＝下方构造的第二参
// pluginSpeechBackendResolver（C-M01 本批补实——此前此处只有
// 注释声称已注册、实无代码）。
let slotRateWarned = false;
const speechBackends = new LazySlotBackendMap(() => {
  const voiceSlot = providerConfig.resolveSlots()["voice"];
  if (!voiceSlot) return undefined;
  const rateRaw = env.AF_TTS_SLOT_CREDITS_PER_1K_CHARS;
  const rate = rateRaw ? Number(rateRaw) : 1;
  if (!(Number.isFinite(rate) && rate > 0)) {
    if (!slotRateWarned) {
      slotRateWarned = true;
      console.error(`senses: AF_TTS_SLOT_CREDITS_PER_1K_CHARS="${rateRaw}" is not a positive number; slot speech backend NOT registered (speak will report backend-not-wired honestly)`);
    }
    return undefined;
  }
  const engine = new CloudTtsEngine({
    baseUrl: voiceSlot.baseUrl,
    model: voiceSlot.model,
    apiKey: () => providerConfig.credentialFor(voiceSlot.providerId)?.[0],
  });
  console.log(`senses: advanced speech backend "slot" registered (${voiceSlot.providerId}/${voiceSlot.model}, ${rate} credits/1000 chars)`);
  return new SlotSpeechBackend(engine, { creditsPer1000Chars: rate });
}, pluginSpeechBackendResolver(pluginsService.host));
const utteranceService = new UtteranceService({
  speech: speechService,
  backends: speechBackends,
  onBill: (record) => {
    log.append(
      record.sessionId ?? "senses",
      EventTypes.SensesSpeakBilling,
      {
        backend: record.backend,
        utteranceId: record.utteranceId,
        botId: record.botKey,
        chars: record.chars,
        credits: record.credits,
        creditsPer1000Chars: record.creditsPer1000Chars,
      },
      record.actor,
    );
  },
});
console.log(
  `senses: visual buffer ready (memory-only, 120s window); utterance queue over speech backend "${speechStatus.engine}" (ready=${speechStatus.ready})`,
);
// 文档解析（T-84 第二波 W2-16，P-五05）：MinerU/PaddleOCR 二进
// 制与模型由部署环境自备、经 env 注入（AF_MINERU_PATH/
// AF_MINERU_BACKEND、AF_PADDLEOCR_PATH、引擎偏好
// AF_DOCPARSE_ENGINE、超时 AF_DOCPARSE_TIMEOUT_MS）——框架不下
// 载、不随包分发。服务恒装配：txt/md/csv/tsv 自带解析恒可用；
// 引擎格式未就绪时摄入响亮 503（与听写/播报同一诚实口径），
// 启动日志一行报明引擎就绪态。
const docParseTimeoutRaw = env.AF_DOCPARSE_TIMEOUT_MS;
const docParseTimeoutMs = docParseTimeoutRaw ? Number(docParseTimeoutRaw) : undefined;
if (
  docParseTimeoutRaw &&
  !(
    typeof docParseTimeoutMs === "number" &&
    Number.isFinite(docParseTimeoutMs) &&
    docParseTimeoutMs > 0 &&
    docParseTimeoutMs <= DOC_PARSE_MAX_TIMEOUT_MS
  )
) {
  console.error(
    `AF_DOCPARSE_TIMEOUT_MS="${docParseTimeoutRaw}" is not a positive number of milliseconds up to ${DOC_PARSE_MAX_TIMEOUT_MS}; falling back to the document parse default (300000)`,
  );
}
const docParseTimeout =
  typeof docParseTimeoutMs === "number" &&
  Number.isFinite(docParseTimeoutMs) &&
  docParseTimeoutMs > 0 &&
  docParseTimeoutMs <= DOC_PARSE_MAX_TIMEOUT_MS
    ? { timeoutMs: docParseTimeoutMs }
    : {};
const docParsePreference =
  env.AF_DOCPARSE_ENGINE === "mineru" || env.AF_DOCPARSE_ENGINE === "paddleocr"
    ? env.AF_DOCPARSE_ENGINE
    : "auto";
const documentParseService = new DocumentParseService({
  mineru: new MineruEngine({
    ...(env.AF_MINERU_PATH ? { command: env.AF_MINERU_PATH } : {}),
    ...(env.AF_MINERU_BACKEND ? { backend: env.AF_MINERU_BACKEND } : {}),
    ...docParseTimeout,
  }),
  paddleocr: new PaddleOcrEngine({
    ...(env.AF_PADDLEOCR_PATH ? { command: env.AF_PADDLEOCR_PATH } : {}),
    ...docParseTimeout,
  }),
  preference: docParsePreference,
});
const docParseStatus = documentParseService.status();
console.log(
  `documents: builtin text/table parsing ready; engines — ${docParseStatus.engines
    .map((entry) => `${entry.engine}: ${entry.ready ? "ready" : `not ready (${entry.detail})`}`)
    .join("; ")}; readCheck wired to bot exposure lists (W2-20)`,
);
// 视觉证据桥（T-84 特色批十，ModLens 移植·P-五04）：此前 ImageDescriber
// 缝在生产从未装配——bot 档案设 vision-first/both 时循环恒降级
// inline。本装配把转述器接上：引擎序 image 槽→ocr 槽（逐调用现解
// 析 providerConfig 槽位指派，指派改了下一次读图即生效），经网关
// chatWithChain 出网（计费/额度/归因走网关既有面，归因逐 run 取
// 请求 actor）；trace 落 vision/evidence 事件供 G17 检视面读。槽
// 位全未指派时服务恒在、status 如实报 ready:false，vision-first
// run 的每次尝试以 unassigned 留痕后降级（回退不静默）。
const visionResolveSlot = (slot: string) => {
  const resolved = providerConfig.resolveSlots()[slot as "image" | "ocr"];
  return resolved ? { slot: slot as "image" | "ocr", ...resolved } : undefined;
};
const visionEngineDeps = {
  gateway: () => {
    if (!gateway) throw new Error("gateway plugin not started yet");
    return gateway();
  },
  adapters,
  resolveSlot: visionResolveSlot,
};
const visionDescriber = createVisionEvidenceDescriber({
  engines: [
    createGatewayVisionEngine("image", visionEngineDeps),
    createGatewayVisionEngine("ocr", visionEngineDeps),
  ],
  resolveSlot: visionResolveSlot,
  onTrace: visionTraceSink(log),
});
const visionService = new VisionEvidenceService({
  resolveSlot: visionResolveSlot,
  queryAudit: (query) => log.queryAudit(query),
});
const visionStatus = visionService.status();
console.log(
  visionStatus.ready
    ? `vision: evidence bridge ready (${Object.entries(visionStatus.slots)
        .map(([slot, info]) => `${slot}=${info.providerId}/${info.model}`)
        .join(", ")})`
    : "vision: evidence bridge wired, no vision slot assigned (assign image/ocr in provider capability slots)",
);
// 附件物化（T-108 批三十一，设计 §3.2）：run 消费上传引用时把
// 字节落进该 actor 的工作区 inbox/（托管＝租户根、本地＝缺省
// 根，与工具面同一解析）；zip 不预解压——Agent 在工作区内用
// 工具打开。同名同尺寸视为同一文件直接复用，同名异尺寸加
// -2/-3 序号，永不覆盖既有文件。
const materializeUpload = (actor: ActorRef, upload: { name: string; bytes: Buffer }): string => {
  const root = tenantWorkspaceRoot(actor) ?? workspace;
  // 落盘本体与持久存文件通道共用 storeBytesInInbox（runtime/
  // workspace-writer.ts）：语义逐字不变（wx 独占写、同名同尺寸
  // 复用、同名异尺寸 -2/-3、永不覆盖），两路命中同一 path。
  const landed = storeBytesInInbox(join(root, "inbox"), upload.name, upload.bytes);
  return `inbox/${landed.fileName}`;
};

// —— T-33 剩余面装配（G2–G7 的服务端实例）——
const platformKv = new FilePlatformKv(join(dataDir, "platform-kv.json"));
const botRegistry = new BotRegistry(log);
if (!botRegistry.get("web")) {
  botRegistry.create({ botId: "web", name: "Bot Work" });
}
const botProfiles = new BotProfileStore(join(dataDir, "bot-profiles.json"));
// Per-bot 记忆抽取闸回填（1.6.3）：档案显式关抽取的 bot 在此接上。
botExtractionGate.disabledForBot = (botId) =>
  botProfiles.get(botId).memory.extractFacts === false;
// 暴露清单 readCheck 的档案解析口就绪（W2-20）：与 run 同一口
// （含包默认合成），自此 vault／文档两面校验开始按清单判定。
exposureProfileOf = (botId) =>
  resolveBotProfileWithPackageDefaults(packageStore, botProfiles, botId).profile;
// 五官一期装配辅助（2026-11-28）：
// - senseGuardFor：与 tools 插件内 guardFor 同纹路的守卫工厂
//   （缺省守卫＋租户根缓存＋词法/realpath 双断言），供眼睛文件
//   源按调用 actor 解析工作区——与媒体工具同一守卫口径。
const senseBaseGuard = new WorkspaceGuard({ root: workspace, tier: "workspace-write" });
const senseTenantGuards = new Map<string, WorkspaceGuard>();
const senseGuardFor = (ctx: { actor?: ActorRef }): WorkspaceGuard => {
  if (!ctx.actor) return senseBaseGuard;
  const root = tenantWorkspaceRoot(ctx.actor);
  if (root === undefined) return senseBaseGuard;
  const resolved = resolve(root);
  if (resolved === senseBaseGuard.rootReal) return senseBaseGuard;
  if (!resolved.startsWith(senseBaseGuard.rootReal + sep)) {
    throw new WorkspaceError("outside-workspace", `tenant workspace root escapes the base workspace: ${root}`);
  }
  let tenant = senseTenantGuards.get(resolved);
  if (!tenant) {
    mkdirSync(resolved, { recursive: true });
    tenant = new WorkspaceGuard({ root: resolved, tier: "workspace-write" });
    if (!tenant.rootReal.startsWith(senseBaseGuard.rootReal + sep)) {
      throw new WorkspaceError("symlink-escape", `tenant workspace root resolves outside the base workspace: ${root}`);
    }
    senseTenantGuards.set(resolved, tenant);
  }
  return tenant;
};
// - senseEyeRoute：工具期/组装期的视觉路由判定——与 loop 的
//   visionRouteResolver 同三事实（档案偏好×能力×桥就绪）喂同
//   一 decideVisionRoute 纯函数；模型键取装配缺省路由（工具上
//   下文不带 run 的 modelKey，此为一期近似：档案偏好与桥就绪
//   是主导项，能力按缺省路由模型查）。任一抛错回 "pixel"（与
//   路由解析的 fail-open 基线同向：看是感知，故障不许把眼关掉）。
const senseEyeRoute = (botId: string | undefined): "pixel" | "relay" | "mention-only" => {
  try {
    if (!botId) return "pixel";
    const profileMode = resolveBotProfileWithPackageDefaults(packageStore, botProfiles, botId).profile.route
      .imageInputMode;
    const route = providerConfig.defaultRoute();
    const [vendor = "", track = "", model = ""] = route
      ? [route.vendor, route.track, route.model]
      : [effVendor, effTrack, effModel];
    const verdict = capabilityRegistry.lookup(vendor, track, model, "image-input");
    const capability: VisionCapability =
      verdict.state === "supported" ? "supported" : verdict.state === "unsupported" ? "unsupported" : "unknown";
    const decision = decideVisionRoute({ profileMode, capability, bridgeReady: visionService.status().ready });
    if (decision.mode === "vision-first") return "relay";
    if (decision.mode === "mention-only") return "mention-only";
    return "pixel";
  } catch {
    return "pixel";
  }
};
// 飞轮与目标账本（T-84 批四十二，收普查 G-03）：批十二的两件地基
// 此前只在 BotWorkRuntime 与测试剧本里实例化，产品装配（本文件）
// 零在场——真实产品跑起来飞轮/目标账本不在场。本段按
// BotWorkRuntime 的同位落点装配：评估存储 data/evals、迭代账本
// data/iteration（两者构造即落盘、逐操作写文件，本身就是持久化
// 存储，无独立内存态可丢，不适用批三十四–三十六的 onPersist 挂
// 钩纪律）；目标账本 GoalBook 的状态全部由事件日志折叠推导（落
// 系统会话 "runtime"，与 GoalBook 缺省同值），启动 sync 一次对齐
// 历史账，重启后经 faces 读面原样可查。消费面＝faces 的 goals/
// flywheel 两组（见下方 faces 装配）；既有 run 路径不消费这两
// 件，缺省行为与未接线时逐字一致。
const evalStore = new EvalStore(join(dataDir, "evals"));
// 提示词版本店（T-84 第二波批六，W2-06）：组装源版本链落
// data/prompts；事件落系统会话 "prompt-versions"（与 GoalBook 的
// "runtime" 会话同例）。测评套件版本注入店内作门的新鲜度判据。
const promptVersionStore = new PromptVersionStore(join(dataDir, "prompts"), {
  evalSuiteVersion: PROMPT_REGRESSION_SUITE.version,
  onEvent: (type, data) => {
    log.append("prompt-versions", type as (typeof EventTypes)[keyof typeof EventTypes], data);
  },
});
const iterationLedger = new FileIterationLedger(join(dataDir, "iteration"));
const flywheel = new Flywheel({ ledger: iterationLedger, evals: evalStore, log });
const goalBook = new GoalBook(log, "runtime");
goalBook.sync();
const restoredGoalCount = goalBook.list().length;
if (restoredGoalCount > 0) {
  console.log(`goals: ${restoredGoalCount} goal(s) restored from event log`);
}
const logoStore = createProviderLogoStore({
  cacheDir: dataDir,
  fetch: async (url) => {
    // 出网足迹（W2-26）：图标抓取是服务端主动出网，注入面即接线
    // 面——每次真 fetch 前发账（channel＝provider-logo，无闸、目
    // 标为运营者供应商站点 origin，via＝operator-config）。
    log.append(EGRESS_LOG_SESSION, EventTypes.NetEgress, {
      channel: "provider-logo",
      host: normalizeEgressHost(url),
      outcome: "allowed",
      via: "operator-config",
    });
    const response = await fetch(url);
    return {
      ok: response.ok,
      status: response.status,
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  },
});
const delegationSource = new InMemoryDelegationRecordSource();
const delegationView = new DelegationView(delegationSource);
/* loop56: was a full disk scan+parse of every session file per bot
   per botView (~0.85s sync block each; group/bots floor ~4.4s).
   Counts now come from the event log's in-memory index. */
const sessionCountOf = (botId: string): number =>
  log.sessionCountsByBotId().get(botId) ?? 0;

// —— T-84 批四十四：意图习惯口（辅助模块 A1）——习惯映射存
// MemoryService 事实面：subject 钉死 "intent-habit"、predicate＝
// 用户惯用说法、object＝含义。读＝currentFacts 过滤（deprecated
// 与已失效不入）；learn＝reconcile 以 extraction 来源沉淀（准入
// 纪律给 tentative 出生层级，防一次误解固化）；penalize＝被用户
// 纠正的套用习惯走 deprecateFact 作废（留痕、备查、不删除）。
// 记忆面未装配时整口缺省（意图层无习惯注入，行为同未接线）。
const INTENT_HABIT_SUBJECT = "intent-habit";
const intentHabitPorts = (): IntentHabitPorts | undefined => {
  const service = memoryService;
  if (!service) return undefined;
  return {
    list: async ({ botId }) => {
      const bot = botId ?? "web";
      return service
        .currentFacts(bot)
        .filter((fact) => fact.subject === INTENT_HABIT_SUBJECT && fact.lifecycle !== "deprecated")
        .map((fact) => ({
          phrase: fact.predicate,
          meaning: fact.object,
          lifecycle: fact.lifecycle === "confirmed" ? ("confirmed" as const) : ("tentative" as const),
        }));
    },
    learn: async ({ botId, sessionId }, entry) => {
      await service.reconcile(
        botId ?? "web",
        [{ op: "assert", subject: INTENT_HABIT_SUBJECT, predicate: entry.phrase, object: entry.meaning }],
        { kind: "extraction", ...(sessionId ? { sessionId } : {}) },
      );
    },
    penalize: async ({ botId }, phrase) => {
      const bot = botId ?? "web";
      const fact = service
        .currentFacts(bot)
        .find((f) => f.subject === INTENT_HABIT_SUBJECT && f.predicate === phrase && f.lifecycle !== "deprecated");
      if (fact) {
        await service.deprecateFact(bot, fact.id, { kind: "agent", id: "intent-layer" }, "user-corrected-understanding");
      }
    },
  };
};

// —— 答复缓存装配（T-84 第二波批十四，W2-14）：env
// AF_ANSWER_CACHE=on 才装（未配＝提供者不存在、循环零缓存行为，
// 与 AF_BUDGET_* 同族纪律）。AF_ANSWER_CACHE_TTL_HOURS＝部署默认
// 时窗（clamp 1..720，非法响亮 warn 回落 24h）。作用域/指纹/TTL
// 的逐 run 解析在此：bot/user 取 run actor（托管按票据、不串
// 人，与 skillsContext 同纪律）、project 取会话归属、指纹＝组装
// 摘要（循环传入）∥模型键∥档案答面摘要∥技能/包文本哈希∥代次。
const answerCacheStore = new AnswerCacheStore(join(dataDir, "answer-cache"));
const answerCacheEnabled = env.AF_ANSWER_CACHE === "on";
const answerCacheDefaultTtlMs = ((): number => {
  const raw = env.AF_ANSWER_CACHE_TTL_HOURS;
  if (!raw) return ANSWER_CACHE_DEFAULT_TTL_MS;
  const hours = clampAnswerCacheTtlHours(Number(raw));
  if (hours === undefined) {
    console.error(
      `AF_ANSWER_CACHE_TTL_HOURS="${raw}" is not a number of hours; falling back to the 24h default`,
    );
    return ANSWER_CACHE_DEFAULT_TTL_MS;
  }
  return hours * 3_600_000;
})();
if (answerCacheEnabled) {
  console.error(
    `answer cache: enabled (default TTL ${answerCacheDefaultTtlMs / 3_600_000}h, store has ${answerCacheStore.status().totalEntries} entr${answerCacheStore.status().totalEntries === 1 ? "y" : "ies"})`,
  );
}
const answerCacheScopeFor = (input: AnswerCacheLookupInput): AnswerCacheScope => ({
  botId: input.actor?.botId ?? "web",
  userId: input.actor?.userId ?? "web",
  projectId: projectStore.projectForSession(input.sessionId)?.id ?? "",
});
const answerCacheProvider: AnswerCacheProvider | undefined = answerCacheEnabled
  ? {
      lookup: (input) => {
        const scope = answerCacheScopeFor(input);
        const botId = scope.botId;
        const profile = resolveBotProfileWithPackageDefaults(packageStore, botProfiles, botId).profile;
        if (profile.cache.enabled === false) return undefined;
        const snapshot = packageInjector.snapshot({ botId });
        const contextPrint = answerCacheContextPrint({
          assemblyDigest: input.assemblyDigest,
          modelKey: input.modelKey,
          profileDigest: answerCacheProfileDigest(profile),
          skillsText: skillStore.skillsSystemText(botId, undefined, {
            taskText: input.task,
            pageUrl: input.task.match(/https?:\/\/[^\s<>"']+/)?.[0],
            userId: scope.userId,
          }),
          packageText: `${snapshot?.residentBlock ?? ""}\n${snapshot?.turnBlock ?? ""}`,
          epoch: answerCacheStore.epochOf(answerCacheOwnerHash(scope)),
          factsDigest: platformFactsDigest(),
        });
        const key = answerCacheKey({
          scope,
          contextPrint,
          normalizedQuestion: normalizeQuestion(input.task),
        });
        const entry = answerCacheStore.get(key, Date.now());
        if (!entry) return undefined;
        return {
          answer: entry.answer,
          answeredAt: entry.answeredAt,
          keyHash: entry.key,
          ttlMs: entry.ttlMs,
        };
      },
      record: (input, answer, answeredAt) => {
        const scope = answerCacheScopeFor(input);
        const botId = scope.botId;
        const profile = resolveBotProfileWithPackageDefaults(packageStore, botProfiles, botId).profile;
        if (profile.cache.enabled === false) return undefined;
        const snapshot = packageInjector.snapshot({ botId });
        const scopeHash = answerCacheScopeHash(scope);
        const ownerHash = answerCacheOwnerHash(scope);
        const epoch = answerCacheStore.epochOf(ownerHash);
        const contextPrint = answerCacheContextPrint({
          assemblyDigest: input.assemblyDigest,
          modelKey: input.modelKey,
          profileDigest: answerCacheProfileDigest(profile),
          skillsText: skillStore.skillsSystemText(botId, undefined, {
            taskText: input.task,
            pageUrl: input.task.match(/https?:\/\/[^\s<>"']+/)?.[0],
            userId: scope.userId,
          }),
          packageText: `${snapshot?.residentBlock ?? ""}\n${snapshot?.turnBlock ?? ""}`,
          epoch,
          factsDigest: platformFactsDigest(),
        });
        const normalizedQuestion = normalizeQuestion(input.task);
        const key = answerCacheKey({ scope, contextPrint, normalizedQuestion });
        const ttlMs =
          profile.cache.ttlHours !== undefined
            ? profile.cache.ttlHours * 3_600_000
            : answerCacheDefaultTtlMs;
        answerCacheStore.put({
          key,
          scopeHash,
          ownerHash,
          epoch,
          questionHash: sha256Hex(normalizedQuestion),
          answer,
          answeredAt,
          modelKey: input.modelKey,
          assemblyDigest: input.assemblyDigest,
          ttlMs,
          hits: 0,
        });
        return { keyHash: key, ttlMs };
      },
    }
  : undefined;
// 缓存管理面（faces 经 answerCacheAdmin 缝消费）：状态按调用方作
// 用域过滤（托管只见自己）、flush 缺省清自己、全清仅本地装配面。
const answerCacheAdmin = answerCacheEnabled
  ? {
      statusFor: (forActor: ActorRef, hosted: boolean) => {
        const status = answerCacheStore.status();
        if (!hosted) {
          return {
            installed: true,
            totalEntries: status.totalEntries,
            scopes: status.scopes.map((scope) => ({
              scopeHash: scope.scopeHash.slice(0, 12),
              entries: scope.entries,
              hits: scope.hits,
              epoch: scope.epoch,
            })),
            recoveredFromCorruption: status.recoveredFromCorruption,
          };
        }
        const ownerHash = answerCacheOwnerHash({
          botId: forActor.botId ?? "web",
          userId: forActor.userId ?? "web",
          projectId: "",
        });
        const mine = status.scopes.filter((scope) => scope.ownerHash === ownerHash);
        return {
          installed: true,
          totalEntries: mine.reduce((sum, scope) => sum + scope.entries, 0),
          scopes: mine.map((scope) => ({
            scopeHash: scope.scopeHash.slice(0, 12),
            entries: scope.entries,
            hits: scope.hits,
            epoch: scope.epoch,
          })),
          recoveredFromCorruption: null,
        };
      },
      flushFor: (forActor: ActorRef, hosted: boolean, scope: "mine" | "all") => {
        if (scope === "all") {
          if (hosted) return { ok: false as const, code: "forbidden-scope" };
          answerCacheStore.flushAll();
          return { ok: true as const };
        }
        const ownerHash = answerCacheOwnerHash({
          botId: forActor.botId ?? "web",
          userId: forActor.userId ?? "web",
          projectId: "",
        });
        const epoch = answerCacheStore.flushOwner(ownerHash);
        return { ok: true as const, epoch };
      },
    }
  : undefined;

// —— T-84 批二 E-03：团队委派装配（此前 TeamDispatcher 与
// ask_teammate 工具齐备有测试，但产品装配零接线）——
// 执行口＝本地分派运行时：runner 以 orderId 为会话 id 起目标 bot
// 的一轮 AgentLoop（与 loopFactory 同一构造），子 run 的审批照常
// 走协议审批面（委派不构成预授权）；深度由委派桥谱系回溯，委托
// 记录落进委托链视图的数据源。未配模型引擎时 runner 响亮失败
// （buildLoop 抛错→failed 结果），不静默假装完成。
// —— 平台兜底条目（503 真兜底批，设计 §二＋§八 P0-1/P0-6）：
// 链的唯一装配点＝buildLoop；兜底条目在此入参处拼入链尾，来源＝
// 框架平台配置——平台 DeepSeek 通道可用（保险库默认实例或插件
// 宿主解析，与网关 credentialResolver 同一口径；或 env
// DEEPSEEK_API_KEY）时才拼，不可用则不拼（run 行为与现行一致）。
// 条目不带 apiKey：出网时由网关按同一 credentialResolver/env
// 口径供钥并进平台钥账本；型号三元组钉死 deepseek/chat/
// deepseek-flash（T-230 U1 改钉现行名：deepseek-chat 官方已宣
// 退役、别名暂通但默认思考开烧 reasoning token；catalog/
// registry/pricing 三表已对齐现行名，定价按官方高峰价登记）。
// 仅凭据组（托管 run）拼：单条老下发与本地/BYOK run 不拼。
const platformFallbackChainEntry = (): ChainEntry | undefined => {
  const resolved =
    providerConfig.credentialFor("deepseek") ?? pluginsService.host.credentialResolver("deepseek");
  const available = (resolved?.length ?? 0) > 0 || countApiKeys("deepseek", env) > 0;
  if (!available) return undefined;
  return { id: "platform-fallback", vendor: "deepseek", track: "chat", model: "deepseek-flash" };
};

// —— run 级 MCP 连接集缓存（T-170 链接器一期）：键＝(会话, 连接集
// 指纹)，与协议层 loop 缓存同键同寿（协议层按同一指纹分 loop、
// loop 只经 buildLoop 建）——同一连接集的后续 run 复用连接与健康
// 快照，不重复握手；连接集变更（增删连接/改三态/换凭据）指纹变
// 即新集，旧集的工具与 grant 不被新 loop 继承（删除不继承是构
// 造性的）。旧集连接不主动关闭（与 loop 缓存同纪律：进程内驻
// 留、随进程回收；连接失败的集 health 已记 failed，复用只读快
// 照、不重试风暴）。
/* loopcont48 MCP cross-session reuse: key = actor + connection-set
   fingerprint (credential hash + tool states inside it), NOT
   sessionId — a new conversation no longer re-handshakes every
   server. Different account/bot or changed credential/states =
   different set, grants never cross. 10min idle TTL with close. */
const runMcpConnectionSets = new Map<string, { pending: Promise<RunMcpConnectionSet>; at: number }>();
const runMcpConnectionSetFor = (
  sessionId: string,
  servers: RunMcpServersPayload,
  actor: ActorRef | undefined,
): Promise<RunMcpConnectionSet> => {
  const key = `${actor?.userId ?? ""}\n${actor?.botId ?? ""}\n${mcpServersFingerprint(servers)}`;
  const hit48 = runMcpConnectionSets.get(key);
  if (hit48 && Date.now() - hit48.at < 10 * 60_000) {
    hit48.at = Date.now();
    return hit48.pending;
  }
  if (hit48) {
    runMcpConnectionSets.delete(key);
    void hit48.pending.then((set) => set.close()).catch(() => undefined);
  }
  let pending: Promise<RunMcpConnectionSet>;
  {
    pending = connectRunMcpServers({
      servers,
      baseRegistry: tools.registry,
      log,
      sessionId,
      ...(actor ? { actor } : {}),
      // 托管向强制 SSRF 公网关（设计 §五分档/停批 F-2）：托管用
      // 户的连接只许 https 公网端点（逐请求断言，见 mcp-run.ts）；
      // 本地形态不设闸——本机 MCP 服务是正当用途，与 A2A 出站卡
      // 的托管/本地分档同口径。
      guarded: isHostedUserId(actor?.userId ?? ""),
      onEgress: mcpEgressHook,
      // 图像块发布面与货架装配同一附件面（publishSenseImage 定
      // 义在本装配之后，闭包调用时才求值——货架同例）。
      publishImage: (bytes) => publishSenseImage(bytes),
    });
    runMcpConnectionSets.set(key, { pending, at: Date.now() });
    pending.catch(() => { if (runMcpConnectionSets.get(key)?.pending === pending) runMcpConnectionSets.delete(key); });
  }
  return pending;
};

// —— 内容安全筛查闸（Waffo Prompt Sift 合规批，2026-12-02）——
// 商户凭据经 env 注入（AF_WAFFO_MERCHANT_ID／AF_WAFFO_PRIVATE_KEY，
// 与站点 HQ 同一把钥；私钥只在进程内签名用，永不落盘/入日志）。
// 两件齐备才成闸并经 buildLoop 注入每一轮 run；缺任一＝未接筛查
// （自托管形态无 Waffo 商户凭据，恒如此），循环行为与未接线逐字
// 一致。AF_PROMPT_SIFT_SEMANTIC 可调语义层（off/shadow/enforce，
// 缺省 enforce）；AF_WAFFO_API_BASE 可覆盖端点基址（缺省官方）。
const promptSiftGate = ((): ReturnType<typeof createPromptSiftGate> => {
  const merchantId = process.env.AF_WAFFO_MERCHANT_ID?.trim() ?? "";
  const privateKey = process.env.AF_WAFFO_PRIVATE_KEY?.trim() ?? "";
  if (!merchantId || !privateKey) return undefined;
  const semanticRaw = process.env.AF_PROMPT_SIFT_SEMANTIC?.trim();
  const semantic = semanticRaw === "off" || semanticRaw === "shadow" ? semanticRaw : "enforce";
  return createPromptSiftGate({
    merchantId,
    privateKey,
    semantic,
    ...(process.env.AF_WAFFO_API_BASE?.trim() ? { apiBase: process.env.AF_WAFFO_API_BASE.trim() } : {}),
  });
})();

const buildLoop = async (
  sessionId: string,
  actor?: ActorRef,
  modelCred?: RunModelCred,
  modelKeyOverride?: string,
  modelCreds?: RunModelCred[],
  mcpServers?: RunMcpServersPayload,
): Promise<AgentLoop> => {
  // 默认实例钉链（方案 B）：用装配期快照（defaultPin，与 eff*
  // 三元组同一快照纪律）——默认实例/换钥的变更统一在重启后生
  // 效，与原生默认实例改默认路由的既有语义一致；run 与装配内
  // 副调用（判官/审查员/评测）共用同一份解析，不出现各走一版
  // 的分叉（双家审计 P1 修正：原逐 run 现算会与副调用的快照分
  // 叉、运行时撤默认后副调用仍攥旧钥）。带凭据 run 不看钉链
  // （凭据口径优先，见下方链装配）。
  // 凭据组（503 真兜底批）：主条目＝组首条（与单条 modelCred 同
  // 处置口径）；链在下方装配段成形（组条目＋平台兜底条目）。
  const primaryCred = modelCreds?.[0] ?? modelCred;
  // 停托管注记：buildLoop 本身不设闸——只读面（画布/检查点/
  // 上下文健康）也要建 loop，建 loop 不烧模型。烧模型的入口逐
  // 个设闸：协议受理（run/计划建卡/批准/handoff 摘要）、委派、
  // 自动化、watch 投递（见各入口 byok-required）。
  const defaultPinForRun = primaryCred ? undefined : defaultPin;
  // 无凭据 run 仍要求平台引擎已配（env/默认实例路由/默认实例
  // 钉链三者居一），口径不变；带凭据 run（托管结合批）只要求
  // 网关在装（恒装配）——用户自带钥不依赖平台配置，平台未配
  // 模型时托管自带钥 run 照常可跑。
  if (!gateway || (!primaryCred && !defaultPinForRun && (!effVendor || !effModel))) {
    throw new Error(
      "no model engine configured: set AF_VENDOR and AF_MODEL (and the vendor credential env), or configure a default provider in Settings → Providers, to enable runs",
    );
  }
  // 归属贯通（T-108 批三十）：引擎用量归因按会话归属 actor 记账
  // （托管 run 天然带 bw:<uid>，与网关额度对账同源）；无 actor 的
  // 装配内调用（团队分派/Router）回落 web 口径，与此前一致。
  // 模型覆盖解析（W2-28）：覆盖键 vendor/track/model 三段非空
  // （model 段可含斜杠，T-230 U2 R6 与入站面同口径），形状非法
  // 响亮抛错——不许静默回落原模型（接力派发面会把构建失败落
  // refused/target-unavailable，见 protocol §41）。
  let relayOverrideChain: { vendor: string; track: string; model: string }[] | undefined;
  if (modelKeyOverride) {
    const parsed = parseModelKey(modelKeyOverride);
    if (!parsed) {
      throw new Error(`relay model key override is malformed: ${modelKeyOverride}`);
    }
    relayOverrideChain = [parsed];
  }
  const engine = new GatewayModelEngine({
    gateway: gateway(),
    attribution: {
      userId: actor?.userId ?? "web",
      botId: actor?.botId ?? "web",
      runId: sessionId,
    },
    // run 级凭据（托管结合批）：链钉为凭据条目——本 loop 的全部
    // 模型调用（含意图结构化，同一引擎）都用这把钥/这个端点出
    // 网，与平台 env 路由互不串扰；凭据只在进程内随链传递，
    // 永不落盘/入日志（见 access/model-cred.ts 红线）。
    // 凭据组（503 真兜底批）：链＝[组主条目(id=primary), 组内备
    // 用条目(id=site-N)…, 平台兜底条目(id=platform-fallback)]；
    // 兜底仅组下发（托管 run）时拼，组内已有 deepseek-flash/chat
    // 条目时不重复拼。单条老下发＝单条链，行为逐字不变。
    ...(modelCreds
      ? {
          chain: ((): ChainEntry[] => {
            const chain: ChainEntry[] = modelCreds.map((cred, index) => ({
              ...modelCredChainEntry(cred, adapters),
              id: index === 0 ? "primary" : `site-${index}`,
            }));
            // 停托管：托管租户凭据组不再拼平台兜底条目——组内
            // 全败就如实失败，绝不落 deepseek 平台钥。本地形态
            // 保留既有兜底（运营者自己的钥）。
            const fallback = isHostedUserId(actor?.userId)
              ? undefined
              : platformFallbackChainEntry();
            if (
              fallback &&
              !chain.some(
                (entry) =>
                  entry.vendor === "deepseek" &&
                  (entry.model === "deepseek-flash" || entry.model === "deepseek-chat"),
              )
            ) {
              chain.push(fallback);
            }
            return chain;
          })(),
        }
      : modelCred
        ? { chain: [{ ...modelCredChainEntry(modelCred, adapters), id: "primary" }] }
        : {}),
    // 默认实例钉链（方案 B）：无凭据、无接力覆盖且原生路由缺位
    // 时，链钉为默认实例的凭据式单条——本 loop 的全部模型调用
    // （含意图结构化，同一引擎）都走该实例的端点与保险库钥出
    // 网；钥只在进程内随链传递，永不落盘/入日志（与 run 级凭
    // 据同纪律）。接力覆盖在场时覆盖优先（本条以
    // !relayOverrideChain 为条件不与覆盖同钉）。
    ...(defaultPinForRun && !relayOverrideChain ? { chain: [defaultPinForRun.entry] } : {}),
    // 模型覆盖（W2-28 接力续跑）：链钉为覆盖条目（供应商/轨/模
    // 型取自覆盖键），apiKey 不带＝网关按平台凭据解析出网——接
    // 力目标用平台钥（BYOK run 在协议层已被 cred-pinned 拒绝，
    // 与凭据钉链互斥、不会同至，见 protocol §41）。覆盖键形状
    // 非法在 buildLoop 入口已响亮抛错。
    ...(relayOverrideChain ? { chain: relayOverrideChain } : {}),
  });
  const habitPorts = intentHabitPorts();
  // run 级 MCP 连接集（T-170 一期）：带 mcpServers 才装配——连接
  // 逐个独立成败（失败只记健康快照＋事件，不打回本 loop 构建，
  // F-6）；工具只进覆盖层视图（见下方 tools 覆写），进程级全局
  // 注册表逐字不动（F-3 硬隔离）。code_edit 先在全局面补注册一
  // 份：循环 create 会把 code_edit 注册进 loop 自己的注册表
  // （覆盖层路径下只落覆盖层），全局面须自有同一份（注册幂等）。
  const runMcp = mcpServers ? await runMcpConnectionSetFor(sessionId, mcpServers, actor) : undefined;
  if (runMcp) registerCodeEditTool(tools.registry, { guard: tools.guard });
  // —— 执行形态注入（T-230 U1）：主条目能力证据确保（新鲜先验
  // 零探针；缺失/过期/unknown 首用探针定级）后把形态派生注入
  // 循环真实消费。adapter 缺失/解析失败不拦 loop 构建（网关照常
  // 报错/切换），此时不注入形态（循环按 tools 缺省、网关整形兜底）。
  const primaryTarget = ((): { vendor: string; track: string; model: string } | undefined => {
    if (primaryCred) {
      const entry = modelCredChainEntry(primaryCred, adapters);
      return { vendor: entry.vendor, track: entry.track, model: entry.model };
    }
    if (relayOverrideChain?.[0]) return relayOverrideChain[0];
    if (defaultPinForRun) {
      const entry = defaultPinForRun.entry;
      return { vendor: entry.vendor, track: entry.track, model: entry.model };
    }
    if (effVendor && effModel) return { vendor: effVendor, track: effTrack, model: effModel };
    return undefined;
  })();
  let executionForm: ExecutionForm | undefined;
  let executionFormProvider48: (() => { form: ExecutionForm; evidence?: { source?: string; contextWindowTokens?: number; tokenizerClass?: string } } | undefined) | undefined; /* loopcont48 */
  let ensureAdmissionForRun: (() => Promise<void>) | undefined;
  let admissionKeyForRun: string | undefined;
  let executionEvidence: { source?: string; contextWindowTokens?: number; tokenizerClass?: string } | undefined;
  if (primaryTarget) {
    const adapter = adapters.get(`${primaryTarget.vendor}/${primaryTarget.track}`);
    if (adapter) {
      const credEntry = primaryCred
        ? modelCredChainEntry(primaryCred, adapters)
        : defaultPinForRun?.entry;
      const apiKey =
        credEntry?.apiKey ??
        providerConfig.credentialFor(primaryTarget.vendor)?.[0] ??
        pluginsService.host.credentialResolver(primaryTarget.vendor)?.[0] ??
        resolveApiKey(primaryTarget.vendor, 0, env);
      const baseUrl = credEntry?.baseUrl ?? adapter.officialBaseUrl;
      const runEnsure = () =>
        ensureCapabilityEvidence({
          registry: capabilityRegistry,
          adapter,
          transport: guardedTransport,
          target: primaryTarget,
          baseUrl,
          ...(apiKey ? { apiKey } : {}),
        });
      /* loopcont47 P1-2: probe total budget 10s — a hanging
         endpoint used to tax every new session ~45s. On timeout
         the probe continues in background and this loop builds
         without an execution form (gateway shaping fallback). */
      /* loopcont48 probe SWR: existing evidence (fresh or stale) is
         used immediately and refreshed in background — zero wait.
         Only a cold endpoint pays the 10s budget, and even then the
         provider below re-reads evidence at every run start. */
      const peek48 = peekCapabilityForm48({
        registry: capabilityRegistry, target: primaryTarget, baseUrl,
        officialBaseUrl: adapter.officialBaseUrl, ...(apiKey ? { apiKey } : {}),
      });
      executionFormProvider48 = () => {
        const peeked = peekCapabilityForm48({
          registry: capabilityRegistry, target: primaryTarget, baseUrl,
          officialBaseUrl: adapter.officialBaseUrl, ...(apiKey ? { apiKey } : {}),
        });
        return peeked ? { form: peeked.form, evidence: {
          source: peeked.entry?.evidenceSource ?? peeked.source,
          ...(peeked.entry?.contextWindowTokens !== undefined
            ? { contextWindowTokens: peeked.entry.contextWindowTokens } : {}),
          ...(peeked.entry?.tokenizerClass ? { tokenizerClass: peeked.entry.tokenizerClass } : {}),
        } } : undefined;
      };
      const ensured = peek48
        ? (void (credEntry ? runWithCredEndpoints([baseUrl], runEnsure) : runEnsure()).catch(() => undefined),
           { form: peek48.form, entry: peek48.entry, status: "fresh-prior" as const })
        : await promiseRace([
            credEntry ? runWithCredEndpoints([baseUrl], runEnsure) : runEnsure(),
            new Promise<null>((resolve47) => setTimeout(() => resolve47(null), 10000)),
          ]);
      executionForm = ensured?.form;
      // 编辑格式现测（T-230 U5）：tools/text-protocol 形态首用
      // 后台触发双格式对照（不阻塞本 run、缺省 search-replace
      // 引导）；chat-only/codeagent/fim-only 不测（无工具面，
      // 测了也是假分）。coding 准入闸经 ensureAdmission 现测
      // await 同一入口（去重共享 in-flight）。
      if (executionForm === "tools" || executionForm === "text-protocol") {
        const benchDeps = {
          target: primaryTarget,
          adapter,
          baseUrl,
          ...(apiKey ? { apiKey } : {}),
        };
        admissionKeyForRun = `${primaryTarget.vendor}/${primaryTarget.track}/${primaryTarget.model}|${
          stripTrailingSlashes(baseUrl) /* D191 */ === stripTrailingSlashes(adapter.officialBaseUrl) /* D191 */
            ? "official"
            : stripTrailingSlashes(baseUrl) /* D191 */
        }`;
        ensureAdmissionForRun = () =>
          credEntry
            ? runWithCredEndpoints([baseUrl], () => ensureEditBench(benchDeps))
            : ensureEditBench(benchDeps);
        void ensureAdmissionForRun();
      }
      executionEvidence = {
        source: ensured?.entry?.evidenceSource ?? ensured?.status ?? "probe-timeout",
        ...(ensured?.entry?.contextWindowTokens !== undefined
          ? { contextWindowTokens: ensured.entry.contextWindowTokens }
          : {}),
        ...(ensured?.entry?.tokenizerClass
          ? { tokenizerClass: ensured.entry.tokenizerClass }
          : {}),
      };
    }
  }
  return AgentLoop.create({
    ...(executionForm !== undefined ? { executionForm } : {}),
    /* loopcont48: evidence (incl. probe-timeout source) always rides,
       and the provider re-reads form per run. */
    ...(executionEvidence ? { executionEvidence } : {}),
    ...(executionFormProvider48 ? { executionFormProvider: executionFormProvider48 } : {}),
    log,
    engine,
    // 输出旁路（W2-15）：与 tools 插件同一单例 shaper 透传给循环
    // 自建管线；未启用时不传、管线自建缺省整形器（行为原样）。
    ...(outputShaper ? { shaper: outputShaper } : {}),
    // 提示词版本视图（W2-06）：生效组装源文本经店现读；店内全
    // 基线时与未接线逐字一致（applied 账记摘要供回放对位）。
    promptTexts: promptVersionStore,
    imageBackendConfigured: booleanValue(imageGenConfigFromEnv(env).config), /* loopcont31 */
    // 编辑格式/准入进程单例（T-230 U5）：格式裁定与 coding 准
    // 入跨 loop 共享同一登记表；ensureAdmission 供准入闸无记录
    // 时现测（装配侧直连主条目适配器，见上方 benchDeps）。
    admission: admissionRegistry,
    formats: editFormatRegistry,
    ...(ensureAdmissionForRun
      ? { ensureAdmission: () => ensureAdmissionForRun!() }
      : {}),
    ...(admissionKeyForRun ? { admissionKey: admissionKeyForRun } : {}),
    // 工具懒加载（TTFT 优化批，2026-11-22）：机制可用性注入——
    // 循环内每 run 再按托管 actor＋可见工具数 ≥16 判定激活，激活
    // 时首轮只带核心集＋tool_search 元工具，其余工具经元工具按
    // 需拉入当 run 后续步（设计 ttft-measurement-2026-11-21 §五.2）。
    // 核心集口径：托管高频三件（搜/读/商店）＋update_tasks——后者
    // 是模型自己的任务清单（规划基础设施，与元工具同类），延后
    // 它会让每个计划型 run 先付一步发现轮次且与装配注册 e2e 契
    // 约相撞（集成实证），故钉在核心集。present_card（T-139）同
    // 钉核心集：富卡片是对话呈现基础设施，与商品卡同层；延后它
    // 时模型被明确要求发卡也不会先付发现轮次，只会改用纯文本
    // 甚至 ASCII 框图冒充卡片（1.8.14 上线冒烟实证，2026-11-24）。
    // 浏览器＋外部应用工具恒在核心集（2026-12-14）：审批通过后
    // 模型要立刻用 browser_* 在网页版会话执行，deferred 时
    // tool_search 关键词排名曾把它们挤出上限、误判无工具。
    // 用户已逐 bot 启用的 MCP 工具在字节预算内常驻：小连接首轮
    // 直接可用；大连接溢出 deferred，但名字目录进 tool_search
    // 描述，模型仍知道已连接并可按精确名加载，不误判无 claim。
    toolSearch: {
      coreTools: [
        "web_search", "web_fetch", "shop_products", "trend_hot", "update_tasks", "present_card",
        "ask_choice", "ask_user", "create_document", "device_intent", "reminder_create", "skill_load", /* loopcont36/37 core; loopcont40 skill_load catalogue trigger */
        "browser_navigate", "browser_observe", "browser_act", "browser_extract",
        "browser_screenshot", "browser_login", "browser_close", "browser_takeover",
        "ext_app_catalog", "ext_app_action",
      ],
      corePrefixes: ["mcp."],
      corePrefixByteBudget: 2048,
    },
    // 意图结构化层：按治理策略 intentStructuring 旋钮装配（批
    // 四十一贯通；治理轨预置 on＝与此前恒注入逐字一致，自由轨
    // off 时不传、循环直通不结构化）。结构化调用走同一网关引擎
    // （供应商指派与主循环一致），失败自动降级不挡回合。
    ...(governancePolicy.intentStructuring === "on"
      ? {
          intent: new IntentStructurer({
            model: createEngineIntentModel(engine, sessionId),
            // 意图模板覆盖（W2-06）：构造期取店内 intent-templates
            // 生效文本四槽（全基线时与代码模板逐字一致）。
            templates: promptVersionStore.activeTextMap()["intent-templates"] as Partial<
              Record<"userTurn" | "correction" | "systemSide" | "imagePrompt", string>
            >,
            // 习惯口（批四十四）：接 MemoryService 事实面；记忆面
            // 未装配时为 undefined（无习惯注入）。botId 由循环逐
            // run 传入（托管按票据 bot 取值，不串人）。
            ...(habitPorts ? { habits: habitPorts } : {}),
          }),
        }
      : {}),
    // 情绪层（T-37）：恒注入引擎句柄，启用门在引擎内部（插件
    // 未装/未启用时 beginTurn 恒 proceed 无注记、零事件）。
    emotion: emotionEngine,
    // 技能接线（补迁；T-108 批三十贯通）：按 run 的 actor 取该 bot
    // 已启用技能的注入文本——此前写死 "web"，托管下会把站长 bot 的
    // 技能注入租户会话（串人），故改逐 run 取值；无 actor 回落
    // 会话归属 actor、再回落 "web"（本地形态原样）。无启用技能时
    // 为空串，循环自动跳过拼接。
    skillsContext: ({ actor: runActor, task }) =>
      skillStore.skillsSystemText(runActor?.botId ?? actor?.botId ?? "web", undefined, {
        taskText: task,
        pageUrl: task.match(/https?:\/\/[^\s<>"']+/)?.[0],
        userId: runActor?.userId ?? actor?.userId,
      }),
    // 领域包注入接线（T-84 批二十八）：run 开始按 actor 的 bot 取
    // 注册快照，常驻/轮次两块只进动态区（不入指纹、不入历史）；
    // 无包启用时快照为空块，循环组装与未接线时一致。
    packagesContext: ({ actor }) =>
      packageInjector.snapshot({ botId: actor?.botId ?? "web" }),
    // 项目上下文接线（T-84 特色批六）：run 开始按会话归属取项
    // 目快照（指令＋资料渲染块与账目），归属与属主在 store 内
    // 二次核对（与 run actor 不符即无项目）；file 资料的文本经
    // UploadStore 按同一 actor 绑定解析（仅 readable-text、读
    // 取封顶），暂存过期/非文本回 undefined——块中如实标注不
    // 可用。无 actor 回落装配 actor、再回落 "web"（与
    // skillsContext 同一逐 run 取值纪律）。
    projectContext: ({ sessionId, actor: runActor, task }) => {
      const binding = {
        botId: runActor?.botId ?? actor?.botId ?? "web",
        userId: runActor?.userId ?? actor?.userId ?? "web",
      };
      return projectStore.contextSnapshot({
        sessionId,
        botId: binding.botId,
        ownerId: binding.userId,
        query: task,
        resolveFileText: (material) => {
          const staged = uploadStore.lookup(material.uploadId, binding);
          if (!staged || staged.classification.disposition !== "readable-text") {
            return undefined;
          }
          const bytes = uploadStore.read(material.uploadId, binding);
          if (!bytes) return undefined;
          return bytes.toString("utf8").slice(0, PROJECT_FILE_TEXT_MAX_CHARS);
        },
      });
    },
    // 生效档案生成参数接线（T-84 批四十二，G-04）：run 开始按
    // actor 的 bot 现读现算生效档案（包面 4 默认＋自有档案的读
    // 取兜底合成，precedence 在合成点定死）并映射成请求级参
    // 数——托管按 bot 取本 bot 的合成结果（与 skillsContext 同
    // 一逐 run 取值纪律，不串人），无 actor 回落 "web"。包停用
    // 或档案改值，下一 run 即回落/随动（现读现算、无缓存）。
    generationProfile: ({ actor: runActor }) =>
      effectiveGenerationParams(
        resolveBotProfileWithPackageDefaults(
          packageStore,
          botProfiles,
          runActor?.botId ?? actor?.botId ?? "web",
        ),
      ),
    // 输出行为治理接线（T-84 第二波批五，W2-05）：run 开始按 actor
    // 的 bot 现读生效档案的 behavior 分区——三叶全未设回 undefined
    // （行为未装，组装与事件与未接线时逐字一致）。包默认不开放
    // behavior 分区（OPEN_LEAVES 不含），合成档案的行为只来自自有
    // 档案：治理设定不许第三方内容预置。逐 run 取值纪律与
    // skillsContext/generationProfile 同（托管按 bot 取，不串人）。
    behavior: ({ actor: runActor }) => {
      const behavior = resolveBotProfileWithPackageDefaults(
        packageStore,
        botProfiles,
        runActor?.botId ?? actor?.botId ?? "web",
      ).profile.behavior;
      return behavior.verbosity === undefined &&
        behavior.scopeLock === undefined &&
        behavior.antiSycophancy === undefined
        ? undefined
        : behavior;
    },
    // 深度研究 hooks（T-84 特色批八）：台账 begin/end 直作循环
    // 两口——run 带 researchMode 时开研究（协议块＋started 账），
    // finish 前收账（finished 账）；未带开关的 run 不经本口。
    research: researchLedger,
    // 社会信号研究 hooks（批二十七）：台账 begin/end 直作循环两
    // 口——run 带 socialMode 时开台账（协议块＋started 账），
    // finish 前收账（finished 账）；未带开关的 run 不经本口。
    social: socialLedger,
    // 运行完成四段清单（T-84 第二波批七，W2-07）：以动作账本＋
    // 中断中枢＋事件日志三事实源构造提供者，run 收尾派生「已
    // 办/已回/待发/挂起」随终局同账（派生纪律见 run-checklist.ts）。
    runChecklist: createRunChecklistProvider({ log, ledger: actionLedger, hub: protocol.hub }),
    // 视觉证据桥（T-84 特色批十）：vision-first/both 模式下组装
    // 前经本口把图片引用转成结构化证据（failover＋attempts 留
    // 痕在 vision/evidence 账）；全引擎皆败时本口抛错，循环既有
    // 降级回 inline。inline/mention-only 模式循环不问本口。
    imageDescriber: visionDescriber,
    // 视觉路由策略接线（视觉路由批，2026-11-21，设计 §3.3）：带图
    // run 未显式给 mode 时，循环组装前咨询本闭包——档案偏好（经包
    // 缺省合并现读）× 主模型 image-input 能力（与网关同一实例的
    // capabilityRegistry，loop 本轮 modelKey 现查）× 视觉桥就绪
    // （visionService.status() 实时调用，槽位指派运行期可变）三事
    // 实喂 decideVisionRoute 纯函数。无 botId 回 undefined（团队分
    // 派/本地无档案 run 行为逐字不变）；闭包内任一抛错吞掉回
    // undefined——策略故障 fail-open 回已上线基线（与 executionGate
    // 的 fail-closed 不同，此裁定见设计 §3.3/§5.8：生产带图 run 缺
    // loop/vision-route 事件即故障信号，可被巡检发现）。
    visionRouteResolver: ({ actor: runActor, modelKey: routeModelKey }) => {
      try {
        const botId = runActor?.botId ?? actor?.botId;
        if (!botId) return undefined;
        const profileMode = resolveBotProfileWithPackageDefaults(
          packageStore,
          botProfiles,
          botId,
        ).profile.route.imageInputMode;
        const [vendor = "", track = "", model = ""] = routeModelKey.split("/");
        const verdict = capabilityRegistry.lookup(vendor, track, model, "image-input");
        const capability: VisionCapability =
          verdict.state === "supported"
            ? "supported"
            : verdict.state === "unsupported"
              ? "unsupported"
              : "unknown";
        const bridgeReady = visionService.status().ready;
        const decision = decideVisionRoute({ profileMode, capability, bridgeReady });
        return {
          ...decision,
          profileMode,
          capability,
          // 原始 state 保审计可分辨（partial/unknown 原样）；缺失/过期
          // 的 state 同为 unknown，缀 reason 区分（设计 §3.3 P1-2）。
          capabilityRaw:
            verdict.state === "unknown" && verdict.reason
              ? `${verdict.state}:${verdict.reason}`
              : verdict.state,
          bridgeReady,
        };
      } catch {
        return undefined;
      }
    },
    // run 级 MCP（T-170 一期）：带连接集时 tools 只换注册表为覆
    // 盖层视图（服务其余面——管线/作业/守卫——仍是同一服务对象
    // 的字段，循环的管线另以本视图＋runMcpGrants 建，见
    // AgentLoop.create 的 tools 消费口）；不带时逐字传原服务。
    tools: runMcp ? { ...tools, registry: runMcp.view } : tools,
    // run 级 MCP 常设放行与健康提供者（T-170 一期）：grant 表与
    // 健康快照都随连接集（＝随本 loop）同寿；删除连接后新集不
    // 带该连接，grant 构造性不继承（F-4）。
    ...(runMcp
      ? {
          runMcpGrants: (toolName: string) => runMcp.grants.get(toolName),
          mcpRunHealth: () => runMcp.health,
        }
      : {}),
    // 带凭据 run 的 modelKey 按凭据拼（<provider>/<track>/<model>，
    // 不含 key）：循环的厂商归因/格式/计价都以此为准，与平台
    // effModelKey 分开，不把用户 run 记到平台模型头上。钉链 run
    // 同理按钉链条目拼（openai-compatible/<轨>/<实例模型>），不
    // 记成平台 env 的 effModelKey/unconfigured。
    modelKey: primaryCred
      ? modelCredModelKey(primaryCred, adapters)
      : modelKeyOverride
        ? modelKeyOverride
        : defaultPinForRun
          ? defaultPinForRun.modelKey
          : effModelKey,
    approver: protocol.approver,
    // 审批守卫＋动作账本（T-84 批二）：ask 路径全程受双时钟/
    // 摘要绑定/Mandate 约束，非 read 执行全程入动作账本。
    approvalGuard,
    // 托管审批等待（批三十三）：管线待批钟与审批通道等待钟同值。
    ...(hostedApprovalTimeoutMs !== undefined ? { hostedApprovalTimeoutMs } : {}),
    // 预算策略（第二波批二）：env 未配则整项不传（策略未装）。
    ...(budgetPolicy ? { budgetPolicy } : {}),
    actionLedger,
    trust: trustService,
    assembly: assemblyService,
    // 审批后续（T-84 批八）：名单求值＋预审标注透传管线；治理策
    // 略整份透传（批四十一贯通——管线读 approval 旋钮决定问/免
    // 问与 Allow 轨门，不再按姿态标签分支）。
    approvalList: approvalListService,
    preReview: preReviewService,
    lineage: dispatchLineageProvider,
    taskClassGrants: taskClassGrantService,
    delegationGate: delegationGateService,
    governancePolicy,
    shadowRoot: join(dataDir, "shadow"),
    // 答复缓存接线（T-84 第二波批十四，W2-14）：env 未开时
    // answerCacheProvider 为 undefined、整项不传（循环无缓存段）。
    ...(answerCacheProvider ? { answerCache: answerCacheProvider } : {}),
    // 插件可见性过滤（窄口批 A）：组装期按 run actor 收敛插件工
    // 具面，与下方工具数事实句同一服务同一取值点。
    pluginVisibilityFilter: (defs, actor) => {
      const visible = pluginsService.visibility.filterDefs(defs, actor);
      // 五官一期（设计 §2.4）：mention-only 形态下眼睛工具组装
      // 期即不可见——没配视觉能力的模型不许拿到眼、不许假装看
      // 了。判定与工具期 routeFor 同一 senseEyeRoute，不另算一份。
      if (actor?.botId && senseEyeRoute(actor.botId) === "mention-only") {
        return visible.filter((def) => !def.name.startsWith("eye_"));
      }
      return visible;
    },
    // 纠正三落点记忆口（loop301）：长期偏好/事实纠正写常驻
    // user_profile 块的标记行（可见/可改/可删，常驻注入即
    // 默认更新）；撤销只删标记行。记忆未装配时如实回未存，
    // loop 注记据此不许模型声称已记住。
    correctionSink: createCorrectionSink301(() => memoryService, USER_PROFILE_LABEL),
    // 记忆段＋平台事实段（产品事实接地批，2026-11-19）：托管 actor
    // （bw:<uid>，网站托管面与 TG 网关同源）的系统提示在记忆段之后
    // 追加权威产品事实（runtime/platform-facts.ts）——模型的产品知识
    // 只许来自该段，不许现编网址/控制台/额度。本地形态 actor 不追加，
    // 记忆钩子缺席时事实段仍独立注入。
    // 提示缓存阶段 1（2026-11-27）：回结构化分段——事实段（含拼在
    // 其正文之后的语言锚/档位/工具数动态附加）作 stable、记忆召回
    // 作 recall 交循环分桶组装，事实段从此排在召回之前成为可缓存
    // 前缀；事实缺席时回落字符串旧形（整段＝召回、逐字不变）。
    memoryContext: async (info) => {
      const mem = memoryHooks ? await memoryHooks.memoryContext(info) : undefined;
      // 工具数句（视觉路由批小件③）：计数时点＝本钩子被调用时（每
      // run 组装期、非启动时），读与本轮 loop 同一 tools 注册表的
      // 实时计数——插件工具在启动装配期注册进同一注册表，run 期
      // 计数与 loop 实际可调集同源。
      // 器官就绪段的本 run 组装（五官一期）：眼缓冲汇总与嘴后
      // 端能力都读实时服务态——都是本 bot 的事实，不跨 bot 取
      // 数。（2026-11-29：器官恒开定版后不再读档案启用态——嘴
      // 没有启用态。）
      const organStateForRun = info.actor?.botId
        ? (() => {
            const summary = utteranceService.backendSummary();
            const watchSummary = eyeWatchService.organSummary(info.actor.botId);
            const voiceTierRaw = botProfiles.get(info.actor.botId)?.voice?.backend;
            const voiceTier: "builtin" | "slot" | "plugin" =
              voiceTierRaw === "slot" ? "slot" : voiceTierRaw?.startsWith("plugin") ? "plugin" : "builtin";
            return {
              eye: {
                ...visualBuffers.organSummary(info.actor.botId),
                ...(watchSummary.active > 0
                  ? { watchActive: watchSummary.active, watchMinRemaining: watchSummary.minRemaining }
                  : {}),
              },
              mouth: {
                backendReady: summary.ready,
                engine: summary.engine,
                interruptible: summary.capabilities.interruptible,
                tier: voiceTier,
              },
            };
          })()
        : undefined;
      // 个人身份段的本 run 组装（T-207 身份分层）：自本 bot 注册
      // 表现读——主人给的名字与人设在场与否是框架本地事实（非发
      // 送方自报），与器官段同路逐 run 现组装。有主人名的注册记
      // 录（非内置 web 记录）→ 个人身份；无记录/web 记录/已移除
      // → 平台官方缺省身份。无 botId 不喂、组装逐字不变。
      const botIdentityForRun = info.actor?.botId
        ? (() => {
            const record = botRegistry.get(info.actor.botId);
            if (
              record &&
              record.status === "active" &&
              info.actor.botId !== "web" &&
              record.name?.trim()
            ) {
              return {
                name: record.name,
                hasPersona: booleanValue(record.persona?.trim()),
              };
            }
            return { official: true };
          })()
        : undefined;
      const facts = platformFactsPartsForUser(info.actor?.userId, {
        // 无工具形态事实层（T-230 U5）：chat-only/codeagent 选无
        // 工具事实段＋抑制工具数/委派/器官/浏览器附加——此前全
        // 量工具叙述＋工具数句与尾部无工具纠正段正面冲突。
        // toolAccess="none" 的 ask run 形态仍是 tools，事实段保
        // 全量、靠循环追加的纠正段收口（残余明示）。
        ...(executionForm === "chat-only" || executionForm === "codeagent"
          ? { toolLess: true }
          : {}),
        // 工具数（窄口批 A）：数过滤后的工具集——与本轮 loop 的
        // 组装面同一点取值（同一可见性服务、同一 run actor），
        // 不许把他人归属的插件工具计进本 actor 的事实句。
        // run 级 MCP（T-170 一期）：带连接集时改读覆盖层视图——
        // 与本轮 loop 的注册表同源（含本 run 连接工具、不含全局
        // 注册表的他人面），口径与原注一致。
        toolCount: (() => {
          const visible = pluginsService.visibility.filterDefs(
            (runMcp ? runMcp.view : tools.registry).list(),
            info.actor,
          );
          // 逐助手禁用（tool-wiring slice 1）：工具数只数真下发
          // 的——被关的从计数扣除，不宣称。
          const disabled = new Set(info.disabledTools ?? []);
          return visible.filter((def) => !disabled.has(def.name)).length;
        })(),
        // 已关名单只报注册表里真实存在的（存量未知名字不渲染，
        // 与组装剔除同源）。
        ...(info.disabledTools?.length
          ? {
              disabledTools: info.disabledTools.filter((name) =>
                (runMcp ? runMcp.view : tools.registry)
                  .list()
                  .some((def) => def.name === name),
              ),
            }
          : {}),
        // 档位显示名（白标身份补强批）：与 toolCount 同路——info
        // 里的 run 级自报值原样传入，严格三名校验在事实段侧，非法
        // 值静默忽略；发送方未传时为 undefined、组装逐字不变。
        ...(info.modelDisplayName !== undefined
          ? { modelDisplayName: info.modelDisplayName }
          : {}),
        ...(info.ownModelIdentity !== undefined
          ? { ownModelIdentity: info.ownModelIdentity }
          : {}),
        // 会话语言锚（语言锚定批）：与档位显示名同路——info 里的
        // run 级自报值原样传入，严格 15 语校验在事实段侧，非法值
        // 静默忽略；发送方未传时为 undefined、组装逐字不变。
        ...(info.language !== undefined
          ? { language: info.language }
          : {}),
        // 账号事实（账号事实喂给批，2026-11-28）：与档位显示名同
        // 路——info 里的 run 级自报名单原样传入，严格清洗与渲染
        // 在事实段侧；名单是发送方按本 run 账号组装的，钩子不跨
        // 账号取数、不补名；未传时为 undefined、组装逐字不变。
        ...(info.accountFacts !== undefined
          ? { accountFacts: info.accountFacts }
          : {}),
        // 主人亲笔段（T-166 一期）：与账号事实同路——info 里的
        // 段列原样传入，清洗与渲染在事实段侧（动态附加）；未传
        // 时组装逐字不变。发起门核对不经本路（走 onRunComposer
        // 登记的底本），本路只管让模型看见明令并照段执行。
        ...(info.composerSegments !== undefined
          ? { composerSegments: info.composerSegments }
          : {}),
        // 器官就绪段（五官一期）：与 toolCount 同路——逐 run 按
        // 本 bot 现喂（眼缓冲汇总＋嘴后端能力/可打断＋声音启用
        // 态），严格清洗与渲染在事实段侧；无 botId 不喂、组装
        // 逐字不变。
        ...(organStateForRun ? { organState: organStateForRun } : {}),
        // 个人身份段（T-207）：与器官段同路——钩子自本 bot 注册
        // 表现组装（主人给名/人设在场/官方缺省），严格清洗与渲
        // 染在事实段侧；无 botId 不喂、组装逐字不变。
        ...(botIdentityForRun ? { botIdentity: botIdentityForRun } : {}),
        // 浏览器后端段（T-155 接线批）：装配级常量（非逐 run 变
        // 量）——后端形态在进程生命周期内不变，与档位/语言同路
        // 传入，严清洗与渲染在事实段侧。
        ...(browserBackendForFacts ? { browserBackend: browserBackendForFacts } : {}),
        // 固定段分层（T-147）：与档位/语言同路——循环判定的轻回
        // 合走核心层（只留硬规则），任务型回合全文层逐字不变。
        ...(info.lightTurn === true ? { light: true } : {}),
      });
      if (!facts) return mem;
      // 静态正文入 stable、动态附加（语言锚/档位/工具数）入 dynamic，
      // 召回入 recall——循环分桶组装后事实正文居召回之前成缓存前缀。
      return {
        stable: facts.segment,
        ...(mem ? { recall: mem } : {}),
        ...(facts.additions ? { dynamic: facts.additions } : {}),
      };
    },
    onTurnEnd: (info) => {
      /* loopcont36: run 结束 reconcile 任务清单（in_progress->blocked） */
      try {
        sessionTaskListsHolder36?.reconcile(info.actor?.botId ?? info.sessionId, info.sessionId, info.actor);
      } catch { /* reconcile 失败不挡回合 */ }
      if (!memoryHooks) return;
      if (isHostedUserId(info.actor?.userId)) {
        const memCred = info.auxCreds?.memory;
        if (!memCred || info.cacheServed) return;
        const extractor = new LlmFactExtractor(
          new GatewayModelEngine({
            gateway: gateway(),
            attribution: {
              userId: info.actor?.userId ?? "web",
              botId: info.actor?.botId ?? "web",
              runId: "slot:memory",
            },
            chain: [{ ...modelCredChainEntry(memCred, adapters), id: "slot-memory" }],
          }),
        );
        memoryHooks!.onTurnEnd({ ...info, extractor });
        return;
      }
      if (!info.cacheServed) memoryHooks!.onTurnEnd(info);
    },
    // 新消息抢话（B-M03 第二批）：用户在同一会话发出新消息＝
    // 设计 §3.6 钉的显式打断信号之一——同会话若有 utterance
    // 正在播（多见于上一 run 被取消/暂停后合成仍在途），在此
    // 以 reason "new-message" 打断；botKey 与 speak 工具同口径
    // （actor.botId ?? sessionId）。按会话限定，跨会话不误杀；
    // 显式停播（speak_stop/停播面）不经此路、口径不变。
    onUserTurnStart: (info) => {
      utteranceService.interruptForSession(info.actor?.botId ?? info.sessionId, info.sessionId, "new-message");
    },
    // 内容安全筛查（Prompt Sift 合规批）：闸在装配期由 env 凭据
    // 决定（见 promptSiftGate 声明处）；未成闸时不带本口，循环
    // 行为与未接线逐字一致。
    ...(promptSiftGate ? { promptSift: promptSiftGate } : {}),
  });
};
// —— run 账务上下文登记（互派一期 M3/M4/M5，2026-11-28）——
// 站点在 run 受理时随 run 体附带账号上下文（名册快照／按 bot
// 解析的凭据映射／链预算积分档／链标签，与 accountFacts 同一条
// 载荷通道），协议层经 onRunAccepted 回调交到这里登记：根会话
// id → 上下文。子 run（orderId 会话）经 lineage 回根会话取用。
// 凭据只活在这张进程内表里：永不落盘、不入事件、不进分派单
// （分派单会落 dispatch_tasks 表——凭据入单即落盘，红线）。
// 条目带 TTL：根 run 结束后迟到的子 run 仍要解析（迟到成本回
// 账），2 小时宽限后清；同会话新 run 到达时整条刷新（快照按
// run 铸造、run 内不变）。
interface RunAccountContextEntry {
  roster?: RunAccountRosterEntry[];
  modelCredsByBot?: Record<string, RunModelCred>;
  rootModelCred?: RunModelCred;
  rootModelCreds?: RunModelCred[];
  chainBudgetCredits?: number;
  chainLabel?: string;
  /** 根 run 推演预算（T-234 D5）：子 run 继承不升档、角色并行闸据此。 */
  deductionBudget?: DeductionBudget;
  /** 各助手被关的内置工具（tool-wiring slice 1）：子 run 按目标 bot 取。 */
  disabledToolsByBot?: Record<string, string[]>;
  updatedAt: number;
}
const RUN_ACCOUNT_CONTEXT_TTL_MS = 2 * 60 * 60 * 1000;
/**
 * 积分→框架内部成本口径换算率：与站点 billing 的 CREDIT_USD
 * 同率（1 积分＝$0.02；chain-limits 的 $0.10 兜底顶≈5 积分与
 * 此同源）。喂入顶换算只此一处，不许各面各折。
 */
const CHAIN_CREDIT_USD = 0.02;
const runAccountContexts = new Map<string, RunAccountContextEntry>();
function noteRunAccountContext(
  sessionId: string,
  entry: Omit<RunAccountContextEntry, "updatedAt">,
): void {
  runAccountContexts.set(sessionId, { ...entry, updatedAt: Date.now() });
  if (runAccountContexts.size > 512) {
    const now = Date.now();
    for (const [key, value] of runAccountContexts) {
      if (now - value.updatedAt > RUN_ACCOUNT_CONTEXT_TTL_MS) runAccountContexts.delete(key);
    }
  }
}
function runAccountContextFor(sessionId: string): RunAccountContextEntry | undefined {
  const fresh = (entry: RunAccountContextEntry | undefined): RunAccountContextEntry | undefined =>
    entry && Date.now() - entry.updatedAt <= RUN_ACCOUNT_CONTEXT_TTL_MS ? entry : undefined;
  const direct = fresh(runAccountContexts.get(sessionId));
  if (direct) return direct;
  const root = dispatchLineageProvider.rootScopeOf(sessionId);
  if (root && root !== sessionId) return fresh(runAccountContexts.get(root));
  return undefined;
}

const teamRunner: DispatchRunner = async (order, ctx) => {
  try {
    // A2A 入站常设授权登记（loopfix12）：单上快照（站点桥覆写下
    // 发）登记为本 order 会话的发起门档三底本，子 run 经根会话回
    // 查同吃。只登记 grants、永不登记 taskText/segments——A2A 调
    // 用方文本不是主人原话，不许走档一明令免卡。
    if (order.delegationGrants?.length) {
      delegationGateService.noteRun({
        sessionId: order.id,
        grants: order.delegationGrants,
      });
    }
    // 账务上下文（互派一期 M3，关 -46 缺口④）：按根会话取根 run
    // 受理时登记的上下文——目标 bot 有自己的凭据（站点按其档位
    // 偏好＋订阅 clamp 解析）就用它跑（子 run 用目标 bot 的脑
    // 子）；没有就透传根 run 的凭据（组优先、单条次之：BYOK 根
    // 的子 run 同走主人自带钥、不计积分随根口径）；都没有维持
    // 缺省引擎（本地/自托管形态）。mode 继承是行为模式、与模
    // 型档位两回事，不在此混（见下方 loop.run 的 mode 透传）。
    const accountContext = runAccountContextFor(order.id);
    const targetCred = accountContext?.modelCredsByBot?.[order.targetBotId];
    // 停托管：子 run actor 随单归属（onBehalfOf）传入 buildLoop，
    // 使无凭据的托管委派在装配闸被拒、不落平台钥；有目标/根凭
    // 据时照常以自有钥跑。
    const childActor: ActorRef = {
      userId: order.chain?.onBehalfOf ?? "web",
      botId: order.targetBotId,
    };
    if (
      isHostedUserId(childActor.userId) &&
      !targetCred &&
      !accountContext?.rootModelCreds &&
      !accountContext?.rootModelCred
    ) {
      return {
        orderId: order.id,
        status: "failed" as const,
        outputRefs: [],
        error: "byok-required: hosted delegation has no own-API credential (target or root)",
      };
    }
    const loop = targetCred
      ? await buildLoop(order.id, childActor, targetCred)
      : accountContext?.rootModelCreds
        ? await buildLoop(order.id, childActor, undefined, undefined, accountContext.rootModelCreds)
        : accountContext?.rootModelCred
          ? await buildLoop(order.id, childActor, accountContext.rootModelCred)
          : await buildLoop(order.id, childActor);
    // 本跳实际模型（结算按跳落账的对账字段）：凭据在手以凭据模
    // 型为准；缺省引擎以 loop 自报 modelKey 的模型段为准（取不
    // 到不编造，结算侧按未知模型处理）。
    let hopModel: string | undefined = targetCred?.model;
    if (!hopModel) {
      try {
        hopModel = loop.runModelKey().split("/").pop() || undefined;
      } catch {
        hopModel = undefined;
      }
    }
    const result = await loop.run({
      sessionId: order.id,
      // 归属（AGT-2D）：链标在场时 actor.userId＝代发起主体
      // （onBehalfOf）——子 run 的用量/审批归属据此落到真正的
      // 发起方，不再恒记装配缺省的 "web"；无链标（本地直派）
      // 保持 "web" 既有口径。
      actor: { userId: order.chain?.onBehalfOf ?? "web", botId: order.targetBotId },
      task: order.task,
      origin: "delegation",
      // 模式继承（U-1）：分派单带了发起运行的 mode 就原样透传。
      ...(order.mode ? { mode: order.mode } : {}),
      // tool-less 透传（待框架清单 #1）：分派单声明 "none" 时
      // 子 run 工具集构造性为空（ask 式委派）。
      ...(order.toolAccess ? { toolAccess: order.toolAccess } : {}),
      // 子代理预设白名单透传（loopcont43）：与目标助手禁用集叠加。
      ...(order.toolAllowlist?.length ? { toolAllowlist: order.toolAllowlist } : {}),
      // 目标助手自己的禁用集（tool-wiring slice 1）：委派不许绕
      // 过被派助手的工具开关；根 run 未带映射时缺省全开。
      ...(accountContext?.disabledToolsByBot?.[order.targetBotId]?.length
        ? { disabledTools: accountContext.disabledToolsByBot[order.targetBotId] }
        : {}),
      // 递帧透传（C-X01）：随单图片转 data URL 挂首条 user 消息，
      // 目标 bot 第一眼就能看（与 T-29 B7 的 imageRefs 同槽）。
      ...(order.frames?.length
        ? { imageRefs: order.frames.map((f) => `data:${f.mediaType};base64,${f.dataBase64}`) }
        : {}),
      // 链标透传：子 run 入账带链归属（审计/结算锚）。
      ...(order.chain ? { chain: order.chain } : {}),
      // 推演预算继承＋角色（T-234 D5）：单上预算（受理段按根登
      // 记随单下发／automations/A2A 受理面填）优先，次之根 run
      // 登记；都没有走自托管 Pro 缺省。角色透传规程段与留痕。
      ...((order.deductionBudget ?? accountContext?.deductionBudget)
        ? { deductionBudget: order.deductionBudget ?? accountContext!.deductionBudget! }
        : {}),
      ...(order.deductionRole ? { deductionRole: order.deductionRole } : {}),
      signal: ctx.signal,
    });
    if (result.status === "completed") {
      return {
        orderId: order.id,
        status: "completed" as const,
        outputRefs: result.checkpointIds,
        // 收尾正文回填（AGT-2D）：委派的结果本体——此前只回
        // 引用、正文丢在子会话账里，同步委派拿不到答复。
        ...(result.finalText ? { summary: result.finalText } : {}),
        usage: {
          costUsd: result.usage.costUsd,
          tokens: result.usage.inputTokens + result.usage.outputTokens,
          ...(hopModel ? { model: hopModel } : {}),
        },
      };
    }
    return {
      orderId: order.id,
      status: result.status === "cancelled" ? ("canceled" as const) : ("failed" as const),
      outputRefs: [],
      error: result.summary,
      // 失败同规（M12）：烧了模型才落的 usage 一样回传——失败跳
      // 的实耗要进链账与站点结算，不许因为失败就把花费丢了
      // （此前本分支不回 usage，失败跳在账面凭空消失）。
      usage: {
        costUsd: result.usage.costUsd,
        tokens: result.usage.inputTokens + result.usage.outputTokens,
        ...(hopModel ? { model: hopModel } : {}),
      },
    };
  } catch (error) {
    return {
      orderId: order.id,
      status: "failed" as const,
      outputRefs: [],
      error: errorMessage(error) /* D188 */,
    };
  }
};
// —— 交接声明表的运营录入面（T-84 批十六，K-21）——
// 录入口＝env AF_HANDOFF_DECLARATIONS（JSON 对象：{botId: [目标
// botId, ...]}），与 AF_UNATTENDED_DECLARATIONS 同为本入口的
// JSON 注入先例。语义（缺省反转红线）：不配此 env＝交接门未装
// （既有行为）；一旦配了（哪怕 {}），门即生效——表中没有声明的
// bot 一律不可交接，不设声明≠放行。坏 JSON 整表按空表装门
// （全拒）＋响亮报错：配置出错的方向必须是收紧，不许把门配没
// 了还静默放行；单条形状不合规只丢该条并逐条响亮报错（丢条＝
// 该 bot 无声明＝不可交接，仍在收紧侧）。生效声明逐条打到启动
// 日志，交接被拒逐条落 dispatch/handoff-rejected 账。
function loadHandoffDeclarations():
  | Readonly<Record<string, readonly string[]>>
  | undefined {
  const raw = env.AF_HANDOFF_DECLARATIONS;
  if (raw === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.error(
      "AF_HANDOFF_DECLARATIONS is not valid JSON; handoff gate installed with an EMPTY declaration table (all handoffs denied, fail-closed)",
    );
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    console.error(
      "AF_HANDOFF_DECLARATIONS is not a JSON object; handoff gate installed with an EMPTY declaration table (all handoffs denied, fail-closed)",
    );
    return {};
  }
  const out: Record<string, readonly string[]> = {};
  for (const [botId, targets] of Object.entries(parsed as Record<string, unknown>)) {
    if (!Array.isArray(targets) || targets.some((t) => typeof t !== "string" || !t)) {
      console.error(
        `AF_HANDOFF_DECLARATIONS entry "${botId}" rejected (targets must be an array of non-empty bot ids); the bot keeps no declaration and cannot hand off`,
      );
      continue;
    }
    out[botId] = targets as string[];
  }
  return out;
}
const handoffDeclarations = loadHandoffDeclarations();
if (handoffDeclarations !== undefined) {
  for (const [botId, targets] of Object.entries(handoffDeclarations)) {
    console.error(
      `handoff declaration: bot "${botId}" may hand off to [${targets.join(", ")}] (K-21; bots without a declaration cannot hand off)`,
    );
  }
  if (objectKeyCount(handoffDeclarations) === 0) {
    console.error(
      "handoff gate installed with an empty declaration table: all handoffs are denied (K-21 default-deny)",
    );
  }
}
// —— 分派任务运行时（A2A P2）：持久实现替换进程内实现——任务
// 落 ProtocolStore 的 dispatch_tasks 表、id 不可猜、重启可查且
// 非终局任务落 failed 不留僵尸（欠账清账，见 persistent-runtime
// 文件头）。团队委派（同步口/异步口）与 A2A 服务端面共用同一
// 运行时：任务只有一本账。provideInput 第二路接 hub：子 run 的
// 补入等待在 hub 的 choice 未决中断上（teamRunner 不走 runner
// 的 awaitInput），按分派单会话解开。
const dispatchTaskStore: DispatchTaskStore = {
  put: (record) => protocolStore.putDispatchTask(record),
  get: (taskId) => protocolStore.getDispatchTask(taskId),
  listBySubject: (subject, limit, offset) =>
    protocolStore.listDispatchTasksBySubject(subject, limit, offset),
  listNonTerminal: () => protocolStore.listNonTerminalDispatchTasks(),
};
const teamTaskRuntime = new PersistentDispatchRuntime(dispatchTaskStore, teamRunner, {
  origin: "local-dispatch",
  // 等待归因（互派一期 M2）：子 run 会话有未决审批类中断（批
  // 准/敏感确认）＝它停在等主人审批——状态面投影 waitingOn=
  // "owner-approval"，delegation_result/ask 据此如实呈现（卡在
  // 主人收件箱、本方解不了、不许重试硬撞）。choice 类补入等待
  // 不是审批，不在此归因。
  waitingOnOf: (order) => {
    try {
      const pending = protocol.hub.pending(order.id);
      return pending.some((item) => item.kind === "approval" || item.kind === "sensitive-confirm")
        ? ("owner-approval" as const)
        : undefined;
    } catch {
      return undefined;
    }
  },
  inputResolver: async (order, message) => {
    // 只解 choice 类（自由文本答复走 select＋userSummary）——
    // approval/login/sensitive-confirm 是授权面，绝不许补入通道
    // 代主人确认（审批红线：解锁只发生在我方审批面）。
    const pending = protocol.hub
      .pending(order.id)
      .filter((item) => item.kind === "choice");
    const target = pending[0];
    if (!target) return false;
    try {
      protocol.hub.resume(target.id, {
        decision: "select",
        userSummary: message,
        approver: "dispatch-input",
      });
      return true;
    } catch {
      return false;
    }
  },
});
// 外部 agent 注册表（A2A 出站协作批）：运营者登记的对端名册落
// protocol.db（external_agents 表，随 ProtocolStore 同库）；出网
// 传输缺省走注册表自带的 SSRF 纪律 guarded fetch（本装配不注
// 入裸 fetch）；凭据按 authRef 从 providerVault 现解——保险库
// 未配/锁定/无此条目时回 undefined＝无令牌调用，对方 401 如实
// 失败。变更审计入 ExternalAgentChanged 事件（只带 ref 与卡面
// 摘要哈希）。管理面经协议服务器 /api/external-agents 暴露给
// 本地装配身份，托管 actor 不可达；站点网关经回环受信面＋
// x-bw-external-owner 归属头接线（注册表接线批），归属条目只对
// 归属账号可见可管可委派（闸在注册表与路由层）。
const externalAgentRegistry = new ExternalAgentRegistry({
  store: protocolStore,
  credentialFor: (authRef) => {
    try {
      return providerVault?.get(authRef);
    } catch {
      return undefined;
    }
  },
  onChange: (info) => {
    log.append("system", EventTypes.ExternalAgentChanged, {
      action: info.action,
      ref: info.ref,
      ...(info.name !== undefined ? { name: info.name } : {}),
      ...(info.cardDigest !== undefined ? { cardDigest: info.cardDigest } : {}),
      ...(info.refreshOk !== undefined ? { refreshOk: info.refreshOk } : {}),
    });
  },
});
const teamDispatcher = new TeamDispatcher({
  executor: dispatchExecutorOf(teamTaskRuntime),
  taskExecutor: teamTaskRuntime,
  // 外部跳执行口（A2A 出站协作批）：目标是已登记外部 agent 时
  // 回其 A2A 客户端执行口——受理段（三闸/打标/谱系）与内部跳
  // 共用同一段，本注入只决定受理之后的执行口。
  externalExecutorFor: (targetBotId, userId) =>
    externalAgentRegistry.executorFor(targetBotId, userId),
  // 可委派清单（出站真机修复批＋互派一期 M5）：内部段优先取根
  // run 的账号名册快照（站点按账号喂全量名册、active 才在册，
  // 与 peer_fetch 兄弟清单同源同界）；无快照（本地/自托管形态
  // 或站点未喂）回落装配名册 active 全体（与 describe 内部段同
  // 判）。外部段恒走注册表 delegableTargets（与 describe 严格
  // 同判）。清单顺序稳定：内部在前、外部在后。
  roster: (userId, sessionId) => {
    const snapshot = sessionId ? runAccountContextFor(sessionId)?.roster : undefined;
    const internal =
      snapshot !== undefined
        ? snapshot
            .filter((entry) => entry.status === "active")
            .map((entry) => ({ targetId: entry.botId, name: entry.name }))
        : botRegistry
            .list()
            .filter((bot) => bot.status === "active")
            .map((bot) => ({
              targetId: bot.botId,
              name: bot.name,
              ...(bot.persona
                ? { description: splitLines(bot.persona)[0]!.slice(0, 120) }
                : {}),
            }));
    return [...internal, ...externalAgentRegistry.delegableTargets(userId)];
  },
  // 链预算喂入顶（互派一期 M4）：按根会话取其根 run 登记的积
  // 分档（站点按根上下文定档：群链＝群设置、其余＝账号「互派
  // 链预算」设置），换算成框架内部成本口径（×CHAIN_CREDIT_
  // USD）。无登记/无喂入回 undefined——受理段退回 $0.10 兜底，
  // 两处不再并行封顶。
  chainBudgetCapUsdOf: (rootSessionId) => {
    const credits = runAccountContextFor(rootSessionId)?.chainBudgetCredits;
    return credits !== undefined ? credits * CHAIN_CREDIT_USD : undefined;
  },
  // 外部委派句柄登记（出站真机修复批）：落 protocol.db（v7
  // 表），进程重启后 delegation_result 仍可按句柄取回远端终局。
  externalHandleStore: protocolStore,
  lineageProvider: dispatchLineageProvider,
  onChainRejected: (info) => {
    log.append("system", EventTypes.ChainRejected, {
      gate: info.gate,
      targetBotId: info.targetBotId,
      rootScope: info.rootScope,
      detail: info.detail,
    });
  },
  // 交接白名单（K-21）：声明表经 env 录入时注入（见上方录入面）。
  ...(handoffDeclarations !== undefined ? { handoffs: handoffDeclarations } : {}),
  onHandoffRejected: (info) => {
    log.append("system", EventTypes.HandoffRejected, {
      ...(info.fromBotId !== undefined ? { fromBotId: info.fromBotId } : {}),
      targetBotId: info.targetBotId,
      error: info.error,
    });
  },
  // 模式继承解析（U-1）：按发起会话的装配记录回传 mode。
  modeOfSession: (sessionId) => assemblyService.modeForSession(sessionId),
  // 推演预算解析（T-234 D5）：按发起会话回根 run 登记的档位参
  // 数——角色并行闸与随单继承共用此源。
  deductionBudgetOfSession: (sessionId) =>
    runAccountContextFor(sessionId)?.deductionBudget,
  describe: (botId, userId) => {
    const bot = botRegistry.get(botId);
    if (bot && bot.status === "active") {
      return {
        botId: bot.botId,
        name: bot.name,
        ...(bot.persona ? { description: bot.persona.slice(0, 200) } : {}),
        skills: [],
      };
    }
    // 内部名册未命中再查外部注册表（启用中且卡面缓存可用才在
    // 册）：内部 bot id 与外部 ref（ext_ 前缀）不同命名空间，
    // 不存在同名抢占。带归属的条目只对归属本人的委派在册
    // （注册表接线批，闸在注册表 describe 内）。
    return externalAgentRegistry.describe(botId, userId);
  },
});
registerAskTeammateTool(tools.registry, {
  dispatcher: teamDispatcher,
  depthOf: (context) => teamDispatcher.depthOfSession(context.sessionId),
  recordSink: (record) => delegationSource.record(record),
  delegationGate: delegationGateService,
  // loop319: 专家团 draftSkill 草稿送待审表（owner 取调用 actor）。
  taskDraftSink: ({ ownerId, draft, sourceDetail }) => {
    const added = taskDraftPending.add(ownerId, draft, sourceDetail, Date.now());
    return added.ok
      ? { ok: true as const, created: added.created,
          id: added.record.draft.id,
          ...(added.deduped ? { deduped: added.deduped } : {}) }
      : { ok: false as const, reason: added.reason };
  },
});
// 任务式委派（AGT-2D）：delegate_to_agent/delegation_result 与
// ask_teammate 并存——同一 TeamDispatcher 受理（链三闸/打标共用
// 一段），终局经 onFinal 回填父会话账（DelegationFinal 事件），
// 父会话后续 run 的历史回灌能看见异步委派的结果。
registerDelegateTools(tools.registry, {
  dispatcher: teamDispatcher,
  depthOf: (context) => teamDispatcher.depthOfSession(context.sessionId),
  // C-X01 递帧解析：附件存储读回字节＋嗅探真实类型（附件入存储
  // 前已过内联归一化，非四格式存不进来；嗅探仍兜底一道）。
  frameResolver: async (ref) => {
    const bytes = browser.attachments.read(ref);
    if (!bytes) return undefined;
    const format = sniffImageFormat(bytes);
    const mediaType =
      format === "png"
        ? "image/png"
        : format === "jpeg"
          ? "image/jpeg"
          : format === "gif"
            ? "image/gif"
            : format === "webp"
              ? "image/webp"
              : undefined;
    return mediaType ? { bytes, mediaType } : undefined;
  },
  recordSink: (record) => delegationSource.record(record),
  delegationGate: delegationGateService,
  // loop328: 委派任务 draftSkill 草稿送同一待审表（owner 取调用 actor）。
  taskDraftSink: ({ ownerId, draft, sourceDetail }) => {
    const added = taskDraftPending.add(ownerId, draft, sourceDetail, Date.now());
    return added.ok
      ? { ok: true as const, created: added.created,
          id: added.record.draft.id,
          ...(added.deduped ? { deduped: added.deduped } : {}) }
      : { ok: false as const, reason: added.reason };
  },
  onFinal: (info) => {
    log.append(info.sessionId, EventTypes.DelegationFinal, {
      taskId: info.taskId,
      targetBotId: info.targetBotId,
      task: info.task,
      status: info.result.status,
      ...(info.result.summary ? { summary: info.result.summary.slice(0, 2000) } : {}),
      ...(info.result.error ? { error: info.result.error } : {}),
      ...(info.result.usage ? { usage: info.result.usage } : {}),
    });
  },
});

// 子目标自派（身体接续批，P-肢12＋P-肢05 编排程序化增量）：
// 目标账本工具组与 delegate 工具组同点装配、共用同一
// TeamDispatcher／发起门／深度口径——自派与直派同账同闸，构造
// 上不存在第二套调度。goalBook 与长程/手机任务面同一本账。
registerGoalTools(tools.registry, {
  goalBook,
  dispatcher: teamDispatcher,
  delegationGate: delegationGateService,
  depthOf: (context) => teamDispatcher.depthOfSession(context.sessionId),
  // loop329: 目标步骤 draftSkill 草稿送同一待审表（owner 取调用 actor）。
  taskDraftSink: ({ ownerId, draft, sourceDetail }) => {
    const added = taskDraftPending.add(ownerId, draft, sourceDetail, Date.now());
    return added.ok
      ? { ok: true as const, created: added.created,
          id: added.record.draft.id,
          ...(added.deduped ? { deduped: added.deduped } : {}) }
      : { ok: false as const, reason: added.reason };
  },
});

// 同账号跨机器人取用通道 peer_fetch（2026-11-28 用户亲令）：兄弟
// 清单由装配按 run actor 的 owner 身份枚举——托管形态下从事件日志
// 折叠出该 owner（bw:<uid>）名下有会话在场的 bot（actor 来自验过
// 的票据、会话前缀同源钉死，模型无从伪造归属），再与名册 active
// 记录取交集拿显示名；本地形态为单 owner 部署，名册全部 active
// bot 即同账号清单。枚举不到的 bot（他人账号、已移除、从未跑过）
// 对工具不存在、构造不出。工作区根与 tenantWorkspaceRoot 同派生
// 口径（托管＝tenants/<botId>、本地＝名册 workspaceDir 或缺省根）；
// 记忆走 MemoryService 只读面渲染（块＋当前事实），装配未就绪时
// memoryTextOf 返回 undefined、工具如实报不可读。
const peerSiblingsOf = (actor: ActorRef, sessionId?: string): { botId: string; name: string }[] => {
  if (!actor.botId) return [];
  // 名册快照优先（互派一期 M5）：托管形态下根 run 登记了账号名
  // 册快照就以快照为准——从未跑过的 bot 自此也在清单内（其文
  // 件可取、对话/记忆如实空），补齐此前「枚举以有会话在场为
  // 界」的缺口。快照只含本账号的 bot（站点按账号组装），跨账
  // 号目标仍构造不出。无快照时回落下方的在场折叠口径。
  if (sessionId !== undefined && isHostedUserId(actor.userId)) {
    const snapshot = runAccountContextFor(sessionId)?.roster;
    if (snapshot !== undefined) {
      return snapshot
        .filter((entry) => entry.status === "active" && entry.botId !== actor.botId)
        .map((entry) => ({ botId: entry.botId, name: entry.name }));
    }
  }
  let candidateIds: string[];
  const ownerId = actor.userId;
  if (ownerId !== undefined && isHostedUserId(ownerId)) {
    const seen = new Set<string>();
    for (const event of log.queryAudit({ userId: ownerId })) {
      if (event.actor?.botId && event.actor.botId !== actor.botId) seen.add(event.actor.botId);
    }
    candidateIds = [...seen];
  } else {
    candidateIds = botRegistry.list().map((record) => record.botId);
  }
  return candidateIds
    .filter((botId) => botId !== actor.botId)
    .map((botId) => botRegistry.get(botId))
    .filter((record) => record !== undefined && record.status === "active")
    .map((record) => ({ botId: record!.botId, name: record!.name }));
};
const peerWorkspaceRootOf = (targetBotId: string, actor: ActorRef): string | undefined => {
  if (isHostedUserId(actor.userId)) {
    if (!isHostedIdSegment(targetBotId)) return undefined;
    return join(workspace, "tenants", targetBotId);
  }
  const record = botRegistry.get(targetBotId);
  if (!record) return undefined;
  return record.workspaceDir ?? workspace;
};
const peerMemoryTextOf = (botId: string): string | undefined => {
  const svc = memoryService;
  if (!svc) return undefined;
  const blocks = svc.listBlocks(botId).filter((block) => block.value.trim());
  const facts = svc.currentFacts(botId);
  if (!blocks.length && !facts.length) return "";
  const parts: string[] = [];
  if (blocks.length) {
    parts.push(
      `## Memory blocks\n${blocks.map((block) => `### ${block.label}\n${block.value}`).join("\n\n")}`,
    );
  }
  if (facts.length) {
    parts.push(
      `## Facts\n${facts.map((fact) => `- ${fact.subject} · ${fact.predicate} · ${fact.object}`).join("\n")}`,
    );
  }
  return parts.join("\n\n");
};
registerPeerFetchTool(tools.registry, {
  log,
  siblingsOf: peerSiblingsOf,
  workspaceRootOf: peerWorkspaceRootOf,
  memoryTextOf: peerMemoryTextOf,
  // 委派会话判定（深读 Q8）：分派单会话 id 恒为 dispatch- 前缀
  // （prepareOrder 铸造），另加本进程委派记录兜底——两者任一命
  // 中即子 run 会话（正文层排除、trace 层含、清单标注）。
  isDelegationSession: (sessionId) =>
    sessionId.startsWith("dispatch-") || teamDispatcher.attributionOf(sessionId) !== undefined,
  // 轨迹行的人话工具名：与审批卡同源（注册表 effectOf 的
  // target 句），只读求值、不执行工具；求值异常回落参数摘要。
  toolEffectOf: (toolName, args) => {
    try {
      return tools.registry.get(toolName)?.def.effectOf?.(args)?.target;
    } catch {
      return undefined;
    }
  },
});

// 五官一期工具组（2026-11-28）：眼睛六工具＋speak/speak_stop。
// 装配依赖（浏览器管理器/附件发布面/上传暂存）在本点已全就绪，
// 与 peer_fetch 同例直接注册进同一注册表。发布面与 view_image
// 共用同一附件面口径（归一化→AttachmentStore）。
const publishSenseImage = (bytes: Buffer): { ref: string; url: string } | undefined => {
  const normalized = normalizeInlineImage(bytes);
  if (!normalized.ok) return undefined;
  const dims = sniffImageDimensions(normalized.bytes) ?? { width: 0, height: 0 };
  const ref = browser.attachments.put(normalized.bytes, dims, { contentType: normalized.mediaType });
  return { ref: ref.ref, url: ref.url };
};
registerEyeTools(tools.registry, {
  buffers: visualBuffers,
  guardFor: (ctx) => senseGuardFor(ctx),
  captureBrowserFrame: async (ctx) => {
    // 只拍已在会话（1.8.33）：无会话回 null（captureNow 记
    // captureErrors 并以 describe 注记响亮失败），绝不经采样
    // tick 懒建浏览器会话——那正是采样会话泄漏的源头。
    let shot;
    try {
      shot = await browser.manager.screenshotExisting(ctx.sessionId, ctx.actor);
    } catch (error) {
      if (error instanceof BrowserError && error.code === "no-browser-session") return null;
      throw error;
    }
    const bytes = browser.attachments.read(shot.ref);
    return bytes ? { bytes, mediaType: "image/png" } : null;
  },
  hasBrowserSession: (ctx) => browser.manager.hasLiveSession(ctx.sessionId),
  publishImage: publishSenseImage,
  routeFor: (ctx) => senseEyeRoute(ctx.actor?.botId),
  describe: visionDescriber,
  // 视觉转接复合 relay（C-E02）：证据桥缺省优先，插件声明
  // visionRelay 且 env AF_VISION_RELAY_PREFERENCE=plugin-first
  // 时插件优先、桥兜底（注册点 senses-plugin-backends）。
  relay: createSensesVisionRelay({
    host: pluginsService.host,
    describe: visionDescriber,
    ...(env.AF_VISION_RELAY_PREFERENCE ? { preference: env.AF_VISION_RELAY_PREFERENCE } : {}),
  }),
  // 五官二期：看护订阅＋敏感源授权＋推送源暂存（deps 在场才
  // 注册 eye_watch/eye_enable_source/eye_watch_feature 三工
  // 具与三推送源）。
  watch: eyeWatchService,
  watchEnabledFor: (vctx) => botProfiles.get(vctx.botId)?.watch?.enabled === true,
  setWatchEnabled: (botId, enabled) => {
    botProfiles.update(botId, { watch: { enabled } });
  },
  grants: sensesGrants,
  pushedFrames,
  // 本机桌面屏源（身体 B3）：截屏经已连接的 agent-desktop
  // MCP 通道取帧（image 块优先，其次信封 base64/文件路径形
  // 态）；未连接时 describe 如实报 not live、capture 回 null。
  desktopScreen: {
    live: () => shelfMcpClients.has(AGENT_DESKTOP_SERVER_ID),
    capture: async () => {
      const client = shelfMcpClients.get(AGENT_DESKTOP_SERVER_ID);
      if (!client) return null;
      const result = await client.callTool("desktop_screenshot", {});
      if (result.isError) return null;
      const image = result.images?.[0];
      if (image) return { bytes: Buffer.from(image.data, "base64"), mediaType: image.mimeType };
      const data = parseDesktopEnvelope(result.text)?.data ?? {};
      const b64 =
        typeof data.base64 === "string" ? data.base64 : typeof data.image === "string" ? data.image : undefined;
      if (b64) {
        return {
          bytes: Buffer.from(b64, "base64"),
          mediaType: typeof data.mediaType === "string" ? data.mediaType : "image/png",
        };
      }
      const path =
        typeof data.path === "string" ? data.path : typeof data.file === "string" ? data.file : undefined;
      if (path) {
        try {
          return { bytes: readFileSync(path), mediaType: "image/png" };
        } catch {
          return null;
        }
      }
      return null;
    },
  },
  log,
});
// 生图 slot（身体接续批，P-肢07；常开口径 2026-12-02）：
// generate_image/edit_image **无条件注册、没有开关**（用户裁定
// 「直接开着，没有开关了」）。后端走部署 env AF_IMAGE_*（OpenAI
// 兼容 images 端点）；未配时工具照常在册，调用响亮失败
// （image-backend-unconfigured），绝不缺席。框架不内置厂商、
// 不持平台钥。启动日志一行交代后端状态。
const imageGenConfig = imageGenConfigFromEnv(env);
registerImageGenTools(tools.registry, {
  ...(imageGenConfig.config ? { config: imageGenConfig.config } : { problems: imageGenConfig.problems }),
  guardFor: (ctx) => senseGuardFor(ctx),
  publishImage: publishSenseImage,
});
if (imageGenConfig.config) {
  console.log(`image-gen: registered; endpoint configured (model ${imageGenConfig.config.model})`);
} else {
  console.log(
    `image-gen: registered without a backend (${imageGenConfig.problems.join("; ")}) — calls fail loudly with image-backend-unconfigured until AF_IMAGE_* is configured`,
  );
}
// 桌面之手内置面（身体 B3）：执行验证器＋统一轨迹带回放。
registerDesktopTools(tools.registry, {
  log,
  readEvents: (sessionId) => log.readSession(sessionId),
  // action_verify 的 browser 面（身体接续批）：只观察已在会话
  // ——manager.observe 经 sessionFor 会懒建会话，验证不许为验
  // 而建（与 1.8.33 眼睛采样会话泄漏同纪律），无活会话先响亮
  // 拒绝再谈观察。
  browserObserve: async (ctx) => {
    if (!browser.manager.hasLiveSession(ctx.sessionId)) {
      throw new Error(
        "there is no live browser session for this conversation — nothing to verify against (open a page with the browser tools first; verifying never starts a browser on its own)",
      );
    }
    const result = await browser.manager.observe(ctx.sessionId, ctx.actor);
    return { url: result.url, title: result.title, text: result.tree.text };
  },
  callDesktopTool: async (name, args) => {
    const client = shelfMcpClients.get(AGENT_DESKTOP_SERVER_ID);
    if (!client) {
      throw new Error(
        "agent-desktop is not connected in this assembly (install the Agent Desktop shelf entry on this local runtime first)",
      );
    }
    const result = await client.callTool(name, args);
    return { text: result.text, isError: result.isError };
  },
});
registerSpeakTool(tools.registry, {
  utterances: utteranceService,
  voiceProfileOf: (ctx) => {
    const botId = ctx.actor?.botId;
    if (!botId) return undefined;
    return resolveBotProfileWithPackageDefaults(packageStore, botProfiles, botId).profile.voice;
  },
  stageAudio: (ctx, bytes, name) =>
    uploadStore.stage({
      botId: ctx.actor?.botId ?? "web",
      userId: ctx.actor?.userId ?? null,
      name,
      mime: "audio/wav",
      bytes,
    }).uploadId,
  log,
});
console.log("senses: eye tools (eye_sources/eye_look/eye_look_region/eye_zoom/eye_rewind/eye_release/eye_watch/eye_enable_source/eye_watch_feature) + speak/speak_stop registered");

// 会话任务清单工具 update_tasks（SA 迁移批二 M-27 移植件，agentness
// 升级批一 A3 接线，2026-11-20）：工具本体与单测早已在仓，此前从未
// 在产品装配注册——模型手里没有自管清单，用户在 TG 里看到的「任务
// 清单」只是 run 收尾按动作账本事后派生的回执（差距审计 §1.8）。
// 在此注册后清单是规划产物：模型多步任务先建清单、边做边更新，
// 按 bot 落事件日志（SessionTaskLists，sessionId="runtime" 账本），
// 跨重启折叠恢复。风险档 read、不弹审批卡（清单是 agent 自有状态）。
const sessionTaskLists = new SessionTaskLists(log);
sessionTaskListsHolder36 = sessionTaskLists;
registerUpdateTasksTool(tools.registry, sessionTaskLists);

/* loopcont37: personal matters + KB + device intent. Store is
   user-scoped sqlite; embedder is the same local bge-m3 provider the
   memory layer uses (absent = keyword-only KB, honestly flagged). */
const personalStore37 = new PersonalStore(
  join(dataDir, "personal37.db"),
  embedderHolder37 ? { embed: (texts) => embedderHolder37!.embed(texts) } : undefined,
);
registerPersonalTools(tools.registry, { store: personalStore37, hub: protocol.hub });
registerSkillLoadTool(tools.registry, skillStore); /* loopcont39 */
/* loopcont49: calendar_ics + pdf_ops + weather (119 -> 122 tools). */
registerCapability49Tools(tools.registry, {
  store: personalStore37, guard: tools.guard, guardFor: tools.guardFor, backend: tools.backend,
});
console.log("capability49: calendar_ics/pdf_ops/weather registered");
/* loopcont50: mail_file + contact_vcard + archive_ops (122 -> 125 tools). */
registerCapability50Tools(tools.registry, { guard: tools.guard, guardFor: tools.guardFor });
console.log("capability50: mail_file/contact_vcard/archive_ops registered");
/* loop55: subtitle_ops + feed_parse + convert_units (125 -> 128 tools). */
registerCapability55Tools(tools.registry, { guard: tools.guard, guardFor: tools.guardFor });
console.log("capability55: subtitle_ops/feed_parse/convert_units registered");
/* loop56: qr_code (128 -> 129 tools). */
registerCapability56Tools(tools.registry, { guard: tools.guard, guardFor: tools.guardFor });
console.log("capability56: qr_code registered");
/* loop59: barcode (129 -> 130 tools). */
registerCapability59Tools(tools.registry, { guard: tools.guard, guardFor: tools.guardFor });
console.log("capability59: barcode registered");
registerCapability61Tools(tools.registry, { guard: tools.guard, guardFor: tools.guardFor });
console.log("capability61: text_diff/dev_util/epub_ops registered");
registerCapability62Tools(tools.registry, { guard: tools.guard, guardFor: tools.guardFor });
console.log("capability62: json_query/geo_track/color_tool/regex_test registered");
/* loop107: image_exif (137 -> 138 tools). */
registerCapability107Tools(tools.registry, { guard: tools.guard, guardFor: tools.guardFor });
console.log("capability107: image_exif registered");
/* loop108: date_calc (138 -> 139 tools). */
registerCapability108Tools(tools.registry);
console.log("capability108: date_calc registered");
/* loop109: text_stats (139 -> 140 tools). */
registerCapability109Tools(tools.registry);
console.log("capability109: text_stats registered");
/* loop110: number_format (140 -> 141 tools). */
registerCapability110Tools(tools.registry);
console.log("capability110: number_format registered");
/* loop111: finance_calc (141 -> 142 tools). */
registerCapability111Tools(tools.registry);
console.log("capability111: finance_calc registered");
/* loop112: table_ops (142 -> 143 tools). */
registerCapability112Tools(tools.registry);
console.log("capability112: table_ops registered");
/* loop113: ip_calc (143 -> 144 tools). */
registerCapability113Tools(tools.registry);
console.log("capability113: ip_calc registered");
/* loop114: math_calc (144 -> 145 tools). */
registerCapability114Tools(tools.registry);
console.log("capability114: math_calc registered");
/* loop115: random_pick (145 -> 146 tools). */
registerCapability115Tools(tools.registry);
console.log("capability115: random_pick registered");
/* loop116: world_clock (146 -> 147 tools). */
registerCapability116Tools(tools.registry);
console.log("capability116: world_clock registered");
/* loop117: sun_times (147 -> 148 tools). */
registerCapability117Tools(tools.registry);
console.log("capability117: sun_times registered");
/* loop118: moon_times (148 -> 149 tools). */
registerCapability118Tools(tools.registry);
console.log("capability118: moon_times registered");
/* loop119: solar_terms (149 -> 150 tools). */
registerCapability119Tools(tools.registry);
console.log("capability119: solar_terms registered");
/* loop120: sun_position (150 -> 151 tools). */
registerCapability120Tools(tools.registry);
console.log("capability120: sun_position registered");
/* loop121: geo_distance (151 -> 152 tools). */
registerCapability121Tools(tools.registry);
console.log("capability121: geo_distance registered");
/* loop122: almanac_periods (152 -> 153 tools). */
registerCapability122Tools(tools.registry);
console.log("capability122: almanac_periods registered");
/* loop123: lunar_festivals (153 -> 154 tools). */
registerCapability123Tools(tools.registry);
console.log("capability123: lunar_festivals registered");
/* loop124: geometry_calc (154 -> 155 tools). */
registerCapability124Tools(tools.registry);
console.log("capability124: geometry_calc registered");
/* loop125: energy_calc (155 -> 156 tools). */
registerCapability125Tools(tools.registry);
console.log("capability125: energy_calc registered");
/* loop126: pace_calc (156 -> 157 tools). */
registerCapability126Tools(tools.registry);
console.log("capability126: pace_calc registered");
/* loop127: music_calc (157 -> 158 tools). */
registerCapability127Tools(tools.registry);
console.log("capability127: music_calc registered");
/* loop128: body_calc (158 -> 159 tools). */
registerCapability128Tools(tools.registry);
console.log("capability128: body_calc registered");
/* loop129: strength_calc (159 -> 160 tools). */
registerCapability129Tools(tools.registry);
console.log("capability129: strength_calc registered");
/* loop130: photo_calc (160 -> 161 tools). */
registerCapability130Tools(tools.registry);
console.log("capability130: photo_calc registered");
/* loop131: circuit_calc (161 -> 162 tools). */
registerCapability131Tools(tools.registry);
console.log("capability131: circuit_calc registered");
/* loop132: chem_calc (162 -> 163 tools). */
registerCapability132Tools(tools.registry);
console.log("capability132: chem_calc registered");
/* loop133: solid_calc (163 -> 164 tools). */
registerCapability133Tools(tools.registry);
console.log("capability133: solid_calc registered");
/* loop134: probability_calc (164 -> 165 tools). */
registerCapability134Tools(tools.registry);
console.log("capability134: probability_calc registered");
/* loop135: matrix_calc (165 -> 166 tools). */
registerCapability135Tools(tools.registry);
console.log("capability135: matrix_calc registered");
/* loop136: stats_calc (166 -> 167 tools). */
registerCapability136Tools(tools.registry);
console.log("capability136: stats_calc registered");
/* loop137: home_calc (167 -> 168 tools). */
registerCapability137Tools(tools.registry);
console.log("capability137: home_calc registered");
/* loop138: recipe_calc (168 -> 169 tools). */
registerCapability138Tools(tools.registry);
console.log("capability138: recipe_calc registered");
/* loop139: work_calc (169 -> 170 tools). */
registerCapability139Tools(tools.registry);
console.log("capability139: work_calc registered");
/* loop140: tariff_calc (170 -> 171 tools). */
registerCapability140Tools(tools.registry);
console.log("capability140: tariff_calc registered");
/* loop141: leave_calc (171 -> 172 tools). */
registerCapability141Tools(tools.registry);
console.log("capability141: leave_calc registered");
/* loop142: grade_calc (172 -> 173 tools). */
registerCapability142Tools(tools.registry);
console.log("capability142: grade_calc registered");
/* loop143: shipping_calc (173 -> 174 tools). */
registerCapability143Tools(tools.registry);
console.log("capability143: shipping_calc registered");
/* loop144: rent_calc (174 -> 175 tools). */
registerCapability144Tools(tools.registry);
console.log("capability144: rent_calc registered");
/* loop145: deal_calc (175 -> 176 tools). */
registerCapability145Tools(tools.registry);
console.log("capability145: deal_calc registered");
/* loop146: bill_calc (176 -> 177 tools). */
registerCapability146Tools(tools.registry);
console.log("capability146: bill_calc registered");
/* loop147: parking_calc (177 -> 178 tools). */
registerCapability147Tools(tools.registry);
console.log("capability147: parking_calc registered");
/* loop148: taxi_calc (178 -> 179 tools). */
registerCapability148Tools(tools.registry);
console.log("capability148: taxi_calc registered");
/* loop149: telecom_calc (179 -> 180 tools). */
registerCapability149Tools(tools.registry);
console.log("capability149: telecom_calc registered");
/* loop150: transit_calc (180 -> 181 tools). */
registerCapability150Tools(tools.registry);
console.log("capability150: transit_calc registered");
/* loop151: subscription_calc (181 -> 182 tools). */
registerCapability151Tools(tools.registry);
console.log("capability151: subscription_calc registered");
/* loop152: storage_calc (182 -> 183 tools). */
registerCapability152Tools(tools.registry);
console.log("capability152: storage_calc registered");
/* loop153: garden_calc (183 -> 184 tools). */
registerCapability153Tools(tools.registry);
console.log("capability153: garden_calc registered");
/* loop154: pet_calc (184 -> 185 tools). */
registerCapability154Tools(tools.registry);
console.log("capability154: pet_calc registered");
/* loop155: print3d_calc (185 -> 186 tools). */
registerCapability155Tools(tools.registry);
console.log("capability155: print3d_calc registered");
/* loop156: aquarium_calc (186 -> 187 tools). */
registerCapability156Tools(tools.registry);
console.log("capability156: aquarium_calc registered");
/* loop157: sewing_calc (187 -> 188 tools). */
registerCapability157Tools(tools.registry);
console.log("capability157: sewing_calc registered");
/* loop158: coffee_calc (188 -> 189 tools). */
registerCapability158Tools(tools.registry);
console.log("capability158: coffee_calc registered");
/* loop159: camping_calc (189 -> 190 tools). */
registerCapability159Tools(tools.registry);
console.log("capability159: camping_calc registered");
/* loop160: moving_calc (190 -> 191 tools). */
registerCapability160Tools(tools.registry);
console.log("capability160: moving_calc registered");
/* loop161: wedding_calc (191 -> 192 tools). */
registerCapability161Tools(tools.registry);
console.log("capability161: wedding_calc registered");
/* loop162: travel_calc (192 -> 193 tools). */
registerCapability162Tools(tools.registry);
console.log("capability162: travel_calc registered");
/* loop163: baby_calc (193 -> 194 tools). */
registerCapability163Tools(tools.registry);
console.log("capability163: baby_calc registered");
/* loop164: laundry_calc (194 -> 195 tools). */
registerCapability164Tools(tools.registry);
console.log("capability164: laundry_calc registered");
/* loop165: cleaning_calc (195 -> 196 tools). */
registerCapability165Tools(tools.registry);
console.log("capability165: cleaning_calc registered");
/* loop166: fishing_calc (196 -> 197 tools). */
registerCapability166Tools(tools.registry);
console.log("capability166: fishing_calc registered");
/* loop167: cycling_calc (197 -> 198 tools). */
registerCapability167Tools(tools.registry);
console.log("capability167: cycling_calc registered");
/* loop168: hiking_calc (198 -> 199 tools). */
registerCapability168Tools(tools.registry);
console.log("capability168: hiking_calc registered");
/* loop169: swimming_calc (199 -> 200 tools). */
registerCapability169Tools(tools.registry);
console.log("capability169: swimming_calc registered");
/* loop170: running_calc (200 -> 201 tools). */
registerCapability170Tools(tools.registry);
console.log("capability170: running_calc registered");
/* loop171: badminton_calc (201 -> 202 tools). */
registerCapability171Tools(tools.registry);
console.log("capability171: badminton_calc registered");
/* loop172: tennis_calc (202 -> 203 tools). */
registerCapability172Tools(tools.registry);
console.log("capability172: tennis_calc registered");
/* loop173: golf_calc (203 -> 204 tools). */
registerCapability173Tools(tools.registry);
console.log("capability173: golf_calc registered");
/* loop174: ski_calc (204 -> 205 tools). */
registerCapability174Tools(tools.registry);
console.log("capability174: ski_calc registered");
/* loop175: basketball_calc (205 -> 206 tools). */
registerCapability175Tools(tools.registry);
console.log("capability175: basketball_calc registered");
/* loop176: football_calc (206 -> 207 tools). */
registerCapability176Tools(tools.registry);
console.log("capability176: football_calc registered");
/* loop177: volleyball_calc (207 -> 208 tools). */
registerCapability177Tools(tools.registry);
console.log("capability177: volleyball_calc registered");
/* loop178: billiards_calc (208 -> 209 tools). */
registerCapability178Tools(tools.registry);
console.log("capability178: billiards_calc registered");
/* loop179: skating_calc (209 -> 210 tools). */
registerCapability179Tools(tools.registry);
console.log("capability179: skating_calc registered");
/* loop180: climbing_calc (210 -> 211 tools). */
registerCapability180Tools(tools.registry);
console.log("capability180: climbing_calc registered");
/* loop181: boxing_calc (211 -> 212 tools). */
registerCapability181Tools(tools.registry);
console.log("capability181: boxing_calc registered");
/* loop182: yoga_calc (212 -> 213 tools). */
registerCapability182Tools(tools.registry);
console.log("capability182: yoga_calc registered");
/* loop183: archery_calc (213 -> 214 tools). */
registerCapability183Tools(tools.registry);
console.log("capability183: archery_calc registered");
/* loop184: kayaking_calc (214 -> 215 tools). */
registerCapability184Tools(tools.registry);
console.log("capability184: kayaking_calc registered");
/* loop185: rowing_calc (215 -> 216 tools). */
registerCapability185Tools(tools.registry);
console.log("capability185: rowing_calc registered");
/* loop186: surfing_calc (216 -> 217 tools). */
registerCapability186Tools(tools.registry);
console.log("capability186: surfing_calc registered");
/* loop187: paddleboarding_calc (217 -> 218 tools). */
registerCapability187Tools(tools.registry);
console.log("capability187: paddleboarding_calc registered");
/* loop188: sailing_calc (218 -> 219 tools). */
registerCapability188Tools(tools.registry);
console.log("capability188: sailing_calc registered");
/* loop189: snorkeling_calc (219 -> 220 tools). */
registerCapability189Tools(tools.registry);
console.log("capability189: snorkeling_calc registered");
/* loop190: freediving_calc (220 -> 221 tools). */
registerCapability190Tools(tools.registry);
console.log("capability190: freediving_calc registered");
/* loop191: skateboarding_calc (221 -> 222 tools). */
registerCapability191Tools(tools.registry);
console.log("capability191: skateboarding_calc registered");
/* loop192: equestrian_calc (222 -> 223 tools). */
registerCapability192Tools(tools.registry);
console.log("capability192: equestrian_calc registered");
/* loop193: fencing_calc (223 -> 224 tools). */
registerCapability193Tools(tools.registry);
console.log("capability193: fencing_calc registered");
/* loop194: squash_calc (224 -> 225 tools). */
registerCapability194Tools(tools.registry);
console.log("capability194: squash_calc registered");
/* loop195: tabletennis_calc (225 -> 226 tools). */
registerCapability195Tools(tools.registry);
console.log("capability195: tabletennis_calc registered");
/* loop196: handball_calc (226 -> 227 tools). */
registerCapability196Tools(tools.registry);
console.log("capability196: handball_calc registered");
/* loop197: rugby_calc (227 -> 228 tools). */
registerCapability197Tools(tools.registry);
console.log("capability197: rugby_calc registered");
/* loop198: bowling_calc (228 -> 229 tools). */
registerCapability198Tools(tools.registry);
console.log("capability198: bowling_calc registered");
/* loop199: darts_calc (229 -> 230 tools). */
registerCapability199Tools(tools.registry);
console.log("capability199: darts_calc registered");
/* loop200: orienteering_calc (230 -> 231 tools). */
registerCapability200Tools(tools.registry);
console.log("capability200: orienteering_calc registered");
/* loop201: triathlon_calc (231 -> 232 tools). */
registerCapability201Tools(tools.registry);
console.log("capability201: triathlon_calc registered");
/* loop202: gymnastics_calc (232 -> 233 tools). */
registerCapability202Tools(tools.registry);
console.log("capability202: gymnastics_calc registered");
/* loop203: weightlifting_calc (233 -> 234 tools). */
registerCapability203Tools(tools.registry);
console.log("capability203: weightlifting_calc registered");
/* loop204: baseball_calc (234 -> 235 tools). */
registerCapability204Tools(tools.registry);
console.log("capability204: baseball_calc registered");
/* loop205: cricket_calc (235 -> 236 tools). */
registerCapability205Tools(tools.registry);
console.log("capability205: cricket_calc registered");
/* loop206: hockey_calc (236 -> 237 tools). */
registerCapability206Tools(tools.registry);
console.log("capability206: hockey_calc registered");
/* loop207: lacrosse_calc (237 -> 238 tools). */
registerCapability207Tools(tools.registry);
console.log("capability207: lacrosse_calc registered");
/* loop208: waterpolo_calc (238 -> 239 tools). */
registerCapability208Tools(tools.registry);
console.log("capability208: waterpolo_calc registered");
/* loop209: softball_calc (239 -> 240 tools). */
registerCapability209Tools(tools.registry);
console.log("capability209: softball_calc registered");
/* loop210: frisbee_calc (240 -> 241 tools). */
registerCapability210Tools(tools.registry);
console.log("capability210: frisbee_calc registered");
/* loop211: curling_calc (241 -> 242 tools). */
registerCapability211Tools(tools.registry);
console.log("capability211: curling_calc registered");
/* loop212: judo_calc (242 -> 243 tools). */
registerCapability212Tools(tools.registry);
console.log("capability212: judo_calc registered");
/* loop213: karate_calc (243 -> 244 tools). */
registerCapability213Tools(tools.registry);
console.log("capability213: karate_calc registered");
/* loop214: taekwondo_calc (244 -> 245 tools). */
registerCapability214Tools(tools.registry);
console.log("capability214: taekwondo_calc registered");
/* loop215: aikido_calc (245 -> 246 tools). */
registerCapability215Tools(tools.registry);
console.log("capability215: aikido_calc registered");
/* loop216: kendo_calc (246 -> 247 tools). */
registerCapability216Tools(tools.registry);
console.log("capability216: kendo_calc registered");
/* loop217: wushu_calc (247 -> 248 tools). */
registerCapability217Tools(tools.registry);
console.log("capability217: wushu_calc registered");
/* loop218: capoeira_calc (248 -> 249 tools). */
registerCapability218Tools(tools.registry);
console.log("capability218: capoeira_calc registered");
/* loop219: sambo_calc (249 -> 250 tools). */
registerCapability219Tools(tools.registry);
console.log("capability219: sambo_calc registered");
/* loop220: kickboxing_calc (250 -> 251 tools). */
registerCapability220Tools(tools.registry);
console.log("capability220: kickboxing_calc registered");
/* loop221: muaythai_calc (251 -> 252 tools). */
registerCapability221Tools(tools.registry);
console.log("capability221: muaythai_calc registered");
/* loop222: mma_calc (252 -> 253 tools). */
registerCapability222Tools(tools.registry);
console.log("capability222: mma_calc registered");
/* loop223: wrestling_calc (253 -> 254 tools). */
registerCapability223Tools(tools.registry);
console.log("capability223: wrestling_calc registered");
/* loop224: sumo_calc (254 -> 255 tools). */
registerCapability224Tools(tools.registry);
console.log("capability224: sumo_calc registered");
/* loop225: sanda_calc (255 -> 256 tools). */
registerCapability225Tools(tools.registry);
console.log("capability225: sanda_calc registered");
/* loop226: wingchun_calc (256 -> 257 tools). */
registerCapability226Tools(tools.registry);
console.log("capability226: wingchun_calc registered");
/* loop227: taichi_calc (257 -> 258 tools). */
registerCapability227Tools(tools.registry);
console.log("capability227: taichi_calc registered");
/* loop228: qigong_calc (258 -> 259 tools). */
registerCapability228Tools(tools.registry);
console.log("capability228: qigong_calc registered");
/* loop229: meditation_calc (259 -> 260 tools). */
registerCapability229Tools(tools.registry);
console.log("capability229: meditation_calc registered");
/* loop230: pilates_calc (260 -> 261 tools). */
registerCapability230Tools(tools.registry);
console.log("capability230: pilates_calc registered");
/* loop231: stretching_calc (261 -> 262 tools). */
registerCapability231Tools(tools.registry);
console.log("capability231: stretching_calc registered");
/* loop232: calisthenics_calc (262 -> 263 tools). */
registerCapability232Tools(tools.registry);
console.log("capability232: calisthenics_calc registered");
/* loop233: parkour_calc (263 -> 264 tools). */
registerCapability233Tools(tools.registry);
console.log("capability233: parkour_calc registered");
/* loop234: ballet_calc (264 -> 265 tools). */
registerCapability234Tools(tools.registry);
console.log("capability234: ballet_calc registered");
/* loop235: flamenco_calc (265 -> 266 tools). */
registerCapability235Tools(tools.registry);
console.log("capability235: flamenco_calc registered");
/* loop236: tango_calc (266 -> 267 tools). */
registerCapability236Tools(tools.registry);
console.log("capability236: tango_calc registered");
/* loop237: salsa_calc (267 -> 268 tools). */
registerCapability237Tools(tools.registry);
console.log("capability237: salsa_calc registered");
/* loop238: rumba_calc (268 -> 269 tools). */
registerCapability238Tools(tools.registry);
console.log("capability238: rumba_calc registered");
/* loop239: foxtrot_calc (269 -> 270 tools). */
registerCapability239Tools(tools.registry);
console.log("capability239: foxtrot_calc registered");
/* loop240: waltz_calc (270 -> 271 tools). */
registerCapability240Tools(tools.registry);
console.log("capability240: waltz_calc registered");
/* loop241: samba_calc (271 -> 272 tools). */
registerCapability241Tools(tools.registry);
console.log("capability241: samba_calc registered");
/* loop242: bouldering_calc (272 -> 273 tools). */
registerCapability242Tools(tools.registry);
console.log("capability242: bouldering_calc registered");
/* loop243: snowboard_calc (273 -> 274 tools). */
registerCapability243Tools(tools.registry);
console.log("capability243: snowboard_calc registered");
/* loop244: pickleball_calc (274 -> 275 tools). */
registerCapability244Tools(tools.registry);
console.log("capability244: pickleball_calc registered");
/* loop245: padel_calc (275 -> 276 tools). */
registerCapability245Tools(tools.registry);
console.log("capability245: padel_calc registered");
/* loop246: floorball_calc (276 -> 277 tools). */
registerCapability246Tools(tools.registry);
console.log("capability246: floorball_calc registered");
/* loop247: dodgeball_calc (277 -> 278 tools). */
registerCapability247Tools(tools.registry);
console.log("capability247: dodgeball_calc registered");
/* loop248: korfball_calc (278 -> 279 tools). */
registerCapability248Tools(tools.registry);
console.log("capability248: korfball_calc registered");
/* loop249: netball_calc (279 -> 280 tools). */
registerCapability249Tools(tools.registry);
console.log("capability249: netball_calc registered");
/* loop250: tchoukball_calc (280 -> 281 tools). */
registerCapability250Tools(tools.registry);
console.log("capability250: tchoukball_calc registered");
/* loop251: sepaktakraw_calc (281 -> 282 tools). */
registerCapability251Tools(tools.registry);
console.log("capability251: sepaktakraw_calc registered");
/* loop252: fistball_calc (282 -> 283 tools). */
registerCapability252Tools(tools.registry);
console.log("capability252: fistball_calc registered");
/* loop253: faustball_calc (283 -> 284 tools). */
registerCapability253Tools(tools.registry);
console.log("capability253: faustball_calc registered");
/* loop254: teqball_calc (284 -> 285 tools). */
registerCapability254Tools(tools.registry);
console.log("capability254: teqball_calc registered");
/* loop255: footvolley_calc (285 -> 286 tools). */
registerCapability255Tools(tools.registry);
console.log("capability255: footvolley_calc registered");
/* loop256: kabaddi_calc (286 -> 287 tools). */
registerCapability256Tools(tools.registry);
console.log("capability256: kabaddi_calc registered");
/* loop257: spikeball_calc (287 -> 288 tools). */
registerCapability257Tools(tools.registry);
console.log("capability257: spikeball_calc registered");
/* loop258: footgolf_calc (288 -> 289 tools). */
registerCapability258Tools(tools.registry);
console.log("capability258: footgolf_calc registered");
/* loop259: discgolf_calc (289 -> 290 tools). */
registerCapability259Tools(tools.registry);
console.log("capability259: discgolf_calc registered");
/* loop260: croquet_calc (290 -> 291 tools). */
registerCapability260Tools(tools.registry);
console.log("capability260: croquet_calc registered");
/* loop261: bocce_calc (291 -> 292 tools). */
registerCapability261Tools(tools.registry);
console.log("capability261: bocce_calc registered");
/* loop262: petanque_calc (292 -> 293 tools). */
registerCapability262Tools(tools.registry);
console.log("capability262: petanque_calc registered");
/* loop263: cornhole_calc (293 -> 294 tools). */
registerCapability263Tools(tools.registry);
console.log("capability263: cornhole_calc registered");
/* loop264: shuffleboard_calc (294 -> 295 tools). */
registerCapability264Tools(tools.registry);
console.log("capability264: shuffleboard_calc registered");
/* loop265: kubb_calc (295 -> 296 tools). */
registerCapability265Tools(tools.registry);
console.log("capability265: kubb_calc registered");
/* loop266: kinball_calc (296 -> 297 tools). */
registerCapability266Tools(tools.registry);
console.log("capability266: kinball_calc registered");
/* loop267: molkky_calc (297 -> 298 tools). */
registerCapability267Tools(tools.registry);
console.log("capability267: molkky_calc registered");
/* loop268: bandy_calc (298 -> 299 tools). */
registerCapability268Tools(tools.registry);
console.log("capability268: bandy_calc registered");
/* loop269: kickball_calc (299 -> 300 tools). */
registerCapability269Tools(tools.registry);
console.log("capability269: kickball_calc registered");
/* loop270: wiffleball_calc (300 -> 301 tools). */
registerCapability270Tools(tools.registry);
console.log("capability270: wiffleball_calc registered");
/* loop271: goalball_calc (301 -> 302 tools). */
registerCapability271Tools(tools.registry);
console.log("capability271: goalball_calc registered");
/* loop272: boccia_calc (302 -> 303 tools). */
registerCapability272Tools(tools.registry);
console.log("capability272: boccia_calc registered");
/* loop273: bossaball_calc (303 -> 304 tools). */
registerCapability273Tools(tools.registry);
console.log("capability273: bossaball_calc registered");
/* loop274: futsal_calc (304 -> 305 tools). */
registerCapability274Tools(tools.registry);
console.log("capability274: futsal_calc registered");
/* loop275: slackline_calc (305 -> 306 tools). */
registerCapability275Tools(tools.registry);
console.log("capability275: slackline_calc registered");
/* loop276: luge_calc (306 -> 307 tools). */
registerCapability276Tools(tools.registry);
console.log("capability276: luge_calc registered");
/* loop277: bobsleigh_calc (307 -> 308 tools). */
registerCapability277Tools(tools.registry);
console.log("capability277: bobsleigh_calc registered");
/* loop278: biathlon_calc (308 -> 309 tools). */
registerCapability278Tools(tools.registry);
console.log("capability278: biathlon_calc registered");
/* loop279: nordic_combined_calc (309 -> 310 tools). */
registerCapability279Tools(tools.registry);
console.log("capability279: nordic_combined_calc registered");
/* loop280: ski_jumping_calc (310 -> 311 tools). */
registerCapability280Tools(tools.registry);
console.log("capability280: ski_jumping_calc registered");
/* loop281: short_track_calc (311 -> 312 tools). */
registerCapability281Tools(tools.registry);
console.log("capability281: short_track_calc registered");
/* loop282: speed_skating_calc (312 -> 313 tools). */
registerCapability282Tools(tools.registry);
console.log("capability282: speed_skating_calc registered");
/* loop283: figure_skating_calc (313 -> 314 tools). */
registerCapability283Tools(tools.registry);
console.log("capability283: figure_skating_calc registered");
/* loop284: skeleton_calc (314 -> 315 tools). */
registerCapability284Tools(tools.registry);
console.log("capability284: skeleton_calc registered");
/* loop285: snowshoeing_calc (315 -> 316 tools). */
registerCapability285Tools(tools.registry);
console.log("capability285: snowshoeing_calc registered");
/* loop286: cross_country_skiing_calc (316 -> 317 tools). */
registerCapability286Tools(tools.registry);
console.log("capability286: cross_country_skiing_calc registered");
/* loop287: freestyle_skiing_calc (317 -> 318 tools). */
registerCapability287Tools(tools.registry);
console.log("capability287: freestyle_skiing_calc registered");
/* loop288: alpine_skiing_calc (318 -> 319 tools). */
registerCapability288Tools(tools.registry);
console.log("capability288: alpine_skiing_calc registered");
/* loop289: ice_climbing_calc (319 -> 320 tools). */
registerCapability289Tools(tools.registry);
console.log("capability289: ice_climbing_calc registered");
/* loop290: paragliding_calc (320 -> 321 tools). */
registerCapability290Tools(tools.registry);
console.log("capability290: paragliding_calc registered");
/* loop291: hang_gliding_calc (321 -> 322 tools). */
registerCapability291Tools(tools.registry);
console.log("capability291: hang_gliding_calc registered");
/* loop292: kitesurfing_calc (322 -> 323 tools). */
registerCapability292Tools(tools.registry);
console.log("capability292: kitesurfing_calc registered");
/* loop293: windsurfing_calc (323 -> 324 tools). */
registerCapability293Tools(tools.registry);
console.log("capability293: windsurfing_calc registered");
/* loop294: wakeboarding_calc (324 -> 325 tools). */
registerCapability294Tools(tools.registry);
console.log("capability294: wakeboarding_calc registered");
/* loop295: rafting_calc (325 -> 326 tools). */
registerCapability295Tools(tools.registry);
console.log("capability295: rafting_calc registered");
/* loop296: canyoning_calc (326 -> 327 tools). */
registerCapability296Tools(tools.registry);
console.log("capability296: canyoning_calc registered");
/* loop297: via_ferrata_calc (327 -> 328 tools). */
registerCapability297Tools(tools.registry);
console.log("capability297: via_ferrata_calc registered");
/* loopcont38: hook rules feed the tool pipeline (deny/ask/allow). */
setHookRuleProvider((actor) => personalStore37.listHooks(personalUserKey(actor)));
const personalTimer37 = setInterval(() => {
  try { personalStore37.scanDue(); } catch { /* next tick retries */ }
}, 30_000);
personalTimer37.unref?.();
console.log("personal37: reminder/note/todo/kb/device_intent tools registered");

// 富卡片工具 present_card（T-139 第一批，2026-11-24）：无外部配置、
// 无条件注册——模型经它把受控块 schema 的卡片（clientDetails=
// {v:1,kind:'rich-card',blocks}）沿既有 details 通道下发各面渲染；
// 校验/封顶/呈现指令双生全在工具与校验器内（tools/present-card.ts、
// tools/rich-card.ts），装配层只注册。
registerPresentCardTool(tools.registry);

// 商店目录工具 shop_products（B1 商品组件卡，2026-11-20）：只在配了
// 商店内部面密钥时注册——托管部署把站点商店内部面的同一密钥注入
// 本进程（AF_SHOP_INTERNAL_SECRET，与站点 BOTSWORK_SHOP_INTERNAL_
// SECRET 同值；BW_SHOP_INTERNAL_SECRET 为网关侧同名兜底），模型才
// 有查真实目录的通道，TG 网关再从事件流把命中商品渲成组件卡。
// 自托管/BYOK 部署没有平台目录面：密钥缺省即不注册，工具干净
// 缺席（模型看不见、不会调用、不报错给用户），行为与未接线时
// 逐字一致。目录面基址 AF_SHOP_CATALOG_URL（缺省同网关
// BW_SITES_URL 缺省值 127.0.0.1:8899）。
const shopCatalogSecret = env.AF_SHOP_INTERNAL_SECRET || env.BW_SHOP_INTERNAL_SECRET || "";
if (shopCatalogSecret) {
  registerShopProductsTool(tools.registry, {
    baseUrl: resolveSitesBaseUrl(env),
    secret: shopCatalogSecret,
  });
  console.log("shop: shop_products catalog tool registered (store catalog bridge configured)");
  // 文件直链工具 file_download_link（2026-12-13）：与商店目录同一
  // 内部面通道（同一密钥、同一基址）——用户说 App 内下载失败、要
  // 下载链接时，模型经它为本 bot 工作区文件申请 72h 可撤销直链。
  // 密钥缺省时与 shop_products 一起干净缺席。
  registerDownloadLinkTool(tools.registry, {
    baseUrl: resolveSitesBaseUrl(env),
    secret: shopCatalogSecret,
  });
  console.log("download-link: file_download_link tool registered (sites internal bridge configured)");
  // External apps catalog (2026-12-13): ext_app_catalog / ext_app_action
  // over the same sites internal bridge; tiered approval enforced sites-side.
  registerExtAppsTools(tools.registry, {
    baseUrl: resolveSitesBaseUrl(env),
    secret: shopCatalogSecret,
  });
  console.log("ext-apps: ext_app_catalog/ext_app_action tools registered (sites internal bridge configured)");
  // 热搜工具 trend_hot（2026-12-19）：与 shop_products 同一内部面
  // 通道（同一密钥、同一基址）读站点 动态热搜管线；密钥缺省时
  // 一起干净缺席。uid 只取 actor 托管身份（工具内纪律）。
  registerTrendHotTool(tools.registry, {
    baseUrl: resolveSitesBaseUrl(env),
    secret: shopCatalogSecret,
  });
  console.log("trend: trend_hot tool registered (sites internal bridge configured)");
}

// —— 常驻 Router 装配（T-84 批十三，收批七 §5.2／批九 §5.3／批十二
// 三度记账）：Router 此前只有 kernel 层实现＋测试，产品装配零宿主，
// U-6a 预运行审批生命周期与 G-60 监视轮询在生产面无处运行。本装配
// 把它接进产品：名册与监视快照经各自 serialize/restore 桥落盘到
// 数据目录（坏文件响亮报错＋空表起，不静默吞）；执行口与团队委派
// 同一 buildLoop 构造（origin=automation，mode 走 U-1 的 origin 映
// 射进无人值守装配链）；常驻 tick 经一只 Scheduler 定频驱动。
// 预运行审批 TTL（U-6a）从守卫实例读生效值注入
// （approvalGuard.effectivePendingTtlMs）——与守卫第一只钟真同钟，
// 不在此另写字面量。判定面（Router 生命周期语义/装配改写/信任
// 档位）本批零改动，只接线。
// 停托管批：自动化自有凭据进程内登记表（automationId → 账号
// 钥）。发送方经 faces 创建/更新时注入，永不落盘（automations
// .json 无凭据）、永不回显；重启后清空，托管自动化触发时
// fail-closed 直至重新注入。本地自动化可同样登记、用自有钥跑。
const automationCreds = new Map<string, RunModelCred>();
const automationsFile = join(dataDir, "automations.json");
const watchSnapshotsFile = join(dataDir, "watch-snapshots.json");
let automationStore: AutomationStore;
const persistAutomations = (): void =>
  guardPersist("automations registry", () =>
    writeFileSync(automationsFile, automationStore.serialize(), "utf8"));
{
  // 名册恢复：restore 对 watch 型重钉 requiresApproval（批九钉死
  // 不绕持久化）；恢复条数打到启动日志，名册是审计面不许静默。
  let restored: AutomationStore | undefined;
  if (existsSync(automationsFile)) {
    try {
      restored = AutomationStore.restore(readFileSync(automationsFile, "utf8"), {
        hooks: { onChange: () => persistAutomations() },
      });
    } catch (error) {
      console.error(
        `automations.json is not usable (${errorMessage(error) /* D188 */}); automation registry starts empty`,
      );
    }
  }
  automationStore =
    restored ?? new AutomationStore({ hooks: { onChange: () => persistAutomations() } });
  const restoredCount = automationStore.list().length;
  if (restoredCount > 0) {
    console.error(`automation registry: ${restoredCount} automation(s) restored from disk`);
  }
}
const watchSnapshotStore = ((): WatchSnapshotStore => {
  if (existsSync(watchSnapshotsFile)) {
    try {
      return WatchSnapshotStore.restore(readFileSync(watchSnapshotsFile, "utf8"));
    } catch (error) {
      console.error(
        `watch-snapshots.json is not usable (${errorMessage(error) /* D188 */}); watch snapshots start empty (baselines will be re-established)`,
      );
    }
  }
  return new WatchSnapshotStore();
})();
let lastWatchSnapshotJson = watchSnapshotStore.serialize();
const flushWatchSnapshots = (): void => {
  const json = watchSnapshotStore.serialize();
  if (json === lastWatchSnapshotJson) return;
  lastWatchSnapshotJson = json;
  guardPersist("watch snapshots", () => writeFileSync(watchSnapshotsFile, json, "utf8"));
};
// —— R-5 收件源与预过滤接线（T-84 批二十四，收批十三 R-5）——
// mailSource：BotMailStore 此前在生产装配里没有实例（只有单测
// 构造），Router 的 pullMail 恒 no-op。本装配建产品实例并为名
// 册内每个 active bot 申领邮箱（地址构成见 eco.ts；未配邮件域
// 时落 bots.local 占位并在日志明示——占位域收不到公网邮件，
// 但本地/内网投递面 receiveInbound 照常工作）。申领只在启动时
// 对既有 bot 做；运行期新建 bot 的邮箱申领归呈现面后续批。
// 邮箱表持久化（T-84 批三十六，批三十五 §五登记的同型未接
// 线）：表落盘于 data/botmail.json——启动时载入并全量校验
// （tokenHash 只许哈希形状、邮件引用与 seq 一致性，篡改/损坏
// 响亮抛错、拒绝带病启动，与技能/包名册同纪律，此处刻意不
// catch）；运行期每次变更（申领新建/token 轮换/入站落箱）后
// 整表原子落盘（写失败响亮记录、内存表不回滚，下一次变更整
// 表重写自愈）；优雅关停时再存一次（见文件末信号处理）。恢
// 复序：邮箱表只按 botId 键、不引用技能/包名册，与两面无先
// 后依赖；唯一序约束是载入先于下方启动申领循环（申领会往表
// 里写、restoreFrom 要求空表），原地装配即满足。空盘首启＝
// 空表，与未接线前行为一致。落盘只存 token 哈希——明文只在
// 申领/轮换返回值里活一次，重启后凭哈希继续验。
const botMailFile = join(dataDir, "botmail.json");
const flushBotMailStore = registryFlush("bot mail registry", botMailFile, persistBotMailStore);
const botMailStore = loadBotMailStore(botMailFile, { onPersist: flushBotMailStore });
const restoredMailboxCount = botMailStore.snapshot().mailboxes.length;
if (restoredMailboxCount > 0) {
  console.log(`bot mail: ${restoredMailboxCount} mailbox(es) restored from disk registry`);
}
{
  const domain = mailDomain({
    ...(env.AF_BOT_MAIL_DOMAIN ? { botMailDomain: env.AF_BOT_MAIL_DOMAIN } : {}),
  });
  for (const bot of botRegistry.list()) {
    const { mailbox } = botMailStore.claimMailbox({
      userId: "web",
      botId: bot.botId,
      botName: bot.name,
      domain: domain.domain,
    });
    console.log(
      `router mail: mailbox for bot "${bot.botId}" at ${mailbox.address}` +
        (domain.configured ? "" : " (domain not configured: bots.local placeholder, public inbound unavailable)"),
    );
  }
}
// prefilter：运营规则经 env AF_ROUTER_PREFILTER_RULES 注入
// （JSON 对象，形状即 PrefilterRules）——与分级声明表同一录入
// 纪律：坏 JSON 整表作废＋响亮报错（回落无规则，方向是规则层
// 全放行但判定层仍在，不假装配了规则）；单字段形状不合只丢该
// 字段并逐个响亮报错。轻量判定在网关可用时以小模型实现（判定
// 模型 AF_ROUTER_JUDGE_MODEL，缺省同 AF_MEMORY_MODEL 再缺省同
// 主模型）；网关未配时只有规则层，裁决理由会逐条明示无判定层
// （降级可见，不静默）。
function loadRouterPrefilterRules(): PrefilterRules {
  const raw = env.AF_ROUTER_PREFILTER_RULES;
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.error(
      "AF_ROUTER_PREFILTER_RULES is not valid JSON; router prefilter starts with NO rules (rule layer passes all; judge layer unchanged)",
    );
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    console.error(
      "AF_ROUTER_PREFILTER_RULES is not a JSON object; router prefilter starts with NO rules",
    );
    return {};
  }
  const rec = parsed as Record<string, unknown>;
  const stringList = (field: string): string[] | undefined => {
    const value = rec[field];
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      console.error(
        `AF_ROUTER_PREFILTER_RULES field "${field}" rejected (must be an array of strings); the field is dropped`,
      );
      return undefined;
    }
    return value as string[];
  };
  const rules: PrefilterRules = {};
  const allowedSources = stringList("allowedSources");
  if (allowedSources) rules.allowedSources = allowedSources;
  const blockedSources = stringList("blockedSources");
  if (blockedSources) rules.blockedSources = blockedSources;
  const denyKeywords = stringList("denyKeywords");
  if (denyKeywords) rules.denyKeywords = denyKeywords;
  if (rec.rateLimit !== undefined) {
    const limit = rec.rateLimit as { count?: unknown; windowMs?: unknown } | null;
    if (
      limit &&
      typeof limit === "object" &&
      typeof limit.count === "number" &&
      limit.count > 0 &&
      typeof limit.windowMs === "number" &&
      limit.windowMs > 0
    ) {
      rules.rateLimit = { count: limit.count, windowMs: limit.windowMs };
    } else {
      console.error(
        "AF_ROUTER_PREFILTER_RULES field \"rateLimit\" rejected (must be {count>0, windowMs>0}); the field is dropped",
      );
    }
  }
  return rules;
}
const routerPrefilterRules = loadRouterPrefilterRules();
const routerJudgeModel =
  env.AF_ROUTER_JUDGE_MODEL ?? env.AF_MEMORY_MODEL ?? effModel;
// 默认实例钉链在场时判官同走默认实例（方案 B 联动面，与 run
// 同口径）：判官链＝钉链条目，模型取 env 指定（AF_ROUTER_
// JUDGE_MODEL/AF_MEMORY_MODEL）且在实例模型清单内者，否则实例
// 首位模型——不把实例端点不供的模型名发出去。无钉链时链与守
// 卫与此前逐字一致（eff 三元组、模型缺位即不装）。
const routerJudgeModelOverride = env.AF_ROUTER_JUDGE_MODEL ?? env.AF_MEMORY_MODEL;
const routerJudgeChain: ChainEntry[] | undefined = defaultPin
  ? [
      {
        ...defaultPin.entry,
        model:
          routerJudgeModelOverride && defaultPin.models.includes(routerJudgeModelOverride)
            ? routerJudgeModelOverride
            : defaultPin.entry.model,
      },
    ]
  : effVendor && effModel && routerJudgeModel
    ? [{ vendor: effVendor, track: effTrack, model: routerJudgeModel }]
    : undefined;
const routerJudgeModelKey = routerJudgeChain
  ? `${routerJudgeChain[0]!.vendor}/${routerJudgeChain[0]!.track}/${routerJudgeChain[0]!.model}`
  : undefined;
const routerPrefilterJudge = routerJudgeChain
  ? createModelPrefilterJudge({
      model: createEngineIntentModel(
        new GatewayModelEngine({
          gateway: gateway(),
          attribution: { userId: "web", botId: "web", runId: "slot:judge:router-prefilter" },
          chain: routerJudgeChain,
        }),
        "router-prefilter",
      ),
    })
  : undefined;
// 目标判官（W2-29）：与预过滤判官同链同模型（同一轻量判定模
// 型口径），attribution 独立 runId 分账——判噪是副调用、不进
// 任何 loop 的成本账。未配网关时缺省不注入：Router 判噪层整
// 段不存在（与未接线逐字一致），启动日志明示。
const routerGoalJudge = routerJudgeChain
  ? createModelGoalJudge({
      model: createEngineIntentModel(
        new GatewayModelEngine({
          gateway: gateway(),
          attribution: { userId: "web", botId: "web", runId: "slot:judge:router-goal" },
          chain: routerJudgeChain,
        }),
        "router-goal-judge",
      ),
    })
  : undefined;
const routerPrefilter = new Prefilter({
  rules: routerPrefilterRules,
  ...(routerPrefilterJudge ? { judge: routerPrefilterJudge } : {}),
});
console.log(
  `router prefilter: rules {allowed:${routerPrefilterRules.allowedSources?.length ?? 0}, blocked:${routerPrefilterRules.blockedSources?.length ?? 0}, denyKeywords:${routerPrefilterRules.denyKeywords?.length ?? 0}, rateLimit:${routerPrefilterRules.rateLimit ? "on" : "off"}} judge ${routerPrefilterJudge ? `on (${routerJudgeModelKey})` : "off (rules only)"}; goal judge ${routerGoalJudge ? `on (${routerJudgeModelKey})` : "off"}; mail source wired (${botMailStore.botIds().length} mailbox(es))`,
);
const routerJobs = new JobRegistry();
// 调度触发聚合留痕（T-198）：fired 不再逐条落 router.jsonl（生产
// 实测约 +5,000 条/天无界增长），改按 id 聚合计数＋最近触发时刻，
// 节流落 data/schedule-fires-router.json；registered/cancelled 与
// schedule/error 仍照旧落事件日志。
const routerFireStats = new ScheduleFireStats({
  filePath: join(dataDir, "schedule-fires-router.json"),
});
const routerScheduler = new Scheduler({
  record: scheduleLogRecorder({ log, sessionId: "router", stats: routerFireStats }),
  onError: (error, id) => {
    log.append("router", "schedule/error", {
      id,
      error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
    });
  },
});
// 主动消息通道（T-84 第二波批十八，W2-18）：outbox 落盘队列＋渠道
// 绑定＋inbox 入站原语。渠道适配器本批不注册任何真实实现（休眠）
// ——无绑定/无适配器时入队结构化拒绝，不静默积压；事件落 "outbox"
// 伪会话账（与 router 同例）。启动序钉死：店载入（构造）→ 回收
// sending 孤儿 → 武装泵（start 内）。
const outboxStore = new OutboxStore(join(dataDir, "outbox.json"));
const channelBindingStore = new ChannelBindingStore(join(dataDir, "channel-bindings.json"));
const outboxFireStats = new ScheduleFireStats({
  filePath: join(dataDir, "schedule-fires-outbox.json"),
});
const outboxScheduler = new Scheduler({
  record: scheduleLogRecorder({ log, sessionId: "outbox", stats: outboxFireStats }),
  onError: (error, id) => {
    log.append("outbox", "schedule/error", {
      id,
      error: (error instanceof Error ? error.message : String(error)).slice(0, 200),
    });
  },
});
const outboxService = new OutboxService({
  store: outboxStore,
  bindings: channelBindingStore,
  events: log,
  scheduler: outboxScheduler,
  // M-05（2026-11-21）：telegram 渠道由站点网关进程经 faces 拉取/
  // 回执面投递——进程内无适配器属预期，渠道可用性认外部名单。
  externalChannels: ["telegram"],
  profileOf: (botId) =>
    botRegistry.get(botId)
      ? resolveBotProfileWithPackageDefaults(packageStore, botProfiles, botId).profile
      : undefined,
  onError: (error) => {
    console.error(`outbox pump error: ${errorMessage(error) /* D188 */}`);
  },
});
const inboxStore = new InboxStore(join(dataDir, "inbox.json"), { events: log });
outboxService.start();
console.log(
  `outbox: ${channelBindingStore.size} channel binding(s), ${outboxStore.all().filter((r) => r.status === "queued" || r.status === "deferred" || r.status === "sending").length} pending message(s); inbox: ${inboxStore.size} stored record(s); channel adapters dormant (none registered)`,
);
console.log(
  `schedule fires: aggregated out of the event log (T-198) — router ${routerFireStats.total} fire(s) across ${routerFireStats.size} id(s), outbox ${outboxFireStats.total} fire(s) across ${outboxFireStats.size} id(s); live counts in schedule-fires-router.json / schedule-fires-outbox.json under the data dir`,
);
// 异构复核注记面（T-84 第二波批十七，W2-17）：审查员模型由
// AF_REVIEWER_MODEL 指定（与 AF_ROUTER_JUDGE_MODEL 同族纪律），
// 链与主装配同 vendor/track——异构性由端点拿审查员键与 run 的
// 账面 modelKey 比较判定，同键在端点响亮 409。未设 env 或无平
// 台引擎时整面不装（端点 404，不假装）。注记店落 data/run-
// reviews.json（坏表构造即抛错，不带病运行）。
const reviewerModelName = env.AF_REVIEWER_MODEL;
// 默认实例钉链在场时审查员同走默认实例（方案 B 联动面）：审查
// 员模型必须在实例模型清单内（异构性仍由端点按账面 modelKey
// 比较判定），不在清单即整面不装——不把实例端点不供的模型名
// 发出去。无钉链时与此前逐字一致。
const runReviewFace =
  defaultPin && reviewerModelName && defaultPin.models.includes(reviewerModelName)
    ? {
        store: new ReviewNoteStore(join(dataDir, "run-reviews.json")),
        reviewerModel: `${defaultPin.entry.vendor}/${defaultPin.entry.track}/${reviewerModelName}`,
        review: createEngineIntentModel(
          new GatewayModelEngine({
            gateway: gateway(),
            attribution: { userId: "web", botId: "web", runId: "run-review" },
            chain: [{ ...defaultPin.entry, model: reviewerModelName }],
          }),
          "run-review",
        ),
      }
    : effVendor && effModel && reviewerModelName
      ? {
          store: new ReviewNoteStore(join(dataDir, "run-reviews.json")),
          reviewerModel: `${effVendor}/${effTrack}/${reviewerModelName}`,
          review: createEngineIntentModel(
            new GatewayModelEngine({
              gateway: gateway(),
              attribution: { userId: "web", botId: "web", runId: "run-review" },
              chain: [{ vendor: effVendor, track: effTrack, model: reviewerModelName }],
            }),
            "run-review",
          ),
        }
      : undefined;
if (reviewerModelName) {
  console.log(
    runReviewFace
      ? `run review: heterogeneous reviewer on (${runReviewFace.reviewerModel})`
      : "run review: AF_REVIEWER_MODEL set but no platform engine configured; review face off",
  );
}
const routerDispatch: RouterDispatchFn = async (order, { signal, ownerUserId, automationId }) => {
  try {
    // 停托管：自动化运行用登记的自有凭据；托管租户无登记凭据
    // 直接失败收口（byok-required 留痕），不建 loop、不烧平台
    // 钥、不补跑。本地自动化无登记凭据维持运营者引擎口径。
    const automationCred = automationCreds.get(automationId);
    if (isHostedUserId(ownerUserId) && !automationCred) {
      return {
        orderId: order.id,
        status: "failed" as const,
        outputRefs: [],
        error:
          "byok-required: automation has no registered own-API credential; save an account API key and re-inject it via automation update",
      };
    }
    const automationActor: ActorRef = { userId: ownerUserId, botId: order.targetBotId };
    const loop = automationCred
      ? await buildLoop(order.id, automationActor, automationCred)
      : await buildLoop(order.id, automationActor);
    const result = await loop.run({
      sessionId: order.id,
      actor: automationActor,
      task: order.task,
      origin: "automation",
      // automations 预算（T-234 D5）：记录上随单带来的主体档位
      // 参数；无记录预算走自托管 Pro 缺省。
      ...(order.deductionBudget ? { deductionBudget: order.deductionBudget } : {}),
      signal,
    });
    if (result.status === "completed") {
      return {
        orderId: order.id,
        status: "completed" as const,
        outputRefs: result.checkpointIds,
        usage: {
          costUsd: result.usage.costUsd,
          tokens: result.usage.inputTokens + result.usage.outputTokens,
        },
        // 回报正文＝模型收尾文本：NO_REPLY 判定与「只报喜」上呈
        // 都以它为准（summary 是终局说明，不冒充回报）。
        text: result.finalText ?? "",
      };
    }
    return {
      orderId: order.id,
      status: result.status === "cancelled" ? ("canceled" as const) : ("failed" as const),
      outputRefs: [],
      error: result.summary,
      // 原因码补传（T-84 第二波批九，W2-09）：§15 冻结码原样
      // 透传给 Router——失败自诊断的定案证据通道，此前在此被
      // summary 文本吞掉。completed 分支不带（诊断只消费失败）。
      ...(result.reasonCode ? { reasonCode: result.reasonCode } : {}),
    };
  } catch (error) {
    return {
      orderId: order.id,
      status: "failed" as const,
      outputRefs: [],
      error: errorMessage(error) /* D188 */,
    };
  }
};
const routerTickMs = Number(env.AF_ROUTER_TICK_MS ?? 30_000);
const router = new Router({
  store: automationStore,
  jobs: routerJobs,
  dispatch: routerDispatch,
  // R-5 接线（批二十四）：收件源与预过滤真注入——此前两槽恒缺
  // 省（pullMail no-op、预过滤缺省全放行），见上方装配段。
  prefilter: routerPrefilter,
  // W2-29 目标判官真注入（同链轻量判定模型；未配网关时缺省，
  // Router 判噪层整段不存在，见上方装配段）。
  ...(routerGoalJudge ? { goalJudge: routerGoalJudge } : {}),
  mailSource: botMailStore,
  scheduler: routerScheduler,
  ...(Number.isFinite(routerTickMs) && routerTickMs > 0 ? { tickIntervalMs: routerTickMs } : {}),
  // U-6a 真同钟：TTL 取守卫实例的生效值（守卫与 hub 已在装配前段
  // 并轨到 AF_APPROVAL_TIMEOUT_MS／同缺省），此处不再出现字面量。
  preapprovalTtlMs: approvalGuard.effectivePendingTtlMs,
  // G-60 监视探针（R-4 生产装配，T-84 批二十一）：文件／网址目标走
  // 缺省本地探针；命令型目标走沙箱探针——自家 ProcessBackend 以
  // argv 直执、cwd 收口到工作区、网络 off、宿主 env 不继承（只留
  // PATH／LANG／HOME 合成集），探针配置无效（工作区不存在等）在
  // 构造期抛错拒启动（fail-closed，不回落无命令探针）。每次沙箱
  // 运行的形态元数据按既有 sandbox/run 口径落事件日志（只记目标
  // 指纹，不记输出内容与命令原文）。
  watchProbe: createSandboxWatchProbe({
    cwd: workspace,
    fallback: createLocalWatchProbe(),
    onRunSettled: (info) => {
      log.append("sandbox-runs", EventTypes.SandboxRun, {
        surface: "watch-probe",
        ...info,
      });
    },
  }),
  watchSnapshots: watchSnapshotStore,
  hooks: {
    // 全部裁决落事件日志（会话分片 "router"）：「为什么没动静」
    // 在审计面永远可查；监视聚合计数另经 faces 呈现面读取。
    onRecord: (record) => {
      log.append("router", "router/record", { ...record });
    },
    onReport: (report) => {
      log.append("router", "router/report", {
        recordId: report.record.id,
        automationId: report.automationId,
        orderId: report.orderId,
        text: report.text.slice(0, 2000),
      });
    },
  },
});
router.start();
// 五官二期：看护订阅清道（到期解绑＋采样续租）——服务内
// unref 定时器，进程退出不被它拖住。
eyeWatchService.start();
// 监视快照低频落盘（内容变了才写）：与 tick 同一只 Scheduler，
// 60 秒对账一次——基线与聚合计数跨重启连续（不重报已报变化）。
routerScheduler.every("router/watch-snapshot-flush", 60_000, flushWatchSnapshots);

// —— 周期杂务调度（T-84 批二十四）：钉源复核（R-3）与 OpenRouter
// 对账（装配普查补接）共用「间隔 env＋0＝关＋启动先跑一轮」的
// 装配形态，与 Router 同一只 Scheduler 驱动。两者的发现都落
// 事件日志（system 会话），changed/漂移另打 stderr 响亮行。
function housekeepingIntervalMs(
  raw: string | undefined,
  envName: string,
): number {
  if (raw === undefined) return 21_600_000; // 缺省 6 小时
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    console.error(
      `${envName} is not a non-negative number (${raw}); falling back to the 6h default`,
    );
    return 21_600_000;
  }
  return value;
}
// R-3 钉源周期复核：目标每轮现读技能/插件/包三册的带钉记录，比对
// 走各记录自家只读面（store.checkSourcePin／host.verifySourcePin），
// 复核永不移动钉；发现落 source-pin/recheck-finding 事件。
const sourcePinRechecker = new SourcePinRechecker({
  targets: () => {
    const targets: SourcePinRecheckTarget[] = [];
    for (const record of skillStore.list()) {
      if (record.sourcePin) {
        targets.push({
          kind: "skill",
          id: record.id,
          pin: record.sourcePin,
          check: (seen) => skillStore.checkSourcePin(record.id, seen),
        });
      }
    }
    for (const record of pluginsService.host.list()) {
      if (record.sourcePin) {
        targets.push({
          kind: "plugin",
          id: record.id,
          pin: record.sourcePin,
          check: (seen) => pluginsService.host.verifySourcePin(record.id, seen),
        });
      }
    }
    // 批二十七接入：包名册的带钉记录同入周期复核（kind="package"）。
    targets.push(...packageStore.recheckTargets());
    return targets;
  },
  fetch: createGithubHeadFetcher({
    ...(env.AF_SOURCE_PIN_GITHUB_API ? { apiBase: env.AF_SOURCE_PIN_GITHUB_API } : {}),
  }),
  onFinding: (finding) => {
    log.append(
      "system",
      EventTypes.SourcePinRecheckFinding,
      { ...finding },
      { userId: "web", botId: "web" },
    );
    if (finding.status === "changed") {
      console.error(
        `source pin recheck: ${finding.kind} "${finding.id}" source moved ${finding.pinnedCommit} -> ${finding.seenCommit ?? "?"}; pin NOT moved (explicit re-import/update required)`,
      );
    }
  },
});
const sourcePinRecheckMs = housekeepingIntervalMs(
  env.AF_SOURCE_PIN_RECHECK_MS,
  "AF_SOURCE_PIN_RECHECK_MS",
);
if (sourcePinRecheckMs > 0) {
  const runRecheck = (): void => {
    void sourcePinRechecker.runOnce().catch((error: unknown) => {
      console.error(
        `source pin recheck round failed (${errorMessage(error) /* D188 */})`,
      );
    });
  };
  routerScheduler.every("housekeeping/source-pin-recheck", sourcePinRecheckMs, runRecheck);
  runRecheck();
  console.log(
    `source pin recheck: scheduled every ${sourcePinRecheckMs}ms (initial round running; targets read live from skill/plugin/package registries)`,
  );
} else {
  console.log("source pin recheck: disabled (AF_SOURCE_PIN_RECHECK_MS=0)");
}
// OpenRouter 对账（批二十 MF-13/RA-03 的装配补接）：对账器此前
// 无生产调用点。本装配在网关已配且 env 里有 OpenRouter key 时
// 周期对账：漂移逐条落 access/openrouter-drift 事件＋stderr；
// key 只经 resolveApiKey 现读现用、只进鉴权头，不落存储（账本
// 只见指纹，与批二十口径一致）。无 key 时整段不装配、不假装在
// 对账。
const openRouterKeyCount = countApiKeys("openrouter", env);
const openRouterReconcileMs = housekeepingIntervalMs(
  env.AF_OPENROUTER_RECONCILE_MS,
  "AF_OPENROUTER_RECONCILE_MS",
);
// 注：触发守卫此前写作 `gateway && …`——网关恒装配（托管结合批）
// 后 gateway 恒有值，守卫改回其原语义等价式 effVendor&&effModel，
// 触发面逐字不变（无平台路由时不对账，不新增出网轮询）。
// 形态门（T-198，2026-12-03）：env 槽里坐着非 OpenRouter 形态的
// 串（占位/误填）时，countApiKeys 照样计数、旧装配照样每周期外呼
// 并稳定吃 401 "Missing Authentication header"（生产自 2026-11-19
// 起每 6 小时一条、从未成功对账）。故调度面只认形态 plausible 的
// key；一把都没有时不装配、只在启动日志提示一次。
const openRouterPlausibleKeyIndexes: number[] = [];
for (let index = 0; index < openRouterKeyCount; index += 1) {
  const candidate = resolveApiKey("openrouter", index, env);
  if (candidate && isPlausibleOpenRouterKey(candidate)) {
    openRouterPlausibleKeyIndexes.push(index);
  }
}
if (
  effVendor &&
  effModel &&
  openRouterKeyCount > 0 &&
  openRouterReconcileMs > 0 &&
  openRouterPlausibleKeyIndexes.length === 0
) {
  console.log(
    `openrouter reconcile: ${openRouterKeyCount} configured key(s) do not look like OpenRouter keys (missing "sk-or-" prefix) — reconcile NOT scheduled; set a real OPENROUTER_API_KEY to enable`,
  );
}
if (effVendor && effModel && openRouterPlausibleKeyIndexes.length > 0 && openRouterReconcileMs > 0) {
  const reconciler = new OpenRouterKeyReconciler({
    ledger: keyQuotaLedger,
    fetchKeyInfo: createOpenRouterKeyInfoFetcher({
      ...(env.AF_OPENROUTER_KEY_URL ? { url: env.AF_OPENROUTER_KEY_URL } : {}),
    }),
    onDrift: (finding, result) => {
      log.append(
        "system",
        EventTypes.OpenRouterDrift,
        {
          keyId: result.keyId,
          kind: finding.kind,
          detail: finding.detail,
          upstream: finding.upstream,
          ...(finding.local !== undefined ? { local: finding.local } : {}),
        },
        { userId: "web", botId: "web" },
      );
      console.error(
        `openrouter reconcile: drift on key ${result.keyId}: ${finding.kind} — ${finding.detail}`,
      );
    },
  });
  // 鉴权闩锁（T-198）：形态对但已被上游 401 拒绝的 key 同样不会
  // 自愈——首个 401 取消调度并告警一次，之后静默到重启（凭据在
  // env 里、变更必然伴随重启，重启后重新装配判定）。
  const authLatch = new OpenRouterReconcileAuthLatch();
  let cancelReconcile: (() => boolean) | undefined;
  const runReconcile = (): void => {
    const plausibleKeyIds: string[] = [];
    for (const index of openRouterPlausibleKeyIndexes) {
      const apiKey = resolveApiKey("openrouter", index, env);
      if (!apiKey) continue;
      const keyId = keyFingerprint(apiKey);
      plausibleKeyIds.push(keyId);
      if (authLatch.isTripped(keyId)) continue;
      void reconciler.reconcile(apiKey).catch((error: unknown) => {
        if (authLatch.observe(keyId, error)) {
          console.error(
            `openrouter reconcile: key ${keyId} rejected by upstream (401) — this key will not be reconciled again until restart; check OPENROUTER_API_KEY`,
          );
          if (authLatch.allTripped(plausibleKeyIds)) cancelReconcile?.();
          return;
        }
        console.error(
          `openrouter reconcile round failed (${errorMessage(error) /* D188 */})`,
        );
      });
    }
  };
  cancelReconcile = routerScheduler.every("housekeeping/openrouter-reconcile", openRouterReconcileMs, runReconcile);
  runReconcile();
  const skippedCount = openRouterKeyCount - openRouterPlausibleKeyIndexes.length;
  console.log(
    `openrouter reconcile: scheduled every ${openRouterReconcileMs}ms for ${openRouterPlausibleKeyIndexes.length} key(s)${skippedCount > 0 ? ` (${skippedCount} skipped: not OpenRouter-shaped)` : ""} (initial round running)`,
  );
}
// event 型自动化的事件面翻译（Router.notifyEvent 的装配落点）：
// 循环终局→task_completed、审批落定→approval_resolved。两路都经
// Router 内的合并窗口＋预过滤＋日限额，事件洪流不直达唤醒；
// Router 自家分派的运行终局同样是 task_completed 的事实来源
// （是否据此再触发由自动化配置与限额决定，本翻译层不另设过滤）。
log.subscribe((event) => {
  // 托管来源门（T-108 批三十，设计 §五.4 钉「默认不外溢」）：托管
  // 会话（actor＝bw:<uid>）的终局与审批落定不翻译进 Router 事件
  // 面——网站用户的 run 不许触发站长配置的 event 型自动化。
  if (isHostedUserId(event.actor?.userId)) return;
  const data = (event.data ?? {}) as { status?: unknown; decision?: unknown };
  if (event.type === EventTypes.LoopFinished) {
    router.notifyEvent("task_completed", {
      ...(event.actor?.botId ? { botId: event.actor.botId } : {}),
      ...(event.actor?.userId ? { userId: event.actor.userId } : {}),
      summary: typeof data.status === "string" ? data.status : "",
      at: event.time,
    });
  } else if (event.type === EventTypes.ProtocolResume) {
    router.notifyEvent("approval_resolved", {
      ...(event.actor?.botId ? { botId: event.actor.botId } : {}),
      ...(event.actor?.userId ? { userId: event.actor.userId } : {}),
      summary: typeof data.decision === "string" ? data.decision : "",
      at: event.time,
    });
  }
});

// 审批推送（T-84 批三，P-马02）：VAPID 钥与订阅名册落 dataDir
// （0600 凭据级）；通知器挂事件日志旁路缝——审批打开与 90% 临期
// 时推该 actor 名下全部订阅，发送失败静默降级、审批主链零感知。
// 钥缺省不轮换（轮换等于存量订阅全失效，处置口径见 push.ts）。
const pushVapidKeys = loadOrCreateVapidKeys(join(dataDir, "push-vapid.json"));
const pushStore = new PushSubscriptionStore(join(dataDir, "push-subscriptions.json"));
const pushNotifier = new ApprovalPushNotifier({
  log,
  store: pushStore,
  vapidKeys: pushVapidKeys,
  ...(env.AF_VAPID_SUBJECT ? { subject: env.AF_VAPID_SUBJECT } : {}),
  defaultActorKey: pushActorKey({ userId: "web", botId: "web" }),
});
const pushService = new PushService({
  store: pushStore,
  notifier: pushNotifier,
  vapidKeys: pushVapidKeys,
});
console.log(`push: vapid ready, ${pushStore.count} subscription(s)`);

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
// faces 工作区面（批三十）：默认根浏览器＋租户根浏览器缓存，与
// 工具面共用 tenantWorkspaceRoot 解析（两面同根同隔离）。
const defaultWorkspaceBrowser = new WorkspaceBrowser(workspace);
const tenantWorkspaceBrowsers = new Map<string, WorkspaceBrowser>();
const workspaceBrowserFor = (actor: ActorRef): WorkspaceBrowser => {
  const tenantRoot = tenantWorkspaceRoot(actor);
  if (tenantRoot === undefined) return defaultWorkspaceBrowser;
  let browser = tenantWorkspaceBrowsers.get(tenantRoot);
  if (!browser) {
    mkdirSync(tenantRoot, { recursive: true });
    browser = new WorkspaceBrowser(tenantRoot);
    tenantWorkspaceBrowsers.set(tenantRoot, browser);
  }
  return browser;
};
// 工作区持久存文件（2026-11-23）：与读面同一根解析的写面——
// per-actor WorkspaceWriter（根＝租户根或缺省根，与浏览器同缓存
// 纪律）；存/删各落一条 workspace/file-stored|file-deleted 事件
// （"workspace" 系统会话，与 uploads/consumed 同风格可查）。
// 配置口径（用户 2026-11-22 23:42 裁定）：单文件 50MB 独立键
// （不继承暂存 10MB）、per-user 200MB 缺省档可调＋档位表预留、
// per-tenant 后备闸 500MB、inbox 文件数 400——全部走 env 改数
// 不改代码（键名见 workspace-writer.ts 的 configFromEnv）。
const workspacePersistConfig = workspacePersistConfigFromEnv(env, (message) =>
  console.error(`workspace persist: ${message}`),
);
const tenantWorkspaceWriters = new Map<string, WorkspaceWriter>();
const defaultWorkspaceWriter = new WorkspaceWriter(workspace, workspacePersistConfig, {
  onStored: (file) =>
    log.append("workspace", EventTypes.WorkspaceFileStored, {
      path: file.path,
      name: file.name,
      size: file.size,
      reused: file.reused,
    }),
  onDeleted: (info) =>
    log.append("workspace", EventTypes.WorkspaceFileDeleted, {
      path: info.path,
      size: info.size,
    }),
});
const workspaceWriterFor = (actor: ActorRef): WorkspaceWriter => {
  const tenantRoot = tenantWorkspaceRoot(actor);
  if (tenantRoot === undefined) return defaultWorkspaceWriter;
  let writer = tenantWorkspaceWriters.get(tenantRoot);
  if (!writer) {
    mkdirSync(tenantRoot, { recursive: true });
    writer = new WorkspaceWriter(tenantRoot, workspacePersistConfig, {
      onStored: (file) =>
        log.append(
          "workspace",
          EventTypes.WorkspaceFileStored,
          { path: file.path, name: file.name, size: file.size, reused: file.reused },
          actor,
        ),
      onDeleted: (info) =>
        log.append(
          "workspace",
          EventTypes.WorkspaceFileDeleted,
          { path: info.path, size: info.size },
          actor,
        ),
    }, workspaceBrowserFor(actor));
    tenantWorkspaceWriters.set(tenantRoot, writer);
  }
  return writer;
};
console.log(
  `workspace persist: ready (file cap ${workspacePersistConfig.maxFileBytes} bytes, tenant cap ${workspacePersistConfig.tenantCapBytes} bytes, inbox file limit ${workspacePersistConfig.botFileLimit}, per-user quota default ${workspacePersistConfig.userQuotaBytes} bytes${objectKeyCount(workspacePersistConfig.userQuotaTiers) ? `, tiers: ${Object.keys(workspacePersistConfig.userQuotaTiers).join("/")}` : ""})`,
);
// —— 一次性工具执行面（MCP 二期 2C）：服务本体接服务级共享
// 管线（与循环同一条 pipeline：同一审批通道 attachGate 已在
// 协议装配后挂上——本服务构造在 createProtocolServer 之前，
// invoke 发生在请求期，届时 gate 已挂；未挂时管线 fail-closed
// 回 approval-unavailable，服务如实呈 failed）。存档走
// ProtocolStore 的 tool_invocations 表。
const toolInvocationService = new ToolInvocationService({
  pipeline: tools.pipeline,
  registry: tools.registry,
  hub: protocol.hub,
  store: {
    put: (record) => protocolStore.putToolInvocation(record),
    get: (invocationId) => protocolStore.getToolInvocation(invocationId),
    listRunning: () => protocolStore.listRunningToolInvocations(),
  },
});

// —— A2A 服务端面（A2A P2）：缺省关——env AF_A2A_SERVER=1 才
// 注入面（关时整组 404，与公网 a2a 子域未挂载的既定口径一
// 致）。任务门面按请求主体绑定：跨主体读/取消/补入一律同形
// 任务不存在（归属纪律 §4.4）；等待投影读 hub 未决集合（子
// run 会话＝分派单 id），未决即投影、到点自解后任务走终局；线态变迁
// 经 runtime.observe 入变迁账。Card 签名钥复用 botwork 签名
// 身份（emotionSigner，落 dataDir 的 Ed25519 对）；缺失时按
// 治理姿态处理（signed-only 无钥＝Card 端点响亮 500）。
const a2aServerEnabled = env.AF_A2A_SERVER === "1" || env.AF_A2A_SERVER === "true";
// 出站注册表播报（A2A 出站协作批）：条数与可委派数分开报——
// 「登记了但卡没拉到」在启动日志里就要看得见，不等派活才发现。
{
  const registered = externalAgentRegistry.list();
  const delegable = registered.filter((agent) => agent.enabled && agent.cachedCard).length;
  console.log(
    `a2a: external agent registry ready (${registered.length} registered, ${delegable} delegable)`,
  );
}
if (a2aServerEnabled) {
  console.log(
    `a2a: server face enabled (trust=${governancePolicy.a2aTrust}, bearer=${env.AF_A2A_BEARER ? "required" : "not configured (local subject)"})`,
  );
}
const a2aFace = a2aServerEnabled
  ? {
      ...(env.AF_A2A_BEARER
        ? {
            authorize: (req: import("node:http").IncomingMessage): string | undefined => {
              const header = req.headers.authorization;
              return header === `Bearer ${env.AF_A2A_BEARER}` ? "bearer" : undefined;
            },
          }
        : {}),
      depsFor: (botId: string, subject: string): import("./dispatch/index.js").A2aServerDeps | undefined => {
        const bot = botRegistry.get(botId);
        if (!bot || bot.status !== "active") return undefined;
        const tasks = {
          submit: (order: import("./kernel/loop/types.js").DispatchOrder) =>
            teamTaskRuntime.submitFor(order, subject),
          submitFor: (
            order: import("./kernel/loop/types.js").DispatchOrder,
            _subject?: string,
          ) => teamTaskRuntime.submitFor(order, subject),
          getStatus: async (taskId: string) => {
            const record = teamTaskRuntime.taskRecord(taskId);
            if (!record || record.subject !== subject) {
              throw new DispatchTaskNotFoundError(taskId);
            }
            return teamTaskRuntime.getStatus(taskId);
          },
          cancel: async (taskId: string) => {
            const record = teamTaskRuntime.taskRecord(taskId);
            if (!record || record.subject !== subject) {
              throw new DispatchTaskNotFoundError(taskId);
            }
            return teamTaskRuntime.cancel(taskId);
          },
          provideInput: async (taskId: string, message: string) => {
            const record = teamTaskRuntime.taskRecord(taskId);
            if (!record || record.subject !== subject) {
              throw new DispatchTaskNotFoundError(taskId);
          }
            return teamTaskRuntime.provideInput(taskId, message);
          },
          listTasks: (
            _subject: string,
            page: { limit: number; offset: number },
          ) => teamTaskRuntime.listTasks(subject, page),
        };
        return {
          descriptor: {
            botId: bot.botId,
            name: bot.name,
            ...(bot.persona ? { description: bot.persona.slice(0, 500) } : {}),
            skills: [
              {
                id: "general-task",
                name: "General task",
                description: "Delegate a task in plain language; the agent works on it with its own tools and memory.",
                inputModes: ["text/plain"],
                outputModes: ["text/plain"],
              },
            ],
          },
          cardConfig: {
            baseUrl: `${env.AF_A2A_BASE_URL ?? `http://127.0.0.1:${port}`}/a2a/${bot.botId}`,
            version: (() => {
              try {
                const pkg = JSON.parse(
                  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "package.json"), "utf8"),
                ) as { version?: string };
                return pkg.version ?? "0.0.0";
              } catch {
                return "0.0.0";
              }
            })(),
          },
          ...(emotionSigner ? { signingKeyPem: emotionSigner.privateKeyPem } : {}),
          a2aTrust: governancePolicy.a2aTrust,
          tasks,
          log: (event, detail) => {
            log.append("system", event as never, detail);
          },
          buildOrder: ({ text, targetBotId, frames, deductionBudget, deductionRole, delegationGrants }) => {
            const orderId = `a2a-${randomUUID()}`;
            return {
              id: orderId,
              targetBotId,
              task: text,
              inputRefs: [],
              acceptance: [],
              budget: {},
              // C-X01：入站 FilePart 递帧随单落账，执行侧转 imageRefs 喂眼睛。
              ...(frames.length ? { frames } : {}),
              // 推演预算/角色（T-234 D5）：metadata 已校验形随单
              // 落账，teamRunner 透传子 run；无 metadata 走缺省。
              ...(deductionBudget ? { deductionBudget } : {}),
              ...(deductionRole ? { deductionRole } : {}),
              // 常设授权快照随单落账（loopfix12）：teamRunner 执行
              // 前登记进发起门档三；无 metadata 走缺省档二。
              ...(delegationGrants ? { delegationGrants } : {}),
              chain: {
                chainId: `chain_${orderId}`,
                onBehalfOf: subject,
                consumingAgent: targetBotId,
              },
            };
          },
          subject,
          waitingProjection: (taskId) => {
            const record = teamTaskRuntime.taskRecord(taskId);
            if (!record) return undefined;
            const pending = protocol.hub.pending(record.order.id);
            if (pending.length === 0) return undefined;
            // 授权类等待（审批/登录/敏感确认）→ AUTH_REQUIRED 投影；
            // choice（等主人作答）→ INPUT_REQUIRED 投影。
            const approval = pending.find(
              (item) =>
                item.kind === "approval" || item.kind === "login" || item.kind === "sensitive-confirm",
            );
            if (approval) {
              let summary: string | undefined;
              try {
                const view = protocol.bridge.state(record.order.id).interrupts[approval.id];
                const detail = view?.detail as { summary?: unknown } | undefined;
                if (typeof detail?.summary === "string") summary = detail.summary;
              } catch {
                // 投影摘要取不到不拦读面（状态本身才是事实）。
              }
              return { kind: "approval" as const, ...(summary ? { summary } : {}) };
            }
            return { kind: "input" as const };
          },
          observeState: (taskId, wireState) => {
            teamTaskRuntime.observe(taskId, wireState);
          },
        };
      },
    }
  : undefined;

// 工具可用性探活生产者（probe1）：平台级前提按家族探（stat
// 二进制/目录、配置布尔、远程 Chrome 与 Ollama 内部健康 GET、
// 商店桥状态 ping、管线成功遥测时间戳），喂 GET
// /api/tools/probe。探活绝不真调用工具；密钥只以布尔或闭包
// 形式留在装配层（shop ping 闭包持内部密钥、只看状态码、
// 响应体丢弃不读；GitHub 只给存在性布尔；ssh 密钥只 stat
// 路径不读内容，与上方 sshExec 装配同一路径字面量须同步）。
const toolProbe = createToolProbe({
  workspaceRoot: workspace,
  workspaceRootFor: (actor) => tenantWorkspaceRoot(actor),
  dataDir,
  browserHealth: () => browser.manager.probeHealth(),
  embedding: {
    configured: booleanValue(env.AF_EMBED_MODEL && Number(env.AF_EMBED_DIM) > 0),
    ...(env.AF_OLLAMA_BASE ? { baseUrl: env.AF_OLLAMA_BASE } : {}),
  },
  // 检索缺省走内置 DuckDuckGo HTML，端点/Tavily 是可选增强，
  // 故上游恒已配置；探活上限 configured，近期成功遥测才 ready。
  searchConfigured: true,
  githubConfigured: () => booleanValue(process.env.AF_GITHUB_TOKEN?.trim()),
  figmaConfiguredFor: (actor) => actor.userId
    ? booleanValue(providerVault?.get(`figma-pat:${personalUserKey(actor)}`)) : undefined, /* loopcont44 */
  shopBridge: {
    configured: booleanValue(shopCatalogSecret),
    ping: async () => {
      const base = stripTrailingSlashes(resolveSitesBaseUrl(env)) /* D191 */;
      const res = await fetch(`${base}/internal/shop/catalog?lang=en&pageSize=1`, {
        headers: { "x-bw-internal-secret": shopCatalogSecret },
        signal: abortSignalTimeout(2_500),
      });
      await res.body?.cancel().catch(() => undefined);
      if (!res.ok) throw new Error(`shop bridge ping http ${res.status}`);
    },
  },
  imageBackendConfigured: booleanValue(imageGenConfig.config),
  speechReady: () => speechService.status().ready,
  dictationReady: () => dictationService.status().ready, /* loopcont38 */
  pluginMarketConfigured: booleanValue(marketBaseUrl),
  pluginTrustConfigured: pluginTrust.size > 0,
  memoryReady: booleanValue(memoryService),
  ...(process.env.AF_YTDLP_PATH ? { ytdlpCommand: process.env.AF_YTDLP_PATH } : {}),
  sshKeyPath: "/path/to/configured-file",
  eyeGrantFor: (actor) =>
    actor.botId
      ? sensesGrants.sourceGrants(actor.botId).some((g) => g.scope === "always")
      : undefined,
  phonePairedFor: (actor) => {
    if (!actor.userId) return undefined;
    deviceRegistry.sync();
    return deviceRegistry
      .listForOwner(actor.userId)
      .some((device) => device.status === "active");
  },
});

const handle = createProtocolServer({
  imageBackendConfigured: booleanValue(imageGenConfig.config), /* loopcont47 P0-3 */
  log,
  logDir,
  bridge: protocol.bridge,
  hub: protocol.hub,
  actionLedger,
  catalog: protocol.catalog,
  publicDir,
  onRunActivityChange: (activeRuns) => {
    runActivity.active = activeRuns;
  },
  // run 账务上下文登记（互派一期）：站点随 run 体附带的账号上
  // 下文（名册快照/按 bot 凭据映射/链预算档/链标签）与本 run 自
  // 身凭据在此落进程内登记表，子 run 经根会话回查（teamRunner/
  // roster/peerSiblingsOf/预算闸共用 runAccountContextFor）。
  onRunAccepted: (info) => {
    noteRunAccountContext(info.sessionId, {
      ...(info.account.roster !== undefined ? { roster: info.account.roster } : {}),
      ...(info.account.modelCredsByBot !== undefined
        ? { modelCredsByBot: info.account.modelCredsByBot }
        : {}),
      ...(info.modelCred !== undefined ? { rootModelCred: info.modelCred } : {}),
      ...(info.modelCreds !== undefined ? { rootModelCreds: info.modelCreds } : {}),
      ...(info.account.chainBudgetCredits !== undefined
        ? { chainBudgetCredits: info.account.chainBudgetCredits }
        : {}),
      ...(info.account.chainLabel !== undefined ? { chainLabel: info.account.chainLabel } : {}),
      ...(info.account.disabledToolsByBot !== undefined
        ? { disabledToolsByBot: info.account.disabledToolsByBot }
        : {}),
      ...(info.deductionBudget !== undefined ? { deductionBudget: info.deductionBudget } : {}),
    });
  },
  // 提及段登记（T-166 一期）：每个受理 run 的段/授权快照/主人
  // 原文在此落发起门登记（整条覆盖——本 run 没报段即无段，不
  // 许跨 run 重放）。判定侧（管线与两件委派工具）读同一服务。
  onRunComposer: (info) => {
    delegationGateService.noteRun({
      sessionId: info.sessionId,
      ...(info.composerSegments !== undefined ? { segments: info.composerSegments } : {}),
      ...(info.delegationGrants !== undefined ? { grants: info.delegationGrants } : {}),
      taskText: info.task,
    });
  },
  // 全链账面（互派一期 M3）：dispatcher 链跳账本为数据源；在飞
  // 跳的状态以分派运行时记录对表（账本只在终局回账时落状态，
  // 被取消的跳在账本里会滞留 running——以运行时的终局态覆写，
  // 不许把已结束的跳报成还在跑）。
  chainUsageOf: (sessionId) => {
    const view = teamDispatcher.chainUsageOf(sessionId);
    if (!view) return undefined;
    const hops = view.hops.map((hop) => {
      if (hop.status !== "running" || !hop.taskId) return hop;
      const record = teamTaskRuntime.taskRecord(hop.taskId);
      if (!record || record.state === "working" || record.state === "submitted" || record.state === "input-required") {
        return hop;
      }
      return {
        ...hop,
        status: record.state,
        ...(record.result?.usage ? { usage: { ...hop.usage, ...record.result.usage } } : {}),
        ...(record.result?.error ? { error: record.result.error } : {}),
      };
    });
    return { chainId: view.chainId, hops, spentUsd: view.spentUsd };
  },
  // 中断链归属（互派一期 M2）：子 run 会话的卡附归属块——发起/
  // 执行机器人名（名册现读）、任务摘要、跳数；群链附根 run 登
  // 记的链标签（站点在群根 run 受理时标注，如「BW 群」）。归属
  // 由管线按委派记录组装，模型无从伪造或转述失真。
  interruptAttribution: (sessionId) => {
    const attribution = teamDispatcher.attributionOf(sessionId);
    if (!attribution) return undefined;
    const rootSession = teamDispatcher.rootOfSession(sessionId);
    const chainLabel = rootSession ? runAccountContextFor(rootSession)?.chainLabel : undefined;
    const fromName = attribution.fromBotId ? botRegistry.get(attribution.fromBotId)?.name : undefined;
    const targetName = botRegistry.get(attribution.targetBotId)?.name;
    return {
      ...attribution,
      ...(fromName ? { fromName } : {}),
      ...(targetName ? { targetName } : {}),
      ...(chainLabel ? { chainLabel } : {}),
    };
  },
  // 委派链根（M2 补件）：子 run 会话的审批卡按链根会话的托管
  // 归属进主人收件箱并可批——子 run 会话 id 不带托管前缀，
  // 没有本通道时卡对托管面不可见（bw53 盒测实锤后补）。
  delegationRootOf: (sessionId) => teamDispatcher.rootOfSession(sessionId),
  browser: { manager: browser.manager, attachments: browser.attachments },
  // 桌面接管面（身体 B3）：/api/desktop/control。
  desktop: { control: desktopControl },
  plugins: {
    host: pluginsService.host,
    // 窄口批 A：托管票四动作面（装配恒构造，见 pluginsPlugin 处注）。
    ...(pluginsService.hostedActions ? { hostedActions: pluginsService.hostedActions } : {}),
  },
  emotion: {
    view: (botId) => emotionEngine.view(botId),
    reset: (botId, actor) => emotionEngine.reset(botId, actor),
    toolCall: (botId, toolName) => emotionEngine.toolCall(botId, toolName),
  },
  ...(memoryService
    ? {
        memory: {
          service: memoryService,
          defaultBotId: "web",
          // 文档摄入面（W2-16）：scope 属主校验以 ProjectStore
          // (botId, ownerId) 核对——ownerId 取 faces 同口径
          // （actor.userId ?? "web" 在 server 段收口为 userId，
          // 此处 validator 收到的 userId 已是该口径，null 回落
          // "web" 与本地自用形态一致）。
          documents: new DocumentIngestionService({
            memory: memoryService,
            parse: documentParseService,
            uploads: uploadStore,
            // 读路径清单校验（W2-20 回填 §29 预留）：与 vault
            // 面共用同一组校验函数，判 sources 维度。
            readCheck: exposureReadChecks.documents,
            scopeValidator: ({ botId, userId, scope }) => {
              const projectId = scope.slice("project:".length);
              const record = projectStore.get(projectId);
              return (
                record !== undefined &&
                record.botId === botId &&
                record.ownerId === (userId ?? "web")
              );
            },
          }),
        },
      }
    : {}),
  uploads: { store: uploadStore, materialize: materializeUpload },
  // 语音输入预处理（2026-11-22）：与 faces G14 听写面同一
  // dictationService——run 入口消费音频附件时先转写再进上下文。
  transcription: { service: dictationService },
  push: pushService,
  // 一次性工具执行面（MCP 二期 2C）：服务本体见上方组装。
  toolExec: toolInvocationService,
  // 工具可用性探活面（probe1）：GET /api/tools/probe 只读快照。
  toolProbe,
  // 外部 agent 注册表管理面（A2A 出站协作批）：服务本体见上方
  // 组装；托管 actor 在路由层整组 404（管理面纪律）。
  externalAgents: externalAgentRegistry,
  // 外部 agent 凭据写入缝（注册表接线批）：管理面凭据端点经此
  // 写 providerVault（托管命名空间 a2a-ext:）。保险库未配/锁定
  // 时 set 抛错→路由回 503 vault-unavailable（凭据永不落明文是
  // 硬纪律，不许回落任何明文存储）；remove 尽力而为不抛。
  externalAgentCredentials: {
    set: (vaultRef: string, secret: string) => {
      if (!providerVault || providerVault.locked) {
        throw new Error(
          "credential vault is not available (not configured or locked); start the server with AF_VAULT_PASSWORD",
        );
      }
      providerVault.set(vaultRef, secret);
    },
    remove: (vaultRef: string) => {
      try {
        providerVault?.remove(vaultRef);
      } catch {
        // 保险库锁定/条目损坏：清理失败不向上抛（路由侧已按尽力语义处理）。
      }
    },
  },
  // A2A 服务端面（A2A P2）：缺省关，AF_A2A_SERVER=1 才注入。
  ...(a2aFace ? { a2a: a2aFace } : {}),
  // 提示词版本面（W2-06）：store 直供读写；runEval 以平台引擎建
  // 被测对象（与 buildLoop 同凭据口径，无平台引擎时响亮 503）。
  promptVersions: {
    store: promptVersionStore,
    runEval: async (sourceId: string, seq: number) => {
      // 评测不收 run 级凭据：引擎门是「原生路由或钉链」二选一
      // （与 buildLoop 的三选一差在 modelCred，形状不同非更严）。
      if (!gateway || ((!effVendor || !effModel) && !defaultPin)) {
        throw new Error(
          "no model engine configured: set AF_VENDOR and AF_MODEL (and the vendor credential env), or configure a default provider in Settings → Providers, to run prompt evals",
        );
      }
      const engine = new GatewayModelEngine({
        gateway: gateway(),
        attribution: { userId: "web", botId: "web", runId: "prompt-eval" },
        // 默认实例钉链在场时评测同走默认实例（与 buildLoop 同
        // 口径，方案 B 联动面）；无钉链时不带链、走网关装配路
        // 由，与此前逐字一致。
        ...(defaultPin ? { chain: [defaultPin.entry] } : {}),
      });
      const { binding } = await runPromptVersionEval({
        store: promptVersionStore,
        evalStore,
        sourceId,
        seq,
        engine,
      });
      return binding;
    },
  },
  // 评测台（T-84 第二波批十七，W2-17）：只读聚合 eval 绑定与
  // EvalStore results，数据源与提示词版本面同一对店。
  evalLedger: { store: promptVersionStore, evals: evalStore },
  // 晨间简报（T-84 第二波批十九，W2-19）：服务本体在 server 闭包
  // 组装；此处注入落盘路径、已解析档案口（与 outbox profileOf
  // 同源）、名册口与送达编排。deliver 口径（设计 §六）：按
  // channel 分组取最早绑定逐渠道 enqueue（dedupe 作用域是
  // (botId, channel, dedupeKey)，同渠道只投一条）；enqueue 的
  // 结构化拒绝原样映射为 skipped 落简报记录（生产者层吸收，不
  // 改 outbox）；无任何绑定→合成一条 skipped:binding-missing，
  // 保证 delivery 非空可查。expiresAt＝本地日期当日 23:59:59.999
  // （W2-18 §九钉死的当日界）。
  briefing: {
    storePath: join(dataDir, "briefings.json"),
    profileOf: (botId) =>
      botRegistry.get(botId)
        ? resolveBotProfileWithPackageDefaults(packageStore, botProfiles, botId).profile
        : undefined,
    bots: () => botRegistry.list().map((bot) => bot.botId),
    deliver: (botId, { text, localDate }) => {
      const bindings = channelBindingStore.listForBot(botId);
      if (bindings.length === 0) {
        return [{ channel: "", externalId: "", status: "skipped" as const, code: "binding-missing" }];
      }
      const byChannel = new Map<string, (typeof bindings)[number]>();
      for (const binding of bindings) {
        const existing = byChannel.get(binding.channel);
        if (!existing || binding.boundAt < existing.boundAt) byChannel.set(binding.channel, binding);
      }
      const expiresAt = new Date(`${localDate}T23:59:59.999`).getTime();
      return [...byChannel.values()].map((binding) => {
        const result = outboxService.enqueue({
          botId,
          channel: binding.channel,
          externalId: binding.externalId,
          producer: "briefing",
          kind: "briefing-daily",
          text,
          dedupeKey: `briefing:${botId}:${localDate}`,
          expiresAt,
        });
        return result.ok
          ? {
              channel: binding.channel,
              externalId: binding.externalId,
              status: "enqueued" as const,
              outboxId: result.record.id,
              ...(result.deduped ? { deduped: true } : {}),
            }
          : {
              channel: binding.channel,
              externalId: binding.externalId,
              status: "skipped" as const,
              code: result.code,
            };
      });
    },
    onError: (error, context) => {
      console.error(`briefing error (${context}): ${errorMessage(error) /* D188 */}`);
    },
  },
  // 异构复核注记面（T-84 第二波批十七，W2-17）：未装配不传。
  ...(runReviewFace ? { runReview: runReviewFace } : {}),
  // 版本线执行闸（T-84 批四十三，收普查 G-07）：与 runtime 的
  // assessFloor 同源——同一纯函数 assessVersionFloor＋同一版本线
  // 文件读口 readVersionFloorFile（dataDir/update/floor.json），
  // 治理口径取本装配实际生效的 governancePolicy。受理时点现读
  // 现判：无 floor 文件＝floor null＝不受限，与此前行为一致；
  // enforce 且运行版本低于线时协议服拒新任务（建会话/提交 run）。
  executionGate: () =>
    assessVersionFloor(BOTWORK_VERSION, readVersionFloorFile(dataDir), governancePolicy),
  faces: {
    actor: { userId: "web", botId: "web" },
    providers: providerConfig,
    // 能力探针面（T-230 U1）：显式 opt-in 才跑（真实计费调用）；
    // 结论落同一注册表单例覆盖层，首用懒触发与此共用证据。
    capabilityProbe: async (input) => {
      const entry = getProviderCatalogEntry(input.catalogId);
      const vendor = entry?.nativeVendor ?? "openai-compatible";
      const track = vendor === "anthropic" ? "messages" : "chat";
      const adapter = adapters.get(`${vendor}/${track}`);
      if (!adapter) return { status: "unavailable", detail: `no adapter for ${vendor}/${track}` };
      const ensured = await runWithCredEndpoints([input.baseUrl], () =>
        ensureCapabilityEvidence({
          registry: capabilityRegistry,
          adapter,
          transport: guardedTransport,
          target: { vendor, track, model: input.model },
          baseUrl: input.baseUrl,
          ...(input.apiKey ? { apiKey: input.apiKey } : {}),
          ...(input.metadata
            ? { metadata: input.metadata as never }
            : {}),
          force: true,
        }),
      );
      return {
        status: ensured.status,
        form: ensured.form,
        ...(ensured.entry
          ? {
              capabilities: ensured.entry.capabilities,
              ...(ensured.entry.contextWindowTokens !== undefined
                ? { contextWindowTokens: ensured.entry.contextWindowTokens }
                : {}),
              evidenceSource: ensured.entry.evidenceSource ?? "probe",
            }
          : {}),
        ...(ensured.detail ? { detail: ensured.detail.slice(0, 200) } : {}),
      };
    },
    logos: { store: logoStore, dir: join(dataDir, "provider-logos") },
    usage: {
      entries: () => (gateway ? gateway().ledger.list() : []),
      kv: platformKv,
      botNameOf: (botId) => botRegistry.get(botId)?.name ?? "",
    },
    bots: {
      registry: botRegistry,
      profiles: botProfiles,
      avatarDir: join(dataDir, "avatars"),
      sessionCountOf,
      emotionViewOf: (botId) => emotionEngine.view(botId),
      defaultProviderId: () => {
        const id = providerConfig.defaultId;
        return id ? providerConfig.getInstance(id)?.catalogId : undefined;
      },
    },
    workspace: workspaceBrowserFor,
    workspaceWriter: workspaceWriterFor,
    skills: {
      store: skillStore,
      judge: skillTriggerJudge,
      stepExecutor: skillStepExecutor,
      teach: teachRecorder,
      taskDrafts: taskDraftPending, /* loop319 */
    },
    // 第二波 W2-22：记忆蒸馏入口——与记忆装配同一 MemoryService
    // 实例（mirrorRoot 已由 memoryPlugin 缺省注入 <dataDir>/
    // memory-mirror）；蒸馏建草稿走 G5、过闸走既有四闸端点。
    memoryDistill: { memory: memoryService },
    // 批二十九 G10：领域包呈现读面——名册/需求登记/setup/注入状态
    // 与面 4 档案默认读取兜底视图。批三十八补写面：导入/更新裁决/
    // 启用/停用/卸载经同一组入参走 PackageStore 管线（治理同 G5）。
    packages: { store: packageStore, injector: packageInjector, profiles: botProfiles },
    // 批四十二 G11/G12（收普查 G-03）：目标账本与飞轮/迭代账本的
    // 呈现与写入面——与上方装配同一对实例（goalBook/flywheel/
    // iterationLedger/evalStore），判定与状态机全在各自管线内，
    // 本面只做 HTTP 形态与错误映射。
    goals: { book: goalBook },
    flywheel: { flywheel, ledger: iterationLedger, evals: evalStore },
    // 特色批六 G13：项目/知识库空间——与上方装配同一 projectStore
    // 实例（＋UploadStore 作 file 资料的校验/可用性面）；分级与
    // G5 同段同序，托管整组不可达（分级闸不放行本组）。
    projects: { store: projectStore, uploads: uploadStore },
    // 特色批七 G14：离线语音听写——与上方装配同一 dictationService
    // 实例（＋UploadStore 作音频取件面）；分级 2026-11-22 起开
    // 语音输入窄口（带 botId 托管票许 status＋transcribe，见
    // faces 分级闸头注），其余托管消费方照旧不可达。
    dictation: { service: dictationService, uploads: uploadStore },
    // 第二波 W2-11 G18：离线本地 TTS 播报——与上方装配同一
    // speechService 实例。分级：五官一期（2026-11-28）起开托
    // 管窄口（推翻 G18，单独变更项见 senses-phase1 报告专
    // 节）：带 botId 的托管票许 status 读＋synthesize 一件，
    // 本地形态逐字不变。
    speech: { service: speechService },
    // 五官一期 G21：五官状态面（在场指示/一键清缓冲/发声打
    // 断）——与工具面同一 visualBuffers/utteranceService 实例，
    // 单一事实源，不许另起一份状态。
    senses: { buffers: visualBuffers, utterances: utteranceService, watch: eyeWatchService, grants: sensesGrants, pushedFrames },
    // 特色批八 G15：深度研究状态——与工具面/循环共用同一台账
    // 实例；分级与 G5/G13/G14 同段同序，托管整组不可达。
    research: { ledger: researchLedger },
    // 批二十七 G19：社会信号研究状态——与工具面/循环共用同一
    // 台账实例，平台表由登记表单一事实源直供；分级与 G15 同段
    // 同序，托管整组不可达。
    social: { ledger: socialLedger, platforms: SOCIAL_PLATFORMS.map((p) => ({ id: p.id, kind: p.kind })) },
    // G20 限额接力状态（W2-28）：名单现读档案 relay 分区，计数
    // 与最近结论由事件日志按 bot 现折（只读面，不写账）。
    relay: {
      status: (botId) => {
        const targets = botId ? (botProfiles.get(botId).relay.targets ?? []) : [];
        const auditQuery = botId ? { botId } : {};
        const dispatchedEvents = log.queryAudit({ type: EventTypes.LoopRelayDispatched, ...auditQuery });
        const refusedEvents = log.queryAudit({ type: EventTypes.LoopRelayRefused, ...auditQuery });
        const lastEvent = [...dispatchedEvents, ...refusedEvents].sort((a, b) => b.time - a.time)[0];
        return {
          configured: targets.length > 0,
          targets: [...targets],
          maxDepth: 1,
          dispatched: dispatchedEvents.length,
          refused: refusedEvents.length,
          ...(lastEvent
            ? {
                last: {
                  type: lastEvent.type,
                  time: lastEvent.time,
                  ...((lastEvent.data ?? {}) as Record<string, unknown>),
                },
              }
            : {}),
        };
      },
    },
    // 特色批九 G16：货架——与上方装配同一 shelfService 实例；
    // 分级与 G13/G14/G15 同段同序，托管整组不可达（往宿主机装
    // 代码/端点是本机机主权动作）。
    shelf: { service: shelfService },
    // 特色批十 G17：视觉证据检视——与上方装配同一 visionService
    // 实例（转述器 trace 的读面）；分级与 G13–G16 同段同序，托
    // 管整组不可达（检视面是机主面）。
    vision: { service: visionService },
    // 身体 B6-① G22：工作台侧边栏扩展点——与插件装配同一
    // pluginsService.sidebar 实例（host＋visibility 同源折叠）；
    // 分级开托管窄口（带 botId 票仅 GET 一件，工作台呈现面）。
    workbenchSidebar: { listFor: (actor) => pluginsService.sidebar.listFor(actor) },
    // 第十二批 G8：治理呈现面与管线同源同日志装配（人工通道/名单/
    // 队列/装配清单）；hub 取协议插件实例，与审批卡 resume 同一总线。
    governance: {
      log,
      trust: trustService,
      lists: approvalListService,
      hub: protocol.hub,
      toolDefOf: (name) => tools.registry.get(name)?.def,
      lineage: dispatchLineageProvider,
      taskClassGrants: taskClassGrantService,
    },
    // 第十三批 G9：自动任务呈现面——名册/裁决记录/监视聚合计数/
    // 预运行审批确认，与 Router 装配同一 store/router 实例。
    personal: { store: personalStore37, figmaPat44: { /* loopcont44 per-user PAT custody */
      /* loopcont45: unavailable vault throws (face answers 503)
         instead of lying "not configured" / faking a clear. */
      configured: (userKey) => {
        if (!providerVault || providerVault.locked) throw new Error("vault unavailable");
        return booleanValue(providerVault.get(`figma-pat:${userKey}`));
      },
      set: (userKey, pat) => {
        if (!providerVault || providerVault.locked) return false;
        providerVault.set(`figma-pat:${userKey}`, pat);
        return true;
      },
      clear: (userKey) => {
        if (!providerVault || providerVault.locked) return false;
        providerVault.remove(`figma-pat:${userKey}`);
        return true;
      },
    } }, /* loopcont37 */
    automations: {
      store: automationStore,
      router,
      creds: {
        register: (automationId, cred) => {
          if (cred) automationCreds.set(automationId, cred);
          else automationCreds.delete(automationId);
        },
        configured: (automationId) => automationCreds.has(automationId),
      },
    },
    // M-05（2026-11-21）：outbox 跨进程投递面——外部渠道待投递
    // 拉取＋回执，与泵同一 OutboxService 实例。
    outbox: { service: outboxService },
    // 设备名册（P-马15）：与运行时同一本日志折叠出的注册表——
    // faces 读面前 sync 重折叠，配对/吊销无论由哪个进程落账都
    // 如实呈现；吊销经 faces 走 recordRevoked 即时生效。
    devices: { registry: deviceRegistry },
    // 训练数据上传（T-71/M-11）：同意与出箱的操作面；服务未配
    // 传输时确认发送如实回 intake-not-configured（见模块头注）。
    trainingUpload: { service: trainingUploadService },
    delegation: { view: delegationView },
    tasks: { list: (botId: string, sessionId?: string) => sessionTaskLists.list(botId, sessionId), plan: (botId: string, sessionId?: string) => sessionTaskLists.plan(botId, sessionId) }, /* loopcont36 */
    policy: {
      approval: tools.approvalPolicy,
      // 治理呈现面与管线同源（批四十一）：/api/policy 回显的就是
      // 本装配实际生效的策略，不再是写死的 GOVERNED 常量。
      governance: governancePolicy,
      tier: tools.workspacePolicy.tier,
      tools: () =>
        tools.registry
          .list()
          .map((def) => ({ name: def.name, source: def.source, riskClass: def.riskClass })),
    },
  },
  actor: { userId: "web", botId: "web" },
  loopFactory: buildLoop,
  // 限额接力派发面（W2-28）：名单现读档案 relay 分区（缺省空＝
  // 接力关闭、零事件）；目标可用性＝vendor 在适配器册内；工具
  // 分类走注册表 riskClass（未知工具保守归 effect）。判定序与
  // 拒绝集见 protocol §41。
  relayDispatcher: {
    targetsFor: (botId) => (botId ? (botProfiles.get(botId).relay.targets ?? []) : []),
    targetAvailable: (targetModelKey) => adapters.has(targetModelKey.split("/")[0] ?? ""),
    classifyTool: (tool) => {
      const def = tools.registry.get(tool)?.def;
      return def ? planEffectOf(def.riskClass) : "effect";
    },
  },
  // 答复缓存管理面（W2-14）：env 未开时 undefined、端点 404。
  ...(answerCacheAdmin ? { answerCacheAdmin } : {}),
  // 托管验票（T-108 批三十）：env 给钥才开；不给＝带票请求 401、
  // 无票请求走本地装配身份（纯本地形态）。
  ...(env.AF_HOSTED_TICKET_KEY ? { hosted: { ticketKey: env.AF_HOSTED_TICKET_KEY } } : {}),
});
if (env.AF_HOSTED_TICKET_KEY) {
  console.log("hosted: per-request ticket verification enabled (header x-bw-hosted-ticket)");
}

// —— 手机面生产装配（身体 B4/B5 合并批，2026-11-30）——
// 此前四桥只在测试与盒测 harness 里被临时组装，产品入口从未
// 构造：phone_act 不在工具注册表（模型够不着手机）、手机审批
// 桥无实例、长程控制没有转手面。本块在协议服务器建成后一次
// 接齐四件，缺一不可（B5 报告 §8 清单）：
// ① PhoneActions＋registerPhoneTools：模型侧操作面。设备授权
//    判定恒走名册现查——每次判定前 sync 重折叠（与 faces 设备
//    面同口径），吊销落账即时生效，绝不吃装配期快照、更不缺
//    省放行（B5 Fable P2-5 的装配硬要求）。
// ② PhoneTasks：目标账本＋在飞 run 双投影；control 经协议服
//    务器新缝 controlActiveRun 转手活 RunPauseGate/取消柄
//    （与 HTTP 控制端点同表同语义），缝回错码由桥的错误词汇
//    原样抛出（PhoneTaskError），不许吞成假成功。
// ③ PhoneApprovals：接本进程 InterruptHub 的审批桥实例。
// 形态拓扑（如实记账，合并批 Fable P1-1）：本进程不开设备通
// 道——tasks/approvals 两桥在此绑定本进程的日志/hub，通道消
// 费方不在本进程；守护进程形态有通道与 actions/tasks/frames
// 缺省桥，但无 InterruptHub（审批面在彼形态保持 501）。
// 「手机审批端到端」需要通道与 hub 同进程的形态合流，那是产
// 品形态决策、不在本批；此处构造的意义是装配面齐套＋控制缝
// 实接＋桥可被本进程面（如 faces）消费，启动日志按此口径打
// 印，不许读成「三桥已在手机侧生效」。
// 会话枚举走日志 sessions 目录现扫（长程面只读折叠，不写第
// 二事实）；未决中断数走 hub.pendingDetails 现查。
const phoneIsDeviceAuthorized = (deviceId: string): boolean => {
  deviceRegistry.sync();
  return deviceRegistry.isAuthorized(deviceId);
};
const phoneActions = new PhoneActions(log, {
  isDeviceAuthorized: phoneIsDeviceAuthorized,
  deviceOwnerUserId: (deviceId) => {
    deviceRegistry.sync();
    const record = deviceRegistry.get(deviceId);
    return record?.status === "active" ? record.ownerUserId : undefined;
  },
});
const phoneApprovals = new PhoneApprovals(protocol.hub, log, {
  deviceOwnerUserId: (deviceId) => {
    deviceRegistry.sync();
    const record = deviceRegistry.get(deviceId);
    return record?.status === "active" ? record.ownerUserId : undefined;
  },
});
const phoneTasks = new PhoneTasks(log, goalBook, {
  listSessionIds: () => {
    try {
      return readdirSync(join(logDir, "sessions"))
        .filter((file) => file.endsWith(".jsonl"))
        .map((file) => file.slice(0, -".jsonl".length));
    } catch {
      return [];
    }
  },
  controlFacts: (sessionId) => handle.activeRunFacts(sessionId),
  pendingInterrupts: (sessionId) => protocol.hub.pendingDetails(sessionId).length,
  control: {
    control({ sessionId, action }) {
      const result = handle.controlActiveRun(sessionId, action);
      if (!result.ok) {
        throw new PhoneTaskError(
          result.code,
          `phone task control ${action} for session ${sessionId} refused: ${result.code}`,
        );
      }
      return { ok: true };
    },
  },
});
registerPhoneTools(tools.registry, {
  log,
  actions: phoneActions,
  pairedDeviceIds: (ownerUserId) => {
    deviceRegistry.sync();
    return deviceRegistry
      .listForOwner(ownerUserId)
      .filter((device) => device.status === "active")
      .map((device) => device.deviceId);
  },
});
console.log(
  `phone: phone_act registered with actions bridge (${deviceRegistry.list().filter((d) => d.status === "active").length} paired device(s) at boot); tasks/approvals bridges bound to this process (no device channel in this form — see assembly note)`,
);

const address = await handle.listen(port, host);
// perf1（2026-12-19）：会话投影分片预热。此前重启后首个会话列表/
// 状态请求同步折叠全部历史会话（实测 196 会话 134s、8787 约 87s
// 无响应）；分区 diff 后单会话已降到秒级以内，这里再把折叠挪到
// listening 之后后台分片做：小会话先行、每个会话后让出事件循环，
// 健康检查与真实请求始终可响应；预热未完时到达的请求走原同步路
// 径（ensureSession 幂等，已折叠的直接命中）。影子会话不进列表面，
// 不预热。失败只记日志，不影响服务。
void (async () => {
  const startedAt = Date.now();
  try {
    const sessionsDir = join(logDir, "sessions");
    const ids = readdirSync(sessionsDir)
      .filter((file) => file.endsWith(".jsonl"))
      .map((file) => file.slice(0, -".jsonl".length))
      .filter((id) => !isMarathonShadowSessionId(id))
      .map((id) => {
        let size = 0;
        try { size = statSync(join(sessionsDir, `${id}.jsonl`)).size; } catch { /* 现读失败按 0 排前，折叠时自会处理 */ }
        return { id, size };
      })
      .sort((a, b) => a.size - b.size);
    let warmed = 0;
    for (const { id } of ids) {
      try {
        protocol.bridge.ensureSession(id);
        warmed++;
      } catch (error) {
        console.error(`session warm-up: ${id} failed (${errorMessage(error) /* D188 */})`);
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
    console.log(`session warm-up: ${warmed}/${ids.length} session(s) folded in ${Date.now() - startedAt}ms (chunked, event loop yielded between sessions)`);
  } catch (error) {
    console.error(`session warm-up aborted (${errorMessage(error) /* D188 */})`);
  }
})();
console.log(
  JSON.stringify({
    status: "listening",
    host: address.host,
    port: address.port,
    engine: defaultPin ? defaultPin.modelKey : effVendor && effModel ? effModelKey : "unconfigured",
    // 生效治理姿态（批四十一）：运维一眼看清本进程按哪轨跑。
    governance: governancePolicy.posture,
  }),
);

process.on("SIGINT", () => {
  outboxService.close();
  outboxScheduler.close();
  flushWatchSnapshots();
  flushSkillStore(skillStore);
  flushTeachRecorder(teachRecorder);
  flushTaskDraftPending(taskDraftPending); /* loop319 */
  flushProjectStore(projectStore);
  flushPackageStore(packageStore);
  flushShelfService(shelfService);
  flushBotMailStore(botMailStore);
  void handle.close().then(() => process.exit(0));
});
process.on("SIGTERM", () => {
  outboxService.close();
  outboxScheduler.close();
  flushWatchSnapshots();
  flushSkillStore(skillStore);
  flushTeachRecorder(teachRecorder);
  flushTaskDraftPending(taskDraftPending); /* loop319 */
  flushProjectStore(projectStore);
  flushPackageStore(packageStore);
  flushShelfService(shelfService);
  flushBotMailStore(botMailStore);
  void handle.close().then(() => process.exit(0));
});
