// 插件工具可见性（托管面插件启用窄口批 A，2026-11-22）：设计正本
// hosted-plugin-narrow-gate-design-2026-11-22.md §四。核心新增——
// 插件工具不再进程共享无过滤：可见性按市场归属折叠判定，两层共
// 用本服务这一份事实（不许另算一份）：
//
// - 组装期（可见性）：loop 构建工具面与工具数事实句按
//   filterDefs/countVisible 取过滤后集合；
// - 调用期（安全面）：PluginHost.invokeTool 经 checkCallable 复核
//   归属/enabled/平台禁用/每-bot 停用四项（权益断言是第四项的付费
//   扩展，在 host 内凭密钥槽续查）。
//
// 归属缺省按形态分态（DS P0-1 采纳）：无市场归属的件（站长装的、
// 平台预置的）——自托管形态视为平台共享（全 bot 可见，保既有部
// 署零回退）；托管形态 fail-closed 不可见，除非记录显式标记
// shared: true（只能由平台经 host.setShared 标记，第三方 manifest
// 自带 shared 一律不读——Fable P0-3）。
//
// 缓存纪律（设计 §七.4）：归属/停用折叠以事件驱动失效（订阅
// plugin/market-action 事件即失效，不靠 TTL）；记录状态（enabled/
// 平台禁用）每次直读 store 投影，不经缓存。
import { EventTypes, type ActorRef, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { isHostedUserId } from "../protocol/hosted-ticket.js";
import type { ToolDef } from "../tools/types.js";
import { foldMarketOwnership, type MarketOwnership } from "./market.js";
import type { InstalledPlugin, PluginStore } from "./store.js";

/**
 * 每-bot 停用集折叠：market-action 流里的 disable/enable 事件（actor
 * 须带 botId——停用是「某 bot 的视图」事实，无 botId 不成集）；
 * uninstall（非 refused）清该 bot 对该件的停用标记（卸载后重装不
 * 许继承旧停用）。与归属同哲学：事件是真源，本集是投影。
 */
export function foldBotPluginDisabled(events: readonly SessionEvent[]): Map<string, Set<string>> {
  const byBot = new Map<string, Set<string>>();
  for (const event of events) {
    if (event.type !== EventTypes.PluginMarketAction) continue;
    const botId = event.actor?.botId;
    if (!botId) continue;
    const data = (event.data ?? {}) as { action?: unknown; plugin?: unknown; via?: unknown };
    if (typeof data.plugin !== "string") continue;
    if (data.action === "disable") {
      let set = byBot.get(botId);
      if (!set) {
        set = new Set();
        byBot.set(botId, set);
      }
      set.add(data.plugin);
    } else if (data.action === "enable" || (data.action === "uninstall" && data.via !== "refused")) {
      byBot.get(botId)?.delete(data.plugin);
    }
  }
  return byBot;
}

export type PluginCallCheck =
  | { ok: true }
  | {
      ok: false;
      /** 内部审计用真实原因；对模型呈现时一律同形为 tool_not_found。 */
      reason:
        | "not-owner"
        | "hosted-unowned"
        | "disabled-for-bot"
        | "platform-disabled";
    };

export interface PluginVisibilityDeps {
  log: EventLog;
  store: PluginStore;
}

export class PluginVisibilityService {
  private ownershipCache: Map<string, MarketOwnership> | null = null;
  private disabledCache: Map<string, Set<string>> | null = null;

  constructor(private readonly deps: PluginVisibilityDeps) {
    // 事件驱动失效：任一市场动作落账即弃缓存，下次读取现折叠。
    deps.log.subscribe((event) => {
      if (event.type === EventTypes.PluginMarketAction) {
        this.ownershipCache = null;
        this.disabledCache = null;
      }
    });
  }

  /** 归属折叠（与卸载拒同一份 foldMarketOwnership，单一事实源）。 */
  ownership(): Map<string, MarketOwnership> {
    if (!this.ownershipCache) {
      this.ownershipCache = foldMarketOwnership(
        this.deps.log.queryAudit({ type: EventTypes.PluginMarketAction }),
      );
    }
    // loop101: callers must not poison the cache by mutating the map.
    return new Map([...this.ownershipCache].map(([k, v]) => [k, { ...v, ...(v.owner ? { owner: { ...v.owner } } : {}) }]));
  }

  /** 某 bot 的停用集（per-bot disable 的投影）。 */
  disabledFor(botId: string | undefined): ReadonlySet<string> {
    if (!botId) return EMPTY_SET;
    if (!this.disabledCache) {
      this.disabledCache = foldBotPluginDisabled(
        this.deps.log.queryAudit({ type: EventTypes.PluginMarketAction }),
      );
    }
    const set = this.disabledCache.get(botId);
    return set ? new Set(set) : EMPTY_SET; /* loop101: copy, not cache */
  }

  /** 记录的归属 bot（无市场归属/归属 actor 无 botId 时为 undefined）。 */
  ownerBotId(pluginId: string): string | undefined {
    return this.ownership().get(pluginId)?.owner?.botId;
  }

  /**
   * 可见性判定（组装期与调用期共用）：归属 bot 本人可见；平台显式
   * shared 可见；无归属件自托管共享、托管 fail-closed；per-bot 已
   * 停用不可见。记录本身不在活（disabled/deprecated/uninstalled）
   * 的另由调用方按 state 判（注册表里本无其工具）。
   */
  isVisibleTo(record: InstalledPlugin, actor: ActorRef | undefined): boolean {
    const botId = actor?.botId;
    if (botId && this.disabledFor(botId).has(record.id)) return false;
    // loop101: an explicit platform-shared mark wins over market
    // ownership (shared was unreachable once any owner existed).
    if (record.shared === true) return true;
    const ownerBotId = this.ownerBotId(record.id);
    if (ownerBotId) return botId === ownerBotId;
    return !isHostedUserId(actor?.userId);
  }

  /** 工具定义面的可见性：非插件工具恒可见；插件工具按记录判定
   * （记录缺失＝已卸载残留，fail-closed 不可见）。 */
  defVisibleTo(def: ToolDef, actor: ActorRef | undefined): boolean {
    if (def.source !== "plugin") return true;
    if (!def.pluginId) return false; /* loop101: plugin def without id is residual, fail-closed */
    const record = this.deps.store.get(def.pluginId);
    if (!record) return false;
    return this.isVisibleTo(record, actor);
  }

  /** 组装期过滤：保持原序，只剔不可见的插件工具。 */
  filterDefs(defs: readonly ToolDef[], actor: ActorRef | undefined): ToolDef[] {
    return defs.filter((def) => this.defVisibleTo(def, actor));
  }

  /**
   * 调用期复核的归属面（host.invokeTool 消费）：与可见性同规，另
   * 把平台禁用态（deprecated＝平台下架）单列——disabled 态由
   * host 的 isLive 先行拦下，这里只管归属/共享/per-bot 停用/弃用。
   */
  checkCallable(record: InstalledPlugin, actor: ActorRef | undefined): PluginCallCheck {
    if (record.state === "deprecated") return { ok: false, reason: "platform-disabled" };
    const botId = actor?.botId;
    if (botId && this.disabledFor(botId).has(record.id)) {
      return { ok: false, reason: "disabled-for-bot" };
    }
    if (record.shared === true) return { ok: true }; /* loop101: shared wins, as isVisibleTo */
    const ownerBotId = this.ownerBotId(record.id);
    if (ownerBotId) {
      return botId === ownerBotId ? { ok: true } : { ok: false, reason: "not-owner" };
    }
    if (isHostedUserId(actor?.userId)) return { ok: false, reason: "hosted-unowned" };
    return { ok: true };
  }
}

const EMPTY_SET: ReadonlySet<string> = new Set();
