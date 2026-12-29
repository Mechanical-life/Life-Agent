// 辅助模块 A4 批量采集（T-84 批四十七，设计 §二 F3/§四）：调度
// 面原生——批量清单展开为单件队列、整批一次审批、增量去重账
// 本、按平台限速；单件获取走既有 F1（fetchAuxSinglePage）/F2
// （fetchAuxVideoInfo）共享实现，本文件不重写任何单件逻辑。
//
// 治理划线（设计 §一）：batch 级——托管 actor 不可见（执行器入
// 口以 not-found 拒，与 faces 未注入组同形态）；本地轨走既有审
// 批管线：本工具一次调用＝一次审批，effectOf 呈现声明件数与目
// 标平台分布，批内单件不再逐个问。展开后的总件数在执行器内再
// 过一次配额闸（超限响亮拒绝、零采集），防列表展开把审批时的
// 件数口径撑爆。
//
// 限速口径：每平台并发＋请求间隔有缺省且可配（装配层＋单次调
// 用覆盖，硬顶钳制）；超限只排队、不硬冲；单件失败不连坐整
// 批——失败件在回执里单独成列，带机器码与原话。
//
// 降级口径（设计 §二 F3）：频道/列表展开依赖 F2 外部件；外部
// 件不在场时清单逐条走 F1（列表 URL 当普通页面读），回执明示
// 降级，绝不假装展开过。视频件同理：外部件不在场时按网页读。

import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import type { SandboxBackend } from "../sandbox/runner.js";
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import {
  ToolError,
  type ApprovalEffect,
  type ToolCallContext,
  type ToolExecutor,
} from "./types.js";
import type { ToolRegistry } from "./registry.js";
import {
  auxToolAllowedForActor,
  checkAuxFetchUrl,
  cleanAuxLine83 as clean83, /* D118 */
  fetchAuxSinglePage,
  normalizeAuxUrl,
  saveAuxPageArtifact,
  type AuxPageFetcher,
} from "./aux-fetch.js";
import {
  auxPlatformCoverage,
  identifyAuxPlatform,
  type AuxPlatformEntry,
} from "./aux-platforms.js";
import { errorMessage } from "../runtime/value-checks.js"; /* D185 */
import { clampOneCap } from "../runtime/clamp-one-cap.js"; /* D199 */
import { numberIsNaN } from "../runtime/number-is-nan.js"; /* D210 */
import { objectFreeze } from "../runtime/object-freeze.js"; /* D220 */
import { promiseResolve } from "../runtime/promise-resolve.js"; /* D223 */
import { promiseReject } from "../runtime/promise-reject.js"; /* D224 */
import { clearTimeoutValue } from "../runtime/clear-timeout-value.js"; /* D251 */
import { setTimeoutValue } from "../runtime/set-timeout-value.js"; /* D254 */
import { newTypeError } from "../runtime/type-error.js"; /* D255 */
import { newPromise } from "../runtime/new-promise.js"; /* D259 */
import { newArray } from "../runtime/new-array.js"; /* D266 */
import { stripWwwPrefix } from "../runtime/strip-www-prefix.js"; /* D282 */
import {
  createAuxYtdlpRunner,
  expandAuxPlaylistEntries,
  fetchAuxVideoInfo,
  type AuxVideoToolDeps,
  type AuxYtdlpConfig,
} from "./aux-video.js";
import { AuxArchiveLedger } from "./aux-archive.js";

/* ================= 配额与限速配置 ================= */

/** 单批件数缺省上限（声明＋展开后双闸，同一数值）。 */
export const AUX_BATCH_DEFAULT_MAX_ITEMS = 50;
/** 单批件数硬顶：装配/参数怎么配都不许越过。 */
export const AUX_BATCH_MAX_ITEMS = 200;

export interface AuxBatchRateConfig {
  /** 每平台同时在飞上限。 */
  perPlatformConcurrency: number;
  /** 全批同时在飞上限。 */
  globalConcurrency: number;
  /** 每平台相邻两次请求开始的最小间隔（毫秒）。 */
  intervalMs: number;
}

/* loop83: frozen — a caller mutating the defaults/caps used to poison
   every later batch (interval cap raised to 999999 in deep probe). */
