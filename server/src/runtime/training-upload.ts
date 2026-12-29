/**
 * 训练数据上传（T-71，一方内置模块；设计正本
 * goals/agent/hidden_files/agent-conversation-training-upload-design-2026-11-12.md）。
 *
 * 裁定要点（与设计逐条对位）：
 * - 一方内置模块，不走插件系统（插件看不见会话内容，§2）；同意是
 *   设备级用户设置（training-upload.json），默认关、与网页端同意
 *   互不隶属（§3.1/§9）；关后即停：未发批次冻结为 held、在途原子
 *   批次发完、已上传不随关删除（删除走独立请求，§3.3/§3.4）。
 * - 上传永远由用户手势发起：选范围 → 本地精选/脱敏（纯函数，
 *   §6）→ 逐批确认（§5）→ 注入的传输层发送（本模块零网络代码）。
 *   定时/自动化/委托面够不着 S1，调度器零改动（§5.3/U-11）。
 * - fail-closed：总开关关＝无批次可建；传输未配置＝如实报
 *   intake-not-configured、不静默失败（U-12）；确认卡不走工具
 *   管线 ApprovalGate（上传不是工具调用，§10.1），但无裁决不发、
 *   取消留出箱，同 fail-closed 纪律。
 * - 审计走专用会话 training-upload，事件先落账、状态文件是投影
 *   （§8/M6 纪律）；样本带 provenance，consent_version 随批携带。
 */

import { sha256Hex } from "./sha256-hex.js"; /* D74 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { EventLog } from "../kernel/event-log.js";
import type { ActorRef } from "../kernel/events.js";
import { estimateTextTokens } from "../access/token-estimate.js";

export const TRAINING_UPLOAD_SESSION = "training-upload";
export const TRAINING_CONSENT_VERSION = 1;
export const TRAINING_DAILY_LIMIT = 10;
export const TRAINING_MAX_TURNS_PER_BATCH = 200;
export const TRAINING_MAX_PAYLOAD_BYTES = 1_000_000;
export const TRAINING_MAX_MANUAL_RETRIES = 3;

/* ---------------- 输入形态（客户端把会话消息归一到此形状） ---------------- */

export type TrainingTurnEnding =
  | "completed"
  | "interrupted"
  | "cancelled"
  | "circuit-breaker"
  | "failed";

export interface TrainingTurnFile {
  name: string;
  /** 沿 uploads.ts 分类：readable-text 可进正文，其余只留占位行（§6.3）。 */
  kind: "readable-text" | "active" | "executable" | "media";
  text?: string;
}

export interface TrainingTurn {
  turnId: string;
  userText: string;
  assistantText: string;
  toolCalls?: { name: string; argsText?: string; resultText?: string }[];
  files?: TrainingTurnFile[];
  ending: TrainingTurnEnding;
  /** 连续报错计数（≥3 的轮次剔除，§6.1）。 */
  errorStreak?: number;
  /** 用户在该轮后点过“有用”/肯定语（仅建议信号，§6.1）。 */
  userPraised?: boolean;
}

/* ---------------- 样本与批次 ---------------- */

export interface TrainingSample {
  turnId: string;
  user: string;
  assistant: string;
  tools?: { name: string; args?: string; result?: string }[];
  /** 圈进范围的可读文本文件正文（已过敏感扫描，§6.2/§6.3）。 */
  files?: string[];
  /** 占位行（活动格式/可执行体/媒体文件不进正文，§6.3）。 */
  filesNote?: string[];
  toxicityWeak?: boolean;
  hash: string;
}

export type TrainingBatchStatus =
  | "queued"
  | "approved"
  | "sending"
  | "sent"
  | "failed"
  | "unknown"
  | "held"
  | "dead";

export interface TrainingBatch {
  id: string;
  groupId: string;
  botId: string;
  sessionId: string;
  createdAt: number;
  samples: TrainingSample[];
  estTokens: number;
  scrubReport: { keptTurns: number; droppedTurns: number; dropReasons: Record<string, number> };
  status: TrainingBatchStatus;
  retryCount: number;
  lastError?: string;
  intakeId?: string;
  sentAt?: number;
  consentVersion: number;
}

