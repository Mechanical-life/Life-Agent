/**
 * MIT License
 *
 * Copyright (c) 2021-present Shigma
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * ---------------------------------------------------------------------------
 * 移植登记（批 1 报告 T2）：本文件的记账与生命周期核心移植自
 * cordiverse/cordis 仓库 `packages/core/src/fiber.ts`（Fiber 类），内部小工具
 * `composeError` / `buildOuterStack` 移植自同仓 `packages/core/src/utils.ts`
 * （MIT，台账 #4）。源仓库：https://github.com/cordiverse/cordis
 *
 * 改编边界（相对原文的增删，逐项可查）：
 * - 宿主模型改编：原文的 Context/Registry/Reflect 机制不搬入；依赖解析改经
 *   本框架的 `FiberHost` 接口（lookupImpl / trackConsumer / nextUid /
 *   reportError），`inject` 语义、epoch 计算、状态机迁移与原文一致。
 * - 不搬入：配置校验（StandardSchema/ValidationError）、intercept、
 *   waterfall/internal 事件族、update/restart 配置热更新面（不在批 1 范围）。
 * - 本框架新增（原文没有）：异步 disposer 的**超时**处理——`_unload` 中每个
 *   disposer 带超时赛跑，超时记入 `disposeReport` 并继续回滚，绝不因单个
 *   disposer 挂死而卡住整棵卸载；`disposeReport`（超时计数＋失败清单）对
 *   调用方可见，失败不再只写日志。
 * - 新增 `optional` 可选依赖：不进激活门（缺失不阻塞启动），但纳入 epoch，
 *   其提供方变化同样触发重载；经 `use()` 访问缺失时返回 undefined。
 * ---------------------------------------------------------------------------
 */

import { DisposableList } from "./disposable-list.js";

export type Disposable = () => unknown;

export type Effect =
  | Disposable
  | Iterable<Disposable>
  | Promise<Disposable>
  | AsyncIterable<Disposable>
  | void
  | null
  | undefined;

export interface EffectMeta {
  label: string;
  children: EffectMeta[];
}

export enum FiberState {
  PENDING,
  LOADING,
  ACTIVE,
  FAILED,
  DISPOSED,
  UNLOADING,
}

export class KernelError extends Error {
  constructor(
    public code: KernelError.Code,
    message?: string,
  ) {
    super(message ?? KernelError.Code[code]);
    this.name = "KernelError";
  }
}

export namespace KernelError {
  export type Code = keyof typeof Code;

  export const Code = {
    INACTIVE_EFFECT: "cannot create effect on inactive fiber",
    UNDECLARED_DEPENDENCY: "service accessed without being declared in inject/optional",
    DEPENDENCY_UNAVAILABLE: "declared service has no active provider",
  } as const;
}

/** 一条已解析的服务实现记录（能力缝的「当前实现」），由宿主持有、Fiber 引用。 */
export interface ServiceImpl {
  key: string;
  uid: number;
  /** 提供该实现的 fiber（卸载顺序的等待链以它为锚）。 */
  provider: Fiber;
  /** 当前实现的值（能力缝调用面）。 */
  value: unknown;
  /** 准入校验：返回 false 或抛错都视为该实现不可用（借 Cordis impl.check 语义）。 */
  admit?: () => boolean;
  /** 当前已提交（committed）到本实现的消费方集合；提供方卸载须等其排空。 */
  dependents: Set<Fiber>;
  /** 内部：等待中的提供方卸载在此挂释放回调。 */
  release?: () => void;
}

/** Fiber 对宿主的最小需求面（宿主实现见 host.ts）。 */
export interface FiberHost {
  nextUid(): number;
  lookupImpl(key: string): ServiceImpl | undefined;
  trackConsumer(fiber: Fiber): void;
  untrackConsumer(fiber: Fiber): void;
  reportError(error: unknown, where: string): void;
  /**
   * 提供方跨越 ACTIVE 边界（进入或离开）时由 Fiber 回调：宿主据此通知其
   * 全部消费方重演依赖解析。离开 ACTIVE 时消费方先行卸载，提供方的
   * `_unload` 等待链才不会互锁（对应 Cordis 在状态迁移中 notify 依赖方的
   * 机制，本框架以显式回调实现）。
   */
  providerActiveChanged(fiber: Fiber): void;
}

