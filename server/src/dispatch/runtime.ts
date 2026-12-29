// 本地分派运行时（T-31 F5 / D4-1）：DispatchTaskExecutor 的进程
// 内实现（同运行时 bot-to-bot 分派）。执行本体由装配注入的
// runner 承担（生产装配里是目标 bot 的一轮 AgentLoop）；运行时
// 只管任务生命周期：受理校验、状态机、取消、INPUT_REQUIRED
// 挂起与续行——分派语义只有一份，A2A 远程面只是同一执行口的
// transport 实现（见 client.ts/server.ts）。
// 入站安全：入站 task 的发起方是不可信 actor，其触发的工具调用
// 照常过工具管线审批（远程派活不构成预授权）——runner 上下文的
// origin 字段就是给审批卡标注来源用的（远程 A2A 调用方＋taskId），
// runner 装配必须把它带进审批面。

import {
  validateDispatchOrder,
  type DispatchExecutor,
  type DispatchOrder,
  type DispatchResult,
  type DispatchTaskExecutor,
  type DispatchTaskHandle,
  type DispatchTaskState,
  type DispatchTaskStatus,
} from "../kernel/loop/types.js";

/* —— SUBAGENT 三件套的运行时面（T-31 F5，裁定 D2-1） ——
 * 协议词汇在 protocol/events.ts；本运行时在任务生命期经钩子发
 * 同构事件，装配侧盖信封后即成线事件。归属键派生（设计 §6
 * 咬合点 1）：本地分派 subagentRunId＝DispatchOrder.id；远程
 * A2A＝"a2a:"＋对端 taskId（前缀防两谱系同名相撞）。 */

export type SubagentLifecycleEvent =
  | { type: "SUBAGENT_STARTED"; subagentRunId: string; targetBotId: string; task: string }
  | {
      type: "SUBAGENT_FINISHED";
      subagentRunId: string;
      status: "completed" | "rejected" | "canceled";
      outputRefs: string[];
      usage?: { costUsd?: number; tokens?: number };
    }
  | { type: "SUBAGENT_ERROR"; subagentRunId: string; status: "failed"; error: string };

/** 本地分派的 subagentRunId 派生：就是分派单 id（本方谱系锚）。 */
export function subagentRunIdForOrder(orderId: string): string {
  return orderId;
}

/** 终局化的结果形状（本地运行时状态机只认终局四态）。 */
export type TerminalDispatchResult = Omit<DispatchResult, "status"> & {
  status: "completed" | "failed" | "rejected" | "canceled";
};

/**
 * 本地运行时的终局化（出站真机修复批）：DispatchResult 的
 * "running" 只许同步等待面在远端仍在进行时产；本地 runner 回
 * 非终局结果在任务状态机里无处落——在此响亮转 failed 并注
 * 明，不许把在飞态写进 record.state。
 */
export function terminalDispatchResult(result: DispatchResult): TerminalDispatchResult {
  if (result.status !== "running") return result as TerminalDispatchResult;
  return {
    ...result,
    status: "failed",
    error:
      "dispatch runner returned a non-terminal (running) result; local dispatch tasks must end in a terminal state",
  };
}

/** 远程 A2A 的 subagentRunId 派生：对端 taskId 加谱系前缀。 */
export function subagentRunIdForRemoteTask(taskId: string): string {
  return `a2a:${taskId}`;
}

/* —— 双运行时共享核（D95 内部接缝，不进 dispatch/index 公共面）——
 * LocalDispatchRuntime 与 PersistentDispatchRuntime 的生命周期发射、
 * 终局集与状态读原为逐字双副本（persistent 头注自述「语义与
 * LocalDispatchRuntime 逐项对齐」），在此收口一份；调用点直调核心，
 * 判定序/文案/恰一次记账逐字不变。options 整对象传入：钩子属性仍在
 * 记账落定后才读，与原 this.options.onSubagentLifecycle?.(event) 同点。 */

/** 终局四态集（双运行时共用一份）。 */
export const DISPATCH_TERMINAL_STATES: ReadonlySet<DispatchTaskState> = new Set([
  "completed",
  "failed",
  "canceled",
  "rejected",
]);

/**
 * 读任务当前状态（经函数边界读，避免 TS 把并发中被 cancel()/
 * provideInput() 改过的 state 按赋值点收窄误判——状态的写点不止
 * runTask 一处）。
 */
export function dispatchStateOf(record: { state: DispatchTaskState }): DispatchTaskState {
  return record.state;
}

/** 发射一个生命周期事件（终局事件经 lifecycleClosed 保证恰一次）。 */
export function emitSubagentLifecycle(
  flags: { lifecycleStarted?: boolean; lifecycleClosed?: boolean },
  event: SubagentLifecycleEvent,
  options: { onSubagentLifecycle?: (event: SubagentLifecycleEvent) => void },
): void {
  if (event.type === "SUBAGENT_STARTED") {
    if (flags.lifecycleStarted) return;
    flags.lifecycleStarted = true;
  } else {
    if (flags.lifecycleClosed) return;
    flags.lifecycleClosed = true;
  }
  options.onSubagentLifecycle?.(event);
}

