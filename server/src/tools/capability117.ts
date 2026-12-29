// loop117 capability batch: sun_times — sunrise/sunset/day length/
// twilight/golden hour for a place and date, multi-day trend and
// multi-place comparison — zero new dependencies (NOAA solar
// equations + Intl time zones), no credentials/cost/network,
// read-only (returns text, writes no file).
// Gap evidence: the 147-tool catalog has weather (sunrise/sunset only
// as a side field of a live network forecast for the coming days)
// and world_clock/date_calc (clock and calendar arithmetic), but
// nothing answers "上海冬至几点日出、昼长多少" / "下个月去拉萨，
// 哪天日落最晚" / "哈尔滨和三亚今天昼长差多少" for an arbitrary
// date offline — the model estimates from memory and is routinely
// off by tens of minutes (latitude, equation of time, DST). This
// was registered as a follow-up in REPORT116-cap §5 （日出日落）.
// Honesty rules stated in results: city coordinates are city-centre
// approximations so times are good to about ±1-2 minutes, standard
// refraction (-0.833°) is included, elevation/local horizon are NOT
// counted; polar day/night and twilight that never ends/starts are
// said plainly instead of printing fake times; a lat/lon without a
// time zone is shown in UTC and said so; defaults are stated.
// Pick-not-type: no system-known candidate set here (the user names
// the place), so nothing is auto-filled or auto-run; op=list shows
// the built-in cities.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolCheckedParsers, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";
import { WEEKDAY_ZH as WEEKDAY117, localClockInTz as localClock117, pad2, tzOffsetMinutes as offsetMin117 } from "./tz-format.js";

/* ---------- places ---------- */

export interface Place117 {
  label: string; lat: number; lon: number; tz: string; source: "city" | "coords";
}

