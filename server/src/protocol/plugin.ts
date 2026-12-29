// protocol 层装配：经批 1 能力缝挂载为 "protocol" 服务，依赖 event-log 缝。
// 装配内容：组件目录＋中断通道＋协议桥＋审批通道（LoopApprover 实现）。
// HTTP 服务器不在插件内启动（监听是进程入口的事），经 server.ts 工厂另行装配。
import type { EventLog } from "../kernel/event-log.js";
import type { Host, PluginOptions } from "../kernel/host.js";
import type { PriceBook } from "../kernel/loop/pricing.js";
import { ProtocolApprover } from "./approver.js";
import { ProtocolBridge } from "./bridge.js";
import { createDefaultCatalog, type ComponentCatalog } from "./catalog.js";
import { InterruptHub } from "./interrupts.js";
import type { ProtocolStore } from "./store.js";

export interface ProtocolPluginOptions {
  /** "vendor/track/model"——投影计费折算键（与循环装配同值）。 */
  modelKey: string;
  priceBook?: PriceBook;
  catalog?: ComponentCatalog;
  /** 审批中断默认超时（无人裁决自动 deny 的截止）。 */
  approvalTimeoutMs?: number;
  /**
   * 托管形态审批等待覆盖值（批三十三，毫秒）：只对托管 actor 的
   * 审批生效（缺省 30 分钟在 approval-timeout.ts），本地形态的等待
   * 钟仍由 approvalTimeoutMs／hub 缺省决定。
   */
  hostedApprovalTimeoutMs?: number;
  /**
   * 协议持久状态库（T-84 批二，FW-01）：注入则未决中断落盘＋
   * 装配时 recover() 收回上次进程的未决项；缺省纯内存（既有
   * 装配行为不变）。
   */
  store?: ProtocolStore;
}

export interface ProtocolService {
  bridge: ProtocolBridge;
  hub: InterruptHub;
  approver: ProtocolApprover;
  catalog: ComponentCatalog;
}

export interface ProtocolPluginHandle {
  options: PluginOptions;
  service: () => ProtocolService;
}

export function protocolPlugin(
  host: Host,
  pluginOptions: ProtocolPluginOptions,
): ProtocolPluginHandle {
  let service: ProtocolService | undefined;
  const options: PluginOptions = {
    name: "protocol",
    inject: ["event-log"],
    apply: (fiber) => {
      const log = fiber.use<EventLog>("event-log");
      const catalog = pluginOptions.catalog ?? createDefaultCatalog();
      const store = pluginOptions.store;
      const hub = new InterruptHub(log, {
        ...(pluginOptions.approvalTimeoutMs !== undefined
          ? { defaultTimeoutMs: pluginOptions.approvalTimeoutMs }
          : {}),
        ...(store
          ? {
              store: {
                save: (record) => store.savePendingInterrupt(record),
                remove: (id) => store.removePendingInterrupt(id),
                loadAll: () => store.loadPendingInterrupts(),
              },
            }
          : {}),
      });
      if (store) hub.recover();
      const bridge = new ProtocolBridge(log, {
        modelKey: pluginOptions.modelKey,
        ...(pluginOptions.priceBook ? { priceBook: pluginOptions.priceBook } : {}),
        catalogComponents: catalog.ids(),
      });
      service = {
        bridge,
        hub,
        approver: new ProtocolApprover(hub, {
          ...(pluginOptions.hostedApprovalTimeoutMs !== undefined
            ? { hostedTimeoutMs: pluginOptions.hostedApprovalTimeoutMs }
            : {}),
        }),
        catalog,
      };
      host.provide(fiber, "protocol", service);
    },
  };
  return {
    options,
    service: () => {
      if (!service) throw new Error("protocol plugin not started yet");
      return service;
    },
  };
}
