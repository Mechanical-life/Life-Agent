// 暂存上传管线（SA 迁移批二，M-16 补强）：对位 SA server.js 的
// staged uploads（条 92 先传后发）＋条 148 格式边界。盘点复核
// 结论：框架此前只有浏览器截图附件面（browser/attachments），
// 用户文件上传管线缺失——本模块补齐其逻辑层：
//   - 先传后发：文件先落盘暂存、拿到 uploadId，发消息时只带引用；
//   - 绑定纪律：uploadId 绑 bot＋user，他人引用与未知 id 同样拒绝；
// - 上限与 TTL：单文件 25MB（2026-12-19 与站点对齐）、暂存 30 分钟懒清扫；
//   - 名称清洗：控制字符折叠、路径分隔剥离、长度封顶（SA 条
//     P1-11 的同一课：附件名不得把伪造行印进系统面）；
//   - 格式边界（条 148）：活动格式（html/svg/js/xml/pdf/swf…）
//     永远 download-only、绝不内联渲染；可执行体只存不跑；图片
//     可内联给视觉面；文本类可读入上下文；其余二进制只存。
// 协议层的 HTTP 路由属装配面，本模块只管存储与分类口径。

import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { fileExtension as extOf } from "./file-extension.js";

export const UPLOAD_MAX_BYTES = 25 * 1024 * 1024; // 2026-12-19 无硬限制批：10MB→25MB，与站点附件上限/平台事实口径对齐
export const UPLOAD_TTL_MS = 30 * 60 * 1000;

