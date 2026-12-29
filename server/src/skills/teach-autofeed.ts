// Teach 舞台自动喂事件桥（T-84 施工批五）：录制开启期间，本会
// 话的浏览器工具调用自动入录——此前录制的事件只能经 faces 的
// events 端点由舞台侧手动喂入，Agent 在对话里真跑一遍流程时录
// 制是空的。本桥订既有事件流旁路缝（EventLog.subscribe，批 5
// 协议桥同款），不侵入 loop 主链：
//   · 两段提交：loop/message 里的工具调用只暂存，tool/result
//     报 ok 才真入录——被拒/失败的调用不是「做成的演示」，不
//     入录；录制在暂存与提交之间被停止的，提交时复检状态、非
//     recording 不喂（停止即断）。
//   · 对位口径（实况裁定）：管线的 callId 是管线自生成的
//     （call-<实例标签>-<计数>），与 loop/message 里模型侧的
//     工具调用 id 不同源，按 callId 对位在生产链上永远对不
//     上。loop 内工具严格顺序执行（逐个 await），同一会话的
//     tool/result 与工具调用同序到达——故按「会话 FIFO＋工
//     具名」对位：结果只消费队首同名暂存项，异名结果（未暂存
//     的非浏览器工具）原样放过。
//   · 绑定：事件 actor 的 (userId, botId) → 该对下最新一份
//     recording 态录制。stageId 是人类标签（无注册表、会话无
//     stage 概念，见 teach-recorder 设计裁定 3），不作路由键。
//   · 只有浏览器工具是舞台动作：映射表之外的工具一律忽略；
//     select 无 TeachEvent 形状、browser_login 只持凭据 ref 且
//     真凭据走保险库不可重演、观察类不是演示动作——均不入录。
//   · 密码纪律：type 调用带 sensitive 标记或目标名命中密码提
//     示（password/passwd/pwd/密码）时按密码事件入录（值永不
//     入册，与 scrubTeachEvent 的密码口径同形）；其余文本经
//     recordEvent 既有 scrub（redactSecrets＋长度封顶）。
// 桥内吞一切异常：订阅者抛错本会被 EventLog 计数且不回滚落
// 盘，这里再自吞一层，连计数都不扰——喂录是旁路，坏了不该在
// 审计面留噪音；喂入结果在录制本体上可查。

import { EventTypes, type SessionEvent } from "../kernel/events.js";
import type { EventLog } from "../kernel/event-log.js";
import type { TeachRecorder } from "./teach.js";
import { asString as str } from "../runtime/value-checks.js"; /* D131 */

/** 单会话暂存上限：与单录 200 事件同量级，超限 FIFO 淘汰最旧未决项。 */
export const TEACH_AUTOFEED_PENDING_CAP = 200;

const PASSWORD_TARGET_RE = /password|passwd|pwd|密码/i;

export interface TeachToolCallLike {
  name: string;
  arguments?: Record<string, unknown> | undefined;
}

/**
 * 工具调用 → TeachEvent 原始形状（未清洗；入册时由 recorder 的
 * scrubTeachEvent 统一清洗）。映射不中返回 null。url 上下文由
 * 调用方给（navigate 自带；act 取会话最近 URL，缺失为 ""）。
 */
export function teachEventForToolCall(
  call: TeachToolCallLike,
  context: { url?: string; now?: number } = {},
): Record<string, unknown> | null {
  const args = call.arguments ?? {};
  const at = context.now ?? Date.now();
  if (call.name === "browser_navigate") {
    const url = str(args.url);
    return url ? { kind: "navigate", url, at } : null;
  }
  if (call.name !== "browser_act") return null;
  const url = context.url ?? "";
  switch (args.kind) {
    case "click": {
      const label = str(args.name) || str(args.ref);
      return { kind: "click", url, at, ...(label ? { label } : {}) };
    }
    case "type": {
      const target = str(args.name) || str(args.ref);
      if (args.sensitive === true || PASSWORD_TARGET_RE.test(target)) {
        return { kind: "type", url, at, password: true };
      }
      return { kind: "type", url, at, text: str(args.text) };
    }
    case "press":
      return { kind: "key", url, at, key: str(args.text) };
    case "scroll":
      return {
        kind: "scroll",
        url,
        at,
        dy: typeof args.deltaY === "number" && Number.isFinite(args.deltaY) ? args.deltaY : 0,
      };
    default:
      // select 及未知 kind：无录制形状，不入录。
      return null;
  }
}

