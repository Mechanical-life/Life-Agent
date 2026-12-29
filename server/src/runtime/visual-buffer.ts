// 五官·眼：滚动视觉缓冲（五官一期，2026-11-28）。设计正本
// senses-eye-mouth-design-2026-11-28 §2.2/§2.3/§2.5/§2.6。
//
// 定位：眼球＋视神经——只负责画面源接入、滚动缓冲、变化关键帧、
// 裁剪放大供图、坐标辅助；「看」由模型经工具面亲自完成，本模块
// 零视觉模型、零文字转述（转接契约在 eye-relay.ts，证据桥只是其
// 后第一个实现）。
//
// 纪律钉死：
// - 缓冲纯内存、永不落盘；窗口缺省 120 秒；release/清缓冲后帧
//   字节即刻释放（Map 删除＋引用断开）。
// - 变化检测在 64×64 灰度格上做平均绝对差：<0.08 判无变化丢弃
//   （dropped 计数）、>0.5 判场景突变（关键帧＋基线重置）、其间
//   为普通帧。阈值是初值（设计 §九.2），构造参数可调。
// - 配额：单源 64MB／单 bot 总量 256MB（设计 §九.3 起始值）；
//   淘汰序＝先旧普通帧、后旧关键帧，永不淘汰刚入帧。
// - 帧的工作分辨率＝std 档（长边 ≤1280）PNG；解码只覆盖 PNG
//   （browser/png）与 BMP（image-normalize）——JPEG/GIF/WebP 无
//   纯 TS 解码器：原样入缓冲供看（四格式皆可入链），但裁剪/放
//   大/网格/变化检测对这类帧诚实不可用（调用方响亮报错，不许
//   静默拿原图冒充裁剪结果）。
// - 敏感源骨架：源描述带 sensitivity；sensitive 源启用须过授权
//   判定面（SensesGrantStore），缺省拒绝（fail-closed）。一期无
//   sensitive 源接入，本骨架只立概念与判定点。

import { decodePng, encodePng, PngError, type DecodedPng } from "../browser/png.js";
import { decodeBmp, sniffImageDimensions, sniffImageFormat } from "./image-normalize.js";
import { decodeImageBytes, decodeImageBytesWithReason } from "./image-decode.js";
import {
  clampNormalizedRegion,
  pixelsToPoint,
  regionCenter,
  regionToPixels,
  type GridDensity,
  type NormalizedPoint,
  type NormalizedRegion,
} from "./senses-coordinates.js";

export const VISUAL_WINDOW_MS = 120_000;
export const VISUAL_PER_SOURCE_CAP_BYTES = 64 * 1024 * 1024;
export const VISUAL_TOTAL_CAP_BYTES = 256 * 1024 * 1024;
export const CHANGE_DROP_THRESHOLD = 0.08;
export const CHANGE_SCENE_THRESHOLD = 0.5;
export const STD_LONG_EDGE = 1280;
export const THUMB_LONG_EDGE = 320;
const GRAY_GRID = 64;

/** 采样双模式（设计 §2.3 定版）：扫视＝thumb＋低 fps；细看＝std＋1fps。 */
export type SamplingMode = "scan" | "inspect";
export const SAMPLING_INTERVAL_MS: Record<SamplingMode, number> = {
  scan: 2000,
  inspect: 1000,
};

/**
 * 源类目：file/browser 为一期既有；screen/camera/phone 为二期推
 * 送型敏感源（帧经 /api/senses/frames 面由所在面当场授权后推
 * 入，见 senses-grants 与 faces 装配）——多源融合视图的 kind 留
 * 位按设计 §七长期预留，不在此枚举内提前实现。
 */
export type VisualSourceKind = "file" | "browser" | "screen" | "camera" | "phone";
export type SourceSensitivity = "normal" | "sensitive";

export interface VisualSourceDescriptor {
  /** 源 id：浏览器源恒 "browser"；文件源 "file:<工作区相对路径>"。 */
  id: string;
  kind: VisualSourceKind;
  label: string;
  sensitivity: SourceSensitivity;
  /** 此刻可否捕获（浏览器无会话/文件不存在＝false，note 给原因）。 */
  live: boolean;
  note?: string;
}

export interface VisualFrame {
  at: number;
  /** std 档 PNG 字节（可解码帧）或源原始字节（不可解码帧）。 */
  bytes: Buffer;
  mediaType: string;
  width: number;
  height: number;
  keyframe: boolean;
  /** 可解码帧的 64×64 灰度格（0..1）；不可解码帧为 null。 */
  gray: Float32Array | null;
  /** 帧是否经纯 TS 解码路径（裁剪/网格/变化检测可用性）。 */
  decodable: boolean;
  /** 不可解码帧的细分原因（D-07 稳定机器码，如 webp-lossy-unsupported）；可解码帧无此字段。 */
  decodeReason?: string;
}

