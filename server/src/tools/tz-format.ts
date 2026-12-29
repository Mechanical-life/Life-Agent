// tz-format 共享叶（D77 去重）：时区偏移/本地时钟格式化原在
// tools/capability117/118/119/120 四处各一份（offsetMinNNN 十二行
// 逐字同形、WEEKDAYNNN 数组逐字同形、localClock117/118 逐字同形、
// localParts119/120 同体而 119 多 roundMinute=false 参数与两行注
// 释、pad2/pad2119/pad2120 一行箭头逐字同形），现收口本叶，各模
// 块 import 时改名回原名，调用点零改、导出面零改（原副本均未导
// 出）。capability116 offsetMinutes116 异形不并（Zone 对象入参、
// 保留历史秒级偏移不取整，合并会改值）。WEEKDAY_ZH 为四模块共享
// 的同一数组（原各一份；全树无写入点，普查见 unit-d77，不冻结以
// 保类型逐字）。零依赖，不进 tools/index.ts 公共面（内部接缝，同
// D75/D76 is-plain-object 口径）。

export const pad2 = (n: number): string => String(n).padStart(2, "0");

export const WEEKDAY_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function tzOffsetMinutes(ms: number, tz: string): number {
  const fixed = /^UTC([+-])(\d{2}):(\d{2})$/.exec(tz);
  if (fixed) return (fixed[1] === "-" ? -1 : 1) * (Number(fixed[2]) * 60 + Number(fixed[3]));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(ms));
  const p: Record<string, number> = {};
  for (const x of parts) if (x.type !== "literal") p[x.type] = Number(x.value);
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return Math.round((asUtc - ms) / 60000);
}

export function localClockInTz(ms: number, tz: string): { date: string; clock: string } {
  const shifted = new Date(ms + tzOffsetMinutes(ms, tz) * 60000);
  return {
    date: `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`,
    clock: `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`,
  };
}

export function localPartsInTz(ms: number, tz: string, roundMinute = false): { date: string; clock: string; weekday: string } {
  // Round to the nearest minute, as published almanacs do (truncating
  // seconds would read systematically one minute early).
  const rounded = roundMinute ? ms + 30000 : ms;
  const shifted = new Date(rounded + tzOffsetMinutes(rounded, tz) * 60000);
  return {
    date: `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`,
    clock: `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`,
    weekday: WEEKDAY_ZH[shifted.getUTCDay()]!,
  };
}

/* D106: capability122/123 todayBeijing+readYear 双副本收口本叶
   （REPORT149 梯队「共同家分裂」；两面本已 import 本叶、叶零
   依赖，零新边，放 types 反添边）。两块除 YEAR_MIN/MAX 后缀
   外逐字同（同值 1900/2100），核心即该块逐字、field/bad/年
   界作工厂参数：构造不调 field/Date.now，缺席臂 todayBeijing
   仍调两次，拒句/note 逐字。内部接缝，不进 index 公共面。 */
export function beijingYearReader(field: (name: string) => unknown,
  bad: (message: string) => never, yearMin: number, yearMax: number):
  { todayBeijing: () => { y: number; m: number; d: number };
    readYear: () => { year: number; note: string } } {
  const todayBeijing = (): { y: number; m: number; d: number } => {
    const date = localPartsInTz(Date.now(), "Asia/Shanghai").date;
    const [y, m, d] = date.split("-").map(Number) as [number, number, number];
    return { y, m, d };
  };
  const readYear = (): { year: number; note: string } => {
    const v = field("year");
    if (v === undefined)
      return { year: todayBeijing().y, note: `（year 未指定，按北京时间今年 ${todayBeijing().y} 计）` };
    const n = typeof v === "number" ? v
      : typeof v === "string" && /^\d{4}年?$/.test(v.trim())
        ? Number(v.trim().replace(/年$/, "")) : NaN;
    if (!Number.isInteger(n) || n < yearMin || n > yearMax)
      bad(`year must be an integer ${yearMin}-${yearMax}, got ${JSON.stringify(v)?.slice(0, 40)}`);
    return { year: n, note: "" };
  };
  return { todayBeijing, readYear };
}
