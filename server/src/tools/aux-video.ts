// 辅助模块 A3 外部件委托（T-84 批四十六）：F2 视频元数据与平台
// 字幕——委托本机 yt-dlp 经 SandboxBackend 以 argv 调用（media.ts
// 逐次 argv 调帮手的同形态先例）。设计口径（framework-aux-module-
// design-2026-11-14 §二 F2/§四，主会话裁定）：
//
// - yt-dlp 不进框架依赖、不随框架包分发：框架只认装配配置的外部
//   命令（缺省命令名 yt-dlp，可选 sha256 钉）；不在场时整体回
//   module-missing 明示，绝不静默降级、绝不假装抓到（media.ts
//   既定纪律）。用户在本机自备 yt-dlp，框架负责探测与调用。
// - 目标域白名单在本工具强制：只处理平台覆盖表内、提取器在列的
//   平台 URL（防抓取工具变通用代理，与设计 §四沙箱口径一致）；
//   表内缺口平台（快手/视频号）响亮回 extractor-missing 并附登记
//   成因，表外站点指回 web_fetch。
// - 每次调用都有超时预算与输出上限，不许无超时调用（SP-FW-65
//   旧账的反面纪律）；外部件自带 socket 超时小于沙箱预算。
// - 字幕优先（VC-05）：有平台字幕/自动字幕先取字幕（归一为带
//   时间轴的段）；无字幕时只交最佳音频轨信息给转写衔接点（媒体
//   帮手面），本模块不做转写、不下媒体本体。
// - 治理划线（设计 §一）：本工具只做元数据/字幕读取，归 read-
//   single 级——托管 actor 可见（批四十三同口径）；媒体下载执行
//   不在本批，未来若做须另立 external-exec 级工具，托管不可见。
// - 治理变更（2026-11-20 机主亲令，取代上条划线的后半）：媒体下载
//   已按令另立 external-exec 级工具 video_parse（aux-video-
//   parse.ts），且托管可见——TG/网站托管面正是它的主面。本文件
//   的 video_info 本体口径不变（仍只读元数据/字幕、仍不下本体）。
// - Cookie 口径（A5，批四十八）：video_info 本体一概不碰 Cookie
//   ——不传 --cookies/--cookies-from-browser，并以 --ignore-config
//   堵住用户本机 yt-dlp 配置文件夹带 Cookie/代理的后门。登录态
//   获取是独立的 credential 级工具 video_info_with_cookies
//   （aux-cookies.ts 注册）：它经本文件的共享实现显式传入
//   cookiesFromBrowser 选项，外部件在自己进程内直读本机浏览器
//   Cookie——框架只传浏览器名与目标，Cookie 值不接收、不落盘、
//   不进日志、不进事件（设计 §二 F4）。

import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { SandboxError, type NetworkMode, type RunOutcome, type SandboxBackend } from "../sandbox/runner.js";
import { WorkspaceError, type WorkspaceGuard } from "../sandbox/workspace.js";
import { ToolError, type ToolCallContext, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";
import { AUX_TEXT_MAX_CHARS, auxAlias98, auxBad98, auxBool98, auxProp98, auxUnknown98, auxUrlText98, checkAuxFetchUrl, normalizeAuxUrl } from "./aux-fetch.js"; /* loop105 */
import {
  AUX_PLATFORM_TABLE_VERSION,
  auxPlatformCoverage,
  identifyAuxPlatform,
  type AuxPlatformCoverage,
  type AuxPlatformEntry,
} from "./aux-platforms.js";
import { arrayOrEmpty, errorMessage, isFiniteNumber, isNonEmptyString, nonNegativeFiniteOrNull as finiteNonNeg, objectOrEmpty, splitTrimmedNonEmpty, stringOrEmpty } from "../runtime/value-checks.js"; /* D146+D176+D177+D178+D179+D180+D181+D182 */
import { nowIso } from "../runtime/now-iso.js"; /* D189 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { padTwo } from "../runtime/pad-two.js"; /* D193 */
import { prettyJson } from "../runtime/pretty-json.js"; /* D197 */
import { parseIntValue } from "../runtime/parse-int-value.js"; /* D213 */
import { stringFromCodePoint } from "../runtime/string-from-code-point.js"; /* D214 */
import { objectFreeze } from "../runtime/object-freeze.js"; /* D220 */
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { indexOfOpenBrace } from "../runtime/index-of-open-brace.js"; /* D303 */

/* ================= 配置与常量 ================= */

export interface AuxYtdlpConfig {
  /** 外部命令：命令名（PATH 查找）或路径。缺省 "yt-dlp"。 */
  command?: string;
  /** 可选 sha256 钉（hex）：配置了则探测时校验二进制摘要，不符响亮拒用。 */
  sha256?: string;
}

export interface AuxVideoToolDeps {
  backend: SandboxBackend;
  guard?: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
  ytdlp?: AuxYtdlpConfig;
  /** 单次外部件调用的超时预算（装配可收紧，不许越过硬顶）。 */
  timeoutMs?: number;
  /**
   * 超时硬顶覆盖（缺省 AUX_VIDEO_MAX_TIMEOUT_MS）：只有下载级
   * 工具（video_parse）传更高的顶——它复用同一运行器，但单次
   * 调用要搬媒体本体，180 秒不够用；video_info/batch 不传此项，
   * 既有硬顶逐字不变。
   */
  timeoutCapMs?: number;
  /** 外部件执行网络档：缺省 host（白名单在平台关强制，见文件头）。 */
  networkMode?: NetworkMode;
}

export const AUX_YTDLP_DEFAULT_COMMAND = "yt-dlp";
export const AUX_VIDEO_DEFAULT_TIMEOUT_MS = 90_000;
export const AUX_VIDEO_MAX_TIMEOUT_MS = 180_000;
export const AUX_VIDEO_PROBE_TIMEOUT_MS = 10_000;
export const AUX_VIDEO_PROBE_CACHE_MS = 30_000;
/** Absolute runner budget ceiling (video_parse download tier). */
export const AUX_VIDEO_PARSE_HARD_TIMEOUT_MS = 900_000;
/** 归一后给模型看的字幕文本上限（段表另在 details 里计全量）。 */
export const AUX_SUBTITLE_TEXT_MAX_CHARS = AUX_TEXT_MAX_CHARS;
/** 元数据描述进上下文的上限（原文随 info.json 落盘备查）。 */
export const AUX_DESCRIPTION_MAX_CHARS = 2_000;
/** 一次最多取回的字幕语言数（防自动字幕全语种倾泻）。 */
export const AUX_SUBTITLE_MAX_LANGS = 3;

/* loop84: extractor metadata is attacker-shaped (any platform page).
 * Single-line fields entering receipts/details/filenames are cleaned
 * here once: control/bidi stripped, whitespace collapsed, capped. */
export function cleanAuxLine(value: unknown, maxChars: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = collapseWhitespace(
    value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff]/g, " "),
  ) /* D192 */.trim();
  if (!cleaned) return null;
  return cleaned.length > maxChars ? cleaned.slice(0, maxChars) : cleaned;
}

/** Only credential-free http(s) URLs may ride into receipts/details. */
export function safeAuxHttpUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048 || /[\s\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
    return value;
  } catch {
    return null;
  }
}

function clampFinite(value: unknown, fallback: number, lo: number, hi: number): number {
  const n = isFiniteNumber(value) ? value : fallback; /* D176 */
  return Math.min(Math.max(n, lo), hi);
}

/* ================= 探测（在场/版本/sha 钉） ================= */

export interface AuxYtdlpProbe {
  present: boolean;
  /** --version 首行（如 2026.11.04）；不在场为 null。 */
  version: string | null;
  command: string;
  /** 实际二进制的 sha256（解析得到路径且可读时）；否则 null。 */
  sha256: string | null;
  /** 配置了钉才有值：true＝摘要相符；false＝不符或无法核验（拒用）。 */
  pinOk: boolean | null;
  detail: string;
}

const PROBE_PATH_DIRS = ["/usr/local/bin", "/usr/bin", "/bin", "/opt/homebrew/bin"];

