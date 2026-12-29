// 辅助模块「解析视频」（2026-11-20 机主亲令）：媒体本体下载级工具
// ——用户在网站托管面对话或 TG 机器人里发来某平台的分享链接（常是
// 一整段分享文案里嵌一条短链），本工具解析出链接、经本机 yt-dlp
// 把视频本体下载到当前工作区，产物经既有产物回传链发回用户（TG
// 发视频文件、网站落工作区可下载；回传上限本身属网关批，本工具只
// 保证产出物形状：文件落工作区＋结构化结果）。
//
// 治理变更（机主 2026-11-20 亲令，取代设计 §一旧划线）：aux-video
// .ts 文件头登记的旧划线「媒体下载另立 external-exec 级工具、托管
// 不可见」——本工具即该下载级工具（AUX_TOOL_GRADES 归 external-
// exec），且按令托管可见：TG/网站托管面正是它的主面，分级闸已同
// 步放行（aux-fetch.ts 的 auxGradeAllows）。本地轨同样可用。
//
// 纪律（与 A3 同源，不另起第二份实现）：
// - yt-dlp 不进框架依赖、不随框架包分发；探测/module-missing/sha
//   钉/argv 调用全走 aux-video.ts 的共享运行器（createAuxYtdlp
//   Runner，只是经 timeoutCapMs 给下载留更长的单次预算）；不在场
//   响亮回 module-missing，绝不静默降级、绝不假装下到。
// - Cookie 纪律不变：本体永不传 --cookies/--cookies-from-browser，
//   公共旗标带 --ignore-config 堵本机配置夹带；平台要求登录态时
//   响亮回 login-required 并明说本工具不走 Cookie 通道（本批不
//   开 Cookie 通道；抖音等平台的匿名实测结论见覆盖表与批报告）。
// - 目标安全关与 A2 同一道（checkAuxFetchUrl：只许 https 公网、
//   无凭据，拒内网/回环/本机名）；覆盖表内缺口平台（快手/微信
//   视频号/Threads）在任何外部件调用之前响亮回 extractor-
//   missing；表外站点以 yt-dlp 提取器全集为底尝试，提取器明确
//   回 Unsupported URL 时归 platform-not-covered 响亮拒——不把
//   「提取器在列」冒充「实测可用」，可用性以覆盖表实测回填为准。
// - argv 调用、不拼 shell；每次调用都有超时预算；文件大小硬顶
//   （缺省 200MB，装配可调低、不许越顶）：外部件 --max-filesize
//   先行拦截＋落盘后 stat 复核双保险；最佳格式超限时自动降一档
//   （720p）再试，仍超限删文件响亮回 file-too-large，绝不把半成
//   品当产物交付；失败时清掉本次调用新产生的半成品文件。
// - 直播流不录：元数据预检见 is_live 即拒（live-not-supported）
//   ——本工具取已发布视频本体，直播录制是另一个产品形态。
// - 交付件验内容、不只验存在/大小：无 ffmpeg 时 yt-dlp 对合并式
//   可能零退出却只落一个分量文件（2026-11-20 host-a 实测教训）
//   ——落盘后以 info.json 的 format_id/vcodec/acodec 核验（合并
//   对＋分量文件名＝合并未成真、无视频轨＝纯音频），不过关一律
//   降档或响亮拒；纯视频轨（无声）可交付，但回执必须明示无声。
// - 格式尝试链对 ffmpeg 缺席自适应：合并格式因缺 ffmpeg 失败时
//   自动改走最佳单文件格式，不把宿主缺件甩给用户当终局。
// - Bilibili 例外（2026-11-20 晚，依据 douyin-bilibili-solutions-
//   report-2026-11-20 实测）：yt-dlp 网页端被 B 站风控 412 恒拒，
//   故 bilibili.com/b23.tv 链接在预检处分流到框架自研的匿名 API
//   薄后端（finger/spi 铸游客 buvid → view 取 cid → playurl
//   fnval=16 取 DASH → CDN Range 分段下载 → ffmpeg 合并），不走
//   yt-dlp 主链、其余平台一行不动。两个实测坑写死在后端里：CDN
//   整文件 GET 不带 Range 被 Akamai 403（只走 Range 分段）；带
//   buvid Cookie 拉流被 567 拒（API 阶段用 buvid、CDN 阶段只带
//   UA＋Referer）。buvid 是平台公开接口铸的游客设备标识、不是
//   账号登录态；账号 Cookie 永不使用，与主链纪律一致。playurl
//   -404（独家/版权门控）映射现行 login-required 类回执，不把
//   平台报错原文糊给用户。

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { SandboxError, type NetworkMode, type RunOutcome } from "../sandbox/runner.js";
import { WorkspaceError, type WorkspaceGuard } from "../sandbox/workspace.js";
import { ToolError, type ApprovalEffect, type ToolCallContext, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";
import { auxProp98, auxToolAllowedForActor, checkAuxFetchUrl, normalizeAuxUrl } from "./aux-fetch.js"; /* loop105 */
import {
  AUX_PLATFORM_TABLE_VERSION,
  auxPlatformCoverage,
  identifyAuxPlatform,
  type AuxPlatformEntry,
} from "./aux-platforms.js";
import {
  AUX_YTDLP_COMMON_ARGS,
  cleanAuxLine,
  createAuxYtdlpRunner,
  normalizeAuxVideoInfo,
  normalizeVideoParseArgs105, /* loop105 */
  safeAuxHttpUrl,
  type AuxVideoMetadata,
  type AuxVideoToolDeps,
  type AuxYtdlpProbe,
} from "./aux-video.js";
import { isTimeoutError } from "../access/timeout-error.js"; /* D119 */
import { clampedIntOption } from "../runtime/int-option.js"; /* D159 */
import { errorMessage, isPositiveFinite } from "../runtime/value-checks.js"; /* D185 D190 */
import { padTwo } from "../runtime/pad-two.js"; /* D193 */
import { prettyJson } from "../runtime/pretty-json.js"; /* D197 */
import { clampRange } from "../runtime/clamp-range.js"; /* D200 */
import { abortSignalTimeout } from "../runtime/abort-signal-timeout.js"; /* D204 */
import { encodeUriComponent } from "../runtime/encode-uri-component.js"; /* D212 */
import { newTextDecoder } from "../runtime/text-decoder.js"; /* D246 */
import { newURL } from "../runtime/new-url.js"; /* D249 */
import { newDateValue } from "../runtime/new-date-value.js"; /* D261 */
import { mathCeil } from "../runtime/math-ceil.js"; /* D263 */
import { fetchValue } from "../runtime/fetch-value.js"; /* D264 */
import { newUint8Array } from "../runtime/new-uint8-array.js"; /* D268 */
import { stripWwwPrefix } from "../runtime/strip-www-prefix.js"; /* D282 */
import { indexOfOpenBrace } from "../runtime/index-of-open-brace.js"; /* D303 */
import { toFixedOne } from "../runtime/to-fixed-one.js"; /* D310 */

export const AUX_VIDEO_PARSE_TOOL_NAME = "video_parse";

/* ================= 配置与常量 ================= */

export interface AuxVideoParseToolDeps extends AuxVideoToolDeps {
  /** 单文件大小上限（字节）：缺省 200MB，夹到 [1MB, 硬顶 200MB]——装配可调低、不许越顶。 */
  maxBytes?: number;
  /** 预检与每次下载尝试的单次超时预算（毫秒）：缺省 600s，夹到 [30s, 硬顶 900s]。 */
  parseTimeoutMs?: number;
  /** Bilibili 匿名 API 后端的 HTTP 注入面（测试桩用）；缺省走全局 fetch。 */
  biliHttp?: AuxBiliHttp;
}

/** 文件大小缺省上限＝硬顶：200MB（TG/工作区回传与托管配额的现实边界）。 */
export const AUX_VIDEO_PARSE_DEFAULT_MAX_BYTES = 200 * 1024 * 1024;
export const AUX_VIDEO_PARSE_MAX_BYTES = 200 * 1024 * 1024;
export const AUX_VIDEO_PARSE_MIN_BYTES = 1024 * 1024;
/** 下载单次预算缺省 600s（200MB 在慢速出口上也要有跑完的机会），硬顶 900s。 */
export const AUX_VIDEO_PARSE_DEFAULT_TIMEOUT_MS = 600_000;
export const AUX_VIDEO_PARSE_MAX_TIMEOUT_MS = 900_000;
export const AUX_VIDEO_PARSE_MIN_TIMEOUT_MS = 30_000;

export function resolveAuxVideoParseMaxBytes(value?: number): number {
  return clampedIntOption(value, AUX_VIDEO_PARSE_DEFAULT_MAX_BYTES, AUX_VIDEO_PARSE_MIN_BYTES, AUX_VIDEO_PARSE_MAX_BYTES); /* D159 */
}

export function resolveAuxVideoParseTimeoutMs(value?: number): number {
  return clampedIntOption(value, AUX_VIDEO_PARSE_DEFAULT_TIMEOUT_MS, AUX_VIDEO_PARSE_MIN_TIMEOUT_MS, AUX_VIDEO_PARSE_MAX_TIMEOUT_MS); /* D159 */
}

/* ================= 分享文案链接提取（纯函数） ================= */

/**
 * 分享链接只由可打印 ASCII 组成：匹配到首个非 ASCII/空白即止——
 * 分享文案的中文标点与正文不会被吞进链接（中文逗号不是 \s，逐字
 * 匹配会把「，太好笑了」一路吃进 URL）。
 */
const SHARE_URL_RE = /https?:\/\/[\x21-\x7E]+/i;
/** 几乎不会成为 URL 尾字符的标点（中英）：提取后剥除。 */
const TRAILING_PUNCT_RE = /[.,;:!?，。；：、！？·…>"'`]+$/;
const TRAILING_CJK_CLOSE_RE = /[）】」』]+$/;

/**
 * 从分享文案里提取首个 http(s) 链接（纯函数）：抖音/小红书/TikTok
 * 等平台的「分享」给出的是一整段文案（标题＋短链＋话题），链接常
 * 被标点/括号收尾——剥尾部标点与不成对的闭括号（成对的保留，URL
 * 本身可能带括号）。找不到链接返回 null（调用方 bad-args 响亮拒）。
 */
export function extractAuxShareUrl(input: string): string | null {
  const match = SHARE_URL_RE.exec(String(input ?? ""));
  if (!match) return null;
  let url = match[0];
  for (;;) {
    const before = url;
    url = url.replace(TRAILING_PUNCT_RE, "").replace(TRAILING_CJK_CLOSE_RE, "");
    for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]] as const) {
      if (url.endsWith(close)) {
        const closes = url.split(close).length - 1;
        const opens = url.split(open).length - 1;
        if (closes > opens) url = url.slice(0, -1);
      }
    }
    if (url === before) break;
  }
  return url.length > "https://".length ? url : null;
}

