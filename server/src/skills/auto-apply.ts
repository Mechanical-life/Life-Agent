// Feature 2b — per-skill auto-apply toggle + page/task matching.
// Semantics (Liam-approved shape): a skill the user already enabled for
// a bot may additionally be marked "auto-apply": when the current page
// URL or the task text matches the skill's declared patterns/keywords,
// the skill is applied (injected / surfaced) without the user naming
// it. Hard limits, by construction:
//   - default OFF; the toggle alone never applies everywhere — at
//     least one URL pattern or keyword must match;
//   - auto-apply never enables a draft/unassigned/unconfirmed skill;
//   - auto-apply NEVER waives approval: approvalWaived is literally
//     false in every decision, and sensitive actions (send/pay/delete/
//     publish/login/…) always require approval (isSensitiveAction,
//     a superset of step-executor.ts SENSITIVE_STEP_RE).

export const AUTO_APPLY_PATTERNS_CAP = 20;
export const AUTO_APPLY_KEYWORDS_CAP = 20;
export const AUTO_APPLY_SELECT_CAP = 3;

export interface SkillAutoApplyConfig {
  enabled: boolean;
  urlPatterns: string[];
  keywords: string[];
  /** "any": URL or keyword hit applies. "all": every declared kind must hit. */
  matchMode: "any" | "all";
}

export const AUTO_APPLY_OFF: SkillAutoApplyConfig = {
  enabled: false, urlPatterns: [], keywords: [], matchMode: "any",
};

export interface AutoApplyConfigError { field: string; value: string; message: string }

const HOST_RE = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Validate one URL pattern. Accepted shapes:
 *   https://example.com/docs/*   http://*.example.com/*
 *   *.example.com/account/*      example.com/pricing
 * `*` is only a whole host label or a path glob. Refused: bare `*`,
 * wildcard-scheme/wildcard-host apply-everywhere, non-http(s) schemes, credentials,
 * ports, query/fragment (page identity is origin+path, cf. teach.ts
 * scrubTeachEvent dropping query strings), IP hosts.
 */
export function validateUrlPattern(raw: unknown): { ok: true; pattern: string } | { ok: false; message: string } {
  const s = String(raw ?? "").trim();
  if (!s) return { ok: false, message: "empty URL pattern" };
  if (s.length > 300) return { ok: false, message: "URL pattern too long" };
  if (/[\s\u0000-\u001f]/.test(s)) return { ok: false, message: "whitespace/control in URL pattern" };
  if (s.includes("?") || s.includes("#")) return { ok: false, message: "query/fragment not allowed in URL pattern" };
  if (s.includes("@")) return { ok: false, message: "credentials not allowed in URL pattern" };
  let rest = s;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(s);
  if (scheme) {
    const sch = (scheme[1] as string).toLowerCase();
    if (sch !== "http" && sch !== "https") return { ok: false, message: `scheme not allowed: ${sch}` };
    rest = s.slice(scheme[0].length);
  }
  const slash = rest.indexOf("/");
  const host = (slash === -1 ? rest : rest.slice(0, slash)).toLowerCase();
  const path = slash === -1 ? "/*" : rest.slice(slash);
  if (host === "*" || host === "*.*") return { ok: false, message: "apply-everywhere host refused" };
  if (host.includes(":")) return { ok: false, message: "ports not allowed in URL pattern" };
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host.replace(/^\*\./, ""))) return { ok: false, message: "IP host not allowed" };
  if (!HOST_RE.test(host)) return { ok: false, message: `invalid host in URL pattern: ${host.slice(0, 60)}` };
  if (!path.startsWith("/") || path.includes("..") || path.includes("\\")) {
    return { ok: false, message: "invalid path in URL pattern" };
  }
  try {
    const decodedPath = decodeURIComponent(path);
    if (decodedPath.split("/").some((seg) => seg === ".." || seg === ".") || decodedPath.includes("\\")) {
      return { ok: false, message: "invalid path in URL pattern" };
    }
  } catch {
    return { ok: false, message: "invalid path in URL pattern" };
  }
  const schemePart = scheme ? `${(scheme[1] as string).toLowerCase()}://` : "";
  return { ok: true, pattern: `${schemePart}${host}${path}` };
}

