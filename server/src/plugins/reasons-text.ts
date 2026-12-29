// reasonsText 共享叶（D125 去重）：自动安装拒绝理由拼串原在
// tools/plugin-market（三处拒绝文案）与 plugins/hosted-actions
//（托管安装拒绝文案）两处各一份逐字同体私有副本。现收口本叶
// 单本体，两面 import 回原名，调用点零改、导出面零变（两面原
// 皆私有）。参数取 AutoInstallReason 的结构形（code/message
// 双字符串、只读数组），故本叶零 import、不新增指向 market
// 的边。口径逐字保留不借去重收紧：不修剪不转义不去重不排序，
// 空清单回 ""，顺序与重复原样，code 与 message 间恰 ": "、
// 条目间恰 "; "。异形不并：plugin-market 浏览行只拼 code 的
// join(", ")、market 内兼容理由整形 map、各处单错误
// `${code}: ...` 格式。零 import、不进 plugins/index 公共面
//（同 D114/D121/D122/D123/D124 口径）。

export function reasonsText(
  reasons: readonly { code: string; message: string }[],
): string {
  return reasons.map((r) => `${r.code}: ${r.message}`).join("; ");
}
