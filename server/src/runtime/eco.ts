// 生态层（SA 迁移补迁批，M-34；源 SA src/ecosystem.js）：
// R-18 bot 邮箱（申领/轮换/入站收信/验证码提取）、R-22 项目
// 导入＋静态扫描、R-23 托管值班、R-24 命名资产、R-25 世界书、
// R-26 自我升级呈现谓词、R-31 专家模板、bot 导出卡。
// 邀请码/裂变在 eco-growth.ts。纪律与 SA 同源：
// - 邮箱 token 只显一次、只存哈希；未配邮件域时地址落
// bots.local 占位并明示未配置（未配不装能收信）；
// - 导入扫描只报不拦，危险条目按封禁名单计数跳过；
// - 值班三档各是独立选择加入的开关，默认全关；
// - bot 卡导出前深删禁出键＋序列化自检，检出残留即拒发。
// 本层是数据＋纯逻辑：存储为内存结构（装配侧可换持久实现），
// 词面脱敏复用 kernel 的 redactSecrets。

import { randomBytes} from "node:crypto";
import {
existsSync,
lstatSync,
mkdirSync,
readFileSync,
realpathSync,
rmSync,
writeFileSync,
} from "node:fs";
import { dirname, join, sep} from "node:path";
import { inflateRawSync} from "node:zlib";
import { redactSecrets} from "../kernel/redact.js";
import { sha256HexCoerced as sha256 } from "./sha256-hex.js"; /* D128 */

import { nowIso } from "./now-iso.js"; /* D129 */
import { coerceTrimmedString } from "./coerce-trimmed-string.js"; /* D196 */
import { prettyJson } from "./pretty-json.js"; /* D197 */
import { uniqueValues } from "./unique-values.js"; /* D198 */
import { clampRange } from "./clamp-range.js"; /* D200 */
import { structuredCloneValue } from "./structured-clone-value.js"; /* D208 */
import { booleanValue } from "./boolean-value.js"; /* D209 */
import { dateParse } from "./date-parse.js"; /* D215 */
import { bufferIsBuffer } from "./buffer-is-buffer.js"; /* D217 */
import { trimLowerCase } from "./trim-lower-case.js"; /* D245 */
import { objectFromEntries } from "./object-from-entries.js"; /* D262 */
import { notifyPersistHook } from "./persist-guard.js"; /* D151 */
import { endsWithDotSecret } from "./ends-with-dot-secret.js"; /* D291 */
import { endsWithDotSecrets } from "./ends-with-dot-secrets.js"; /* D292 */
import { includesCredential } from "./includes-credential.js"; /* D295 */
import { startsWithDotEnvDot } from "./starts-with-dot-env-dot.js"; /* D296 */
import { sliceZeroTwenty } from "./slice-zero-twenty.js"; /* D307 */
import { arrayReverse } from "./array-reverse.js"; /* D312 */
const rid = (prefix: string): string => prefix + randomBytes(6).toString("hex");

export class EcoError extends Error {
readonly code: string;
constructor(code: string) {
super(code);
this.code = code;
}
}
const coded = (code: string): EcoError => new EcoError(code);

/* ============================ R-18 bot mail ============================ */

export interface MailDomainConfig {
domain: string;
configured: boolean;
}

/**
* 邮箱域解析：显式 botMailDomain → SMTP 发件域 → bots.local
* 未配置占位。前两档使地址唯一且可达，第三档本地开发可用、
* 按定义收不到公网邮件。
*/
export function mailDomain(env: {
botMailDomain?: string;
smtpFrom?: string;
}): MailDomainConfig {
const explicit = coerceTrimmedString(env.botMailDomain).toLowerCase();
if (explicit) return { domain: explicit.replace(/^@/, ""), configured: true};
const from = coerceTrimmedString(env.smtpFrom);
const at = from.lastIndexOf("@");
if (at > 0) return { domain: from.slice(at + 1).replace(/[>\s]+$/g, "").toLowerCase(), configured: true};
return { domain: "bots.local", configured: false};
}

const slugify = (s: string): string =>
String(s || "")
.toLowerCase()
.normalize("NFKD")
.replace(/[̀-ͯ]/g, "")
.replace(/[^a-z0-9]+/g, "-")
.replace(/^-+|-+$/g, "")
.slice(0, 24);

export interface Mailbox {
userId: string;
botId: string;
address: string;
createdAt: string;
}

export interface InboundMail {
id: number;
botId: string;
from: string;
subject: string;
body: string;
at: string;
}

const MAIL_BODY_CAP = 20_000;

/**
* 邮箱表快照（T-84 批三十六）：落盘形状——申领记录（含 token
* 哈希，永远只有哈希、明文不进快照）＋入站邮件＋全局邮件序号
* seq（不随快照走，重启后新邮件 id 会与旧邮件撞号）。恢复的纪
* 律在 BotMailStore.restoreFrom：tokenHash 形状校验（64 位小
* 写 hex——哈希无明文可复算，这已是落盘只存哈希口径下能做的
* 全部校验）、记录/邮件结构对位、邮件 botId 与归属键一致、seq
* 不得落后于最大邮件 id，任一不符响亮拒收。
*/
export interface BotMailStoreSnapshot {
version: 1;
seq: number;
mailboxes: (Mailbox & { tokenHash: string})[];
mail: Record<string, InboundMail[]>;
}

