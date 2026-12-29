// array-unshift 共享叶（D279 去重，统计先行
// 核实）：数组一实参队首插入形
// `EXPR.unshift(ITEM)` 内联原在 stage 内非并行
// 非叶三面三处代码（kernel/delegation-view 1：
// chainTo 沿父指针上行 `chain.unshift(node)`，
// chain 为 DelegationNode[]、node 同型，结果链
// 根→该 run；kernel/loop/prompt-versions 1：
// load 时存盘链缺 seq 1 基线
// `chain.versions.unshift(fresh)`，versions 为
// PromptVersionRecord[]、fresh 同型，基线回队首
// 后置 dirty；runtime/connector 1：flushQueueOnce
// 投递中途又断 `this.queue.unshift(head)`，queue
// 为 QueuedCommand[]、head 为 shift 摘下的队首
// 同型，放回队首保留剩余队列；三处接收者皆普通
// T[]、实参皆普通变量（node/fresh/head，求值无
// 副作用）、返回新 length 三处皆弃、周围循环/
// 分支/break 原样保留）。现收口本叶单本体，三面
// 各加一条边到本零 import 叶（kernel 面
// ../runtime、kernel/loop 面 ../../runtime、
// runtime 面同目录 ./；三面原皆已有 runtime
// 边），调用结构与三面导出面零改。签名接收者首参
// + 元组 rest 镜像 lib.es5 Array<T>.unshift
// (...items: T[]): number 的一实参固定形（rest
// 收窄为一元组，泛型 T 由接收者与实参同推，单
// 签名无重载），三处推断型与原成员调用全同（皆
// number、元素型各面自洽）。元组 rest 展开传参
// 逐字保留 argc 不可省：一实参到达成员调用仍为
// 一 argc（队首插入该元素、其余右移、回新
// length）；JS 侧零实参同原形（args 为空元组、
// 成员调用零 argc、不改数组回现 length），JS
// 侧多余实参原形透传本体（第二起即原成员调用
// 的后续 items 位、按序同插队首，同原形口径）；
// 被 patch 的 Array.prototype.unshift 照常以
// 成员调用语义被调用（this 为接收者数组本身、
// 同原形）、同 argc、同实参身份，返回值与同步
// 抛错身份全同，接收者 unshift 属性每调用恰读
// 一次同原形（import 后 patch、接收者自有属性
// 照常生效，不缓存；三处实参皆普通变量无求值
// 副作用，属性读与实参求值次序差不可观察，
// 接收者表达式 chain/chain.versions/this.queue
// 皆恰求值一次同原形）。口径逐字保留不借去重
// 收紧：由同一成员调用插入（稀疏数组空洞右移、
// 冻结/密封数组同步抛 TypeError、类数组接收者
// 借 unshift 方法照常以 this=接收者运行）；
// 不校验入参（除该成员调用本身）。异形不并：
// .unshift 非一实参形 stage/全量皆零处，无残留
// 异形；未入 stage 面同式内联非并行两面两处
// （tools/capability59、tools/create-document
// 各 1）留原面登记。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，三面
// 无 stack 解析依赖）；接收者非数组的 JS 侧误用
// 抛错消息中变量名为 array，与原形接收者表达式
// 文本不同。
// 选形登记（统计先行，loop323 stage 395 ts 与
// 全量 framework 757 ts 以 TS AST 复算，明细
// stats323.txt，本轮取一实参实例方法形，stage
// 非并行非叶三面三处全收；并避开并行面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// tools/team、agent-chat.js、pages-app.js）：
// D278 登记三候选复算与登记全同（.unshift 一
// 实参 stage 三面三处、.at(-1) stage 两面两处、
// .decode 二实参 stage 两面四处），取本形因三处
// 接收者皆普通 T[] 且元素型与实参同型、泛型 T
// 一签名全覆盖、实参皆普通变量、返回 number
// 三处皆弃。下一候选登记 .at(-1) stage 两面两处
// （access/compat、kernel/loop/agent-loop，
// 接收者数组形须另核）、.decode 二实参 stage
// 两面四处（access/http、tools/aux-fetch
// stream 形）；Buffer.from 一实参、Object.freeze
// 一实参、Promise.all 一实参、Date.parse 一
// 实参、new TextDecoder 一实参残留属既有叶
// 扩展，Math.max/min 一实参皆全 spread 形，皆
// 登记不取；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify
// 一实参、Math.floor、Date.now、Array.isArray），
// 巨面形（Object.entries/keys、Number.isInteger/
// isFinite、new Set/Map 零实参等）非干净单批；
// sites JS 未碰。
// 零 import（Array 原型成员调用）、不进
// runtime/index 公共面（stage 无 runtime/
// index.ts，叶亦未被其引用，同 D278 口径）。

export function arrayUnshift<T>(
  array: T[],
  ...args: [item: T]
): number {
  return array.unshift(...args);
}
