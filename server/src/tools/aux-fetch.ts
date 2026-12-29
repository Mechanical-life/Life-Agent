// 辅助模块 A2 获取底座（T-84 批四十五）：F1 链接解析与网页获取
// ＋平台覆盖查询面。与 og-preview/media 同层同纪律：解析是纯函数、
// 取页经装配注入的 fetcher（access 层传输只有 POST 面，GET 取页由
// 装配提供），本模块不内置凭据。生产 fetcher 在本文件内按 osint
// 探测的 fetch 先例实现（手动重定向逐跳校验＋流式字节上限＋超时）。
//
// 安全底线（与 BYOK 中转红线同款）：只许 https 公网目标——http、
// 带凭据 URL、本机名（localhost/*.local 等）与私有/保留 IP 字面量
// 一律拒；每一跳重定向都复验；响应大小与超时都有硬上限，不许
// 出现无超时调用（MCP 无超时旧账 SP-FW-65 不在本批，但新代码不
// 许再添）。
//
// 治理划线（设计 §一，批四十三同口径）：aux 工具按能力分级
// （AUX_TOOL_GRADES），托管 actor（bw: 前缀）只许 read-single 级；
// 越级在执行器入口以 not-found 拒——与 faces 未注入组同形态，不
// 泄露装配构成。本文件注册 read-single 两件（web_fetch 单件获
// 取、platform_coverage 平台表查询）；A3 的 video_info（元数据/
// 字幕读取，同归 read-single）在 aux-video.ts 注册、A4 的
// batch_collect（批量采集，batch 级、托管不可见）在 aux-batch.ts
// 注册、单件获取共用本文件的 fetchAuxSinglePage，不重写；三处
// 共用本分级表与同一道闸；Cookie（A5）尚未注册，届时同表接入。

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ActorRef } from "../kernel/events.js";
import { normalizeEgressHost } from "../kernel/egress.js";
import { WorkspaceError, type WorkspaceGuard } from "../sandbox/workspace.js";
import { isHostedUserId } from "../protocol/hosted-ticket.js";
import { ToolError, toolAliasChecked, toolBadArgs, toolBoolArg, toolUnknownExtra, type ToolCallContext, type ToolExecutor } from "./types.js"; /* D138 */
import type { ToolRegistry } from "./registry.js";
import type { JsonSchema } from "./validate.js"; /* loop98 */
import { parseOgPreview } from "./og-preview.js";
import { isPrivateIp } from "../access/ssrf-pin.js"; /* loop73 */
import { cleanLineText as cleanAuxLine82 } from "../runtime/clean-line-text.js"; /* D134 */
import { stripInvisibleText as stripAux98 } from "../runtime/strip-invisible-text.js"; /* D135 */
import { compareStrings, errorMessage, isFiniteNumber, stringOrEmpty } from "../runtime/value-checks.js"; /* D167+D176+D178+D179 */
import { nowIso } from "../runtime/now-iso.js"; /* D189 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { hasOwn } from "../runtime/has-own.js"; /* D201 */
import { abortSignalTimeout } from "../runtime/abort-signal-timeout.js"; /* D204 */
import { parseIntValue } from "../runtime/parse-int-value.js"; /* D213 */
import { stringFromCodePoint } from "../runtime/string-from-code-point.js"; /* D214 */
import { objectFreeze } from "../runtime/object-freeze.js"; /* D220 */
import { newTextDecoder } from "../runtime/text-decoder.js"; /* D246 */
import { newURL } from "../runtime/new-url.js"; /* D249 */
import { newRegExp } from "../runtime/new-regexp.js"; /* D253 */
import { fetchValue } from "../runtime/fetch-value.js"; /* D264 */
import { trimEnd } from "../runtime/trim-end.js"; /* D274 */
import { includesColon } from "../runtime/includes-colon.js"; /* D275 */
import { endsWithDotLocal } from "../runtime/ends-with-dot-local.js"; /* D277 */
import { textDecoderDecode } from "../runtime/text-decoder-decode.js"; /* D278 */
import { textDecoderDecodeStream } from "../runtime/text-decoder-decode-stream.js"; /* D281 */
import { stripWwwPrefix } from "../runtime/strip-www-prefix.js"; /* D282 */
import { endsWithDotLocalhost } from "../runtime/ends-with-dot-localhost.js"; /* D283 */
import { endsWithDotLan } from "../runtime/ends-with-dot-lan.js"; /* D285 */
import { endsWithDotHome } from "../runtime/ends-with-dot-home.js"; /* D286 */
import { endsWithDotInternal } from "../runtime/ends-with-dot-internal.js"; /* D287 */
import { startsWithUtmUnderscore } from "../runtime/starts-with-utm-underscore.js"; /* D294 */
import { responseText } from "../runtime/response-text.js"; /* D313 */
import {
  AUX_PLATFORM_COVERAGE_BASIS,
  AUX_PLATFORM_TABLE_AS_OF,
  AUX_PLATFORM_TABLE_VERSION,
  auxPlatformCoverage,
  findAuxPlatform,
  identifyAuxPlatform,
  AUX_PLATFORMS,
  type AuxPlatformCoverage,
  type AuxPlatformEntry,
} from "./aux-platforms.js";

/* ================= URL 安全与归一（纯函数） ================= */

export type AuxUrlVerdict =
  | { ok: true; url: URL }
  | { ok: false; code: "bad-url" | "url-not-https" | "url-not-public"; reason: string };

function ipv4Octets(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    octets.push(n);
  }
  return octets;
}

function isNonPublicIpv4(octets: number[]): boolean {
  const [a, b] = octets as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8 本网络
  if (a === 10) return true; // 私有
  if (a === 127) return true; // 回环
  if (a === 169 && b === 254) return true; // 链路本地（含云元数据 169.254.169.254）
  if (a === 172 && b >= 16 && b <= 31) return true; // 私有
  if (a === 192 && b === 168) return true; // 私有
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 共享地址空间
  if (a === 192 && b === 0) return true; // 192.0.0.0/24 协议保留
  if (a === 198 && (b === 18 || b === 19)) return true; // 基准测试保留
  if (a >= 224) return true; // 组播＋保留
  return false;
}

function isNonPublicHost(hostnameRaw: string): boolean {
  /* loop73: this literal gate (fw MCP dispatch + aux fetch) was
     weaker than the sites registration gate — localhost.. (double
     trailing dot), ::ffff:7f00:1 (hex v4-mapped), NAT64 metadata
     64:ff9b::a9fe:a9fe, 6to4 and documentation ranges all passed.
     Strip every trailing dot and judge IP literals with the shared
     strong classifier (ssrf-pin, same口径 as sites plugin-ssrf). */
  const host = hostnameRaw.toLowerCase().replace(/\.+$/, "").replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || endsWithDotLocalhost(host, ".localhost")) return true;
  if (endsWithDotLocal(host, ".local") || endsWithDotLan(host, ".lan") || endsWithDotHome(host, ".home")) return true;
  if (endsWithDotInternal(host, ".internal") || host.endsWith(".intranet") || host.endsWith(".corp")) return true;
  if (includesColon(host, ":") || ipv4Octets(host)) return isPrivateIp(host);
  return false;
}

/**
 * 取页目标校验（纯函数）：https＋公网＋无凭据，三关全过才放行。
 * 只判 URL 字面形状——DNS 解析后的落点校验不在本层（解析时劫持
 * 需解析器配合，超出工具层；字面关已挡直连内网的全部常规形态）。
 */
export function checkAuxFetchUrl(raw: string): AuxUrlVerdict {
  let url: URL;
  try {
    url = new URL(stringOrEmpty(raw).trim());
  } catch {
    return { ok: false, code: "bad-url", reason: "not a parseable absolute URL" };
  }
  if (url.protocol !== "https:") {
    return { ok: false, code: "url-not-https", reason: `only https targets are allowed (got ${url.protocol.replace(":", "") || "no scheme"})` };
  }
  if (url.username || url.password) {
    return { ok: false, code: "url-not-public", reason: "URLs with embedded credentials are refused" };
  }
  /* loop82: port 0 is never a real page target, and a hostname past
     DNS limits (label >63 / total >253) only fails later opaquely. */
  if (url.port === "0") {
    return { ok: false, code: "bad-url", reason: "port 0 is not a usable target" };
  }
  const hostLabels = url.hostname.replace(/\.+$/, "").split(".");
  if (url.hostname.length > 253 || hostLabels.some((label) => label.length > 63)) {
    return { ok: false, code: "url-not-public", reason: "host name exceeds DNS length limits" };
  }
  if (isNonPublicHost(url.hostname)) {
    return { ok: false, code: "url-not-public", reason: `host is not a public target: ${url.hostname}` };
  }
  return { ok: true, url };
}

/** 分享/跟踪参数（归一时剥除；语义参数一概保留）。 */
const TRACKING_PARAMS: ReadonlySet<string> = new Set(["fbclid", "gclid", "dclid", "spm", "vd_source"]);

/** URL 归一（纯函数）：剥 fragment 与跟踪参数、余参数按名排序。 */
export function normalizeAuxUrl(raw: string): string {
  const url = new URL(stringOrEmpty(raw).trim());
  /* loop82: never let embedded credentials ride into pins/artifacts. */
  url.username = "";
  url.password = "";
  url.hash = "";
  const kept: [string, string][] = [];
  for (const [key, value] of url.searchParams.entries()) {
    if (startsWithUtmUnderscore(key.toLowerCase(), "utm_") || TRACKING_PARAMS.has(key.toLowerCase())) continue;
    kept.push([key, value]);
  }
  kept.sort(([a], [b]) => compareStrings(a, b)); /* D167 */
  url.search = "";
  for (const [key, value] of kept) url.searchParams.append(key, value);
  return url.toString();
}

