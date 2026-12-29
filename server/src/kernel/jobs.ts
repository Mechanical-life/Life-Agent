// 通用作业注册表：种类无关、按 owner 并发上限、完成通知恰达一次、禁忙轮询。
// 语义借 DSH `ctx.jobs`（按 owner 上限、完成通知注入、等待方只被通知唤醒，
// 借设计，台账 #5）；实现自研。
// 恰达一次的三重保证：settle 以 settled 标志守门（重复 settle 直接丢弃）；
// 通知单队列（nextNotification 与 drainNotifications 共用同一队列，一条
// 记录只被取走一次）；completion Promise 只 resolve 一次且不 reject
// （失败走 record.error，计数断言不被异常打断）。
// —— T-84 工作批二（FW-01）追加：记录持久化 ——
// 注入 store 时，每次记录状态迁移同步落盘、构造时全量恢复：终局
// 记录原样可查（result 本体不落盘——任意值不可靠序列化，恢复后
// done 记录的 result 缺省，error 以文本重建）；非终局记录（排队/
// 运行中）在恢复时一律转为 failed（process-restart）——作业的 run
// 函数随旧进程死去，不存在「接着跑」的诚实语义，假装恢复执行
// 才是骗人。id 计数器抬到存量最大值之上，永不撞号。

export type JobState = "queued" | "running" | "done" | "failed" | "cancelled";

export interface JobRecord<R = unknown> {
  id: string;
  owner: string;
  state: JobState;
  result?: R;
  error?: unknown;
  submittedAt: number;
  settledAt?: number;
  meta?: unknown;
}

export interface JobSpec<R = unknown> {
  owner: string;
  run: (context: { signal: AbortSignal }) => Promise<R> | R;
  meta?: unknown;
}

export interface JobHandle<R = unknown> {
  id: string;
  owner: string;
  readonly state: JobState;
  /** 作业终局记录（恰达一次 resolve；失败不 reject，看 record.error）。 */
  completion: Promise<JobRecord<R>>;
  cancel: () => void;
}

interface InternalJob<R = unknown> {
  record: JobRecord<R>;
  spec: JobSpec<R>;
  settled: boolean;
  controller: AbortController;
  completion: Promise<JobRecord<R>>;
  resolveCompletion: (record: JobRecord<R>) => void;
}

export interface JobRegistryOptions {
  /** 默认每 owner 并发上限（DSH jobs 默认 10）。 */
  defaultLimit?: number;
  /** 按 owner 覆盖上限。 */
  limits?: Readonly<Record<string, number>>;
  /** 每次作业终局时回调一次（与通知队列并行的一条通道，同样恰达一次）。 */
  onNotify?: (record: JobRecord) => void;
  /** 记录持久化（FW-01）：注入则迁移落盘＋构造恢复（见文件头）。 */
  store?: JobRecordStore;
}

/** 作业记录的持久化快照（result 本体不入此形状，见文件头）。 */
export interface JobRecordSnapshot {
  id: string;
  owner: string;
  state: JobState;
  submittedAt: number;
  settledAt?: number;
  /** meta 的 JSON 文本（不可序列化时缺省）。 */
  metaJson?: string;
  /** error 的文本形态（Error 的 name＋message，或 String(error)）。 */
  errorText?: string;
}

/**
 * 作业记录持久化缝（结构化接口）：ProtocolStore 实现之；同步口
 * 与 node:sqlite 对齐。save 在每次状态迁移后调用，loadAll 在
 * 构造时调用一次。
 */
export interface JobRecordStore {
  save(record: JobRecordSnapshot): void;
  loadAll(): JobRecordSnapshot[];
}

const DEFAULT_LIMIT = 10;

export class JobRegistry {
  private readonly defaultLimit: number;
  private readonly limits: Readonly<Record<string, number>>;
  private readonly onNotify: ((record: JobRecord) => void) | undefined;
  private readonly store: JobRecordStore | undefined;

  private jobs = new Map<string, InternalJob>();
  private queues = new Map<string, InternalJob[]>();
  private running = new Map<string, number>();
  private notifyQueues = new Map<string, JobRecord[]>();
  private notifyWaiters = new Map<
    string,
    { resolve: (record: JobRecord) => void; reject: (error: Error) => void }[]
  >();
  private counter = 0;
  private closed = false;

  constructor(options: JobRegistryOptions = {}) {
    this.defaultLimit = options.defaultLimit ?? DEFAULT_LIMIT;
    this.limits = options.limits ?? {};
    this.onNotify = options.onNotify;
    this.store = options.store;
    if (this.store) this.restore();
  }

