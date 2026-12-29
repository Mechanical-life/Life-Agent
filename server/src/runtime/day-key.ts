// day-key 共享叶（D123 去重）：本地日历日键 YYYY-MM-DD 原在
// kernel/automations dayKeyOf（私有）、kernel/loop/emotion
// dayKeyOf（导出，kernel/loop/index 再导出）、protocol/
// briefing localDateString（导出，protocol/index 再导出）
// 三处各一份同义副本，体形略异（内联 padStart／中间变量／
// pad2 助手）。现收口本叶单本体，三面 import 回原名（emotion/
// briefing 以 export {…} 保导出面），调用点零改。口径逐字
// 保留不借去重收紧：本地时区 getFullYear/getMonth/getDate、
// 月日 padStart(2,"0")、年不补零（<1000 年原样、负年带
// 负号）、Invalid Date（NaN/±Infinity/超 Date 范围）回
// "NaN-NaN-NaN" 不抛、不走 UTC、不校验入参。异形不并：
// emotion clockOf 与 briefing localTimeString（HH:MM）、
// briefing pad2（localTimeString 仍用）、tools/tz-format
// pad2 与时区格式化、tools/zip 年钳制、capability108 年月日
// 对象形。D193 起仅 import pad-two 叶、不进 runtime/index
// 公共面（同 D114/
// D121/D122 口径）。
import { padTwo } from "./pad-two.js"; /* D193 */
import { dateGetDate } from "./date-get-date.js"; /* D311 */

export function dayKeyOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${padTwo(d.getMonth() + 1)}-${padTwo(dateGetDate(d))}`;
}
