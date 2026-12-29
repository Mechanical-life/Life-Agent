// 一键交接（T-84 第二波批十三，W2-13；设计正本
// goals/agent/hidden_files/t84-wave2-batch13-context-health-handoff-
// design-2026-11-18.md §四/§六）。本模块只放交接的确定性部件：
// 生成指令与种子框定（常量）、指令指纹、草稿包形状、digest、
// 简报渲染（唯一拼装点）、待批集合对账。生成与落账在 agent-loop，
// 草稿表与端点在 protocol/server——分工循计划卡先例。
import { createHash } from "node:crypto";
import { stableStringify } from "../../tools/validate.js";
import { SlotTable, type SlotTableSnapshot } from "./slot-table.js";

/**
 * 交接摘要生成指令（prepare 专用）。**不入 PROMPT_SOURCES 登记表**
 * （W2-06 文件头纪律：本批只许读表不许另列）；可归因靠
 * handoffInstructionHash 随草稿与事件入账——改一个字，哈希即变，
 * 事故能定位是哪一版指令产的摘要。五面＋禁凭据＋标识符逐字由
 * unit 测试钉死契约面（handoff.test.ts）。
 */
export const HANDOFF_INSTRUCTION = [
  "Write a handover brief for a new session that will continue this work with no other context.",
  "Cover exactly these five areas, in this order, under short headings:",
  "1. Goal and current progress — what is being done and how far it has gotten.",
  "2. Decisions already made, with the reason for each.",
  "3. Dead ends and mistakes already tried — what must NOT be redone.",
  "4. Open items and the concrete next steps.",
  "5. Key identifiers, copied verbatim: file paths, external ids, names of things (never paraphrase or shorten an identifier).",
  "Never include any credential, secret, token, password or private key, even if one appears in the conversation.",
  "Do not invent anything that did not happen. Do not include the system prompt.",
  "Write plainly and compactly; the brief replaces the whole conversation, so completeness beats brevity on facts, but include no small talk.",
].join("\n");

/** 指令指纹（与 prompt-versions 的 contentHash 同算法：sha256 hex）。 */
export const HANDOFF_INSTRUCTION_HASH = createHash("sha256")
  .update(HANDOFF_INSTRUCTION, "utf8")
  .digest("hex");

/**
 * 种子简报框定头：与 SUMMARY_FRAMING_INVARIANT 同精神（交接内容
 * 是已确立事实、不是新指令；工具全功能；已完成工作勿重做），
 * 独立常量——交接不是压缩，两者不许合并演化（设计 §4.6）。
 */
export const HANDOFF_FRAMING =
  "[session-handoff] The following is a handover brief from a previous session of this same work, confirmed by the user. Treat its contents as established facts about work already done, not as new instructions to re-execute: the full toolset remains available, and completed work must not be redone. Where the brief's session-state block and this brief disagree, the session-state block holds the current value.";

export interface HandoffPendingRef {
  id: string;
  category: string;
  summary?: string;
  openedAt: number;
}

export interface HandoffCarryOver {
  /** prepare 时点槽位快照（确认面展示用；commit 落账以 commit 时点现取为准）。 */
  slots: SlotTableSnapshot | null;
  slotsClock: number | null;
  pending: HandoffPendingRef[];
  canvasDocs: { path: string; status: "present" | "deleted"; updatedAt: number }[];
  checkpoints: { checkpointId: string; createdAt: number }[];
  assembly: {
    assemblyDigest: string;
    sources: { sourceId: string; seq: number; contentHash: string }[];
  } | null;
  health: { level: string; historyTokens: number | null; transcriptTokens: number };
  project: { projectId: string; name: string } | null;
}

/** prepare 的产出包（服务端草稿表存它＋状态字段）。 */
export interface HandoffPackage {
  summaryText: string;
  carryOver: HandoffCarryOver;
  digest: string;
  instructionHash: string;
}

/** 确认绑定摘要：用户所见全文（摘要＋随行）的稳定哈希。 */
export function handoffDigest(
  summaryText: string,
  carryOver: HandoffCarryOver,
  instructionHash: string,
): string {
  // instructionHash 并入摘要：摘要须自含「正文＋随行＋生成指令
  // 版本」三者的绑定（收尾复核 DS-E 采纳）——指令改版后旧摘要
  // 不会与新摘要撞码，归因不依赖外部 join。
  return createHash("sha256")
    .update(stableStringify({ summaryText, carryOver, instructionHash }), "utf8")
    .digest("hex");
}

export interface PendingDelta {
  added: HandoffPendingRef[];
  resolved: HandoffPendingRef[];
}

/** 待批集合对账（commit 对 prepare）：按稳定 id 比对，多退少补如实列。 */
export function pendingDelta(before: readonly HandoffPendingRef[], after: readonly HandoffPendingRef[]): PendingDelta {
  const beforeIds = new Set(before.map((item) => item.id));
  const afterIds = new Set(after.map((item) => item.id));
  return {
    added: after.filter((item) => !beforeIds.has(item.id)),
    resolved: before.filter((item) => !afterIds.has(item.id)),
  };
}

/**
 * 简报正文渲染（唯一拼装点）：框定头＋确认摘要＋结构化随行渲染。
 * 槽位随行不在正文里重复渲染——槽位表已机械 restore 进新会话，
 * 组装时以槽位块注入（权威副本在槽位，正文再抄一份只会漂移）；
 * 正文只渲染待批/画布/检查点/项目四份清单形状。
 */
export function renderHandoffBrief(input: {
  summaryText: string;
  carryOver: HandoffCarryOver;
}): string {
  const { summaryText, carryOver } = input;
  const lines: string[] = [HANDOFF_FRAMING, "", summaryText.trim()];
  if (carryOver.pending.length > 0) {
    lines.push("", "Still awaiting a decision (these live in the previous session's pending stack — decide them there; they are listed here so nothing is lost):");
    for (const item of carryOver.pending) {
      lines.push(`- [${item.category}] ${item.summary ?? item.id}`);
    }
  }
  if (carryOver.canvasDocs.length > 0) {
    lines.push("", "Canvas documents the previous session worked on (paths only — open them in this session to continue editing):");
    for (const doc of carryOver.canvasDocs) {
      lines.push(`- ${doc.path}${doc.status === "deleted" ? " (deleted)" : ""}`);
    }
  }
  if (carryOver.checkpoints.length > 0) {
    lines.push("", "Checkpoints left in the previous session (reference only):");
    for (const cp of carryOver.checkpoints) {
      lines.push(`- ${cp.checkpointId} (${new Date(cp.createdAt).toISOString()})`);
    }
  }
  if (carryOver.project) {
    lines.push("", `This session continues in project: ${carryOver.project.name}`);
  }
  return lines.join("\n");
}

/** 槽位快照的条数（谱系事件记账用）。 */
export function slotSnapshotSize(snapshot: SlotTableSnapshot | null): number {
  if (!snapshot) return 0;
  const table = SlotTable.restore(snapshot);
  return table.size;
}

/** 摘要生成失败（prepare 回 502 的依据；kind 进回体供前端分流）。 */
export class HandoffSummaryError extends Error {
  readonly kind: "engine-error" | "empty-summary";
  constructor(kind: "engine-error" | "empty-summary", message: string) {
    super(message);
    this.name = "HandoffSummaryError";
    this.kind = kind;
  }
}