  /** 恢复（构造时一次）：终局原样回册；非终局转 failed/process-restart。 */
  private restore(): void {
    const store = this.store!;
    for (const snapshot of store.loadAll()) {
      const match = /^job-(\d+)$/.exec(snapshot.id);
      if (match) this.counter = Math.max(this.counter, Number(match[1]));
      if (this.jobs.has(snapshot.id)) continue;
      const terminal =
        snapshot.state === "done" || snapshot.state === "failed" || snapshot.state === "cancelled";
      const record: JobRecord = {
        id: snapshot.id,
        owner: snapshot.owner,
        state: terminal ? snapshot.state : "failed",
        submittedAt: snapshot.submittedAt,
        ...(terminal
          ? snapshot.settledAt !== undefined
            ? { settledAt: snapshot.settledAt }
            : {}
          : { settledAt: Date.now() }),
      };
      if (snapshot.metaJson !== undefined) {
        try {
          record.meta = JSON.parse(snapshot.metaJson) as unknown;
        } catch {
          // meta 文本损坏不阻塞恢复：丢 meta，记录本体照常回册。
        }
      }
      if (!terminal) {
        record.error = new Error(
          `process restart interrupted this job before it settled (was ${snapshot.state}); it was not re-run`,
        );
      } else if (snapshot.state === "failed" && snapshot.errorText !== undefined) {
        record.error = new Error(snapshot.errorText);
      }
      let resolveCompletion!: (r: JobRecord) => void;
      const completion = new Promise<JobRecord>((resolve) => {
        resolveCompletion = resolve;
      });
      const job: InternalJob = {
        record,
        spec: {
          owner: snapshot.owner,
          run: () => {
            throw new Error("restored job records are not executable");
          },
        },
        settled: true,
        controller: new AbortController(),
        completion,
        resolveCompletion,
      };
      this.jobs.set(snapshot.id, job as InternalJob<unknown>);
      resolveCompletion(record);
      if (!terminal) this.persist(record, job.spec);
    }
  }

  private persist(record: JobRecord, spec?: JobSpec): void {
    if (!this.store) return;
    let metaJson: string | undefined;
    const meta = spec?.meta ?? record.meta;
    if (meta !== undefined) {
      try {
        metaJson = JSON.stringify(meta);
      } catch {
        metaJson = undefined;
      }
    }
    this.store.save({
      id: record.id,
      owner: record.owner,
      state: record.state,
      submittedAt: record.submittedAt,
      ...(record.settledAt !== undefined ? { settledAt: record.settledAt } : {}),
      ...(metaJson !== undefined ? { metaJson } : {}),
      ...(record.error !== undefined
        ? {
            errorText:
              record.error instanceof Error
                ? `${record.error.name}: ${record.error.message}`
                : String(record.error),
          }
        : {}),
    });
  }