export class BotMailStore {
private readonly boxes = new Map<string, Mailbox & { tokenHash: string}>();
private readonly byAddress = new Map<string, string>(); // address -> botId
private readonly mail = new Map<string, InboundMail[]>();
private seq = 0;
private readonly retentionPerBot: number;
private readonly onPersist: (() => void) | undefined;

constructor(options: { retentionPerBot?: number; onPersist?: () => void} = {}) {
this.retentionPerBot = options.retentionPerBot?? 200;
this.onPersist = options.onPersist;
}

private notifyPersist(): void {
notifyPersistHook(this, this.onPersist); /* D151 */
}

/**
* 给 bot 申领（或返回既有）邮箱。地址由 bot 名 slug＋bot id
* 尾段构成，天然唯一。入站 token 明文只在此返回一次。
*/
claimMailbox(input: {
userId: string;
botId: string;
botName: string;
domain: string;
}): { mailbox: Mailbox; token: string} {
const existing = this.boxes.get(input.botId);
if (existing) {
const { tokenHash: _drop,...pub} = existing;
return { mailbox: pub, token: ""}; // 已申领：token 不再回显，走 rotate
}
const local = (slugify(input.botName) || "bot") + "-" + String(input.botId).slice(-6).toLowerCase();
const address = `${local}@${input.domain}`;
const token = randomBytes(18).toString("base64url");
const box: Mailbox & { tokenHash: string} = {
userId: input.userId,
botId: input.botId,
address,
tokenHash: sha256(token),
createdAt: nowIso(),
};
this.boxes.set(input.botId, box);
this.byAddress.set(address, input.botId);
this.notifyPersist();
const { tokenHash: _drop,...pub} = box;
return { mailbox: pub, token};
}

rotateMailboxToken(botId: string): string | null {
const box = this.boxes.get(botId);
if (!box) return null;
const token = randomBytes(18).toString("base64url");
box.tokenHash = sha256(token);
this.notifyPersist();
return token;
}

mailboxByAddress(address: string): (Mailbox & { tokenHash: string}) | null {
const botId = this.byAddress.get(String(address || "").toLowerCase());
if (!botId) return null;
return this.boxes.get(botId)?? null;
}

mailboxOf(botId: string): Mailbox | null {
const box = this.boxes.get(botId);
if (!box) return null;
const { tokenHash: _drop,...pub} = box;
return pub;
}

verifyMailboxToken(botId: string, token: string): boolean {
const box = this.boxes.get(botId);
return booleanValue(box && token && box.tokenHash === sha256(token));
}

/**
* 入站落箱：正文裁到上限并脱敏（邮件是不可信输入，验证码邮件
* 里若混进形似密钥的串也不能原样进任何日志/上下文）。每 bot
* 保留上限，超出剪最旧。
*/
receiveInbound(input: { botId: string; from?: string; subject?: string; body?: string}): InboundMail {
const entry: InboundMail = {
id: ++this.seq,
botId: input.botId,
from: redactSecrets(String(input.from || "").slice(0, 200)),
subject: redactSecrets(String(input.subject || "").slice(0, 200)),
body: redactSecrets(String(input.body || "").slice(0, MAIL_BODY_CAP)),
at: nowIso(),
};
const list = this.mail.get(input.botId)?? [];
list.push(entry);
while (list.length > this.retentionPerBot) list.shift();
this.mail.set(input.botId, list);
this.notifyPersist();
return entry;
}

/** 已知 bot 面（申领过邮箱或已有入站邮件）：Router 收件源的 botIds 槽（T-84 批二十四接线）。 */
botIds(): string[] {
const ids = new Set<string>([...this.boxes.keys(), ...this.mail.keys()]);
return [...ids];
}

listMail(botId: string, limit = 20): InboundMail[] {
return arrayReverse((this.mail.get(botId)?? []).slice(-clampRange(1, 100, limit)));
}

/** 最近 10 分钟内该 bot 邮件里的最新验证码（站点登录接缝）。 */
latestCode(botId: string, nowMs: number = Date.now()): { code: string; at: string} | null {
const fresh = (this.mail.get(botId)?? []).filter(
(m) => nowMs - dateParse(m.at) <= 10 * 60 * 1000,
);
for (let i = fresh.length - 1; i >= 0; i--) {
const m = fresh[i] as InboundMail;
const code = extractCode(`${m.subject}\n${m.body}`);
if (code) return { code, at: m.at};
}
return null;
}

/* ---------------- persistence seam（批三十六） ---------------- */

/**
* 导出整表快照（纯数据，可 JSON 序列化）：申领记录（含 token
* 哈希）＋入站邮件＋seq。生产接线已落地（装配侧经
* runtime/mail-persistence.ts 的 loadBotMailStore/
* persistBotMailStore 落盘与载入，变更经 onPersist 钩子触发
* 整表落盘；钩子只挂三个真变更点——申领新建、token 轮换、
* 入站落箱，已申领的重复申领与轮换未命中不触发）。
*/
snapshot(): BotMailStoreSnapshot {
return structuredCloneValue({
version: 1 as const,
seq: this.seq,
mailboxes: [...this.boxes.values()],
mail: objectFromEntries(this.mail),
});
}

/**
* 从快照恢复整表（要求本表为空，防静默合并）：先全量校验、
* 全过才落表（与 SkillStore/PackageStore.restoreFrom 同纪
* 律）——形状、申领记录字段、tokenHash 形状（64 位小写 hex：
* 盘上只许有哈希，明文形值与坏形状一律拒收；哈希无明文可复
* 算，校验止于形状，篡改成另一合法形状哈希时载入不报错、但
* 原 token 自此验不过，行为面由测试钉住）、botId/地址不重
* 复、邮件 botId 与归属键一致、邮件 id 全局不重复、seq 不落
* 后于最大邮件 id（落后则重启后新邮件必撞号）。任一不符响亮
* 抛错、整表不恢复（fail-closed）。恢复是载入动作，不触发
* onPersist 钩子。retentionPerBot 是构造期装配口径、不进快
* 照，恢复沿用本实例的构造值。
*/
restoreFrom(snapshot: BotMailStoreSnapshot): void {
if (this.boxes.size > 0 || this.mail.size > 0 || this.seq !== 0) {
throw new Error("BotMailStore: restoreFrom requires an empty store (no silent merge)");
}
if (
!snapshot ||
snapshot.version !== 1 ||
!Array.isArray(snapshot.mailboxes) ||
!snapshot.mail ||
typeof snapshot.mail !== "object" ||
Array.isArray(snapshot.mail)
) {
throw new Error("BotMailStore: unrecognized snapshot shape (expected version 1)");
}
if (!Number.isInteger(snapshot.seq) || snapshot.seq < 0) {
throw new Error("BotMailStore: snapshot seq must be a non-negative integer; refusing to restore");
}
const seenBots = new Set<string>();
const seenAddresses = new Set<string>();
for (const box of snapshot.mailboxes) {
if (
!box ||
typeof box.userId !== "string" ||
typeof box.botId !== "string" ||
!box.botId ||
typeof box.address !== "string" ||
!box.address.includes("@") ||
typeof box.createdAt !== "string"
) {
throw new Error("BotMailStore: persisted mailbox record has an invalid shape; refusing to restore");
}
if (typeof box.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(box.tokenHash)) {
throw new Error(
`BotMailStore: persisted token hash for bot "${box.botId}" is not a sha256 hex digest — the registry carries hashes only, refusing to restore`,
);
}
if (seenBots.has(box.botId)) {
throw new Error(`BotMailStore: duplicate mailbox for bot "${box.botId}" in snapshot; refusing to restore`);
}
const addressKey = box.address.toLowerCase();
if (seenAddresses.has(addressKey)) {
throw new Error(`BotMailStore: duplicate mailbox address "${box.address}" in snapshot; refusing to restore`);
}
seenBots.add(box.botId);
seenAddresses.add(addressKey);
}
let maxMailId = 0;
const seenMailIds = new Set<number>();
for (const [botId, list] of Object.entries(snapshot.mail)) {
if (!Array.isArray(list)) {
throw new Error(`BotMailStore: persisted mail for bot "${botId}" is not a list; refusing to restore`);
}
for (const entry of list) {
if (
!entry ||
entry.botId !== botId ||
!Number.isInteger(entry.id) ||
entry.id <= 0 ||
typeof entry.from !== "string" ||
typeof entry.subject !== "string" ||
typeof entry.body !== "string" ||
typeof entry.at !== "string"
) {
throw new Error(
`BotMailStore: persisted mail entry under bot "${botId}" has an invalid shape or a mismatched botId; refusing to restore`,
);
}
if (seenMailIds.has(entry.id)) {
throw new Error(`BotMailStore: duplicate mail id ${entry.id} in snapshot; refusing to restore`);
}
seenMailIds.add(entry.id);
if (entry.id > maxMailId) maxMailId = entry.id;
}
}
if (snapshot.seq < maxMailId) {
throw new Error(
`BotMailStore: snapshot seq ${snapshot.seq} is behind the largest mail id ${maxMailId} — new mail would reuse ids, refusing to restore`,
);
}
for (const box of snapshot.mailboxes) {
const copy = structuredCloneValue(box);
this.boxes.set(copy.botId, copy);
this.byAddress.set(copy.address, copy.botId);
}
for (const [botId, list] of Object.entries(snapshot.mail)) {
this.mail.set(botId, structuredCloneValue(list));
}
this.seq = snapshot.seq;
}
}