export interface BufferMetadata {
  sourceId: string;
  frames: number;
  keyframes: number;
  bytes: number;
  dropped: number;
  captureErrors: number;
  mode: SamplingMode;
  windowSec: number;
  sampling: boolean;
  oldestAt?: number;
  newestAt?: number;
}

export interface CapturedImage {
  bytes: Buffer;
  mediaType: string;
}

/** 画面源提供面：装配层为每类源注册一个实现（文件/浏览器视口）。 */
export interface VisualSourceProvider {
  kind: VisualSourceKind;
  /** 列源（按调用上下文）：文件源只列已入缓冲的＋提示形态。 */
  describe(ctx: VisualCallContext, buffers: VisualBufferService): VisualSourceDescriptor[];
  /** 捕获一帧原始字节；不可捕获回 null（原因经 describe 的 note）。 */
  capture(ctx: VisualCallContext, sourceId: string): Promise<CapturedImage | null>;
}

/** 工具/装配调用上下文（与 ToolCallContext 同源字段的子集）。 */
export interface VisualCallContext {
  sessionId: string;
  botId: string;
  actor?: { userId?: string; botId?: string };
}

/**
 * 敏感源启用授权判定面（一期骨架、二期接实）：sensitive 源在启
 * 用/捕获前必过此判定；缺省实现恒拒。真实现为 runtime/
 * senses-grants.ts 的 SensesGrants（逐源落账、task/always 两
 * 档作用域、落盘恢复）；sessionId 供 task 档按任务树边界（会
 * 话近似）判定，缺席时只认 always——判定点位置自一期钉死，
 * 二期只换实现不换判定点。
 */
export interface SensesGrantStore {
  sensitiveSourceAllowed(botId: string, sourceId: string, sessionId?: string): boolean;
}

export const DENY_ALL_GRANTS: SensesGrantStore = {
  sensitiveSourceAllowed: () => false,
};

interface SourceBuffer {
  frames: VisualFrame[];
  dropped: number;
  captureErrors: number;
  mode: SamplingMode;
  lastAccessAt: number;
  timer: ReturnType<typeof setInterval> | undefined;
  capturing: boolean;
}

export interface VisualBufferOptions {
  now?: () => number;
  windowMs?: number;
  perSourceCapBytes?: number;
  totalCapBytes?: number;
  dropThreshold?: number;
  sceneThreshold?: number;
  grants?: SensesGrantStore;
  /** 采样间隔覆写（测试用；缺省 SAMPLING_INTERVAL_MS 定版值）。 */
  samplingIntervalMs?: Partial<Record<SamplingMode, number>>;
  /**
   * 留存帧钩子（二期 eye_watch 消费面）：一帧通过变化检测被留
   * 存时同步回调（带与上一留存帧的 diff；投递决策——关键帧/
   * 阈值/预算闸——在钩子实现侧，缓冲层只报信）。钩子抛错不许
   * 打断入缓冲主程（订阅是旁路面，眼睛本体优先）。
   */
  onFrameKept?: (botId: string, sourceId: string, frame: VisualFrame, diff?: number) => void;
}

export class VisualBufferService {
  private readonly now: () => number;
  private readonly windowMs: number;
  private readonly perSourceCapBytes: number;
  private readonly totalCapBytes: number;
  private readonly dropThreshold: number;
  private readonly sceneThreshold: number;
  private readonly grants: SensesGrantStore;
  private readonly onFrameKept: VisualBufferOptions["onFrameKept"];
  private readonly samplingIntervalMs: Record<SamplingMode, number>;
  private readonly providers = new Map<VisualSourceKind, VisualSourceProvider>();
  /** botId → sourceId → 缓冲。纯内存，进程退出即亡。 */
  private readonly byBot = new Map<string, Map<string, SourceBuffer>>();
  private readonly lastCaptureAt = new Map<string, number>();

  constructor(options: VisualBufferOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.windowMs = options.windowMs ?? VISUAL_WINDOW_MS;
    this.perSourceCapBytes = options.perSourceCapBytes ?? VISUAL_PER_SOURCE_CAP_BYTES;
    this.totalCapBytes = options.totalCapBytes ?? VISUAL_TOTAL_CAP_BYTES;
    this.dropThreshold = options.dropThreshold ?? CHANGE_DROP_THRESHOLD;
    this.sceneThreshold = options.sceneThreshold ?? CHANGE_SCENE_THRESHOLD;
    this.grants = options.grants ?? DENY_ALL_GRANTS;
    this.onFrameKept = options.onFrameKept;
    this.samplingIntervalMs = {
      scan: options.samplingIntervalMs?.scan ?? SAMPLING_INTERVAL_MS.scan,
      inspect: options.samplingIntervalMs?.inspect ?? SAMPLING_INTERVAL_MS.inspect,
    };
  }

