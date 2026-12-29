// MCP tasks/* method handling + client-side mapping.
//
// Server-facing side (BotWork answering tasks/* for tasks it owns):
//   tasks/get    {taskId}            -> {task}
//   tasks/list   {cursor?}           -> {tasks, nextCursor?}
//   tasks/cancel {taskId}            -> {task}   (status cancelled)
//   tasks/result {taskId}            -> terminal payload, or an error
//                                       while non-terminal (pollers
//                                       must use tasks/get first;
//                                       result never blocks here)
// Unknown methods / bad params map to JSON-RPC error codes, matching
// the McpRpcError discipline in tools/mcp.ts (code + data preserved).
//
// Client-facing side (BotWork calling a remote MCP server):
//   taskAugmentedParams() adds params.task {ttl} to a tools/call;
//   parseTaskAugmentedResult() recognises a {task} result vs a plain
//   tool result; taskRequest() builds tasks/get|cancel|result calls.

import {
  McpTaskError, McpTaskService, parseWireTask, toWireTask,
  type CallerIdentity, type McpTaskWire,
} from "./mcp-tasks.js";

export const RPC_INVALID_PARAMS = -32602;
export const RPC_METHOD_NOT_FOUND = -32601;
export const RPC_INTERNAL = -32603;

export class McpTaskRpcError extends Error {
  readonly rpcCode: number;
  readonly data?: unknown;
  constructor(rpcCode: number, message: string, data?: unknown) {
    super(message);
    this.name = "McpTaskRpcError";
    this.rpcCode = rpcCode;
    this.data = data;
  }
}

export const MCP_TASK_METHODS = ["tasks/get", "tasks/list", "tasks/cancel", "tasks/result"] as const;
export type McpTaskMethod = (typeof MCP_TASK_METHODS)[number];

function requireTaskId(params: unknown): string {
  const p = (params ?? {}) as Record<string, unknown>;
  if (typeof p.taskId !== "string" || !p.taskId) {
    throw new McpTaskRpcError(RPC_INVALID_PARAMS, "params.taskId is required");
  }
  return p.taskId;
}

function mapError(error: unknown): never {
  if (error instanceof McpTaskRpcError) throw error;
  if (error instanceof McpTaskError) {
    // not-found / invalid-transition are caller-visible, stable codes
    // in data so clients branch on data.code, not message text.
    throw new McpTaskRpcError(RPC_INVALID_PARAMS, error.message, { code: error.code });
  }
  throw new McpTaskRpcError(RPC_INTERNAL, error instanceof Error ? error.message : String(error));
}

export interface TaskMethodResult {
  task?: McpTaskWire;
  tasks?: McpTaskWire[];
  nextCursor?: string;
  /** tasks/result terminal payload (completed) */
  result?: unknown;
  /** tasks/result terminal payload (failed) */
  error?: { code: string; message: string };
}

const LIST_PAGE_SIZE = 50;

export async function handleMcpTaskMethod(
  service: McpTaskService,
  method: string,
  params: unknown,
  caller: CallerIdentity,
): Promise<TaskMethodResult> {
  try {
    switch (method) {
      case "tasks/get": {
        const record = await service.get(requireTaskId(params), caller);
        return { task: toWireTask(record) };
      }
      case "tasks/list": {
        const p = (params ?? {}) as Record<string, unknown>;
        const offset = typeof p.cursor === "string" ? Number.parseInt(p.cursor, 10) : 0;
        if (!Number.isInteger(offset) || offset < 0) {
          throw new McpTaskRpcError(RPC_INVALID_PARAMS, "params.cursor is not a valid cursor");
        }
        const all = await service.list(caller);
        const page = all.slice(offset, offset + LIST_PAGE_SIZE);
        return {
          tasks: page.map(toWireTask),
          ...(offset + LIST_PAGE_SIZE < all.length
            ? { nextCursor: String(offset + LIST_PAGE_SIZE) }
            : {}),
        };
      }
      case "tasks/cancel": {
        const record = await service.cancel(requireTaskId(params), caller);
        return { task: toWireTask(record) };
      }
      case "tasks/result": {
        const record = await service.get(requireTaskId(params), caller);
        if (record.status === "completed") return { task: toWireTask(record), result: record.result };
        if (record.status === "failed") {
          return { task: toWireTask(record), error: record.error ?? { code: "task-failed", message: record.statusMessage ?? "task failed" } };
        }
        if (record.status === "cancelled") {
          return { task: toWireTask(record), error: { code: "task-cancelled", message: record.statusMessage ?? "task was cancelled" } };
        }
        // working / input_required: result is not ready. Distinct code
        // so pollers back off to tasks/get instead of treating as failure.
        throw new McpTaskRpcError(RPC_INVALID_PARAMS, `task ${record.taskId} is ${record.status}; result is not ready`, {
          code: "task-not-terminal",
          status: record.status,
          ...(record.pollIntervalMs !== undefined ? { pollInterval: record.pollIntervalMs } : {}),
        });
      }
      default:
        throw new McpTaskRpcError(RPC_METHOD_NOT_FOUND, `method not found: ${method}`);
    }
  } catch (error) {
    mapError(error);
  }
}

// ---- client-side mapping (BotWork -> remote MCP server) ----

/** Add task augmentation to a request's params (tools/call etc.). */
export function taskAugmentedParams(
  params: Record<string, unknown>,
  options: { ttlMs?: number } = {},
): Record<string, unknown> {
  return { ...params, task: { ...(options.ttlMs !== undefined ? { ttl: options.ttlMs } : {}) } };
}

/** A task-augmented call answers either a plain result or {task}.
 *  Discriminate structurally; a malformed task object is an error,
 *  never silently treated as a plain result. */
export function parseTaskAugmentedResult(
  raw: unknown,
): { kind: "task"; task: McpTaskWire } | { kind: "result"; result: unknown } {
  if (raw && typeof raw === "object" && !Array.isArray(raw) && "task" in raw) {
    return { kind: "task", task: parseWireTask((raw as Record<string, unknown>).task) };
  }
  return { kind: "result", result: raw };
}

export function taskRequest(
  method: "tasks/get" | "tasks/cancel" | "tasks/result",
  taskId: string,
): { method: string; params: { taskId: string } } {
  if (!taskId) throw new McpTaskRpcError(RPC_INVALID_PARAMS, "taskId is required");
  return { method, params: { taskId } };
}

/** notifications/tasks/status payload (server -> client push). */
export function taskStatusNotification(record: Parameters<typeof toWireTask>[0]): {
  method: "notifications/tasks/status";
  params: McpTaskWire;
} {
  return { method: "notifications/tasks/status", params: toWireTask(record) };
}
