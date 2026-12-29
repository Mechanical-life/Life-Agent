// clamp-one-cap 共享叶（D199 去重）：一下限封顶
// Math.min(CAP, Math.max(1, EXPR)) 内联原在 stage 内九面
// 十三处各一份（runtime/connector 1、runtime/bot-profiles 1、
// tools/aux-batch 1、tools/trend-hot 1、tools/personal 2、
// tools/download-link 1、kernel/delegation-view 1、
// protocol/server 4、skills/store 1；CAP 为首参、EXPR 为
// 次参，新旧两形 CAP 后 EXPR 求值顺序与恰求值一次不变，
// CAP 含字面量 720/30_000/30/31/72/100000/100、
// this.relayPollIntervalMs、MARATHON_MAX_RACERS，EXPR 含
// left、调用点保留的 Math.floor(...)、at - Date.now()、
// Number(num(...) ?? ...) 多行两形、budget.parallelism、
// Math.floor(pageSize) || 20，续接三目守卫/await/赋值
// 原样保留）。现收口本叶单本体，九面各加一条边到本
// 零 import 叶，调用结构与九面导出面零改。此即 D194
// clampZeroCap 明示不并的非零下限形。口径逐字保留不借
// 去重收紧：值低于 1 回 1、高于 cap 回 cap、cap 低于 1
// （含 0/负/-0）回 cap、任一参 NaN 回 NaN、±Infinity
// 与 -0 走 Math.min/max 原样，不取整、不校验入参。
// 异形不并：反序 Math.max(1, Math.min(CAP, EXPR))
// stage 内四处三面（cap<1 时彼回 1、此回 cap，语义不同）、
// 内层先行 Math.min(Math.max(1, n), max) 一处
// （tools/aux-fetch）、裸 Math.max(1, EXPR) 无封顶形与
// 非 1 下限形、未入 stage 面同式内联十处（七面：
// tools/create-document 3、tools/capability49 2、
// tools/capability55 1、tools/figma 1、protocol/faces 1、
// kernel/loop/prompt-sift 1、kernel/loop/suggestions 1），
// 留原面登记。零 import、不进 runtime/index 公共面
// （同 D198 口径）。

export function clampOneCap(cap: number, value: number): number {
  return Math.min(cap, Math.max(1, value));
}
