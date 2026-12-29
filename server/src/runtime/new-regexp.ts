// new-regexp 共享叶（D253 去重，承 D252 登记下一候
// 选）：正则构造 new RegExp(PATTERN[, FLAGS]) 内联原
// 在 stage 内六面十处代码（runtime/xml-texts 1：按
// tag 抽文本的 "g" 形；tools/aux-fetch 2：regionBetween82
// 开标签 "i" 即 exec、闭标签 "gi" 循环 exec；
// tools/validate 2：schema.pattern 与 own.pattern 校验
// 形，flags 为含 \p{ 时 "u" 否则显式 undefined 的二实
// 参形、皆 try/catch 内；tools/types 3：后缀单位 "i"
// 即 exec、toolSafeEcho 的 "u" 即 test、维度单位一实
// 参即 exec；memory/dreaming 1：否定词边界一实参即
// test；skills/doc 1：re.source 补 "g" 后 matchAll
// 形；十处 PATTERN 皆 string 表达式（模板串/字段/
// re.source）、FLAGS 八处 string|undefined 表达式、
// 二处省略，实参恰求值一次且序不变，exec/test/
// matchAll 续接、try/catch 与守卫原样保留）。现收口
// 本叶单本体，六面各加一条边到本零 import 叶
// （../runtime 五条、runtime 内 ./ 一条；xml-texts
// 原零 import 叶面自此一条出边），调用结构与六面导
// 出面零改，签名镜像 lib RegExpConstructor 构造声
// 明（pattern string|RegExp、flags 可选 string、返
// 回 RegExp），十处调用的推断型与原内联全同。元组
// rest 展开传参逐字保留 argc 不可省：一实参到达本
// 体仍为一 argc、显式 undefined 的二实参仍为二
// argc；JS 侧零/多余实参、RegExp 实参（flags 覆写
// 与 lastIndex 不继承）、非 string pattern/flags 的
// ToString、重复/非法 flags 与非法 pattern 的
// SyntaxError 皆原形透传本体；被 patch 的全局
// RegExp 照常以 new 形同 argc 同实参被构造且返回
// 身份透传、抛错本体透传。选形登记（统计先行，
// loop296 stage 346 ts / 全量 715 ts 复算，明细
// stats297.txt）：本形 stage raw 八面十五处 → 六面
// 十处收口，残留二面五处为并行避开面
// （tools/builtins 四处、tools/personal 一处）；全量
// raw 二十九面七十三处，stage 外另残留二十一面五
// 十八处（含 kernel/redact 十五处、capability 系多
// 面）不在 stage 子集登记。异形不并：setTimeout 创
// 建形 stage 十五面二十八处回调+延迟+变参超干净单
// 批且含 personal/server-main，登记下一候选；
// new TypeError 十面三十一处超单批；
// decodeURIComponent 七面八十九处集中 protocol/
// server 八十三处；new Promise 十三面十六处、fetch
// 五面九处含 server-main 二处皆超单批或异形。邻形
// 登记不取（方法接收者形 .toString("hex") 代码六面
// 十处、.toString(36) 代码七面十七处、
// .localeCompare 十面十六处含 builtins/registry-
// meta、.toUpperCase() 九面十四处含 server-main/
// personal，非全局构造器；.codePointAt(0) 代码二面
// 二处、process.cwd() 代码二面二处承前登记备选）。
// 异形不并：正则字面量形（/…/flags）语义同源但非
// 构造调用不碰；RegExp 作函数调用形 stage 零处不
// 碰。零 import（RegExp 全局）、不进 runtime/index
// 公共面（同 D252 口径）。

export function newRegExp(
  ...args: [pattern: string | RegExp, flags?: string]
): RegExp {
  return new RegExp(...args);
}
