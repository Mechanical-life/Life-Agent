// 手机桥文本清洗叶（D109）：phone-actions cleanText 与 phone-
// approvals cleanField 原各一份同体副本（非字符串/trim 后空回
// undefined、超长按码点截断防劈代理对），现收口本叶单本体，
// 各桥改名 import 回原名，调用点/导出面零改。异形不并：
// approval-guard cleanField 不 trim/不截断拒控制符，memory/
// extract cleanField 回 null 拒不安全/凭据形状。零 import、
// 不进 runtime/index 公共面（同 D108 phone-revision 口径）。

export function cleanPhoneText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= max) return trimmed;
  // 按码点截断：UTF-16 切片会在边界劈开代理对（如 emoji），
  // 手机呈现面会看到坏字（Fable 第二轮复核意见采纳）。
  return [...trimmed].slice(0, max).join("");
}