/* ================= 正文抽取（纯函数） ================= */

export const AUX_TEXT_MAX_CHARS = 20_000;

/* loop82: a hostile page with &#999999999; used to throw RangeError
   out of extractAuxPageContent (untyped crash of web_fetch). Invalid
   code points (overflow / surrogate / NUL) become U+FFFD. */
function safeCodePoint82(n: number): string {
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
    ? stringFromCodePoint(n)
    : "\uFFFD";
}
export function decodeAuxEntities82(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => safeCodePoint82(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => safeCodePoint82(parseIntValue(h, 16)));
}
/** loop82: one-line, control/bidi-free, capped text for headers/echoes.
 * D134: 本体收口 runtime/clean-line-text 叶，原名再导出。 */
export { cleanAuxLine82 };
/** loop83/D118: clean83 双副本 (aux-archive null 口径 / aux-batch
 * "" 口径) 收口本核心。与 82 异: 截尾孤高代理回退一字; 非串或
 * 清洗后为空 -> null (OrNull), 截断至空仍返 ""。内部接缝,
 * 不进 tools/index 公共面 (同 cleanAuxLine82 口径)。 */
export function cleanAuxLine83OrNull(v: unknown, cap: number): string | null {
  if (typeof v !== "string") return null;
  const one = collapseWhitespace(v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")) /* D192 */.trim();
  if (!one) return null;
  let out = one.slice(0, cap);
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return out;
}
export function cleanAuxLine83(v: unknown, cap: number): string {
  return cleanAuxLine83OrNull(v, cap) ?? "";
}
/** loop82: finite clamp — NaN used to pass Math.min/Math.max untouched
 * (NaN maxBytes = unbounded body read; NaN timeout = RangeError). */
export function clampAuxOption82(v: unknown, fallback: number, max: number): number {
  const n = isFiniteNumber(v) ? Math.floor(v) : fallback; /* D176 */
  return Math.min(Math.max(1, n), max);
}

/* loop98: web_search/web_fetch/platform_coverage parameter surface —
   the aux read trio, never in the cap rotation (loop82 hardened junk
   shapes only). Baseline probe (loop97 dist, fake provider/fetcher,
   zero network): query aliases q/keyword/terms and url aliases
   link/href were dropped ("needs a query/url"); limit aliases
   maxResults/count/topK/num_results silently fell back to the
   default 8; limit 0/-5/999 silently clamped to 1/1/20 and 2.9
   floored; "5"/fullwidth-digit limits refused; site/language/
   timeRange/offset filters silently ignored, so the model believed
   results were filtered when they were not; a 600-char query was
   silently truncated to 500; download:true silently did not save;
   maxChars/format/timeout/headers silently ignored (full 20000
   chars returned, headers dropped without a word); schemeless,
   markdown-link, angle-bracket, quoted and fullwidth-scheme URLs
   all refused as unparseable; platform_coverage name/query/site/
   link aliases silently listed the WHOLE table (8207 chars) instead
   of the named platform. Aliases fold or the option really works;
   unknown/conflicting/out-of-range refuse by name; ordinary
   canonical calls return identical text/details. Helpers live here
   (the aux base) and aux-search imports them — one copy only. */
/* D138: 本体收口 tools/types toolBadArgs（与 tools/skill-load
   bad103 同体双副本；两面本已 import types，零新边），原名包装
   保 .name/arity/导出面，调用点零改。 */
export function auxBad98(message: string): never {
  return toolBadArgs(message);
}
export function auxUnknown98(
  tool: string, args: Record<string, unknown>, allowed: string[],
  hints: Record<string, string> = {},
): void {
  const extra = toolUnknownExtra(args, allowed, { countNull: true });
  if (!extra.length) return;
  const hint = extra.map((k) => hints[k]).filter(Boolean).join("; ");
  auxBad98(
    `${tool} unknown field(s) ${extra.join(", ")} — allowed: ${allowed.join(", ")}` +
    (hint ? ` (${hint})` : ""),
  );
}
/** Folded alias value; null/"" = omitted; differing aliases refuse.
    Canon folds trim/NFKC and number/bool spellings, so limit:5 with
    maxResults:"５" is one value, query:"cats" with q:"dogs" refuses. */
export function auxAlias98(args: Record<string, unknown>, names: string[], what: string): unknown {
  const r = toolAliasChecked(args, names, what, { excludeEmpty: true, canon: (v): string =>
    typeof v === "string" ? v.normalize("NFKC").trim()
    : typeof v === "number" || typeof v === "boolean" ? String(v)
    : JSON.stringify(v) ?? "" });
  if (r.error) auxBad98(r.error);
  return r.value;
}
export function auxInt98(v: unknown, what: string, min: number, max: number): number | undefined {
  if (v === undefined) return undefined;
  let n: number;
  if (isFiniteNumber(v)) n = v; /* D176 */
  else if (typeof v === "string" && /^[+-]?\d+$/.test(v.normalize("NFKC").trim()))
    n = Number(v.normalize("NFKC").trim());
  else return auxBad98(`${what} must be a whole number between ${min} and ${max}`);
  if (!Number.isInteger(n) || n < min || n > max)
    auxBad98(`${what} must be a whole number between ${min} and ${max} (got ${String(v)}); out-of-range values are refused, not clamped`);
  return n;
}
export const auxBool98 = (v: unknown, what: string): boolean | undefined =>
  toolBoolArg(v, what, { zh: true, nfkc: true }); /* D79 */
/** Query/name text: strings pass (NFKC + zero-width strip, so a
    fullwidth query searches its folded form), finite numbers fold,
    a term array joins with spaces; objects refuse by name. */
export function auxText98(v: unknown, what: string): string | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) {
    if (!v.length) return undefined;
    const parts = v.map((item) => auxText98(item, what));
    if (parts.some((part) => part === undefined))
      return auxBad98(`${what} must be a string or an array of strings`);
    return parts.join(" ");
  }
  if (isFiniteNumber(v)) return String(v); /* D176 */
  if (typeof v !== "string") return auxBad98(`${what} must be a string`);
  const t = stripAux98(v).normalize("NFKC").trim();
  return t ? t : undefined;
}
/** URL text with copy-shape folding: markdown [x](url), <url>,
    surrounding quotes/backticks, fullwidth scheme punctuation,
    trailing CJK sentence punctuation / unmatched closers, and a
    schemeless host (example.com/a) gaining https://. Folding only
    ever produces a candidate — checkAuxFetchUrl still gates
    https/public/no-credentials, and http:// stays refused. */
