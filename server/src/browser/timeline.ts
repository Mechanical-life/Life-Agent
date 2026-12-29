// 浏览器测试时间线（审计跟进批 T-25，B2）：把一次浏览器会话的
// 步骤（打开/观察/点击输入/提取/截图/登录/关闭）记成可回放的时间
// 线数据。SA 差距表核实结论：SA 有活卡画面流与单张截图，但没有
// 「步骤串成时间线、每步可回看、失败步标红」的测试产物形态——
// 本模块补其数据面：记录器＋存储注入＋回放口径。
// 纪律（与 browser/activity 同款）：URL 入线前经 scrubUrl 打码；
// 截图只存 AttachmentRef 引用、永不存 base64 本体；失败步以
// status:"failed"＋error 字段为标红面，呈现层据此上色。

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scrubUrl } from "./activity.js";
import type { AttachmentRef } from "./attachments.js";
import type { ActKind } from "./session.js";

export type BrowserTimelineStepKind =
  | "navigate"
  | "observe"
  | "act"
  | "extract"
  | "screenshot"
  | "login"
  | "close";

export interface BrowserTimelineStep {
  /** 会话内自 1 起单调递增（回放对齐锚）。 */
  seq: number;
  /** 步骤开始时刻（epoch 毫秒）。 */
  at: number;
  /** 距时间线起点的偏移毫秒（回放节律）。 */
  offsetMs: number;
  kind: BrowserTimelineStepKind;
  /** 人话标题（如「打开 example.com」「点击 登录」）。 */
  title: string;
  status: "done" | "failed";
  durationMs?: number;
  /** 打码后的 URL（步骤发生时的页面）。 */
  url?: string;
  /** act 步骤的动作种类（click/type/…）。 */
  actKind?: ActKind;
  /** 截图引用（只有引用，没有本体）。 */
  screenshotRef?: AttachmentRef | null;
  /** 失败步的标红面：机器码＋人话信息。 */
  error?: { code?: string; message: string };
  detail?: Record<string, unknown>;
}

export interface BrowserTimelineSummary {
  total: number;
  failed: number;
  durationMs: number;
}

export interface BrowserTimeline {
  sessionId: string;
  startedAt: number;
  endedAt?: number;
  steps: BrowserTimelineStep[];
  summary: BrowserTimelineSummary;
}

/** 存储注入面：记录器只依赖此口，落盘/内存由装配决定。 */
export interface BrowserTimelineStore {
  append(sessionId: string, step: BrowserTimelineStep): void;
  list(sessionId: string): BrowserTimelineStep[];
  remove(sessionId: string): void;
}

export class InMemoryBrowserTimelineStore implements BrowserTimelineStore {
  private readonly bySession = new Map<string, BrowserTimelineStep[]>();

  append(sessionId: string, step: BrowserTimelineStep): void {
    const list = this.bySession.get(sessionId) ?? [];
    list.push(step);
    this.bySession.set(sessionId, list);
  }

  list(sessionId: string): BrowserTimelineStep[] {
    return [...(this.bySession.get(sessionId) ?? [])].sort((a, b) => a.seq - b.seq);
  }

  remove(sessionId: string): void {
    this.bySession.delete(sessionId);
  }
}

/**
 * 文件存储：每会话一个 JSONL（一行一步，追加写）。读回时坏行跳过
 * 并计数（lastReadSkipped）——与框架其余文件存储同款宽容读，不因
 * 一行损坏丢整条时间线。
 */
export class FileBrowserTimelineStore implements BrowserTimelineStore {
  private readonly dir: string;
  lastReadSkipped = 0;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  private pathFor(sessionId: string): string {
    // 会话 id 进文件名先清洗（与事件日志 assertSessionId 的保守口径一致的就地防御）。
    const safe = sessionId.replace(/[^A-Za-z0-9._-]/g, "_");
    return join(this.dir, `${safe}.timeline.jsonl`);
  }

  append(sessionId: string, step: BrowserTimelineStep): void {
    appendFileSync(this.pathFor(sessionId), `${JSON.stringify(step)}\n`, "utf8");
  }