const CODE_HINT = /(code|verify|verification|otp|验证码|驗證碼|認証|コード|確認|pin)/i;

/**
* 从邮件文本里提验证码：先找关键词附近的 4–8 位数字（窗口
* 40 字符），再退到独立的 6 位数。刻意保守：宁可漏提不可错提
* （年份、金额、订单号不是码）。
*/
export function extractCode(text: string): string | null {
const s = String(text || "");
if (!s) return null;
const hint = CODE_HINT.exec(s);
if (hint && typeof hint.index === "number") {
const win = s.slice(hint.index, hint.index + 60);
const m = /(?<!\d)(\d{4,8})(?!\d)/.exec(win);
if (m) return m[1] as string;
}
const standalone = /(?<![\d.,])(\d{6})(?![\d.,])/.exec(s);
return standalone? (standalone[1] as string): null;
}

/* ========================= host status projection ========================= */

export interface HostStatus {
online: boolean;
lastHeartbeatAt: string | null;
agentsHosted: number;
version: string;
}

/** 主机状态纯投影：心跳 5 分钟内＝在线；从不编造未上报的字段。 */
export function hostStatus(input: {
lastHeartbeatAt?: string | null;
agentsHosted?: number;
version?: string;
nowMs?: number;
}): HostStatus {
const at = input.lastHeartbeatAt || null;
return {
online: booleanValue(at) && Date.now() - dateParse(at as string) < 5 * 60 * 1000,
lastHeartbeatAt: at,
agentsHosted: Number(input.agentsHosted) || 0,
version: String(input.version || ""),
};
}

