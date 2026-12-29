// 错误人话映射层（loop300，human-fit P0-3）：内部错误码 → 三类人话。
//
// 背景（实测）：run 级失败已有 failure-class + sites FAIL_KEYS 分类，
// 但工具级失败只有 `Tool error (code): <英文校验/执行原文>` 一句
// 模型面文本，弱模型常把内部码与英文 invalid 原样转告用户；sites
// 面 errCodeText32 只覆盖少数码族，未知码无 message 时一律
// hostedDown（把 400 参数错说成「联系不上服务」），且个别面把
// payload.error 原码直出。本层是单一映射真源（botwork 侧），
// sites 前端 errCodeText32 按同一三类口径镜像家族规则（复用既有
// i18n 键，零新键）。
//
// 三类（human-fit 原文口径）：
//   retry   瞬时故障——可自重试/稍后再试，不用用户改东西；
//   config  配置/权限问题——重试没用，直达设置/连接/审批面；
//   clarify 理解/参数问题——给选项或请用户补一句，不猜不硬闯。
//
// 纪律：
//   - 内部码不丢：映射结果保留 code，管线照常落事件账与
//     ToolOutcome.code，结构化 details 另记 humanError 三字段；
//     人话只是新增的人面层，不替换内部码。
//   - 纯函数零 import 叶（同 calc-intent/arg-repair 纪律），
//     不引入环；未知码/空码/非字符串一律兜底人话，永不抛错、
//     永不把原码拼进人话句。
//   - humanEn 是模型转告用户的语义句（模型面英文口径，同既有
//     工具结果文本）；i18nKey 指向 sites chat 词典既有键，前端
//     直达面按用户语言取词。两面同义、不同载体。
//   - retry 只表示「这类故障值得再试」，不授权自动重放有副作用
//     的调用：note 明示副作用调用先确认结果再决定（钱/删除/外发
//     不自动重试，human-fit 边界）。

export type HumanErrorKind300 = "retry" | "config" | "clarify";

export type HumanErrorAction300 =
  | "retry-later"
  | "open-settings"
  | "ask-user"
  | "none";

export interface HumanError300 {
  /** 内部码原样保留（日志/结构化字段用，禁止直出人面）。 */
  code: string;
  kind: HumanErrorKind300;
  action: HumanErrorAction300;
  /** sites chat 词典既有键（15 语齐备，audit 核对）。 */
  i18nKey: string;
  /** 给用户的人话语义句（英文正本，模型按用户语言转告）。 */
  humanEn: string;
  /** 是否命中显式表/家族规则；false＝未知码兜底。 */
  known: boolean;
}

type Row300 = readonly [HumanErrorKind300, HumanErrorAction300, string, string];

const RETRY_TOOL: Row300 = ["retry", "retry-later", "failTool",
  "That tool could not finish just now. Nothing was changed by it; trying again in a moment may work."];
const RETRY_DOWN: Row300 = ["retry", "retry-later", "failDown",
  "The service could not be reached just now. Please try again in a little while."];
const RETRY_TIMEOUT: Row300 = ["retry", "retry-later", "failTimeout",
  "That took too long and timed out. Please try again."];
const CONFIG_API: Row300 = ["config", "open-settings", "failConfig",
  "This is not set up yet, so retrying will not help. Please finish the setup in Settings first."];
const CONFIG_AUTH: Row300 = ["config", "open-settings", "failAuth",
  "The provider rejected the credentials. Please check the key and model in Settings, then try again."];
const CONFIG_NOKEY: Row300 = ["config", "open-settings", "failNoKey",
  "No usable API key is connected yet. Connect your own API in Settings and this will work."];
const CONFIG_DENIED: Row300 = ["config", "open-settings", "approvalStoppedNote",
  "That step was not approved, so it did not run and nothing was saved or changed."];
const CLARIFY_VALUE: Row300 = ["clarify", "ask-user", "errInvalid",
  "One of the values was not right, so nothing ran. Please check it and try again, or tell me what you meant."];
