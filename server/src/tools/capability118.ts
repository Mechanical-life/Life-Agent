// loop118 capability batch: moon_times — moon phase/illumination/age,
// moonrise/moonset/transit and next principal phases for a place and
// date — zero new dependencies (truncated Meeus lunar periodic terms +
// Intl time zones), no credentials/cost/network, read-only.
// Gap evidence: the 148-tool catalog has sun_times (solar only),
// date_calc (lunar calendar date, not phase/illumination) and weather
// (phase name only as a side field of a live forecast), but nothing
// answers "今晚月亮多圆、几点升起" / "下次满月哪天几点" /
// "中秋那天月出几点、照亮多少" for an arbitrary date offline — the
// model estimates from memory and is routinely off by days. This was
// registered as a follow-up in REPORT117-cap §5 （月出月落/月相）.
// Accuracy (checked against published almanac values before writing):
// principal-phase instants within ~2 minutes, moonrise/moonset within
// ~2 minutes at city-centre coordinates; results state ±5 minutes,
// geocentric distance is approximate, elevation/local horizon are NOT
// counted; a day with no moonrise or no moonset (the moon's ~50
// min/day retardation) is said plainly instead of printing a fake
// time; a lat/lon without a time zone is shown in UTC and said so;
// defaults are stated. Places reuse sun_times' built-in cities.
// Pick-not-type: no system-known candidate set here (the user names
// the place), so nothing is auto-filled or auto-run.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolIntBoolFields, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";
import { numField117, readDate117, readPlace117, readTz117, resolvePlace117, type Place117 } from "./capability117.js";
import { WEEKDAY_ZH as WEEKDAY118, localClockInTz as localClock118, pad2, tzOffsetMinutes as offsetMin118 } from "./tz-format.js";

/* ---------- lunar math (truncated Meeus periodic terms) ---------- */

const RAD = Math.PI / 180;
const norm360 = (x: number): number => ((x % 360) + 360) % 360;

// [D, M, M', F, coefficient] — longitude/latitude in 1e-6 degree,
// distance in km (cosine terms). Largest terms only; the omitted tail
// is <0.05° in longitude, inside the stated ±5-minute honesty bound.
const LON118: [number, number, number, number, number][] = [
  [0, 0, 1, 0, 6288774], [2, 0, -1, 0, 1274027], [2, 0, 0, 0, 658314],
  [0, 0, 2, 0, 213618], [0, 1, 0, 0, -185116], [0, 0, 0, 2, -114332],
  [2, 0, -2, 0, 58793], [2, -1, -1, 0, 57066], [2, 0, 1, 0, 53322],
  [2, -1, 0, 0, 45758], [0, 1, -1, 0, -40923], [1, 0, 0, 0, -34720],
  [0, 1, 1, 0, -30383], [2, 0, 0, -2, 15327], [0, 0, 1, 2, -12528],
  [0, 0, 1, -2, 10980], [4, 0, -1, 0, 10675], [0, 0, 3, 0, 10034],
  [4, 0, -2, 0, 8548], [2, 1, -1, 0, -7888], [2, 1, 0, 0, -6766],
  [1, 0, -1, 0, -5163], [1, 1, 0, 0, 4987], [2, -1, 1, 0, 4036],
  [2, 0, 2, 0, 3994], [4, 0, 0, 0, 3861], [2, 0, -3, 0, 3665],
  [0, 1, -2, 0, -2689], [2, 0, -1, 2, -2602], [2, -1, -2, 0, 2390],
  [1, 0, 1, 0, -2348], [2, -2, 0, 0, 2236], [0, 1, 2, 0, -2120],
  [0, 2, 0, 0, -2069], [2, -2, -1, 0, 2048],
];
const LAT118: [number, number, number, number, number][] = [
  [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237], [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198], [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200],
];
const DIST118: [number, number, number, number, number][] = [
  [0, 0, 1, 0, -20905], [2, 0, -1, 0, -3699], [2, 0, 0, 0, -2956],
  [0, 0, 2, 0, -570], [0, 1, 0, 0, 49], [2, 0, -2, 0, 246],
  [2, -1, -1, 0, -152], [2, 0, 1, 0, -171], [2, -1, 0, 0, -205],
  [0, 1, -1, 0, -130], [1, 0, 0, 0, 109], [0, 1, 1, 0, 105],
];

