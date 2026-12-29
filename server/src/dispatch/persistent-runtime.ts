// 持久分派运行时（A2A P2，设计 §4.4）：DispatchTaskExecutor 的
// 落盘实现——清掉一期点名的欠账「任务存内存、编号可猜」：
// 任务 id 为 task_＋128 位随机（不可猜、与 order id 谱系分离），
// 任务记录经注入的 store 落盘（生产装配＝ProtocolStore 的
// dispatch_tasks 表），重启后任务可查、状态不丢。
// 语义与 LocalDispatchRuntime 逐项对齐（同一状态机/取消/
// INPUT_REQUIRED 口径），差异只在三处：
//  1. 记录落盘：每次状态变迁同步 put，getStatus 读盘（本进程
//     在飞任务以内存记录为准——等待者/取消柄只活在内存里）。
//  2. 启动恢复：构造时把存量非终局记录一律落 failed＋人话原因
//     （runner 本体已随旧进程消亡，不许留僵尸 working；等待中
//     的审批中断在 hub 侧以 detached 恢复、只作审计，不能替
//     runner 续跑——与中断恢复口径一致）。
//  3. provideInput 双路：在飞等待者优先；不在飞（例如恢复后
//     的记录）走注入的 inputResolver（装配侧接 hub 的 input 类
//     未决中断）；两路皆无＝响亮抛错，不假装送达。

import { randomBytes } from "node:crypto";
import {
  validateDispatchOrder,
  type DispatchOrder,
  type DispatchResult,
  type DispatchTaskExecutor,
  type DispatchTaskHandle,
  type DispatchTaskState,
  type DispatchTaskStatus,
} from "../kernel/loop/types.js";
import {
  DISPATCH_TERMINAL_STATES as TERMINAL,
  DispatchTaskNotFoundError,
  dispatchStateOf,
  emitSubagentLifecycle,
  emitSubagentTerminal,
  subagentRunIdForOrder,
  terminalDispatchResult,
  type DispatchRunner,
  type DispatchRunnerContext,
  type SubagentLifecycleEvent,
} from "./runtime.js";

/** 任务记录（落盘形状）：order 快照＋状态＋结果＋归属＋变迁账。 */
export interface DispatchTaskRecord {
  taskId: string;
  order: DispatchOrder;
  state: DispatchTaskState;
  result?: DispatchResult;
  inputPrompt?: string;
  /** 归属主体（提交方身份；ListTasks 按此过滤，跨主体不可见）。 */
  subject?: string;
  /** 运行时来源标注（local-dispatch / remote-a2a 等）。 */
  origin: string;
  createdAt: number;
  updatedAt: number;
  /**
   * 线态变迁账（设计 §4.3）：读面投影每次观察到线态变化时经
   * observe() 追一条（线态字符串，如 TASK_STATE_WORKING）。
   * 只记观察事实，不驱动状态机（真源仍是任务状态本身）。
   */
  observedStates: string[];
}

export interface DispatchTaskStore {
  put(record: DispatchTaskRecord): void;
  get(taskId: string): DispatchTaskRecord | undefined;
  listBySubject(subject: string, limit: number, offset: number): DispatchTaskRecord[];
  listNonTerminal(): DispatchTaskRecord[];
}

/** 不可猜任务 id：task_＋128 位随机（base64url）。 */
export function newDispatchTaskId(): string {
  return `task_${randomBytes(16).toString("base64url")}`;
}

interface LiveTask {
  record: DispatchTaskRecord;
  abort: AbortController;
  inputWaiter?: { resolve: (message: string) => void };
  lifecycleStarted?: boolean;
  lifecycleClosed?: boolean;
}

export class PersistentDispatchRuntime implements DispatchTaskExecutor {
  private readonly live = new Map<string, LiveTask>();