/** 命令 → 二进制绝对路径（纯文件系统查找，不起进程）。 */
export function resolveAuxYtdlpPath(command: string): string | null {
  // loop84: junk command (null/empty) and directories are not binaries.
  if (typeof command !== "string" || !command.trim()) return null;
  const isFile = (path: string): boolean => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  };
  if (command.includes("/")) return isFile(command) ? command : null;
  const dirs = [...(process.env.PATH ?? "").split(":").filter(Boolean), ...PROBE_PATH_DIRS];
  for (const dir of dirs) {
    const candidate = join(dir, command);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

function sha256OfFile(path: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return null;
  }
}

/**
 * 探测外部件：在沙箱里跑 `<cmd> --version`（短超时；网络档与
 * 提取运行同档——版本自检本身不产生网络流量，但走 off 档会平白
 * 依赖 unshare 在场，探测面不另设这道坎）。
 * spawn 失败/127＝不在场；其余非零退出＝在场但自检异常，如实回。
 * sha 钉：配置了钉且核验不过（不符或二进制不可定位/不可读）→
 * pinOk=false，调用方须响亮拒用，不许当没配钉放行。
 */
export async function probeAuxYtdlp(
  backend: SandboxBackend,
  config: AuxYtdlpConfig = {},
  cwd: string = tmpdir(),
  networkMode: NetworkMode = "host",
): Promise<AuxYtdlpProbe> {
  const cfg: AuxYtdlpConfig = objectOrEmpty(config);
  const command = (typeof cfg.command === "string" ? cfg.command.trim() : "") || AUX_YTDLP_DEFAULT_COMMAND;
  const expectedPin = (typeof cfg.sha256 === "string" ? cfg.sha256.trim().toLowerCase() : "") || null;
  const binPath = resolveAuxYtdlpPath(command);
  const actualSha = binPath ? sha256OfFile(binPath) : null;
  const pinOk = expectedPin === null ? null : actualSha !== null && actualSha === expectedPin;

  let outcome: RunOutcome;
  try {
    outcome = await backend.run({
      command: [command, "--version"],
      cwd,
      timeoutMs: AUX_VIDEO_PROBE_TIMEOUT_MS,
      network: networkMode,
    });
  } catch (error) {
    if (error instanceof SandboxError && error.code === "spawn-failed") {
      return { present: false, version: null, command, sha256: actualSha, pinOk, detail: `spawn failed: ${cleanAuxLine(error.message, 200) ?? "spawn failed"}` };
    }
    throw error;
  }
  if (outcome.exitCode !== 0) {
    const stderr = (typeof outcome.stderr === "string" ? outcome.stderr : "").trim();
    const missing = outcome.exitCode === 127 || /not found|no such file/i.test(stderr);
    return {
      present: false,
      version: null,
      command,
      sha256: actualSha,
      pinOk,
      detail: missing
        ? `command not found (exit ${outcome.exitCode})`
        : `self-check failed (exit ${outcome.exitCode}): ${stderr.slice(0, 200)}`,
    };
  }
  const stdout = typeof outcome.stdout === "string" ? outcome.stdout : "";
  const version = cleanAuxLine(stdout.split("\n").map((line) => line.trim()).find(Boolean) ?? null, 64);
  return {
    present: true,
    version,
    command,
    sha256: actualSha,
    pinOk,
    detail: version ? `yt-dlp ${version}` : "version string empty but exit 0",
  };
}

/* ================= info.json 归一（纯函数） ================= */

export interface AuxVideoMetadata {
  id: string | null;
  title: string | null;
  uploader: string | null;
  durationSec: number | null;
  uploadDate: string | null;
  viewCount: number | null;
  likeCount: number | null;
  description: string | null;
  descriptionTruncated: boolean;
  webpageUrl: string | null;
  extractor: string | null;
  isLive: boolean;
  thumbnail: string | null;
}

export interface AuxAudioTrack {
  formatId: string | null;
  ext: string | null;
  acodec: string | null;
  /** 平均码率（kbps，info 的 abr/tbr）。 */
  abrKbps: number | null;
  filesize: number | null;
  /** 媒体直链（转写衔接点下载音频用；本模块不消费）。 */
  url: string | null;
}

export interface AuxSubtitleInventory {
  manual: readonly string[];
  auto: readonly string[];
}

function asString(value: unknown): string | null {
  return isNonEmptyString(value) ? value : null; /* D177 */
}

function asNumber(value: unknown): number | null {
  return finiteNonNeg(value);
}

function formatUploadDate(raw: unknown): string | null {
  const s = asString(raw)?.trim();
  if (!s) return null;
  // loop84: 99999999 used to render as a confident fake date.
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s) ?? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** yt-dlp info.json → 框架归一元数据（纯函数；字段缺失如实 null）。 */
export function normalizeAuxVideoInfo(info: Record<string, unknown>): AuxVideoMetadata {
  const src: Record<string, unknown> = info && typeof info === "object" && !Array.isArray(info) ? info : {};
  const rawDescription = asString(src.description)?.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "");
  let description: string | null = rawDescription ?? null;
  let descriptionTruncated = false;
  if (rawDescription && rawDescription.length > AUX_DESCRIPTION_MAX_CHARS) {
    description = rawDescription.slice(0, AUX_DESCRIPTION_MAX_CHARS);
    descriptionTruncated = true;
  }
  return {
    id: cleanAuxLine(src.id, 200),
    title: cleanAuxLine(src.title, 300),
    uploader: cleanAuxLine(src.uploader, 200) ?? cleanAuxLine(src.channel, 200) ?? cleanAuxLine(src.creator, 200),
    durationSec: asNumber(src.duration),
    uploadDate: formatUploadDate(src.upload_date),
    viewCount: asNumber(src.view_count) === null ? null : Math.floor(asNumber(src.view_count)!),
    likeCount: asNumber(src.like_count) === null ? null : Math.floor(asNumber(src.like_count)!),
    description,
    descriptionTruncated,
    webpageUrl: safeAuxHttpUrl(src.webpage_url),
    extractor: cleanAuxLine(src.extractor_key, 100) ?? cleanAuxLine(src.extractor, 100),
    isLive: src.is_live === true,
    thumbnail: safeAuxHttpUrl(src.thumbnail),
  };
}

/** 字幕清单（纯函数）：info 的 subtitles＝人工字幕、automatic_captions＝自动字幕。 */
export function auxSubtitleInventory(info: Record<string, unknown>): AuxSubtitleInventory {
  // loop84: language keys ride into receipts and --sub-langs argv;
  // only language-shaped keys, capped, may pass.
  const keys = (value: unknown): string[] =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.keys(value as Record<string, unknown>)
          .filter((k) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,34}$/.test(k))
          .sort()
          .slice(0, 100)
      : [];
  const src = objectOrEmpty(info); return { manual: keys(src.subtitles), auto: keys(src.automatic_captions) };
}

/** 最佳音频轨（纯函数）：优先纯音频格式里码率最高者；给转写衔接点。 */
export function pickAuxAudioTrack(info: Record<string, unknown>): AuxAudioTrack | null {
  const src = objectOrEmpty(info);
  const formats = (Array.isArray(src.formats) ? src.formats : []).filter(
    (f): f is Record<string, unknown> => !!f && typeof f === "object" && !Array.isArray(f),
  );
  const withAudio = formats.filter((f) => {
    const acodec = asString(f.acodec);
    return acodec !== null && acodec !== "none";
  });
  if (withAudio.length === 0) return null;
  const audioOnly = withAudio.filter((f) => {
    const vcodec = asString(f.vcodec);
    return vcodec === null || vcodec === "none";
  });
  const pool = audioOnly.length > 0 ? audioOnly : withAudio;
  const rate = (f: Record<string, unknown>): number => asNumber(f.abr) ?? asNumber(f.tbr) ?? 0;
  const best = [...pool].sort((a, b) => rate(b) - rate(a))[0]!;
  return {
    formatId: cleanAuxLine(best.format_id, 64),
    ext: cleanAuxLine(best.ext, 32),
    acodec: cleanAuxLine(best.acodec, 64),
    abrKbps: rate(best) > 0 && Number.isFinite(rate(best)) ? rate(best) : null,
    filesize: asNumber(best.filesize) ?? asNumber(best.filesize_approx),
    url: safeAuxHttpUrl(best.url),
  };
}

const SUBTITLE_LANG_PREFS: readonly string[] = objectFreeze(["zh-Hans", "zh-CN", "zh-TW", "zh", "en-US", "en", "ja", "ko"]);