  list(sessionId: string): BrowserTimelineStep[] {
    const path = this.pathFor(sessionId);
    if (!existsSync(path)) return [];
    const steps: BrowserTimelineStep[] = [];
    let skipped = 0;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as BrowserTimelineStep;
        if (typeof parsed.seq === "number" && typeof parsed.kind === "string") steps.push(parsed);
        else skipped++;
      } catch {
        skipped++;
      }
    }
    this.lastReadSkipped = skipped;
    return steps.sort((a, b) => a.seq - b.seq);
  }

  remove(sessionId: string): void {
    const path = this.pathFor(sessionId);
    if (existsSync(path)) writeFileSync(path, "", "utf8");
  }
}

export interface BrowserTimelineStepInput {
  kind: BrowserTimelineStepKind;
  title: string;
  status: "done" | "failed";
  at?: number;
  durationMs?: number;
  url?: string;
  actKind?: ActKind;
  screenshotRef?: AttachmentRef | null;
  error?: { code?: string; message: string };
  detail?: Record<string, unknown>;
}

/**
 * 记录器：统一赋 seq/at/offsetMs，调用方只给语义字段。
 * 一个记录器服务多个会话（按 sessionId 分线），时钟可注入。
 */
export class BrowserTimelineRecorder {
  private readonly store: BrowserTimelineStore;
  private readonly now: () => number;
  private readonly starts = new Map<string, number>();
  private readonly seqs = new Map<string, number>();
  private readonly ends = new Map<string, number>();

  constructor(store: BrowserTimelineStore, options: { now?: () => number } = {}) {
    this.store = store;
    this.now = options.now ?? Date.now;
  }

  begin(sessionId: string, at?: number): void {
    this.starts.set(sessionId, at ?? this.now());
    this.seqs.set(sessionId, 0);
    this.ends.delete(sessionId);
  }

  step(sessionId: string, input: BrowserTimelineStepInput): BrowserTimelineStep {
    const at = input.at ?? this.now();
    const startedAt = this.starts.get(sessionId) ?? at;
    if (!this.starts.has(sessionId)) this.starts.set(sessionId, startedAt);
    const seq = (this.seqs.get(sessionId) ?? 0) + 1;
    this.seqs.set(sessionId, seq);
    const step: BrowserTimelineStep = {
      seq,
      at,
      offsetMs: Math.max(0, at - startedAt),
      kind: input.kind,
      title: input.title,
      status: input.status,
      ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
      ...(input.url !== undefined ? { url: scrubUrl(input.url) } : {}),
      ...(input.actKind !== undefined ? { actKind: input.actKind } : {}),
      ...(input.screenshotRef !== undefined ? { screenshotRef: input.screenshotRef } : {}),
      ...(input.error !== undefined ? { error: input.error } : {}),
      ...(input.detail !== undefined ? { detail: input.detail } : {}),
    };
    this.store.append(sessionId, step);
    return step;
  }

  end(sessionId: string, at?: number): void {
    this.ends.set(sessionId, at ?? this.now());
  }

  timeline(sessionId: string): BrowserTimeline {
    const steps = this.store.list(sessionId);
    const startedAt = this.starts.get(sessionId) ?? steps[0]?.at ?? 0;
    const endedAt = this.ends.get(sessionId);
    const lastAt = steps.length ? steps[steps.length - 1]!.at : startedAt;
    return {
      sessionId,
      startedAt,
      ...(endedAt !== undefined ? { endedAt } : {}),
      steps,
      summary: {
        total: steps.length,
        failed: steps.filter((s) => s.status === "failed").length,
        durationMs: Math.max(0, (endedAt ?? lastAt) - startedAt),
      },
    };
  }

  /** 回放面：按 seq 有序的步数组（offsetMs 即回放节律）。 */
  replay(sessionId: string): BrowserTimelineStep[] {
    return this.timeline(sessionId).steps;
  }

  /** 失败步（标红面）：呈现层与报告直接取用。 */
  failedSteps(sessionId: string): BrowserTimelineStep[] {
    return this.timeline(sessionId).steps.filter((s) => s.status === "failed");
  }
}
