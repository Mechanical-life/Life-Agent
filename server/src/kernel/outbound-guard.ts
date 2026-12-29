// 输出侧敏感信息遮盖护栏（T-84 第二波批十，W2-10，协议 §23 冻结）：
// 对外发送内容（邮件/IM/外部调用）在出门前做 PII 检测与遮盖。本模块
// 是纯函数层：分类（isOutboundCall）、词表检测/遮盖（maskOutboundText/
// maskOutboundArgs）；管线（tools/pipeline.ts）在发送通道单一入口施加，
// 工具层无从绕过。与既有面成对不混同：Teach 哨兵管「入册时」、
// kernel/redact.ts 管「呈现时」、本模块管「出门前」——方向、落点、
// 词表各不相同（设计 §五）。W2-18 outbox 发送前须同走本模块函数
// （非工具调用的第二出门面），命中留痕同走 tool/outbound-masked 事件。
import { countSecretShapeHits, maskSecretShapes } from "./redact.js";
import type { ToolDef } from "../tools/types.js";

/* ---------------- 类型与占位 ---------------- */

export type OutboundPiiType = "secret" | "id-document" | "bank-card" | "address" | "email" | "phone";

/** 命中账：只记类型与计数——永不记原文（批十设计 R-6）。 */
export interface OutboundHit {
  type: OutboundPiiType;
  count: number;
}

export interface OutboundTextResult {
  text: string;
  hits: OutboundHit[];
}

export interface OutboundArgsResult {
  args: Record<string, unknown>;
  hits: OutboundHit[];
  /** 命中所在叶的路径（纯结构信息，如 body、items[0].text）。 */
  fields: string[];
}

/** 命中类型规范序（＝检测施加序＝归因序）：前序命中段被占位后不参与后序。 */
export const OUTBOUND_TYPE_ORDER: readonly OutboundPiiType[] = [
  "secret",
  "id-document",
  "bank-card",
  "address",
  "email",
  "phone",
];

const PLACEHOLDER: Record<OutboundPiiType, string> = {
  secret: "•••",
  "id-document": "[redacted:id-document]",
  "bank-card": "[redacted:bank-card]",
  address: "[redacted:address]",
  email: "[redacted:email]",
  phone: "[redacted:phone]",
};

/* ---------------- 出门分类（设计 R-1） ---------------- */

/** 声明式内容出门效果：未来邮件/IM 内置工具的注册义务（声明 send/publish）。 */
export const OUTBOUND_EFFECT_KINDS: ReadonlySet<string> = new Set(["send", "publish", "external-write"]);

/** 存量内置出门面钉名单（只增不改，增删须改设计与协议 §23）。 */
export const LEGACY_EGRESS_TOOLS: ReadonlySet<string> = new Set(["github_create_pr"]);

/**
 * 出门分类（纯函数、可判定）：任一成立即出门——①effectOf 声明内容
 * 出门效果；②source 为 mcp/plugin（参数整体离开本机、语义不可见，
 * 一律出门，fail-closed）；③内置钉名单。明确非出门：本地文件写入、
 * exec 通道（代码非内容）、内置读取型通道、ask_teammate（同信任域）——
 * 由上述三条的否定面自然得出，不另设排除表。
 */
export function isOutboundCall(def: ToolDef, args: Record<string, unknown>): boolean {
  const kind = def.effectOf?.(args)?.kind;
  if (kind !== undefined && OUTBOUND_EFFECT_KINDS.has(kind)) return true;
  if (def.source === "mcp" || def.source === "plugin") return true;
  if (def.source === "builtin" && LEGACY_EGRESS_TOOLS.has(def.name)) return true;
  return false;
}

/* ---------------- 校验器（证件/银行卡：强校验压误报） ---------------- */

const ID18_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2] as const;
const ID18_CHECK_CHARS = "10X98765432";

function isValidDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidId18(s: string): boolean {
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += Number(s[i]) * ID18_WEIGHTS[i]!;
  if (ID18_CHECK_CHARS[sum % 11] !== s[17]!.toUpperCase()) return false;
  const year = Number(s.slice(6, 10));
  if (year < 1900 || year > 2026) return false;
  return isValidDate(year, Number(s.slice(10, 12)), Number(s.slice(12, 14)));
}

function isValidId15(s: string): boolean {
  const yy = Number(s.slice(6, 8));
  const mm = Number(s.slice(8, 10));
  const dd = Number(s.slice(10, 12));
  return isValidDate(1900 + yy, mm, dd) || isValidDate(2000 + yy, mm, dd);
}