/* ================= 失败归类（纯函数） ================= */

export type AuxDownloadFailureCode = "login-required" | "unsupported-url" | "file-too-large";

/**
 * 下载/预检失败的 stderr 归类（纯函数）：只认提取器 stderr 的形态，
 * 认不出返回 null（调用方保留 extract-failed 原口径＋stderr 尾）。
 * 与 aux-video 的 classifyAuxCookieFailure 分开：那份归的是「带
 * Cookie 调用」的失败、本份归匿名下载——回码语义不同，不混用。
 */
export function classifyAuxDownloadFailure(stderr: string): AuxDownloadFailureCode | null {
  const text = String(stderr ?? "");
  if (/file is larger than max-filesize|larger than the max-filesize/i.test(text)) return "file-too-large";
  if (/unsupported url/i.test(text)) return "unsupported-url";
  if (
    /fresh cookies|cookies?\s+(are\s+)?(required|needed)|log ?in\s+(is\s+)?required|sign in|login required|please (log|sign) in|requires? (a )?login|age[- ]restricted|when logged[- ]in|account credentials|authentication is required/i.test(
      text,
    )
  ) {
    return "login-required";
  }
  return null;
}

/* ================= 格式尝试链与 argv 组装（纯函数） ================= */

export interface AuxVideoParseFormatPlan {
  /** 尝试标签（进 details.attempts，供回看与报告）。 */
  label: string;
  /** yt-dlp -f 格式选择式。 */
  format: string;
  /** 是否需要 ffmpeg 合并（宿主缺 ffmpeg 时该计划自动跳过/降级）。 */
  merge: boolean;
  /** 是否为限高档（最佳档超限后才轮到）。 */
  capped: boolean;
}

/**
 * 格式尝试链（纯函数）：最佳合并 →（缺 ffmpeg 时）最佳单文件 →
 * 超限时 720p 合并 → 720p 单文件。执行器按链顺序尝试、以运行
 * 结果（ffmpeg 缺席/超限）跳档，不无条件全跑。
 *
 * 格式式的硬约束：单文件档必须带视频轨——首选音画合一格式，次选
 * 纯视频轨；绝不落到纯音频格式（「解析视频」交音频件是冒充交付，
 * 2026-11-20 host-a 实测教训：无 ffmpeg 时 yt-dlp 对 bv*+ba 的内
 * 部降级曾把纯音频轨当成功交出）。合并档的尾巴同理只许音画合一
 * 格式，不留裸 b（裸 b 在只有单轨格式时可能选中纯音频）。
 */
export function auxVideoParseFormatPlans(): AuxVideoParseFormatPlan[] {
  return [
    { label: "best-merged", format: "bv*+ba/b[acodec!=none][vcodec!=none]", merge: true, capped: false },
    { label: "best-single", format: "b[acodec!=none][vcodec!=none]/bv[vcodec!=none]", merge: false, capped: false },
    { label: "capped-720-merged", format: "bv*[height<=720]+ba/b[height<=720][acodec!=none][vcodec!=none]", merge: true, capped: true },
    { label: "capped-720-single", format: "b[height<=720][acodec!=none][vcodec!=none]/bv[height<=720][vcodec!=none]", merge: false, capped: true },
  ];
}

/** 下载 argv 组装（纯函数）：argv 数组直传沙箱后端，永不拼 shell。 */
export function buildAuxVideoParseArgv(input: {
  url: string;
  outDir: string;
  maxBytes: number;
  plan: AuxVideoParseFormatPlan;
}): string[] {
  // loop84: a flag-shaped url / NaN cap / invented format string must
  // never reach the external binary's argv.
  if (!input || typeof input.url !== "string" || !checkAuxFetchUrl(input.url).ok) {
    throw new ToolError("bad-args", "video_parse download url must be a public https URL");
  }
  const known = auxVideoParseFormatPlans().find((p) => p.label === input.plan?.label);
  if (!known || known.format !== input.plan.format) {
    throw new ToolError("bad-args", "video_parse format plan is not a known plan");
  }
  return [
    ...AUX_YTDLP_COMMON_ARGS,
    "--no-playlist",
    "--no-progress",
    "--no-warnings",
    "--max-filesize",
    String(resolveAuxVideoParseMaxBytes(input.maxBytes)),
    "--fragment-retries",
    "3",
    "-f",
    input.plan.format,
    ...(input.plan.merge ? ["--merge-output-format", "mp4"] : []),
    "--write-info-json",
    "-o",
    join(input.outDir, "%(id)s.%(ext)s"),
    input.url,
  ];
}

/* ================= 产物目录扫描 ================= */

const MEDIA_EXTS: ReadonlySet<string> = new Set([
  "mp4", "mkv", "webm", "mov", "m4v", "avi", "mp3", "m4a", "ogg", "opus", "wav", "flac",
]);

export interface AuxDownloadedFile {
  name: string;
  absPath: string;
  sizeBytes: number;
  ext: string;
}

export interface AuxVideoOutputScan {
  /** 完整媒体文件（已排除 .part/.info.json/字幕等附属件），按大小降序。 */
  media: AuxDownloadedFile[];
  /** yt-dlp 随下载写下的 info.json 文件名（若有）。 */
  infoJsonName: string | null;
}

/** 产物目录扫描：认完整媒体文件与 info.json，.part 半成品不算产物。 */
export function scanAuxVideoOutputDir(dir: string): AuxVideoOutputScan {
  const media: AuxDownloadedFile[] = [];
  let infoJsonName: string | null = null;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return { media, infoJsonName };
  }
  for (const name of [...names].sort()) {
    if (name.endsWith(".info.json")) {
      if (infoJsonName === null) infoJsonName = name;
      continue;
    }
    if (name.endsWith(".part") || name.endsWith(".ytdl") || name === ".keep") continue;
    const ext = extname(name).slice(1).toLowerCase();
    if (!MEDIA_EXTS.has(ext)) continue;
    try {
      // loop84: a symlinked "media" file is not a downloaded product.
      const st = lstatSync(join(dir, name));
      if (st.isFile() && !st.isSymbolicLink()) {
        media.push({ name, absPath: join(dir, name), sizeBytes: st.size, ext });
      }
    } catch {
      // 扫描间隙文件消失：不算产物，跳过。
    }
  }
  media.sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name));
  return { media, infoJsonName };
}

/* ================= 落盘内容三重核验（纯函数，yt-dlp 主链与 Bilibili 后端共用） ================= */

export type AuxContentVerdict = "ok" | "merge-unavailable" | "audio-only";

export interface AuxContentVerification {
  verdict: AuxContentVerdict;
  /** info 里有可核验的 vcodec 字符串才为 true（缺失如实 false，不冒充核验通过）。 */
  codecVerified: boolean;
  /** 纯视频轨（无声）：可交付，但回执必须明示。 */
  audioMissing: boolean;
}

/**
 * 交付件内容核验（纯函数）：info 的 format_id/vcodec/acodec 与落盘
 * 文件名三重对照——①合并格式对（format_id 含「+」）却落了带
 * .f<格式号>. 中缀的分量文件＝合并未成真（merge-unavailable）；
 * ②vcodec 为 "none"＝纯音频件、冒充视频拒收（audio-only）；
 * ③acodec 为 "none"＝纯视频轨（audioMissing，回执明示无声）。
 */
export function verifyAuxDownloadedContent(input: {
  formatId: string;
  vcodec: unknown;
  acodec: unknown;
  fileName: string;
}): AuxContentVerification {
  const formatId = typeof input?.formatId === "string" ? input.formatId : "";
  const fileName = typeof input?.fileName === "string" ? input.fileName : "";
  const vcodec = typeof input?.vcodec === "string" ? input.vcodec.toLowerCase() : input?.vcodec;
  const acodec = typeof input?.acodec === "string" ? input.acodec.toLowerCase() : input?.acodec;
  if (formatId.includes("+") && /\.f[0-9A-Za-z_-]+\./.test(fileName)) {
    return { verdict: "merge-unavailable", codecVerified: false, audioMissing: false };
  }
  if (typeof vcodec === "string") {
    if (vcodec === "none") {
      return { verdict: "audio-only", codecVerified: true, audioMissing: false };
    }
    return {
      verdict: "ok",
      codecVerified: true,
      audioMissing: acodec === "none",
    };
  }
  return { verdict: "ok", codecVerified: false, audioMissing: false };
}

/* ================= Bilibili 匿名 API 薄后端 =================
 * 链路（实测正本 douyin-bilibili-solutions-report-2026-11-20）：
 * finger/spi 铸 buvid3/buvid4（进程内缓存）→ view 取 cid/元数据 →
 * playurl（fnval=16、qn=64）取 DASH → 选流（200MB 硬顶内降档）→
 * CDN Range 分段下载（每段 4MB、只带 UA＋Referer、绝不带 Cookie）
 * → ffmpeg -c copy 合并 → 合成 info.json 走同一套三重核验与回执。
 * 接口调用方式属公开事实，接法为我方自研实现（不引 BBDown/bilix）。
 */

export const AUX_BILI_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";
export const AUX_BILI_REFERER = "https://www.bilibili.com/";
/** CDN 分段大小（实测口径：每段 4MB 的 Range 拉流才不被 Akamai 拒）。 */
export const AUX_BILI_CHUNK_BYTES = 4 * 1024 * 1024;
const AUX_BILI_BUVID_TTL_MS = 3_600_000;
const AUX_BILI_API_TIMEOUT_MS = 30_000;
const AUX_BILI_CHUNK_TIMEOUT_MS = 60_000;

