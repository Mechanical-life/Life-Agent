// 会话事件日志的线协议层：事件 schema、版本标记、形状校验。
// 事件日志是全框架单一事实源（定版第 3 章纪律 1）；本文件只定义形状，
// 落盘与回放见 event-log.ts。schema 变更必须升 EVENT_SCHEMA_VERSION。

import { numberIsSafeInteger } from "../runtime/number-is-safe-integer.js"; /* D218 */
import { endsWithDot } from "../runtime/ends-with-dot.js"; /* D301 */

/** 事件 schema 版本。事件对象以 `v` 字段随行标记。 */
export const EVENT_SCHEMA_VERSION = 1;

/** 批 1 已定的事件类型（后续批次只增不改既有语义）。 */
export const EventTypes = {
  /** 一轮对话/任务开始。 */
  TurnStart: "turn/start",
  /** 一轮结束（fork 种子切分点以此为界）。 */
  TurnEnd: "turn/end",
  /** 通用状态变更（审计链的主体；data 内含 path/before/after 等细节）。 */
  StateSet: "state/set",
  /** 会话由 fork 产生（新会话日志的首个标记事件）。 */
  SessionForked: "session/forked",
  /** 作业完成通知入账。 */
  JobSettled: "job/settled",
  /** 定时调度触发入账。 */
  ScheduleFired: "schedule/fired",
  // —— 批 2（模型接入与自研网关）追加：只增不改 ——
  /** 网关一次出网尝试入账（仅元数据：厂商/轨/型号/尝试序号，不含正文）。 */
  GatewayRequest: "gateway/request",
  /** failover 链切换（换 key/换型号/换供应商）入账，带原因码。 */
  GatewayFailover: "gateway/failover",
  /** 计费信号入账：raw usage 原样＋归一结果（见 gateway/billing.ts）。 */
  GatewayUsage: "gateway/usage",
  /** 预算/鉴权拒绝入账（fail-closed 的可见面）。 */
  GatewayDenied: "gateway/denied",
  /** 能力降级入账（运行时回读修正、工具结果图即时降级）：降级必须可见。 */
  GatewayDegraded: "gateway/degraded",
  /** 直连兜底被触发入账（只绕路由，不绕预算/计费/日志）。 */
  GatewayDirectFallback: "gateway/direct-fallback",
  /** 配置时探活结果入账（探测第二层）。 */
  AccessProbe: "access/probe",
  /** 运行时回读与注册表不符：修正建议入账（只许降级，不自动升级）。 */
  AccessCorrection: "access/correction",
  /** 能力探针组定级入账（T-230 U1）：只记型号/状态/形态/结论摘要，
   * 永不记探针正文与凭据；探测失败亦入账（fail-closed 可见面）。 */
  CapabilityProbe: "access/capability-probe",
  /** 执行形态派生入账（T-230 U1）：循环消费形态的凭据
   * （form/型号/证据来源/上下文窗口/tokenizer 类）。 */
  LoopExecutionForm: "loop/execution-form",
  /** 文本协议回退入账（T-230 U2）：只记步号/处置/方言/调用数与
   * 工具名，永不记模型原文与参数正文。处置含 parsed（解析出
   * 调用）/malformed（格式错误已回喂纠正）/exhausted（纠正耗尽
   * 响亮失败）/form-switch（failover 异形态切换）/pseudo-call
   * （tools 形态收到文本伪调用）。 */
  LoopTextProtocol: "loop/text-protocol",
  // —— 批 3（工具体系与沙箱）追加：只增不改 ——
  /** 工具调用进入管线入账（仅元数据：工具名/来源/参数摘要哈希，不含参数正文）。 */
  ToolInvoke: "tool/invoke",
  /** 审批裁决入账（策略直裁/审批者决定/无审批者自动拒绝，带原因码）。 */
  ToolApproval: "tool/approval",
  /** 工具调用终局入账（状态/耗时/输出规模/截断与过滤标记/原文引用）。 */
  ToolResult: "tool/result",
  /** Async tool task transition (submitted/detached/phase/settled/cancelled/timed-out/late-settle/delivered): metadata only, no outcome text. */
  ToolAsyncTask: "tool/async-task",
  /** 过滤/截断输出的原文被申请取回入账（审计路径，见批 3 威胁面 T-3-12）。 */
  ToolOriginalRequested: "tool/original-requested",
  /** 出门遮盖命中入账（第二波批十，W2-10）：只记类型/计数/字段路径，永不记原文与遮盖后正文。 */
  ToolOutboundMasked: "tool/outbound-masked",
  /** 出网足迹入账（第二波批二十六，W2-26）：真实出网通道在闸点发账，只记 channel/host/outcome/via，永不记 path/query/正文；落伪会话 "egress"。 */
  NetEgress: "net/egress",
  /** 大输出旁路入账（第二波批十五，W2-15）：只记 ref/规模/节省估算/淘汰数，永不记正文。 */
  ToolOutputBypassed: "tool/output-bypassed",
  /** 旁路输出被取回入账（第二波批十五，W2-15）：只记 ref/模式/命中数/回程规模/拒绝码，永不记正文与查询词。 */
  ToolOutputRetrieved: "tool/output-retrieved",
  /** 沙箱子进程运行入账（退出码/信号/超时/内存超限/网络档）。 */
  SandboxRun: "sandbox/run",
  /** MCP 服务器工具发现入账（服务器 id 与工具名清单）。 */
  McpToolsDiscovered: "mcp/tools-discovered",
  /** 外部工具 schema 子集整形降级入账（T-230 U4 第三段；data:
   * serverId?/plugin?/tool/degradations[{tool,path,keyword,action}]）：
   * MCP/插件工具的 inputSchema/outputSchema 注册期映射进校验器
   * 子集时，每处语义降级（anyOf 取首支、format/not/未知关键字
   * 剥离、$ref 超限降无约束等）逐条落账——降级必留痕，不静默
   * 改写外部声明的校验语义。指纹仍按原始定义算，不受整形影响。 */
  McpSchemaSubset: "mcp/schema-subset",
  /** run 级 MCP 连接建成入账（T-170 链接器一期）：只记连接 id/名/端点 host/工具数，永不记凭据与完整 URL。 */
  McpRunConnected: "mcp/run-connected",
  /** run 级 MCP 连接失败入账（T-170 链接器一期）：只记连接 id/名/端点 host/失败分类，永不记凭据与错误正文。 */
  McpRunFailed: "mcp/run-failed",
  // —— 批 4（编程循环）追加：只增不改 ——
  /** 循环一步开始入账（步号/阶段/上下文规模）。 */
  LoopStep: "loop/step",
  /** 会话消息入账：循环历史的事件溯源真源（role/正文/工具调用形状）。 */
  LoopMessage: "loop/message",
  /** 上下文压缩入账：被压区间、保留锚点、摘要正文——回放据此复现压缩决策。 */
  LoopCondensed: "loop/condensed",
  /** 硬顶触发入账（money/calls/time/steps 之一，带当时计数与上限）。 */
  LoopCap: "loop/cap",
  /** 打转检测入账（rule/judge 两层，含证据与处置：干预或熔断）。 */
  LoopStall: "loop/stall",
  /** 影子 Git 检查点入账（检查点 id/影子提交/事件指针/文件数）。 */
  LoopCheckpoint: "loop/checkpoint",
  /** 回滚入账（模式 files/session/both、目标检查点、新会话 id）。 */
  LoopRollback: "loop/rollback",
  /** 缓存命中率跌落告警入账（前缀指纹/窗口命中率/跌幅）。 */
  LoopCacheAlert: "loop/cache-alert",
  /** 编辑准入入账（基准版本/得分/是否过线）与拒接入账。 */
  LoopAdmission: "loop/admission",
  /** 循环终局入账（completed/capped/stalled/refused/failed＋人话摘要）。 */
  LoopFinished: "loop/finished",
  // —— T-84 第二波批二（W2-02 成本预估/预留/熔断）追加：只增不改 ——
  /** 任务前成本预估入账（区间/依据/样本数/假定与诚实标注全文）。 */
  LoopBudgetEstimated: "loop/budget-estimated",
  /** 本 run 预留入账（额＋来源 confirmed/auto；熔断以此额为准）。 */
  LoopBudgetReserved: "loop/budget-reserved",
  /** 硬熔断入账（已花/预留/预估/触发边界/步号；终局随后以 failed＋
   * 原因码 budget-circuit-break 落 loop/finished，永不落 paused）。 */
  LoopBudgetBreak: "loop/budget-break",
  // —— T-84 第二波批三（W2-03 计划卡干跑预览）追加：只增不改 ——
  /** 计划卡生成入账（步数/外效步数/预估/生成花费/摘要；卡本体在协议面卡表）。 */
  LoopPlanProposed: "loop/plan-proposed",
  /** 计划卡编辑入账（新 version/步数/预估/摘要；旧批准不因编辑存续——批准后卡锁定）。 */
  LoopPlanEdited: "loop/plan-edited",
  /** 计划卡批准入账（version/摘要/批准者；批准绑摘要，执行快照与之不符不许启动）。 */
  LoopPlanApproved: "loop/plan-approved",
  /** 计划卡拒绝入账（version）。 */
  LoopPlanRejected: "loop/plan-rejected",
  /** 计划执行开始入账（run 内：planId/version/摘要/总步数/外效步数）。 */
  LoopPlanStarted: "loop/plan-started",
  /** 计划步消费入账（planId/stepId/序号：跑的即卡上所列的逐条凭据）。 */
  LoopPlanStep: "loop/plan-step",
  /** 卡外只读调用放行入账（planId/tool：不中止、不消费游标，计数入 plan 块）。 */
  LoopPlanOffscript: "loop/plan-offscript",
  /** 计划偏差响亮中止入账（kind/stepId/tool/code；终局随后以 failed＋
   * 原因码 plan-deviation 落 loop/finished）。 */
  LoopPlanDeviation: "loop/plan-deviation",
  // —— T-216（计划模式硬闸）追加：只增不改 ——
  /** 计划模式硬闸拒绝入账（tool：planOnly run 里非 read 工具在分发面被锁、未执行）。 */
  LoopPlanGate: "loop/plan-gate",
  // —— T-84 第二波批四（W2-04 需求盘问对齐）追加：只增不改 ——
  /** 盘问判据求值入账（needed/reasons/mode/s1Active/taskChars；信号
   * 路径另带 expectedUsd 与阈值原值——为什么问/为什么不问都可对账）。 */
  LoopInterviewGate: "loop/interview-gate",
  /** 盘问生成入账（interviewId/题数/分支集合/生成花费；记录本体在协议面记录表）。 */
  LoopInterviewStarted: "loop/interview-started",
  /** 盘问答复落账（answeredCount/skippedCount/answersDigest；覆盖重提再落一条）。 */
  LoopInterviewAnswered: "loop/interview-answered",
  /** 整场跳过留痕入账（questionCount；落于建卡之前，跳过决定先于建卡成败）。 */
  LoopInterviewSkipped: "loop/interview-skipped",
  /** 盘问交棒入账（planId/digest/answeredCount/skippedCount；只在建卡成功后落）。 */
  LoopInterviewCompleted: "loop/interview-completed",
  // —— T-84 第二波批五（W2-05 输出行为治理）追加：只增不改 ——
  /** 行为设置解析入账（verbosity/scopeLock/antiSycophancy/reviewTask/
   * templateVersion/explicit[]；行为已装时每 run 至多一条，未装不落；
   * 任一历史 run 的有效行为段可由此账＋模板版本精确重构）。 */
  LoopBehaviorApplied: "loop/behavior-applied",
  /** 行为提供者失败入账（reason；以未装继续——不拦 run、不静默）。 */
  LoopBehaviorFailed: "loop/behavior-failed",
  /** 范围扩围获批入账（unit/tool/approver?；单位入本 run 授予集）。 */
  LoopScopeGranted: "loop/scope-granted",
  /** 范围扩围被拒入账（unit/tool/reason：denied＝审批面拒、no-approver
   * ＝无审批者 fail-closed、approver-error＝审批者抛错按拒处理、
   * repeat-after-deny＝同 run 同 (unit, tool) 再犯短路直拒不重问）。 */
  LoopScopeDenied: "loop/scope-denied",
  // —— T-84 第二波批六（W2-06 提示词版本＋改前测评）追加：只增不改 ——
  /** 提示词版本创建入账（sourceId/seq/origin/contentHash；store 侧事件）。 */
  PromptVersionCreated: "prompt/version-created",
  /** 提示词版本测评入账（sourceId/seq/runId/score/canaryPassed/passed/subjectKind）。 */
  PromptVersionEval: "prompt/version-eval",
  /** 提示词版本激活入账（sourceId/seq/previousSeq/contentHash/previousContentHash）。 */
  PromptVersionActivated: "prompt/version-activated",
  /** 提示词版本激活被门拒绝入账（sourceId/seq/code/targetContentHash）。 */
  PromptActivationRefused: "prompt/activation-refused",
  /** 代码升级后基线文本重抽入账（sourceId/oldHash/newHash；基线以代码常量为真相源）。 */
  PromptBaselineSynced: "prompt/baseline-synced",
  /** 本 run 生效提示词链入账（assemblyDigest＋逐源 seq/contentHash；
   * 提供者在场时每 run 至多一条，未接线不落——W2-17 回放据此对位）。 */
  LoopPromptVersionsApplied: "loop/prompt-versions-applied",
  // —— 批 5（联动协议与前端壳）追加：只增不改 ——
  /** 人在回路中断打开入账（审批/补登录/敏感确认共用通道；载荷见 protocol 层）。 */
  ProtocolInterrupt: "protocol/interrupt",
  /** 中断裁决入账（人工裁决，或 deadline 到点自解——via=timeout，
   * approval 自解带 timeoutRejected 标记；含用户操作摘要位）。 */
  ProtocolResume: "protocol/resume",
  /** 【已退役，1.8.24 起不再发出】中断到期停住入账（2026-11-22 旧
   * 口径）：deadline 到点不落定、转 parked 停住等确认。2026-11-28
   * 改令「超时算拒绝」后到点直接经 resume 自解落定，本事件只留在
   * 词表里供历史日志读取兼容（事件词表只增不改），投影层不再消费。 */
  ProtocolInterruptParked: "protocol/interrupt-parked",
  /** 前端预测式状态写入入账（接受＝附 patch 全文，拒绝＝附原因；回放据此重建）。 */
  ProtocolStateWrite: "protocol/state-write",
  /** Fixed Schema 组件渲染请求入账（目录内组件＋已校验入参；目录外请求不入此账）。 */
  ProtocolRender: "protocol/render",
  // —— 批 5 修复批（真流式）追加：只增不改 ——
  /** 模型流式增量入账（step/kind/text）：投递侧信道——历史真源仍是 loop/message
   * 的一次性完整入账；本事件只供协议桥逐字翻译与审计，不参与历史折叠。 */
  LoopStreamDelta: "loop/stream-delta",
  // —— 批 6（浏览器卡与 viewer）追加：只增不改 ——
  /** 浏览器活动全量内容快照入账（卡面状态的单一事实源；投影据此折叠
   * /browsers 分区，协议桥据相邻两份生成 ACTIVITY_SNAPSHOT/DELTA；
   * 只含截图引用不含本体，URL 已打码）。 */
  BrowserActivity: "browser/activity",
  /** 浏览器会话生命周期入账（launched/closed/recycled/stopped/failed）。 */
  BrowserSession: "browser/session",
  /** 浏览器动作安全摘要入账（身体接续批，P-肢26：manager 咽喉
   * 点写，工具名/页面 origin/动作种类/计数——永不记输入正文、
   * 页面内容与凭据；统一轨迹带据此富化浏览器条目，与桌面
   * desktop/action、手机 phone/action 同纹路）。 */
  BrowserAction: "browser/action",
  /** 控制权转移入账（bot→user 接管、user→bot 交还，交还带用户操作摘要）。 */
  BrowserControl: "browser/control",
  /** 桌面控制权转移入账（身体 B3：bot→user 接管、user→bot 交还，
   * 与 BrowserControl 同纹路；data 只记 botId/方向/操作者）。 */
  DesktopControl: "desktop/control",
  /** 桌面动作摘要入账（身体 B3：MCP 执行落定钩子写，工具名/安全
   * 参数摘要/成败——永不记输入文本正文与剪贴板内容）。 */
  DesktopAction: "desktop/action",
  /** 执行验证裁决入账（身体 B3：验证器对桌面动作后状态的断言结
   * 果——expect 摘要/passed/证据摘要，供统一轨迹带挂靠）。 */
  ActionVerify: "action/verify",
  /** 保险库填表入账（只记凭据 ref＋登记域名＋结果，永不记凭据值）。 */
  BrowserLogin: "browser/login",
  /** viewer 一次性链接签发入账（只记 linkId＋token 哈希＋到期，
   * token 明文永不入日志——见批 6 威胁面 T-6-09）。 */
  BrowserViewerLink: "browser/viewer-link",
  // —— 身体 B5（手机操作＋长程）追加：只增不改 ——
  /** 手机动作生命周期入账（queued/claimed/result 三段同型，data.phase
   * 区分；只记动作种类与安全摘要——type 正文永不入账、只记长度，
   * tapText 只记长度＋指纹，照 B3 桌面动作审计纪律）。 */
  PhoneAction: "phone/action",
  /** 手机长程任务控制入账（已配对设备对活 run 的 pause/resume/
   * cancel；只记 deviceId/动作/目标会话，不记任何正文）。 */
  PhoneTaskControl: "phone/task-control",
  // —— 批 7（插件面最小集）追加：只增不改 ——
  /** 插件安装管线开始处理一个包入账（来源摘要，不含签名值）。 */
  PluginDiscovered: "plugin/discovered",
  /** 安装成功入账（data.record 为迁移后记录快照，store 据此重建投影）。 */
  PluginInstalled: "plugin/installed",
  /** 安装被拒入账（校验/验签/信任/状态原因码；被拒不落 store 记录）。 */
  PluginRejected: "plugin/rejected",
  /** 授权入账（授予集摘要＋相对旧集的 diff；只记名称集，永不记密钥值）。 */
  PluginGranted: "plugin/granted",
  /** 启用入账（贡献注册完成）。 */
  PluginEnabled: "plugin/enabled",
  /** 停用入账（贡献已全量摘除）。 */
  PluginDisabled: "plugin/disabled",
  /** 懒激活入账（首次调用真正建立运行时连接时）。 */
  PluginActivated: "plugin/activated",
  /** 更新挂起入账（提权待再确认；暂存包摘要＋diff）。 */
  PluginUpdateStaged: "plugin/update-staged",
  /** 更新裁决入账（accepted 时新版生效、授予按交集收敛；rejected 时回挂起前状态）。 */
  PluginUpdateResolved: "plugin/update-resolved",
  /** 冻结入账（同版本 manifest 哈希变化，未再审前不可启用）。 */
  PluginFrozen: "plugin/frozen",
  /** 再审通过入账（冻结解除，回到 verified，授予清零须重新授权）。 */
  PluginReviewed: "plugin/reviewed",
  /** 弃用入账（贡献摘除，记录保留）。 */
  PluginDeprecated: "plugin/deprecated",
  /** 卸载入账（墓碑快照：贡献清零、引用清零，审计保留）。 */
  PluginUninstalled: "plugin/uninstalled",
  /** 插件运行时调用入账（工具调用的端点面：宿主/耗时/结果码）。 */
  PluginInvoke: "plugin/invoke",
  /** 插件出网入账（事件投递/链接拉取/代调用等非工具面出网）。 */
  PluginEgress: "plugin/egress",
  /** 密钥使用入账（只记密钥名＋via＋目标域名，永不记值）。 */
  PluginSecretUse: "plugin/secret-use",
  /** 插件权限拒绝入账（未声明/未授予的工具/域名/密钥名尝试）。 */
  PluginPermissionDenied: "plugin/permission-denied",
  /** 事件订阅投递入账（事件类型＋结果；不含事件正文）。 */
  PluginEventDelivered: "plugin/event-delivered",
  /** 插件设置变更入账（记录快照随行）。 */
  PluginSettings: "plugin/settings",
  // —— 窄口批 A（托管面插件启用）追加：只增不改 ——
  /** 平台共享标记变更入账（记录快照随行；只有平台可标，HQ 可审计）。 */
  PluginShared: "plugin/shared",
  /** 付费权益断言落账（记录快照随行；快照内断言 sig 是审计证据，
   * 不经任何用户面流出，与 settings 快照同纪律）。 */
  PluginEntitlement: "plugin/entitlement",
  // —— 批 8（记忆薄层）追加：只增不改 ——
  /** 记忆块写入入账（只记 label/字数/来源种类，不记块正文）。 */
  MemoryBlockUpdated: "memory/block-updated",
  /** 记忆块超限处置入账（策略 consolidate/truncate＋被整合或截断的字数）。 */
  MemoryBlockOverflow: "memory/block-overflow",
  /** 事实对账变更入账（op add/update/invalidate/merge/note＋factId＋理由码；
   * 事实正文只在记忆库内，本账只记 id 与元数据，溯源链经记忆库 join）。 */
  MemoryFactChanged: "memory/fact-changed",
  /** 抽取-对账一轮入账（来源会话/候选数/采纳数/丢弃数/模型键）。 */
  MemoryExtracted: "memory/extracted",
  /** 召回组装入账（走哪几路、各路命中数、向量跳过数；不记召回正文）。 */
  MemoryRecalled: "memory/recalled",
  /** 定时整合一轮入账（合并数/索引清理数/画像是否刷新/模板）。 */
  MemoryConsolidated: "memory/consolidated",
  /** 记忆降级状态变迁入账（抽取开关/嵌入可用性变化；降级必须可见）。 */
  MemoryDegraded: "memory/degraded",
  // —— T-84 批 9（记忆准入/生命周期/冲突账本）追加：只增不改 ——
  /** 准入裁决入账（verdict/decidedBy/reasonCode/candidateDigest＋落库时
   * factId；只记摘要不记候选正文，被拒也留痕——防投毒无声）。 */
  MemoryAdmission: "memory/admission",
  /** 生命周期迁移入账（factId/from/to/actor/reasonCode；昇格拒绝也记）。 */
  MemoryLifecycle: "memory/lifecycle",
  /** 冲突账本变迁入账（conflictId/action/tier/factIds；不记事实正文）。 */
  MemoryConflict: "memory/conflict",
  // —— T-84 第二波批八（W2-08 睡眠记忆巩固）追加：只增不改 ——
  /** 睡眠巩固运行/回滚入账（action 分辨 run-finished/deferred/
   * entry-rolled-back/run-rolled-back/rollback-refused；只记 run/条目
   * id、计数与成本，不记事实/笔记正文——正文只在记忆库变更单内）。 */
  MemoryDreaming: "memory/dreaming",
  // —— T-84 第二波批十六（W2-16 文档解析入脑）追加：只增不改 ——
  /** 文档摄入入账（action: ingested/ingest-failed/deleted/read-denied
   * ＋documentId/format/engine/scope/pages/chunks/error；零正文零
   * 文件名——文件名只在 documents 登记表）。 */
  MemoryDocument: "memory/document",
  // —— T-84 第二波批二十一（W2-21 记忆可携带包）追加：只增不改 ——
  /** 记忆包导出/导入入账（action: export/import/import-dry-run＋
   * 各类计数与来源 bot 定位符；零事实/笔记/块正文——正文只在包
   * 文件与记忆库内）。 */
  MemoryPack: "memory/pack",
  // —— T-84 第二波批二十二（W2-22 跨宿主记忆蒸馏）追加：只增不改 ——
  /** 记忆镜像同步入账（action: sync/sync-dry-run＋R-SYNC 各类计数；
   * 零事实/笔记/块正文——正文只在镜像文件与记忆库内）。 */
  MemoryMirror: "memory/mirror",
  /** 记忆蒸馏入账（skill 名＋选源/收割/排除计数；零记忆正文）。 */
  MemoryDistill: "memory/distill",
  // —— T-84 第二波批十二（W2-12 画布共编）追加：只增不改 ——
  /** 画布打开注册入账（path/当时 hash：人工把既有工作区文件注册为本会话画布稿）。 */
  CanvasOpened: "canvas/opened",
  /** 画布人工保存入账（path/hash/prevHash/checkpointId：正文永不入账，
   * checkpointId 只来自本保存自己的快照、且在 loop/checkpoint 之后落账；
   * 快照失败时 checkpointId 为 null 并带 checkpointFailed 标记）。 */
  CanvasEdited: "canvas/edited",
  /** 画布 run 侧文件效果入账（path/hash/tool：file_write/file_edit 成功
   * 后的盘面登记；deleted 时 hash 为 null，rename 以 from/to 两笔成对）。 */
  CanvasUpdated: "canvas/updated",
  /** 画布冲突闸拦截入账（path/tool/humanHash：run 的写/删/改名因人工
   * 在本 run 期间的未见编辑被合成 denied，盘面未动）。 */
  CanvasConflict: "canvas/conflict",
  // —— T-84 第二波批十三（W2-13 上下文健康度与一键交接）追加：只增不改 ——
  /** 逐段组装计量入账（每 run 至多一条，首步组装点落：sources 逐段
   * chars/tokens＋totalTokens＋fingerprint＋assemblyDigest＋threshold；
   * 只记计量不记正文——健康度与 W2-15 归因的唯一组装账）。 */
  LoopContextAssembly: "loop/context-assembly",
  /** 历史逼近压缩线预警入账（level/ratio/historyTokens/threshold/step：
   * 只升档落账，70% 先响、100% 才切；恢复由 loop/condensed 自证）。 */
  LoopContextWarning: "loop/context-warning",
  /** 交接草稿生成入账（draftId/digest/instructionHash/summaryChars：
   * 只记元数据，摘要正文只在草稿表与最终种子里，不双写）。 */
  LoopHandoffPrepared: "loop/handoff-prepared",
  /** 交接落定谱系入账（双边：旧会话带 toSessionId＝封存判据出边；
   * 新会话带 fromSessionId＝入边，永不触发自身封存）。 */
  LoopHandoff: "loop/handoff",
  /** 交接草稿弃置入账（draftId）。 */
  LoopHandoffDiscarded: "loop/handoff-discarded",
  /** 封存会话 run 入口兜底拒绝入账（toSessionId：自动化/委派等不经
   * runs 端点的入口打进封存会话时落此审计并以 refused 收尾）。 */
  LoopSealedRefusal: "loop/sealed-refusal",
  // —— T-84 第二波批十四（W2-14 重复问答缓存层）追加：只增不改 ——
  /** 缓存命中服务入账（keyHash/answeredAt/ageMs/answerSessionSeq/
   * ttlMs：只记哈希与时刻，答正文只在同回合的 loop/message 与缓存
   * 存储里；成本账与回放台据此对位「这轮没花钱」的出处）。 */
  LoopCacheHit: "loop/cache-hit",
  /** 答入缓存入账（keyHash/answeredAt/ttlMs：源 run 的终答自此可被
   * 同作用域同指纹的后续首回合回放；回放面见 LoopCacheHit）。 */
  LoopCacheStored: "loop/cache-stored",
  /** 缓存提供者失败入账（phase＝lookup/record、reason：以未命中/
   * 未存继续——缓存是增强面，坏了不拦 run 也不静默）。 */
  LoopCacheFailed: "loop/cache-failed",
  // —— T-84 第二波批十七（W2-17 回放/复盘＋成本台）追加：只增不改 ——
  /** 异构复核注记入账（noteId/turnRunId/reviewerModel/verdict：
   * 正文事实源在 ReviewNoteStore，本事件只是审计索引——回放据
   * turnRunId 把注记挂回对应 turn（注记产生于 turn 结束之后，
   * 不在 turn 窗口内）。 */
  LoopReviewNote: "loop/review-note",
  // —— 批 9（Bot Work 运行时地基）追加：只增不改 ——
  /** Bot Work 运行时启动入账（名称/版本/姿态，系统会话用）。 */
  RuntimeStarted: "runtime/started",
  /** Bot Work 运行时停止入账（原因码/运行时长）。 */
  RuntimeStopped: "runtime/stopped",
  // —— 批 11（本地模型一等公民＋水位降级）追加：只增不改 ——
  /** 本地模型档位落定/切换入账（类别/自 rung/至 rung/原因/当时空闲比，
   * 系统会话用）：本地优先链的每一次降档都必须可见，不许静默换小模型。 */
  ModelTierChanged: "model/tier-changed",
  // —— 批 12（Bot Work 目标账本＋L0 飞轮接线）追加：只增不改 ——
  /** 目标声明入账（目标 id/标题/任务类型/子步清单，系统会话用）：目标
   * 账本的起点；账本状态不落独立字段文件，由本类事件从日志折叠推导。 */
  GoalDeclared: "goal/declared",
  /** 目标子步状态推进��账（子步 id/新状态/可选检查点 id 与备注）。 */
  GoalStep: "goal/step",
  /** 目标与检查点挂接入账（检查点 id，可选子步 id）：回滚点进目标账本。 */
  GoalCheckpoint: "goal/checkpoint",
  /** 目标结账入账（outcome completed/failed＋摘要）：目标账本的终局。 */
  GoalClosed: "goal/closed",
  /** 飞轮 L0 自检报告入账（产物 id/评估 run id/得分/裁决/失败归因，工作
   * 会话用）：自检与修正过程随轨迹留存；评估结果本体在 EvalStore。 */
  FlywheelSelfCheck: "flywheel/self-check",
  // —— 批 13（Bot Work 设备身份与配对连入）追加：只增不改 ——
  /** 设备配对完成入账（设备 id/名称/公钥/指纹，系统会话用）：设备名册
   * 的入册事实；名册状态由本类事件从日志折叠推导，私钥永不入日志。 */
  DevicePaired: "device/paired",
  /** 设备吊销入账（设备 id/原因，系统会话用）：吊销即时失效——通道
   * 每次请求都查折叠后的当前状态，无缓存窗口。 */
  DeviceRevoked: "device/revoked",
  // —— 批 14（Bot Work 连通收口：端到端加密＋路径明示）追加：只增不改 ——
  /** 连通路径切换入账（data: from/to/reason，系统会话用）：直连↔中继
   * 等连通路径切换必须对用户明示、不许静默换路——切换事实入账可查，
   * 客户端据此向用户展示当前走的哪条路与为何切换。 */
  LinkPathChanged: "link/path-changed",
  /** 异步队列入队入账（data: queueDepth）：实时路径不可达时消息转入
   * 异步队列的事实与入队当时队列深度——排队是降级，必须可见。 */
  LinkAsyncQueued: "link/async-queued",
  /** 异步队列投递完成入账（data: count）：积压消息实际送达的条数——
   * 与入队账对位，队列是否真在排空据此可查。 */
  LinkAsyncDelivered: "link/async-delivered",
  // —— 批 15（Bot Work 签名更新链与版本线）追加：只增不改 ——
  /** 更新包应用成功入账（data: from/to/signatureSkipped，系统会话
   * 用）：整包验签通过并落盘、当前指针切到新版的事实——新版尚待下次
   * 以该版本启动确认，未确认前 recover 会回滚。 */
  UpdateApplied: "update/applied",
  /** 更新包被拒入账（data: version?/code/reason，系统会话用）：验签/
   * 内容/版本/灰度环任一校验不过即拒装，原因码对位（signer-untrusted/
   * signature-invalid/signature-missing/version-rollback/content-
   * mismatch/ring-not-targeted 等）；被拒不移动当前指针、零落盘副作用。 */
  UpdateRejected: "update/rejected",
  /** 更新回滚入账（data: from/to/reason，系统会话用）：
   * 已应用的新版未获启动确认（reason "unconfirmed-restart"）或显式
   * rollback 时，当前指针退回上一可用版的事实——回滚必须可见。 */
  UpdateRolledBack: "update/rolled-back",
  /** 版本线抬升入账（data: floor/previousFloor，系统会话用）：随更新
   * 包下发的最低版本线生效的事实；版本线只升不降，独立于指针回滚。 */
  UpdateFloorUpdated: "update/floor-updated",
  /** 低于版本线入账（data: running/floor/mode/restricted，系统会话
   * 用）：启动判定正在运行的版本低于版本线——enforce 姿态 restricted
   * 为 true（受限模式），advisory 只告警不拦（restricted 为 false）；
   * 两种口径都入账，受限与否不许静默。 */
  UpdateRestricted: "update/restricted",
  /** 受限模式执行拦截入账（data: surface/running/floor，系统会话
   * 用；T-84 批四十三追加，只增不改）：restricted 为真时执行点真拒
   * 的事实——surface 标明被拒面（relay-agent＝中继入池、其余执行
   * 面同形追加），与 update/restricted 的「判定」账成对：判定在
   * 启动、拦截在每次真拒，防「判了没拦」两张皮。 */
  UpdateExecutionBlocked: "update/execution-blocked",
  // —— SA 迁移批（2026-11-11）追加：只增不改 ——
  /** bot 名册创建入账（data: botId/name/persona/engine?/providerId?/
   * model?/workspaceDir?，系统会话用）：BotRegistry 的单一事实源。 */
  BotCreated: "bot/created",
  /** bot 名册变更入账（data: botId/patch，系统会话用）：patch 只含
   * 被改字段（name/persona/engine/providerId/model/workspaceDir）。 */
  BotUpdated: "bot/updated",
  /** bot 名册移除入账（data: botId，系统会话用）：软删——记录保留
   * 并标 removed，名册默认清单不再列出，审计可回溯。 */
  BotRemoved: "bot/removed",
  /** 意图结构化入账（data: kind/understanding/task，run 会话用）：
   * 「思考与行动」呈现的「我的理解：…」一行取自此事件。批四十四
   * 数据只增：scene/tier（场景与边界分级）、reference/
   * referenceAmbiguous（指代绑定留痕）、voidedConstraints（改口
   * 作废约束）、habitsApplied（本轮套用习惯）、clarify（C 档
   * 回问）；kind 新增 "light"（闲聊轻理解：无 understanding/task，
   * 呈现层不产生意图行）。 */
  IntentStructured: "intent/structured",
  /** 意图结构化降级入账（data: reason）：结构化失败自动退回原始
   * 输入继续回合——降级必须可见，不许静默。 */
  IntentDegraded: "intent/degraded",
  // —— T-29 视频核销补落（2026-11-11）追加：只增不改 ——
  /** 图片输入模式处置入账（data: mode/outcome/refCount）：本轮图片
   * 以何种形态到达模型（inline/described/described+inline/
   * mention-only）与 vision-first 降级回 inline 的事实——模型实际
   * 看到了什么必须可查，降级不许静默。 */
  LoopImageInput: "loop/image-input",
  /** 视觉路由决策入账（视觉路由批，2026-11-21；data: profileMode/
   * effectiveMode/reason/capability/capabilityRaw/bridgeReady/
   * modelKey）：带图 run 的生效图片模式由何而来——档案策略决策
   * （runtime/vision-routing 决策表）或 run 显式选项（reason=
   * explicit-run-option 的精简形）。与 loop/image-input（组装处置）
   * 及 vision/evidence（取证账）三账互证：决策→取证→组装全链可查。
   * 生产装配恒注入 resolver，故生产带图 run 应恒有本事件；缺失即
   * resolver 故障信号。 */
  LoopVisionRoute: "loop/vision-route",
  /** run 取消入账（data: via）：取消请求被接受的事实；终局本身由
   * loop/finished 以 status "cancelled" 落账（T-32 G-7）。 */
  LoopCancelRequested: "loop/cancel-requested",
  // —— T-84 批四（2026-11-18）追加：只增不改 ——
  /** run 暂停请求入账（data: runId）：协议面受理暂停的事实（与
   * cancel-requested 同纪律，只入审计、不透传协议面）；暂停真正
   * 生效由 loop/paused 落账——请求受理≠已暂停，消费方不许混。 */
  LoopPauseRequested: "loop/pause-requested",
  /** run 恢复请求入账（data: runId）：协议面受理恢复的事实。 */
  LoopResumeRequested: "loop/resume-requested",
  /** run 已暂停入账（data: step）：循环在步/工具边界真正停住的
   * 事实——自此到 loop/resumed 之间不产生新步、不分发新工具。 */
  LoopPaused: "loop/paused",
  /** run 已恢复入账（data: step/pausedMs）：循环离开暂停点续跑；
   * pausedMs 为本次暂停时长（时长硬顶按活跃时长计，见循环）。 */
  LoopResumed: "loop/resumed",
  // —— T-31 实现批（2026-11-11）追加：只增不改 ——
  /** 疑似掩盖型失败入账（data: vendor/track/model/keyRef/finishReason/
   * textChars/toolCalls/hadTools，网关结算面）：云端 200＋正文＋
   * usage 全 0——上游拒收后拿罐头文本冒充成功（T-31 F9 实测形态），
   * 不许静默当成功入账，必须有独立可查的告警事实。 */
  GatewaySuspectMaskedFailure: "gateway/suspect-masked-failure",
  /** MCP 代际探测入账（data: serverId/era/via，tools 面）：auto 探测
   * 的结果（probe＝实测、cache＝进程内缓存命中、config＝显式配置）
   * 是排障事实，失败不静默降级——回落 legacy 只发生在收到明确的
   * 版本/方法错误时，且同样入账（T-31 F2 / D1-1）。 */
  McpEraProbed: "mcp/era-probed",
  /** MCP MRTR 采样类要求拒绝入账（data: serverId/tool/requests，
   * tools 面）：modern 代服务端无权借道要我方代发模型调用，收到
   * 一律拒绝（T-31 F2 / D1-1 语义隔离纪律）。 */
  McpMrtrRefused: "mcp/mrtr-refused",
  /** MCP MRTR 补输入要求入账（data: serverId/tool/requests，tools
   * 面）：补输入走独立人机通道，绝不复用 approve 裁决；本次调用
   * 不执行、不扩参数（T-31 F2 / D1-1 语义隔离纪律）。 */
  McpInputRequired: "mcp/input-required",
  McpTaskCreated: "mcp/task-created",
  McpTaskTransition: "mcp/task-transition",
  McpTaskInputRequired: "mcp/task-input-required",
  McpElicitationCreated: "mcp/elicitation-created",
  McpElicitationRefused: "mcp/elicitation-refused",
  // —— T-33 剩余面批（2026-11-12）追加：只增不改 ——
  /** 附件消费入账（data: items[{uploadId/name/disposition/outcome}]，
   * run 会话用）：一轮 run 对 upload: 引用行的实际消费结果——文本
   * 读回拼入、图片转内联、只存不读的诚实注记、引用未解析——模型
   * 实际拿到了什么必须可查，消费失败不许静默吞（T-33 N2）。 */
  UploadsConsumed: "uploads/consumed",
  // —— 工作区持久存文件批（2026-11-23）追加：只增不改 ——
  /** 持久文件存入入账（data: path/name/size/reused/actor 摘要，
   * "workspace" 系统会话用）：文件页持久通道落盘一笔一条，与
   * uploads/consumed 同风格可查；暂存通道不发本事件（两通道分账）。 */
  WorkspaceFileStored: "workspace/file-stored",
  /** 持久文件删除入账（data: path/size/actor 摘要，"workspace" 会话用）。 */
  WorkspaceFileDeleted: "workspace/file-deleted",
  // —— T-37 情绪插件批（2026-11-12）追加：只增不改 ——
  /** 情绪状态变更入账（data: botId/before/after/trigger/delta/snapshot，
   * emotion 专用会话用）：per-bot 情绪状态的审计主体；投影文件据此
   * 可重建（快照随行），衰减是时间的纯函数不单独入账。 */
  EmotionChanged: "emotion/changed",
  /** 罢工开始入账（data: botId/valence/triggers/snapshot，emotion 会话用）。 */
  EmotionStrikeStarted: "emotion/strike-started",
  /** 罢工结束入账（data: botId/reason/since/durationMs/snapshot，emotion 会话用）。 */
  EmotionStrikeEnded: "emotion/strike-ended",
  /** 罢工期间自动化回合照常执行入账（data: botId/source，emotion 会话用）：
   * 静默不执行是事故，绕行必须可见（设计边 E-3）。 */
  EmotionStrikeBypassed: "emotion/strike-bypassed",
  /** 一键重置入账（data: botId/snapshot，emotion 会话用）：用户自己的
   * 重置也留痕，不许静默重置。 */
  EmotionReset: "emotion/reset",
  /** 设置越界钳制入账（data: botId/key/raw/used，emotion 会话用）：
   * manifest 设置只有类型校验、值域由引擎钳制，钳制不许静默。 */
  EmotionSettingsClamped: "emotion/settings-clamped",
  /** 情绪层降级入账（data: reason，run 会话用）：提供者故障时回合
   * 照常继续，降级必须可见（与 intent/degraded 同纪律）。 */
  EmotionDegraded: "emotion/degraded",
  /** 情绪呈现入账（data: kind/label/moodScore/view，run 会话用）：
   * 「思考与行动」流的心情行与 STATE /emotion 分区的共同输入——
   * 标签变化与进出罢工时由引擎写入当前 run 会话。 */
  EmotionPresentation: "emotion/presentation",
  // —— T-84 工作批二（审批完整性）追加：只增不改 ——
  /** 审批纠正记录入账（data: approvalId/callId/tool/kind/reason/
   * originalArgsDigest/editedArgsDigest?/editedFields?/approver）：
   * reject-with-reason 与 edit 两类纠正的规范化单一事件（规格稿
   * §6.2）——拒绝率审计与策略修订提议的派生源，散记的
   * tool/approval 不再是唯一出处。 */
  ApprovalCorrection: "approval/correction",
  /** 待批截止提醒入账（data: interruptId/kind/threshold/remainingMs）：
   * 待批 TTL 走过 50%/90% 时各一条（规格稿 §4-3），供呈现面提醒；
   * 到点自解落定（超时算拒绝，2026-11-28 口径），落定后停报。 */
  ApprovalReminder: "approval/reminder",
  /** 审批身份注记入账（data: interruptId/claimedApprover/
   * injectedApprover）：resume 请求体自报 approver 与服务端注入
   * 身份不一致时落一条——自报值被丢弃的事实必须可审计（规格稿
   * §3.2-2），自报值本身永不落入裁决记录。 */
  ApprovalIdentityNote: "approval/identity-note",
  // —— T-84 工作批六（挣得的自治）追加：只增不改 ——
  /** 信任提议入账（data: proposal/decidedBy?/reason?，保留分片
   * sys.trust）：资格达成由系统生成 pending 提议，人的裁决
   * （granted/denied）与状态流转（expired/superseded）同事件追加
   * ——提议只是提议，档位变化只认 TrustGrant＋TrustTransition。 */
  TrustProposal: "trust/proposal",
  /** 信任授予入账（data: grant，或 rejected:true 的校验拒绝审计
   * 注记）：晋升的唯一落账形态，grantedBy 只由协议层以已认证
   * 身份注入 decideProposal 的参数产生，载荷自报不算数。 */
  TrustGrant: "trust/grant",
  /** 信任迁移入账（data: transition）：授予/降级/冻结/解冻/作废
   * 的全量序——自动收紧（incident 降级、unknown 冻结）与人工
   * 通道共用此事件，档位状态由本事件与 TrustGrant 折叠派生。 */
  TrustTransition: "trust/transition",
  /** 事后回标入账（data: key/scope/callId/by/reason?，保留分片
   * sys.trust）：人对已执行动作标「做错了」——只落事实，降级由
   * 信任服务的反应规则统一落 TrustTransition。 */
  TrustReversion: "trust/reversion",
  // —— T-84 工作批七（无人值守装配）追加：只增不改 ——
  /** 运行装配清单入账（data: AssemblyManifest，run 会话用）：每次
   * 运行装配完成时落一份——mode/改写清单/准入剔除/分级声明/策略
   * 预置，事后审计与复盘以此重建「这次运行被改了什么」（U-11）。
   * mode 的唯一事实源在运行（本事件），队列条目与审批日志行只
   * 派生携带同名字段 mode（U-1 合流）。 */
  RunAssembled: "run/assembled",
  /** 请求到达入账（T-147 观测点，data: runId/receivedAtMs）：协议面
   * 受理 run 请求的第一时间落账，恒在 run/assembled 之前——使
   * 「站点→框架」一段将来可计时（此前事件账从 run/assembled 起
   * 记，页面体感与框架 wall 之间的残差无从归因）。纯打点：不改
   * 任何受理/执行行为。 */
  RunReceived: "run/received",
  /** 悬挂票据断言入账（data: phase/callIds/disposition，run 会话
   * 用）：无人值守运行收尾时名下仍有 pending 票据（U-7 断言失
   * 败），或重启恢复时把无人值守运行的遗留票据直接落 deny——
   * 处置事实必须可审计，不许静默吞掉。 */
  RunHangingTickets: "run/hanging-tickets",
  // —— T-84 工作批八（审批后续）追加：只增不改 ——
  /** 审批精确名单变更入账（data: action/rule|ruleId/by?，保留分片
   * sys.approval-list）：G-58 的逐工具/逐站点 allow/block 名单的
   * 单一事实源——名单状态由本事件流折叠派生，变更全程可回放；
   * 名单是用户/装配侧的输入面，不是框架自改策略的通道。 */
  ApprovalListChanged: "approval/list-changed",
  /** 分派血缘登记入账（data: orderId/parentSessionId/rootSessionId/userId?，保留分片 sys.dispatch-lineage）：子 run 启动前先写后派，recover 重建内存根键映射。 */
  DispatchLineage: "dispatch/lineage",
  /** 分派血缘登记被拒入账（data: orderId/parentSessionId/rootSessionId?/userId?/reason）：同源/单调继承校验不过时落审计、不登记、不派发。 */
  DispatchLineageRejected: "dispatch/lineage-rejected",
  /** N-8 类级任务授权变更入账（data: action/requestedScope/landedScope/rootSessionId/rootRunId/tool?/by?）：只作审计——授权本体只在内存，recover 不重建（重启即失效）。 */
  TaskClassGrantChanged: "approval/task-class-grant",
  /** 审批预审标注入账（data: callId/tool/scope/advice/reasons/
   * basis/summaryDigest，run 会话用）：G-57 的确定性预审在开票前
   * 对审批卡给出的建议标注——只是标注，永不构成放行依据；本账
   * 供事后与人工裁决对位量预审误判率（派生面在 protocol/audit.ts）。 */
  ApprovalPreReview: "approval/pre-review",
  // —— T-84 工作批十一（技能/插件面）追加：只增不改 ——
  /** 插件导入钉定值变更入账（data: plugin/from/to/via）：G-63 余项
   * ②的导入侧钉源——插件记录上的源 commit 钉定值只许经重装/显式
   * 更新变更，变更事实必须入账可审计；后续拉取与钉定值不一致的
   * 告警走 InstallOutcome.warnings 与本事件，不许静默跟随新 commit。 */
  PluginSourcePinChanged: "plugin/source-pin-changed",
  // —— AI 自装插件批（2026-11-21）追加：只增不改 ——
  /** 市场动作审计入账（data: action/plugin/version/signer/manifestHash/
   * via/gate，触发会话用）：Agent 经市场工具的每次自装/审批装/被闸
   * 分流/卸载留痕——id/版本/签名者/bundle 哈希（manifestHash）/触发
   * 会话（事件 sessionId＋actor）齐全；归属面按本事件流折叠派生，
   * 不另建归属表。插件管线自身的 plugin/* 事件仍走 PLUGIN_SESSION，
   * 本事件是市场工具层的归属与策略账，两账互补不互替。 */
  PluginMarketAction: "plugin/market-action",
  // —— T-84 工作批十六（MCP 后续）追加：只增不改 ——
  /** 工具出参被护栏裁决拒绝入账（data: callId/tool/guardrail/tier/
   * verdictState:"rejected"/reason?/retainedReplayMetadata，run 会话
   * 用）：K-20 余项的 tripwire 态——裁决已知（拒绝），原文已换占位、
   * 不进历史/记忆；重放必需的元数据（函数参数）保留并在此打标明示
   * （RB-02 成对净化），保留范围以本事件为审计出处。 */
  ToolOutputWithheld: "tool/output-withheld",
  /** 工具出参护栏自身故障入账（data: callId/tool/guardrail/tier/
   * verdictState:"unknown"/error，run 会话用）：K-20 余项的异常态
   * ——校验器抛错＝没有裁决，与拒绝态严格分开：被裁对象按未知态
   * 保留（不净化、不丢弃）、响亮报错等真裁决（RB-01 裁决态分立；
   * 语义按 OpenAI Python 版文档自建，JS 版未载此落盘口径）。 */
  ToolOutputGuardrailError: "tool/output-guardrail-error",
  /** 工具运行级失败轨迹标记入账（data: callId/tool/exitCode/signal/
   * timedOut/memoryExceeded，run 会话用）：H2-07 轨迹完整性——执行
   * 载体以退出码非零/超时/信号/内存超限收尾时，先在轨迹落本标记
   * 再供下游（法官/打转检测/编辑者）消费，不许靠解析输出正文的
   * 页脚才知道失败（上游 #122 教训）。本事件在 tool/result 之前落。 */
  ToolRunError: "tool/run-error",
  /** MCP 工具定义变更处置入账（data: serverId/added/removed/changed/
   * fingerprint/previousFingerprint/posture/invalidatedApprovals/
   * trustTransitions，system 会话用）：R-1 双面作废的审计主体——
   * 定义哈希 diff 触发、装配层同点调信任作废与审批作废；治理轨
   * 作废重出、自由轨静默刷新，两轨处置差异在本事件可查。 */
  ToolsDefinitionsChanged: "tools/definitions-changed",
  /** MCP 工具清单刷新失败入账（data: serverId/error，system 会话
   * 用）：FM-05 刷新失败政策——保留旧表（注册表不动）、变更只在
   * 成功 diff 后生效；失败必须可见，不许静默沿用旧表装作无事。 */
  McpToolsRefreshFailed: "mcp/tools-refresh-failed",
  /** 交接被白名单拒绝入账（data: fromBotId?/targetBotId/error，
   * system 会话用）：K-21 交接表查不过的软失败——模型侧收到回串
   * 自纠，本事件是装配侧的审计出处（谁想把活交给谁、为何被拒）。 */
  HandoffRejected: "dispatch/handoff-rejected",
  /** 链闸拒绝入账（data: gate/targetBotId/rootScope/detail，
   * system 会话用，AGT-2D）：深度/环/预算三闸任一拦下的审计
   * 出处——与 HandoffRejected 同级，闸的判定只在 TeamDispatcher
   * 受理段，本事件只是装配侧留痕。 */
  ChainRejected: "dispatch/chain-rejected",
  /** 委派终局回填入账（data: taskId/targetBotId/status/summary?/
   * error?，父会话用，AGT-2D）：异步委派落终局时追进父会话账，
   * 父会话后续 run 经历史回灌能看见委派结果（设计 §3.3 终局
   * 回填）；同步委派的结果本就在父 run 的工具结果里，不重复落。 */
  DelegationFinal: "dispatch/delegation-final",
  /** 外部 agent 注册表变更入账（data: action/ref/name?/cardDigest?/
   * refreshOk?，system 会话用，A2A 出站协作批）：登记/改址/停用/
   * 删除/卡片刷新的审计出处——只记 ref 与卡面摘要哈希；凭据引
   * 用、卡面正文、令牌值永不入账（凭据纪律）。 */
  ExternalAgentChanged: "dispatch/external-agent-changed",
  /** 跨 bot 取用完成/失败入账（data: callId/stage/fromBotId/
   * targetBotId/scope/path?/bytes/truncated/code?，发起会话用）：
   * peer_fetch 的专用审计程——发起程＝tool/invoke＋protocol/
   * interrupt、裁决程＝tool/approval（同 callId 串联），本事件记
   * 执行程的完整字段（谁取谁的什么、字节量级、是否截断）；审批
   * 被拒时执行器不运行、本事件不落，拒绝事实以 tool/approval
   * 的 deny 行为准。 */
  PeerFetch: "peer/fetch",
  /** 五官调用入账（data: tool/source?/kept?/status?/chars?/backend?，
   * 发起会话用，五官一期 2026-11-28）：眼睛六工具与 speak 的专用
   * 审计程——「看不逐次弹卡／说不逐次弹卡」两具名政策的治理落在
   * 源头授权＋本留痕，不落在逐次卡上；本事件是其审计出处。图
   * 像字节与音频字节永不入账（只记量级与结论）。 */
  SensesEye: "senses/eye",
  SensesSpeak: "senses/speak",
  /** 五官授权账变更入账（data: kind/source?/group?，发起会话或
   * "senses" 系统会话用，五官二期 2026-11-29）：敏感源启用
   * grant 与敏感帧入群 grant 的授予/撤销逐次留痕——grant 账本
   * 本身只存现行有效行，历史事实以本事件为准（senses-grants
   * 的 onChange 装配落点）。 */
  SensesGrant: "senses/grant",
  /** 五官高级后端计费入账（data: backend/utteranceId/chars/
   * credits/creditsPer1000Chars，发起方会话用，五官二期
   * 2026-11-29，B3 定版）：slot/plugin 档合成按字符折积分算
   * 调用方的唯一落账面；builtin 恒免费不产生本事件。 */
  SensesSpeakBilling: "senses/speak-billing",
  /** 五官看护留痕（data: kind/subscriptionId/botId/sourceId/
   * detail?，"senses" 系统会话用，五官二期 2026-11-29）：订
   * 阅到期解绑、投递失败、预算预警的服务端留痕面——投递成
   * 功本身在被投递会话的 run 轨迹里，本事件只记异常与终局。 */
  SensesWatch: "senses/watch",
  // —— T-84 工作批十七（C-24 槽位表试点）追加：只增不改 ——
  /** 槽位表写入入账（data: source/writes[{group/key/applied/version/
   * reason?/currentVersion?}]，run 会话用）：槽位是会话状态的权威
   * 副本，每次结构化写入（intent 合流/文件工具）与版本拒绝都在此
   * 留痕——旧版本写入被拒不是静默失败（r4 先决条件 3 的留痕口）。 */
  LoopSlotUpdated: "loop/slot-updated",
  // —— T-84 工作批二十三（R-2 技能真实现）追加：只增不改 ——
  /** 技能触发判定逐次入账（data: skillName/query/runIndex/triggered/
   * rule/matchedPhrases/matchedTokens/queryTokens，"skill-trigger-evals"
   * 会话用）：确定性判定面（skills/trigger-judge.ts）的审计主体——
   * 触发层不用模型判定，每次判定的理由（命中短语/词元与所用规则）
   * 在此可查，触发评测的结论可据此逐条复算，不许只剩一个布尔。 */
  SkillTriggerDecision: "skill/trigger-decision",
  // —— T-84 工作批二十四（R-3 钉源周期复核）追加：只增不改 ——
  /** 钉源周期复核发现入账（data: kind/id/status/pinnedCommit/
   * seenCommit?/source/detail，"system" 会话用）：批十一只交付了
   * 钉源的比对判定面，周期重拉的调度在批二十四补齐——复核见到
   * 的 commit 与钉定值不一致（changed）、或重拉未携带 commit
   * （unpinned-fetch）、或重拉本身失败（fetch-failed）都必须在
   * 此留痕，不许静默换源、也不许静默吞掉复核失败。钉本身永不
   * 被复核移动（移动纪律仍归批十一的安装/更新路径）。 */
  SourcePinRecheckFinding: "source-pin/recheck-finding",
  /** OpenRouter 对账漂移入账（data: keyId/kind/detail/upstream/
   * local?，"system" 会话用）：批二十对账器在批二十四接入生产
   * 调度后的告警主体——漂移规则仍只留批二十定下的两条机械规
   * 则，本事件只是其装配侧留痕面。 */
  OpenRouterDrift: "access/openrouter-drift",
  // —— T-84 工作批二十七（领域包数据面）追加：只增不改 ——
  /** 领域包导入落册入账（data: package/created/version/record 摘要，
   * "packages" 会话用）：包数据面的导入事实——首装与卸载后重装都在此
   * 留痕；成员技能的入册另走技能面自身事件，本事件只记包级摘要。 */
  PackageImported: "package/imported",
  /** 领域包拒收入账（data: package/code/issues 摘要）：清单校验、双登记
   * 不变量、配置面越面、版本降级等一切整包拒收都在此留痕——静默丢弃与
   * 部分导入同罪，拒收必须响亮且可审计。 */
  PackageRejected: "package/rejected",
  /** 领域包更新挂起入账（data: package/fromVersion/toVersion/sameVersion/
   * driftedMembers）：同版异指纹或高版导入不直接替换，先挂起待人确认；
   * driftedMembers 是成员 contentHash 三方比对定位出的漂移成员名单。 */
  PackageUpdateStaged: "package/update-staged",
  /** 领域包更新裁决入账（data: package/accepted + 版本对）：接受＝整包
   * 原子替换生效并按钉移动纪律移钉；拒绝＝挂起丢弃、现行包分毫不动。 */
  PackageUpdateResolved: "package/update-resolved",
  /** 领域包卸载入账（data: package）：按 D-5＝A 只置卸载态＋成员指派
   * 停用，成员技能记录保留为 draft 归包名下、不级联删——本事件是该
   * 状态跃迁的审计锚点。 */
  PackageUninstalled: "package/uninstalled",
  /** 领域包对某 Bot 启用入账（data: package/bot）：启用闸（D-3 注入
   * 上限＋成员技能原闸顺序）全过后才落此事件，成员指派随之生效。 */
  PackageEnabled: "package/enabled",
  /** 领域包对某 Bot 停用入账（data: package/bot）：成员指派随之停用；
   * 包记录与成员技能本身不动。 */
  PackageDisabled: "package/disabled",
  /** 领域包钉源移动入账（data: package/from/to/via）：钉只许被「内容真的
   * 换了」的显式重导入或被接受的更新移动，移动必在此留痕＋显式告警；
   * via 记移动路径（import/update），to 为 null 表示钉被丢弃。 */
  PackageSourcePinChanged: "package/source-pin-changed",
  // —— T-84 工作批二十八（领域包注入面）追加：只增不改 ——
  /** 领域包常驻层注入入账（data: package/bot/reason/chars）：常驻块在
   * 逻辑触发点（session-start＝该会话首个 run／post-compaction＝压缩
   * 实际裁剪后的组装）随快照落账——每步重渲染是机制，applied 只按
   * 触发汇总（D-8＝A），不逐步刷屏。chars 为含框架块头的渲染字符数。 */
  PackageResidentInjected: "package/resident-injected",
  /** 领域包轮次注入入账（data: package/bot/chars）：每 run 一条汇总
   * （D-8＝A）——轮次块在 run 开始取一次注册快照，run 内逐步复用
   * 同一文本，applied 只在 run 级落账。 */
  PackageTurnInjected: "package/turn-injected",
  /** 领域包注入失败入账（data: package/bot/point/reason）：逐条落
   * （D-8＝A）——渲染/组装失败与总量上限溢出停注都在此现形；失败
   * 只缺席该包该点，run 不停，但绝不静默。 */
  PackageInjectionFailed: "package/injection-failed",
  /** 领域包注入挂起入账（data: package/bot/points）：包有待确认更新
   * 挂起时其注入自动挂起（注入出去的必须是已确认的同一份字节，
   * 与确认键同一 TOCTOU 纪律）；挂起期该包两个注入点均无注入，
   * 更新裁决落定后下一 run 起恢复或换新。 */
  PackageInjectionSuspended: "package/injection-suspended",
  // —— T-84 工作批四十二（G-04 生效档案接进真实 run）追加：只增不改 ——
  /** 生效档案生成参数应用于本 run 入账（data: bot/temperature?/topP?/
   * maxOutputTokens?/reasoningEffort?/packageAppliedPaths）：run 开始
   * 解析一次（包面 4 默认＋Bot 自有档案的合成结果），实际带进引擎
   * 请求的参数逐项在此留痕——档案说了算要有账可查，不许只在请求
   * 里静默生效。packageAppliedPaths 为其中来自包默认的叶路径。 */
  LoopProfileApplied: "loop/profile-applied",
  /** 生效档案解析失败入账（data: bot/reason）：提供者抛错时以无
   * 参数继续本 run（档案是增强面、永不拦 run，与包注入失败同一
   * 纪律），失败不许静默。 */
  LoopProfileFailed: "loop/profile-failed",
  // —— T-231 B2（模型弹层思考强度）追加：只增不改 ——
  /** run 级思考强度档应用于本 run 入账（data: effort/source）：
   * 用户在模型弹层选的统一档（off/light/medium/high/max）随
   * run 下发、逐请求进引擎参数——选了哪档要有账可查（与档案
   * reasoningEffort 的 loop/profile-applied 分账：本事件只记
   * run 级显式指定，precedence 恒压档案）。缺席不落事件。 */
  LoopEffortApplied: "loop/effort-applied",
  // —— T-84 特色批六（项目/知识库空间）追加：只增不改 ——
  /** 项目上下文注入入账（data: project/materialsIncluded/
   * materialsTrimmed/truncated/filesUnavailable/chars）：run 开始
   * 按会话归属取一次项目快照，块进组装动态区末位（不入指纹、
   * 不入历史）；账目只记份数与字符数——资料正文永不进事件。裁
   * 剪（超预算跳过/截断）全部在此现形，不许静默截断。 */
  ProjectContextApplied: "project/context-applied",
  /** 项目上下文提供者失败入账（data: reason）：提供者抛错时以
   * 无项目上下文继续本 run（项目是增强面、永不拦 run，与包注
   * 入/档案失败同一纪律），失败不许静默。 */
  ProjectContextFailed: "project/context-failed",
  // —— T-84 特色批八（深度研究模式 P-肢01）追加：只增不改 ——
  /** 研究开始入账（data: maxSearches/maxFetches/questionChars）：
   * run 起点台账 begin 成功后由循环落——问题正文不进事件，只记
   * 上限与字符数（与 project/context-applied 同账目纪律）。 */
  ResearchStarted: "research/started",
  /** 研究 hooks 失败入账（data: reason）：begin 抛错时以无研究
   * 协议块继续本 run（研究是增强面、永不拦 run），失败不许静默。 */
  ResearchFailed: "research/failed",
  /** 来源钉入账（data: index/url/finalUrl/title/contentHash/
   * updated）：web_fetch 真抓成功后由台账经 sink 落——只记出处
   * 与内容 hash，正文永不进事件；报告引用对位以钉表为准。 */
  ResearchSourcePinned: "research/source-pinned",
  /** 预算触顶入账（data: kind/limit）：检索/取证闸首次判定触顶
   * 时由台账落，每 run 每 kind 只落一条（每次触顶调用本身回
   * ToolError 给模型，不靠事件刷屏）。 */
  ResearchCapReached: "research/cap-reached",
  /** 报告落盘入账（data: path/pins）：research_report 校验通过
   * 并写盘成功后由台账落——路径与钉数，报告正文不进事件。 */
  ResearchReportSaved: "research/report-saved",
  /** 研究收尾入账（data: searches/fetches/pins/capped/reportPath?/
   * reportMissing）：循环 finish 内 end 台账后落——模型未提交
   * 报告即收尾时 reportMissing=true 如实现形，不假装完成。 */
  ResearchFinished: "research/finished",
  // —— T-84 第二波批二十七（社会信号研究 P-五20）追加：只增不改 ——
  /** 社会研究开始入账（data: maxScans/maxPostsPerPlatform/maxPins/
   * windowDays/topicChars）：run 起点台账 begin 成功后由循环落——
   * 话题正文不进事件，只记上限与字符数（与 research/started 同纪
   * 律）。 */
  SocialStarted: "social/started",
  /** 社会 hooks 失败入账（data: reason）：begin/end 抛错时落（增
   * 强面纪律：不拦 run、不静默，与 research/failed 同形态）。 */
  SocialFailed: "social/failed",
  /** 扫描入账（data: queryChars/platforms/perPlatform/pinnedNew/
   * pinnedUpdated/droppedStale/droppedUndated/droppedFuture/
   * droppedOverflow）：每 social_scan 调用由台账落一条——只记账
   * 目与逐平台状态，query 与帖文正文不进事件。 */
  SocialScan: "social/scan",
  /** 帖文钉入账（data: index/platform/url/publishedAt/timeBasis/
   * heat/engagement/updated）：成钉时由台账经 sink 落——只记出处
   * 与互动计数，正文永不进事件；简报引用对位以钉表为准。 */
  SocialPostPinned: "social/post-pinned",
  /** 扫描预算触顶入账（data: kind/limit）：触顶首次判定时由台账
   * 落，每 run 只落一条（每次触顶调用本身回 ToolError）。 */
  SocialCapReached: "social/cap-reached",
  /** 简报落盘入账（data: path/pins）：social_brief 校验通过并写
   * 盘成功后由台账落——路径与钉数，简报正文不进事件。 */
  SocialBriefSaved: "social/brief-saved",
  /** 社会研究收尾入账（data: scans/pins/capped/briefPath?/
   * briefMissing）：循环 finish 内 end 台账后落——未提交简报即
   * 收尾时 briefMissing=true 如实现形。 */
  SocialFinished: "social/finished",
  // —— T-84 特色批九（技能/MCP 货架一键装 P-马09）追加：只增不改 ——
  /** 货架安装入账（data: install/kind/origin/entry?/digest/target）：
   * 目标侧（技能/包/MCP 注册）成功后才落——正文、端点 URL 与凭据
   * 永不进事件（设计 §三）；本事件是安装事实的审计锚点。 */
  ShelfInstalled: "shelf/installed",
  /** 货架卸载入账（data: install/kind/origin/target/detached）：按目
   * 标名册各自的既定级联语义卸载后落；目标已被原面删除时
   * detached=true 如实标注，台账行照样收尾。 */
  ShelfUninstalled: "shelf/uninstalled",
  /** 货架安装拒绝入账（data: kind/origin/entry?/code）：钉不符、目
   * 录漂移、确认门未过、连接失败等响亮拒绝在此现形——拒绝不是
   * 静默的，装不出去必须有账可查（data 只记稳定错误码）。 */
  ShelfInstallRefused: "shelf/install-refused",
  /** 货架 MCP 连接失败入账（data: install/server/reason）：启动恢复
   * 连接时逐条落——端点未开是运维状态、不拒启，但不许静默消失；
   * reason 只记错误类名/短消息，不带端点 URL 与凭据。 */
  ShelfConnectionFailed: "shelf/connection-failed",
  /** 记分卡下架留痕（W2-25 R-SC-11；data: install/entry/total/
   * ruleVersion/hardFail?）：装配启动时对「已装且所属策展条目已
   * 下架」的台账行逐条落——下架动作必须有账可查，已装用户在货架
   * 面的警示（视图 delisted 字段）之外，审计面在此对位。正文与
   * 分数细节不进事件（细节在视图现算）。 */
  ShelfScorecardDelisted: "shelf/scorecard-delisted",
  // —— T-84 第二波批二十八（限额接力 P-马29）追加：只增不改 ——
  /** 接力派发入账（data: fromModelKey/toModelKey/signal/depth/
   * changeLogDigest/counts/briefChars）：协议层在续跑派发前落——
   * 变更日志本体不进事件（只 digest＋计数，正文经续跑任务入历
   * 史），回放以 digest 对位。 */
  LoopRelayDispatched: "loop/relay-dispatched",
  /** 接力拒绝入账（data: fromModelKey/signal/reason）：名单非空
   * （用户已 opt-in）而派发未成时的结论留痕，reason 为冻结集
   * （hosted/cred-pinned/mode-run/no-checkpoint/depth-exceeded/
   * no-approved-target/target-unavailable/session-busy）。 */
  LoopRelayRefused: "loop/relay-refused",
  // —— T-84 特色批十（ModLens 移植·视觉证据化 P-五04）追加：只增不改 ——
  /** 视觉证据入账（data: outcome/evidence/failedRefs）：图片经视觉
   * 证据桥（image 槽→ocr 槽 failover）转述一轮的完整留痕——证据
   * 本体（契约 v1：转写/版面/实体/关系/不确定项＋引擎归因＋额度
   * 标注 keyRef＋attempts 全链）在此落盘供检视面（G17）与回放读
   * 取；outcome＝described（全 ref 有证据）/partial（部分 ref 有
   * 证据）/failed（全败，循环已降级 inline）。回退永不静默是本事
   * 件存在的理由：attempts 逐条在 data.evidence[].attempts 与失败
   * ref 的 data.failedRefs[].attempts 里。凭据永不进事件（额度只
   * 记 keyRef 指纹级引用，与网关账本同口径）。 */
  VisionEvidence: "vision/evidence",
  // —— T-84 第二波批十八（W2-18 outbox 主动消息通道）追加：只增不改 ——
  /** 主动消息入队入账（data: id/botId/channel/producer/kind/
   * priority：正文永不进事件，本体在 OutboxStore）。 */
  OutboxQueued: "outbox/queued",
  /** 打扰预算顺延入账（data: id/reason/until：reason＝quiet-hours
   * 或 daily-cap；顺延不是失败，不计 attempts）。 */
  OutboxDeferred: "outbox/deferred",
  /** 主动消息送达入账（data: id/attempts/remoteId?/budgetBypassed?：
   * budgetBypassed＝quiet-hours 表示 urgent 绕静默窗留痕）。 */
  OutboxSent: "outbox/sent",
  /** 一次发送尝试失败入账（data: id/attempt/code/disposition/
   * nextAttemptAt：只记适配器结构化码，不记正文与异常堆栈）。 */
  OutboxFailed: "outbox/failed",
  /** 主动消息死信入账（data: id/reason/attempts：reason 为死信码，
   * 死信不删除、店内保留 7 天可查）。 */
  OutboxDead: "outbox/dead",
  /** sending 孤儿回收入账（data: id/attempts：崩溃/租约过期后回
   * queued；语义 at-least-once，见 W2-18 设计 §3.7）。 */
  OutboxReclaimed: "outbox/reclaimed",
  /** 外部消费者领取入账（M-05，2026-11-21；data: id/botId/channel/
   * producer/kind/attempts/leaseUntil：跨进程渠道由外部消费者经
   * faces 拉取面领取，正文永不进事件、领取只回遮盖版）。 */
  OutboxClaimed: "outbox/claimed",
  /** 渠道绑定入账（data: botId/channel/externalId：三元组即渠道
   * 身份同源边界，绑定本体在 ChannelBindingStore）。 */
  OutboxChannelBound: "outbox/channel-bound",
  /** 渠道解绑入账（data: botId/channel/externalId：解绑后未发消息
   * 不删除，泵复检时转死信 binding-gone）。 */
  OutboxChannelUnbound: "outbox/channel-unbound",
  /** 入站消息落箱入账（data: id/botId/channel：只作索引，正文永
   * 不进事件，本体在 InboxStore）。 */
  InboxReceived: "inbox/received",
  /** 晨间简报生成入账（T-84 第二波批十九 W2-19；data: botId/
   * localDate/trigger/status/deliveryEnqueued/deliverySkipped：
   * 只记概要计数，正文永不进事件，本体在 BriefingStore）。 */
  BriefingGenerated: "briefing/generated",
  /** 晨间简报生成失败入账（W2-19；data: botId/localDate/
   * trigger/errorCode：不落记录不推进窗口锚点，响亮可查）。 */
  BriefingGenerateFailed: "briefing/generate-failed",
  /** 内容安全筛查入账（Waffo Prompt Sift 合规批，2026-12-02；
   * data: action/reasonCode/matchedCategories/requestId/
   * semanticStatus/degraded/origin：每回合落一条，requestId 是
   * 合规留痕——生成记录须能与筛查记录对上）。 */
  LoopPromptSift: "loop/prompt-sift",
} as const;

