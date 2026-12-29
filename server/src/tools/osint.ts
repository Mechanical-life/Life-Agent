// OSINT 用户名存在性检索（T-34）：按用户名跨站探测「这个用户名
// 在哪些站点被注册」，检测逻辑照 sherlock-project/sherlock（MIT，
// Copyright (c) 2019 Sherlock Project）以 TS 重写——三型判定：
//   - status_code：2xx＝存在；命中条目 errorCode 或 404＝不存在；
//   - message：页面含 errorMsg 特征文案＝不存在，否则存在；
//   - response_url：不跟随跳转，首响应 2xx＝存在、被跳转到条目
//     errorUrl＝不存在。
// 对上游语义的两处有意偏离（证据诚实优先，逐条在案）：
//   1. 429（限流）/403（被拦）/5xx（站方故障）在上游会被一律判
//      「不存在」，本实现判「不确定」——不确定不许说成不存在；
//      但 errorCode 明确列出的状态码仍按条目判不存在。
//   2. status_code 型上游用 HEAD 探测；HEAD 被站方以 405/501
//      拒绝时本实现回落一次 GET 再判（证据里注明实际方法）。
// 隐私红线（用户 2026-11-11 20:35 令）：只判存在性——探测正文仅
// 在内存中做特征文案匹配，绝不落盘、绝不进报告；报告只到「在不
// 在、哪家、凭什么证据（检测型＋状态）」这一层，不抓取、不汇总
// 头像/简介/帖子等任何资料内容。不做邮箱/电话/旧名/删除痕迹/
// 画像评分。UA 如实表明身份与用途，不伪装浏览器、不轮换出口。

import {
  OSINT_REGISTRY_VERSION,
  OSINT_SITES,
  mergeOsintSites,
  validateOsintSiteEntry,
  type OsintErrorType,
  type OsintSiteEntry,
} from "../access/osint-sites-data.js";
import { ToolError, toolCleanLine85 as cleanLine, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";

/* ---------------- probe injection ---------------- */

/** 单次探测请求（引擎按检测型决定方法/跳转/是否需要正文）。 */
export interface OsintProbeRequest {
  url: string;
  method: "GET" | "HEAD";
  followRedirects: boolean;
  /** message 型判定才需要正文；正文只用于特征匹配，永不外泄。 */
  needBody: boolean;
  headers?: Record<string, string>;
}

export interface OsintProbeResponse {
  status: number;
  /** 跟随跳转后的最终 URL；未跟随时为请求 URL。 */
  finalUrl: string;
  /** 未跟随跳转且响应为 3xx 时的 Location 头。 */
  location?: string;
  /** needBody 时返回的正文（实现侧应截断，引擎用完即弃）。 */
  body?: string;
}

/** 探测注入面：装配侧提供真实 HTTP 实现，测试注入假探测。 */
export type OsintProbe = (request: OsintProbeRequest) => Promise<OsintProbeResponse>;

/* ---------------- verdicts & report shape ---------------- */

export type OsintVerdict = "exists" | "absent" | "unknown";

export type OsintUnknownReason =
  | "timeout"
  | "rate-limited"
  | "blocked"
  | "server-error"
  | "network"
  | "probe-error";

export interface OsintSiteResult {
  site: string;
  verdict: OsintVerdict;
  /** 本站实际评估的检测型。 */
  methods: OsintErrorType[];
  /** 判定依据（人话，含关键状态；不含任何资料内容）。 */
  evidence: string;
  httpStatus?: number;
  /** 实际发出的 HTTP 方法（HEAD 回落 GET 时在 evidence 注明）。 */
  httpMethod?: "GET" | "HEAD";
  unknownReason?: OsintUnknownReason;
  /** 仅 verdict=exists 时给：该用户名的公开资料页地址（模板展开）。 */
  profileUrl?: string;
}

export interface OsintSkippedSite {
  site: string;
  reason: string;
}

export interface OsintReport {
  username: string;
  registryVersion: string;
  /** 实际并入的本地扩展条目带来的注册表问题（坏条目已跳过）。 */
  registryProblems: string[];
  checkedAt: string;
  durationMs: number;
  counts: { exists: number; absent: number; unknown: number; skipped: number };
  results: OsintSiteResult[];
  skipped: OsintSkippedSite[];
}

/** 报告头尾固定注记（诚实口径，逐字钉死，测试断言）。 */
export const OSINT_SAME_NAME_NOTE =
  "Note: the same name is not necessarily the same person. This report only shows whether an account with this name exists on each site — it says nothing about who owns any of them.";

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CONCURRENCY = 8;
const MAX_BODY_CHARS = 512 * 1024;
const USERNAME_MAX_CHARS = 64;

/** WAF/挑战页指纹（命中即判不确定·被拦；源：Sherlock 的 WAFHitMsgs 同口径短串）。 */
const WAF_MARKERS = ['<span id="challenge-error-text">', "AwsWafIntegration.forceRefreshToken"];

function fill(template: string, username: string): string {
  // loop85: username is data, never URL structure — encode it so
  // "?x=1#frag" / "@host" / ".." cannot reshape the probe/profile URL.
  // Ordinary usernames ([A-Za-z0-9._-]) pass through unchanged.
  return template.split("{}").join(encodeURIComponent(username));
}

function finiteClamp(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

/** loop85: only http(s), no credentials, no private/loopback host literal. */
function isPublicHttpUrl(raw: string): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") && host.includes(":") || host.startsWith("fd") && host.includes(":")) return false;
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) return false;
  }
  return true;
}