  registerProvider(provider: VisualSourceProvider): void {
    this.providers.set(provider.kind, provider);
  }

  providerFor(sourceId: string): VisualSourceProvider | undefined {
    if (sourceId === "browser") return this.providers.get("browser");
    if (sourceId.startsWith("file:")) return this.providers.get("file");
    // 推送型敏感源：源 id 即类目名（screen/camera/phone 恒定 id）。
    if (sourceId === "screen" || sourceId === "camera" || sourceId === "phone") {
      return this.providers.get(sourceId);
    }
    return undefined;
  }

  /** 某 bot 当前已入缓冲的源 id 清单（describe 面用，不许反调 sources 防递归）。 */
  bufferedSourceIds(botId: string): string[] {
    const botBuffers = this.byBot.get(botId);
    return botBuffers ? [...botBuffers.keys()] : [];
  }

  /** 源清单（两提供面合并）＋每源缓冲元数据。 */
  sources(ctx: VisualCallContext): { descriptors: VisualSourceDescriptor[]; metadata: BufferMetadata[] } {
    const descriptors: VisualSourceDescriptor[] = [];
    for (const provider of this.providers.values()) {
      descriptors.push(...provider.describe(ctx, this));
    }
    const metadata: BufferMetadata[] = [];
    const botBuffers = this.byBot.get(ctx.botId);
    if (botBuffers) {
      for (const sourceId of botBuffers.keys()) metadata.push(this.metadata(ctx.botId, sourceId));
    }
    return { descriptors, metadata };
  }

  /** 敏感门：sensitive 源未获授权时捕获/启用一律响亮拒绝。 */
  assertSourceAllowed(ctx: VisualCallContext, descriptor: VisualSourceDescriptor): void {
    if (descriptor.sensitivity === "sensitive" && !this.grants.sensitiveSourceAllowed(ctx.botId, descriptor.id, ctx.sessionId)) {
      throw new Error(
        `visual source "${descriptor.id}" is a sensitive source and is not enabled for this bot (sensitive sources require an enable grant; none is in force)`,
      );
    }
  }

  private bufferFor(botId: string, sourceId: string): SourceBuffer {
    let botBuffers = this.byBot.get(botId);
    if (!botBuffers) {
      botBuffers = new Map();
      this.byBot.set(botId, botBuffers);
    }
    let buffer = botBuffers.get(sourceId);
    if (!buffer) {
      buffer = { frames: [], dropped: 0, captureErrors: 0, mode: "scan", lastAccessAt: this.now(), capturing: false, timer: undefined };
      botBuffers.set(sourceId, buffer);
    }
    return buffer;
  }

  private pruneWindow(buffer: SourceBuffer): void {
    const cutoff = this.now() - this.windowMs;
    // 窗口外帧出清，但永远保留最新一帧（回看的锚）。
    while (buffer.frames.length > 1 && buffer.frames[0]!.at < cutoff) buffer.frames.shift();
  }

  private enforceCaps(botId: string, keep: VisualFrame): void {
    const botBuffers = this.byBot.get(botId);
    if (!botBuffers) return;
    const evict = (buffer: SourceBuffer): boolean => {
      const idx = buffer.frames.findIndex((f) => f !== keep && !f.keyframe);
      if (idx >= 0) {
        buffer.frames.splice(idx, 1);
        return true;
      }
      const kIdx = buffer.frames.findIndex((f) => f !== keep);
      if (kIdx >= 0) {
        buffer.frames.splice(kIdx, 1);
        return true;
      }
      return false;
    };
    for (const buffer of botBuffers.values()) {
      let bytes = buffer.frames.reduce((sum, f) => sum + f.bytes.length, 0);
      while (bytes > this.perSourceCapBytes) {
        const before = buffer.frames.reduce((sum, f) => sum + f.bytes.length, 0);
        if (!evict(buffer)) break;
        bytes = buffer.frames.reduce((sum, f) => sum + f.bytes.length, 0);
        if (bytes >= before) break;
      }
    }
    let total = 0;
    for (const buffer of botBuffers.values()) total += buffer.frames.reduce((s, f) => s + f.bytes.length, 0);
    while (total > this.totalCapBytes) {
      let progressed = false;
      for (const buffer of botBuffers.values()) {
        if (total <= this.totalCapBytes) break;
        const before = buffer.frames.reduce((s, f) => s + f.bytes.length, 0);
        if (evict(buffer)) {
          total -= before - buffer.frames.reduce((s, f) => s + f.bytes.length, 0);
          progressed = true;
        }
      }
      if (!progressed) break;
    }
  }

