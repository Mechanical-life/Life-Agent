// Hooks 用户面（loopcont38，借 Claude Code Pre/PostToolUse 形态自研）：
// 用户自有规则在工具管线里做 permissionDecision allow|deny|ask。
// 安全界（security_audit 口径）：
// - deny 恒胜（任一命中 deny 即拒，allow 不能翻案）；
// - allow 只许把「本会弹卡」的 read/write 调用降为放行，exec/external
//   与 neverPromote 类永不因 hook 放行（hook 不是审批绕过通道）；
// - ask 强制弹卡（read 也不例外）；
// - 第三方脚本永不执行：规则只有声明式匹配（工具名 glob + 参数子串），
//   没有 command 字段，技能包里的脚本同理只扫描不运行。
// 规则存 personal store（bw38_hooks，按用户隔离）；管线经本模块的
// provider 注册表取规则（装配侧 server-main 注入），未注入＝无规则、
// 行为与 loopcont37 逐字一致。

export type HookEvent = "PreToolUse" | "PostToolUse";
export type HookDecision = "allow" | "deny" | "ask";

export interface HookRule {
  id: string;
  event: HookEvent;
  /** 工具名 glob：* 通配，如 shell_*、mcp.*、* */
  toolPattern: string;
  /** 可选：参数 JSON 子串（大小写不敏感），命中才生效 */
  argContains: string;
  decision: HookDecision;
  reason: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  /** loopcont47: legacy PostToolUse+allow — listed but never applies. */
  ineffective?: boolean;
}

export function validateHookRuleInput(input: {
  event?: unknown; toolPattern?: unknown; argContains?: unknown;
  decision?: unknown; reason?: unknown;
}): { event: HookEvent; toolPattern: string; argContains: string; decision: HookDecision; reason: string } {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("hook rule input must be an object");
  const event = input.event === "PostToolUse" ? "PostToolUse" : input.event === "PreToolUse" ? "PreToolUse" : null;
  if (!event) throw new Error("hook event must be PreToolUse or PostToolUse");
  /* loopcont47: overlong fields refuse loudly, never silent-slice.
     loopcont48: non-string fields refuse too (12345/["x"]/true used
     to coerce into stored patterns), length counts raw input. */
  for (const [field48, max48] of [["toolPattern", 120], ["argContains", 200], ["reason", 300]] as const) {
    const v48 = input[field48];
    if (v48 !== undefined && typeof v48 !== "string")
      throw new Error(`hook ${field48} must be a string`);
    if (typeof v48 === "string" && v48.length > max48)
      throw new Error(`hook ${field48} is too long (max ${max48} chars)`);
  }
  /* loopcont49 P3: explicit empty argContains stored as "" (matches
     everything, indistinguishable from omitted in effect but not in
     the record) — refuse loudly; omit the field to match all args. */
  if (typeof input.argContains === "string" && !input.argContains.trim())
    throw new Error("hook argContains must be non-empty when given; omit it to match all arguments");
  const toolPattern = String(input.toolPattern ?? "").trim().slice(0, 120);
  if (!toolPattern || !/^[A-Za-z0-9_.*-]+$/.test(toolPattern)) {
    throw new Error("hook toolPattern must be a tool-name glob like shell_* or mcp.*");
  }
  const decision = input.decision === "allow" || input.decision === "deny" || input.decision === "ask"
    ? input.decision : null;
  if (!decision) throw new Error("hook decision must be allow, deny or ask");
  /* loopcont46: PostToolUse+allow was a dead entry — the pipeline
     only honours deny/ask after execution, so the rule could be
     created, listed as on, and never do anything. Refuse loudly. */
  if (event === "PostToolUse" && decision === "allow")
    throw new Error("PostToolUse rules cannot use allow (the tool has already run); use deny to withhold the result or ask to flag it for review, or make it a PreToolUse allow rule");
  return {
    event, toolPattern, decision,
    argContains: String(input.argContains ?? "").trim().slice(0, 200),
    reason: String(input.reason ?? "").trim().slice(0, 300),
  };
}

export function hookToolMatches(pattern: string, tool: string): boolean {
  if (typeof pattern !== "string" || typeof tool !== "string") return false;
  /* loop94: iterative glob match. The old RegExp translation turned
     each * into .* — a stored pattern like ************z against a
     non-matching tool name backtracked catastrophically (>30s at
     12 stars) and froze every tool call in the pipeline. Consecutive
     stars collapse; the two-pointer scan is linear-ish. */
  const p = pattern.replace(/\*+/g, "*");
  let pi = 0, ti = 0, star = -1, mark = 0;
  while (ti < tool.length) {
    if (pi < p.length && p[pi] === tool[ti]) { pi++; ti++; }
    else if (pi < p.length && p[pi] === "*") { star = pi++; mark = ti; }
    else if (star >= 0) { pi = star + 1; ti = ++mark; }
    else return false;
  }
  while (pi < p.length && p[pi] === "*") pi++;
  return pi === p.length;
}