function safeProfileUrl(raw: unknown): string | undefined {
  return typeof raw === "string" && isPublicHttpUrl(raw) ? raw : undefined;
}

/** loop85: registry headers may not spoof identity or carry credentials. */
const OSINT_HEADER_ALLOW = new Set(["sec-fetch-mode", "sec-fetch-dest", "accept-language"]);
function sanitizeOsintHeaders(headers: unknown): Record<string, string> | undefined {
  if (!headers || typeof headers !== "object" || Array.isArray(headers)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    const name = key.toLowerCase();
    if (!OSINT_HEADER_ALLOW.has(name) || typeof value !== "string") continue;
    const clean = cleanLine(value, 120);
    if (clean) out[name] = clean;
  }
  return Object.keys(out).length ? out : undefined;
}

function classifyProbeError(error: unknown): OsintUnknownReason {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/timeout|timed out|abort/i.test(text)) return "timeout";
  if (/fetch|network|socket|dns|econn|enotfound|unreachable/i.test(text)) return "network";
  return "probe-error";
}

/* ---------------- single-site judgment ---------------- */

export interface OsintJudgeDeps {
  probe: OsintProbe;
}

/**
 * 单站判定（纯编排＋注入探测）：预检（regexCheck）→ 按检测型选
 * 探测形态 → 逐型评估（任一型判不存在即不存在，照上游组合序：
 * message 先行，status_code/response_url 只在未判不存在时收口）。
 */
