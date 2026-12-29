// 异构复核注记（T-84 第二波批十七，W2-17 / P-马07）：第二模型当审
// 查员的机制面——注记存储、盲审提示词、回包解析与形式校验。判定
// 「什么算审查类任务」不在本模块：资格只认 loop/behavior-applied
// 事件账里的 reviewTask（W2-05 判定、run 开始落账），本模块不重判。
// 纪律：形式不合格的回包不落任何记录（不许存成「已复核」）；注记
// 是事后注记，永不改写 run 的终局与账面。
import { sha256Hex } from "../runtime/sha256-hex.js"; /* D142 */
import { prettyJson } from "../runtime/pretty-json.js"; /* D197 */
import { indexOfOpenBrace } from "../runtime/index-of-open-brace.js"; /* D303 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type ReviewVerdict = "sound" | "concerns" | "unsound";

export interface ReviewObjection {
  point: string;
  /** 证据：任务/终答的短引文或具体事实字段——无证据的反对不成立。 */
  evidence: string;
}

export interface ReviewNoteRecord {
  id: string;
  sessionId: string;
  turnRunId: string;
  /** 被审 run 的模型（事件账优先、装配回落，端点判定后传入）。 */
  runModel: string;
  reviewerModel: string;
  /** 同 vendor 不同模型：允许但披露（异构性打折须可见）。 */
  sameVendor: boolean;
  verdict: ReviewVerdict;
  objections: ReviewObjection[];
  /** verdict=sound 时必填：逐项写明查了什么——空口同意不成立。 */
  checked: string[];
  note: string;
  /** 审查输入的 sha256：审计可对位「审了什么」，正文不随注记存。 */
  inputHash: string;
  templateVersion: number;
  at: number;
}

/** 盲审提示词模板版本（升版走常量变更＋测试钉，不许运行时漂移）。 */
export const REVIEW_NOTE_TEMPLATE_VERSION = 1;

const REVIEW_SYSTEM =
  "You are an independent reviewer examining another model's finished work. " +
  "You did not produce this answer and you have not seen any prior reviews of it. " +
  "Your job is adversarial verification, not encouragement: look for what is wrong, " +
  "unsupported, incomplete, or inconsistent with the task and the recorded facts. " +
  "Lead with the strongest objection you can substantiate. Every objection must carry " +
  "evidence: a short quote from the task or the answer, or a specific recorded fact " +
  "(status, reason code, counts, cost figures). An objection without evidence does not count. " +
  "If you find no substantiated defect, your verdict is \"sound\" and you must list, item by item, " +
  "exactly what you checked — a bare agreement is not a review. " +
  "Answer with a JSON object only: " +
  '{"verdict":"sound"|"concerns"|"unsound","objections":[{"point":"...","evidence":"..."}],' +
  '"checked":["..."],"note":"<one short summary paragraph>"}. No prose outside the JSON.';

export interface ReviewPromptInput {
  taskText: string;
  finalText: string;
  /** 终局事实（结构化文本行）：状态/原因码/清单计数/预算偏差/用量。 */
  factsText: string;
}

/** 组装盲审输入（纯函数）：只含任务、终答与终局事实——不含既往
 * 注记、不含任何评价性信息（盲审的输入面钉死在此）。 */
export function buildReviewPrompt(input: ReviewPromptInput): string {
  return [
    REVIEW_SYSTEM,
    "",
    "--- task",
    input.taskText,
    "--- final answer",
    input.finalText,
    "--- recorded facts",
    input.factsText,
  ].join("\n");
}

export function reviewInputHash(prompt: string): string {
  return sha256Hex(prompt); /* D142: body in runtime/sha256-hex.ts */
}

export class ReviewReplyError extends Error {
  readonly code: "review-unparseable" | "review-form-invalid";
  constructor(code: "review-unparseable" | "review-form-invalid", message: string) {
    super(message);
    this.name = "ReviewReplyError";
    this.code = code;
  }
}

/**
 * 解析＋形式校验（纯函数）：容忍 ```json 围栏与前后杂文（与
 * prefilter-judge 同先例），其余判不可解析。形式门：verdict 合
 * 法；非 sound 必须 ≥1 条带证据的反对；sound 必须 ≥1 条 checked。
 * 不合格抛 ReviewReplyError——调用方不许落任何记录。
 */
