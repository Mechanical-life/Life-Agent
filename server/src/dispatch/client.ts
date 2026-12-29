// A2A 出站客户端（T-31 F5 / D4-1 第二片）：远程 Card 发现 →
// 远端 descriptor 视图 → 以同一 DispatchOrder/DispatchTaskExecutor
// 形状派发。A2A 只是执行口的一个 transport 实现，不另立语义。
// 安全纪律：
// - 远端 skill 陈述一律按不可信数据对待：签名只证明发布者、
//   不证明陈述真实；descriptor 视图带 untrusted 标记，远端回的
//   文本产物在读出面经 wrapUntrusted 包裹（F9/D14 同源纪律）；
// - 信任按治理旋钮 a2aTrust：signed-only＝卡无可验签名直接拒
//   派；warn-unsigned＝放行但在状态里打 signatureWarning 标记；
// - 派发单仍过本方 validateDispatchOrder，budget/timeout 口径
//   与本地分派一只尺（超时由轮询适配层兑现，见 runtime.ts）。

import { randomUUID } from "node:crypto";
import {
  validateDispatchOrder,
  type AgentCapabilityDescriptor,
  type DispatchOrder,
  type DispatchResult,
  type DispatchTaskExecutor,
  type DispatchTaskHandle,
  type DispatchTaskStatus,
} from "../kernel/loop/types.js";
import { wrapUntrusted } from "../tools/mcp.js";
import {
  verifySignedCardDocument,
  type A2aAgentCard,
  type SignedAgentCard,
} from "./card.js";

export interface RemoteA2aOptions {
  /** 远端 base URL（Card 在 /.well-known/agent-card.json、RPC 在 /a2a）。 */
  endpoint: string;
  /** 卡面地址覆盖（外部注册表路径：卡面 URL 与 RPC 地址分开登记）；缺省＝base＋/.well-known/agent-card.json。 */
  cardUrl?: string;
  /** RPC 地址覆盖（注册表路径取卡面声明、且已过 SSRF 关的地址）；缺省＝base＋/a2a。 */
  rpcUrl?: string;
  /**
   * 调用对方所需的 Bearer 令牌（注册表路径按 authRef 从保险库
   * 现解，只活在本执行器内存）。纪律：只进 Authorization 头——
   * 不进日志、不进事件、不进任务消息与错误文案；无此项＝无令
   * 牌调用，对方回 401 即如实失败（fetchJson 的错误只带状态码）。
   */
  bearerToken?: string;
  /** 对端签名验证公钥（PEM）；signed-only 时必填。 */
  publicKeyPem?: string;
  a2aTrust: "signed-only" | "warn-unsigned";
  fetchImpl?: typeof fetch;
}

export interface RemoteDescriptorView {
  descriptor: AgentCapabilityDescriptor;
  /** 恒真：远端陈述不可信，消费方不许当自方能力用。 */
  untrusted: true;
  signatureVerified: boolean;
}

type FetchLike = typeof fetch;