export async function judgeOsintSite(
  entry: OsintSiteEntry,
  username: string,
  deps: OsintJudgeDeps,
): Promise<OsintSiteResult | { skipped: OsintSkippedSite }> {
  if (!entry || typeof entry !== "object") {
    return {
      site: "(unnamed site)",
      verdict: "unknown",
      methods: [],
      evidence: "registry entry is malformed (not an object); no request sent",
      unknownReason: "probe-error",
    };
  }
  if (typeof entry.regexCheck === "string" && entry.regexCheck) {
    let regex: RegExp | null = null;
    try {
      regex = new RegExp(entry.regexCheck);
    } catch {
      regex = null; // 条目正则损坏：validate 应已拦下，此处不因它误杀整站
    }
    if (regex && !regex.test(username)) {
      return {
        skipped: {
          site: cleanLine(entry.name, 80),
          reason: "username does not match this site's username format rule (pre-check skip, no request sent)",
        },
      };
    }
  }

  const rawTypes = Array.isArray(entry.errorType) ? entry.errorType : [entry.errorType];
  const types = [...new Set(rawTypes.filter((t): t is OsintErrorType => t === "status_code" || t === "message" || t === "response_url"))];
  if (!types.length || typeof entry.url !== "string" || (entry.urlProbe !== undefined && typeof entry.urlProbe !== "string")) {
    return {
      site: cleanLine(entry?.name, 80) || "(unnamed site)",
      verdict: "unknown",
      methods: types,
      evidence: "registry entry is malformed (no usable detection type or URL); no request sent",
      unknownReason: "probe-error",
    };
  }
  const probeUrl = fill(entry.urlProbe ?? entry.url, username);
  if (!isPublicHttpUrl(probeUrl)) {
    return {
      site: cleanLine(entry.name, 80),
      verdict: "unknown",
      methods: types,
      evidence: "registry probe URL is not a public http(s) URL; no request sent",
      unknownReason: "probe-error",
    };
  }
  const safeHeaders = sanitizeOsintHeaders(entry.headers);
  const needBody = types.includes("message");
  const followRedirects = !types.includes("response_url");
  // 上游口径：status_code 单型用 HEAD，其余 GET。
  let method: "GET" | "HEAD" = types.length === 1 && types[0] === "status_code" ? "HEAD" : "GET";

  let response: OsintProbeResponse;
  try {
    response = await deps.probe({
      url: probeUrl,
      method,
      followRedirects,
      needBody,
      ...(safeHeaders ? { headers: safeHeaders } : {}),
    });
    if (method === "HEAD" && (response.status === 405 || response.status === 501)) {
      // 偏离 2：HEAD 被拒回落 GET（见文件头注）。
      method = "GET";
      response = await deps.probe({
        url: probeUrl,
        method,
        followRedirects,
        needBody,
        ...(safeHeaders ? { headers: safeHeaders } : {}),
      });
    }
  } catch (error) {
    const reason = classifyProbeError(error);
    return {
      site: cleanLine(entry.name, 80),
      verdict: "unknown",
      methods: types,
      evidence: `probe failed (${reason})`,
      unknownReason: reason,
    };
  }

  const status = typeof response?.status === "number" && Number.isInteger(response.status) ? response.status : NaN;
  if (!Number.isFinite(status) || status < 100 || status > 599) {
    return {
      site: cleanLine(entry.name, 80),
      verdict: "unknown",
      methods: types,
      evidence: "probe returned an invalid HTTP status; cannot judge",
      httpMethod: method,
      unknownReason: "probe-error",
    };
  }
  const body = typeof response.body === "string" ? response.body.slice(0, MAX_BODY_CHARS) : "";

  if (body && WAF_MARKERS.some((marker) => body.includes(marker))) {
    return {
      site: cleanLine(entry.name, 80),
      verdict: "unknown",
      methods: types,
      evidence: "site answered with an anti-bot challenge page (HTTP " + status + ")",
      httpStatus: status,
      httpMethod: method,
      unknownReason: "blocked",
    };
  }

  const evidenceParts: string[] = [];
  let verdict: OsintVerdict | null = null;

  // —— message 型（先行）：见特征文案＝不存在 —— //
  if (types.includes("message")) {
    const rawMarkers = entry.errorMsg === undefined ? [] : Array.isArray(entry.errorMsg) ? entry.errorMsg : [entry.errorMsg];
    const markers = rawMarkers.filter((m): m is string => typeof m === "string" && m.length > 0);
    const hit = markers.find((marker) => body.includes(marker));
    if (hit !== undefined) {
      verdict = "absent";
      evidenceParts.push(`message check: the site's "no such user" text appears on the page`);
    } else if (types.length === 1 && (status < 200 || status >= 300)) {
      // loop85: absence of the marker on a blocked/error/redirect page
      // proves nothing — a 403/404/301 message-only answer used to be
      // reported as "exists". Only a success page can prove existence.
      // (Combined types fall through: status/redirect checks decide.)
      return {
        site: cleanLine(entry.name, 80),
        verdict: "unknown",
        methods: types,
        evidence: `site returned HTTP ${status} without the "no such user" text (cannot judge from a non-success page)`,
        httpStatus: status,
        httpMethod: method,
        unknownReason: status === 429 ? "rate-limited" : status === 401 || status === 403 ? "blocked" : status >= 500 ? "server-error" : "probe-error",
      };
    } else {
      evidenceParts.push(`message check: the site's "no such user" text is absent`);
    }
  }

  // —— status_code 型：errorCode/404＝不存在，2xx＝存在 —— //
  if (verdict !== "absent" && types.includes("status_code")) {
    const rawCodes = entry.errorCode === undefined ? [] : Array.isArray(entry.errorCode) ? entry.errorCode : [entry.errorCode];
    const codes = rawCodes.filter((c): c is number => typeof c === "number" && Number.isInteger(c) && c >= 100 && c <= 599);
    if (codes.includes(status) || status === 404) {
      verdict = "absent";
      evidenceParts.push(`status check: HTTP ${status} is a "no such user" status for this site`);
    } else if (status >= 200 && status < 300) {
      verdict = "exists";
      evidenceParts.push(`status check: HTTP ${status}`);
    } else if (status === 429) {
      verdict = "unknown";
      evidenceParts.push("status check: HTTP 429 (rate limited)");
    } else if (status === 403) {
      verdict = "unknown";
      evidenceParts.push("status check: HTTP 403 (blocked)");
    } else if (status >= 500) {
      verdict = "unknown";
      evidenceParts.push(`status check: HTTP ${status} (site error)`);
    } else {
      verdict = "absent";
      evidenceParts.push(`status check: HTTP ${status} (non-success status)`);
    }
  }

  // —— response_url 型：不跟随跳转，首响应 2xx＝存在 —— //
  if (verdict !== "absent" && verdict !== "unknown" && types.includes("response_url")) {
    const expectedGone = typeof entry.errorUrl === "string" && entry.errorUrl ? fill(entry.errorUrl, username) : null;
    if (status >= 200 && status < 300) {
      verdict = "exists";
      evidenceParts.push(`redirect check: HTTP ${status} with no redirect away`);
    } else if (status === 429 || status === 403 || status >= 500) {
      verdict = "unknown";
      evidenceParts.push(`redirect check: HTTP ${status} (cannot judge)`);
    } else {
      verdict = "absent";
      let locationAbs: string | null = null;
      if (response.location) {
        try {
          locationAbs = new URL(response.location, probeUrl).toString();
        } catch {
          locationAbs = response.location;
        }
      }
      evidenceParts.push(
        expectedGone && locationAbs === expectedGone
          ? "redirect check: the site redirects to its \"no such user\" page"
          : `redirect check: HTTP ${status} (redirected away, treated as no such user)`,
      );
    }
  }

  if (verdict === null) {
    // 只有 message 型且未见文案时走到这里：文案缺席＝存在（上游口径）。
    verdict = "exists";
  }

  const profileUrl = verdict === "exists" ? safeProfileUrl(fill(entry.url, username)) : undefined;
  const result: OsintSiteResult = {
    site: cleanLine(entry.name, 80),
    verdict,
    methods: types,
    evidence: evidenceParts.join("; "),
    httpStatus: status,
    httpMethod: method,
    ...(verdict === "unknown"
      ? {
          unknownReason: (status === 429
            ? "rate-limited"
            : status === 403
              ? "blocked"
              : status >= 500
                ? "server-error"
                : "probe-error") as OsintUnknownReason,
        }
      : {}),
    ...(profileUrl ? { profileUrl } : {}),
  };
  return result;
}