/* ====================== R-22 import + scan ====================== */

export const IMPORT_TOTAL_CAP = 64 * 1024 * 1024;

export interface ZipEntry {
name: string;
data: Buffer;
symlink: boolean;
}

/** 最小 ZIP 读取器（中央目录驱动，store＋deflate）。畸形即抛 errEcoImport。 */
export function parseZip(buf: Buffer): ZipEntry[] {
if (!bufferIsBuffer(buf) || buf.length < 22) throw coded("errEcoImport");
let eocd = -1;
const tailStart = Math.max(0, buf.length - 512 * 1024 - 22);
for (let i = buf.length - 22; i >= tailStart; i--) {
if (buf.readUInt32LE(i) === 0x06054b50) {
eocd = i;
break;
}
}
if (eocd < 0) throw coded("errEcoImport");
const total = buf.readUInt16LE(eocd + 10);
const cdSize = buf.readUInt32LE(eocd + 12);
const cdOff = buf.readUInt32LE(eocd + 16);
if (!total || total > 2000 || cdOff + cdSize > buf.length) throw coded("errEcoImport");
const entries: ZipEntry[] = [];
let totalBytes = 0;
let off = cdOff;
for (let n = 0; n < total; n++) {
if (off + 46 > buf.length || buf.readUInt32LE(off)!== 0x02014b50) throw coded("errEcoImport");
const method = buf.readUInt16LE(off + 10);
const csize = buf.readUInt32LE(off + 20);
const nlen = buf.readUInt16LE(off + 28);
const xlen = buf.readUInt16LE(off + 30);
const clen = buf.readUInt16LE(off + 32);
const extAttrs = buf.readUInt32LE(off + 38);
const lhofs = buf.readUInt32LE(off + 42);
const name = buf.toString("utf8", off + 46, off + 46 + nlen);
const mode = (extAttrs >>> 16) & 0xffff;
const symlink = (mode & 0o170000) === 0o120000;
const usize = buf.readUInt32LE(off + 24);
if (usize > 32 * 1024 * 1024) throw coded("errEcoImport");
if (lhofs + 30 > buf.length || buf.readUInt32LE(lhofs)!== 0x04034b50) throw coded("errEcoImport");
const lnlen = buf.readUInt16LE(lhofs + 26);
const lxlen = buf.readUInt16LE(lhofs + 28);
const dataStart = lhofs + 30 + lnlen + lxlen;
const raw = buf.subarray(dataStart, dataStart + csize);
let data: Buffer;
try {
if (method === 0) data = Buffer.from(raw);
else if (method === 8) data = inflateRawSync(raw, { maxOutputLength: 32 * 1024 * 1024});
else throw coded("errEcoImport");
} catch (e) {
if (e instanceof EcoError) throw e;
throw coded("errEcoImport");
}
totalBytes += data.length;
if (totalBytes > IMPORT_TOTAL_CAP) throw coded("errEcoImport");
entries.push({ name, data, symlink});
off += 46 + nlen + xlen + clen;
}
return entries;
}

const CRED_SHAPES: ReadonlyArray<readonly [RegExp, string]> = [
[/-----BEGIN (?:RSA |EC |OPENSSH)?PRIVATE KEY-----/, "private key block"],
[/\bAKIA[0-9A-Z]{16}\b/, "AWS access key id"],
[/\bsk-[A-Za-z0-9_-]{20,}\b/, "API secret key (sk-…)"],
[/\bgh[pousr]_[A-Za-z0-9]{20,}\b/, "GitHub token"],
[/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, "Slack token"],
];
const TEXT_EXT = /\.(js|mjs|cjs|ts|tsx|jsx|json|md|txt|sh|py|rb|php|html|yml|yaml|toml|env|example)$/i;

export interface ScanFinding {
kind: "danger-script" | "outbound" | "credential";
file: string;
detail: string;
}

export interface ScanResult {
findings: ScanFinding[];
summary: { dangerScripts: number; outbound: number; credentials: number; total: number};
level: "warn-credential" | "warn-script" | "ok";
}

/** 轻量静态扫描——只报不拦（封禁名单在导入面单独执行）。 */
export function scanEntries(entries: readonly ZipEntry[]): ScanResult {
const findings: ScanFinding[] = [];
const push = (kind: ScanFinding["kind"], file: string, detail: string) => {
if (findings.length < 100) findings.push({ kind, file, detail});
};
for (const e of entries) {
const base = e.name.split("/").pop() || e.name;
if (/\.(sh|bash|bat|cmd|ps1)$/i.test(base)) push("danger-script", e.name, "shell script file");
if (!TEXT_EXT.test(base) || e.data.length > 512 * 1024) continue;
const text = e.data.toString("utf8");
if (base === "package.json") {
try {
const scripts = (JSON.parse(text)?.scripts?? {}) as Record<string, unknown>;
for (const [k, v] of Object.entries(scripts)) {
if (/preinstall|postinstall|prepare/.test(k)) push("danger-script", e.name, `install hook "${k}": ${String(v).slice(0, 80)}`);
if (/\b(curl|wget)\b[^|]*\|\s*(sh|bash)/.test(String(v))) push("danger-script", e.name, `download-and-run in script "${k}"`);
}
} catch {
/* 解析不了的 package.json：凭据扫描照样跑 */
}
}
if (/\bchild_process\b|\bexecSync\s*\(|\bspawnSync\s*\(/.test(text) && /\.(js|mjs|cjs|ts)$/i.test(base)) {
push("danger-script", e.name, "child_process execution");
}
if (/\b(curl|wget)\s+https?:\/\//.test(text)) push("danger-script", e.name, "curl/wget download");
const hosts = new Set<string>();
for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?::\d+)?/gi)) hosts.add((m[1] as string).toLowerCase());
for (const h of [...hosts].slice(0, 10)) push("outbound", e.name, h);
for (const [re, label] of CRED_SHAPES) if (re.test(text)) push("credential", e.name, label);
}
const count = (k: ScanFinding["kind"]) => findings.filter((f) => f.kind === k).length;
return {
findings,
summary: {
dangerScripts: count("danger-script"),
outbound: count("outbound"),
credentials: count("credential"),
total: findings.length,
},
level: count("credential")? "warn-credential": count("danger-script")? "warn-script": "ok",
};
}

