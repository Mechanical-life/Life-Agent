// 失败分类器（503 真兜底批，2026-11-22；设计正本
// goals/agent/hidden_files/failover-fallback-design-2026-11-22.md
// §四＋§八 P0-4）。职责单一：把 run 尾 catch 点拿到的**错误对象**
// 归类成用户面安全的五类码，并据此生成固定句式 summary——上游
// 原文（域名/状态/错误体/内部术语）从此不再进 summary，只进内部
// 字段 errorDetail（见 errorDetailOf 与 types.ts 的字段契约）。
//
// 判定纪律（两层，界限钉死）：
//   第一层只读结构化字段——AccessError 的 status/code 与 Error
//   的 cause 链上各节点的 status/code；不对任何 message 文本做
//   模式匹配（auth 类复用 key-ledger 既有 isAuthError，是唯一经
//   批准复用的既有判定，其内部回落口径随它）。
//   第二层**仅**对 code === "failover-exhausted" 这一种网关自产
//   错误开放：它自身无 status、retryable=false，末端错误的状态
//   只活在它 message 内嵌的末次错误文本里（网关自家格式
//   "gateway: failover chain exhausted (last error: …)"，非用户
//   文本）——只许扫这一串内嵌文本求末端状态。除此之外的任何
//   错误一律不许走文本匹配（测试钉死此界限）。
import { AccessError, isAuthError } from "../../access/index.js";
import { scrubErrorMessage } from "../redact.js";

/** 失败分类码（用户面安全：可随 summary 进标题/失败文案）。 */
export type FailureClass =
  | "overloaded"
  | "provider-unreachable"
  | "auth"
  | "upstream-error"
  | "unknown";

/** 按类固定人话句（设计 §四.2 逐字冻结；与既有 summary 同语＝英文）。 */
export const FAILURE_CLASS_MESSAGES: Readonly<Record<FailureClass, string>> = {
  overloaded: "The service is busy right now — please try again in a little while.",
  "provider-unreachable": "The service could not be reached — please try again later.",
  auth: "The service rejected our access — this is being looked into.",
  "upstream-error": "The service returned an error — please try again later.",
  unknown: "Something went wrong while running this task — please try again.",
};

/** summary 固定句式（设计 §四.2）：`Run failed (${failureClass}): ${人话句}`。 */
export function failureSummary(failureClass: FailureClass): string {
  // 坏分类码（loop91）：不许产出 "undefined" 进用户面，回落 unknown。
  const cls = failureClass in FAILURE_CLASS_MESSAGES ? failureClass : "unknown";
  return `Run failed (${cls}): ${FAILURE_CLASS_MESSAGES[cls]}`;
}

/** 网络类 cause code（Node fetch/undici 与系统调用的不可达形态）。 */
const NETWORK_CAUSE_CODES: ReadonlySet<string> = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNABORTED",
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

/** 错误对象链：自身＋cause 链（防环、封顶深度）。 */
function errorChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  const seen = new Set<unknown>();
  let cursor: unknown = error;
  while (cursor !== undefined && cursor !== null && chain.length < 6 && !seen.has(cursor)) {
    seen.add(cursor);
    chain.push(cursor);
    // cause getter/Proxy 抛错（loop91）：分类器在 run 尾 catch 点运行，
    // 自己再抛等于终局无分类；读不到就停链。
    try {
      cursor =
        typeof cursor === "object" && "cause" in cursor
          ? (cursor as { cause?: unknown }).cause
          : undefined;
    } catch {
      break;
    }
  }
  return chain;
}

function statusOf(node: unknown): number | undefined {
  if (!(node instanceof AccessError)) return undefined;
  // NaN/越界 status（loop91）：不是 HTTP 状态，不许落账/判 upstream。
  const s = node.status;
  return typeof s === "number" && Number.isInteger(s) && s >= 100 && s <= 599 ? s : undefined;
}

