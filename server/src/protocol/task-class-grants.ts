// N-8 类级任务授权（用户 2026-11-22 拍板）：用户在 never-auto-class
// （N-8）类卡上点「本任务都允许」后，本任务（任务树根作用域）内
// 同类动作不再弹卡。覆盖集恒等于现行 neverPromoteReason 的 N-8
// 分类——本服务只存「哪个根有授权」，类成员资格由调用方以
// neverPromoteReason(...)==="N-8" 判定，不另立名单。
//
// 存储形态：纯内存 Map（不落持久层）。授予/降级/清除以
// approval/task-class-grant 事件落审计账，但构造时绝不折叠重建
// granted 条目——进程重启即全清，与「根 run 已死」事实一致。
// 失效：根 run 的 loop/finished（事件 sessionId＝根会话）触发清除；
// 同会话新任务在旧根终结后咨询，旧授权已清、照常弹卡。
// 并发假设核查：同会话并发根 run 时，先终结者会清掉授权——方向
// 是收紧（后续动作重新弹卡），不会串到新任务放行；且授予时记录
// rootRunId，咨询侧可按根 run 标识复核（见 has 的 rootRunId 形参）。

import { EventTypes, type ActorRef } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";

export interface TaskClassGrant {
  rootSessionId: string;
  /** 授予时记录的根 run 标识（本地口径下与根会话同值）。 */
  rootRunId: string;
  grantedBy?: string;
  /** 触发授予的工具（类授权覆盖全类，此仅审计出处）。 */
  sourceTool?: string;
  requestedScope: "session" | "always";
  landedScope: "session";
  grantedAt: number;
}

export interface TaskClassGrantServiceOptions {
  log: EventLog;
  now?: () => number;
}

export class TaskClassGrantService {
  private readonly log: EventLog;
  private readonly now: () => number;
  private readonly active = new Map<string, TaskClassGrant>();

  constructor(options: TaskClassGrantServiceOptions) {
    this.log = options.log;
    this.now = options.now ?? Date.now;
    // 只订阅失效信号，绝不从历史 granted 事件重建（重启失效口径）。
    this.log.subscribe((event) => {
      if (event.type === EventTypes.LoopFinished) {
        this.clearForRoot(event.sessionId, "root-run-finished");
      }
    });
  }

  grant(input: {
    rootSessionId: string;
    rootRunId?: string;
    grantedBy?: string;
    sourceTool?: string;
    requestedScope: "session" | "always";
    actor?: ActorRef;
  }): TaskClassGrant {
    const grant: TaskClassGrant = {
      rootSessionId: input.rootSessionId,
      rootRunId: input.rootRunId ?? input.rootSessionId,
      ...(input.grantedBy !== undefined ? { grantedBy: input.grantedBy } : {}),
      ...(input.sourceTool !== undefined ? { sourceTool: input.sourceTool } : {}),
      requestedScope: input.requestedScope,
      landedScope: "session",
      grantedAt: this.now(),
    };
    this.active.set(grant.rootSessionId, grant);
    // 审计双记：requestedScope（用户点的）与 landedScope（实际落的）。
    this.log.append(
      grant.rootSessionId,
      EventTypes.TaskClassGrantChanged,
      {
        action: "granted",
        rootSessionId: grant.rootSessionId,
        rootRunId: grant.rootRunId,
        requestedScope: grant.requestedScope,
        landedScope: grant.landedScope,
        ...(grant.sourceTool !== undefined ? { tool: grant.sourceTool } : {}),
        ...(grant.grantedBy !== undefined ? { by: grant.grantedBy } : {}),
      },
      input.actor,
    );
    return grant;
  }

  /** rootRunId 给定时须与授予记录一致才算有效（并发兜底比对）。 */
  has(rootSessionId: string, rootRunId?: string): boolean {
    const grant = this.active.get(rootSessionId);
    if (!grant) return false;
    if (rootRunId !== undefined && grant.rootRunId !== rootRunId) return false;
    return true;
  }

  get(rootSessionId: string): TaskClassGrant | undefined {
    return this.active.get(rootSessionId);
  }

  grants(): TaskClassGrant[] {
    return [...this.active.values()];
  }

  clearForRoot(rootSessionId: string, reason = "cleared"): boolean {
    if (!this.active.has(rootSessionId)) return false;
    this.active.delete(rootSessionId);
    this.log.append(rootSessionId, EventTypes.TaskClassGrantChanged, {
      action: "cleared",
      rootSessionId,
      reason,
    });
    return true;
  }

  clearAll(): void {
    for (const root of [...this.active.keys()]) this.clearForRoot(root, "clear-all");
  }
}
