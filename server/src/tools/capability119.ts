// loop119 capability batch: solar_terms — the 24 solar terms （节气）
// with exact term-change instants （交节时刻） for a year, the next
// terms from a date, one named term, or which term a date falls in —
// zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 149-tool catalog has date_calc (lunar-calendar
// conversion only, no solar-term instants), sun_times (sunrise/sunset)
// and moon_times (phase/moonrise), but nothing answers "2026 年立春
// 几号几点交节" / "下一个节气是什么、还有几天" / "今天处于哪个节气"
// for an arbitrary year offline — the model estimates from memory and
// is routinely off by a day or hours. This was registered as a
// follow-up in REPORT118-cap §5 （节气时刻）.
// Method: a term begins when the Sun's apparent ecliptic longitude
// reaches a multiple of 15° （定气法）. Apparent longitude uses the
// Bretagnon & Simon periodic series (49 terms, as tabulated in
// Calendrical Calculations) plus annual aberration and the main
// nutation terms, evaluated in dynamical time with an Espenak-style
// ΔT polynomial; the crossing is bisected. Checked against published
// almanac instants for 2025-2027 the error is ≤1 minute, so results
// state ±2 minutes. (The NOAA low-precision longitude used by
// sun_times is up to ~12 minutes off for this purpose and is NOT
// reused here.)
// Honesty rules stated in results: instants are one global moment
// shown in the chosen zone (default Asia/Shanghai, the calendar's
// reference meridian, stated when defaulted); ±2 minutes; a date that
// is itself a term-change day says so with the clock time instead of
// silently assigning the whole day to one term.
// Pick-not-type: no system-known candidate set here (the user names
// the term/year), so nothing is auto-filled or auto-run.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolIntBoolFields, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";
import { readDate117, readTz117 } from "./capability117.js";
import { WEEKDAY_ZH as WEEKDAY119, localPartsInTz as localParts119, tzOffsetMinutes as offsetMin119 } from "./tz-format.js";

/* ---------- the 24 terms (calendar order, 小寒 first) ---------- */

export interface SolarTerm119 {
  zh: string; en: string; pinyin: string;
  longitude: number; // apparent ecliptic longitude, degrees
  kind: "节" | "中气"; season: "春" | "夏" | "秋" | "冬";
  guessMonth: number; guessDay: number; // seed date for the search
}

// [longitude, zh, en, pinyin, guess month, guess day]
const TERM_ROWS119: [number, string, string, string, number, number][] = [
  [285, "小寒", "Minor Cold", "xiaohan", 1, 5],
  [300, "大寒", "Major Cold", "dahan", 1, 20],
  [315, "立春", "Start of Spring", "lichun", 2, 4],
  [330, "雨水", "Rain Water", "yushui", 2, 19],
  [345, "惊蛰", "Awakening of Insects", "jingzhe", 3, 6],
  [0, "春分", "Spring Equinox", "chunfen", 3, 20],
  [15, "清明", "Pure Brightness", "qingming", 4, 5],
  [30, "谷雨", "Grain Rain", "guyu", 4, 20],
  [45, "立夏", "Start of Summer", "lixia", 5, 6],
  [60, "小满", "Grain Full", "xiaoman", 5, 21],
  [75, "芒种", "Grain in Ear", "mangzhong", 6, 6],
  [90, "夏至", "Summer Solstice", "xiazhi", 6, 21],
  [105, "小暑", "Minor Heat", "xiaoshu", 7, 7],
  [120, "大暑", "Major Heat", "dashu", 7, 23],
  [135, "立秋", "Start of Autumn", "liqiu", 8, 8],
  [150, "处暑", "End of Heat", "chushu", 8, 23],
  [165, "白露", "White Dew", "bailu", 9, 8],
  [180, "秋分", "Autumn Equinox", "qiufen", 9, 23],
  [195, "寒露", "Cold Dew", "hanlu", 10, 8],
  [210, "霜降", "Frost Descent", "shuangjiang", 10, 23],
  [225, "立冬", "Start of Winter", "lidong", 11, 7],
  [240, "小雪", "Minor Snow", "xiaoxue", 11, 22],
  [255, "大雪", "Major Snow", "daxue", 12, 7],
  [270, "冬至", "Winter Solstice", "dongzhi", 12, 22],
];