export function validateKeyword(raw: unknown): { ok: true; keyword: string } | { ok: false; message: string } {
  const s = String(raw ?? "").normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF\u2060\u00AD]/g, "")
    .trim().replace(/\s+/g, " ");
  if (s.length < 2) return { ok: false, message: "keyword too short (min 2 chars)" };
  if (s.length > 40) return { ok: false, message: "keyword too long (max 40 chars)" };
  if (/https?:\/\//i.test(s)) return { ok: false, message: "URLs belong in urlPatterns, not keywords" };
  return { ok: true, keyword: s };
}

/** Validate/normalise a config from UI/API/frontmatter input. */
export function parseAutoApplyConfig(input: unknown): { config: SkillAutoApplyConfig; errors: AutoApplyConfigError[] } {
  const errors: AutoApplyConfigError[] = [];
  const raw = (input && typeof input === "object" && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  /* loop104: unknown keys / wrong shapes are errors, never silently
     dropped or coerced (matchMode "ALL" used to become "any", a
     string urlPatterns vanished, execute:true was ignored). */
  const KNOWN = new Set(["enabled", "urlPatterns", "keywords", "matchMode", "auto-apply-urls", "auto-apply-keywords"]);
  for (const key of Object.keys(raw)) {
    if (!KNOWN.has(key)) errors.push({ field: key.slice(0, 40), value: "", message: `unknown auto-apply field "${key.slice(0, 40)}"` });
  }
  if (raw.enabled !== undefined && typeof raw.enabled !== "boolean" && raw.enabled !== "true" && raw.enabled !== "false") {
    errors.push({ field: "enabled", value: String(raw.enabled).slice(0, 40), message: "enabled must be boolean" });
  }
  if (raw.matchMode !== undefined && raw.matchMode !== "any" && raw.matchMode !== "all") {
    errors.push({ field: "matchMode", value: String(raw.matchMode).slice(0, 40), message: 'matchMode must be "any" or "all"' });
  }
  if (raw.urlPatterns !== undefined && !Array.isArray(raw.urlPatterns)) {
    errors.push({ field: "urlPatterns", value: "", message: "urlPatterns must be an array" });
  }
  if (raw.keywords !== undefined && !Array.isArray(raw.keywords)) {
    errors.push({ field: "keywords", value: "", message: "keywords must be an array" });
  }
  const enabled = raw.enabled === true || raw.enabled === "true";
  const patternsIn = Array.isArray(raw.urlPatterns) ? raw.urlPatterns
    : Array.isArray(raw["auto-apply-urls"]) ? raw["auto-apply-urls"] as unknown[] : [];
  const keywordsIn = Array.isArray(raw.keywords) ? raw.keywords
    : Array.isArray(raw["auto-apply-keywords"]) ? raw["auto-apply-keywords"] as unknown[] : [];
  if (patternsIn.length > AUTO_APPLY_PATTERNS_CAP) {
    errors.push({ field: "urlPatterns", value: "", message: `at most ${AUTO_APPLY_PATTERNS_CAP} URL patterns` });
  }
  if (keywordsIn.length > AUTO_APPLY_KEYWORDS_CAP) {
    errors.push({ field: "keywords", value: "", message: `at most ${AUTO_APPLY_KEYWORDS_CAP} keywords` });
  }
  const urlPatterns: string[] = [];
  for (const p of patternsIn.slice(0, AUTO_APPLY_PATTERNS_CAP)) {
    const v = validateUrlPattern(p);
    if (v.ok) { if (!urlPatterns.includes(v.pattern)) urlPatterns.push(v.pattern); }
    else errors.push({ field: "urlPatterns", value: String(p).slice(0, 80), message: v.message });
  }
  const keywords: string[] = [];
  for (const k of keywordsIn.slice(0, AUTO_APPLY_KEYWORDS_CAP)) {
    const v = validateKeyword(k);
    if (v.ok) { if (!keywords.some((x) => x.toLowerCase() === v.keyword.toLowerCase())) keywords.push(v.keyword); }
    else errors.push({ field: "keywords", value: String(k).slice(0, 80), message: v.message });
  }
  const matchMode = raw.matchMode === "all" ? "all" : "any";
  if (enabled && urlPatterns.length === 0 && keywords.length === 0 && errors.length === 0) {
    errors.push({ field: "enabled", value: "", message: "auto-apply needs at least one URL pattern or keyword" });
  }
  return { config: { enabled, urlPatterns, keywords, matchMode }, errors };
}

/** Frontmatter form: auto-apply: true / auto-apply-urls: [...] / auto-apply-keywords: [...] */
export function autoApplyFromFrontmatter(fm: Record<string, string | string[]>): { config: SkillAutoApplyConfig; errors: AutoApplyConfigError[] } {
  const flag = typeof fm["auto-apply"] === "string" ? fm["auto-apply"].normalize("NFKC").trim().toLowerCase() : "";
  const match = typeof fm["auto-apply-match"] === "string" ? fm["auto-apply-match"].normalize("NFKC").trim().toLowerCase() : "";
  return parseAutoApplyConfig({
    enabled: flag === "true" || flag === "yes" || flag === "1",
    urlPatterns: Array.isArray(fm["auto-apply-urls"]) ? fm["auto-apply-urls"] : fm["auto-apply-urls"] ? [fm["auto-apply-urls"]] : [],
    keywords: Array.isArray(fm["auto-apply-keywords"]) ? fm["auto-apply-keywords"] : fm["auto-apply-keywords"] ? [fm["auto-apply-keywords"]] : [],
    matchMode: match === "all" ? "all" : "any",
  });
}

function globToRegExp(glob: string): RegExp {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${esc}$`);
}

/** Match one validated pattern against a page URL (query/fragment ignored). */
export function matchUrlPattern(pattern: string, pageUrl: string): boolean {
  let url: URL;
  try { url = new URL(pageUrl); } catch { return false; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const v = validateUrlPattern(pattern);
  if (!v.ok) return false;
  const p = v.pattern;
  const scheme = /^([a-z]+):\/\//.exec(p);
  if (scheme && url.protocol !== `${scheme[1]}:`) return false;
  const rest = scheme ? p.slice(scheme[0].length) : p;
  const slash = rest.indexOf("/");
  const hostPat = rest.slice(0, slash);
  const pathPat = rest.slice(slash);
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const hostOk = hostPat.startsWith("*.")
    ? host === hostPat.slice(2) || host.endsWith(hostPat.slice(1)) // Chrome match-pattern semantics
    : host === hostPat;
  if (!hostOk) return false;
  return globToRegExp(pathPat).test(url.pathname || "/");
}

function keywordHit(keyword: string, haystack: string): boolean {
  const kw = keyword.normalize("NFKC").toLowerCase();
  const hay = haystack.normalize("NFKC").toLowerCase();
  if (/^[a-z0-9][a-z0-9 _-]*$/.test(kw)) {
    const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`).test(hay);
  }
  return hay.includes(kw); // CJK / mixed: substring
}

