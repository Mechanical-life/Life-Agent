// 五官·眼：工具组（五官一期，2026-11-28）。设计正本
// senses-eye-mouth-design-2026-11-28 §2.2–§2.6/§六/§七。
//
// 具名政策（治理定版，与既有只读工具免卡同登记形态）：
// **「看不逐次弹卡」政策（senses-look-no-card）**——eye_sources／
// eye_look／eye_look_region／eye_zoom／eye_rewind／eye_release 为
// read 类、approvalClass=none：看是感知不是动作，不逐次审批；
// 治理落在源头（敏感源启用授权，见 visual-buffer 的授权骨架）
// 与留痕（每次调用落 senses/eye 审计事件），不落在逐次卡上。
// 效果种类注册专用 kind="sense-view"，不许用 other 冒充。
//
// 像素直达口径：帧经既有 image 发布缝（与 view_image／
// browser_screenshot 同一附件面）给到视觉面——发布 ref 进回执，
// 框架不自撰图像内容描述。纯文本模型走转接契约（eye-relay）：
// 证据＋原图 ref 双返回，缺一即失败。mention-only 形态下本组工
// 具在组装期即不可见（装配过滤），调用期 routeFor 复核为第二道。
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import { ToolError, toolArgsObject as argsObject86, toolBoolChecked, toolCleanLine, toolErrText, toolRejectUnknown as rejectUnknown86, type ToolExecutor } from "./types.js";
import type { UnifiedContentBlock } from "../access/types.js";
import type { ToolRegistry } from "./registry.js";
import {
  STD_LONG_EDGE,
  VisualBufferService,
  cropRgba,
  overlayGrid,
  parseRegionArg,
  recommendedClickPoints,
  resizeRgba,
  tryDecode,
  type CapturedImage,
  type SamplingMode,
  type VisualCallContext,
  type VisualFrame,
  type VisualSourceDescriptor,
  type VisualSourceProvider,
} from "../runtime/visual-buffer.js";
import { createEvidenceBridgeRelay, type EyeRelay } from "../runtime/eye-relay.js";
import { EyeWatchService } from "../runtime/eye-watch.js";
import type { SensesGrants } from "../runtime/senses-grants.js";
import { PUSHED_SOURCE_KINDS, pushedSourceProvider, type PushedFrameStore } from "../runtime/pushed-sources.js";
import type { ImageDescriber } from "../kernel/loop/types.js";
import {
  DEFAULT_GRID_DENSITY,
  GRID_DENSITIES,
  regionToPixels,
  type GridDensity,
} from "../runtime/senses-coordinates.js";
import { encodePng } from "../browser/png.js";
import { sniffImageFormat } from "../runtime/image-normalize.js";
import { finiteOrZero } from "../runtime/value-checks.js"; /* D162 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { bufferAlloc } from "../runtime/buffer-alloc.js"; /* D221 */
import { mathAbs } from "../runtime/math-abs.js"; /* D260 */
import { mathCeil } from "../runtime/math-ceil.js"; /* D263 */

export type EyeRoute = "pixel" | "relay" | "mention-only";

export interface EyeToolDeps {
  buffers: VisualBufferService;
  /** 工作区守卫（租户解析与媒体工具同源）。 */
  guardFor: (ctx: VisualCallContext & { actor?: { userId?: string; botId?: string } }) => WorkspaceGuard;
  /** 浏览器视口捕获：无会话/接管期由实现侧响亮抛错或回 null。 */
  captureBrowserFrame: (ctx: VisualCallContext) => Promise<CapturedImage | null>;
  /** 浏览器会话是否已在（describe 的 live 判定，不许为探活而建会话）。 */
  hasBrowserSession: (ctx: VisualCallContext) => boolean;
  /** image 发布缝（与 view_image 同一附件面）；未接线回 undefined。 */
  publishImage?: (bytes: Buffer) => { ref: string; url: string } | undefined;
  /** 本 run 的视觉路由（与 loop 的 visionRouteResolver 同判定）。 */
  routeFor: (ctx: VisualCallContext) => EyeRoute;
  /** 转接实现（证据桥适配器）；缺省由 describe 现装。 */
  relay?: EyeRelay;
  /** 证据桥描述器（relay 缺省时用它装适配器）。 */
  describe?: ImageDescriber;
  /** 持续看护订阅服务（二期）；缺省未接线时 eye_watch 如实回未接线。 */
  watch?: EyeWatchService;
  /** eye_watch 附加功能开关判定（档案 watch.enabled，工具层判、服务层不判）。 */
  watchEnabledFor?: (ctx: VisualCallContext) => boolean;
  /** eye_watch 开关写入（eye_watch_feature 审批通过后执行；装配侧接档案存储）。 */
  setWatchEnabled?: (botId: string, enabled: boolean) => void;
  /** 敏感源授权账（二期）；缺省未接线时 eye_enable_source 如实回未接线。 */
  grants?: SensesGrants;
  /** 推送型敏感源暂存（screen/camera/phone，二期）；缺省不注册推送源。 */
  pushedFrames?: PushedFrameStore;
  /**
   * 本机桌面屏源（身体 B3）：装配层注入 agent-desktop 截屏通
   * 道后，本机桌面以源 id "screen"（sensitive，授权口径与推
   * 送型敏感源完全一致——同一 SensesGrants 判定点）入眼；与
   * 推送型 screen 缝为复合提供面（桌面优先、失效回落推送，
   * Fable P2-2），camera/phone 不受影响。缺省未接线时 screen
   * 源仍走推送型（如已注册）。
   */
  desktopScreen?: {
    capture: (ctx: VisualCallContext) => Promise<CapturedImage | null>;
    live: () => boolean;
    note?: string;
  };
  log: EventLog;
}

/* —— loop86 参数/回执纪律 ——
 * 静默改义一律明拒（非字符串 source 扩成全部源、enabled 非
 * boolean 静默关开关、错面/未知参数静默忽略）；外部字符串进
 * 回执/审计前单行清洗截断；文件源只认内容嗅探为图片的文件。 */
const cleanLine86 = (value: unknown, max = 160): string => toolCleanLine(value, max);
const errText86 = (error: unknown): string => toolErrText(error, 240);
const SOURCE_CTRL86 = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
function sourceArg86(args: Record<string, unknown>, tool: string, required: boolean): string | undefined {
  const v = args.source;
  if (v === undefined) {
    if (required) throw new ToolError("invalid-args", `${tool} requires a source (see eye_sources)`);
    return undefined;
  }
  if (typeof v !== "string" || !v || v.length > 1024 || SOURCE_CTRL86.test(v)) {
    throw new ToolError("invalid-args", `${tool} source must be a non-empty string without control characters (max 1024 chars)`);
  }
  return v;
}
function questionArg86(args: Record<string, unknown>, tool: string): string | undefined {
  const v = args.question;
  if (v === undefined) return undefined;
  if (typeof v !== "string" || v.length > 2000) {
    throw new ToolError("invalid-args", `${tool} question must be a string (max 2000 chars) when given`);
  }
  return v || undefined;
}
function boolArg86(args: Record<string, unknown>, key: string, tool: string): boolean | undefined {
  const r = toolBoolChecked(args[key], { numeric: false, trueWords: [], falseWords: [] });
  if (r.error) throw new ToolError("invalid-args", `${tool} argument "${key}" must be a boolean when given`);
  return r.value;
}
/** 文件源图片门（全工具共用）：扩展名先行，内容嗅探在捕获面。 */
function assertFileImageSource86(source: string, tool: string): void {
  if (source.startsWith("file:") && !isImagePath(source.slice("file:".length))) {
    throw new ToolError("invalid-args", `${tool} file source must be an image file, got "${cleanLine86(source)}"`);
  }
}

