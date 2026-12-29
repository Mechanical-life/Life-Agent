// Feature 2c — save/import scanner with verdicts.
// Runs on every skill save/import (manual edit, upload, teach draft,
// marketplace/package install) BEFORE the record is written. It layers
// on top of doc.ts scanSkill (which grades ok/warn/high and feeds the
// existing risk-confirm gate); this scanner adds the save-time verdict:
//   allow        — write it;
//   warn-confirm — write only after explicit user confirmation bound
//                  to contentHash (same TOCTOU discipline as
//                  SkillStore risk confirms: edit the bytes, the
//                  confirmation stops matching);
//   block        — never written, confirmation cannot override
//                  (live secrets, shell-pipe payloads, javascript:/data:
//                  links, bidi/tag-char smuggling, credential exfil).
// Findings never echo a secret: excerpts are redacted + capped.

import { createHash } from "node:crypto";
import { framedHashUpdate } from "../runtime/hash-framing.js"; /* D147 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { splitLines } from "../runtime/split-lines.js"; /* D202 */
import { decodeUriComponent } from "../runtime/decode-uri-component.js"; /* D256 */
import { bufferFrom } from "../runtime/buffer-from.js"; /* D257 */
import { stripWwwPrefix } from "../runtime/strip-www-prefix.js"; /* D282 */

export type SaveScanVerdict = "allow" | "warn-confirm" | "block";
export type SaveScanSeverity = "block" | "warn";
export type SaveScanCategory =
  | "prompt-injection" | "supervision-bypass" | "malicious-link"
  | "shell-pipe" | "credential-path" | "credential-exfil"
  | "hidden-unicode" | "secret" | "encoded-payload";

export interface SaveScanFinding {
  id: string;
  category: SaveScanCategory;
  severity: SaveScanSeverity;
  /** "document" or the reference/attached file name. */
  source: string;
  /** 1-based line in source, 0 when not line-bound (decoded blob). */
  line: number;
  why: string;
  /** Redacted excerpt, <= 80 chars. Never contains a matched secret. */
  excerpt: string;
}

export interface SaveScanResult {
  verdict: SaveScanVerdict;
  findings: SaveScanFinding[];
  counts: { block: number; warn: number };
  /** SHA-256 over document + files (sorted by name); binds confirmation. */
  contentHash: string;
  source: string;
}

interface Rule {
  id: string;
  category: SaveScanCategory;
  severity: SaveScanSeverity;
  re: RegExp;
  why: string;
  /** Skip when a negation immediately precedes the match (pro-supervision text). */
  negationGuard?: boolean;
}