export interface AuxBiliHttpRequest {
  url: string;
  headers: Record<string, string>;
  timeoutMs: number;
  /** loop84: hard body cap; the default transport streams and refuses past it. */
  maxBytes?: number;
}

export interface AuxBiliHttpResponse {
  status: number;
  /** 跟随重定向后的最终 URL（短链展开靠它）。 */
  finalUrl: string;
  header: (name: string) => string | null;
  body: Uint8Array;
}

export type AuxBiliHttp = (request: AuxBiliHttpRequest) => Promise<AuxBiliHttpResponse>;

/**
 * 生产 HTTP 实现（loop84 硬化）：逐跳手动跟随重定向、每一跳先过
 * checkAuxFetchUrl（跟随到内网/凭据 URL 在发请求前拒）、跨主机
 * 丢 cookie 头、正文流式读到 maxBytes 硬顶即拒（旧版 arrayBuffer
 * 无界读入内存，200MB 帽在读完之后才查）、超时有限钳制。
 */
export function createDefaultAuxBiliHttp(): AuxBiliHttp {
  return async ({ url, headers, timeoutMs, maxBytes }) => {
    const budget =
      typeof timeoutMs === "number" && Number.isFinite(timeoutMs)
        ? Math.min(Math.max(Math.floor(timeoutMs), 1), 900_000)
        : 30_000;
    const cap =
      isPositiveFinite(maxBytes) /* D190 */
        ? Math.floor(maxBytes)
        : 16 * 1024 * 1024;
    let current = url;
    let currentHeaders: Record<string, string> = { ...headers };
    for (let hop = 0; hop <= 5; hop++) {
      if (!checkAuxFetchUrl(current).ok) {
        throw new Error("refused a non-public or credential-bearing URL in the Bilibili route");
      }
      const response = await fetchValue(current, {
        redirect: "manual",
        signal: abortSignalTimeout(budget),
        headers: currentHeaders,
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          return { status: response.status, finalUrl: current, header: (n) => response.headers.get(n), body: newUint8Array(0) };
        }
        const next = newURL(location, current).toString();
        if (new URL(next).hostname !== new URL(current).hostname) {
          const { cookie: _cookie, authorization: _auth, ...rest } = currentHeaders;
          currentHeaders = rest;
        }
        current = next;
        continue;
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      if (response.body) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            total += value.byteLength;
            if (total > cap) {
              try { await reader.cancel(); } catch { /* already closed */ }
              throw new Error("response-too-large");
            }
            chunks.push(value);
          }
        }
      }
      const body = newUint8Array(total);
      let at = 0;
      for (const chunk of chunks) {
        body.set(chunk, at);
        at += chunk.byteLength;
      }
      return {
        status: response.status,
        finalUrl: current,
        header: (name) => response.headers.get(name),
        body,
      };
    }
    throw new Error("too many redirects in the Bilibili route");
  };
}

/* D119: isTimeoutError 收口 access/timeout-error 叶。 */

/** BV 号提取（纯函数）：认 /video/BV… 与 ?bvid=BV…，兜底认独立 BV 串。 */
export function extractAuxBiliBvid(input: string): string | null {
  const text = String(input ?? "");
  const anchored = /(?:\/video\/|[?&]bvid=)(BV[0-9A-Za-z]{10})(?![0-9A-Za-z])/.exec(text);
  if (anchored) return anchored[1]!;
  const bare = /\b(BV[0-9A-Za-z]{10})\b/.exec(text);
  return bare ? bare[1]! : null;
}

export type AuxBiliApiClass = "restricted" | "risk-control";

/**
 * Bilibili API 业务码归类（纯函数）：-404/-403＝内容受限（独家/
 * 版权门控，映射现行 login-required 类回执）；-412＝风控再现
 * （如实回 extract-failed＋风控口径）；其余返回 null 走通用失败。
 */
export function classifyAuxBiliApiCode(code: number): AuxBiliApiClass | null {
  if (code === -404 || code === -403) return "restricted";
  if (code === -412) return "risk-control";
  return null;
}

/**
 * CDN 状态归类（纯函数）：403（Akamai 拒整文件/拒出口）与 567
 * （带 Cookie 拉流被拒的实测码）同归 cdn-refused；我方 CDN 阶段
 * 从不带 Cookie，567 再现即风控口径，如实响亮回、不静默吞。
 */
export function classifyAuxBiliCdnStatus(status: number): "cdn-refused" | null {
  return status === 403 || status === 567 ? "cdn-refused" : null;
}

/** Range 头组装（纯函数）：自 offset 起的一段（缺省 4MB）。 */
export function auxBiliRangeHeader(offset: number, chunkBytes: number = AUX_BILI_CHUNK_BYTES): string {
  // loop84: NaN/Infinity used to render "bytes=NaN-NaN".
  const start = Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;
  const size =
    Number.isFinite(chunkBytes) && chunkBytes > 0
      ? Math.min(Math.floor(chunkBytes), 64 * 1024 * 1024)
      : AUX_BILI_CHUNK_BYTES;
  return `bytes=${start}-${start + size - 1}`;
}

/* ---------- DASH 清单归一与选流（纯函数） ---------- */

export interface AuxBiliDashStream {
  id: number;
  /** 主 URL＋备用镜像（顺序尝试）；只收 https。 */
  urls: readonly string[];
  /** 码率（bit/s，估算大小用）。 */
  bandwidth: number;
  codecs: string | null;
  width: number | null;
  height: number | null;
  mimeType: string | null;
}

export interface AuxBiliDash {
  durationSec: number | null;
  videos: AuxBiliDashStream[];
  audios: AuxBiliDashStream[];
}

function normalizeBiliDashStream(raw: unknown): AuxBiliDashStream | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id =
    typeof r.id === "number" && Number.isInteger(r.id) && r.id > 0 && r.id <= 100000000 ? r.id : null;
  const urls: string[] = [];
  const push = (value: unknown) => {
    // loop84: credential-bearing / whitespace CDN urls, unbounded mirrors.
    const safe = safeAuxHttpUrl(value);
    if (safe && safe.startsWith("https://") && !urls.includes(safe) && urls.length < 8) urls.push(safe);
  };
  push(r.baseUrl);
  push(r.base_url);
  if (Array.isArray(r.backupUrl)) for (const u of r.backupUrl) push(u);
  if (Array.isArray(r.backup_url)) for (const u of r.backup_url) push(u);
  if (id === null || urls.length === 0) return null;
  const dim = (v: unknown): number | null =>
    typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 16384 ? v : null;
  return {
    id,
    urls,
    bandwidth:
      typeof r.bandwidth === "number" && Number.isFinite(r.bandwidth) && r.bandwidth > 0
        ? Math.min(r.bandwidth, 1e12)
        : 0,
    codecs: cleanAuxLine(r.codecs, 64),
    width: dim(r.width),
    height: dim(r.height),
    mimeType: cleanAuxLine(r.mimeType, 64) ?? cleanAuxLine(r.mime_type, 64),
  };
}

/** playurl 的 data → DASH 清单（纯函数）；无可用视频流返回 null。 */
export function normalizeAuxBiliDash(data: Record<string, unknown>): AuxBiliDash | null {
  const dash = data.dash;
  if (!dash || typeof dash !== "object") return null;
  const d = dash as Record<string, unknown>;
  const videos = (Array.isArray(d.video) ? d.video : [])
    .map(normalizeBiliDashStream)
    .filter((s): s is AuxBiliDashStream => s !== null);
  const audios = (Array.isArray(d.audio) ? d.audio : [])
    .map(normalizeBiliDashStream)
    .filter((s): s is AuxBiliDashStream => s !== null);
  if (videos.length === 0) return null;
  return {
    durationSec:
      typeof d.duration === "number" && Number.isFinite(d.duration) && d.duration > 0 && d.duration <= 7 * 24 * 3600
        ? d.duration
        : null,
    videos,
    audios,
  };
}

