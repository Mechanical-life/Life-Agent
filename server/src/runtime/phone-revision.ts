// 手机桥 revision 叶（D108 解耦）：phone-approvals（B4）/
// phone-actions/phone-tasks（B5）三桥此前各持一份同构副本——
// listeners Set＋rev 计数＋revision/subscribe＋bump 通知
// （先 rev+=1、快照 [...listeners] 逐个 try/catch 调用，监听器
// 抛错不许反噬事件落盘/动作状态机）。三面收口本叶单本体，
// 各桥留原名 revision()/subscribe() 委托、事件类型过滤仍在
// 各桥（过滤集三面不同，异形不并）；dispose 本体（D150：
// approvals/tasks 两桥逐字同体）收口本叶 dispose——幂等旗
// 随 revisions 实例走（每桥一份、生命周期同桥），先置旗、
// 再退订日志、后清监听器，退订抛错时旗已置且不清监听器、
// 二次 dispose no-op，与原两桥口径逐字一致；actions 无
// dispose 面、不调用本方法，行为零改。
// subscribe 本体收口 listener-set 叶（D148），不进 runtime/
// index 公共面（内部接缝）；计数只在内存、进程重启归零的
// 口径不变。
import { subscribeListener } from "./listener-set.js"; /* D148 */

export class PhoneRevision {
  private readonly listeners = new Set<() => void>();
  private rev = 0;
  private disposed = false; /* D150 */

  revision(): number {
    return this.rev;
  }

  subscribe(listener: () => void): () => void {
    return subscribeListener(this.listeners, listener); /* D148 */
  }

  bump(): void {
    this.rev += 1;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // 监听器（通道 watch 等待者）抛错不许反噬调用方路径。
      }
    }
  }

  /** 清空监听器（各桥 dispose 时调用；rev 不归零，同原口径）。 */
  clear(): void {
    this.listeners.clear();
  }

  /** 幂等退订（D150）：先置旗、再退订日志、后清监听器。 */
  dispose(unsubscribeLog: () => void): void {
    if (this.disposed) return;
    this.disposed = true;
    unsubscribeLog();
    this.clear();
  }
}