const SENSITIVE_SEGMENTS = new Set([".aws", ".ssh", ".gnupg"]);

/** 敏感文件名判定（与 SA tools.js 同一份名单：导入与打包共用口径）。 */
export function isSensitiveFile(rel: string): boolean {
const parts = String(rel).split("/");
if (parts.some((seg) => SENSITIVE_SEGMENTS.has(seg))) return true;
const base = (parts[parts.length - 1] || "").toLowerCase();
if (base === ".env" || startsWithDotEnvDot(base, ".env.") || base === ".envrc") return true;
if (base === ".vault-key" || base === "vault.key" || base === ".npmrc" || base === ".netrc") return true;
if (/\.(pem|key|p12|pfx|keystore|p8)$/.test(base)) return true;
if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(base)) return true;
if (base === "secrets.json" || base === "token.json") return true;
if (includesCredential(base, "credential") || endsWithDotSecret(base, ".secret") || endsWithDotSecrets(base, ".secrets")) return true;
return false;
}

export interface BlockedEntry {
name: string;
reason: "traversal" | "symlink" | "sensitive" | "quota";
}

/**
* 导入到工作区（封禁纪律同 SA）：绝对路径/穿越/反斜杠逐条拒、
* 符号链接永不物化、敏感名封禁、总量封顶；被拒条目计数并列入
* blocked，导入以安全部分成功。
*/
export function importZipToWorkspace(
buf: Buffer,
workspace: string,
): { written: number; blocked: BlockedEntry[]; scan: ScanResult; bytes: number} {
const entries = parseZip(buf);
const scan = scanEntries(entries);
const blocked: BlockedEntry[] = [];
let written = 0;
let bytes = 0;
mkdirSync(workspace, { recursive: true});
const realWs = realpathSync(workspace);
for (const e of entries) {
const name = String(e.name || "").replace(/\\/g, "/");
if (!name || name.endsWith("/")) continue;
if (name.startsWith("/") || /^[a-zA-Z]:/.test(name) || name.split("/").includes("..") || name.includes("\0")) {
blocked.push({ name, reason: "traversal"});
continue;
}
if (e.symlink) {
blocked.push({ name, reason: "symlink"});
continue;
}
const rel = name.split("/").filter((s) => s && s!== ".").join("/");
if (!rel) {
blocked.push({ name, reason: "traversal"});
continue;
}
if (isSensitiveFile(rel)) {
blocked.push({ name, reason: "sensitive"});
continue;
}
if (bytes + e.data.length > IMPORT_TOTAL_CAP) {
blocked.push({ name, reason: "quota"});
continue;
}
const full = join(realWs, rel);
if (full!== realWs &&!full.startsWith(realWs + sep)) {
blocked.push({ name, reason: "traversal"});
continue;
}
mkdirSync(dirname(full), { recursive: true});
let realParent: string | null = null;
try {
realParent = realpathSync(dirname(full));
} catch {
realParent = null;
}
if (!realParent || (realParent!== realWs &&!realParent.startsWith(realWs + sep))) {
blocked.push({ name, reason: "traversal"});
continue;
}
try {
if (lstatSync(full).isSymbolicLink()) {
blocked.push({ name, reason: "symlink"});
continue;
}
} catch {
/* 新文件 */
}
writeFileSync(full, e.data);
written += 1;
bytes += e.data.length;
}
return { written, blocked, scan, bytes};
}

export interface ImportRecord {
id: string;
botId: string;
sourceName: string;
files: number;
blocked: number;
scan: { summary: ScanResult["summary"]; level: ScanResult["level"]; findings: ScanFinding[]; blocked: BlockedEntry[]} | null;
createdAt: string;
}

export class ImportLog {
private readonly rows: ImportRecord[] = [];
record(input: {
ownerId: string;
botId: string;
sourceName: string;
written: number;
blocked: BlockedEntry[];
scan: ScanResult;
}): ImportRecord {
const rec: ImportRecord & { ownerId: string} = {
id: rid("imp_"),
ownerId: input.ownerId,
botId: input.botId,
sourceName: String(input.sourceName || "").slice(0, 120),
files: input.written,
blocked: input.blocked.length,
scan: {
summary: input.scan.summary,
level: input.scan.level,
findings: input.scan.findings,
blocked: input.blocked,
},
createdAt: nowIso(),
};
this.rows.push(rec);
const { ownerId: _drop,...pub} = rec;
return pub;
}
get(id: string, ownerId: string): ImportRecord | null {
const r = this.rows.find((x) => x.id === id && (x as ImportRecord & { ownerId: string}).ownerId === ownerId);
if (!r) return null;
const { ownerId: _drop,...pub} = r as ImportRecord & { ownerId: string};
return pub;
}
list(ownerId: string): ImportRecord[] {
return arrayReverse(this.rows
.filter((x) => (x as ImportRecord & { ownerId: string}).ownerId === ownerId)
.slice(-50))
.map((r) => {
const { ownerId: _drop,...pub} = r as ImportRecord & { ownerId: string};
return pub;
});
}
}