  /**
   * 入缓冲一帧（变化检测＋配额在此收口）：回 kept 状态——被判无
   * 变化丢弃时 kept=false 且 dropped 已计数。
   */
  ingest(
    botId: string,
    sourceId: string,
    captured: CapturedImage,
    opts?: { touchAccess?: boolean },
  ): { kept: boolean; frame?: VisualFrame; diff?: number } {
    const buffer = this.bufferFor(botId, sourceId);
    // 租约（lastAccessAt）只由显式看（工具调用）续：采样 tick 自己
    // 的捕获不许续租，否则停采条件（闲置超窗）永不成立、采样永生
    // （1.8.33 修复：采样 tick 经 captureNow 传 touchAccess=false）。
    if (opts?.touchAccess !== false) buffer.lastAccessAt = this.now();
    this.pruneWindow(buffer);
    const frame = buildFrame(captured, this.now());
    const lastKept = buffer.frames[buffer.frames.length - 1];
    let diff: number | undefined;
    if (frame.gray && lastKept?.gray) {
      diff = grayMeanAbsDiff(frame.gray, lastKept.gray);
      if (diff < this.dropThreshold) {
        buffer.dropped += 1;
        return { kept: false, diff };
      }
      if (diff > this.sceneThreshold) frame.keyframe = true;
    } else if (!lastKept) {
      frame.keyframe = true;
    }
    buffer.frames.push(frame);
    this.lastCaptureAt.set(botId, frame.at);
    this.enforceCaps(botId, frame);
    if (this.onFrameKept) {
      try {
        this.onFrameKept(botId, sourceId, frame, diff);
      } catch {
        // 订阅投递是旁路面：钩子失败不许打断入缓冲（见选项注释）。
      }
    }
    return diff !== undefined ? { kept: true, frame, diff } : { kept: true, frame };
  }

  /**
   * 捕获一帧并入缓冲（工具 look 与采样器共用）：提供面缺失/捕获
   * 失败响亮抛错（采样器侧捕获后计数吞错，见 tickSampling）。
   */
  async captureNow(
    ctx: VisualCallContext,
    sourceId: string,
    opts?: { sampler?: boolean },
  ): Promise<{ kept: boolean; frame?: VisualFrame; diff?: number }> {
    const provider = this.providerFor(sourceId);
    if (!provider) throw new Error(`unknown visual source "${sourceId}" (see eye_sources for the live list)`);
    const descriptor = provider.describe(ctx, this).find((d) => d.id === sourceId);
    if (descriptor) this.assertSourceAllowed(ctx, descriptor);
    const captured = await provider.capture(ctx, sourceId);
    if (!captured) {
      const buffer = this.bufferFor(ctx.botId, sourceId);
      buffer.captureErrors += 1;
      throw new Error(descriptor?.note ?? `visual source "${sourceId}" cannot capture right now`);
    }
    return this.ingest(ctx.botId, sourceId, captured, { touchAccess: opts?.sampler !== true });
  }

  /** 采样启停：look 时按模式起（浏览器源）；文件源静态单帧不起采样。 */
  ensureSampling(ctx: VisualCallContext, sourceId: string, mode: SamplingMode): void {
    if (sourceId === "file" || sourceId.startsWith("file:")) return;
    const buffer = this.bufferFor(ctx.botId, sourceId);
    buffer.mode = mode;
    buffer.lastAccessAt = this.now();
    if (buffer.timer) {
      // 模式变更＝换间隔：重建定时器。
      clearInterval(buffer.timer);
      buffer.timer = undefined;
    }
    const timer = setInterval(() => {
      void this.tickSampling(ctx, sourceId);
    }, this.samplingIntervalMs[mode]);
    timer.unref?.();
    buffer.timer = timer;
  }

  private async tickSampling(ctx: VisualCallContext, sourceId: string): Promise<void> {
    const buffer = this.byBot.get(ctx.botId)?.get(sourceId);
    if (!buffer) return;
    // 闲置超窗即停采样（缓冲本身随窗口老化，采样不许无限跑）。
    if (this.now() - buffer.lastAccessAt > this.windowMs) {
      this.stopSampling(ctx.botId, sourceId);
      return;
    }
    if (buffer.capturing) return;
    buffer.capturing = true;
    try {
      // sampler=true：tick 捕获不续租约（见 ingest），闲置超窗必停。
      await this.captureNow(ctx, sourceId, { sampler: true });
    } catch {
      // 采样期捕获失败只吞错（captureNow 已记 captureErrors）：
      // 采样是后台面，失败不许打断前台。
    } finally {
      buffer.capturing = false;
    }
  }