function codeOf(node: unknown): string | undefined {
  if (node instanceof AccessError) return node.code;
  try {
    if (typeof node === "object" && node !== null && "code" in node) {
      const code = (node as { code?: unknown }).code;
      return typeof code === "string" ? code : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * 第二层（界限见文件头）：仅 failover-exhausted 的 message 内嵌
 * 末端状态可读——取**最后一个** HTTP 状态码（末次错误即链尾那
 * 次尝试）与 overloaded/rate_limit 字样、网络 code 字样。
 */
function classifyEmbeddedTerminal(message: string): FailureClass | null {
  const matches = [...message.matchAll(/HTTP (\d{3})\b/g)];
  const statuses = matches.map((m) => Number(m[1]));
  const lastStatus = statuses.at(-1);
  // 词样作用域（loop91）：多个状态时，overloaded/rate_limit/网络词只认
  // 末次状态之后的那段——先前尝试的 503 overloaded 不许盖过末次 401
  // （否则 auth 故障被误报「服务忙」且触发无谓兜底重试）。单一状态时
  // 词样可在状态前（"rate limit HTTP 403" 仍判限流，保 Fable 口径）。
  const scope =
    matches.length > 1
      ? message.slice(matches.at(-1)!.index)
      : matches.length === 1
        ? // 单状态：词样只认状态所在分段（; 或换行分隔）——
          // "rate_limit seen; final HTTP 403" 的 rate_limit 是先前尝试，
          // "rate limit HTTP 403" 同段仍判限流。
          message.slice(
            Math.max(
              message.lastIndexOf(";", matches[0]!.index),
              message.lastIndexOf("\n", matches[0]!.index),
            ) + 1,
          )
        : message;
  if (lastStatus === 503 || lastStatus === 529 || /overloaded/i.test(scope)) return "overloaded";
  // 限流（稳定性修复批，2026-11-23）：末端错误体内嵌 rate_limit
  // 字样或末次状态 429＝上游限流，与 503 同归 overloaded（服务忙、
  // 稍后再试），不许被下面的 403→auth 误吞（Fable 以 403 回限流）。
  if (/rate_limit|rate limit/i.test(scope) || lastStatus === 429) return "overloaded";
  if (lastStatus === 401 || lastStatus === 403) return "auth";
  for (const code of NETWORK_CAUSE_CODES) {
    if (new RegExp(`\\b${code}\\b`).test(scope)) return "provider-unreachable";
  }
  if (/fetch failed/i.test(scope)) return "provider-unreachable";
  if (lastStatus !== undefined) return "upstream-error";
  return null;
}

/**
 * 终局失败的 HTTP 状态（纯函数，T-169 F1）：与 classifyFailure
 * 同两层纪律——第一层只读错误链上 AccessError 节点的结构化
 * status（自外向内取第一个带 status 的节点）；第二层仅对
 * failover-exhausted 开放，取其 message 内嵌的**最后一个** HTTP
 * 状态码（与 classifyEmbeddedTerminal 同口径）。其余形态一律
 * undefined，不编数。用途单一：随 loop/finished 内部字段落账，
 * 供 protocol 层派生 servedPriorStatus（站点据 402 判 quota、
 * 401/403 判 auth）——分类码本身分不出 402 与普通上游错误时，
 * 状态码是唯一判据。
 */
export function failureStatusOf(error: unknown): number | undefined {
  const chain = errorChain(error);
  for (const node of chain) {
    const status = statusOf(node);
    if (status !== undefined) return status;
  }
  const head = chain[0];
  if (head instanceof AccessError && head.code === "failover-exhausted") {
    const statuses = [...head.message.matchAll(/HTTP (\d{3})\b/g)].map((m) => Number(m[1]));
    return statuses.at(-1);
  }
  return undefined;
}

/**
 * 失败分类（纯函数，只许在 agent-loop 的 run 尾 catch 点与引擎
 * 归因点调用——与 classifyWallSignal 同纪律：副调用失败在各自
 * 层内降级、永不到达此处）。
 */
export function classifyFailure(error: unknown): FailureClass {
  const chain = errorChain(error);
  // —— 第一层：结构化字段 ——
  // overloaded：任一节点 status 503，或 code 含 overloaded，或
  // 限流类（code=upstream-rate-limit／status 429——传输层已按错误
  // 体结构化字段把 403 形态的限流改判此 code，见 access/http.ts；
  // 限流与 503 同为「服务忙」语义，归 overloaded 触发兜底与重试，
  // 不许落到下方 403→auth）。
  for (const node of chain) {
    if (statusOf(node) === 503 || statusOf(node) === 529) return "overloaded";
    if (statusOf(node) === 429) return "overloaded";
    if (node instanceof AccessError && node.providerClass === "rate-limit") return "overloaded";
    const code = codeOf(node);
    if (code !== undefined && /overloaded/i.test(code)) return "overloaded";
    if (code === "upstream-rate-limit") return "overloaded";
  }
  // provider-unreachable：传输层 code 或 cause 链上的网络 code。
  for (const node of chain) {
    const code = codeOf(node);
    if (code === "upstream-network" || code === "upstream-timeout") {
      return "provider-unreachable";
    }
    if (code !== undefined && NETWORK_CAUSE_CODES.has(code)) {
      return "provider-unreachable";
    }
    if (node instanceof Error && node.name === "TimeoutError") {
      return "provider-unreachable";
    }
  }
  // —— 第二层：仅 failover-exhausted 读其内嵌末端状态 ——
  // 置于 auth 判定之前：failover 的 message 是网关拼装的复合文本
  // （含末次错误全文），若先走 isAuthError 的 message 回落，末次
  // 错误正文里的杂词会污染分类——内嵌状态以第二层为准。
  const head = chain[0];
  if (head instanceof AccessError && head.code === "failover-exhausted") {
    const embedded = classifyEmbeddedTerminal(head.message);
    if (embedded !== null) return embedded;
    // 内嵌文本无可读状态：链整体耗尽本身即上游侧事实，归
    // upstream-error（与 classifyWallSignal 对链耗尽的口径一致）。
    return "upstream-error";
  }
  // auth：status 401/403（设计 §四.1）或 key-ledger 既有判定
  // isAuthError（逐节点求值，含 cause 链）。
  for (const node of chain) {
    const status = statusOf(node);
    if (status === 401 || status === 403) return "auth";
    try {
      if (isAuthError(node)) return "auth";
    } catch {
      // message getter 抛错的节点跳过，不许分类器再抛（loop91）。
    }
  }
  // upstream-error：其余带 status 的上游错误。
  for (const node of chain) {
    if (statusOf(node) !== undefined) return "upstream-error";
  }
  return "unknown";
}

/**
 * 内部错误全文（errorDetail 的唯一成形点）：原始 message 经既有
 * scrub（kernel/redact 的 scrubErrorMessage）脱密，再对错误对象
 * （含 cause 链）上 apiKey/baseUrl 字段的**值**做结构级剔除——
 * 值出现在文本任何位置都替换掉。本字段**内部专用**：只许进
 * loop/finished 的内部字段与日志，禁止进任何投影/标题/用户面
 * （契约见 types.ts LoopRunResult.errorDetail）。
 */
export function errorDetailOf(error: unknown): string {
  let raw: string;
  try {
    raw =
      error instanceof Error
        ? error.message
        : typeof (error as { message?: unknown })?.message === "string"
          ? (error as { message: string }).message
          : String(error);
  } catch {
    raw = "unknown error";
  }
  let detail = scrubErrorMessage(raw);
  // 凭据字段值收集（loop91）：独立深走 cause 链（封顶 32、防环、getter
  // 安全）——旧口径借 errorChain 的 6 层封顶，深层节点上的 apiKey 值
  // 出现在顶层 message 时漏 scrub。值长 <4 不替换（"a" 会把正文打碎，
  // 真凭据远长于此；短串由 scrubErrorMessage 的形态规则兜）。
  const seen = new Set<unknown>();
  let cursor: unknown = error;
  for (let depth = 0; depth < 32 && cursor !== null && typeof cursor === "object" && !seen.has(cursor); depth++) {
    seen.add(cursor);
    const record = cursor as Record<string, unknown>;
    for (const field of ["apiKey", "baseUrl"] as const) {
      try {
        const value = record[field];
        if (typeof value === "string" && value.length >= 4) {
          detail = detail.split(value).join("***");
        }
      } catch {
        // getter 抛错跳过该字段。
      }
    }
    try {
      cursor = "cause" in record ? record.cause : undefined;
    } catch {
      break;
    }
  }
  return detail;
}