export const AUX_BATCH_DEFAULT_RATE: AuxBatchRateConfig = objectFreeze({
  perPlatformConcurrency: 2,
  globalConcurrency: 4,
  intervalMs: 500,
});

export const AUX_BATCH_RATE_CAPS = objectFreeze({
  perPlatformConcurrency: 8,
  globalConcurrency: 16,
  intervalMs: 30_000,
});

/* loop83: NaN/wrong-shape falls back to the field default (NaN interval
   used to become 0 = hammer the platform; NaN concurrency became 1),
   +Infinity clamps to the cap instead of the floor. */
function clampInt83(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || numberIsNaN(value)) return fallback;
  if (value === Infinity) return max;
  if (value === -Infinity) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}
/* D118: clean83 收口 aux-fetch cleanAuxLine83 ("" 口径不变)。 */
/* loop83: receipt/details URL echo strips embedded credentials — a
   refused https://user:pass@host item used to print the password into
   the model-facing receipt. */
function displayUrl83(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  try {
    return normalizeAuxUrl(text).slice(0, 512);
  } catch {
    return clean83(text.replace(/^(\w[\w+.-]*:\/\/)[^/@\s]+@/, "$1"), 512);
  }
}

/** 限速配置合成（缺省←装配←单次调用，后层只覆盖其显式给的字段），全部钳进硬顶。 */
export function resolveAuxBatchRate(
  ...layers: Array<Partial<AuxBatchRateConfig> | undefined>
): AuxBatchRateConfig {
  const merged: AuxBatchRateConfig = { ...AUX_BATCH_DEFAULT_RATE };
  for (const layer of layers) {
    if (!layer || typeof layer !== "object") continue;
    if (typeof layer.perPlatformConcurrency === "number" && !numberIsNaN(layer.perPlatformConcurrency)) merged.perPlatformConcurrency = layer.perPlatformConcurrency;
    if (typeof layer.globalConcurrency === "number" && !numberIsNaN(layer.globalConcurrency)) merged.globalConcurrency = layer.globalConcurrency;
    if (typeof layer.intervalMs === "number" && !numberIsNaN(layer.intervalMs)) merged.intervalMs = layer.intervalMs;
  }
  return {
    perPlatformConcurrency: clampInt83(merged.perPlatformConcurrency, 1, AUX_BATCH_RATE_CAPS.perPlatformConcurrency, AUX_BATCH_DEFAULT_RATE.perPlatformConcurrency),
    globalConcurrency: clampInt83(merged.globalConcurrency, 1, AUX_BATCH_RATE_CAPS.globalConcurrency, AUX_BATCH_DEFAULT_RATE.globalConcurrency),
    intervalMs: clampInt83(merged.intervalMs, 0, AUX_BATCH_RATE_CAPS.intervalMs, AUX_BATCH_DEFAULT_RATE.intervalMs),
  };
}

export function resolveAuxBatchMaxItems(configured?: number): number {
  if (configured === undefined) return AUX_BATCH_DEFAULT_MAX_ITEMS;
  return clampInt83(configured, 1, AUX_BATCH_MAX_ITEMS, AUX_BATCH_DEFAULT_MAX_ITEMS);
}

/* ================= 限速调度器 ================= */

export interface AuxBatchScheduleTask<T> {
  /** 限速分组键（平台 id 或域名）：同键共享并发与间隔。 */
  key: string;
  run: () => Promise<T>;
}

export type AuxBatchSettled<T> =
  | { status: "ok"; value: T }
  | { status: "error"; error: unknown };

/**
 * 按平台限速的并发调度（纯调度、无业务）：同键在飞数与启动间
 * 隔受限、全批在飞数受限；超限任务只排队等空位/等节拍，不抢
 * 跑。每件独立 settle（run 抛错只落该件的 error 格），结果按
 * 原序回。间隔以「请求开始时刻」计（nextStartAt 在启动时钉）。
 */
