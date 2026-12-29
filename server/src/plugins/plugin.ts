// plugins 层装配：经批 1 能力缝挂载为 "plugins" 服务，依赖 event-log 与
// tools 两条缝。PluginHost 本体不经内核也可独立构造（测试/协议层直用）；
// 本包装负责把宿主接到框架的注册表与日志上，并以 provide 暴露服务面。
import type { VendorAdapter } from "../access/index.js";
import type { EventLog } from "../kernel/event-log.js";
import type { Host, PluginOptions } from "../kernel/host.js";
import type { GovernancePolicy } from "../runtime/policy.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { ToolsService } from "../tools/plugin.js";
import type { EntitlementRefresher } from "./entitlement.js";
import { HostedPluginActions } from "./hosted-actions.js";
import { PluginHost, type PluginHostOptions } from "./host.js";
import { createMarketClient } from "./market.js";
import { PluginSidebarService } from "./sidebar.js";
import { PluginStore } from "./store.js";
import type { TrustList } from "./signature.js";
import { PluginVisibilityService } from "./visibility.js";

export interface PluginsPluginOptions {
  /** 插件数据目录（注册表投影落 <dataDir>/plugins）。 */
  dataDir: string;
  trustList: TrustList;
  /** 治理策略（批四十一）：透传 PluginHost 消费 signature 旋钮；缺省强制验签。 */
  governancePolicy?: GovernancePolicy;
  /** 与网关共享的适配器表（供应商贡献增删处）。 */
  adapters: Map<string, VendorAdapter>;
  secrets: PluginHostOptions["secrets"];
  localInstallRoots: readonly string[];
  fetchBundle?: PluginHostOptions["fetchBundle"];
  httpFetch?: PluginHostOptions["httpFetch"];
  mcpConnect?: PluginHostOptions["mcpConnect"];
  /**
   * 市场基址（窄口批 A）：在场才构造托管票四动作面——缺省不传
   * ＝窄口关（托管票插件面维持整组 404，与 1.8.0 逐字一致）。
   */
  marketBaseUrl?: string;
  /** 平台域名单（窄口批 A）：托管闸端点域校验用（装配以市场基址主机名注入）。 */
  platformHosts?: readonly string[];
  /** 权益密钥槽（窄口批 A，AF_PLUGIN_ENTITLEMENT_SECRET）：透传 host 与四动作面。 */
  entitlementSecret?: string;
  /**
   * 权益断言刷新面（窄口点亮收尾小批）：透传 PluginHost——断言过
   * 期时调用前经此面续签；缺省不传＝无刷新能力（过期即拒、重装
   * 可恢复），与未接线时行为逐字一致。
   */
  entitlementRefresh?: EntitlementRefresher;
}

export interface PluginsService {
  host: PluginHost;
  store: PluginStore;
  /** 可见性服务（窄口批 A）：loop 组装过滤与工具数事实句共用。 */
  visibility: PluginVisibilityService;
  /** 侧边栏扩展点解析（身体 B6-①）：faces 工作台面与 host 同源折叠。 */
  sidebar: PluginSidebarService;
  /** 托管票四动作面（窄口批 A）：仅 marketBaseUrl 在场时构造。 */
  hostedActions?: HostedPluginActions;
}

export interface PluginsPluginHandle {
  options: PluginOptions;
  service: () => PluginsService;
}

export function pluginsPlugin(host: Host, pluginOptions: PluginsPluginOptions): PluginsPluginHandle {
  let service: PluginsService | undefined;
  const options: PluginOptions = {
    name: "plugins",
    inject: ["event-log", "tools"],
    apply: (fiber) => {
      const log = fiber.use<EventLog>("event-log");
      const tools = fiber.use<ToolsService>("tools");
      const store = new PluginStore(`${pluginOptions.dataDir}/plugins`).load();
      // 可见性服务（窄口批 A）：恒构造——host 调用期复核与 loop
      // 组装过滤共用同一份归属事实；四动作面仅市场基址在场时建。
      const visibility = new PluginVisibilityService({ log, store });
      const pluginHost = new PluginHost({
        log,
        store,
        visibility,
        ...(pluginOptions.entitlementSecret
          ? { entitlementSecret: pluginOptions.entitlementSecret }
          : {}),
        ...(pluginOptions.entitlementRefresh
          ? { entitlementRefresh: pluginOptions.entitlementRefresh }
          : {}),
        trustList: pluginOptions.trustList,
        ...(pluginOptions.governancePolicy
          ? { governancePolicy: pluginOptions.governancePolicy }
          : {}),
        toolRegistry: tools.registry,
        adapters: pluginOptions.adapters,
        secrets: pluginOptions.secrets,
        toolExecutor: async (tool, args, ctx) => {
          const outcome = await tools.pipeline.invoke(tool, args, {
            sessionId: ctx.sessionId,
            ...(ctx.actor ? { actor: ctx.actor } : {}),
          });
          if (outcome.status !== "ok") {
            throw new Error(outcome.text);
          }
          return { text: outcome.text };
        },
        localInstallRoots: pluginOptions.localInstallRoots,
        ...(pluginOptions.fetchBundle ? { fetchBundle: pluginOptions.fetchBundle } : {}),
        ...(pluginOptions.httpFetch ? { httpFetch: pluginOptions.httpFetch } : {}),
        ...(pluginOptions.mcpConnect ? { mcpConnect: pluginOptions.mcpConnect } : {}),
      });
      const hostedActions = pluginOptions.marketBaseUrl
        ? new HostedPluginActions({
            host: pluginHost,
            store,
            log,
            visibility,
            market: createMarketClient(pluginOptions.marketBaseUrl),
            trustList: pluginOptions.trustList,
            ...(pluginOptions.entitlementSecret
              ? { entitlementSecret: pluginOptions.entitlementSecret }
              : {}),
            ...(pluginOptions.platformHosts
              ? { platformHosts: pluginOptions.platformHosts }
              : {}),
          })
        : undefined;
      service = {
        host: pluginHost,
        store,
        visibility,
        sidebar: new PluginSidebarService({ host: pluginHost, visibility }),
        ...(hostedActions ? { hostedActions } : {}),
      };
      host.provide(fiber, "plugins", service);
    },
  };
  return {
    options,
    service: () => {
      if (!service) throw new Error("plugins plugin not started yet");
      return service;
    },
  };
}
