// clamp-zero-cap 共享叶（D194 去重）：零下限封顶
// Math.min(CAP, Math.max(0, EXPR)) 内联原在 stage 内七面八处
// 各一份（runtime/relay 1、kernel/delegation-view 1、
// kernel/team-dispatch 1、kernel/loop/cost-estimate 2、
// kernel/loop/emotion 1、memory/retrieve 1、
// skills/reference-files 1；CAP 为首参、新旧两形 CAP 后 EXPR
// 求值顺序与恰求值一次不变，CAP 含字面量 999/100/1、
// sortedAsc.length - 1、局部 ceil，EXPR 含调用点保留的
// Math.floor(...) 三处、局部 p、rank - 1、
// state.arousal + scaledA、steps / maxSteps、
// Math.pow(0.5, ageMs / halfLifeMs)）。现收口本叶单本体，
// 七面各加一条边到本零 import 叶，调用结构与七面导出面
// 零改。口径逐字保留不借去重收紧：值低于 0 回 0、高于 cap
// 回 cap、cap 为负回 cap、任一参 NaN 回 NaN、±Infinity 与
// -0 走 Math.min/max 原样，不取整、不校验入参。异形不并：
// 非零下限形（Math.max(1/-100/0.02, ...) 等）、反序
// Math.max(0, Math.min(...)) 与内层先行
// Math.min(Math.max(0, ...), CAP) 形、未入 stage 面同式
// 内联二十三处（tools/aux-social、tools/capability56/62/134、
// runtime/eye-watch、runtime/image-decode、
// runtime/senses-coordinates、runtime/visual-buffer、
// access/session、kernel/composer-segments、
// kernel/loop/condenser、skills/auto-apply），留原面登记。
// 零 import、不进 runtime/index 公共面（同 D193 口径）。

export function clampZeroCap(cap: number, value: number): number {
  return Math.min(cap, Math.max(0, value));
}