export interface ActorRef {
  userId?: string;
  botId?: string;
}

export interface SessionEvent<Data = unknown> {
  /** schema 版本，恒为 EVENT_SCHEMA_VERSION（写入时）。 */
  v: number;
  /** 全局序号：全日志单调递增，跨会话可比。 */
  seq: number;
  /** 会话内序号：自 1 起单调递增。 */
  sessionSeq: number;
  /** 事件时间（epoch 毫秒）。 */
  time: number;
  sessionId: string;
  type: string;
  actor?: ActorRef;
  data: Data;
}

const EVENT_KEYS = ["v", "seq", "sessionSeq", "time", "sessionId", "type", "actor", "data"] as const;

export type ShapeVerdict =
  | { ok: true; event: SessionEvent }
  | { ok: false; issues: string[] };

// loop102: disk-shape discipline. seq/sessionSeq must stay exactly
// representable (1e308 previously validated and then never incremented,
// minting duplicate seqs forever); time must be a real Date-range epoch;
// sessionId must be a file-safe id (it names the .jsonl shard); type and
// actor ids must not carry control characters (log/audit forgery) or be
// unbounded. Historical leniency kept where the old writer could produce
// it: empty actor ids and non-vocabulary types still validate on disk —
// the append gate in event-log.ts is stricter for new writes.
const EVENT_SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const EVENT_RESERVED_ID = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const EVENT_CONTROL = /[\u0000-\u001f\u007f]/;
export const EVENT_MAX_TIME = 8_640_000_000_000_000; // Date range ceiling