  /**
   * 订阅驱动的采样续租（二期 eye_watch）：订阅是用户/模型在册
   * 的常设指令，由订阅服务在自己的清扫节拍上显式续租——与
   * 1.8.33 钉死的「采样 tick 不许自续租」不冲突：续租的决定权
   * 在订阅（有主之物），不在采样器（无主自转）。无活定时器时
   * 不动作（不许凭续租把采样器从无到有拉起来）。
   */
  renewSampling(botId: string, sourceId: string): boolean {
    const buffer = this.byBot.get(botId)?.get(sourceId);
    if (!buffer?.timer) return false;
    buffer.lastAccessAt = this.now();
    return true;
  }

  stopSampling(botId: string, sourceId: string): void {
    const buffer = this.byBot.get(botId)?.get(sourceId);
    if (buffer?.timer) {
      clearInterval(buffer.timer);
      buffer.timer = undefined;
    }
  }

  /** 最新帧（无帧回 undefined）。touch=true 时刷新访问时刻（采样续命）。 */
  latestFrame(botId: string, sourceId: string, touch = false): VisualFrame | undefined {
    const buffer = this.byBot.get(botId)?.get(sourceId);
    if (!buffer) return undefined;
    if (touch) buffer.lastAccessAt = this.now();
    this.pruneWindow(buffer);
    return buffer.frames[buffer.frames.length - 1];
  }

  /** 某时刻之前最近的帧（rewind 用）：at 缺省＝最新。 */
  frameAtOrBefore(botId: string, sourceId: string, at: number): VisualFrame | undefined {
    const buffer = this.byBot.get(botId)?.get(sourceId);
    if (!buffer) return undefined;
    this.pruneWindow(buffer);
    let best: VisualFrame | undefined;
    for (const frame of buffer.frames) {
      if (frame.at <= at) best = frame;
      else break;
    }
    return best ?? buffer.frames[0];
  }

  frames(botId: string, sourceId: string): readonly VisualFrame[] {
    const buffer = this.byBot.get(botId)?.get(sourceId);
    if (!buffer) return [];
    this.pruneWindow(buffer);
    return buffer.frames;
  }

  metadata(botId: string, sourceId: string): BufferMetadata {
    const buffer = this.byBot.get(botId)?.get(sourceId);
    const base: BufferMetadata = {
      sourceId,
      frames: 0,
      keyframes: 0,
      bytes: 0,
      dropped: 0,
      captureErrors: 0,
      mode: "scan",
      windowSec: Math.round(this.windowMs / 1000),
      sampling: false,
    };
    if (!buffer) return base;
    this.pruneWindow(buffer);
    return {
      sourceId,
      frames: buffer.frames.length,
      keyframes: buffer.frames.filter((f) => f.keyframe).length,
      bytes: buffer.frames.reduce((s, f) => s + f.bytes.length, 0),
      dropped: buffer.dropped,
      captureErrors: buffer.captureErrors,
      mode: buffer.mode,
      windowSec: Math.round(this.windowMs / 1000),
      sampling: buffer.timer !== undefined,
      ...(buffer.frames.length
        ? { oldestAt: buffer.frames[0]!.at, newestAt: buffer.frames[buffer.frames.length - 1]!.at }
        : {}),
    };
  }

  /** 释放：停采样＋清帧（sourceId 缺省＝该 bot 全部源）。回清掉的帧数/字节。 */
  release(botId: string, sourceId?: string): { sources: number; frames: number; bytes: number } {
    const botBuffers = this.byBot.get(botId);
    if (!botBuffers) return { sources: 0, frames: 0, bytes: 0 };
    let frames = 0;
    let bytes = 0;
    let sources = 0;
    const drop = (id: string, buffer: SourceBuffer): void => {
      if (buffer.timer) clearInterval(buffer.timer);
      frames += buffer.frames.length;
      bytes += buffer.frames.reduce((s, f) => s + f.bytes.length, 0);
      sources += 1;
      botBuffers.delete(id);
    };
    if (sourceId) {
      const buffer = botBuffers.get(sourceId);
      if (buffer) drop(sourceId, buffer);
    } else {
      for (const [id, buffer] of [...botBuffers.entries()]) drop(id, buffer);
    }
    if (botBuffers.size === 0) this.byBot.delete(botId);
    return { sources, frames, bytes };
  }

