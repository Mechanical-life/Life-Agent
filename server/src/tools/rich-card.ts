// 富卡片 schema v1 校验器（T-139 第一批，设计正本
// goals/agent/hidden_files/rich-cards-design-2026-11-24.md §五/§六）：
// 纯函数、无副作用——输入任意值，输出规范化后的卡（只保留白名单
// 字段、逐字段重建）或整卡拒绝（一处不过整卡丢弃，不许半残卡出桥，
// 由 present_card 工具把拒绝转成工具错误回给模型）。
//
// 纪律（设计 §五/§六）：
// - 块类型白名单：text/heading/image/table/code/file/link/actions/divider。
// - image/file 只许引用（{att}|{file}|{url}），不许 base64 内嵌：
//   data: 载荷与超长不透明串一律拒绝。
// - URL 只许 http/https（link/actions/image 的 url 字段同律）。
// - url 型 image 须出自同 run 工具结果：调用方（present_card 工具）
//   把同 run 工具结果里出现过的 URL 集合经 allowedImageUrls 传入，
//   在场则强制成员校验；不在场（执行上下文拿不到 run 记录的调用
//   路）只做协议/形状校验——缺口在工具说明与批报告里如实标注。
// - 上限硬执行（设计 §五自拟数）：单卡 ≤24 块、text ≤4000 字、
//   table ≤20 列×50 行、code ≤32KB、整卡 details ≤64KB。
//   设计未逐项给数的短字段（title/heading/label 等）另设卫生上限，
//   逐个标在 RICH_CARD_LIMITS 注释里，仍受 64KB 整卡上限总封顶。

import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */
import { isEmptyOrDotPathSegment, isFiniteNumber } from "../runtime/value-checks.js"; /* D163+D176 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { newTextEncoder } from "../runtime/text-encoder.js"; /* D241 */
import { startsWithDataColon } from "../runtime/starts-with-data-colon.js"; /* D298 */

/** 富卡片渲卡面登记（设计 §四 W3）：名单内的面走卡面呈现指令、
 * 名单外一律文字面。初始 {"web","telegram"}，与 shop 商品卡的
 * CARD_RENDERING_SURFACES 同值但独立登记——名单是「该 kind 确被
 * 该面渲染」的事实登记处，按 kind 各自维护（某面将来只渲一种卡
 * 时互不牵连）。 */
export const RICH_CARD_RENDERING_SURFACES: ReadonlySet<string> = new Set(["web", "telegram"]);

export const RICH_CARD_LIMITS = {
  /** 单卡块数上限（设计 §五）。 */
  maxBlocks: 24,
  /** text 块 Markdown 上限（字，设计 §五）。 */
  textMaxChars: 4000,
  /** table 列数上限（设计 §五，对齐 TG rich 方言 20 列）。 */
  tableMaxCols: 20,
  /** table 数据行上限（设计 §五）。 */
  tableMaxRows: 50,
  /** code 块字节上限（UTF-8，设计 §五 32KB）。 */
  codeMaxBytes: 32 * 1024,
  /** 整卡 clientDetails 序列化字节上限（UTF-8，设计 §五 64KB）。 */
  cardMaxBytes: 64 * 1024,
  /** —— 以下为设计未逐项给数的卫生上限（自拟、可改）—— */
  /** 卡标题上限（字）。 */
  titleMaxChars: 200,
  /** heading 块文本上限（字）。 */
  headingMaxChars: 200,
  /** link 标题上限（字）。 */
  linkTitleMaxChars: 200,
  /** alt/caption/desc 等说明字段上限（字）。 */
  noteMaxChars: 500,
  /** actions 单钮 label 上限（字）。 */
  labelMaxChars: 80,
  /** actions 单块钮数上限。 */
  actionsMaxItems: 8,
  /** att/file 引用 id 上限（字）：引用是短 id，超长即疑似内嵌数据。 */
  refMaxChars: 256,
  /** URL 字段长度上限（字）。 */
  urlMaxChars: 2048,
  /** lang 标记上限（字）。 */
  langMaxChars: 32,
} as const;

export type RichCardImageRef = { att: string } | { file: string } | { url: string };
export type RichCardFileRef = { att: string } | { file: string };