// City-centre coordinates (2dp) + IANA zone. Chinese name is the
// canonical label; English aliases point at the same record.
const CITY117: Record<string, [number, number, string]> = {
  "北京": [39.90, 116.40, "Asia/Shanghai"], "上海": [31.23, 121.47, "Asia/Shanghai"],
  "广州": [23.13, 113.26, "Asia/Shanghai"], "深圳": [22.55, 114.06, "Asia/Shanghai"],
  "成都": [30.57, 104.07, "Asia/Shanghai"], "杭州": [30.27, 120.16, "Asia/Shanghai"],
  "武汉": [30.59, 114.31, "Asia/Shanghai"], "西安": [34.34, 108.94, "Asia/Shanghai"],
  "重庆": [29.56, 106.55, "Asia/Shanghai"], "南京": [32.06, 118.80, "Asia/Shanghai"],
  "天津": [39.13, 117.20, "Asia/Shanghai"], "苏州": [31.30, 120.59, "Asia/Shanghai"],
  "长沙": [28.23, 112.94, "Asia/Shanghai"], "郑州": [34.75, 113.63, "Asia/Shanghai"],
  "青岛": [36.07, 120.38, "Asia/Shanghai"], "大连": [38.91, 121.61, "Asia/Shanghai"],
  "厦门": [24.48, 118.09, "Asia/Shanghai"], "昆明": [25.04, 102.71, "Asia/Shanghai"],
  "哈尔滨": [45.80, 126.53, "Asia/Shanghai"], "长春": [43.89, 125.32, "Asia/Shanghai"],
  "沈阳": [41.81, 123.43, "Asia/Shanghai"], "呼和浩特": [40.84, 111.75, "Asia/Shanghai"],
  "兰州": [36.06, 103.83, "Asia/Shanghai"], "西宁": [36.62, 101.78, "Asia/Shanghai"],
  "银川": [38.49, 106.23, "Asia/Shanghai"], "乌鲁木齐": [43.83, 87.62, "Asia/Urumqi"],
  "拉萨": [29.65, 91.10, "Asia/Shanghai"], "三亚": [18.25, 109.51, "Asia/Shanghai"],
  "海口": [20.04, 110.32, "Asia/Shanghai"], "漠河": [52.97, 122.54, "Asia/Shanghai"],
  "香港": [22.32, 114.17, "Asia/Hong_Kong"], "台北": [25.03, 121.57, "Asia/Taipei"],
  "东京": [35.68, 139.69, "Asia/Tokyo"], "大阪": [34.69, 135.50, "Asia/Tokyo"],
  "首尔": [37.57, 126.98, "Asia/Seoul"], "新加坡": [1.35, 103.82, "Asia/Singapore"],
  "吉隆坡": [3.14, 101.69, "Asia/Kuala_Lumpur"], "曼谷": [13.76, 100.50, "Asia/Bangkok"],
  "雅加达": [-6.21, 106.85, "Asia/Jakarta"], "河内": [21.03, 105.85, "Asia/Ho_Chi_Minh"],
  "马尼拉": [14.60, 120.98, "Asia/Manila"], "孟买": [19.08, 72.88, "Asia/Kolkata"],
  "新德里": [28.61, 77.21, "Asia/Kolkata"], "加德满都": [27.71, 85.32, "Asia/Kathmandu"],
  "迪拜": [25.20, 55.27, "Asia/Dubai"], "德黑兰": [35.69, 51.39, "Asia/Tehran"],
  "伊斯坦布尔": [41.01, 28.98, "Europe/Istanbul"], "莫斯科": [55.76, 37.62, "Europe/Moscow"],
  "伦敦": [51.51, -0.13, "Europe/London"], "巴黎": [48.86, 2.35, "Europe/Paris"],
  "柏林": [52.52, 13.41, "Europe/Berlin"], "马德里": [40.42, -3.70, "Europe/Madrid"],
  "罗马": [41.90, 12.50, "Europe/Rome"], "阿姆斯特丹": [52.37, 4.90, "Europe/Amsterdam"],
  "苏黎世": [47.38, 8.54, "Europe/Zurich"], "斯德哥尔摩": [59.33, 18.07, "Europe/Stockholm"],
  "雷克雅未克": [64.15, -21.94, "Atlantic/Reykjavik"],
  "开罗": [30.04, 31.24, "Africa/Cairo"], "约翰内斯堡": [-26.20, 28.05, "Africa/Johannesburg"],
  "拉各斯": [6.52, 3.37, "Africa/Lagos"], "内罗毕": [-1.29, 36.82, "Africa/Nairobi"],
  "纽约": [40.71, -74.01, "America/New_York"], "华盛顿": [38.90, -77.04, "America/New_York"],
  "多伦多": [43.65, -79.38, "America/Toronto"], "芝加哥": [41.88, -87.63, "America/Chicago"],
  "丹佛": [39.74, -104.99, "America/Denver"], "洛杉矶": [34.05, -118.24, "America/Los_Angeles"],
  "旧金山": [37.77, -122.42, "America/Los_Angeles"], "西雅图": [47.61, -122.33, "America/Los_Angeles"],
  "温哥华": [49.28, -123.12, "America/Vancouver"], "墨西哥城": [19.43, -99.13, "America/Mexico_City"],
  "圣保罗": [-23.55, -46.63, "America/Sao_Paulo"],
  "布宜诺斯艾利斯": [-34.60, -58.38, "America/Argentina/Buenos_Aires"],
  "悉尼": [-33.87, 151.21, "Australia/Sydney"], "墨尔本": [-37.81, 144.96, "Australia/Melbourne"],
  "珀斯": [-31.95, 115.86, "Australia/Perth"], "奥克兰": [-36.85, 174.76, "Pacific/Auckland"],
  "檀香山": [21.31, -157.86, "Pacific/Honolulu"],
};
const ALIAS117: Record<string, string> = {
  beijing: "北京", shanghai: "上海", guangzhou: "广州", shenzhen: "深圳",
  chengdu: "成都", hangzhou: "杭州", wuhan: "武汉", "xi'an": "西安", xian: "西安",
  chongqing: "重庆", nanjing: "南京", tianjin: "天津", harbin: "哈尔滨",
  urumqi: "乌鲁木齐", lhasa: "拉萨", sanya: "三亚", mohe: "漠河",
  "hong kong": "香港", taipei: "台北", tokyo: "东京", osaka: "大阪",
  seoul: "首尔", singapore: "新加坡", "kuala lumpur": "吉隆坡",
  bangkok: "曼谷", jakarta: "雅加达", hanoi: "河内", manila: "马尼拉",
  mumbai: "孟买", delhi: "新德里", kathmandu: "加德满都", dubai: "迪拜",
  tehran: "德黑兰", istanbul: "伊斯坦布尔", moscow: "莫斯科",
  london: "伦敦", paris: "巴黎", berlin: "柏林", madrid: "马德里",
  rome: "罗马", amsterdam: "阿姆斯特丹", zurich: "苏黎世",
  stockholm: "斯德哥尔摩", reykjavik: "雷克雅未克", cairo: "开罗",
  johannesburg: "约翰内斯堡", lagos: "拉各斯", nairobi: "内罗毕",
  "new york": "纽约", nyc: "纽约", washington: "华盛顿", toronto: "多伦多",
  chicago: "芝加哥", denver: "丹佛", "los angeles": "洛杉矶",
  "san francisco": "旧金山", seattle: "西雅图", vancouver: "温哥华",
  "mexico city": "墨西哥城", "sao paulo": "圣保罗",
  "buenos aires": "布宜诺斯艾利斯", sydney: "悉尼", melbourne: "墨尔本",
  perth: "珀斯", auckland: "奥克兰", honolulu: "檀香山",
};