/** 活动格式：可携带脚本/主动内容，永不内联（SA 下载路由的 active 集合）。 */
const ACTIVE_EXTS = new Set([
  ".html", ".htm", ".xhtml", ".shtml", ".hta", ".mht", ".mhtml",
  ".svg", ".svgz", ".xht", ".js", ".mjs", ".xml", ".pdf", ".swf",
  /* loop114: XSLT transforms to HTML in-browser; .htaccess is
     server config, never a plain attachment. */
  ".xsl", ".xslt", ".htaccess",
]);
/** 可执行体：只存不跑。 */
const EXECUTABLE_EXTS = new Set([
  ".exe", ".msi", ".bat", ".cmd", ".com", ".scr", ".ps1", ".sh",
  ".bash", ".zsh", ".app", ".deb", ".rpm", ".dmg", ".pkg", ".jar",
  /* loop114: installers / script hosts / server-side code that
     previously classified as inert "stored" with executable=false,
     so no surface could warn about them. */
  ".apk", ".ipa", ".msix", ".appx", ".crx", ".xpi", ".vbs", ".jse",
  ".wsf", ".wsh", ".reg", ".lnk", ".url", ".scf", ".war", ".ear",
  ".class", ".php", ".phtml", ".jsp", ".jspx", ".asp", ".aspx",
  ".cgi", ".psm1", ".application", ".xbap", ".gadget",
]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico"]);
const TEXT_EXTS = new Set([
  ".txt", ".md", ".json", ".csv", ".tsv", ".log", ".yaml", ".yml",
  ".toml", ".ini", ".ts", ".tsx", ".jsx", ".py", ".rs", ".go", ".java",
  ".c", ".h", ".cpp", ".css", ".sql",
]);

export type AttachmentDisposition = "inline-image" | "readable-text" | "download-only" | "stored";

export interface AttachmentClassification {
  disposition: AttachmentDisposition;
  /** 活动格式（脚本/主动内容）——download-only 的原因之一，单列供 UI 明示。 */
  active: boolean;
  /** 可执行体——只存不跑。 */
  executable: boolean;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
};

/**
 * 内联图片 data URL 的 media_type 口径：与分类同源，按扩展名给，
 * 不信暂存时存下的声明 mime。声明 mime 来自上传方——Telegram
 * photo 没有 mime_type、网关缺省填 application/octet-stream，
 * 若原样拼进 data URL，视觉上游（Anthropic 口径）会以
 * 「image media_type must be one of image/jpeg, image/png,
 * image/gif, image/webp」整轮 400（2026-11-19 生产实证＋端点
 * 探针复证）。扩展名不在图表内时才回落声明 mime 中的 image/*，
 * 再不行回落 octet-stream（此时分类也不会是 inline-image）。
 */
export function inlineImageMime(name: string, storedMime?: string): string {
  const byExt = IMAGE_MIME_BY_EXT[extOf(name)];
  if (byExt) return byExt;
  /* loop114: the stored mime is uploader-declared. Returning it
     verbatim let "image/svg+xml" (script-bearing) or a CRLF-laden
     value ride into the data URL / headers. Only the raster types
     a vision upstream accepts may pass, normalized. */
  const declared = safeUploadMime(storedMime);
  if (["image/jpeg", "image/png", "image/gif", "image/webp"].includes(declared)) {
    return declared;
  }
  return "application/octet-stream";
}

/**
 * loop114: normalize an uploader-declared mime to a bare
 * token/token, lowercase, or octet-stream. Anything else (CRLF,
 * parameters, objects, oversize) never reaches storage or a header.
 */
export function safeUploadMime(raw: unknown): string {
  if (typeof raw !== "string") return "application/octet-stream";
  const s = raw.split(";")[0]!.trim().toLowerCase();
  return s.length <= 80 && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(s)
    ? s
    : "application/octet-stream";
}

const DOWNLOAD_MIME_BY_EXT: Record<string, string> = {
  ...IMAGE_MIME_BY_EXT,
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
  ".tsv": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".pdf": "application/pdf",
  ".zip": "application/zip",
};

/**
 * loop114: the Content-Type a staged download ships with is
 * derived from the (cleaned) file name + classification, never
 * from the uploader-declared mime. Before this, evil.txt declared
 * as image/svg+xml / text/html was served inline under that type
 * on the app origin — stored XSS via a rename. Active and
 * executable shapes always ship octet-stream (attachment).
 */
export function downloadContentType(
  name: string,
  classification: AttachmentClassification,
): string {
  if (classification.active || classification.executable) {
    return "application/octet-stream";
  }
  return DOWNLOAD_MIME_BY_EXT[extOf(name)] ?? "application/octet-stream";
}

/**
 * 音频格式集（语音输入批，2026-11-22）：内容主模型听不了——
 * 分类上仍是 stored（只存不读），但轮次入口预处理（protocol/
 * server 的 consumeUploadRefs）据此判定先走转写工序。与听写
 * 服务的格式集（dictation.ts）同源同义，此处按附件面口径独立
 * 一份（多 .webm 一致、含 TG 语音的 .oga）。
 */
const AUDIO_EXTS = new Set([
  ".ogg", ".oga", ".opus", ".mp3", ".wav", ".m4a", ".flac", ".aac", ".webm",
]);

/** 是否音频附件：扩展名优先，扩展名不在集内时以 audio/* mime 兜底（TG audio 的 mime 恒 audio/*）。 */
const AUDIO_MIME_RE =
  /^audio\/(mpeg|mp3|wav|x-wav|ogg|opus|mp4|x-m4a|flac|aac|webm|3gpp|amr)$/;
export function isAudioAttachment(name: string, mime?: string): boolean {
  if (AUDIO_EXTS.has(extOf(name))) return true;
  /* loop114: a declared audio mime must not reclassify an active
     or executable name (evil.html + audio/mpeg went to the
     transcription lane), and "audio/" alone is not a type. */
  const ext = extOf(name);
  if (ACTIVE_EXTS.has(ext) || EXECUTABLE_EXTS.has(ext)) return false;
  return AUDIO_MIME_RE.test(safeUploadMime(mime));
}

/** 格式边界分类（条 148）：mime 只作参考，扩展名口径优先（防伪造 mime 绕过）。 */
export function classifyAttachment(name: string, _mime?: string): AttachmentClassification {
  const ext = extOf(name);
  /* loop114: a double extension whose inner part is active or
     executable (evil.html.png, setup.exe.txt) is judged by the
     dangerous part — downstream tools and save dialogs key off
     either segment, and the final segment alone said "image". */
  const stem = ext ? name.slice(0, -ext.length) : name;
  const inner = extOf(stem);
  const active = ACTIVE_EXTS.has(ext) || ACTIVE_EXTS.has(inner);
  const executable = EXECUTABLE_EXTS.has(ext) || EXECUTABLE_EXTS.has(inner);
  if (active) return { disposition: "download-only", active: true, executable };
  if (executable) return { disposition: "stored", active: false, executable: true };
  if (IMAGE_EXTS.has(ext)) return { disposition: "inline-image", active: false, executable: false };
  if (TEXT_EXTS.has(ext)) return { disposition: "readable-text", active: false, executable: false };
  return { disposition: "stored", active: false, executable: false };
}

/* loop114: bidi overrides / zero-width / tag chars / lone
   surrogates — "report<U+202E>fdp.exe" must not visually become a
   PDF in a save dialog or file list (same family as sites
   http-headers cleanFileName). */
const NAME_STRIP_RE =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\u3164\ufeff\uffa0\u{e0000}-\u{e007f}]/gu;
const LONE_SURROGATE_RE =
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const RESERVED_STEM_RE = /^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\.|$)/i;