const CLARIFY_NOTFOUND: Row300 = ["clarify", "ask-user", "errNotFound",
  "That could not be found — it may have been deleted or named differently. Please check and tell me which one you mean."];
const CLARIFY_TOO_BIG: Row300 = ["clarify", "ask-user", "hostedTooBig",
  "That is too large to handle as-is. Please use a smaller one, or split it up."];
const UNKNOWN_ROW: Row300 = ["retry", "retry-later", "failUnknown",
  "That did not finish. Please try again; if it keeps happening, tell me and we will try another way."];

/** 显式表：工具码（registry 全量 ToolError 码）+ 管线拒绝码 +
 *  run/site 高频码。unit 对源码枚举全量核对，新增码漏登记会响
 *  （落家族规则或兜底也响，逼登记时想清三类归属）。 */
export const HUMAN_ERROR_TABLE300: Readonly<Record<string, Row300>> = {
  // —— 瞬时：执行/网络/载体故障 ——
  "execution-failed": RETRY_TOOL,
  "tool-pipeline-error": RETRY_TOOL,
  "output-guardrail-error": RETRY_TOOL,
  "fetch-failed": RETRY_DOWN,
  "extract-failed": RETRY_TOOL,
  "extract-timeout": RETRY_TIMEOUT,
  "eye-capture-failed": RETRY_TOOL,
  "eye-no-frame": RETRY_TOOL,
  "eye-watch-failed": RETRY_TOOL,
  "eye-watch-feature-failed": RETRY_TOOL,
  "io-error": RETRY_TOOL,
  "mcp-closed": RETRY_DOWN,
  "mcp-error": RETRY_TOOL,
  "mcp-spawn-failed": RETRY_TOOL,
  "mcp-tool-error": RETRY_TOOL,
  "peer-io-error": RETRY_TOOL,
  "peer-memory-unavailable": RETRY_DOWN,
  "peer-unavailable": RETRY_DOWN,
  "sandbox-unavailable": RETRY_DOWN,
  "subtitle-failed": RETRY_TOOL,
  "approver-error": RETRY_TOOL,
  "hook-unavailable": RETRY_TOOL,
  "action-ledger-unavailable": RETRY_TOOL,
  "hosted_busy": ["retry", "retry-later", "hostedBusy",
    "The assistant is still busy with the previous task. Please wait for it to finish, then send again."],
  "run-active": ["retry", "retry-later", "hostedBusy",
    "The assistant is still busy with the previous task. Please wait for it to finish, then send again."],
  "rate_limited": ["retry", "retry-later", "errRate",
    "That was a bit too frequent. Please wait a moment and try again."],
  "runtime_offline": RETRY_DOWN,
  "bot_not_ready": ["retry", "retry-later", "errBotNotReady",
    "The assistant is not ready yet. Please try again in a moment."],
  // —— 配置：设置/凭据/权限/审批面 ——
  "mcp-endpoint-invalid": CONFIG_API,
  "vision-relay-missing": CONFIG_API,
  "platform-not-covered": CONFIG_API,
  "eye-grant-failed": CONFIG_API,
  "mcp-skill-refused": CONFIG_API,
  "peer-no-workspace": CONFIG_API,
  "approval-unavailable": CONFIG_API,
  "unattended-external-not-admitted": CONFIG_API,
  "list-blocked": CONFIG_DENIED,
  "hook-denied": CONFIG_DENIED,
  "hook-post-denied": CONFIG_DENIED,
  "protected-path": CONFIG_DENIED,
  "byok_required": CONFIG_NOKEY,
  "login_required": ["config", "open-settings", "errConfirm",
    "Your session is no longer valid. Please refresh and sign in again to continue."],
  "sign_in_required": ["config", "open-settings", "errConfirm",
    "Your session is no longer valid. Please refresh and sign in again to continue."],
  "csrf": ["config", "open-settings", "failStale",
    "This page is out of date. Please refresh it and try again."],
  "workspace_full": ["config", "open-settings", "hostedQuotaFull",
    "Your file space is full. Please download what you need and free some space first."],
  // —— 理解：参数/对象/选择问题，给选项 ——
  "invalid-args": CLARIFY_VALUE,
  "edited-args-invalid": CLARIFY_VALUE,
  "bad-args": CLARIFY_VALUE,
  "bad_args": CLARIFY_VALUE,
  "bad_action": CLARIFY_VALUE,
  "bad_request": CLARIFY_VALUE,
  "bad-name": CLARIFY_VALUE,
  "invalid-depth": CLARIFY_VALUE,
  "invalid-path": CLARIFY_VALUE,
  "invalid-pattern": CLARIFY_VALUE,
  "invalid-session": CLARIFY_VALUE,
  "invalid-target": CLARIFY_VALUE,
  "mcp-task-invalid": CLARIFY_VALUE,
  "unknown-tool": ["clarify", "ask-user", "failTool",
    "That tool is not available here. Please try again, or switch to another model."],
  "not-found": CLARIFY_NOTFOUND,
  "not_found": CLARIFY_NOTFOUND,
  "bot_not_found": ["clarify", "ask-user", "errBotNotFound",
    "That assistant could not be found — it may have been deleted."],
  "plugin-not-found": CLARIFY_NOTFOUND,
  "edit-not-found": CLARIFY_NOTFOUND,
  "original-not-found": CLARIFY_NOTFOUND,
  "no-snapshot": CLARIFY_NOTFOUND,
  "no-sources": CLARIFY_NOTFOUND,
  "citation-missing": CLARIFY_NOTFOUND,
  "already-exists": ["clarify", "ask-user", "errInvalid",
    "That already exists, so nothing was overwritten. Please pick another name, or tell me to replace it."],
  "binary-file": CLARIFY_VALUE,
  "peer-binary-file": CLARIFY_VALUE,
  "is-directory": CLARIFY_VALUE,
  "not-a-directory": CLARIFY_VALUE,
  "not-a-file": CLARIFY_VALUE,
  "not-empty": CLARIFY_VALUE,
  "not-html": CLARIFY_VALUE,
  "nothing-to-package": CLARIFY_VALUE,
  "unsupported-format": CLARIFY_VALUE,
  "too-large": CLARIFY_TOO_BIG,
  "output-too-large": CLARIFY_TOO_BIG,
  "too-many-files": CLARIFY_TOO_BIG,
  "file_too_large": CLARIFY_TOO_BIG,
  "frame_too_large": CLARIFY_TOO_BIG,
  "too_large": CLARIFY_TOO_BIG,
  "approval-binding-mismatch": CLARIFY_VALUE,
  "action-id-collision": CLARIFY_VALUE,
  "action-already-recorded": CLARIFY_VALUE,
  "job-cancelled": ["clarify", "none", "enStCancelled",
    "That was cancelled, so it did not finish and nothing was changed by it."],
};

