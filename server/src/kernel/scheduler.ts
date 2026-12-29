// 定时调度最小集（内核自研）：注册/取消/到点回调，单 timer 驱动最近期限。
// DSH 出厂只有会话内提醒、无守护式调度（调研定案：自研），本批只做支撑
// 后续整合/回收任务的最小集：一次性 at ＋ 定频 every；不做 cron 表达式。
// 每次注册/取消/触发都经 record 钩子外报（集成层接事件日志入账）。

import { callIsolatedHook } from "../runtime/persist-guard.js"; /* D155 */
import { newRangeError } from "../runtime/range-error.js"; /* D243 */
import { clearTimeoutValue } from "../runtime/clear-timeout-value.js"; /* D251 */
import { setTimeoutValue } from "../runtime/set-timeout-value.js"; /* D254 */
import { newTypeError } from "../runtime/type-error.js"; /* D255 */

export interface ScheduleEntryInfo {
  id: string;
  /** 下一次触发时刻（epoch 毫秒）。 */
  at: number;
  /** 定频间隔（毫秒）；一次性条目无此字段。 */
  intervalMs?: number;
}

interface Entry extends ScheduleEntryInfo {
  callback: () => void;
}

function entryInfo(entry: Entry): ScheduleEntryInfo {
  return entry.intervalMs === undefined
    ? { id: entry.id, at: entry.at }
    : { id: entry.id, at: entry.at, intervalMs: entry.intervalMs };
}

export interface SchedulerOptions {
  /** 时钟注入（测试用），默认 Date.now。 */
  now?: () => number;
  /** 回调抛错时的上报面（不吞、不中断其余条目）。 */
  onError?: (error: unknown, id: string) => void;
  /** 生命周期记录钩子：schedule/cancel/fired，集成层据此入事件日志。 */
  record?: (type: "schedule/registered" | "schedule/cancelled" | "schedule/fired", info: ScheduleEntryInfo) => void;
}

export class Scheduler {
  private readonly now: () => number;
  private readonly onError: ((error: unknown, id: string) => void) | undefined;
  private readonly record: SchedulerOptions["record"] | undefined;
  private entries = new Map<string, Entry>();
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(options: SchedulerOptions = {}) {
    // loop88: 钩子非函数原在触发时才裸崩（now）或被吞（record），
    // 装配错误须构造期响亮失败。
    for (const key of ["now", "onError", "record"] as const) {
      if (options[key] !== undefined && typeof options[key] !== "function") {
        throw newTypeError(`Scheduler: option "${key}" must be a function`);
      }
    }
    this.now = options.now ?? (() => Date.now());
    this.onError = options.onError;
    this.record = options.record;
  }

  /** 注册一次性调度；id 重复抛错（fail-closed，不静默覆盖）。返回取消函数。 */
  schedule(id: string, at: number | Date, callback: () => void): () => boolean {
    this.assertOpen(id, callback);
    const when = at instanceof Date ? at.getTime() : at;
    if (!Number.isFinite(when)) throw newTypeError(`Scheduler: invalid time for "${id}"`);
    this.entries.set(id, { id, at: when, callback });
    this.emitRecord("schedule/registered", { id, at: when });
    this.arm();
    return () => this.cancel(id);
  }

  /** 注册定频调度（首触在 now + intervalMs）。返回取消函数。 */
  every(id: string, intervalMs: number, callback: () => void): () => boolean {
    this.assertOpen(id, callback);
    // loop88: 亚毫秒间隔只会让 timer 以 1ms 忙转烧 CPU；下限 1ms 响亮拒。
    if (!Number.isFinite(intervalMs) || intervalMs < 1) {
      throw newRangeError(`Scheduler: interval for "${id}" must be at least 1ms`);
    }
    const at = this.now() + intervalMs;
    if (!Number.isFinite(at)) throw newTypeError(`Scheduler: invalid clock for "${id}"`);
    this.entries.set(id, { id, at, intervalMs, callback });
    this.emitRecord("schedule/registered", { id, at, intervalMs });
    this.arm();
    return () => this.cancel(id);
  }