/** 按终局结果发射 FINISHED/ERROR（failed 走 ERROR，其余走 FINISHED）。 */
export function emitSubagentTerminal(
  flags: { lifecycleStarted?: boolean; lifecycleClosed?: boolean },
  record: { order: { id: string }; result?: DispatchResult },
  options: { onSubagentLifecycle?: (event: SubagentLifecycleEvent) => void },
): void {
  const result = record.result;
  if (!result) return;
  const subagentRunId = subagentRunIdForOrder(record.order.id);
  if (result.status === "failed" || result.status === "running") {
    // running 在落库前已被 terminalDispatchResult 终局化，此
    // 分支仅作防御：真出现时按 ERROR 落，不许混进 FINISHED。
    emitSubagentLifecycle(
      flags,
      {
        type: "SUBAGENT_ERROR",
        subagentRunId,
        status: "failed",
        error:
          result.error ??
          (result.status === "running"
            ? "dispatch runner returned a non-terminal (running) result"
            : "dispatch failed"),
      },
      options,
    );
  } else {
    emitSubagentLifecycle(
      flags,
      {
        type: "SUBAGENT_FINISHED",
        subagentRunId,
        status: result.status,
        outputRefs: result.outputRefs,
        ...(result.usage ? { usage: result.usage } : {}),
      },
      options,
    );
  }
}

export interface DispatchRunnerContext {
  /**
   * 来源标注（审批卡面用）：本地分派为 "local-dispatch"，A2A
   * 入站为 "remote-a2a:<taskId>"——审批者必须看得出这活是谁派的。
   */
  origin: string;
  /** 取消信号：cancel() 后触发，runner 应据此收尾。 */
  signal: AbortSignal;
  /**
   * INPUT_REQUIRED 通道：runner 需要补入时调用——task 转
   * input-required 态并挂起，直到 provideInput 把续行消息送回
   * （与协议层 resume 同一内部挂起的另一个对外面）。
   */
  awaitInput: (prompt: string) => Promise<string>;
}

export type DispatchRunner = (
  order: DispatchOrder,
  context: DispatchRunnerContext,
) => Promise<DispatchResult>;

interface TaskRecord {
  taskId: string;
  order: DispatchOrder;
  state: DispatchTaskState;
  result?: DispatchResult;
  inputPrompt?: string;
  inputWaiter?: { resolve: (message: string) => void };
  abort: AbortController;
  /** SUBAGENT 生命周期发射记账：STARTED 已发／终局已发（恰一次）。 */
  lifecycleStarted?: boolean;
  lifecycleClosed?: boolean;
}

export class DispatchTaskNotFoundError extends Error {
  readonly code = "task-not-found";
  constructor(taskId: string) {
    super(`dispatch task "${taskId}" does not exist`);
    this.name = "DispatchTaskNotFoundError";
  }
}

export class LocalDispatchRuntime implements DispatchTaskExecutor {
  private readonly tasks = new Map<string, TaskRecord>();
  private counter = 0;

  constructor(
    private readonly runner: DispatchRunner,
    private readonly options: {
      origin?: string;
      /** SUBAGENT 三件套生命周期钩子（装配接协议层信封化）。 */
      onSubagentLifecycle?: (event: SubagentLifecycleEvent) => void;
      /** 等待归因（互派一期 M2，与 PersistentDispatchRuntime 同
       * 缝）：非终局任务按 order 投影 waitingOn。缺省不投影。 */
      waitingOnOf?: (order: DispatchOrder) => "owner-approval" | undefined;
    } = {},
  ) {}

  async submit(order: DispatchOrder): Promise<DispatchTaskHandle> {
    const taskId = `task-${++this.counter}`;
    const verdict = validateDispatchOrder(order);
    if (!verdict.ok) {
      // 形状不合在受理期就落 rejected（不进 runner）：与 A2A 的
      // REJECTED 对应——校验不过不是执行失败。
      const record: TaskRecord = {
        taskId,
        order,
        state: "rejected",
        result: {
          orderId: order.id,
          status: "rejected",
          outputRefs: [],
          error: `dispatch order failed validation: ${verdict.issues.join("; ")}`,
        },
        abort: new AbortController(),
      };
      this.tasks.set(taskId, record);
      // 受理裁决事件：未进执行，只发 FINISHED{rejected}、不发 STARTED。
      emitSubagentTerminal(record, record, this.options);
      return { taskId, orderId: order.id };
    }
    const record: TaskRecord = {
      taskId,
      order: verdict.order,
      state: "submitted",
      abort: new AbortController(),
    };
    this.tasks.set(taskId, record);
    queueMicrotask(() => {
      void this.runTask(record);
    });
    return { taskId, orderId: verdict.order.id };
  }