/** Resolve a built-in city name, or throw with a usable hint. */
export function resolvePlace117(raw: string): Place117 {
  const s = raw.trim();
  if (!s) throw new Error("empty place name");
  if (s.length > 80)
    throw new Error(`"${s.slice(0, 40)}…" is over 80 characters — send a city name or lat/lon`);
  const zh = CITY117[s] ? s : ALIAS117[s.toLowerCase()];
  if (!zh)
    throw new Error(`unknown place "${s.slice(0, 40)}" — built-in cities include 上海/北京/哈尔滨/三亚/拉萨/东京/伦敦/纽约/悉尼 (op=list shows all); for anywhere else send lat+lon (and timeZone) instead (nothing was done)`);
  const [lat, lon, tz] = CITY117[zh]!;
  return { label: s === zh ? zh : `${s}（${zh}）`, lat, lon, tz, source: "city" };
}

/* ---------- shared place/date readers (D86) ---------- */

// D86: numField/readTz/readPlace/readDate 原在 capability117–120
// 四处各一份闭包副本（numField 117/118/120 逐字同；readTz
// 117/118 逐字同、120 仅 pad 名异、119 多默认时区包装；
// readPlace 三体差 required 句与 118 的 moon 提示替换；
// readDate 四体差 today 来源/标签/句尾，120 的 checkDate 与
// 内联检查逐字同体），现收口本文件（Place117 本家，118/120
// 本已 import 本文件、119 新增一条 import，无环），消费者各留
// 一行绑定、调用点零改。差异全参数化不抹平：requiredMessage/
// moonHint/placeSuffix 与 today/label 回调（回调保原求值顺序：
// field 先读，today/label/required 句仅在原分支求值）。
// footer 四体文案各异不并，仍各留原地。

const bad117 = (message: string): never => { throw new ToolError("bad-args", message); };

export function numField117(
  field: (name: string) => unknown, name: string, lo: number, hi: number,
): number | undefined {
  return toolCheckedParsers(field).optNum(name, lo, hi);
}

export function readTz117(field: (name: string) => unknown): string | undefined {
  const v = field("timeZone");
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !v.trim())
    bad117("timeZone must be an IANA name like Asia/Shanghai or a fixed offset like UTC+08:00");
  const s = (v as string).trim();
  if (/^UTC([+-])(\d{1,2})(?::(\d{2}))?$/i.test(s)) {
    const m = /^UTC([+-])(\d{1,2})(?::(\d{2}))?$/i.exec(s)!;
    const hh = Number(m[2]), mm = Number(m[3] ?? 0);
    if (hh > 14 || mm > 59 || (hh === 14 && mm > 0))
      bad117(`timeZone "${s}" is out of range (UTC-12:00 to UTC+14:00)`);
    return `UTC${m[1]}${pad2(hh)}:${pad2(mm)}`;
  }
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: s }).resolvedOptions().timeZone;
  } catch {
    return bad117(`timeZone "${s.slice(0, 40)}" is not a known IANA zone — write Asia/Shanghai / America/New_York or UTC+08:00 (nothing was done)`);
  }
}