  /** 设置面一键清缓冲的框架侧接口（与 eye_release 同一实现）。 */
  clearBuffers(botId: string): { sources: number; frames: number; bytes: number } {
    return this.release(botId);
  }

  /** 在场指示骨架：该 bot 此刻是否有眼在采/缓冲里有帧。 */
  presence(botId: string): { eyeActive: boolean; capturing: boolean; sourcesWithFrames: number; lastCaptureAt?: number } {
    const botBuffers = this.byBot.get(botId);
    let capturing = false;
    let sourcesWithFrames = 0;
    if (botBuffers) {
      for (const buffer of botBuffers.values()) {
        if (buffer.timer) capturing = true;
        if (buffer.frames.length > 0) sourcesWithFrames += 1;
      }
    }
    const last = this.lastCaptureAt.get(botId);
    return {
      eyeActive: capturing || sourcesWithFrames > 0,
      capturing,
      sourcesWithFrames,
      ...(last !== undefined ? { lastCaptureAt: last } : {}),
    };
  }

  /** 器官就绪片段的眼睛部分（platform-facts 动态段消费）。 */
  organSummary(botId: string): { bufferedFrames: number; bufferedBytes: number; sources: number; capturing: boolean } {
    const botBuffers = this.byBot.get(botId);
    let bufferedFrames = 0;
    let bufferedBytes = 0;
    let capturing = false;
    if (botBuffers) {
      for (const buffer of botBuffers.values()) {
        bufferedFrames += buffer.frames.length;
        bufferedBytes += buffer.frames.reduce((s, f) => s + f.bytes.length, 0);
        if (buffer.timer) capturing = true;
      }
    }
    return { bufferedFrames, bufferedBytes, sources: botBuffers?.size ?? 0, capturing };
  }
}

/* —— 帧构建与图像处理（纯 TS，零依赖） —— */

/** 原始捕获 → 缓冲帧：可解码则降到 std 档 PNG＋灰度格；不可解码原样存。 */
export function buildFrame(captured: CapturedImage, at: number): VisualFrame {
  const { img: decoded, reason } = tryDecodeWithReason(captured.bytes);
  if (!decoded) {
    const dims = sniffImageDimensions(captured.bytes) ?? { width: 0, height: 0 };
    return {
      at,
      bytes: captured.bytes,
      mediaType: captured.mediaType,
      width: dims.width,
      height: dims.height,
      keyframe: false,
      gray: null,
      decodable: false,
      ...(reason ? { decodeReason: reason } : {}),
    };
  }
  const std = downscaleToLongEdge(decoded, STD_LONG_EDGE);
  return {
    at,
    bytes: encodePng(std.width, std.height, std.rgba),
    mediaType: "image/png",
    width: std.width,
    height: std.height,
    keyframe: false,
    gray: grayGrid(std),
    decodable: true,
  };
}

/**
 * 全格式解码（纯 TS，零依赖）：PNG/BMP 走框架既有路径；JPEG
 * （baseline＋扩展顺序 SOF0/SOF1＋渐进 SOF2）、GIF、WebP（VP8L 无损）走
 * image-decode 模块（夹具与参考解码器逐系数/逐像素对验）。解不出的形——
 * WebP VP8 有损、算术编码 JPEG、损坏字节——一律回 null，帧
 * 以「不可解码」诚实形态入缓冲（回执层据实标注），绝不硬解
 * 出错图冒充看懂。
 */