/**
 * 字幕语言挑选（纯函数）：人工字幕优先于自动字幕；偏好序＝视频
 * 原语种 → SUBTITLE_LANG_PREFS → 其余按字母序补，上限 maxLangs。
 * 返回要向外部件请求的具体语种码与每个码的来源（manual/auto）。
 */
export function pickAuxSubtitleLangs(
  inventory: AuxSubtitleInventory,
  info: Record<string, unknown>,
  requested?: readonly string[],
  maxLangs: number = AUX_SUBTITLE_MAX_LANGS,
): { lang: string; kind: "manual" | "auto" }[] {
  // loop84: NaN cap used to mean unbounded subtitle languages.
  const cap = Math.floor(clampFinite(maxLangs, AUX_SUBTITLE_MAX_LANGS, 1, 5));
  const inv = {
    manual: Array.isArray(inventory?.manual) ? inventory.manual.filter((l) => typeof l === "string") : [],
    auto: Array.isArray(inventory?.auto) ? inventory.auto.filter((l) => typeof l === "string") : [],
  };
  const infoSrc: Record<string, unknown> = objectOrEmpty(info);
  const matchIn = (available: readonly string[], want: string): string | null => {
    if (available.includes(want)) return want;
    return available.find((lang) => lang === want || lang.startsWith(`${want}-`) || want.startsWith(`${lang}-`)) ?? null;
  };
  const wants: string[] = [];
  const pushWant = (w: string | null | undefined) => {
    if (w && !wants.includes(w)) wants.push(w);
  };
  const req = Array.isArray(requested) ? requested.filter((r) => typeof r === "string") : [];
  if (req.length > 0) {
    for (const r of req) pushWant(r);
  } else {
    pushWant(asString(infoSrc.language));
    for (const pref of SUBTITLE_LANG_PREFS) pushWant(pref);
  }
  const picked: { lang: string; kind: "manual" | "auto" }[] = [];
  const used = new Set<string>();
  // 两遍扫：先把全部偏好在人工字幕里扫一遍（人工优先于自动是
  // 硬口径，不许原语种的自动字幕挤掉另一偏好位的人工字幕），
  // 再用自动字幕补满余位。
  for (const kind of ["manual", "auto"] as const) {
    const available = kind === "manual" ? inv.manual : inv.auto;
    for (const want of wants) {
      if (picked.length >= cap) break;
      const hit = matchIn(available, want);
      if (hit && !used.has(hit.toLowerCase())) {
        picked.push({ lang: hit, kind });
        used.add(hit.toLowerCase());
      }
    }
    if (picked.length >= cap) break;
  }
  if (picked.length === 0 && req.length === 0) {
    // 偏好全落空：人工字幕有啥拿啥（字母序前 cap 个），再轮到自动。
    for (const lang of inv.manual) {
      if (picked.length >= cap) break;
      picked.push({ lang, kind: "manual" });
    }
    for (const lang of inv.auto) {
      if (picked.length >= cap) break;
      if (!used.has(lang.toLowerCase())) picked.push({ lang, kind: "auto" });
    }
  }
  return picked;
}

/* ================= 字幕文件解析（纯函数） ================= */

export interface AuxSubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

function parseTimestamp(raw: string): number | null {
  const m = /^(?:(\d+):)?([0-5]?\d):([0-5]\d)[.,](\d{1,3})$/.exec(raw.trim());
  if (!m) return null;
  const hours = m[1] ? Number(m[1]) : 0;
  return hours * 3600 + Number(m[2]!) * 60 + Number(m[3]!) + Number((m[4] ?? "0").padEnd(3, "0")) / 1000;
}

/**
 * VTT/SRT → 带时间轴的段（纯函数）：去头、去样式标签、合并多行。
 * 认不出时间轴的文件返回空数组（调用方如实记 parse-empty）。
 */
const SUBTITLE_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};
function decodeSubtitleEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#")) {
      const cp = body[1] === "x" ? parseIntValue(body.slice(2), 16) : parseIntValue(body.slice(1), 10);
      return Number.isFinite(cp) && cp >= 32 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
        ? stringFromCodePoint(cp)
        : "\ufffd";
    }
    return SUBTITLE_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

export function parseAuxSubtitleCues(content: string): AuxSubtitleCue[] {
  const cues: AuxSubtitleCue[] = [];
  // loop84: BOM (Windows exports) must not poison the first block.
  const blocks = stringOrEmpty(content).replace(/^\ufeff/, "").replace(/\r\n/g, "\n").split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = splitTrimmedNonEmpty(block, "\n");
    const timingIdx = lines.findIndex((line) => line.includes("-->"));
    if (timingIdx < 0) continue;
    const timing = lines[timingIdx]!;
    const [startRaw, endRaw] = timing.split("-->").map((part) => part.trim().split(/\s+/)[0] ?? "");
    const startSec = parseTimestamp(startRaw ?? "");
    const endSec = parseTimestamp(endRaw ?? "");
    if (startSec === null || endSec === null) continue;
    if (startSec > 7 * 24 * 3600 || endSec > 7 * 24 * 3600) continue;
    const text = collapseWhitespace(
      decodeSubtitleEntities(
        lines.slice(timingIdx + 1).join(" ").replace(/<[^>]+>/g, ""),
      ).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " "),
    ) /* D192 */
      .trim()
      .slice(0, 2000);
    if (!text) continue;
    // 自动字幕常见的滚动重复行：与上一段同文则跳过（只留首次）。
    if (cues.length > 0 && cues[cues.length - 1]!.text === text) continue;
    if (cues.length >= 10000) break;
    cues.push({ startSec, endSec: Math.max(endSec, startSec), text });
  }
  return cues;
}

/** 段表 → 给模型看的纯文本（[mm:ss] 前缀），按上限截断并标旗。 */
export function renderAuxSubtitleText(
  cues: readonly AuxSubtitleCue[],
  maxChars: number = AUX_SUBTITLE_TEXT_MAX_CHARS,
): { text: string; truncated: boolean } {
  // loop84: NaN cap used to render unbounded; NaN/Infinity stamps forged lines.
  const cap = Math.floor(clampFinite(maxChars, AUX_SUBTITLE_TEXT_MAX_CHARS, 0, 200000));
  const stamp = (sec: number): string => {
    const total = Math.max(0, Math.floor(sec));
    const mm = padTwo(Math.floor(total / 60));
    const ss = padTwo(total % 60);
    return `${mm}:${ss}`;
  };
  let text = "";
  let truncated = false;
  for (const cue of arrayOrEmpty(cues)) {
    if (!cue || typeof cue.text !== "string" || !Number.isFinite(cue.startSec) || cue.startSec < 0) continue;
    const line = `[${stamp(cue.startSec)}] ${cleanAuxLine(cue.text, 2000) ?? ""}`;
    if (text.length + line.length + 1 > cap) {
      truncated = true;
      break;
    }
    text = text ? `${text}\n${line}` : line;
  }
  return { text, truncated };
}

/* ================= 工具注册 ================= */

function sanitizeRequestedLangs(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const langs = value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v))
    .slice(0, 5);
  return langs.length > 0 ? langs : undefined;
}

/* ================= 外部件运行器（探测＋调用，video_info 与 A4 批量共用） ================= */

/**
 * yt-dlp 运行器：探测缓存、在场断言（module-missing/pin-mismatch
 * 响亮拒）、argv 调用三件收成一面——video_info 与 batch_collect
 * 的视频件/列表展开共用同一运行器，探测与拒用口径不许有第二份。
 */
export interface AuxYtdlpRunner {
  command: string;
  timeoutMs: number;
  networkMode: NetworkMode;
  probe: (cwd: string) => Promise<AuxYtdlpProbe>;
  requireYtdlp: (cwd: string) => Promise<AuxYtdlpProbe>;
  run: (argv: string[], cwd: string) => Promise<RunOutcome>;
}

