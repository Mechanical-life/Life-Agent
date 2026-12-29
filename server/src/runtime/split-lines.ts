// split-lines 共享叶（D202 去重）：CRLF/LF 分行
// EXPR 以 CRLF 或 LF 正则 split 的内联原在 stage 内七面
// 十一处各一份（server-main 1、tools/goals 1、
// skills/save-scan 5、skills/teach 1、skills/doc 1、
// packages/manifest 1、packages/agent-package 1；EXPR 含
// 属性读 bot.persona/stepsA94.value、调用
// String(body || "")/stringOrEmpty(readme).slice(0, 200000)/
// text.slice(0, idx)/variant.slice(0, m.index)、局部
// text/variant、断言 (m[1] as string) 留调用内，新旧两形
// EXPR 恰求值一次、split 属性恰读一次，续接 [0] 截断/
// map+filter/length/for-of 原样保留）。现收口本叶单本体，
// 七面各加一条边到本零 import 叶，调用结构与七面导出面
// 零改。口径逐字保留不借去重收紧：CRLF 与 LF 为分隔符，
// 孤 CR 不分隔而留行内，空串回单空串数组，尾分隔符回尾
// 空串，连续分隔符回空行，不 trim，U+2028/U+2029 不
// 分隔，代理对不动，每次回新数组；非 string 运行时值走
// 同一属性读+调用（null/undefined 读 split 抛同一
// TypeError、数字调用抛同一 TypeError、自定义 split
// 方法照常被调），不校验入参（除该调用本身）。异形不并：
// LF 字符串分隔形（stage 三十九处十六面含 value-checks
// 注释一处、全量树八十三处）、CR/LF/CRLF 交替正则形
// （stage tools/mcp 1、全量树五处，孤 CR 亦分隔，异）、
// 空行段落正则形（stage 两处、全量树四处）、CRLF 字符串
// 形（全量树 sandbox/runner 1）、未入 stage 面同式内联
// 十五处（十三面：tools/create-document 1、tools/choice
// 1、tools/media 1、tools/tasks 1、tools/capability56 1、
// tools/capability59 2、tools/capability62 1、
// tools/capability112 1、runtime/gpu-detect 1、
// analysis/table 1、dispatch/external-agents 1、
// skills/step-executor 2、skills/test-run 1），留原面
// 登记。零 import、不进 runtime/index 公共面（同 D201
// 口径）。

export function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}