  private async runTask(record: TaskRecord): Promise<void> {
    if (record.state !== "submitted") return;
    record.state = "working";
    emitSubagentLifecycle(record, {
      type: "SUBAGENT_STARTED",
      subagentRunId: subagentRunIdForOrder(record.order.id),
      targetBotId: record.order.targetBotId,
      task: record.order.task,
    }, this.options);
    const context: DispatchRunnerContext = {
      origin: this.options.origin ?? "local-dispatch",
      signal: record.abort.signal,
      awaitInput: (prompt: string) => this.awaitInput(record, prompt),
    };
    try {
      const result = await this.runner(record.order, context);
      if (dispatchStateOf(record) === "canceled") return; // cancel 先落定了（终局事件由 cancel 发）
      const finalResult = record.abort.signal.aborted
        ? { ...terminalDispatchResult(result), status: "canceled" as const }
        : terminalDispatchResult(result);
      record.result = finalResult;
      record.state = finalResult.status;
      emitSubagentTerminal(record, record, this.options);
    } catch (error) {
      if (dispatchStateOf(record) === "canceled") return;
      record.state = record.abort.signal.aborted ? "canceled" : "failed";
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
      emitSubagentTerminal(record, record, this.options);
    } finally {
      delete record.inputPrompt;
      delete record.inputWaiter;
    }
  }

  private awaitInput(record: TaskRecord, prompt: string): Promise<string> {
    if (DISPATCH_TERMINAL_STATES.has(record.state)) {
      return Promise.reject(new Error(`task ${record.taskId} is already ${record.state}`));
    }
    record.state = "input-required";
    record.inputPrompt = prompt;
    return new Promise<string>((resolve) => {
      record.inputWaiter = { resolve };
    });
  }

  async provideInput(taskId: string, message: string): Promise<DispatchTaskStatus> {
    const record = this.tasks.get(taskId);
    if (!record) throw new DispatchTaskNotFoundError(taskId);
    if (record.state !== "input-required" || !record.inputWaiter) {
      throw new Error(`task ${taskId} is not waiting for input (state: ${record.state})`);
    }
    const waiter = record.inputWaiter;
    delete record.inputWaiter;
    delete record.inputPrompt;
    record.state = "working";
    waiter.resolve(message);
    return this.statusOf(record);
  }

  async getStatus(taskId: string): Promise<DispatchTaskStatus> {
    const record = this.tasks.get(taskId);
    if (!record) throw new DispatchTaskNotFoundError(taskId);
    return this.statusOf(record);
  }

  async cancel(taskId: string): Promise<DispatchTaskStatus> {
    const record = this.tasks.get(taskId);
    if (!record) throw new DispatchTaskNotFoundError(taskId);
    if (DISPATCH_TERMINAL_STATES.has(record.state)) return this.statusOf(record);
    record.state = "canceled";
    record.result = {
      orderId: record.order.id,
      status: "canceled",
      outputRefs: [],
      error: "task canceled by the caller",
    };
    record.abort.abort();
    // 终局事件由 cancel 发（runTask 的迟到收尾经 lifecycleClosed 防重发）。
    emitSubagentTerminal(record, record, this.options);
    // 挂在 INPUT_REQUIRED 上的等待者以取消语义唤醒，runner 自行收尾。
    record.inputWaiter?.resolve("");
    delete record.inputWaiter;
    delete record.inputPrompt;
    return this.statusOf(record);
  }

  private statusOf(record: TaskRecord): DispatchTaskStatus {
    const terminal =
      record.state === "completed" ||
      record.state === "failed" ||
      record.state === "canceled" ||
      record.state === "rejected";
    const waitingOn = terminal ? undefined : this.options.waitingOnOf?.(record.order);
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

/**
 * 旧同步口的轮询适配：submit 后轮询异步口至终局（尊重 order 的
 * timeoutMs，超时按 failed 落袋并尝试 cancel）。一期消费方不改
 * 代码即可跑在新运行时上。注意（互派一期 Q10）：TeamDispatcher
 * 的 ask 路径在任务执行口在场时已改走有界等待（到点回 running
 * ＋句柄、永不 cancel），不再经本适配——本适配的超时 cancel 语
 * 义只剩其他旧消费方（如装配未注入 taskExecutor 时的回落）。
 */
export function dispatchExecutorOf(
  tasks: DispatchTaskExecutor,
  options: { pollMs?: number } = {},
): DispatchExecutor {
  const pollMs = options.pollMs ?? 25;
  return {
    async submit(order: DispatchOrder): Promise<DispatchResult> {
      const handle = await tasks.submit(order);
      const deadline = Date.now() + (order.timeoutMs ?? 600_000);
      for (;;) {
        const status = await tasks.getStatus(handle.taskId);
        if (status.result && DISPATCH_TERMINAL_STATES.has(status.state)) return status.result;
        if (Date.now() > deadline) {
          await tasks.cancel(handle.taskId).catch(() => {});
          return {
            orderId: order.id,
            status: "failed",
            outputRefs: [],
            error: `dispatch timed out after ${order.timeoutMs ?? 600_000}ms`,
          };
        }
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }
    },
  };
}