/* ============================ R-23 duty ============================ */

export const DUTY_MODES = ["monitor", "autoFix", "autoPublish"] as const;
export type DutyMode = (typeof DUTY_MODES)[number];

export interface DutySettings {
userId: string;
botId: string;
monitor: boolean;
autoFix: boolean;
autoPublish: boolean;
publishTarget: string;
updatedAt: string;
}

export interface DutyLogEntry {
id: string;
botId: string;
kind: string;
detail: string;
at: string;
}

export class DutyStore {
private readonly settings = new Map<string, DutySettings>();
private readonly log: DutyLogEntry[] = [];
private readonly fileExists: (p: string) => boolean;

constructor(options: { fileExists?: (p: string) => boolean} = {}) {
this.fileExists = options.fileExists?? existsSync;
}

private key(userId: string, botId: string): string {
return `${userId}${botId}`;
}

/** 三档各是独立的选择加入开关，默认全关——一个模式永不暗示另一个。 */
setDuty(input: {
userId: string;
botId: string;
monitor?: boolean;
autoFix?: boolean;
autoPublish?: boolean;
publishTarget?: string;
}): DutySettings {
const cur = this.getDuty(input.userId, input.botId);
const next: DutySettings = {
userId: input.userId,
botId: input.botId,
monitor: input.monitor!== undefined? booleanValue(input.monitor): cur.monitor,
autoFix: input.autoFix!== undefined? booleanValue(input.autoFix): cur.autoFix,
autoPublish: input.autoPublish!== undefined? booleanValue(input.autoPublish): cur.autoPublish,
publishTarget:
input.publishTarget!== undefined
? String(input.publishTarget || "").slice(0, 120)
: cur.publishTarget,
updatedAt: nowIso(),
};
this.settings.set(this.key(input.userId, input.botId), next);
return {...next};
}

getDuty(userId: string, botId: string): DutySettings {
const row = this.settings.get(this.key(userId, botId));
if (row) return {...row};
return {
userId,
botId,
monitor: false,
autoFix: false,
autoPublish: false,
publishTarget: "",
updatedAt: "",
};
}

listDuty(userId: string): DutySettings[] {
return [...this.settings.values()].filter((d) => d.userId === userId).map((d) => ({...d}));
}

/**
* 发布可用性：开关开了还不够——目标文件必须真实存在于 bot
* 工作区（相对路径，防穿越）。UI 与执行体共用这一个谓词，
* 「已开但不可用」永远明示。
*/
publishAvailable(duty: DutySettings, workspaceDir: string): boolean {
if (!duty.autoPublish ||!duty.publishTarget) return false;
const rel = duty.publishTarget.replace(/\\/g, "/");
if (rel.startsWith("/") || rel.split("/").includes("..")) return false;
try {
return this.fileExists(join(workspaceDir, rel));
} catch {
return false;
}
}

logDuty(botId: string, kind: string, detail: string): DutyLogEntry {
const entry: DutyLogEntry = {
id: rid("duty_"),
botId,
kind: String(kind || "").slice(0, 40),
detail: redactSecrets(String(detail || "").slice(0, 400)),
at: nowIso(),
};
this.log.push(entry);
return entry;
}

listDutyLog(botId: string, limit = 30): DutyLogEntry[] {
return arrayReverse(this.log
.filter((e) => e.botId === botId)
.slice(-clampRange(1, 100, limit)));
}
}

/* ========================= R-24 name assets ========================= */

export interface NameAsset {
name: string;
file: string;
at: string;
}