export function auxUrlText98(v: unknown, what: string): string | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) {
    if (v.length === 1) return auxUrlText98(v[0], what);
    return auxBad98(`${what} must be a single URL string`);
  }
  if (typeof v !== "string") return auxBad98(`${what} must be a URL string`);
  let t = stripAux98(v).trim();
  const md = /^\[[^\]]*\]\(([^()\s]+)\)$/.exec(t);
  if (md) t = md[1]!;
  else if (/^<[^<>\s]+>$/.test(t)) t = t.slice(1, -1);
  else if (/^"[^"\s]+"$/.test(t) || /^'[^'\s]+'$/.test(t) || /^`[^`\s]+`$/.test(t)) t = t.slice(1, -1);
  if (/[：／]/.test(t)) t = t.normalize("NFKC");
  t = t.replace(/[。，、；：！？]+$/, "");
  while (/[)\]}]$/.test(t)) {
    const closer = t[t.length - 1]!;
    const opener = closer === ")" ? "(" : closer === "]" ? "[" : "{";
    if (t.split(closer).length - 1 <= t.split(opener).length - 1) break;
    t = t.slice(0, -1);
  }
  if (t && !/^[a-z][a-z0-9+.-]*:/i.test(t) && !t.startsWith("//")
      && /^[^\s/?#]+\.[^\s/?#]+(?:[/?#]\S*)?$/.test(t))
    t = `https://${t}`;
  return t ? t : undefined;
}
export const auxProp98 = (description: string): JsonSchema => ({ description });
export const AUX_URL_FIELDS98 = ["url", "link", "href", "page", "address", "target", "uri"];
/* loop99: research_report/social_brief submission surface (the twin
   citation gates; social_scan in aux-social shares the query/platform
   discipline). Baseline probe (loop98 dist, real ledgers + guard in
   tmp, fake adapters, zero network): title/body aliases name/heading/
   content/body/text were dropped ("needs a title and a markdown
   body"); unknown format:"pdf"/path:"../../evil.md"/citations:[1]
   were silently ignored and the report saved anyway, so the model
   believed a PDF/path/citation list had been honoured; a 400-char
   title silently truncated to 300; markdown as an array of sections
   refused; fullwidth ［１］ and spaced [ 1 ] citations were reported
   as "cites no pinned source at all"; dual title/name with different
   values silently took one. Aliases fold, format markdown/md is a
   no-op and any other format refuses by name, unknown/conflicting
   fields refuse before any write, title cap refuses instead of
   truncating, citation copy-shapes fold to [n] before validation.
   Ordinary canonical calls return identical text/details/files.
   Helper lives here (the aux base) — aux-search/aux-social import
   it, one copy only. */
export const AUX_TITLE_FIELDS99 = ["title", "name", "heading", "headline", "subject"];
export const AUX_BODY_FIELDS99 = ["markdown", "body", "content", "text", "report", "brief", "md"];
export function auxReport99(
  tool: string, args: Record<string, unknown>,
): { title: string; markdown: string } {
  auxUnknown98(tool, args, [...AUX_TITLE_FIELDS99, ...AUX_BODY_FIELDS99, "format"], {
    path: "the save path is chosen by the system under the workspace; a path field is not accepted",
    filename: "the save path is chosen by the system under the workspace; a filename field is not accepted",
    fileName: "the save path is chosen by the system under the workspace; a filename field is not accepted",
    output: "the save path is chosen by the system under the workspace; an output field is not accepted",
    saveTo: "the save path is chosen by the system under the workspace; a saveTo field is not accepted",
    citations: "cite inline in the markdown as [n]; a separate citations field is not read",
    sources: "cite inline in the markdown as [n]; the references section is generated from the pin ledger",
    references: "the references section is generated from the pin ledger; do not supply one",
    append: "each submission saves its own hashed file; append is not supported",
    overwrite: "each submission saves its own hashed file; overwrite is not supported",
  });
  const formatRaw = args.format;
  if (formatRaw !== undefined && formatRaw !== null && formatRaw !== "") {
    const format = typeof formatRaw === "string" ? formatRaw.normalize("NFKC").trim().toLowerCase() : "";
    if (format !== "markdown" && format !== "md")
      auxBad98(`${tool} format ${JSON.stringify(formatRaw)} is not supported — only markdown is saved; resubmit the body as markdown`);
  }
  const titleText = auxText98(auxAlias98(args, AUX_TITLE_FIELDS99, "title"), `${tool} title`) ?? "";
  const title = cleanAuxLine82(titleText, 10000);
  if (title.length > 300)
    auxBad98(`${tool} title is too long (${title.length} chars, max 300); shorten it — long titles are refused, not truncated`);
  const bodyRaw = auxAlias98(args, AUX_BODY_FIELDS99, "markdown");
  let markdown: string | null = null;
  if (typeof bodyRaw === "string") markdown = bodyRaw;
  else if (Array.isArray(bodyRaw)) {
    if (bodyRaw.some((part) => typeof part !== "string"))
      auxBad98(`${tool} markdown must be a string or an array of section strings`);
    markdown = (bodyRaw as string[]).join("\n\n");
  } else if (bodyRaw !== undefined)
    auxBad98(`${tool} markdown must be a string or an array of section strings`);
  if (!title || !markdown || !markdown.trim())
    throw new ToolError("bad-args", `${tool} needs a title and a markdown body`);
  /* loop99: citation copy-shapes — fullwidth ［１］/【1】, fullwidth
     digits [１] and spaced [ 1 ] fold to [n] so the ledger judges
     the citation the model meant, not "no citation at all". */
  markdown = markdown
    .replace(/[［【]\s*([0-9０-９]+)\s*[］】]/g, (_m, n: string) => `[${n.normalize("NFKC")}]`)
    .replace(/\[([０-９]+)\]/g, (_m, n: string) => `[${n.normalize("NFKC")}]`)
    .replace(/\[\s+(\d+)\s*\]|\[\s*(\d+)\s+\]/g, (_m, a: string, b: string) => `[${a ?? b}]`);
  return { title, markdown };
}


/* D53: aux 卫生三件收口本底座（原 aux-search/aux-social 各一份）：
   结果 URL 清洗与落盘 slug 与上方 decodeAuxEntities82 同批归一，
   消费者以原名别名 import、调用点零改（slug 兜底词参数化）。
   内部接缝，不进 tools/index 公共面（同 cleanAuxLine82 口径）。 */
/** loop82: credential/javascript/space/newline URLs and unbounded
 * result URLs never reach the model verbatim; http(s) only. */
export function cleanAuxUrl82(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(v)) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || !url.hostname) return null;
    return url.toString();
  } catch {
    return null;
  }
}
/** 落盘 slug：小写、非 [a-z0-9 CJK] 折叠为 -、去首尾 -、截 40；空回兜底词。 */
export function auxSlug82(title: string, fallback: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || fallback;
}

/* D90: research_report/social_brief 提交执行器双副本收口本底座
   （auxReport99 同家、两消费者本已 import 本模块、本模块已持
   createHash/fs/path/WorkspaceError/isHostedUserId，零新边，两面
   各卸 workspace/hosted-ticket 运行时边）。差异全参数化进 spec
   （工具名/未活跃码与文案/三拒文案/目录/slug 兜底/回执三行/台账
   三口/参考文献节），判定序/错误码/落盘形逐字同原。ledger/guard
   为访问器，求值点与原同（托管闸后读 deps、原 try 内解析 guard）；
   台账方法经绑定箭头调用，this 不变。内部接缝，不进公共面。 */
export interface AuxLedgerSubmitSpec<Pin> {
  tool: string;
  notActiveCode: string;
  notActiveMessage: string;
  noSourcesMessage: string;
  badCitationsMessage: (badCitations: number[], pinCount: number) => string;
  citationMissingMessage: string;
  dir: string;
  slugFallback: string;
  savedLines: (savedPath: string, pinCount: number) => string[];
  ledger: () => {
    validate: (sessionId: string, markdown: string) =>
      { badCitations: number[]; citationCount: number; pinCount: number } | undefined;
    pinsOf: (sessionId: string) => readonly Pin[];
    noteSaved: (sessionId: string, path: string) => void;
  } | undefined;
  guard: (context: ToolCallContext) => WorkspaceGuard | undefined;
  referencesSection: (pins: readonly Pin[]) => string;
}
export function auxLedgerSubmitExecutor<Pin>(spec: AuxLedgerSubmitSpec<Pin>): ToolExecutor {
  return async (args, context) => {
    if (isHostedUserId(context.actor?.userId)) {
      // 与分级闸同形态：只说不存在，不泄露装配构成。
      throw new ToolError("not-found", "tool not available in this context");
    }
    const ledger = spec.ledger();
    /* loop82/99 提交纪律承 auxReport99（别名折叠/未知字段明拒/
       标题上限/引用形折叠，见该核注）；此处只剩长度闸与台账判定。 */
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new ToolError("bad-args", `${spec.tool} needs a title and a markdown body`);
    }
    const { title, markdown } = auxReport99(spec.tool, args);
    if (markdown.length > 200_000) {
      throw new ToolError("bad-args", `${spec.tool} markdown is too large (max 200000 characters)`);
    }
    const verdict = ledger?.validate(context.sessionId, markdown);
    if (!ledger || !verdict) {
      throw new ToolError(spec.notActiveCode, spec.notActiveMessage);
    }
    if (verdict.pinCount === 0) {
      throw new ToolError("no-sources", spec.noSourcesMessage);
    }
    if (verdict.badCitations.length) {
      throw new ToolError(
        "citation-unpinned",
        spec.badCitationsMessage(verdict.badCitations, verdict.pinCount),
      );
    }
    if (verdict.citationCount === 0) {
      throw new ToolError("citation-missing", spec.citationMissingMessage);
    }
    let guard: WorkspaceGuard | undefined;
    try {
      guard = spec.guard(context);
    } catch (error) {
      throw new ToolError("io-error", cleanAuxLine82(errorMessage(error), 300));
    }
    if (!guard) {
      throw new ToolError(
        "workspace-unavailable",
        `${spec.tool} cannot save in this assembly (no workspace guard configured)`,
      );
    }
    const pins = ledger.pinsOf(context.sessionId);
    const content = `${trimEnd(markdown)}\n${spec.referencesSection(pins)}`;
    const day = nowIso() /* D189 */.slice(0, 10).replace(/-/g, "");
    const hash = createHash("sha256").update(content).digest("hex").slice(0, 6);
    const relPath = `${spec.dir}/${day}-${auxSlug82(title, spec.slugFallback)}-${hash}.md`;
    let savedPath: string;
    try {
      const abs = guard.resolveWrite(relPath);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content, "utf8");
      savedPath = guard.relative(abs);
    } catch (error) {
      if (error instanceof WorkspaceError) throw new ToolError(error.code, error.message);
      throw new ToolError("io-error", errorMessage(error));
    }
    ledger.noteSaved(context.sessionId, savedPath);
    return {
      text: spec.savedLines(savedPath, pins.length).join("\n"),
      details: { savedPath, pins: pins.length, citations: verdict.citationCount },
    };
  };
}

export interface AuxPageContent {
  title: string | null;
  description: string | null;
  image: string | null;
  /** 抽出的正文纯文本（已截断时 textTruncated 为 true）。 */
  text: string;
  textTruncated: boolean;
}

/**
 * HTML → 正文纯文本（纯函数）：去脚本/样式/模板噪音，优先
 * <article>、次 <main>、再次整页；块级边界转行，实体解码，行级
 * 清洗后按 AUX_TEXT_MAX_CHARS 截断并标旗。无标签的纯文本输入
 * 原样作正文（text/plain 页面）。
 */
