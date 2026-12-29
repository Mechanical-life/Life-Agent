// loop108 capability batch: date_calc — deterministic date arithmetic
// (diff / add incl. business days / age) and Gregorian<->Chinese lunar
// conversion, zero new dependencies, no credentials/cost/network.
// Gap evidence: the 138-tool catalog has calendar_ics (event files),
// convert_units (measures + time zones) and reminder_* (scheduling),
// but nothing that answers "how many days between", "100 days from X",
// "what is 2026-02-17 in lunar", "lunar 2026正月初一 in solar" or exact
// age — models routinely miscount all of these. Civil-date math is
// pure integer arithmetic (no Date/time-zone drift); lunar conversion
// uses the runtime ICU Chinese calendar via Intl, detected up front
// and honestly refused when unavailable. Lunar range is fenced to
// 1900-2100 (the span ICU/table data is trusted for here); outside it
// the tool refuses by name instead of guessing. Business days are
// Mon-Fri only — public holidays are NOT known and are called out.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolCheckedParsers, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

export interface Civil108 { y: number; m: number; d: number }
export const LUNAR_RANGE108 = { minYear: 1900, maxYear: 2100 } as const;

const WEEKDAY_EN108 = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAY_ZH108 = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const LUNAR_MONTHS108 = ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"];
const LUNAR_DAYS108 = ["初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"];
/** ICU names month 11 十一月 (never 冬月) and leap-11 闰十一月;
 *  users write both. Parse either, display 冬月/腊月. */
function lunarMonthNum108(name: string): number {
  const base = name.startsWith("闰") ? name.slice(1) : name;
  if (base === "十一月") return 11;
  return LUNAR_MONTHS108.indexOf(base) + 1;
}
function lunarMonthDisplay108(month: number, leap: boolean): string {
  return `${leap ? "闰" : ""}${LUNAR_MONTHS108[month - 1]}`;
}
const ZODIAC108: Record<string, string> = { 子: "鼠", 丑: "牛", 寅: "虎", 卯: "兔", 辰: "龙", 巳: "蛇", 午: "马", 未: "羊", 申: "猴", 酉: "鸡", 戌: "狗", 亥: "猪" };

