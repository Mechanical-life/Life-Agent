// object-key-count 共享叶（D206 去重）：自有可枚举字符串
// 键计数 Object.keys(EXPR).length 内联原在 stage 内十一面
// 二十四处各一份（access/compat 4、memory/mirror 3、
// packages/store 1、protocol/events 1、protocol/server
// 7、protocol/state 1、runtime/phone-tasks 1、server-
// main 2、tools/builtins 1、tools/goals 1、tools/mcp
// 2；EXPR 含局部 out/record/details/headers/rawMap/
// byBot/gp179/gen/cond/continuation/handoffDeclarations、
// 成员读 s.properties/next.output_config/ledger.facts/
// ledger.blocks/ledger.notes/verdict.creds/state.
// toolCards/workspacePersistConfig.userQuotaTiers/
// options.headers、空值默认 next.renameParams ?? {}/
// bundle.members ?? {}，新旧两形 EXPR 恰求值一次、
// Object.keys 属性恰读一次、返回值的 .length 恰读一次，
// 续接 > 0/=== 0/> 64/> 256/真值判断/! 取反/三元分支/
// + 求和/属性值原样保留）。现收口本叶单本体，十一面各加
// 一条边到本零 import 叶，调用结构与十一面导出面零改，
// 参数类型逐字镜像 lib Object.keys(o: {}) 签名。口径
// 逐字保留不借去重收紧：回 EXPR 自有可枚举字符串键数组
// 的长度（Symbol 键/不可枚举/继承属性不入，Object.keys
// 不调 getter）；null/undefined 与其他非 object 运行时
// 值走同一 Object.keys 调用（同一强制转换、null/
// undefined 同一 TypeError 同讯），不校验入参（除该调用
// 本身）。异形不并：Object.keys(EXPR) 无 .length 者投影
// 不同（.join/.some/.sort/for-of 等，含 server-main 同
// 表达式 .join 一处）；Object.values/Object.entries
// 投影不同；sites JS 同式十七处（src/composer-
// segments 2、src/pages-app 1、public/agent-chat 11、
// public/composer-segments 3，未碰 sites）；未入 stage
// 面同式内联
// 二十四处（十七面：access/anthropic 1、access/gemini
// 1、access/openrouter 1、analysis/table 1、dispatch/
// jcs 1、kernel/loop/plan 1、kernel/watch-probe 1、
// memory/service 4、protocol/faces 1、protocol/index
// 1、runtime/bots 1、runtime/phone-actions 1、runtime/
// platform-facts 1、tools/capability107 2、tools/
// desktop 4、tools/osint 1、tools/phone 1），留原面
// 登记。零 import（Object 全局）、不进 runtime/index
// 公共面（同 D205 口径）。

export function objectKeyCount(o: {}): number {
  return Object.keys(o).length;
}
