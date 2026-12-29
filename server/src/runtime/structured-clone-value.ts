// structured-clone-value 共享叶（D208 去重）：结构化克隆深拷贝
// structuredClone(EXPR) 内联原在 stage 内九面二十八处各一
// 份（runtime/eco 3、runtime/shelf 9、runtime/bot-profiles
// 1、browser/manager 1、access/compat 5、plugins/manifest
// 1、skills/store 5、skills/teach 1、packages/store 2；
// EXPR 含局部 box/list/entry/record/found/m/base/body/
// target/rows/bound、成员读 payload.spec/managed.content、
// 索引读 nonNull[0]、实参位三元 isObj(input) ? input : {} 与
// isObj(nonNull[0]) ? nonNull[0] : {}、对象字面量五处
// （eco/shelf/skills-store/skills-teach/packages-store 的
// snapshot），二十八处皆单实参、无 options/transfer 第二
// 参，新旧两形 EXPR 恰求值一次、structuredClone 全局恰读
// 一次、皆裸函数调用（模块严格模式 this 为 undefined），
// 续接展开 {...EXPR}/as 强转/三元分支/属性值/实参/map
// 回调体原样保留）。现收口本叶单本体，九面各加一条边到本
// 零 import 叶，调用结构与九面导出面零改，泛型签名
// <T>(value: T): T 与全局同型。叶名故意不叫 deepClone：
// protocol/jsonpatch 已有同名 JSON 往返深拷贝（undefined
// 特判、BigInt/Date/Map/Set/循环引用行为皆异），语义不同
// 不得混名。口径逐字保留不借去重收紧：HTML 结构化序列化
// 深拷贝（循环与共享引用保为共享副本、Map/Set/Date/
// RegExp/ArrayBuffer/TypedArray/BigInt/undefined/NaN/-0
// 原样保、原型不保——类实例克隆为普通对象、getter 在序列
// 化时读一次）；不可克隆值（函数、Symbol 原始值/属性值）
// 抛同一 DataCloneError；不校验入参（除该调用本身）。
// 异形不并：protocol/jsonpatch deepClone 的 JSON 形
// （stage 内调用八处加定义一处）；未入 stage 面同式内联
// 十六处（四面：tools/mcp-tasks 6、protocol/exposure-
// changes 5、access/provider-config 4、plugins/store 1），
// 留原面登记；sites JS 无 structuredClone 出现，未碰
// sites。零 import（structuredClone 全局）、不进
// runtime/index 公共面（同 D207 口径）。

export function structuredCloneValue<T>(value: T): T {
  return structuredClone(value);
}