/* ---------------- whole-run orchestration ---------------- */

export interface RunOsintSearchOptions {
  username: string;
  probe: OsintProbe;
  /** 缺省用内置精简表；调用方（含本地扩展合并后）可整体注入。 */
  registry?: readonly OsintSiteEntry[];
  registryProblems?: readonly string[];
  /** 只查这些站（按注册表名）；未知站名响亮报错。 */
  sites?: readonly string[];
  concurrency?: number;
  now?: () => number;
}

export async function runOsintSearch(options: RunOsintSearchOptions): Promise<OsintReport> {
  const nowFn = options.now ?? Date.now;
  const startedRaw = nowFn();
  const started = Number.isFinite(startedRaw) ? startedRaw : Date.now();
  const rawRegistry = options.registry ?? OSINT_SITES;
  // loop85: duplicate site names probe once (first entry wins).
  const seenNames = new Set<string>();
  const registry = rawRegistry.filter((e) => {
    const key = typeof e?.name === "string" ? e.name.toLowerCase() : "";
    if (!key || seenNames.has(key)) return false;
    seenNames.add(key);
    return true;
  });
  let selected = [...registry];
  if (options.sites && options.sites.length) {
    if (options.sites.some((name) => typeof name !== "string" || !name.trim())) {
      throw new ToolError("bad-args", "sites must be an array of site names from the built-in registry");
    }
    const wanted = new Set(options.sites.map((name) => name.trim().toLowerCase()));
    const known = new Set(registry.map((e) => e.name.toLowerCase()));
    const unknownNames = [...wanted].filter((name) => !known.has(name));
    if (unknownNames.length) {
      const shown = unknownNames.slice(0, 5).map((name) => cleanLine(name, 60)).join(", ");
      throw new ToolError("unknown-site", `unknown site name(s): ${shown}${unknownNames.length > 5 ? ` (+${unknownNames.length - 5} more)` : ""}`);
    }
    selected = selected.filter((e) => wanted.has(e.name.toLowerCase()));
  }

  // loop85: NaN concurrency used to spawn zero workers and silently
  // return an empty report.
  const concurrency = finiteClamp(options.concurrency, DEFAULT_CONCURRENCY, 1, 16);
  const results: OsintSiteResult[] = [];
  const skipped: OsintSkippedSite[] = [];
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor++;
      if (index >= selected.length) return;
      const entry = selected[index]!;
      const judged = await judgeOsintSite(entry, options.username, { probe: options.probe });
      if ("skipped" in judged) skipped.push(judged.skipped);
      else results.push(judged);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, () => worker()));

  const order = new Map(selected.map((e, i) => [e.name, i]));
  results.sort((a, b) => (order.get(a.site) ?? 0) - (order.get(b.site) ?? 0));
  skipped.sort((a, b) => (order.get(a.site) ?? 0) - (order.get(b.site) ?? 0));

  return {
    username: cleanLine(options.username, USERNAME_MAX_CHARS),
    registryVersion: OSINT_REGISTRY_VERSION,
    registryProblems: [...(options.registryProblems ?? [])].map((problem) => cleanLine(problem, 300)),
    checkedAt: new Date(started).toISOString(),
    durationMs: Math.max(0, (Number.isFinite(nowFn()) ? nowFn() : started) - started),
    counts: {
      exists: results.filter((r) => r.verdict === "exists").length,
      absent: results.filter((r) => r.verdict === "absent").length,
      unknown: results.filter((r) => r.verdict === "unknown").length,
      skipped: skipped.length,
    },
    results,
    skipped,
  };
}