export type RichCardBlock =
  | { t: "text"; md: string }
  | { t: "heading"; text: string }
  | { t: "image"; ref: RichCardImageRef; alt?: string; caption?: string }
  | { t: "table"; md: string }
  | { t: "code"; lang?: string; text: string }
  | { t: "file"; ref: RichCardFileRef }
  | { t: "link"; url: string; title: string; desc?: string; imageRef?: RichCardImageRef }
  | { t: "actions"; items: { label: string; url: string }[] }
  | { t: "chart"; chartType: "bar" | "line" | "pie"; title?: string; labels: string[]; values: number[]; unit?: string } /* loopcont38 */
  | { t: "divider" };

export interface RichCard {
  v: 1;
  kind: "rich-card";
  title?: string;
  blocks: RichCardBlock[];
}

export type RichCardVerdict =
  | { ok: true; card: RichCard }
  | { ok: false; errors: string[] };

export interface ValidateRichCardOptions {
  /**
   * 同 run 工具结果里出现过的 URL 集合（present_card 工具从
   * ToolCallContext.priorToolUrls 传入）：在场时 url 型 image
   * （含 link.imageRef）必须命中集合，否则整卡拒绝。缺省＝调用
   * 路拿不到 run 记录，只做协议/形状校验（见文件头缺口说明）。
   */
  allowedImageUrls?: ReadonlySet<string>;
}

const BLOCK_TYPES: ReadonlySet<string> = new Set([
  "text", "heading", "image", "table", "code", "file", "link", "actions", "chart", "divider", /* loopcont38 */
]);

const textEncoder = newTextEncoder();
const utf8Bytes = (s: string): number => textEncoder.encode(s).length;

/** data:base64 载荷特征（任何字符串字段出现即拒：引用不内嵌纪律）。
 * loop89: the old pattern needed a mime type, so data:;base64,… (no
 * mime) walked through; any data:…;base64, shape is embedded data. */
const BASE64_DATA_RE = /data:[^,\s]*;base64,/i;

/* loop89: bidi-override controls reorder displayed text (a label can
   read as one thing and point elsewhere — Trojan-Source class in code
   blocks too); zero-width-only strings passed as visible headings/
   labels/buttons. ZWJ/ZWNJ stay (emoji sequences, Persian text). */
const BIDI89 = /[\u202a-\u202e\u2066-\u2069]/;
const INVISIBLE89 = /[\u200b\u2060\ufeff\u00ad]/g;
const visible89 = (s: string): boolean => s.replace(INVISIBLE89, "").trim().length > 0;

/** loop89 short single-line field (title/heading/link title/button
 * label): numbers/booleans coerce, null omits when optional, newlines
 * collapse instead of breaking the one-line surface, bidi overrides
 * and invisible-only values refuse by name. */
function shortString89(
  v: unknown, field: string, maxChars: number, errors: string[], required: boolean,
): string | undefined {
  if (v === undefined || v === null) {
    if (required) errors.push(`${field}: required non-empty string`);
    return undefined;
  }
  if (isFiniteNumber(v)) v = String(v); /* D176 */
  else if (typeof v === "boolean") v = String(v);
  if (typeof v !== "string") { errors.push(`${field}: must be a string`); return undefined; }
  if (BIDI89.test(v)) {
    errors.push(`${field}: must not contain bidi-override characters`);
    return undefined;
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)) {
    errors.push(`${field}: must not contain control characters`);
    return undefined;
  }
  const clean = collapseWhitespace(v.replace(INVISIBLE89, "")) /* D192 */.trim();
  if (!clean) {
    if (required) errors.push(`${field}: required non-empty string with visible text`);
    return undefined;
  }
  if (clean.length > maxChars) {
    errors.push(`${field}: ${clean.length} chars exceeds limit ${maxChars}`);
    return undefined;
  }
  if (BASE64_DATA_RE.test(clean)) {
    errors.push(`${field}: embedded base64 data is not allowed (use a reference)`);
    return undefined;
  }
  return clean;
}

/** loop89 field aliases models (and the web renderer) already use —
 * type= for t=, markdown/content, code=, href=… The framework used
 * to reject whole cards the client would have rendered. Two aliases
 * carrying different values is ambiguous and refuses by name. */