export interface MoonPos118 {
  /** geocentric ecliptic longitude/latitude, degrees */
  lon: number; lat: number;
  /** geocentric distance, km (approximate) */
  distanceKm: number;
  /** moon minus sun ecliptic longitude, 0=new, 90=first quarter, 180=full */
  elongation: number;
  /** illuminated fraction of the disc, 0..1 */
  illumination: number;
}

function sunLon118(ms: number): number {
  const jd = ms / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = norm360(280.46646 + t * (36000.76983 + 0.0003032 * t));
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const mR = m * RAD;
  const c = Math.sin(mR) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + Math.sin(2 * mR) * (0.019993 - 0.000101 * t) + Math.sin(3 * mR) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  return norm360(l0 + c - 0.00569 - 0.00478 * Math.sin(omega * RAD));
}

/** Geocentric moon position + phase quantities at a UTC instant. */
export function moonPos118(ms: number): MoonPos118 {
  const jd = ms / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const Lp = norm360(218.3164477 + 481267.88123421 * T);
  const D = norm360(297.8501921 + 445267.1114034 * T);
  const M = norm360(357.5291092 + 35999.0502909 * T);
  const Mp = norm360(134.9633964 + 477198.8675055 * T);
  const F = norm360(93.2720950 + 483202.0175233 * T);
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const sum = (terms: [number, number, number, number, number][],
    fn: (x: number) => number): number => {
    let s = 0;
    for (const [d, m, mp, f, c] of terms)
      s += c * E ** Math.abs(m) * fn((d * D + m * M + mp * Mp + f * F) * RAD);
    return s;
  };
  const lon = norm360(Lp + sum(LON118, Math.sin) / 1e6);
  const lat = sum(LAT118, Math.sin) / 1e6;
  const distanceKm = 385000.56 + sum(DIST118, Math.cos);
  const elongation = norm360(lon - sunLon118(ms));
  const illumination = (1 - Math.cos(elongation * RAD)) / 2;
  return { lon, lat, distanceKm, elongation, illumination };
}

const PHASES118 = [
  { key: "new", zh: "新月", en: "New Moon" },
  { key: "waxing_crescent", zh: "峨眉月", en: "Waxing Crescent" },
  { key: "first_quarter", zh: "上弦月", en: "First Quarter" },
  { key: "waxing_gibbous", zh: "盈凸月", en: "Waxing Gibbous" },
  { key: "full", zh: "满月", en: "Full Moon" },
  { key: "waning_gibbous", zh: "亏凸月", en: "Waning Gibbous" },
  { key: "last_quarter", zh: "下弦月", en: "Last Quarter" },
  { key: "waning_crescent", zh: "残月", en: "Waning Crescent" },
] as const;

/**
 * Phase name: principal names （新月/上弦/满月/下弦） only within ±10°
 * of the exact elongation (about ±20 hours), so the day after full
 * moon reads 亏凸月 like published calendars, not 满月 for a week;
 * crescent/gibbous fill the quadrants between.
 */
export function phaseName118(elongation: number): { key: string; zh: string; en: string } {
  const e = norm360(elongation);
  for (const [at, idx] of [[0, 0], [90, 2], [180, 4], [270, 6]] as const) {
    const dist = Math.abs(((e - at + 540) % 360) - 180);
    if (dist <= 10) return PHASES118[idx]!;
  }
  if (e < 90) return PHASES118[1]!;
  if (e < 180) return PHASES118[3]!;
  if (e < 270) return PHASES118[5]!;
  return PHASES118[7]!;
}

const PRINCIPAL118 = [
  { key: "new", zh: "新月", en: "New Moon", at: 0 },
  { key: "first_quarter", zh: "上弦月", en: "First Quarter", at: 90 },
  { key: "full", zh: "满月", en: "Full Moon", at: 180 },
  { key: "last_quarter", zh: "下弦月", en: "Last Quarter", at: 270 },
] as const;

/**
 * Next instant strictly after ms when elongation crosses a multiple of
 * 90° (optionally only the given principal phase). Elongation grows
 * ~12.2°/day monotonically, so a 6-hour scan + bisection is exact for
 * this model.
 */
