// 分派血缘（任务树根键）provider：单一实例由装配侧（server-main）
// 创建，同时注入管线咨询侧与 faces 落账侧——两侧解析同一根键。
// 落盘形态：分派登记时（子 run 启动之前，先写后派）往系统会话
// sys.dispatch-lineage 追加 dispatch/lineage 事件
// {orderId, parentSessionId, rootSessionId, userId?}；构造时全量
// 折叠重建内存映射（recover），读路径只读内存、不查日志。
// 根单调继承：登记时 rootSessionId＝父的 root（查表继承，不独立
// 重算）；userId 同源校验：登记的 userId 与父/root 已知 userId
// 不一致即拒绝登记（落 rejected 审计、不派发）。

import { EventTypes, type ActorRef, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";

export const DISPATCH_LINEAGE_SESSION = "sys.dispatch-lineage";

export interface LineageEntry {
  orderId: string;
  /** 子会话 id（本地分派下与 orderId 同值）。 */
  childSessionId: string;
  parentSessionId: string;
  rootSessionId: string;
  userId?: string;
}

export class LineageError extends Error {
  readonly code = "lineage-rejected";
  constructor(message: string) {
    super(message);
    this.name = "LineageError";
  }
}

export interface DispatchLineageProviderOptions {
  log: EventLog;
  readonly?: boolean;
}

/** 管线/faces 只依赖此窄口（同一 provider 对象双侧注入）。 */
export interface LineageRootResolver {
  rootScopeOf(sessionId: string): string | undefined;
}

export class DispatchLineageProvider implements LineageRootResolver {
  private readonly log: EventLog;
  private readonly byChild = new Map<string, LineageEntry>();
  private readonly roots = new Set<string>();
  private readonly userBySession = new Map<string, string>();

  constructor(options: DispatchLineageProviderOptions) {
    this.log = options.log;
    for (const event of this.log.queryAudit({ type: EventTypes.DispatchLineage })) {
      this.fold(event);
    }
    if (!options.readonly) {
      this.log.subscribe((event) => {
        if (event.type === EventTypes.DispatchLineage) this.fold(event);
      });
    }
  }

  private fold(event: SessionEvent): void {
    const d = event.data as Partial<LineageEntry>;
    if (typeof d.orderId !== "string" || typeof d.parentSessionId !== "string" || typeof d.rootSessionId !== "string") return;
    const entry: LineageEntry = {
      orderId: d.orderId,
      childSessionId: d.orderId,
      parentSessionId: d.parentSessionId,
      rootSessionId: d.rootSessionId,
      ...(typeof d.userId === "string" ? { userId: d.userId } : {}),
    };
    this.byChild.set(entry.childSessionId, entry);
    this.roots.add(entry.rootSessionId);
    if (entry.userId) {
      this.userBySession.set(entry.childSessionId, entry.userId);
      if (!this.userBySession.has(entry.rootSessionId)) this.userBySession.set(entry.rootSessionId, entry.userId);
      if (!this.userBySession.has(entry.parentSessionId)) this.userBySession.set(entry.parentSessionId, entry.userId);
    }
  }

  /** 已登记后代/根的根键；未登记会话返回 undefined（不做字符串形态比较）。 */
  rootScopeOf(sessionId: string): string | undefined {
    const entry = this.byChild.get(sessionId);
    if (entry) return entry.rootSessionId;
    if (this.roots.has(sessionId)) return sessionId;
    return undefined;
  }

  parentOf(sessionId: string): string | undefined {
    return this.byChild.get(sessionId)?.parentSessionId;
  }

  userIdOf(sessionId: string): string | undefined {
    return this.userBySession.get(sessionId);
  }

  entries(): LineageEntry[] {
    return [...this.byChild.values()];
  }

  /**
   * 登记一条血缘（先写后派）：同步落账成功才返回根键。校验：
   * - 根单调继承：root＝父的 rootScopeOf（父未登记时父即根）；
   * - userId 同源：与父/root 已知 userId 不一致拒绝；
   * - 同一 orderId 已登记且父/root 不一致拒绝（回溯一致性）。
   * 拒绝时落 rejected 审计事件并抛 LineageError。
   */
  register(input: {
    orderId: string;
    parentSessionId: string;
    userId?: string;
    actor?: ActorRef;
  }): LineageEntry {
    const rootSessionId = this.rootScopeOf(input.parentSessionId) ?? input.parentSessionId;
    const reject = (reason: string): never => {
      this.log.append(
        DISPATCH_LINEAGE_SESSION,
        EventTypes.DispatchLineageRejected,
        {
          orderId: input.orderId,
          parentSessionId: input.parentSessionId,
          rootSessionId,
          ...(input.userId !== undefined ? { userId: input.userId } : {}),
          reason,
        },
        input.actor,
      );
      throw new LineageError(reason);
    };
    const existing = this.byChild.get(input.orderId);
    if (existing && (existing.parentSessionId !== input.parentSessionId || existing.rootSessionId !== rootSessionId)) {
      reject(`lineage conflict for "${input.orderId}": already registered under a different parent/root`);
    }
    if (input.userId !== undefined) {
      const parentUser = this.userBySession.get(input.parentSessionId);
      const rootUser = this.userBySession.get(rootSessionId);
      if (parentUser !== undefined && parentUser !== input.userId) {
        reject(`lineage user mismatch: parent session belongs to a different user than "${input.userId}"`);
      }
      if (rootUser !== undefined && rootUser !== input.userId) {
        reject(`lineage user mismatch: task-tree root belongs to a different user than "${input.userId}"`);
      }
    }
    if (existing) {
      return existing;
    }
    const entry: LineageEntry = {
      orderId: input.orderId,
      childSessionId: input.orderId,
      parentSessionId: input.parentSessionId,
      rootSessionId,
      ...(input.userId !== undefined ? { userId: input.userId } : {}),
    };
    // 先写：落盘（订阅折叠同步更新内存）后才许派发。
    this.log.append(
      DISPATCH_LINEAGE_SESSION,
      EventTypes.DispatchLineage,
      {
        orderId: entry.orderId,
        parentSessionId: entry.parentSessionId,
        rootSessionId: entry.rootSessionId,
        ...(entry.userId !== undefined ? { userId: entry.userId } : {}),
      },
      input.actor,
    );
    // readonly 装配下无订阅折叠：直接补内存，保证返回后可解析。
    if (!this.byChild.has(entry.childSessionId)) {
      this.byChild.set(entry.childSessionId, entry);
      this.roots.add(entry.rootSessionId);
      if (entry.userId) this.userBySession.set(entry.childSessionId, entry.userId);
    }
    return entry;
  }
}