export function isLeap108(y: number): boolean { return y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0); }
export function daysInMonth108(y: number, m: number): number {
  return [31, isLeap108(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
}
/** Days since 1970-01-01 (Howard Hinnant's civil algorithm). */
export function daysFromCivil108(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
export function civilFromDays108(z0: number): Civil108 {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: m <= 2 ? y + 1 : y, m, d };
}
export function weekday108(c: Civil108): number {
  // 1970-01-01 was a Thursday (4).
  return ((daysFromCivil108(c.y, c.m, c.d) + 4) % 7 + 7) % 7;
}
export function fmt108(c: Civil108): string {
  return `${String(c.y).padStart(4, "0")}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
}
function describe108(c: Civil108): string {
  const w = weekday108(c);
  return `${fmt108(c)} (${WEEKDAY_EN108[w]} ${WEEKDAY_ZH108[w]})`;
}

/** Parse YYYY-MM-DD / YYYY/MM/DD / YYYY年M月D日 / YYYYMMDD, optional
 *  trailing time (reported, ignored). Real dates only. */
export function parseDate108(raw: unknown, field: string): { date: Civil108; hadTime: boolean } {
  if (typeof raw !== "string" || !raw.trim())
    throw new ToolError("bad-args", `${field} must be a date string like "2026-02-17"`);
  let s = raw.trim().replace(/^`+|`+$/g, "").replace(/^["']|["']$/g, "").trim();
  let hadTime = false;
  const timeM = s.match(/^(\d{4}[-/]\d{1,2}[-/]\d{1,2})[T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (timeM) { s = timeM[1]!; hadTime = true; }
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/)
    ?? s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?$/)
    ?? s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m)
    throw new ToolError("bad-args", `${field} "${s.slice(0, 40)}" is not a date I can read — use YYYY-MM-DD (e.g. 2026-02-17)`);
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1 || y > 9999 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth108(y, mo))
    throw new ToolError("bad-args", `${field} "${s.slice(0, 40)}" is not a real calendar date`);
  return { date: { y, m: mo, d }, hadTime };
}

function addMonths108(c: Civil108, months: number): { date: Civil108; clamped: boolean } {
  const total = c.y * 12 + (c.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = total - y * 12 + 1;
  const dim = daysInMonth108(y, m);
  return { date: { y, m, d: Math.min(c.d, dim) }, clamped: c.d > dim };
}
/** Business days (Mon-Fri) in (a, b] when b>=a; signed mirror when b<a. */
export function businessDays108(a: Civil108, b: Civil108): number {
  let za = daysFromCivil108(a.y, a.m, a.d);
  let zb = daysFromCivil108(b.y, b.m, b.d);
  if (za === zb) return 0;
  const sign = zb > za ? 1 : -1;
  if (sign < 0) [za, zb] = [zb, za];
  const span = zb - za;
  let count = Math.floor(span / 7) * 5;
  for (let z = za + Math.floor(span / 7) * 7 + 1; z <= zb; z++) {
    const w = ((z + 4) % 7 + 7) % 7;
    if (w >= 1 && w <= 5) count++;
  }
  return sign * count;
}
function addBusinessDays108(c: Civil108, n: number): Civil108 {
  let z = daysFromCivil108(c.y, c.m, c.d);
  const step = n >= 0 ? 1 : -1;
  let left = Math.abs(n);
  while (left > 0) {
    z += step;
    const w = ((z + 4) % 7 + 7) % 7;
    if (w >= 1 && w <= 5) left--;
  }
  return civilFromDays108(z);
}

/* ---- lunar (ICU Chinese calendar) ---- */
let lunarFmt108: Intl.DateTimeFormat | null | undefined;
function getLunarFmt108(): Intl.DateTimeFormat | null {
  if (lunarFmt108 !== undefined) return lunarFmt108;
  try {
    const f = new Intl.DateTimeFormat("zh-CN-u-ca-chinese",
      { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
    const probe = f.formatToParts(new Date(Date.UTC(2026, 1, 17)));
    const ok = probe.some((p) => (p.type as string) === "relatedYear")
      && probe.some((p) => (p.type as string) === "yearName")
      && probe.find((p) => p.type === "month")?.value === "正月";
    lunarFmt108 = ok ? f : null;
  } catch { lunarFmt108 = null; }
  return lunarFmt108;
}
export interface Lunar108 {
  lunarYear: number; ganzhi: string; zodiac: string;
  month: number; monthName: string; leap: boolean;
  day: number; dayName: string;
}
export function lunarOf108(c: Civil108): Lunar108 {
  if (c.y < LUNAR_RANGE108.minYear || c.y > LUNAR_RANGE108.maxYear)
    throw new ToolError("bad-args",
      `lunar conversion is supported for solar years ${LUNAR_RANGE108.minYear}-${LUNAR_RANGE108.maxYear}; ${fmt108(c)} is outside that range`);
  const f = getLunarFmt108();
  if (!f)
    throw new ToolError("bad-args",
      "this runtime has no Chinese (lunar) calendar data, so lunar conversion is unavailable here; solar date math (diff/add/age) still works");
  const parts = f.formatToParts(new Date(Date.UTC(c.y, c.m - 1, c.d)));
  const get = (t: string) => parts.find((p) => (p.type as string) === t)?.value ?? "";
  const rawMonthName = get("month");
  const leap = rawMonthName.startsWith("闰");
  const month = lunarMonthNum108(rawMonthName);
  const monthName = month ? lunarMonthDisplay108(month, leap) : rawMonthName;
  const day = Number(get("day"));
  const ganzhi = get("yearName");
  if (!month || !day || !ganzhi)
    throw new ToolError("bad-args", `lunar conversion failed for ${fmt108(c)} on this runtime`);
  return {
    lunarYear: Number(get("relatedYear")), ganzhi,
    zodiac: ZODIAC108[ganzhi[1]!] ?? "",
    month, monthName, leap, day, dayName: LUNAR_DAYS108[day - 1] ?? String(day),
  };
}
export function solarFromLunar108(year: number, month: number, day: number, leap: boolean): Civil108 {
  if (year < LUNAR_RANGE108.minYear || year > LUNAR_RANGE108.maxYear)
    throw new ToolError("bad-args",
      `lunar year must be ${LUNAR_RANGE108.minYear}-${LUNAR_RANGE108.maxYear}, got ${year}`);
  if (!getLunarFmt108())
    throw new ToolError("bad-args",
      "this runtime has no Chinese (lunar) calendar data, so lunar conversion is unavailable here; solar date math (diff/add/age) still works");
  // A lunar year starts Jan/Feb of `year` and ends Jan/Feb of year+1;
  // scan that window (bounded ~425 days) for the exact match.
  const z0 = daysFromCivil108(year, 1, 1);
  const z1 = daysFromCivil108(year + 1, 3, 1);
  let sawMonth = false, sawLeapMonth = false, maxDay = 0;
  for (let z = z0; z <= z1; z++) {
    const c = civilFromDays108(z);
    if (c.y > LUNAR_RANGE108.maxYear && z > daysFromCivil108(LUNAR_RANGE108.maxYear, 12, 31) + 60) break;
    let l: Lunar108;
    try { l = lunarOf108({ ...c, y: Math.min(c.y, LUNAR_RANGE108.maxYear) }); }
    catch { continue; }
    if (c.y > LUNAR_RANGE108.maxYear) {
      // Jan/Feb of maxYear+1 still belongs to lunar maxYear; recompute
      // directly (lunarOf108 fences by solar year for the public op).
      const f = getLunarFmt108()!;
      const parts = f.formatToParts(new Date(Date.UTC(c.y, c.m - 1, c.d)));
      const get = (t: string) => parts.find((p) => (p.type as string) === t)?.value ?? "";
      const mn = get("month"); const lp = mn.startsWith("闰");
      l = { lunarYear: Number(get("relatedYear")), ganzhi: get("yearName"), zodiac: "",
        month: lunarMonthNum108(mn), monthName: mn,
        leap: lp, day: Number(get("day")), dayName: "" };
    }
    if (l.lunarYear !== year) continue;
    if (l.month === month && l.leap) sawLeapMonth = true;
    if (l.month === month && l.leap === leap) {
      sawMonth = true;
      if (l.day > maxDay) maxDay = l.day;
      if (l.day === day) return c;
    }
  }
  const label = `${year}年${leap ? "闰" : ""}${LUNAR_MONTHS108[month - 1]}`;
  if (leap && !sawLeapMonth)
    throw new ToolError("bad-args", `lunar ${label} does not exist — ${year} has no leap ${LUNAR_MONTHS108[month - 1]}; check the leap month for that year`);
  if (sawMonth && day > maxDay)
    throw new ToolError("bad-args", `lunar ${label} has only ${maxDay} days, so day ${day} does not exist`);
  throw new ToolError("bad-args", `lunar ${label}${LUNAR_DAYS108[day - 1] ?? day} was not found in ${year}`);
}

const SPEC108: Record<string, string[]> = {
  op: ["op", "action", "mode"],
  date: ["date", "base", "baseDate"],
  start: ["start", "begin", "fromDate"],
  end: ["end", "until", "toDate"],
  amount: ["amount", "n", "count", "offset"],
  unit: ["unit", "units", "period"],
  birth: ["birth", "birthdate", "birthday", "dob"],
  on: ["on", "asOf", "as_of"],
  year: ["year", "lunarYear"],
  month: ["month", "lunarMonth"],
  day: ["day", "lunarDay"],
  leapMonth: ["leapMonth", "leap", "isLeap"],
};
const OP_FIELDS108: Record<string, string[]> = {
  diff: ["start", "end"],
  add: ["date", "amount", "unit"],
  lunar: ["date"],
  from_lunar: ["year", "month", "day", "leapMonth"],
  age: ["birth", "on"],
};

export function registerCapability108Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const dateCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC108, "date_calc", { allowedText: "op, date, start, end, amount, unit, birth, on, year, month, day, leapMonth" });
    const field = (name: string): unknown => toolSpecField(a, SPEC108, name, "date_calc", "shapes");
    const opRaw = field("op");
    if (opRaw === undefined)
      bad("date_calc needs op: diff, add, lunar, from_lunar, or age");
    let op = typeof opRaw === "string" ? opRaw.trim().toLowerCase().replace(/[\s-]+/g, "_") : bad("op must be a string: diff, add, lunar, from_lunar, or age");
    if (["difference", "between", "间隔", "相差", "天数"].includes(op)) op = "diff";
    if (["add_days", "plus", "推算", "加减", "之后", "之前"].includes(op)) op = "add";
    if (["to_lunar", "solar_to_lunar", "农历", "转农历"].includes(op)) op = "lunar";
    if (["lunar_to_solar", "to_solar", "公历", "转公历", "阳历"].includes(op)) op = "from_lunar";
    if (["age_calc", "年龄", "岁数"].includes(op)) op = "age";
    if (!OP_FIELDS108[op]) bad(`op must be diff, add, lunar, from_lunar, or age, got "${String(opRaw).slice(0, 40)}"`);
    for (const name of Object.keys(SPEC108)) {
      if (name === "op" || OP_FIELDS108[op]!.includes(name)) continue;
      if (field(name) !== undefined)
        bad(`${name} does not apply to op=${op}; op=${op} takes ${OP_FIELDS108[op]!.join(", ")}`);
    }
    const notes: string[] = [];
    const needDate = (name: string): Civil108 => {
      const v = field(name);
      if (v === undefined) bad(`op=${op} needs ${name} (YYYY-MM-DD)`);
      const p = parseDate108(v, name);
      if (p.hadTime) notes.push(`${name} had a time part; only the date was used`);
      return p.date;
    };
    const lunarLine = (c: Civil108): string | null => {
      if (c.y < LUNAR_RANGE108.minYear || c.y > LUNAR_RANGE108.maxYear) return null;
      try {
        const l = lunarOf108(c);
        return `lunar 农历 ${l.lunarYear}年 ${l.ganzhi}年${l.zodiac ? ` (${l.zodiac}年)` : ""} ${l.monthName}${l.dayName}`;
      } catch { return null; }
    };
    const finish = (text: string, details: Record<string, unknown>) => ({
      text: notes.length ? `${text}\n(${notes.join("; ")})` : text,
      details,
    });

    if (op === "diff") {
      const s = needDate("start"), e = needDate("end");
      const days = daysFromCivil108(e.y, e.m, e.d) - daysFromCivil108(s.y, s.m, s.d);
      const biz = businessDays108(s, e);
      // Calendar breakdown from the earlier date towards the later.
      const [lo, hi] = days >= 0 ? [s, e] : [e, s];
      let years = hi.y - lo.y;
      let anchor = addMonths108(lo, years * 12).date;
      if (daysFromCivil108(anchor.y, anchor.m, anchor.d) > daysFromCivil108(hi.y, hi.m, hi.d)) {
        years--; anchor = addMonths108(lo, years * 12).date;
      }
      let months = 0;
      while (months < 11) {
        const next = addMonths108(anchor, months + 1).date;
        if (daysFromCivil108(next.y, next.m, next.d) > daysFromCivil108(hi.y, hi.m, hi.d)) break;
        months++;
      }
      anchor = addMonths108(anchor, months).date;
      const remDays = daysFromCivil108(hi.y, hi.m, hi.d) - daysFromCivil108(anchor.y, anchor.m, anchor.d);
      const weeks = Math.trunc(Math.abs(days) / 7), weekRem = Math.abs(days) % 7;
      return finish(
        `${describe108(s)} -> ${describe108(e)}: ${days} days` +
        `${days !== 0 ? ` (${weeks} weeks ${weekRem} days; calendar ${years} years ${months} months ${remDays} days)` : ""}` +
        `; business days (Mon-Fri, holidays not counted): ${biz}` +
        `${days >= 0 ? `; counting both endpoints: ${days + 1} days` : ""}`,
        { op, start: fmt108(s), end: fmt108(e), days, weeks, weekRemainder: weekRem,
          calendar: { years, months, days: remDays }, businessDays: biz,
          inclusiveDays: days >= 0 ? days + 1 : null });
    }

    if (op === "add") {
      const base = needDate("date");
      const amtRaw = field("amount");
      const amount = typeof amtRaw === "number" ? amtRaw
        : typeof amtRaw === "string" && /^[+-]?\d+$/.test(amtRaw.trim()) ? Number(amtRaw.trim())
        : bad("op=add needs amount (an integer, negative for before)");
      if (!Number.isInteger(amount)) bad("amount must be an integer");
      const unitRaw = field("unit");
      let unit = unitRaw === undefined ? "day"
        : typeof unitRaw === "string" ? unitRaw.trim().toLowerCase().replace(/[\s-]+/g, "_") : bad("unit must be a string: day, week, month, year, or business_day");
      if (["days", "d", "天", "日"].includes(unit)) unit = "day";
      if (["weeks", "w", "周", "星期", "礼拜"].includes(unit)) unit = "week";
      if (["months", "m", "月", "个月"].includes(unit)) unit = "month";
      if (["years", "y", "年"].includes(unit)) unit = "year";
      if (["business", "business_days", "workday", "workdays", "工作日"].includes(unit)) unit = "business_day";
      if (!["day", "week", "month", "year", "business_day"].includes(unit))
        bad(`unit must be day, week, month, year, or business_day, got "${String(unitRaw).slice(0, 40)}"`);
      const caps: Record<string, number> = { day: 100000, week: 20000, month: 12000, year: 1000, business_day: 100000 };
      if (Math.abs(amount) > caps[unit]!)
        bad(`amount ${amount} ${unit} is beyond the supported range (±${caps[unit]})`);
      let result: Civil108; let clamped = false;
      if (unit === "day") result = civilFromDays108(daysFromCivil108(base.y, base.m, base.d) + amount);
      else if (unit === "week") result = civilFromDays108(daysFromCivil108(base.y, base.m, base.d) + amount * 7);
      else if (unit === "business_day") result = addBusinessDays108(base, amount);
      else { const r = addMonths108(base, amount * (unit === "year" ? 12 : 1)); result = r.date; clamped = r.clamped; }
      if (result.y < 1 || result.y > 9999) bad("the resulting date is outside years 0001-9999");
      const ll = lunarLine(result);
      return finish(
        `${describe108(base)} ${amount >= 0 ? "+" : "-"} ${Math.abs(amount)} ${unit}${Math.abs(amount) === 1 ? "" : "s"} = ${describe108(result)}` +
        `${clamped ? " (day clamped to the end of the shorter month)" : ""}` +
        `${unit === "business_day" ? " (Mon-Fri only; public holidays not counted)" : ""}` +
        `${ll ? `\n${ll}` : ""}`,
        { op, date: fmt108(base), amount, unit, result: fmt108(result),
          weekday: WEEKDAY_EN108[weekday108(result)], clamped });
    }

    if (op === "lunar") {
      const c = needDate("date");
      const l = lunarOf108(c);
      return finish(
        `${describe108(c)} is lunar 农历 ${l.lunarYear}年 ${l.ganzhi}年 (${l.zodiac}年) ${l.monthName}${l.dayName}` +
        `${l.leap ? " (leap month 闰月)" : ""}`,
        { op, date: fmt108(c), weekday: WEEKDAY_EN108[weekday108(c)], lunar: l });
    }

    if (op === "from_lunar") {
      const { requiredInt: intField } = toolCheckedParsers(field, "from_lunar");
      const year = intField("year", LUNAR_RANGE108.minYear, LUNAR_RANGE108.maxYear);
      // month: 1-12, or a name like 正月 / 冬月 / 腊月 / 闰六月.
      let leap = false;
      const leapRaw = field("leapMonth");
      if (leapRaw !== undefined) {
        if (typeof leapRaw === "boolean") leap = leapRaw;
        else if (typeof leapRaw === "string" && /^(true|yes|on|1|是|真|闰)$/i.test(leapRaw.trim())) leap = true;
        else if (typeof leapRaw === "string" && /^(false|no|off|0|否|假)$/i.test(leapRaw.trim())) leap = false;
        else if (leapRaw === 1 || leapRaw === 0) leap = leapRaw === 1;
        else bad("leapMonth must be a boolean");
      }
      const monthRaw = field("month");
      let month: number;
      if (typeof monthRaw === "string" && lunarMonthNum108(monthRaw.trim()) > 0
          && /^(闰)?(正月|二月|三月|四月|五月|六月|七月|八月|九月|十月|十一月|冬月|腊月)$/.test(monthRaw.trim())) {
        const s = monthRaw.trim();
        if (s.startsWith("闰")) {
          if (leapRaw !== undefined && !leap) bad("month name says leap （闰） but leapMonth=false; send one consistent value");
          leap = true;
        }
        month = lunarMonthNum108(s);
      } else month = intField("month", 1, 12);
      const dayRaw = field("day");
      let day: number;
      if (typeof dayRaw === "string" && LUNAR_DAYS108.includes(dayRaw.trim()))
        day = LUNAR_DAYS108.indexOf(dayRaw.trim()) + 1;
      else day = intField("day", 1, 30);
      const c = solarFromLunar108(year, month, day, leap);
      const l = lunarOf108(c.y > LUNAR_RANGE108.maxYear ? { ...c, y: LUNAR_RANGE108.maxYear } : c);
      return finish(
        `lunar 农历 ${year}年 ${leap ? "闰" : ""}${LUNAR_MONTHS108[month - 1]}${LUNAR_DAYS108[day - 1]} = ${describe108(c)}` +
        `${c.y <= LUNAR_RANGE108.maxYear ? ` (${l.ganzhi}年 ${l.zodiac}年)` : ""}`,
        { op, lunar: { year, month, day, leap }, date: fmt108(c),
          weekday: WEEKDAY_EN108[weekday108(c)] });
    }

    // op=age
    const birth = needDate("birth");
    const onRaw = field("on");
    const on = onRaw === undefined
      ? (() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() }; })()
      : needDate("on");
    const lived = daysFromCivil108(on.y, on.m, on.d) - daysFromCivil108(birth.y, birth.m, birth.d);
    if (lived < 0) bad(`birth ${fmt108(birth)} is after ${fmt108(on)}; check the dates`);
    let years = on.y - birth.y;
    let anchor = addMonths108(birth, years * 12).date;
    if (daysFromCivil108(anchor.y, anchor.m, anchor.d) > daysFromCivil108(on.y, on.m, on.d)) {
      years--; anchor = addMonths108(birth, years * 12).date;
    }
    let months = 0;
    while (months < 11) {
      const next = addMonths108(anchor, months + 1).date;
      if (daysFromCivil108(next.y, next.m, next.d) > daysFromCivil108(on.y, on.m, on.d)) break;
      months++;
    }
    anchor = addMonths108(anchor, months).date;
    const remDays = daysFromCivil108(on.y, on.m, on.d) - daysFromCivil108(anchor.y, anchor.m, anchor.d);
    let nextBirthday = addMonths108(birth, (years + 1) * 12).date;
    if (daysFromCivil108(nextBirthday.y, nextBirthday.m, nextBirthday.d) <= daysFromCivil108(on.y, on.m, on.d))
      nextBirthday = addMonths108(birth, (years + 2) * 12).date;
    const toNext = daysFromCivil108(nextBirthday.y, nextBirthday.m, nextBirthday.d)
      - daysFromCivil108(on.y, on.m, on.d);
    const feb29Note = birth.m === 2 && birth.d === 29 && !isLeap108(nextBirthday.y)
      ? " (Feb 29 birthday observed on Feb 28 in non-leap years)" : "";
    // [start MMDD, sign] — the sign is the last start <= birthday.
    const signs: Array<[number, string]> = [[101, "摩羯座 Capricorn"], [120, "水瓶座 Aquarius"],
      [219, "双鱼座 Pisces"], [321, "白羊座 Aries"], [420, "金牛座 Taurus"], [521, "双子座 Gemini"],
      [622, "巨蟹座 Cancer"], [723, "狮子座 Leo"], [823, "处女座 Virgo"], [923, "天秤座 Libra"],
      [1024, "天蝎座 Scorpio"], [1123, "射手座 Sagittarius"], [1222, "摩羯座 Capricorn"]];
    const md = birth.m * 100 + birth.d;
    const sign = [...signs].reverse().find(([start]) => md >= start)![1];
    let zodiac = "";
    try { const l = lunarOf108(birth); zodiac = `; Chinese zodiac 生肖 ${l.zodiac} (${l.ganzhi}年)`; } catch { /* out of lunar range */ }
    return finish(
      `Born ${describe108(birth)}; on ${describe108(on)} age is ${years} years ${months} months ${remDays} days ` +
      `(${lived} days lived). Next birthday ${describe108(nextBirthday)} in ${toNext} days${feb29Note}. ` +
      `Star sign 星座 ${sign}${zodiac}.`,
      { op, birth: fmt108(birth), on: fmt108(on), years, months, days: remDays,
        daysLived: lived, nextBirthday: fmt108(nextBirthday), daysToNextBirthday: toNext, sign });
  };

  registry.register({
    name: "date_calc",
    description: "Deterministic date arithmetic and lunar conversion — never count days or convert lunar dates in your head （日期计算 天数 农历 公历 生肖 年龄 工作日 星期）. op=diff start+end (YYYY-MM-DD) -> exact days, weeks, calendar years/months/days, business days (Mon-Fri, holidays not counted), inclusive count. op=add date+amount+unit (day/week/month/year/business_day, negative = before) -> resulting date with weekday and lunar date; month-end clamping is called out. op=lunar date -> Chinese lunar date with 干支 and 生肖 (solar 1900-2100). op=from_lunar year+month+day (+leapMonth for 闰月； month/day may be names like 正月/初一） -> solar date; non-existent leap months/days refused by name. op=age birth (+on, default today) -> exact age, days lived, next birthday, 星座/生肖.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC108).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "diff, add, lunar, from_lunar, or age",
            date: "op=add/lunar: base date YYYY-MM-DD",
            start: "op=diff: start date YYYY-MM-DD",
            end: "op=diff: end date YYYY-MM-DD",
            amount: "op=add: integer amount (negative = before)",
            unit: "op=add: day (default), week, month, year, business_day",
            birth: "op=age: birth date YYYY-MM-DD",
            on: "op=age: as-of date YYYY-MM-DD (default today)",
            year: "op=from_lunar: lunar year 1900-2100",
            month: "op=from_lunar: lunar month 1-12 or name （正月/冬月/腊月/闰六月）",
            day: "op=from_lunar: lunar day 1-30 or name （初一/十五/三十）",
            leapMonth: "op=from_lunar: true for a leap month 闰月",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, dateCalc);
}