export function tryDecode(bytes: Buffer): DecodedPng | null {
  const format = sniffImageFormat(bytes);
  try {
    if (format === "png") return decodePng(bytes);
    if (format === "bmp") {
      const bmp = decodeBmp(bytes);
      return bmp ? { width: bmp.width, height: bmp.height, rgba: bmp.pixels } : null;
    }
    if (format === "jpeg" || format === "gif" || format === "webp") {
      const decoded = decodeImageBytes(bytes);
      return decoded ? { width: decoded.width, height: decoded.height, rgba: decoded.rgba } : null;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * tryDecode 的带原因版（D-07）：失败时 reason 是稳定机器码
 * （webp-lossy-unsupported / jpeg-progressive-incomplete /
 * jpeg-unsupported-sof / <format>-corrupt / unknown-format 等），
 * 供帧记录与 eye 回执透出，不再只有「不可解码」一个笼统口径。
 */
export function tryDecodeWithReason(bytes: Buffer): { img: DecodedPng | null; reason?: string } {
  const img = tryDecode(bytes);
  if (img) return { img };
  const outcome = decodeImageBytesWithReason(bytes);
  return { img: null, reason: outcome.reason ?? "unknown-format" };
}

/** 双线性降采样到长边上限（已在限内原样回）。 */
export function downscaleToLongEdge(img: DecodedPng, maxLongEdge: number): DecodedPng {
  const longEdge = Math.max(img.width, img.height);
  if (longEdge <= maxLongEdge) return img;
  const scale = maxLongEdge / longEdge;
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  return resizeRgba(img, width, height);
}

/** 双线性缩放（RGBA）。 */
export function resizeRgba(img: DecodedPng, width: number, height: number): DecodedPng {
  const out = Buffer.alloc(width * height * 4);
  const xRatio = img.width / width;
  const yRatio = img.height / height;
  for (let y = 0; y < height; y++) {
    const srcY = (y + 0.5) * yRatio - 0.5;
    const y0 = Math.max(0, Math.floor(srcY));
    const y1 = Math.min(img.height - 1, y0 + 1);
    const fy = Math.min(1, Math.max(0, srcY - y0));
    for (let x = 0; x < width; x++) {
      const srcX = (x + 0.5) * xRatio - 0.5;
      const x0 = Math.max(0, Math.floor(srcX));
      const x1 = Math.min(img.width - 1, x0 + 1);
      const fx = Math.min(1, Math.max(0, srcX - x0));
      const dst = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) {
        const p00 = img.rgba[(y0 * img.width + x0) * 4 + c]!;
        const p10 = img.rgba[(y0 * img.width + x1) * 4 + c]!;
        const p01 = img.rgba[(y1 * img.width + x0) * 4 + c]!;
        const p11 = img.rgba[(y1 * img.width + x1) * 4 + c]!;
        const top = p00 + (p10 - p00) * fx;
        const bottom = p01 + (p11 - p01) * fx;
        out[dst + c] = Math.round(top + (bottom - top) * fy);
      }
    }
  }
  return { width, height, rgba: out };
}

/** 裁剪像素矩形。 */
export function cropRgba(img: DecodedPng, rect: { x: number; y: number; width: number; height: number }): DecodedPng {
  const out = Buffer.alloc(rect.width * rect.height * 4);
  for (let y = 0; y < rect.height; y++) {
    const srcStart = ((rect.y + y) * img.width + rect.x) * 4;
    img.rgba.copy(out, y * rect.width * 4, srcStart, srcStart + rect.width * 4);
  }
  return { width: rect.width, height: rect.height, rgba: out };
}

/** 64×64 灰度格（亮度均值，0..1）——变化检测与对比重心的工作面。 */
export function grayGrid(img: DecodedPng): Float32Array {
  const grid = new Float32Array(GRAY_GRID * GRAY_GRID);
  for (let gy = 0; gy < GRAY_GRID; gy++) {
    const y0 = Math.floor((gy * img.height) / GRAY_GRID);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * img.height) / GRAY_GRID));
    for (let gx = 0; gx < GRAY_GRID; gx++) {
      const x0 = Math.floor((gx * img.width) / GRAY_GRID);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * img.width) / GRAY_GRID));
      let sum = 0;
      let count = 0;
      for (let y = y0; y < y1 && y < img.height; y++) {
        for (let x = x0; x < x1 && x < img.width; x++) {
          const p = (y * img.width + x) * 4;
          sum += (0.2126 * img.rgba[p]! + 0.7152 * img.rgba[p + 1]! + 0.0722 * img.rgba[p + 2]!) / 255;
          count += 1;
        }
      }
      grid[gy * GRAY_GRID + gx] = count > 0 ? sum / count : 0;
    }
  }
  return grid;
}

export function grayMeanAbsDiff(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) sum += Math.abs(a[i]! - b[i]!);
  return n > 0 ? sum / n : 0;
}

/**
 * 高对比重心（几何粗算，**不做语义**）：梯度幅值达全图最大梯
 * 度一半以上的像素的质心，回整帧归一化坐标。图近乎纯色（最大
 * 梯度≈0）时回 undefined。阈值相对最大值取——高对比像素哪怕
 * 只占少数（一条缝）也算数，不许用分位数把稀疏边缘误判成纯色。
 */
export function highContrastCentroid(img: DecodedPng): NormalizedPoint | undefined {
  const lum = new Float32Array(img.width * img.height);
  for (let i = 0; i < img.width * img.height; i++) {
    const p = i * 4;
    lum[i] = 0.2126 * img.rgba[p]! + 0.7152 * img.rgba[p + 1]! + 0.0722 * img.rgba[p + 2]!;
  }
  const gradAt = (x: number, y: number): number => {
    const c = lum[y * img.width + x]!;
    const r = lum[y * img.width + Math.min(img.width - 1, x + 1)]!;
    const d = lum[Math.min(img.height - 1, y + 1) * img.width + x]!;
    return Math.abs(r - c) + Math.abs(d - c);
  };
  let maxGrad = 0;
  const grads = new Float32Array(img.width * img.height);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const g = gradAt(x, y);
      grads[y * img.width + x] = g;
      if (g > maxGrad) maxGrad = g;
    }
  }
  if (maxGrad <= 4) return undefined; // 近纯色：没有可指的高对比区
  const threshold = maxGrad * 0.5;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (grads[y * img.width + x]! >= threshold) {
        sx += x;
        sy += y;
        n += 1;
      }
    }
  }
  if (n === 0) return undefined;
  return pixelsToPoint(sx / n, sy / n, img.width, img.height);
}

