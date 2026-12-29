import { scrubBrandLeaks } from './brand.js';
import { truncateChars } from './name-clean.js'; /* loopnight35 */

// Run-failure classification + summary sanitization (2026-11-22).
//
// One rule for every user surface: a run failure is shown ONLY as a
// failure class rendered into localized human copy. The raw upstream
// error text (real provider domains, internal failover wording, HTTP
// dumps) belongs in server logs, never in a title, summary or bubble.
// Classification happens server-side (this module); clients receive a
// class code and look the copy up in their i18n dictionary
// (failBusy / failDown / failAuth / failTimeout / failQuota /
// failLocked / failConfig / failUnknown in the chat and miniapp
// namespaces).

export const RUN_FAILURE_CLASSES = ['busy', 'down', 'auth', 'timeout', 'quota', 'locked', 'config', 'stale', 'unknown', 'context', 'nokey', 'tool', 'badreq'];
export const FAIL_DICT_KEY = {
  busy: 'failBusy',
  down: 'failDown',
  auth: 'failAuth',
  timeout: 'failTimeout',
  quota: 'failQuota',
  locked: 'failLocked',
  config: 'failConfig',
  stale: 'failStale',
  unknown: 'failUnknown',
  context: 'failContext',
  nokey: 'failNoKey',
  tool: 'failTool',
  badreq: 'failBadReq',
};