function cleanIssueKey(key: string): string {
  const cleaned = key.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return cleaned.length > 40 ? `${cleaned.slice(0, 40)}…` : cleaned;
}

/** 形状校验（契约层锁定）：字段齐全、类型正确、版本受支持、无未知顶层键。 */
export function validateEventShape(value: unknown): ShapeVerdict {
  try {
    return validateEventShapeInner(value);
  } catch {
    // loop102: getters/Proxies must not throw out of a shape check.
    return { ok: false, issues: ["event could not be inspected"] };
  }
}

function validateEventShapeInner(value: unknown): ShapeVerdict {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issues: ["event must be a plain object"] };
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(EVENT_KEYS as readonly string[]).includes(key)) {
      issues.push(`unknown top-level key "${cleanIssueKey(key)}"`);
    }
  }
  if (record.v !== EVENT_SCHEMA_VERSION) {
    issues.push(`v must be ${EVENT_SCHEMA_VERSION}`);
  }
  if (!numberIsSafeInteger(record.seq) || (record.seq as number) < 1) {
    issues.push("seq must be a positive integer (safe range)");
  }
  if (!numberIsSafeInteger(record.sessionSeq) || (record.sessionSeq as number) < 1) {
    issues.push("sessionSeq must be a positive integer (safe range)");
  }
  if (
    typeof record.time !== "number" ||
    !Number.isFinite(record.time) ||
    record.time < 0 ||
    record.time > EVENT_MAX_TIME
  ) {
    issues.push("time must be a finite epoch within Date range");
  }
  if (
    typeof record.sessionId !== "string" ||
    record.sessionId.length > 200 ||
    !EVENT_SESSION_ID_PATTERN.test(record.sessionId) ||
    endsWithDot(record.sessionId, ".") ||
    EVENT_RESERVED_ID.test(record.sessionId)
  ) {
    issues.push("sessionId must be a file-safe id of at most 200 characters");
  }
  if (
    typeof record.type !== "string" ||
    !record.type ||
    record.type.length > 128 ||
    EVENT_CONTROL.test(record.type) ||
    /\s/.test(record.type)
  ) {
    issues.push("type must be a non-empty token of at most 128 characters");
  }
  if (!("data" in record) || record.data === undefined) {
    issues.push("data is required (use null when empty)");
  }
  if (record.actor !== undefined) {
    const actor = record.actor;
    if (!actor || typeof actor !== "object" || Array.isArray(actor)) {
      issues.push("actor must be an object when present");
    } else {
      for (const [k, v] of Object.entries(actor)) {
        if (k !== "userId" && k !== "botId") issues.push(`unknown actor key "${cleanIssueKey(k)}"`);
        else if (typeof v !== "string" || v.length > 256 || EVENT_CONTROL.test(v))
          issues.push(`actor.${k} must be a string of at most 256 characters without control characters`);
      }
    }
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, event: value as SessionEvent };
}