/* ---------------- report rendering ---------------- */

const VERDICT_LABEL: Record<OsintVerdict, string> = {
  exists: "Exists",
  absent: "Not found",
  unknown: "Unknown",
};

function resultLine(result: OsintSiteResult): string {
  const base = `- ${cleanLine(result.site, 80)} — ${cleanLine(result.evidence, 300)}`;
  const profileUrl = safeProfileUrl(result.profileUrl);
  return profileUrl ? `${base} — ${profileUrl}` : base;
}

function reportCounts(report: OsintReport): { exists: number; absent: number; unknown: number; skipped: number } {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return { exists: n(report.counts?.exists), absent: n(report.counts?.absent), unknown: n(report.counts?.unknown), skipped: n(report.counts?.skipped) };
}

function reportSeconds(report: OsintReport): string {
  const ms = typeof report.durationMs === "number" && Number.isFinite(report.durationMs) && report.durationMs > 0 ? report.durationMs : 0;
  return (ms / 1000).toFixed(1);
}

/** 完整报告（Markdown）：三态分组＋逐站证据，头尾各一份同名注记。 */
export function renderOsintReportMarkdown(report: OsintReport): string {
  const lines: string[] = [
    `# Username existence check: ${cleanLine(report.username, USERNAME_MAX_CHARS)}`,
    "",
    `> ${OSINT_SAME_NAME_NOTE}`,
    "",
    `Registry: ${cleanLine(report.registryVersion, 60)} · Checked: ${report.results.length} sites · Skipped: ${report.skipped.length} · Time: ${reportSeconds(report)}s`,
    `Exists: ${reportCounts(report).exists} · Not found: ${reportCounts(report).absent} · Unknown: ${reportCounts(report).unknown}`,
    "",
  ];
  for (const problem of report.registryProblems) lines.push(`Registry warning: ${cleanLine(problem, 300)}`);
  if (report.registryProblems.length) lines.push("");
  for (const verdict of ["exists", "absent", "unknown"] as OsintVerdict[]) {
    const rows = report.results.filter((r) => r.verdict === verdict);
    lines.push(`## ${VERDICT_LABEL[verdict]} (${rows.length})`, "");
    if (!rows.length) lines.push("- (none)", "");
    else for (const row of rows) lines.push(resultLine(row), "");
  }
  if (report.skipped.length) {
    lines.push(`## Skipped (${report.skipped.length})`, "");
    for (const row of report.skipped) lines.push(`- ${cleanLine(row.site, 80)} — ${cleanLine(row.reason, 300)}`);
    lines.push("");
  }
  lines.push(`> ${OSINT_SAME_NAME_NOTE}`);
  return lines.join("\n");
}

