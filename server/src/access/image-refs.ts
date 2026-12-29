// 图片引用线格式助手（1.6.3）：imageRefs 里 data URL 的解析与
// 「模型可视 media_type」口径，Anthropic 与 OpenAI-compatible
// 两轨共用——两家视觉口径一致（jpeg/png/gif/webp），其余格式
// （avif/bmp/x-icon…）发过去只会被上游 400 整轮失败，必须在
// 线格式层降级为注记。注记纪律：data URL 只报格式，**绝不把
// base64 正文塞进注记**（旧行为曾把整段 base64 当文本发给
// 模型，既费 token 又等于图没发）。

/** 两轨共同的模型可视图片 media_type 集合。 */
export const MODEL_VIEWABLE_IMAGE_MEDIA_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

export interface ParsedDataImageRef {
  /** 归一后的 media_type（小写；image/jpg 折成 image/jpeg）。 */
  mediaType: string;
  base64: string;
}

const DATA_IMAGE_RE = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/;

/** 解析 `data:<mime>;base64,<payload>` 形态的图片引用；非此形态回 null。 */
export function parseDataImageRef(ref: string): ParsedDataImageRef | null {
  const match = DATA_IMAGE_RE.exec(ref.trim());
  if (!match) return null;
  let mediaType = match[1]!.toLowerCase();
  if (mediaType === "image/jpg") mediaType = "image/jpeg";
  return { mediaType, base64: match[2]! };
}

/** 不可视 data URL 的降级注记（两轨同文）：明说格式与「看不到」。 */
export function unviewableImageNote(mediaType: string): string {
  return `[Attached image: ${mediaType} image — this format cannot be displayed to the model]`;
}

/**
 * 通用注记：普通引用（upload id/URL）原样；data URL 只报格式
 * 不带正文；其余 data: 引用报「内嵌数据」。
 */
export function attachedImageNote(ref: string): string {
  const parsed = parseDataImageRef(ref);
  if (parsed) return `[Attached image: ${parsed.mediaType} image data]`;
  if (ref.startsWith("data:")) return `[Attached image: embedded image data]`;
  return `[Attached image: ${ref}]`;
}
