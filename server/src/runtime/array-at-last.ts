// array-at-last 共享叶（D280 去重，统计先行
// 核实）：数组末位取形 `EXPR.at(-1)` 内联原在
// stage 内非并行非叶两面两处代码（access/compat
// 1：dropDotted 沿点分路径下行后
// `parts.at(-1)!` 取末段键名，parts 为
// param.split(".") 的 string[]、非空故非空断言；
// kernel/loop/agent-loop 1：run 装配期
// `this.log.readSession(sessionId).at(-1)
// ?.sessionSeq ?? 0` 取末事件 sessionSeq 作
// 窗口起点，readSession 回 SessionEvent[]、空
// 会话回 undefined 兜 0；两处接收者皆普通
// T[]、实参皆字面量 -1 无求值副作用、返回
// T|undefined 两处同用（string|undefined 经 !
// 收窄、SessionEvent|undefined 经 ?. 消费），
// 周围分支/兜底原样保留）。现收口本叶单本体，
// 两面各加一条边到本零 import 叶（access 面
// ../runtime、kernel/loop 面 ../../runtime；
// 两面原皆已有 runtime 边），调用结构与两面
// 导出面零改。签名接收者首参 + 元组 rest 镜像
// lib.es2022 Array<T>.at(index: number):
// T | undefined 的 -1 固定形（rest 收窄为
// [index: -1]，泛型 T 由接收者推、单签名无
// 重载），两处推断型与原成员调用全同（皆
// T|undefined，元素型各面自洽）。元组 rest
// 展开传参逐字保留 argc 不可省：一实参 -1
// 到达成员调用仍为一 argc（末位元素、空数组
// 回 undefined）；JS 侧零实参同原形（args 为
// 空元组、成员调用零 argc、index undefined
// 按 0 取首位），JS 侧多余实参原形透传本体
// （第二起原成员调用忽略，同原形口径）；被
// patch 的 Array.prototype.at 照常以成员调用
// 语义被调用（this 为接收者数组本身、同
// 原形）、同 argc、同实参身份，返回值与同步
// 抛错身份全同，接收者 at 属性每调用恰读
// 一次同原形（import 后 patch、接收者自有
// 属性照常生效，不缓存；实参字面量无求值，
// 属性读与实参求值次序差不可观察，接收者
// 表达式 parts / this.log.readSession
// (sessionId) 皆恰求值一次同原形）。口径逐字
// 保留不借去重收紧：由同一成员调用取末位
// （稀疏数组末位空洞回 undefined、冻结数组
// 照常读、类数组接收者借 at 方法照常以
// this=接收者运行）；不校验入参（除该成员
// 调用本身）。异形不并：.at 非 -1 形 stage
// 零处，无残留异形；未入 stage 面同式内联
// 非并行两面八处（kernel/loop/failure-class
// 3、tools/capability59 5）留原面登记。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，
// 两面无 stack 解析依赖）；接收者非数组的
// JS 侧误用抛错消息中变量名为 array，与
// 原形接收者表达式文本不同。
// 选形登记（统计先行，loop324 stage 396 ts
// 与全量 framework 758 ts 以 TS AST 复算，
// 明细 stats324.txt，本轮取一实参实例方法
// 形，stage 非并行非叶两面两处全收；并避开
// 并行面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、
// capability 系、tools/team、agent-chat.js、
// pages-app.js）：D279 登记两候选复算与登记
// 全同（.at(-1) stage 两面两处、.decode
// 二实参 stage 两面四处），取本形因两处
// 接收者皆普通 T[]、实参皆字面量 -1、
// 泛型 T 一签名全覆盖、返回 T|undefined
// 两处同用。下一候选登记 .decode 二实参
// stage 两面四处（access/http、tools/
// aux-fetch stream 形，接收者解码器形须
// 另核）；Buffer.from 一实参、Object.freeze
// 一实参、Promise.all 一实参、Date.parse
// 一实参、new TextDecoder 一实参残留属既有
// 叶扩展，Math.max/min 一实参皆全 spread
// 形，皆登记不取；更大形超干净单批
// （Math.round、JSON.parse、Math.min
// 二实参、JSON.stringify 一实参、
// Math.floor、Date.now、Array.isArray），
// 巨面形（Object.entries/keys、
// Number.isInteger/isFinite、new Set/Map
// 零实参等）非干净单批；sites JS 未碰。
// 零 import（Array 原型成员调用）、不进
// runtime/index 公共面（stage 无 runtime/
// index.ts，叶亦未被其引用，同 D279 口径）。

export function arrayAtLast<T>(
  array: T[],
  ...args: [index: -1]
): T | undefined {
  return array.at(...args);
}