export function runAuxBatchSchedule<T>(
  tasks: ReadonlyArray<AuxBatchScheduleTask<T>>,
  config: AuxBatchRateConfig,
): Promise<Array<AuxBatchSettled<T>>> {
  /* loop83: a raw config with concurrency 0/NaN hung the batch forever
     (pump never starts, promise never settles); a huge interval made
     setTimeout overflow to 1ms and busy-loop with warning spam. Always
     run the config through the same clamp as assembly. */
  const rate83 = resolveAuxBatchRate(config && typeof config === "object" ? config : undefined);
  config = rate83;
  if (!Array.isArray(tasks)) return promiseReject(newTypeError("runAuxBatchSchedule: tasks must be an array"));
  const results: Array<AuxBatchSettled<T>> = newArray(tasks.length);
  if (tasks.length === 0) return promiseResolve(results);
  return newPromise((resolveAll) => {
    let remaining = tasks.length;
    let globalInFlight = 0;
    const keyState = new Map<string, { inFlight: number; nextStartAt: number }>();
    const pending: Array<{ task: AuxBatchScheduleTask<T>; index: number } | undefined> = tasks.map(
      (task, index) => ({ task, index }),
    );
    let wakeTimer: ReturnType<typeof setTimeout> | null = null;
    let wakeAt = Infinity;
    const scheduleWake = (at: number): void => {
      if (wakeTimer && wakeAt <= at) return;
      if (wakeTimer) clearTimeoutValue(wakeTimer);
      wakeAt = at;
      wakeTimer = setTimeoutValue(
        () => {
          wakeTimer = null;
          wakeAt = Infinity;
          pump();
        },
        clampOneCap(30_000, at - Date.now()),
      );
    };
    const pump = (): void => {
      let started = true;
      while (started) {
        started = false;
        for (let i = 0; i < pending.length; i++) {
          const slot = pending[i];
          if (!slot) continue;
          if (globalInFlight >= config.globalConcurrency) return;
          const taskKey83 = typeof slot.task?.key === "string" && slot.task.key ? slot.task.key : "web";
          const state = keyState.get(taskKey83) ?? { inFlight: 0, nextStartAt: 0 };
          keyState.set(taskKey83, state);
          if (state.inFlight >= config.perPlatformConcurrency) continue;
          const now = Date.now();
          if (now < state.nextStartAt) {
            scheduleWake(state.nextStartAt);
            continue;
          }
          pending[i] = undefined;
          started = true;
          state.inFlight++;
          globalInFlight++;
          state.nextStartAt = now + config.intervalMs;
          /* loop83: sync-throwing / non-promise run() used to crash the
             whole schedule untyped; settle it as that item's error. */
          let running: Promise<T>;
          try {
            if (!slot.task || typeof slot.task.run !== "function") throw newTypeError("schedule task has no run()");
            running = promiseResolve(slot.task.run());
          } catch (error) {
            running = promiseReject(error);
          }
          running.then(
            (value) => {
              results[slot.index] = { status: "ok", value };
            },
            (error) => {
              results[slot.index] = { status: "error", error };
            },
          ).finally(() => {
            state.inFlight--;
            globalInFlight--;
            remaining--;
            if (remaining === 0) {
              if (wakeTimer) clearTimeoutValue(wakeTimer);
              resolveAll(results);
            } else {
              pump();
            }
          });
        }
      }
    };
    pump();
  });
}

/* ================= 审批效果（整批一次审批的呈现） ================= */

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}
/* loop83: executor-side strict list — a bare string urls, junk items or
   control-char URLs used to be silently dropped/rewritten, so the
   approved batch and the executed batch could differ. */
function strictUrlList83(value: unknown, field: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ToolError("bad-args", `batch_collect ${field} must be an array of URL strings`);
  return value.map((item, index) => {
    if (typeof item !== "string" || !item.trim()) {
      throw new ToolError("bad-args", `batch_collect ${field}[${index}] must be a non-empty URL string`);
    }
    const url = item.trim();
    if (url.length > 2048 || /[\u0000-\u0020\u007f\u202a-\u202e\u2066-\u2069]/.test(url)) {
      throw new ToolError("bad-args", `batch_collect ${field}[${index}] is not a usable URL (too long or contains control characters)`);
    }
    return url;
  });
}

function platformKeyOf(rawUrl: string): { key: string; entry: AuxPlatformEntry | null } {
  const entry = identifyAuxPlatform(rawUrl);
  if (entry) return { key: entry.id, entry };
  try {
    return { key: stripWwwPrefix(new URL(rawUrl).hostname), entry: null };
  } catch {
    return { key: "web", entry: null };
  }
}