export interface ScrubOutcome {
  kept: TrainingSample[];
  dropped: { turnId: string; reason: string }[];
  dropReasons: Record<string, number>;
}

/* ---------------- 传输（装配注入；模块本身零网络代码） ---------------- */

export interface TrainingUploadTransport {
  upload(batch: TrainingBatch): Promise<{ intakeId: string; samples: number; at: number }>;
  /** 回执丢失后的对账（§5.1 S7）：凭 batchId 查服务端是否收到。 */
  queryBatch?(batchId: string): Promise<{ received: boolean; intakeId?: string }>;
  /** 删除请求（§8.2）：服务端 7 天内执行并回执。 */
  requestDeletion?(scope: { batchId?: string; all?: boolean }): Promise<{ at: number }>;
}

export interface TrainingUploadOptions {
  statePath: string;
  log: EventLog;
  transport?: TrainingUploadTransport;
  /** 治理姿态：仅决定 FREE 下确认卡可否按 bot 记忆（§10.2/U-7），不决定模块存不存在。 */
  posture?: "governed" | "free";
  actor?: ActorRef;
  now?: () => number;
  toxicity?: { strong: string[]; weak: string[] };
  dailyLimit?: number;
}

/* ---------------- 纯函数：哈希 / MinHash / 敏感扫描 / 精选脱敏 ---------------- */

export { sha256Hex }; /* D74: body in runtime/sha256-hex.ts */

const MINHASH_SIZE = 64;

function fnv1a(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function shingles(text: string): string[] {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i + 3 <= words.length; i++) out.push(words.slice(i, i + 3).join(" "));
  if (out.length === 0 && words.length > 0) out.push(words.join(" "));
  return out;
}

/** MinHash 签名（词 3-shingle，64 维）——与 T-02 的 MinHash-LSH 同口径的本地预检版。 */
export function minhashSignature(text: string): number[] {
  const sh = shingles(text);
  const sig = new Array<number>(MINHASH_SIZE).fill(Number.MAX_SAFE_INTEGER);
  for (const s of sh) {
    for (let k = 0; k < MINHASH_SIZE; k++) {
      const v = fnv1a(s, k * 0x9e3779b1);
      if (v < (sig[k] as number)) sig[k] = v;
    }
  }
  return sig;
}

export function jaccardEstimate(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let same = 0;
  for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
  return same / a.length;
}

