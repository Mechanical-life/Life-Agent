// 一次性工具执行口（MCP 二期 2C，设计 §4.4）：不开 run、不经
// 模型——受理一次「点名工具＋参数」的执行请求，走与 run 内工具
// 调用同一条 ToolPipeline（同一 policy/guard/审批通道/账本），
// 结果按 invocationId 独立存档可查。供 ext 的 tools scope 四件
// 工具（web_search/fetch_url/invoke_plugin/search_memory）落地：
// ext 只做协议翻译与归属校验，执行与审批永远在本服务一侧。
//
// 状态口径（与 §4.3 投影哲学一致）：落盘态只有 running 与终局
// 四态（completed/failed/denied/canceled）；awaiting_approval
// 不落盘——读时按该 invocation 专属会话在 hub 里的未决审批合成。
// 审批红线不变：敏感工具照走自家审批卡（卡开在 invocation 的
// 专属会话上，pending 呈 awaiting_approval、不闪烁）；
// 没有审批通道时管线 fail-closed 回 approval-unavailable，本面
// 如实呈 failed，不冒充执行成功。
// 重启口径：构造时把存量 running 记录落 failed＋人话原因（执行
// 本体已随旧进程消亡；若当时有待批卡，hub 侧以 detached 恢复、
// 裁决只作审计，不能替执行续跑——请重试）。

import { randomBytes } from "node:crypto";
import type { ActorRef } from "../kernel/events.js";
import type { ToolPipeline } from "../tools/pipeline.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { ToolDef, ToolOutcome } from "../tools/types.js";
import type { InterruptHub } from "./interrupts.js";

export type ToolInvocationState =
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "denied"
  | "canceled";

type StoredToolInvocationState = Exclude<ToolInvocationState, "awaiting_approval">;

export interface ToolInvocationResult {
  status: ToolOutcome["status"];
  code?: string;
  text: string;
  clientSummary?: string;
  clientDetails?: unknown;
}

export interface ToolInvocationRecord {
  invocationId: string;
  tool: string;
  args: Record<string, unknown>;
  /** 归属主体（受理请求的 actor.userId）：读面按此隔离，他人 id 同形 404。 */
  ownerUserId: string;
  botId?: string;
  /** 专属会话 id（审批/中断/管线日志的锚）：tool-inv-<invocationId>。 */
  sessionId: string;
  /** 来源标注（如 "mcp-tools"）：入账与审批卡来源语境，不产生权限后果。 */
  origin?: string;
  state: StoredToolInvocationState;
  result?: ToolInvocationResult;
  createdAt: number;
  updatedAt: number;
}

export interface ToolInvocationStore {
  put(record: ToolInvocationRecord): void;
  get(invocationId: string): ToolInvocationRecord | undefined;
  listRunning(): ToolInvocationRecord[];
}

export interface ToolInvocationView {
  invocationId: string;
  tool: string;
  state: ToolInvocationState;
  result?: ToolInvocationResult;
  /** state=awaiting_approval 时，hub 里那张待批卡的中断 id（审批面据此定位）。 */
  pendingInterruptId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ToolDirectoryEntry {
  name: string;
  description: string;
  source: ToolDef["source"];
  riskClass: ToolDef["riskClass"];
  /** 是否触发我方模型（§十一-6 标注；缺省 false）。 */
  usesModel: boolean;
  /** 审批类（§十一-6 标注；声明优先，缺省按 riskClass 派生）。 */
  approvalClass: "none" | "parked";
}

export class ToolInvocationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ToolInvocationError";
    this.code = code;
  }
}

/** 不可猜 invocation id：inv_＋128 位随机。 */
export function newToolInvocationId(): string {
  return `inv_${randomBytes(16).toString("base64url")}`;
}

/** 归属主体归一：actor.userId 缺省（本地装配形态）记 "local"。 */
function ownerOf(actor: ActorRef): string {
  return actor.userId ?? "local";
}

export const TOOL_INVOCATION_SESSION_PREFIX = "tool-inv-";

export class ToolInvocationService {
  private readonly inflight = new Map<string, Promise<void>>();

