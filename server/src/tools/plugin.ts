// tools 层装配：经批 1 能力缝挂载为 "tools" 服务，依赖 event-log 缝。
// 装配内容：工作区守卫（档位）＋沙箱后端＋内置工具注册＋审批策略＋
// 作业注册表（执行配额）＋调用管线。工作区策略与审批策略在此分别
// 构造、分别持有——正交存储从装配层就分家（定版 §2.7）。

import { mkdirSync } from "node:fs";
import { resolve, sep } from "node:path";
import { EGRESS_LOG_SESSION } from "../kernel/egress.js";
import { EventTypes, type ActorRef } from "../kernel/events.js";
import { JobRegistry, type JobRecordStore } from "../kernel/jobs.js";
import { type EventLog } from "../kernel/event-log.js";
import { type Host, type PluginOptions } from "../kernel/host.js";
import { ApprovalPolicy, type PolicyDecision } from "../sandbox/policy.js";
import {
  WorkspaceError,
  WorkspaceGuard,
  type WorkspacePolicy,
  type WorkspaceTier,
} from "../sandbox/workspace.js";
import { backendForTier, type NetworkMode, type RunOutcome, type SandboxBackend } from "../sandbox/runner.js";
import type { GovernancePolicy } from "../runtime/policy.js";
import type { ToolCallContext } from "./types.js";
import { registerBuiltinTools } from "./builtins.js";
import { registerCodeLspTool } from "./lsp.js"; /* loopcont44 */
import { registerFigmaReadTool } from "./figma.js"; /* loopcont44 */
import { AsyncToolTaskManager, FileAsyncToolTaskStore } from "./async-tool-tasks.js";
import { registerMediaTools, type MediaImagePublisher } from "./media.js";
import { registerDataAnalysisTools } from "./data-analysis.js";
import { registerCreateDocumentTool } from "./create-document.js";
import {
  AUX_FETCH_DEFAULT_MAX_BYTES,
  AUX_FETCH_DEFAULT_TIMEOUT_MS,
  createFetchAuxPageFetcher,
  registerAuxTools,
  type AuxPageFetcher,
} from "./aux-fetch.js";
import { registerOgPreviewTool } from "./og-preview.js";
import { registerGitHubPrTool } from "./github-pr.js";
import { registerSshExecTool, type SshExecOptions } from "./ssh-exec.js";
import { registerPlatformInfoTool } from "./platform-info.js";
import type { HttpTransport } from "../access/types.js";
import {
  createDuckDuckGoSearchProvider,
  createSearxngSearchProvider,
  createTavilySearchProvider,
  registerAuxSearchTools,
} from "./aux-search.js";
import type { ResearchLedger } from "../runtime/research.js";
import type { SocialLedger } from "../runtime/social-research.js";
import { registerAuxSocialTools } from "./aux-social.js";
import { registerAuxVideoTools, type AuxYtdlpConfig } from "./aux-video.js";
import { registerAuxVideoParseTools } from "./aux-video-parse.js";
import { registerAuxCookieTools } from "./aux-cookies.js";
import { registerAuxBatchTools, type AuxBatchRateConfig } from "./aux-batch.js";
import { loadAuxArchiveLedger, persistAuxArchiveLedger } from "./aux-archive.js";
import { guardPersist } from "../runtime/persist-guard.js"; /* D33 */
import {
  McpClient,
  registerMcpServer,
  type McpToolInfo,
  type McpToolsChangedInfo,
  type RegisterMcpServerOptions,
} from "./mcp.js";
import { OutputShaper } from "./output.js";
import { registerOutputTools } from "./output-tools.js";
import { ToolPipeline, type ApprovalGate } from "./pipeline.js";
import { ToolRegistry } from "./registry.js";