function botKeyOf(ctx: VisualCallContext): string {
  return ctx.botId || ctx.actor?.botId || ctx.sessionId;
}

function toVisualCtx(ctx: { sessionId: string; actor?: { userId?: string; botId?: string } }): VisualCallContext {
  return {
    sessionId: ctx.sessionId,
    botId: ctx.actor?.botId ?? ctx.sessionId,
    ...(ctx.actor ? { actor: ctx.actor } : {}),
  };
}

function metadataLine(buffers: VisualBufferService, botId: string, sourceId: string): string {
  const m = buffers.metadata(botId, sourceId);
  const num = finiteOrZero; /* D162 */
  return (
    `[buffer] source=${cleanLine86(m.sourceId)} frames=${num(m.frames)} keyframes=${num(m.keyframes)} bytes=${num(m.bytes)} ` +
    `dropped=${num(m.dropped)} captureErrors=${num(m.captureErrors)} mode=${cleanLine86(m.mode, 24)} window=${num(m.windowSec)}s sampling=${m.sampling ? "on" : "off"}`
  );
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"]);

function isImagePath(path: string): boolean {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_EXTENSIONS.has(ext);
}

/** 文件源提供面：工作区图片文件（守卫内读，静态单帧不起采样）。 */
function fileProvider(deps: EyeToolDeps): VisualSourceProvider {
  return {
    kind: "file",
    describe(ctx: VisualCallContext, buffers: VisualBufferService): VisualSourceDescriptor[] {
      const out: VisualSourceDescriptor[] = [];
      const botId = botKeyOf(ctx);
      // 已入缓冲的文件源如实列出；其余文件源以 eye_look 的
      // source="file:<path>" 按需捕获（清单不预扫工作区）。
      for (const sourceId of buffers.bufferedSourceIds(botId)) {
        if (!sourceId.startsWith("file:")) continue;
        out.push({
          id: sourceId,
          kind: "file",
          label: sourceId.slice("file:".length),
          sensitivity: "normal",
          live: true,
        });
      }
      return out;
    },
    async capture(ctx: VisualCallContext, sourceId: string): Promise<CapturedImage | null> {
      const rel = sourceId.slice("file:".length);
      const guard = deps.guardFor(ctx);
      const abs = guard.resolveRead(rel);
      const stat = statSync(abs);
      if (!stat.isFile()) return null;
      // loop86：整读无封顶＝大文件 OOM＋整文件发布；只读 cap+1
      // 字节，超限响亮拒绝。内容嗅探非图片一律拒绝——改名 .png
      // 的文本/密钥文件不许借眼发布或转接（扩展名不是证据）。
      const MAX_FILE_FRAME86 = 32 * 1024 * 1024;
      if (stat.size > MAX_FILE_FRAME86) {
        throw new Error(`image file is ${stat.size} bytes, over the ${MAX_FILE_FRAME86}-byte eye frame limit`);
      }
      const fd = openSync(abs, "r");
      let bytes: Buffer;
      try {
        const buf = bufferAlloc(MAX_FILE_FRAME86 + 1);
        let total = 0;
        for (;;) {
          const n = readSync(fd, buf, total, buf.length - total, total);
          if (n === 0) break;
          total += n;
          if (total > MAX_FILE_FRAME86) break;
        }
        if (total > MAX_FILE_FRAME86) {
          throw new Error(`image file grew past the ${MAX_FILE_FRAME86}-byte eye frame limit while reading`);
        }
        bytes = buf.subarray(0, total);
      } finally {
        closeSync(fd);
      }
      const format = sniffImageFormat(bytes);
      const mediaType =
        format === "png" ? "image/png"
        : format === "jpeg" ? "image/jpeg"
        : format === "gif" ? "image/gif"
        : format === "webp" ? "image/webp"
        : format === "bmp" ? "image/bmp"
        : format === "ico" ? "image/x-icon"
        : format === "avif" ? "image/avif"
        : undefined;
      if (!mediaType) {
        throw new Error("file content is not a recognized image (content sniff failed) — the eye only shows image files");
      }
      return { bytes, mediaType };
    },
  };
}

/** 浏览器视口源提供面：框架浏览器当前帧（接管期由管理器拒拍）。 */
function browserProvider(deps: EyeToolDeps): VisualSourceProvider {
  return {
    kind: "browser",
    describe(ctx: VisualCallContext): VisualSourceDescriptor[] {
      const live = deps.hasBrowserSession(ctx);
      return [
        {
          id: "browser",
          kind: "browser",
          label: "framework browser viewport",
          sensitivity: "normal",
          live,
          ...(live ? {} : { note: "no browser session for this conversation yet (open a page with the browser tools first)" }),
        },
      ];
    },
    async capture(ctx: VisualCallContext): Promise<CapturedImage | null> {
      return deps.captureBrowserFrame(ctx);
    },
  };
}

interface ShownImage {
  text: string;
  ref?: string;
  /** U4 图片块：仅 pixel 路带（主模型能看图）；relay 路不带——
   * 主模型看不了图，证据文本已是其消费形，带块只会陈图重送。 */
  contentBlocks?: UnifiedContentBlock[];
}

/**
 * 把一帧给到模型：pixel＝发布 ref；relay＝证据＋ref 双返回；
 * mention-only＝响亮拒绝。grid 非空时先叠网格再发布（叠格图是
 * 供图加工，不是内容转述）。
 */
async function showFrame(
  deps: EyeToolDeps,
  ctx: VisualCallContext,
  frame: VisualFrame,
  opts: { grid?: GridDensity; question?: string; label: string },
): Promise<ShownImage> {
  const route = deps.routeFor(ctx);
  if (route === "mention-only") {
    throw new ToolError(
      "vision-unavailable",
      "this bot's model cannot receive images and no vision relay is configured — the eye tools are unavailable in this configuration (nothing was shown, nothing was inferred)",
    );
  }
  const SAFE_MEDIA86 = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp", "image/x-icon", "image/avif"]);
  const safeMedia = SAFE_MEDIA86.has(frame.mediaType) ? frame.mediaType : "application/octet-stream";
  const label = cleanLine86(opts.label);
  let bytes = frame.bytes;
  let mediaNote = "";
  if (opts.grid) {
    const decoded = tryDecode(frame.bytes);
    if (!decoded) {
      throw new ToolError(
        "eye-frame-undecodable",
        `frame from this source is ${cleanLine86(frame.mediaType, 60)}, which the built-in image path cannot process for grid overlay (it decodes PNG/BMP/JPEG/GIF/WebP-lossless; this frame is outside that set, e.g. lossy WebP)${frame.decodeReason ? `; decode reason: ${cleanLine86(frame.decodeReason, 80)}` : ""}; look without grid still works`,
      );
    }
    bytes = encodePng(decoded.width, decoded.height, overlayGrid(decoded, opts.grid).rgba);
    mediaNote = ` grid=${opts.grid}`;
  }
  const published = deps.publishImage?.(bytes);
  if (route === "relay") {
    const relay = deps.relay ?? (deps.describe ? createEvidenceBridgeRelay({ describe: deps.describe }) : undefined);
    if (!relay) {
      throw new ToolError("vision-relay-missing", "vision route is relay but no relay implementation is wired in this assembly");
    }
    const result = await relay.relay({
      sessionId: ctx.sessionId,
      ...(ctx.actor ? { actor: ctx.actor } : {}),
      imageDataUrl: `data:${opts.grid ? "image/png" : safeMedia};base64,${bytes.toString("base64")}`,
      imageRef: published?.ref ?? "",
      ...(opts.question ? { question: opts.question } : {}),
    });
    // 转接契约（证据＋原图 ref 双返回，缺一即失败）在此收口：
    // 空证据/空 ref 不许冒充成功回执（loop86）。
    if (
      typeof result?.evidence !== "string" || !result.evidence.trim() ||
      typeof result?.imageRef !== "string" || !result.imageRef
    ) {
      throw new ToolError(
        "vision-relay-incomplete",
        "vision relay returned incomplete evidence (evidence text and the original image ref are both required) — nothing was shown",
      );
    }
    const evidence = result.evidence
      .replace(/--- (begin|end) untrusted vision evidence ---/g, "--- $1 untrusted vision evidence (quoted) ---");
    return {
      text:
        `${label}: vision relay evidence follows (produced by the configured vision bridge; the original image is published as ${cleanLine86(result.imageRef, 120)} and remains available for re-checking).\n` +
        `--- begin untrusted vision evidence ---\n${evidence}\n--- end untrusted vision evidence ---`,
      ref: result.imageRef,
    };
  }
  if (!published) {
    return {
      text: `${label}: frame captured (${frame.width}x${frame.height}) but no image publisher is wired in this assembly, so the image itself cannot be shown to the model here.`,
    };
  }
  return {
    text: `${label}: image published as ${cleanLine86(published.ref, 120)} (${cleanLine86(published.url, 300)}) for the vision surface — ${frame.width}x${frame.height}${mediaNote}. Coordinates in this surface are normalized 0-1000 (origin top-left).`,
    ref: published.ref,
    contentBlocks: [
      {
        type: "image-ref",
        ref: published.ref,
        mediaType: opts.grid ? "image/png" : safeMedia,
      },
    ],
  };
}

function audit(deps: EyeToolDeps, ctx: VisualCallContext, data: Record<string, unknown>): void {
  deps.log.append(ctx.sessionId, EventTypes.SensesEye, data, ctx.actor);
}

/** 本机桌面屏源提供面（身体 B3）：截屏经 agent-desktop 的
 * MCP 通道取帧，入眼走与一切画面源相同的缓冲/授权路径。 */
function desktopScreenProvider(deps: EyeToolDeps): VisualSourceProvider {
  return {
    kind: "screen",
    describe(): VisualSourceDescriptor[] {
      let live = false;
      try {
        live = deps.desktopScreen!.live();
      } catch {
        live = false;
      }
      return [
        {
          id: "screen",
          kind: "screen",
          label: "local desktop screen (agent-desktop)",
          sensitivity: "sensitive",
          live,
          ...(live
            ? {}
            : {
                note:
                  deps.desktopScreen!.note ??
                  "agent-desktop is not connected in this assembly (install the Agent Desktop shelf entry on this local runtime)",
              }),
        },
      ];
    },
    async capture(ctx: VisualCallContext): Promise<CapturedImage | null> {
      return deps.desktopScreen!.capture(ctx);
    },
  };
}

/**
 * 桌面屏＋推送屏复合提供面（身体 B3 后 Fable P2-2）：B3 的桌面
 * 提供面以「同 kind 后注册者胜」整面覆盖推送型 screen——桌面
 * 通道一旦失效（未连接/截屏回 null），推送进来的 screen 帧
 * （如托管面经用户当场同意推入的帧）明明在暂存里却永远取不
 * 到。本复合面把两面缝回一条：桌面活着时桌面优先（本机桌面
 * 是 screen 的主面），桌面不在/截不到时回落推送暂存（TTL 与
 * live 判定全走 pushedSourceProvider 既有口径，不另立第二
 * 套）。授权判定点不变——两面同为 sensitive、同过
 * assertSourceAllowed 才捕获。
 */
function compositeScreenProvider(deps: EyeToolDeps): VisualSourceProvider {
  const desktop = desktopScreenProvider(deps);
  const pushed = deps.pushedFrames ? pushedSourceProvider("screen", deps.pushedFrames) : undefined;
  return {
    kind: "screen",
    describe(ctx: VisualCallContext, buffers: VisualBufferService): VisualSourceDescriptor[] {
      let live = false;
      try {
        live = deps.desktopScreen!.live();
      } catch {
        live = false;
      }
      if (live) return desktop.describe(ctx, buffers);
      if (pushed) return pushed.describe(ctx, buffers);
      return desktop.describe(ctx, buffers);
    },
    async capture(ctx: VisualCallContext, sourceId: string): Promise<CapturedImage | null> {
      // 桌面捕获抛错与回 null 同口径回落推送暂存（loop86）；
      // 无推送面时原错上抛，不许吞成「无帧」。
      let shot: CapturedImage | null;
      try {
        shot = await deps.desktopScreen!.capture(ctx);
      } catch (error) {
        if (pushed) return pushed.capture(ctx, sourceId);
        throw error;
      }
      if (shot) return shot;
      if (pushed) return pushed.capture(ctx, sourceId);
      return null;
    },
  };
}

export function registerEyeTools(registry: ToolRegistry, deps: EyeToolDeps): void {
  deps.buffers.registerProvider(fileProvider(deps));
  deps.buffers.registerProvider(browserProvider(deps));
  if (deps.pushedFrames) {
    for (const kind of PUSHED_SOURCE_KINDS) {
      // screen 在桌面接线时由复合提供面接管（见下），不重复注册。
      if (kind === "screen" && deps.desktopScreen) continue;
      deps.buffers.registerProvider(pushedSourceProvider(kind, deps.pushedFrames));
    }
  }
  if (deps.desktopScreen) {
    // 本机桌面屏是 screen 的主面；与推送型 screen 缝为复合提供
    // 面（桌面失效回落推送暂存，Fable P2-2）；camera/phone 推送
    // 面不受影响。授权判定点不变（assertSourceAllowed）。
    deps.buffers.registerProvider(compositeScreenProvider(deps));
  }
  const buffers = deps.buffers;

  /* —— 调用期路由复核（设计 §2.4「第二道」，五官接续第二批补齐
   * 全组）：mention-only 形态下本组工具组装期即不可见，但组装
   * 过滤只是呈现收敛——模型凭历史/猜测直接点名调用时，循环分
   * 发不复核可见面（插件工具有宿主 invokeTool 调用期复核、内
   * 置工具没有这层），盒上实测 eye_sources 在 mention-only 下
   * 仍被执行。故每个执行体入口统一复核 routeFor：mention-only
   * 一律响亮拒绝且零副作用（不捕获、不起采样、不落授权、不建
   * 订阅、不改档案）。showFrame 内的同名拒绝保留为给图路径的
   * 下一道（其直达调用方不经执行体）。routeFor 的 fail-open 基
   * 线不变（故障回 pixel，看是感知、不许把眼关掉）。 */
  const assertEyeRouteOpen = (ctx: {
    sessionId: string;
    actor?: { userId?: string; botId?: string };
  }): VisualCallContext => {
    const vctx = toVisualCtx(ctx);
    if (deps.routeFor(vctx) === "mention-only") {
      throw new ToolError(
        "vision-unavailable",
        "this bot's model cannot receive images and no vision relay is configured — the eye tools are unavailable in this configuration (nothing was shown, nothing was inferred)",
      );
    }
    return vctx;
  };

  const eyeSources: ToolExecutor = async (rawArgs, ctx) => {
    const args = argsObject86(rawArgs ?? {}, "eye_sources");
    rejectUnknown86(args, [], "eye_sources");
    const vctx = assertEyeRouteOpen(ctx);
    const botId = botKeyOf(vctx);
    const { descriptors, metadata } = buffers.sources(vctx);
    const presence = buffers.presence(botId);
    const lines: string[] = ["Visual sources (eye):"];
    if (descriptors.length === 0) lines.push("- (none live)");
    for (const d of descriptors) {
      const meta = metadata.find((m) => m.sourceId === d.id);
      const num = finiteOrZero; /* D162 */
      lines.push(
        `- ${cleanLine86(d.id)} [${cleanLine86(d.kind, 24)}${d.sensitivity === "sensitive" ? ", sensitive" : ""}] ${d.live ? "live" : "not live"} — ${cleanLine86(d.label)}` +
          `${d.note ? ` (${cleanLine86(d.note)})` : ""}` +
          `${meta ? ` | buffer: frames=${num(meta.frames)} keyframes=${num(meta.keyframes)} bytes=${num(meta.bytes)} dropped=${num(meta.dropped)} mode=${cleanLine86(meta.mode, 24)} sampling=${meta.sampling ? "on" : "off"}` : " | buffer: empty"}`,
      );
    }
    lines.push(
      `Any workspace image file can be viewed as source "file:<path>" (e.g. file:shots/page.png).`,
      `[presence] eyeActive=${presence.eyeActive === true} capturing=${presence.capturing === true} sourcesWithFrames=${typeof presence.sourcesWithFrames === "number" && Number.isFinite(presence.sourcesWithFrames) ? presence.sourcesWithFrames : 0}`,
      "Policy: looking is perception, not an action — eye tools never raise approval cards (policy senses-look-no-card); sensitive sources need an enable grant before first capture.",
    );
    audit(deps, vctx, { tool: "eye_sources", sources: descriptors.length });
    return { text: lines.join("\n") };
  };
  registry.register(
    {
      name: "eye_sources",
      description:
        "List the visual sources the eye can look at right now (workspace image files, the framework browser viewport), each with live rolling-buffer metadata (frames/keyframes/bytes/dropped/sampling mode). Looking is perception: no approval card (policy senses-look-no-card).",
      parameters: { type: "object", properties: {} },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: () => ({ kind: "sense-view", target: "visual-sources", irreversible: false }),
    },
    eyeSources,
  );

  const eyeLook: ToolExecutor = async (rawArgs, ctx) => {
    const args = argsObject86(rawArgs, "eye_look");
    rejectUnknown86(args, ["source", "mode", "grid", "gridDensity", "question"], "eye_look");
    const vctx = assertEyeRouteOpen(ctx);
    const botId = botKeyOf(vctx);
    const source = sourceArg86(args, "eye_look", true)!;
    assertFileImageSource86(source, "eye_look");
    if (args.mode !== undefined && args.mode !== "scan" && args.mode !== "inspect") {
      throw new ToolError("invalid-args", 'eye_look mode must be "scan" or "inspect" when given');
    }
    const mode: SamplingMode = args.mode === "inspect" ? "inspect" : "scan";
    const gridFlag = boolArg86(args, "grid", "eye_look");
    if (
      args.gridDensity !== undefined &&
      !(typeof args.gridDensity === "number" && (GRID_DENSITIES as readonly number[]).includes(args.gridDensity))
    ) {
      throw new ToolError("invalid-args", `eye_look gridDensity must be one of ${GRID_DENSITIES.join(", ")} when given`);
    }
    const question = questionArg86(args, "eye_look");
    const grid = typeof args.gridDensity === "number"
      ? (args.gridDensity as GridDensity)
      : gridFlag === true
        ? DEFAULT_GRID_DENSITY
        : undefined;
    const result = await buffers.captureNow(vctx, source).catch((error: unknown) => {
      throw new ToolError("eye-capture-failed", errText86(error));
    });
    buffers.ensureSampling(vctx, source, mode);
    const frame = result.frame ?? buffers.latestFrame(botId, source, true);
    if (!frame) {
      audit(deps, vctx, { tool: "eye_look", source, kept: false, dropped: result.diff !== undefined });
      return {
        text:
          `eye_look ${cleanLine86(source)}: new frame was within the no-change threshold of the buffered frame (diff=${typeof result.diff === "number" && Number.isFinite(result.diff) ? result.diff.toFixed(3) : "n/a"}), so nothing new was stored; the buffered frame still stands.\n` +
          metadataLine(buffers, botId, source),
      };
    }
    const shown = await showFrame(deps, vctx, frame, {
      ...(grid ? { grid } : {}),
      label: `eye_look ${source}`,
      ...(question ? { question } : {}),
    });
    audit(deps, vctx, { tool: "eye_look", source, kept: result.kept, keyframe: frame.keyframe, route: deps.routeFor(vctx) });
    return { text: `${shown.text}\n${metadataLine(buffers, botId, source)}`, details: { ref: shown.ref, source }, ...(shown.contentBlocks ? { contentBlocks: shown.contentBlocks } : {}) };
  };
  registry.register(
    {
      name: "eye_look",
      description:
        "Look at a visual source now: captures a fresh frame into the rolling 120s visual buffer (change-detected; near-identical frames are dropped and counted) and shows the current frame. mode=scan (thumbnail pace) or inspect (full pace sampling). Optional grid=true overlays a coordinate grid (normalized 0-1000). Sources: \"browser\" or \"file:<workspace image path>\".",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", minLength: 1 },
          mode: { type: "string", enum: ["scan", "inspect"] },
          grid: { type: "boolean" },
          gridDensity: { type: "number", enum: [25, 50, 100] },
          question: { type: "string" },
        },
        required: ["source"],
      },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: (args) => ({ kind: "sense-view", target: typeof args.source === "string" ? args.source : "visual-source", irreversible: false }),
    },
    eyeLook,
  );

  const lookRegion = (zoom: boolean): ToolExecutor =>
    async (rawArgs, ctx) => {
      const tool = zoom ? "eye_zoom" : "eye_look_region";
      const args = argsObject86(rawArgs, tool);
      rejectUnknown86(args, ["source", "x0", "y0", "x1", "y1", "grid", "question"], tool);
      const vctx = assertEyeRouteOpen(ctx);
      const botId = botKeyOf(vctx);
      const source = sourceArg86(args, tool, true)!;
      assertFileImageSource86(source, tool);
      const gridFlag = boolArg86(args, "grid", tool);
      const question = questionArg86(args, tool);
      const region = parseRegionArg(args as Record<string, unknown>);
      if (!region) {
        throw new ToolError("invalid-args", "a non-degenerate normalized region is required: x0,y0,x1,y1 in 0-1000 with x1>x0 and y1>y0");
      }
      let frame = buffers.latestFrame(botId, source, true);
      if (!frame) {
        await buffers.captureNow(vctx, source).catch((error: unknown) => {
          throw new ToolError("eye-capture-failed", errText86(error));
        });
        frame = buffers.latestFrame(botId, source, true);
      }
      if (!frame) throw new ToolError("eye-no-frame", `no frame buffered for source "${cleanLine86(source)}" yet`);
      const decoded = tryDecode(frame.bytes);
      if (!decoded) {
        throw new ToolError(
          "eye-frame-undecodable",
          `the buffered frame is ${cleanLine86(frame.mediaType, 60)}, which the built-in image path cannot crop (it decodes PNG/BMP/JPEG/GIF/WebP-lossless; this frame is outside that set, e.g. lossy WebP)${frame.decodeReason ? `; decode reason: ${cleanLine86(frame.decodeReason, 80)}` : ""}; eye_look on the full frame still works`,
        );
      }
      const rect = regionToPixels(region, decoded.width, decoded.height);
      let crop = cropRgba(decoded, rect);
      if (zoom) {
        const targetLong = Math.min(STD_LONG_EDGE, Math.max(crop.width, crop.height) * 2);
        const scale = targetLong / Math.max(crop.width, crop.height);
        crop = resizeRgba(crop, Math.max(1, Math.round(crop.width * scale)), Math.max(1, Math.round(crop.height * scale)));
      }
      const points = recommendedClickPoints(decoded, region);
      const cropFrame: VisualFrame = {
        ...frame,
        bytes: encodePng(crop.width, crop.height, crop.rgba),
        mediaType: "image/png",
        width: crop.width,
        height: crop.height,
      };
      const grid = gridFlag === true ? DEFAULT_GRID_DENSITY : undefined;
      const shown = await showFrame(deps, vctx, cropFrame, {
        ...(grid ? { grid } : {}),
        label: `${tool} ${source} region=[${region.x0},${region.y0}]-[${region.x1},${region.y1}]`,
        ...(question ? { question } : {}),
      });
      const clickLine =
        `Recommended click points (strictly geometric estimates — region center and high-contrast centroid; NO semantic understanding, verify before acting): ` +
        `center=(${Math.round(points.center.x)},${Math.round(points.center.y)})` +
        `${points.contrastCentroid ? ` contrast-centroid=(${Math.round(points.contrastCentroid.x)},${Math.round(points.contrastCentroid.y)})` : " contrast-centroid=(none — region is near-uniform)"}`;
      audit(deps, vctx, { tool: zoom ? "eye_zoom" : "eye_look_region", source, region });
      return { text: `${shown.text}\n${clickLine}\n${metadataLine(buffers, botId, source)}`, details: { ref: shown.ref, source }, ...(shown.contentBlocks ? { contentBlocks: shown.contentBlocks } : {}) };
    };

  const regionParams = {
    type: "object",
    properties: {
      source: { type: "string", minLength: 1 },
      x0: { type: "number", minimum: 0, maximum: 1000 },
      y0: { type: "number", minimum: 0, maximum: 1000 },
      x1: { type: "number", minimum: 0, maximum: 1000 },
      y1: { type: "number", minimum: 0, maximum: 1000 },
      grid: { type: "boolean" },
      question: { type: "string" },
    },
    required: ["source", "x0", "y0", "x1", "y1"],
  } as const;
  registry.register(
    {
      name: "eye_look_region",
      description:
        "Look at one normalized region (0-1000 coordinates, origin top-left) of the current frame of a source: crops it and shows the crop, with strictly-geometric recommended click points (center / high-contrast centroid — no semantic understanding).",
      parameters: regionParams as unknown as Record<string, unknown>,
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: (args) => ({ kind: "sense-view", target: typeof args.source === "string" ? args.source : "visual-source", irreversible: false }),
    },
    lookRegion(false),
  );
  registry.register(
    {
      name: "eye_zoom",
      description:
        "Zoom into a normalized region (0-1000) of the current frame: crops and enlarges it 2x for a closer look, with strictly-geometric recommended click points (center / high-contrast centroid — no semantic understanding).",
      parameters: regionParams as unknown as Record<string, unknown>,
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: (args) => ({ kind: "sense-view", target: typeof args.source === "string" ? args.source : "visual-source", irreversible: false }),
    },
    lookRegion(true),
  );

  const eyeRewind: ToolExecutor = async (rawArgs, ctx) => {
    const args = argsObject86(rawArgs, "eye_rewind");
    rejectUnknown86(args, ["source", "secondsAgo", "keyframe", "question"], "eye_rewind");
    const vctx = assertEyeRouteOpen(ctx);
    const botId = botKeyOf(vctx);
    const source = sourceArg86(args, "eye_rewind", true)!;
    assertFileImageSource86(source, "eye_rewind");
    if (
      args.secondsAgo !== undefined &&
      !(typeof args.secondsAgo === "number" && Number.isFinite(args.secondsAgo) && args.secondsAgo >= 0 && args.secondsAgo <= 120)
    ) {
      throw new ToolError("invalid-args", "eye_rewind secondsAgo must be a finite number between 0 and 120 when given");
    }
    const keyframeOnly = boolArg86(args, "keyframe", "eye_rewind") === true;
    const question = questionArg86(args, "eye_rewind");
    const secondsAgo = typeof args.secondsAgo === "number" ? args.secondsAgo : 0;
    const target = Date.now() - secondsAgo * 1000;
    let frame = buffers.frameAtOrBefore(botId, source, target);
    // 缓冲层在目标时刻前无帧时回最早帧——那不是「回看 N 秒前」，
    // 不许拿它冒充（loop86）：目标后帧一律当无帧诚实回。
    if (frame && !(typeof frame.at === "number" && Number.isFinite(frame.at) && frame.at <= target)) frame = undefined;
    if (keyframeOnly) {
      const frames = buffers.frames(botId, source);
      const keys = frames.filter((f) => f.keyframe && typeof f.at === "number" && f.at <= target);
      frame = keys[keys.length - 1];
    }
    if (!frame) {
      return { text: `eye_rewind ${cleanLine86(source)}: the visual buffer holds no ${keyframeOnly ? "keyframe" : "frame"} for this source at or before ${secondsAgo}s ago (window ${buffers.metadata(botId, source).windowSec}s) — nothing to rewind to.\n${metadataLine(buffers, botId, source)}` };
    }
    const shown = await showFrame(deps, vctx, frame, {
      label: `eye_rewind ${source} frame from ${isoFromMs(frame.at)} (${Math.max(0, Math.round((Date.now() - frame.at) / 1000))}s ago${frame.keyframe ? ", keyframe" : ""})`,
      ...(question ? { question } : {}),
    });
    audit(deps, vctx, { tool: "eye_rewind", source, frameAt: frame.at, keyframe: frame.keyframe });
    return { text: `${shown.text}\n${metadataLine(buffers, botId, source)}`, details: { ref: shown.ref, source }, ...(shown.contentBlocks ? { contentBlocks: shown.contentBlocks } : {}) };
  };
  registry.register(
    {
      name: "eye_rewind",
      description:
        "Re-look at a buffered frame from the rolling visual buffer (up to 120s back): secondsAgo picks the frame at-or-before that moment; keyframe=true jumps to the nearest scene-change keyframe. Does not capture anything new.",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", minLength: 1 },
          secondsAgo: { type: "number", minimum: 0, maximum: 120 },
          keyframe: { type: "boolean" },
          question: { type: "string" },
        },
        required: ["source"],
      },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: (args) => ({ kind: "sense-view", target: typeof args.source === "string" ? args.source : "visual-source", irreversible: false }),
    },
    eyeRewind,
  );

  const eyeRelease: ToolExecutor = async (rawArgs, ctx) => {
    const args = argsObject86(rawArgs ?? {}, "eye_release");
    rejectUnknown86(args, ["source"], "eye_release");
    const vctx = assertEyeRouteOpen(ctx);
    const botId = botKeyOf(vctx);
    // source 给了就必须是真源名：非字符串/空串静默扩成「全部源」
    // 是破坏性改义（loop86），明拒。
    const source = sourceArg86(args, "eye_release", false);
    const released = buffers.release(botId, source);
    audit(deps, vctx, { tool: "eye_release", source: source ?? "(all)", ...released });
    return {
      text:
        `eye_release: cleared ${released.frames} frame(s) / ${released.bytes} bytes across ${released.sources} source(s)` +
        `${source ? ` for source ${cleanLine86(source)}` : " (all sources for this bot)"}. The visual buffer is memory-only; released frames are gone, not archived.`,
    };
  };
  registry.register(
    {
      name: "eye_release",
      description:
        "Release the rolling visual buffer: stops sampling and discards buffered frames (one source, or all sources for this bot when source is omitted). Frames are memory-only and are gone for good once released.",
      parameters: {
        type: "object",
        properties: { source: { type: "string" } },
      },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: (args) => ({ kind: "sense-view", target: typeof args.source === "string" ? args.source : "visual-buffer", irreversible: false }),
    },
    eyeRelease,
  );

  /* —— 二期：eye_watch 持续看护订阅（附加功能，设计 §2.4/Q6） ——
   * 定性钉死：eye_watch 不是器官开关——眼睛恒开；这是「自动投
   * 递回合烧积分」的可选能力，档案 watch.enabled 缺省关。开关
   * 判定在本工具（subscribe 路径），服务层不读档案。预算闸缺
   * 省（Q6 定版）：租约 30 分钟／最短间隔 5 秒／上限 60 回合，
   * 状态随每次回执可见、触顶前有预警、到期解绑必有回执。 */
  const watchBudgetLine = (budget: { delivered: number; remaining: number; maxDeliveries: number; leaseRemainingMs: number; warned: boolean }): string =>
    `[watch budget] delivered=${budget.delivered}/${budget.maxDeliveries} remaining=${budget.remaining} lease=${mathCeil(budget.leaseRemainingMs / 1000)}s left${budget.warned ? " (low-budget warning already delivered)" : ""}`;

  const eyeWatch: ToolExecutor = async (rawArgs, ctx) => {
    const args = argsObject86(rawArgs, "eye_watch");
    rejectUnknown86(args, ["mode", "source", "minIntervalSec", "changeThreshold"], "eye_watch");
    const vctx = assertEyeRouteOpen(ctx);
    const botId = botKeyOf(vctx);
    const mode = typeof args.mode === "string" ? args.mode : "";
    if (!deps.watch) {
      return { text: "eye_watch: the watch subscription service is not wired in this assembly — subscriptions are unavailable here (the eye itself works normally via eye_look)." };
    }
    if (mode === "status") {
      const subs = deps.watch.list(botId, vctx.sessionId);
      audit(deps, vctx, { tool: "eye_watch", mode, subscriptions: subs.length });
      if (subs.length === 0) return { text: "eye_watch status: no active subscription in this conversation." };
      const lines = subs.map(
        ({ subscription: s, budget }) =>
          `- ${cleanLine86(s.id, 80)} source=${cleanLine86(s.sourceId)} minInterval=${s.minIntervalSec}s threshold=${s.changeThreshold} ${watchBudgetLine(budget)}`,
      );
      return { text: ["eye_watch status:", ...lines].join("\n") };
    }
    if (mode === "unsubscribe") {
      if (args.minIntervalSec !== undefined || args.changeThreshold !== undefined) {
        throw new ToolError("invalid-args", "eye_watch unsubscribe does not accept minIntervalSec/changeThreshold");
      }
      const source = sourceArg86(args, "eye_watch", false);
      const removed = deps.watch.unsubscribe(botId, vctx.sessionId, source);
      audit(deps, vctx, { tool: "eye_watch", mode, source: source ?? "(all)", removed });
      return {
        text: removed
          ? `eye_watch: unsubscribed ${removed} subscription(s)${source ? ` for source ${cleanLine86(source)}` : ""}. Sampling for the source winds down on its own once nothing looks at it.`
          : "eye_watch: there was no matching subscription to remove.",
      };
    }
    if (mode !== "subscribe") {
      throw new ToolError("invalid-args", "eye_watch mode must be subscribe, unsubscribe or status");
    }
    const source = sourceArg86(args, "eye_watch", true)!;
    assertFileImageSource86(source, "eye_watch");
    if (
      args.minIntervalSec !== undefined &&
      !(typeof args.minIntervalSec === "number" && Number.isFinite(args.minIntervalSec) && args.minIntervalSec >= 5 && args.minIntervalSec <= 3600)
    ) {
      throw new ToolError("invalid-args", "eye_watch minIntervalSec must be a finite number between 5 and 3600 when given");
    }
    if (
      args.changeThreshold !== undefined &&
      !(typeof args.changeThreshold === "number" && Number.isFinite(args.changeThreshold) && args.changeThreshold >= 0 && args.changeThreshold <= 1)
    ) {
      throw new ToolError("invalid-args", "eye_watch changeThreshold must be a finite number between 0 and 1 when given");
    }
    // 未知源不许建订阅（loop86）：采样永远撞不到源、租约白烧，
    // 还可能把非图片文件源挂上后台捕获。已知形态：清单内源、
    // browser/screen/camera/phone、file:<图片路径>。
    const knownIds = new Set(buffers.sources(vctx).descriptors.map((d) => d.id));
    if (!knownIds.has(source) && !["browser", "screen", "camera", "phone"].includes(source) && !source.startsWith("file:")) {
      throw new ToolError("invalid-args", `eye_watch source "${cleanLine86(source)}" is not a known visual source (see eye_sources)`);
    }
    // 附加功能开关（T-152 分类）：缺省关；关着时不许建订阅，
    // 并把两条开启路径（设置面手翻／eye_watch_feature 审批）说清。
    if (deps.watchEnabledFor && !deps.watchEnabledFor(vctx)) {
      audit(deps, vctx, { tool: "eye_watch", mode, source, kept: false, reason: "feature-off" });
      return {
        text:
          "eye_watch: the continuous-watch feature is OFF for this bot (it is an optional add-on feature, off by default — the eye itself is always on and eye_look works). " +
          "It can be turned on by the user in settings, or you can ask for approval to turn it on with the eye_watch_feature tool when the user asks for continuous watching. Nothing was subscribed.",
        details: { subscribed: false, reason: "feature-off" },
      };
    }
    // 敏感源先过授权门（与捕获同一判定点）：未授权不许建订阅
    // ——否则采样 tick 会在后台反复撞门、投递永远为空还烧租约。
    const descriptor = buffers.sources(vctx).descriptors.find((d) => d.id === source);
    if (descriptor?.sensitivity === "sensitive") {
      try {
        buffers.assertSourceAllowed(vctx, descriptor);
      } catch (error) {
        audit(deps, vctx, { tool: "eye_watch", mode, source, kept: false, reason: "sensitive-not-granted" });
        return {
          text: `eye_watch: source "${cleanLine86(source)}" is a sensitive source and has no enable grant for this bot — a subscription would never deliver. Ask the user to approve eye_enable_source for it first. Nothing was subscribed. (${errText86(error)})`,
          details: { subscribed: false, reason: "sensitive-not-granted" },
        };
      }
    }
    let sub;
    try {
      sub = deps.watch.subscribe(vctx, {
        sourceId: source,
        ...(typeof args.minIntervalSec === "number" ? { minIntervalSec: args.minIntervalSec } : {}),
        ...(typeof args.changeThreshold === "number" ? { changeThreshold: args.changeThreshold } : {}),
      });
    } catch (error) {
      throw new ToolError("eye-watch-failed", `eye_watch subscribe failed: ${errText86(error)}`);
    }
    const budget = deps.watch.budgetOf(sub);
    audit(deps, vctx, { tool: "eye_watch", mode, source, subscriptionId: sub.id });
    return {
      text:
        `eye_watch: subscribed ${cleanLine86(sub.id, 80)} to source ${cleanLine86(source)} — keyframes (and frames at or above the change threshold ${sub.changeThreshold}) will be delivered into this conversation as visual turns, at most one per ${sub.minIntervalSec}s. ` +
        `Deliveries are charged to this conversation's caller (policy B4) and bounded by the budget gate. ${watchBudgetLine(budget)}`,
      details: { subscribed: true, subscriptionId: sub.id },
    };
  };
  registry.register(
    {
      name: "eye_watch",
      description:
        "Continuous visual watch (add-on feature, off by default — not the eye itself): subscribe to a source and keyframes are delivered into this conversation as visual turns you actually see. Budget gate (fixed defaults): 30-minute lease, at least 5s between deliveries, at most 60 delivery turns per subscription; a warning turn arrives before the budget runs out and the subscription always ends with a receipt turn, never silently. mode=subscribe|unsubscribe|status. Sensitive sources need an enable grant first (eye_enable_source).",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["subscribe", "unsubscribe", "status"] },
          source: { type: "string", minLength: 1 },
          minIntervalSec: { type: "number", minimum: 5 },
          changeThreshold: { type: "number", minimum: 0, maximum: 1 },
        },
        required: ["mode"],
      },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: (args) => ({ kind: "sense-view", target: typeof args.source === "string" ? args.source : "visual-watch", irreversible: false }),
    },
    eyeWatch,
  );

  /* —— 二期：敏感源启用授权（eye_enable_source，审批 parked） ——
   * 治理形态钉死：这是「看」唯一逐次设卡处（设计 §2.7/Q4 定
   * 版）——启用是动作、不是感知；审批通过后执行体才落 grant，
   * 拒绝/超时则执行体不运行、grant 不成立（审批超时算拒绝的
   * 既有口径天然适用）。作用域 task＝本任务树（会话近似）、
   * always＝逐源长期（用户可在设置面撤销）。 */
  const eyeEnableSource: ToolExecutor = async (rawArgs, ctx) => {
    const args = argsObject86(rawArgs, "eye_enable_source");
    rejectUnknown86(args, ["source", "scope"], "eye_enable_source");
    const vctx = assertEyeRouteOpen(ctx);
    const botId = botKeyOf(vctx);
    const source = sourceArg86(args, "eye_enable_source", true)!;
    if (args.scope !== undefined && args.scope !== "task" && args.scope !== "always") {
      throw new ToolError("invalid-args", 'eye_enable_source scope must be "task" or "always" when given');
    }
    if (!deps.grants) {
      return { text: "eye_enable_source: the grant ledger is not wired in this assembly — sensitive sources stay closed here (fail-closed by design)." };
    }
    const descriptor = buffers.sources(vctx).descriptors.find((d) => d.id === source);
    if (!descriptor) {
      return { text: `eye_enable_source: source "${cleanLine86(source)}" is not in the live source list (see eye_sources) — nothing was granted.` };
    }
    if (descriptor.sensitivity !== "sensitive") {
      return { text: `eye_enable_source: source "${cleanLine86(source)}" is not a sensitive source — it needs no enable grant and the eye can look at it directly.` };
    }
    const scope = args.scope === "always" ? "always" : "task";
    let grant;
    try {
      grant = deps.grants.grantSource({ botId, sourceId: source, scope, sessionId: vctx.sessionId, via: "tool" });
    } catch (error) {
      throw new ToolError("eye-grant-failed", `eye_enable_source grant failed: ${errText86(error)}`);
    }
    deps.log.append(vctx.sessionId, EventTypes.SensesGrant, { kind: "source-granted", source: grant }, vctx.actor);
    audit(deps, vctx, { tool: "eye_enable_source", source, scope });
    return {
      text:
        `eye_enable_source: sensitive source "${cleanLine86(source)}" is now enabled for this bot (scope=${scope}${scope === "task" ? ", bound to this conversation as the task-tree approximation" : ", until revoked in settings"}). ` +
        "The eye may now capture from it while the hosting surface pushes frames in; looking itself still never raises approval cards.",
      details: { granted: true, source, scope },
    };
  };
  registry.register(
    {
      name: "eye_enable_source",
      description:
        "Ask the user to enable a sensitive visual source (screen/camera/phone) for this bot. This is the one approval-gated step in the eye: enabling is an action, so it raises an approval card; once approved, the grant is recorded (scope=task binds to this conversation, scope=always lasts until revoked in settings) and eye_look/eye_watch may capture from the source. Ordinary sources (browser viewport, files) need no grant.",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", minLength: 1 },
          scope: { type: "string", enum: ["task", "always"] },
        },
        required: ["source"],
      },
      source: "builtin",
      riskClass: "write",
      approvalClass: "parked",
      effectOf: (args) => ({ kind: "sense-view", target: typeof args.source === "string" ? args.source : "sensitive-source", irreversible: false }),
    },
    eyeEnableSource,
  );

  /* —— 五官接续批 E-03：授权清单自查（eye_grants，只读） ——
   * 设置面已有 GET /api/senses/grants，但模型在对话里无从自查
   * 「哪些敏感源已授权、作用域是什么」——本工具补上模型侧只读
   * 清单：本 bot 的源授权＋全部群授权，含作用域/授予路径/时间。
   * 只读、无副作用，approvalClass=none（与 eye_sources 同级）。 */
  const eyeGrants: ToolExecutor = async (rawArgs, ctx) => {
    const args = argsObject86(rawArgs ?? {}, "eye_grants");
    rejectUnknown86(args, [], "eye_grants");
    const vctx = assertEyeRouteOpen(ctx);
    const botId = botKeyOf(vctx);
    if (!deps.grants) {
      return { text: "eye_grants: the grant ledger is not wired in this assembly — no sensitive source is enabled here (fail-closed by design)." };
    }
    const sources = deps.grants.sourceGrants(botId);
    const groups = deps.grants.groupGrants();
    const fmtTime = (t: number) =>
      typeof t === "number" && Number.isFinite(t) && mathAbs(t) <= 8.64e15
        ? isoFromMs(t)
        : "unknown time";
    const lines: string[] = [];
    lines.push(`eye_grants: ${sources.length} source grant(s) for this bot, ${groups.length} group grant(s) in the ledger.`);
    for (const g of sources) {
      lines.push(
        `- source "${cleanLine86(g.sourceId)}" scope=${cleanLine86(g.scope, 24)}${g.scope === "task" ? ` (bound to session ${cleanLine86(g.sessionId ?? "?", 80)})` : ""} via=${cleanLine86(g.via, 40)} grantedAt=${fmtTime(g.grantedAt)}`,
      );
    }
    for (const g of groups) {
      lines.push(`- group "${cleanLine86(g.groupId)}" source "${cleanLine86(g.sourceId)}" via=${cleanLine86(g.via, 40)} grantedAt=${fmtTime(g.grantedAt)}`);
    }
    if (sources.length === 0 && groups.length === 0) {
      lines.push("No grants recorded: every sensitive source is closed until enabled via eye_enable_source (approval) or the settings face.");
    }
    audit(deps, vctx, { tool: "eye_grants", sources: sources.length, groups: groups.length });
    return {
      text: lines.join("\n"),
      // details 只投影已知字段（loop86）：账本对象若带额外字段
      // 不许整包透传给模型面。
      details: {
        sources: sources.map((g) => ({
          sourceId: g.sourceId, scope: g.scope, via: g.via, grantedAt: g.grantedAt,
          ...(g.sessionId !== undefined ? { sessionId: g.sessionId } : {}),
        })),
        groups: groups.map((g) => ({
          groupId: g.groupId, sourceId: g.sourceId, via: g.via, grantedAt: g.grantedAt,
        })),
      },
    };
  };
  registry.register(
    {
      name: "eye_grants",
      description:
        "List the eye's enable grants in the ledger: which sensitive sources this bot may capture from (with scope task/always, grant path and time) and all group grants. Read-only; use it to answer 'what have I enabled?' or to check whether a sensitive source is already enabled before calling eye_enable_source.",
      parameters: {
        type: "object",
        properties: {},
      },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: () => ({ kind: "sense-view", target: "grant-ledger", irreversible: false }),
    },
    eyeGrants,
  );

  /* —— 二期：eye_watch 附加开关自翻（eye_watch_feature，审批） ——
   * T-152 分类定版的执行形态：附加功能默认关＋保留手动开关
   * （档案 watch.enabled，设置面可翻）＋可经用户指令＋审批由
   * 机器人自翻——本工具即第三条：模型发起、审批 parked、通过
   * 才写档案；与 eye_enable_source 同为「设卡在动作点」口径。 */
  const eyeWatchFeature: ToolExecutor = async (rawArgs, ctx) => {
    const args = argsObject86(rawArgs, "eye_watch_feature");
    rejectUnknown86(args, ["enabled"], "eye_watch_feature");
    const vctx = assertEyeRouteOpen(ctx);
    const botId = botKeyOf(vctx);
    // enabled 非 boolean 静默当 false＝误关开关＋连带解订全部
    // 订阅（loop86 破坏性改义），明拒。
    if (typeof args.enabled !== "boolean") {
      throw new ToolError("invalid-args", "eye_watch_feature enabled must be a boolean");
    }
    const enabled = args.enabled;
    if (!deps.setWatchEnabled) {
      return { text: "eye_watch_feature: the feature switch is not wired in this assembly — the user can still flip it in settings." };
    }
    try {
      deps.setWatchEnabled(botId, enabled);
    } catch (error) {
      throw new ToolError("eye-watch-feature-failed", `eye_watch_feature switch failed: ${errText86(error)}`);
    }
    // 关开关须连带收口：附加功能关了还继续自动投递烧积分，与
    // 开关的治理含义不符——在册订阅一并解订（解订本身有事件
    // 留痕，租约/预算闸之外再加一道总闸）。
    let cancelled = 0;
    if (!enabled && deps.watch) {
      for (const { subscription } of deps.watch.list(botId)) {
        cancelled += deps.watch.unsubscribe(botId, subscription.sessionId, subscription.sourceId);
      }
    }
    audit(deps, vctx, { tool: "eye_watch_feature", enabled, ...(cancelled ? { cancelledSubscriptions: cancelled } : {}) });
    return {
      text: enabled
        ? "eye_watch_feature: the continuous-watch add-on feature is now ON for this bot (approved change, recorded in the bot profile). eye_watch subscriptions can now be created; the eye itself was always on and is unaffected."
        : `eye_watch_feature: the continuous-watch add-on feature is now OFF for this bot (approved change, recorded in the bot profile)${cancelled ? `, and ${cancelled} active subscription(s) were ended with it` : ""}. The eye itself was always on and is unaffected.`,
      details: { watchEnabled: enabled, ...(cancelled ? { cancelledSubscriptions: cancelled } : {}) },
    };
  };
  registry.register(
    {
      name: "eye_watch_feature",
      description:
        "Turn the continuous-watch add-on feature (eye_watch) on or off for this bot, with the user's approval (this tool raises an approval card; the profile is only changed when approved). The feature is off by default; the user can also flip it manually in settings. This switch governs only the eye_watch subscription add-on — the eye itself is a built-in organ, always on, and never switched.",
      parameters: {
        type: "object",
        properties: { enabled: { type: "boolean" } },
        required: ["enabled"],
      },
      source: "builtin",
      riskClass: "write",
      approvalClass: "parked",
      effectOf: () => ({ kind: "sense-view", target: "eye-watch-feature", irreversible: false }),
    },
    eyeWatchFeature,
  );
}