export function nextPrincipal118(
  ms: number, onlyKey?: string,
): { key: string; zh: string; en: string; ms: number } {
  let t = ms;
  let prev = moonPos118(t).elongation;
  let cum = prev; // unwrapped elongation
  for (let guard = 0; guard < 400; guard++) {
    const t2 = t + 6 * 3600000;
    const e2 = moonPos118(t2).elongation;
    const cum2 = cum + norm360(e2 - prev);
    // first 90° multiple strictly above cum, inside (cum, cum2]?
    let target = (Math.floor(cum / 90) + 1) * 90;
    if (target <= cum + 1e-9) target += 90;
    if (target <= cum2) {
      const principal = PRINCIPAL118[(target / 90) % 4]!;
      if (!onlyKey || principal.key === onlyKey) {
        let lo = t, hi = t2;
        for (let i = 0; i < 50; i++) {
          const mid = (lo + hi) / 2;
          const em = cum + norm360(moonPos118(mid).elongation - prev);
          if (em < target) lo = mid; else hi = mid;
        }
        return { key: principal.key, zh: principal.zh, en: principal.en, ms: (lo + hi) / 2 };
      }
      // not the wanted phase: jump past this crossing and keep scanning
      t = t2; prev = e2; cum = cum2;
      continue;
    }
    t = t2; prev = e2; cum = cum2;
  }
  throw new Error("nextPrincipal118 scan exhausted");
}

/** Instant of the most recent new moon at or before ms (for moon age). */
export function prevNew118(ms: number): number {
  // nextPrincipal from 32 days back lands on the first new after that;
  // walk forward until the following new would pass ms.
  let cursor = ms - 32 * 86400000;
  let last = nextPrincipal118(cursor, "new").ms;
  while (last <= ms) {
    const nxt = nextPrincipal118(last + 3600000, "new").ms;
    if (nxt > ms) break;
    last = nxt;
  }
  return last;
}

/* ---------- moonrise / moonset / transit ---------- */

function moonAlt118(ms: number, lat: number, lon: number): { alt: number; distanceKm: number } {
  const p = moonPos118(ms);
  const jd = ms / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const eps = (23.4392911 - 0.0000004 * (jd - 2451545)) * RAD;
  const lam = p.lon * RAD, beta = p.lat * RAD;
  const x = Math.cos(lam) * Math.cos(beta);
  const y = Math.sin(lam) * Math.cos(beta) * Math.cos(eps) - Math.sin(beta) * Math.sin(eps);
  const z = Math.sin(lam) * Math.cos(beta) * Math.sin(eps) + Math.sin(beta) * Math.cos(eps);
  const ra = norm360(Math.atan2(y, x) / RAD);
  const dec = Math.asin(z) / RAD;
  const gmst = norm360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T);
  let H = norm360(gmst + lon - ra);
  if (H > 180) H -= 360;
  const alt = Math.asin(
    Math.sin(lat * RAD) * Math.sin(dec * RAD)
    + Math.cos(lat * RAD) * Math.cos(dec * RAD) * Math.cos(H * RAD)) / RAD;
  return { alt, distanceKm: p.distanceKm };
}

/** Upper-limb rise/set altitude: 0.7275*parallax - 34' refraction. */
function horizonAlt118(distanceKm: number): number {
  const parallax = Math.asin(6378.14 / distanceKm) / RAD;
  return 0.7275 * parallax - 34 / 60;
}

export interface MoonDay118 {
  date: string; weekday: string;
  phaseKey: string; phaseZh: string; phaseEn: string;
  illuminationPct: number; ageDays: number;
  distanceKm: number; angularDiameterArcmin: number;
  moonrise: string[]; moonset: string[];
  transit?: string; transitAltitude?: number;
  notes: string[];
}