export interface ToolsPluginOptions {
  workspaceRoot: string;
  /**
   * 租户工作区根解析（T-108 批三十，H-3 每 bot 一根）：按调用
   * actor 给出该租户的工作区根（绝对路径，须落在 workspaceRoot
   * 之内——越界在解析时响亮拒，fail-closed）；返回 undefined＝
   * 用缺省根（本地自用形态与站长自家 bot 走此路，行为原样）。
   * 守卫按根缓存，根目录按需创建。配额账本体在网关侧（批三十一），
   * 本解析只管「根在哪、互不可见」。
   */
  workspaceRootForActor?: (actor: ActorRef) => string | undefined;
  /** loopcont44: vault read for figma_read per-user PAT refs. */
  figmaResolveSecret?: (ref: string) => string | undefined;
  tier?: WorkspaceTier;
  configDirName?: string;
  gate?: ApprovalGate;
  /** 作业配额（按 owner）：缺省每 owner 4。 */
  jobDefaultLimit?: number;
  jobLimits?: Readonly<Record<string, number>>;
  /** 作业记录持久化（T-84 批二，FW-01）：注入则记录落盘＋装配恢复。 */
  jobStore?: JobRecordStore;
  /** Async tool task records file (persistence across restarts). */
  asyncToolTasksFile?: string;
  policyOverrides?: Readonly<Record<string, PolicyDecision>>;
  shaper?: OutputShaper;
  defaultTimeoutMs?: number;
  defaultMemoryLimitBytes?: number;
  /**
   * 治理策略（T-84 批四十一贯通，收普查 G-01）：本插件只消费
   * sandbox 旋钮——relaxed 时沙箱执行面缺省网络档放宽为 host，
   * standard/缺省维持 off 隔离。审批旋钮由循环自建管线消费（见
   * agent-loop 的 governancePolicy 透传），本插件的服务管线不另
   * 设姿态（与批二十三 attachGate 同例：生产审批走循环管线）。
   */
  governancePolicy?: GovernancePolicy;
  /**
   * 辅助模块 A3（T-84 批四十六）：F2 外部件 yt-dlp 的装配配置——
   * 命令路径/可选 sha256 钉。yt-dlp 不随包分发（主会话裁定），
   * 缺省命令名 yt-dlp 探测本机自备件；在场与否由工具面诚实回
   * module-missing，本装配不预检、不假装。
   */
  auxYtdlp?: AuxYtdlpConfig;
  /**
   * 「解析视频」（2026-11-20 机主令）：video_parse 的装配上限——
   * 单文件大小顶与单次调用超时；缺省走工具内缺省（200MB/600s），
   * 硬顶在工具内夹紧（装配值越顶按顶执行、调低即时生效）。
   */
  auxVideoParse?: { maxBytes?: number; timeoutMs?: number };
  /**
   * 辅助模块 A4（T-84 批四十七）：批量采集去重账本的落盘路径
   * （生产装配传 data/aux-archive.json，与 skills/packages 名册
   * 同级、备份迁移须一并带走）；未传＝进程内账本（测试/临时装
   * 配），跨重启不留。账本坏文件在装配期响亮抛错（fail-closed，
   * 与名册同纪律），落盘失败只响亮记录、内存账本不回滚。
   */
  auxArchiveFile?: string;
  /** 辅助模块 A4：装配层限速缺省（每平台并发/全局并发/间隔）。 */
  auxBatchRate?: Partial<AuxBatchRateConfig>;
  /**
   * 辅助模块取页注入覆盖（测试/e2e 缝）：缺省用生产 fetcher
   * （createFetchAuxPageFetcher）；e2e 以假 fetcher 替网络面，
   * 管线与工具本体仍走真装配。
   */
  auxFetchPage?: AuxPageFetcher;
  /**
   * 深度研究台账（T-84 特色批八）：装配侧建单例后注入——
   * web_fetch 钉源/research_report 校验/web_search 检索闸共用
   * 同一本账；未注入时三工具的研究行为全部缺省关闭（普通行为
   * 逐字不变），research_report 恒报 research-not-active。
   */
  researchLedger?: ResearchLedger;
  /**
   * 社会信号研究台账（T-84 第二波批二十七）：装配侧建单例后注
   * 入——social_scan 扫描闸/成钉与 social_brief 校验共用同一本
   * 账；未注入时 social_scan/social_brief 恒报 social-not-
   * active。取页共用 auxFetcher（已包装的生产单实例，足迹同源）。
   */
  socialLedger?: SocialLedger;
  /**
   * 检索端点覆盖（特色批八）：自托管 SearXNG 基址（生产装配经
   * env AF_SEARCH_ENDPOINT 注入，基址形状在 provider 构造期校
   * 验 https 公网、不合响亮抛错）；未传＝缺省 DuckDuckGo HTML
   * 端点。两者都经同一取页注入（auxFetchPage）出网。
   */
  auxSearchEndpoint?: string;
  /**
   * Tavily 兜底检索 key（2026-11-24）：生产装配经 env
   * TAVILY_API_KEY 注入；未传且 env 也无 key 时兜底 provider
   * 构造回 null、不注入——web_search 行为与从前逐字一致。
   * key 只在装配期过手，不落盘、不进日志。
   */
  auxSearchTavilyApiKey?: string;
  /**
   * github_create_pr 装配注入（全量能力执行线第三波）：传输与凭据
   * 提供者成对注入才注册——传输走装配的守卫传输（出网足迹同源），
   * 凭据由装配侧按调用现取（框架不内置、不落盘）；未注入则不注
   * 册（与旁路仓 outputVault 同纪律：注入则注册）。
   */
  githubPr?: {
    transport: HttpTransport;
    tokenProvider: () => Promise<string | null> | string | null;
  };
  /**
   * ssh_exec 装配注入（2026-12-11 选项 C）：宿主侧专用 SSH 诊断通道。
   * 目标与命令白名单钉死在 ssh-exec.ts 里（只许两台运营服务器、只许
   * 只读诊断命令＋四个点名 example 部署脚本）；私钥由装配侧路径指定、
   * 只存在宿主，永不进沙箱/模型/日志。未注入则不注册；注入后密钥缺
   * 失时工具以人话报 ssh-key-missing，不挂空壳也不假装成功。
   */
  sshExec?: SshExecOptions;
  /** 工具出参护栏（T-84 批十六，K-20 余项）：透传服务管线；缺省不启用。 */
  outputGuardrailsFor?: import("./pipeline.js").ToolPipelineOptions["outputGuardrailsFor"];
  /** 占位文案定制（RB-03）：透传服务管线。 */
  withheldMessage?: import("./pipeline.js").ToolPipelineOptions["withheldMessage"];
  /**
   * 旁路仓（T-84 第二波批十五，W2-15）：注入则注册取回工具
   * output_search/output_read。装配纪律：须与 shaper 注入的是同一
   * vault 实例（server-main 单例构造后双路注入）；只给其一时装配期
   * 响亮告警（旁路无取回面、或取回面无数据，都是断链配置）。
   */
  outputVault?: import("./output-vault.js").OutputVault;
  /** loopcont36: PDF 打印（韩国远程 Chrome）；晚绑定 holder 由装配填。 */
  pdfPrinter?: (html: string) => Promise<Buffer>;
}

