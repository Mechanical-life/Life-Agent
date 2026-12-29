// 输出脱敏（SA 迁移批二，M-26）：SA scrub.js＋store.js
// redactSecrets 的框架移植——一张规则表管所有出面文本：工具结果
// （模型 feed＋实时视图）、存储回复、错误文本、导出。口径与 SA
// 一致：密钥「形状」打码（•••）而非按值匹配；查看者分级——
// owner 保真、其余一律过表。相对路径、公开 URL/IP、普通 prose
// 永不动。接线面：tools/output.ts 整形段（filterable 路径）。
// 与 SA 的差异（框架化）：安装根/数据根不写死，经 scrubText 的
// ctx 注入；配置名前缀按框架口径覆盖 AF_ 与 SA 遗产前缀。

import { createHash } from "node:crypto";

/**
 * 自由文本的元数据指纹（长度＋sha256 前 8 位）：给「必须留痕
 * 但永不许记正文」的面共用——桌面验证证据（tools/desktop 的
 * redactScreenText 即本函数）、轨迹带接管摘要的投影期脱敏。
 * 格式钉死 `len=N sha256:xxxxxxxx`，改格式须同步所有消费面。
 */
export function fingerprintText(text: string): string {
  const digest = createHash("sha256").update(text, "utf8").digest("hex").slice(0, 8);
  return `len=${text.length} sha256:${digest}`;
}

const REDACT_MAX_DEPTH = 10;

/* ---------------- secret shapes (SA SECRET_SHAPES) ---------------- */

