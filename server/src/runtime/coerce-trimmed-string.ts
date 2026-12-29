// coerce-trimmed-string 共享叶（D196 去重）：假值回空串、
// 真值 String() 强转后 trim。String(EXPR || "").trim() 内联
// 原在 stage 内八面十七处各一份（runtime/eco 2、runtime/
// eco-growth 2、runtime/volunteer 3、kernel/automations 2、
// kernel/egress 1、gateway/platform 1、skills/doc 1、
// packages/agent-package 5；操作数皆恰求值一次（局部
// code/expr/host、属性读 env.botMailDomain/env.smtpFrom/
// pick.tag/input.baseUrl/patch.baseUrl/rec.expr/e.match/
// input.body/raw.id/raw.name/raw.url/input.name、可选链
// ts?.tool），续接链 .toLowerCase/.toUpperCase/.split
// 原样保留）。现收口本叶单本体，八面各加一条边到本零
// import 叶，调用结构与八面导出面零改。口径逐字保留不借
// 去重收紧：假值（undefined/null/false/0/-0/0n/""/NaN）
// 一律回 ""（不强转成 "false"/"0"/"NaN"）；真值走
// String(value).trim()（数字/布尔/BigInt/数组 join/对象
// toString/Symbol 描述形照 String() 原样，trim 为 JS 空白
// 全集含 NBSP/BOM/全角空格，串内空白不动、不折叠、不
// NFKC，纯空白串回 ""）。异形不并：空值合并形
// String(EXPR ?? "").trim()（false/0/NaN 强转成文而非
// 空串）、无回退形 String(EXPR).trim()（null 回 "null"）、
// typeof string trim 三目形、未入 stage 面同式内联十一
// 处，留原面登记。零 import、不进 runtime/index 公共面
// （同 D195 口径）。

export function coerceTrimmedString(value: unknown): string {
  return String(value || "").trim();
}