export function parseReviewReply(reply: string): {
  verdict: ReviewVerdict;
  objections: ReviewObjection[];
  checked: string[];
  note: string;
} {
  const start = indexOfOpenBrace(reply, "{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new ReviewReplyError("review-unparseable", "reviewer reply contains no JSON object");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply.slice(start, end + 1));
  } catch {
    throw new ReviewReplyError("review-unparseable", "reviewer reply is not valid JSON");
  }
  const obj = (parsed ?? {}) as Record<string, unknown>;
  const verdict = obj.verdict;
  if (verdict !== "sound" && verdict !== "concerns" && verdict !== "unsound") {
    throw new ReviewReplyError("review-form-invalid", "verdict must be sound|concerns|unsound");
  }
  const objections: ReviewObjection[] = [];
  if (Array.isArray(obj.objections)) {
    for (const raw of obj.objections) {
      const item = (raw ?? {}) as Record<string, unknown>;
      const point = typeof item.point === "string" ? item.point.trim() : "";
      const evidence = typeof item.evidence === "string" ? item.evidence.trim() : "";
      if (point && evidence) objections.push({ point, evidence });
    }
  }
  const checked: string[] = [];
  if (Array.isArray(obj.checked)) {
    for (const raw of obj.checked) {
      if (typeof raw === "string" && raw.trim()) checked.push(raw.trim());
    }
  }
  if (verdict !== "sound" && objections.length === 0) {
    throw new ReviewReplyError(
      "review-form-invalid",
      `verdict "${verdict}" requires at least one objection with evidence`,
    );
  }
  if (verdict === "sound" && checked.length === 0) {
    throw new ReviewReplyError(
      "review-form-invalid",
      "verdict \"sound\" requires a non-empty checked list (what was verified, item by item)",
    );
  }
  return {
    verdict,
    objections,
    checked,
    note: typeof obj.note === "string" ? obj.note.trim() : "",
  };
}

/* —— 存储：单文件 JSON，坏表响亮抛错（与 PromptVersionStore 同纪律） —— */

interface ReviewNoteFile {
  version: 1;
  notes: ReviewNoteRecord[];
}

export class ReviewNoteStore {
  private readonly path: string;
  private notes: ReviewNoteRecord[] = [];

  constructor(path: string) {
    this.path = path;
    if (existsSync(path)) {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
      const file = (parsed ?? {}) as Partial<ReviewNoteFile>;
      if (file.version !== 1 || !Array.isArray(file.notes)) {
        throw new Error(`ReviewNoteStore: stored file at ${path} is invalid (version/notes shape)`);
      }
      for (const raw of file.notes) {
        const note = raw as ReviewNoteRecord;
        if (
          typeof note?.id !== "string" ||
          typeof note?.sessionId !== "string" ||
          typeof note?.turnRunId !== "string" ||
          typeof note?.verdict !== "string"
        ) {
          throw new Error(`ReviewNoteStore: stored note in ${path} is invalid (id/session/turn/verdict)`);
        }
      }
      this.notes = file.notes as ReviewNoteRecord[];
    }
  }

  private persist(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const file: ReviewNoteFile = { version: 1, notes: this.notes };
    writeFileSync(this.path, prettyJson(file) + "\n", "utf8");
  }

  add(note: ReviewNoteRecord): ReviewNoteRecord {
    this.notes.push(note);
    this.persist();
    return note;
  }

  get(id: string): ReviewNoteRecord | undefined {
    return this.notes.find((note) => note.id === id);
  }

  listFor(sessionId: string, turnRunId: string): ReviewNoteRecord[] {
    return this.notes.filter((note) => note.sessionId === sessionId && note.turnRunId === turnRunId);
  }
}

/** 审查员调用口（装配侧以网关引擎构造；与 PrefilterJudgeModelFn 同式）。 */
export type ReviewerModelFn = (prompt: string) => Promise<string>;

export interface RunReviewFace {
  readonly store: ReviewNoteStore;
  /** 审查员模型键（装配 env AF_REVIEWER_MODEL 定；异构校验的比较源）。 */
  readonly reviewerModel: string;
  /** 发起一次盲审：回审查员原始文本（解析/校验在端点侧统一做）。 */
  review(prompt: string): Promise<string>;
}