const SENSITIVE_PATTERNS: { category: string; re: RegExp }[] = [
  { category: "email", re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/ },
  { category: "id-card", re: /\b\d{17}[\dXx]\b|\b\d{15}\b/ },
  { category: "phone", re: /\b1[3-9]\d{9}\b|\+\d{1,3}[\s-]?\d{6,14}\b/ },
  { category: "secret-key", re: /\bsk-[A-Za-z0-9_-]{16,}|\bghp_[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { category: "secret-url", re: /[?&](token|api_key|apikey|access_token|password|secret)=[^\s&]+/i },
  { category: "secret-field", re: /\b(password|passwd|pwd|密码)\s*[:=：]\s*\S+/i },
  { category: "bearer", re: /\bBearer\s+[A-Za-z0-9._-]{16,}/ },
];

/** 命中返回类别，未命中返回 null（§6.2：PII/密钥命中整条舍弃、不改写）。 */
export function scanSensitive(text: string): string | null {
  if (!text) return null;
  for (const p of SENSITIVE_PATTERNS) if (p.re.test(text)) return p.category;
  return null;
}

const GREETING_RE =
  /^(你好|您好|hi|hello|hey|早上好|晚上好|下午好|谢谢|多谢|thanks|thank you|拜拜|再见|bye|ok|好的|嗯|哈喽)[!！。.\s]*$/i;

export function looksLikeGreeting(text: string): boolean {
  const t = (text || "").trim();
  return t.length <= 16 && GREETING_RE.test(t);
}

/** token 估算（确认卡展示用）：与全仓 U3 分段真尺同源，不再自维护一把尺。 */
export function estimateTokens(text: string): number {
  return estimateTextTokens(text);
}

/** 代码块平衡检查（本地预检；Python ast.parse 等全检在服务端复核，§7.3）。 */
export function codeBlocksBalanced(text: string): boolean {
  const blocks = text.match(/```[\s\S]*?```/g) || [];
  for (const block of blocks) {
    const stack: string[] = [];
    let quote = "";
    for (let i = 0; i < block.length; i++) {
      const ch = block[i];
      if (quote) {
        if (ch === quote && block[i - 1] !== "\\") quote = "";
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
      if (ch === "(" || ch === "[" || ch === "{") stack.push(ch);
      else if (ch === ")" || ch === "]" || ch === "}") {
        const open = stack.pop();
        if ((ch === ")" && open !== "(") || (ch === "]" && open !== "[") || (ch === "}" && open !== "{")) return false;
      }
    }
    if (stack.length > 0 || quote) return false;
  }
  return true;
}

const DEFAULT_TOXICITY_STRONG: string[] = [];
const DEFAULT_TOXICITY_WEAK: string[] = [];

/**
 * 精选＋脱敏（§6，纯函数、可重放）：用户选的轮次再过管线闸。
 * 剔除：非正常收官 / errorStreak≥3 / 纯寒暄 / PII·密钥命中（整轮）/
 * 与已上传或本批内重复（SHA 精确＋MinHash ≥0.8）。@提及剥为占位
 * （唯一允许的改写）。毒性：强命中整轮舍弃、弱命中打标（词表由
 * 装配注入实验室同份词表；缺省空表＝不误杀，服务端复核兜底）。
 */
export function selectAndScrubTurns(
  turns: TrainingTurn[],
  opts: {
    uploadedHashes?: Set<string>;
    uploadedSignatures?: number[][];
    toxicity?: { strong: string[]; weak: string[] };
  } = {},
): ScrubOutcome {
  const strong = opts.toxicity?.strong ?? DEFAULT_TOXICITY_STRONG;
  const weak = opts.toxicity?.weak ?? DEFAULT_TOXICITY_WEAK;
  const uploadedHashes = opts.uploadedHashes ?? new Set<string>();
  const uploadedSigs = opts.uploadedSignatures ?? [];
  const kept: TrainingSample[] = [];
  const dropped: { turnId: string; reason: string }[] = [];
  const dropReasons: Record<string, number> = {};
  const drop = (turnId: string, reason: string) => {
    dropped.push({ turnId, reason });
    dropReasons[reason] = (dropReasons[reason] || 0) + 1;
  };
  const batchHashes = new Set<string>();
  const batchSigs: number[][] = [];

  for (const turn of turns) {
    if (turn.ending !== "completed") { drop(turn.turnId, `ending-${turn.ending}`); continue; }
    if ((turn.errorStreak ?? 0) >= 3) { drop(turn.turnId, "error-streak"); continue; }
    // 纯寒暄：用户侧是短问候且整轮无实质内容才剔；问候后接实质
    // 回答的轮次保留（§6.1）。
    if (looksLikeGreeting(turn.userText) && (turn.userText + turn.assistantText).length <= 40) {
      drop(turn.turnId, "greeting"); continue;
    }
    // 文件先行：格式边界决定哪些文本进扫描面（§6.3）。敏感文件逐个
    // 排除（不连坐同轮的其他文件），轮次其余部分照常（§6.2 文件行）。
    const filesNote: string[] = [];
    const fileTexts: string[] = [];
    for (const f of turn.files || []) {
      if (f.kind === "readable-text" && typeof f.text === "string") {
        if (!scanSensitive(f.text)) fileTexts.push(f.text);
      } else {
        filesNote.push(`[附件：${f.name}，未收入训练样本]`);
      }
    }
    const scanParts = [
      turn.userText,
      turn.assistantText,
      ...(turn.toolCalls || []).flatMap((t) => [t.argsText || "", t.resultText || ""]),
    ];
    const sensitiveHit = scanParts.map(scanSensitive).find(Boolean);
    if (sensitiveHit) { drop(turn.turnId, `sensitive-${sensitiveHit}`); continue; }
    const allText = scanParts.join("\n");
    if (strong.some((w) => w && allText.includes(w))) { drop(turn.turnId, "toxicity-strong"); continue; }
    const toxicityWeak = weak.some((w) => w && allText.includes(w));
    // 坏代码块剔块不剔轮（§6.3）：不平衡的代码块替换为占位行，
    // 轮次其余部分照常进样本。
    const stripMentions = (t: string) => t.replace(/@[\p{L}\p{N}_-]{1,32}/gu, "@user");
    const user = stripMentions(stripUnbalancedCode(turn.userText));
    const assistant = stripMentions(stripUnbalancedCode(turn.assistantText));
    const tools = (turn.toolCalls || []).map((t) => ({
      name: t.name,
      ...(t.argsText ? { args: stripMentions(t.argsText) } : {}),
      ...(t.resultText ? { result: stripMentions(t.resultText) } : {}),
    }));
    const sampleCore = JSON.stringify({
      u: user, a: assistant, t: tools,
      f: fileTexts, n: filesNote,
    });
    const hash = sha256Hex(sampleCore);
    if (uploadedHashes.has(hash) || batchHashes.has(hash)) { drop(turn.turnId, "duplicate-exact"); continue; }
    const sig = minhashSignature(user + "\n" + assistant);
    const nearDup =
      uploadedSigs.some((s) => jaccardEstimate(sig, s) >= 0.8) ||
      batchSigs.some((s) => jaccardEstimate(sig, s) >= 0.8);
    if (nearDup) { drop(turn.turnId, "duplicate-near"); continue; }
    batchHashes.add(hash);
    batchSigs.push(sig);
    kept.push({
      turnId: turn.turnId,
      user,
      assistant,
      ...(tools.length ? { tools } : {}),
      ...(fileTexts.length ? { files: fileTexts } : {}),
      ...(filesNote.length ? { filesNote } : {}),
      ...(toxicityWeak ? { toxicityWeak: true } : {}),
      hash,
    });
  }
  return { kept, dropped, dropReasons };
}

function stripUnbalancedCode(text: string): string {
  if (codeBlocksBalanced(text)) return text;
  return text.replace(/```[\s\S]*?```/g, "[代码片段未通过格式检查，未收入训练样本]");
}

/** 自动建议的候选信号（§6.1：仅建议、不触发上传）。 */
export function suggestCandidates(
  turns: TrainingTurn[],
  uploadedHashes: Set<string> = new Set(),
): { turnId: string; reasons: string[] }[] {
  const out: { turnId: string; reasons: string[] }[] = [];
  for (const turn of turns) {
    if (turn.ending !== "completed") continue;
    const reasons: string[] = ["completed"];
    const hasCode = /```/.test(turn.assistantText) && codeBlocksBalanced(turn.assistantText);
    const hasFinalValue = /[=＝]\s*-?\d+(\.\d+)?\s*$/.test(turn.assistantText.trim());
    if (hasCode) reasons.push("verifiable-code");
    if (hasFinalValue) reasons.push("verifiable-answer");
    if (turn.userPraised) reasons.push("user-praised");
    if (reasons.length < 2) continue;
    const hash = sha256Hex(JSON.stringify({ u: turn.userText, a: turn.assistantText }));
    if (uploadedHashes.has(hash)) continue;
    out.push({ turnId: turn.turnId, reasons });
  }
  return out;
}

/* ---------------- 状态与服务 ---------------- */

interface TrainingUploadState {
  v: 1;
  enabled: boolean;
  excludedBotIds: string[];
  rememberedBotIds: string[];
  batches: TrainingBatch[];
  uploadedHashes: string[];
  uploadedSignatures: number[][];
  deletionRequests: { scope: string; at: number; transmitted: boolean }[];
}

function freshState(): TrainingUploadState {
  return {
    v: 1, enabled: false, excludedBotIds: [], rememberedBotIds: [],
    batches: [], uploadedHashes: [], uploadedSignatures: [], deletionRequests: [],
  };
}

export class TrainingUploadError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

let batchSeq = 0;

export class TrainingUploadService {
  private readonly statePath: string;
  private readonly log: EventLog;
  private readonly transport: TrainingUploadTransport | undefined;
  private readonly posture: "governed" | "free";
  private readonly actor: ActorRef;
  private readonly now: () => number;
  private readonly toxicity: { strong: string[]; weak: string[] };
  private readonly dailyLimit: number;
  private state: TrainingUploadState;

  constructor(opts: TrainingUploadOptions) {
    this.statePath = opts.statePath;
    this.log = opts.log;
    this.transport = opts.transport;
    this.posture = opts.posture ?? "governed";
    this.actor = opts.actor ?? {};
    this.now = opts.now ?? Date.now;
    this.toxicity = opts.toxicity ?? { strong: DEFAULT_TOXICITY_STRONG, weak: DEFAULT_TOXICITY_WEAK };
    this.dailyLimit = opts.dailyLimit ?? TRAINING_DAILY_LIMIT;
    this.state = this.load();
  }

  private load(): TrainingUploadState {
    try {
      if (existsSync(this.statePath)) {
        const parsed = JSON.parse(readFileSync(this.statePath, "utf8")) as TrainingUploadState;
        if (parsed && parsed.v === 1 && Array.isArray(parsed.batches)) return { ...freshState(), ...parsed };
      }
    } catch { /* 坏投影：回落空状态，事件日志仍是审计真源 */ }
    return freshState();
  }

  private persist(): void {
    mkdirSync(dirname(this.statePath), { recursive: true });
    const tmp = `${this.statePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), "utf8");
    renameSync(tmp, this.statePath);
  }

  /** 事件先落账、投影后写（M6 纪律）。 */
  private emit(type: string, data: Record<string, unknown>, botId?: string): void {
    const actor: ActorRef = { ...this.actor, ...(botId ? { botId } : {}) };
    this.log.append(TRAINING_UPLOAD_SESSION, type, data, actor, this.now());
  }

  status(): {
    enabled: boolean;
    configured: boolean;
    excludedBotIds: string[];
    rememberedBotIds: string[];
    queuedCount: number;
    failedCount: number;
    sentCount: number;
    uploadsToday: number;
    dailyLimit: number;
    pendingDeletions: number;
  } {
    const dayStart = new Date(this.now()).setHours(0, 0, 0, 0);
    return {
      enabled: this.state.enabled,
      configured: !!this.transport,
      excludedBotIds: [...this.state.excludedBotIds],
      rememberedBotIds: this.posture === "free" ? [...this.state.rememberedBotIds] : [],
      queuedCount: this.state.batches.filter((b) => b.status === "queued" || b.status === "approved" || b.status === "held").length,
      failedCount: this.state.batches.filter((b) => b.status === "failed" || b.status === "dead" || b.status === "unknown").length,
      sentCount: this.state.batches.filter((b) => b.status === "sent").length,
      uploadsToday: this.state.batches.filter((b) => b.sentAt !== undefined && b.sentAt >= dayStart).length,
      dailyLimit: this.dailyLimit,
      pendingDeletions: this.state.deletionRequests.filter((d) => !d.transmitted).length,
    };
  }

  listBatches(): TrainingBatch[] {
    return this.state.batches.map((b) => ({ ...b }));
  }

  /** 总开关（W1）：关后即停——未发批次冻结 held（不删），在途发送不掐断（原子性，U-1）。 */
  setEnabled(on: boolean): void {
    if (this.state.enabled === on) return;
    this.state.enabled = on;
    this.emit(on ? "consent/on" : "consent/off", { at: this.now(), via: "settings" });
    if (!on) {
      for (const b of this.state.batches) {
        if (b.status === "queued" || b.status === "approved") {
          b.status = "held";
          this.emit("share/held", { batchId: b.id, reason: "consent-off" }, b.botId);
        }
      }
    } else {
      for (const b of this.state.batches) if (b.status === "held") b.status = "queued";
    }
    this.persist();
  }

  setBotExcluded(botId: string, excluded: boolean): void {
    const has = this.state.excludedBotIds.includes(botId);
    if (excluded === has) return;
    this.state.excludedBotIds = excluded
      ? [...this.state.excludedBotIds, botId]
      : this.state.excludedBotIds.filter((x) => x !== botId);
    this.emit("consent/exclusions", { excludedBotIds: [...this.state.excludedBotIds] }, botId);
    this.persist();
  }

  /** FREE 姿态下清除“以后不再问”的记忆（§10.2；GOVERNED 下记忆不生效但不清，U-7）。 */
  clearRememberedBots(): void {
    this.state.rememberedBotIds = [];
    this.persist();
  }

  /**
   * S1–S4：用户点分享 → 精选/脱敏 → 生成批次（queued）。
   * 筛完为空不生成批次、当场抛错带原因（§5.1 S2/S3）。
   */
  createShare(input: { botId: string; sessionId: string; turns: TrainingTurn[] }): { groupId: string; batchIds: string[]; scrub: ScrubOutcome } {
    if (!this.state.enabled) throw new TrainingUploadError("consent-off", "training upload is off");
    if (this.state.excludedBotIds.includes(input.botId)) {
      throw new TrainingUploadError("bot-excluded", "this bot is excluded from training upload");
    }
    const scrub = selectAndScrubTurns(input.turns, {
      uploadedHashes: new Set(this.state.uploadedHashes),
      uploadedSignatures: this.state.uploadedSignatures,
      toxicity: this.toxicity,
    });
    const groupId = `tg${this.now().toString(36)}${++batchSeq}`;
    this.emit("share/selected", {
      groupId, botId: input.botId, sessionId: input.sessionId,
      turns: input.turns.length,
    }, input.botId);
    this.emit("share/scrubbed", {
      groupId, keptTurns: scrub.kept.length, droppedTurns: scrub.dropped.length,
      dropReasons: scrub.dropReasons,
    }, input.botId);
    if (scrub.kept.length === 0) {
      this.persist();
      throw new TrainingUploadError("empty-after-scrub", "no turns in the selection qualify for sharing");
    }
    // 拆批（§7.1）：≤200 轮且载荷 ≤1MB；拆分是传输层行为，一次确认覆盖全组。
    const chunks: TrainingSample[][] = [];
    let cur: TrainingSample[] = [];
    let curBytes = 0;
    for (const s of scrub.kept) {
      const bytes = Buffer.byteLength(JSON.stringify(s), "utf8");
      if (cur.length >= TRAINING_MAX_TURNS_PER_BATCH || (cur.length > 0 && curBytes + bytes > TRAINING_MAX_PAYLOAD_BYTES)) {
        chunks.push(cur); cur = []; curBytes = 0;
      }
      cur.push(s); curBytes += bytes;
    }
    if (cur.length) chunks.push(cur);
    const remembered = this.posture === "free" && this.state.rememberedBotIds.includes(input.botId);
    const batchIds: string[] = [];
    for (const chunk of chunks) {
      const batch: TrainingBatch = {
        id: `${groupId}-${batchIds.length + 1}`,
        groupId,
        botId: input.botId,
        sessionId: input.sessionId,
        createdAt: this.now(),
        samples: chunk,
        estTokens: chunk.reduce((n, s) => n + estimateTokens(s.user + s.assistant), 0),
        scrubReport: { keptTurns: scrub.kept.length, droppedTurns: scrub.dropped.length, dropReasons: scrub.dropReasons },
        status: remembered ? "approved" : "queued",
        retryCount: 0,
        consentVersion: TRAINING_CONSENT_VERSION,
      };
      this.state.batches.push(batch);
      batchIds.push(batch.id);
      if (remembered) this.emit("share/approved", { batchId: batch.id, via: "remembered" }, input.botId);
    }
    this.persist();
    return { groupId, batchIds, scrub };
  }

  private group(idOrGroup: string): TrainingBatch[] {
    const byId = this.state.batches.filter((b) => b.id === idOrGroup);
    if (byId.length) return byId;
    return this.state.batches.filter((b) => b.groupId === idOrGroup);
  }

  /** S5 取消：批次留出箱（不删、不发），落事件（§5.1）。 */
  cancel(idOrGroup: string): void {
    for (const b of this.group(idOrGroup)) {
      if (b.status === "queued" || b.status === "approved") {
        b.status = "queued";
        this.emit("share/cancelled", { batchId: b.id }, b.botId);
      }
    }
    this.persist();
  }

  /** 出箱删除（用户手动删批次；与已上传样本的删除请求是两回事，§3.4）。 */
  discard(idOrGroup: string): void {
    const targets = this.group(idOrGroup).filter((b) => b.status !== "sending" && b.status !== "sent");
    for (const b of targets) this.emit("share/discarded", { batchId: b.id }, b.botId);
    const ids = new Set(targets.map((b) => b.id));
    this.state.batches = this.state.batches.filter((b) => !ids.has(b.id));
    this.persist();
  }

  /** S5–S7：确认并发送整组（逐批原子发送）。开关关时 held 批次不动（不许先批后冻）。 */
  async confirmAndSend(idOrGroup: string, opts: { rememberBot?: boolean } = {}): Promise<TrainingBatch[]> {
    const batches = this.group(idOrGroup).filter((b) =>
      b.status === "queued" || b.status === "approved" || (b.status === "held" && this.state.enabled));
    for (const b of batches) {
      if (opts.rememberBot && this.posture === "free" && !this.state.rememberedBotIds.includes(b.botId)) {
        this.state.rememberedBotIds.push(b.botId);
      }
      if (b.status !== "approved") {
        b.status = "approved";
        this.emit("share/approved", { batchId: b.id }, b.botId);
      }
    }
    this.persist();
    const out: TrainingBatch[] = [];
    for (const b of batches) out.push(await this.sendBatch(b));
    return out;
  }

  /** 失败批次手动重试（≤3 次，§5.3；限流不计重试，U-10）。 */
  async retry(idOrGroup: string): Promise<TrainingBatch[]> {
    const out: TrainingBatch[] = [];
    for (const b of this.group(idOrGroup)) {
      if (b.status !== "failed" && b.status !== "unknown") continue;
      if (b.retryCount >= TRAINING_MAX_MANUAL_RETRIES) {
        b.status = "dead";
        this.persist();
        out.push(b);
        continue;
      }
      out.push(await this.sendBatch(b));
    }
    return out;
  }

  private async sendBatch(batch: TrainingBatch): Promise<TrainingBatch> {
    // R4：发送前复核总开关（关了就停，批次回 held）。
    if (!this.state.enabled) {
      batch.status = "held";
      this.emit("share/held", { batchId: batch.id, reason: "consent-off" }, batch.botId);
      this.persist();
      return batch;
    }
    if (!this.transport) {
      batch.lastError = "intake-not-configured";
      this.persist();
      throw new TrainingUploadError("intake-not-configured", "intake service is not configured");
    }
    // 日限（§7.1）：限流不是失败，不计重试次数（U-10）。
    const dayStart = new Date(this.now()).setHours(0, 0, 0, 0);
    const sentToday = this.state.batches.filter((b) => b.sentAt !== undefined && b.sentAt >= dayStart).length;
    if (sentToday >= this.dailyLimit) {
      batch.status = "queued";
      batch.lastError = "rate-limit";
      this.emit("share/failed", { batchId: batch.id, reason: "rate-limit", retryCount: batch.retryCount }, batch.botId);
      this.persist();
      return batch;
    }
    batch.status = "sending";
    this.persist();
    try {
      const receipt = await this.transport.upload(batch);
      batch.status = "sent";
      batch.intakeId = receipt.intakeId;
      batch.sentAt = receipt.at;
      delete batch.lastError;
      for (const s of batch.samples) {
        this.state.uploadedHashes.push(s.hash);
        this.state.uploadedSignatures.push(minhashSignature(s.user + "\n" + s.assistant));
      }
      this.emit("share/uploaded", { batchId: batch.id, intakeId: receipt.intakeId, samples: receipt.samples, at: receipt.at }, batch.botId);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "timeout" || code === "receipt-lost") {
        // 回执丢失：不按已发也不按未发，标 unknown 待对账（§5.1 S7）。
        batch.status = "unknown";
        batch.lastError = "receipt-lost";
        this.emit("share/failed", { batchId: batch.id, reason: "receipt-lost", retryCount: batch.retryCount }, batch.botId);
      } else if (code === "rate-limit" || (err as { status?: number })?.status === 429) {
        batch.status = "queued";
        batch.lastError = "rate-limit";
        this.emit("share/failed", { batchId: batch.id, reason: "rate-limit", retryCount: batch.retryCount }, batch.botId);
      } else {
        batch.status = batch.retryCount + 1 >= TRAINING_MAX_MANUAL_RETRIES ? "dead" : "failed";
        batch.retryCount += 1;
        batch.lastError = err instanceof Error ? err.message : String(err);
        this.emit("share/failed", { batchId: batch.id, reason: batch.lastError, retryCount: batch.retryCount }, batch.botId);
      }
    }
    this.persist();
    return batch;
  }

  /** S7 对账：unknown 批次凭 batchId 向服务端核对（打开出箱时调用）。 */
  async reconcileUnknown(): Promise<void> {
    if (!this.transport?.queryBatch) return;
    for (const b of this.state.batches) {
      if (b.status !== "unknown") continue;
      try {
        const q = await this.transport.queryBatch(b.id);
        if (q.received) {
          b.status = "sent";
          if (q.intakeId) b.intakeId = q.intakeId;
          b.sentAt = this.now();
          delete b.lastError;
          for (const s of b.samples) {
            if (!this.state.uploadedHashes.includes(s.hash)) this.state.uploadedHashes.push(s.hash);
            this.state.uploadedSignatures.push(minhashSignature(s.user + "\n" + s.assistant));
          }
          this.emit("share/uploaded", { batchId: b.id, intakeId: q.intakeId, samples: b.samples.length, at: b.sentAt, via: "reconcile" }, b.botId);
        } else {
          b.status = "failed";
          b.lastError = "not-received";
          this.emit("share/failed", { batchId: b.id, reason: "not-received", retryCount: b.retryCount }, b.botId);
        }
      } catch { /* 对账失败保持 unknown，下次再对 */ }
    }
    this.persist();
  }

  /**
   * 删除请求（§8.2，账号级、与开关状态无关）：落事件；有传输则
   * 发往 intake 并记回执事件；无传输时请求留档待传（pendingDeletions
   * 如实可见），不假装已删。
   */
  async requestDeletion(scope: { batchId?: string; all?: boolean }): Promise<void> {
    const label = scope.all ? "all" : (scope.batchId ?? "all");
    this.emit("share/deletion-requested", { scope: label, at: this.now() });
    let transmitted = false;
    if (this.transport?.requestDeletion) {
      const receipt = await this.transport.requestDeletion(scope);
      transmitted = true;
      this.emit("share/deleted", { batchId: label, at: receipt.at });
    }
    this.state.deletionRequests.push({ scope: label, at: this.now(), transmitted });
    this.persist();
  }
}
