// modelKey 共享解析（T-230 U2，R6 收口）：键形态恒为
// "vendor/track/model"，但 model 段本身可含斜杠（聚合轨的
// "deepseek/deepseek-chat" 类型号名）。此前各面各写 split("/")：
// 入站面按 vendor/track/model... 解析（对），接力覆盖与接力名单
// 要求恰好三段（错，斜杠型号被拒），定价/编辑格式通配按最后一个
// 斜杠截（错，通配键变成 vendor/track/<model首段>/*）。统一口径：
// vendor＝首段、track＝次段、model＝余段原样拼接；通配键恒为
// "vendor/track/*"。纯函数，零依赖，各层可引。

export interface ParsedModelKey {
  vendor: string;
  track: string;
  /** 型号原文，可含斜杠。 */
  model: string;
}

/**
 * 解析 modelKey：至少三段、每段非空（trim 后），否则 null。
 * 不校验 vendor 是否在目录内——那是各消费面的事（入站面另查
 * VENDOR_SPECS，接力面只查形状）。
 */
const SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function parseModelKey(key: string): ParsedModelKey | null {
  if (typeof key !== "string") return null;
  const parts = key.split("/");
  if (parts.length < 3) return null;
  if (parts.some((part) => !part.trim())) return null;
  const [rawVendor, rawTrack, ...rest] = parts as [string, string, ...string[]];
  // loopcont27: 段首尾空白此前原样保留（" openai /chat/x" 解析出
  // 带空格 vendor，查表必 miss 却形状合法）；vendor/track 只认
  // 标识形状，model 段 trim 后不得带控制字符。
  const vendor = rawVendor.trim();
  const track = rawTrack.trim();
  const model = rest.join("/").trim();
  if (!SEGMENT_PATTERN.test(vendor) || !SEGMENT_PATTERN.test(track)) return null;
  if (!model || /[\u0000-\u001f\u007f]/.test(model)) return null;
  return { vendor, track, model };
}

/** 拼 modelKey（parseModelKey 的逆）。 */
export function modelKeyOf(parts: ParsedModelKey): string {
  return `${parts.vendor}/${parts.track}/${parts.model}`;
}

/**
 * 轨级通配键 "vendor/track/*"：定价表与编辑格式登记表的回落键。
 * 解析不出（形状非法）回 null，调用方按无通配处理。
 */
export function trackWildcardKey(key: string): string | null {
  const parsed = parseModelKey(key);
  if (!parsed) return null;
  return `${parsed.vendor}/${parsed.track}/*`;
}