  cancel(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    this.emitRecord("schedule/cancelled", entryInfo(entry));
    this.arm();
    return true;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  list(): ScheduleEntryInfo[] {
    return [...this.entries.values()]
      .map(({ id, at, intervalMs }) => (intervalMs === undefined ? { id, at } : { id, at, intervalMs }))
      .sort((a, b) => a.at - b.at);
  }

  get size(): number {
    return this.entries.size;
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeoutValue(this.timer);
    this.timer = null;
    this.entries.clear();
  }

  /** loopcont25: record 钩子（事件日志入账）抛错不回滚调度状态、
   * 不中断 fire 循环——记账故障只丢账面，不丢触发。 */
  private emitRecord(
    type: "schedule/registered" | "schedule/cancelled" | "schedule/fired",
    info: ScheduleEntryInfo,
  ): void {
    callIsolatedHook(this, () => this.record, type, info); /* D155 */
  }

  private assertOpen(id: string, callback: () => void): void {
    if (this.closed) throw new Error("Scheduler: scheduler is closed");
    // loop88: 非字符串 id 原可注册（has("123") 查不到、list 出数字 id），
    // 非函数 callback 到触发时才以 onError 形式迟报；注册期一并拒。
    if (typeof id !== "string" || !id) throw newTypeError("Scheduler: id is required");
    if (typeof callback !== "function") throw newTypeError(`Scheduler: callback for "${id}" must be a function`);
    if (this.entries.has(id)) throw new Error(`Scheduler: duplicate id "${id}"`);
  }

  /** loop88: 时钟读数非有限（注入坏 now）时返回 null——arm/fire 据此
   * 长睡重试，绝不以 NaN delay 触发 TimeoutNaNWarning 后 1ms 忙转。 */
  private safeNow(): number | null {
    const value = this.now();
    return Number.isFinite(value) ? value : null;
  }

  private arm(): void {
    if (this.timer) {
      clearTimeoutValue(this.timer);
      this.timer = null;
    }
    if (this.closed || !this.entries.size) return;
    let nearest = Infinity;
    for (const entry of this.entries.values()) {
      if (entry.at < nearest) nearest = entry.at;
    }
    // loopcont25: setTimeout delay 超过 2^31-1ms（约 24.8 天）会
    // 溢出成 ~1ms 立即触发——远期一次性条目（数月后的提醒）会
    // 提前误触并忙转。分段武装：每段至多上限，到段后 fire() 发现
    // 无到期条目只会重新 arm，不误触。
    const now = this.safeNow();
    const delay = now === null
      ? 2_147_483_647
      : Math.min(Math.max(0, nearest - now), 2_147_483_647);
    // 计时器保活（不 unref）：调度是常驻语义，close() 负责收尾；
    // unref 会让等待触发的进程在事件循环排空时提前退出、到点不触发。
    this.timer = setTimeoutValue(() => this.fire(), delay);
  }

  private fire(): void {
    this.timer = null;
    const now = this.safeNow();
    if (now === null) {
      this.arm(); // 坏时钟：不误触、不忙转，长睡后重试
      return;
    }
    const due = [...this.entries.values()].filter((entry) => entry.at <= now);
    for (const entry of due) {
      if (this.entries.get(entry.id) !== entry) continue; // 已被取消/替换
      // loop88: fired 记录须报本次计划时刻；原先定频条目先顺延 at
      // 再 emit，schedule-fire-stats 的 lastScheduledAt 记成了下一期。
      const firedInfo = entryInfo(entry);
      if (entry.intervalMs) {
        // 定频：从计划时刻顺延，跳过已错过的多期（不补跑风暴）。
        let next = entry.at + entry.intervalMs;
        while (next <= now) next += entry.intervalMs;
        entry.at = next;
      } else {
        this.entries.delete(entry.id);
      }
      this.emitRecord("schedule/fired", firedInfo);
      try {
        entry.callback();
      } catch (error) {
        // loopcont25: onError 本身抛错不许中断其余到期条目与
        // 重新武装——否则一条坏回调＋坏上报面能让整个调度器停摆。
        callIsolatedHook(this, () => this.onError, error, entry.id); /* D155 */
      }
    }
    this.arm();
  }
}