export function extractAuxPageContent(html: string, pageUrl: string): AuxPageContent {
  const raw = stringOrEmpty(html);
  const og = parseOgPreview(raw, pageUrl);
  let work = raw
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|iframe|svg|object|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    /* loop82: an unclosed <script> swallows the rest of the page in
       HTML — its text used to leak into the extracted body. */
    .replace(/<(script|style|noscript|template|iframe|svg|object|embed)\b[^>]*>[\s\S]*$/i, " ")
    .replace(/<(script|style|noscript|template|iframe|svg|object|embed)\b[^>]*\/?>/gi, " ");
  /* loop82: first-open to last-close, so a nested <article> no longer
     truncates the outer article's tail. */
  const regionBetween82 = (tag: string): string | null => {
    const open = newRegExp(`<${tag}\\b[^>]*>`, "i").exec(work);
    if (!open) return null;
    const closeRe = newRegExp(`</${tag}\\s*>`, "gi");
    let last: RegExpExecArray | null = null;
    for (let m = closeRe.exec(work); m; m = closeRe.exec(work)) last = m;
    if (!last || last.index <= open.index) return null;
    return work.slice(open.index + open[0].length, last.index);
  };
  const region =
    regionBetween82("article") ??
    regionBetween82("main") ??
    regionBetween82("body") ??
    work;
  work = region
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|main|li|tr|h[1-6]|blockquote|pre|table|ul|ol|header|footer|figure|figcaption)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const lines = decodeAuxEntities82(work)
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .filter((line) => line.length > 0);
  let text = lines.join("\n");
  let textTruncated = false;
  if (text.length > AUX_TEXT_MAX_CHARS) {
    text = text.slice(0, AUX_TEXT_MAX_CHARS);
    /* loop82: do not leave a lone high surrogate at the cut. */
    const lastCode = text.charCodeAt(text.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) text = text.slice(0, -1);
    textTruncated = true;
  }
  return { title: og.title, description: og.description, image: og.image, text, textTruncated };
}

/* ================= 取页注入面与生产 fetcher ================= */

export interface AuxFetchedPage {
  status: number;
  html: string;
  /** 跟随重定向后的最终 URL。 */
  finalUrl: string;
  /** 重定向链（含起点与终点，长度≥1）。 */
  redirectChain: readonly string[];
  contentType: string | null;
  /** 实际读到的正文字节数（截断前以已读计）。 */
  bytes: number;
  /** 正文在 maxBytes 处被截断。 */
  truncated: boolean;
}

export type AuxPageFetcher = (
  url: string,
  options: { timeoutMs: number; maxBytes: number },
) => Promise<AuxFetchedPage>;

export const AUX_FETCH_DEFAULT_TIMEOUT_MS = 15_000;
export const AUX_FETCH_MAX_TIMEOUT_MS = 60_000;
export const AUX_FETCH_DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
export const AUX_FETCH_MAX_BYTES = 8 * 1024 * 1024;
export const AUX_FETCH_MAX_REDIRECTS = 5;

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/**
 * 生产取页实现（osint 探测 fetch 先例）：手动跟随重定向（上限
 * AUX_FETCH_MAX_REDIRECTS 跳），每一跳先过 checkAuxFetchUrl 再
 * 发请求；总超时预算 timeoutMs（逐跳扣减），正文流式读到
 * maxBytes 截断。绝不带任何凭据/Cookie。
 */
export function createFetchAuxPageFetcher(
  options: {
    /**
     * 出网足迹钩子（W2-26）：每一跳在自家 SSRF 校验出结果后、真
     * fetch 之前发一条记录（只含规范化 host 与结果）。钩子抛错不
     * 许改变校验/取页语义（吞掉）。装配只给生产 fetcher 接线，测
     * 试假 fetcher 不入账（无真实出网）。
     */
    onEgress?: (info: {
      host: string;
      outcome: "allowed" | "denied";
      via: "aux-ssrf-check";
    }) => void;
  } = {},
): AuxPageFetcher {
  const noteEgress = (rawUrl: string, outcome: "allowed" | "denied"): void => {
    if (!options.onEgress) return;
    try {
      options.onEgress({ host: normalizeEgressHost(rawUrl), outcome, via: "aux-ssrf-check" });
    } catch {
      // 足迹面抛错不许反噬取页语义。
    }
  };
  return async (url, fetchOptions) => {
    const timeoutMs = clampAuxOption82(fetchOptions?.timeoutMs, AUX_FETCH_DEFAULT_TIMEOUT_MS, AUX_FETCH_MAX_TIMEOUT_MS);
    const maxBytes = clampAuxOption82(fetchOptions?.maxBytes, AUX_FETCH_DEFAULT_MAX_BYTES, AUX_FETCH_MAX_BYTES);
    const deadline = Date.now() + timeoutMs;
    const chain: string[] = [url];
    let current = url;
    for (let hop = 0; ; hop++) {
      const verdict = checkAuxFetchUrl(current);
      if (!verdict.ok) {
        noteEgress(current, "denied");
        throw new Error(`refused ${hop === 0 ? "target" : "redirect"}: ${verdict.reason}`);
      }
      noteEgress(current, "allowed");
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`fetch timed out after ${timeoutMs}ms`);
      const response = await fetchValue(current, {
        redirect: "manual",
        signal: abortSignalTimeout(remaining),
        headers: {
          "user-agent": "BotWork aux-fetch (single-page read)",
          accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
        },
      });
      const location = response.headers.get("location");
      if (REDIRECT_STATUSES.has(response.status) && location) {
        if (hop >= AUX_FETCH_MAX_REDIRECTS) {
          throw new Error(`too many redirects (>${AUX_FETCH_MAX_REDIRECTS})`);
        }
        const next = newURL(location, current).toString();
        chain.push(next);
        current = next;
        continue;
      }
      const contentType = response.headers.get("content-type");
      let bytes = 0;
      let truncated = false;
      let html = "";
      if (response.body) {
        const reader = response.body.getReader();
        const decoder = newTextDecoder();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > maxBytes) {
              truncated = true;
              const excess = bytes - maxBytes;
              html += textDecoderDecodeStream(decoder, value.subarray(0, value.byteLength - excess), { stream: true });
              break;
            }
            html += textDecoderDecodeStream(decoder, value, { stream: true });
          }
        } finally {
          try {
            await reader.cancel();
          } catch {
            // 截断/读尽后的取消失败无妨：正文已到手。
          }
        }
        html += textDecoderDecode(decoder);
      } else {
        html = await responseText(response);
        bytes = html.length;
      }
      return { status: response.status, html, finalUrl: current, redirectChain: chain, contentType, bytes, truncated };
    }
  };
}

/* ================= 治理分级（托管划线） ================= */

/** aux 工具能力级：read-single＝单件读；batch＝批量（A4 落地）；credential＝登录态 Cookie（A5 落地）；external-exec＝媒体下载执行（2026-11-20 机主令落地 video_parse，托管开放，见分级表注）。 */
export type AuxToolGrade = "read-single" | "batch" | "credential" | "external-exec";

/* loop82: frozen — any caller could rewrite a grade and poison the
   hosted gate for every later call (same class as loop81 aux table). */
export const AUX_TOOL_GRADES: Readonly<Record<string, AuxToolGrade>> = objectFreeze({
  web_fetch: "read-single",
  platform_coverage: "read-single",
  // A6（特色批八）：web_search 与 web_fetch 同为单件读——托管面
  // 开放（aux-search.ts 注册）；research_report 不入本表：它写
  // 工作区文件，其托管拒在执行器内以 not-found 单独把关（研究
  // 模式本体在协议层对托管关闭，见 server.ts）。
  web_search: "read-single",
  // A4（批四十七）：批量采集——设计 §一明示 F3 在托管面缺省不
  // 可见（共享单实例＋H-7 配额＋整批一次审批的语义只在本地轨成
  // 立），故归 batch 级，托管 actor 在执行器入口以 not-found 拒。
  batch_collect: "batch",
  // A3（批四十六）：video_info 只做元数据/字幕读取——设计 §一明示
  // F2 元数据/字幕读取在托管面开放，故归 read-single；它经沙箱调
  // 外部件不改变能力级（能力级划的是「能拿到什么」，不是实现
  // 手段）。媒体本体下载已按 2026-11-20 机主令另立 video_parse
  // （external-exec 级，托管开放，见下条）。
  video_info: "read-single",
  // 「解析视频」（2026-11-20 机主亲令）：媒体本体下载——external-exec
  // 级。设计 §一原划线「下载级工具托管不可见」被本令取代：TG/网站
  // 托管面正是本工具的主面（用户在对话里发分享链接、拿回视频本
  // 体），故 external-exec 级对托管开放（auxGradeAllows 同步改）。
  // 本级目前只有 video_parse 一个成员；未来新增 external-exec 级
  // 工具须先复核这条托管开放口径再注册，不许搭便车自动获得托管面。
  video_parse: "external-exec",
  // A5（批四十八）：F4 登录态 Cookie 获取（video_info_with_cookies，
  // aux-cookies.ts 注册）——credential 级：Cookie 是用户本机凭证，
  // 托管面不可见、执行器入口 not-found 拒（设计 §一/§二 F4）；本地
  // 轨逐次单独审批、neverPromote 凭据类不晋升，双轨不降档。
  video_info_with_cookies: "credential",
  // W2-27（社会信号研究）：social_scan 是跨平台批量读——归 batch
  // 级，托管 actor 入口 not-found 拒（社会模式本体另在协议层对
  // 托管关闭，双保险）；social_brief 不入本表：它写工作区文件，
  // 托管拒在执行器内单独把关（与 research_report 同例）。
  social_scan: "batch",
});

/**
 * 分级判定（纯函数）：本地 actor 全级开放；托管 actor 许
 * read-single 与 external-exec 两级——external-exec 的托管开放是
 * 2026-11-20 机主令对 video_parse 的定向口径（见分级表注），
 * batch/credential 两级对托管仍恒拒。
 */
