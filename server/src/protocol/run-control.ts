// run 暂停闸（T-84 批四，执行舱）：协议面持有的协作式暂停开关。
// 循环只依赖 RunPauseControl 两问（见 kernel/loop/types.ts）；本类
// 管置位/清位/唤醒，与 server 的 runControls 同生命周期（run 受理
// 时建、终局 finally 摘）。等待必须对取消信号响应：暂停中取消要
// 立即解开等待，由循环在醒后按 cancelled 收口。
import type { RunPauseControl } from "../kernel/loop/types.js";

export class RunPauseGate implements RunPauseControl {
  private requested = false;
  private waiters = new Set<() => void>();

  /** 受理暂停：置位。已置位重复调用无副作用（端点幂等 202）。 */
  requestPause(): void {
    this.requested = true;
  }

  /** 受理恢复：清位并唤醒全部等待者。未置位调用无副作用。 */
  requestResume(): void {
    if (!this.requested) return;
    this.requested = false;
    this.release();
  }

  isPauseRequested(): boolean {
    return this.requested;
  }

  /** run 终局摘除时调用：防御性解开残留等待（正常路径循环已收口）。 */
  dispose(): void {
    this.release();
  }

  private release(): void {
    const pending = [...this.waiters];
    this.waiters.clear();
    for (const done of pending) done();
  }

  waitWhilePaused(signal?: AbortSignal): Promise<void> {
    if (!this.requested || signal?.aborted) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = (): void => {
        this.waiters.delete(done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      this.waiters.add(done);
      signal?.addEventListener("abort", done, { once: true });
    });
  }
}