/** All moon quantities for one place on one local civil date. */
export function moonDay118(place: Place117, date: string): MoonDay118 {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const weekday = WEEKDAY118[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]!;
  // Local midnight as a UTC instant (offset at that instant, refined once).
  let startMs = Date.UTC(y, mo - 1, d) - offsetMin118(Date.UTC(y, mo - 1, d, 12), place.tz) * 60000;
  startMs = Date.UTC(y, mo - 1, d) - offsetMin118(startMs, place.tz) * 60000;
  const noonMs = startMs + 12 * 3600000;
  const pos = moonPos118(noonMs);
  const phase = phaseName118(pos.elongation);
  const notes: string[] = [];

  // Scan the local day at 5-minute steps for horizon crossings + transit.
  const stepMs = 5 * 60000;
  const samples: { ms: number; v: number; alt: number }[] = [];
  for (let i = 0; i <= 288; i++) {
    const ms = startMs + i * stepMs;
    const { alt, distanceKm } = moonAlt118(ms, place.lat, place.lon);
    samples.push({ ms, v: alt - horizonAlt118(distanceKm), alt });
  }
  const moonrise: string[] = [];
  const moonset: string[] = [];
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!, b = samples[i]!;
    if ((a.v < 0) === (b.v < 0) || a.v === 0) continue;
    let lo = a.ms, hi = b.ms;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      const { alt, distanceKm } = moonAlt118(mid, place.lat, place.lon);
      const v = alt - horizonAlt118(distanceKm);
      if ((v < 0) === (a.v < 0)) lo = mid; else hi = mid;
    }
    const clock = localClock118((lo + hi) / 2, place.tz).clock;
    (a.v < 0 ? moonrise : moonset).push(clock);
  }
  let transit: string | undefined;
  let transitAltitude: number | undefined;
  const peak = samples.reduce((m, s) => (s.alt > m.alt ? s : m), samples[0]!);
  if (peak.v > 0) {
    // Parabolic refinement around the peak sample.
    const i = samples.indexOf(peak);
    let peakMs = peak.ms;
    if (i > 0 && i < samples.length - 1) {
      const y0 = samples[i - 1]!.alt, y1 = peak.alt, y2 = samples[i + 1]!.alt;
      const denom = y0 - 2 * y1 + y2;
      if (denom !== 0) peakMs = peak.ms + (0.5 * (y0 - y2) / denom) * stepMs;
    }
    transit = localClock118(peakMs, place.tz).clock;
    transitAltitude = Math.round(moonAlt118(peakMs, place.lat, place.lon).alt * 10) / 10;
  }
  if (!moonrise.length && !moonset.length) {
    notes.push(peak.v > 0
      ? "月亮今天整日不落（高纬地区会出现），没有月出月落"
      : "月亮今天整日不升（高纬地区会出现），没有月出月落");
  } else {
    if (!moonrise.length)
      notes.push("今天没有月出（月出时刻每天推迟约 50 分钟，今天跳过了这一天），只有月落");
    if (!moonset.length)
      notes.push("今天没有月落（月落时刻每天推迟约 50 分钟，今天跳过了这一天），只有月出");
  }
  if (pos.distanceKm < 360000)
    notes.push(`地心距约 ${Math.round(pos.distanceKm / 1000)} 万公里，接近近地点，月面看起来偏大`);
  else if (pos.distanceKm > 400000)
    notes.push(`地心距约 ${Math.round(pos.distanceKm / 1000)} 万公里，接近远地点，月面看起来偏小`);

  return {
    date, weekday,
    phaseKey: phase.key, phaseZh: phase.zh, phaseEn: phase.en,
    illuminationPct: Math.round(pos.illumination * 1000) / 10,
    ageDays: Math.round(((noonMs - prevNew118(noonMs)) / 86400000) * 10) / 10,
    distanceKm: Math.round(pos.distanceKm),
    angularDiameterArcmin: Math.round((2 * Math.asin(1737.4 / pos.distanceKm) / RAD) * 60 * 10) / 10,
    moonrise, moonset,
    ...(transit !== undefined ? { transit } : {}),
    ...(transitAltitude !== undefined ? { transitAltitude } : {}),
    notes,
  };
}

/* ---------- tool registration ---------- */

const SPEC118: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation"],
  place: ["place", "city", "location", "name"],
  lat: ["lat", "latitude"],
  lon: ["lon", "lng", "longitude"],
  timeZone: ["timeZone", "timezone", "zone", "tz"],
  date: ["date", "day", "startDate"],
  days: ["days", "dayCount"],
  phase: ["phase", "phaseName"],
  count: ["count", "n"],
};
const OP118: Record<string, string> = {
  day: "day", today: "day", moon: "day", phase: "day",
  "月相": "day", "月出月落": "day", "月出": "day", "月落": "day", "今天月亮": "day",
  range: "range", trend: "range", calendar: "range",
  "多日": "range", "趋势": "range", "月历": "range",
  next: "next", upcoming: "next",
  "下次": "next", "下一次": "next", "接下来": "next", "下次满月": "next",
};
const PHASE_ALIAS118: Record<string, string> = {
  new: "new", new_moon: "new", "新月": "new", "朔": "new",
  first_quarter: "first_quarter", "上弦": "first_quarter", "上弦月": "first_quarter",
  full: "full", full_moon: "full", "满月": "full", "望": "full",
  last_quarter: "last_quarter", "下弦": "last_quarter", "下弦月": "last_quarter",
};