/** One place from city name or lat/lon (+ optional zone override). */
export function readPlace117(
  field: (name: string) => unknown,
  opts?: { requiredMessage?: () => string; moonHint?: boolean },
): { place: Place117; note: string } {
  const placeRaw = field("place");
  const lat = numField117(field, "lat", -90, 90);
  const lon = numField117(field, "lon", -180, 180);
  const tz = readTz117(field);
  if (placeRaw !== undefined && (lat !== undefined || lon !== undefined))
    bad117("send either place (a built-in city) or lat+lon, not both — which one should win is ambiguous (nothing was done)");
  if ((lat === undefined) !== (lon === undefined))
    bad117("lat and lon must come together — one coordinate alone does not fix a place (nothing was done)");
  if (placeRaw !== undefined) {
    if (typeof placeRaw !== "string" || !placeRaw.trim())
      bad117("place must be a city name string like 上海 or London");
    let place: Place117;
    try { place = resolvePlace117(placeRaw as string); }
    catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // 118 only: resolvePlace117's hint points at sun_times op=list; say so.
      return bad117(opts?.moonHint
        ? msg.replace("(op=list shows all)", "(sun_times op=list shows all; moon_times takes the same cities)")
        : msg);
    }
    if (tz !== undefined) {
      return {
        place: { ...place!, tz },
        note: `（timeZone 指定为 ${tz}，不用 ${place!.label} 本地时区 ${place!.tz}）`,
      };
    }
    return { place: place!, note: "" };
  }
  if (lat !== undefined && lon !== undefined) {
    return {
      place: {
        label: `坐标 ${lat}, ${lon}`, lat, lon,
        tz: tz ?? "UTC+00:00", source: "coords",
      },
      note: tz === undefined
        ? "（未指定 timeZone，时刻按 UTC 显示；给 timeZone=Asia/Shanghai 这类值可换本地时刻）"
        : "",
    };
  }
  if (opts?.requiredMessage) bad117(opts.requiredMessage());
  const place = resolvePlace117("上海");
  return {
    place: tz !== undefined ? { ...place, tz } : place,
    note: "（未指定地点，按上海计）",
  };
}

export function readDate117(
  field: (name: string) => unknown,
  label: () => string,
  today: () => string,
  opts?: { placeSuffix?: boolean },
): { date: string; note: string } {
  const v = field("date");
  if (v === undefined)
    return { date: today(), note: `（date 未指定，按 ${label()} 今天计）` };
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.trim()))
    bad117(opts?.placeSuffix === false
      ? "date must be \"YYYY-MM-DD\""
      : "date must be \"YYYY-MM-DD\" (the local date at the place)");
  const date = (v as string).trim();
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
    bad117(`date "${date}" is not a real calendar date`);
  if (y < 1900 || y > 2100) bad117(`date year ${y} is outside the supported 1900-2100 range`);
  return { date, note: "" };
}

/* ---------- solar math (NOAA equations) ---------- */

const RAD = Math.PI / 180;

/** Equation of time (minutes) and solar declination (degrees) at a UTC instant. */
export function sunParams117(ms: number): { eqTime: number; decl: number } {
  const jd = ms / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525; // Julian centuries since J2000
  const l0 = ((280.46646 + t * (36000.76983 + 0.0003032 * t)) % 360 + 360) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const mR = m * RAD;
  const c = Math.sin(mR) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + Math.sin(2 * mR) * (0.019993 - 0.000101 * t)
    + Math.sin(3 * mR) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) / RAD;
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eqTime = 4 / RAD * (y * Math.sin(2 * l0 * RAD)
    - 2 * e * Math.sin(mR)
    + 4 * e * y * Math.sin(mR) * Math.cos(2 * l0 * RAD)
    - 0.5 * y * y * Math.sin(4 * l0 * RAD)
    - 1.25 * e * e * Math.sin(2 * mR));
  return { eqTime, decl };
}

/**
 * UTC minutes (from 00:00 UTC on the given civil date) when the sun
 * crosses a zenith angle, or null with a reason: "above" = sun stays
 * above that altitude all day, "below" = never reaches it.
 * side: "rise" (morning) or "set" (evening). Two refinement passes
 * re-evaluate declination/equation-of-time at the event itself.
 */
export function sunCrossing117(
  lat: number, lon: number, y: number, mo: number, d: number,
  zenith: number, side: "rise" | "set",
): { utcMin: number } | { never: "above" | "below" } {
  let utcMin = side === "rise" ? 360 : 1080; // first guess, refined below
  for (let i = 0; i < 3; i++) {
    const ms = Date.UTC(y, mo - 1, d) + utcMin * 60000;
    const { eqTime, decl } = sunParams117(ms);
    const cosHA = (Math.cos(zenith * RAD) - Math.sin(lat * RAD) * Math.sin(decl * RAD))
      / (Math.cos(lat * RAD) * Math.cos(decl * RAD));
    if (cosHA > 1) return { never: "below" };
    if (cosHA < -1) return { never: "above" };
    const ha = Math.acos(cosHA) / RAD;
    utcMin = 720 - 4 * (lon + (side === "rise" ? ha : -ha)) - eqTime;
  }
  return { utcMin };
}