async function fetchJson(
  fetchImpl: FetchLike,
  url: string,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(url, init);
  if (!response.ok) throw new Error(`A2A request to ${url} failed with HTTP ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

/** 拉远端 Card 并（按姿态）验签，产出不可信 descriptor 视图。 */
export async function discoverRemoteAgent(options: RemoteA2aOptions): Promise<RemoteDescriptorView> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = options.endpoint.replace(/\/$/, "");
  const document = (await fetchJson(
    fetchImpl,
    options.cardUrl ?? `${base}/.well-known/agent-card.json`,
  )) as unknown as SignedAgentCard;
  let card: A2aAgentCard | undefined;
  let signatureVerified = false;
  if (document.signatures?.length && options.publicKeyPem) {
    card = verifySignedCardDocument(document, options.publicKeyPem);
    signatureVerified = card !== undefined;
  }
  if (!card) {
    if (options.a2aTrust === "signed-only") {
      throw new Error(
        "remote agent card has no verifiable signature (signed-only A2A trust posture refuses it)",
      );
    }
    const { signatures: _ignored, ...unsigned } = document;
    card = unsigned as A2aAgentCard;
  }
  const descriptor: AgentCapabilityDescriptor = {
    botId: `remote:${new URL(base).host}:${card.name}`,
    name: card.name,
    ...(card.description ? { description: card.description } : {}),
    skills: card.skills.map((skill) => ({
      id: skill.id,
      name: skill.name,
      ...(skill.description ? { description: skill.description } : {}),
      inputModes: skill.inputModes,
      outputModes: skill.outputModes,
    })),
  };
  return { descriptor, untrusted: true, signatureVerified };
}

/**
 * 远端结果正文的入境上限（1.8.23 结果正文修复批）：内部委派的
 * summary 没有上限机制（teamRunner 直取子 run 的 finalText）——
 * 但内部正文受我方模型输出天然约束，远端正文不受任何约束，
 * 病态/恶意对端可回任意长文本。此处沿用工具输出整形的既有尺
 * DEFAULT_MAX_CHARS（tools/output.ts，8000）：进模型上下文的
 * 工具文本本就以此为界，外部正文不例外。超限截断并在正文内
 * 明示标记（与整形面的 truncated 标记同纪律），不静默丢尾。
 * 只管 status.message 这一条正文通道（summary/error/inputPrompt
 * 同源于它）；artifacts 引用通道维持既有行为不在此批动。
 */
export const REMOTE_RESULT_TEXT_MAX_CHARS = 8000;

const WIRE_STATE: Record<string, DispatchTaskStatus["state"]> = {
  TASK_STATE_SUBMITTED: "submitted",
  TASK_STATE_WORKING: "working",
  TASK_STATE_INPUT_REQUIRED: "input-required",
  // 对方等它自己所有者的审批/授权：与普通补入同为非终局等待态，
  // 但补入通道解不了它——toStatus 里另置 waitingOn 归因，呈现面
  // 据此说明（审批回对方自己的卡，本方不代批、不回传凭据）。
  TASK_STATE_AUTH_REQUIRED: "input-required",
  TASK_STATE_COMPLETED: "completed",
  TASK_STATE_FAILED: "failed",
  TASK_STATE_CANCELED: "canceled",
  TASK_STATE_REJECTED: "rejected",
};

/**
 * SendMessage 的 result 解包（T-215 第三方互通实测）：A2A 1.0 规
 * 范里 SendMessage 的返回值是 oneof——{ task } 或 { message }
 * （官方 @a2a-js/sdk 服务器实测即此形状）；宽容实现与我方旧服
 * 务器直接回裸 task。三种都收：
 * - { task } → 任务本体；
 * - { message } → 对方没建任务、直接回了一条消息：合成为已完成
 *   状态（正文即该消息），由执行器缓存，getStatus 命中缓存不
 *   再出网（远端根本没有这个任务号可查）；
 * - 裸 task → 原样。
 */
function unwrapSendMessageResult(
  result: Record<string, unknown>,
): { task: Record<string, unknown>; messageOnly?: Record<string, unknown> } {
  const wrappedTask = result.task as Record<string, unknown> | undefined;
  if (wrappedTask && typeof wrappedTask === "object") return { task: wrappedTask };
  const message = result.message as Record<string, unknown> | undefined;
  if (message && typeof message === "object" && !result.id) {
    const syntheticId = `msg:${typeof message.messageId === "string" ? message.messageId : randomUUID()}`;
    return {
      task: {
        id: syntheticId,
        status: { state: "TASK_STATE_COMPLETED", message },
        artifacts: [],
      },
      messageOnly: message,
    };
  }
  return { task: result };
}

/** GetTask/CancelTask 的 result：规范服务器回裸 task；个别实现包一层 { task }，同样两收。 */
function unwrapTaskResult(result: Record<string, unknown>): Record<string, unknown> {
  const wrappedTask = result.task as Record<string, unknown> | undefined;
  if (wrappedTask && typeof wrappedTask === "object" && !result.id) return wrappedTask;
  return result;
}

/** 远端执行口：以 JSON-RPC 三方法实现 DispatchTaskExecutor。 */
export class RemoteA2aExecutor implements DispatchTaskExecutor {
  private readonly fetchImpl: FetchLike;
  private readonly base: string;
  private readonly orders = new Map<string, string>();
  /** message-only 回复合成的终局状态缓存（见 unwrapSendMessageResult）。 */
  private readonly messageOnlyResults = new Map<string, DispatchTaskStatus>();
  signatureWarning = false;

  constructor(private readonly options: RemoteA2aOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.base = options.endpoint.replace(/\/$/, "");
  }

  /** 派发前发现一次：验签口径在此兑现（signed-only 无签名不许派）。 */
  async warmup(): Promise<RemoteDescriptorView> {
    const view = await discoverRemoteAgent(this.options);
    this.signatureWarning = !view.signatureVerified;
    return view;
  }

  private async rpc(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const body = await fetchJson(this.fetchImpl, this.options.rpcUrl ?? `${this.base}/a2a`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "A2A-Version": "1.0",
        ...(this.options.bearerToken
          ? { authorization: `Bearer ${this.options.bearerToken}` }
          : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: `rpc-${Date.now()}`, method, params }),
    });
    if (body.error) {
      const error = body.error as { code?: number; message?: string };
      throw new Error(`A2A ${method} failed (${error.code}): ${error.message}`);
    }
    return body.result as Record<string, unknown>;
  }

  private toStatus(task: Record<string, unknown>): DispatchTaskStatus {
    const taskId = String(task.id ?? "");
    const status = (task.status ?? {}) as Record<string, unknown>;
    const wireState = String(status.state ?? "");
    const state = WIRE_STATE[wireState] ?? "failed";
    const artifacts = Array.isArray(task.artifacts) ? task.artifacts : [];
    const outputRefs = artifacts.map((artifact) => {
      const parts = (artifact as Record<string, unknown>).parts as { text?: string }[] | undefined;
      const text = parts?.map((part) => part.text ?? "").join("") ?? "";
      // 远端文本产物是不可信数据：读出面经统一信封包裹后再交消费方。
      return wrapUntrusted("a2a-remote", text);
    });
    // status.message 的文本＝对方的人话通道（失败原因/等待说明/
    // 收尾正文）：同样是不可信数据，进任何呈现槽前先包裹。
    const messageParts = (status.message as Record<string, unknown> | undefined)?.parts as
      | { text?: string }[]
      | undefined;
    const messageText = messageParts?.map((part) => part.text ?? "").join("") ?? "";
    const cappedMessageText =
      messageText.length > REMOTE_RESULT_TEXT_MAX_CHARS
        ? messageText.slice(0, REMOTE_RESULT_TEXT_MAX_CHARS) +
          `\n[truncated: remote result text exceeded ${REMOTE_RESULT_TEXT_MAX_CHARS} chars]`
        : messageText;
    const wrappedMessage = cappedMessageText ? wrapUntrusted("a2a-remote", cappedMessageText) : undefined;
    const result: DispatchResult | undefined =
      state === "completed" || state === "failed" || state === "canceled" || state === "rejected"
        ? {
            orderId: this.orders.get(taskId) ?? taskId,
            status: state,
            outputRefs,
            // 完成时的收尾正文（对方把答复放 status.message 时）：
            // 与本地结果的 summary 同槽回注，产物仍走 outputRefs。
            ...(state === "completed" && wrappedMessage ? { summary: wrappedMessage } : {}),
            // 失败原因如实带回（此前只剩状态字、原因被丢弃）：
            // 委派方拿到的是对方原话（已包裹），不是本方编的安慰话。
            ...(state !== "completed" && wrappedMessage ? { error: wrappedMessage } : {}),
            ...(task.usage
              ? { usage: task.usage as NonNullable<DispatchResult["usage"]> }
              : {}),
          }
        : undefined;
    return {
      taskId,
      orderId: this.orders.get(taskId) ?? taskId,
      state,
      ...(state === "input-required"
        ? {
            ...(wrappedMessage ? { inputPrompt: wrappedMessage } : {}),
            // AUTH_REQUIRED 的等待发生在对方所有者的审批面：本方
            // provideInput 解不了它，归因打标供呈现面如实说明。
            ...(wireState === "TASK_STATE_AUTH_REQUIRED"
              ? { waitingOn: "remote-approval" as const }
              : {}),
          }
        : {}),
      ...(result ? { result } : {}),
    };
  }

  async submit(order: DispatchOrder): Promise<DispatchTaskHandle> {
    const verdict = validateDispatchOrder(order);
    if (!verdict.ok) {
      throw new Error(`dispatch order failed validation: ${verdict.issues.join("; ")}`);
    }
    // A2A 1.0 线形（T-215 第三方互通实测修正）：Message 必须带
    // messageId 与 role——官方 SDK 服务器缺 messageId 直接回
    // -32602 拒收（此前我方只发 { parts }，对规范严格的第三方端
    // 点根本派不出去）。parts 用 1.0 规范形状（文本 part＝
    // { text }，文件 part＝{ raw: base64, mediaType, filename }；
    // 旧 { kind, text } 形状在 protobuf 系解析器下可能被当未知
    // 字段拒收）。configuration.blocking=false 请对方受理即回句
    // 柄（我方靠轮询跟进）；不理会此项的阻塞式服务器靠传输层
    // 长超时兜底（注册表给 RPC 通道单独配 300s，见
    // external-agents.ts）。
    const parts: Record<string, unknown>[] = [{ text: order.task }];
    for (const frame of order.frames ?? []) {
      parts.push({
        raw: frame.dataBase64,
        mediaType: frame.mediaType,
        ...(frame.name ? { filename: frame.name } : {}),
      });
    }
    const result = await this.rpc("SendMessage", {
      message: { messageId: randomUUID(), role: "ROLE_USER", parts },
      configuration: { blocking: false },
    });
    const { task, messageOnly } = unwrapSendMessageResult(result);
    const taskId = String(task.id ?? "");
    this.orders.set(taskId, order.id);
    if (messageOnly) {
      this.messageOnlyResults.set(taskId, this.toStatus(task));
    }
    return { taskId, orderId: order.id };
  }

  async getStatus(taskId: string): Promise<DispatchTaskStatus> {
    const cached = this.messageOnlyResults.get(taskId);
    if (cached) return cached;
    return this.toStatus(unwrapTaskResult(await this.rpc("GetTask", { id: taskId })));
  }

  async cancel(taskId: string): Promise<DispatchTaskStatus> {
    if (this.messageOnlyResults.has(taskId)) return this.messageOnlyResults.get(taskId)!;
    return this.toStatus(unwrapTaskResult(await this.rpc("CancelTask", { id: taskId })));
  }

  async provideInput(taskId: string, message: string): Promise<DispatchTaskStatus> {
    const result = await this.rpc("SendMessage", {
      message: {
        messageId: randomUUID(),
        role: "ROLE_USER",
        taskId,
        parts: [{ text: message }],
      },
      configuration: { blocking: false },
    });
    const { task, messageOnly } = unwrapSendMessageResult(result);
    if (messageOnly) {
      const status = this.toStatus(task);
      this.messageOnlyResults.set(String(task.id ?? taskId), status);
      return status;
    }
    return this.toStatus(task);
  }
}
