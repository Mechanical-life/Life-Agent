// 截图附件面（批 6）：截图本体走文件通道，事件与卡面只带引用
// （定版 2.8.1：引用含 id/URL＋尺寸＋时刻，永不带 base64 本体）。
// 附件落框架自有数据目录，引用不可猜（随机后缀）；数量上限 LRU
// 清理（T-6-08：附件不无限增长），清理动作经回调入账。
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

export interface AttachmentRef {
  ref: string;
  url: string;
  width: number;
  height: number;
  at: number;
}

interface Entry {
  ref: AttachmentRef;
  path: string;
  contentType: string;
}

const REF_PATTERN = /^att-[a-z0-9-]+$/;

/** 伺服类型→落盘扩展名（引用 URL 形状不变，扩展名只决定本体文件名）。 */
const EXT_BY_CONTENT_TYPE: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

export class AttachmentStore {
  private readonly dir: string;
  private readonly maxItems: number;
  private readonly entries = new Map<string, Entry>();
  private counter = 0;
  onEvict: ((ref: string) => void) | undefined;

  constructor(dir: string, options: { maxItems?: number } = {}) {
    this.dir = dir;
    this.maxItems = options.maxItems ?? 200;
    mkdirSync(dir, { recursive: true });
  }

  put(
    bytes: Buffer,
    size: { width: number; height: number },
    options: { contentType?: string } = {},
  ): AttachmentRef {
    // 缺省 image/png＝浏览器截图的既有口径逐字不变；view_image 发
    // 布面（1.6.5）按归一化后的真实类型传入，路由按条目类型伺服，
    // 不许把 jpeg/webp 本体谎报成 png。
    const contentType = options.contentType ?? "image/png";
    const ref = `att-${++this.counter}-${randomBytes(4).toString("hex")}`;
    const path = join(this.dir, `${ref}.${EXT_BY_CONTENT_TYPE[contentType] ?? "bin"}`);
    writeFileSync(path, bytes);
    const view: AttachmentRef = {
      ref,
      url: `/api/attachments/${ref}`,
      width: size.width,
      height: size.height,
      at: Date.now(),
    };
    this.entries.set(ref, { ref: view, path, contentType });
    while (this.entries.size > this.maxItems) {
      const oldest = this.entries.keys().next().value as string;
      const entry = this.entries.get(oldest)!;
      this.entries.delete(oldest);
      try {
        rmSync(entry.path, { force: true });
      } catch {
        // 文件已不在不阻断清理
      }
      this.onEvict?.(oldest);
    }
    return view;
  }

  /** 按引用取本体（协议服务器的附件路由用）；形状不合/不存在返回 undefined。 */
  read(ref: string): Buffer | undefined {
    if (!REF_PATTERN.test(ref)) return undefined;
    const entry = this.entries.get(ref);
    if (!entry || !existsSync(entry.path)) return undefined;
    return readFileSync(entry.path);
  }

  /** 按引用取伺服类型（发布时随条目落账）；形状不合/不存在返回 undefined。 */
  contentType(ref: string): string | undefined {
    if (!REF_PATTERN.test(ref)) return undefined;
    return this.entries.get(ref)?.contentType;
  }

  has(ref: string): boolean {
    return this.entries.has(ref);
  }

  get size(): number {
    return this.entries.size;
  }
}