/** 家族规则（顺序即优先级）：sites bad*NNN 参数守卫、invalid-*
 *  校验、*_not_found、*-unavailable、*-timeout、凭据/额度类。
 *  只认码形，不扫 message 文本（同 failure-class 纪律）。 */
const FAMILY_RULES300: readonly (readonly [RegExp, Row300])[] = [
  [/^bad[a-z]+[0-9]+$/, CLARIFY_VALUE],            // badmarketsubmit258 / badgoalpage292 …
  [/^bad_[a-z0-9_]+$/, CLARIFY_VALUE],             // bad_fields168 / bad_ids …
  [/^bad-[a-z0-9-]+$/, CLARIFY_VALUE],
  [/^invalid[-_][a-z0-9_-]*$/, CLARIFY_VALUE],     // invalid-args / invalid_parameter …
  [/^[a-z0-9_]+_not_found$/, CLARIFY_NOTFOUND],
  [/^[a-z0-9-]+-not-found$/, CLARIFY_NOTFOUND],
  [/timeout$/, RETRY_TIMEOUT],
  [/unavailable$/, RETRY_DOWN],
  [/rate[_-]?limit/, ["retry", "retry-later", "errRate",
    "That was a bit too frequent. Please wait a moment and try again."]],
  [/quota|insufficient|no_credits|balance/, ["config", "open-settings", "failQuota",
    "The provider balance or quota is not enough for this run. Please check it in the provider console, then try again."]],
  [/invalid[_-]?api[_-]?key|authentication|unauthorized|forbidden/,
    CONFIG_AUTH],
  [/not[_-]?configured|unconfigured|missing[_-]?key|no[_-]?key/,
    CONFIG_API],
  [/context[_-]?(length|window|exceeded)/,
    ["clarify", "ask-user", "failContext",
      "This conversation is too long for the model to see. Please start a new chat, or trim earlier content and try again."]],
  [/too[_-]?(large|big|many|long)|_limit$|limit[_-]?exceeded/,
    ["clarify", "ask-user", "errCountLimit35",
      "That hit a size or count limit. Please use less, or remove some first, then try again."]],
  [/required$/, CLARIFY_VALUE],                    // title_required / pubkey_required …
  [/unreachable$/, RETRY_DOWN],                    // gateway_unreachable …
  [/too[_-]?fast$|^rate$/, ["retry", "retry-later", "errRate",
    "That was a bit too frequent. Please wait a moment and try again."]],
  [/expired$/, ["config", "open-settings", "errConfirm",
    "Your session is no longer valid. Please refresh and sign in again to continue."]],
  [/(_off|_disabled)$/, CONFIG_API],               // auto_update_off / human_disabled
  [/^(invalid|bad|empty|nocode|email|pw|human|muted|gone|exists|conflict)$/,
    CLARIFY_VALUE],
  [/^(not_|no_)/, CLARIFY_VALUE],                  // not_member / no_ticket …
  [/mismatch$|_done$|^bundle_/, CLARIFY_VALUE],
  [/denied|blocked|refused|not[_-]?allowed/, CONFIG_DENIED],
  [/failed$|error$/, RETRY_TOOL],
];