export function createAuxYtdlpRunner(deps: AuxVideoToolDeps): AuxYtdlpRunner {
  const safeDeps: AuxVideoToolDeps = deps && typeof deps === "object" ? deps : ({} as AuxVideoToolDeps);
  const config: AuxYtdlpConfig = safeDeps.ytdlp && typeof safeDeps.ytdlp === "object" ? safeDeps.ytdlp : {};
  const command = (typeof config.command === "string" ? config.command.trim() : "") || AUX_YTDLP_DEFAULT_COMMAND;
  // loop84: NaN timeout/cap used to reach the sandbox as NaN (no budget).
  const cap = clampFinite(safeDeps.timeoutCapMs, AUX_VIDEO_MAX_TIMEOUT_MS, 1000, AUX_VIDEO_PARSE_HARD_TIMEOUT_MS);
  const timeoutMs = clampFinite(safeDeps.timeoutMs, AUX_VIDEO_DEFAULT_TIMEOUT_MS, Math.min(5_000, cap), cap);
  const networkMode: NetworkMode = safeDeps.networkMode ?? "host";
  let probeCache: { at: number; probe: AuxYtdlpProbe } | null = null;

  async function probe(cwd: string): Promise<AuxYtdlpProbe> {
    if (probeCache && Date.now() - probeCache.at < AUX_VIDEO_PROBE_CACHE_MS) return { ...probeCache.probe };
    const result = await probeAuxYtdlp(safeDeps.backend, config, cwd, networkMode);
    probeCache = { at: Date.now(), probe: { ...result } };
    return { ...result };
  }

  async function requireYtdlp(cwd: string): Promise<AuxYtdlpProbe> {
    const result = await probe(cwd);
    if (!result.present) {
      throw new ToolError(
        "module-missing",
        `yt-dlp is not available on this machine (${result.detail}). The framework does not bundle yt-dlp — install it locally (e.g. pip install yt-dlp) or point the assembly at a local copy; video metadata/subtitle extraction cannot be faked.`,
      );
    }
    if (result.pinOk === false) {
      throw new ToolError(
        "pin-mismatch",
        `yt-dlp at "${command}" does not match the assembly's sha256 pin (got ${result.sha256 ?? "unreadable"}); refusing to run an unverified external binary.`,
      );
    }
    return result;
  }

  async function run(argv: string[], cwd: string): Promise<RunOutcome> {
    try {
      return await safeDeps.backend.run({ command: [command, ...argv], cwd, timeoutMs, network: networkMode });
    } catch (error) {
      if (error instanceof SandboxError) {
        throw new ToolError("sandbox-unavailable", `could not run yt-dlp in the sandbox: ${cleanAuxLine(error.message, 200) ?? "sandbox error"}`);
      }
      throw error;
    }
  }

  return { command, timeoutMs, networkMode, probe, requireYtdlp, run };
}

/* ================= F4 登录态 Cookie 委托基元（A5，批四十八） ================= */

/**
 * yt-dlp `--cookies-from-browser` 认的浏览器名白名单：框架只把
 * 名字作为单个 argv 元素传给外部件，名单外一律 bad-args 响亮拒
 * ——不给模型拼 argv 旗标的机会。Cookie 本体在外部件进程内直读
 * 用户本机浏览器档案，框架全程不经手（设计 §二 F4）。
 */
export const AUX_COOKIE_BROWSERS = objectFreeze([
  "brave",
  "chrome",
  "chromium",
  "edge",
  "firefox",
  "opera",
  "safari",
  "vivaldi",
  "whale",
] as const);
export type AuxCookieBrowser = (typeof AUX_COOKIE_BROWSERS)[number];

/** 浏览器名校验/归一（纯函数式，失败抛 ToolError bad-args）。 */
export function resolveAuxCookiesBrowser(value: unknown): AuxCookieBrowser {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  if ((AUX_COOKIE_BROWSERS as readonly string[]).includes(name)) return name as AuxCookieBrowser;
  throw new ToolError(
    "bad-args",
    `video_info_with_cookies needs "browser" to be one of: ${AUX_COOKIE_BROWSERS.join(", ")} (the browsers yt-dlp can read cookies from on this machine)`,
  );
}

export type AuxCookieFailureCode = "cookies-browser-missing" | "cookies-unreadable" | "cookies-rejected";

/**
 * 外部件带 Cookie 调用失败的归类（纯函数）：只认提取器 stderr 的
 * 形态，认不出返回 null（调用方保留原 extract-failed 口径）。
 * 三类对应任务口径的三种响亮回码：浏览器/档案不在场、档案读不
 * 动（加密/锁定/权限）、平台拒收（要求新鲜 Cookie/登录）。
 */
export function classifyAuxCookieFailure(stderr: string): AuxCookieFailureCode | null {
  const text = stringOrEmpty(stderr);
  if (/(could not|failed to|cannot|unable to)\s+(find|locate|load|extract|get)\b[^\n]*cookie|cookie[^\n]*(not found|no such|missing)/i.test(text)) {
    return "cookies-browser-missing";
  }
  if (/decrypt|dpapi|database is locked|copy\b[^\n]*cookie database|permission denied|operation not permitted/i.test(text)) {
    return "cookies-unreadable";
  }
  if (/fresh cookies|cookies?\s+(are\s+)?(required|needed)|log ?in\s+(is\s+)?required|sign in|login required|please (log|sign) in/i.test(text)) {
    return "cookies-rejected";
  }
  return null;
}

function auxCookieFailureMessage(code: AuxCookieFailureCode, browser: string, host: string, tail: string): string {
  const base = {
    "cookies-browser-missing": `yt-dlp could not find a ${browser} cookie store on this machine, so the login state was never read. Install ${browser} (and visit the site once so a profile exists), or name a different "browser".`,
    "cookies-unreadable": `yt-dlp found the ${browser} profile but could not read its cookies (encrypted or locked profile — close ${browser} completely and try again). The framework never sees the cookie values either way.`,
    "cookies-rejected": `${host} refused the login state read from ${browser} (cookies rejected or too stale). Log in to the site in ${browser} again, then retry.`,
  }[code];
  return `${base} No anonymous retry was attempted. Extractor said: ${tail}`;
}

/** 全部 yt-dlp 调用的公共旗标：堵本机配置夹带、关缓存、自带 socket 超时小于沙箱预算。 */
// loop84: frozen — a caller must not poison later calls with cookie flags.
export const AUX_YTDLP_COMMON_ARGS: readonly string[] = objectFreeze(["--ignore-config", "--no-cache-dir", "--socket-timeout", "15", "--retries", "2"]);
const COMMON_ARGS = AUX_YTDLP_COMMON_ARGS;
const BASE_ARGS = [...COMMON_ARGS, "--no-playlist"];

/* ================= 列表/频道展开（A4 调度面用） ================= */

export interface AuxPlaylistEntry {
  url: string;
  title: string | null;
  id: string | null;
}

export interface AuxPlaylistExpansion {
  /** 展开出的条目（已按 maxEntries 截断、只含过安全关的绝对 https URL）。 */
  entries: AuxPlaylistEntry[];
  /** 提取器报出的条目总数（截断前）。 */
  totalEntries: number;
  /** 因 URL 不合安全关被丢弃的条目数。 */
  droppedEntries: number;
  /** 目标本身是列表/频道（有 entries 数组）才为 true；单视频为 false。 */
  isPlaylist: boolean;
}

/**
 * 频道/列表展开（--flat-playlist，只取条目清单不取单条元数据）：
 * 供 batch_collect 把一个列表 URL 展开为单件队列。目标不是列表
 * 时 isPlaylist=false、entries 为空，调用方按单件处理。展开上限
 * maxEntries 由调用方按批配额给，超出只截断并在 totalEntries 里
 * 如实留数，不静默吞。
 */