export interface FiberOptions {
  name: string;
  /** 必需依赖（服务键）：未齐不启动。 */
  inject?: readonly string[] | undefined;
  /** 可选依赖：不阻塞启动，变化同样触发重载。 */
  optional?: readonly string[] | undefined;
  /** 插件主体：返回值即 effect（记账对象），卸载时回滚。 */
  execute: (fiber: Fiber) => Effect;
  /** 单个 disposer 的超时（毫秒）；不设则沿用宿主默认，0 表示不设超时。 */
  disposeTimeoutMs?: number | undefined;
  onStateChange?: ((fiber: Fiber, oldState: FiberState, newState: FiberState) => void) | undefined;
}

export interface DisposeReport {
  /** 超时未完成的 disposer 个数（已放弃等待，后果入报告不入阻塞）。 */
  timedOut: number;
  /** 抛错的 disposer 的错误清单。 */
  failed: unknown[];
}

interface EffectRunner<T> {
  epoch: T;
  execute: () => Effect;
  collect: (dispose: Disposable) => void;
  getOuterStack: () => string[];
}

const INACTIVE = "__INACTIVE__";
const EFFECT_META: unique symbol = Symbol("agent-framework.effect");

interface AsyncDisposable extends PromiseLike<() => Promise<void> | void> {
  (): Promise<void> | void;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && (typeof value === "object" || typeof value === "function");
}

interface StackInfo {
  offset: number;
  error: Error;
}

function handleError(info: StackInfo, reason: unknown, getOuterStack: () => string[]): never {
  const innerLines = info.error.stack!.split("\n");

  // malformed error
  if (typeof (reason as { stack?: unknown } | null)?.stack !== "string") {
    const outerError = new Error(String(reason));
    const lines = outerError.stack!.split("\n");
    lines.splice(1, Infinity, ...getOuterStack());
    outerError.stack = lines.join("\n");
    throw outerError;
  }

  // long stack trace
  const lines: string[] = (reason as Error).stack!.split("\n");
  let index = lines.indexOf(innerLines[2]!);
  if (index === -1) throw reason;

  index -= info.offset;
  while (index > 0) {
    if (!lines[index - 1]!.endsWith(" (<anonymous>)")) break;
    index -= 1;
  }
  lines.splice(index, Infinity, ...getOuterStack());
  (reason as Error).stack = lines.join("\n");
  throw reason;
}

/** 移植自 Cordis utils.composeError：给 effect 执行错误合成长栈。 */
export function composeError<T>(callback: (info: StackInfo) => T, getOuterStack = buildOuterStack()): T {
  const info: StackInfo = { offset: 1, error: new Error() };
  try {
    const result: unknown = callback(info);
    if (isObject(result) && "then" in result) {
      return (result as unknown as Promise<unknown>).then(undefined, (reason: unknown) =>
        handleError(info, reason, getOuterStack),
      ) as T;
    }
    return result as T;
  } catch (reason) {
    handleError(info, reason, getOuterStack);
  }
}

/** 移植自 Cordis utils.buildOuterStack。 */
export function buildOuterStack(offset = 0): () => string[] {
  const outerError = new Error();
  return () => outerError.stack!.split("\n").slice(3 + offset);
}

const DEFAULT_DISPOSE_TIMEOUT_MS = 5000;

export class Fiber {
  public uid: number | null;
  public state: FiberState = FiberState.PENDING;
  /** dispose 句柄：由宿主在挂载时赋值（根 fiber 为自带实现）。 */
  public dispose: () => Promise<void> = () => Promise.resolve();
  /** 本 fiber 提供的实现集合（卸载时等待其 dependents 排空）。 */
  public readonly provisions = new Set<ServiceImpl>();
  /** 最近一次卸载的回滚报告（超时/失败显性化，不只写日志）。 */
  public readonly disposeReport: DisposeReport = { timedOut: 0, failed: [] };
  public inertia: Promise<void> | undefined;