/** 码率×时长估算字节数（纯函数；缺一即 0＝不估算、靠落盘实测兜底）。 */
export function estimateAuxBiliBytes(bandwidth: number, durationSec: number | null): number {
  if (!Number.isFinite(bandwidth) || bandwidth <= 0 || !durationSec || !Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.min(mathCeil((bandwidth * durationSec) / 8), 1e15);
}

export interface AuxBiliCandidate {
  video: AuxBiliDashStream;
  audio: AuxBiliDashStream | null;
  /** 视频＋音频的估算总字节（选档与超限记账用）。 */
  estBytes: number;
}

/**
 * 选流候选序（纯函数）：音频固定取最高码率一条；视频先分
 * ≤720p／>720p 两组（≤720p 组优先——与主链格式计划的 720p 上限
 * 同口径，产物尺寸对回传链更友好；无 ≤720p 档或其超限时才落到
 * 更高档），组内按高度降序、同高优先 avc1（MP4 兼容）、再按
 * 码率降序——执行器按此序逐档尝试，估算或实测超限即降下一档
 * （与主链格式尝试链同语义）。
 */
export function orderAuxBiliCandidates(dash: AuxBiliDash): AuxBiliCandidate[] {
  const audio =
    dash.audios.length > 0 ? [...dash.audios].sort((a, b) => b.bandwidth - a.bandwidth)[0]! : null;
  const videos = [...dash.videos].sort((a, b) => {
    const group = (s: AuxBiliDashStream) => ((s.height ?? 0) <= 720 ? 0 : 1);
    const byGroup = group(a) - group(b);
    if (byGroup !== 0) return byGroup;
    const byHeight = (b.height ?? 0) - (a.height ?? 0);
    if (byHeight !== 0) return byHeight;
    const avcRank = (s: AuxBiliDashStream) => (s.codecs?.startsWith("avc1") ? 0 : 1);
    const byCodec = avcRank(a) - avcRank(b);
    if (byCodec !== 0) return byCodec;
    return b.bandwidth - a.bandwidth;
  });
  return videos.map((video) => ({
    video,
    audio,
    estBytes:
      estimateAuxBiliBytes(video.bandwidth, dash.durationSec) +
      (audio ? estimateAuxBiliBytes(audio.bandwidth, dash.durationSec) : 0),
  }));
}

/**
 * 合成 yt-dlp 形状的 info 文档（纯函数）：让归一化（normalizeAux
 * VideoInfo）与三重核验（verifyAuxDownloadedContent）在 Bilibili
 * 后端与主链共用同一份实现；format_id/vcodec/acodec 取自 playurl
 * 清单本身（合并对＝所选视频流 id＋音频流 id）。
 */
export function buildAuxBiliInfo(input: {
  view: Record<string, unknown>;
  bvid: string;
  canonicalUrl: string;
  video: AuxBiliDashStream;
  audio: AuxBiliDashStream | null;
}): Record<string, unknown> {
  const v = input.view;
  const owner = v.owner && typeof v.owner === "object" ? (v.owner as Record<string, unknown>) : {};
  const stat = v.stat && typeof v.stat === "object" ? (v.stat as Record<string, unknown>) : {};
  let uploadDate: string | null = null;
  if (typeof v.pubdate === "number" && Number.isFinite(v.pubdate) && v.pubdate > 0 && v.pubdate <= 4102444800) {
    const d = newDateValue(v.pubdate * 1000);
    uploadDate = `${d.getUTCFullYear()}${padTwo(d.getUTCMonth() + 1)}${padTwo(d.getUTCDate())}`;
  }
  return {
    id: input.bvid,
    title: cleanAuxLine(v.title, 300),
    uploader: cleanAuxLine(owner.name, 200),
    duration: typeof v.duration === "number" && Number.isFinite(v.duration) && v.duration >= 0 ? v.duration : null,
    upload_date: uploadDate,
    view_count: typeof stat.view === "number" && Number.isFinite(stat.view) && stat.view >= 0 ? Math.floor(stat.view) : null,
    like_count: typeof stat.like === "number" && Number.isFinite(stat.like) && stat.like >= 0 ? Math.floor(stat.like) : null,
    description: typeof v.desc === "string" ? v.desc : null,
    webpage_url: input.canonicalUrl,
    extractor: "Bilibili",
    extractor_key: "Bilibili",
    is_live: false,
    thumbnail: safeAuxHttpUrl(v.pic),
    format_id: input.audio ? `${input.video.id}+${input.audio.id}` : `${input.video.id}`,
    vcodec: input.video.codecs,
    acodec: input.audio ? input.audio.codecs : "none",
  };
}

/* ---------- buvid 会话（注册闭包内缓存，进程级复用） ---------- */

export interface AuxBiliSession {
  buvid: { b3: string; b4: string; mintedAt: number } | null;
}

const BILI_RISK_CONTROL_API_NOTE =
  "Bilibili's risk control refused the request from this machine's network egress — this is an egress/risk-control refusal, not a problem with the link; the same link may work from a different network.";

function biliApiHeaders(buvid: { b3: string; b4: string } | null): Record<string, string> {
  return {
    "user-agent": AUX_BILI_UA,
    referer: AUX_BILI_REFERER,
    accept: "application/json, text/plain, */*",
    ...(buvid ? { cookie: `buvid3=${buvid.b3}; buvid4=${buvid.b4}` } : {}),
  };
}

/** API 一跳（JSON）：状态/形状异常一律响亮归类，不把原文糊给用户。 */
async function biliApiJson(
  http: AuxBiliHttp,
  url: string,
  buvid: { b3: string; b4: string } | null,
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  let resp: AuxBiliHttpResponse;
  try {
    resp = await http({ url, headers: biliApiHeaders(buvid), timeoutMs, maxBytes: 4 * 1024 * 1024 });
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new ToolError("extract-timeout", `Bilibili API request exceeded its ${timeoutMs}ms budget`);
    }
    throw new ToolError(
      "extract-failed",
      `Bilibili API request failed (${cleanAuxLine(errorMessage(error) /* D185 */, 200) ?? "request failed"})`,
    );
  }
  if (resp.body.byteLength > 4 * 1024 * 1024) {
    throw new ToolError("extract-failed", "Bilibili's API returned an oversized response");
  }
  if (resp.status === 412) {
    throw new ToolError("extract-failed", BILI_RISK_CONTROL_API_NOTE);
  }
  if (resp.status !== 200) {
    throw new ToolError("extract-failed", `Bilibili's API answered HTTP ${resp.status}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(newTextDecoder().decode(resp.body));
  } catch {
    // 风控 HTML 页冒充 200 回 JSON 面：如实定性为风控拒绝。
    throw new ToolError("extract-failed", BILI_RISK_CONTROL_API_NOTE);
  }
  if (!json || typeof json !== "object") {
    throw new ToolError("extract-failed", "Bilibili's API returned an unexpected response shape");
  }
  return json as Record<string, unknown>;
}

/** finger/spi 铸游客 buvid（会话缓存、TTL 1 小时）。 */
async function ensureAuxBiliBuvid(
  http: AuxBiliHttp,
  session: AuxBiliSession,
  timeoutMs: number,
): Promise<{ b3: string; b4: string }> {
  const cached = session.buvid;
  if (cached && Date.now() - cached.mintedAt < AUX_BILI_BUVID_TTL_MS) return cached;
  const json = await biliApiJson(http, "https://api.bilibili.com/x/frontend/finger/spi", null, timeoutMs);
  const data = json.data && typeof json.data === "object" ? (json.data as Record<string, unknown>) : {};
  // loop84: buvid rides in a Cookie header; a shaped value only —
  // ";"/CRLF in the API answer must not inject headers/cookies.
  const buvidShape = /^[A-Za-z0-9._~-]{1,200}$/;
  const b3 = typeof data.b_3 === "string" && buvidShape.test(data.b_3) ? data.b_3 : null;
  const b4 = typeof data.b_4 === "string" && buvidShape.test(data.b_4) ? data.b_4 : null;
  if (json.code !== 0 || !b3 || !b4) {
    throw new ToolError(
      "extract-failed",
      "Bilibili's guest-identity endpoint (finger/spi) did not mint a buvid, so the anonymous API route cannot start",
    );
  }
  const fresh = { b3, b4, mintedAt: Date.now() };
  session.buvid = fresh;
  return fresh;
}

/* ---------- CDN 分段下载 ---------- */

type AuxBiliDownloadResult =
  | { ok: true; sizeBytes: number }
  | { ok: false; reason: "too-large"; sizeBytes: number };

/**
 * 单条 DASH 流的 Range 分段下载：主 URL 与备用镜像逐个尝试（半成
 * 品不跨镜像续传）；只带 UA＋Referer、绝不带 Cookie（实测坑二）；
 * 每段都带 Range（实测坑一）。403/567 在全部镜像上都出现→风控
 * 响亮拒（终局，不逐档重试放大请求量）；超 cap 如实回 too-large
 * 供执行器降档。
 */
async function downloadAuxBiliStream(input: {
  http: AuxBiliHttp;
  stream: AuxBiliDashStream;
  absPath: string;
  capBytes: number;
  deadline: number;
}): Promise<AuxBiliDownloadResult> {
  const { http, stream, absPath, capBytes, deadline } = input;
  let refusalStatus: number | null = null;
  let lastStatus: number | null = null;
  for (const url of stream.urls) {
    writeFileSync(absPath, newUint8Array(0));
    let offset = 0;
    let total: number | null = null;
    let failed = false;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new ToolError(
          "download-timeout",
          "Bilibili stream download exceeded the time budget; the partial file was discarded",
        );
      }
      if (total !== null && offset >= total) break;
      let resp: AuxBiliHttpResponse;
      try {
        resp = await http({
          url,
          headers: {
            "user-agent": AUX_BILI_UA,
            referer: AUX_BILI_REFERER,
            range: auxBiliRangeHeader(offset),
          },
          timeoutMs: clampRange(1_000, remaining, AUX_BILI_CHUNK_TIMEOUT_MS),
          maxBytes: Math.max(1, capBytes - offset + 1),
        });
      } catch (error) {
        if (isTimeoutError(error)) {
          throw new ToolError(
            "download-timeout",
            "a Bilibili stream segment exceeded its time budget; the partial file was discarded",
          );
        }
        if (error instanceof Error && error.message === "response-too-large") {
          try { rmSync(absPath, { force: true }); } catch { /* keep verdict */ }
          return { ok: false, reason: "too-large", sizeBytes: capBytes + 1 };
        }
        failed = true;
        break;
      }
      if (classifyAuxBiliCdnStatus(resp.status)) {
        refusalStatus = resp.status;
        failed = true;
        break;
      }
      if (resp.status === 416 && total !== null && offset >= total) break;
      if (resp.status === 200) {
        // 服务器无视 Range 整件回：只许在起点接受（这正是实测里被
        // Akamai 拒的形态，能 200 回来即整件可用）；中途出现作废。
        if (offset !== 0) {
          failed = true;
          break;
        }
        if (resp.body.byteLength > capBytes) {
          try {
            rmSync(absPath, { force: true });
          } catch {
            // 清理失败不掩盖结论。
          }
          return { ok: false, reason: "too-large", sizeBytes: resp.body.byteLength };
        }
        writeFileSync(absPath, resp.body);
        offset = resp.body.byteLength;
        total = offset;
        break;
      }
      if (resp.status !== 206) {
        lastStatus = resp.status;
        failed = true;
        break;
      }
      const contentRange = resp.header("content-range");
      const rangeMatch = contentRange ? /^bytes\s+(\d+)-(\d+)\/(\d+|\*)\s*$/i.exec(contentRange.trim()) : null;
      if (rangeMatch) {
        // loop84: a segment that does not start where we asked, or a
        // total past the cap, is refused before appending anything.
        if (Number(rangeMatch[1]) !== offset) {
          failed = true;
          break;
        }
        if (rangeMatch[3] !== "*") {
          total = Number(rangeMatch[3]);
          if (total > capBytes) {
            try { rmSync(absPath, { force: true }); } catch { /* keep verdict */ }
            return { ok: false, reason: "too-large", sizeBytes: total };
          }
        }
      }
      if (resp.body.byteLength === 0) {
        failed = true;
        break;
      }
      if (offset + resp.body.byteLength > capBytes) {
        const sizeBytes = offset + resp.body.byteLength;
        try {
          rmSync(absPath, { force: true });
        } catch {
          // 清理失败不掩盖结论。
        }
        return { ok: false, reason: "too-large", sizeBytes };
      }
      appendFileSync(absPath, resp.body);
      offset += resp.body.byteLength;
      if (total === null && resp.body.byteLength < AUX_BILI_CHUNK_BYTES) break;
    }
    if (!failed && offset > 0 && (total === null || offset >= total)) {
      return { ok: true, sizeBytes: offset };
    }
    try {
      rmSync(absPath, { force: true });
    } catch {
      // 清理失败不掩盖结论。
    }
  }
  if (refusalStatus !== null) {
    throw new ToolError(
      "extract-failed",
      `Bilibili's CDN refused the stream download (HTTP ${refusalStatus}) — its risk control is rejecting this network egress for media segments right now; nothing was kept. This is a platform refusal, not a problem with the link.`,
    );
  }
  throw new ToolError(
    "extract-failed",
    `could not download a Bilibili media stream from any of its CDN mirrors${lastStatus !== null ? ` (last HTTP status ${lastStatus})` : ""}`,
  );
}