export async function expandAuxPlaylistEntries(
  runner: AuxYtdlpRunner,
  rawUrl: string,
  cwd: string,
  maxEntries: number,
): Promise<AuxPlaylistExpansion> {
  const verdict = checkAuxFetchUrl(rawUrl);
  if (!verdict.ok) throw new ToolError(verdict.code, `refused the URL: ${verdict.reason}`);
  await runner.requireYtdlp(cwd);
  const normalized = normalizeAuxUrl(rawUrl);
  const outcome = await runner.run(
    [...COMMON_ARGS, "--no-warnings", "--flat-playlist", "--dump-single-json", normalized],
    cwd,
  );
  if (outcome.timedOut) {
    throw new ToolError("extract-timeout", `yt-dlp playlist expansion exceeded the ${runner.timeoutMs}ms budget for ${verdict.url.hostname}`);
  }
  if (outcome.captureTruncated) {
    throw new ToolError("output-too-large", "yt-dlp playlist output exceeded the sandbox capture cap; refusing to parse a truncated listing");
  }
  if (outcome.exitCode !== 0) {
    const tail = cleanAuxLine((typeof outcome.stderr === "string" ? outcome.stderr : "").trim().split("\n").slice(-3).join(" "), 300) ?? "";
    throw new ToolError("extract-failed", `yt-dlp could not expand ${verdict.url.hostname} (exit ${outcome.exitCode}): ${tail}`);
  }
  const jsonStart = indexOfOpenBrace(outcome.stdout, "{");
  let info: Record<string, unknown>;
  try {
    if (jsonStart < 0) throw new Error("no JSON object in output");
    info = JSON.parse(outcome.stdout.slice(jsonStart)) as Record<string, unknown>;
    if (!info || typeof info !== "object" || Array.isArray(info)) throw new Error("not an object");
  } catch {
    throw new ToolError("extract-failed", "yt-dlp returned a playlist document that is not parseable JSON");
  }
  const rawEntries = Array.isArray(info.entries) ? info.entries : null;
  if (!rawEntries) {
    return { entries: [], totalEntries: 0, droppedEntries: 0, isPlaylist: false };
  }
  const entries: AuxPlaylistEntry[] = [];
  let dropped = 0;
  // loop84: NaN maxEntries used to expand without bound.
  const cap = Math.floor(clampFinite(maxEntries, 0, 0, 10000));
  const seenUrls = new Set<string>();
  for (const raw of rawEntries) {
    if (entries.length >= cap) break;
    if (!raw || typeof raw !== "object") {
      dropped++;
      continue;
    }
    const record = raw as Record<string, unknown>;
    const candidate =
      (typeof record.webpage_url === "string" && record.webpage_url) ||
      (typeof record.url === "string" && record.url) ||
      "";
    if (!candidate || !checkAuxFetchUrl(candidate).ok || seenUrls.has(candidate)) {
      dropped++;
      continue;
    }
    seenUrls.add(candidate);
    entries.push({
      url: candidate,
      title: cleanAuxLine(record.title, 300),
      id: cleanAuxLine(record.id, 200),
    });
  }
  return { entries, totalEntries: rawEntries.length, droppedEntries: dropped, isPlaylist: true };
}

/**
 * F2 单件获取共享实现：video_info 工具面与 batch_collect 的视频
 * 件共用同一份（白名单/缺口拒/探测/两段式/落盘口径不许有第二
 * 份）。args 同 video_info 工具参数（url/subtitles/subtitleLangs/
 * save），失败一律 ToolError 响亮抛。
 */