/** 工具正文（给模型/用户的人话摘要）：计数＋命中站＋不确定站＋注记。 */
export function summarizeOsintReport(report: OsintReport): string {
  const lines = [
    `Username existence check for "${cleanLine(report.username, USERNAME_MAX_CHARS)}" across ${report.results.length} public sites (registry ${cleanLine(report.registryVersion, 60)}, ${reportSeconds(report)}s).`,
    `Exists: ${reportCounts(report).exists} · Not found: ${reportCounts(report).absent} · Unknown: ${reportCounts(report).unknown} · Skipped: ${reportCounts(report).skipped}.`,
    OSINT_SAME_NAME_NOTE,
  ];
  const exists = report.results.filter((r) => r.verdict === "exists");
  if (exists.length) {
    lines.push("", "Exists:");
    for (const row of exists) lines.push(resultLine(row));
  }
  const unknown = report.results.filter((r) => r.verdict === "unknown");
  if (unknown.length) {
    lines.push("", "Unknown (could not be judged — not the same as absent):");
    for (const row of unknown) lines.push(`- ${cleanLine(row.site, 80)} — ${cleanLine(row.evidence, 300)}`);
  }
  lines.push("", OSINT_SAME_NAME_NOTE);
  return lines.join("\n");
}

/* ---------------- anchor self-check (registry rot) ---------------- */

export interface OsintAnchorProblem {
  site: string;
  check: "claimed" | "unclaimed";
  detail: string;
}

/**
 * 注册表腐烂自检：逐站探 username_claimed（应判存在）与一个几乎
 * 不可能被占用的名字（应判不存在），两头任一头不对就列入疑似
 * 腐烂清单——季度维护修清单的输入，不自动改表。
 */