function pick89(
  record: Record<string, unknown>, keys: readonly string[], field: string, errors: string[],
): unknown {
  let found: unknown; let foundKey = "";
  for (const key of keys) {
    const v = record[key];
    if (v === undefined || v === null) continue;
    if (foundKey && JSON.stringify(v) !== JSON.stringify(found)) {
      errors.push(`${field}: conflicting ${foundKey} and ${key} values; give only one`);
      return undefined;
    }
    found = v; foundKey = key;
  }
  return found;
}

/** loop89: unknown block fields used to be stripped silently — the
 * model believed content was shown that never reached the user. */
function unknownKeys89(
  record: Record<string, unknown>, allowed: readonly string[], field: string, errors: string[],
): void {
  const bad = Object.keys(record).filter((k) => !allowed.includes(k));
  if (bad.length) errors.push(`${field}: unknown field(s) ${bad.join(", ")} (allowed: ${allowed.join(", ")})`);
}

/** loop89: a text/table block must not smuggle what the image/link
 * blocks gate — markdown image embeds (arbitrary tracker/invented
 * image URLs bypassing the same-run image gate), raw HTML media/link
 * tags, and non-http link destinations. Code spans/fences are
 * literal text and exempt. */
function checkMd89(md: string, field: string, errors: string[]): void {
  const prose = md.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/`[^`\n]*`/g, " ");
  if (/!\[[^\]]*\]\([^)]*\)/.test(prose)) {
    errors.push(`${field}: markdown image embeds are not allowed in a card; use an image block with a reference`);
  }
  if (/<\s*(?:img|a|script|iframe|video|audio|source)\b/i.test(prose)) {
    errors.push(`${field}: raw HTML media/link tags are not allowed in a card; use image/link blocks`);
  }
  for (const m of prose.matchAll(/(?<!!)\[[^\]]*\]\(\s*<?([^\s)>]+)/g)) {
    const dest = m[1]!;
    if (!/^(?:https?:|mailto:|tel:|#)/i.test(dest)) {
      errors.push(`${field}: markdown link destination must be http(s)/mailto/tel/#anchor, got ${dest.slice(0, 60)}`);
      break;
    }
  }
}

/* D60: req/optString 尾段（bidi/超长/base64）原双副本逐字同，收口为文件内共用尾校验（不导出）。 */
function stringTail89(
  v: string, field: string, maxChars: number, errors: string[],
): string | undefined {
  if (BIDI89.test(v)) {
    errors.push(`${field}: must not contain bidi-override characters`);
    return undefined;
  }
  if (v.length > maxChars) {
    errors.push(`${field}: ${v.length} chars exceeds limit ${maxChars}`);
    return undefined;
  }
  if (BASE64_DATA_RE.test(v)) {
    errors.push(`${field}: embedded base64 data is not allowed (use a reference)`);
    return undefined;
  }
  return v;
}

function reqString(
  v: unknown,
  field: string,
  maxChars: number,
  errors: string[],
): string | undefined {
  /* loop89: numeric/boolean content (a year heading, a count) is
     unambiguous text; invisible-only content is not content. */
  if (isFiniteNumber(v) || typeof v === "boolean") v = String(v); /* D176 */
  if (typeof v !== "string" || !visible89(v)) {
    errors.push(`${field}: required non-empty string`);
    return undefined;
  }
  return stringTail89(v, field, maxChars, errors);
}

function optString(
  v: unknown,
  field: string,
  maxChars: number,
  errors: string[],
): string | undefined {
  /* loop89: null means omit (models emit it constantly); numbers and
     booleans coerce like reqString. */
  if (v === undefined || v === null) return undefined;
  if (isFiniteNumber(v) || typeof v === "boolean") v = String(v); /* D176 */
  if (typeof v === "string" && !visible89(v)) return undefined;
  if (typeof v !== "string") {
    errors.push(`${field}: must be a string`);
    return undefined;
  }
  return stringTail89(v, field, maxChars, errors);
}