export async function fetchAuxVideoInfo(
  deps: AuxVideoToolDeps,
  runner: AuxYtdlpRunner,
  args: Record<string, unknown>,
  context: ToolCallContext,
  options: { cookiesFromBrowser?: string } = {},
): Promise<{ text: string; details?: unknown }> {
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new ToolError("bad-args", "video_info needs an arguments object with a url");
    }
    // loop84: string booleans used to silently mean false.
    for (const key of ["subtitles", "save"] as const) {
      if (args[key] !== undefined && typeof args[key] !== "boolean") {
        throw new ToolError("bad-args", `video_info "${key}" must be a boolean`);
      }
    }
    if (
      args.subtitleLangs !== undefined &&
      (!Array.isArray(args.subtitleLangs) || args.subtitleLangs.some((l) => typeof l !== "string"))
    ) {
      throw new ToolError("bad-args", 'video_info "subtitleLangs" must be an array of language-code strings');
    }
    const rawUrl = typeof args.url === "string" && args.url.trim() ? args.url.trim() : null;
    if (!rawUrl) throw new ToolError("bad-args", "video_info needs a url");
    const verdict = checkAuxFetchUrl(rawUrl);
    if (!verdict.ok) throw new ToolError(verdict.code, `video_info refused the URL: ${verdict.reason}`);
    const entry: AuxPlatformEntry | null = identifyAuxPlatform(rawUrl);
    if (!entry) {
      throw new ToolError(
        "platform-not-covered",
        "video_info only handles platforms in the built-in coverage table (see platform_coverage). For a generic web page use web_fetch instead.",
      );
    }
    const coverage: AuxPlatformCoverage = auxPlatformCoverage(entry);
    if (!coverage.extractorCovered) {
      throw new ToolError(
        "extractor-missing",
        `No video extractor covers ${entry.labelZh} (${entry.labelEn}): ${coverage.gapNote ?? "registered gap"}`,
      );
    }
    // F4（A5）：只有 credential 级工具面会传 cookiesFromBrowser；
    // video_info 本体与批量单件恒不传（匿名面口径不变）。浏览器
    // 名在此再校验一道（内部 API 也不许拼旗标），Cookie 值自始
    // 至终只在外部件进程内，框架只多传这一个名字参数。
    const cookiesBrowser =
      options.cookiesFromBrowser !== undefined ? resolveAuxCookiesBrowser(options.cookiesFromBrowser) : null;
    const cookieArgs = cookiesBrowser ? ["--cookies-from-browser", cookiesBrowser] : [];
    const wantSubtitles = args.subtitles === true;
    const save = args.save === true;
    let guard: WorkspaceGuard | undefined;
    try {
      guard = deps.guardFor?.(context) ?? deps.guard;
    } catch (error) {
      if (error instanceof WorkspaceError) throw new ToolError(error.code, error.message);
      throw new ToolError("io-error", cleanAuxLine(errorMessage(error), 200) ?? "workspace guard failed");
    }
    if ((wantSubtitles || save) && !guard) {
      throw new ToolError(
        "workspace-unavailable",
        "video_info cannot save subtitles/info in this assembly (no workspace guard configured); call with subtitles=false and save=false for metadata only.",
      );
    }
    const cwd = guard ? guard.cwd() : tmpdir();
    const ytdlp = await runner.requireYtdlp(cwd);
    const normalized = normalizeAuxUrl(rawUrl);

    /* ---- 第一段：元数据（info JSON） ---- */
    const infoOutcome = await runner.run([...BASE_ARGS, ...cookieArgs, "--no-warnings", "--dump-single-json", normalized], cwd);
    if (infoOutcome.timedOut) {
      throw new ToolError("extract-timeout", `yt-dlp metadata fetch exceeded the ${runner.timeoutMs}ms budget for ${verdict.url.hostname}`);
    }
    if (infoOutcome.captureTruncated) {
      throw new ToolError("output-too-large", "yt-dlp metadata output exceeded the sandbox capture cap; refusing to parse a truncated info document");
    }
    if (infoOutcome.exitCode !== 0) {
      const tail = cleanAuxLine((typeof infoOutcome.stderr === "string" ? infoOutcome.stderr : "").trim().split("\n").slice(-3).join(" "), 300) ?? "";
      if (cookiesBrowser) {
        // 带 Cookie 失败＝响亮专码（浏览器不在场/读不动/被拒），
        // 绝不静默降级成匿名重试——本行之后没有第二次调用。
        const cookieCode = classifyAuxCookieFailure(infoOutcome.stderr);
        if (cookieCode) throw new ToolError(cookieCode, auxCookieFailureMessage(cookieCode, cookiesBrowser, verdict.url.hostname, tail));
      }
      throw new ToolError("extract-failed", `yt-dlp could not extract metadata from ${verdict.url.hostname} (exit ${infoOutcome.exitCode}): ${tail}`);
    }
    const jsonStart = indexOfOpenBrace(infoOutcome.stdout, "{");
    let info: Record<string, unknown>;
    try {
      if (jsonStart < 0) throw new Error("no JSON object in output");
      info = JSON.parse(infoOutcome.stdout.slice(jsonStart)) as Record<string, unknown>;
      if (!info || typeof info !== "object" || Array.isArray(info)) throw new Error("not an object");
    } catch {
      throw new ToolError("extract-failed", "yt-dlp returned metadata that is not parseable JSON");
    }
    const meta = normalizeAuxVideoInfo(info);
    const inventory = auxSubtitleInventory(info);
    const audioTrack = pickAuxAudioTrack(info);

    /* ---- 产物目录（字幕/原始 info 落盘用） ---- */
    let workRel: string | null = null;
    let workAbs: string | null = null;
    if (guard && (wantSubtitles || save)) {
      const hash = createHash("sha256").update(normalized).digest("hex").slice(0, 10);
      workRel = `aux/video-${entry.id}-${hash}`;
      try {
        workAbs = guard.resolveWrite(join(workRel, ".keep"));
        mkdirSync(dirname(workAbs), { recursive: true });
      } catch (error) {
        if (error instanceof WorkspaceError) throw new ToolError(error.code, error.message);
        throw new ToolError("io-error", errorMessage(error));
      }
    }
    let savedInfoPath: string | undefined;
    if (guard && workAbs && workRel && (save || wantSubtitles)) {
      // loop84 P1: extractor id "../../x" used to write info.json
      // outside the workspace. Only a safe single segment may name it.
      const safeId =
        meta.id && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(meta.id) && !meta.id.includes("..")
          ? meta.id
          : "video";
      const infoPath = guard.resolveWrite(join(workRel, `${safeId}.info.json`));
      writeFileSync(infoPath, `${prettyJson(info)}\n`, "utf8");
      savedInfoPath = guard.relative(infoPath);
    }

    /* ---- 第二段：字幕（请求时才跑） ---- */
    interface FetchedSub {
      lang: string;
      kind: "manual" | "auto";
      cues: number;
      chars: number;
      truncated: boolean;
      text: string;
      savedPath?: string;
    }
    let fetchedSubs: FetchedSub[] = [];
    let subtitleError: string | undefined;
    if (wantSubtitles) {
      const picked = pickAuxSubtitleLangs(inventory, info, sanitizeRequestedLangs(args.subtitleLangs));
      if (picked.length === 0 && (inventory.manual.length > 0 || inventory.auto.length > 0)) {
        subtitleError = `none of the requested subtitle languages are available (available: manual [${inventory.manual.join(", ") || "none"}], auto [${inventory.auto.join(", ") || "none"}])`;
      }
      if (picked.length > 0 && workAbs) {
        const outDir = dirname(workAbs);
        // loop84 P1: the hash dir is reused across calls; a stale
        // subtitle file from an earlier video must not be returned
        // as this call's fresh fetch.
        const beforeSubs = new Map<string, string>();
        for (const name of readdirSync(outDir)) {
          try {
            const st = statSync(join(outDir, name));
            beforeSubs.set(name, `${st.size}:${st.mtimeMs}`);
          } catch { /* vanished */ }
        }
        const subOutcome = await runner.run(
          [
            ...BASE_ARGS,
            ...cookieArgs,
            "--skip-download",
            "--write-subs",
            "--write-auto-subs",
            "--sub-langs",
            picked.map((p) => p.lang).join(","),
            "--sub-format",
            "vtt/srt/best",
            "-o",
            join(outDir, "%(id)s.%(ext)s"),
            normalized,
          ],
          cwd,
        );
        if (subOutcome.timedOut) {
          throw new ToolError("extract-timeout", `yt-dlp subtitle fetch exceeded the ${runner.timeoutMs}ms budget for ${verdict.url.hostname}`);
        }
        if (subOutcome.exitCode !== 0) {
          const tail = cleanAuxLine((typeof subOutcome.stderr === "string" ? subOutcome.stderr : "").trim().split("\n").slice(-3).join(" "), 300) ?? "";
          if (cookiesBrowser) {
            const cookieCode = classifyAuxCookieFailure(subOutcome.stderr);
            if (cookieCode) throw new ToolError(cookieCode, auxCookieFailureMessage(cookieCode, cookiesBrowser, verdict.url.hostname, tail));
          }
          throw new ToolError("subtitle-failed", `yt-dlp could not fetch subtitles from ${verdict.url.hostname} (exit ${subOutcome.exitCode}): ${tail}`);
        }
        const kindByLang = newMap(picked.map((p) => [p.lang, p.kind]));
        const subFiles = readdirSync(outDir)
          .filter((name) => /\.(vtt|srt)$/i.test(name))
          .filter((name) => {
            try {
              const lst = lstatSync(join(outDir, name));
              if (!lst.isFile() || lst.isSymbolicLink() || lst.size > 8 * 1024 * 1024) return false;
              const before = beforeSubs.get(name);
              if (before === undefined) return true;
              if (before !== `${lst.size}:${lst.mtimeMs}`) return true;
              // Unchanged file only counts when it belongs to this
              // video id (yt-dlp "already downloaded" repeat call).
              return !!meta.id && (name.startsWith(`${meta.id}.`) || name.startsWith(`${meta.id}-`));
            } catch {
              return false;
            }
          })
          .sort();
        for (const name of subFiles) {
          const parts = name.split(".");
          const lang = parts.length >= 3 ? parts[parts.length - 2]! : "unknown";
          const cues = parseAuxSubtitleCues(readFileSync(join(outDir, name), "utf8"));
          const rendered = renderAuxSubtitleText(cues);
          fetchedSubs.push({
            lang,
            kind: kindByLang.get(lang) ?? (inventory.manual.includes(lang) ? "manual" : "auto"),
            cues: cues.length,
            chars: cues.reduce((sum, cue) => sum + cue.text.length, 0),
            truncated: rendered.truncated,
            text: rendered.text,
            ...(guard ? { savedPath: guard.relative(join(outDir, name)) } : {}),
          });
        }
        if (fetchedSubs.length === 0) {
          subtitleError = "yt-dlp reported success but produced no readable subtitle files";
        }
      }
    }

    /* ---- 组装回执 ---- */
    const lines: string[] = [];
    lines.push(`Video: ${meta.title ?? "(untitled)"} — ${entry.labelZh} (${entry.labelEn})`);
    if (meta.uploader) lines.push(`Uploader: ${meta.uploader}`);
    const facts: string[] = [];
    if (meta.durationSec !== null) facts.push(`duration ${Math.round(meta.durationSec)}s`);
    if (meta.uploadDate) facts.push(`uploaded ${meta.uploadDate}`);
    if (meta.viewCount !== null) facts.push(`views ${meta.viewCount}`);
    if (meta.isLive) facts.push("LIVE");
    if (facts.length > 0) lines.push(`Facts: ${facts.join(" · ")}`);
    if (meta.description) {
      lines.push(`Description: ${meta.description}${meta.descriptionTruncated ? " …(truncated; full text in the saved info JSON)" : ""}`);
    }
    lines.push(
      `Subtitles available: manual [${inventory.manual.join(", ") || "none"}] · auto [${inventory.auto.join(", ") || "none"}]`,
    );
    for (const sub of fetchedSubs) {
      lines.push(`--- subtitles (${sub.lang}, ${sub.kind}, ${sub.cues} cues${sub.truncated ? ", text truncated for display" : ""}) ---`);
      lines.push(sub.text);
      if (sub.savedPath) lines.push(`Saved subtitle file: ${sub.savedPath}`);
    }
    if (
      wantSubtitles &&
      fetchedSubs.length === 0 &&
      !subtitleError &&
      inventory.manual.length === 0 &&
      inventory.auto.length === 0
    ) {
      lines.push(
        audioTrack
          ? `No platform subtitles are available for this video. Transcription handoff — best audio track: format ${audioTrack.formatId ?? "?"} (${audioTrack.ext ?? "?"}, ${audioTrack.acodec ?? "?"}${audioTrack.abrKbps ? `, ~${Math.round(audioTrack.abrKbps)} kbps` : ""}); hand its URL (in details) to the media transcription helper. This module does not transcribe.`
          : "No platform subtitles are available, and no audio track was listed — nothing to hand to transcription.",
      );
    }
    if (subtitleError) lines.push(`Subtitle note: ${subtitleError}`);
    if (savedInfoPath) lines.push(`Saved raw metadata: ${savedInfoPath}`);
    lines.push(`Extractor: yt-dlp ${ytdlp.version ?? "(unknown version)"} via sandbox`);
    if (cookiesBrowser) {
      // 使用事实只记元信息（浏览器/平台/时刻在 details.loginState），
      // Cookie 值从未进框架——不接收、不落盘、不进日志、不进事件。
      lines.push(
        `Login state: yt-dlp read cookies from the local ${cookiesBrowser} browser inside its own process; the framework never received, stored, or logged any cookie values.`,
      );
    }

    return {
      text: lines.join("\n"),
      details: {
        url: normalized,
        platform: { ...coverage, tableVersion: AUX_PLATFORM_TABLE_VERSION },
        ytdlp: { version: ytdlp.version, command: runner.command },
        video: meta,
        subtitles: {
          available: { manual: inventory.manual, auto: inventory.auto },
          fetched: fetchedSubs.map((sub) => ({
            lang: sub.lang,
            kind: sub.kind,
            cues: sub.cues,
            chars: sub.chars,
            truncated: sub.truncated,
            ...(sub.savedPath ? { savedPath: sub.savedPath } : {}),
          })),
          ...(subtitleError ? { error: subtitleError } : {}),
        },
        ...(cookiesBrowser
          ? {
              loginState: {
                cookiesFromBrowser: cookiesBrowser,
                platform: entry.id,
                usedAt: nowIso() /* D189 */,
                note: "usage metadata only — no cookie values were received, stored, or logged by the framework",
              },
            }
          : {}),
        ...(audioTrack ? { transcriptionHandoff: { ...audioTrack, note: "best audio track for the media transcription helper; video_info does not download media or transcribe" } } : {}),
        ...(savedInfoPath ? { savedInfoPath } : {}),
      },
    };
}