export function isSessionEvent(value: unknown): value is SessionEvent {
  return validateEventShape(value).ok;
}

/** D172 同形收口：/v1/progress 最近事件投影原在
 * runtime/channel（DeviceChannelServer 明文/加密面）与
 * runtime/runtime（RelayDesktopAgent 密封面）各一份，两处
 * 逐字全等（slice(-50) 后只留 seq/sessionSeq/time/type/data
 * 五字段，v/sessionId/actor 与一切额外字段丢弃，data 原引用
 * 透传不克隆、不校验、不排序）。本叶已是 SessionEvent 的家
 * 且零 import，投影收口于此；两面调用点只换表达式、载荷
 * 组装（ok/sessionId/eventCount/events）与错误面零改，
 * 本函数不进 kernel/index 公共面。异形不并：eco/platform
 * 的 slice(-50) 是日志截尾非事件投影，留原面。参数名仍为
 * events、条目名仍为 event，类型外非法容器/条目的 TypeError
 * 消息与原面逐字全等（unit216 钉死；仅栈帧函数名/行号随
 * 收口变化）。 */
export interface ProgressEventView {
  seq: number;
  sessionSeq: number;
  time: number;
  type: string;
  data: unknown;
}

export function recentProgressEvents(events: readonly SessionEvent[]): ProgressEventView[] {
  return events.slice(-50).map((event) => ({
    seq: event.seq,
    sessionSeq: event.sessionSeq,
    time: event.time,
    type: event.type,
    data: event.data,
  }));
}

/** D173 同形收口：按 turnStartSeq 定位 turn/start 事件下标原在
 * protocol/run-view（本地 turnStartIndex，foldRunResult/
 * foldRunTimeline 两调用点）与 protocol/run-review
 * （foldRunReview 内联 findIndex）各一份，谓词逐字全等
 * （event.type === EventTypes.TurnStart && event.seq ===
 * turnStartSeq，首个命中、找不到 -1，不校验、不排序）。
 * 本叶已是 SessionEvent/EventTypes 的家且零 import，定位收口
 * 于此；两面原已 import 本叶（同行加名，零新边），调用点与
 * 导出面零改，本函数不进 kernel/index 公共面。参数名仍为
 * events/turnStartSeq、条目名仍为 event，类型外非法容器/
 * 条目的 TypeError 消息与原面逐字全等（unit217 钉死；仅栈帧
 * 函数名/行号随收口变化）。异形不并：kernel/loop/relay 的
 * turnStartIndex 是入参名（已定位下标）非定位逻辑，留原面。 */
export function turnStartIndex(events: readonly SessionEvent[], turnStartSeq: number): number {
  return events.findIndex((event) => event.type === EventTypes.TurnStart && event.seq === turnStartSeq);
}