/** URL 字段：只许 http/https，拒 data:/javascript:/相对/超长。 */
function checkUrl(v: unknown, field: string, errors: string[]): string | undefined {
  if (typeof v !== "string" || v.length === 0) {
    errors.push(`${field}: required non-empty string URL`);
    return undefined;
  }
  if (v.length > RICH_CARD_LIMITS.urlMaxChars) {
    errors.push(`${field}: URL exceeds ${RICH_CARD_LIMITS.urlMaxChars} chars`);
    return undefined;
  }
  if (/\s/.test(v)) {
    errors.push(`${field}: URL must not contain whitespace`);
    return undefined;
  }
  /* loop89: quotes/angle brackets/backtick/backslash in a URL are
     attribute-breakout or host-confusion shapes (…\@evil, "/><…);
     a real URL percent-encodes them. */
  if (/[<>"'`\\]/.test(v)) {
    errors.push(`${field}: URL must not contain < > " ' \` or backslash (percent-encode them)`);
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(v);
  } catch {
    errors.push(`${field}: not a valid absolute URL`);
    return undefined;
  }
  if (/[\u0000-\u001f\u007f]/.test(v)) {
    errors.push(`${field}: URL must not contain control characters`);
    return undefined;
  }
  if (parsed.username || parsed.password) {
    errors.push(`${field}: URL must not embed credentials`);
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    errors.push(`${field}: only http/https URLs are allowed (got ${parsed.protocol})`);
    return undefined;
  }
  return v;
}

/** att/file 引用 id：短、无空白、非 data:、非超长不透明串。 */
function checkRefId(v: unknown, field: string, errors: string[], isFile = false): string | undefined {
  if (typeof v !== "string" || v.length === 0) {
    errors.push(`${field}: required non-empty reference id`);
    return undefined;
  }
  if (v.length > RICH_CARD_LIMITS.refMaxChars) {
    errors.push(
      `${field}: reference id exceeds ${RICH_CARD_LIMITS.refMaxChars} chars — references are short ids, embedded data is not allowed`,
    );
    return undefined;
  }
  if (/\s/.test(v) || startsWithDataColon(v, "data:") || /[\u0000-\u001f\u007f]/.test(v)) {
    errors.push(`${field}: invalid reference id`);
    return undefined;
  }
  /* loop89: att ids are opaque — "../../etc/passwd" as an att walked
     past the file-only traversal check; percent-encoded traversal
     (%2e%2e%2f) walked past both. */
  if (/%(?:2e|2f|5c)/i.test(v)) {
    errors.push(`${field}: reference must not contain percent-encoded path separators or dots`);
    return undefined;
  }
  if (!isFile && /[/\\]/.test(v)) {
    errors.push(`${field}: attachment reference must be a plain id without path separators`);
    return undefined;
  }
  if (isFile && (/^[/\\~]/.test(v) || /^[a-zA-Z]:/.test(v)
      || v.split(/[/\\]/).some(isEmptyOrDotPathSegment) /* D163 */)) {
    errors.push(`${field}: file reference must be a workspace-relative path without "..", "." or empty segments`);
    return undefined;
  }
  return v;
}

function checkImageRef(
  v: unknown,
  field: string,
  opts: ValidateRichCardOptions,
  errors: string[],
): RichCardImageRef | undefined {
  /* loop89: a bare https URL string is the shape models emit most;
     it still goes through the same-run allowed-URL gate below. */
  if (typeof v === "string") v = { url: v };
  if (!isRecord(v)) {
    errors.push(`${field}: image ref must be an object {att} | {file} | {url}`);
    return undefined;
  }
  const keys = Object.keys(v);
  if (keys.length !== 1) {
    errors.push(`${field}: image ref must have exactly one of att/file/url`);
    return undefined;
  }
  if (typeof v.att === "string") {
    const att = checkRefId(v.att, `${field}.att`, errors);
    return att === undefined ? undefined : { att };
  }
  if (typeof v.file === "string") {
    const file = checkRefId(v.file, `${field}.file`, errors, true);
    return file === undefined ? undefined : { file };
  }
  if (typeof v.url === "string") {
    const url = checkUrl(v.url, `${field}.url`, errors);
    if (url === undefined) return undefined;
    /* loop89: the same tool URL respelled (host case, default port,
       trailing slash form) is the same URL — compare normalized
       hrefs as well as the exact string, never widen beyond that. */
    const norm89 = (u: string): string => { try { return new URL(u).href; } catch { return u; } };
    if (opts.allowedImageUrls !== undefined && !opts.allowedImageUrls.has(url)
        && ![...opts.allowedImageUrls].some((u) => norm89(u) === norm89(url))) {
      errors.push(
        `${field}.url: image URL did not come from a tool result in this run — only tool-produced image URLs may be embedded`,
      );
      return undefined;
    }
    return { url };
  }
  errors.push(`${field}: image ref must be {att} | {file} | {url} with a string value`);
  return undefined;
}

function checkFileRef(v: unknown, field: string, errors: string[]): RichCardFileRef | undefined {
  /* loop89: a bare path string means the workspace file. */
  if (typeof v === "string") v = { file: v };
  if (!isRecord(v)) {
    errors.push(`${field}: file ref must be an object {att} | {file}`);
    return undefined;
  }
  const keys = Object.keys(v);
  if (keys.length !== 1 || (typeof v.att !== "string" && typeof v.file !== "string")) {
    errors.push(`${field}: file ref must have exactly one of att/file`);
    return undefined;
  }
  if (typeof v.att === "string") {
    const att = checkRefId(v.att, `${field}.att`, errors);
    return att === undefined ? undefined : { att };
  }
  const file = checkRefId(v.file, `${field}.file`, errors, true);
  return file === undefined ? undefined : { file };
}

/** GFM 表格形状核查：含 | 的行里，首行＝表头（定列数）、次行须为
 * 分隔行、其余＝数据行；列数/行数按设计上限硬卡。 */
function checkTable(md: string, field: string, errors: string[]): void {
  /* loop89: intro/outro prose lines inside a table block were
     silently dropped by renderers; refuse so they move to a text
     block where the user actually sees them. */
  const stray89 = md.split("\n").map((l) => l.trim()).filter((l) => l && !l.includes("|"));
  if (stray89.length) {
    errors.push(`${field}: table markdown must contain only table rows; move prose ("${stray89[0]!.slice(0, 40)}") to a text block`);
  }
  const rows = md.split("\n").map((l) => l.trim()).filter((l) => l.includes("|"));
  if (rows.length < 2) {
    errors.push(`${field}: table markdown needs at least a header row and a separator row`);
    return;
  }
  const splitCells76 = (line: string): string[] => {
    const s = line.replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
    const out: string[] = []; let cur = "", inCode = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i]!;
      if (ch === "\\" && s[i + 1] === "|") { cur += "|"; i++; continue; }
      if (ch === "`") inCode = !inCode;
      if (ch === "|" && !inCode) { out.push(cur); cur = ""; continue; }
      cur += ch;
    }
    out.push(cur);
    return out;
  };
  const cells = (line: string): number => splitCells76(line).length;
  const cols = cells(rows[0]!);
  if (cols > RICH_CARD_LIMITS.tableMaxCols) {
    errors.push(`${field}: table has ${cols} columns, limit is ${RICH_CARD_LIMITS.tableMaxCols}`);
  }
  const sepCells76 = splitCells76(rows[1]!);
  if (sepCells76.length !== cols || !sepCells76.every((c) => /^\s*:?-{1,}:?\s*$/.test(c))) {
    errors.push(`${field}: second table row must be a GFM separator row (---) with ${cols} column(s)`);
  }
  const dataRows = rows.length - 2;
  if (dataRows > RICH_CARD_LIMITS.tableMaxRows) {
    errors.push(`${field}: table has ${dataRows} data rows, limit is ${RICH_CARD_LIMITS.tableMaxRows}`);
  }
  for (const line of rows.slice(2)) {
    if (cells(line) !== cols) {
      errors.push(`${field}: table rows must all have ${cols} columns`);
      break;
    }
  }
}

