// 宿主（根 Context）：能力缝的实现注册表、插件挂载与依赖通知、宿主级事件面。
// 设计借 Cordis 的 Context/Registry 语义（借设计，台账 #4/#5），实现自研；
// 生命周期与记账本体在 fiber.ts（T2 移植）。

import {
  Fiber,
  FiberState,
  KernelError,
  type Effect,
  type FiberHost,
  type FiberOptions,
  type ServiceImpl,
} from "./fiber.js";

export interface PluginOptions {
  name: string;
  /** 必需依赖（服务键）：未齐不启动，启动前可经 fiber.missing 查缺失清单。 */
  inject?: readonly string[];
  /** 可选依赖：不阻塞启动。 */
  optional?: readonly string[];
  /** 单个 disposer 超时（毫秒），透传 Fiber。 */
  disposeTimeoutMs?: number;
  /** 插件主体：经 fiber.use()/fiber.services 取用已声明服务；返回值即记账 effect。 */
  apply: (fiber: Fiber) => Effect;
  onStateChange?: FiberOptions["onStateChange"];
}

export interface ProvideOptions {
  /** 准入校验：返回 false 或抛错都视为实现不可用。 */
  admit?: () => boolean;
}

type HostEventListener = (payload: unknown) => unknown;

interface ListenerRegistration {
  fiber: Fiber;
  listener: HostEventListener;
}

/**
 * 框架宿主：一棵插件树的根。服务实现（impl）按 key 单活动实现（能力缝）；
 * 多提供方共存与按广告选优走 services.ts 的 ProviderRegistry 协商层，
 * 胜出者再经 provide() 进入能力缝。
 */
export class Host implements FiberHost {
  readonly root: Fiber;
  /** 宿主收集的异步错误（disposer 失败、监听器抛错等），不静默吞。 */
  readonly errors: { error: unknown; where: string }[] = [];

  private impls = new Map<string, ServiceImpl>();
  private consumers = new Map<string, Set<Fiber>>();
  private listeners = new Map<string, Set<ListenerRegistration>>();
  private uidCounter = 0;

  constructor() {
    this.root = new Fiber(this, { name: "root", execute: () => {} }, null);
  }

  // —— FiberHost 接口面 ——

  nextUid(): number {
    return ++this.uidCounter;
  }

  lookupImpl(key: string): ServiceImpl | undefined {
    return this.impls.get(key);
  }

  trackConsumer(fiber: Fiber): void {
    for (const key of fiber.declaredKeys) {
      let set = this.consumers.get(key);
      if (!set) {
        set = new Set();
        this.consumers.set(key, set);
      }
      set.add(fiber);
    }
  }

  untrackConsumer(fiber: Fiber): void {
    for (const key of fiber.declaredKeys) {
      this.consumers.get(key)?.delete(fiber);
    }
  }

  reportError(error: unknown, where: string): void {
    this.errors.push({ error, where });
  }

  providerActiveChanged(fiber: Fiber): void {
    for (const impl of [...fiber.provisions]) {
      this.notifyKey(impl.key);
    }
  }

  // —— 插件挂载 ——

  /**
   * 挂载一个插件并返回其 Fiber 句柄。挂载本身是父 fiber 名下的一笔
   * effect：父卸载时子插件随之递归卸载（Cordis 语义）。
   */
  plugin(options: PluginOptions, parent: Fiber = this.root): Fiber {
    const fiber = new Fiber(
      this,
      {
        name: options.name,
        inject: options.inject,
        optional: options.optional,
        disposeTimeoutMs: options.disposeTimeoutMs,
        execute: options.apply,
        onStateChange: options.onStateChange,
      },
      parent,
    );
    for (const key of fiber.declaredKeys) fiber._checkImpl(key);
    this.trackConsumer(fiber);
    const registration = parent.effect(() => {
      try {
        fiber._refresh();
      } catch (error) {
        this.reportError(error, "plugin.refresh");
      }
      return async () => {
        this.untrackConsumer(fiber);
        fiber._deactivate();
        while (fiber.inertia) {
          await fiber.inertia;
        }
        fiber._markDisposed();
      };
    }, `plugin(${options.name})`);
    fiber.dispose = async () => {
      await registration();
    };
    return fiber;
  }