interface PendingFeed {
  /** 来源工具名（tool/result 对位键，与队首同名才消费）。 */
  tool: string;
  raw: Record<string, unknown>;
  userId: string;
  botId: string;
}

export class TeachAutoFeed {
  private readonly recorder: TeachRecorder;
  private readonly cap: number;
  /** sessionId → 该会话的暂存队列（调用顺序即入队顺序）。 */
  private readonly pending = new Map<string, PendingFeed[]>();
  private readonly sessionUrls = new Map<string, string>();

  constructor(recorder: TeachRecorder, options: { pendingCap?: number } = {}) {
    this.recorder = recorder;
    this.cap = options.pendingCap ?? TEACH_AUTOFEED_PENDING_CAP;
  }

  /** 订阅到事件日志旁路缝；返回退订函数。 */
  attach(log: EventLog): () => void {
    return log.subscribe((event) => this.handle(event));
  }

  /** 当前暂存的未决调用数（诊断/测试面）。 */
  get pendingCount(): number {
    let n = 0;
    for (const queue of this.pending.values()) n += queue.length;
    return n;
  }

  handle(event: SessionEvent): void {
    try {
      this.dispatch(event);
    } catch {
      // 旁路吞错：喂录失败不扰主链（设计裁定 6）。
    }
  }

  private activeRecording(userId: string, botId: string) {
    // listForUser 新→旧序：[0] 即该 (user,bot) 下最新一份。
    return this.recorder.listForUser(userId, { botId, status: "recording" })[0];
  }

  private dispatch(event: SessionEvent): void {
    const data = (event.data ?? {}) as Record<string, unknown>;
    if (event.type === EventTypes.BrowserActivity) {
      const content = data.content as { url?: unknown } | undefined;
      if (content && typeof content.url === "string" && content.url) {
        this.sessionUrls.set(event.sessionId, content.url);
      }
      return;
    }
    if (event.type === EventTypes.LoopMessage) {
      if (data.role !== "assistant" || !Array.isArray(data.toolCalls)) return;
      const userId = event.actor?.userId ?? "web";
      const botId = event.actor?.botId ?? "web";
      // 起始边界：暂存那一刻没有进行中的录制，这一轮的调用与
      // 录制无关，不暂存（防录制中途开启时把先于录制的调用补喂）。
      if (!this.activeRecording(userId, botId)) return;
      const queue = this.pending.get(event.sessionId) ?? [];
      this.pending.set(event.sessionId, queue);
      for (const rawCall of data.toolCalls as TeachToolCallLike[]) {
        if (!rawCall || typeof rawCall.name !== "string") continue;
        if (rawCall.name === "browser_navigate") {
          const url = str(rawCall.arguments?.url);
          if (url) this.sessionUrls.set(event.sessionId, url);
        }
        const mapped = teachEventForToolCall(rawCall, {
          url: this.sessionUrls.get(event.sessionId) ?? "",
          now: event.time,
        });
        if (!mapped) continue;
        queue.push({ tool: rawCall.name, raw: mapped, userId, botId });
        while (queue.length > this.cap) queue.shift();
      }
      return;
    }
    if (event.type === EventTypes.ToolResult) {
      const queue = this.pending.get(event.sessionId);
      if (!queue?.length) return;
      const head = queue[0] as PendingFeed;
      // 只消费队首同名项：异名结果属于未暂存的调用（非浏览器
      // 工具或录制开启前发出的调用），与队首无关，原样放过。
      if (head.tool !== data.tool) return;
      queue.shift();
      if (data.status !== "ok") return;
      // 提交时复检：录制已停止（或已换新一份）→ 只喂当前仍在
      // 录的那一份；当时那份已停就不喂（停止即断）。
      const recording = this.activeRecording(head.userId, head.botId);
      if (!recording) return;
      this.recorder.recordEvent(recording.id, head.raw);
      return;
    }
    if (event.type === EventTypes.LoopFinished) {
      this.pending.delete(event.sessionId);
    }
  }
}