export interface SunDay117 {
  date: string; weekday: string;
  sunrise?: string; sunset?: string; solarNoon: string;
  dayLengthMin?: number; maxAltitude: number; decl: number;
  civilDawn?: string; civilDusk?: string;
  nauticalDawn?: string; nauticalDusk?: string;
  astroDawn?: string; astroDusk?: string;
  goldenMorningEnd?: string; goldenEveningStart?: string;
  polar?: "day" | "night"; notes: string[];
}

function todayIn117(tz: string): string {
  return localClock117(Date.now(), tz).date;
}

/** All sun events for one place on one local civil date. */
export function sunDay117(place: Place117, date: string): SunDay117 {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const baseMs = Date.UTC(y, mo - 1, d);
  const weekday = WEEKDAY117[new Date(baseMs).getUTCDay()]!;
  const notes: string[] = [];
  // Event instant -> local clock, noting when it lands on a neighbour
  // local date (can happen for twilight near midnight at high lat).
  const clockOf = (r: { utcMin: number } | { never: "above" | "below" }): string | undefined => {
    if (!("utcMin" in r)) return undefined;
    const ms = baseMs + Math.round(r.utcMin) * 60000;
    const local = localClock117(ms, place.tz);
    return local.date === date ? local.clock
      : `${local.clock}（${local.date > date ? "次日" : "前日"}）`;
  };
  const noonParams = sunParams117(baseMs + 12 * 3600000);
  const noonUtcMin = 720 - 4 * place.lon - noonParams.eqTime;
  const solarNoon = clockOf({ utcMin: noonUtcMin }) ?? "";
  const maxAltitude = 90 - Math.abs(place.lat - noonParams.decl);

  const rise = sunCrossing117(place.lat, place.lon, y, mo, d, 90.833, "rise");
  const set = sunCrossing117(place.lat, place.lon, y, mo, d, 90.833, "set");
  const out: SunDay117 = {
    date, weekday, solarNoon,
    maxAltitude: Math.round(maxAltitude * 10) / 10,
    decl: Math.round(noonParams.decl * 100) / 100, notes,
  };
  if (!("utcMin" in rise) && !("utcMin" in set)) {
    out.polar = rise.never === "above" ? "day" : "night";
    notes.push(out.polar === "day"
      ? "极昼：太阳整日不落（午夜太阳），没有日出日落"
      : "极夜：太阳整日不升，没有日出日落");
    out.dayLengthMin = out.polar === "day" ? 1440 : 0;
  } else if ("utcMin" in rise && "utcMin" in set) {
    const sr2 = clockOf(rise), ss2 = clockOf(set);
    if (sr2) out.sunrise = sr2;
    if (ss2) out.sunset = ss2;
    let len = Math.round(set.utcMin - rise.utcMin);
    if (len < 0) len += 1440;
    out.dayLengthMin = len;
  } else {
    // One crossing only (transition into/out of polar day/night).
    const sr = clockOf(rise), ss = clockOf(set);
    if (sr) out.sunrise = sr;
    if (ss) out.sunset = ss;
    notes.push("极昼/极夜交界日：今天只有一次日出或日落，昼长不按整日计");
  }
  const twilight = (
    zenith: number, dawnKey: "civilDawn" | "nauticalDawn" | "astroDawn",
    duskKey: "civilDusk" | "nauticalDusk" | "astroDusk", name: string,
  ): void => {
    const dawn = sunCrossing117(place.lat, place.lon, y, mo, d, zenith, "rise");
    const dusk = sunCrossing117(place.lat, place.lon, y, mo, d, zenith, "set");
    const dw = clockOf(dawn), dk = clockOf(dusk);
    if (dw) out[dawnKey] = dw;
    if (dk) out[duskKey] = dk;
    if (!("utcMin" in dawn) && !("utcMin" in dusk))
      notes.push(dawn.never === "above"
        ? `${name}整夜不结束（太阳落得不够低）`
        : `${name}整日不开始（太阳升得不够高）`);
  };
  twilight(96, "civilDawn", "civilDusk", "民用晨昏蒙影");
  twilight(102, "nauticalDawn", "nauticalDusk", "航海晨昏蒙影");
  twilight(108, "astroDawn", "astroDusk", "天文晨昏蒙影");
  // Golden hour: sun between -0.833° and +6° (zenith 84° crossing).
  const gm = clockOf(sunCrossing117(place.lat, place.lon, y, mo, d, 84, "rise"));
  const ge = clockOf(sunCrossing117(place.lat, place.lon, y, mo, d, 84, "set"));
  if (gm) out.goldenMorningEnd = gm;
  if (ge) out.goldenEveningStart = ge;
  if (out.sunrise && !out.goldenMorningEnd)
    notes.push("太阳最高也到不了 +6°，全天都在黄金时刻高度内");
  return out;
}