function checkBlock(
  raw: unknown,
  idx: number,
  opts: ValidateRichCardOptions,
  errors: string[],
): RichCardBlock | undefined {
  const field = `blocks[${idx}]`;
  if (!isRecord(raw)) {
    errors.push(`${field}: block must be an object`);
    return undefined;
  }
  /* loop89: type= alias, case drift and markdown/paragraph names —
     the web renderer already normalized these; the framework
     rejected the whole card instead. */
  const tRaw = pick89(raw, ["t", "type"], field, errors);
  let t = typeof tRaw === "string" ? tRaw.trim().toLowerCase() : "";
  if (t === "markdown" || t === "paragraph") t = "text";
  if (!BLOCK_TYPES.has(t)) {
    errors.push(`${field}: unknown block type ${typeof tRaw === "string" ? JSON.stringify(tRaw) : typeof tRaw} (use text/heading/image/table/code/file/link/actions/chart/divider)`);
    return undefined;
  }
  const ALLOWED89: Record<string, readonly string[]> = {
    text: ["t", "type", "md", "text", "content"],
    heading: ["t", "type", "text", "md", "title"],
    image: ["t", "type", "ref", "url", "att", "file", "alt", "caption"],
    table: ["t", "type", "md", "text", "content"],
    code: ["t", "type", "text", "code", "lang", "language"],
    file: ["t", "type", "ref", "att", "file", "path"],
    link: ["t", "type", "url", "href", "title", "label", "name", "desc", "description", "imageRef", "image"],
    actions: ["t", "type", "items", "buttons"],
    divider: ["t", "type"],
  };
  if (ALLOWED89[t]) unknownKeys89(raw, ALLOWED89[t]!, field, errors);
  switch (t) {
    case "divider":
      return { t: "divider" };
    case "text": {
      const md = reqString(pick89(raw, ["md", "text", "content"], field, errors), `${field}.md`, RICH_CARD_LIMITS.textMaxChars, errors);
      if (md !== undefined) checkMd89(md, `${field}.md`, errors);
      return md === undefined ? undefined : { t: "text", md };
    }
    case "heading": {
      const text = shortString89(pick89(raw, ["text", "md", "title"], field, errors), `${field}.text`, RICH_CARD_LIMITS.headingMaxChars, errors, true);
      return text === undefined ? undefined : { t: "heading", text };
    }
    case "image": {
      const refRaw89 = raw.ref !== undefined && raw.ref !== null ? raw.ref
        : raw.url !== undefined ? { url: raw.url }
        : raw.att !== undefined ? { att: raw.att }
        : raw.file !== undefined ? { file: raw.file } : undefined;
      const ref = checkImageRef(refRaw89, `${field}.ref`, opts, errors);
      const alt = optString(raw.alt, `${field}.alt`, RICH_CARD_LIMITS.noteMaxChars, errors);
      const caption = optString(raw.caption, `${field}.caption`, RICH_CARD_LIMITS.noteMaxChars, errors);
      if (ref === undefined) return undefined;
      return {
        t: "image",
        ref,
        ...(alt !== undefined ? { alt } : {}),
        ...(caption !== undefined ? { caption } : {}),
      };
    }
    case "table": {
      // table 的形状上限是列×行（checkTable），文本长度只受整卡
      // 64KB 字节上限总封顶，此处仅以同值作字符级粗闸。
      const md = reqString(pick89(raw, ["md", "text", "content"], field, errors), `${field}.md`, RICH_CARD_LIMITS.cardMaxBytes, errors);
      if (md === undefined) return undefined;
      checkTable(md, `${field}.md`, errors);
      checkMd89(md, `${field}.md`, errors);
      return { t: "table", md };
    }
    case "code": {
      const text = pick89(raw, ["text", "code"], field, errors);
      if (typeof text !== "string" || text.length === 0) {
        errors.push(`${field}.text: required non-empty string`);
        return undefined;
      }
      if (utf8Bytes(text) > RICH_CARD_LIMITS.codeMaxBytes) {
        errors.push(`${field}.text: code exceeds ${RICH_CARD_LIMITS.codeMaxBytes} bytes`);
        return undefined;
      }
      if (BASE64_DATA_RE.test(text)) {
        errors.push(`${field}.text: embedded base64 data is not allowed`);
        return undefined;
      }
      if (BIDI89.test(text)) {
        errors.push(`${field}.text: code must not contain bidi-override characters (display-order spoofing)`);
        return undefined;
      }
      const lang = optString(pick89(raw, ["lang", "language"], field, errors), `${field}.lang`, RICH_CARD_LIMITS.langMaxChars, errors);
      if (lang !== undefined && !/^[A-Za-z0-9#+._-]+$/.test(lang)) {
        errors.push(`${field}.lang: must be a plain language label (letters/digits/#+._-)`);
        return undefined;
      }
      return { t: "code", ...(lang !== undefined ? { lang } : {}), text };
    }
    case "file": {
      const refRaw89 = raw.ref !== undefined && raw.ref !== null ? raw.ref
        : raw.att !== undefined ? { att: raw.att }
        : raw.file !== undefined ? { file: raw.file }
        : raw.path !== undefined ? { file: raw.path } : undefined;
      const ref = checkFileRef(refRaw89, `${field}.ref`, errors);
      return ref === undefined ? undefined : { t: "file", ref };
    }
    case "link": {
      const url = checkUrl(pick89(raw, ["url", "href"], field, errors), `${field}.url`, errors);
      const title = shortString89(pick89(raw, ["title", "label", "name"], field, errors), `${field}.title`, RICH_CARD_LIMITS.linkTitleMaxChars, errors, true);
      const desc = optString(pick89(raw, ["desc", "description"], field, errors), `${field}.desc`, RICH_CARD_LIMITS.noteMaxChars, errors);
      const imageRefRaw89 = pick89(raw, ["imageRef", "image"], field, errors);
      const imageRef =
        imageRefRaw89 === undefined
          ? undefined
          : checkImageRef(imageRefRaw89, `${field}.imageRef`, opts, errors);
      if (url === undefined || title === undefined) return undefined;
      return {
        t: "link",
        url,
        title,
        ...(desc !== undefined ? { desc } : {}),
        ...(imageRef !== undefined ? { imageRef } : {}),
      };
    }
    case "actions": {
      /* loop89: buttons= alias and a single bare object both mean
         the button list; identical buttons dedupe, but the same
         label pointing at two URLs is a deceptive button pair. */
      let itemsRaw89 = pick89(raw, ["items", "buttons"], field, errors);
      if (isRecord(itemsRaw89)) itemsRaw89 = [itemsRaw89];
      if (!Array.isArray(itemsRaw89) || itemsRaw89.length === 0) {
        errors.push(`${field}.items: required non-empty array of {label,url}`);
        return undefined;
      }
      if (itemsRaw89.length > RICH_CARD_LIMITS.actionsMaxItems) {
        errors.push(`${field}.items: ${itemsRaw89.length} buttons exceeds limit ${RICH_CARD_LIMITS.actionsMaxItems}`);
        return undefined;
      }
      const items: { label: string; url: string }[] = [];
      const byLabel89 = new Map<string, string>();
      let bad = false;
      itemsRaw89.forEach((item, i) => {
        if (!isRecord(item)) {
          errors.push(`${field}.items[${i}]: must be an object {label,url}`);
          bad = true;
          return;
        }
        unknownKeys89(item, ["label", "title", "text", "url", "href"], `${field}.items[${i}]`, errors);
        const label = shortString89(pick89(item, ["label", "title", "text"], `${field}.items[${i}]`, errors), `${field}.items[${i}].label`, RICH_CARD_LIMITS.labelMaxChars, errors, true);
        const url = checkUrl(pick89(item, ["url", "href"], `${field}.items[${i}]`, errors), `${field}.items[${i}].url`, errors);
        if (label === undefined || url === undefined) {
          bad = true;
          return;
        }
        const key89 = collapseWhitespace(label.replace(INVISIBLE89, "")) /* D192 */.toLowerCase();
        const prior89 = byLabel89.get(key89);
        if (prior89 === url) return; /* exact duplicate button */
        if (prior89 !== undefined) {
          errors.push(`${field}.items[${i}]: label "${label}" already points to a different URL; buttons must be distinguishable`);
          bad = true;
          return;
        }
        byLabel89.set(key89, url);
        items.push({ label, url });
      });
      return bad ? undefined : { t: "actions", items };
    }
    case "chart": { /* loopcont38 data -> in-bubble chart */
      const chartType = raw.chartType;
      if (chartType !== "bar" && chartType !== "line" && chartType !== "pie") {
        errors.push(`${field}.chartType: must be bar, line or pie`);
        return undefined;
      }
      if (!Array.isArray(raw.labels) || !Array.isArray(raw.values)
        || raw.labels.length === 0 || raw.labels.length !== raw.values.length
        || raw.labels.length > 24) {
        errors.push(`${field}: labels and values must be equal-length arrays of 1-24 points`);
        return undefined;
      }
      const labels: string[] = [];
      const values: number[] = [];
      for (let i = 0; i < raw.labels.length; i++) {
        const lab = raw.labels[i];
        const val = raw.values[i];
        if (typeof lab !== "string" || !lab.trim() || lab.length > 40 || BASE64_DATA_RE.test(lab)) {
          errors.push(`${field}.labels[${i}]: required string up to 40 chars`);
          return undefined;
        }
        if (typeof val !== "number" || !Number.isFinite(val)) {
          errors.push(`${field}.values[${i}]: must be a finite number`);
          return undefined;
        }
        if (chartType === "pie" && val < 0) {
          errors.push(`${field}.values[${i}]: pie values must be >= 0`);
          return undefined;
        }
        labels.push(lab); values.push(val);
      }
      if (chartType === "pie" && values.reduce((a, b) => a + b, 0) <= 0) {
        errors.push(`${field}: pie values must sum to more than 0`);
        return undefined;
      }
      const title = optString(raw.title, `${field}.title`, RICH_CARD_LIMITS.headingMaxChars, errors);
      const unit = optString(raw.unit, `${field}.unit`, 20, errors);
      return { t: "chart", chartType, labels, values,
        ...(title !== undefined ? { title } : {}), ...(unit !== undefined ? { unit } : {}) };
    }
    default:
      errors.push(`${field}: unknown block type`);
      return undefined;
  }
}

/**
 * 校验并规范化一张富卡片。入参是模型给的候选载荷
 * {v:1, kind:'rich-card', title?, blocks:[…]}（present_card 工具由
 * 工具参数组装同形对象后调用）。任一错误 → 整卡拒绝（ok:false），
 * 调用方不许把半成品下发。成功时返回逐字段重建的卡：未知字段
 * 一律剥离，块只保留白名单形状。
 */
export function validateRichCard(
  input: unknown,
  opts: ValidateRichCardOptions = {},
): RichCardVerdict {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["card: must be an object"] };
  if (input.v !== 1) errors.push("card.v: must be 1");
  if (input.kind !== "rich-card") errors.push('card.kind: must be "rich-card"');
  unknownKeys89(input, ["v", "kind", "title", "blocks"], "card", errors);
  const title = shortString89(input.title, "card.title", RICH_CARD_LIMITS.titleMaxChars, errors, false);
  if (!Array.isArray(input.blocks) || input.blocks.length === 0) {
    errors.push("card.blocks: required non-empty array");
    return { ok: false, errors };
  }
  /* loop89: over-cap block lists used to be walked whole (200k bogus
     blocks -> 200k error strings in the tool result). Refuse at the
     cap, one error. */
  if (input.blocks.length > RICH_CARD_LIMITS.maxBlocks) {
    errors.push(
      `card.blocks: ${input.blocks.length} blocks exceeds limit ${RICH_CARD_LIMITS.maxBlocks}`,
    );
    return { ok: false, errors };
  }
  const blocks: RichCardBlock[] = [];
  input.blocks.forEach((raw, i) => {
    const block = checkBlock(raw, i, opts, errors);
    if (block !== undefined) blocks.push(block);
  });
  /* loop89: an all-divider card "succeeded" and showed the user an
     empty box while the model reported content presented. */
  if (errors.length === 0 && !blocks.some((b) => b.t !== "divider")) {
    errors.push("card.blocks: card has no content block (dividers alone show nothing); add text/heading/image/table/code/file/link/actions");
  }
  if (errors.length > 0) return { ok: false, errors };
  const card: RichCard = {
    v: 1,
    kind: "rich-card",
    ...(title !== undefined ? { title } : {}),
    blocks,
  };
  const bytes = utf8Bytes(JSON.stringify(card));
  if (bytes > RICH_CARD_LIMITS.cardMaxBytes) {
    return {
      ok: false,
      errors: [`card: serialized size ${bytes} bytes exceeds limit ${RICH_CARD_LIMITS.cardMaxBytes}`],
    };
  }
  return { ok: true, card };
}