/* loop105: video_info/video_parse parameter surface — the registered
   cap-rotation remainder (media cleared loop103/104; the cookies
   sister tool is a credential face and is NOT touched: normalization
   runs only in the video_info register wrapper and the video_parse
   executor, never inside shared fetchAuxVideoInfo, so batch_collect
   and video_info_with_cookies keep byte-identical behaviour).
   Baseline probe (loop104 dist, fake yt-dlp backend, zero network):
   url aliases link/videoUrl/shareText were dropped ("needs a url");
   subtitles aliases captions/withSubtitles/subtitle, lang aliases
   langs/languages/lang and saveInfo were silently ignored (call
   succeeded, no subtitles fetched, nothing saved); unknown fields
   download/format/quality/output/cookies/browser/proxy/password
   (video_info) and quality/format/output/subtitles/maxBytes/
   audioOnly/start/end/cookies (video_parse) were silently ignored
   while the call proceeded — the model believed a quality, an
   output path or even supplied cookies had been honoured;
   copy shapes (backticks/markdown/angle brackets), share text and
   schemeless hosts were refused by video_info, schemeless/array
   forms by video_parse; string/number booleans and string
   subtitleLangs were refused; language names (中文/English) and
   upper-case codes (EN) silently matched nothing, junk entries
   (../evil) silently fell back to defaults, >5 languages silently
   truncated, and subtitleLangs without subtitles=true was silently
   ignored; dual url/link with different values silently took url.
   Aliases fold, unknown/conflicting/out-of-range refuse by name
   before any backend call, ordinary canonical calls are identical. */
export const VIDEO_URL_FIELDS105 = [
  "url", "link", "href", "videoUrl", "video_url", "shareUrl", "share_url",
  "shareText", "share_text", "text", "pageUrl", "page", "target", "uri", "address",
] as const;
const VIDEO_SUB_FIELDS105 = [
  "subtitles", "subtitle", "captions", "caption", "subs",
  "withSubtitles", "with_subtitles", "fetchSubtitles", "includeSubtitles",
] as const;
const VIDEO_LANG_FIELDS105 = [
  "subtitleLangs", "subtitle_langs", "subtitleLanguages", "subtitle_languages",
  "captionLangs", "captionLanguages", "langs", "languages", "lang", "language",
] as const;
const VIDEO_SAVE_FIELDS105 = [
  "save", "saveInfo", "save_info", "saveMetadata", "keepInfo",
] as const;
const VIDEO_LANG_NAMES105: Record<string, string> = {
  "中文": "zh", "汉语": "zh", "简体中文": "zh-Hans", "简体": "zh-Hans",
  "繁体中文": "zh-TW", "繁体": "zh-TW", "英文": "en", "英语": "en",
  "日文": "ja", "日语": "ja", "韩文": "ko", "韩语": "ko",
  "法文": "fr", "法语": "fr", "德文": "de", "德语": "de",
  "西班牙文": "es", "西班牙语": "es", "俄文": "ru", "俄语": "ru",
  "阿拉伯文": "ar", "葡萄牙文": "pt", "意大利文": "it",
  "印地文": "hi", "泰文": "th", "越南文": "vi", "印尼文": "id",
  chinese: "zh", english: "en", japanese: "ja", korean: "ko",
  french: "fr", german: "de", spanish: "es", russian: "ru",
  arabic: "ar", portuguese: "pt", italian: "it", hindi: "hi",
  thai: "th", vietnamese: "vi", indonesian: "id",
  chi: "zh", zho: "zh", eng: "en", jpn: "ja", kor: "ko",
  "zh-cn": "zh-Hans", "zh-sg": "zh-Hans", "zh-tw": "zh-TW",
  "zh-hk": "zh-TW", "zh-mo": "zh-TW",
};
function foldVideoLang105(token: string): string {
  const t = token.normalize("NFKC").trim().replace(/^[`'"]+|[`'"]+$/g, "");
  const named = VIDEO_LANG_NAMES105[t] ?? VIDEO_LANG_NAMES105[t.toLowerCase()];
  if (named) return named;
  const u = t.replace(/_/g, "-");
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(u)) {
    auxBad98(
      `video_info subtitleLangs entry ${JSON.stringify(token.slice(0, 60))} is not a language code or known language name (examples: en, zh-Hans, 中文, English)`,
    );
  }
  return u.split("-").map((part, i) =>
    i === 0 ? part.toLowerCase()
    : part.length === 4 ? part[0]!.toUpperCase() + part.slice(1).toLowerCase()
    : part.length === 2 ? part.toUpperCase()
    : part.toLowerCase()).join("-");
}
function foldVideoLangs105(raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const tokens: string[] = [];
  const pushText = (text: string) => {
    for (const piece of text.split(/[,，、/;；\s]+/)) if (piece.trim()) tokens.push(piece);
  };
  if (typeof raw === "string") pushText(raw);
  else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item !== "string") {
        auxBad98('video_info "subtitleLangs" must be an array of language-code strings (or one comma-separated string)');
      }
      pushText(item);
    }
  } else {
    auxBad98('video_info "subtitleLangs" must be an array of language-code strings (or one comma-separated string)');
  }
  const langs: string[] = [];
  for (const token of tokens) {
    const lang = foldVideoLang105(token);
    if (!langs.some((l) => l.toLowerCase() === lang.toLowerCase())) langs.push(lang);
  }
  if (langs.length > 5) {
    auxBad98(`video_info subtitleLangs names ${langs.length} languages (max 5, at most 3 are fetched); send fewer — extra languages are refused, not truncated`);
  }
  return langs.length ? langs : undefined;
}
/** URL/share-text folding: copy shapes and schemeless hosts via the
    loop98 helper; share text (surrounding prose) yields its first
    http(s) link, or a bare www. link gaining https. The result is
    still gated by checkAuxFetchUrl downstream (https/public/no
    credentials); http:// stays refused there. */