export const SOLAR_TERMS119: SolarTerm119[] = TERM_ROWS119.map(
  ([longitude, zh, en, pinyin, guessMonth, guessDay]) => ({
    zh, en, pinyin, longitude, guessMonth, guessDay,
    // 立春 315° is a 节 and 节/中气 alternate every 15°.
    kind: (longitude / 15) % 2 === 1 ? "节" : "中气",
    season: longitude >= 315 || longitude < 45 ? "春"
      : longitude < 135 ? "夏" : longitude < 225 ? "秋" : "冬",
  }),
);

/* ---------- solar apparent longitude ---------- */

const RAD119 = Math.PI / 180;
const sinD119 = (d: number): number => Math.sin(d * RAD119);
const cosD119 = (d: number): number => Math.cos(d * RAD119);

// Bretagnon & Simon periodic terms of the Sun's longitude:
// [coefficient, addend degrees, multiplier degrees/Julian century].
const SUN_TERMS119: [number, number, number][] = [
  [403406, 270.54861, 0.9287892], [195207, 340.19128, 35999.1376958],
  [119433, 63.91854, 35999.4089666], [112392, 331.26220, 35998.7287385],
  [3891, 317.843, 71998.20261], [2819, 86.631, 71998.4403],
  [1721, 240.052, 36000.35726], [660, 310.26, 71997.4812],
  [350, 247.23, 32964.4678], [334, 260.87, -19.4410],
  [314, 297.82, 445267.1117], [268, 343.14, 45036.8840],
  [242, 166.79, 3.1008], [234, 81.53, 22518.4434],
  [158, 3.50, -19.9739], [132, 132.75, 65928.9345],
  [129, 182.95, 9038.0293], [114, 162.03, 3034.7684],
  [99, 29.8, 33718.148], [93, 266.4, 3034.448],
  [86, 249.2, -2280.773], [78, 157.6, 29929.992],
  [72, 257.8, 31556.493], [68, 185.1, 149.588],
  [64, 69.9, 9037.750], [46, 8.0, 107997.405],
  [38, 197.1, -4444.176], [37, 250.4, 151.771],
  [32, 65.3, 67555.316], [29, 162.7, 31556.080],
  [28, 341.5, -4561.540], [27, 291.6, 107996.706],
  [27, 98.5, 1221.655], [25, 146.7, 62894.167],
  [24, 110.0, 31437.369], [21, 5.2, 14578.298],
  [21, 342.6, -31931.757], [20, 230.9, 34777.243],
  [18, 256.1, 1221.999], [17, 45.3, 62894.511],
  [14, 242.9, -4442.039], [13, 115.2, 107997.909],
  [13, 151.8, 119.066], [13, 285.3, 16859.071],
  [12, 53.3, -4.578], [10, 126.6, 26895.292],
  [10, 205.7, -39.127], [10, 85.9, 12297.536],
  [10, 146.1, 90073.778],
];

/** ΔT = TT − UT in seconds, Espenak/Meeus polynomial approximation. */
export function deltaT119(yearFraction: number): number {
  const y = yearFraction;
  if (y < 1920) { const t = y - 1900; return -2.79 + 1.494119 * t - 0.0598939 * t ** 2 + 0.0061966 * t ** 3 - 0.000197 * t ** 4; }
  if (y < 1941) { const t = y - 1920; return 21.20 + 0.84493 * t - 0.076100 * t ** 2 + 0.0020936 * t ** 3; }
  if (y < 1961) { const t = y - 1950; return 29.07 + 0.407 * t - t ** 2 / 233 + t ** 3 / 2547; }
  if (y < 1986) { const t = y - 1975; return 45.45 + 1.067 * t - t ** 2 / 260 - t ** 3 / 718; }
  if (y < 2005) { const t = y - 2000; return 63.86 + 0.3345 * t - 0.060374 * t ** 2 + 0.0017275 * t ** 3 + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5; }
  if (y < 2050) { const t = y - 2000; return 62.92 + 0.32217 * t + 0.005589 * t ** 2; }
  return -20 + 32 * ((y - 1820) / 100) ** 2 - 0.5628 * (2150 - y);
}