  // —— 能力缝 ——

  /**
   * 在某个 fiber 名下提供一个服务实现。注册即记账：提供方卸载时实现自动
   * 摘除、消费方被通知重演解析。同 key 已有活动实现时，新实现接替（消费方
   * 按 epoch 变化自动重载到新实现）。
   */
  provide(fiber: Fiber, key: string, value: unknown, options: ProvideOptions = {}): ServiceImpl {
    fiber.assertActive();
    const impl: ServiceImpl = {
      key,
      uid: this.nextUid(),
      provider: fiber,
      value,
      dependents: new Set(),
    };
    if (options.admit) impl.admit = options.admit;
    fiber.provisions.add(impl);
    fiber.effect(() => {
      this.impls.set(key, impl);
      this.notifyKey(key);
      return () => {
        if (this.impls.get(key) === impl) {
          this.impls.delete(key);
          this.notifyKey(key);
        }
        fiber.provisions.delete(impl);
      };
    }, `provide(${key})`);
    return impl;
  }

  /** 以根 fiber 名义提供实现（宿主内置服务用）。 */
  provideRoot(key: string, value: unknown, options: ProvideOptions = {}): ServiceImpl {
    return this.provide(this.root, key, value, options);
  }

  /** 宿主直查（特权面，供装配与测试）：无活动实现时抛错（fail-closed）。 */
  get<T = unknown>(key: string): T {
    const impl = this.impls.get(key);
    if (!impl || impl.provider.state !== FiberState.ACTIVE) {
      throw new KernelError("DEPENDENCY_UNAVAILABLE", `no active provider for service "${key}"`);
    }
    return impl.value as T;
  }

  has(key: string): boolean {
    return this.impls.has(key);
  }

  /** 当前全部活动实现的键清单（诊断用）。 */
  serviceKeys(): string[] {
    return [...this.impls.keys()].sort();
  }

  private notifyKey(key: string): void {
    const set = this.consumers.get(key);
    if (!set) return;
    for (const fiber of [...set]) {
      fiber._checkImpl(key);
      fiber._refresh();
    }
  }

  // —— 宿主级事件面（监听器绑定 fiber 生命周期，注册即记账）——

  on(fiber: Fiber, event: string, listener: HostEventListener): void {
    fiber.effect(() => {
      let set = this.listeners.get(event);
      if (!set) {
        set = new Set();
        this.listeners.set(event, set);
      }
      const registration: ListenerRegistration = { fiber, listener };
      set.add(registration);
      return () => {
        set.delete(registration);
      };
    }, `on(${event})`);
  }

  /** 串行派发：按注册顺序逐个等待；单个监听器抛错不中断其余，错误入宿主账。 */
  async emit(event: string, payload?: unknown): Promise<void> {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const { listener } of [...set]) {
      try {
        await listener(payload);
      } catch (error) {
        this.reportError(error, `emit(${event})`);
      }
    }
  }

  /** 并行派发：全部启动，失败聚合为 AggregateError 抛出（Cordis parallel 语义）。
   * 每个监听器先包进 Promise 再聚合——同步抛错也必须进聚合，不得穿出。 */
  async parallel(event: string, payload?: unknown): Promise<void> {
    const set = this.listeners.get(event);
    if (!set || !set.size) return;
    const results = await Promise.allSettled(
      [...set].map(({ listener }) => Promise.resolve().then(() => listener(payload))),
    );
    const failures = results
      .filter((r): r is PromiseRejectedResult => r.status === "rejected")
      .map((r) => r.reason);
    if (failures.length) {
      throw new AggregateError(failures, `parallel dispatch of "${event}" failed`);
    }
  }
}