/** 附件名清洗（SA cleanAttachName 同口径）：剥路径、控制符折叠、封顶 80。 */
export function cleanAttachmentName(raw: string): string {
  const base = String(raw || "file").split(/[\\/]/).pop() || "file";
  let cleaned = base
    /* loop114: C0/C1 controls fold to a space first (pinned SA
       P1-11 behaviour: a forged newline becomes a visible gap,
       not a silent join); bidi/zero-width strip after. */
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .replace(NAME_STRIP_RE, "")
    .replace(LONE_SURROGATE_RE, "")
    .replace(/[:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    /* loop114: trailing dots/spaces are stripped by Windows and
       some download managers, so "evil.html." landed as
       evil.html while classifying as inert; a leading dot makes
       a hidden file (and ".html" a bare extension). */
    .replace(/[. ]+$/, "");
  if (cleaned.startsWith(".")) cleaned = `_${cleaned}`;
  /* loop114: cap by code points and keep the extension — the old
     UTF-16 slice(0,80) ate ".png" off long names (classification
     flipped to stored) and could split a surrogate pair. */
  const dot = cleaned.lastIndexOf(".");
  const ext = dot > 0 && cleaned.length - dot <= 16 ? cleaned.slice(dot) : "";
  let stem = (ext ? cleaned.slice(0, dot) : cleaned).replace(/[. ]+$/, "");
  stem = Array.from(stem)
    .slice(0, Math.max(1, 80 - Array.from(ext).length))
    .join("")
    .replace(/[. ]+$/, "");
  cleaned = (stem + ext).replace(/[. ]+$/, "");
  if (!cleaned) return "file";
  if (RESERVED_STEM_RE.test(cleaned)) cleaned = `_${cleaned}`;
  return cleaned;
}

export interface StagedUpload {
  uploadId: string;
  botId: string;
  userId: string | null;
  name: string;
  mime: string;
  size: number;
  /** 落盘相对路径（store root 下）。 */
  relPath: string;
  at: number;
  classification: AttachmentClassification;
}

interface Entry extends StagedUpload {
  absPath: string;
  /** loop114: inode pinned at stage time; read/sweep refuse a
   * swapped file (symlink or replacement) at the same path. */
  ino: number;
  dev: number;
}

/* loop114: botId becomes a directory name under the store root.
   "../escape" staged outside the root and an absolute botId
   rewrote relPath; only a plain identifier segment is a botId. */
const BOT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
function validBotId(v: unknown): v is string {
  return typeof v === "string" && BOT_ID_RE.test(v) && !v.includes("..");
}
function validUserId(v: unknown): v is string | null | undefined {
  return v === null || v === undefined ||
    (typeof v === "string" && v.length > 0 && v.length <= 256);
}
/** Public view: never the absolute path, classification copied. */
function viewOf(entry: Entry): StagedUpload {
  const { absPath: _abs, ino: _ino, dev: _dev, ...view } = entry;
  return { ...view, classification: { ...entry.classification } };
}

export class UploadStore {
  private readonly root: string;
  private readonly entries = new Map<string, Entry>();

  constructor(root: string) {
    this.root = resolve(root);
    mkdirSync(this.root, { recursive: true });
    /* loop114: entries are memory-only, so a restart orphaned
       every staged file on disk forever (production stock check:
       107 files / 36MB, all older than a day, TTL is 30min).
       Sweep only files this store's own naming produced
       (<stamp>-u<hex>-<name>) inside bot subdirs, only past TTL,
       never symlinks or anything else. */
    try {
      const cutoff = Date.now() - UPLOAD_TTL_MS;
      for (const botDir of readdirSync(this.root, { withFileTypes: true })) {
        if (!botDir.isDirectory()) continue;
        const dir = join(this.root, botDir.name);
        for (const f of readdirSync(dir, { withFileTypes: true })) {
          if (!f.isFile() || !/^\d{14}-u[0-9a-f]{6,16}-/.test(f.name)) continue;
          const abs = join(dir, f.name);
          try {
            if (statSync(abs).mtimeMs < cutoff) rmSync(abs, { force: true });
          } catch { /* one bad entry never blocks startup */ }
        }
      }
    } catch { /* root unreadable: stage() will fail loudly instead */ }
  }

  /** 暂存一个文件：超限响亮拒绝（调用方回 413），不落半成品。 */
  stage(input: {
    botId: string;
    userId?: string | null;
    name: string;
    mime?: string;
    bytes: Buffer;
    now?: number;
  }): StagedUpload {
    /* loop114: shape first. A string "bytes" was stored with a
       character count as its size, null/number botId threw raw
       TypeErrors from path/fs, an object userId/mime rode into
       the entry (and later into a response header), NaN now
       threw RangeError and a future now made an entry that
       never expires. */
    if (!validBotId(input.botId)) {
      throw new Error("UploadStore: invalid botId");
    }
    if (!validUserId(input.userId)) {
      throw new Error("UploadStore: invalid userId");
    }
    if (!Buffer.isBuffer(input.bytes)) {
      throw new Error("UploadStore: bytes must be a Buffer");
    }
    const realNow = Date.now();
    const now = typeof input.now === "number" && Number.isFinite(input.now)
      ? Math.min(input.now, realNow + 60_000)
      : realNow;
    this.sweep(now);
    if (input.bytes.length > UPLOAD_MAX_BYTES) {
      throw new Error(
        `UploadStore: file exceeds the ${UPLOAD_MAX_BYTES} byte cap (${input.bytes.length} bytes)`,
      );
    }
    const name = cleanAttachmentName(input.name);
    const mime = safeUploadMime(input.mime);
    const stamp = new Date(now).toISOString().replace(/[-:T]/g, "").slice(0, 14);
    const dir = join(this.root, input.botId);
    if (!resolve(dir).startsWith(this.root + sep)) {
      throw new Error("UploadStore: invalid botId");
    }
    mkdirSync(dir, { recursive: true });
    /* loop114: a symlinked bot dir would stage outside the root. */
    if (!lstatSync(dir).isDirectory()) {
      throw new Error("UploadStore: invalid botId");
    }
    /* loop114: 3 random bytes + second stamp + same name could
       collide and truncate another entry's file; 8 bytes and
       exclusive-create with retry, never overwrite. */
    let absPath = "";
    let fileName = "";
    for (let attempt = 0; ; attempt++) {
      fileName = `${stamp}-u${randomBytes(8).toString("hex")}-${name}`;
      absPath = join(dir, fileName);
      try {
        writeFileSync(absPath, input.bytes, { flag: "wx" });
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt >= 4) throw error;
      }
    }
    const st = statSync(absPath);
    const uploadId = `up-${randomBytes(8).toString("hex")}`;
    const entry: Entry = {
      uploadId,
      botId: input.botId,
      userId: input.userId ?? null,
      name,
      mime,
      size: input.bytes.length,
      relPath: `${input.botId}/${fileName}`,
      at: now,
      classification: classifyAttachment(name, mime),
      absPath,
      ino: st.ino,
      dev: st.dev,
    };
    this.entries.set(uploadId, entry);
    return viewOf(entry);
  }

  private expired(entry: Entry, now: number): boolean {
    return now - entry.at > UPLOAD_TTL_MS;
  }

  private drop(id: string, entry: Entry): void {
    this.entries.delete(id);
    try {
      /* Only unlink the file we staged: if the path now holds a
         different inode (swap), leave it alone. */
      const st = lstatSync(entry.absPath);
      if (st.ino === entry.ino && st.dev === entry.dev) {
        rmSync(entry.absPath, { force: true });
      }
    } catch {
      // 文件已不在不阻断清扫
    }
  }

  private bound(
    uploadId: string,
    binding: { botId: string; userId?: string | null },
  ): Entry | undefined {
    if (typeof uploadId !== "string" || !validBotId(binding?.botId)) return undefined;
    const entry = this.entries.get(uploadId);
    if (!entry) return undefined;
    /* loop114: TTL was only enforced when a later stage/list
       happened to sweep; lookup/read served expired entries
       indefinitely. Expiry is judged on every access. */
    if (this.expired(entry, Date.now())) {
      this.drop(uploadId, entry);
      return undefined;
    }
    if (entry.botId !== binding.botId) return undefined;
    /* loop114: an omitted userId was a wildcard for user-bound
       entries. Omitted means the null (local) binding, exactly
       like an explicit null; a null-bound entry stays readable
       by the local surfaces that stage without a user. */
    const bindingUser = binding.userId ?? null;
    if (entry.userId !== null && entry.userId !== bindingUser) return undefined;
    return entry;
  }

  /**
   * 按引用取暂存项：绑定不符（别的 bot/别的 user）与未知 id
   * 一律返回 undefined（SA 口径：拒绝形态不泄露存在性）。
   */
  lookup(uploadId: string, binding: { botId: string; userId?: string | null }): StagedUpload | undefined {
    const entry = this.bound(uploadId, binding);
    return entry ? viewOf(entry) : undefined;
  }

  /** loopcont32: binding-scoped staged list (file library). Same
   * binding discipline as lookup; expired entries swept first. */
  listFor(binding: { botId: string; userId?: string | null }): StagedUpload[] {
    this.sweep();
    if (!validBotId(binding?.botId)) return [];
    const bindingUser = binding.userId ?? null;
    const out: StagedUpload[] = [];
    for (const entry of this.entries.values()) {
      if (entry.botId !== binding.botId) continue;
      if (entry.userId !== null && entry.userId !== bindingUser) continue;
      out.push(viewOf(entry));
    }
    return out.sort((a, b) => b.at - a.at).slice(0, 200);
  }

  /** 读本体（下载/内联消费面用）；引用无效返回 undefined。 */
  read(uploadId: string, binding: { botId: string; userId?: string | null }): Buffer | undefined {
    const entry = this.bound(uploadId, binding);
    if (!entry) return undefined;
    try {
      /* loop114: a staged path swapped for a symlink (or another
         file) must not read whatever now sits there. */
      const st = lstatSync(entry.absPath);
      if (!st.isFile() || st.ino !== entry.ino || st.dev !== entry.dev) return undefined;
      return readFileSync(entry.absPath);
    } catch {
      return undefined;
    }
  }

  /** 懒清扫过期暂存（元数据与落盘文件一并清）。 */
  sweep(now: number = Date.now()): number {
    if (!Number.isFinite(now)) now = Date.now();
    let removed = 0;
    for (const [id, entry] of this.entries) {
      if (this.expired(entry, now)) {
        this.drop(id, entry);
        removed++;
      }
    }
    return removed;
  }

  get size(): number {
    return this.entries.size;
  }
}