export interface ToolsService {
  registry: ToolRegistry;
  /** Async tool task manager singleton (slow-tool detach + tool_task). */
  asyncTasks: import("./async-tool-tasks.js").AsyncToolTaskManager;
  pipeline: ToolPipeline;
  jobs: JobRegistry;
  guard: WorkspaceGuard;
  /** loopcont49: per-actor tenant guard resolver for tools
      registered outside the plugin (calendar_ics/pdf_ops). */
  guardFor: (context: ToolCallContext) => WorkspaceGuard;
  /** 工作区策略（档位旋钮）：与 approvalPolicy 独立变更（正交存储）。 */
  workspacePolicy: WorkspacePolicy;
  /** 审批策略（审批旋钮）：与 workspacePolicy 独立变更（正交存储）。 */
  approvalPolicy: ApprovalPolicy;
  backend: SandboxBackend;
  registerMcpServer: (
    client: McpClient,
    serverId: string,
    options?: {
      /** 协商协议版本落账（FM-02）：由 era 经 MCP_ERA_PROTOCOL_VERSION 派生后传入。 */
      protocolVersion?: string;
      /** 策展分类/执行前闸/落定钩子（身体 B3）：透传 mcp.ts 的
       * RegisterMcpServerOptions 同名字段，语义见彼处注释。 */
      classifyTool?: RegisterMcpServerOptions["classifyTool"];
      gateToolCall?: RegisterMcpServerOptions["gateToolCall"];
      onToolSettled?: RegisterMcpServerOptions["onToolSettled"];
      /** 图像块发布面（身体接续批，Fable P2-6）：透传同名字段。 */
      publishImage?: RegisterMcpServerOptions["publishImage"];
    },
  ) => Promise<McpToolInfo[]>;
  /**
   * R-1 双面作废晚绑定（T-84 批十六）：信任面与 InterruptHub 都
   * 在本插件之后才装配出来（与 browser 的 attachHub 同例），故
   * onToolsChanged 处理器经此后挂——挂上之前注册的服务器在定义
   * 变更时只刷新注册表＋落发现事件，不作废（装配未完成的窗口与
   * 批十三之前的行为一致）；挂上之后一切刷新路径（调用前校验/
   * 主动刷新）都同点触发作废。
   */
  attachMcpToolsChangedHandler: (
    handler: ((info: McpToolsChangedInfo) => void) | undefined,
  ) => void;
  /**
   * 服务管线审批闸晚绑定（T-84 批二十三收尾）：审批通道由协议
   * 插件在 tools 之后建成，构造选项的 gate 槽在生产装配里无从
   * 填写——服务管线此前恒无闸，经它出手的 ask 类调用一律
   * approval-unavailable。装配侧在协议就绪后经此把同一审批通道
   * 挂上（语义见 pipeline.attachGate）。
   */
  attachGate: (gate: ApprovalGate) => void;
  /**
   * 媒体工具图片发布面晚绑定（1.6.5）：view_image 的 publishImage
   * 落点是 browser 插件的 AttachmentStore，而 browser 在装配序上
   * 建于 tools 之后（与 attachGate 同例）——注册时先挂一个转发闭
   * 包，装配侧在 browser 就绪后经此填实；未填/填 undefined 时
   * view_image 走「无发布面」诚实回落，行为与未接线前一致。
   */
  attachMediaPublisher: (publisher: MediaImagePublisher | undefined) => void;
}

