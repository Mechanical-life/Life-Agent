// xml-escape 共享叶（D132 去重）：XML 文本转义 esc 原在
// analysis/chart、analysis/office 各一份，体逐字全等（chart 份
// 多两行 loop77 注释，逻辑同）。两面改名回 esc import，调用点
// 零改、两面导出面零改（原定义均未导出），叶不进 analysis/index
// 公共面。口径逐字保留：先剥 XML 非法控制字（\u0000-\u0008、
// \u000b、\u000c、\u000e-\u001f、\ufffe、\uffff；\u0009/\u000a/
// \u000d 与 \u007f 保留），孤代理换 \ufffd，再转义 & < > "
// （单引号不转义，不 trim、不 String() 强转）。异形不并：
// tools/create-document 的 esc 多 String() 强转且多剥 \u007f，
// 留原面。零依赖。

export function escXml(text: string): string {
  // loop77: XML-illegal control chars / lone surrogates in a title or
  // label made the whole SVG unparseable (same class as loop76 docs).
  return text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
