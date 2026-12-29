// 工作台侧边栏扩展点解析（身体 B6-①，2026-11-30）：把已安装插件
// 的 contributions.ui 声明折叠成「当前 actor 应看到的侧边栏条目」。
// 这是 P-肢20 的框架侧消费关口——站点工作台经 faces 的
// GET /api/workbench/sidebar 取本投影渲染，渲染本体在站点树。
//
// 呈现四闸（fail-closed，任一不过即不出现；不出现不解释、不泄露
// 存在性，与工具可见性同一口径）：
//   1) 记录 state === "enabled"（disabled/frozen/deprecated 等皆不现）；
//   2) grants.contributions.ui === true（未授予即不存在；旧记录无
//      此字段＝undefined，按未授予读）；
//   3) visibility.isVisibleTo(record, actor)（归属/平台共享/per-bot
//      停用，与工具面共用同一份事实，不另算）；
//   4) 付费件（requiresEntitlement）只对权益断言绑定的 bot 呈现，
//      且断言未过期——断言绑定/时效在此只读投影（签名复验在调用
//      期由 host 完成，呈现面不持密钥）；无断言/已过期即不现。
// 条目形状由 manifest 校验保证（slot/目标/图标 token 都已在装时
// 验过），本面只投影、不再校验、不改写。
// 排序全序确定性：order 升序 → 插件名 → 插件 id → 条目 id。

import type { ActorRef } from "../kernel/events.js";
import type { PluginHost } from "./host.js";
import type { PluginUiTarget } from "./manifest.js";
import type { InstalledPlugin } from "./store.js";
import type { PluginVisibilityService } from "./visibility.js";
import { compareStrings } from "../runtime/value-checks.js"; /* D167 */

export interface SidebarEntryView {
  pluginId: string;
  pluginName: string;
  entryId: string;
  label: string;
  icon?: string;
  order: number;
  target: PluginUiTarget;
}

export interface PluginSidebarDeps {
  host: PluginHost;
  visibility: PluginVisibilityService;
  /** 测试注入口（毫秒，与权益断言 exp 同单位）；缺省 Date.now。 */
  now?: () => number;
}

export class PluginSidebarService {
  constructor(private readonly deps: PluginSidebarDeps) {}

  /** 当前 actor 的侧边栏条目投影（已过四闸、已排序）。 */
  listFor(actor: ActorRef | undefined): SidebarEntryView[] {
    const entries: SidebarEntryView[] = [];
    for (const record of this.deps.host.list()) {
      if (!this.passesGates(record, actor)) continue;
      for (const entry of record.manifest.contributions.ui ?? []) {
        entries.push({
          pluginId: record.id,
          pluginName: record.manifest.name,
          entryId: entry.id,
          label: entry.label,
          ...(entry.icon ? { icon: entry.icon } : {}),
          order: entry.order ?? 0,
          target: entry.target,
        });
      }
    }
    // 字符串序用码点比较不用 localeCompare：全序须与进程 ICU/语言
    // 环境无关、同输入恒同输出（Fable B6 复核 P2）。
    const byText = compareStrings; /* D167 */
    entries.sort(
      (a, b) =>
        a.order - b.order ||
        byText(a.pluginName, b.pluginName) ||
        byText(a.pluginId, b.pluginId) ||
        byText(a.entryId, b.entryId),
    );
    return entries;
  }

  private passesGates(record: InstalledPlugin, actor: ActorRef | undefined): boolean {
    if (record.state !== "enabled") return false;
    if (record.grants.contributions.ui !== true) return false;
    if (!(record.manifest.contributions.ui ?? []).length) return false;
    if (!this.deps.visibility.isVisibleTo(record, actor)) return false;
    if (record.requiresEntitlement) {
      const assertion = record.entitlement;
      if (!assertion) return false;
      if (!actor?.botId || assertion.botId !== actor.botId) return false;
      if (assertion.pluginId !== record.id) return false;
      if (assertion.exp <= (this.deps.now ?? Date.now)()) return false;
    }
    return true;
  }
}
