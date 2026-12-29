// browser 层装配：经批 1 能力缝挂载为 "browser" 服务，依赖
// event-log 缝。内容：附件面＋保险库＋BrowserManager＋viewer 链接。
// 中断通道（接管/登录墙的裁决面）在装配期由进程入口经 attachHub
// 注入（protocol 插件与 browser 插件互不直连，装配层缝合）。
import type { EventLog } from "../kernel/event-log.js";
import type { Host, PluginOptions } from "../kernel/host.js";
import type { ToolRegistry } from "../tools/registry.js";
import { AttachmentStore } from "./attachments.js";
import { BrowserManager, type BrowserManagerOptions } from "./manager.js";
import type { RemoteBrowserConfig } from "./remote.js";
import { registerBrowserTools } from "./tools.js";
import { CredentialVault, type SiteCredential } from "./vault.js";

export interface BrowserPluginOptions {
  /** 附件落盘目录（框架数据目录下）。 */
  attachmentsDir: string;
  credentials?: readonly SiteCredential[];
  /** 远程后端配置（T-155 接线批）：透传给 BrowserManager。 */
  remote?: RemoteBrowserConfig;
  manager?: Partial<
    Pick<
      BrowserManagerOptions,
      "maxConcurrent" | "idleMs" | "viewport" | "executable" | "takeoverTimeoutMs" | "loginTimeoutMs"
    >
  >;
}

export interface BrowserService {
  manager: BrowserManager;
  attachments: AttachmentStore;
  vault: CredentialVault;
  registerTools: (registry: ToolRegistry) => void;
  shutdown: () => Promise<void>;
}

export interface BrowserPluginHandle {
  options: PluginOptions;
  service: () => BrowserService;
}

export function browserPlugin(
  host: Host,
  pluginOptions: BrowserPluginOptions,
): BrowserPluginHandle {
  let service: BrowserService | undefined;
  const options: PluginOptions = {
    name: "browser",
    inject: ["event-log"],
    apply: (fiber) => {
      const log = fiber.use<EventLog>("event-log");
      const attachments = new AttachmentStore(pluginOptions.attachmentsDir);
      const vault = new CredentialVault(pluginOptions.credentials ?? []);
      const manager = new BrowserManager({
        log,
        attachments,
        vault,
        ...(pluginOptions.remote ? { remote: pluginOptions.remote } : {}),
        ...(pluginOptions.manager ?? {}),
      });
      service = {
        manager,
        attachments,
        vault,
        registerTools: (registry) => registerBrowserTools(registry, manager),
        shutdown: () => manager.closeAll(),
      };
      host.provide(fiber, "browser", service);
      return () => manager.closeAll();
    },
  };
  return {
    options,
    service: () => {
      if (!service) throw new Error("browser plugin not started yet");
      return service;
    },
  };
}