export async function checkOsintAnchors(options: {
  probe: OsintProbe;
  registry?: readonly OsintSiteEntry[];
  concurrency?: number;
}): Promise<OsintAnchorProblem[]> {
  const registry = options.registry ?? OSINT_SITES;
  const problems: OsintAnchorProblem[] = [];
  const probeOne = async (entry: OsintSiteEntry): Promise<void> => {
    const nobody = `bw-no-such-user-7f3a9c-${entry.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    const claimed = await judgeOsintSite(entry, entry.username_claimed, { probe: options.probe });
    if ("skipped" in claimed) {
      // loop85: the claimed anchor failing the site's own format rule
      // is registry rot, not a silent pass.
      problems.push({
        site: cleanLine(entry.name, 80),
        check: "claimed",
        detail: `anchor "${cleanLine(entry.username_claimed, 60)}" is skipped by the site's username format rule`,
      });
    } else if (claimed.verdict !== "exists") {
      problems.push({
        site: cleanLine(entry.name, 80),
        check: "claimed",
        detail: `anchor "${cleanLine(entry.username_claimed, 60)}" judged ${claimed.verdict} (${cleanLine(claimed.evidence, 200)})`,
      });
    }
    const absent = await judgeOsintSite(entry, nobody, { probe: options.probe });
    if (!("skipped" in absent) && absent.verdict !== "absent") {
      problems.push({
        site: cleanLine(entry.name, 80),
        check: "unclaimed",
        detail: `throwaway name judged ${absent.verdict} (${cleanLine(absent.evidence, 200)})`,
      });
    }
  };
  const concurrency = finiteClamp(options.concurrency, DEFAULT_CONCURRENCY, 1, 16);
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor++;
      if (index >= registry.length) return;
      await probeOne(registry[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, registry.length) }, () => worker()));
  return problems.sort((a, b) => a.site.localeCompare(b.site));
}

/* ---------------- production probe ---------------- */

/**
 * 生产探测（装配注入）：Node fetch，UA 如实；正文只在 needBody 时
 * 流式读到上限即截断。正文绝不进任何输出——返回给引擎做特征匹配
 * 后即弃。单请求超时由装配侧经 timeoutMs 钉死（缺省 10s）。
 */
export function createFetchOsintProbe(options: { timeoutMs?: number; userAgent?: string } = {}): OsintProbe {
  // loop85: NaN/negative timeout used to throw a bare RangeError from
  // AbortSignal.timeout; clamp to a finite budget.
  const timeoutMs = finiteClamp(options.timeoutMs, DEFAULT_TIMEOUT_MS, 1_000, 60_000);
  const userAgent =
    cleanLine(options.userAgent, 200) ||
    "BotWork osint-username-search (existence check only; no content collected)";
  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      throw new Error("osint probe method must be GET or HEAD");
    }
    // loop85: redirects are followed manually, hop by hop, so a public
    // site cannot bounce the probe onto a credential/private URL, and
    // registry headers can never override identity or carry secrets.
    let current = request.url;
    let response: Response | undefined;
    for (let hop = 0; hop <= 5; hop++) {
      if (!isPublicHttpUrl(current)) {
        throw new Error("osint probe URL is not a public http(s) URL");
      }
      response = await fetch(current, {
        method: request.method,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "user-agent": userAgent,
          accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
          ...(sanitizeOsintHeaders(request.headers) ?? {}),
        },
      });
      const location = response.headers.get("location");
      const isRedirect = response.status >= 300 && response.status < 400 && !!location;
      if (!request.followRedirects || !isRedirect) break;
      if (hop === 5) break;
      try {
        await response.body?.cancel();
      } catch {
        // Redirect body is discarded either way.
      }
      current = new URL(location, current).toString();
    }
    if (!response) throw new Error("osint probe produced no response");
    let body: string | undefined;
    if (request.needBody && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
          if (text.length >= MAX_BODY_CHARS) break;
        }
      } finally {
        try {
          await reader.cancel();
        } catch {
          // 截断后取消失败无妨：正文已够判定。
        }
      }
      body = text.slice(0, MAX_BODY_CHARS);
    } else if (request.needBody) {
      body = await response.text().then((t) => t.slice(0, MAX_BODY_CHARS)).catch(() => "");
    } else {
      // loop85: do not leave an unread GET body holding the socket.
      try {
        await response.body?.cancel();
      } catch {
        // Nothing to judge from the body either way.
      }
    }
    const location = response.headers.get("location") ?? undefined;
    return {
      status: response.status,
      finalUrl: current,
      ...(location ? { location } : {}),
      ...(body !== undefined ? { body } : {}),
    };
  };
}