/* ---------- 后端执行（与 yt-dlp 主链同回执形状） ---------- */

/* D67: 两站同体清理/尝试记账收口（模块私有，不导出）。 */
interface AuxDownloadAttempt67 {
  plan: string;
  outcome: string;
  sizeBytes?: number;
}
function cleanupNewFiles67(workAbs: string, beforeNames: ReadonlySet<string>, keepName?: string): void {
  for (const name of readdirSync(workAbs)) {
    if (beforeNames.has(name) || name === keepName || name.endsWith(".info.json")) continue;
    try {
      rmSync(join(workAbs, name), { force: true });
    } catch {
      // 清理失败不掩盖原始结论。
    }
  }
}

interface AuxBiliExecuteInput {
  http: AuxBiliHttp;
  backend: AuxVideoToolDeps["backend"];
  networkMode: NetworkMode;
  session: AuxBiliSession;
  guard: WorkspaceGuard;
  workAbs: string;
  normalizedUrl: string;
  entry: AuxPlatformEntry;
  maxBytes: number;
  timeoutMs: number;
}

async function executeAuxBiliVideoParse(input: AuxBiliExecuteInput): Promise<{ text: string; details?: unknown }> {
  const { guard, workAbs, entry } = input;
  const deadline = Date.now() + input.timeoutMs;
  const apiTimeout = () =>
    clampRange(1_000, AUX_BILI_API_TIMEOUT_MS, deadline - Date.now());
  const beforeNames = new Set(readdirSync(workAbs));
  const cleanupNewFiles = (keepName?: string) => cleanupNewFiles67(workAbs, beforeNames, keepName);
  const attempts: AuxDownloadAttempt67[] = [];
  try {
    /* ---- 短链展开：b23.tv 跟随重定向取最终页（再过一道安全关） ---- */
    let pageUrl = input.normalizedUrl;
    const startHost = new URL(pageUrl).hostname.toLowerCase();
    if (startHost === "b23.tv" || startHost.endsWith(".b23.tv")) {
      let resp: AuxBiliHttpResponse;
      try {
        resp = await input.http({
          url: pageUrl,
          headers: { "user-agent": AUX_BILI_UA, referer: AUX_BILI_REFERER },
          timeoutMs: apiTimeout(),
          maxBytes: 2 * 1024 * 1024,
        });
      } catch (error) {
        if (isTimeoutError(error)) {
          throw new ToolError("extract-timeout", "resolving the b23.tv short link exceeded its time budget");
        }
        throw new ToolError(
          "extract-failed",
          `could not resolve the b23.tv short link (${cleanAuxLine(errorMessage(error) /* D185 */, 200) ?? "request failed"})`,
        );
      }
      pageUrl = resp.finalUrl || pageUrl;
      const verdict = checkAuxFetchUrl(pageUrl);
      if (!verdict.ok || identifyAuxPlatform(pageUrl)?.id !== "bilibili") {
        throw new ToolError("extract-failed", "the b23.tv short link did not resolve to a Bilibili video page");
      }
    }
    const bvid = extractAuxBiliBvid(pageUrl);
    if (!bvid) {
      throw new ToolError(
        "extract-failed",
        "no BV id found in this Bilibili link — the anonymous API backend handles /video/BV… pages",
      );
    }
    const canonicalUrl = `https://www.bilibili.com/video/${bvid}`;

    /* ---- 铸 buvid → view 取 cid 与元数据 ---- */
    const buvid = await ensureAuxBiliBuvid(input.http, input.session, apiTimeout());
    const viewJson = await biliApiJson(
      input.http,
      `https://api.bilibili.com/x/web-interface/view?bvid=${encodeUriComponent(bvid)}`,
      buvid,
      apiTimeout(),
    );
    if (viewJson.code !== 0) {
      const code = typeof viewJson.code === "number" ? viewJson.code : 0;
      if (classifyAuxBiliApiCode(code) === "risk-control") {
        throw new ToolError("extract-failed", BILI_RISK_CONTROL_API_NOTE);
      }
      if (code === -404) {
        throw new ToolError(
          "extract-failed",
          "Bilibili reports this video is gone (it may have been removed, or the BV id is wrong) — nothing to download",
        );
      }
      throw new ToolError("extract-failed", `Bilibili's view API refused this video (code ${code})`);
    }
    const view = viewJson.data && typeof viewJson.data === "object" ? (viewJson.data as Record<string, unknown>) : {};
    const pages = Array.isArray(view.pages) ? (view.pages as Record<string, unknown>[]) : [];
    let cid =
      typeof view.cid === "number" && Number.isInteger(view.cid) && view.cid > 0 ? view.cid : null;
    let partParam: number | null = null;
    try {
      const p = new URL(pageUrl).searchParams.get("p");
      const n = p ? Number(p) : NaN;
      if (Number.isInteger(n) && n >= 1) partParam = n;
    } catch {
      // 分 P 参数解析失败不阻塞：缺省第一 P。
    }
    if (
      partParam !== null &&
      pages[partParam - 1] &&
      typeof pages[partParam - 1]!.cid === "number" &&
      Number.isInteger(pages[partParam - 1]!.cid as number) &&
      (pages[partParam - 1]!.cid as number) > 0
    ) {
      cid = pages[partParam - 1]!.cid as number;
    }
    if (!cid) {
      throw new ToolError("extract-failed", "Bilibili's view API returned no playable part (cid) for this video");
    }

    /* ---- playurl 取 DASH（-404 等受限码映射平台限制类回执） ---- */
    const playJson = await biliApiJson(
      input.http,
      `https://api.bilibili.com/x/player/playurl?bvid=${encodeUriComponent(bvid)}&cid=${cid}&fnval=16&qn=64`,
      buvid,
      apiTimeout(),
    );
    if (playJson.code !== 0) {
      const code = typeof playJson.code === "number" ? playJson.code : 0;
      const cls = classifyAuxBiliApiCode(code);
      if (cls === "restricted") {
        throw new ToolError(
          "login-required",
          "Bilibili will not serve this video to anonymous visitors — it is exclusive or copyright-gated content that needs a logged-in account (member-only titles also need a paying membership). video_parse is anonymous-only and never uses account cookies, so it cannot fetch this one. This is a platform restriction, not a download failure.",
        );
      }
      if (cls === "risk-control") {
        throw new ToolError("extract-failed", BILI_RISK_CONTROL_API_NOTE);
      }
      throw new ToolError("extract-failed", `Bilibili's playurl API refused this video (code ${code})`);
    }
    const playData = playJson.data && typeof playJson.data === "object" ? (playJson.data as Record<string, unknown>) : {};
    const dash = normalizeAuxBiliDash(playData);
    if (!dash) {
      throw new ToolError("extract-failed", "Bilibili's playurl API returned no downloadable DASH streams for this video");
    }
    const durationSec = dash.durationSec ?? (typeof view.duration === "number" ? view.duration : null);
    const candidates = orderAuxBiliCandidates(
      durationSec === dash.durationSec ? dash : { ...dash, durationSec },
    );

    /* ---- 逐档：分段下载 → ffmpeg 合并 → 三重核验 ---- */
    let picked: AuxDownloadedFile | null = null;
    let pickedInfo: Record<string, unknown> | null = null;
    let pickedCandidate: AuxBiliCandidate | null = null;
    let pickedVerification: AuxContentVerification | null = null;
    let lastTooLargeBytes: number | null = null;
    for (const candidate of candidates) {
      const planLabel = `bili-dash-${candidate.video.id}`;
      if (candidate.estBytes > input.maxBytes) {
        attempts.push({ plan: planLabel, outcome: "too-large", sizeBytes: candidate.estBytes });
        lastTooLargeBytes = candidate.estBytes;
        continue;
      }
      const videoName = `${bvid}.f${candidate.video.id}.m4s`;
      const audioName = candidate.audio ? `${bvid}.f${candidate.audio.id}.m4s` : null;
      const videoDl = await downloadAuxBiliStream({
        http: input.http,
        stream: candidate.video,
        absPath: join(workAbs, videoName),
        capBytes: input.maxBytes,
        deadline,
      });
      if (!videoDl.ok) {
        attempts.push({ plan: planLabel, outcome: "too-large", sizeBytes: videoDl.sizeBytes });
        lastTooLargeBytes = videoDl.sizeBytes;
        continue;
      }
      if (candidate.audio && audioName) {
        const audioDl = await downloadAuxBiliStream({
          http: input.http,
          stream: candidate.audio,
          absPath: join(workAbs, audioName),
          capBytes: input.maxBytes - videoDl.sizeBytes,
          deadline,
        });
        if (!audioDl.ok) {
          attempts.push({
            plan: planLabel,
            outcome: "too-large",
            sizeBytes: videoDl.sizeBytes + audioDl.sizeBytes,
          });
          lastTooLargeBytes = videoDl.sizeBytes + audioDl.sizeBytes;
          try {
            rmSync(join(workAbs, videoName), { force: true });
          } catch {
            // 清理失败不掩盖结论。
          }
          continue;
        }
      }
      const mergedName = `${bvid}.mp4`;
      const mergedAbs = join(workAbs, mergedName);
      let mergeOutcome: RunOutcome;
      try {
        mergeOutcome = await input.backend.run({
          command: [
            "ffmpeg",
            "-y",
            "-i",
            join(workAbs, videoName),
            ...(audioName ? ["-i", join(workAbs, audioName)] : []),
            "-c",
            "copy",
            mergedAbs,
          ],
          cwd: guard.cwd(),
          timeoutMs: Math.max(1_000, deadline - Date.now()),
          network: input.networkMode,
        });
      } catch (error) {
        if (error instanceof SandboxError && error.code === "spawn-failed") {
          throw new ToolError(
            "merge-unavailable",
            "Bilibili serves this video only as separate video and audio streams, and this machine has no ffmpeg to merge them. Install ffmpeg on this machine and retry — until then this video cannot be delivered whole.",
          );
        }
        throw error;
      }
      if (mergeOutcome.timedOut) {
        throw new ToolError(
          "download-timeout",
          "ffmpeg merging of the Bilibili streams exceeded the time budget; the partial file was discarded",
        );
      }
      if (mergeOutcome.exitCode !== 0) {
        if (mergeOutcome.exitCode === 127 || /not found|no such file/i.test(mergeOutcome.stderr)) {
          throw new ToolError(
            "merge-unavailable",
            "Bilibili serves this video only as separate video and audio streams, and this machine has no ffmpeg to merge them. Install ffmpeg on this machine and retry — until then this video cannot be delivered whole.",
          );
        }
        throw new ToolError(
          "extract-failed",
          `ffmpeg could not merge the Bilibili streams (exit ${mergeOutcome.exitCode}): ${stderrTail(mergeOutcome.stderr)}`,
        );
      }
      const info = buildAuxBiliInfo({ view, bvid, canonicalUrl, video: candidate.video, audio: candidate.audio });
      writeFileSync(join(workAbs, `${bvid}.info.json`), `${prettyJson(info)}\n`, "utf8");
      const scan = scanAuxVideoOutputDir(workAbs);
      const file = scan.media.find((f) => f.name === mergedName) ?? null;
      if (!file) {
        throw new ToolError("extract-failed", "ffmpeg reported success but the merged Bilibili file is missing");
      }
      if (file.sizeBytes === 0) {
        throw new ToolError("extract-failed", "ffmpeg produced an empty file for this Bilibili video");
      }
      if (file.sizeBytes > input.maxBytes) {
        attempts.push({ plan: planLabel, outcome: "too-large", sizeBytes: file.sizeBytes });
        lastTooLargeBytes = file.sizeBytes;
        try {
          rmSync(mergedAbs, { force: true });
        } catch {
          // 清理失败不掩盖结论。
        }
        continue;
      }
      const verification = verifyAuxDownloadedContent({
        formatId: String(info.format_id),
        vcodec: info.vcodec,
        acodec: info.acodec,
        fileName: file.name,
      });
      if (verification.verdict !== "ok") {
        // 构造上不应发生（编码事实来自 playurl 清单本身）；如实
        // 记账降档，不把未核验件冒充交付。
        attempts.push({ plan: planLabel, outcome: verification.verdict, sizeBytes: file.sizeBytes });
        try {
          rmSync(mergedAbs, { force: true });
        } catch {
          // 清理失败不掩盖结论。
        }
        continue;
      }
      attempts.push({ plan: planLabel, outcome: "ok", sizeBytes: file.sizeBytes });
      picked = file;
      pickedInfo = info;
      pickedCandidate = candidate;
      pickedVerification = verification;
      break;
    }
    if (!picked || !pickedInfo || !pickedCandidate || !pickedVerification) {
      if (lastTooLargeBytes !== null) {
        throw new ToolError(
          "file-too-large",
          `the smallest available version of this video is ${formatMb(lastTooLargeBytes)}, over the ${formatMb(input.maxBytes)} cap — it was not kept. Raise the assembly cap (up to the 200 MB hard top) or pick a shorter/lower-resolution source.`,
        );
      }
      throw new ToolError("extract-failed", "all Bilibili stream candidates failed for this video");
    }
    // 只留交付件与 info.json：分量文件（.m4s）等本次新产物清掉。
    cleanupNewFiles(picked.name);

    /* ---- 回执（与主链同形状） ---- */
    const meta = normalizeAuxVideoInfo(pickedInfo);
    const savedPath = guard.relative(picked.absPath);
    const savedInfoPath = guard.relative(join(workAbs, `${bvid}.info.json`));
    const platformLabel = `${entry.labelZh} (${entry.labelEn})`;
    const lines: string[] = [];
    lines.push(`Video downloaded: ${meta.title ?? "(untitled)"} — ${platformLabel}`);
    if (meta.uploader) lines.push(`Uploader: ${meta.uploader}`);
    const facts: string[] = [];
    if (meta.durationSec !== null) facts.push(`duration ${Math.round(meta.durationSec)}s`);
    if (meta.uploadDate) facts.push(`uploaded ${meta.uploadDate}`);
    facts.push(`file ${formatMb(picked.sizeBytes)}`);
    lines.push(`Facts: ${facts.join(" · ")}`);
    lines.push(`Saved video file: ${savedPath}`);
    if (pickedVerification.audioMissing) {
      lines.push(
        "Note: this copy has NO audio track — Bilibili offered no audio stream for this video, so the file is the video picture only. Say this plainly to the user; do not present it as the complete video with sound.",
      );
    }
    lines.push(
      "The file is in the workspace. On hosted surfaces it reaches the user under the platform's file-return rules (files within the return limits are sent into the chat; larger files stay in the workspace for download from the website).",
    );
    lines.push(`Source: ${meta.webpageUrl ?? canonicalUrl}`);
    lines.push(
      "Extractor: Bilibili anonymous API backend built into the framework (guest buvid identity minted from the platform's public endpoint — no account cookies are used)",
    );
    return {
      text: lines.join("\n"),
      details: {
        url: input.normalizedUrl,
        platform: { ...auxPlatformCoverage(entry), tableVersion: AUX_PLATFORM_TABLE_VERSION },
        extractor: { kind: "bili-api" },
        video: meta,
        file: {
          path: savedPath,
          sizeBytes: picked.sizeBytes,
          ext: picked.ext,
          codecVerified: pickedVerification.codecVerified,
          ...(pickedVerification.audioMissing ? { audioMissing: true } : {}),
        },
        maxBytes: input.maxBytes,
        attempts,
        savedInfoPath,
        bili: {
          bvid,
          cid,
          parts: pages.length,
          videoStreamId: pickedCandidate.video.id,
          audioStreamId: pickedCandidate.audio?.id ?? null,
        },
        ...(existsSync(picked.absPath) ? {} : { warning: "file vanished after download" }),
      },
    };
  } catch (error) {
    cleanupNewFiles();
    throw error;
  }
}

