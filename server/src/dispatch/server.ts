// A2A 入站 JSON-RPC 面（T-31 F5 / D4-1 第一片；A2A P2 补全）：
// 四个方法（SendMessage / GetTask / CancelTask / ListTasks）＋
// Card 端点。纯函数面（请求文本进、响应对象出），HTTP 挂载由
// 装配层完成（框架既有 HTTP 面同 shape）——端点缺省关、装配
// 显式开启。
// 纪律：
// - A2A-Version 头缺失按 0.3 兼容对待（受理、形状按本方 1.0 回，
//   版本登记入账）；
// - 错误码：标准 -32601（方法不存在）/-32602（参数不合）/
//   -32600（请求不合），协议专属占用 -32001 起（任务不存在/
//   不可取消/带内凭据拒绝）；
// - 带内凭据与 AUTH_REQUIRED 是两回事（P2 同步修订，原注释
//   「AUTH_REQUIRED 不实现」只对前者成立）：消息携带凭据仍落
//   REJECTED 并明示凭据走带外（保险库）配置——绝不收带内凭据；
//   而 AUTH_REQUIRED 线态自 P2 起实现为**投影**：子 run 在我方
//   hub 里等主人审批/补入时，读面把内部 working 态投影为
//   AUTH_REQUIRED / INPUT_REQUIRED（见 deps.waitingProjection），
//   内部状态机不长第八态、不许外部凭据解锁——解锁只发生在我方
//   审批面，未决期间同投影、不闪烁；到点自解（超时算拒绝）后
//   子 run 收到 denied 自行收尾，任务随之进入终局、不再挂起；
// - 入站发起方是不可信 actor：运行时 origin 标注 remote-a2a，
//   其触发的工具调用照常过审批（runner 面纪律，见 runtime.ts）。

import { randomUUID } from "node:crypto";
import {
  validateDispatchFrames,
  type DispatchFrame,
  type DispatchOrder,
  type DispatchTaskExecutor,
  type DispatchTaskStatus,
} from "../kernel/loop/types.js";
import {
  buildAgentCard,
  signedCardDocument,
  type A2aAgentCard,
  type A2aCardConfig,
  type SignedAgentCard,
} from "./card.js";
import { DispatchTaskNotFoundError } from "./runtime.js";
import {
  isDeductionRole,
  sanitizeDeductionBudget,
  type DeductionBudget,
  type DeductionRole,
} from "../kernel/loop/deduction.js";
import type { AgentCapabilityDescriptor } from "../kernel/loop/types.js";
import {
  sanitizeStandingDelegationGrants,
  type StandingDelegationGrant,
} from "../kernel/composer-segments.js";

/**
 * 等待投影（A2A P2，设计 §4.3）：按任务 id 查其 run 会话在我方
 * hub 里的未决等待——approval＝有审批在等主人（AUTH_REQUIRED），
 * input＝有补入在等主人（INPUT_REQUIRED）。装配侧实现（hub 是
 * 唯一真源）；未注入＝不投影（线态只走内部状态映射）。
 */
export type A2aWaitingProjection = (
  taskId: string,
) => { kind: "approval"; summary?: string } | { kind: "input"; prompt?: string } | undefined;

export interface A2aServerDeps {
  /** 本端点服务的 bot（Card 真源与分派目标）。 */
  descriptor: AgentCapabilityDescriptor;
  cardConfig: A2aCardConfig;
  /** Card 签名密钥（bot 身份面）；governed 姿态必填，缺了 Card 端点响亮报错。 */
  signingKeyPem?: string;
  /** 治理旋钮：signed-only 时无签名密钥不许起 Card 端点。 */
  a2aTrust: "signed-only" | "warn-unsigned";
  tasks: DispatchTaskExecutor;
  /** 结构化日志（可选）：版本登记与拒绝原因入账。 */
  log?: (event: string, detail: Record<string, unknown>) => void;
  /** 消息 parts → 分派单的装配点（缺省：text parts 拼任务文本＋FilePart 递帧）。 */
  buildOrder?: (input: {
    taskId: string;
    text: string;
    targetBotId: string;
    frames: DispatchFrame[];
    /** params.metadata.deductionBudget（已校验）：托管桥按调用方档位覆写下发。 */
    deductionBudget?: DeductionBudget;
    /** params.metadata.deductionRole（已校验）：调用方给本跳的推演分工。 */
    deductionRole?: DeductionRole;
    /** params.metadata.delegationGrants（已校验）：站点桥覆写下发的常设授权快照。 */
    delegationGrants?: StandingDelegationGrant[];
  }) => DispatchOrder;
  /**
   * 本请求的鉴权主体（P2）：提交时经执行口的 submitFor 落为
   * 任务归属、ListTasks 按此过滤。归属强制（跨主体同形 404）
   * 由装配侧的任务门面执行（它持有记录真源）；本字段只负责
   * 把主体带到受理点。
   */
  subject?: string;
  /** 等待投影（P2）：见 A2aWaitingProjection。 */
  waitingProjection?: A2aWaitingProjection;
  /** 线态变迁入账钩子（P2，§4.3 变迁账）：每次 taskView 算出线态后回调。 */
  observeState?: (taskId: string, wireState: string) => void;
}

