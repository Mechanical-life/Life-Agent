// unique-values 共享叶（D198 去重）：保序去重
// [...new Set(EXPR)] 内联原在 stage 内十五面二十七处
// 各一份（runtime/eco 1、tools/validate 2、tools/
// personal 7、tools/skill-load 1、tools/pipeline 2、
// tools/goals 1、tools/types 1、access/compat 1、
// kernel/loop/agent-loop 3、gateway/platform 2、
// memory/retrieve 1、skills/teach 1、skills/doc 2、
// packages/manifest 1、packages/agent-package 1；
// 操作数皆恰求值一次（map/filter/match 链、展开拼接
// 数组、Object.values(map)、局部 names/scopes/
// reasons、tokenizeForSearch(query) 调用），续接形
// .slice/.join/.filter/.sort 链与三目原样保留）。
// 现收口本叶单本体，十五面各加一条边到本零 import 叶，
// 调用结构与十五面导出面零改（tools/validate 头注
// 依赖清单同批更新）。口径逐字保留不借去重收紧：
// Set SameValueZero 去重（NaN 折叠、+0/-0 同槽且
// -0 照 Set 归一、对象按身份、保首次出现序），
// 操作数由 Set 构造恰迭代一次，迭代器/getter 抛错
// 原样传播；null/undefined 操作数运行时回空数组
// （类型面仍 Iterable<T>）。异形不并：裸
// new Set(...) 作 Set 本体用（常量集、成员/.size
// 判定、for-of 迭代，stage 内其余一百三十九处）、
// 展开既有 Set、未入 stage 面同式内联三十五处
// （二十四面），留原面登记。零 import、不进
// runtime/index 公共面（同 D197 口径）。

export function uniqueValues<T>(values: Iterable<T>): T[] {
  return [...new Set(values)];
}