/* ---------------- sensitive actions: approval is never waived ---------------- */

const SENSITIVE_ACTION_RE =
  /submit|send|pay|buy|purchase|delete|remove|publish|post|confirm|checkout|transfer|withdraw|refund|login|log in|sign in|password|otp|install|uninstall|grant|revoke|invite|share|upload|提交|发送|支付|购买|付款|删除|发布|确认|下单|转账|提现|退款|登录|密码|验证码|安装|卸载|授权|撤销|邀请|分享|上传/i;

export function isSensitiveAction(action: string): boolean {
  /* loop104: fullwidth / invisible-split / CJK-spaced spellings of a
     sensitive verb must still flag approval-required. */
  const norm = String(action || "").normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF\u2060\u00AD\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, "$1");
  return SENSITIVE_ACTION_RE.test(norm);
}

export interface AutoApplySkillState {
  id: string;
  name: string;
  status: "draft" | "active";
  /** Assigned+enabled for this bot (existing assignment row). */
  assignedEnabled: boolean;
  scanLevel: "ok" | "warn" | "high";
  /** Risk confirmation on record for current content hash, if required. */
  riskConfirmed: boolean;
  needsConfirm: boolean;
  autoApply: SkillAutoApplyConfig;
}

export interface AutoApplyContext {
  pageUrl?: string | undefined;
  pageTitle?: string | undefined;
  taskText?: string | undefined;
  /** The concrete action about to run, if known (for approval flagging). */
  action?: string | undefined;
}

export interface AutoApplyDecision {
  skillId: string;
  apply: boolean;
  reasons: string[];
  matchedUrlPatterns: string[];
  matchedKeywords: string[];
  /** Always false: auto-apply is selection, not authorisation. */
  approvalWaived: false;
  /** True when the pending action is sensitive: approval card required. */
  approvalRequired: boolean;
  sensitive: boolean;
}

