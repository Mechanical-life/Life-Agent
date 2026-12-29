// 画布共编（T-84 第二波批十二，W2-12，P-肢02）：画布稿＝绑定
// (会话, 工作区相对路径) 的文档，正文恒为工作区文件本体（同源，
// 无第二份副本）。本模块只放**纯函数与形状**：路径纪律、资格判定、
// 内容哈希、注册表事件折叠、run 写冲突闸的判定式——落盘/建点/分发
// 的副作用全在 AgentLoop（见 agent-loop.ts 的 canvas 面方法与分发
// 边界），保证判定口径可单测钉死。设计正本：
// goals/agent/hidden_files/t84-wave2-batch12-canvas-design-2026-11-18.md
import { sha256HexData } from "../../runtime/sha256-hex.js"; /* D137 */
import { isPositiveFinite } from "../../runtime/value-checks.js"; /* D190 */
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { SessionEvent } from "../events.js";
import { EventTypes } from "../events.js";

/** 画布可读可编的正文上限（512 KiB）：画布面自己的读写上限，与
 * file_read 工具的窗口化读互不冒充（设计 §一）。 */
export const CANVAS_MAX_BYTES = 512 * 1024;

/** 检查点跳过目录（与 checkpoints.ts 的 DEFAULT_SKIP 同集）：这些
 * 不是用户稿面，画布路径首段命中即拒。 */
const CANVAS_DENIED_HEADS = new Set([".git", ".framework"]);

/** 盘面超资格时的 seen 哨兵：永不等于任何真实 sha256，使冲突闸在
 * 「盘面身份不明」时走不拦分支（设计 §四哨兵口径）。 */
export function canvasOversizeSentinel(size: number): string {
  const safe =
    isPositiveFinite(size) /* D190 */
      ? Math.floor(size)
      : 0;
  return `size:${safe}`;
}

export type CanvasErrorCode =
  | "canvas-path-denied"
  | "canvas-not-found"
  | "canvas-file-missing"
  | "canvas-not-editable"
  | "canvas-too-large"
  | "canvas-conflict";

/** 画布面错误（带 code；faces/server 层按 code 映射状态码）。 */
export class CanvasError extends Error {
  readonly code: CanvasErrorCode;
  /** conflict 时附现行读面（端点回 409 时随体带回，面板据此重载）。 */
  current?: CanvasFileView;

  constructor(code: CanvasErrorCode, message: string) {
    super(message);
    this.name = "CanvasError";
    this.code = code;
  }
}

/** 正文 sha256（十六进制小写）：画布一切版本身份的唯一口径。
 * D137: 本体收口 runtime/sha256-hex sha256HexData（与
 * runtime/iteration computeContentHash 同体双副本），原名
 * 包装保 .name/arity/导出面，调用点零改。 */
export function canvasHash(content: Buffer | string): string {
  return sha256HexData(content);
}

/**
 * 文本资格的内容侧判定：可按 UTF-8 无损解码且不含 NUL 字节。
 * 大小门不在此（调用方按 stat 先判，避免为超限文件整读正文）。
 */
export function isCanvasText(bytes: Buffer): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * 画布路径纪律（设计 §一）：必须为工作区相对路径、解析后落根内、
 * 首段非跳过目录。回规范化后的相对路径（POSIX 分隔）与绝对路径；
 * 违规抛 CanvasError(canvas-path-denied)。
 */
export function resolveCanvasPath(
  workspaceRoot: string,
  path: string,
): { rel: string; abs: string } {
  if (typeof path !== "string" || !path || path.includes("\0")) {
    throw new CanvasError("canvas-path-denied", "canvas path must be a non-empty relative path");
  }
  if (isAbsolute(path)) {
    throw new CanvasError("canvas-path-denied", `canvas path must be relative: ${path}`);
  }
  const root = resolve(workspaceRoot);
  const abs = resolve(root, path);
  const rel = relative(root, abs);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new CanvasError("canvas-path-denied", `canvas path escapes the workspace: ${path}`);
  }
  const relPosix = rel.split(sep).join("/");
  // loop96: denied dirs were head-only — "sub/.git/config" (nested
  // repo) and "a/.framework/x" were editable canvas documents. Any
  // segment counts. Backslash segments are checked too: on POSIX
  // "..\\..\\etc" is one filename, but the same rel handed to a
  // Windows-side consumer is a traversal.
  const segments = relPosix.split(/[/\\]/);
  if (segments.some((segment) => CANVAS_DENIED_HEADS.has(segment) || segment === "..")) {
    throw new CanvasError("canvas-path-denied", `canvas path is not a document path: ${path}`);
  }
  return { rel: relPosix, abs };
}

/** 注册表里的一条稿（事件折叠的产物，未与磁盘校正）。 */
export interface CanvasDocState {
  path: string;
  /** 最近一次登记来源：run 写 / 人工打开 / 人工保存。 */
  origin: "run" | "human";
  /** 最近一次登记时的盘面 hash（deleted 时为 null）。 */
  hash: string | null;
  /** 登记态已删（delete/rename 源）：磁盘校正后仍可能被重建复活。 */
  deleted: boolean;
  /** rename 目标（deleted 且由 rename 产生时）。 */
  renamedTo?: string;
  /** 最近一次登记事件的时间。 */
  updatedAt: number;
}