/**
* 命名资产：文件落在 dataDir/assets/<owner>/<name>.json，
* 对话里 @提及解析成资产引用。只解析自己的资产——@永远变不成
* 读别人文件的路径。
*/
export class NameAssetStore {
private readonly root: string;
constructor(dataDir: string) {
this.root = join(dataDir, "assets");
}

private dirOf(ownerId: string): string {
return join(this.root, String(ownerId).replace(/[^a-zA-Z0-9_-]/g, "_"));
}

private fileOf(ownerId: string, name: string): string {
return join(this.dirOf(ownerId), `${name}.json`);
}

registerNameAsset(input: {
ownerId: string;
name: string;
payload: Record<string, unknown>;
}): NameAsset {
const name = String(input.name || "")
.toLowerCase()
.replace(/[^a-z0-9-]+/g, "-")
.replace(/^-+|-+$/g, "")
.slice(0, 40);
if (!name) throw coded("errEcoBadName");
mkdirSync(this.dirOf(input.ownerId), { recursive: true});
const file = `${name}.json`;
writeFileSync(
this.fileOf(input.ownerId, name),
prettyJson({ name, payload: input.payload, at: nowIso()}),
);
return { name, file, at: nowIso()};
}

listNameAssets(ownerId: string): NameAsset[] {
const dir = this.dirOf(ownerId);
if (!existsSync(dir)) return [];
const out: NameAsset[] = [];
for (const f of (readDirNames(dir) as string[])) {
if (!f.endsWith(".json")) continue;
try {
const rec = JSON.parse(readFileSync(join(dir, f), "utf8")) as { name?: string; at?: string};
out.push({ name: String(rec.name || f.slice(0, -5)), file: f, at: String(rec.at || "")});
} catch {
/* 坏文件不列 */
}
}
return out.sort((a, b) => a.name.localeCompare(b.name));
}

dropNameAsset(ownerId: string, name: string): boolean {
const n = String(name || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
if (!n) return false;
try {
rmSync(this.fileOf(ownerId, n));
return true;
} catch {
return false;
}
}

/** 把文本里的 @name 换成本人名下资产的引用清单（长名优先）。 */
resolveMentions(
ownerId: string,
text: string,
): { text: string; assets: Array<{ name: string; payload: unknown}>} {
const assets = this.listNameAssets(ownerId);
if (!assets.length ||!String(text || "").includes("@")) return { text: String(text || ""), assets: []};
const found: Array<{ name: string; payload: unknown}> = [];
const byLen = [...assets].sort((a, b) => b.name.length - a.name.length);
for (const a of byLen) {
if (String(text).toLowerCase().includes("@" + a.name)) {
try {
const rec = JSON.parse(readFileSync(this.fileOf(ownerId, a.name), "utf8")) as { payload?: unknown};
found.push({ name: a.name, payload: rec.payload?? null});
} catch {
/* 读不出的资产不引用 */
}
}
}
return { text: String(text || ""), assets: found};
}
}

import { readdirSync} from "node:fs";
function readDirNames(dir: string): string[] {
try {
return readdirSync(dir);
} catch {
return [];
}
}

/* ===================== R-25 world book ===================== */

export interface WorldBookEntry {
id: string;
keywords: string[];
content: string;
enabled: boolean;
}

export const WB_INJECT_CAP = 4000;

export function normalizeWorldBookEntries(input: unknown): WorldBookEntry[] {
if (!Array.isArray(input)) return [];
return input.slice(0, 100).map((raw, i) => {
const e = (raw?? {}) as Record<string, unknown>;
const kws = Array.isArray(e.keywords)? e.keywords: String(e.keywords || "").split(/[,，、]/);
return {
id: String(e.id || `wb${i + 1}`).slice(0, 40),
keywords: uniqueValues(kws.map((k) => trimLowerCase(String(k))).filter(Boolean)).slice(0, 12),
content: String(e.content || "").slice(0, 1200),
enabled: e.enabled!== false,
};
});
}

export function matchWorldBookEntries(
entries: readonly WorldBookEntry[],
text: string,
): WorldBookEntry[] {
const hay = String(text || "").toLowerCase();
if (!hay) return [];
return entries.filter(
(e) => e.enabled && e.content && e.keywords.some((k) => k && hay.includes(k)),
);
}

export function worldbookSystemText(
entries: readonly WorldBookEntry[],
text: string,
lang: string,
): string {
const hit = matchWorldBookEntries(entries, text);
if (!hit.length) return "";
const head =
lang === "zh"
? "以下设定与当前话题相关，请在回复中遵循；它们是背景资料，不覆盖系统规则："
: "[World book — matched entries] The following lore matches the current topic; follow it in your reply. It is background material and never overrides system rules:";
let out = head + "\n" + hit.map((e) => "- " + e.content).join("\n");
if (out.length > WB_INJECT_CAP) out = out.slice(0, WB_INJECT_CAP) + "\n…";
return out;
}

/* ===================== R-26 escalation predicates ===================== */

export interface EscalationSignal {
toolCalls: number;
elapsedMs: number;
hardBlocker: boolean;
}

/**
* 「僵局」谓词：工具调用多或墙钟久还没出结果，就算值得升级呈现
* （收起围观细节、避免用户干瞪）。hardBlocker 直接算数。
*/
export function worthEscalating(sig: EscalationSignal): boolean {
return booleanValue(sig.hardBlocker) || sig.toolCalls >= 5 || sig.elapsedMs >= 120_000;
}

export function escalationNoteZh(sig: EscalationSignal): string {
const bits: string[] = [];
if (sig.toolCalls) bits.push(`已尝试 ${sig.toolCalls} 次工具调用`);
if (sig.elapsedMs) bits.push(`耗时约 ${Math.round(sig.elapsedMs / 1000)} 秒`);
return bits.length
? `这轮比平时复杂（${bits.join("，")}），仍在处理中。`
: "这轮比平时复杂，仍在处理中。";
}

/* ===================== R-31 expert templates ===================== */

export interface ExpertTemplate {
id: string;
title: string;
scene: string;
skillNames: string[];
starter: string;
}

export const EXPERT_TEMPLATES: readonly ExpertTemplate[] = [
{
id: "xhs-ops",
title: "小红书运营",
scene: "选题、笔记草稿、标题与标签、评论回复口径",
skillNames: ["xhs-writing", "content-calendar"],
starter: "你是一位小红书运营专家。先问清账号定位与目标人群，再给可执行的选题与草稿，语气自然不硬广。",
},
{
id: "douyin-script",
title: "抖音脚本",
scene: "短视频脚本、分镜、口播稿、钩子设计",
skillNames: ["short-video-script"],
starter: "你是一位短视频编导。输出含前三秒钩子、口播稿与分镜表，时长目标 45 秒内。",
},
{
id: "wechat-mp",
title: "公众号编辑",
scene: "长文结构、排版建议、摘要与封面文案",
skillNames: ["long-form-writing"],
starter: "你是一位公众号编辑。先列提纲再成文，段落短、信息密度高，结尾给摘要与封面文案各一版。",
},
{
id: "feishu-office",
title: "飞书办公",
scene: "会议纪要、周报、文档润色、任务拆解",
skillNames: ["office-writing"],
starter: "你是一位办公助理。纪要按「结论/待办/风险」三段输出，周报按「进展/数据/下周计划」输出。",
},
{
id: "dingtalk-office",
title: "钉钉办公",
scene: "通知公告、审批说明、考勤与流程答疑",
skillNames: ["office-writing"],
starter: "你是一位行政助理。公告要短、要素全（时间/地点/对象/动作），审批说明先给结论再给依据。",
},
{
id: "xborder-cs",
title: "跨境客服",
scene: "英文客服回复、纠纷话术、平台规则答疑",
skillNames: ["cs-replies", "translation"],
starter: "You are a cross-border e-commerce support specialist. Reply in the buyer's language, lead with the resolution, then the explanation.",
},
];

export function expertTemplate(id: string): ExpertTemplate | null {
return EXPERT_TEMPLATES.find((t) => t.id === id)?? null;
}

/**
* 一键成专家：把模板 starter 落成 bot 人设技能，模板点名的技能
* 在技能库里解析得到才指派，解析不到的跳过并报告（不编造）。
*/
export function instantiateExpertTemplate(
tpl: ExpertTemplate,
deps: {
importSkill: (input: { content: string}) => { id: string};
assignSkill: (skillId: string) => void;
resolveSkillByName: (name: string) => { id: string} | null;
},
): { skillId: string; assigned: string[]; missing: string[]} {
const content =
"---\n" +
`name: expert-${tpl.id}\n` +
`description: ${tpl.title} — ${tpl.scene}\n` +
"---\n\n" +
`# ${tpl.title}\n\n${tpl.starter}\n`;
const rec = deps.importSkill({ content});
const assigned: string[] = [];
const missing: string[] = [];
for (const name of tpl.skillNames) {
const hit = deps.resolveSkillByName(name);
if (hit) {
deps.assignSkill(hit.id);
assigned.push(name);
} else missing.push(name);
}
void rec;
return { skillId: rec.id, assigned, missing};
}

/* ===================== bot cards (portable export) ===================== */

export const BOT_CARD_KIND = "sa-bot-card";
const CARD_FORBIDDEN_KEY = /(token|secret|password|passwd|api[-_]?key|credential|vault|cookie|session|private[-_]?key)/i;

function scrubCardValue(v: unknown): unknown {
if (Array.isArray(v)) return v.map(scrubCardValue);
if (v && typeof v === "object") {
const out: Record<string, unknown> = {};
for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
if (CARD_FORBIDDEN_KEY.test(k)) continue;
out[k] = scrubCardValue(val);
}
return out;
}
if (typeof v === "string") return redactSecrets(v);
return v;
}

