// clamp-range 共享叶（D200 去重）：区间夹（下限后施）
// Math.max(LO, Math.min(HI, EXPR)) 内联原在 stage 内十面
// 十三处各一份（runtime/eco-growth 1、runtime/eco 2、
// tools/aux-video-parse 2、tools/peer-fetch 1、
// tools/personal 1、kernel/loop/agent-loop 2、
// protocol/server 1、gateway/platform 1、skills/teach 1、
// analysis/chart 1；LO 为首参、HI 为次参、EXPR 为三参，
// 新旧两形 LO→HI→EXPR 求值顺序与恰求值一次不变，LO 含
// 字面量 1/1_000/0/0.6/32_768/-5000/36 与局部 lo，HI 含
// 10_000/100/remaining/AUX_BILI_API_TIMEOUT_MS/
// tagged.length/200/configuredPrefixBytes ??
// Number.POSITIVE_INFINITY（agent-loop 多行形）/2/
// 2_000_000/hi/5000/plotW / shown - 4，EXPR 含调用点保留
// 的 Math.floor(...)、limit、AUX_BILI_CHUNK_TIMEOUT_MS、
// deadline - Date.now()、effectiveCoreByteBudget -
// reservedBytes、prev * 0.5 + ratio * 0.5、n、
// Number(raw.dy) || 0、2 * Math.min(cx, width - cx) - 4，
// 续接 slice(-...)/三目守卫/赋值/.map 链原样保留）。
// 现收口本叶单本体，十面各加一条边到本零 import 叶，
// 调用结构与十面导出面零改。口径逐字保留不借去重收紧：
// 值低于 lo 回 lo、高于 hi 回 hi、lo 高于 hi 回 lo
// （下限后施，与 clampOneCap/clampZeroCap 的正序形相别）、
// 任一参 NaN 回 NaN、±Infinity 与 -0/+0 走 Math.max/min
// 原样，不取整、不校验入参。异形不并：正序
// Math.min(HI, Math.max(LO, EXPR))（lo>hi 时彼回 hi、
// 此回 lo，语义不同；含 clampOneCap/clampZeroCap/
// int-option 叶本体）、内层先行
// Math.min(Math.max(LO, EXPR), HI) stage 内代码六处
// （tools/aux-fetch、tools/aux-video-parse、
// tools/aux-video、access/http、kernel/team-dispatch、
// kernel/scheduler）、裸 Math.max/Math.min 无对形、
// 未入 stage 面同式内联十四处（十二面：
// tools/async-tool-tasks 1、tools/media 1、
// tools/output-vault 1、tools/capability56 3、
// tools/capability59 1、tools/capability62 1（内层 min
// 三参）、tools/osint 1、runtime/utterance 1、
// access/anthropic 1、access/ollama 1、gateway/gateway 1、
// kernel/loop/condenser 1），留原面登记。零 import、
// 不进 runtime/index 公共面（同 D199 口径）。

export function clampRange(lo: number, hi: number, value: number): number {
  return Math.max(lo, Math.min(hi, value));
}
