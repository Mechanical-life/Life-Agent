// new-promise 共享叶（D259 去重，承 D258 登记
// 下一候选）：执行器一实参建 Promise
// `new Promise(EXPR)` 一实参固定形内联原在 stage
// 内十五面三十处代码（kernel/team-dispatch 4；
// browser/manager、runtime/channel、tools/mcp
// 各 3；kernel/loop/checkpoints、protocol/
// marathon、protocol/server、runtime/connector、
// runtime/relay、tools/tool-probe 各 2；access/
// http、gateway/inbound、runtime/http-server-
// shared、runtime/sleep、tools/aux-batch 各 1；
// 三十处皆恰一实参、EXPR 恰求值一次、续接原样
// 保留，其中十六处带显式类型实参——<void> 十
// 处、<never> 四处、<unknown> 与 <null> 各一处
// ——其余十四处靠执行器 resolve 实参推断 T）。
// 现收口本叶单本体，十五面各加一条边到本零
// import 叶（../runtime 九条、../../runtime
// 一条、./ 同 runtime 五条；十五面原皆已有
// runtime 边），调用结构与十五面导出面零改，
// 签名镜像 lib PromiseConstructor 的构造签名
// （泛型 T、执行器 (resolve: (value: T |
// PromiseLike<T>) => void, reject: (reason?:
// any) => void) => void、返回 Promise<T>），
// 三十处调用的推断型与原内联全同。元组 rest
// 展开传参逐字保留 argc 不可省：一实参到达本
// 体仍为一 argc；JS 侧零/多余实参原形透传本
// 体（本体口径同原内联，零实参/执行器非函数
// 抛 TypeError、多余实参忽略照常）；被 patch
// 的全局 Promise 照常以同 argc、同实参被 new
// 调用，返回身份与抛错本体全同。
// 口径逐字保留不借去重收紧：由同一构造器同步
// 调用执行器建 Promise（执行器同步抛错转为
// rejected、resolve/reject 首调定案后余调忽略、
// resolve thenable 展开同化、执行器收到的
// resolve/reject 为原生定案函数）；不校验执行
// 器、不预清洗、不 catch（除该调用本身）；回
// 全新 Promise（instanceof Promise、原型链同原
// 内联，定案值/拒因身份透传）。唯一可见差：
// 执行器同步抛错时拒因 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，
// 十五面均无 stack 解析依赖）。
// 选形登记（统计先行，loop302 stage 357 ts 与
// 全量 framework 726 ts 以 TS AST 复算，明细
// stats303.txt，本轮取一实参执行器形，stage
// 十七面三十五处收十五面三十处；全量四十七面
// 九十三处，其余三十二面六十三处不在 stage
// 子集或属并行面，登记残留不并；并避开并行路
// 大概率改动面 server-main（2 处）、tools/
// personal（3 处）、tools/builtins、tool-
// catalog、registry 系、capability 系、pages-
// auth、agent-chat.js、i18n）：异形不并——
// Promise 静态成员 resolve/reject/all/race/
// allSettled 已各有叶收口（D221-D226 系）、
// any 零处；更大形超干净单批（Math.round
// 24/61、JSON.parse 39/95、Math.min 二实参
// 43/81、JSON.stringify 46/123、Math.floor
// 46/123、Date.now 53/167、Array.isArray
// 80/382），巨面形（Math.ceil 145/289、Math.
// abs 147/160、Object.fromEntries 147/152、
// Object.entries 169/344、Object.keys
// 169/202、Number.isInteger 167/206、Math.max
// 二实参 200/422、Number.isFinite 215/412、
// Object.assign 二实参 141/1783、new Set 一
// 实参 58/149、零实参 57/114、new Map 零实参
// 65/218）非干净单批，登记不取；fetch 二实参
// 5/8 含 server-main、new Intl.DateTimeFormat
// 二实参 4/16，登记下一候选；sites JS 未碰。
// 零 import（Promise 全局）、不进 runtime/index
// 公共面（同 D258 口径）。

export function newPromise<T>(
  ...args: [
    executor: (
      resolve: (value: T | PromiseLike<T>) => void,
      reject: (reason?: any) => void,
    ) => void,
  ]
): Promise<T>;
export function newPromise(
  ...args: [
    executor: (
      resolve: (value: any) => void,
      reject: (reason?: any) => void,
    ) => void,
  ]
): Promise<any> {
  return new Promise(...args);
}
