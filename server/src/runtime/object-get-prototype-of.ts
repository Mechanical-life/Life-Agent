// object-get-prototype-of 共享叶（D227 去重）：取原型
// Object.getPrototypeOf(EXPR) 单实参内联原在 stage 内
// 三面三处代码各一份（tools/mcp 1 value、kernel/
// outbox 1 v、protocol/jsonpatch 1 value；三处皆恰
// 单实参、皆普通对象原型判定 proto 非 Object 原型
// 且非 null，实参表达式原样留在调用点恰求值一次）。
// 现收口本叶单本体，三面各加一条边到本零 import 叶
// （../runtime 三条），调用结构与三面导出面零改，
// 签名逐字镜像 lib（ES5 口径、ES2022 lib 内含：
// getPrototypeOf(o: any): any），stage 三处调用型与
// 原成员调用全同（含 tools/mcp 的 as unknown 强转）。
// 口径逐字保留不借去重收紧：由同一成员调用取原型
// （不包裹、不校验入参——除该调用本身，同一实参引
// 用原样传入）；argc 逐字保留，叶调用到达
// Object.getPrototypeOf(o) 仍为 argc=1，被 patch 的
// 成员照常以 this 为 Object、同 argc、同一实参被调
// 用，返回与抛错全同。普通对象回 Object 原型、
// null 原型对象回 null、类/数组/函数/内置实例回其
// 原型同一性、原始值由成员本身强转（字符串/数字/
// 布尔/symbol/bigint 包装原型）、null/undefined 保
// 持原生 TypeError 抛错、Proxy 原型陷阱与已撤销
// Proxy 保持原生行为，全原样透传。
// 选形登记（统计先行，loop270 stage 复算，承 D226
// 登记次取）：同等干净的确定性邻形更小（Math.pow
// 代码二面二处加 clamp-zero-cap 叶头注一处、
// Promise.all 二面三处、Math.sqrt 二面四处、
// Math.log 二面二处、Object.defineProperty 二面三
// 处含 set-own 叶头注一处、Date.UTC 二面十二处集
// 中 tools/personal、Math.log1p 一面三处、
// Object.is 一面三处），登记不取；定时器/全局形带
// 返回型或 import 形异质（setTimeout 15/28、
// clearTimeout 10/22、randomUUID 10/16 import 名
// 形、setInterval 7/11、decodeURIComponent 7/89、
// fetch 5/9、clearInterval 5/9），登记不取；更大形
// 超干净单批（Buffer.from 21/73 多重载、Math.round
// 24/61、JSON.parse 38/94、Math.min 45/97、
// JSON.stringify 49/130、Math.floor 50/129、
// Date.now 54/168、Array.isArray 78/381），巨面形
// （Object.assign 114/1432、Math.ceil 118/235、
// Math.abs 120/133、Object.fromEntries 120/125、
// Number.isInteger 139/178、Object.entries
// 141/288、Object.keys 142/179、Math.max 174/386、
// Number.isFinite 187/381）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联二处（二面：
// dispatch/jcs 1、kernel/redact 1），留原面登记；
// 其余 Object 成员为异形（stage/全量 代码面/处：
// values 2/3 叶加注释、10/15；hasOwn 1/1、5/8；
// freeze 1/2 仅叶、12/41；defineProperty 2/3、
// 5/7；is 1/3、2/4；setPrototypeOf 与
// getOwnPropertyDescriptor、getOwnPropertyNames、
// preventExtensions、isFrozen 皆 0/0、0/0）；sites
// JS 零处，未碰 sites。
// 零 import（Object 全局）、不进 runtime/index 公
// 共面（同 D226 口径）。

export function objectGetPrototypeOf(o: any): any {
  return Object.getPrototypeOf(o);
}