export interface JsonRpcResponse {
  status: number;
  body: Record<string, unknown>;
}

function rpcError(id: unknown, code: number, message: string): JsonRpcResponse {
  return {
    status: 200,
    body: { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
  };
}

function rpcResult(id: unknown, result: unknown): JsonRpcResponse {
  return { status: 200, body: { jsonrpc: "2.0", id: id ?? null, result } };
}

const TASK_STATE_WIRE: Record<DispatchTaskStatus["state"], string> = {
  submitted: "TASK_STATE_SUBMITTED",
  working: "TASK_STATE_WORKING",
  "input-required": "TASK_STATE_INPUT_REQUIRED",
  completed: "TASK_STATE_COMPLETED",
  failed: "TASK_STATE_FAILED",
  canceled: "TASK_STATE_CANCELED",
  rejected: "TASK_STATE_REJECTED",
};

const TERMINAL_WIRE_STATES: ReadonlySet<string> = new Set([
  "TASK_STATE_COMPLETED",
  "TASK_STATE_FAILED",
  "TASK_STATE_CANCELED",
  "TASK_STATE_REJECTED",
]);

function taskView(status: DispatchTaskStatus, deps?: A2aServerDeps): Record<string, unknown> {
  let wireState = TASK_STATE_WIRE[status.state];
  let projectionMessage: string | undefined;
  // 等待投影（§4.3）：非终局任务若其 run 在我方 hub 里等主人，
  // 线态投影为 AUTH_REQUIRED / INPUT_REQUIRED——内部状态机不
  // 变（仍是 working/input-required），投影只活在读面这一层；
  // 未决即投影（装配侧查 hub 未决集合）；自解落定后未决集合清空、
  // 投影自动消失、读面回落任务自身终局。
  if (!TERMINAL_WIRE_STATES.has(wireState) && deps?.waitingProjection) {
    const waiting = deps.waitingProjection(status.taskId);
    if (waiting?.kind === "approval") {
      wireState = "TASK_STATE_AUTH_REQUIRED";
      projectionMessage =
        (waiting.summary ? `${waiting.summary} — ` : "") +
        "this task is waiting for the owner's approval inside Bot Work. " +
        "Approval happens only in the Bot Work approval UI; no credential sent with a task can unlock it.";
    } else if (waiting?.kind === "input") {
      wireState = "TASK_STATE_INPUT_REQUIRED";
      if (waiting.prompt) projectionMessage = waiting.prompt;
    }
  }
  deps?.observeState?.(status.taskId, wireState);
  return {
    id: status.taskId,
    status: {
      state: wireState,
      ...(projectionMessage
        ? { message: { parts: [{ kind: "text", text: projectionMessage }] } }
        : // 收尾正文上线（1.8.23 结果正文修复批）：completed 的
          // result.summary 是委派的结果本体，此前本面只上线
          // outputRefs（artifacts）与 error——summary 从不上线，
          // 远端 GetTask 拿不到正文，生产实证派活方只剩一句
          // 「completed. Output refs: (none)」。status.message 是
          // 本方出站 client 既定的 summary 读槽（client.ts
          // toStatus），两面同槽对齐；失败/取消的错误正文走下面
          // 的 error 分支（既有行为不变）。
          status.state === "completed" && status.result?.summary
          ? { message: { parts: [{ kind: "text", text: status.result.summary }] } }
          : status.result?.error
            ? { message: { parts: [{ kind: "text", text: status.result.error }] } }
            : status.inputPrompt
              ? { message: { parts: [{ kind: "text", text: status.inputPrompt }] } }
              : {}),
    },
    artifacts: (status.result?.outputRefs ?? []).map((ref, index) => ({
      artifactId: `artifact-${index}`,
      parts: [{ kind: "text", text: ref }],
    })),
    ...(status.result?.usage ? { usage: status.result.usage } : {}),
  };
}

interface MessagePart {
  kind?: string;
  text?: string;
  file?: { bytes?: string; mimeType?: string; name?: string };
  /** A2A 1.0 规范形状的文件 part：{ raw: base64, mediaType, filename }（T-215 双收）。 */
  raw?: string;
  mediaType?: string;
  filename?: string;
}

/**
 * FilePart → 递帧解析（C-X01 入站）：形状/类型/大小全过
 * validateDispatchFrames 才收；任一帧不合格整单拒（-32602 在
 * 调用点），不许静默丢帧让执行方「以为对方没发图」。
 */
function parseFileParts(parts: MessagePart[]): { frames: DispatchFrame[] } | { issues: string[] } {
  const candidates: unknown[] = [];
  for (const part of parts) {
    // 旧形状（0.3 风格）：{ kind: "file", file: { bytes, mimeType, name } }
    if (part.kind === "file") {
      candidates.push({
        mediaType: part.file?.mimeType,
        dataBase64: part.file?.bytes,
        ...(typeof part.file?.name === "string" ? { name: part.file.name } : {}),
      });
      continue;
    }
    // A2A 1.0 规范形状：{ raw: base64, mediaType, filename }
    // （T-215：规范客户端——含我方新出站 client——发的是此形，
    // 只认旧形会把规范帧整单拒掉。）
    if (typeof part.raw === "string") {
      candidates.push({
        mediaType: part.mediaType,
        dataBase64: part.raw,
        ...(typeof part.filename === "string" ? { name: part.filename } : {}),
      });
    }
  }
  if (candidates.length === 0) return { frames: [] };
  const issues = validateDispatchFrames(candidates);
  if (issues.length) return { issues };
  return { frames: candidates as DispatchFrame[] };
}

/** 凭据探测：任何声明承载凭据的 part/auth 字段——命中即 REJECTED 路径。 */
function carriesCredentials(request: Record<string, unknown>): boolean {
  const params = (request.params ?? {}) as Record<string, unknown>;
  if ("auth" in params || "credentials" in params || "apiKey" in params) return true;
  const message = (params.message ?? {}) as Record<string, unknown>;
  const parts = Array.isArray(message.parts) ? (message.parts as MessagePart[]) : [];
  return parts.some((part) =>
    ["auth", "credentials", "api-key", "secret"].includes(String(part.kind ?? "")),
  );
}

/** Card 端点：返回（可能签名的）卡面。signed-only 无密钥 = 装配错误，响亮 500。 */
export function handleAgentCardRequest(deps: A2aServerDeps): { status: number; body: A2aAgentCard | SignedAgentCard | { error: string } } {
  const card = buildAgentCard(deps.descriptor, deps.cardConfig);
  if (!deps.signingKeyPem) {
    if (deps.a2aTrust === "signed-only") {
      deps.log?.("a2a/card-unsigned-refused", { reason: "signed-only posture without a signing key" });
      return {
        status: 500,
        body: { error: "agent card signing key is not configured (required by the signed-only A2A trust posture)" },
      };
    }
    deps.log?.("a2a/card-unsigned-served", { reason: "warn-unsigned posture" });
    return { status: 200, body: card };
  }
  return { status: 200, body: signedCardDocument(card, deps.signingKeyPem) };
}

/** JSON-RPC 入口：解析请求文本并分派四方法。 */
export async function handleA2aJsonRpc(
  rawBody: string,
  headers: Record<string, string | undefined>,
  deps: A2aServerDeps,
): Promise<JsonRpcResponse> {
  let request: Record<string, unknown>;
  try {
    request = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return rpcError(null, -32700, "request body is not valid JSON");
  }
  const id = request.id;
  const version = headers["a2a-version"] ?? headers["A2A-Version"];
  if (version === undefined) {
    deps.log?.("a2a/version-defaulted", { assumed: "0.3", method: String(request.method ?? "") });
  }
  const method = String(request.method ?? "");
  const params = (request.params ?? {}) as Record<string, unknown>;

  switch (method) {
    case "SendMessage": {
      // A2A 1.0 线形（T-215）：显式 1.0 的 SendMessage result 是
      // oneof 包装 { task }（官方 SDK 客户端按此解包）；缺省
      // 0.3 口径保持裸 task 不动。GetTask/CancelTask 两面实测
      // 均为裸 task，不包装。
      const wrapSendResult = (view: Record<string, unknown>): Record<string, unknown> =>
        version === "1.0" ? { task: view } : view;
      if (carriesCredentials(request)) {
        deps.log?.("a2a/auth-required-refused", { reason: "in-band credentials are never accepted" });
        return rpcResult(id, wrapSendResult({
          id: "rejected-in-band-credentials",
          status: {
            state: "TASK_STATE_REJECTED",
            message: {
              parts: [
                {
                  kind: "text",
                  text: "In-band credentials are rejected: credentials must be configured out-of-band (vault), never inside task messages. (A task in TASK_STATE_AUTH_REQUIRED is a different thing: it waits for the owner's approval inside Bot Work, which no message content can substitute.)",
                },
              ],
            },
          },
        }));
      }
      const message = (params.message ?? {}) as Record<string, unknown>;
      const parts = Array.isArray(message.parts) ? (message.parts as MessagePart[]) : [];
      const text = parts
        .filter((part) => part.kind === "text" || part.kind === undefined)
        .map((part) => part.text ?? "")
        .join("\n");
      const continuationTaskId = typeof message.taskId === "string" ? message.taskId : undefined;
      if (continuationTaskId && deps.tasks.provideInput) {
        try {
          const status = await deps.tasks.provideInput(continuationTaskId, text);
          return rpcResult(id, wrapSendResult(taskView(status, deps)));
        } catch (error) {
          if (error instanceof DispatchTaskNotFoundError) {
            return rpcError(id, -32001, error.message);
          }
          throw error;
        }
      }
      // C-X01：FilePart 递帧解析——不合格整单 -32602，不静默丢帧。
      // （续聊 provideInput 路径不收帧：补入消息只有文本口径。）
      const parsedFrames = parseFileParts(parts);
      if ("issues" in parsedFrames) {
        deps.log?.("a2a/file-parts-rejected", { issues: parsedFrames.issues });
        return rpcError(id, -32602, `invalid file part(s): ${parsedFrames.issues.join("; ")}`);
      }
      const frames = parsedFrames.frames;
      // 推演预算/角色（T-234 D5）：params.metadata 携带——托管面
      // 由站点桥按调用方档位覆写 deductionBudget（调用方自报不
      // 生效，覆写在站点侧）；直连框架面（自托管/桥 bearer）按
      // 受理面自报口径。非法形状响亮 -32602，不静默降级缺省。
      const metadata = (params.metadata ?? {}) as Record<string, unknown>;
      let deductionBudget: DeductionBudget | undefined;
      if (metadata.deductionBudget !== undefined) {
        deductionBudget = sanitizeDeductionBudget(metadata.deductionBudget);
        if (!deductionBudget) {
          return rpcError(id, -32602, "invalid params.metadata.deductionBudget");
        }
      }
      // 常设委派授权（loopfix12）：params.metadata.delegationGrants
      // ——托管面由站点桥按主人设置覆写下发（自有 bot 才带、跨账号
      // 剥除，调用方自报不生效，覆写在站点侧）；直连框架面按受理
      // 面自报口径，与 deductionBudget 同纪律。非法形状响亮
      // -32602，不静默当无授权（静默会让档三悄悄失效难查）。
      let delegationGrants: StandingDelegationGrant[] | undefined;
      if (metadata.delegationGrants !== undefined) {
        delegationGrants = sanitizeStandingDelegationGrants(metadata.delegationGrants);
        if (!delegationGrants) {
          return rpcError(id, -32602, "invalid params.metadata.delegationGrants");
        }
      }
      let deductionRole: DeductionRole | undefined;
      if (metadata.deductionRole !== undefined) {
        if (!isDeductionRole(metadata.deductionRole)) {
          return rpcError(
            id,
            -32602,
            'params.metadata.deductionRole must be "candidate", "falsify" or "blind-score"',
          );
        }
        deductionRole = metadata.deductionRole;
      }
      const order = deps.buildOrder
        ? deps.buildOrder({
            taskId: "",
            text,
            targetBotId: deps.descriptor.botId,
            frames,
            ...(deductionBudget ? { deductionBudget } : {}),
            ...(deductionRole ? { deductionRole } : {}),
            ...(delegationGrants ? { delegationGrants } : {}),
          })
        : ({
            id: `order-${randomUUID()}`,
            targetBotId: deps.descriptor.botId,
            task: text,
            inputRefs: [],
            acceptance: [],
            budget: {},
            ...(frames.length ? { frames } : {}),
            ...(deductionBudget ? { deductionBudget } : {}),
            ...(deductionRole ? { deductionRole } : {}),
            ...(delegationGrants ? { delegationGrants } : {}),
          } satisfies DispatchOrder);
      // 归属主体随单落账（执行口支持 submitFor 时）：任务归属＝
      // 本请求鉴权主体，ListTasks 与跨主体不可见都以此为据。
      const submitter = deps.tasks as DispatchTaskExecutor & {
        submitFor?: (order: DispatchOrder, subject?: string) => Promise<{ taskId: string; orderId: string }>;
      };
      const handle = submitter.submitFor
        ? await submitter.submitFor(order, deps.subject)
        : await deps.tasks.submit(order);
      const status = await deps.tasks.getStatus(handle.taskId);
      return rpcResult(id, wrapSendResult(taskView(status, deps)));
    }
    case "GetTask": {
      const taskId = typeof params.id === "string" ? params.id : "";
      if (!taskId) return rpcError(id, -32602, "GetTask requires params.id");
      try {
        return rpcResult(id, taskView(await deps.tasks.getStatus(taskId), deps));
      } catch (error) {
        if (error instanceof DispatchTaskNotFoundError) return rpcError(id, -32001, error.message);
        throw error;
      }
    }
    case "CancelTask": {
      const taskId = typeof params.id === "string" ? params.id : "";
      if (!taskId) return rpcError(id, -32602, "CancelTask requires params.id");
      try {
        return rpcResult(id, taskView(await deps.tasks.cancel(taskId), deps));
      } catch (error) {
        if (error instanceof DispatchTaskNotFoundError) return rpcError(id, -32001, error.message);
        throw error;
      }
    }
    case "ListTasks": {
      // §4.4：一期裁定「只有轮询」时未做列表，P2 补齐——只列
      // 本请求主体自己的任务（归属在执行口/门面侧过滤，本层只
      // 负责分页形状）。执行口不支持列表＝响亮报错，不假装空表。
      const lister = deps.tasks as DispatchTaskExecutor & {
        listTasks?: (
          subject: string,
          page: { limit: number; offset: number },
        ) => Promise<DispatchTaskStatus[]> | DispatchTaskStatus[];
      };
      if (!lister.listTasks) {
        return rpcError(id, -32002, "ListTasks is not available on this endpoint (task store does not support listing)");
      }
      const pageSizeRaw = typeof params.pageSize === "number" ? params.pageSize : 50;
      const pageSize = Math.min(Math.max(1, Math.floor(pageSizeRaw)), 100);
      const offsetRaw = typeof params.pageToken === "string" ? Number.parseInt(params.pageToken, 10) : 0;
      const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;
      // 多取一条判是否还有下一页（nextPageToken＝下一页 offset）。
      const rows = await lister.listTasks(deps.subject ?? "", { limit: pageSize + 1, offset });
      const page = rows.slice(0, pageSize);
      return rpcResult(id, {
        tasks: page.map((status) => taskView(status, deps)),
        ...(rows.length > pageSize ? { nextPageToken: String(offset + pageSize) } : {}),
      });
    }
    default:
      return rpcError(id, -32601, `method not found: ${method}`);
  }
}