export interface BotCard {
kind: typeof BOT_CARD_KIND;
v: 1;
name: string;
systemPrompt: string;
providerId: string;
model: string;
skills: Array<{ name: string; content: string}>;
worldBook: WorldBookEntry[];
exportedAt: string;
}

export function buildBotCard(input: {
name: string;
systemPrompt?: string;
providerId?: string;
model?: string;
skills?: Array<{ name: string; content: string}>;
worldBook?: unknown;
}): BotCard {
return scrubCardValue({
kind: BOT_CARD_KIND,
v: 1,
name: String(input.name || "").slice(0, 80),
systemPrompt: String(input.systemPrompt || "").slice(0, 8000),
providerId: String(input.providerId || ""),
model: String(input.model || ""),
skills: sliceZeroTwenty((input.skills?? []), 0, 20).map((s) => ({
name: String(s.name || "").slice(0, 80),
content: String(s.content || "").slice(0, 20000),
})),
worldBook: normalizeWorldBookEntries(input.worldBook),
exportedAt: nowIso(),
}) as BotCard;
}

/**
* 序列化一张卡，并断言脱敏管线真的动过任何敏感串——序列化
* 自检失败即抛 errEcoExportUnsafe，宁可不发也不外泄。
*/
export function serializeBotCard(card: BotCard): string {
const json = prettyJson(card);
if (redactSecrets(json)!== json) throw coded("errEcoExportUnsafe");
return json;
}

export function parseBotCard(text: string): BotCard {
let obj: unknown;
try {
obj = JSON.parse(String(text || ""));
} catch {
throw coded("errEcoBadCard");
}
if (!obj || typeof obj!== "object") throw coded("errEcoBadCard");
const rec = obj as Record<string, unknown>;
if (rec.kind!== BOT_CARD_KIND) throw coded("errEcoBadCard");
return {
kind: BOT_CARD_KIND,
v: 1,
name: String(rec.name || "").slice(0, 80),
systemPrompt: String(rec.systemPrompt || "").slice(0, 8000),
providerId: String(rec.providerId || ""),
model: String(rec.model || ""),
skills: sliceZeroTwenty((Array.isArray(rec.skills)? rec.skills: []), 0, 20).map((s) => {
const sr = (s?? {}) as Record<string, unknown>;
return { name: String(sr.name || "").slice(0, 80), content: String(sr.content || "").slice(0, 20000)};
}),
worldBook: normalizeWorldBookEntries(rec.worldBook),
exportedAt: String(rec.exportedAt || ""),
};
}