/* loop94: fold both sides of the argContains comparison — full-width
   （ｒｍ -ｒｆ), zero-width-joined, and extra-whitespace spellings of a
   denied argument used to slip past a deny rule verbatim. */
function foldHookArg94(s: string): string {
  return s.normalize("NFKC").replace(/[\u200b-\u200d\ufeff]/g, "")
    .toLowerCase().replace(/\s+/g, " ");
}

/* loop94: circular / BigInt / function args used to make
   JSON.stringify throw, argsText became "", and every argContains
   deny rule silently stopped matching (fail-open). Serialize with a
   replacer that keeps the readable parts; if even that fails, the
   caller treats deny/ask argContains rules as matching. */
function stringifyHookArgs94(args: unknown): { text: string; failed: boolean } {
  try {
    const seen = new WeakSet<object>();
    const text = JSON.stringify(args ?? {}, (_k, v: unknown) => {
      if (typeof v === "bigint") return `${v}n`;
      if (typeof v === "function" || typeof v === "symbol") return String(v);
      if (v && typeof v === "object") {
        if (seen.has(v)) return "[Circular]";
        seen.add(v);
      }
      return v;
    });
    return { text: foldHookArg94(text ?? "{}"), failed: false };
  } catch {
    return { text: "", failed: true };
  }
}

export interface HookVerdict {
  decision: HookDecision;
  rule: HookRule;
}

/** 命中判定：deny > ask > allow（同事件内）；无命中回 null。 */
export function evaluateHooks(
  rules: readonly HookRule[], event: HookEvent, tool: string, args: unknown,
): HookVerdict | null {
  /* loop94: a malformed stored rule (null entry, bogus decision,
     enabled:"false", non-string pattern/argContains) used to throw a
     bare TypeError through the pipeline or silently never match —
     a deny rule vanishing either way. Enabled-but-malformed now
     fails closed as HookProviderError (the pipeline's existing
     hook-unavailable path); disabled rules are skipped as before. */
  if (!Array.isArray(rules)) throw new HookProviderError();
  for (const r of rules) {
    if (!r || typeof r !== "object") throw new HookProviderError();
    if (r.enabled === false) continue;
    if (r.enabled !== true
      || (r.event !== "PreToolUse" && r.event !== "PostToolUse")
      || (r.decision !== "allow" && r.decision !== "deny" && r.decision !== "ask")
      || typeof r.toolPattern !== "string" || !r.toolPattern
      || (r.argContains !== undefined && typeof r.argContains !== "string"))
      throw new HookProviderError();
  }
  const { text: argsText, failed: argsFailed } = stringifyHookArgs94(args);
  const hits = rules.filter((r) => r.enabled && r.event === event
    && hookToolMatches(r.toolPattern, tool)
    && (!r.argContains
      || argsText.includes(foldHookArg94(r.argContains))
      || (argsFailed && r.decision !== "allow")));
  if (!hits.length) return null;
  for (const d of ["deny", "ask", "allow"] as const) {
    const rule = hits.find((r) => r.decision === d);
    if (rule) return { decision: d, rule };
  }
  return null;
}

/** allow 的放行界：只降 read/write 的弹卡，exec/external 永不。 */
export function hookAllowMayWaive(riskClass: string | undefined): boolean {
  return riskClass === "read" || riskClass === "write";
}

type HookRuleProvider = (actor?: { userId?: string }) => readonly HookRule[];
let provider: HookRuleProvider | undefined;
export function setHookRuleProvider(fn: HookRuleProvider | undefined): void { provider = fn; }
/* loopcont46: provider failure used to fail OPEN silently — a store
   error made every deny rule vanish. It now throws; the pipeline
   fails closed (Pre: refuse the call, Post: withhold the result)
   and says hook-unavailable instead of pretending no rules exist.
   No provider registered at all still means no rules (assembly
   without hooks keeps pre-38 behaviour). */
export class HookProviderError extends Error {
  constructor() { super("hook rules unavailable"); this.name = "HookProviderError"; }
}
export function hookRulesFor(actor?: { userId?: string }): readonly HookRule[] {
  if (!provider) return [];
  let rules: readonly HookRule[];
  try { rules = provider(actor) ?? []; } catch { throw new HookProviderError(); }
  /* loop94: a provider returning a non-array used to hand the
     pipeline a value that crashed evaluateHooks with a bare
     TypeError; fail closed through the same unavailable path. */
  if (!Array.isArray(rules)) throw new HookProviderError();
  return rules;
}