/* ---------------- tool registration ---------------- */

export interface OsintToolDeps {
  /** 缺省不注入＝工具在位但调用时响亮报 probe-unavailable（照 og_preview 口径）。 */
  probe?: OsintProbe;
  /** 本地扩展表（工作区 osint-sites.local.json 解析后的条目）：与内置表合并。 */
  extraSites?: readonly OsintSiteEntry[];
  concurrency?: number;
}

export function registerOsintTool(registry: ToolRegistry, deps: OsintToolDeps = {}): void {
  const merged = deps.extraSites?.length
    ? mergeOsintSites(OSINT_SITES, deps.extraSites)
    : { sites: [...OSINT_SITES], problems: [] as string[] };
  // 内置表自身先过一遍校验：装配期就把坏条目响亮暴露（走问题清单，不静默用）。
  for (const entry of OSINT_SITES) {
    const problems = validateOsintSiteEntry(entry);
    if (problems.length) merged.problems.push(...problems);
  }

  const executor: ToolExecutor = async (args) => {
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      throw new ToolError("bad-args", "osint_username_search needs an arguments object with a username");
    }
    const username = typeof args.username === "string" ? args.username.trim() : "";
    if (!username) throw new ToolError("bad-args", "osint_username_search needs a username");
    // loop85: URL-structural / control / bidi characters are not
    // username characters; they only reshape probe URLs and reports.
    if (
      username.length > USERNAME_MAX_CHARS ||
      /[\s/?#@\\%:&=+;'"<>[\]{}|^`$!*(),\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(username) ||
      username === "." ||
      username === ".."
    ) {
      throw new ToolError(
        "bad-args",
        `"${cleanLine(username, 60)}" is not a plausible username (letters, digits, dot, underscore or hyphen; max ${USERNAME_MAX_CHARS} chars)`,
      );
    }
    if (
      args.sites !== undefined &&
      (!Array.isArray(args.sites) || args.sites.length > 200 || args.sites.some((name) => typeof name !== "string" || !name.trim()))
    ) {
      throw new ToolError("bad-args", "sites must be an array of site names from the built-in registry");
    }
    if (!deps.probe) {
      throw new ToolError(
        "probe-unavailable",
        "osint_username_search cannot probe sites in this assembly (no probe configured)",
      );
    }
    const report = await runOsintSearch({
      username,
      probe: deps.probe,
      registry: merged.sites,
      registryProblems: merged.problems,
      ...(Array.isArray(args.sites) ? { sites: args.sites as string[] } : {}),
      ...(deps.concurrency !== undefined ? { concurrency: deps.concurrency } : {}),
    });
    return {
      text: summarizeOsintReport(report),
      details: { report, markdown: renderOsintReportMarkdown(report) },
    };
  };

  registry.register(
    {
      name: "osint_username_search",
      description:
        "Check whether a username is registered on public websites: probes each site in a curated built-in registry (existence only — it never reads or collects profile content such as bios, posts or avatars) and returns a three-state report (exists / not found / unknown) with per-site evidence. Use for checking your own accounts or public accounts. One username per call.",
      parameters: {
        type: "object",
        properties: {
          username: { type: "string", minLength: 1, maxLength: USERNAME_MAX_CHARS, description: "The username to check" },
          sites: {
            type: "array",
            items: { type: "string" },
            description: "Optional: only check these registry site names; omit to check all",
          },
        },
        required: ["username"],
      },
      source: "builtin",
      // 分级修正（2026-11-21）：只探存在性、不读任何资料内容，
      // 属只读公共信息获取，归 read 级免审批（见 aux-search
      // 同批注）。
      riskClass: "read",
    },
    executor,
  );
}