const fmtLen117 = (min: number): string =>
  `${Math.floor(min / 60)} 小时${min % 60 ? ` ${min % 60} 分` : ""}（${min} 分钟）`;

/* ---------- tool registration ---------- */

const SPEC117: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation"],
  place: ["place", "city", "location", "name"],
  places: ["places", "cities", "locations"],
  lat: ["lat", "latitude"],
  lon: ["lon", "lng", "longitude"],
  timeZone: ["timeZone", "timezone", "zone", "tz"],
  date: ["date", "day", "startDate"],
  days: ["days", "dayCount"],
  query: ["query", "q", "search"],
};
const OP117: Record<string, string> = {
  day: "day", today: "day", sun: "day", "日出日落": "day", "日出": "day",
  "日落": "day", "昼长": "day", "黄金时刻": "day",
  range: "range", trend: "range", "多日": "range", "趋势": "range", "接下来": "range",
  compare: "compare", "对比": "compare", "比较": "compare",
  list: "list", search: "list", "列表": "list", "城市列表": "list", "支持的城市": "list",
};

export function registerCapability117Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const sunTimes: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC117, "sun_times");
    const field = (name: string): unknown => toolSpecField(a, SPEC117, name, "sun_times", "json");
    const presentFields = Object.keys(SPEC117).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    const op = opRaw === undefined ? "day"
      : typeof opRaw === "string" ? OP117[opRaw.trim()] ?? OP117[opRaw.trim().toLowerCase()] : undefined;
    if (!op) bad(`op must be day, range, compare, or list, got "${String(opRaw).slice(0, 40)}"`);
    const onlyFields = (names: string[]): void => toolOnlyFields(presentFields, names, `op=${op}`, "op");
    const numField = (name: string, lo: number, hi: number): number | undefined =>
      numField117(field, name, lo, hi);
    const readTz = (): string | undefined => readTz117(field);
    const readPlace = (required: boolean): { place: Place117; note: string } =>
      readPlace117(field, required
        ? { requiredMessage: () => `sun_times op=${op} needs place (a built-in city like 上海） or lat+lon — nothing was done` }
        : undefined);
    const readDate = (place: Place117): { date: string; note: string } =>
      readDate117(field, () => place.label, () => todayIn117(place.tz));
    const footer = (place: Place117): string =>
      `（${place.source === "city"
        ? `按${place.label}市中心坐标 ${place.lat}, ${place.lon} 计算，时刻约 ±1–2 分钟`
        : `按坐标 ${place.lat}, ${place.lon} 计算`}；含标准大气折射，海拔与地形遮挡未计；时区 ${place.tz}）`;

    if (op === "list") {
      onlyFields(["query"]);
      const qRaw = field("query");
      const cities = Object.keys(CITY117);
      if (qRaw === undefined) {
        return {
          text: `内置城市共 ${cities.length} 个，可直接写中文或英文名：${cities.join("、")}。不在表里的地方用 lat+lon（纬度/经度）+ timeZone（如 Asia/Shanghai）计算，全球任意坐标都行。`,
          details: { op, cities },
        };
      }
      if (typeof qRaw !== "string" || !qRaw.trim())
        bad("query must be a non-empty string like \"伦敦\" or \"lon\"");
      const q = (qRaw as string).trim();
      if (q.length > 80) bad("query is over 80 characters — send a short search word");
      const hits = cities.filter((c) => c.includes(q))
        .concat(Object.entries(ALIAS117)
          .filter(([en]) => en.includes(q.toLowerCase()))
          .map(([en, zh]) => `${en} → ${zh}`));
      if (!hits.length)
        bad(`no built-in city matches "${q.slice(0, 40)}" — op=list without query shows all ${cities.length}; anywhere else works via lat+lon (nothing was done)`);
      return {
        text: `匹配「${q}」共 ${hits.length} 条：${hits.join("、")}`,
        details: { op, query: q, hits },
      };
    }

    if (op === "day") {
      onlyFields(["place", "lat", "lon", "timeZone", "date"]);
      const { place, note } = readPlace(false);
      const { date, note: dateNote } = readDate(place);
      const r = sunDay117(place, date);
      const lines: string[] = [`${place.label} ${date}（${r.weekday}）日出日落${note}${dateNote}：`];
      if (r.polar) {
        lines.push(r.polar === "day"
          ? `极昼：太阳整日不落，昼长 24 小时；正午太阳高度 ${r.maxAltitude}°`
          : `极夜：太阳整日不升，昼长 0；正午太阳高度 ${r.maxAltitude}°（地平线下）`);
      } else if (r.sunrise && r.sunset) {
        lines.push(`日出 ${r.sunrise}，日落 ${r.sunset}，昼长 ${fmtLen117(r.dayLengthMin!)}，太阳正午 ${r.solarNoon}（最高高度 ${r.maxAltitude}°）`);
        if (r.goldenMorningEnd && r.goldenEveningStart)
          lines.push(`黄金时刻：清晨 ${r.sunrise}–${r.goldenMorningEnd}，傍晚 ${r.goldenEveningStart}–${r.sunset}`);
      } else {
        lines.push(`${r.sunrise ? `日出 ${r.sunrise}` : ""}${r.sunset ? `日落 ${r.sunset}` : ""}，太阳正午 ${r.solarNoon}（最高高度 ${r.maxAltitude}°）`);
      }
      const tw: string[] = [];
      if (r.civilDawn || r.civilDusk) tw.push(`民用晨昏蒙影 ${r.civilDawn ?? "—"} / ${r.civilDusk ?? "—"}`);
      if (r.nauticalDawn || r.nauticalDusk) tw.push(`航海 ${r.nauticalDawn ?? "—"} / ${r.nauticalDusk ?? "—"}`);
      if (r.astroDawn || r.astroDusk) tw.push(`天文 ${r.astroDawn ?? "—"} / ${r.astroDusk ?? "—"}`);
      if (tw.length) lines.push(tw.join("；"));
      for (const n of r.notes) if (!(r.polar && n.startsWith("极"))) lines.push(`注意：${n}`);
      lines.push(footer(place));
      return { text: lines.join("\n"), details: { op, place: place.label, lat: place.lat, lon: place.lon, timeZone: place.tz, ...r } };
    }

    if (op === "range") {
      onlyFields(["place", "lat", "lon", "timeZone", "date", "days"]);
      const { place, note } = readPlace(false);
      const { date, note: dateNote } = readDate(place);
      const daysRaw = field("days");
      const days = daysRaw === undefined ? 7
        : typeof daysRaw === "number" ? daysRaw
        : typeof daysRaw === "string" && /^[+-]?\d+$/.test(daysRaw.trim()) ? Number(daysRaw.trim()) : NaN;
      if (!Number.isInteger(days) || days < 1 || days > 31)
        bad(`days must be an integer 1-31, got ${JSON.stringify(daysRaw)?.slice(0, 40)}`);
      const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
      const rows: SunDay117[] = [];
      for (let i = 0; i < days; i++) {
        const dt = new Date(Date.UTC(y, mo - 1, d + i));
        const ds = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
        if (dt.getUTCFullYear() > 2100)
          bad(`range runs past 2100 (${ds}) — start earlier or use fewer days (nothing was done)`);
        rows.push(sunDay117(place, ds));
      }
      const lines = rows.map((r) => r.polar
        ? `${r.date} ${r.weekday}：${r.polar === "day" ? "极昼（整日不落）" : "极夜（整日不升）"}`
        : `${r.date} ${r.weekday}：日出 ${r.sunrise ?? "—"}，日落 ${r.sunset ?? "—"}，昼长 ${r.dayLengthMin !== undefined ? fmtLen117(r.dayLengthMin) : "—"}`);
      let trend = "";
      const lens = rows.map((r) => r.dayLengthMin).filter((x): x is number => x !== undefined);
      if (lens.length >= 2) {
        const diff = lens[lens.length - 1]! - lens[0]!;
        trend = diff === 0
          ? `\n昼长首尾相同（${lens[0]} 分钟）`
          : `\n昼长${diff > 0 ? "变长" : "变短"} ${Math.abs(diff)} 分钟（${lens[0]} → ${lens[lens.length - 1]} 分钟）`;
      }
      return {
        text: `${place.label} ${date} 起 ${days} 天日出日落${note}${dateNote}：\n${lines.join("\n")}${trend}\n${footer(place)}`,
        details: { op, place: place.label, timeZone: place.tz, startDate: date, days, rows },
      };
    }

    // compare
    onlyFields(["places", "date"]);
    const raw = field("places");
    if (raw === undefined)
      bad("sun_times op=compare needs places: an array like [\"哈尔滨\",\"三亚\"] or a string \"哈尔滨,三亚\" — nothing was done");
    let list: unknown[];
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === "string")
      list = raw.split(/[\n,，、;；]+/).map((s) => s.trim()).filter(Boolean);
    else return bad("places must be an array of city names or a comma separated string");
    if (list.length < 2)
      bad("op=compare needs at least 2 places — for one place use op=day (nothing was done)");
    if (list.length > 10) bad(`places has ${list.length} entries — cap is 10 places per call`);
    const places: Place117[] = [];
    const dropped: string[] = [];
    for (const [i, x] of list.entries()) {
      if (typeof x !== "string" || !x.trim())
        bad(`places[${i}] must be a city name string, got ${Array.isArray(x) ? "an array" : typeof x}`);
      let p: Place117;
      try { p = resolvePlace117(x as string); }
      catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
      const dup = places.find((w) => w.lat === p!.lat && w.lon === p!.lon);
      if (dup) dropped.push(`${(x as string).trim()}（与 ${dup.label} 同地）`);
      else places.push(p!);
    }
    if (places.length < 2)
      bad(`places de-duplicate to one place (${dropped.join("、")}) — send at least 2 different places (nothing was done)`);
    const { date, note: dateNote } = readDate(places[0]!);
    const rows = places.map((p) => ({ place: p, r: sunDay117(p, date) }));
    const lines = rows.map(({ place: p, r }) => r.polar
      ? `${p.label}：${r.polar === "day" ? "极昼（整日不落）" : "极夜（整日不升）"}，正午高度 ${r.maxAltitude}°`
      : `${p.label}：日出 ${r.sunrise ?? "—"}，日落 ${r.sunset ?? "—"}，昼长 ${r.dayLengthMin !== undefined ? fmtLen117(r.dayLengthMin) : "—"}，正午高度 ${r.maxAltitude}°`);
    const lens = rows.map(({ r }) => r.dayLengthMin).filter((x): x is number => x !== undefined);
    let spread = "";
    if (lens.length >= 2) {
      const maxI = rows.findIndex(({ r }) => r.dayLengthMin === Math.max(...lens));
      const minI = rows.findIndex(({ r }) => r.dayLengthMin === Math.min(...lens));
      if (maxI !== minI)
        spread = `\n昼长差：${rows[maxI]!.place.label} 比 ${rows[minI]!.place.label} 长 ${Math.max(...lens) - Math.min(...lens)} 分钟`;
    }
    return {
      text: `${date} 各地日出日落对比${dateNote}${dropped.length ? `（已去重：${dropped.join("、")}，同地只列一次）` : ""}：\n${lines.join("\n")}${spread}\n（各地按本地时区、市中心坐标计算，约 ±1–2 分钟；海拔与地形遮挡未计）`,
      details: {
        op, date,
        rows: rows.map(({ place: p, r }) => ({ place: p.label, timeZone: p.tz, ...r })),
      },
    };
  };

  registry.register({
    name: "sun_times",
    description: "Sunrise, sunset, day length, twilight and golden hour for a place and date — never estimate these from memory （日出 日落 昼长 晨昏蒙影 黄金时刻 极昼 极夜）. op=day (default) place （上海/伦敦/London, built-in cities) or lat+lon (+timeZone) + date (default today there) -> sunrise/sunset, exact day length, solar noon and max altitude, golden hour, civil/nautical/astronomical twilight; polar day/night said plainly. op=range place + date + days (1-31) -> day-by-day table with day-length trend. op=compare places [哈尔滨，三亚] + date -> side-by-side day lengths and the spread. op=list query -> built-in cities. City-centre coordinates (±1-2 min), standard refraction included, elevation/horizon not counted; lat/lon without timeZone is shown in UTC and said so. For today's forecast weather (incl. its sunrise field) use weather; for clock times across zones use world_clock.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC117).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "day (default), range, compare, or list",
            place: "built-in city name, Chinese or English （上海 / London); or use lat+lon",
            places: "array of city names or \"哈尔滨，三亚\" string (op=compare, 2-10)",
            lat: "latitude -90 to 90 (with lon, instead of place)",
            lon: "longitude -180 to 180, east positive (with lat)",
            timeZone: "IANA zone or UTC+08:00; overrides the city zone, required for local times with lat/lon",
            date: "local date YYYY-MM-DD at the place (default today there)",
            days: "how many days 1-31 (op=range, default 7)",
            query: "search word for built-in cities (op=list)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, sunTimes);
}