// Map a raw error (text and/or HTTP status / error code) to a class.
// Order matters: model_locked is recognized FIRST, before any status
// rule — the admission gate answers it with HTTP 403, and the generic
// 403→auth rule below would otherwise render a plan limit as "service
// credentials invalid", sending users and admins chasing a config that
// is not broken (2026-11-23). The config family is recognized SECOND,
// before the 503 rule: the framework answers "no model engine
// configured" fail-closed with HTTP 503, and rendering that as "busy"
// (or the credential wording as "auth") tells the user to retry a run
// that can never succeed until someone fixes the configuration —
// retrying is futile and the old unknown copy said exactly that
// (T-134, 2026-11-24). After that, the 503 family (busy / no capacity,
// including the failover-chain-exhausted dump) is checked before
// generic network wording, and auth before quota, so a 401 never
// reads as "busy".
const CONFIG_SIGNAL_RE = /unconfigured|no model engine|no engine\b|engine (?:is )?not configured|engine[-\s]unavailable|missing credentials?|credentials? (?:are )?missing|no credentials?\b|credential vault|no readable key|key missing|missing api[-\s]?key|未配置/;
export function classifyRunError(raw, status) {
  /* loop139: callers pass `status || code`; a provider error CODE
     ('insufficient_quota', 'rate_limit_exceeded', 'model_not_found')
     is not numeric, so Number() dropped it and an empty-message
     payload classified unknown on every face. A non-numeric string
     status is classification text, not a status. */
  const codeText = typeof status === 'string' && status.trim() && !/^\d+$/.test(status.trim()) ? status + ' ' : '';
  const text = (codeText + String(raw ?? '')).slice(0, 8192); /* loopnight32: regex scans over unbounded error dumps */
  const s = Number(status) || 0;
  const t = text.toLowerCase();
  if (t.includes('model_locked')) return 'locked';
  if (t.includes('byok_required')) return 'nokey';
  if (/context[_ -]?(length|window)|maximum context|too many tokens|prompt is too long|input is too long|context_length_exceeded/.test(t)) return 'context';
  if (/tool[^a-z]{0,24}(unavailable|not available|disabled|not found)|unknown tool|tool_not_found/.test(t)) return 'tool';
  // T-194: the gateway's OWN csrf refusal (a stale page token after a
  // server restart or session rotation) is a page-state problem, never
  // a credentials failure — it must be recognized BEFORE the generic
  // 403→auth rule, or a local gate rejection renders as "service
  // credentials invalid" and sends users chasing a config that is fine.
  if (t.includes('csrf')) return 'stale';
  /* loopcont35: the SITE session refusal (login_required) is a page-state
     problem, never the user's provider key — classifying its bare 401 as
     auth sent users to replace a working key. Stale = bounded auto-retry. */
  if (t.includes('login_required') || t.includes('sign_in_required')) return 'stale';
  if (CONFIG_SIGNAL_RE.test(t)) return 'config';
  /* loopcont36 unified order (compat classify mirror): quota before
     busy/429, explicit auth before badreq (a 401 body containing
     invalid_request must not read as badreq), 529 busy, 404 config,
     429 rate-limit busy unless quota wording. */
  if (s === 402 || /insufficient_quota|insufficient balance|insufficient_balance|no_credits|exceeded your current quota|insufficient funds|billing/.test(t)) return 'quota'; /* loop139: billing = quota, fw compat parity; a 429 billing hard-limit is not transient */
  if (s === 401 || t.includes('invalid api key') || t.includes('invalid_api_key')
    || t.includes('authentication_error') || t.includes('api key not valid') || /\b401\b/.test(t)) return 'auth';
  if (s === 404 || /model_not_found|model not found|no such model/.test(t)) return 'config';
  if (s === 400 || s === 422 || /invalid[_ -]?(parameter|request)|unsupported[_ -]?(parameter|value)|reasoning_content|tool_choice|invalid_request_error|unprocessable/.test(t)) return 'badreq';
  if (s === 503 || s === 529 || /\b503\b|\b529\b/.test(t) || t.includes('no capacity') || t.includes('overloaded')
    || t.includes('failover') || t.includes('service unavailable') || t.includes('temporarily unavailable')) return 'busy';
  /* loopnight36: explicit quota wording beats a bare 403 — providers
     answer insufficient balance / rate limit with 403, and rendering
     that as "check your key" blames the credential for a balance
     problem. Explicit auth wording and 401 still win; a bare 403
     with no signal keeps the auth class (decision 74 pending). */
  if (s === 401 || t.includes('invalid api key') || t.includes('invalid_api_key')
    || t.includes('unauthorized') || t.includes('authentication') || /\b401\b/.test(t)) return 'auth';
  if (t.includes('hosted_busy')) return 'busy';
  // loop183 mirror: explicit rate limit is transient busy
  // (auto-retry), balance wording stays quota.
  if ((/rate[_ -]?limit/.test(t) || t.includes('too many requests')) /* loop139: rate_limit_exceeded/rate_limited codes */
    && !t.includes('quota') && !t.includes('insufficient') && !t.includes('no_credits')) return 'busy';
  if (t.includes('quota') || t.includes('insufficient') || t.includes('no_credits')) return 'quota';
  if (s === 429 || /\b429\b/.test(t)) return 'busy'; /* loopcont36: bare 429 is rate-limit, not quota */
  if (s === 403 || /\b403\b/.test(t)) return 'auth';
  // T-156: the admission gate's concurrency refusal (hosted_busy,
  // HTTP 429) is 'busy', never 'quota' — named BEFORE the generic
  // 429 rule. A run parked on a confirmation card holds the
  // per-user slot, so the user's next attempt was refused as busy
  // but rendered as a plan/quota failure ("受套餐或额度限制") —
  // false on its face, and doubly false for quota-exempt users
  // (the owner). hosted_daily_limit stays 'quota': that one IS a
  // plan limit.
  if (t.includes('timeout') || t.includes('timed out') || t.includes('aborterror') || t.includes('etimedout') || s === 408 || s === 504 || /\b408\b|\b504\b/.test(t)) return 'timeout'; /* loop139: text-digit parity with miniapp mirror */
  if (s === 502 || /\b502\b/.test(t) || t.includes('econnrefused') || t.includes('fetch failed') || t.includes('network')
    || t.includes('enotfound') || t.includes('socket') || t.includes('unreachable') || t.includes('offline')) return 'down';
  // loop183 mirror: any other 5xx is transient down, never unknown
  // (unknown never auto-retries; restart-window sends parked dead).
  if (s >= 500 && s < 600) return 'down';
  return 'unknown';
}

