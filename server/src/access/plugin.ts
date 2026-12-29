// access 层装配：经批 1 能力缝挂载为 "model-access" 服务
// （注册表＋适配器集＋托管工具面＋服务端会话链），消费方以 inject 声明。
import type { Host, PluginOptions } from "../kernel/host.js";
import type { ProviderRegistry } from "../kernel/services.js";
import { CapabilityRegistry } from "./capabilities.js";
import { REGISTRY_SEED } from "./registry-data.js";
import { HostedTools } from "./hosted.js";
import { ServerSessionStore } from "./session.js";
import { createAllAdapters } from "./vendors.js";
import type { HttpTransport, VendorAdapter } from "./types.js";

export interface ModelAccessService {
  registry: CapabilityRegistry;
  adapters: ReadonlyMap<string, VendorAdapter>;
  hosted: HostedTools;
  sessions: ServerSessionStore;
}

export interface ModelAccessPluginOptions {
  transport: HttpTransport;
  registry?: CapabilityRegistry;
  adapters?: ReadonlyMap<string, VendorAdapter>;
  /** 给定则把本服务同时登记进协商注册表（广告 models 能力）。 */
  providerRegistry?: ProviderRegistry;
}

export function createModelAccessService(options: ModelAccessPluginOptions): ModelAccessService {
  return {
    registry: options.registry ?? new CapabilityRegistry(REGISTRY_SEED),
    adapters: options.adapters ?? createAllAdapters(),
    hosted: new HostedTools({ transport: options.transport }),
    sessions: new ServerSessionStore(),
  };
}

export function modelAccessPlugin(
  host: Host,
  options: ModelAccessPluginOptions,
): PluginOptions {
  return {
    name: "model-access",
    apply: (fiber) => {
      const service = createModelAccessService(options);
      host.provide(fiber, "model-access", service);
      options.providerRegistry?.register(fiber, {
        service: "model-access",
        providerId: "builtin",
        value: service,
        capabilities: { models: 1 },
      });
    },
  };
}
