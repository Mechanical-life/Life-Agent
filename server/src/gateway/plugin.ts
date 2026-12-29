// gateway 层装配：经能力缝挂载为 "gateway" 服务，依赖 model-access 与
// event-log 两条缝（声明式 inject，未齐不启动——批 1 生命周期语义）。
import type { EventLog } from "../kernel/event-log.js";
import type { Host, PluginOptions } from "../kernel/host.js";
import type { ModelAccessService } from "../access/plugin.js";
import type { KeyQuotaLedger } from "../access/key-ledger.js";
import type { HttpTransport } from "../access/types.js";
import { Gateway, type GatewayConfig, type RouteConfig, type ToolImageResolver } from "./gateway.js";
import type { BudgetLimits } from "./budget.js";
import type { ChainEntry } from "./gateway.js";

export interface GatewayPluginOptions {
  transport: HttpTransport;
  routes: RouteConfig;
  budgetLimits?: BudgetLimits;
  baseUrlOverrides?: GatewayConfig["baseUrlOverrides"];
  timeoutMs?: number;
  directFallback?: ChainEntry;
  env?: NodeJS.ProcessEnv;
  credentialResolver?: GatewayConfig["credentialResolver"];
  backoffMs?: GatewayConfig["backoffMs"];
  sleep?: GatewayConfig["sleep"];
  /**
   * Key 配额账本（T-84 批二十四装配普查补接）：此前工厂没有这个
   * 槽，生产装配下 Gateway 的 keyLedger 恒缺席——批二十 MF-10 的
   * 401 记账停用、配额过滤、限流冷却全只在直构 Gateway 的测试
   * 里活过。装配侧建单例注入（同一实例另喂 OpenRouter 对账器）。
   */
  keyLedger?: KeyQuotaLedger;
  /** U4 工具结果图解析面（构造期可得时注入；晚绑定走 Gateway.attachToolImageResolver）。 */
  toolImageResolver?: ToolImageResolver;
}

export interface GatewayPluginHandle {
  options: PluginOptions;
  /** 插件启动后可取的网关实例（装配/测试用）。 */
  gateway: () => Gateway;
}

export function gatewayPlugin(host: Host, pluginOptions: GatewayPluginOptions): GatewayPluginHandle {
  let instance: Gateway | undefined;
  const options: PluginOptions = {
    name: "gateway",
    inject: ["model-access", "event-log"],
    apply: (fiber) => {
      const access = fiber.use<ModelAccessService>("model-access");
      const log = fiber.use<EventLog>("event-log");
      instance = new Gateway({
        log,
        adapters: access.adapters,
        transport: pluginOptions.transport,
        routes: pluginOptions.routes,
        registry: access.registry,
        ...(pluginOptions.budgetLimits ? { budgetLimits: pluginOptions.budgetLimits } : {}),
        ...(pluginOptions.baseUrlOverrides ? { baseUrlOverrides: pluginOptions.baseUrlOverrides } : {}),
        ...(pluginOptions.timeoutMs !== undefined ? { timeoutMs: pluginOptions.timeoutMs } : {}),
        ...(pluginOptions.directFallback ? { directFallback: pluginOptions.directFallback } : {}),
        ...(pluginOptions.env ? { env: pluginOptions.env } : {}),
        ...(pluginOptions.credentialResolver
          ? { credentialResolver: pluginOptions.credentialResolver }
          : {}),
        ...(pluginOptions.backoffMs ? { backoffMs: pluginOptions.backoffMs } : {}),
        ...(pluginOptions.sleep ? { sleep: pluginOptions.sleep } : {}),
        ...(pluginOptions.keyLedger ? { keyLedger: pluginOptions.keyLedger } : {}),
        ...(pluginOptions.toolImageResolver
          ? { toolImageResolver: pluginOptions.toolImageResolver }
          : {}),
      });
      host.provide(fiber, "gateway", instance);
    },
  };
  return {
    options,
    gateway: () => {
      if (!instance) throw new Error("gateway plugin not started yet");
      return instance;
    },
  };
}
