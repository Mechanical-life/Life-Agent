// array-reverse 共享叶（D312 去重，统计先行核实）：
// 数组原地反转零实参成员固定形 `EXPR.reverse()`
// 内联原在 stage 内非并行五面十处代码（runtime/eco
// 3：listMail 的 slice(-clampRange(...)) 副本、
// ImportRecord list 的 filter().slice(-50) 副本、
// listDutyLog 的 filter().slice(-clampRange(...))
// 副本；runtime/eco-growth 1：listInvites 的
// [...rows.values()].filter(...) 副本；runtime/
// vision-evidence 1：events.slice(-limit) 副本；
// protocol/faces 3：listAutoExecutions(gov.log).
// slice(-100) 副本、router listRecords().filter()×3
// 副本、listRecords().filter().slice(-100) 副本；
// gateway/platform 2：listPoolEvents 的 filter().
// slice(-clampInt(...)) 副本、listAttestations 的
// [...rows.values()].filter(...) 副本；十处接收者
// 逐处核型皆新鲜 T[] 副本、恰零实参、返回 T[]
// 十处同用（其后 .map/直接返回原样保留），周围
// filter/slice/展开/map 不下沉本叶）。现收口本叶
// 单本体，五面各加一条边到本零 import 叶（三面
// runtime 同目录 ./、faces/platform 两面 ../
// runtime/ 跨目录，五面原皆已有 runtime 边、eco
// 三处/faces 三处/platform 两处各共一条边），调用
// 结构与五面导出面零改。签名泛型接收者首参 + 空
// 元组 rest 镜像 TS lib Array<T>.reverse(): T[]
// 的零实参固定形（单签名无重载，同 D275/D283/
// D310/D311 字面/零实参成员形与 array-at-last/
// array-unshift 泛型数组叶形），十处推断型与原
// 成员调用全同（皆原 T[]）。空元组 rest 展开传参
// 逐字保留 argc 不可省：零实参到达成员调用仍为零
// argc；JS 侧多余实参原形透传本体（同原形口径）；
// 被 patch 的 Array.prototype.reverse 照常以成员
// 调用语义被调用（this 为接收者数组本身、同原
// 形）、同 argc、同实参身份，返回值与同步抛错身
// 份全同，接收者 reverse 属性每调用恰读一次同原
// 形（import 后 patch、接收者自有属性照常生效，
// 不缓存；零实参无求值副作用，属性读与实参求值
// 次序差不可观察，十处接收者表达式求值次数同原
// 形）。口径逐字保留不借去重收紧：由同一成员调用
// 原地反转并回同一数组身份（十处接收者皆副本、
// 原地变更不外溢，五面差异在调用点原样保留、不
// 下沉本叶）；不校验入参（除该成员调用本身）。异
// 形不并：.sort()/.pop()/.shift() 等其他数组零实
// 参成员形、非数组接收者同字面形不并本数组叶；
// 全量另有十面十五处同字面形未入 stage（access/
// json-output 1、access/tool-args-repair 1、
// browser/cdp 2、kernel/disposable-list 1、
// kernel/fiber 2、protocol/faces-views 1、tools/
// capability59 2、capability108 1、capability110
// 1、capability119 3，capability 系为并行面），留
// 原面登记、收口后全量残留恰此十面十五处。唯一可
// 见差：同步抛错的 stack 串多一帧本叶（任何抽叶
// 皆然，消息首行与调用点帧仍在，五面无 stack 解
// 析依赖）；接收者非数组的 JS 侧误用抛错消息中变
// 量名异（array 与原链式表达式），十处接收者恒为
// 数组、不可达。
// 选形登记（统计先行，loop355 基线 stage 429 ts
// 与全量 framework 790 ts 以 TS AST 复算，明细
// stats356.txt/scan356.txt，本轮按 D311 登记换形
// 族扫描标识符调用/new 形/零实参成员形，取零实
// 参成员首选 .reverse()、接收者逐处核为数组，
// stage 非并行五面十处全收、全量十五面二十五处
// 残留未入 stage 十面十五处；并避开并行面
// agent-chat、hosted、i18n、capability 系、
// tools/team、server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// pages-app.js）：下一候选登记——scan356 零实参
// 成员 CLEAN 余项 .text() stage 七面八处（接收者
// Response/Blob 逐处核型）、.getHours() 四面六
// 处、.getMinutes() 四面五处、.shift() 五面六
// 处、.getReader()/.read() 各五面五处（流接收者
// 逐处核）；.abort() 六面十一处含 ?.abort() 可选
// 链异形不整形、.clear() 九面十五处接收者 Map/
// Set 混形须逐处核；次选与既有叶扩展登记不取同
// D311 口径（slice(0, 40)/toFixed(4)/toString
// ("hex") 含并行面、Buffer.from/Object.freeze/
// Promise.all/Date.parse 一实参、new
// TextDecoder 等）；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify
// 一实参、Math.floor、Date.now、Array.isArray、
// new Set/Map 零实参）；sites JS 未碰。
// 零 import（Array 原型成员）、不进 runtime/index
// 公共面（同 D275/D283/D310/D311 口径）。

export function arrayReverse<T>(array: T[], ...args: []): T[] {
  return array.reverse(...args);
}