/**
 * 注册表折叠（设计 §二）：按事件序折叠 canvas/opened、canvas/edited、
 * canvas/updated，每 path 取最新登记态。纯函数——同样的事件列恒得
 * 同样的表，与磁盘无关（磁盘校正在读面做）。
 */
export function foldCanvasDocuments(
  events: readonly SessionEvent[],
): Map<string, CanvasDocState> {
  const docs = new Map<string, CanvasDocState>();
  // loop96: events are read back from disk — a corrupted/forged entry
  // folded "../escape.md", hash "nothex", updatedAt NaN/"x" straight
  // into the registry view (NaN also poisons the list sort). Only
  // registry-shaped entries fold; hash must be a short
  // whitespace-free string, time must be finite.
  const hashOf = (value: unknown): string | null =>
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    !/[\s\u0000-\u001f]/.test(value)
      ? value
      : null;
  for (const event of events) {
    const data = (event.data ?? {}) as Record<string, unknown>;
    const path = typeof data.path === "string" ? data.path : undefined;
    if (!path || path.startsWith("/") || path.split(/[/\\]/).includes("..")) continue;
    if (typeof event.time !== "number" || !Number.isFinite(event.time)) continue;
    if (event.type === EventTypes.CanvasOpened) {
      docs.set(path, {
        path,
        origin: "human",
        hash: hashOf(data.hash),
        deleted: false,
        updatedAt: event.time,
      });
    } else if (event.type === EventTypes.CanvasEdited) {
      docs.set(path, {
        path,
        origin: "human",
        hash: hashOf(data.hash),
        deleted: false,
        updatedAt: event.time,
      });
    } else if (event.type === EventTypes.CanvasUpdated) {
      if (data.deleted === true) {
        docs.set(path, {
          path,
          origin: "run",
          hash: null,
          deleted: true,
          ...(typeof data.renamedTo === "string" && data.renamedTo
            ? { renamedTo: data.renamedTo }
            : {}),
          updatedAt: event.time,
        });
      } else {
        docs.set(path, {
          path,
          origin: "run",
          hash: hashOf(data.hash),
          deleted: false,
          updatedAt: event.time,
        });
      }
    }
  }
  return docs;
}

/**
 * run 写冲突闸判定（设计 §四＋§十一修订，纯函数钉死）：
 * 拦 ⇔ 本会话有人工编辑登记（editedHash 有值，取最新一笔）且当前
 * 盘面正是该编辑版（diskHash === editedHash）且 run 侧的盘面认知
 * 还不是它（seenHash !== diskHash）。所见账跨 run 持久（loop 实例
 * 级）：hash 相同即字节相同——run 无论在哪一轮见过这一版都算见
 * 过，与编辑的先后无关；seenHash 为 undefined（从未触碰）与任何
 * diskHash 都不等——未见过即拦，这正是闸的本意。盘面已被改成第
 * 三态（diskHash !== editedHash）不拦：那已不是「覆盖人工编辑」
 * 的问题，另有检查点指纹兜底。
 */
export function canvasWriteBlocked(input: {
  diskHash: string | null;
  seenHash: string | null | undefined;
  editedHash: string | undefined;
}): boolean {
  // loop96: null/"" editedHash (shape drift) equalled a null/empty
  // diskHash and blocked every run write forever.
  if (typeof input.editedHash !== "string" || !input.editedHash) return false;
  if (input.diskHash !== input.editedHash) return false;
  return input.seenHash !== input.diskHash;
}

/** 清单里的一条稿（折叠态＋磁盘 stat 校正后的呈现形状）。 */
export interface CanvasDocumentView {
  path: string;
  origin: "run" | "human";
  exists: boolean;
  /** 可读可编（现算资格）；不可编时 reason 给因。 */
  editable: boolean;
  reason?: "too-large" | "binary";
  size: number;
  /** 登记态 hash（事件侧；磁盘现行 hash 以读面为准）。 */
  hash: string | null;
  deleted: boolean;
  renamedTo?: string;
  updatedAt: number;
}

/** 文件读面（现读磁盘的权威形状）。 */
export interface CanvasFileView {
  path: string;
  exists: boolean;
  editable: boolean;
  reason?: "too-large" | "binary";
  size: number;
  /** 正文 sha256；文件缺失时 null，超资格不读正文时缺省。 */
  hash: string | null;
  /** 仅可编且存在时给正文。 */
  content?: string;
  origin: "run" | "human";
  updatedAt: number;
}

/** 人工保存回执。 */
export interface CanvasSaveResult {
  path: string;
  hash: string;
  /** 本保存所建检查点 id；无检查点装配/快照失败/no-op 时为 null。 */
  checkpointId: string | null;
  /** 正文与盘面一致的幂等 no-op（未写盘未建点）。 */
  unchanged?: boolean;
  /** 快照失败的响亮降级（稿已落盘、点没建成），带错误消息。 */
  checkpointError?: string;
}
