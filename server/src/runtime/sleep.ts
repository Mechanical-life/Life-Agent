// sleep 共享叶（D124 去重）：毫秒等待原在 runtime/connector
//（中继收件箱轮询间隔）与 browser/remote（429 名额满退避）
// 两处各一份逐字同体私有副本。现收口本叶单本体，两面 import
// 回原名，调用点零改、导出面零变（两面原皆私有）。口径逐字
// 保留不借去重收紧：不钳制不校验，负数/NaN/小数/超大 ms
// 全走原生 setTimeout 语义（Node 对 <1/NaN 按 1ms、
// >2^31-1 溢出按 1ms 并警告），定时器 ref 态不变（不
// unref，等待期间照常钉住事件循环）。异形不并：tools/
// team-delegate 的 unref race 等待腿、gateway defaultSleep
//（ms>0 守卫、<=0/NaN 立即 resolve）、各处内联 setTimeout
// 固定/轮询等待。零 import、不进 runtime/index 公共面（同
// D114/D121/D122/D123 口径；browser→runtime 叶先例 D117
// png-encode）。

import { setTimeoutValue } from "./set-timeout-value.js"; /* D254 */
import { newPromise } from "./new-promise.js"; /* D259 */

export function sleep(ms: number): Promise<void> {
  return newPromise((resolve) => setTimeoutValue(resolve, ms));
}