/**
 * 整批审批的效果派生：件数（声明口径：单件＋待展开列表）与目
 * 标平台分布进 target 一行——审批卡批的是整批，批内单件不再
 * 逐个问（设计 §四）。展开后的实际件数在执行器内另有配额闸。
 */
export function batchCollectEffect(args: Record<string, unknown>): ApprovalEffect | undefined {
  const urls = stringList(args.urls);
  const lists = stringList(args.lists);
  const total = urls.length + lists.length;
  if (total === 0) return undefined;
  const dist = new Map<string, number>();
  for (const raw of [...urls, ...lists]) {
    const { key } = platformKeyOf(raw);
    dist.set(key, (dist.get(key) ?? 0) + 1);
  }
  /* loop83: cap the approval-card distribution (5000 hosts used to
     produce a multi-KB target line). */
  const entries = [...dist.entries()].sort((a, b) => b[1] - a[1]);
  const shown = entries.slice(0, 8).map(([key, n]) => `${clean83(key, 64)} ×${n}`).join(" · ");
  const more = entries.length > 8 ? ` · +${entries.length - 8} more` : "";
  const listNote = lists.length > 0 ? ` (incl. ${lists.length} list(s) to expand)` : "";
  return {
    kind: "other",
    target: clean83(`batch collect ${total} declared item(s)${listNote}: ${shown}${more}`, 300),
    irreversible: false,
  };
}

/* ================= 工具注册 ================= */

export interface AuxBatchToolDeps {
  /** 取页注入（与 web_fetch 同一份）；未注入时网页件逐件报 fetcher-unavailable。 */
  fetchPage?: AuxPageFetcher;
  /** 沙箱后端（与 video_info 同一份）；未注入时视频件/展开按外部件不在场降级。 */
  backend?: SandboxBackend;
  ytdlp?: AuxYtdlpConfig;
  guard?: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
  /** 去重账本；未注入时用进程内账本（装配面在 plugin 注入落盘账本）。 */
  archive?: AuxArchiveLedger;
  /** 装配层限速缺省（单次调用可再覆盖，硬顶钳制）。 */
  rate?: Partial<AuxBatchRateConfig>;
  /** 单批件数上限（装配可收紧，硬顶 AUX_BATCH_MAX_ITEMS）。 */
  maxItems?: number;
  fetchTimeoutMs?: number;
  fetchMaxBytes?: number;
  videoTimeoutMs?: number;
}

export interface AuxBatchItemResult {
  url: string;
  platformId: string | null;
  platformLabel: string;
  route: "web" | "video";
  status: "collected" | "skipped" | "failed";
  title?: string | null;
  contentHash?: string;
  savedPath?: string;
  /** 来自哪份列表展开（单件直报为 undefined）。 */
  origin?: string;
  note?: string;
  code?: string;
  error?: string;
}

interface WorkItem {
  url: string;
  origin?: string;
}