/* ================= 审批呈现 ================= */

/** 审批呈现（effectOf）：卡面写清下哪个平台、走哪条后端、落工作区、不用 Cookie。 */
export function videoParseEffect(args: Record<string, unknown>): ApprovalEffect | undefined {
  const raw =
    args && typeof args === "object" && typeof args.url === "string" && args.url.trim()
      ? args.url.trim()
      : null;
  if (!raw) return undefined;
  // loop84 P1: no-link share text used to be echoed verbatim into the
  // approval card (model text could forge an "APPROVED" line). Only a
  // known platform label or a parsed hostname may appear.
  const extracted = extractAuxShareUrl(raw);
  let platformLabel = "the linked platform";
  let entryId: string | null = null;
  if (extracted) {
    try {
      const entry = identifyAuxPlatform(extracted);
      entryId = entry?.id ?? null;
      platformLabel = entry
        ? `${entry.labelZh} (${entry.labelEn})`
        : cleanAuxLine(new URL(extracted).hostname, 100) ?? "the linked platform";
    } catch {
      // 呈现层尽力而为：URL 形状的硬校验在执行器里。
    }
  }
  // Bilibili 走框架自研匿名 API 后端、不用 yt-dlp——卡面如实写，
  // 不许把主链的引擎名套到 Bilibili 头上。
  const via =
    entryId === "bilibili"
      ? "with the framework's built-in Bilibili anonymous API backend (guest identity — no account cookies are used)"
      : "with yt-dlp (anonymous — no cookies are used)";
  return {
    kind: "other",
    target:
      `Download the video from ${platformLabel} into the workspace ${via} ` +
      "so it can be sent back to the user. Files over the size cap are refused, never partially delivered.",
    irreversible: false,
  };
}

/* ================= 工具注册 ================= */

function stderrTail(stderr: string): string {
  const text = typeof stderr === "string" ? stderr : "";
  return cleanAuxLine(text.trim().split("\n").slice(-3).join(" "), 300) ?? "";
}

function formatMb(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  return `${toFixedOne(safe / (1024 * 1024), 1)} MB`;
}