export function decideAutoApply(skill: AutoApplySkillState, ctx: AutoApplyContext): AutoApplyDecision {
  const sensitive = ctx.action ? isSensitiveAction(ctx.action) : false;
  const base: AutoApplyDecision = {
    skillId: skill.id, apply: false, reasons: [],
    matchedUrlPatterns: [], matchedKeywords: [],
    approvalWaived: false, approvalRequired: sensitive, sensitive,
  };
  /* loop104: decide re-validates the config it is handed — a persisted
     or hand-built config with an empty/1-char keyword used to match
     every task (apply-everywhere), bypassing parseAutoApplyConfig. */
  const rawCfg = skill.autoApply ?? AUTO_APPLY_OFF;
  const cfg: SkillAutoApplyConfig = {
    enabled: rawCfg.enabled === true,
    urlPatterns: (Array.isArray(rawCfg.urlPatterns) ? rawCfg.urlPatterns : [])
      .map((p) => validateUrlPattern(p)).filter((v) => v.ok).map((v) => (v as { pattern: string }).pattern),
    keywords: (Array.isArray(rawCfg.keywords) ? rawCfg.keywords : [])
      .map((k) => validateKeyword(k)).filter((v) => v.ok).map((v) => (v as { keyword: string }).keyword),
    matchMode: rawCfg.matchMode === "all" ? "all" : "any",
  };
  if (!cfg.enabled) { base.reasons.push("auto-apply off"); return base; }
  if (skill.status !== "active") { base.reasons.push("skill is draft"); return base; }
  if (!skill.assignedEnabled) { base.reasons.push("skill not enabled for this bot"); return base; }
  if (skill.needsConfirm && !skill.riskConfirmed) { base.reasons.push("risk confirmation outstanding"); return base; }
  if (cfg.urlPatterns.length === 0 && cfg.keywords.length === 0) {
    base.reasons.push("no URL patterns or keywords declared");
    return base;
  }
  if (ctx.pageUrl) {
    base.matchedUrlPatterns = cfg.urlPatterns.filter((p) => matchUrlPattern(p, ctx.pageUrl as string));
  }
  const haystack = `${ctx.taskText ?? ""}\n${ctx.pageTitle ?? ""}`;
  if (haystack.trim()) {
    base.matchedKeywords = cfg.keywords.filter((k) => keywordHit(k, haystack));
  }
  const urlHit = base.matchedUrlPatterns.length > 0;
  const kwHit = base.matchedKeywords.length > 0;
  if (cfg.matchMode === "all") {
    const urlNeeded = cfg.urlPatterns.length > 0;
    const kwNeeded = cfg.keywords.length > 0;
    base.apply = (!urlNeeded || urlHit) && (!kwNeeded || kwHit);
    base.reasons.push(base.apply ? "all declared match kinds hit" : "matchMode=all: not every declared kind hit");
  } else {
    base.apply = urlHit || kwHit;
    base.reasons.push(base.apply ? "pattern/keyword hit" : "no pattern or keyword hit");
  }
  if (base.apply && sensitive) {
    base.reasons.push("sensitive action: approval still required, auto-apply waives nothing");
  }
  return base;
}

/**
 * Pick auto-applied skills for a turn: deterministic order (URL hits
 * first, then more keyword hits, then name), capped so a page cannot
 * drag the whole library into context.
 */
export function selectAutoApplySkills(
  skills: readonly AutoApplySkillState[],
  ctx: AutoApplyContext,
  cap: number = AUTO_APPLY_SELECT_CAP,
): AutoApplyDecision[] {
  const byId = new Map<string, AutoApplySkillState>();
  for (const s of skills) if (!byId.has(s.id)) byId.set(s.id, s);
  /* loop104: duplicate ids select once, and the cap is clamped to
     AUTO_APPLY_SELECT_CAP (Infinity used to drag the whole library
     in; NaN silently selected none). */
  const limit = Number.isFinite(cap)
    ? Math.min(AUTO_APPLY_SELECT_CAP, Math.max(0, Math.floor(cap)))
    : AUTO_APPLY_SELECT_CAP;
  return [...byId.values()]
    .map((s) => decideAutoApply(s, ctx))
    .filter((d) => d.apply)
    .sort((a, b) =>
      (b.matchedUrlPatterns.length - a.matchedUrlPatterns.length) ||
      (b.matchedKeywords.length - a.matchedKeywords.length) ||
      String(byId.get(a.skillId)?.name ?? "").localeCompare(String(byId.get(b.skillId)?.name ?? "")))
    .slice(0, limit);
}