function luhnOk(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (dbl) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    dbl = !dbl;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

/* ---------------- 逐类检测/遮盖（施加序＝归因序） ---------------- */

function applyCounted(
  text: string,
  re: RegExp,
  placeholder: string,
  validate?: (match: string, offset: number) => boolean,
): { text: string; count: number } {
  let count = 0;
  const out = text.replace(re, (m, offset: number) => {
    if (validate && !validate(m, offset)) return m;
    count++;
    return placeholder;
  });
  return { text: out, count };
}

function maskSecrets(text: string): { text: string; count: number } {
  const count = countSecretShapeHits(text);
  return { text: count > 0 ? maskSecretShapes(text) : text, count };
}

function maskIdDocuments(text: string): { text: string; count: number } {
  let count = 0;
  let out = text.replace(/(?<!\d)\d{17}[\dXx](?![\dXx])/g, (m) => {
    if (!isValidId18(m)) return m;
    count++;
    return PLACEHOLDER["id-document"];
  });
  out = out.replace(
    /(护照|passport)(\s*(?:号码|号|no\.?|number)?\s*[:：]?\s*)([A-Z]\d{7,8})(?![0-9A-Za-z])/gi,
    (_m, head: string, mid: string) => {
      count++;
      return head + mid + PLACEHOLDER["id-document"];
    },
  );
  out = out.replace(/(?<!\d)\d{15}(?!\d)/g, (m) => {
    if (!isValidId15(m)) return m;
    count++;
    return PLACEHOLDER["id-document"];
  });
  return { text: out, count };
}

function maskBankCards(text: string): { text: string; count: number } {
  return applyCounted(text, /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g, PLACEHOLDER["bank-card"], (m, offset) => {
    // + 前缀的数字串是国际电话形态（phone 步的辖区）：银行卡步
    // 让行，避免 Luhn 偶合的长号被误记 bank-card（复核轮裁定）。
    if (offset > 0 && text[offset - 1] === "+") return false;
    return luhnOk(m.replace(/\D/g, ""));
  });
}

const CN_TERMINAL_ANCHORS = "号室层楼栋幢单元";
const CN_ADMIN_ANCHORS = /省|自治区|市|区|县|镇|乡/g;
const CN_MID_ANCHORS = /街道|大道|路|街|巷|弄/g;

function maskCnAddressRun(run: string): string | undefined {
  if (![...run].some((ch) => CN_TERMINAL_ANCHORS.includes(ch))) return undefined;
  const mid = run.match(CN_MID_ANCHORS)?.length ?? 0;
  const adminDistinct = new Set(run.match(CN_ADMIN_ANCHORS) ?? []).size;
  if (mid < 1 && adminDistinct < 2) return undefined;
  const adminStart = run.search(/[省市区县镇乡]/);
  const start = adminStart >= 0 ? adminStart : 0;
  let lastAnchor = -1;
  for (const ch of CN_TERMINAL_ANCHORS) lastAnchor = Math.max(lastAnchor, run.lastIndexOf(ch));
  let end = lastAnchor + 1;
  while (end < run.length && /[0-9号室层楼栋幢单元]/.test(run[end]!)) end++;
  return run.slice(0, start) + PLACEHOLDER.address + run.slice(end);
}

function maskAddresses(text: string): { text: string; count: number } {
  let count = 0;
  let out = text.replace(/[\u3400-\u9fff0-9]{6,80}/g, (run) => {
    const masked = maskCnAddressRun(run);
    if (masked === undefined) return run;
    count++;
    return masked;
  });
  const en = applyCounted(
    out,
    /\b\d{1,6}\s+(?:[A-Za-z][A-Za-z.]*\s+){1,5}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct)\b\.?/g,
    PLACEHOLDER.address,
  );
  out = en.text;
  count += en.count;
  return { text: out, count };
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

function maskEmails(text: string): { text: string; count: number } {
  return applyCounted(text, EMAIL_RE, PLACEHOLDER.email);
}

function maskPhones(text: string): { text: string; count: number } {
  let count = 0;
  let out = text;
  const steps: readonly RegExp[] = [
    /(?<!\d)(?:\+86[\s-]?|86[\s-])1[3-9]\d{9}(?!\d)/g,
    /(?<!\d)1[3-9]\d[\s-]\d{4}[\s-]\d{4}(?!\d)/g,
    /(?<!\d)1[3-9]\d{9}(?!\d)/g,
    /(?<!\d)0\d{2,3}-\d{7,8}(?!\d)/g,
    /(?<!\d)[48]00-\d{3}-\d{4}(?!\d)/g,
    /(?<!\d)[48]00\d{7}(?!\d)/g,
  ];
  for (const re of steps) {
    const r = applyCounted(out, re, PLACEHOLDER.phone);
    out = r.text;
    count += r.count;
  }
  const intl = applyCounted(out, /(?<!\d)\+\d(?:[\s-]?\d){6,14}(?!\d)/g, PLACEHOLDER.phone, (m) => {
    const digits = m.replace(/\D/g, "").length;
    return digits >= 7 && digits <= 15;
  });
  out = intl.text;
  count += intl.count;
  return { text: out, count };
}

/* ---------------- 文本面 ---------------- */

/**
 * 单串遮盖：按规范序逐类施加。routingEmailExempt＝该叶是路由字段
 * （收件人等）且整体为邮箱/邮箱列表时跳过 email 类（其余类照施）——
 * 路由标识遮了消息发不出去，正文邮箱则一律遮（设计 R-4 修订）。
 */
export function maskOutboundText(
  input: string,
  options: { routingEmailExempt?: boolean } = {},
): OutboundTextResult {
  const counts = new Map<OutboundPiiType, number>();
  const add = (type: OutboundPiiType, n: number): void => {
    if (n > 0) counts.set(type, (counts.get(type) ?? 0) + n);
  };
  let text = String(input);
  let r = maskSecrets(text);
  text = r.text;
  add("secret", r.count);
  r = maskIdDocuments(text);
  text = r.text;
  add("id-document", r.count);
  r = maskBankCards(text);
  text = r.text;
  add("bank-card", r.count);
  r = maskAddresses(text);
  text = r.text;
  add("address", r.count);
  if (!options.routingEmailExempt) {
    r = maskEmails(text);
    text = r.text;
    add("email", r.count);
  }
  r = maskPhones(text);
  text = r.text;
  add("phone", r.count);
  return {
    text,
    hits: OUTBOUND_TYPE_ORDER.filter((t) => counts.has(t)).map((t) => ({ type: t, count: counts.get(t)! })),
  };
}

/* ---------------- 参数面（深走） ---------------- */

/** 路由键白名单（大小写不敏感）：叶键命中且叶值整体为邮箱/列表才豁免 email 类。 */
export const ROUTING_EMAIL_KEYS: ReadonlySet<string> = new Set([
  "to",
  "cc",
  "bcc",
  "replyto",
  "reply_to",
  "recipient",
  "recipients",
  "email",
  "emailaddress",
  "email_address",
  "addressee",
]);

const SINGLE_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function isEmailListValue(value: string): boolean {
  const parts = value.split(/[,;，；]/).map((p) => p.trim()).filter((p) => p.length > 0);
  return parts.length > 0 && parts.every((p) => SINGLE_EMAIL_RE.test(p));
}

const MAX_DEPTH = 10;
const TOO_DEEP = "[redacted: nesting too deep]";
const UNPROCESSABLE = "[redacted:unprocessable]";

/**
 * 参数深走遮盖：只动字符串叶、键名不动（参数键是 schema 结构名），
 * 深度上限 10（超限容器段以标记替代、不回吐原文——出门面不许因
 * 深度漏原文）。数组元素继承父键的路由豁免语境。纯函数、确定性：
 * 同参恒同果（恢复重提摘要自洽的地基）。单叶处理异常时该叶整体
 * 占位并按 secret 记一笔（fail-closed，不放行原文）。
 */
export function maskOutboundArgs(args: Record<string, unknown>): OutboundArgsResult {
  const counts = new Map<OutboundPiiType, number>();
  const fields: string[] = [];
  const addHits = (hits: readonly OutboundHit[]): void => {
    for (const h of hits) counts.set(h.type, (counts.get(h.type) ?? 0) + h.count);
  };
  const walk = (value: unknown, path: string, key: string | undefined, depth: number): unknown => {
    if (typeof value === "string") {
      try {
        const exempt =
          key !== undefined && ROUTING_EMAIL_KEYS.has(key.toLowerCase()) && isEmailListValue(value);
        const r = maskOutboundText(value, { routingEmailExempt: exempt });
        if (r.hits.length > 0) {
          addHits(r.hits);
          fields.push(path);
        }
        return r.text;
      } catch {
        addHits([{ type: "secret", count: 1 }]);
        fields.push(path);
        return UNPROCESSABLE;
      }
    }
    if (Array.isArray(value)) {
      if (depth >= MAX_DEPTH) return TOO_DEEP;
      return value.map((v, i) => walk(v, `${path}[${i}]`, key, depth + 1));
    }
    if (value && typeof value === "object") {
      if (depth >= MAX_DEPTH) return TOO_DEEP;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[k] = walk(v, path ? `${path}.${k}` : k, k, depth + 1);
      }
      return out;
    }
    return value;
  };
  const masked = walk(args, "", undefined, 0) as Record<string, unknown>;
  return {
    args: masked,
    hits: OUTBOUND_TYPE_ORDER.filter((t) => counts.has(t)).map((t) => ({ type: t, count: counts.get(t)! })),
    fields,
  };
}
