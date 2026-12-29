// 调度触发聚合留痕（T-198）：`schedule/fired` 不再逐条落事件日志。
// 背景：调度器每 30s/60s 的周期 tick 把每次触发永久写进 router.jsonl，
// 生产实测约 +5,000 条/天、无轮转——事件总量被无审计价值的触发流水
// 撑大，启动回放、派生折叠、列表端点全随之线性变贵（定位报告
// botwork-startup-profile-report-2026-12-03 §一.3/§五）。
// 改法：触发只进本聚合器——按调度 id 累计次数＋最近触发时刻＋最近
// 计划时刻，节流落盘到独立小 JSON（原子写：tmp＋rename，与 EventLog
// persistMeta 同法），文件大小只随调度 id 数增长、不随触发次数增长。
// `schedule/registered`／`schedule/cancelled` 是低频生命周期事件，
// 仍照旧落事件日志（审计链不变）；`schedule/error` 同理仍落账。
// 聚合数据是可观测性留痕、不是事实源：落盘坏损时不许挡启动——
// 读入失败只告警并从零计（与状态店「坏表即抛」的区别在此明示：
// 计数丢一点不伤业务，进程起不来才伤）。

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import type { EventLog } from "./event-log.js";
import type { ScheduleEntryInfo, SchedulerOptions } from "./scheduler.js";

export interface ScheduleFireEntry {
  /** 累计触发次数。 */
  count: number;
  /** 最近一次实际触发时刻（epoch 毫秒）。 */
  lastFiredAt: number;
  /** 最近一次触发时该条目的计划时刻（epoch 毫秒）。 */
  lastScheduledAt: number;
  /** 定频间隔（毫秒）；一次性条目无此字段。 */
  intervalMs?: number;
}

export interface ScheduleFireSnapshot {
  /** 全部调度 id 的累计触发总次数。 */
  total: number;
  entries: Record<string, ScheduleFireEntry>;
}

const STATS_FILE_VERSION = 1;
/** 落盘节流：距上次落盘不足此间隔的触发只改内存（进程被硬杀最多丢此窗内的计数）。 */
const DEFAULT_FLUSH_INTERVAL_MS = 5_000;

interface StatsFileShape {
  version: number;
  total: number;
  entries: Record<string, ScheduleFireEntry>;
}

export class ScheduleFireStats {
  private readonly filePath: string | undefined;
  private readonly flushIntervalMs: number;
  private readonly now: () => number;
  private totalCount = 0;
  private readonly entries = new Map<string, ScheduleFireEntry>();
  private dirty = false;
  private lastFlushAt = 0;

  constructor(
    options: {
      /** 落盘路径；不给＝纯内存（测试/临时装配）。 */
      filePath?: string;
      flushIntervalMs?: number;
      /** 时钟注入（测试用），默认 Date.now。 */
      now?: () => number;
    } = {},
  ) {
    this.filePath = options.filePath;
    this.flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
    this.now = options.now ?? (() => Date.now());
    if (this.filePath && existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as StatsFileShape;
        if (parsed.version !== STATS_FILE_VERSION || typeof parsed.total !== "number") {
          throw new Error("unexpected schedule-fire-stats file shape");
        }
        this.totalCount = parsed.total;
        for (const [id, entry] of Object.entries(parsed.entries ?? {})) {
          if (typeof entry?.count === "number" && typeof entry?.lastFiredAt === "number") {
            this.entries.set(id, { ...entry });
          }
        }
      } catch (error) {
        // 可观测性留痕坏损不挡启动：告警＋从零计（见文件头口径）。
        console.warn(
          `schedule-fire-stats: ignoring unreadable stats file ${this.filePath}: ${error instanceof Error ? error.message : String(error)}`,
        );
        this.totalCount = 0;
        this.entries.clear();
      }
    }
  }

  /** 记一次触发（调度器 record 钩子的 fired 分支调用）。 */
  record(info: ScheduleEntryInfo, firedAt?: number): void {
    const at = firedAt ?? this.now();
    const prev = this.entries.get(info.id);
    this.entries.set(info.id, {
      count: (prev?.count ?? 0) + 1,
      lastFiredAt: at,
      lastScheduledAt: info.at,
      ...(info.intervalMs !== undefined ? { intervalMs: info.intervalMs } : {}),
    });
    this.totalCount++;
    this.dirty = true;
    if (this.filePath && at - this.lastFlushAt >= this.flushIntervalMs) this.flush();
  }

  /** 累计触发总次数。 */
  get total(): number {
    return this.totalCount;
  }

  /** 已见过的调度 id 数。 */
  get size(): number {
    return this.entries.size;
  }

  /** 当前聚合快照（深拷贝，调用方只读）。 */
  snapshot(): ScheduleFireSnapshot {
    const entries: Record<string, ScheduleFireEntry> = {};
    for (const id of [...this.entries.keys()].sort()) {
      entries[id] = { ...this.entries.get(id)! };
    }
    return { total: this.totalCount, entries };
  }

  /** 立即落盘（脏才写；原子 tmp＋rename）。 */
  flush(): void {
    this.lastFlushAt = this.now();
    if (!this.filePath || !this.dirty) return;
    const shape: StatsFileShape = {
      version: STATS_FILE_VERSION,
      total: this.totalCount,
      entries: this.snapshot().entries,
    };
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(shape), "utf8");
    renameSync(tmp, this.filePath);
    this.dirty = false;
  }
}

/**
 * 调度生命周期记录钩子的标准接法（T-198）：registered/cancelled
 * 照旧落事件日志；fired 只进聚合留痕、不再逐条落账。三个装配点
 * （server-main 的 router/outbox、memory 插件的整合调度）共用此
 * 接法，防再有第四处把 fired 写回日志。
 */
export function scheduleLogRecorder(options: {
  log: Pick<EventLog, "append">;
  sessionId: string;
  stats: ScheduleFireStats;
}): NonNullable<SchedulerOptions["record"]> {
  return (type, info) => {
    if (type === "schedule/fired") {
      options.stats.record(info);
      return;
    }
    options.log.append(options.sessionId, type, { ...info });
  };
}
