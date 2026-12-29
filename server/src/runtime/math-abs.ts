// math-abs 共享叶（D260 去重，承 D259 登记
// 下一候选、统计先行取最高频干净形）：绝对值
// `Math.abs(EXPR)` 一实参固定形内联原在 stage
// 内八面二十一处代码（tools/types 4；analysis/
// office、analysis/stats、browser/png、kernel/
// loop/emotion 各 3；analysis/chart、runtime/
// image-normalize 各 2；tools/eye 1；二十一处
// 皆恰一实参、EXPR 恰求值一次、续接原样保留
// ——比较/算术/模板三元/对象属性/赋值/return
// 皆不改）。现收口本叶单本体，八面各加一条边
// 到本零 import 叶（../runtime 六条、../../
// runtime 一条、./ 同 runtime 一条；八面原皆
// 已有 runtime 边），调用结构与八面导出面零
// 改，签名镜像 lib Math.abs 型（x: number）
// => number。元组 rest 展开传参逐字保留 argc
// 不可省：一实参到达本体仍为一 argc；JS 侧
// 零/多余实参原形透传本体（本体口径同原内
// 联，零实参得 NaN、多余实参忽略照常）；被
// patch 的 Math.abs 照常以 this 为 Math、同
// argc、同实参被调用，返回与抛错本体全同。
// 口径逐字保留不借去重收紧：由同一成员调用
// 做 ToNumber 后取绝对值（正数原样、负数取
// 反、+0 得 +0、-0 得 +0、NaN 得 NaN、
// ±Infinity 得 +Infinity、数字字符串/true/
// null/[] 强制转换、{}/undefined 得 NaN、
// Symbol/BigInt 抛 TypeError、valueOf/
// Symbol.toPrimitive 照原样被 ToNumber 调用）；
// 不校验入参（除该调用本身）、不预清洗、
// 不 catch。唯一可见差：入参强制转换抛错时
// stack 串多一帧本叶（任何抽叶皆然，消息首
// 行与调用点帧仍在，八面均无 stack 解析依
// 赖）。
// 选形登记（统计先行，loop303 stage 358 ts
// 与全量 framework 727 ts 以 TS AST 复算，明
// 细 stats304.txt，本轮取一实参绝对值形，
// stage 非并行面八面二十一处全收；本形残留
// stage 并行面一百三十九面一百三十九处
// （capability 系一百三十八处、tools/personal
// 一处）、全量非并行面另六面九处不在 stage
// 子集（runtime/visual-buffer 3、runtime/
// image-decode 2、browser/tools、runtime/
// devices、runtime/dictation、tools/media 各
// 1），登记残留不并；并避开并行路大概率改
// 动面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、
// capability 系、pages-auth、agent-chat.js、
// i18n）：异形不并——Math 舍入/极值形
// floor/ceil/round/min/max 方向或元数不同
// （ceil 非并行面 stage 8/10 登记下一候选、
// round 21/56、min 二实参 41/70、floor
// 45/121、max 二实参 62/142 超干净单批）；
// new Date 一实参 10/19 含既有叶本体
// （iso-from-ms/new-date 各一处）登记次候
// 选、Object.fromEntries 8/13、Buffer.from
// 一实参 9/10 含 buffer-from 叶本体、fetch
// 二实参 4/7、new Intl.DateTimeFormat 二实
// 参 stage 3/5（全量 4/6 非并行），登记下
// 一候选不碰；更大形超干净单批（JSON.parse
// 36/83、JSON.stringify 43/117、Date.now
// 50/147、Array.isArray 76/355），巨面形
// （Object.keys 28/60、Object.entries
// 27/61、Number.isInteger 26/54、Number.
// isFinite 74/255、Object.assign 二实参
// 2/3 非并行但全量 141/1783、new Set 一实
// 参 54/134、零实参形、new Map 零实参
// 63/201）非干净单批，登记不取；sites JS
// 未碰。零 import（Math 全局）、不进
// runtime/index 公共面（同 D259 口径）。

export function mathAbs(...args: [x: number]): number {
  return Math.abs(...args);
}