/** 内部码 → 三类人话。未知/空/非字符串兜底 failUnknown 人话，
 *  原码只留在 code 字段，绝不拼进 humanEn。 */
export function humanErrorFor300(code: unknown): HumanError300 {
  const raw = typeof code === "string" ? code.trim() : "";
  const exact = raw ? HUMAN_ERROR_TABLE300[raw] : undefined;
  if (exact) {
    return { code: raw, kind: exact[0], action: exact[1],
      i18nKey: exact[2], humanEn: exact[3], known: true };
  }
  if (raw) {
    const lower = raw.toLowerCase();
    for (const [re, row] of FAMILY_RULES300) {
      if (re.test(lower)) {
        return { code: raw, kind: row[0], action: row[1],
          i18nKey: row[2], humanEn: row[3], known: true };
      }
    }
  }
  return { code: raw, kind: UNKNOWN_ROW[0], action: UNKNOWN_ROW[1],
    i18nKey: UNKNOWN_ROW[2], humanEn: UNKNOWN_ROW[3], known: false };
}

const KIND_GUIDANCE300: Readonly<Record<HumanErrorKind300, string>> = {
  retry:
    "This looks transient: you may retry a read-only call yourself; " +
    "for a call with side effects (sending, paying, deleting, writing) " +
    "do not replay it blindly — check whether it already took effect first.",
  config:
    "Retrying unchanged will not help: point the user to the relevant " +
    "Settings/connection/approval surface instead of trying again.",
  clarify:
    "Do not guess: ask the user one short question with concrete " +
    "options, or fix the value yourself only if the right value is " +
    "unambiguous from the conversation.",
};

/** 模型面后缀行（管线 finish 单一收口追加）：给模型转告用户的人话
 *  语义 + 三类下一步纪律 + 禁直出内部码/英文校验原文。原
 *  `Tool error (code): …` 前缀逐字保留（模型自纠仍读原文），
 *  本行只管人面转告口径。 */
export function formatHumanErrorNote300(code: unknown): string {
  const h = humanErrorFor300(code);
  return `\n[human] Tell the user in their own language, in plain words: ` +
    `"${h.humanEn}" ${KIND_GUIDANCE300[h.kind]} ` +
    `Never quote the internal error code or the English validation ` +
    `text above to the user.`;
}