// Raw-error fingerprint: text that must never be rendered as a title or
// summary. Two-sided discipline (dual-review round, 2026-11-22):
//  - STRONG signals are technical tokens and machine-shaped fragments
//    (errno names, resolver/stack tokens, IP:port, domain:port,
//    "error 503" / "returned error" upstream phrasing, HTTP dumps,
//    failover wording). Doubtful TECHNICAL tokens resolve strict —
//    sanitize. A natural-language title essentially never contains
//    these, so prose is safe.
//  - The WEAK signal is a bare domain: it only counts as a leak when it
//    rides with a failure context (an HTTP status code, or
//    failover/gateway/upstream wording). The old rule (domain + any of
//    post|get|status|error|failed) misfired on ordinary prose titles
//    like "Wrote a post about example.com error handling" — doubtful
//    NATURAL-LANGUAGE titles resolve lenient: keep.
const RAW_ERROR_RE = /(^|\s)run failed\s*(\([^)]*\))?\s*:/i; /* loop61: 'Run failed (overloaded): …' leaked English into notifications */
const RAW_MARKERS_RE = /failover|gateway\s*:/i;
const HTTP_DUMP_RE = /\bhttp\s+\d{3}\b|\bhttp\/[12](\.\d)?\s+\d{3}\b/i;
const TECH_TOKEN_RE = /\b(?:ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|AbortError|TCPConnectWrap|getaddrinfo)\b|\bsocket hang up\b|\bfetch failed\b/i;
const IP_PORT_RE = /\b\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}\b/;
const DOMAIN_RE = /\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|ai|dev|app|cn|xyz|co)\b/i;
const DOMAIN_PORT_RE = /\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|ai|dev|app|cn|xyz|co):\d{1,5}\b/i;
const UPSTREAM_ERR_RE = /\berror\s+\d{3}\b|\breturned\s+error\b/i;
const DOMAIN_FAIL_CTX_RE = /\bhttp\s*\d{3}\b|\bstatus(?:\s+code)?\s*\d{3}\b|\b[45]\d{2}\b|failover|gateway|upstream|上游/i;
export function looksLikeRawError(text) {
  const s = String(text ?? '').slice(0, 8192); /* loopnight32 */
  if (!s) return false;
  if (RAW_ERROR_RE.test(s) || RAW_MARKERS_RE.test(s) || HTTP_DUMP_RE.test(s)) return true;
  if (TECH_TOKEN_RE.test(s) || IP_PORT_RE.test(s) || DOMAIN_PORT_RE.test(s) || UPSTREAM_ERR_RE.test(s)) return true;
  // Weak signal, tightened: a bare domain needs a failure context
  // (HTTP code or failover/gateway/upstream wording) to count.
  if (DOMAIN_RE.test(s) && DOMAIN_FAIL_CTX_RE.test(s)) return true;
  return false;
}

export const TASK_COMPLETED_SENTINEL = 'Task completed';

// The localized display text for a failure class from a namespace
// dictionary (chat or miniapp). Falls back to the unknown-class copy,
// then to a neutral English string so a missing key never renders raw.
export function failureText(dict, cls) {
  const key = Object.prototype.hasOwnProperty.call(FAIL_DICT_KEY, cls) ? FAIL_DICT_KEY[cls] : FAIL_DICT_KEY.unknown; /* loopnight32 */
  const v = dict && (dict[key] || dict[FAIL_DICT_KEY.unknown]);
  return typeof v === 'string' && v ? v : 'Something went wrong. Please try again.';
}

// Sanitize a session/run summary for display as a title:
//  - the framework's hard-coded English "Task completed" sentinel →
//    the localized completed title (dict.taskCompleted);
//  - a "Run failed: …" string or anything matching the raw-error
//    fingerprint → the localized failure-class copy;
//  - anything else passes through the brand scrub (downstream
//    whitelabel patch, 2026-11-22: summaries are model text and take
//    the same self-reference-only scrub as the chat body before they
//    are presented as titles), trimmed and length-capped.
export function sanitizeSummary(text, dict) {
  const s = String(text ?? '').slice(0, 4096).trim(); /* loopnight32: scrub ran over the whole unbounded summary */
  if (!s) return s;
  if (s === TASK_COMPLETED_SENTINEL) return (dict && dict.taskCompleted) || s;
  /* loop61: the zero-call image-precheck summary is a fixed English
     sentence; render the localized copy instead of leaking it into
     notification/session titles. */
  if (/^Image generation is not configured\b/.test(s))
    return (dict && dict.imgNotCfg61) || s;
  if (looksLikeRawError(s)) return failureText(dict, classifyRunError(s));
  return truncateChars(scrubBrandLeaks(s).text, 300); /* loopnight35: code-unit slice split emoji at the cap */
}

// Sanitize a framework /state payload in place before it crosses to a
// client (dual-review round, 2026-11-22): the session summary goes
// through sanitizeSummary, and a run's raw error is stripped down to
// its classification — the payload keeps `run.failClass` only, exactly
// the SSE RUN_ERROR discipline (class code, never the original text).
// Used by
// both /state faces (hosted gateway + Mini App bridge).
export function sanitizeStatePayload(json, dict) {
  const st = json && typeof json === 'object' ? json.state : null;
  if (!st || typeof st !== 'object') return json;
  const sess = st.session;
  if (sess && typeof sess.summary === 'string') sess.summary = sanitizeSummary(sess.summary, dict);
  const run = st.run;
  if (run && typeof run === 'object' && run.error) {
    const raw = run.error;
    const text = typeof raw === 'string' ? raw : String(raw?.message || raw?.error || '');
    const status = raw && typeof raw === 'object' ? (raw.status || raw.code) : undefined;
    run.failClass = classifyRunError(text, status);
    delete run.error;
  }
  return json;
}