/**
 * 推荐点击点（设计 §2.5）：严格几何——区域中心＋高对比重心，
 * 回执文案必须显式声明不做语义（工具层负责措辞）。
 */
export function recommendedClickPoints(
  img: DecodedPng,
  region: NormalizedRegion,
): { center: NormalizedPoint; contrastCentroid?: NormalizedPoint } {
  const centroid = highContrastCentroid(img);
  return {
    center: regionCenter(region),
    ...(centroid ? { contrastCentroid: centroid } : {}),
  };
}

/* —— 网格叠加（3×5 点阵数字字体，只画线与坐标数） —— */

const DIGIT_GLYPHS: Record<string, readonly number[]> = {
  "0": [0b111, 0b101, 0b101, 0b101, 0b111],
  "1": [0b010, 0b010, 0b010, 0b010, 0b010],
  "2": [0b111, 0b001, 0b111, 0b100, 0b111],
  "3": [0b111, 0b001, 0b111, 0b001, 0b111],
  "4": [0b101, 0b101, 0b111, 0b001, 0b001],
  "5": [0b111, 0b100, 0b111, 0b001, 0b111],
  "6": [0b111, 0b100, 0b111, 0b101, 0b111],
  "7": [0b111, 0b001, 0b001, 0b010, 0b010],
  "8": [0b111, 0b101, 0b111, 0b101, 0b111],
  "9": [0b111, 0b101, 0b111, 0b001, 0b111],
};

function drawLabel(img: DecodedPng, text: string, originX: number, originY: number, scale: number): void {
  const setPx = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
    const p = (y * img.width + x) * 4;
    img.rgba[p] = 255;
    img.rgba[p + 1] = 64;
    img.rgba[p + 2] = 64;
    img.rgba[p + 3] = 255;
  };
  let cx = originX;
  for (const ch of text) {
    const glyph = DIGIT_GLYPHS[ch];
    if (glyph) {
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 3; col++) {
          if ((glyph[row]! >> (2 - col)) & 1) {
            for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) setPx(cx + col * scale + dx, originY + row * scale + dy);
          }
        }
      }
    }
    cx += 4 * scale;
  }
}

/**
 * 网格叠加：每 density 归一化单位一条半透明红线，左上边缘标坐标
 * 数。返回新图（不改原图）。
 */
export function overlayGrid(img: DecodedPng, density: GridDensity): DecodedPng {
  const out: DecodedPng = { width: img.width, height: img.height, rgba: Buffer.from(img.rgba) };
  const paint = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= out.width || y >= out.height) return;
    const p = (y * out.width + x) * 4;
    out.rgba[p] = Math.round(out.rgba[p]! * 0.4 + 255 * 0.6);
    out.rgba[p + 1] = Math.round(out.rgba[p + 1]! * 0.4 + 40 * 0.6);
    out.rgba[p + 2] = Math.round(out.rgba[p + 2]! * 0.4 + 40 * 0.6);
    out.rgba[p + 3] = 255;
  };
  for (let v = density; v < 1000; v += density) {
    const px = Math.round((v / 1000) * out.width);
    for (let y = 0; y < out.height; y++) paint(px, y);
    const py = Math.round((v / 1000) * out.height);
    for (let x = 0; x < out.width; x++) paint(x, py);
  }
  const scale = Math.max(1, Math.round(out.width / 640));
  for (let v = density; v < 1000; v += density) {
    const px = Math.round((v / 1000) * out.width);
    drawLabel(out, String(v), Math.min(out.width - 14 * scale, px + 2), 2, scale);
    const py = Math.round((v / 1000) * out.height);
    drawLabel(out, String(v), 2, Math.min(out.height - 7 * scale, py + 2), scale);
  }
  return out;
}

/** region 参数的统一解析（工具层共用）：非法/退化回 undefined。 */
export function parseRegionArg(args: Record<string, unknown>): NormalizedRegion | undefined {
  return clampNormalizedRegion({
    x0: args.x0,
    y0: args.y0,
    x1: args.x1,
    y1: args.y1,
  });
}
