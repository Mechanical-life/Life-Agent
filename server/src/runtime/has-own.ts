// has-own 共享叶（D201 去重）：自有键谓词
// Object.prototype.hasOwnProperty.call(OBJ, KEY) 内联原在
// stage 内七面十七处各一份（tools/aux-fetch 1、tools/mcp 2、
// tools/validate 4、kernel/loop/pricing 1、
// kernel/team-dispatch 1、protocol/jsonpatch 7、
// skills/doc 1；OBJ 为首参、KEY 为次参，新旧两形
// OBJ→KEY 求值顺序与恰求值一次不变，OBJ 含
// AUX_TOOL_GRADES/args/out/record/properties/cursor/
// props/book/declarations（调用点 declarations && 守卫
// 原样保留）/bObj/a/b/fm，KEY 含 toolName/key/name/
// segment/prop/last/fromBotId，续接 ! 取反/|| 与 &&
// 链/三目守卫/filter 回调/throw 守卫原样保留）。
// 现收口本叶单本体，七面各加一条边到本零 import 叶，
// 调用结构与七面导出面零改。口径逐字保留不借去重收紧：
// KEY 为 OBJ 自有键才 true（继承键 false、自有
// undefined 值键 true、不可枚举自有键 true、Symbol 键
// 原样、数组下标/length 为自有键、无原型对象照常、
// OBJ 自带 hasOwnProperty 键不被咨询而被当普通键查），
// OBJ 为 null/undefined 抛同一调用的同一 TypeError，
// 原始值装箱与内联形全等，不强转键、不校验入参（除
// 该调用本身）。异形不并：Object.hasOwn 形（全量树
// 八处五面，stage 内 packages/store 1；普通对象结果
// 同但内建入口异，不并）、裸 in 运算符形、未入 stage
// 面同式内联七处（四面：kernel/loop/plan 3、
// tools/capability62 2、runtime/evals 1、
// runtime/workspace-writer 1），留原面登记。零 import、
// 不进 runtime/index 公共面（同 D200 口径）。

export function hasOwn(object: unknown, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}