const SECRET_SHAPES: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(Bearer\s+)[A-Za-z0-9._~+/=-]+/,
  // Telegram bot tokens: <digits>:AA…
  /\b\d{5,}:[A-Za-z0-9_-]{20,}\b/,
  /\bsk-[A-Za-z0-9_-]{8,}/,
  /\bgh[po]_[A-Za-z0-9]{20,}/,
  /\bgh[su]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /(Authorization:\s*)(?!Bearer\b)[^\s"',}]+(?:\s[^\s"',}]+)?/,
  // loop87: JWT payload segment need not start with eyJ.
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  // loop87: query/fragment credential params beyond the original
  // four (session/sig/signature/code leaked through mask+count).
  /([?&#](?:key|api[-_]?key|apikey|token|access[-_]?token|refresh[-_]?token|id[-_]?token|auth|session|password|passwd|secret|sig|signature|code)=)[^&\s"']+/,
  /\bxai-[A-Za-z0-9_-]{8,}/,
  /\btp-[A-Za-z0-9_-]{8,}/,
  /\bAIza[A-Za-z0-9_-]{10,}/,
  /\bnpm_[A-Za-z0-9]{20,}/,
  /\bglpat-[A-Za-z0-9_-]{15,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{8,}/,
  /\bfigd_[A-Za-z0-9_-]{10,}/, /* loopcont45 Figma PAT */
  /\bhf_[A-Za-z0-9]{20,}/, /* loop87 HuggingFace */
  /\bpypi-[A-Za-z0-9_-]{20,}/, /* loop87 PyPI */
  /\bdckr_pat_[A-Za-z0-9_-]{20,}/, /* loop87 Docker Hub PAT */
  // 裸 64 字符 hex＝保险库主钥/SHA-256 指纹的形状（owner 面保留）。
  /\b[0-9a-fA-F]{64}\b/,
  // 键名冒号/等号形态（x-api-key: …、"password": …）。
  // loop87: separator must be : or = (quoted JSON/header forms kept);
  // a bare space made prose ("token count is 5") mask the next word.
  /((?:api[_-]?key|x-api-key|access[_-]?token|refresh[_-]?token|token|password|passwd|passphrase|pwd|secret)["']?\s*[:=]\s*["']?)[^\s"',}]+/,
];

const SECRET_RE = new RegExp(SECRET_SHAPES.map((re) => re.source).join("|"), "gi");

/* loopcont45 (REPORT45-code C1, T1/T2 tiers): split / zero-width /
   fullwidth obfuscation of known prefixes. Detection and masking
   share this list so they stay paired. T3 body-split / T4 wrapped
   stay export-gate-only (different FP surface on the outbound
   path). SEP is bounded so unrelated tokens cannot bridge. */
const SEP45 = "[\\s\\u200b-\\u200f\\u2060\\ufeff\\u00ad]{0,3}";
const SPLIT_SHAPES45: readonly RegExp[] = [
  new RegExp(`(?<![A-Za-z0-9])s${SEP45}k${SEP45}[-_]${SEP45}(?:live${SEP45}_${SEP45})?[A-Za-z0-9_-]{16,}`, "g"),
  new RegExp(`(?<![A-Za-z0-9])[rs]${SEP45}k${SEP45}_${SEP45}(?:live|test)${SEP45}_${SEP45}[A-Za-z0-9]{8,}`, "g"),
  new RegExp(`(?<![A-Za-z0-9])g${SEP45}h${SEP45}[posu]${SEP45}_${SEP45}[A-Za-z0-9]{20,}`, "g"),
  new RegExp(`(?<![A-Za-z0-9])github${SEP45}_${SEP45}pat${SEP45}_${SEP45}[A-Za-z0-9_]{20,}`, "g"),
  new RegExp(`(?<![A-Za-z0-9])AIza${SEP45}[A-Za-z0-9_-]{10,}`, "g"),
  new RegExp(`(?<![A-Za-z0-9])AKIA${SEP45}[0-9A-Z]{16}`, "g"),
  new RegExp(`(?<![A-Za-z0-9])figd${SEP45}_${SEP45}[A-Za-z0-9_-]{10,}`, "g"),
  new RegExp(`(?<![A-Za-z0-9])xox[baprs]${SEP45}-${SEP45}[A-Za-z0-9-]{10,}`, "g"),
  /* fullwidth prefix (T1 NFKC twin, masked in place) */
  /[\uff53\uff33][\uff4b\uff2b][\uff0d-][A-Za-z0-9_-]{8,}/g,
];
function maskSplitShapes45(s: string): string {
  let out = s;
  for (const re of SPLIT_SHAPES45) {
    out = out.replace(new RegExp(re.source, "g"), "•••");
  }
  return out;
}
function countSplitShapes45(s: string): number {
  let n = 0;
  for (const re of SPLIT_SHAPES45) {
    for (const _m of s.matchAll(new RegExp(re.source, "g"))) n++;
  }
  return n;
}

function redactUserinfoAndCookies(s: string): string {
  // loop87: DSN userinfo on any scheme (postgres/mysql/redis/amqp/
  // mongodb+srv/ssh...) — only http(s)/ftp masked before, database
  // passwords leaked verbatim through mask and count alike.
  let out = s.replace(/([a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]*:)[^\s/@'"]+(@)/gi, "$1•••$2");
  out = out.replace(/^([ \t]*(?:Set-)?Cookie:[ \t]*)[^\r\n]+/gim, "$1•••");
  out = out.replace(/((?:Set-)?Cookie:[ \t]*)[^\r\n]+/gi, "$1•••");
  return out;
}

const ASSIGN_KEYWORDS = new Set([
  "key", "token", "secret", "passwd", "password", "pass",
  "session", "cookie", "auth", "credential", "credentials",
  // loop87
  "passphrase", "pwd", "apikey", "bearer",
]);

function nameHasSecretSegment(name: string): boolean {
  const parts = String(name)
    .split(/[_\-.]+/)
    .flatMap((seg) =>
      seg.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/).map((x) => x.toLowerCase()),
    );
  return parts.some((p) => ASSIGN_KEYWORDS.has(p));
}

function redactGenericAssignments(s: string): string {
  let out = s.replace(
    /\b([A-Z][A-Z0-9_.-]{1,64})(\s*[:=]\s*["']?)([^\s"',}]+)/g,
    (m, name: string, sep: string) => {
      if (!nameHasSecretSegment(name)) return m;
      // 裸「PASS: all tests passed」是状态 prose 不是赋值：冒号形态
      // 只对复合名（带 _-. 分隔）生效。
      if (sep.includes(":") && !/[_\-.]/.test(name)) return m;
      return name + sep + "•••";
    },
  );
  out = out.replace(
    /\b([A-Za-z0-9_.-]{1,64})(\s*=\s*["']?)([^\s"',};&]+)/g,
    (m, name: string, sep: string) => (nameHasSecretSegment(name) ? name + sep + "•••" : m),
  );
  return out;
}

function looksLikeBareBase64Secret(tok: string): boolean {
  const core = tok.replace(/=+$/, "");
  if (core.length < 40) return false;
  if (!/[a-z]/.test(core) || !/[A-Z]/.test(core) || !/[0-9]/.test(core)) return false;
  if (tok.includes("/") && !tok.includes("+") && !tok.endsWith("=")) return false;
  return true;
}

/** 密钥形状脱敏（字符串面）：SA redactString 同管线顺序。 */
export function redactSecrets(input: string): string {
  let out = maskSplitShapes45(redactUserinfoAndCookies(String(input))); /* loopcont45 */
  out = redactGenericAssignments(out);
  out = out.replace(SECRET_RE, (m, ...rest: unknown[]) => {
    const groups = rest.slice(0, -2);
    const keep = groups.find((g) => typeof g === "string") as string | undefined;
    return (keep ?? "") + "•••";
  });
  out = out.replace(/\b[A-Za-z0-9+/]{40,}={0,2}\b/g, (tok, offset: number, whole: string) => {
    if (whole.slice(Math.max(0, offset - 7), offset) === "base64,") return tok;
    return looksLikeBareBase64Secret(tok) ? "•••" : tok;
  });
  return out;
}

/* -------- 出门护栏专用（第二波批十，W2-10）：只施形状表 -------- */

/**
 * 密钥形状掩盖（出门口径）：只走 userinfo/cookie 两式＋SECRET_SHAPES
 * 形状表——不含 redactSecrets 的泛赋值与裸 base64 启发（那两项是
 * 呈现面 prose 导向、误报面不同，不进出门词表，见批十设计 R-4）。
 * 与 countSecretShapeHits 同表同源：检测计数与实际掩盖严格成对。
 */
export function maskSecretShapes(input: string): string {
  let out = maskSplitShapes45(redactUserinfoAndCookies(String(input))); /* loopcont45 */
  out = out.replace(SECRET_RE, (m, ...rest: unknown[]) => {
    const groups = rest.slice(0, -2);
    const keep = groups.find((g) => typeof g === "string") as string | undefined;
    return (keep ?? "") + "•••";
  });
  return out;
}

/** 密钥形状命中计数：与 maskSecretShapes 同表（形状正则＋userinfo/cookie 两式）。 */
export function countSecretShapeHits(input: string): number {
  const s = String(input);
  let count = 0;
  const re = new RegExp(SECRET_RE.source, "gi");
  for (const _m of s.matchAll(re)) count++;
  for (const _m of s.matchAll(/([a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]*:)[^\s/@'"]+(@)/gi)) count++;
  for (const _m of s.matchAll(/((?:Set-)?Cookie:[ \t]*)[^\r\n]+/gi)) count++;
  /* loopcont45 paired with mask; plain shapes already counted
     above, so split shapes count on the secret-masked text to
     avoid double-counting an unobfuscated key. */
  count += countSplitShapes45(s.replace(new RegExp(SECRET_RE.source, "gi"), "•••"));
  return count;
}

/**
 * 深脱敏（任意 JSON 形状）：键名同样过表；深度上限 10，超限以
 * 标记替代而非回吐原文（SA F-13 的课：旧实现超限回吐原文，
 * 5 层深藏的密钥曾原样进审计日志）。
 */
export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redactSecrets(value);
  if (Array.isArray(value)) {
    if (depth >= REDACT_MAX_DEPTH) return "[redacted: nesting too deep]";
    return value.map((v) => redactValue(v, depth + 1));
  }
  if (value && typeof value === "object") {
    if (depth >= REDACT_MAX_DEPTH) return "[redacted: nesting too deep]";
    // loop87: non-plain objects used to collapse to {} silently
    // (Date/Map/Set); Date keeps its safe ISO form, others are
    // named placeholders instead of fake empty objects.
    if (value instanceof Date) {
      const t = value.getTime();
      return Number.isNaN(t) ? "[redacted: invalid date]" : value.toISOString();
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return `[redacted: ${Object.prototype.toString.call(value).slice(8, -1)}]`;
    }
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>)) {
      let v: unknown;
      try {
        v = (value as Record<string, unknown>)[k];
      } catch {
        // loop87: a throwing getter must not abort the whole scrub.
        out[redactSecrets(k)] = "[redacted: unreadable]";
        continue;
      }
      // loop87: secret-named keys mask their value by name — a plain
      // {password:"hunter2"} has no secret *shape* and leaked whole.
      if (nameHasSecretSegment(k) && v !== null && v !== undefined && typeof v !== "boolean") {
        out[redactSecrets(k)] = "•••";
      } else {
        out[redactSecrets(k)] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

/* ---------------- surface scrub (SA scrubText) ---------------- */

export interface ScrubContext {
  /** 当前 bot 的工作区根（其前缀相对化；省略则只走通用规则）。 */
  workspaceRoot?: string;
  /** 查看者分级：owner 保真（原文返回），其余过全表。 */
  viewer?: "owner" | "other";
}

function isPrivateHost(host: string): boolean {
  // loop87: bracketed IPv6 ([::1]) and zone ids reach here from URLs.
  let h = String(host || "").toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  h = h.split("%")[0] ?? h;
  if (!h) return false;
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".internal") || h.endsWith(".home")) return true;
  if (!h.includes(".") && !h.includes(":")) return true;
  const m = h.match(/^(\d{1,4})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    // loop87: leading-zero first octet is octal in inet_aton forms
    // (0177.0.0.1 == 127.0.0.1).
    const a = /^0[0-7]+$/.test(m[1]!) ? parseInt(m[1]!, 8) : Number(m[1]);
    const b = Number(m[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  return false;
}

const esc = (s: string): string => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PATH_TAIL = "[^\\s'\")\\]<>]*";

/** 全表面清洗：密钥→工作区相对化→绝对路径→栈帧→内网主机→id 令牌→配置名。 */
export function scrubText(input: string, ctx: ScrubContext = {}): string {
  if (ctx.viewer === "owner") return String(input);
  let s = redactSecrets(String(input));
  const wsRaw = ctx.workspaceRoot;
  const ws = wsRaw && wsRaw.length > 1 ? wsRaw.replace(/\/+$/, "") : wsRaw;
  if (ws) {
    s = s.replace(new RegExp("(^|[\\s\"'])" + esc(ws) + "(?=$|[\\s\"'])", "gm"), "$1.");
    // loop87: boundary required — /ws must not mangle sibling /ws2/...
    s = s.replace(new RegExp(esc(ws) + "(?=$|[\\s\"'/])" + PATH_TAIL, "g"), (full) =>
      full.slice(ws.length).replace(/^\/+/, "") || ".",
    );
  }
  // 栈帧行整行删除（路径已无意义、帧本身是内部结构）。
  s = s.replace(/^\s+at\s+.*:\d+:\d+\)?\s*$/gm, "");
  s = s.replace(/^\s+at\s+.*:\d+:\d+\s*$/gm, "");
  // URL 内的内网主机打码（公开主机保留）。
  s = s.replace(/(https?:\/\/)([^\s/'")]+)/g, (full, scheme: string, hostport: string) => {
    // loop87: strip userinfo and bracketed-IPv6 port correctly —
    // user:pass@[::1]:8080 previously hid the private host.
    let hp = hostport;
    const at = hp.lastIndexOf("@");
    if (at >= 0) hp = hp.slice(at + 1);
    const host = hp.startsWith("[") ? hp.slice(0, hp.indexOf("]") + 1) : hp.replace(/:\d+$/, "");
    return isPrivateHost(host) ? `${scheme}<internal-host>` : full;
  });
  s = s.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, (ip) => (isPrivateHost(ip) ? "<internal-host>" : ip));
  s = s.replace(/\bfe80(?::[0-9a-fA-F]{0,4}){1,7}\b/gi, "<internal-host>");
  s = s.replace(/\b(?:fc|fd)[0-9a-fA-F]{2}(?::[0-9a-fA-F]{0,4}){2,7}\b/gi, "<internal-host>");
  // 家目录与系统绝对路径收敛为占位（保留末段便于辨认）。
  s = s.replace(/(^|[\s"'])(?:~|\$HOME|%USERPROFILE%)\/[^\s'")\]]*/g, "$1<server-path>");
  s = s.replace(/(?<![\w./-])\/(root|home|Users|var|etc|opt|srv|tmp|mnt|data|usr|private|proc)(\/[\w.@+-]+)+\/?/g, (full) => {
    const base = full.replace(/\/$/, "").split("/").pop() || "";
    return base ? `<server-path>/${base}` : "<server-path>";
  });
  s = s.replace(/\b[A-Za-z]:\\(?:[\w.@+-]+\\)*[\w.@+-]*/g, "<server-path>");
  // 内部 id 令牌与配置名（赋值形态连值一起收）。
  s = s.replace(/\b(?:bot|prov|mcp|run|ap|srv|ws)_[a-f0-9]{8,}\b/g, "<id>");
  s = s.replace(/\b(?:AF|START_AGENTS|SA)_[A-Z][A-Z0-9_]*\s*[:=]\s*[^\s"',}]+/g, "<config>=•••");
  s = s.replace(/\b(?:AF|START_AGENTS|SA)_[A-Z][A-Z0-9_]+\b/g, "<config>");
  return s;
}

/** 错误文本面：全表＋运行时版本琐屑收敛（SA scrubErrorMessage）。 */
export function scrubErrorMessage(input: string, ctx: ScrubContext = {}): string {
  let s = scrubText(input, ctx);
  if (ctx.viewer === "owner") return s;
  s = s.replace(/\bNode\.js v\d+\.\d+\.\d+\b/g, "Node.js <version>");
  s = s.replace(/\bnode v\d+\.\d+\.\d+\b/gi, "node <version>");
  return s;
}

/**
 * 回复残渣清理（SA 条 137）：只删「纯竖线行」与文末悬挂竖线，
 * 3+ 空行折为 2；围栏代码块逐字不动，表格行/行内竖线不动。幂等。
 */
export function cleanReplyText(input: string): string {
  const lines = String(input).split("\n");
  const out: string[] = [];
  let inFence = false;
  let blankRun = 0;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) {
      out.push(line);
      blankRun = 0;
      continue;
    }
    // 纯竖线行（残渣）删；表格分隔行（|---|）含 '-' 不在此列，是内容。
    if (/^[|｜]+$/.test(line.trim())) continue;
    if (line.trim() === "") {
      blankRun++;
      if (blankRun > 2) continue;
    } else {
      blankRun = 0;
    }
    out.push(line);
  }
  let text = out.join("\n");
  // loop87: a trailing pipe that closes a table row/separator is
  // content, not residue.
  const lastLine = out[out.length - 1]?.trim() ?? "";
  if (!lastLine.startsWith("|") && !lastLine.startsWith("｜")) {
    text = text.replace(/\s*[|｜]\s*$/, "");
  }
  return text;
}