  constructor(
    private readonly deps: {
      pipeline: ToolPipeline;
      registry: ToolRegistry;
      hub: InterruptHub;
      store: ToolInvocationStore;
      /** 同步窗：受理后等终局的最长毫秒数，超时回 running 句柄（缺省 30 秒）。 */
      syncWindowMs?: number;
      now?: () => number;
    },
  ) {
    // 启动恢复：存量 running 一律落 failed（见文件头重启口径）。
    for (const record of this.deps.store.listRunning()) {
      record.state = "failed";
      record.result = {
        status: "error",
        code: "interrupted-by-restart",
        text:
          "this tool invocation was interrupted by a service restart before it finished; " +
          "if it was waiting for approval, the pending card can no longer drive the execution — please retry the call",
      };
      record.updatedAt = this.now();
      this.deps.store.put(record);
    }
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** 工具目录（分流标注面）：注册表全量＋二期标注字段。 */
  listTools(): ToolDirectoryEntry[] {
    return this.deps.registry.list().map((def) => ({
      name: def.name,
      description: def.description,
      source: def.source,
      riskClass: def.riskClass,
      usesModel: def.usesModel ?? false,
      approvalClass: def.approvalClass ?? (def.riskClass === "read" ? "none" : "parked"),
    }));
  }

  /**
   * 受理一次执行：起跑后在同步窗内等终局——窗内落定回终局视图；
   * 开出待批卡回 awaiting_approval；仍在跑回 running。三者都带
   * 同一 invocationId，后续一律按 id 读（轮询面）。
   */
  async create(input: {
    tool: string;
    args: Record<string, unknown>;
    actor: ActorRef;
    origin?: string;
  }): Promise<ToolInvocationView> {
    const entry = this.deps.registry.get(input.tool);
    if (!entry) {
      throw new ToolInvocationError("tool-not-found", `unknown tool "${input.tool}"`);
    }
    const invocationId = newToolInvocationId();
    const record: ToolInvocationRecord = {
      invocationId,
      tool: input.tool,
      args: input.args,
      ownerUserId: ownerOf(input.actor),
      ...(input.actor.botId ? { botId: input.actor.botId } : {}),
      sessionId: `${TOOL_INVOCATION_SESSION_PREFIX}${invocationId}`,
      ...(input.origin !== undefined ? { origin: input.origin } : {}),
      state: "running",
      createdAt: this.now(),
      updatedAt: this.now(),
    };
    this.deps.store.put(record);
    const done = (async (): Promise<void> => {
      try {
        const outcome = await this.deps.pipeline.invoke(input.tool, input.args, {
          sessionId: record.sessionId,
          actor: input.actor,
          surface: "tool-invocation",
          runId: invocationId,
        });
        this.settle(record, outcome);
      } catch (error) {
        // 管线本身抛错（非工具级 error 结局）：如实落 failed。
        const current = this.deps.store.get(invocationId);
        if (current && current.state === "running") {
          current.state = "failed";
          current.result = {
            status: "error",
            code: "pipeline-error",
            text: error instanceof Error ? error.message : String(error),
          };
          current.updatedAt = this.now();
          this.deps.store.put(current);
        }
      } finally {
        this.inflight.delete(invocationId);
      }
    })();
    this.inflight.set(invocationId, done);
    const syncWindowMs = this.deps.syncWindowMs ?? 30_000;
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, syncWindowMs))]);
    return this.view(input.actor, invocationId)!;
  }

  private settle(record: ToolInvocationRecord, outcome: ToolOutcome): void {
    const current = this.deps.store.get(record.invocationId);
    if (!current || current.state !== "running") return; // 已被 cancel 落定：结果丢弃。
    current.state =
      outcome.status === "ok" ? "completed" : outcome.status === "denied" ? "denied" : "failed";
    current.result = {
      status: outcome.status,
      ...(outcome.code !== undefined ? { code: outcome.code } : {}),
      text: outcome.text,
      ...(outcome.clientSummary !== undefined ? { clientSummary: outcome.clientSummary } : {}),
      ...(outcome.clientDetails !== undefined ? { clientDetails: outcome.clientDetails } : {}),
    };
    current.updatedAt = this.now();
    this.deps.store.put(current);
  }

  /** 按 id 读（归属校验在内：他人/未知 id 一律 undefined，路由回同形 404）。 */
  view(actor: ActorRef, invocationId: string): ToolInvocationView | undefined {
    const record = this.deps.store.get(invocationId);
    if (!record || record.ownerUserId !== ownerOf(actor)) return undefined;
    return this.toView(record);
  }

  /**
   * 取消：落 canceled 并把专属会话上的未决中断一律作废（审批卡
   * 按 reject 落定，管线随之以 denied 收口、结果被 settle 丢弃）。
   * 已在执行中的工具本体没有中断信号——它会在后台跑完，但结果
   * 不落账（cancel 语义＝不要这个结果，如实如此）。
   */
  cancel(actor: ActorRef, invocationId: string): ToolInvocationView | undefined {
    const record = this.deps.store.get(invocationId);
    if (!record || record.ownerUserId !== ownerOf(actor)) return undefined;
    if (record.state === "running") {
      record.state = "canceled";
      record.result = {
        status: "error",
        code: "canceled",
        text: "this tool invocation was canceled by its owner; any result it still produces is discarded",
      };
      record.updatedAt = this.now();
      this.deps.store.put(record);
      this.deps.hub.invalidatePending(
        (pending) => pending.sessionId === record.sessionId,
        "tool invocation canceled by its owner",
      );
    }
    return this.toView(record);
  }

  private toView(record: ToolInvocationRecord): ToolInvocationView {
    let state: ToolInvocationState = record.state;
    let pendingInterruptId: string | undefined;
    if (record.state === "running") {
      const pending = this.deps.hub.pending(record.sessionId);
      const approval = pending.find((item) => item.kind === "approval");
      if (approval) {
        state = "awaiting_approval";
        pendingInterruptId = approval.id;
      } else if (pending.length > 0) {
        // 其他类未决（input/choice 等）同样是「在等主人」——呈
        // awaiting_approval 同态（对外只有这一个等待词），带首个 id。
        state = "awaiting_approval";
        pendingInterruptId = pending[0]!.id;
      }
    }
    return {
      invocationId: record.invocationId,
      tool: record.tool,
      state,
      ...(record.result !== undefined ? { result: record.result } : {}),
      ...(pendingInterruptId !== undefined ? { pendingInterruptId } : {}),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }
}
