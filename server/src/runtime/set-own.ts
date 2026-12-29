// set-own 共享叶（D133 去重）：自有键赋值 setOwn 原在 tools/mcp
// （setOwn106）、tools/validate（setOwn77）、protocol/jsonpatch
// （setOwn）各一份，体同义全等（jsonpatch 份仅参数名 record、
// 描述符键序与 else 花括号异，语义同；validate 份多两行 loop77
// 注释）。三面改名回原名 import，调用点零改、三面导出面零改
// （原定义均未导出），叶不进 runtime/index 公共面。口径逐字
// 保留：key 恰为 "__proto__" 时 defineProperty 落自有可枚举、
// 可写、可配置数据键（普通赋值改的是原型，键在 Object.keys/
// JSON.stringify 里消失且原型被值劫持；与 JSON.parse 同形），
// 其余键普通赋值（原型链 setter、冻结/只读目标的抛错形均原样），
// 不拦 constructor/prototype、不 trim、不强转 key/value。
// D244 收口：analysis/stats 二处内联同形（groupBy 键落
// group.keys、metric as 落 row，皆 __proto__ 时同描述符
// defineProperty、其余普通赋值，值恰求值一次）改调本叶，
// 该面加一条边、导出面零改；stage 内 defineProperty 代码
// 自此仅本叶一面一处。异形不并：analysis/table 同形一处
// 不在 stage 子集、kernel/fiber 描述符仅 { value } 异形、
// browser/session 字符串字面内二处非代码，留原面登记。
// 选形登记（loop287 stage 330 ts 剥注释复算，承 D243
// 下一邻形）：Object.defineProperty stage 二面三处
// （本叶一、stats 二）收尽至一面一处；Math.log 二面二
// 处、Math.sqrt 二面四处、Date.UTC 二面十二处皆含
// tools/personal（或 capability 系）；new TextDecoder
// 四面五处实参异质（零/单/二实参三形，零实参子集三面
// 四处留下一邻形再判）；Buffer.byteLength 单实参形
// gateway/inbound 一处与 utf8-byte-length 叶二实参异形；
// Object.hasOwn 一面一处 packages/store 承 D201 异形
// 不并。避开并行面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、pages-auth、
// agent-chat.js、i18n。零依赖、不进 runtime/index。

export function setOwn(obj: Record<string, unknown>, key: string, value: unknown): void {
  if (key === "__proto__") {
    Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
  } else obj[key] = value;
}