function foldVideoUrl105(tool: string, raw: unknown): string | undefined {
  if (typeof raw === "string" && raw.length > 8000) {
    auxBad98(`${tool} url/share text is too long (${raw.length} chars, max 8000); send just the link — long input is refused, not truncated`);
  }
  const folded = auxUrlText98(raw, `${tool} url`);
  if (!folded) return undefined;
  if (/^https?:\/\/\S+$/i.test(folded)) return folded;
  const link = /https?:\/\/[^\s<>"'`]+/i.exec(folded)?.[0]
    ?? /(?:^|[\s(（【\[])((?:www\.)[^\s<>"'`]+)/i.exec(folded)?.[1];
  if (!link) return folded;
  let url = link.replace(/[.,;:!?，。；：、！？·…>"'`]+$/, "").replace(/[）】」』]+$/, "");
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]] as const) {
    while (url.endsWith(close) && url.split(close).length > url.split(open).length) {
      url = url.slice(0, -1);
    }
  }
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}
export function normalizeVideoInfoArgs105(
  args: Record<string, unknown>,
): Record<string, unknown> {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new ToolError("bad-args", "video_info needs an arguments object with a url");
  }
  auxUnknown98("video_info", args,
    [...VIDEO_URL_FIELDS105, ...VIDEO_SUB_FIELDS105, ...VIDEO_LANG_FIELDS105, ...VIDEO_SAVE_FIELDS105], {
      download: "video_info never downloads the media file; use video_parse to download it, or save=true here for the metadata JSON only",
      format: "video_info reads metadata/subtitles only and takes no format; use video_parse to download the file",
      quality: "video_info reads metadata/subtitles only and takes no quality; use video_parse to download the file",
      resolution: "video_info reads metadata/subtitles only and takes no resolution",
      output: "the save path is chosen by the system under aux/; an output field is not accepted",
      path: "the save path is chosen by the system under aux/; a path field is not accepted",
      filename: "the save path is chosen by the system under aux/; a filename field is not accepted",
      cookies: "video_info is anonymous and never uses cookies; remove the field and never paste cookie values",
      cookie: "video_info is anonymous and never uses cookies; remove the field and never paste cookie values",
      browser: "video_info is anonymous and never reads a browser session; remove the field",
      password: "video_info takes no password and never logs in; remove the field and never paste credentials",
      proxy: "video_info takes no proxy field; remove it",
      headers: "video_info takes no custom headers; remove the field",
      maxBytes: "video_info does not download media and takes no size cap; use video_parse to download",
      timeout: "video_info takes no timeout field; remove it",
      transcribe: "video_info returns platform subtitles only and does not transcribe; the result names the audio track for transcription when no subtitles exist",
      summary: "video_info returns metadata/subtitles as-is; summarize from its result instead",
      question: "video_info takes no question; read its metadata/subtitle result instead",
      prompt: "video_info takes no prompt; read its metadata/subtitle result instead",
    });
  const url = foldVideoUrl105("video_info", auxAlias98(args, [...VIDEO_URL_FIELDS105], "url"));
  if (!url) throw new ToolError("bad-args", "video_info needs a url");
  let subtitles = auxBool98(
    auxAlias98(args, [...VIDEO_SUB_FIELDS105], "subtitles"), 'video_info "subtitles"');
  const save = auxBool98(
    auxAlias98(args, [...VIDEO_SAVE_FIELDS105], "save"), 'video_info "save"');
  const subtitleLangs = foldVideoLangs105(
    auxAlias98(args, [...VIDEO_LANG_FIELDS105], "subtitleLangs"));
  if (subtitleLangs) {
    if (subtitles === false) {
      auxBad98("video_info subtitleLangs was given but subtitles=false; drop one — languages are only fetched with subtitles=true");
    }
    subtitles = true;
  }
  return {
    url,
    ...(subtitles !== undefined ? { subtitles } : {}),
    ...(subtitleLangs ? { subtitleLangs } : {}),
    ...(save !== undefined ? { save } : {}),
  };
}
export function normalizeVideoParseArgs105(
  args: Record<string, unknown>,
): { url: string } {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new ToolError("bad-args", "video_parse needs an arguments object with a url");
  }
  auxUnknown98("video_parse", args, [...VIDEO_URL_FIELDS105], {
    quality: "video_parse takes no quality field; it tries the best format first and steps down to 720p before refusing an oversized video",
    resolution: "video_parse takes no resolution field; it tries the best format first and steps down to 720p before refusing an oversized video",
    height: "video_parse takes no height field; it tries the best format first and steps down to 720p before refusing an oversized video",
    format: "video_parse takes no format field; the downloaded file keeps the platform format (merged to mp4 when possible)",
    output: "the save path is chosen by the system under aux/; an output field is not accepted",
    path: "the save path is chosen by the system under aux/; a path field is not accepted",
    filename: "the save path is chosen by the system under aux/; a filename field is not accepted",
    maxBytes: "the size cap is an assembly setting, not a call field; remove it",
    maxSize: "the size cap is an assembly setting, not a call field; remove it",
    subtitles: "video_parse downloads the media file only; use video_info with subtitles=true for subtitle text",
    captions: "video_parse downloads the media file only; use video_info with subtitles=true for subtitle text",
    audioOnly: "video_parse downloads the video file, not audio only; remove the field",
    audio: "video_parse downloads the video file, not audio only; remove the field",
    start: "video_parse downloads the whole video and takes no start/end trim; trim the saved file afterwards",
    end: "video_parse downloads the whole video and takes no start/end trim; trim the saved file afterwards",
    duration: "video_parse downloads the whole video and takes no duration trim; trim the saved file afterwards",
    cookies: "video_parse is anonymous and never uses cookies; remove the field and never paste cookie values",
    cookie: "video_parse is anonymous and never uses cookies; remove the field and never paste cookie values",
    browser: "video_parse is anonymous and never reads a browser session; remove the field",
    password: "video_parse takes no password and never logs in; remove the field and never paste credentials",
    proxy: "video_parse takes no proxy field; remove it",
    overwrite: "each download lands in its own hashed aux/ directory; overwrite is not a field",
    playlist: "video_parse downloads one video, not a playlist; send one video link",
  });
  const url = foldVideoUrl105("video_parse", auxAlias98(args, [...VIDEO_URL_FIELDS105], "url"));
  if (!url) {
    throw new ToolError("bad-args", "video_parse needs a url (a video page URL, or share text containing one)");
  }
  return { url };
}

export function registerAuxVideoTools(registry: ToolRegistry, deps: AuxVideoToolDeps): void {
  const runner = createAuxYtdlpRunner(deps);
  const videoInfo: ToolExecutor = async (args, context) =>
    fetchAuxVideoInfo(deps, runner, normalizeVideoInfoArgs105(args), context); /* loop105 */
  registry.register(
    {
      name: "video_info",
      description:
        "Read a video's metadata and (optionally) its platform subtitles via the locally installed yt-dlp. Only platforms in the built-in coverage table are accepted; known gaps (Kuaishou, WeChat Channels) are reported honestly, and if yt-dlp is not installed on this machine the tool reports module-missing instead of faking results. Set subtitles=true to also fetch subtitle text with timestamps (saved under aux/ in the workspace); when a video has no subtitles, the result names the best audio track to hand to transcription. This tool never downloads the media file itself.",
      parameters: {
        type: "object",
        properties: {
          url: auxProp98("Absolute https URL of the video page, or share text containing one (aliases: link, href, videoUrl, shareText)"),
          link: auxProp98("Alias of url"), href: auxProp98("Alias of url"),
          videoUrl: auxProp98("Alias of url"), video_url: auxProp98("Alias of url"),
          shareUrl: auxProp98("Alias of url"), share_url: auxProp98("Alias of url"),
          shareText: auxProp98("Alias of url (share text containing the link)"),
          share_text: auxProp98("Alias of url"), text: auxProp98("Alias of url"),
          pageUrl: auxProp98("Alias of url"), page: auxProp98("Alias of url"),
          target: auxProp98("Alias of url"), uri: auxProp98("Alias of url"),
          address: auxProp98("Alias of url"),
          subtitles: auxProp98("Also fetch platform subtitle text (manual subtitles preferred over auto captions) (aliases: captions, withSubtitles)"),
          subtitle: auxProp98("Alias of subtitles"), captions: auxProp98("Alias of subtitles"),
          caption: auxProp98("Alias of subtitles"), subs: auxProp98("Alias of subtitles"),
          withSubtitles: auxProp98("Alias of subtitles"), with_subtitles: auxProp98("Alias of subtitles"),
          fetchSubtitles: auxProp98("Alias of subtitles"), includeSubtitles: auxProp98("Alias of subtitles"),
          subtitleLangs: auxProp98("Preferred subtitle languages, codes or names, array or comma-separated (default: original language, then Chinese, then English; at most 3 are fetched; giving languages implies subtitles=true) (aliases: langs, languages, lang)"),
          subtitle_langs: auxProp98("Alias of subtitleLangs"),
          subtitleLanguages: auxProp98("Alias of subtitleLangs"),
          subtitle_languages: auxProp98("Alias of subtitleLangs"),
          captionLangs: auxProp98("Alias of subtitleLangs"),
          captionLanguages: auxProp98("Alias of subtitleLangs"),
          langs: auxProp98("Alias of subtitleLangs"), languages: auxProp98("Alias of subtitleLangs"),
          lang: auxProp98("Alias of subtitleLangs"), language: auxProp98("Alias of subtitleLangs"),
          save: auxProp98("Also save the raw extractor metadata JSON into the workspace (aux/) (alias: saveInfo)"),
          saveInfo: auxProp98("Alias of save"), save_info: auxProp98("Alias of save"),
          saveMetadata: auxProp98("Alias of save"), keepInfo: auxProp98("Alias of save"),
        },
        required: [],
      },
      source: "builtin",
      // 分级修正（2026-11-21）：只读元数据/字幕读取归 read 级免
      // 审批（匿名通道）；带 Cookie 的姊妹工具 video_info_with_
      // cookies 是凭据类，维持 external 逐次审批不动（见
      // aux-cookies.ts 的 N-6 声明）。
      riskClass: "read",
    },
    videoInfo,
  );
}