  private limitFor(owner: string): number {
    const limit = this.limits[owner] ?? this.defaultLimit;
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError(`JobRegistry: limit for owner "${owner}" must be a positive integer`);
    }
    return limit;
  }

  submit<R = unknown>(spec: JobSpec<R>): JobHandle<R> {
    if (this.closed) throw new Error("JobRegistry: registry is closed");
    if (!spec.owner) throw new TypeError("JobRegistry: spec.owner is required");
    if (typeof spec.run !== "function") throw new TypeError("JobRegistry: spec.run must be a function");
    this.limitFor(spec.owner); // 配置非法提前炸，不等到调度时
    const id = `job-${++this.counter}`;
    let resolveCompletion!: (record: JobRecord<R>) => void;
    const completion = new Promise<JobRecord<R>>((resolve) => {
      resolveCompletion = resolve;
    });
    const record: JobRecord<R> = { id, owner: spec.owner, state: "queued", submittedAt: Date.now() };
    if (spec.meta !== undefined) record.meta = spec.meta;
    const job: InternalJob<R> = {
      record,
      spec,
      settled: false,
      controller: new AbortController(),
      completion,
      resolveCompletion,
    };
    this.jobs.set(id, job as InternalJob<unknown>);
    this.persist(record, spec);
    let queue = this.queues.get(spec.owner);
    if (!queue) {
      queue = [];
      this.queues.set(spec.owner, queue);
    }
    queue.push(job as InternalJob<unknown>);
    this.pump(spec.owner);
    const handle: JobHandle<R> = {
      id,
      owner: spec.owner,
      get state() {
        return record.state;
      },
      completion,
      cancel: () => this.cancel(id),
    };
    return handle;
  }

  cancel(id: string): void {
    const job = this.jobs.get(id);
    if (!job || job.settled) return;
    if (job.record.state === "queued") {
      const queue = this.queues.get(job.record.owner);
      if (queue) {
        const index = queue.indexOf(job);
        if (index !== -1) queue.splice(index, 1);
      }
      this.settle(job, "cancelled");
    } else if (job.record.state === "running") {
      job.controller.abort();
    }
  }

  /** 等待某个作业的终局记录（通知驱动，不轮询）。未知 id 抛错。 */
  waitFor<R = unknown>(id: string): Promise<JobRecord<R>> {
    const job = this.jobs.get(id);
    if (!job) throw new Error(`JobRegistry: unknown job "${id}"`);
    return job.completion as Promise<JobRecord<R>>;
  }

  /**
   * 取走一个 owner 的待投递通知（消费一次）。nextNotification 等待中的
   * 记录优先直投等待者，不进队列——同一记录只会被取走一次。
   */
  drainNotifications(owner: string): JobRecord[] {
    const queue = this.notifyQueues.get(owner) ?? [];
    this.notifyQueues.set(owner, []);
    return queue;
  }

  /**
   * 等待下一条通知（事件驱动；调用方不得以轮询代替）。
   * 注册表关闭后不会再有通知：队列已空时直接 reject，等待中的一并被
   * close() 以同一错误唤醒——绝不留挂死的等待者。
   */
  nextNotification(owner: string): Promise<JobRecord> {
    const queue = this.notifyQueues.get(owner);
    if (queue?.length) {
      return Promise.resolve(queue.shift()!);
    }
    if (this.closed) {
      return Promise.reject(new Error("JobRegistry: registry is closed"));
    }
    return new Promise<JobRecord>((resolve, reject) => {
      let waiters = this.notifyWaiters.get(owner);
      if (!waiters) {
        waiters = [];
        this.notifyWaiters.set(owner, waiters);
      }
      waiters.push({ resolve, reject });
    });
  }

  pendingCount(owner: string): number {
    return this.queues.get(owner)?.length ?? 0;
  }

  runningCount(owner: string): number {
    return this.running.get(owner) ?? 0;
  }

  get(id: string): JobRecord | undefined {
    return this.jobs.get(id)?.record;
  }

  /** 关闭：拒新单、取消全部排队作业；运行中作业自然终局（通知照常）；
   * 仍在等待通知的等待者以「已关闭」错误唤醒，不留挂死 Promise。 */
  close(): void {
    this.closed = true;
    for (const queue of this.queues.values()) {
      for (const job of [...queue]) this.cancel(job.record.id);
    }
    const error = new Error("JobRegistry: registry is closed");
    for (const waiters of this.notifyWaiters.values()) {
      for (const waiter of waiters.splice(0)) waiter.reject(error);
    }
  }

  private pump(owner: string): void {
    const limit = this.limitFor(owner);
    const queue = this.queues.get(owner);
    if (!queue) return;
    while ((this.running.get(owner) ?? 0) < limit && queue.length) {
      const job = queue.shift()!;
      if (job.settled) continue;
      job.record.state = "running";
      this.persist(job.record, job.spec);
      this.running.set(owner, (this.running.get(owner) ?? 0) + 1);
      void this.execute(job);
    }
  }

  private async execute(job: InternalJob): Promise<void> {
    try {
      const result = await job.spec.run({ signal: job.controller.signal });
      if (job.controller.signal.aborted) {
        this.settle(job, "cancelled");
      } else {
        this.settle(job, "done", result);
      }
    } catch (error) {
      if (job.controller.signal.aborted) {
        this.settle(job, "cancelled");
      } else {
        this.settle(job, "failed", undefined, error);
      }
    }
  }

  private settle(
    job: InternalJob,
    state: Exclude<JobState, "queued" | "running">,
    result?: unknown,
    error?: unknown,
  ): void {
    if (job.settled) return; // 恰达一次的第一重守门
    job.settled = true;
    const wasRunning = job.record.state === "running";
    job.record.state = state;
    job.record.settledAt = Date.now();
    if (state === "done") job.record.result = result;
    if (state === "failed") job.record.error = error;
    if (wasRunning) {
      this.running.set(job.record.owner, (this.running.get(job.record.owner) ?? 1) - 1);
    }
    this.persist(job.record, job.spec);
    job.resolveCompletion(job.record);
    this.deliverNotification(job.record);
    this.pump(job.record.owner);
  }

  private deliverNotification(record: JobRecord): void {
    this.onNotify?.(record);
    const waiters = this.notifyWaiters.get(record.owner);
    if (waiters?.length) {
      const waiter = waiters.shift()!;
      waiter.resolve(record);
      return;
    }
    let queue = this.notifyQueues.get(record.owner);
    if (!queue) {
      queue = [];
      this.notifyQueues.set(record.owner, queue);
    }
    queue.push(record);
  }
}