  public readonly name: string;
  public readonly inject: readonly string[];
  public readonly optional: readonly string[];

  private readonly host: FiberHost;
  private readonly executeFn: (fiber: Fiber) => Effect;
  private readonly disposeTimeoutMs: number;
  private readonly stateListeners = new Set<(fiber: Fiber, oldState: FiberState, newState: FiberState) => void>();

  private _disposables = new DisposableList<Disposable>();
  private _store: Record<string, ServiceImpl> = Object.create(null) as Record<string, ServiceImpl>;
  private _committed: Record<string, ServiceImpl> | undefined;
  private _error: unknown;
  private _revision = 0;
  private _runner: EffectRunner<string>;
  private _release: (() => void) | undefined;
  private _servicesProxy: Record<string, unknown> | undefined;

  constructor(host: FiberHost, options: FiberOptions, parent: Fiber | null) {
    this.host = host;
    this.name = options.name;
    this.inject = options.inject ?? [];
    this.optional = options.optional ?? [];
    this.executeFn = options.execute;
    this.disposeTimeoutMs = options.disposeTimeoutMs ?? DEFAULT_DISPOSE_TIMEOUT_MS;
    if (options.onStateChange) this.stateListeners.add(options.onStateChange);

    if (parent === null) {
      // 根 fiber：宿主自身，常驻 ACTIVE，不经挂载流程。
      this.uid = 0;
      this.state = FiberState.ACTIVE;
      this._committed = Object.create(null) as Record<string, ServiceImpl>;
      this._runner = {
        epoch: "0",
        execute: () => {},
        collect: (dispose) => {
          this._disposables.push(dispose);
        },
        getOuterStack: buildOuterStack(),
      };
      this.dispose = async () => {
        // 根 fiber 的 dispose＝卸载其名下全部 effect（子插件经各自句柄卸载）。
        await this.drainDisposables();
      };
    } else {
      this.uid = host.nextUid();
      this._runner = {
        epoch: INACTIVE,
        execute: () => this.executeFn(this),
        collect: (dispose) => {
          this._disposables.push(dispose);
        },
        getOuterStack: buildOuterStack(),
      };
    }
  }

  /** 声明过的依赖键全集（必需＋可选），供宿主消费者索引与访问检查。 */
  get declaredKeys(): readonly string[] {
    return [...this.inject, ...this.optional];
  }

  /** 当前缺失的必需依赖键清单（依赖未齐不启动时供诊断）。 */
  get missing(): string[] {
    return this.inject.filter((key) => !this._store[key]);
  }

  get error(): unknown {
    return this._error;
  }

