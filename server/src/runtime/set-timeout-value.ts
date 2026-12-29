// set-timeout-value 共享叶（D254 去重，承 D253 登记
// 下一候选、D250–D252 定时器族收尾）：一次性定时器
// 创建 setTimeout(CB, DELAY) 二实参固定形内联原在
// stage 内十三面二十四处代码（access/http 2：请求
// 超时 abort 与竞速 reject 两 timer、finally/落定后
// D251 取消；browser/manager 1：managed.idleTimer
// 空闲回收、重武装/终局 D251 取消；kernel/scheduler
// 1：this.timer 到点 fire、close/重武装 D251 取消并
// 置 null；kernel/team-dispatch 4：四处轮询等待
// setTimeout(resolve, pollMs)；protocol/marathon 2：
// deadline 硬截止与 graceTimer 宽限等待 resolve、
// unref/守卫 D251 取消；protocol/server 1：
// judgeTimer 到点 abort、unref、finally D251 取消；
// runtime/channel 2：两条 watch 路径 timeoutTimer
// 到点 respond(true)、unref、finish 内 D251 取消，
// 与 D250/D251/D252 相邻；runtime/connector 2：请求
// 与响应体两超时 abort timer、finally D251 取消；
// runtime/relay 1：请求超时 abort+reject timer、
// finally D251 取消；runtime/sleep 1：D124 叶内
// setTimeout(resolve, ms) 本体（原零 import 叶面自
// 此一条出边）；tools/aux-batch 1：wakeTimer 唤醒
// 重排、守卫 D251 取消；tools/mcp 4：pending 请求
// 超时、子进程回收 escalate/giveUp 两 timer（后者
// 内 D251 取消前者）、任务轮询等待 resolve；
// tools/tool-probe 2：到点 r(null) 与 setTimeout(r,
// 2_500)、皆 unref 守卫；二十四处 CB 十六处零参箭
// 头、八处裸 resolve/r 标识符，DELAY 皆 number 表
// 达式（字面量/常量/字段/选项/算式），二实参恰求
// 值一次且序不变，unref、入表、守卫、续接与取消原
// 样保留）。句柄型复核统一：idleTimer/scheduler
// timer/channel timeoutTimer 字段 NodeJS.Timeout
// （| undefined / | null）、connector/relay/mcp
// timer 与 aux-batch wakeTimer、marathon graceTimer
// 声明 ReturnType<typeof setTimeout>（| undefined /
// | null）、其余为 const 推断或不取返回值——
// @types/node 下该 ReturnType 即 NodeJS.Timeout，
// 二十四处返回皆同一句柄型。现收口本叶单本体，十三
// 面各加一条边到本零 import 叶（../runtime 九条、
// runtime 内 ./ 四条），调用结构与十三面导出面零
// 改，签名镜像 @types/node timers 双声明（泛型形
// callback、delay 可选、尾随回调实参 TArgs，及裸
// resolve 形 callback: (_: void) => void 的 void
// 回调 overload——八处裸标识符中 team-dispatch 四
// 处、mcp/tool-probe 各一处靠此条才免尾参必填推
// 断，皆返回 NodeJS.Timeout），二十四处调用的推断
// 型与原内联全同。元组 rest 展开传参逐字保留 argc 不可省：二
// 实参到达本体仍为二 argc；JS 侧零/一/多余实参原
// 形透传本体（尾随实参由本体转发回调，同原内联口
// 径）；被 patch 的全局函数照常以 this 为 undefined
// （全局函数调用形）、同 argc、同实参被调用，抛错
// 本体透传（非函数回调的 TypeError 等），返回句柄
// 身份原样。唯一可见差：创建抛错 stack 多一帧本叶
// （十三面均无 stack 解析依赖）。
// 口径逐字保留不借去重收紧：由同一全局调用建一次性
// 定时器（不包裹回调、不校验、不改 ref 态——默认
// ref、unref 仍在调用点原样执行）；delay 的钳制与截
// 断（小于 1、NaN、超上限归 1 并警告，非整数截
// 断）、回调只触发一次、回调内 this 为句柄、回调抛
// 错未捕获全原样透传，取消仍走 D251 叶/原形。
// 选形登记（统计先行，loop297 stage 348 ts 与全量
// framework 717 ts 复算，raw 文本口径且二十四处逐
// 处核为代码行、明细 stats298.txt，本轮取二实参固
// 定形，stage 十五面二十八处中避开并行面
// server-main 一处与 tools/personal 三处，余十三面
// 二十四处收尽；全量四十三面八十三处，另残留三十
// 面五十九处为上述避开面四处加不在 stage 子集的
// 二十八面五十五处（browser/session 5、sandbox/
// runner 5、tools/async-tool-tasks 4、tools/lsp 4
// 等），登记残留不并；并避开并行路大概率改动面
// tools/personal、tools/builtins、tool-catalog、
// registry、capability 系、pages-auth、
// agent-chat.js、i18n、server-main）：二处以上候选
// 皆不干净——new TypeError 十面三十一处登记下一候
// 选；decodeURIComponent 七面八十九处集中
// protocol/server 八十三处；new Promise 十三面十
// 六处含 personal/server-main、fetch 五面九处含
// server-main 二处、randomUUID 十面十六处含
// server-main、new Map 二十三面四十六处皆超单批或
// 异形。邻形登记不取（方法接收者形
// .toString("hex") 代码六面十处、.toString(36) 代
// 码六面十六处、.localeCompare 十面十六处含
// builtins/registry-meta、.toUpperCase() 九面十
// 四处含 server-main/personal，非全局函数；
// .codePointAt(0) 代码二面二处、process.cwd() 代
// 码二面二处承前登记备选）。异形不并：setInterval
// 周期创建形已 D252、clearTimeout/clearInterval
// 取消形已 D251/D250 收口不碰。零 import（全局函
// 数、NodeJS.Timeout 仅类型位）、不进 runtime/
// index 公共面（同 D252 口径）。

export function setTimeoutValue<TArgs extends any[]>(
  ...args: [callback: (...args: TArgs) => void, delay?: number, ...args: TArgs]
): NodeJS.Timeout;
export function setTimeoutValue(
  ...args: [callback: (_: void) => void, delay?: number]
): NodeJS.Timeout;
export function setTimeoutValue(...args: any[]): NodeJS.Timeout {
  return (setTimeout as (...a: any[]) => NodeJS.Timeout)(...args);
}