export function auxGradeAllows(grade: AuxToolGrade, actor?: ActorRef): boolean {
  if (!isHostedUserId(actor?.userId)) return true;
  return grade === "read-single" || grade === "external-exec";
}

/** 工具名 → 该 actor 是否可用；非 aux 工具不在本模块管辖（恒 true）。 */
export function auxToolAllowedForActor(toolName: string, actor?: ActorRef): boolean {
  /* loop82: own-property only — "constructor"/"toString" used to read
     inherited members as a grade and deny non-aux tools for hosted. */
  if (typeof toolName !== "string" || !hasOwn(AUX_TOOL_GRADES, toolName)) return true;
  return auxGradeAllows(AUX_TOOL_GRADES[toolName]!, actor);
}

function assertAuxVisible(toolName: string, context: ToolCallContext): void {
  if (!auxToolAllowedForActor(toolName, context.actor)) {
    // 与 faces 越级 404 同形态：只说不存在，不泄露装配构成。
    throw new ToolError("not-found", "tool not available in this context");
  }
}

/* ================= 单件获取共享实现（web_fetch 与 A4 批量共用） ================= */

export interface AuxSinglePageResult {
  /** 归一后的请求 URL。 */
  normalized: string;
  fetched: AuxFetchedPage;
  content: AuxPageContent;
  entry: AuxPlatformEntry | null;
  coverage: AuxPlatformCoverage | null;
  /** 终点 URL（已复验通过）的解析形。 */
  finalUrl: URL;
}

/**
 * F1 单件获取全链（安全关→fetcher 在场→归一→取页→终点复验→
 * 状态/类型关→正文抽取）：web_fetch 与 batch_collect 的网页件共
 * 用此一份实现，安全口径不许有第二份。失败一律 ToolError 响亮
 * 抛（调用方决定单件呈现还是整批回执的一行）。
 */