  constructor(
    private readonly store: DispatchTaskStore,
    private readonly runner: DispatchRunner,
    private readonly options: {
      origin?: string;
      onSubagentLifecycle?: (event: SubagentLifecycleEvent) => void;
      /**
       * 补入的第二路（装配侧接线）：在飞等待者不存在时（如任务
       * 是恢复记录、runner 已不在）按 order 会话解 hub 的 input
       * 类未决中断。返回 true＝已送达。
       */
      inputResolver?: (order: DispatchOrder, message: string) => Promise<boolean>;
      /**
       * 等待归因（互派一期 M2）：非终局任务的 waitingOn 投影——
       * 子 run 本身不知道自己停在等谁（它只停在中断上），归因
       * 由装配侧按 order 会话的中断面判（有未决审批中断＝
       * "owner-approval"）。缺省不投影、状态形状逐字不变。
       */
      waitingOnOf?: (order: DispatchOrder) => "owner-approval" | undefined;
      now?: () => number;
    } = {},
  ) {
    // 启动恢复：存量非终局记录落 failed（见文件头第 2 条）。
    const stale = this.store.listNonTerminal();
    for (const record of stale) {
      record.state = "failed";
      record.result = {
        orderId: record.order.id,
        status: "failed",
        outputRefs: [],
        error:
          "the service restarted while this task was in flight; the run did not survive " +
          "the restart, so the task was closed as failed — please resubmit if the work is still needed",
      };
      delete record.inputPrompt;
      record.updatedAt = this.now();
      this.store.put(record);
    }
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private origin(): string {
    return this.options.origin ?? "local-dispatch";
  }

  private persist(live: LiveTask): void {
    live.record.updatedAt = this.now();
    this.store.put(live.record);
  }

  async submit(order: DispatchOrder): Promise<DispatchTaskHandle> {
    return this.submitFor(order, order.chain?.onBehalfOf);
  }

  /** 带归属主体的提交（A2A 面按请求鉴权主体调用；ListTasks 据此过滤）。 */
  async submitFor(order: DispatchOrder, subject?: string): Promise<DispatchTaskHandle> {
    const taskId = newDispatchTaskId();
    const verdict = validateDispatchOrder(order);
    if (!verdict.ok) {
      const record: DispatchTaskRecord = {
        taskId,
        order,
        state: "rejected",
        result: {
          orderId: order.id,
          status: "rejected",
          outputRefs: [],
          error: `dispatch order failed validation: ${verdict.issues.join("; ")}`,
        },
        ...(subject !== undefined ? { subject } : {}),
        origin: this.origin(),
        createdAt: this.now(),
        updatedAt: this.now(),
        observedStates: [],
      };
      this.store.put(record);
      const live: LiveTask = { record, abort: new AbortController() };
      emitSubagentTerminal(live, live.record, this.options);
      return { taskId, orderId: order.id };
    }
    const record: DispatchTaskRecord = {
      taskId,
      order: verdict.order,
      state: "submitted",
      ...(subject !== undefined ? { subject } : {}),
      origin: this.origin(),
      createdAt: this.now(),
      updatedAt: this.now(),
      observedStates: [],
    };
    this.store.put(record);
    const live: LiveTask = { record, abort: new AbortController() };
    this.live.set(taskId, live);
    queueMicrotask(() => {
      void this.runTask(live);
    });
    return { taskId, orderId: verdict.order.id };
  }

  private async runTask(live: LiveTask): Promise<void> {
    const record = live.record;
    if (record.state !== "submitted") return;
    record.state = "working";
    this.persist(live);
    emitSubagentLifecycle(live, {
      type: "SUBAGENT_STARTED",
      subagentRunId: subagentRunIdForOrder(record.order.id),
      targetBotId: record.order.targetBotId,
      task: record.order.task,
    }, this.options);
    const context: DispatchRunnerContext = {
      origin: this.origin(),
      signal: live.abort.signal,
      awaitInput: (prompt: string) => this.awaitInput(live, prompt),
    };
    try {
      const result = await this.runner(record.order, context);
      if (dispatchStateOf(record) === "canceled") return;
      const finalResult = live.abort.signal.aborted
        ? { ...terminalDispatchResult(result), status: "canceled" as const }
        : terminalDispatchResult(result);
      record.result = finalResult;
      record.state = finalResult.status;
      this.persist(live);
      emitSubagentTerminal(live, live.record, this.options);
    } catch (error) {
      if (dispatchStateOf(record) === "canceled") return;
      record.state = live.abort.signal.aborted ? "canceled" : "failed";
      record.result = {
        orderId: record.order.id,
        status: record.state,
        outputRefs: [],
        error:
          dispatchStateOf(record) === "canceled"
            ? "task canceled by the caller"
            : error instanceof Error
              ? error.message
              : String(error),
      };
      this.persist(live);
      emitSubagentTerminal(live, live.record, this.options);
    } finally {
      delete record.inputPrompt;
      delete live.inputWaiter;
      this.persist(live);
    }
  }

  private awaitInput(live: LiveTask, prompt: string): Promise<string> {
    const record = live.record;
    if (TERMINAL.has(record.state)) {
      return Promise.reject(new Error(`task ${record.taskId} is already ${record.state}`));
    }
    record.state = "input-required";
    record.inputPrompt = prompt;
    this.persist(live);
    return new Promise<string>((resolve) => {
      live.inputWaiter = { resolve };
    });
  }

  async provideInput(taskId: string, message: string): Promise<DispatchTaskStatus> {
    const live = this.live.get(taskId);
    if (live?.inputWaiter && live.record.state === "input-required") {
      const waiter = live.inputWaiter;
      delete live.inputWaiter;
      delete live.record.inputPrompt;
      live.record.state = "working";
      this.persist(live);
      waiter.resolve(message);
      return this.statusOf(live.record);
    }
    const record = this.store.get(taskId);
    if (!record) throw new DispatchTaskNotFoundError(taskId);
    if (record.state === "input-required" && this.options.inputResolver) {
      const delivered = await this.options.inputResolver(record.order, message);
      if (delivered) return this.statusOf(record);
    }
    throw new Error(`task ${taskId} is not waiting for input (state: ${record.state})`);
  }

  async getStatus(taskId: string): Promise<DispatchTaskStatus> {
    const record = this.live.get(taskId)?.record ?? this.store.get(taskId);
    if (!record) throw new DispatchTaskNotFoundError(taskId);
    return this.statusOf(record);
  }

  async cancel(taskId: string): Promise<DispatchTaskStatus> {
    const live = this.live.get(taskId);
    const record = live?.record ?? this.store.get(taskId);
    if (!record) throw new DispatchTaskNotFoundError(taskId);
    if (TERMINAL.has(record.state)) return this.statusOf(record);
    record.state = "canceled";
    record.result = {
      orderId: record.order.id,
      status: "canceled",
      outputRefs: [],
      error: "task canceled by the caller",
    };
    delete record.inputPrompt;
    this.store.put(record);
    if (live) {
      live.abort.abort();
      emitSubagentTerminal(live, live.record, this.options);
      live.inputWaiter?.resolve("");
      delete live.inputWaiter;
    }
    return this.statusOf(record);
  }

  /** ListTasks 面（A2A §4.4）：按归属主体分页列任务（新→旧）。 */
  listTasks(subject: string, page: { limit: number; offset: number }): DispatchTaskStatus[] {
    return this.store
      .listBySubject(subject, page.limit, page.offset)
      .map((record) => this.statusOf(record));
  }

  /** 任务的落盘记录本体（读面投影/变迁账用；未知 id 返回 undefined）。 */
  taskRecord(taskId: string): DispatchTaskRecord | undefined {
    return this.live.get(taskId)?.record ?? this.store.get(taskId);
  }

  /**
   * 线态变迁入账（设计 §4.3）：读面观察到线态与账上最后一笔
   * 不同才追一条；同态重复观察不入账。返回是否追了新的一笔。
   */
  observe(taskId: string, wireState: string): boolean {
    const record = this.taskRecord(taskId);
    if (!record) return false;
    if (record.observedStates[record.observedStates.length - 1] === wireState) return false;
    record.observedStates.push(wireState);
    record.updatedAt = this.now();
    this.store.put(record);
    return true;
  }

  private statusOf(record: DispatchTaskRecord): DispatchTaskStatus {
    const waitingOn = TERMINAL.has(record.state)
      ? undefined
      : this.options.waitingOnOf?.(record.order);
    return {
      taskId: record.taskId,
      orderId: record.order.id,
      state: record.state,
      ...(record.inputPrompt !== undefined ? { inputPrompt: record.inputPrompt } : {}),
      ...(waitingOn !== undefined ? { waitingOn } : {}),
      ...(record.result !== undefined ? { result: record.result } : {}),
    };
  }
}
