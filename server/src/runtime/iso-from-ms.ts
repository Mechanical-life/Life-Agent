// iso-from-ms 共享叶（D207 去重）：纪元毫秒转 UTC ISO 串
// new Date(EXPR).toISOString() 内联原在 stage 内十四面
// 二十五处各一份（server-main 1、runtime/research 1、
// runtime/social-research 1、tools/aux-archive 1、tools/
// builtins 1、tools/download-link 1、tools/eye 2、tools/
// peer-fetch 1、tools/personal 5、tools/tool-probe 5、
// tools/trend-hot 1、kernel/loop/agent-loop 1、gateway/
// platform 2、memory/mirror 2；EXPR 含局部 at/expiresAt/
// t/dueAt/ms/atMs/successMs/fetchedAt/createdAt、成员读
// delivery.budget.leaseExpiresAt/pin.fetchedAt/pin.
// publishedAt/meta.at/frame.at/meta.lastTime/parsed.
// dueAt/parsed43.dueAt/verdict.checkedAtMs/cacheHit.
// answeredAt/r.atMs/t.deletedAt，新旧两形 EXPR 恰求值
// 一次、Date 全局恰读一次、构造实例的 .toISOString 恰
// 读一次，续接 .slice(0, 10)/.slice(0, 16).replace
// ("T", " ")/三元分支/模板插值/属性值/实参原样保留）。
// 现收口本叶单本体，十四面各加一条边到本零 import 叶，
// 调用结构与十四面导出面零改，参数类型 number。口径
// 逐字保留不借去重收紧：new Date(ms) 的 TimeClip 后
// toISOString（UTC、YYYY-MM-DDTHH:mm:ss.sssZ、0000–9999
// 外带符号六位年、小数毫秒向零截断、-0 回纪元）；非有限
// 或超界（截断后 |ms| > 8.64e15）为 Invalid Date，
// toISOString 抛同一 RangeError 同讯；其他运行时类型
// （字符串/Date/带 valueOf 的对象/Symbol/BigInt/null/
// undefined）走同一 new Date 调用（同一强制转换/解析/
// 抛错），不校验入参（除该调用本身，类型面仅 number）。
// 异形不并：零参 new Date().toISOString()（当前时刻，
// 已是 nowIso 叶本体+其注释提及、runtime/vision-
// evidence 注入缺省一处，读时钟语义异）；既有 Date 接收
// 者 EXPR.toISOString()（stage 五处三面：tools/personal
// 3 base/base0、gateway/platform 1 d、packages/agent-
// package 1 now，接收者已是 Date 无构造）；new Date
// (EXPR) 无 .toISOString() 者投影不同（getTime/算术/
// 比较等）；sites JS 同式一处（public/agent-chat ms）
// 另零参三处同面，未碰 sites；未入 stage 面同式内联
// 三十三处（十五面：tools/aux-social 2、tools/
// capability116 6、tools/capability50 1、tools/
// capability55 3、tools/capability61 3、tools/
// capability62 3、tools/mcp-tasks 4、tools/osint 1、
// runtime/diagnostics 1、runtime/universality-suite
// 1、runtime/uploads 1、access/capability-runtime 2、
// access/probing 1、kernel/loop/handoff 1、memory/
// service 3）另零参一处 tools/image-gen，留原面登记。
// 零 import（Date 全局）、不进 runtime/index 公共面
// （同 D206 口径）。

export function isoFromMs(ms: number): string {
  return new Date(ms).toISOString();
}