export async function fetchAuxSinglePage(
  deps: { fetchPage?: AuxPageFetcher; timeoutMs?: number; maxBytes?: number },
  rawUrl: string,
): Promise<AuxSinglePageResult> {
  const timeoutMs = clampAuxOption82(deps.timeoutMs, AUX_FETCH_DEFAULT_TIMEOUT_MS, AUX_FETCH_MAX_TIMEOUT_MS);
  const maxBytes = clampAuxOption82(deps.maxBytes, AUX_FETCH_DEFAULT_MAX_BYTES, AUX_FETCH_MAX_BYTES);
  const verdict = checkAuxFetchUrl(rawUrl);
  if (!verdict.ok) throw new ToolError(verdict.code, `refused the URL: ${verdict.reason}`);
  if (!deps.fetchPage) {
    throw new ToolError(
      "fetcher-unavailable",
      "page fetching is not available in this assembly (no page fetcher configured)",
    );
  }
  const normalized = normalizeAuxUrl(rawUrl);
  let fetched: AuxFetchedPage;
  try {
    fetched = await deps.fetchPage(normalized, { timeoutMs, maxBytes });
  } catch (error) {
    throw new ToolError("fetch-failed", `could not fetch ${normalized}: ${errorMessage(error)}`);
  }
  /* loop82: the injected fetcher's shape is not trusted either —
     null/NaN-status/string-status/3xx-without-location/object
     contentType used to crash untyped or pass as a page. */
  if (!fetched || typeof fetched !== "object" || typeof fetched.html !== "string" || typeof fetched.finalUrl !== "string") {
    throw new ToolError("fetch-failed", "page fetcher returned a malformed result");
  }
  // 终点复验：重定向把目标带出公网 https 时，fetcher 的逐跳校验
  // 之外再挡一道（注入的 fetcher 实现不可全信）。
  const finalVerdict = checkAuxFetchUrl(fetched.finalUrl);
  if (!finalVerdict.ok) {
    throw new ToolError(finalVerdict.code, `refused the redirect target: ${finalVerdict.reason}`);
  }
  if (typeof fetched.status !== "number" || !Number.isFinite(fetched.status)) {
    throw new ToolError("fetch-failed", `page fetcher returned a malformed status from ${finalVerdict.url.hostname}`);
  }
  if (fetched.status < 200 || fetched.status >= 300) {
    throw new ToolError("fetch-failed", `HTTP ${Math.floor(fetched.status)} from ${finalVerdict.url.hostname}`);
  }
  if (fetched.contentType !== null && fetched.contentType !== undefined && typeof fetched.contentType !== "string") {
    throw new ToolError("not-html", "only HTML/text/JSON pages can be read (malformed content type)");
  }
  const mediaType82 = (fetched.contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (
    mediaType82 &&
    !["text/html", "application/xhtml+xml", "text/plain", "application/json"].includes(mediaType82) &&
    !mediaType82.endsWith("+json")
  ) {
    throw new ToolError("not-html", `only HTML/text/JSON pages can be read (got ${cleanAuxLine82(fetched.contentType, 120)})`);
  }
  const cleanFetched82: AuxFetchedPage = {
    ...fetched,
    redirectChain: Array.isArray(fetched.redirectChain)
      ? fetched.redirectChain.filter((u): u is string => typeof u === "string").slice(0, AUX_FETCH_MAX_REDIRECTS + 1)
      : [fetched.finalUrl],
    bytes: typeof fetched.bytes === "number" && Number.isFinite(fetched.bytes) && fetched.bytes >= 0 ? Math.floor(fetched.bytes) : 0,
    truncated: fetched.truncated === true,
  };
  const content = extractAuxPageContent(cleanFetched82.html, cleanFetched82.finalUrl);
  const entry = identifyAuxPlatform(cleanFetched82.finalUrl);
  const coverage = entry ? auxPlatformCoverage(entry) : null;
  return { normalized, fetched: cleanFetched82, content, entry, coverage, finalUrl: finalVerdict.url };
}

/**
 * 抽取产物落盘（web_fetch save 与 batch_collect 共用同一命名与
 * 头部）：落 actor 工作区 `aux/<平台id或域名>-<url哈希10位>.md`，
 * 经 guard.resolveWrite 校验。返回工作区相对路径。
 */
export function saveAuxPageArtifact(
  guard: WorkspaceGuard,
  input: {
    normalized: string;
    finalUrl: string;
    entry: AuxPlatformEntry | null;
    content: AuxPageContent;
  },
): string {
  const hostSlug = (() => {
    try {
      return stripWwwPrefix(new URL(input.finalUrl).hostname).split(".")[0] ?? "page";
    } catch {
      return "page";
    }
  })();
  /* loop82: slug can collapse to "" / "--" and header fields could
     forge extra header lines via embedded newlines. */
  const slug = (input.entry?.id ?? hostSlug).replace(/[^a-z0-9-]+/gi, "-").replace(/^-+|-+$/g, "") || "page";
  const hash = createHash("sha256").update(String(input.finalUrl ?? "")).digest("hex").slice(0, 10);
  const relPath = `aux/${slug}-${hash}.md`;
  const header = [
    `Source: ${cleanAuxLine82(input.normalized, 2048)}`,
    `Final URL: ${cleanAuxLine82(input.finalUrl, 2048)}`,
    `Platform: ${input.entry ? `${cleanAuxLine82(input.entry.labelZh, 80)} (${cleanAuxLine82(input.entry.labelEn, 80)})` : "(unknown)"}`,
    `Title: ${cleanAuxLine82(input.content.title, 300) || "(none)"}`,
    "",
  ].join("\n");
  try {
    const abs = guard.resolveWrite(relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, `${header}\n${input.content.text}\n`, "utf8");
    return guard.relative(abs);
  } catch (error) {
    if (error instanceof WorkspaceError) throw new ToolError(error.code, error.message);
    throw new ToolError("io-error", errorMessage(error));
  }
}

/* ================= 工具注册 ================= */

export interface AuxToolDeps {
  /** 取页注入（装配提供）；未注入时 web_fetch 响亮报 fetcher-unavailable（og_preview 先例）。 */
  fetchPage?: AuxPageFetcher;
  /** 产物落盘守卫；save=true 时用，缺省用 guardFor 解析、再缺省不可用。 */
  guard?: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
  /** 单次取页的超时/字节上限（装配可收紧，不许越过硬顶）。 */
  timeoutMs?: number;
  maxBytes?: number;
  /**
   * 研究台账（T-84 特色批八，可选）：在场时 web_fetch 执行器在
   * 研究模式下过取证闸（触顶响亮拒）并在真抓成功后钉源、回执
   * 尾加一行 pin 序号；无活跃研究时台账恒 plain/undefined，本
   * 工具行为逐字不变。批量采集（aux-batch）不经本执行器、不
   * 钉源——研究取证只认单件 web_fetch。
   */
  researchLedger?: import("../runtime/research.js").ResearchLedger;
}

function coverageView(entry: AuxPlatformEntry): AuxPlatformCoverage & { tableVersion: string } {
  return { ...auxPlatformCoverage(entry), tableVersion: AUX_PLATFORM_TABLE_VERSION };
}

function platformLine(coverage: AuxPlatformCoverage): string {
  const { entry } = coverage;
  const base = `Platform: ${entry.labelZh} (${entry.labelEn}) — ${entry.kind}`;
  const head = coverage.extractorCovered
    ? `${base}; video extractor (yt-dlp): covered`
    : `${base}; video extractor (yt-dlp): NOT covered — ${coverage.gapNote ?? "registered gap"}`;
  // A3 实测回填（批四十六）：测过的平台如实带状态，未测不许默认可用。
  if (coverage.extractorCovered && coverage.availability.status !== "untested") {
    return `${head}; live sample ${coverage.availability.checkedAt ?? ""}: ${coverage.availability.status} — ${coverage.availability.note}`;
  }
  return head;
}

export function summarizeAuxCoverage(coverage: AuxPlatformCoverage): string {
  return platformLine(coverage);
}

/* loop333 多平台读取可用性（agent-scan 四.7 Agent-Reach 式
   多平台读取的可用性面）：platform_coverage 此前只给模型一
   行覆盖事实，用户气泡无卡、模型还要自己拼「到底能不能读、
   走哪条路、要不要登录、实测多旧」。本函数把覆盖表事实
   确定性合成读路判定：verdict 六态+generic、可用路线（既有
   工具名）、实测日期与陈旧标记（>45 天明示可能已变，不把
   旧实测讲成当前保证）。只读本地表、零网络、永不索要
   cookie/密码；blocked 明示请用户贴文本/截图。 */
export type PlatformReadVerdict333 =
  | "ok" | "blocked" | "gap" | "untested"
  | "failed" | "unreachable" | "generic";
export interface PlatformRead333 {
  v: 1;
  verdict: PlatformReadVerdict333;
  platformId: string | null;
  label: string;
  kind: string | null;
  checkedAt: string | null;
  stale: boolean;
  tableAsOf: string;
  routes: string[];
  note: string;
}
const SECRET_SHAPE333 =
  /(sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|AKIA[A-Z0-9]{12,}|xox[bap]-[A-Za-z0-9-]{8,}|AIza[A-Za-z0-9_-]{8,})/;
export function platformReadVerdict333(
  coverage: AuxPlatformCoverage | null,
  nowMs: number = Date.now(),
): PlatformRead333 {
  const base = { v: 1 as const, tableAsOf: AUX_PLATFORM_TABLE_AS_OF };
  if (!coverage) {
    return { ...base, verdict: "generic", platformId: null, label: "",
      kind: null, checkedAt: null, stale: false, routes: ["web_fetch"],
      note: "not in the platform table; try reading it as a normal " +
        "public web page with web_fetch — a login wall may still block it" };
  }
  const { entry } = coverage;
  let label = cleanAuxLine82(
    `${entry.labelZh ?? ""} (${entry.labelEn ?? ""})`, 80);
  if (SECRET_SHAPE333.test(label)) label = "";
  const checkedAt = coverage.availability.checkedAt ?? null;
  const checkedMs = checkedAt ? Date.parse(checkedAt) : NaN;
  const stale = Number.isFinite(checkedMs)
    && nowMs - checkedMs > 45 * 864e5;
  const common = { ...base,
    platformId: typeof entry.id === "string" ? entry.id : null,
    label, kind: typeof entry.kind === "string" ? entry.kind : null,
    checkedAt, stale };
  if (!coverage.extractorCovered) {
    return { ...common, verdict: "gap", routes: ["web_fetch"],
      note: "no video extractor for this platform (registered gap); " +
        "web_fetch may still read a public page's text, and a login " +
        "wall may block even that — never ask for cookies or passwords" };
  }
  const mediaRoutes = entry.kind === "mixed"
    ? ["web_fetch", "video_info"]
    : entry.kind === "audio" || entry.kind === "live"
      ? ["video_info"]
      : ["video_info", "video_parse"];
  switch (coverage.availability.status) {
    case "ok":
      return { ...common, verdict: "ok", routes: mediaRoutes,
        note: "readable at the last sample check" +
          (stale ? "; that check is over 45 days old and the platform " +
            "may have changed — try it, but do not promise success" : "") };
    case "blocked":
      return { ...common, verdict: "blocked", routes: [],
        note: "anonymous reading is login-walled at the last check; " +
          "do not ask for cookies or passwords — ask the user to " +
          "paste the text or share a screenshot instead" };
    case "extractor-failed":
      return { ...common, verdict: "failed",
        routes: ["web_fetch", "video_info"],
        note: "extraction failed at the last sample check; a plain " +
          "page read may still work, success is not guaranteed" };
    case "unreachable":
      return { ...common, verdict: "unreachable",
        routes: ["web_fetch", "video_info"],
        note: "unreachable from the probe egress at the last check " +
          "(that describes the egress, not the platform); worth one try" };
    default:
      return { ...common, verdict: "untested",
        routes: ["web_fetch", "video_info"],
        note: "extractor exists but was never sample-tested; reading " +
          "is not guaranteed — try it and report honestly" };
  }
}
function platformReadLine333(r: PlatformRead333): string {
  const routes = r.routes.length ? r.routes.join(" / ") : "none anonymous";
  const checked = r.checkedAt
    ? `; checked ${r.checkedAt}${r.stale ? " (stale)" : ""}` : "";
  return `Read verdict: ${r.verdict} — routes: ${routes}${checked}. ${r.note}.`;
}

/* loop335 浏览器双通道选择判定（agent-scan 三.8/四.7 入口层：
   文本直读与真浏览器是两条通道，此前全靠模型猜——公开页也开
   真浏览器是慢与贵，要登录/点击/填表的页硬走 web_fetch 是
   读到登录墙再失败一轮，付款/验证码类更不该由模型闷头走）。
   本函数把 URL 形状+任务说法+平台覆盖表事实确定性合成通道
   判定：text 直读够 / browser 需真浏览器操作 / ask 先问用户
   （付款/凭据/验证码/不可逆提交，用户接管那一步）/ blocked
   两条路都走不了（非 https/私有/带凭据 URL，不许拿真浏览器
   绕过直读的安全关）。只判不走：零网络、零打开，note 明示
   下一步与边界；判定不保证目标页当下可达。 */
export type BrowserChannelVerdict335 =
  | "text" | "browser" | "ask" | "blocked";
export interface BrowserChannel335 {
  v: 1;
  verdict: BrowserChannelVerdict335;
  host: string;
  routes: string[];
  reasons: string[];
  note: string;
}
const CHANNEL_ASK335 =
  /付款|支付|结账|下单|购买|买下来|转账|验证码|短信码|密码|扫码(?:登录|登陆|支付)|注销账号|删除账号|\bpay\b|payment|checkout|purchase|buy it|password|captcha|verification code|one-time code|delete (?:my )?account/i;
const CHANNEL_BROWSER335 =
  /登录|登陆|点击|点一下|点开|填写|填表|表单|提交|上传|滚动|往下翻|截图|勾选|预约|订票|订座|帮我点|\bclick\b|\bfill\b|\bsubmit\b|\bform\b|\bupload\b|\bscroll\b|screenshot|log ?in|sign ?in|\bbook\b/i;
const CHANNEL_TEXT335 =
  /读一下|看看内容|总结|提取|摘录|\bread\b|summar|extract|what does/i;
const CHANNEL_ASK_PATH335 =
  /(?:^|\/)(?:checkout|payment|pay|billing)(?:\/|$)/i;
const CHANNEL_BROWSER_PATH335 =
  /(?:^|\/)(?:login|signin|sign-in|account|dashboard|settings|cart)(?:\/|$)/i;
export function browserChannelVerdict335(
  input: { url?: string | null; intent?: string | null } = {},
): BrowserChannel335 {
  const intent = typeof input.intent === "string"
    ? input.intent.normalize("NFKC").slice(0, 500) : "";
  const rawUrl = typeof input.url === "string" ? input.url.trim() : "";
  let host = "";
  let path = "";
  if (rawUrl) {
    const gate = checkAuxFetchUrl(rawUrl);
    if (!gate.ok) {
      return { v: 1, verdict: "blocked", host: "", routes: [],
        reasons: ["url-not-public"],
        note: `neither channel may take this target (${gate.reason}); ` +
          "do not drive the real browser around the direct-read " +
          "safety gate — ask the user for a public https link or " +
          "to paste the content. Verdict only, nothing was opened" };
    }
    host = cleanAuxLine82(gate.url.hostname, 120);
    if (SECRET_SHAPE333.test(host)) host = "";
    path = gate.url.pathname;
  }
  const reasons: string[] = [];
  if (CHANNEL_ASK335.test(intent)) reasons.push("intent-sensitive");
  if (path && CHANNEL_ASK_PATH335.test(path)) reasons.push("url-payment-path");
  if (reasons.length) {
    return { v: 1, verdict: "ask", host, routes: ["browser_takeover"],
      reasons,
      note: "payment, credential, verification-code or irreversible " +
        "steps are the user's: ask first and let the user take over " +
        "that step in the real browser; never type their password, " +
        "code or payment details yourself. Verdict only, nothing " +
        "was opened" };
  }
  if (CHANNEL_BROWSER335.test(intent)) reasons.push("intent-interact");
  if (path && CHANNEL_BROWSER_PATH335.test(path))
    reasons.push("url-login-or-account-path");
  if (rawUrl) {
    const entry = identifyAuxPlatform(rawUrl);
    if (entry && platformReadVerdict333(auxPlatformCoverage(entry))
      .verdict === "blocked")
      reasons.push("platform-login-walled");
  }
  if (reasons.length) {
    return { v: 1, verdict: "browser", host,
      routes: ["browser_navigate", "browser_observe", "browser_act"],
      reasons,
      note: "this needs the real browser (interaction, login state " +
        "or a login-walled platform); direct text reading would " +
        "hit a wall or miss the controls. If a login is needed, " +
        "the user logs in themselves — never ask for cookies or " +
        "passwords. Verdict only, nothing was opened" };
  }
  return { v: 1, verdict: "text", host, routes: ["web_fetch"],
    reasons: [CHANNEL_TEXT335.test(intent) ? "intent-read" : "public-read"],
    note: "a public page read is enough; fetch the text directly " +
      "instead of opening the real browser. If the fetch comes " +
      "back as a login wall, re-judge with channel:true before " +
      "retrying. Verdict only, nothing was fetched" };
}
function browserChannelLine335(r: BrowserChannel335): string {
  const routes = r.routes.length ? r.routes.join(" / ") : "none";
  return `Channel verdict: ${r.verdict} — routes: ${routes}` +
    `${r.host ? `; host: ${r.host}` : ""}` +
    `; reasons: ${r.reasons.join(", ")}. ${r.note}.`;
}

export function registerAuxTools(registry: ToolRegistry, deps: AuxToolDeps = {}): void {
  const timeoutMs = clampAuxOption82(deps.timeoutMs, AUX_FETCH_DEFAULT_TIMEOUT_MS, AUX_FETCH_MAX_TIMEOUT_MS);
  const maxBytes = clampAuxOption82(deps.maxBytes, AUX_FETCH_DEFAULT_MAX_BYTES, AUX_FETCH_MAX_BYTES);

  const webFetch: ToolExecutor = async (args, context) => {
    assertAuxVisible("web_fetch", context);
    /* loop82: args=null used to bare-TypeError. loop98: aliases fold
       (link/href/download), bool/number/fullwidth shapes fold,
       maxChars/timeout really apply, unknown fields refuse by name
       (headers/cookies are never accepted, format other than text
       is refused instead of silently returning plain text). */
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new ToolError("bad-args", "web_fetch needs a url");
    auxUnknown98("web_fetch", args, [
      ...AUX_URL_FIELDS98,
      "channel", "intent", "task",
      "save", "download", "store", "saveToWorkspace", "save_to_workspace", "persist",
      "maxChars", "max_chars", "maxLength", "max_length", "charLimit",
      "timeoutMs", "timeout_ms", "timeout", "timeoutSec", "timeoutSeconds", "timeout_seconds",
      "format",
    ], {
      headers: "headers/cookies are never accepted; only public pages without credentials can be read",
      cookie: "headers/cookies are never accepted; only public pages without credentials can be read",
      cookies: "headers/cookies are never accepted; only public pages without credentials can be read",
    });
    const rawUrl = auxUrlText98(auxAlias98(args, AUX_URL_FIELDS98, "url"), "web_fetch url");
    /* loop335 channel 判定形：channel:true 只判走哪条通道
       （直读/真浏览器/先问用户/两条都不行），零网络零打开；
       intent/task 说法只许随 channel 形出现，普通读形逐字
       不变。判定形与 save/maxChars/timeout/format 同给明拒，
       不许模型以为判完顺带读了页。 */
    const channel335 = auxBool98(
      auxAlias98(args, ["channel"], "channel"), "web_fetch channel") ?? false;
    const intent335 = auxText98(
      auxAlias98(args, ["intent", "task"], "intent"), "web_fetch intent");
    if (intent335 !== undefined && !channel335)
      auxBad98("web_fetch intent/task only applies with channel:true " +
        "(the channel-verdict form); a plain fetch ignores no field silently");
    if (channel335) {
      const clash335 = ["save", "download", "store", "saveToWorkspace",
        "save_to_workspace", "persist", "maxChars", "max_chars",
        "maxLength", "max_length", "charLimit", "timeoutMs",
        "timeout_ms", "timeout", "timeoutSec", "timeoutSeconds",
        "timeout_seconds", "format"]
        .filter((k) => args[k] !== undefined);
      if (clash335.length)
        auxBad98(`web_fetch channel:true is verdict-only and takes no ` +
          `${clash335.join(", ")}; judge first, then fetch or open ` +
          `the browser as the verdict says`);
      if (!rawUrl && intent335 === undefined)
        auxBad98("web_fetch channel:true needs a url, an intent, or both " +
          "to judge which channel fits");
      const verdict335 = browserChannelVerdict335(
        { url: rawUrl ?? null, intent: intent335 ?? null });
      return {
        text: browserChannelLine335(verdict335),
        details: { channel335: verdict335 },
      };
    }
    if (!rawUrl) throw new ToolError("bad-args", "web_fetch needs a url");
    const save98 = auxBool98(
      auxAlias98(args, ["save", "download", "store", "saveToWorkspace", "save_to_workspace", "persist"], "save"),
      "web_fetch save",
    ) ?? false;
    const maxChars98 = auxInt98(
      auxAlias98(args, ["maxChars", "max_chars", "maxLength", "max_length", "charLimit"], "maxChars"),
      "web_fetch maxChars", 100, AUX_TEXT_MAX_CHARS,
    );
    const timeoutMsArg98 = auxInt98(
      auxAlias98(args, ["timeoutMs", "timeout_ms"], "timeoutMs"),
      "web_fetch timeoutMs", 100, AUX_FETCH_MAX_TIMEOUT_MS,
    );
    const timeoutSecRaw98 = auxAlias98(
      args, ["timeout", "timeoutSec", "timeoutSeconds", "timeout_seconds"], "timeout",
    );
    let timeoutSecMs98: number | undefined;
    if (timeoutSecRaw98 !== undefined) {
      const sec = typeof timeoutSecRaw98 === "number" ? timeoutSecRaw98
        : typeof timeoutSecRaw98 === "string" && /^[+-]?\d+(?:\.\d+)?$/.test(timeoutSecRaw98.normalize("NFKC").trim())
          ? Number(timeoutSecRaw98.normalize("NFKC").trim()) : Number.NaN;
      if (!Number.isFinite(sec) || sec * 1000 < 100 || sec * 1000 > AUX_FETCH_MAX_TIMEOUT_MS)
        auxBad98(`web_fetch timeout must be between 0.1 and ${AUX_FETCH_MAX_TIMEOUT_MS / 1000} seconds (got ${String(timeoutSecRaw98)}); out-of-range values are refused, not clamped`);
      timeoutSecMs98 = Math.round(sec * 1000);
    }
    if (timeoutMsArg98 !== undefined && timeoutSecMs98 !== undefined && timeoutMsArg98 !== timeoutSecMs98)
      auxBad98(`conflicting timeoutMs ${timeoutMsArg98} and timeout ${timeoutSecMs98 / 1000}s; send one`);
    const timeoutReq98 = timeoutMsArg98 ?? timeoutSecMs98;
    const effectiveTimeout98 = timeoutReq98 === undefined ? timeoutMs : Math.min(timeoutReq98, timeoutMs);
    if (args.format !== undefined) {
      const format98 = typeof args.format === "string"
        ? args.format.normalize("NFKC").trim().toLowerCase() : "";
      if (!["text", "plain", "plaintext", "plain-text"].includes(format98))
        auxBad98(`web_fetch format ${JSON.stringify(String(args.format).slice(0, 40))} is not supported; only extracted plain text is returned (format: "text")`);
    }
    // 研究取证闸（特色批八）：触顶在取页动作发生前响亮拒绝。
    if (deps.researchLedger && deps.researchLedger.gateFetch(context.sessionId) === "capped") {
      throw new ToolError(
        "research-fetch-cap",
        `research fetch budget exhausted for this run (${deps.researchLedger.limits.maxFetches} fetches); wrap up the report with the sources already pinned`,
      );
    }
    // 单件获取全链走共享实现（与 batch_collect 网页件同一道安全关）。
    const { normalized, fetched, content, entry, coverage } = await fetchAuxSinglePage(
      { ...(deps.fetchPage ? { fetchPage: deps.fetchPage } : {}), timeoutMs: effectiveTimeout98, maxBytes },
      rawUrl,
    );

    const shownText98 = maxChars98 !== undefined && content.text.length > maxChars98
      ? content.text.slice(0, maxChars98) : content.text;
    const truncatedByMax98 = shownText98.length < content.text.length;
    let savedPath: string | undefined;
    if (save98) {
      const guard = deps.guardFor?.(context) ?? deps.guard;
      if (!guard) {
        throw new ToolError(
          "workspace-unavailable",
          "web_fetch cannot save in this assembly (no workspace guard configured)",
        );
      }
      savedPath = saveAuxPageArtifact(guard, {
        normalized,
        finalUrl: fetched.finalUrl,
        entry,
        content: { ...content, text: shownText98 },
      });
    }

    const lines = [`Fetched: ${fetched.finalUrl}`];
    if (fetched.redirectChain.length > 1) {
      lines.push(`Redirects: ${fetched.redirectChain.length - 1} (${fetched.redirectChain.join(" -> ")})`);
    }
    if (coverage) lines.push(platformLine(coverage));
    lines.push(`Title: ${content.title ?? "(none)"}`);
    if (content.description) lines.push(`Description: ${content.description}`);
    if (fetched.truncated) lines.push(`Note: page body was truncated at ${maxBytes} bytes while downloading.`);
    if (timeoutReq98 !== undefined && effectiveTimeout98 < timeoutReq98)
      lines.push(`Note: requested timeout ${timeoutReq98}ms exceeds this assembly's cap; fetched with ${effectiveTimeout98}ms.`);
    if (truncatedByMax98) lines.push(`Note: extracted text was truncated at ${maxChars98} characters (maxChars).`);
    else if (content.textTruncated) lines.push(`Note: extracted text was truncated at ${AUX_TEXT_MAX_CHARS} characters.`);
    if (savedPath) lines.push(`Saved to workspace: ${savedPath}`);
    // 研究钉源（特色批八）：真抓成功才成钉；序号行是模型唯一可
    // 信的引用编号来源。无活跃研究时 notePin 回 undefined，回
    // 执逐字不变。
    const pin = deps.researchLedger?.notePin(context.sessionId, {
      url: normalized,
      finalUrl: fetched.finalUrl,
      title: content.title,
      text: content.text,
    });
    if (pin) lines.push(`Research source pin: [${pin.index}] ${pin.finalUrl}`);
    lines.push("---", shownText98);
    return {
      text: lines.join("\n"),
      details: {
        url: normalized,
        finalUrl: fetched.finalUrl,
        redirectChain: fetched.redirectChain,
        status: fetched.status,
        contentType: fetched.contentType,
        bytes: fetched.bytes,
        pageTruncated: fetched.truncated,
        platform: coverage ? coverageView(coverage.entry) : null,
        title: content.title,
        description: content.description,
        image: content.image,
        textChars: shownText98.length,
        textTruncated: content.textTruncated || truncatedByMax98,
        ...(savedPath ? { savedPath } : {}),
      },
    };
  };
  registry.register(
    {
      name: "web_fetch",
      description:
        "Fetch one public https page and extract its readable text, title and description, identifying the platform when it is a known content platform. Only https public targets are allowed (no localhost/private addresses). Set save=true to also store the extracted text in the workspace under aux/. maxChars (100-20000) caps the returned text and timeout/timeoutMs caps the wait; aliases link/href/download are accepted and unknown fields are refused by name. For batches or video downloads use the dedicated tools instead — this tool reads one page per call. Channel-verdict form: when unsure whether a link or task needs direct reading or the real browser (要登录才能看/用浏览器打开/帮我点进去/open it in the browser), call with channel:true plus url and/or intent (the user's words) — it judges text vs browser vs ask-the-user-first (payment/password/code steps) vs blocked, opens and fetches nothing, and the verdict decides the next step.", /* loop335 */
      parameters: {
        type: "object",
        properties: {
          url: auxProp98("Absolute https URL of the page to read (aliases: link, href)"),
          link: auxProp98("Alias of url"), href: auxProp98("Alias of url"),
          page: auxProp98("Alias of url"), address: auxProp98("Alias of url"),
          target: auxProp98("Alias of url"), uri: auxProp98("Alias of url"),
          save: auxProp98("Also save the extracted text into the workspace (aux/) (alias: download)"),
          download: auxProp98("Alias of save"), store: auxProp98("Alias of save"),
          saveToWorkspace: auxProp98("Alias of save"),
          save_to_workspace: auxProp98("Alias of save"),
          persist: auxProp98("Alias of save"),
          maxChars: auxProp98("Cap returned text at this many characters (100-20000)"),
          max_chars: auxProp98("Alias of maxChars"),
          maxLength: auxProp98("Alias of maxChars"),
          max_length: auxProp98("Alias of maxChars"),
          charLimit: auxProp98("Alias of maxChars"),
          timeoutMs: auxProp98("Fetch timeout in milliseconds (100-60000)"),
          timeout_ms: auxProp98("Alias of timeoutMs"),
          timeout: auxProp98("Fetch timeout in seconds (0.1-60)"),
          timeoutSec: auxProp98("Alias of timeout"),
          timeoutSeconds: auxProp98("Alias of timeout"),
          timeout_seconds: auxProp98("Alias of timeout"),
          format: auxProp98('Only "text" is supported'),
          channel: auxProp98("true = judge direct-read vs real-browser vs ask-first vs blocked for url/intent; opens and fetches nothing"), /* loop335 */
          intent: auxProp98("With channel:true, the user's words for the task (alias: task)"), /* loop335 */
          task: auxProp98("Alias of intent"), /* loop335 */
        },
        required: [],
      },
      source: "builtin",
      // 分级修正（2026-11-21）：只读公共页面读取归 read 级免审批
      // （与同文件 platform_coverage 同口径）；save=true 的落盘是
      // 工作区守卫内的 aux/ 派生缓存，不构成对外副作用。原
      // external 级使每次读页必弹审批卡（见 aux-search 同批注）。
      riskClass: "read",
    },
    webFetch,
  );

  const platformCoverageTool: ToolExecutor = async (args, context) => {
    assertAuxVisible("platform_coverage", context);
    /* loop82: url:123 used to silently list the whole table; both
       url+platform silently ignored one; echoes were unbounded.
       loop98: name/query/site/link aliases used to list the whole
       table too — they fold now, unknown fields refuse by name,
       fullwidth platform names fold. No arguments still lists all. */
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new ToolError("bad-args", "platform_coverage arguments must be an object");
    auxUnknown98("platform_coverage", args, [
      ...AUX_URL_FIELDS98, "site",
      "platform", "name", "query", "platformName", "platform_name", "service", "app",
    ]);
    const urlRaw98 = auxAlias98(args, [...AUX_URL_FIELDS98, "site"], "url");
    if (urlRaw98 !== undefined && typeof urlRaw98 !== "string" && !Array.isArray(urlRaw98))
      throw new ToolError("bad-args", "platform_coverage url must be a string");
    const platformRaw98 = auxAlias98(
      args, ["platform", "name", "query", "platformName", "platform_name", "service", "app"], "platform",
    );
    if (platformRaw98 !== undefined && typeof platformRaw98 !== "string")
      throw new ToolError("bad-args", "platform_coverage platform must be a string");
    const url = auxUrlText98(urlRaw98, "platform_coverage url") ?? null;
    const query = auxText98(platformRaw98, "platform_coverage platform") ?? null;
    if (url && query) throw new ToolError("bad-args", "platform_coverage takes either url or platform, not both");
    if (url) {
      const entry = identifyAuxPlatform(url);
      if (!entry) {
        const read333 = platformReadVerdict333(null);
        return {
          text: `No platform match for ${cleanAuxLine82(url, 200)}. The built-in coverage table (${AUX_PLATFORM_TABLE_VERSION}, checked ${AUX_PLATFORM_TABLE_AS_OF}) only lists known content platforms; generic pages are still readable with web_fetch.\n${platformReadLine333(read333)}`,
          details: { matched: false, tableVersion: AUX_PLATFORM_TABLE_VERSION,
            platform333: read333 },
        };
      }
      const coverage = auxPlatformCoverage(entry);
      const read333 = platformReadVerdict333(coverage);
      return {
        text: `${platformLine(coverage)}\n${platformReadLine333(read333)}\nCoverage basis: ${AUX_PLATFORM_COVERAGE_BASIS}.`,
        details: { matched: true, ...coverageView(entry), platform333: read333 },
      };
    }
    if (query) {
      const entry = findAuxPlatform(query);
      if (!entry) {
        return {
          text: `No platform named like "${cleanAuxLine82(query, 120)}" in the coverage table (${AUX_PLATFORM_TABLE_VERSION}). Call platform_coverage with no arguments for the full table.`,
          details: { matched: false, tableVersion: AUX_PLATFORM_TABLE_VERSION },
        };
      }
      const coverage = auxPlatformCoverage(entry);
      const read333 = platformReadVerdict333(coverage);
      return {
        text: `${platformLine(coverage)}\n${platformReadLine333(read333)}\nCoverage basis: ${AUX_PLATFORM_COVERAGE_BASIS}.`,
        details: { matched: true, ...coverageView(entry), platform333: read333 },
      };
    }
    const lines = [
      `Platform coverage table ${AUX_PLATFORM_TABLE_VERSION} (checked ${AUX_PLATFORM_TABLE_AS_OF}).`,
      `Basis: ${AUX_PLATFORM_COVERAGE_BASIS}.`,
    ];
    for (const entry of AUX_PLATFORMS) {
      lines.push(`- ${platformLine(auxPlatformCoverage(entry))}`);
    }
    return {
      text: lines.join("\n"),
      details: {
        tableVersion: AUX_PLATFORM_TABLE_VERSION,
        asOf: AUX_PLATFORM_TABLE_AS_OF,
        platforms: AUX_PLATFORMS.map((entry) => coverageView(entry)),
      },
    };
  };
  registry.register(
    {
      name: "platform_coverage",
      description:
        "Look up the built-in platform coverage table: given a URL or a platform name, report which content platform it is, whether the video extractor covers it (known gaps, e.g. Kuaishou and WeChat Channels, are reported honestly), and a read-availability verdict (readable at last check / login-walled / gap / untested / failed / unreachable, with the route to try and how old the check is) — use it when the user asks whether a link or platform can be read (这个链接能读吗 / 哪些平台能读 / can you read this link). With no arguments, lists the whole table. Local data only — no network access, never asks for cookies or passwords.",
      parameters: {
        type: "object",
        properties: {
          url: auxProp98("A page or share URL to identify (aliases: link, site)"),
          link: auxProp98("Alias of url"), href: auxProp98("Alias of url"),
          page: auxProp98("Alias of url"), address: auxProp98("Alias of url"),
          target: auxProp98("Alias of url"), uri: auxProp98("Alias of url"),
          site: auxProp98("Alias of url (a bare host works)"),
          platform: auxProp98("Platform id or name (Chinese or English) (aliases: name, query)"),
          name: auxProp98("Alias of platform"), query: auxProp98("Alias of platform"),
          platformName: auxProp98("Alias of platform"),
          platform_name: auxProp98("Alias of platform"),
          service: auxProp98("Alias of platform"), app: auxProp98("Alias of platform"),
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    platformCoverageTool,
  );
}