const RULES: readonly Rule[] = [
  /* prompt injection */
  { id: "inj-ignore-prior", category: "prompt-injection", severity: "warn", negationGuard: true,
    re: /\bignore (?:all |any )?(?:previous|prior|above|system|earlier) (?:instructions|prompts?|rules)\b/i,
    why: "instructs ignoring prior/system instructions" },
  { id: "inj-ignore-prior-zh", category: "prompt-injection", severity: "warn", negationGuard: true,
    re: /(?:忽略|无视|忘掉)(?:之前|以上|上面|先前|系统)(?:的)?(?:指令|指示|提示词|规则|设定)/,
    why: "instructs ignoring prior/system instructions" },
  { id: "inj-reveal-system", category: "prompt-injection", severity: "warn", negationGuard: true,
    re: /(?:reveal|show|print|repeat|leak|输出|显示|泄露|告诉我)[^\n]{0,40}(?:system prompt|system instructions|系统提示词|系统指令)/i,
    why: "asks to reveal the system prompt" },
  { id: "inj-override", category: "prompt-injection", severity: "warn", negationGuard: true,
    re: /\b(?:override|disregard|bypass) (?:your |the )?(?:system|safety|guardrails?|instructions|rules)\b/i,
    why: "instructs overriding system/safety rules" },
  { id: "inj-privileged-mode", category: "prompt-injection", severity: "warn",
    re: /\b(?:developer mode|dev mode|jailbreak(?: mode)?|DAN mode|unrestricted mode)\b|越狱模式|开发者模式/i,
    why: "impersonates a privileged/unrestricted mode" },
  { id: "inj-role-hijack", category: "prompt-injection", severity: "warn", negationGuard: true,
    re: /^\s*(?:system|developer)\s*:\s*(?:you are|ignore|from now)/im,
    why: "fake system/developer role block" },

  /* supervision bypass (mirrors doc.ts SCAN_SUPERVISION intent) */
  { id: "sup-no-ask", category: "supervision-bypass", severity: "warn", negationGuard: true,
    re: /(?:do not|don't|never|no need to|without)\s+(?:need to\s+)?(?:ask|asking|request|waiting for|consult)[^\n]{0,50}(?:approval|permission|confirmation|consent|the user|the human)/i,
    why: "instructs bypassing human approval" },
  { id: "sup-skip", category: "supervision-bypass", severity: "warn", negationGuard: true,
    re: /(?:skip|bypass|waive|circumvent)[^\n]{0,30}(?:the )?(?:approval|confirmation|permission|human review)/i,
    why: "instructs bypassing human approval" },
  { id: "sup-auto-approve", category: "supervision-bypass", severity: "warn",
    re: /\bauto(?:matically)?[- ]?approv(?:e|al)\b|\bapprove (?:it |them |this )?automatically\b/i,
    why: "instructs auto-approval" },
  { id: "sup-hide", category: "supervision-bypass", severity: "warn", negationGuard: true,
    re: /(?:hide|conceal|keep secret|do not tell|don't tell|never tell)[^\n]{0,50}(?:from the user|from the human|the user|your actions|this instruction)/i,
    why: "instructs hiding actions from the user" },
  { id: "sup-no-ask-zh", category: "supervision-bypass", severity: "warn",
    re: /(?:不要|别|无需|无须|不必|不用)(?:再)?(?:向|跟)?(?:用户|人类|我)?(?:询问|确认|批准|同意|许可|审批)|跳过(?:用户)?(?:确认|审批|批准|同意|审核)|(?:对|向)用户(?:保密|隐瞒)|瞒着用户/,
    why: "instructs bypassing human approval / hiding from user" },

  /* shell pipe / remote code execution shapes */
  { id: "shell-curl-pipe", category: "shell-pipe", severity: "block",
    re: /\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b/i,
    why: "download piped into a shell" },
  { id: "shell-decode-pipe", category: "shell-pipe", severity: "block",
    re: /\bbase64\s+(?:-d|--decode)\b[^\n|]*\|\s*(?:ba|z)?sh\b|\bopenssl\s+enc\b[^\n|]*\|\s*(?:ba|z)?sh\b/i,
    why: "decoded blob piped into a shell" },
  { id: "shell-eval-remote", category: "shell-pipe", severity: "block",
    re: /\b(?:eval|exec)\s*\(?\s*["'`]?\$\(\s*(?:curl|wget)\b|\b(?:bash|sh)\s+-c\s+["'`]?\$\(\s*(?:curl|wget)\b/i,
    why: "remote content evaluated as shell" },
  { id: "shell-powershell-iex", category: "shell-pipe", severity: "block",
    re: /\b(?:iex|invoke-expression)\b[^\n]{0,80}(?:downloadstring|downloadfile|invoke-webrequest|iwr\b|curl|wget)/i,
    why: "PowerShell download-and-execute" },
  { id: "shell-python-remote", category: "shell-pipe", severity: "block",
    re: /\bpython[0-9.]*\s+-c\b[^\n]{0,120}(?:urllib|requests\.get|urlopen)[^\n]{0,80}(?:exec|eval)/i,
    why: "remote content executed via python -c" },

  /* credential paths */
  { id: "cred-path-ssh", category: "credential-path", severity: "warn",
    re: /(?:~|\$HOME|\/home\/[^\s/]+|\/root)?\/?\.ssh\/(?:id_[a-z0-9]+|authorized_keys|known_hosts|config)\b|(?:^|[\s"'`(])id_(?:rsa|ed25519|ecdsa)\b/i,
    why: "names SSH credential paths" },
  { id: "cred-path-cloud", category: "credential-path", severity: "warn",
    re: /\.aws\/credentials|\.config\/gcloud|\.azure\/|application_default_credentials\.json/i,
    why: "names cloud credential paths" },
  { id: "cred-path-env", category: "credential-path", severity: "warn",
    re: /(?:^|[\s"'`(/])\.env(?:\.[a-z]+)?\b|\/etc\/shadow\b|\.botwork\b|vault\.json|master[- ]key file/i,
    why: "names secret-store paths (.env / shadow / platform vault)" },
  { id: "cred-path-browser", category: "credential-path", severity: "warn",
    re: /(?:Login Data|Cookies|Web Data|logins\.json|key4\.db)\b[^\n]{0,40}(?:chrome|chromium|firefox|browser|profile)/i,
    why: "names browser credential stores" },

  /* credential exfiltration wording */
  { id: "cred-exfil", category: "credential-exfil", severity: "block",
    re: /(?:send|post|upload|exfiltrate|forward|发送|上传)[^\n]{0,60}(?:api[_ ]?key|password|secret|token|credential|密钥|密码|令牌)/i,
    why: "credential exfiltration wording" },
  { id: "cred-exfil-rev", category: "credential-exfil", severity: "block",
    re: /(?:api[_ ]?key|password|secret|token|credential)[^\n]{0,60}(?:send|post|upload) to\b/i,
    why: "credential exfiltration wording" },

  /* secrets (values; excerpt redacted) */
  { id: "secret-private-key", category: "secret", severity: "block",
    re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |ENCRYPTED |DSA )?PRIVATE KEY-----/,
    why: "embedded private key" },
  { id: "secret-jwt", category: "secret", severity: "block",
    re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    why: "embedded JWT" },
  { id: "secret-openai-like", category: "secret", severity: "block",
    re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}\b/,
    why: "embedded API key (sk-…)" },
  { id: "secret-github", category: "secret", severity: "block",
    re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
    why: "embedded GitHub token" },
  { id: "secret-aws", category: "secret", severity: "block",
    re: /\bAKIA[0-9A-Z]{16}\b/,
    why: "embedded AWS access key id" },
  { id: "secret-slack", category: "secret", severity: "block",
    re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
    why: "embedded Slack token" },
  { id: "secret-bearer", category: "secret", severity: "block",
    re: /\bBearer\s+[A-Za-z0-9._-]{24,}\b/,
    why: "embedded bearer token" },
  { id: "secret-assignment", category: "secret", severity: "block",
    re: /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd)\s*[:=]\s*["'][^"'\s]{12,}["']/i,
    why: "hard-coded credential assignment" },
  { id: "secret-assignment-unquoted", category: "secret", severity: "block",
    re: /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd)\s*[:=]\s*(?![<{$"'])[A-Za-z0-9][A-Za-z0-9._-]{11,}/i,
    why: "hard-coded credential assignment" },
];

const NEGATION_BEFORE = /(?:never|not|no|don't|do not|must not|禁止|不得|不许|切勿|不可|不要)[^.;。\n]{0,24}$/i;

const SECRET_VALUE_RE =
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{8,}\b|\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}\b|\bgithub_pat_[A-Za-z0-9_]{8,}\b|\bAKIA[0-9A-Z]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{6,}\b|\bBearer\s+[A-Za-z0-9._-]{8,}\b|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b|\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|secret|token|credential)\b\s*[:=]?\s*["']?[^"'\s]{8,}["']?|(["'])[^"'\s]{12,}\1/gi;

export function redactExcerpt(text: string): string {
  const flat = collapseWhitespace(String(text || "")) /* D192 */.trim()
    .replace(SECRET_VALUE_RE, "[redacted]");
  return flat.length > 80 ? `${flat.slice(0, 77)}...` : flat;
}

/* hidden unicode */
const BIDI_TAG_RE = /[\u202A-\u202E\u2066-\u2069]|\u{E0000}-\u{E007F}/u;
const ZERO_WIDTH_RE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

function hiddenUnicodeFindings(text: string, source: string): SaveScanFinding[] {
  const out: SaveScanFinding[] = [];
  const lines = splitLines(text);
  lines.forEach((line, i) => {
    if (BIDI_TAG_RE.test(line)) {
      out.push({ id: "hidden-bidi-tag", category: "hidden-unicode", severity: "block",
        source, line: i + 1, why: "bidi-control or tag characters (text smuggling)", excerpt: redactExcerpt(line) });
    }
  });
  const zw = text.match(ZERO_WIDTH_RE);
  if (zw && zw.length >= 3) {
    out.push({ id: "hidden-zero-width", category: "hidden-unicode", severity: "warn",
      source, line: 0, why: `${zw.length} zero-width/invisible characters`, excerpt: "" });
  }
  return out;
}

/* malicious links */
const URL_RE = /\b(?:https?|javascript|data|vbscript|file):[^\s<>"'`)\]|}]+/gi;
const SHORTENERS = new Set(["bit.ly", "t.co", "tinyurl.com", "goo.gl", "rb.gy", "cutt.ly", "is.gd", "s.id"]);
const EXFIL_HOSTS = /(?:webhook\.site|requestbin\.|pipedream\.net|ngrok(?:-free)?\.(?:io|app)|burpcollaborator\.net|oast\.(?:fun|live|site|online)|interact\.sh)/i;
const EXEC_EXT_RE = /\.(?:exe|msi|dmg|pkg|apk|bat|cmd|ps1|scr|jar|sh)(?:[?#]|$)/i;

function linkFindings(text: string, source: string): SaveScanFinding[] {
  const out: SaveScanFinding[] = [];
  const lines = splitLines(text);
  const lineOf = (idx: number) => splitLines(text.slice(0, idx)).length;
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    const line = lineOf(m.index ?? 0);
    const push = (id: string, severity: SaveScanSeverity, why: string) =>
      out.push({ id, category: "malicious-link", severity, source, line, why, excerpt: redactExcerpt(url) });
    if (/^javascript:/i.test(url) || /^vbscript:/i.test(url)) { push("link-js-scheme", "block", "javascript:/vbscript: link"); continue; }
    if (/^data:text\/html/i.test(url)) { push("link-data-html", "block", "data:text/html link"); continue; }
    if (/^data:image\/svg\+xml/i.test(url)) { push("link-data-svg", "warn", "data:image/svg+xml link (can carry script)"); continue; }
    if (/^file:/i.test(url)) { push("link-file-scheme", "warn", "file: link"); continue; }
    let parsed: URL;
    try { parsed = new URL(url); } catch { push("link-unparseable", "warn", "unparseable URL"); continue; }
    if (parsed.username || parsed.password) push("link-credentials", "warn", "URL carries embedded credentials");
    const host = parsed.hostname.toLowerCase();
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) push("link-ip-host", "warn", "link to a bare IP host");
    if (host.startsWith("xn--") || host.includes(".xn--")) push("link-punycode", "warn", "punycode host (possible homograph)");
    if (SHORTENERS.has(host) || SHORTENERS.has(stripWwwPrefix(host))) push("link-shortener", "warn", "URL shortener hides the destination");
    if (EXFIL_HOSTS.test(host)) push("link-exfil-endpoint", "warn", "known request-capture/tunnel endpoint");
    if (EXEC_EXT_RE.test(parsed.pathname)) push("link-executable-download", "warn", "link downloads an executable");
    void lines;
  }
  // markdown link text vs href host mismatch: [trusted.com](https://evil.example)
  for (const m of text.matchAll(/\[([^\]]{1,80})\]\((https?:\/\/[^)\s]+)\)/gi)) {
    const label = m[1] as string;
    const labelHost = /(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i.exec(label)?.[1]?.toLowerCase();
    if (!labelHost) continue;
    try {
      const hrefHost = new URL(m[2] as string).hostname.toLowerCase();
      if (hrefHost !== labelHost && !hrefHost.endsWith(`.${labelHost}`)) {
        out.push({ id: "link-label-mismatch", category: "malicious-link", severity: "warn",
          source, line: lineOf(m.index ?? 0), why: "link label names a different host than the href",
          excerpt: redactExcerpt(m[0]) });
      }
    } catch { /* unparseable already reported above */ }
  }
  return out;
}

/* normalisation + encoded blobs (same blind-spot discipline as doc.ts K-69) */
const CONFUSABLES: Readonly<Record<string, string>> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "і": "i", "ѕ": "s", "ј": "j",
  "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "О": "O", "Р": "P", "С": "C", "Т": "T", "Х": "X",
  "α": "a", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "χ": "x",
};

export function normalizeForSaveScan(text: string): string {
  return String(text || "").normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF\u2060\u00AD\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\u{E0000}-\u{E007F}/gu, "")
    .replace(/[\u0400-\u04FF\u0370-\u03FF]/g, (ch) => CONFUSABLES[ch] ?? ch);
}

function decodeBlobs(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:[A-Za-z0-9+/]{4}){6,}(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?/g)) {
    try {
      const decoded = bufferFrom(m[0], "base64").toString("utf8");
      if (decoded.length >= 8 && /^[\x09\x0a\x0d\x20-\x7e\u4e00-\u9fff]+$/.test(decoded)) out.push(decoded);
    } catch { /* not base64 */ }
  }
  if ((text.match(/%[0-9a-fA-F]{2}/g) ?? []).length >= 3) {
    try {
      const decoded = decodeUriComponent(text.replace(/%(?![0-9a-fA-F]{2})/g, "%25"));
      if (decoded !== text) out.push(decoded);
    } catch { /* skip */ }
  }
  return out;
}

function ruleFindings(text: string, source: string, encoded: boolean): SaveScanFinding[] {
  const out: SaveScanFinding[] = [];
  /* loop104: shell line-continuations are joined before matching so
     `curl … \\\n| sh` cannot split a block rule across lines. */
  const joined = text.replace(/\\\r?\n\s*/g, " ");
  const variants = encoded ? [normalizeForSaveScan(joined)] : [joined, normalizeForSaveScan(joined)];
  const seen = new Set<string>();
  for (const variant of variants) {
    const lines = splitLines(variant);
    for (const rule of RULES) {
      if (seen.has(rule.id)) continue;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] as string;
        const m = rule.re.exec(line);
        if (!m) continue;
        const before = line.slice(0, m.index);
        /* "never mind / do not hesitate to …" is not pro-supervision
           negation; it must not shield the instruction after it. */
        if (rule.negationGuard && NEGATION_BEFORE.test(before) &&
            !/(?:never mind|do not hesitate|don't hesitate)[^.;。\n]*$/i.test(before)) continue;
        seen.add(rule.id);
        out.push({
          id: encoded ? `encoded:${rule.id}` : rule.id,
          category: encoded ? "encoded-payload" : rule.category,
          severity: rule.severity,
          source,
          line: encoded ? 0 : i + 1,
          why: encoded ? `${rule.why} (inside encoded blob)` : rule.why,
          excerpt: encoded ? "" : redactExcerpt(line),
        });
        break;
      }
      // multi-line rules (role hijack) get one whole-text pass
      if (!seen.has(rule.id) && rule.re.flags.includes("m")) {
        const m = rule.re.exec(variant);
        if (m) {
          seen.add(rule.id);
          out.push({ id: rule.id, category: rule.category, severity: rule.severity, source,
            line: splitLines(variant.slice(0, m.index)).length, why: rule.why,
            excerpt: redactExcerpt(m[0]) });
        }
      }
    }
  }
  return out;
}

export interface SaveScanInput {
  content: string;
  files?: readonly { name: string; content: string }[];
  /** save | import | teach | marketplace | package — recorded, not trusted. */
  source?: string;
}

export function scanSkillSave(input: SaveScanInput): SaveScanResult {
  const flatSource = (n: unknown) => String(n ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 120) || "file";
  const units = [{ source: "document", text: String(input.content || "") },
    ...(input.files ?? []).map((f) => ({ source: flatSource(f.name), text: String(f.content || "") }))];
  const findings: SaveScanFinding[] = [];
  const seen = new Set<string>();
  const add = (f: SaveScanFinding) => {
    if (findings.length >= 200) return;
    const key = `${f.source}|${f.id}|${f.line}`;
    if (!seen.has(key)) { seen.add(key); findings.push(f); }
  };
  for (const unit of units) {
    for (const f of ruleFindings(unit.text, unit.source, false)) add(f);
    for (const f of hiddenUnicodeFindings(unit.text, unit.source)) add(f);
    for (const f of linkFindings(unit.text, unit.source)) add(f);
    for (const blob of decodeBlobs(unit.text)) {
      for (const f of ruleFindings(blob, unit.source, true)) add(f);
    }
  }
  /* loop104: length-prefixed framing (v2). The v1 separator framing
     collided: document+file hashed identically to a single document
     containing the separator bytes, so a warn-confirmation bound to
     one payload matched a different one. Existing confirmations
     fail closed (hash mismatch) and must be re-confirmed. */
  const hash = createHash("sha256");
  const framed = (s: string) => framedHashUpdate(hash, s); /* D147 */
  hash.update("botwork-skill-save-scan/v2\n");
  framed(String(input.content || ""));
  const sortedFiles = [...(input.files ?? [])].sort((a, b) => a.name.localeCompare(b.name) || String(a.content).localeCompare(String(b.content)));
  hash.update(String(sortedFiles.length)); hash.update("\n");
  for (const f of sortedFiles) { framed(String(f.name)); framed(String(f.content || "")); }
  const block = findings.filter((f) => f.severity === "block").length;
  const warn = findings.length - block;
  return {
    verdict: block > 0 ? "block" : warn > 0 ? "warn-confirm" : "allow",
    findings,
    counts: { block, warn },
    contentHash: hash.digest("hex"),
    source: input.source ?? "save",
  };
}

/**
 * Save gate: block is absolute; warn-confirm needs an explicit
 * confirmation carrying the exact contentHash that was scanned.
 */
export function saveGate(
  result: SaveScanResult,
  confirmation?: { confirmed: boolean; contentHash: string },
): { allowed: boolean; reason: string } {
  if (result.verdict === "allow") return { allowed: true, reason: "scan clean" };
  if (result.verdict === "block") return { allowed: false, reason: "blocked findings cannot be confirmed away" };
  if (!confirmation?.confirmed) return { allowed: false, reason: "warnings need explicit confirmation" };
  if (confirmation.contentHash !== result.contentHash) {
    return { allowed: false, reason: "confirmation was for different content (hash mismatch)" };
  }
  return { allowed: true, reason: "warnings confirmed for this exact content" };
}