export function registerAuxVideoParseTools(registry: ToolRegistry, deps: AuxVideoParseToolDeps): void {
  const maxBytes = resolveAuxVideoParseMaxBytes(deps.maxBytes);
  const parseTimeoutMs = resolveAuxVideoParseTimeoutMs(deps.parseTimeoutMs ?? deps.timeoutMs);
  // 与 video_info 共用同一运行器实现（探测/module-missing/sha 钉/
  // argv 口径一份），只经 timeoutCapMs 把单次预算顶放宽到下载档。
  const runner = createAuxYtdlpRunner({
    ...deps,
    timeoutMs: parseTimeoutMs,
    timeoutCapMs: AUX_VIDEO_PARSE_MAX_TIMEOUT_MS,
  });
  // Bilibili 匿名 API 后端面：HTTP 注入（缺省全局 fetch）＋buvid
  // 会话缓存（注册闭包级＝进程内复用，TTL 在后端内把关）。
  const biliHttp: AuxBiliHttp = deps.biliHttp ?? createDefaultAuxBiliHttp();
  const biliSession: AuxBiliSession = { buvid: null };

  const executor: ToolExecutor = async (args, context) => {
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new ToolError("bad-args", "video_parse needs an arguments object with a url");
    }
    if (!auxToolAllowedForActor(AUX_VIDEO_PARSE_TOOL_NAME, context.actor)) {
      // 与 faces 越级 404 同形态：只说不存在，不泄露装配构成。
      throw new ToolError("not-found", "tool not available in this context");
    }
    const rawInput = normalizeVideoParseArgs105(args).url; /* loop105 */
    const extracted = extractAuxShareUrl(rawInput);
    if (!extracted) {
      throw new ToolError(
        "bad-args",
        "no http(s) link found in the input — paste the platform's share link, or the full share text that contains it",
      );
    }
    const verdict = checkAuxFetchUrl(extracted);
    if (!verdict.ok) throw new ToolError(verdict.code, `video_parse refused the URL: ${verdict.reason}`);
    const entry: AuxPlatformEntry | null = identifyAuxPlatform(extracted);
    if (entry) {
      const coverage = auxPlatformCoverage(entry);
      if (!coverage.extractorCovered) {
        throw new ToolError(
          "extractor-missing",
          `No video extractor covers ${entry.labelZh} (${entry.labelEn}): ${coverage.gapNote ?? "registered gap"}`,
        );
      }
    }
    let guard: WorkspaceGuard | undefined;
    try {
      guard = deps.guardFor?.(context) ?? deps.guard;
    } catch (error) {
      if (error instanceof WorkspaceError) throw new ToolError(error.code, error.message);
      throw new ToolError("io-error", cleanAuxLine(errorMessage(error) /* D185 */, 200) ?? "workspace guard failed");
    }
    if (!guard) {
      throw new ToolError(
        "workspace-unavailable",
        "video_parse downloads the video file into the workspace, but no workspace guard is configured in this assembly",
      );
    }
    const cwd = guard.cwd();
    // Bilibili 分流点：命中 bilibili 条目（bilibili.com/b23.tv）走
    // 自研匿名 API 后端，不经 yt-dlp（连探测都不跑——网页端 412
    // 是恒拒，跑了也只是多一次必败调用）；其余平台主链一行不动。
    const isBili = entry?.id === "bilibili";
    const ytdlp: AuxYtdlpProbe | null = isBili ? null : await runner.requireYtdlp(cwd);
    const normalized = normalizeAuxUrl(extracted);

    /* ---- 产物目录（与 video_info 同命名口径：aux/video-<平台>-<url哈希>） ---- */
    const hash = createHash("sha256").update(normalized).digest("hex").slice(0, 10);
    const hostSlug = stripWwwPrefix(verdict.url.hostname).split(".")[0] || "video";
    const workRel = `aux/video-${entry?.id ?? hostSlug}-${hash}`;
    let workAbs: string;
    try {
      workAbs = dirname(guard.resolveWrite(join(workRel, ".keep")));
      mkdirSync(workAbs, { recursive: true });
    } catch (error) {
      if (error instanceof WorkspaceError) throw new ToolError(error.code, error.message);
      throw new ToolError("io-error", errorMessage(error) /* D185 */);
    }
    if (isBili) {
      return await executeAuxBiliVideoParse({
        http: biliHttp,
        backend: deps.backend,
        networkMode: deps.networkMode ?? "host",
        session: biliSession,
        guard,
        workAbs,
        normalizedUrl: normalized,
        entry: entry as AuxPlatformEntry,
        maxBytes,
        timeoutMs: parseTimeoutMs,
      });
    }
    const ytdlpProbe = ytdlp as AuxYtdlpProbe;

    /* ---- 预检：元数据（直播/登录/不支持在此定性，不先下本体） ---- */
    const infoOutcome = await runner.run(
      [...AUX_YTDLP_COMMON_ARGS, "--no-playlist", "--no-warnings", "--dump-single-json", normalized],
      cwd,
    );
    if (infoOutcome.timedOut) {
      throw new ToolError("extract-timeout", `yt-dlp metadata fetch exceeded the ${parseTimeoutMs}ms budget for ${verdict.url.hostname}`);
    }
    if (infoOutcome.captureTruncated) {
      throw new ToolError("output-too-large", "yt-dlp metadata output exceeded the sandbox capture cap; refusing to parse a truncated info document");
    }
    if (infoOutcome.exitCode !== 0) {
      const failure = classifyAuxDownloadFailure(infoOutcome.stderr);
      const tail = stderrTail(infoOutcome.stderr);
      if (failure === "unsupported-url") {
        throw new ToolError(
          "platform-not-covered",
          `yt-dlp has no extractor for ${verdict.url.hostname} — this is not a supported video platform link. Extractor said: ${tail}`,
        );
      }
      if (failure === "login-required") {
        throw new ToolError(
          "login-required",
          `${entry ? `${entry.labelZh} (${entry.labelEn})` : verdict.url.hostname} refuses anonymous downloads and asks for a login. video_parse never uses cookies, so it cannot fetch this one — this is a platform login wall, not a download failure. Extractor said: ${tail}`,
        );
      }
      throw new ToolError("extract-failed", `yt-dlp could not read ${verdict.url.hostname} (exit ${infoOutcome.exitCode}): ${tail}`);
    }
    const jsonStart = indexOfOpenBrace(infoOutcome.stdout, "{");
    let info: Record<string, unknown>;
    try {
      if (jsonStart < 0) throw new Error("no JSON object in output");
      info = JSON.parse(infoOutcome.stdout.slice(jsonStart)) as Record<string, unknown>;
    } catch {
      throw new ToolError("extract-failed", "yt-dlp returned metadata that is not parseable JSON");
    }
    let meta: AuxVideoMetadata = normalizeAuxVideoInfo(info);
    if (meta.isLive) {
      throw new ToolError(
        "live-not-supported",
        "this link is a live stream, not a published video — video_parse downloads finished videos and does not record live streams",
      );
    }

    /* ---- 下载：格式尝试链（ffmpeg 缺席/超限自动降档） ---- */
    const beforeNames = new Set(readdirSync(workAbs));
    // loop84 P1: the hash dir is reused; a stale larger file from an
    // earlier video used to be picked as this download (and the fresh
    // file deleted by cleanup). Snapshot shape to tell new/changed.
    const beforeShape = new Map<string, string>();
    for (const name of beforeNames) {
      try {
        const st = statSync(join(workAbs, name));
        beforeShape.set(name, `${st.size}:${st.mtimeMs}`);
      } catch { /* vanished */ }
    }
    const isFreshFile = (name: string): boolean => {
      const before = beforeShape.get(name);
      if (before === undefined) return true;
      try {
        const st = statSync(join(workAbs, name));
        return before !== `${st.size}:${st.mtimeMs}`;
      } catch {
        return false;
      }
    };
    const cleanupNewFiles = (keepName?: string) => cleanupNewFiles67(workAbs, beforeNames, keepName);
    const attempts: AuxDownloadAttempt67[] = [];
    let mergeViable: boolean | null = null;
    let needCapped = false;
    let picked: AuxDownloadedFile | null = null;
    let scan: AuxVideoOutputScan | null = null;
    let lastTooLargeBytes: number | null = null;
    /** 接受那一档的 info.json 原文（格式/编码核验与元数据都以它为准）。 */
    let downloadInfo: Record<string, unknown> | null = null;
    let audioMissing = false;
    let codecVerified = false;
    /** 丢弃某次尝试新产生的全部媒体文件（超限/未合并/纯音频件不留半成品）。 */
    const discardNewMedia = (s: AuxVideoOutputScan) => {
      for (const f of s.media) {
        if (beforeNames.has(f.name)) continue;
        try {
          rmSync(f.absPath, { force: true });
        } catch {
          // 删除失败不掩盖原始结论。
        }
      }
    };
    try {
      for (const plan of auxVideoParseFormatPlans()) {
        if (needCapped && !plan.capped) continue;
        if (mergeViable === false && plan.merge) continue;
        if (mergeViable === true && !plan.merge && !plan.capped) continue;
        const outcome = await runner.run(
          buildAuxVideoParseArgv({ url: normalized, outDir: workAbs, maxBytes, plan }),
          cwd,
        );
        if (outcome.timedOut) {
          attempts.push({ plan: plan.label, outcome: "timeout" });
          throw new ToolError(
            "download-timeout",
            `yt-dlp download exceeded the ${parseTimeoutMs}ms budget for ${verdict.url.hostname}; the partial file was discarded`,
          );
        }
        if (outcome.exitCode !== 0) {
          const failure = classifyAuxDownloadFailure(outcome.stderr);
          if (failure === "file-too-large") {
            attempts.push({ plan: plan.label, outcome: "too-large" });
            needCapped = true;
            continue;
          }
          if (plan.merge && /ffmpeg/i.test(outcome.stderr)) {
            attempts.push({ plan: plan.label, outcome: "ffmpeg-missing" });
            mergeViable = false;
            continue;
          }
          if (/requested format is not available/i.test(outcome.stderr)) {
            // 本档格式式无命中（例如无 ffmpeg 时根本没有音画合一的
            // 单文件）：记账降档，终局口径在链尾按 mergeViable 定。
            attempts.push({ plan: plan.label, outcome: "format-unavailable" });
            continue;
          }
          if (failure === "unsupported-url") {
            throw new ToolError("platform-not-covered", `yt-dlp has no extractor for ${verdict.url.hostname}. Extractor said: ${stderrTail(outcome.stderr)}`);
          }
          if (failure === "login-required") {
            throw new ToolError(
              "login-required",
              `${verdict.url.hostname} refuses anonymous downloads and asks for a login; video_parse never uses cookies. Extractor said: ${stderrTail(outcome.stderr)}`,
            );
          }
          throw new ToolError(
            "extract-failed",
            `yt-dlp could not download from ${verdict.url.hostname} (exit ${outcome.exitCode}): ${stderrTail(outcome.stderr)}`,
          );
        }
        if (plan.merge) mergeViable = true;
        scan = scanAuxVideoOutputDir(workAbs);
        // Fresh/changed media first; an unchanged file only counts
        // when its stem is this video's id (repeat-parse cache hit).
        const candidate =
          scan.media.find((f) => isFreshFile(f.name)) ??
          (meta.id
            ? scan.media.find(
                (f) => f.name.startsWith(`${meta.id}.`) || f.name.startsWith(`${meta.id}-`),
              ) ?? null
            : null);
        if (!candidate) {
          attempts.push({ plan: plan.label, outcome: "no-file" });
          throw new ToolError("extract-failed", "yt-dlp reported success but produced no media file");
        }
        if (candidate.sizeBytes > maxBytes) {
          lastTooLargeBytes = candidate.sizeBytes;
          attempts.push({ plan: plan.label, outcome: "too-large", sizeBytes: candidate.sizeBytes });
          discardNewMedia(scan);
          needCapped = true;
          scan = null;
          continue;
        }
        if (candidate.sizeBytes === 0) {
          attempts.push({ plan: plan.label, outcome: "empty-file" });
          throw new ToolError("extract-failed", "yt-dlp produced an empty media file");
        }
        /* ---- 交付件内容核验（info.json 的格式事实 vs 落盘文件） ----
         * 2026-11-20 host-a 实测教训：无 ffmpeg 时 yt-dlp 对合并式
         * 可能零退出却只落一个分量文件（文件名带 .f<格式号>. 中缀、
         * info 的 format_id 却是「视频+音频」对）——只验存在/大小
         * 会把纯音频分量冒充视频交付。故：合并对＋分量文件名＝合
         * 并未成真，按 ffmpeg 缺席降档；单轨件无视频轨＝纯音频，
         * 拒收降档。info.json 缺失/读不动时不核验（如实标
         * codecVerified=false），不拿核验缺失冒充核验通过。 */
        let attemptInfo: Record<string, unknown> | null = null;
        codecVerified = false;
        audioMissing = false;
        const infoName =
          (meta.id && existsSync(join(workAbs, `${meta.id}.info.json`))
            ? `${meta.id}.info.json`
            : null) ??
          (scan.infoJsonName && isFreshFile(scan.infoJsonName) ? scan.infoJsonName : null);
        if (infoName) {
          scan = { ...scan, infoJsonName: infoName };
          try {
            const parsed = JSON.parse(readFileSync(join(workAbs, infoName), "utf8")) as unknown;
            attemptInfo =
              parsed && typeof parsed === "object" && !Array.isArray(parsed)
                ? (parsed as Record<string, unknown>)
                : null;
          } catch {
            attemptInfo = null;
          }
        } else {
          scan = { ...scan, infoJsonName: null };
        }
        if (attemptInfo) {
          const formatId = typeof attemptInfo.format_id === "string" ? attemptInfo.format_id : "";
          const verification = verifyAuxDownloadedContent({
            formatId,
            vcodec: attemptInfo.vcodec,
            acodec: attemptInfo.acodec,
            fileName: candidate.name,
          });
          if (verification.verdict === "merge-unavailable") {
            attempts.push({ plan: plan.label, outcome: "merge-unavailable", sizeBytes: candidate.sizeBytes });
            mergeViable = false;
            discardNewMedia(scan);
            scan = null;
            continue;
          }
          if (verification.verdict === "audio-only") {
            attempts.push({ plan: plan.label, outcome: "audio-only", sizeBytes: candidate.sizeBytes });
            discardNewMedia(scan);
            scan = null;
            continue;
          }
          codecVerified = verification.codecVerified;
          audioMissing = verification.audioMissing;
        }
        attempts.push({ plan: plan.label, outcome: "ok", sizeBytes: candidate.sizeBytes });
        downloadInfo = attemptInfo;
        picked = candidate;
        break;
      }
    } catch (error) {
      cleanupNewFiles();
      throw error;
    }
    if (!picked || !scan) {
      cleanupNewFiles();
      if (lastTooLargeBytes !== null) {
        throw new ToolError(
          "file-too-large",
          `the smallest available version of this video is ${formatMb(lastTooLargeBytes)}, over the ${formatMb(maxBytes)} cap — it was not kept. Raise the assembly cap (up to the 200 MB hard top) or pick a shorter/lower-resolution source.`,
        );
      }
      if (mergeViable === false) {
        throw new ToolError(
          "merge-unavailable",
          "this video is only offered as separate video and audio streams, and this machine has no ffmpeg to merge them (and no combined single-file version exists). Install ffmpeg on this machine and retry — until then this video cannot be delivered whole.",
        );
      }
      throw new ToolError("extract-failed", "all format attempts failed for this video");
    }
    // 本次调用产生的其他新文件（未合并的残轨、.part 半成品等）清
    // 掉，只留交付件与 info.json——产物口径一件一文件，不留半成品。
    const cleanedUp = scan.media
      .slice(1)
      .filter((f) => !beforeNames.has(f.name))
      .map((f) => f.name);
    cleanupNewFiles(picked.name);

    /* ---- 元数据：优先接受档的 info.json，缺失用预检结果 ---- */
    let savedInfoPath: string | undefined;
    if (scan.infoJsonName) {
      savedInfoPath = guard.relative(join(workAbs, scan.infoJsonName));
      if (downloadInfo) meta = normalizeAuxVideoInfo(downloadInfo);
    }
    const savedPath = guard.relative(picked.absPath);
    const platformLabel = entry ? `${entry.labelZh} (${entry.labelEn})` : verdict.url.hostname;

    const lines: string[] = [];
    lines.push(`Video downloaded: ${meta.title ?? "(untitled)"} — ${platformLabel}`);
    if (meta.uploader) lines.push(`Uploader: ${meta.uploader}`);
    const facts: string[] = [];
    if (meta.durationSec !== null) facts.push(`duration ${Math.round(meta.durationSec)}s`);
    if (meta.uploadDate) facts.push(`uploaded ${meta.uploadDate}`);
    facts.push(`file ${formatMb(picked.sizeBytes)}`);
    lines.push(`Facts: ${facts.join(" · ")}`);
    lines.push(`Saved video file: ${savedPath}`);
    if (audioMissing) {
      lines.push(
        "Note: this copy has NO audio track — the platform only offers the picture and sound as separate streams and this machine has no ffmpeg to merge them, so the file is the video picture only. Say this plainly to the user; do not present it as the complete video with sound.",
      );
    }
    lines.push(
      "The file is in the workspace. On hosted surfaces it reaches the user under the platform's file-return rules (files within the return limits are sent into the chat; larger files stay in the workspace for download from the website).",
    );
    lines.push(`Source: ${meta.webpageUrl ?? normalized}`);
    lines.push(`Extractor: yt-dlp ${ytdlpProbe.version ?? "(unknown version)"} via sandbox (anonymous, no cookies)`);

    return {
      text: lines.join("\n"),
      details: {
        url: normalized,
        platform: entry
          ? { ...auxPlatformCoverage(entry), tableVersion: AUX_PLATFORM_TABLE_VERSION }
          : null,
        ytdlp: { version: ytdlpProbe.version, command: runner.command },
        video: meta,
        file: {
          path: savedPath,
          sizeBytes: picked.sizeBytes,
          ext: picked.ext,
          codecVerified,
          ...(audioMissing ? { audioMissing: true } : {}),
        },
        maxBytes,
        attempts,
        ...(cleanedUp.length > 0 ? { cleanedUp } : {}),
        ...(savedInfoPath ? { savedInfoPath } : {}),
        ...(existsSync(picked.absPath) ? {} : { warning: "file vanished after download" }),
      },
    };
  };

  registry.register(
    {
      name: AUX_VIDEO_PARSE_TOOL_NAME,
      description:
        "Parse a video share link and download the video file itself into the workspace (aux/), so it can be sent back to the user. The url argument may be the full share text copied from an app (Douyin, TikTok, Xiaohongshu and the like) — the first http(s) link in it is extracted. Covers mainstream platforms worldwide via the locally installed yt-dlp (YouTube, TikTok, Douyin, Instagram, X/Twitter, Facebook, Xiaohongshu, Reddit, Vimeo and more; see platform_coverage for the table) — except Bilibili, whose web route is risk-blocked (HTTP 412) and is served by a framework-built-in anonymous API backend instead (guest identity only, still no account cookies; exclusive/copyright-gated Bilibili videos report the same login-required class). Known gaps (Kuaishou, WeChat Channels, Threads) and login-walled videos are reported honestly with specific codes; if yt-dlp is not installed the tool reports module-missing instead of faking a download. Downloads are anonymous — cookies are never used. Files are capped at 200 MB by default (assembly-adjustable up to that hard top): the best format is tried first and the tool steps down to 720p before refusing an oversized video. Live streams are not recorded.",
      parameters: {
        type: "object",
        properties: {
          url: auxProp98("Video page URL, or share text containing one (the first http(s) link is used) (aliases: link, href, videoUrl, shareText)"),
          link: auxProp98("Alias of url"), href: auxProp98("Alias of url"),
          videoUrl: auxProp98("Alias of url"), video_url: auxProp98("Alias of url"),
          shareUrl: auxProp98("Alias of url"), share_url: auxProp98("Alias of url"),
          shareText: auxProp98("Alias of url (share text containing the link)"),
          share_text: auxProp98("Alias of url"), text: auxProp98("Alias of url"),
          pageUrl: auxProp98("Alias of url"), page: auxProp98("Alias of url"),
          target: auxProp98("Alias of url"), uri: auxProp98("Alias of url"),
          address: auxProp98("Alias of url"),
        },
        required: [],
      },
      source: "builtin",
      // 分级修正（2026-11-21）：公开视频解析/下载回传属只读公共
      // 信息获取（匿名、无 Cookie、不动用户数据），归 read 级免
      // 审批；effectOf 保留供呈现与计费记数。原 external 级使每
      // 条分享链接必弹审批卡（见 aux-search 同批注）。
      riskClass: "read",
      effectOf: videoParseEffect,
    },
    executor,
  );
}