export function registerAuxBatchTools(registry: ToolRegistry, deps: AuxBatchToolDeps = {}): void {
  if (!deps || typeof deps !== "object") deps = {};
  const archive = deps.archive ?? new AuxArchiveLedger();
  const maxItems = resolveAuxBatchMaxItems(deps.maxItems);
  const runner = deps.backend
    ? createAuxYtdlpRunner({
        backend: deps.backend,
        ...(deps.ytdlp ? { ytdlp: deps.ytdlp } : {}),
        ...(deps.videoTimeoutMs !== undefined ? { timeoutMs: deps.videoTimeoutMs } : {}),
      })
    : null;

  const batchCollect: ToolExecutor = async (args, context) => {
    if (!auxToolAllowedForActor("batch_collect", context?.actor)) {
      // batch 级对托管不可见：与 faces 未注入组同形态，只说不存在。
      throw new ToolError("not-found", "tool not available in this context");
    }
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new ToolError("bad-args", "batch_collect needs an arguments object with urls and/or lists");
    }
    const urls = strictUrlList83(args.urls, "urls");
    const lists = strictUrlList83(args.lists, "lists");
    for (const field of ["subtitles", "refresh"] as const) {
      if (args[field] !== undefined && typeof args[field] !== "boolean") {
        throw new ToolError("bad-args", `batch_collect ${field} must be a boolean`);
      }
    }
    for (const field of ["intervalMs", "concurrency"] as const) {
      if (args[field] !== undefined && (typeof args[field] !== "number" || numberIsNaN(args[field] as number))) {
        throw new ToolError("bad-args", `batch_collect ${field} must be a number`);
      }
    }
    if (urls.length + lists.length === 0) {
      throw new ToolError("bad-args", "batch_collect needs at least one url in urls or lists");
    }
    if (urls.length + lists.length > maxItems) {
      throw new ToolError(
        "batch-too-large",
        `batch_collect refuses ${urls.length + lists.length} declared item(s): the per-batch cap is ${maxItems}. Split the batch; nothing was collected.`,
      );
    }
    const wantSubtitles = args.subtitles === true;
    const refresh = args.refresh === true;
    const rate = resolveAuxBatchRate(deps.rate, {
      ...(typeof args.intervalMs === "number" ? { intervalMs: args.intervalMs } : {}),
      ...(typeof args.concurrency === "number" ? { perPlatformConcurrency: args.concurrency } : {}),
    });
    let guard: WorkspaceGuard | undefined;
    let cwd: string;
    try {
      guard = deps.guardFor?.(context) ?? deps.guard;
      cwd = guard ? guard.cwd() : tmpdir();
    } catch (error) {
      throw new ToolError("io-error", `batch_collect workspace guard unavailable: ${clean83(errorMessage(error) /* D185 */, 200)}`);
    }
    const batchNotes: string[] = [];
    if (wantSubtitles && !guard) {
      batchNotes.push("subtitles=true but no workspace guard is available: subtitles are not fetched (degraded).");
    }

    /* ---- 外部件在场判定（懒探测，整批只探一次） ---- */
    let ytdlpState: "unknown" | "present" | "absent" = "unknown";
    const ytdlpPresent = async (): Promise<boolean> => {
      if (!runner) return false;
      if (ytdlpState === "unknown") {
        try {
          const probe = await runner.probe(cwd);
          ytdlpState = probe?.present && probe.pinOk !== false ? "present" : "absent";
        } catch {
          ytdlpState = "absent";
        }
      }
      return ytdlpState === "present";
    };

    /* ---- 清单展开：单件直入队，列表经外部件展开（不在场降级走 F1） ---- */
    const work: WorkItem[] = urls.map((url) => ({ url }));
    const preResults = new Map<number, AuxBatchItemResult>();
    const pushPreResult = (item: WorkItem, result: AuxBatchItemResult): void => {
      work.push(item);
      preResults.set(work.length - 1, result);
    };
    for (const listUrl of lists) {
      const verdict = checkAuxFetchUrl(listUrl);
      if (!verdict.ok) {
        pushPreResult(
          { url: listUrl },
          {
            url: displayUrl83(listUrl),
            platformId: null,
            platformLabel: "web",
            route: "web",
            status: "failed",
            code: verdict.code,
            error: clean83(`list URL refused: ${verdict.reason}`, 300),
          },
        );
        continue;
      }
      if (!(await ytdlpPresent())) {
        batchNotes.push(
          `yt-dlp unavailable: list ${displayUrl83(listUrl)} is read as a single page instead of being expanded (degraded).`,
        );
        work.push({ url: listUrl });
        continue;
      }
      try {
        // 展开多取一条（cap+1）：溢出要留形给下面的总件数配额闸
        // 响亮拒绝，不许在展开层先静默截断成「刚好达标」。
        const expansion = await expandAuxPlaylistEntries(runner!, listUrl, cwd, maxItems + 1);
        if (!expansion.isPlaylist) {
          work.push({ url: listUrl });
          continue;
        }
        const totalEntries83 = Number.isFinite(expansion.totalEntries) ? Math.max(0, Math.floor(expansion.totalEntries)) : expansion.entries.length;
        const dropped83 = Number.isFinite(expansion.droppedEntries) ? Math.max(0, Math.floor(expansion.droppedEntries)) : 0;
        if (totalEntries83 > expansion.entries.length) {
          batchNotes.push(
            `list ${displayUrl83(listUrl)} reports ${totalEntries83} entr(ies); ${expansion.entries.length} queued${dropped83 > 0 ? `, ${dropped83} dropped as unusable URLs` : ""}.`,
          );
        }
        for (const entryItem of expansion.entries) {
          work.push({ url: entryItem.url, origin: listUrl });
        }
      } catch (error) {
        pushPreResult(
          { url: listUrl },
          {
            url: displayUrl83(listUrl),
            platformId: platformKeyOf(listUrl).entry?.id ?? null,
            platformLabel: clean83(platformKeyOf(listUrl).key, 80),
            route: "video",
            status: "failed",
            code: error instanceof ToolError ? error.code : "error",
            error: clean83(errorMessage(error) /* D185 */, 300),
          },
        );
      }
    }
    if (work.length > maxItems) {
      throw new ToolError(
        "batch-too-large",
        `batch_collect refuses: the manifest expands to ${work.length} item(s), over the per-batch cap of ${maxItems}. Split the batch; nothing was collected.`,
      );
    }

    /* ---- 去重双闸：批内重复＋账本已采（refresh 豁免账本闸） ---- */
    const seenInBatch = new Set<string>();
    const toRun: Array<{ index: number; item: WorkItem }> = [];
    work.forEach((item, index) => {
      if (preResults.has(index)) return;
      let key: string;
      try {
        key = normalizeAuxUrl(item.url);
      } catch {
        key = item.url;
      }
      const { entry } = platformKeyOf(item.url);
      const label = entry ? `${entry.labelZh} (${entry.labelEn})` : platformKeyOf(item.url).key;
      if (seenInBatch.has(key)) {
        preResults.set(index, {
          url: displayUrl83(item.url),
          platformId: entry?.id ?? null,
          platformLabel: clean83(label, 80),
          route: "web",
          status: "skipped",
          ...(item.origin ? { origin: displayUrl83(item.origin) } : {}),
          note: "duplicate within this batch",
        });
        return;
      }
      seenInBatch.add(key);
      if (!refresh) {
        let archived: ReturnType<AuxArchiveLedger["get"]>;
        try {
          archived = archive.get(item.url);
        } catch {
          archived = undefined;
        }
        if (archived) {
          preResults.set(index, {
            url: displayUrl83(item.url),
            platformId: archived.platformId,
            platformLabel: clean83(label, 80),
            route: archived.route === "video" ? "video" : "web",
            status: "skipped",
            title: clean83(archived.title, 300) || null,
            contentHash: archived.contentHash,
            ...(item.origin ? { origin: displayUrl83(item.origin) } : {}),
            note: `already archived at ${clean83(archived.fetchedAt, 64)}`,
          });
          return;
        }
      }
      toRun.push({ index, item });
    });

    /* ---- 单件执行（走 F1/F2 共享实现，调度器限速＋失败隔离） ---- */
    const videoDeps: AuxVideoToolDeps | null =
      deps.backend && runner
        ? {
            backend: deps.backend,
            ...(deps.guard ? { guard: deps.guard } : {}),
            ...(deps.guardFor ? { guardFor: deps.guardFor } : {}),
            ...(deps.ytdlp ? { ytdlp: deps.ytdlp } : {}),
            ...(deps.videoTimeoutMs !== undefined ? { timeoutMs: deps.videoTimeoutMs } : {}),
          }
        : null;
    let videoDegradedNoted = false;
    const runItem = async (item: WorkItem): Promise<AuxBatchItemResult> => {
      const { key, entry } = platformKeyOf(item.url);
      const label = entry ? `${entry.labelZh} (${entry.labelEn})` : key;
      const base = {
        url: displayUrl83(item.url),
        platformId: entry?.id ?? null,
        platformLabel: clean83(label, 80),
        ...(item.origin ? { origin: displayUrl83(item.origin) } : {}),
      };
      let attemptedRoute: "web" | "video" = "web";
      try {
        const coverage = entry ? auxPlatformCoverage(entry) : null;
        if (entry && coverage?.extractorCovered && videoDeps && runner && (await ytdlpPresent())) {
          attemptedRoute = "video";
          const out = await fetchAuxVideoInfo(
            videoDeps,
            runner,
            { url: item.url, subtitles: wantSubtitles && !!guard, save: !!guard },
            context,
          );
          const details = (out.details ?? {}) as {
            video?: unknown;
            savedInfoPath?: string;
            subtitles?: { fetched?: Array<{ savedPath?: string }> };
          };
          let videoJson83 = "{}";
          try {
            videoJson83 = JSON.stringify(details.video ?? {}) ?? "{}";
          } catch {
            videoJson83 = "{}";
          }
          const contentHash = createHash("sha256").update(videoJson83).digest("hex");
          const meta = (details.video ?? {}) as { title?: unknown };
          const videoTitle83 = clean83(meta.title, 300) || null;
          const rawSaved83 =
            details.savedInfoPath ?? details.subtitles?.fetched?.find((s) => s.savedPath)?.savedPath;
          const savedPath = typeof rawSaved83 === "string" && rawSaved83 ? clean83(rawSaved83, 512) : undefined;
          /* loop83: a persist failure must not turn a collected item
             into "failed" while the ledger keeps it (next batch then
             skips it as archived). Report collected + note. */
          let archiveNote83: string | undefined;
          try {
            archive.record({
              url: item.url,
              contentHash,
              platformId: entry.id,
              title: videoTitle83,
              route: "video",
              ...(savedPath ? { savedPath } : {}),
            });
          } catch (error) {
            archiveNote83 = `archive record failed: ${clean83(errorMessage(error) /* D185 */, 200)}`;
          }
          return {
            ...base,
            route: "video",
            status: "collected",
            title: videoTitle83,
            contentHash,
            ...(savedPath ? { savedPath } : {}),
            ...(archiveNote83 ? { note: archiveNote83 } : {}),
          };
        }
        if (entry && coverage?.extractorCovered && !videoDegradedNoted) {
          videoDegradedNoted = true;
          batchNotes.push(
            "yt-dlp unavailable: video-platform items are read as web pages (metadata/subtitles not extracted; degraded).",
          );
        }
        const page = await fetchAuxSinglePage(
          {
            ...(deps.fetchPage ? { fetchPage: deps.fetchPage } : {}),
            ...(deps.fetchTimeoutMs !== undefined ? { timeoutMs: deps.fetchTimeoutMs } : {}),
            ...(deps.fetchMaxBytes !== undefined ? { maxBytes: deps.fetchMaxBytes } : {}),
          },
          item.url,
        );
        const savedPath = guard
          ? saveAuxPageArtifact(guard, {
              normalized: page.normalized,
              finalUrl: page.fetched.finalUrl,
              entry: page.entry,
              content: page.content,
            })
          : undefined;
        const contentHash = createHash("sha256").update(page.content.text).digest("hex");
        const pageTitle83 = clean83(page.content.title, 300) || null;
        let archiveNote83: string | undefined;
        try {
          archive.record({
            url: item.url,
            contentHash,
            platformId: page.entry?.id ?? null,
            title: pageTitle83,
            route: "web",
            ...(savedPath ? { savedPath } : {}),
          });
        } catch (error) {
          archiveNote83 = `archive record failed: ${clean83(errorMessage(error) /* D185 */, 200)}`;
        }
        return {
          ...base,
          route: "web",
          status: "collected",
          title: pageTitle83,
          contentHash,
          ...(savedPath ? { savedPath: clean83(savedPath, 512) } : {}),
          ...(archiveNote83 ? { note: archiveNote83 } : {}),
        };
      } catch (error) {
        return {
          ...base,
          route: attemptedRoute,
          status: "failed",
          code: error instanceof ToolError ? error.code : "error",
          error: clean83(errorMessage(error) /* D185 */, 300),
        };
      }
    };
    const settled = await runAuxBatchSchedule(
      toRun.map(({ index, item }) => ({
        key: platformKeyOf(item.url).key,
        run: async () => {
          const result = await runItem(item);
          return { index, result };
        },
      })),
      rate,
    );
    settled.forEach((outcome, position) => {
      if (outcome.status === "ok") {
        preResults.set(outcome.value.index, outcome.value.result);
        return;
      }
      // runItem 自行吞错回 failed 件；走到这里是调度外的意外。
      const slot = toRun[position];
      if (slot && !preResults.has(slot.index)) {
        const item = work[slot.index]!;
        preResults.set(slot.index, {
          url: displayUrl83(item.url),
          platformId: null,
          platformLabel: clean83(platformKeyOf(item.url).key, 80),
          route: "web",
          status: "failed",
          code: "error",
          error: clean83(outcome.error instanceof Error ? outcome.error.message : String(outcome.error), 300),
        });
      }
    });

    /* ---- 回执：失败件单独成列 ---- */
    const results: AuxBatchItemResult[] = work.map((item, index) => {
      const result = preResults.get(index);
      if (result) return result;
      return {
        url: displayUrl83(item.url),
        platformId: null,
        platformLabel: clean83(platformKeyOf(item.url).key, 80),
        route: "web" as const,
        status: "failed" as const,
        code: "error",
        error: "item was not executed (internal scheduling gap)",
      };
    });
    const collected = results.filter((r) => r.status === "collected");
    const skipped = results.filter((r) => r.status === "skipped");
    const failed = results.filter((r) => r.status === "failed");
    const lines: string[] = [
      `Batch collect: ${results.length} item(s) from ${urls.length} url(s) + ${lists.length} list(s) — ${collected.length} collected, ${skipped.length} skipped, ${failed.length} failed.`,
      `Rate: per-platform concurrency ${rate.perPlatformConcurrency}, global ${rate.globalConcurrency}, interval ${rate.intervalMs}ms.`,
    ];
    for (const note of batchNotes) lines.push(`Note: ${clean83(note, 400)}`);
    if (collected.length > 0) {
      lines.push("Collected:");
      for (const r of collected) {
        lines.push(
          `- [${r.route} · ${clean83(r.platformLabel, 80)}] ${clean83(r.title, 300) || r.url}${r.savedPath ? ` — saved: ${clean83(r.savedPath, 512)}` : ""}${r.note ? ` (${clean83(r.note, 300)})` : ""}`,
        );
      }
    }
    if (skipped.length > 0) {
      lines.push("Skipped:");
      for (const r of skipped) {
        lines.push(`- ${r.url} — ${clean83(r.note, 300) || "already archived"}`);
      }
    }
    if (failed.length > 0) {
      lines.push("Failed:");
      for (const r of failed) {
        lines.push(`- ${r.url} — ${clean83(r.code, 64) || "error"}: ${clean83(r.error, 300) || "unknown error"}`);
      }
    }
    lines.push(`Archive ledger: ${archive.size} item(s) recorded in total.`);
    return {
      text: lines.join("\n"),
      details: {
        requested: { urls: urls.length, lists: lists.length },
        expandedItems: results.length,
        rate,
        maxItems,
        notes: batchNotes,
        collected,
        skipped,
        failed,
        ledgerSize: archive.size,
      },
    };
  };

  registry.register(
    {
      name: "batch_collect",
      description:
        "Collect a batch of pages/videos in one call: pass individual URLs and/or playlist/channel list URLs (expanded via the locally installed yt-dlp when present). The whole batch is approved once — the approval shows the item count and platform distribution. Already-collected URLs are skipped via a persistent archive ledger (pass refresh=true to re-collect). Per-platform rate limits apply; one item failing never fails the batch — failures are listed separately in the result. Video-platform items yield metadata (and subtitles with subtitles=true) when yt-dlp is available, otherwise they are read as web pages and the result says so. Local-machine capability only.",
      parameters: {
        type: "object",
        properties: {
          urls: {
            type: "array",
            items: { type: "string" },
            description: "Individual page or video URLs to collect",
          },
          lists: {
            type: "array",
            items: { type: "string" },
            description: "Playlist/channel/list page URLs to expand into individual items",
          },
          subtitles: { type: "boolean", description: "For video items, also fetch platform subtitles (default false)" },
          refresh: { type: "boolean", description: "Re-collect URLs already in the archive ledger instead of skipping them (default false)" },
          intervalMs: { type: "number", description: "Minimum milliseconds between request starts per platform (default 500)" },
          concurrency: { type: "number", description: "Max concurrent requests per platform (default 2)" },
        },
      },
      source: "builtin",
      riskClass: "external",
      effectOf: batchCollectEffect,
    },
    batchCollect,
  );
}