  onStateChange(listener: (fiber: Fiber, oldState: FiberState, newState: FiberState) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  assertActive(): void {
    if (this.uid !== null) return;
    throw new KernelError("INACTIVE_EFFECT");
  }

  /**
   * 经能力缝取用一个已声明的服务。未声明 → 抛 UNDECLARED_DEPENDENCY（强制
   * 检查）；必需依赖无实现 → 抛 DEPENDENCY_UNAVAILABLE；可选依赖无实现 →
   * 返回 undefined。
   */
  use<T = unknown>(key: string): T {
    if (!this.inject.includes(key) && !this.optional.includes(key)) {
      throw new KernelError(
        "UNDECLARED_DEPENDENCY",
        `fiber "${this.name}" accessed service "${key}" without declaring it`,
      );
    }
    const impl = this._store[key];
    if (!impl) {
      if (this.optional.includes(key) && !this.inject.includes(key)) return undefined as T;
      throw new KernelError(
        "DEPENDENCY_UNAVAILABLE",
        `fiber "${this.name}" declared service "${key}" but no provider is active`,
      );
    }
    return impl.value as T;
  }

  /** 能力缝的 Proxy 视图：`fiber.services.<key>` 与 `use()` 同一强制检查。 */
  get services(): Record<string, unknown> {
    if (!this._servicesProxy) {
      this._servicesProxy = new Proxy(Object.create(null) as Record<string, unknown>, {
        get: (_target, prop) => {
          if (typeof prop !== "string") return undefined;
          return this.use(prop);
        },
        set: () => {
          throw new KernelError(
            "UNDECLARED_DEPENDENCY",
            `fiber "${this.name}" attempted to write the service view`,
          );
        },
      });
    }
    return this._servicesProxy;
  }

  /**
   * 注册一个 effect（记账）：execute 返回的 disposer（或迭代产出的多个
   * disposer）挂在本 fiber 名下，卸载时逆序并发回滚。语义移植自 Cordis
   * Fiber.effect。
   */
  effect(execute: () => Effect, label = "anonymous"): AsyncDisposable {
    this.assertActive();

    const disposables: Disposable[] = [];
    const dispose = (): void | Promise<void> => {
      let task: Promise<void> | undefined;
      for (const d of disposables.splice(0).reverse()) {
        if (task) {
          task = task.then(async () => {
            await d();
          });
        } else {
          const result = d();
          if (isObject(result) && "then" in result) {
            task = (async () => {
              await result;
            })();
          }
        }
      }
      return task;
    };

    const meta: EffectMeta = { label, children: [] };
    const runner: EffectRunner<boolean> = {
      execute,
      epoch: true,
      collect: (disposeFn) => {
        disposables.push(disposeFn);
        this._disposables.delete(disposeFn);
        const childMeta = (disposeFn as { [EFFECT_META]?: EffectMeta })[EFFECT_META];
        if (childMeta) meta.children.push(childMeta);
      },
      getOuterStack: buildOuterStack(),
    };

    let task: void | Promise<void> = undefined;
    try {
      task = this._execute(runner);
    } catch (reason) {
      void dispose();
      throw reason;
    }

    // prevent unhandled rejection — both from `task` itself and from the
    // disposer chain if it fails to settle cleanly.
    task?.catch(() => dispose())?.catch((error: unknown) => this.host.reportError(error, "effect"));

    const wrapper = (() => {
      if (!runner.epoch) return;
      runner.epoch = false;
      return task ? task.then(() => dispose()) : dispose();
    }) as AsyncDisposable;
    Object.defineProperty(wrapper, EFFECT_META, { value: meta });
    wrapper.then = async (onFulfilled, onRejected) => {
      return Promise.resolve(task)
        .then(() => () => {
          if (!runner.epoch) return;
          runner.epoch = false;
          return dispose();
        })
        .then(onFulfilled, onRejected);
    };
    disposables.push(this._disposables.push(wrapper));
    return wrapper;
  }

  /** 当前记账中的 effect 元信息树（诊断/审计用）。 */
  getEffects(): EffectMeta[] {
    return [...this._disposables]
      .map((dispose) => (dispose as { [EFFECT_META]?: EffectMeta })[EFFECT_META])
      .filter((meta): meta is EffectMeta => Boolean(meta));
  }

  /** 等待当前迁移（加载/卸载）完成；FAILED 时抛出其错误。 */
  async await(): Promise<this> {
    while (this.inertia) {
      await this.inertia;
    }
    if (this._error) throw this._error;
    return this;
  }

  // —— 以下为宿主专用的内部迁移面（下划线前缀，非插件 API）——

  /** @internal 宿主在挂载/卸载追踪时调用：重演依赖解析。 */
  _checkImpl(name: string): void {
    const impl = this.host.lookupImpl(name);
    if (!impl) {
      delete this._store[name];
      return;
    }
    // 提供方不在 ACTIVE（加载中/卸载中/已失败）时其实现不可用：消费方须
    // 随之卸载或等待，待提供方重回 ACTIVE 再由宿主通知重演。自供实现
    // （provider === this）在自身加载期内可用。
    if (impl.provider !== this && impl.provider.state !== FiberState.ACTIVE) {
      delete this._store[name];
      return;
    }
    if (impl.admit) {
      try {
        if (!impl.admit()) {
          delete this._store[name];
          return;
        }
      } catch (error) {
        this.host.reportError(error, "impl.check");
        delete this._store[name];
        return;
      }
    }
    this._store[name] = impl;
  }

  /** @internal 依赖集合变化后由宿主调用：重算 epoch 并按需迁移。 */
  _refresh(): void {
    if (this.uid === null) return;
    let epoch = `${this._revision}`;
    for (const name of this.inject) {
      const impl = this._store[name];
      if (!impl) {
        epoch = INACTIVE;
        break;
      }
      epoch += ":" + impl.uid;
    }
    if (epoch !== INACTIVE) {
      for (const name of this.optional) {
        epoch += ":?" + (this._store[name]?.uid ?? "-");
      }
    }
    this._setEpoch(epoch);
  }

  /** @internal 宿主在 dispose 流程中调用：把 epoch 置 INACTIVE 触发卸载。 */
  _deactivate(): void {
    this._setEpoch(INACTIVE);
  }

  /** @internal 标记为已处置（dispose 流程尾部调用）。 */
  _markDisposed(): void {
    this.uid = null;
    this._updateState(() => {});
  }

  private _getState(): FiberState {
    if (this.uid === null) return FiberState.DISPOSED;
    if (this._error) return FiberState.FAILED;
    if (this._runner.epoch !== INACTIVE) return FiberState.ACTIVE;
    return FiberState.PENDING;
  }

  private _updateState(callback: () => void | FiberState): void {
    const oldState = this.state;
    this.state = callback() ?? this._getState();
    if (oldState === this.state) return;
    for (const listener of this.stateListeners) {
      listener(this, oldState, this.state);
    }
    // only notify changes across the ACTIVE boundary: consumers of this
    // fiber's provisions must re-resolve when it leaves or re-enters ACTIVE.
    if ((oldState === FiberState.ACTIVE) !== (this.state === FiberState.ACTIVE)) {
      this.host.providerActiveChanged(this);
    }
  }

  private _setEpoch(epoch: string): void {
    const oldEpoch = this._runner.epoch;
    if (epoch === oldEpoch) return;
    // a failed fiber only recovers through an explicit revision bump
    if (this._error) return;
    this._runner.epoch = epoch;
    if (this.inertia) return;
    this._updateState(() => {
      if (epoch !== INACTIVE && oldEpoch === INACTIVE) {
        this.inertia = this._reload();
        return FiberState.LOADING;
      }
      this.inertia = this._unload();
      return FiberState.UNLOADING;
    });
  }

  private _execute<T>(runner: EffectRunner<T>): void | Promise<void> {
    const oldEpoch = runner.epoch;
    return composeError((info) => {
      const safeCollect = (dispose: void | Disposable): void => {
        if (typeof dispose === "function") {
          runner.collect(dispose);
        } else if (dispose !== null && dispose !== undefined) {
          throw new TypeError("Invalid effect");
        }
      };
      const effect: Effect = runner.execute.call(this);
      if (typeof effect === "function") {
        runner.collect(effect);
        return;
      }
      if (effect === null || effect === undefined) return;
      if (!isObject(effect)) {
        throw new TypeError("Invalid effect");
      }
      if ("then" in effect) {
        return (effect as Promise<Disposable>).then(safeCollect);
      }
      if (Symbol.iterator in effect) {
        info.error = new Error();
        const iter = (effect as Iterable<Disposable>)[Symbol.iterator]();
        while (true) {
          const result = iter.next();
          if (result.value !== undefined || result.done) safeCollect(result.value);
          if (result.done) return;
        }
      }
      if (Symbol.asyncIterator in effect) {
        const iter = (effect as AsyncIterable<Disposable>)[Symbol.asyncIterator]();
        return (async () => {
          // force async stack trace
          await Promise.resolve();
          info.error = new Error();
          let done = false;
          try {
            while (runner.epoch === oldEpoch) {
              const result = await iter.next();
              done = !!result.done;
              if (result.value !== undefined || done) safeCollect(result.value);
              if (done) return;
            }
          } finally {
            // close the iterator so that its finally blocks run
            if (!done) await iter.return?.();
          }
        })();
      }
      throw new TypeError("Invalid effect");
    }, runner.getOuterStack);
  }

  private async _reload(): Promise<void> {
    this._committed = { ...this._store };
    for (const impl of Object.values(this._committed)) {
      if (impl.provider === this) continue;
      impl.dependents.add(this);
    }
    const oldEpoch = this._runner.epoch;
    try {
      await Promise.resolve();
      if (this._runner.epoch === oldEpoch) {
        await this._execute(this._runner);
      }
    } catch (reason) {
      this.host.reportError(reason, "fiber.execute");
      // A superseded load still needs cleanup, but cannot fail the new target.
      if (this._runner.epoch === oldEpoch) {
        this._error = reason;
        this._runner.epoch = INACTIVE;
      }
    }
    this._updateState(() => {
      if (this._runner.epoch === oldEpoch) {
        this.inertia = undefined;
      } else {
        this.inertia = this._unload();
        return FiberState.UNLOADING;
      }
    });
  }

  private async _unload(): Promise<void> {
    // Dependents are notified when this fiber leaves ACTIVE, but may still
    // access its services during their own teardown, so the effects of this
    // fiber are only disposed after every dependent has unloaded.
    while ([...this.provisions].some((impl) => impl.dependents.size)) {
      await new Promise<void>((resolve) => {
        this._release = resolve;
      });
    }
    this._release = undefined;
    await this.drainDisposables();
    // release the providers waiting for this fiber to unload
    for (const impl of Object.values(this._committed ?? {})) {
      if (!impl.dependents.delete(this) || impl.dependents.size) continue;
      impl.release?.();
      impl.provider._release?.();
    }
    this._committed = undefined;
    this._updateState(() => {
      if (this._runner.epoch === INACTIVE) {
        this.inertia = undefined;
      } else {
        this.inertia = this._reload();
        return FiberState.LOADING;
      }
    });
  }

  /** 回滚本 fiber 名下全部记账 effect：逆序并发执行，逐个带超时（本框架新增）。 */
  private async drainDisposables(): Promise<void> {
    this.disposeReport.timedOut = 0;
    this.disposeReport.failed = [];
    const disposables = this._disposables.clear().reverse();
    await Promise.all(
      disposables.map(async (dispose) => {
        try {
          await composeError(async (info) => {
            await Promise.resolve();
            info.error = new Error();
            await this.runDisposerWithTimeout(dispose);
          }, buildOuterStack());
        } catch (reason) {
          this.disposeReport.failed.push(reason);
          this.host.reportError(reason, "fiber.dispose");
        }
      }),
    );
  }

  private async runDisposerWithTimeout(dispose: Disposable): Promise<void> {
    const task = Promise.resolve().then(() => dispose());
    // A timed-out disposer may reject later; keep that from surfacing as an
    // unhandled rejection after we have already moved on.
    task.catch(() => {});
    if (!this.disposeTimeoutMs) {
      await task;
      return;
    }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<"timeout">((resolve) => {
      // 注意：此计时器不得 unref——它是超时赛跑中唯一能兑现的句柄，
      // unref 后事件循环可能先于超时排空，卸载会被永不 settle 的
      // disposer 无声卡死（批 1 冒烟实测）。
      timer = setTimeout(() => resolve("timeout"), this.disposeTimeoutMs);
    });
    const winner = await Promise.race([task.then(() => "done" as const), timeout]);
    if (timer) clearTimeout(timer);
    if (winner === "timeout") {
      this.disposeReport.timedOut += 1;
    }
  }
}