export interface ToolsPluginHandle {
  options: PluginOptions;
  service: () => ToolsService;
}

export function toolsPlugin(host: Host, pluginOptions: ToolsPluginOptions): ToolsPluginHandle {
  let service: ToolsService | undefined;
  const options: PluginOptions = {
    name: "tools",
    inject: ["event-log"],
    apply: (fiber) => {
      const log = fiber.use<EventLog>("event-log");
      const tier = pluginOptions.tier ?? "workspace-write";
      const workspacePolicy: WorkspacePolicy = {
        root: pluginOptions.workspaceRoot,
        tier,
        ...(pluginOptions.configDirName ? { configDirName: pluginOptions.configDirName } : {}),
      };
      const guard = new WorkspaceGuard(workspacePolicy);
      // 租户守卫解析（批三十）：解析器给出根才建租户守卫；根必须
      // 落在缺省根之内（词法先断言防解析器/身份串改出逃，构造后
      // 再以 realpath 复断言防符号链接中段出逃），租户根按需创建、
      // 守卫按根缓存。无解析器/解析不出＝缺省守卫（本地形态原样）。
      const tenantGuards = new Map<string, WorkspaceGuard>();
      const guardFor = (context: ToolCallContext): WorkspaceGuard => {
        const resolver = pluginOptions.workspaceRootForActor;
        if (!resolver || !context.actor) return guard;
        const root = resolver(context.actor);
        if (root === undefined) return guard;
        const resolved = resolve(root);
        if (resolved === guard.rootReal) return guard;
        if (!resolved.startsWith(guard.rootReal + sep)) {
          throw new WorkspaceError(
            "outside-workspace",
            `tenant workspace root escapes the base workspace: ${root}`,
          );
        }
        let tenant = tenantGuards.get(resolved);
        if (!tenant) {
          mkdirSync(resolved, { recursive: true });
          tenant = new WorkspaceGuard({
            root: resolved,
            tier,
            ...(pluginOptions.configDirName
              ? { configDirName: pluginOptions.configDirName }
              : {}),
          });
          if (!tenant.rootReal.startsWith(guard.rootReal + sep)) {
            throw new WorkspaceError(
              "symlink-escape",
              `tenant workspace root resolves outside the base workspace: ${root}`,
            );
          }
          tenantGuards.set(resolved, tenant);
        }
        return tenant;
      };
      // 沙箱旋钮消费（批四十一）：策略 sandbox=relaxed → 执行面
      // 缺省网络档 host（放宽）；standard 或未注入策略 → off
      // （隔离，与历史行为逐字一致）。
      const sandboxNetwork: NetworkMode =
        pluginOptions.governancePolicy?.sandbox === "relaxed" ? "host" : "off";
      // 出网白名单（line C，Liam「不是更严」）：standard 档不再
      // 全封——shell/code 经代理只放行技能数据源与包注册表，
      // 其余 host 与私网一律拒。AF_SANDBOX_ALLOWLIST 逗号表覆写
      // （设为空串＝回到全封）；relaxed 档 host 网络不走白名单。
      const sandboxNetworkAllowlist: string[] =
        sandboxNetwork === "host"
          ? []
          : process.env.AF_SANDBOX_ALLOWLIST !== undefined
            ? process.env.AF_SANDBOX_ALLOWLIST.split(",").map((h) => h.trim()).filter(Boolean)
            : [
                "api.open-meteo.com", "geocoding-api.open-meteo.com",
                "opensky-network.org", "nominatim.openstreetmap.org",
                "pypi.org", "files.pythonhosted.org",
                "registry.npmjs.org", "registry.npmmirror.com",
                "github.com", "api.github.com", "raw.githubusercontent.com",
                "objects.githubusercontent.com", "codeload.github.com",
              ];
      const backend = backendForTier(tier, {
        defaultNetworkMode: sandboxNetwork,
        onSettled: (outcome: RunOutcome) => {
          log.append("sandbox-runs", EventTypes.SandboxRun, {
            command: outcome.command.slice(0, 3).join(" "),
            exitCode: outcome.exitCode,
            signal: outcome.signal,
            timedOut: outcome.timedOut,
            memoryExceeded: outcome.memoryExceeded,
            durationMs: outcome.durationMs,
            network: outcome.network,
            fsIsolated: outcome.fsIsolated ?? false,
            ...(outcome.networkAllowlist ? { networkAllowlist: outcome.networkAllowlist } : {}),
          });
        },
        ...(pluginOptions.defaultTimeoutMs !== undefined
          ? { defaultTimeoutMs: pluginOptions.defaultTimeoutMs }
          : {}),
        ...(pluginOptions.defaultMemoryLimitBytes !== undefined
          ? { defaultMemoryLimitBytes: pluginOptions.defaultMemoryLimitBytes }
          : {}),
      });
      const registry = new ToolRegistry();
      // 旁路取回工具（W2-15）：vault 在场才注册；与 shaper 的 vault
      // 必须是同一实例（装配单例），不一致时响亮告警不断链。
      if (pluginOptions.outputVault) {
        if (pluginOptions.shaper?.vault !== pluginOptions.outputVault) {
          console.warn(
            "tools plugin: outputVault provided but shaper does not hold the same vault instance — bypass and retrieval would split; check assembly wiring",
          );
        }
        registerOutputTools(registry, { vault: pluginOptions.outputVault, log });
      }
      registerBuiltinTools(registry, {
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        backend,
        sandboxNetwork,
        sandboxNetworkAllowlist,
        ...(pluginOptions.defaultTimeoutMs !== undefined
          ? { defaultTimeoutMs: pluginOptions.defaultTimeoutMs }
          : {}),
        ...(pluginOptions.defaultMemoryLimitBytes !== undefined
          ? { defaultMemoryLimitBytes: pluginOptions.defaultMemoryLimitBytes }
          : {}),
      });
      /* loopcont44: real LSP (exec) + Figma REST read (external,
         per-user PAT). */
      registerCodeLspTool(registry, {
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
      });
      registerFigmaReadTool(registry, {
        ...(pluginOptions.figmaResolveSecret
          ? { resolveSecret: pluginOptions.figmaResolveSecret } : {}),
      });
      // 媒体工具（SA 迁移批二 M-17，1.6.5 正式接线）：七件与内置
      // 工具同注册表/同守卫解析/同沙箱后端——此前只有定义与单
      // 测、生产装配无调用点，模型调不到。帮手依赖（pypdf/PIL/
      // pytesseract/tesseract/pandoc）是宿主自备件口径（与 yt-dlp
      // 同例）：不在场时工具面诚实回 module-missing，本装配不预
      // 检、不假装。view_image 的发布面经 attachMediaPublisher
      // 晚绑定（见 ToolsService 注释），转发闭包恒挂、未填时回
      // undefined 走诚实回落。
      let mediaPublisher: MediaImagePublisher | undefined;
      registerMediaTools(registry, {
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        backend,
        sandboxNetwork,
        publishImage: (absPath, bytes) => mediaPublisher?.(absPath, bytes),
      });
      // 数据分析工具（身体 B6-②，1.8.41）：analyze_data /
      // export_analysis——框架内确定性引擎（src/analysis/），零
      // 宿主依赖，与媒体工具同注册表/同守卫解析口径。
      registerDataAnalysisTools(registry, {
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
      });
      registerCreateDocumentTool(registry, {
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        ...(pluginOptions.pdfPrinter ? { pdfPrinter: pluginOptions.pdfPrinter } : {}),
      }); /* loopcont36 */
      // 辅助模块 A2（T-84 批四十五）：F1 获取底座与平台覆盖查询——
      // 与内置工具同注册表、同守卫解析（产物落盘走 guardFor 租户
      // 口径）；取页用生产 fetcher（逐跳校验＋字节/超时上限）。
      // 出网足迹（W2-26）：生产 fetcher 单实例化并接线发账（落
      // "egress" 伪会话），web_fetch/web_search/batch_collect 三面
      // 共用同一只——账才同源；测试注入的假 fetcher 不接线（无真
      // 实出网、不入账）。
      const auxFetcher =
        pluginOptions.auxFetchPage ??
        createFetchAuxPageFetcher({
          onEgress: (info) => {
            log.append(EGRESS_LOG_SESSION, EventTypes.NetEgress, {
              channel: "web-fetch",
              host: info.host,
              outcome: info.outcome,
              via: info.via,
            });
          },
        });
      registerAuxTools(registry, {
        fetchPage: auxFetcher,
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        ...(pluginOptions.researchLedger ? { researchLedger: pluginOptions.researchLedger } : {}),
      });
      // og_preview（链接分享预览）：定义与单测早已在库，此前生产
      // 装配链无调用点、模型调不到（全量盘点接线待核项，全量能力
      // 执行线第一波补齐）。取页共用同一只 auxFetcher——SSRF 逐跳
      // 校验与出网足迹同源，不另开网络口子；测试注入的假 fetcher
      // 同样经它（与 web_fetch 同口径）。
      // platform_feature_info（2026-12-12 新功能批）：只读静态
      // 信息工具，模型按主题查 MLF-Ai/Life Browser/对话内
      // 浏览器/商店免绑定/CF 登录/摄像头授权/代理状态等
      // 入口与限制；不联网、不读用户数据、不碰凭据。
      registerPlatformInfoTool(registry);
      registerOgPreviewTool(registry, {
        fetchHtml: async (url) => {
          const page = await auxFetcher(url, {
            timeoutMs: AUX_FETCH_DEFAULT_TIMEOUT_MS,
            maxBytes: AUX_FETCH_DEFAULT_MAX_BYTES,
          });
          return { html: page.html, finalUrl: page.finalUrl };
        },
      });
      // github_create_pr（开 PR）：定义与单测早已在库，此前生产装
      // 配链无调用点（全量能力执行线第三波补齐）。凭据/传输经装配
      // 注入（见 githubPr 选项）；生产装配恒注入——令牌缺失时工具
      // 以人话报 github-token-missing，不挂空壳也不假装成功。
      if (pluginOptions.githubPr) {
        registerGitHubPrTool(registry, pluginOptions.githubPr);
      }
      // ssh_exec（专用 SSH 诊断，2026-12-11 选项 C）：宿主侧执行、永不
      // 进沙箱；目标/命令白名单见 ssh-exec.ts。每次调用经 onCall 记一
      // 条出网足迹（channel/host/outcome，仅元数据，不记命令正文），
      // 与 aux 取页的 NetEgress 口径同源。
      if (pluginOptions.sshExec) {
        registerSshExecTool(registry, {
          ...pluginOptions.sshExec,
          onCall: (entry) =>
            log.append(EGRESS_LOG_SESSION, EventTypes.NetEgress, {
              channel: "ssh-exec",
              host: entry.host,
              outcome: entry.outcome,
              via: "operator-config",
            }),
        });
      }
      // 辅助模块 A6（T-84 特色批八）：web_search 检索（缝＋免 key
      // 实现，端点选择见 auxSearchEndpoint）＋research_report 研
      // 究提交关口——与 A2 同注册表同守卫解析，检索取页共用同一
      // fetcher（不另开网络口子）。Tavily 兜底（2026-11-24）：
      // key 在场才构造得出 provider（否则 null 不注入），主源
      // 抛错/零结果时才被调用，主源与默认行为不变。
      const tavilyFallback = createTavilySearchProvider(
        pluginOptions.auxSearchTavilyApiKey ? { apiKey: pluginOptions.auxSearchTavilyApiKey } : {},
      );
      registerAuxSearchTools(registry, {
        searchProvider: pluginOptions.auxSearchEndpoint
          ? createSearxngSearchProvider(pluginOptions.auxSearchEndpoint, auxFetcher)
          : createDuckDuckGoSearchProvider(auxFetcher),
        ...(tavilyFallback ? { fallbackSearchProvider: tavilyFallback } : {}),
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        ...(pluginOptions.researchLedger ? { researchLedger: pluginOptions.researchLedger } : {}),
      });
      // 社会信号研究（T-84 第二波批二十七）：social_scan 跨平台
      // 扫描＋social_brief 提交关口——与 A6 同注册表同守卫解析，
      // 取页共用同一只 auxFetcher（不另开网络口子、足迹同源）。
      registerAuxSocialTools(registry, {
        fetchPage: auxFetcher,
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        ...(pluginOptions.socialLedger ? { socialLedger: pluginOptions.socialLedger } : {}),
      });
      // 辅助模块 A3（T-84 批四十六）：F2 外部件委托——video_info
      // 经同一沙箱后端 argv 调本机 yt-dlp（探测/module-missing
      // 口径在 aux-video.ts）；与内置工具同注册表同守卫解析。
      registerAuxVideoTools(registry, {
        backend,
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        ...(pluginOptions.auxYtdlp ? { ytdlp: pluginOptions.auxYtdlp } : {}),
      });
      // 「解析视频」（2026-11-20 机主亲令）：媒体本体下载级工具
      // video_parse（external-exec 级、托管开放）——与 A3 同后端/
      // 同守卫/同外部件配置注册，下载落当前 actor 工作区 aux/，
      // 产物经既有回传链发回用户；治理变更与纪律见 aux-video-
      // parse.ts 文件头。
      registerAuxVideoParseTools(registry, {
        backend,
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        ...(pluginOptions.auxYtdlp ? { ytdlp: pluginOptions.auxYtdlp } : {}),
        ...(pluginOptions.auxVideoParse?.maxBytes !== undefined
          ? { maxBytes: pluginOptions.auxVideoParse.maxBytes }
          : {}),
        ...(pluginOptions.auxVideoParse?.timeoutMs !== undefined
          ? { parseTimeoutMs: pluginOptions.auxVideoParse.timeoutMs }
          : {}),
      });
      // 辅助模块 A5（T-84 批四十八）：F4 登录态 Cookie——与 A3 同
      // 后端/同守卫/同外部件配置注册 credential 级工具；托管面由
      // 分级表闸在执行器入口拒（本地轨限定），框架不经手 Cookie
      // 值（口径在 aux-cookies.ts）。
      registerAuxCookieTools(registry, {
        backend,
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        ...(pluginOptions.auxYtdlp ? { ytdlp: pluginOptions.auxYtdlp } : {}),
      });
      // 辅助模块 A4（T-84 批四十七）：批量采集——账本在此按装配
      // 路径载入（坏文件响亮抛错拒绝带病启动，与名册同纪律），
      // 记账后整表原子落盘（写失败响亮记录、内存不回滚）；调度
      // 面复用 A2 的生产 fetcher 与 A3 的沙箱后端/外部件配置，
      // 单件获取不另起实现。batch 级对托管不可见（分级表闸）。
      const auxArchive = pluginOptions.auxArchiveFile
        ? loadAuxArchiveLedger(pluginOptions.auxArchiveFile, {
            onPersist: (ledger) => guardPersist("aux archive ledger", () =>
              persistAuxArchiveLedger(pluginOptions.auxArchiveFile!, ledger)),
          })
        : undefined;
      registerAuxBatchTools(registry, {
        fetchPage: auxFetcher,
        backend,
        guard,
        ...(pluginOptions.workspaceRootForActor ? { guardFor } : {}),
        ...(pluginOptions.auxYtdlp ? { ytdlp: pluginOptions.auxYtdlp } : {}),
        ...(auxArchive ? { archive: auxArchive } : {}),
        ...(pluginOptions.auxBatchRate ? { rate: pluginOptions.auxBatchRate } : {}),
      });
      const approvalPolicy = new ApprovalPolicy({
        ...(pluginOptions.policyOverrides ? { overrides: pluginOptions.policyOverrides } : {}),
      });
      const jobs = new JobRegistry({
        defaultLimit: pluginOptions.jobDefaultLimit ?? 4,
        ...(pluginOptions.jobLimits ? { limits: pluginOptions.jobLimits } : {}),
        ...(pluginOptions.jobStore ? { store: pluginOptions.jobStore } : {}),
      });
      const asyncTasks = new AsyncToolTaskManager({
        ...(pluginOptions.asyncToolTasksFile
          ? { store: new FileAsyncToolTaskStore(pluginOptions.asyncToolTasksFile) }
          : {}),
        onEvent: (event) => {
          log.append(event.task.sessionId, EventTypes.ToolAsyncTask, {
            kind: event.kind,
            taskId: event.task.taskId,
            tool: event.task.tool,
            state: event.task.state,
            phase: event.task.phase,
            ...(event.task.modelToolCallId !== undefined
              ? { modelToolCallId: event.task.modelToolCallId }
              : {}),
          });
        },
      });
      const pipeline = new ToolPipeline({
        registry,
        policy: approvalPolicy,
        log,
        jobs,
        tier,
        asyncTasks,
        asyncPolicy: {
          enabled: process.env.BOTWORK_ASYNC_TOOLS !== "0",
        },
        ...(pluginOptions.gate ? { gate: pluginOptions.gate } : {}),
        ...(pluginOptions.shaper ? { shaper: pluginOptions.shaper } : {}),
        ...(pluginOptions.outputGuardrailsFor
          ? { outputGuardrailsFor: pluginOptions.outputGuardrailsFor }
          : {}),
        ...(pluginOptions.withheldMessage !== undefined
          ? { withheldMessage: pluginOptions.withheldMessage }
          : {}),
      });
      let mcpToolsChangedHandler: ((info: McpToolsChangedInfo) => void) | undefined;
      service = {
        registry,
        asyncTasks,
        pipeline,
        jobs,
        guard,
        guardFor, /* loopcont49 */
        workspacePolicy,
        approvalPolicy,
        backend,
        registerMcpServer: (client, serverId, options) =>
          registerMcpServer(registry, client, serverId, {
            log,
            // 晚绑定的委托壳：执行器在注册时捕获的是本 options，
            // 调用前校验的刷新路径走的也是它——故此处恒传一个转
            // 发到「当前已挂处理器」的回调，后挂的处理器对先注册
            // 的服务器同样生效（attach 语义完整，不留窗口）。
            onToolsChanged: (info) => {
              mcpToolsChangedHandler?.(info);
            },
            ...(options?.protocolVersion !== undefined
              ? { protocolVersion: options.protocolVersion }
              : {}),
            ...(options?.classifyTool !== undefined ? { classifyTool: options.classifyTool } : {}),
            ...(options?.gateToolCall !== undefined ? { gateToolCall: options.gateToolCall } : {}),
            ...(options?.onToolSettled !== undefined
              ? { onToolSettled: options.onToolSettled }
              : {}),
            ...(options?.publishImage !== undefined ? { publishImage: options.publishImage } : {}),
          }),
        attachMcpToolsChangedHandler: (handler) => {
          mcpToolsChangedHandler = handler;
        },
        attachGate: (gate) => {
          pipeline.attachGate(gate);
        },
        attachMediaPublisher: (publisher) => {
          mediaPublisher = publisher;
        },
      };
      host.provide(fiber, "tools", service);
      return () => {
        jobs.close();
      };
    },
  };
  return {
    options,
    service: () => {
      if (!service) throw new Error("tools plugin not started yet");
      return service;
    },
  };
}
