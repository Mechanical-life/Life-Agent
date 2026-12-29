// 文件扩展名叶（D110）：uploads / dictation / dictation-cloud
// 原各一份同体 extOf（末点起小写扩展名含点、无点回空串；
// ".html" 裸扩展名回 ".html"、"a." 回 "."、路径分隔不剥——
// 调用方给的本就是文件名/清洗后名，口径逐字保留不借去重
// 收紧），现收口本叶单本体，各面改名 import 回原名，调用
// 点/导出面零改。异形不并：uploads cleanAttachmentName 与
// workspace-writer 的 dot>0 守卫形（裸点不算扩展名）、skills/
// reference-files dot>0 拒收形、capability50 点后去组前缀形。
// 零 import、不进 runtime/index 公共面（同 D109 口径）。

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}