export function registerCapability118Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const moonTimes: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC118, "moon_times");
    const field = (name: string): unknown => toolSpecField(a, SPEC118, name, "moon_times", "json");
    const presentFields = Object.keys(SPEC118).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    const op = opRaw === undefined ? "day"
      : typeof opRaw === "string" ? OP118[opRaw.trim()] ?? OP118[opRaw.trim().toLowerCase()] : undefined;
    if (!op) bad(`op must be day, range, or next, got "${String(opRaw).slice(0, 40)}"`);
    const onlyFields = (names: string[]): void => toolOnlyFields(presentFields, names, `op=${op}`, "op");
    const numField = (name: string, lo: number, hi: number): number | undefined =>
      numField117(field, name, lo, hi);
    const { intField } = toolIntBoolFields(field, "moon_times", op);
    const readTz = (): string | undefined => readTz117(field);
    const readPlace = (): { place: Place117; note: string } =>
      readPlace117(field, { moonHint: true });
    const readDate = (place: Place117): { date: string; note: string } =>
      readDate117(field, () => place.label, () => localClock118(Date.now(), place.tz).date);
    const footer = (place: Place117): string =>
      `（${place.source === "city"
        ? `按${place.label}市中心坐标 ${place.lat}, ${place.lon} 计算`
        : `按坐标 ${place.lat}, ${place.lon} 计算`}；月出月落与相位时刻约 ±5 分钟，海拔与地形遮挡未计；照亮比例与月龄按当地正午计；时区 ${place.tz}）`;
    const dayLine = (r: MoonDay118): string => {
      const rise = r.moonrise.length ? `月出 ${r.moonrise.join("、")}` : "无月出";
      const set = r.moonset.length ? `月落 ${r.moonset.join("、")}` : "无月落";
      const transit = r.transit ? `，最高 ${r.transit}（高度 ${r.transitAltitude}°）` : "";
      return `${r.phaseZh}（${r.phaseEn}），照亮 ${r.illuminationPct}%，月龄 ${r.ageDays} 天；${rise}，${set}${transit}`;
    };

    if (op === "day") {
      onlyFields(["place", "lat", "lon", "timeZone", "date"]);
      const { place, note } = readPlace();
      const { date, note: dateNote } = readDate(place);
      const r = moonDay118(place, date);
      // Next principal phase after local noon of that date.
      const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
      const noonMs = Date.UTC(y, mo - 1, d, 12) - offsetMin118(Date.UTC(y, mo - 1, d, 12), place.tz) * 60000;
      const nxt = nextPrincipal118(noonMs);
      const nxtLocal = localClock118(nxt.ms, place.tz);
      const lines: string[] = [
        `${place.label} ${date}（${r.weekday}）月亮${note}${dateNote}：`,
        dayLine(r),
        `地心距约 ${r.distanceKm.toLocaleString("en-US")} 公里，视直径约 ${r.angularDiameterArcmin} 角分`,
        `下一次${nxt.zh}：${nxtLocal.date} ${nxtLocal.clock}（${place.tz}）`,
      ];
      for (const n of r.notes) lines.push(`注意：${n}`);
      lines.push(footer(place));
      return {
        text: lines.join("\n"),
        details: {
          op, place: place.label, lat: place.lat, lon: place.lon, timeZone: place.tz,
          ...r, nextPrincipal: { key: nxt.key, zh: nxt.zh, date: nxtLocal.date, clock: nxtLocal.clock },
        },
      };
    }

    if (op === "range") {
      onlyFields(["place", "lat", "lon", "timeZone", "date", "days"]);
      const { place, note } = readPlace();
      const { date, note: dateNote } = readDate(place);
      const days = intField("days", 1, 31, 7);
      const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
      const rows: MoonDay118[] = [];
      for (let i = 0; i < days; i++) {
        const dt = new Date(Date.UTC(y, mo - 1, d + i));
        const ds = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
        if (dt.getUTCFullYear() > 2100)
          bad(`range runs past 2100 (${ds}) — start earlier or use fewer days (nothing was done)`);
        rows.push(moonDay118(place, ds));
      }
      const lines = rows.map((r) =>
        `${r.date} ${r.weekday}：${r.phaseZh}，照亮 ${r.illuminationPct}%，月出 ${r.moonrise.join("、") || "—"}，月落 ${r.moonset.join("、") || "—"}`);
      const first = rows[0]!, last = rows[rows.length - 1]!;
      const peakRow = rows.reduce((m, r) => (r.illuminationPct > m.illuminationPct ? r : m), first);
      const trend = rows.length >= 2
        ? `\n照亮比例 ${first.illuminationPct}% → ${last.illuminationPct}%（${last.illuminationPct >= first.illuminationPct ? "渐盈" : "渐亏"}）；期间最圆 ${peakRow.date}（${peakRow.illuminationPct}%）`
        : "";
      return {
        text: `${place.label} ${date} 起 ${days} 天月亮${note}${dateNote}：\n${lines.join("\n")}${trend}\n${footer(place)}`,
        details: { op, place: place.label, timeZone: place.tz, startDate: date, days, rows },
      };
    }

    // next
    onlyFields(["place", "lat", "lon", "timeZone", "date", "phase", "count"]);
    const { place, note } = readPlace();
    const { date, note: dateNote } = readDate(place);
    const phaseRaw = field("phase");
    let onlyKey: string | undefined;
    if (phaseRaw !== undefined) {
      if (typeof phaseRaw !== "string" || !phaseRaw.trim())
        bad("phase must be new, first_quarter, full, or last_quarter （新月/上弦/满月/下弦）");
      onlyKey = PHASE_ALIAS118[(phaseRaw as string).trim()]
        ?? PHASE_ALIAS118[(phaseRaw as string).trim().toLowerCase().replace(/[\s-]+/g, "_")];
      if (!onlyKey)
        bad(`phase "${String(phaseRaw).slice(0, 40)}" is not a principal phase — use new/first_quarter/full/last_quarter （新月/上弦/满月/下弦） (nothing was done)`);
    }
    const count = intField("count", 1, 8, onlyKey ? 1 : 4);
    const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
    // Search from local midnight of the given date.
    let cursor = Date.UTC(y, mo - 1, d) - offsetMin118(Date.UTC(y, mo - 1, d, 12), place.tz) * 60000;
    const events: { key: string; zh: string; en: string; date: string; clock: string }[] = [];
    for (let i = 0; i < count; i++) {
      const ev = nextPrincipal118(cursor, onlyKey);
      const local = localClock118(ev.ms, place.tz);
      events.push({ key: ev.key, zh: ev.zh, en: ev.en, date: local.date, clock: local.clock });
      cursor = ev.ms + 3600000;
    }
    const lines = events.map((e) => `${e.zh}（${e.en}）：${e.date} ${e.clock}`);
    return {
      text: `${date} 起${onlyKey ? `下 ${count} 次${events[0]!.zh}` : `接下来 ${count} 个主要月相`}（${place.label}，${place.tz}）${note}${dateNote}：\n${lines.join("\n")}\n（相位时刻约 ±5 分钟；同一时刻全球相同，只是各地钟点不同）`,
      details: { op, place: place.label, timeZone: place.tz, fromDate: date, events },
    };
  };

  registry.register({
    name: "moon_times",
    description: "Moon phase, illumination, moon age, moonrise/moonset and next full/new moon for a place and date — never estimate these from memory （月相 满月 新月 上弦 下弦 月出 月落 照亮 月龄）. op=day (default) place （上海/伦敦/London, same built-in cities as sun_times) or lat+lon (+timeZone) + date (default today there) -> phase name, illuminated %, moon age in days, moonrise/moonset/transit that local day (a day with no moonrise or no moonset is said plainly), distance, next principal phase. op=range place + date + days (1-31) -> day-by-day phase/illumination/moonrise table. op=next date + optional phase (new/first_quarter/full/last_quarter) + count (1-8) -> next principal-phase instants in local time. Times about ±5 minutes, city-centre coordinates, elevation/horizon not counted; lat/lon without timeZone is shown in UTC and said so. For sunrise/sunset use sun_times; for the lunar calendar date use date_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC118).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "day (default), range, or next",
            place: "built-in city name, Chinese or English （上海 / London); or use lat+lon",
            lat: "latitude -90 to 90 (with lon, instead of place)",
            lon: "longitude -180 to 180, east positive (with lat)",
            timeZone: "IANA zone or UTC+08:00; overrides the city zone, required for local times with lat/lon",
            date: "local date YYYY-MM-DD at the place (default today there)",
            days: "how many days 1-31 (op=range, default 7)",
            phase: "principal phase filter for op=next: new, first_quarter, full, last_quarter",
            count: "how many events 1-8 (op=next)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, moonTimes);
}