/** Sun's apparent ecliptic longitude (degrees, 0-360) at a UTC instant. */
export function sunLongitude119(msUtc: number): number {
  const yearFraction = 1970 + msUtc / (365.2425 * 86400000);
  const msTt = msUtc + deltaT119(yearFraction) * 1000;
  const jd = msTt / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525; // Julian centuries since J2000 (TT)
  let periodic = 0;
  for (const [coef, addend, mult] of SUN_TERMS119)
    periodic += coef * sinD119(addend + mult * t);
  let lon = 282.7771834 + 36000.76953744 * t
    + 0.000005729577951308232 * periodic;
  // Annual aberration.
  lon += 0.0000974 * cosD119(177.63 + 35999.01848 * t) - 0.005575;
  // Nutation in longitude, main terms (arcseconds -> degrees).
  const omega = 125.04452 - 1934.136261 * t;
  const meanSun = 280.4665 + 36000.7698 * t;
  const meanMoon = 218.3165 + 481267.8813 * t;
  lon += (-17.20 * sinD119(omega) - 1.32 * sinD119(2 * meanSun)
    - 0.23 * sinD119(2 * meanMoon) + 0.21 * sinD119(2 * omega)) / 3600;
  return ((lon % 360) + 360) % 360;
}

/** UTC instant (ms) when apparent longitude crosses `longitude`, near a guess. */
export function termInstantNear119(longitude: number, guessMs: number): number {
  const diff = (ms: number): number => {
    let d = sunLongitude119(ms) - longitude;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  };
  let lo = guessMs - 4 * 86400000;
  let hi = guessMs + 4 * 86400000;
  // The seed dates are within ~2 days for 1900-2100; widen defensively
  // rather than bisecting a bracket that does not straddle the root.
  for (let widen = 0; widen < 4 && !(diff(lo) < 0 && diff(hi) > 0); widen++) {
    lo -= 4 * 86400000; hi += 4 * 86400000;
  }
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (diff(mid) < 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface TermEvent119 {
  term: SolarTerm119; ms: number; // UTC instant of 交节
}

/** All 24 term-change instants whose seed date is in `year`, calendar order. */
export function yearTerms119(year: number): TermEvent119[] {
  return SOLAR_TERMS119.map((term) => ({
    term,
    ms: termInstantNear119(
      term.longitude,
      Date.UTC(year, term.guessMonth - 1, term.guessDay, 12),
    ),
  })).sort((a, b) => a.ms - b.ms);
}

/** Term events in [fromYear, toYear] seed years, sorted by instant. */
function termEvents119(fromYear: number, toYear: number): TermEvent119[] {
  const out: TermEvent119[] = [];
  for (let y = fromYear; y <= toYear; y++) out.push(...yearTerms119(y));
  return out.sort((a, b) => a.ms - b.ms);
}

/** UTC ms of local midnight at the start of a YYYY-MM-DD date in tz. */
function localMidnightMs119(date: string, tz: string): number {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  let ms = Date.UTC(y, mo - 1, d) - offsetMin119(Date.UTC(y, mo - 1, d, 12), tz) * 60000;
  ms = Date.UTC(y, mo - 1, d) - offsetMin119(ms, tz) * 60000;
  return ms;
}

/* ---------- tool registration ---------- */

const SPEC119: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation", "操作"],
  year: ["year", "年份"],
  term: ["term", "name", "jieqi", "solarTerm", "节气"],
  date: ["date", "day", "from", "startDate", "日期"],
  count: ["count", "n", "数量"],
  timeZone: ["timeZone", "timezone", "zone", "tz", "时区"],
};
const OP119: Record<string, string> = {
  date: "date", today: "date", current: "date", on: "date",
  "今天": "date", "当前": "date", "日期": "date", "什么节气": "date",
  year: "year", list: "year", calendar: "year", all: "year",
  "全年": "year", "年表": "year", "列表": "year", "二十四节气": "year",
  next: "next", upcoming: "next",
  "下个": "next", "下一个": "next", "下次": "next", "接下来": "next",
  term: "term", one: "term", when: "term",
  "查询": "term", "单个": "term", "哪天": "term", "交节": "term",
};
const TERM_ALIAS119: Record<string, SolarTerm119> = {};
for (const t of SOLAR_TERMS119) {
  TERM_ALIAS119[t.zh] = t;
  TERM_ALIAS119[t.pinyin] = t;
  TERM_ALIAS119[t.en.toLowerCase()] = t;
}

export function registerCapability119Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const solarTerms: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC119, "solar_terms");
    const field = (name: string): unknown => toolSpecField(a, SPEC119, name, "solar_terms", "json");
    const presentFields = Object.keys(SPEC119).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      op = typeof opRaw === "string"
        ? OP119[opRaw.trim()] ?? OP119[opRaw.trim().toLowerCase()] : undefined;
      if (!op) bad(`op must be date, year, next, or term, got "${String(opRaw).slice(0, 40)}"`);
    } else if (field("term") !== undefined) {
      op = "term"; opNote = "（未指定 op，按 term 字段查单个节气）";
    } else if (field("year") !== undefined) {
      op = "year"; opNote = "（未指定 op，按 year 字段列全年）";
    } else if (field("count") !== undefined) {
      op = "next"; opNote = "（未指定 op，按 count 字段列接下来节气）";
    } else {
      op = "date";
    }
    const onlyFields = (names: string[]): void => toolOnlyFields(presentFields, names, `op=${op}`, "op");
    const { intField } = toolIntBoolFields(field, "solar_terms", op);
    const readTz = (): { tz: string; note: string } => {
      const tz = readTz117(field);
      return tz === undefined
        ? { tz: "Asia/Shanghai", note: "（未指定 timeZone，按北京时间 Asia/Shanghai 显示，节气历法以此为基准）" }
        : { tz, note: "" };
    };
    const readDate = (tz: string): { date: string; note: string } =>
      readDate117(field, () => tz, () => localParts119(Date.now(), tz).date, { placeSuffix: false });
    const footer = (tz: string): string =>
      `（定气法：太阳视黄经每 15° 交节；交节时刻约 ±2 分钟，同一时刻全球相同，只是各地钟点不同；时区 ${tz}。农历日期用 date_calc，日出日落用 sun_times）`;
    const eventLine = (e: TermEvent119, tz: string): string => {
      const p = localParts119(e.ms, tz, true);
      return `${e.term.zh}（${e.term.en}，${e.term.season}·${e.term.kind}，黄经 ${e.term.longitude}°）：${p.date} ${p.clock}（${p.weekday}）`;
    };
    const eventDetail = (e: TermEvent119, tz: string) => {
      const p = localParts119(e.ms, tz, true);
      return {
        term: e.term.zh, en: e.term.en, pinyin: e.term.pinyin,
        longitude: e.term.longitude, kind: e.term.kind, season: e.term.season,
        date: p.date, clock: p.clock, weekday: p.weekday,
      };
    };

    if (op === "year") {
      onlyFields(["year", "timeZone"]);
      const { tz, note } = readTz();
      const yearGiven = intField("year", 1900, 2100);
      const year = yearGiven ?? Number(localParts119(Date.now(), tz).date.slice(0, 4));
      const yearNote = yearGiven === undefined ? `（year 未指定，按 ${tz} 今年 ${year} 计）` : "";
      const events = yearTerms119(year);
      const lines = events.map((e) => eventLine(e, tz));
      return {
        text: `${year} 年二十四节气交节时刻${opNote}${yearNote}${note}：\n${lines.join("\n")}\n${footer(tz)}`,
        details: { op, year, timeZone: tz, events: events.map((e) => eventDetail(e, tz)) },
      };
    }

    if (op === "next") {
      onlyFields(["date", "count", "timeZone"]);
      const { tz, note } = readTz();
      const { date, note: dateNote } = readDate(tz);
      const count = intField("count", 1, 24) ?? 4;
      const startMs = localMidnightMs119(date, tz);
      const y = Number(date.slice(0, 4));
      const events = termEvents119(y - 1, y + 2)
        .filter((e) => e.ms >= startMs).slice(0, count);
      if (events.length < count || Number(localParts119(events[events.length - 1]!.ms, tz, true).date.slice(0, 4)) > 2100)
        bad(`next runs past the supported range from ${date} — start earlier or use a smaller count (nothing was done)`);
      const lines = events.map((e) => {
        const p = localParts119(e.ms, tz, true);
        const days = Math.round((Date.parse(p.date + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000);
        return `${eventLine(e, tz)}${days === 0 ? "（就在这一天）" : `（还有 ${days} 天）`}`;
      });
      return {
        text: `${date} 起接下来 ${count} 个节气${opNote}${dateNote}${note}：\n${lines.join("\n")}\n${footer(tz)}`,
        details: { op, fromDate: date, count, timeZone: tz, events: events.map((e) => eventDetail(e, tz)) },
      };
    }

    if (op === "term") {
      onlyFields(["term", "year", "timeZone"]);
      const { tz, note } = readTz();
      const termRaw = field("term");
      if (termRaw === undefined)
        bad("op=term needs term — one of the 24 solar terms, e.g. 立春 / lichun / Start of Spring (nothing was done)");
      if (typeof termRaw !== "string" || !termRaw.trim())
        bad("term must be a solar-term name string like 立春 or lichun");
      const key = (termRaw as string).trim();
      const term = TERM_ALIAS119[key] ?? TERM_ALIAS119[key.toLowerCase().replace(/[\s_-]+/g, " ")]
        ?? TERM_ALIAS119[key.toLowerCase().replace(/[\s_-]+/g, "")];
      if (!term)
        bad(`term "${key.slice(0, 40)}" is not one of the 24 solar terms — use ${SOLAR_TERMS119.map((t) => t.zh).join("/")} (or pinyin/English like lichun) (nothing was done)`);
      const yearGiven = intField("year", 1900, 2100);
      if (yearGiven !== undefined) {
        const e = yearTerms119(yearGiven).find((x) => x.term.zh === term!.zh)!;
        return {
          text: `${yearGiven} 年${eventLine(e, tz)}${opNote}${note}\n${footer(tz)}`,
          details: { op, year: yearGiven, timeZone: tz, event: eventDetail(e, tz) },
        };
      }
      // No year: next occurrence from today (tz), plus the previous one
      // so asking on/just after the day still shows this year's date.
      const today = localParts119(Date.now(), tz).date;
      const startMs = localMidnightMs119(today, tz);
      const y = Number(today.slice(0, 4));
      const all = termEvents119(y - 1, y + 1).filter((e) => e.term.zh === term!.zh);
      const next = all.find((e) => e.ms >= startMs)!;
      const prev = [...all].reverse().find((e) => e.ms < startMs);
      const lines = [`下一次${eventLine(next, tz)}`];
      if (prev) lines.push(`上一次${eventLine(prev, tz)}`);
      return {
        text: `${term!.zh}交节${opNote}（year 未指定，按 ${tz} 今天 ${today} 起下一次计）${note}：\n${lines.join("\n")}\n${footer(tz)}`,
        details: {
          op, timeZone: tz, fromDate: today,
          next: eventDetail(next, tz),
          ...(prev ? { previous: eventDetail(prev, tz) } : {}),
        },
      };
    }

    // date: which term period a date falls in.
    onlyFields(["date", "timeZone"]);
    const { tz, note } = readTz();
    const { date, note: dateNote } = readDate(tz);
    const y = Number(date.slice(0, 4));
    const events = termEvents119(y - 1, y + 1);
    const onDay = events.filter((e) => localParts119(e.ms, tz, true).date === date);
    const dayStart = localMidnightMs119(date, tz);
    const dayEnd = dayStart + 86400000;
    const current = [...events].reverse().find((e) => e.ms < dayEnd);
    const next = events.find((e) => e.ms >= dayEnd);
    const prev = [...events].reverse().find((e) => e.ms < dayStart);
    const noonMs = dayStart + 12 * 3600000;
    const longitude = Math.round(sunLongitude119(noonMs) * 10) / 10;
    const weekday = WEEKDAY119[new Date(Date.parse(date + "T00:00:00Z")).getUTCDay()]!;
    const lines: string[] = [];
    if (onDay.length) {
      for (const e of onDay) {
        const p = localParts119(e.ms, tz, true);
        lines.push(`${date}（${weekday}）就是交节日：${e.term.zh} ${p.clock} 交节（${e.term.en}，${e.term.season}·${e.term.kind}，黄经 ${e.term.longitude}°），交节前是${prev!.term.zh}期，交节后进入${e.term.zh}期`);
      }
    } else if (current && next) {
      const curP = localParts119(current.ms, tz, true);
      const nextP = localParts119(next.ms, tz, true);
      const since = Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(curP.date + "T00:00:00Z")) / 86400000);
      const until = Math.round((Date.parse(nextP.date + "T00:00:00Z") - Date.parse(date + "T00:00:00Z")) / 86400000);
      lines.push(`${date}（${weekday}）处于${current.term.zh}期（${current.term.en}，${current.term.season}·${current.term.kind}）：${curP.date} ${curP.clock} 交节，已过 ${since} 天`);
      lines.push(`下一个节气${next.term.zh}：${nextP.date} ${nextP.clock} 交节，还有 ${until} 天`);
    }
    lines.push(`当天当地正午太阳视黄经约 ${longitude}°`);
    return {
      text: `${lines.join("\n")}${dateNote}${note}\n${footer(tz)}`,
      details: {
        op, date, weekday, timeZone: tz, sunLongitudeNoon: longitude,
        ...(onDay.length ? { termChangeToday: onDay.map((e) => eventDetail(e, tz)) } : {}),
        ...(current ? { current: eventDetail(current, tz) } : {}),
        ...(next ? { next: eventDetail(next, tz) } : {}),
      },
    };
  };

  registry.register({
    name: "solar_terms",
    description: "The 24 solar terms （二十四节气） with exact term-change instants — never estimate these from memory （节气 交节 立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至 小寒 大寒）. op=date (default) date (default today) -> which term period that date is in, when it began, next term and days to it (a term-change day itself is said plainly with the clock time). op=year year (1900-2100, default this year) -> all 24 term-change dates/times that year. op=next date + count (1-24, default 4) -> the next terms from that date with days remaining. op=term term （立春/lichun/Start of Spring) + optional year -> that term's instant (no year = next occurrence plus the previous one). Times about ±2 minutes, shown in timeZone (default Asia/Shanghai, stated); the instant is global, only the clock differs by zone. For the lunar calendar date use date_calc; for sunrise/sunset use sun_times; for moon phase use moon_times.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC119).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "date (default), year, next, or term",
            year: "calendar year 1900-2100 (op=year, or op=term for that year's term)",
            term: "one of the 24 solar terms: 立春 / lichun / Start of Spring (op=term)",
            date: "date YYYY-MM-DD (op=date/next, default today in the zone)",
            count: "how many terms 1-24 (op=next, default 4)",
            timeZone: "IANA zone or UTC+08:00 (default Asia/Shanghai, the solar-term calendar's reference)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, solarTerms);
}
