// pad-two 共享叶（D193 去重）：两位补零 String(n).padStart(2,
// "0") 内联原在 stage 内七面十二处各一份（runtime/day-key 2、
// tools/aux-video-parse 2、tools/personal 2（局部 const pad 定
// 义）、tools/aux-video 2、kernel/loop/emotion clockOf 2、
// protocol/briefing 1（function pad2 定义）、gateway/platform
// 1；操作数皆数值表达式且新旧两形都恰求值一次（日期 getter、
// Math.floor(total / 60)、total % 60、循环变量）。现收口本叶
// 单本体，七面各加一条边到本零 import 叶（personal 两处 pad
// 改别名本叶导出、briefing import 回原名 pad2，调用点与七面
// 导出面零改；day-key 头注零 import 口径同批更正为仅 import
// 本叶，其 D123 异形登记（briefing pad2/tz-format pad2 未并入
// dayKeyOf）不动——本批并的是 pad2 本体）。口径逐字保留不借
// 去重收紧：0..9 补一位前导零，>=10、负数、小数、NaN、
// Infinity 皆保 String() 原样（-1 不补、1.5 原样、-0 回
// "00"），不钳制、不取整、不校验入参。异形不并：未入 stage
// 面同式内联四十七处（tools/tz-format、tools/media、
// capability49/55/56/59/61/107/108/111/116/126/140/154、
// access/wire-names 等），留原面登记。零 import、不进
// runtime/index 公共面（同 D192 口径）。

export function padTwo(value: number): string {
  return String(value).padStart(2, "0");
}
