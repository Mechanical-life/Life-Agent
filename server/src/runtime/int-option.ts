// int-option 共享叶（D141 去重）：整数选项消毒原在 runtime/
// relay（私有 nonNegativeIntOption，下限 0）与 kernel/loop/
// stall（私有 saneThreshold，下限 2）各一份，体同构
// `typeof v === "number" && Number.isFinite(v) && v >= MIN
// ? Math.floor(v) : fallback`，仅阈值异。现收口本叶单本体
// flooredIntAtLeast(value, fallback, min)：两面原名私有包装
// 委托（保签名/.name/arity），调用点零改、导出面零改。口径
// 逐字保留：有限 number 且 >= min 才向下取整（-0 在 min 0
// 时 floor 回 -0，照传）；NaN/±Infinity/低于 min/非 number
// （含 undefined 与超契约入参）一律 fallback，fallback 本身
// 不校验不取整、原样回。异形不并：relay positiveIntOption
// （>0 时 Math.max(1, floor)，0<v<1 回 1）、tools/async-
// tool-tasks saneCap80（min 1 同构，但该文件声明 self-
// contained 仅 node 内置，不引入相对 import，留原面登记）、
// saneMs80（不取整）、kernel/team-dispatch saneLimit（只查
// NaN 不查 Infinity、不取整）、runtime/value-checks
// finiteOr（不取整无下限）。零 import、不进 runtime/index
// 公共面（内部接缝，同 D140 url-host 口径）。
// D159 续收 kernel/automations 私有 clampInt 与 tools/
// aux-video-parse resolveAuxVideoParseMaxBytes/TimeoutMs
// 三副本作 clampedIntOption：有限 number 取整、否则
// fallback，再夹 [min,max]。automations 原 Math.trunc、
// aux 原 Math.floor——三面全部调用点 min>=0（automations
// 0/1/floor>=1，aux 正下限），负非整数 trunc/floor 之差
// （至多 1 且结果 <=0）夹紧后同归 min，结果逐值等价
// （含 -0：min=0 时 Math.max(0,-0)=+0 两路同）；fallback
// 本身也过夹紧，同原三面。异形不并：tools/aux-batch
// clampInt83（±Infinity 夹到顶/底而非 fallback）、
// gateway/platform clampInt（Number(v) 强转字符串等）、
// kernel/index clampInt（抛 RangeError 校验形），留原面。
// D160 续收 kernel/outbox 私有 cleanMinuteOfDay 与 runtime/
// bot-profiles 私有 clampMinuteOfDay 双副本作
// minuteOfDayOption：有限 number 向下取整后落在 [0,1439]
// 才回该整数（含 -0 原样回），否则回 undefined。两面仅
// 失败回值异（outbox 回 fallback、bot-profiles 丢叶回
// undefined），故叶回 undefined、outbox 包装以 ?? fallback
// 接回（-0 非 nullish 照传），调用点零改。bot-profiles
// 不在 loop203 stage 累计树内，本片 baseline 取 orig
// 生产口径、stage 补入其既有 src/dist（非生产新文件）。

export function flooredIntAtLeast(
  value: unknown,
  fallback: number,
  min: number,
): number {
  return typeof value === "number" && Number.isFinite(value) && value >= min
    ? Math.floor(value)
    : fallback;
}

/** 夹紧整数选项 (D159): 有限 number 向下取整, 否则 fallback,
 * 再夹 [min, max] (fallback 同过夹紧)。调用点 min>=0 时与
 * automations 原 trunc 形逐值等价 (见文件头)。 */
export function clampedIntOption(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const n =
    typeof value === "number" && Number.isFinite(value)
      ? Math.floor(value)
      : fallback;
  return Math.min(max, Math.max(min, n));
}

/** 分钟-of-day 选项 (D160): 有限 number 向下取整落在
 * [0, 1439] 回该整数 (含 -0), 否则 undefined。 */
export function minuteOfDayOption(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const n = Math.floor(value);
  return n >= 0 && n <= 1439 ? n : undefined;
}
