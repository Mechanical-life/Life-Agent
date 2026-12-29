// set-interval-value 共享叶（D252 去重，承 D250/D251
// 定时器族登记）：周期定时器创建
// setInterval(CB, DELAY) 二实参固定形内联原在 stage
// 内五面七处代码（browser/manager 1：viewerPolls 无
// 表项时建 1200ms 补拍 timer、unref 后入表，取消走
// D250 clearIntervalValue；protocol/server 2：SSE
// heartbeat 15_000ms unref 后 req close 时取消、RFB
// 帧泵 pump 120ms unref 后 closed 分支自取消；
// runtime/channel 2：两条 watch 路径 recheckTimer
// 以 WATCH_REVOKE_RECHECK_MS 建、unref 后 finish 内
// 取消，与 D250/D251 相邻；runtime/relay 1：start 内
// this.timer 以 pollIntervalMs 建、unref 后 stop 内
// 取消并置 null；runtime/runtime 1：memoryTimer 在
// memoryIntervalMs 已给时建、unref 后 stop 内取消并
// 置 null；七处 CB 皆零参箭头、DELAY 皆 number 表达
// 式（字面量/常量/字段/选项），二实参恰求值一次且
// 序不变，unref、入表、守卫与续接原样保留）。句柄
// 型复核统一：viewerPolls 表值与 relay/runtime 字段
// 为 ReturnType 形（| null）、channel recheckTimer
// 声明 NodeJS.Timeout | undefined、heartbeat/pump
// 为 const 推断——@types/node 下该 ReturnType 即
// NodeJS.Timeout，七处返回皆同一句柄型。现收口本叶
// 单本体，五面各加一条边到本零 import 叶（../runtime
// 二条、runtime 内 ./ 三条，五面原皆已有 D250 边），
// 调用结构与五面导出面零改，签名镜像 @types/node
// timers 泛型声明（callback、delay 可选、尾随回调实
// 参 TArgs、返回 NodeJS.Timeout），七处调用的推断
// 型与原内联全同。元组 rest 展开传参逐字保留 argc
// 不可省：二实参到达本体仍为二 argc；JS 侧零/一/多
// 余实参原形透传本体（尾随实参由本体转发回调，同原
// 内联口径）；被 patch 的全局函数照常以 this 为
// undefined（全局函数调用形）、同 argc、同实参被调
// 用，抛错本体透传（非函数回调的 TypeError 等），
// 返回句柄身份原样。唯一可见差：创建抛错 stack 多一
// 帧本叶（五面均无 stack 解析依赖）。
// 口径逐字保留不借去重收紧：由同一全局调用建周期
// 定时器（不包裹回调、不校验、不改 ref 态——默认
// ref、unref 仍在调用点原样执行）；delay 的钳制与截
// 断（小于 1、NaN、超上限归 1，非整数截断）、回调
// 周期重复触发、回调内 this 为句柄、回调抛错未捕获
// 全原样透传，取消仍走 D250 叶/原形。
// 选形登记（统计先行，loop295 stage 344 ts 与全量
// framework 713 ts 复算，raw 文本口径且七处逐处核为
// 代码行、明细 stats296.txt，本轮取二实参固定形，
// stage 七面十一处中避开并行面 server-main 三处与
// tools/personal 一处，余五面七处收尽；全量十二面
// 十六处，另残留七面九处为上述避开面四处加不在
// stage 子集的 runtime/daemon 1、runtime/entry 1、
// runtime/eye-watch 1、runtime/visual-buffer 1、
// sandbox/runner 1，登记残留不并；并避开并行路大
// 概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、pages-auth、
// agent-chat.js、i18n、server-main）：二处以上候选
// 皆不干净——setTimeout 创建形十五面二十八处回调+
// 延迟+变参超干净单批且含 personal/server-main；
// new TypeError 十面三十一处超单批；
// decodeURIComponent 七面八十九处集中 protocol/
// server 八十三处；new RegExp 八面十五处含 builtins
// 四处与 personal 一处且一/二实参混形，登记下一候
// 选；new Promise 十三面十六处、fetch 五面九处含
// server-main 二处皆超单批或异形。邻形登记不取
// （方法接收者形 .toString("hex") 代码六面十处、
// .toString(36) 代码六面十六处、.localeCompare 十
// 面十六处含 builtins/registry-meta，非全局函数；
// .codePointAt(0) 代码二面二处、process.cwd() 代码
// 二面二处承前登记备选）。异形不并：setTimeout 一
// 次性创建形生命周期不同不碰；clearInterval/
// clearTimeout 取消形已 D250/D251 收口不碰。零
// import（全局函数、NodeJS.Timeout 仅类型位）、不
// 进 runtime/index 公共面（同 D251 口径）。

export function setIntervalValue<TArgs extends any[]>(
  ...args: [callback: (...args: TArgs) => void, delay?: number, ...args: TArgs]
): NodeJS.Timeout {
  return setInterval(...args);
}
