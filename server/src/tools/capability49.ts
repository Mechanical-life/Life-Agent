// loopcont49 capability batch (G1+G2+G9, REPORT49-capability):
// calendar_ics / pdf_ops / weather — deterministic tools, zero new
// dependencies, no platform cost, no OAuth.
// - calendar_ics: self-written RFC5545 subset (VEVENT, DTSTART/DTEND/
//   DUE, RRULE DAILY/WEEKLY+BYDAY/MONTHLY/YEARLY + INTERVAL/COUNT/
//   UNTIL, EXDATE, all-day DATE, UTC Z, TZID via Intl, floating in
//   the user's zone with a warning). Import is preview-first:
//   external calendar data never lands silently — action=import
//   requires confirm=true after the user saw the candidate list.
//   Export writes reminders+todos to a workspace .ics any calendar
//   app can import. Unsupported RRULE parts surface in warnings.
// - pdf_ops: merge/extract/rotate/split via the sandbox python +
//   pypdf already provisioned for read_pdf (BSD-3-Clause). Sources
//   are never overwritten; missing pypdf = honest module-missing.
// - weather: Open-Meteo public API (data CC BY 4.0, attributed in
//   every reply; no server code copied, no key). Deterministic
//   geocode + forecast so weak models never hand-build URLs.
// loop50-D hardening (REPORT50-capability-D, real-file closure):
// calendar_ics gains RECURRENCE-ID overrides, VTODO, DURATION,
// MONTHLY/YEARLY BYDAY-ordinal + BYMONTHDAY/BYMONTH, wall-clock
// expansion in the event zone (DST-safe), all-day 09:00 local
// reminders, import dedupe and never-overwrite export. pdf_ops:
// split never overwrites -pN files (prechecked, partial rollback),
// rotate keeps unselected pages, merge+pages is an explicit error
// instead of a silent ignore, empty-password PDFs open, outputs
// are written atomically, weak-model arg shapes are coerced.
// loop73-cap hardening (REPORT73-cap, zero-cost): pdf pages as an
// array joins instead of being silently ignored (merge+pages array
// now refuses like the string form; bool/object pages and garbage
// rotateDeg refuse instead of defaulting to all-pages/90). ICS:
// impossible dates (Feb 30, month 13, hour 25) no longer roll over
// silently, RDATE extra occurrences are honoured, Apple group
// prefixes (item1.DTSTART) and quoted TZID params parse, invalid
// DTSTART/RRULE values and start-less events surface as warnings,
// STATUS/BEGIN/RRULE case is normalised. calendar/weather numeric
// string args coerce, garbage refuses instead of silently
// defaulting; a lone latitude/longitude refuses; import/preview
// truncation past 200 is stated, preview times show the user zone.
// loop76-cap hardening (REPORT76-cap, zero-cost): Feb 2-28 in
// non-leap years was rejected as an invalid date (validYmd leap
// rollover); VTIMEZONE custom zones (Outlook "Customized Time
// Zone") resolve via their STANDARD/DAYLIGHT observances instead
// of silent UTC; RRULE BYSETPOS/BYHOUR/BYMINUTE/BYSECOND/
// BYYEARDAY/BYWEEKNO, HOURLY/MINUTELY/SECONDLY, EXRULE and
// RANGE=THISANDFUTURE expand; MONTHLY/YEARLY BYDAY+BYMONTHDAY is
// the RFC intersection (Friday the 13th), WEEKLY honours
// BYMONTH/BYMONTHDAY limits; RDATE PERIOD, lowercase t/z and
// fractional seconds parse; text unescape is single-pass and
// export cannot inject lines via UID/RRULE/CR. pdf pages odd/even,
// leading zeros, op aliases and object-shaped inputs coerce.
// weather gains next-24h hourly + air quality (same free
// Open-Meteo family, AQ failure never fails the weather), WMO
// 56/57/97, wind direction/pressure, place-as-coordinates.
// loop80-cap hardening (REPORT80-cap, zero-cost): RRULE WKST anchors
// WEEKLY INTERVAL phase (was silently Sunday), floating UNTIL is read
// in the event zone (was Asia/Shanghai), RANGE=THISANDPRIOR cuts the
// master series (was single-occurrence), candidate dedupe keeps
// distinct same-time/same-title events in different places; calendar
// stated-but-ignored params refuse and export output coerces ".ics".
// pdf pages gain first / last-N (last-1 used to mean the whole file
// reversed), rotateDeg on non-rotate refuses, JSON-string inputs and
// {page} coerce, split keeps source metadata. weather gains units
// (fahrenheit/imperial) + airQuality toggle, wind direction is
// normalised, hourly without a current time is not labelled "next".
// loop84-cap hardening (REPORT84-cap, zero-cost): DTSTART is the
// first recurrence instance even when it does not match the RRULE
// pattern (it used to vanish, COUNT included); truncated/nested
// VEVENTs are kept with a warning instead of silently dropped;
// duplicate RECURRENCE-ID overrides resolve by SEQUENCE (a newer
// cancellation beats an older move); ORGANIZER/URL/VALARM trigger
// survive preview/import; UTF-16/32 .ics files decode; import
// dedupe is location-aware (two same-title rooms both import);
// preview marks past events instead of calling them upcoming.
// pdf pages gain last-N/first+N range endpoints ("1-last-1" used
// to mean the whole file / refuse), rotateDeg=0 is a no-op, and
// stated-but-ignored args (password, per-input pages, weather
// date/language, calendar calendarId) refuse by name on all three
// tools. weather: coords-only calls no longer claim a label was
// given, null/empty API values no longer read as clear/0/from-N,
// and place labels cannot inject fake lines.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { SandboxError, type NetworkMode, type SandboxBackend } from "../sandbox/runner.js";
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolCallContext, type ToolExecutor } from "./types.js";
import { personalUserKey, type PersonalStore } from "./personal.js";
import { DEFAULT_CALENDAR_ICS_DAYS307, DEFAULT_TIME_ZONE307 } from "./defaults307.js"; /* loop307 P1-10 */

/* ---------------- ICS core (pure) ---------------- */

const DAY = 86400000;
export const escIcsText = (s: unknown): string =>
  /* loop76: a lone CR used to survive into the export and split lines. */
  String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
export const unescIcsText = (s: unknown): string =>
  /* loop76: single pass — "\\n" (escaped backslash + n) is literal
     backslash-n, not a newline; the old two-pass replace ate it. */
  String(s ?? "").replace(/\\(n|N|;|,|\\)/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));
export function foldIcsLine(line: string): string {
  const out: string[] = []; let cur = "";
  for (const ch of line) {
    const lim = out.length ? 74 : 75;
    if (Buffer.byteLength(cur + ch) > lim) { out.push(cur); cur = " " + ch; } else cur += ch;
  }
  out.push(cur); return out.join("\r\n");
}
const pad2 = (n: number) => String(n).padStart(2, "0");
export const fmtIcsUtc = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
};
const fmtIcsDate = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}`;
};

function tzOffsetMs49(tz: string, utcMs: number): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = Object.fromEntries(dtf.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour! % 24, +p.minute!, +p.second!);
  return asUtc - utcMs;
}
export function zonedToUtc49(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
  let guess = Date.UTC(y, mo - 1, d, h, mi, s);
  for (let i = 0; i < 3; i++) {
    const next = Date.UTC(y, mo - 1, d, h, mi, s) - tzOffsetMs49(tz, guess);
    if (next === guess) break;
    guess = next;
  }
  return guess;
}

export interface IcsDate49 { ms: number; allDay: boolean; floating?: boolean; badTz?: string; tz?: string; tzDef?: IcsZone76 }
/* loop73-test: Outlook Windows zone names -> IANA (was silent UTC). */
const WIN_TZ73: Record<string, string> = {
  "Eastern Standard Time": "America/New_York", "Central Standard Time": "America/Chicago",
  "Mountain Standard Time": "America/Denver", "Pacific Standard Time": "America/Los_Angeles",
  "GMT Standard Time": "Europe/London", "W. Europe Standard Time": "Europe/Berlin",
  "Russian Standard Time": "Europe/Moscow", "China Standard Time": "Asia/Shanghai",
  "Taipei Standard Time": "Asia/Taipei", "Hong Kong Standard Time": "Asia/Hong_Kong",
  "Singapore Standard Time": "Asia/Singapore", "Tokyo Standard Time": "Asia/Tokyo",
  "Korea Standard Time": "Asia/Seoul", "India Standard Time": "Asia/Kolkata",
  "AUS Eastern Standard Time": "Australia/Sydney", "New Zealand Standard Time": "Pacific/Auckland",
  /* loop76: more Outlook/Windows zone names that used to fall to UTC. */
  "Greenwich Standard Time": "Atlantic/Reykjavik", "UTC": "UTC",
  "Central Europe Standard Time": "Europe/Budapest", "Central European Standard Time": "Europe/Warsaw",
  "Romance Standard Time": "Europe/Paris", "E. Europe Standard Time": "Europe/Chisinau",
  "South Africa Standard Time": "Africa/Johannesburg", "Egypt Standard Time": "Africa/Cairo",
  "Arab Standard Time": "Asia/Riyadh", "Arabic Standard Time": "Asia/Baghdad",
  "Turkey Standard Time": "Europe/Istanbul", "Israel Standard Time": "Asia/Jerusalem",
  "Jordan Standard Time": "Asia/Amman", "Syria Standard Time": "Asia/Damascus",
  "Iran Standard Time": "Asia/Tehran", "Azerbaijan Standard Time": "Asia/Baku",
  "Georgian Standard Time": "Asia/Tbilisi", "Afghanistan Standard Time": "Asia/Kabul",
  "West Asia Standard Time": "Asia/Tashkent", "Central Asia Standard Time": "Asia/Almaty",
  "Bangladesh Standard Time": "Asia/Dhaka", "Myanmar Standard Time": "Asia/Yangon",
  "SE Asia Standard Time": "Asia/Bangkok", "N. Central Asia Standard Time": "Asia/Novosibirsk",
  "North Asia Standard Time": "Asia/Krasnoyarsk", "North Asia East Standard Time": "Asia/Irkutsk",
  "Yakutsk Standard Time": "Asia/Yakutsk", "Vladivostok Standard Time": "Asia/Vladivostok",
  "Magadan Standard Time": "Asia/Magadan", "Kamchatka Standard Time": "Asia/Kamchatka",
  "Nepal Standard Time": "Asia/Kathmandu", "Sri Lanka Standard Time": "Asia/Colombo",
  "Pakistan Standard Time": "Asia/Karachi", "Ulaanbaatar Standard Time": "Asia/Ulaanbaatar",
  "W. Australia Standard Time": "Australia/Perth", "AUS Central Standard Time": "Australia/Darwin",
  "Cen. Australia Standard Time": "Australia/Adelaide", "E. Australia Standard Time": "Australia/Brisbane",
  "Tasmania Standard Time": "Australia/Hobart", "Fiji Standard Time": "Pacific/Fiji",
  "Tonga Standard Time": "Pacific/Tongatapu", "Samoa Standard Time": "Pacific/Apia",
  "Hawaiian Standard Time": "Pacific/Honolulu", "Alaskan Standard Time": "America/Anchorage",
  "US Mountain Standard Time": "America/Phoenix", "Canada Central Standard Time": "America/Regina",
  "US Eastern Standard Time": "America/Indiana/Indianapolis", "Atlantic Standard Time": "America/Halifax",
  "SA Pacific Standard Time": "America/Bogota", "SA Western Standard Time": "America/La_Paz",
  "SA Eastern Standard Time": "America/Cayenne", "E. South America Standard Time": "America/Sao_Paulo",
  "Argentina Standard Time": "America/Argentina/Buenos_Aires", "Chile Standard Time": "America/Santiago",
  "Azores Standard Time": "Atlantic/Azores", "Cape Verde Standard Time": "Atlantic/Cape_Verde",
  "Morocco Standard Time": "Africa/Casablanca", "Namibia Standard Time": "Africa/Windhoek",
  "W. Central Africa Standard Time": "Africa/Lagos", "E. Africa Standard Time": "Africa/Nairobi",
  "Mauritius Standard Time": "Indian/Mauritius", "Belarus Standard Time": "Europe/Minsk",
  "Kaliningrad Standard Time": "Europe/Kaliningrad", "Customized Time Zone": "",
};
const utcMs73 = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number => {
  const dt = new Date(Date.UTC(2000, mo - 1, d, h, mi, s));
  dt.setUTCFullYear(y); /* Date.UTC maps years 0-99 onto 1900-1999 */
  return dt.getTime();
};
const validYmd73 = (y: number, mo: number, d: number): boolean => {
  /* loop76: the old form built Feb 29 of leap year 2000 then
     setUTCFullYear rolled it to Mar 1, so Feb 2-28 of every
     non-leap year was rejected as an invalid date. */
  if (mo < 1 || mo > 12 || d < 1) return false;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]!;
};
export function parseIcsDate49(
  value: string, params: Record<string, string> = {}, defaultTz: string = DEFAULT_TIME_ZONE307,
  zones76?: Map<string, IcsZone76>,
): IcsDate49 | null {
  const v = value.trim();
  let m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    if (!validYmd73(+m[1]!, +m[2]!, +m[3]!)) return null; /* Feb 30 must not roll into March */
    return { ms: utcMs73(+m[1]!, +m[2]!, +m[3]!), allDay: true };
  }
  /* loop76: lowercase t/z, fractional seconds and HHMM (no seconds)
     appear in real exports and used to drop the whole event. */
  m = v.match(/^(\d{4})(\d{2})(\d{2})[Tt](\d{2})(\d{2})(?:(\d{2})(?:\.\d+)?)?([Zz])?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, sRaw, z] = m;
  const s = sRaw ?? "00";
  if (!validYmd73(+y!, +mo!, +d!) || +h! > 23 || +mi! > 59 || +s > 59) return null;
  if (z) return { ms: utcMs73(+y!, +mo!, +d!, +h!, +mi!, +s), allDay: false };
  const rawTz73 = (params.TZID || defaultTz).replace(/^"|"$/g, "").replace(/^\//, ""); /* loop76: /America/New_York */
  const tz = WIN_TZ73[rawTz73] || rawTz73;
  const zoneDef = zones76?.get(rawTz73) ?? zones76?.get(rawTz73.toLowerCase()) ?? zones76?.get(tz);
  if (zoneDef)
    return { ms: wallInZone76(+y!, +mo!, +d!, +h!, +mi!, +s, zoneDef), allDay: false,
      floating: !params.TZID, tz: rawTz73, tzDef: zoneDef };
  try {
    return { ms: zonedToUtc49(+y!, +mo!, +d!, +h!, +mi!, +s, tz), allDay: false, floating: !params.TZID, tz };
  } catch {
    return { ms: utcMs73(+y!, +mo!, +d!, +h!, +mi!, +s), allDay: false, badTz: rawTz73 };
  }
}

export interface IcsEvent49 {
  uid?: string; title?: string; description?: string; location?: string;
  startMs?: number; endMs?: number; allDay?: boolean; status?: string;
  rrule?: string; rruleParts?: Record<string, string>; exdates: number[];
  occurrence?: boolean;
  /* loop50-D: VTODO kind, edited-occurrence override identity, event
     zone for wall-clock expansion, DURATION-derived length. */
  kind?: string; recurrenceIdMs?: number; tz?: string; durationMs?: number;
  dueMs?: number; percentComplete?: number;
  /* loop73: RDATE extra occurrences (recurrence set = RRULE + RDATE - EXDATE). */
  rdates?: { ms: number; allDay: boolean; endMs?: number }[];
  exdateDays?: string[]; /* loop73-test: DATE-form EXDATE days */
  /* loop76: VTIMEZONE observances, EXRULE exclusion, RANGE override. */
  tzDef?: IcsZone76; exrruleParts?: Record<string, string>; rangeFuture?: boolean;
  rangePrior?: boolean; /* loop80: RANGE=THISANDPRIOR */
  /* loop84: SEQUENCE resolves duplicate overrides; ORGANIZER/URL/
     VALARM trigger used to be dropped on the floor. */
  sequence?: number; organizer?: string; url?: string;
  alarmOffsetMs?: number; alarmAtMs?: number; alarmRelatedEnd?: boolean;
}

/* ISO-8601 duration subset used by ICS DURATION: PnW, PnDTnHnMnS. */
export function parseIcsDuration72(value: string): number | null {
  const m = String(value).trim().match(/^([+-])?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/i);
  if (!m) return null;
  const [, sign, w, d, h, mi, s] = m;
  if (w == null && d == null && h == null && mi == null && s == null) return null;
  const ms = ((+(w ?? 0) * 7 + +(d ?? 0)) * 86400 + +(h ?? 0) * 3600 + +(mi ?? 0) * 60 + +(s ?? 0)) * 1000;
  return sign === "-" ? -ms : ms;
}
/* loop76: VTIMEZONE observances. Outlook/Google emit custom TZIDs
   ("Customized Time Zone", "/softwarestudio.org/...") whose meaning
   lives only in the VTIMEZONE block; treating them as UTC shifted
   every event by the zone offset. An observance says: from this
   wall-clock start (in TZOFFSETFROM) the offset becomes
   TZOFFSETTO, recurring yearly per its RRULE/RDATEs. */
export interface IcsObservance76 {
  offsetFromMs: number; offsetToMs: number;
  startWallMs: number; /* DTSTART wall clock encoded as UTC ms */
  rruleParts?: Record<string, string>; rdateWallMs?: number[];
}
export interface IcsZone76 { tzid: string; observances: IcsObservance76[] }
interface IcsLine76 { name: string; params: Record<string, string>; value: string }
/* Split a content line on ':' and ';' outside quoted param values. */
function parseIcsLine76(line: string): IcsLine76 | null {
  let q = false, colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === '"') q = !q;
    else if (c === ":" && !q) { colon = i; break; }
  }
  if (colon < 0) return null;
  const namePart = line.slice(0, colon), value = line.slice(colon + 1);
  const segs: string[] = []; let cur = ""; q = false;
  for (let i = 0; i < namePart.length; i++) {
    const c = namePart[i]!;
    if (c === '"') q = !q;
    if (c === ";" && !q) { segs.push(cur); cur = ""; continue; }
    cur += c;
  }
  segs.push(cur);
  const name = segs[0]!.split(".").pop()!.toUpperCase(); /* Apple group prefix */
  const params: Record<string, string> = {};
  for (const s of segs.slice(1)) {
    const eq = s.indexOf("="); if (eq < 0) continue;
    params[s.slice(0, eq).toUpperCase()] = s.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name, params, value };
}
export function parseRruleParts76(value: string): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const seg of value.split(";")) {
    const eq = seg.indexOf("="); if (eq < 0) continue;
    const k = seg.slice(0, eq).trim().toUpperCase();
    let v = seg.slice(eq + 1).trim();
    if (["FREQ", "BYDAY", "WKST"].includes(k)) v = v.toUpperCase();
    parts[k] = v;
  }
  return parts;
}
const parseTzOffset76 = (v: string): number | null => {
  const m = v.trim().match(/^([+-])(\d{2})(\d{2})(\d{2})?$/);
  if (!m) return null;
  const ms = ((+m[2]! * 60 + +m[3]!) * 60 + +(m[4] ?? 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
};
const wallMs76 = (v: string): number | null => {
  const m = v.trim().match(/^(\d{4})(\d{2})(\d{2})(?:[Tt](\d{2})(\d{2})(?:(\d{2}))?)?/);
  if (!m || !validYmd73(+m[1]!, +m[2]!, +m[3]!)) return null;
  return utcMs73(+m[1]!, +m[2]!, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
};
function collectZones76(entries: IcsLine76[]): Map<string, IcsZone76> {
  const zones = new Map<string, IcsZone76>();
  let zone: IcsZone76 | null = null, obs: IcsObservance76 | null = null;
  for (const { name, value } of entries) {
    const comp = value.trim().toUpperCase();
    if (name === "BEGIN" && comp === "VTIMEZONE") zone = { tzid: "", observances: [] };
    else if (name === "END" && comp === "VTIMEZONE") {
      if (zone?.tzid && zone.observances.length) {
        zones.set(zone.tzid, zone); zones.set(zone.tzid.toLowerCase(), zone);
      }
      zone = null; obs = null;
    } else if (!zone) continue;
    else if (name === "BEGIN" && (comp === "STANDARD" || comp === "DAYLIGHT"))
      obs = { offsetFromMs: 0, offsetToMs: 0, startWallMs: 0 };
    else if (name === "END" && (comp === "STANDARD" || comp === "DAYLIGHT")) {
      if (obs && obs.startWallMs) zone.observances.push(obs);
      obs = null;
    } else if (obs) {
      if (name === "DTSTART") obs.startWallMs = wallMs76(value) ?? 0;
      else if (name === "TZOFFSETFROM") obs.offsetFromMs = parseTzOffset76(value) ?? 0;
      else if (name === "TZOFFSETTO") obs.offsetToMs = parseTzOffset76(value) ?? 0;
      else if (name === "RRULE") obs.rruleParts = parseRruleParts76(value);
      else if (name === "RDATE")
        obs.rdateWallMs = value.split(",").map((v) => wallMs76(v)).filter((n): n is number => n != null);
    } else if (name === "TZID") zone.tzid = value.trim().replace(/^"|"$/g, "").replace(/^\//, "");
  }
  return zones;
}
/* Transition instants (UTC) with the offset in effect after each,
   covering roughly [aroundMs-400d, aroundMs+400d]. */
function zoneTransitions76(zone: IcsZone76, aroundMs: number): { utc: number; offsetMs: number; fromMs: number }[] {
  const out: { utc: number; offsetMs: number; fromMs: number }[] = [];
  const targetYear = new Date(aroundMs).getUTCFullYear();
  for (const obs of zone.observances) {
    const starts: number[] = [obs.startWallMs, ...(obs.rdateWallMs ?? [])];
    const p = obs.rruleParts;
    if (p && (p.FREQ ?? "YEARLY") === "YEARLY") {
      const sd = new Date(obs.startWallMs);
      const interval = Math.max(1, parseInt(p.INTERVAL || "1", 10) || 1);
      const count = p.COUNT && /^[1-9]\d*$/.test(p.COUNT) ? parseInt(p.COUNT, 10) : Infinity;
      const until = p.UNTIL ? parseIcsDate49(p.UNTIL)?.ms ?? Infinity : Infinity;
      const months = p.BYMONTH
        ? p.BYMONTH.split(",").map((t) => parseInt(t.trim(), 10)).filter((n) => n >= 1 && n <= 12)
        : [sd.getUTCMonth() + 1];
      let made = 0;
      /* Outlook DTSTARTs sit in 1601; walk from there so COUNT and
         INTERVAL phase stay right, capped well past any real file. */
      for (let y = sd.getUTCFullYear(), guard = 0; y <= targetYear + 1 && guard++ < 700; y += interval) {
        for (const mo of [...months].sort((a, b) => a - b)) {
          for (const d of monthDays72(y, mo, p, sd.getUTCDate())) {
            const wall = utcMs73(y, mo, d, sd.getUTCHours(), sd.getUTCMinutes(), sd.getUTCSeconds());
            if (wall < obs.startWallMs) continue;
            if (made >= count || wall - obs.offsetFromMs > until) break;
            made++;
            if (wall !== obs.startWallMs && !starts.includes(wall)) starts.push(wall);
          }
        }
        if (made >= count) break;
      }
    }
    for (const wall of starts) {
      const utc = wall - obs.offsetFromMs;
      if (utc > aroundMs - 800 * DAY && utc < aroundMs + 800 * DAY)
        out.push({ utc, offsetMs: obs.offsetToMs, fromMs: obs.offsetFromMs });
    }
  }
  return out.sort((a, b) => a.utc - b.utc);
}
export function zoneOffsetAt76(zone: IcsZone76, utcMs: number): number {
  const tr = zoneTransitions76(zone, utcMs);
  let offset: number | null = null;
  for (const t of tr) { if (t.utc <= utcMs) offset = t.offsetMs; else break; }
  if (offset != null) return offset;
  /* Before the first known transition the offset-from of that
     observance was in effect; a fixed-offset zone just uses its to. */
  return tr[0]?.fromMs ?? zone.observances[0]?.offsetToMs ?? 0;
}
export function wallInZone76(
  y: number, mo: number, d: number, h: number, mi: number, s: number, zone: IcsZone76,
): number {
  const wall = utcMs73(y, mo, d, h, mi, s);
  const offsets = [...new Set(zone.observances.flatMap((o) => [o.offsetToMs, o.offsetFromMs]))];
  const valid = offsets.map((o) => wall - o).filter((utc) => zoneOffsetAt76(zone, utc) === wall - utc);
  if (valid.length) return Math.min(...valid); /* ambiguous fall-back hour: first occurrence */
  /* Spring-forward gap: the wall time never happens; shift forward
     by resolving with the pre-gap offset. */
  return wall - zoneOffsetAt76(zone, wall - Math.max(...offsets));
}
export function parseIcs49(text: string, defaultTz: string = DEFAULT_TIME_ZONE307): { events: IcsEvent49[]; warnings: string[] } {
  const warnings: string[] = [];
  const lines = String(text).replace(/^\uFEFF/, "")
    .replace(/\r\n[ \t]/g, "").replace(/[\r\n][ \t]/g, "").split(/\r\n|\r|\n/).filter(Boolean);
  const entries76 = lines.map(parseIcsLine76).filter((x): x is IcsLine76 => x != null);
  const zones76 = collectZones76(entries76); /* loop76: VTIMEZONE defs, wherever they sit */
  const events: IcsEvent49[] = []; let cur: IcsEvent49 | null = null;
  let skip76 = 0; /* VALARM/VTIMEZONE/VJOURNAL blocks: nested props never leak into an event */
  let inAlarm84 = false; /* loop84: VALARM inside an event: capture TRIGGER only */
  const finishCur84 = (): void => {
    if (!cur) return;
    if (cur.kind === "todo" && cur.dueMs != null) { cur.startMs = cur.dueMs; cur.endMs = cur.dueMs; }
    if (cur.endMs == null && cur.startMs != null && cur.durationMs != null)
      cur.endMs = cur.startMs + cur.durationMs;
    if (cur.percentComplete != null && cur.percentComplete >= 100 && !cur.status) cur.status = "COMPLETED";
    if (cur.startMs == null)
      warnings.push(`event "${cur.title ?? cur.uid ?? "untitled"}" has no valid DTSTART/DUE, skipped`);
    else if (cur.endMs != null && cur.endMs < cur.startMs) {
      warnings.push(`event "${cur.title ?? cur.uid ?? "untitled"}" ends before it starts; end clamped to start`);
      cur.endMs = cur.startMs;
    }
    if (cur.recurrenceIdMs != null && !cur.uid)
      warnings.push("RECURRENCE-ID override without UID cannot replace its master occurrence");
    events.push(cur); cur = null; inAlarm84 = false;
  };
  for (const { name, params, value } of entries76) {
    const comp = value.trim().toUpperCase();
    if (skip76) {
      if (name === "BEGIN") skip76++;
      else if (name === "END") skip76--;
      continue;
    }
    if (inAlarm84) {
      if (name === "END" && comp === "VALARM") inAlarm84 = false;
      else if (name === "TRIGGER" && cur) {
        const at84 = parseIcsDate49(value, params, defaultTz, zones76);
        const dur84 = at84 ? null : parseIcsDuration72(value);
        if (at84 && cur.alarmAtMs == null && cur.alarmOffsetMs == null) cur.alarmAtMs = at84.ms;
        else if (dur84 != null && cur.alarmAtMs == null &&
            (cur.alarmOffsetMs == null || dur84 < cur.alarmOffsetMs)) {
          cur.alarmOffsetMs = dur84;
          if ((params.RELATED ?? "").toUpperCase() === "END") cur.alarmRelatedEnd = true;
          else delete cur.alarmRelatedEnd;
        }
      }
      continue;
    }
    if (name === "BEGIN" && comp === "VALARM" && cur) { inAlarm84 = true; continue; }
    if (name === "BEGIN" && comp !== "VEVENT" && comp !== "VTODO" && comp !== "VCALENDAR") { skip76 = 1; continue; }
    if (name === "BEGIN" && (comp === "VEVENT" || comp === "VTODO")) {
      /* loop84: a nested BEGIN (missing END) used to overwrite and
         silently lose the previous event. */
      if (cur) {
        warnings.push(`unterminated ${cur.kind ?? "event"} "${cur.title ?? cur.uid ?? "untitled"}" before next BEGIN; kept as-is`);
        finishCur84();
      }
      cur = { exdates: [], rdates: [], kind: comp === "VTODO" ? "todo" : "event" };
    }
    else if (name === "END" && (comp === "VEVENT" || comp === "VTODO")) finishCur84();
    else if (!cur) continue;
    else if (name === "UID") cur.uid = value;
    else if (name === "SUMMARY") cur.title = unescIcsText(value);
    else if (name === "DESCRIPTION") cur.description = unescIcsText(value);
    else if (name === "LOCATION") cur.location = unescIcsText(value);
    else if (name === "DTSTART") {
      const p = parseIcsDate49(value, params, defaultTz, zones76);
      if (p) {
        cur.startMs = p.ms; cur.allDay = p.allDay;
        if (p.allDay) { delete cur.tz; delete cur.tzDef; }
        else { cur.tz = p.tz ?? "UTC"; if (p.tzDef) cur.tzDef = p.tzDef; else delete cur.tzDef; }
        if (p.floating) warnings.push(`floating DTSTART interpreted in ${defaultTz}`);
        if (p.badTz) warnings.push(`unknown TZID ${p.badTz}, treated as UTC`);
      } else warnings.push(`invalid DTSTART "${value}" ignored`);
    } else if (name === "DTEND") {
      const p = parseIcsDate49(value, params, defaultTz, zones76);
      if (p) cur.endMs = p.ms; else warnings.push(`invalid DTEND "${value}" ignored`);
    } else if (name === "DUE") {
      const p = parseIcsDate49(value, params, defaultTz, zones76);
      if (p) { cur.dueMs = p.ms; if (cur.kind !== "todo") cur.endMs = p.ms; if (p.allDay) cur.allDay = true; }
      else warnings.push(`invalid DUE "${value}" ignored`);
    } else if (name === "DURATION") {
      const d = parseIcsDuration72(value);
      if (d != null) cur.durationMs = d; else warnings.push(`unsupported DURATION "${value}" ignored`);
    } else if (name === "RECURRENCE-ID") {
      const p = parseIcsDate49(value, params, defaultTz, zones76);
      if (p) {
        cur.recurrenceIdMs = p.ms;
        /* loop76: RANGE=THISANDFUTURE replaces this and every later
           master occurrence; it used to replace only the one and
           duplicate the rest. THISANDPRIOR stays a named warning. */
        const range76 = (params.RANGE ?? "").toUpperCase();
        if (range76 === "THISANDFUTURE") cur.rangeFuture = true;
        /* loop80: THISANDPRIOR replaces this and every earlier master
           occurrence (mirror of THISANDFUTURE); it used to warn and
           replace only the one, duplicating the earlier series. */
        else if (range76 === "THISANDPRIOR") cur.rangePrior = true;
        else if (range76) warnings.push(`RECURRENCE-ID RANGE=${range76} unsupported, treated as single occurrence`);
      } else warnings.push(`invalid RECURRENCE-ID "${value}" ignored`);
    } else if (name === "PERCENT-COMPLETE") {
      const n = parseInt(value, 10); if (Number.isFinite(n)) cur.percentComplete = n;
    } else if (name === "EXDATE" || name === "RDATE") {
      for (const v of value.split(",")) {
        /* loop76: RDATE;VALUE=PERIOD start/end (or start/duration). */
        const slash = name === "RDATE" ? v.indexOf("/") : -1;
        const p = parseIcsDate49(slash >= 0 ? v.slice(0, slash) : v, params, defaultTz, zones76);
        if (!p) { warnings.push(`invalid ${name} "${v.trim()}" ignored`); continue; }
        if (name === "EXDATE") { cur.exdates.push(p.ms); if (p.allDay) (cur.exdateDays ??= []).push(v.trim()); }
        else {
          let endMs: number | undefined;
          if (slash >= 0) {
            const tail = v.slice(slash + 1);
            const dur = parseIcsDuration72(tail);
            const end = dur != null ? null : parseIcsDate49(tail, params, defaultTz, zones76);
            if (dur != null) endMs = p.ms + dur;
            else if (end) endMs = end.ms;
            else warnings.push(`invalid RDATE period end "${tail.trim()}" ignored`);
          }
          (cur.rdates ??= []).push(endMs != null && endMs >= p.ms
            ? { ms: p.ms, allDay: p.allDay, endMs } : { ms: p.ms, allDay: p.allDay });
        }
      }
    } else if (name === "RRULE") {
      /* loop76: RFC allows one RRULE; a second used to silently win. */
      if (cur.rrule) warnings.push(`duplicate RRULE ignored for "${cur.title ?? cur.uid ?? "event"}" (first RRULE kept)`);
      else cur.rrule = value;
    } else if (name === "EXRULE") {
      if (cur.exrruleParts) warnings.push("duplicate EXRULE ignored (first EXRULE kept)");
      else cur.exrruleParts = parseRruleParts76(value);
    }
    else if (name === "STATUS") cur.status = value.trim().toUpperCase();
    else if (name === "SEQUENCE") { /* loop84 */
      const n84 = parseInt(value.trim(), 10);
      if (Number.isInteger(n84) && n84 >= 0) cur.sequence = n84;
    } else if (name === "ORGANIZER") { /* loop84 */
      const cn84 = (params.CN ?? "").trim();
      const addr84 = value.trim().replace(/^mailto:/i, "");
      cur.organizer = cn84 && addr84 && cn84 !== addr84 ? `${cn84} <${addr84}>` : (cn84 || addr84);
    } else if (name === "URL") cur.url = value.trim(); /* loop84 */
  }
  /* loop84: a truncated file (no END:VEVENT) used to lose its last
     event with no warning at all. */
  if (cur) {
    warnings.push(`truncated file: last ${cur.kind ?? "event"} "${cur.title ?? cur.uid ?? "untitled"}" has no END; kept as-is`);
    finishCur84();
  }
  for (const e of events) if (e.rrule || e.exrruleParts) {
    const parts = e.rrule ? parseRruleParts76(e.rrule) : {};
    const supported = new Set(["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "WKST", "BYMONTHDAY", "BYMONTH",
      "BYSETPOS", "BYHOUR", "BYMINUTE", "BYSECOND", "BYYEARDAY", "BYWEEKNO"]); /* loop76 */
    const label = e.title ?? e.uid ?? "event";
    for (const k of Object.keys(parts))
      if (!supported.has(k)) warnings.push(`RRULE ${k} unsupported, ignored for "${label}"`);
    if (e.rrule && !["DAILY", "WEEKLY", "MONTHLY", "YEARLY", "HOURLY", "MINUTELY", "SECONDLY"].includes(parts.FREQ ?? ""))
      warnings.push(`RRULE FREQ=${parts.FREQ} unsupported`);
    /* Garbage values used to degrade silently (COUNT=abc ran to the
       window cap, UNTIL=garbage meant forever). Name them. */
    if (parts.COUNT != null && !/^[1-9]\d*$/.test(parts.COUNT))
      warnings.push(`RRULE COUNT=${parts.COUNT} invalid, ignored for "${label}"`);
    if (parts.INTERVAL != null && !/^[1-9]\d*$/.test(parts.INTERVAL))
      warnings.push(`RRULE INTERVAL=${parts.INTERVAL} invalid, treated as 1 for "${label}"`);
    if (parts.UNTIL != null && !parseIcsDate49(parts.UNTIL))
      warnings.push(`RRULE UNTIL=${parts.UNTIL} invalid, ignored for "${label}"`);
    if (parts.BYDAY != null) {
      /* loop76: ordinal 0 / 99 used to expand to a silently empty series. */
      const bad = parts.BYDAY.split(",").filter((t) => {
        const m = t.trim().match(/^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/);
        return !m || (m[1] != null && (+m[1] === 0 || Math.abs(+m[1]) > 53));
      });
      if (bad.length) warnings.push(`RRULE BYDAY token(s) ${bad.join(",")} invalid, ignored for "${label}"`);
      if ((parts.FREQ === "WEEKLY" || parts.FREQ === "DAILY") &&
          parts.BYDAY.split(",").some((t) => /^[+-]?\d/.test(t.trim())))
        warnings.push(`RRULE BYDAY ordinal has no meaning with FREQ=${parts.FREQ}, weekday used for "${label}"`);
    }
    if (parts.WKST != null && !(parts.WKST in BYDAY49))
      warnings.push(`RRULE WKST=${parts.WKST} invalid, treated as SU for "${label}"`); /* loop80 */
    /* loop84: named instead of silently degrading. */
    if (parts.COUNT != null && parts.UNTIL != null)
      warnings.push(`RRULE COUNT and UNTIL both present for "${label}" (RFC5545 forbids the pair); both applied`);
    if (parts.BYWEEKNO != null && parts.FREQ !== "YEARLY")
      warnings.push(`RRULE BYWEEKNO only applies to FREQ=YEARLY, ignored for "${label}"`);
    if (parts.BYWEEKNO != null && parts.FREQ === "YEARLY" && parts.WKST != null && parts.WKST !== "MO")
      warnings.push(`RRULE BYWEEKNO uses ISO Monday weeks; WKST=${parts.WKST} not applied to week numbering for "${label}"`);
    if (parts.BYSETPOS != null && ["HOURLY", "MINUTELY", "SECONDLY"].includes(parts.FREQ ?? ""))
      warnings.push(`RRULE BYSETPOS with FREQ=${parts.FREQ} unsupported, ignored for "${label}"`);
    if (parts.BYMONTH != null && parts.BYMONTH.split(",").some((t) => !/^([1-9]|1[0-2])$/.test(t.trim())))
      warnings.push(`RRULE BYMONTH=${parts.BYMONTH} has out-of-range month(s), ignored for "${label}"`);
    if (parts.BYMONTHDAY != null && parts.BYMONTHDAY.split(",").some((t) => {
      const n = Number(t.trim()); return !Number.isInteger(n) || n === 0 || Math.abs(n) > 31;
    })) warnings.push(`RRULE BYMONTHDAY=${parts.BYMONTHDAY} has out-of-range day(s), ignored for "${label}"`);
    /* loop76: range-check the newly supported BY* parts by name. */
    const range76: [string, number, number][] = [
      ["BYSETPOS", -366, 366], ["BYHOUR", 0, 23], ["BYMINUTE", 0, 59],
      ["BYSECOND", 0, 59], ["BYYEARDAY", -366, 366], ["BYWEEKNO", -53, 53],
    ];
    for (const [k, lo, hi] of range76)
      if (parts[k] != null && parts[k]!.split(",").some((t) => {
        const n = Number(t.trim());
        return !Number.isInteger(n) || n < lo || n > hi || (lo < 0 && n === 0);
      })) warnings.push(`RRULE ${k}=${parts[k]} has out-of-range value(s), ignored for "${label}"`);
    if (e.rrule) e.rruleParts = parts;
  }
  return { events, warnings: [...new Set(warnings)] };
}

const BYDAY49: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/* Wall-clock parts of an instant in a zone (UTC when tz is absent, which
   is also the all-day DATE representation). Recurrence arithmetic is
   done on these local dates so a daily 09:00 stays 09:00 across DST
   and a weekly BYDAY stays on the local weekday. */
function localParts72(ms: number, tz?: string, tzDef?: IcsZone76): { y: number; mo: number; d: number; h: number; mi: number; s: number; dow: number } {
  if (tzDef) { /* loop76: VTIMEZONE zone */
    const d = new Date(ms + zoneOffsetAt76(tzDef, ms));
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(),
      h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), dow: d.getUTCDay() };
  }
  if (!tz || tz === "UTC") {
    const d = new Date(ms);
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(),
      h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), dow: d.getUTCDay() };
  }
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = Object.fromEntries(dtf.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const y = +p.year!, mo = +p.month!, d = +p.day!;
  return { y, mo, d, h: +p.hour! % 24, mi: +p.minute!, s: +p.second!,
    dow: new Date(Date.UTC(y, mo - 1, d)).getUTCDay() };
}
const wallToMs72 = (y: number, mo: number, d: number, h: number, mi: number, s: number, tz?: string, tzDef?: IcsZone76): number =>
  tzDef ? wallInZone76(y, mo, d, h, mi, s, tzDef)
    : tz && tz !== "UTC" ? zonedToUtc49(y, mo, d, h, mi, s, tz) : Date.UTC(y, mo - 1, d, h, mi, s);
const dim72 = (y: number, mo: number): number => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const dowOf72 = (y: number, mo: number, d: number): number => new Date(Date.UTC(y, mo - 1, d)).getUTCDay();

/* Candidate days-of-month for MONTHLY / YEARLY-month expansion.
   BYMONTHDAY (incl. negative), BYDAY ordinal (2TU, -1FR) and plain
   BYDAY (every such weekday); no BY* = anchor day clamped (1/31 ->
   2/28 -> 3/31, same semantics as monthly reminders). */
function monthDays72(y: number, mo: number, p: Record<string, string>, anchor: number): number[] {
  const dim = dim72(y, mo);
  /* loop76: BYDAY + BYMONTHDAY together is the RFC5545 intersection
     (FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13 is Friday the 13th, not
     every Friday plus every 13th). Each set is built separately;
     a present-but-empty set (BYMONTHDAY=31 in February) stays
     empty instead of falling back to the anchor day. */
  let mdSet: Set<number> | null = null, bdSet: Set<number> | null = null;
  if (p.BYMONTHDAY) {
    for (const tok of p.BYMONTHDAY.split(",")) {
      const n = parseInt(tok.trim(), 10);
      if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 31) continue;
      mdSet ??= new Set();
      const d = n > 0 ? n : dim + n + 1;
      if (d >= 1 && d <= dim) mdSet.add(d);
    }
  }
  if (p.BYDAY) {
    for (const tok of p.BYDAY.split(",")) {
      const m = tok.trim().toUpperCase().match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/);
      if (!m || (m[1] != null && +m[1] === 0)) continue;
      const dow = BYDAY49[m[2]!]!;
      const matches: number[] = [];
      for (let d = 1; d <= dim; d++) if (dowOf72(y, mo, d) === dow) matches.push(d);
      if (!m[1]) { bdSet ??= new Set(); for (const d of matches) bdSet.add(d); continue; }
      const ord = parseInt(m[1], 10);
      /* |ord| > 5 is a YEARLY ordinal (20MO); handled by the caller. */
      if (Math.abs(ord) > 5) continue;
      bdSet ??= new Set();
      const d = ord > 0 ? matches[ord - 1] : matches[matches.length + ord];
      if (d != null) bdSet.add(d);
    }
  }
  const days = mdSet && bdSet ? [...mdSet].filter((d) => bdSet!.has(d))
    : mdSet ? [...mdSet] : bdSet ? [...bdSet] : [Math.min(anchor, dim)];
  return days.sort((a, b) => a - b);
}

export function expandIcsEvent49(e: IcsEvent49, opts: { fromMs?: number; toMs?: number; cap?: number; noForce84?: boolean } = {}): IcsEvent49[] {
  const fromMs = opts.fromMs ?? -Infinity, toMs = opts.toMs ?? Infinity, cap = opts.cap ?? 366;
  if (e.startMs == null) return [];
  const dur = (e.endMs ?? e.startMs) - e.startMs;
  const ex = new Set(e.exdates ?? []);
  const out: IcsEvent49[] = [];
  const exDays73 = new Set(e.exdateDays ?? []);
  const dayKey73 = (ms: number): string => {
    const lp = localParts72(ms, e.allDay ? undefined : e.tz, e.allDay ? undefined : e.tzDef);
    return `${lp.y}${pad2(lp.mo)}${pad2(lp.d)}`;
  };
  const push = (ms: number, endMs?: number) => {
    if (ms >= fromMs && ms <= toMs && !ex.has(ms) && !exDays73.has(dayKey73(ms)))
      out.push({ ...e, startMs: ms, endMs: endMs ?? ms + dur, occurrence: true });
  };
  /* RDATE extras join the recurrence set (EXDATE still removes,
     duplicates collapse, chronological cap). COUNT bounds the RRULE
     instances only, per RFC5545. loop76: EXRULE instances are
     removed from the whole set, RDATE periods keep their end. */
  const finish = (): IcsEvent49[] => {
    for (const r of e.rdates ?? []) {
      if (r.ms < fromMs || r.ms > toMs || ex.has(r.ms) || exDays73.has(dayKey73(r.ms))) continue;
      if (out.some((o) => o.startMs === r.ms)) continue;
      out.push({ ...e, startMs: r.ms, endMs: r.endMs ?? r.ms + dur, allDay: r.allDay || !!e.allDay, occurrence: true });
    }
    let result = out;
    if (e.exrruleParts) {
      const pseudo76: IcsEvent49 = { ...e, rruleParts: e.exrruleParts, exdates: [], rdates: [] };
      delete pseudo76.exrruleParts; delete pseudo76.exdateDays;
      const excluded = new Set(expandIcsEvent49(pseudo76,
        { fromMs, toMs, cap: 10000, noForce84: true }).map((o) => o.startMs)); /* loop84: EXRULE pattern only */
      result = result.filter((o) => !excluded.has(o.startMs));
    }
    result.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
    return result.slice(0, cap);
  };
  const p = e.rruleParts;
  const FREQS76 = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY", "HOURLY", "MINUTELY", "SECONDLY"];
  if (!p || !FREQS76.includes(p.FREQ ?? "")) { push(e.startMs); return finish(); }
  const interval = Math.max(1, parseInt(p.INTERVAL || "1", 10) || 1);
  const count = p.COUNT && /^[1-9]\d*$/.test(p.COUNT) ? parseInt(p.COUNT, 10) : Infinity;
  /* UNTIL as a bare DATE covers that whole day (Google emits this for
     all-day series); a datetime UNTIL is an exact instant. */
  const tz = e.allDay ? undefined : e.tz;
  const tzDef = e.allDay ? undefined : e.tzDef;
  /* loop80: a floating UNTIL belongs to the event zone (RFC5545: same
     type as DTSTART); it used to be read in Asia/Shanghai, cutting a
     New York series hours early. Z-form and DATE forms are unchanged. */
  const untilRaw = p.UNTIL
    ? parseIcsDate49(p.UNTIL, !/[Zz]$/.test(p.UNTIL.trim()) && tz && tz !== "UTC" ? { TZID: tz } : {},
        tz ?? DEFAULT_TIME_ZONE307, tzDef ? new Map([[tz ?? "", tzDef]]) : undefined)
    : null;
  const until = Math.min(untilRaw ? untilRaw.ms + (untilRaw.allDay ? DAY - 1 : 0) : Infinity, toMs);
  const lp = localParts72(e.startMs, tz, tzDef);
  const at = (y: number, mo: number, d: number, h = lp.h, mi = lp.mi, s = lp.s): number =>
    wallToMs72(y, mo, d, h, mi, s, tz, tzDef);
  let made = 0;
  /* loop84: DTSTART defines the first instance of the recurrence
     set (RFC5545 3.8.5). When it does not match the RRULE pattern
     (DTSTART Wed, FREQ=WEEKLY;BYDAY=FR) it used to vanish and the
     series started at the first pattern match; now DTSTART counts
     as instance #1 (COUNT included, EXDATE can still remove it). */
  if (!opts.noForce84 && count >= 1 && e.startMs <= until) {
    const probe84: IcsEvent49 = { ...e, exdates: [], rdates: [] };
    delete probe84.exrruleParts; delete probe84.exdateDays;
    const first84 = expandIcsEvent49(probe84, { cap: 1, noForce84: true })[0]?.startMs;
    if (first84 !== e.startMs) { made = 1; push(e.startMs); }
  }
  /* Returns false when the series is exhausted (count/until/cap). */
  const emit = (ms: number): boolean => {
    if (ms < e.startMs!) return true; /* BY* candidates before DTSTART never count */
    if (ms > until || made >= count || out.length >= cap) return false;
    made++; push(ms);
    return made < count && out.length < cap;
  };
  const byMonthsRaw = p.BYMONTH
    ? p.BYMONTH.split(",").map((t) => parseInt(t.trim(), 10)).filter((n) => n >= 1 && n <= 12)
    : null;
  const byMonths = byMonthsRaw?.length ? byMonthsRaw : null; /* BYMONTH=13 ignored, not an empty filter */
  /* loop76: BYHOUR/BYMINUTE/BYSECOND expand the time of day;
     BYSETPOS then picks positions inside each period's set. */
  const numList76 = (raw: string | undefined, lo: number, hi: number): number[] | null => {
    if (!raw) return null;
    const vals = [...new Set(raw.split(",").map((t) => Number(t.trim()))
      .filter((n) => Number.isInteger(n) && n >= lo && n <= hi && !(lo < 0 && n === 0)))].sort((a, b) => a - b);
    return vals.length ? vals : null;
  };
  const hours76 = numList76(p.BYHOUR, 0, 23) ?? [lp.h];
  const minutes76 = numList76(p.BYMINUTE, 0, 59) ?? [lp.mi];
  const seconds76 = numList76(p.BYSECOND, 0, 59) ?? [lp.s];
  const times76: [number, number, number][] = [];
  for (const h of hours76) for (const mi of minutes76) for (const s of seconds76) {
    if (times76.length >= 2000) break;
    times76.push([h, mi, s]);
  }
  const setPos76 = numList76(p.BYSETPOS, -366, 366);
  const emitPeriod76 = (cands: number[]): boolean => {
    let set = [...new Set(cands)].sort((a, b) => a - b);
    if (setPos76)
      set = [...new Set(setPos76.map((pos) => pos > 0 ? set[pos - 1] : set[set.length + pos])
        .filter((ms): ms is number => ms != null))].sort((a, b) => a - b);
    for (const ms of set) if (!emit(ms)) return false;
    return true;
  };
  const dayCands76 = (days: [number, number, number][]): number[] =>
    days.flatMap(([y, mo, d]) => times76.map(([h, mi, s]) => at(y, mo, d, h, mi, s)));
  const yearDaySet76 = numList76(p.BYYEARDAY, -366, 366);
  const isYearDay76 = (y: number, mo: number, d: number): boolean => {
    if (!yearDaySet76) return true;
    const doy = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 1)) / DAY) + 1;
    const total = Math.round((Date.UTC(y, 11, 31) - Date.UTC(y, 0, 1)) / DAY) + 1;
    return yearDaySet76.some((n) => (n > 0 ? n : total + n + 1) === doy);
  };
  const byDowRaw = p.BYDAY
    ? new Set(p.BYDAY.split(",").map((t) => BYDAY49[t.trim().toUpperCase().replace(/^[+-]?\d+/, "")]).filter((d): d is number => d != null))
    : null;
  const byDow = byDowRaw?.size ? byDowRaw : null; /* BYDAY=XX ignored, not an empty filter */
  const hasByMonthDay73 = !!p.BYMONTHDAY && /(^|,)\s*[+-]?([1-9]|[12]\d|3[01])\s*(,|$)/.test(p.BYMONTHDAY);
  const monthDayOk76 = (y: number, mo: number, d: number): boolean =>
    !hasByMonthDay73 || monthDays72(y, mo, { BYMONTHDAY: p.BYMONTHDAY! }, lp.d).includes(d);

  if (p.FREQ === "HOURLY" || p.FREQ === "MINUTELY" || p.FREQ === "SECONDLY") {
    /* loop76: sub-daily frequencies step in elapsed time from
       DTSTART; BY* parts act as limits on the local wall clock. */
    const stepMs = interval * (p.FREQ === "HOURLY" ? 3600000 : p.FREQ === "MINUTELY" ? 60000 : 1000);
    for (let ms = e.startMs, guard = 0; guard++ < 200000; ms += stepMs) {
      if (ms > until) break;
      const q = localParts72(ms, tz, tzDef);
      if (byMonths && !byMonths.includes(q.mo)) continue;
      if (byDow && !byDow.has(q.dow)) continue;
      if (!monthDayOk76(q.y, q.mo, q.d) || !isYearDay76(q.y, q.mo, q.d)) continue;
      if (p.BYHOUR && !hours76.includes(q.h)) continue;
      if (p.BYMINUTE && !minutes76.includes(q.mi)) continue;
      if (p.BYSECOND && !seconds76.includes(q.s)) continue;
      if (!emit(ms)) break;
    }
  } else if (p.FREQ === "DAILY") {
    const step = byDow || hasByMonthDay73 || byMonths || yearDaySet76 ? 1 : interval;
    for (let i = 0, guard = 0; guard++ < 200000; i += step) {
      if (step === 1 && interval > 1 && i % interval !== 0) continue;
      const date = new Date(Date.UTC(lp.y, lp.mo - 1, lp.d + i));
      const y = date.getUTCFullYear(), mo = date.getUTCMonth() + 1, d = date.getUTCDate();
      if (at(y, mo, d, 0, 0, 0) > until && i > 0) break;
      if (byMonths && !byMonths.includes(mo)) continue;
      if (byDow && !byDow.has(date.getUTCDay())) continue;
      if (!monthDayOk76(y, mo, d) || !isYearDay76(y, mo, d)) continue;
      if (!emitPeriod76(dayCands76([[y, mo, d]]))) break;
    }
  } else if (p.FREQ === "WEEKLY") {
    /* loop80: WKST anchors which weeks INTERVAL counts. With
       DTSTART=Sunday, INTERVAL=2, BYDAY=SA, WKST=MO the Saturdays
       fall a week later than WKST=SU; WKST used to be ignored. */
    const wkst80 = p.WKST != null && p.WKST in BYDAY49 ? BYDAY49[p.WKST]! : 0;
    const days = (byDow ? [...byDow] : [lp.dow])
      .sort((a, b) => ((a - wkst80 + 7) % 7) - ((b - wkst80 + 7) % 7));
    const week0 = Date.UTC(lp.y, lp.mo - 1, lp.d - ((lp.dow - wkst80 + 7) % 7));
    for (let w = 0; w <= 5200; w += interval) {
      const periodDays: [number, number, number][] = [];
      for (const dow of days) {
        const date = new Date(week0 + (w * 7 + ((dow - wkst80 + 7) % 7)) * DAY);
        const y = date.getUTCFullYear(), mo = date.getUTCMonth() + 1, d = date.getUTCDate();
        /* loop76: WEEKLY BYMONTH/BYMONTHDAY/BYYEARDAY are limits;
           they used to be silently ignored. */
        if (byMonths && !byMonths.includes(mo)) continue;
        if (!monthDayOk76(y, mo, d) || !isYearDay76(y, mo, d)) continue;
        periodDays.push([y, mo, d]);
      }
      if (!emitPeriod76(dayCands76(periodDays))) break;
      if (week0 + w * 7 * DAY > until + 7 * DAY) break;
    }
  } else if (p.FREQ === "MONTHLY") {
    for (let i = 0; i <= 12000; i += interval) {
      const total = (lp.mo - 1) + i;
      const y = lp.y + Math.floor(total / 12), mo = (total % 12) + 1;
      if (byMonths && !byMonths.includes(mo)) {
        if (at(y, mo, 1, 0, 0, 0) > until) break;
        continue;
      }
      const periodDays = monthDays72(y, mo, p, lp.d)
        .filter((d) => isYearDay76(y, mo, d))
        .map((d): [number, number, number] => [y, mo, d]);
      if (!emitPeriod76(dayCands76(periodDays))) break;
      if (at(y, mo, dim72(y, mo), 23, 59, 59) > until && made > 0 && !Number.isFinite(count)) break;
      if (Number.isFinite(count) && made >= count) break;
    }
  } else { /* YEARLY */
    const yearOrdinal = !byMonths && p.BYDAY
      ? p.BYDAY.split(",").map((t) => t.trim().toUpperCase().match(/^([+-]?\d+)(SU|MO|TU|WE|TH|FR|SA)$/))
          .filter((m): m is RegExpMatchArray => !!m) /* ordinal BYDAY without BYMONTH = nth weekday of the YEAR (RFC5545) */
      : [];
    const weekNos76 = numList76(p.BYWEEKNO, -53, 53);
    for (let i = 0; i <= 2000; i += interval) {
      const y = lp.y + i;
      let periodDays: [number, number, number][] = [];
      if (weekNos76) {
        /* loop76: BYWEEKNO (ISO weeks; week 1 holds Jan 4) + BYDAY. */
        const jan4Dow = (dowOf72(y, 1, 4) + 6) % 7; /* Mon=0 */
        const week1Mon = Date.UTC(y, 0, 4 - jan4Dow);
        const dec28Dow = (dowOf72(y, 12, 28) + 6) % 7;
        const totalWeeks = Math.round((Date.UTC(y, 11, 28 - dec28Dow) - week1Mon) / (7 * DAY)) + 1;
        const dows = byDow ? [...byDow] : [lp.dow];
        for (const wn of weekNos76) {
          const wk = wn > 0 ? wn : totalWeeks + wn + 1;
          if (wk < 1 || wk > totalWeeks) continue;
          for (const dow of dows) {
            const date = new Date(week1Mon + ((wk - 1) * 7 + ((dow + 6) % 7)) * DAY);
            const cy = date.getUTCFullYear(), cmo = date.getUTCMonth() + 1, cd = date.getUTCDate();
            if (byMonths && !byMonths.includes(cmo)) continue;
            if (!monthDayOk76(cy, cmo, cd) || !isYearDay76(cy, cmo, cd)) continue;
            periodDays.push([cy, cmo, cd]);
          }
        }
      } else if (yearDaySet76 && !p.BYDAY && !hasByMonthDay73) {
        /* loop76: BYYEARDAY alone expands to those days of the year. */
        const total = Math.round((Date.UTC(y, 11, 31) - Date.UTC(y, 0, 1)) / DAY) + 1;
        for (const n of yearDaySet76) {
          const doy = n > 0 ? n : total + n + 1;
          if (doy < 1 || doy > total) continue;
          const date = new Date(Date.UTC(y, 0, doy));
          const cmo = date.getUTCMonth() + 1;
          if (byMonths && !byMonths.includes(cmo)) continue;
          periodDays.push([y, cmo, date.getUTCDate()]);
        }
      } else if (yearOrdinal.length) {
        for (const m of yearOrdinal) {
          const dow = BYDAY49[m[2]!]!, ord = parseInt(m[1]!, 10);
          if (ord === 0 || Math.abs(ord) > 53) continue;
          const matches: [number, number, number][] = [];
          for (let mo = 1; mo <= 12; mo++)
            for (let d = 1; d <= dim72(y, mo); d++)
              if (dowOf72(y, mo, d) === dow) matches.push([y, mo, d]);
          const pick = ord > 0 ? matches[ord - 1] : matches[matches.length + ord];
          if (pick && monthDayOk76(pick[0], pick[1], pick[2]) && isYearDay76(pick[0], pick[1], pick[2]))
            periodDays.push(pick);
        }
      } else {
        const yearMonths = byMonths?.length ? [...byMonths].sort((a, b) => a - b)
          : (hasByMonthDay73 || (p.BYDAY && /(^|,)[+-]?\d{0,2}(SU|MO|TU|WE|TH|FR|SA)(,|$)/.test(p.BYDAY)) || yearDaySet76)
            ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [lp.mo];
        for (const mo of yearMonths)
          for (const d of monthDays72(y, mo, p, lp.d))
            if (isYearDay76(y, mo, d)) periodDays.push([y, mo, d]);
      }
      periodDays.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
      if (!emitPeriod76(dayCands76(periodDays))) break;
      if (at(y, 12, 31, 23, 59, 59) > until && made > 0 && !Number.isFinite(count)) break;
      if (Number.isFinite(count) && made >= count) break;
    }
  }
  return finish();
}

/* Full candidate list for preview/import: RECURRENCE-ID overrides
   replace their master occurrence (a cancelled override just removes
   it), cancelled/completed entries drop out, identical uid+start
   dedupes, and all-day dates become 09:00 reminders in the user's
   zone instead of UTC midnight (which is the previous evening west
   of UTC). */
export function expandIcsCandidates72(
  events: IcsEvent49[],
  opts: { fromMs?: number; toMs?: number; cap?: number; timeZone?: string } = {},
): IcsEvent49[] {
  const fromMs = opts.fromMs ?? -Infinity, toMs = opts.toMs ?? Infinity;
  const tz = opts.timeZone || DEFAULT_TIME_ZONE307;
  /* loop84: duplicate overrides for one occurrence (an old move
     plus a newer cancellation, say) resolve by SEQUENCE, later
     wins ties; both used to appear / the stale move survived. */
  const overrideMap84 = new Map<string, IcsEvent49>();
  const overrides: IcsEvent49[] = [];
  for (const o of events.filter((e) => e.recurrenceIdMs != null)) {
    if (!o.uid) { overrides.push(o); continue; }
    const k84 = `${o.uid}|${o.recurrenceIdMs}|${o.rangeFuture ? "F" : o.rangePrior ? "P" : ""}`;
    const prev84 = overrideMap84.get(k84);
    if (!prev84 || (o.sequence ?? 0) >= (prev84.sequence ?? 0)) overrideMap84.set(k84, o);
  }
  overrides.push(...overrideMap84.values());
  const overriddenByUid = new Map<string, Set<number>>();
  /* loop76: RANGE=THISANDFUTURE cuts the master series at the
     override point (a cancelled range override ends the series). */
  const rangeCutoffByUid = new Map<string, number>();
  const rangeFloorByUid = new Map<string, number>(); /* loop80 THISANDPRIOR */
  for (const o of overrides) {
    if (!o.uid) continue;
    if (!overriddenByUid.has(o.uid)) overriddenByUid.set(o.uid, new Set());
    overriddenByUid.get(o.uid)!.add(o.recurrenceIdMs!);
    if (o.rangeFuture)
      rangeCutoffByUid.set(o.uid, Math.min(rangeCutoffByUid.get(o.uid) ?? Infinity, o.recurrenceIdMs!));
    if (o.rangePrior)
      rangeFloorByUid.set(o.uid, Math.max(rangeFloorByUid.get(o.uid) ?? -Infinity, o.recurrenceIdMs!));
  }
  const expandOpts = { fromMs: fromMs - DAY, toMs: toMs + DAY, cap: opts.cap ?? 366 };
  const collected: IcsEvent49[] = [];
  /* Overrides first so they win a uid+start collision in dedupe. */
  for (const o of overrides) {
    if (o.status === "CANCELLED" || o.status === "COMPLETED") continue;
    collected.push(...expandIcsEvent49(o, expandOpts));
  }
  for (const e of events) {
    if (e.recurrenceIdMs != null) continue;
    if (e.status === "CANCELLED" || e.status === "COMPLETED") continue;
    const extra = e.uid ? overriddenByUid.get(e.uid) : undefined;
    const master = extra?.size ? { ...e, exdates: [...(e.exdates ?? []), ...extra] } : e;
    const cutoff76 = e.uid ? rangeCutoffByUid.get(e.uid) : undefined;
    const floor80 = e.uid ? rangeFloorByUid.get(e.uid) : undefined;
    collected.push(...expandIcsEvent49(master, expandOpts)
      .filter((o) => (cutoff76 == null || (o.startMs ?? 0) < cutoff76) &&
        (floor80 == null || (o.startMs ?? 0) > floor80))); /* loop80 */
  }
  const seen = new Set<string>();
  const out: IcsEvent49[] = [];
  for (const e of collected) {
    if (e.startMs == null) continue;
    let startMs = e.startMs;
    let endMs = e.endMs;
    if (e.allDay) {
      const d = new Date(e.startMs);
      startMs = zonedToUtc49(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 9, 0, 0, tz);
      if (endMs != null) endMs = startMs + (e.endMs! - e.startMs);
    }
    if (startMs < fromMs || startMs > toMs) continue;
    /* loop80: two distinct events can share uid-less title+time (two
       standups, different rooms); location/end join the dedupe key.
       Overrides still win: their master occurrence is EXDATE-removed
       above, so a renamed/moved override cannot duplicate it. */
    const key = `${e.uid ?? ""}|${e.title ?? ""}|${startMs}|${endMs ?? ""}|${e.location ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(endMs == null ? { ...e, startMs } : { ...e, startMs, endMs }); /* loop72 tsc exactOptional */
  }
  out.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
  return out;
}

export interface IcsItem49 {
  uid: string; title: string; startMs: number; endMs?: number;
  allDay?: boolean; rrule?: string; description?: string; location?: string;
}
export function toIcs49(items: IcsItem49[], nowMs = Date.now()): string {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BotWork//Life 49//EN", "CALSCALE:GREGORIAN"];
  for (const [idx84, it] of items.entries()) {
    /* loop76: UID/RRULE are written raw; strip CR/LF so a crafted
       title/uid cannot inject extra properties into the export.
       loop84: empty UID/title and end<=start used to export an
       invalid VEVENT other calendars reject or zero-length. */
    const uid84 = String(it.uid ?? "").replace(/[\r\n]+/g, " ").trim() || `item-${idx84 + 1}@botwork`;
    L.push("BEGIN:VEVENT", `UID:${uid84}`, `DTSTAMP:${fmtIcsUtc(nowMs)}`);
    const end84 = it.endMs != null && it.endMs > it.startMs ? it.endMs
      : it.allDay ? it.startMs + DAY : undefined; /* all-day DTEND is exclusive */
    if (it.allDay) {
      L.push(`DTSTART;VALUE=DATE:${fmtIcsDate(it.startMs)}`);
      L.push(`DTEND;VALUE=DATE:${fmtIcsDate(end84!)}`);
    } else {
      L.push(`DTSTART:${fmtIcsUtc(it.startMs)}`);
      if (end84) L.push(`DTEND:${fmtIcsUtc(end84)}`);
    }
    const rrule84 = it.rrule ? String(it.rrule).replace(/[\r\n]+/g, "") : "";
    if (/^FREQ=[A-Z]+(;[A-Z]+=[A-Za-z0-9,+-]+)*$/i.test(rrule84)) L.push(`RRULE:${rrule84}`);
    L.push(`SUMMARY:${escIcsText(it.title || "(untitled)")}`);
    if (it.description) L.push(`DESCRIPTION:${escIcsText(it.description)}`);
    if (it.location) L.push(`LOCATION:${escIcsText(it.location)}`);
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(foldIcsLine).join("\r\n") + "\r\n";
}

/* loop84: Windows editors/clients save .ics as UTF-16/32; reading
   it as UTF-8 silently found 0 events. Decode by BOM, else sniff
   NUL pattern for BOM-less UTF-16. */
export function decodeIcsBytes84(buf: Buffer): { text: string; encoding: string } {
  const utf32 = (be: boolean): string => {
    let s = "";
    for (let i = 4; i + 3 < buf.length; i += 4) {
      const cp = be ? buf.readUInt32BE(i) : buf.readUInt32LE(i);
      s += cp <= 0x10ffff ? String.fromCodePoint(cp) : "\uFFFD";
    }
    return s;
  };
  const utf16be = (from: number): string => {
    const swapped = Buffer.alloc(buf.length - from - ((buf.length - from) % 2));
    for (let i = 0; i < swapped.length; i += 2) { swapped[i] = buf[from + i + 1]!; swapped[i + 1] = buf[from + i]!; }
    return swapped.toString("utf16le");
  };
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0 && buf[3] === 0)
    return { text: utf32(false), encoding: "UTF-32LE" };
  if (buf.length >= 4 && buf[0] === 0 && buf[1] === 0 && buf[2] === 0xfe && buf[3] === 0xff)
    return { text: utf32(true), encoding: "UTF-32BE" };
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe)
    return { text: buf.subarray(2).toString("utf16le"), encoding: "UTF-16LE" };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff)
    return { text: utf16be(2), encoding: "UTF-16BE" };
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)
    return { text: buf.subarray(3).toString("utf8"), encoding: "UTF-8 BOM" };
  const head = buf.subarray(0, Math.min(buf.length, 400));
  let nulEven = 0, nulOdd = 0;
  for (let i = 0; i < head.length; i++) if (head[i] === 0) (i % 2 ? nulOdd++ : nulEven++);
  if (nulOdd > 20 && nulEven === 0) return { text: buf.toString("utf16le"), encoding: "UTF-16LE (no BOM)" };
  if (nulEven > 20 && nulOdd === 0) return { text: utf16be(0), encoding: "UTF-16BE (no BOM)" };
  return { text: buf.toString("utf8"), encoding: "UTF-8" };
}

/* ---------------- pdf_ops planner (pure) ---------------- */

export function parsePageRange49(spec: unknown, pageCount: number): number[] {
  if (typeof spec !== "string" || !spec.trim()) throw new Error("pages spec required, e.g. \"1-3,5\"");
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new Error("pageCount must be >= 1");
  const out: number[] = [];
  for (const raw of spec.split(",")) {
    const tok = raw.trim().toLowerCase();
    if (!tok) throw new Error(`empty page token in "${spec}"`);
    /* loop80: first = page 1; last-N as a lone token is N pages from
       the end ("last-1" = second-last page). It used to parse as the
       range last..1, i.e. the whole document reversed.
       loop84: last-N / first+N are range endpoints too ("1-last-1"
       = all but the last page, "last-2-last", "last-last-2"
       reversed); "1-last-1" used to silently mean the whole file. */
    const endpoint84 = (t: string): number | null =>
      t === "last" ? pageCount : t === "first" ? 1
      : /^last-\d+$/.test(t) ? pageCount - parseInt(t.slice(5), 10)
      : /^first\+\d+$/.test(t) ? 1 + parseInt(t.slice(6), 10)
      : /^\+?\d+$/.test(t) ? parseInt(t, 10) : null;
    /* loop76: odd/even page selection (duplex printing staple). */
    if (tok === "odd" || tok === "even") {
      for (let n = tok === "odd" ? 1 : 2; n <= pageCount; n += 2) out.push(n - 1);
      if (out.length > 2000) throw new Error("too many pages selected (cap 2000)");
      continue;
    }
    const lone84 = endpoint84(tok);
    if (lone84 != null) {
      if (lone84 < 1 || lone84 > pageCount) throw new Error(`page ${tok} out of range 1-${pageCount}`);
      out.push(lone84 - 1); continue;
    }
    const range84 = tok.match(/^(first(?:\+\d+)?|last(?:-\d+)?|\+?\d+)?-(first(?:\+\d+)?|last(?:-\d+)?|\+?\d+)?$/);
    if (!range84) throw new Error(`bad page token "${tok}"`);
    const from = range84[1] == null ? 1 : endpoint84(range84[1])!;
    const to = range84[2] == null ? pageCount : endpoint84(range84[2])!;
    if (from < 1 || from > pageCount || to < 1 || to > pageCount) throw new Error(`range "${tok}" out of 1-${pageCount}`);
    const step = from <= to ? 1 : -1;
    for (let n = from; ; n += step) { out.push(n - 1); if (n === to) break; }
    if (out.length > 2000) throw new Error("too many pages selected (cap 2000)");
  }
  if (!out.length) throw new Error("no pages selected");
  if (out.length > 2000) throw new Error("too many pages selected (cap 2000)");
  return out;
}

export interface PdfPlan49 {
  op: string; inputs: string[]; output: string;
  pagesSpec: string | null; rotateDeg: number;
}
export function planPdfOp49(input: {
  op?: unknown; inputs?: unknown; output?: unknown; pages?: unknown; rotateDeg?: unknown;
}): PdfPlan49 {
  /* loop84: stated-but-ignored args refuse by name (a password the
     model believes unlocks the file, a title it believes is set). */
  for (const k84 of Object.keys(input))
    if (!["op", "inputs", "output", "pages", "rotateDeg"].includes(k84) &&
        (input as Record<string, unknown>)[k84] != null)
      throw new Error(k84 === "password"
        ? "password is not supported: pdf_ops never guesses or accepts passwords; unlock the PDF first"
        : `${k84} does not apply to pdf_ops; drop it`);
  const ops = ["merge", "extract", "rotate", "split"];
  /* loop76: weak-model op aliases. */
  const opRaw76 = typeof input.op === "string" ? input.op.trim().toLowerCase() : "";
  const op = ({ combine: "merge", join: "merge", concatenate: "merge", concat: "merge" } as Record<string, string>)[opRaw76] ?? opRaw76;
  if (!ops.includes(op)) throw new Error(`op must be one of ${ops.join("/")}`);
  /* Weak-model arg shapes are coerced, not rejected: a single input
     string, a numeric pages/rotateDeg, an output without extension. */
  /* loop80: weak models send inputs as a JSON string '["a.pdf"]'. */
  let inputsRaw73: unknown = input.inputs;
  if (typeof inputsRaw73 === "string" && inputsRaw73.trim().startsWith("[")) {
    try { const parsed80: unknown = JSON.parse(inputsRaw73); if (Array.isArray(parsed80)) inputsRaw73 = parsed80; }
    catch { /* fall through to the plain-string shape */ }
  }
  inputsRaw73 = typeof inputsRaw73 === "string" ? [inputsRaw73] : inputsRaw73;
  /* loop76: inputs as [{path}] / [{file}] objects coerce to paths. */
  const inputs = Array.isArray(inputsRaw73) ? inputsRaw73.map((x) => {
    if (typeof x === "string") return x.trim();
    if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      /* loop84: {path, pages} per-input pages used to be dropped. */
      for (const k84 of Object.keys(o))
        if (!["path", "file", "name", "input"].includes(k84) && o[k84] != null)
          throw new Error(`inputs[].${k84} is not supported (pages apply to the whole job, not per input); drop it`);
      for (const k of ["path", "file", "name", "input"])
        if (typeof o[k] === "string") return (o[k] as string).trim();
    }
    return x;
  }) : inputsRaw73;
  if (!Array.isArray(inputs) || !inputs.length) throw new Error("inputs: non-empty array of workspace .pdf paths");
  for (const p of inputs)
    if (typeof p !== "string" || !/\.pdf$/i.test(p) || p.includes("..")) throw new Error(`bad input path "${String(p)}"`);
  let output = typeof input.output === "string" ? input.output.trim() : "";
  /* loop76: "out/" used to become the hidden file "out/.pdf". */
  if (output.endsWith("/") || output === ".pdf")
    throw new Error("output must be a new workspace .pdf file path, not a folder");
  if (output && !/\.[a-z0-9]+$/i.test(output)) output += ".pdf";
  if (!/\.pdf$/i.test(output) || output.includes(".."))
    throw new Error("output must be a new workspace .pdf path");
  if ((inputs as string[]).includes(output)) throw new Error("output must differ from inputs (source never overwritten)");
  if (op === "merge" && inputs.length < 2) throw new Error("merge needs >= 2 inputs");
  if (op !== "merge" && inputs.length !== 1) throw new Error(`${op} needs exactly 1 input`);
  let deg = 0;
  /* loop80: rotateDeg stated on merge/extract/split used to be
     silently ignored; the model believed pages were rotated. */
  /* loop84: rotateDeg 0/false/360 is a stated no-op, not an error. */
  const degNoop84 = input.rotateDeg === false || input.rotateDeg === 0 || input.rotateDeg === 360 ||
    (typeof input.rotateDeg === "string" && ["0", "360", "false"].includes(input.rotateDeg.trim().toLowerCase()));
  if (op !== "rotate" && input.rotateDeg != null && !degNoop84)
    throw new Error(`rotateDeg only applies to op=rotate, not op=${op}; drop it or use op=rotate`);
  if (op === "rotate") {
    /* Garbage rotateDeg used to default silently to 90. */
    /* loop76: "90deg" / "90°" shapes coerce. */
    const degStr76 = typeof input.rotateDeg === "string"
      ? input.rotateDeg.trim().replace(/(deg|degrees|°)$/i, "").trim() : null;
    if (input.rotateDeg != null && typeof input.rotateDeg !== "number" &&
        !(degStr76 != null && degStr76 !== "" && Number.isFinite(Number(degStr76))))
      throw new Error("rotateDeg must be 90/180/270");
    const rawDeg = degStr76 != null ? Number(degStr76) : input.rotateDeg;
    deg = (((typeof rawDeg === "number" && Number.isFinite(rawDeg) ? rawDeg : 90) % 360) + 360) % 360;
    if (![90, 180, 270].includes(deg)) throw new Error("rotateDeg must be 90/180/270");
  }
  /* Weak models send pages as an array ([1,"3-5","last"]); it used to
     be silently ignored, so merge+pages merged whole files and
     rotate rotated everything. Join it; other shapes refuse. */
  let pagesRaw: unknown = input.pages;
  if (Array.isArray(pagesRaw)) {
    if (!pagesRaw.length) throw new Error('pages: empty array; omit pages for all pages or give e.g. [1,"3-5"]');
    for (const el of pagesRaw) {
      if (typeof el === "number" && (!Number.isInteger(el) || el < 1))
        throw new Error(`bad pages entry ${JSON.stringify(el)} (pages are 1-based)`);
      if (typeof el !== "number" && !(typeof el === "string" && el.trim()))
        throw new Error('pages array elements must be page numbers or ranges, e.g. [1,"3-5","last"]');
    }
    pagesRaw = pagesRaw.map((el) => String(el).trim()).join(",");
  } else if (pagesRaw != null && typeof pagesRaw === "object") {
    /* loop76: pages as {from,to} / {start,end} coerces to a range. */
    const o = pagesRaw as Record<string, unknown>;
    const from76 = o.from ?? o.start ?? o.first, to76 = o.to ?? o.end ?? o.last;
    if (o.page != null && from76 == null && to76 == null) pagesRaw = String(o.page); /* loop80 {page:3} */
    else if (from76 != null && to76 != null) pagesRaw = `${String(from76)}-${String(to76)}`;
    else throw new Error('pages must be a spec like "1-3,5,last", an array like [1,"3-5"], or {from,to}');
  } else if (pagesRaw != null && typeof pagesRaw !== "number" && typeof pagesRaw !== "string") {
    throw new Error('pages must be a spec like "1-3,5,last" or an array like [1,"3-5"]');
  }
  if (typeof pagesRaw === "number" && (!Number.isInteger(pagesRaw) || pagesRaw < 1))
    throw new Error(`bad pages spec "${pagesRaw}" (pages are 1-based; use e.g. "1-3,5,last")`);
  let pagesSpec = typeof pagesRaw === "number" ? String(pagesRaw)
    : typeof pagesRaw === "string" && pagesRaw.trim() ? pagesRaw.trim() : null;
  if (pagesSpec) {
    pagesSpec = pagesSpec.replace(/\.\.|[–—~]/g, "-").replace(/\s*-\s*/g, "-")
      .replace(/\s*\+\s*/g, "+").replace(/\s*,\s*/g, ","); /* loop84 first + 1 */
    if (/^all$/i.test(pagesSpec)) pagesSpec = null;
    else {
      /* loop76: odd/even tokens and leading zeros ("01-03") pass. */
      pagesSpec = pagesSpec.split(",").map((tok) =>
        tok.replace(/(^|[-+])0+(?=\d)/g, "$1").replace(/^\+(?=\d)/, "")).join(",");
      /* loop84: endpoints may be first+N / last-N on either side. */
      const ep84 = "(?:[1-9]\\d*|first(?:\\+\\d+)?|last(?:-\\d+)?)";
      const tokRe84 = new RegExp(`^(${ep84}|odd|even|${ep84}-${ep84}|${ep84}-|-${ep84})$`, "i");
      for (const tok of pagesSpec.split(","))
        if (!tokRe84.test(tok))
          throw new Error(`bad pages spec "${pagesSpec}" (use e.g. "1-3,5,first,last,last-1,1-last-1", "odd", or omit for all pages)`);
    }
  }
  /* merge takes whole files; a pages spec there used to be silently
     ignored, producing a different document than asked for. */
  if (op === "merge" && pagesSpec)
    throw new Error("merge takes whole files and ignores no pages spec: extract the pages you need first, then merge (or drop pages to merge whole files)");
  return { op, inputs: [...(inputs as string[])], output, pagesSpec, rotateDeg: deg };
}

export const PDF_OPS_SCRIPT49 = `
import sys, json, os, re
try:
    from pypdf import PdfReader, PdfWriter
except Exception:
    sys.stderr.write("MODULE_MISSING:pypdf"); sys.exit(3)
plan = json.loads(sys.argv[1])
def open_reader(path):
    r = PdfReader(path)
    if r.is_encrypted:
        # Owner-password PDFs often open with the empty user password;
        # a real user password is never guessed.
        try:
            if r.decrypt("") == 0: raise ValueError("PDF is password-protected")
        except ValueError:
            raise
        except Exception:
            raise ValueError("PDF is password-protected")
    return r
def select(reader, spec):
    n = len(reader.pages)
    if not spec: return list(range(n))
    out = []
    for tok in spec.split(","):
        tok = tok.strip().lower()
        def endpoint(t):  # loop84: first+N / last-N endpoints
            if t == "last": return n
            if t == "first": return 1
            if re.fullmatch(r"last-\\d+", t): return n - int(t[5:])
            if re.fullmatch(r"first\\+\\d+", t): return 1 + int(t[6:])
            return int(t)
        if tok in ("odd", "even"):  # loop76
            out.extend(range(0 if tok == "odd" else 1, n, 2)); continue
        ep = r"(?:first(?:\\+\\d+)?|last(?:-\\d+)?|\\+?\\d+)"
        lone = re.fullmatch(ep, tok)
        if lone: out.append(endpoint(tok) - 1); continue
        m84 = re.fullmatch(rf"({ep})?-({ep})?", tok)
        if not m84: raise ValueError(f"bad page token {tok!r}")
        f = 1 if m84.group(1) is None else endpoint(m84.group(1))
        t = n if m84.group(2) is None else endpoint(m84.group(2))
        step = 1 if f <= t else -1
        out.extend(range(f - 1, t - 1 + step, step))
    for i in out:
        if i < 0 or i >= n: raise ValueError(f"page {i+1} out of range 1-{n}")
    if len(out) > 2000: raise ValueError("too many pages selected (cap 2000)")
    return out
def write_new(writer, path):
    # Atomic and never overwriting: write beside the target, then
    # hard-link into place (link fails if the target appeared), so a
    # failure never leaves a partial file blocking the retry.
    tmp = path + f".tmp{os.getpid()}"
    try:
        with open(tmp, "wb") as fh: writer.write(fh)
        os.link(tmp, path)
    finally:
        try: os.unlink(tmp)
        except OSError: pass
written = []
if plan["op"] == "split":
    r = open_reader(plan["inputs"][0])
    pages = list(dict.fromkeys(select(r, plan["pagesSpec"])))  # loop73-test: split 1,1 dedupe
    targets = [(i, plan["output"][:-4] + f"-p{i+1}.pdf") for i in pages]
    for _, path in targets:
        if os.path.exists(path):
            raise ValueError(f"output already exists: {os.path.basename(path)}; pick a new output name (existing files are never overwritten)")
    try:
        for i, path in targets:
            w = PdfWriter(); w.add_page(r.pages[i])
            try:  # loop80: split files keep the source metadata
                if r.metadata: w.add_metadata({k: str(v) for k, v in r.metadata.items() if v})
            except Exception:
                pass
            write_new(w, path)
            written.append({"path": path, "pages": 1})
    except Exception:
        for item in written:
            try: os.unlink(item["path"])
            except OSError: pass
        raise
else:
    w = PdfWriter(); total = 0
    # loop76: refuse absurd merges before writing anything.
    if plan["op"] == "merge":
        probe_total = sum(len(open_reader(s).pages) for s in plan["inputs"])
        if probe_total > 5000: raise ValueError(f"merge would produce {probe_total} pages (cap 5000); split the job")
    for src in plan["inputs"]:
        r = open_reader(src)
        if plan["op"] == "merge":
            # append keeps outlines/metadata of each source.
            w.append(r); total += len(r.pages)
        elif plan["op"] == "rotate":
            # Rotate only the selected pages; every page stays.
            chosen = set(select(r, plan["pagesSpec"]))
            for i, page in enumerate(r.pages):
                if i in chosen: page.rotate(plan["rotateDeg"])
                w.add_page(page); total += 1
        else:  # extract
            for i in select(r, plan["pagesSpec"]):
                w.add_page(r.pages[i]); total += 1
        if src == plan["inputs"][0]:
            try:
                if r.metadata: w.add_metadata({k: str(v) for k, v in r.metadata.items() if v})
            except Exception:
                pass
    write_new(w, plan["output"])
    written.append({"path": plan["output"], "pages": total})
print(json.dumps({"ok": True, "written": written}))
`.trim();

/* Weak models send numbers as strings ("30", "31.2"); coerce those,
   refuse garbage instead of silently falling back to a default. */
export function coerceNum73(value: unknown, name: string): number | undefined {
  if (value == null) return undefined;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  throw new Error(`${name} must be a number`);
}

/* ---------------- weather (pure shaping) ---------------- */

export const WEATHER_CODES49: Record<number, string> = {
  0: "clear", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
  45: "fog", 48: "rime fog", 51: "light drizzle", 53: "drizzle", 55: "dense drizzle",
  56: "light freezing drizzle", 57: "freezing drizzle", /* loop76: WMO 56/57 were "code 56" */
  61: "light rain", 63: "rain", 65: "heavy rain", 66: "freezing rain", 67: "freezing rain",
  71: "light snow", 73: "snow", 75: "heavy snow", 77: "snow grains",
  80: "light showers", 81: "showers", 82: "violent showers", 85: "snow showers", 86: "snow showers",
  95: "thunderstorm", 96: "thunderstorm with hail", 97: "heavy thunderstorm", 99: "thunderstorm with hail",
};
export function shapeWeather49(place: string, j: Record<string, any>, units80: "celsius" | "fahrenheit" = "celsius"): string {
  const cur = j.current ?? {};
  const daily = j.daily ?? {};
  /* loop80: fahrenheit/imperial conversion is local (API stays metric,
     cache shape unchanged). Temperatures °F, wind mph, precip inches. */
  const imp80 = units80 === "fahrenheit";
  /* loop84: null/"" used to coerce to 0 — missing weather_code read
     as "clear", missing temperature as 0, "" wind as "from N".
     Labels are flattened so a place name cannot inject fake lines. */
  const num84 = (v: unknown): number | null =>
    v == null || typeof v === "boolean" || (typeof v === "string" && !v.trim()) ||
    !Number.isFinite(Number(v)) ? null : Number(v);
  const code84 = (v: unknown): string | null => {
    const n = num84(v);
    return n == null ? null : WEATHER_CODES49[n] ?? `code ${n}`;
  };
  const flat84 = (s: unknown): string => String(s ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  const t80 = (v: unknown): string => { const n = num84(v); return n == null ? "?"
    : imp80 ? String(Math.round((n * 9 / 5 + 32) * 10) / 10) : String(n); };
  const deg80 = imp80 ? "°F" : "°C";
  const wind80 = (v: unknown): string => { const n = num84(v); return n == null ? "?"
    : imp80 ? `${Math.round(n * 0.621371 * 10) / 10} mph` : `${n} km/h`; };
  const precip84 = (v: unknown): string => { const n = num84(v); return n == null ? "?"
    : imp80 ? `${Math.round(n / 25.4 * 100) / 100} in` : `${n} mm`; };
  const lines = [
    `Weather for ${flat84(place)} (${flat84(j.timezone) || "local time"}): now ${t80(cur.temperature_2m)}${deg80}` +
    (num84(cur.apparent_temperature) != null ? ` (feels like ${t80(cur.apparent_temperature)}${deg80})` : "") + `, ` +
    `${code84(cur.weather_code) ?? "unknown conditions"}, ` +
    `humidity ${num84(cur.relative_humidity_2m) ?? "?"}%, wind ${wind80(cur.wind_speed_10m)}` +
    /* loop76: compass direction + pressure when the API sent them.
       loop80: normalise -45/405 degrees (was "from undefined"). */
    (num84(cur.wind_direction_10m) != null
      ? ` from ${["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((((num84(cur.wind_direction_10m)! % 360) + 360) % 360) / 45) % 8]}` : "") +
    (num84(cur.wind_gusts_10m) != null ? ` (gusts ${wind80(cur.wind_gusts_10m)})` : "") +
    (num84(cur.precipitation) != null ? `, precipitation ${precip84(cur.precipitation)}` : "") +
    (num84(cur.pressure_msl) != null ? `, pressure ${Math.round(num84(cur.pressure_msl)!)} hPa` : "") + `.`,
  ];
  /* loop76: air quality rides along when present (executor fetches
     it failure-tolerantly; absence never blocks the weather). */
  const aq76 = j.air_quality?.current ?? j.air_quality ?? null;
  if (aq76 && (num84(aq76.us_aqi) != null || num84(aq76.european_aqi) != null || num84(aq76.pm2_5) != null)) {
    lines.push(`Air quality: ` +
      [num84(aq76.us_aqi) != null ? `US AQI ${Math.round(num84(aq76.us_aqi)!)}` : "",
       num84(aq76.european_aqi) != null ? `EU AQI ${Math.round(num84(aq76.european_aqi)!)}` : "",
       num84(aq76.pm2_5) != null ? `PM2.5 ${num84(aq76.pm2_5)} µg/m³` : "",
       num84(aq76.pm10) != null ? `PM10 ${num84(aq76.pm10)} µg/m³` : ""].filter(Boolean).join(", ") + `.`);
  }
  /* loop76: next-24h hourly in 3-hour steps, so "when will it rain
     today" is answerable without a second tool. */
  const hourly76 = j.hourly ?? {};
  /* loop80: without a current time the hourly block cannot be anchored;
     labelling midnight hours "Next 24h" misleads, so skip it. */
  if (Array.isArray(hourly76.time) && hourly76.time.length && typeof cur.time === "string" && cur.time) {
    const nowKey76 = cur.time.slice(0, 13);
    let start76 = hourly76.time.findIndex((t: string) => typeof t === "string" && t.slice(0, 13) >= nowKey76);
    if (start76 < 0) start76 = hourly76.time.length;
    const parts76: string[] = [];
    for (let i = start76; i < Math.min(hourly76.time.length, start76 + 24); i += 3) {
      const t = String(hourly76.time[i]);
      const hh = t.includes("T") ? t.split("T")[1]!.slice(0, 5) : t;
      const prob = num84(hourly76.precipitation_probability?.[i]);
      const hcode84 = code84(hourly76.weather_code?.[i]);
      parts76.push(`${hh} ${t80(hourly76.temperature_2m?.[i])}${deg80}` +
        (hcode84 ? ` ${hcode84}` : "") + (prob != null ? ` ${prob}%` : ""));
    }
    if (parts76.length) lines.push(`Next 24h (3-hourly, precipitation chance): ${parts76.join(" · ")}`);
  }
  const days: string[] = Array.isArray(daily.time) ? daily.time : [];
  const hhmm = (v: unknown): string => typeof v === "string" && v.includes("T") ? v.split("T")[1]!.slice(0, 5) : "";
  days.forEach((d: string, i: number) => {
    lines.push(`${flat84(d)}: ${code84(daily.weather_code?.[i]) ?? "?"}, ` +
      `${t80(daily.temperature_2m_min?.[i])}–${t80(daily.temperature_2m_max?.[i])}${deg80}, ` +
      `precipitation chance ${num84(daily.precipitation_probability_max?.[i]) ?? "?"}%` +
      (num84(daily.precipitation_sum?.[i]) != null ? ` (${precip84(daily.precipitation_sum[i])})` : "") +
      (num84(daily.uv_index_max?.[i]) != null ? `, UV max ${num84(daily.uv_index_max[i])}` : "") +
      /* loop84: a missing sunset used to print "sunset " dangling. */
      (hhmm(daily.sunrise?.[i]) && hhmm(daily.sunset?.[i])
        ? `, sunrise ${hhmm(daily.sunrise[i])} sunset ${hhmm(daily.sunset[i])}`
        : hhmm(daily.sunrise?.[i]) ? `, sunrise ${hhmm(daily.sunrise[i])}`
        : hhmm(daily.sunset?.[i]) ? `, sunset ${hhmm(daily.sunset[i])}` : ""));
  });
  lines.push("Source: Open-Meteo (CC BY 4.0).");
  return lines.join("\n");
}

/* ---------------- registration ---------------- */

export interface Capability49Deps {
  store: PersonalStore;
  guard: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
  backend: SandboxBackend;
  sandboxNetwork?: NetworkMode;
  fetchFn?: typeof fetch;
}

export function registerCapability49Tools(registry: ToolRegistry, deps: Capability49Deps): void {
  const guardFor = (ctx: ToolCallContext): WorkspaceGuard => deps.guardFor?.(ctx) ?? deps.guard;
  const fetchFn = deps.fetchFn ?? fetch;

  const calendarIcs: ToolExecutor = async (args, ctx) => {
    if (args.action != null && typeof args.action !== "string")
      throw new ToolError("bad-args", "action must be preview, import or export");
    const action = typeof args.action === "string" ? args.action.trim().toLowerCase() : "preview";
    /* loop84: stated-but-ignored args refuse by name. */
    for (const k84 of Object.keys(args))
      if (!["action", "path", "text", "output", "days", "timeZone", "confirm"].includes(k84) &&
          args[k84] != null)
        throw new ToolError("bad-args", `${k84} does not apply to calendar_ics; drop it`);
    const user = personalUserKey(ctx.actor);
    const guard = guardFor(ctx);
    if (action === "export") {
      /* loop80: stated preview/import params used to be silently
         ignored on export (and vice versa below). */
      for (const k of ["path", "text", "days", "timeZone", "confirm"] as const)
        if (args[k] != null && args[k] !== false && args[k] !== "") /* loop84 stated-false */
          throw new ToolError("bad-args", `${k} does not apply to action=export; drop it or use action=preview/import`);
      if (args.output != null && typeof args.output !== "string")
        throw new ToolError("bad-args", "output must be a workspace .ics path");
      let outRel = typeof args.output === "string" && args.output.trim() ? args.output.trim() : "calendar-export.ics";
      if (outRel.endsWith("/") || outRel === ".ics")
        throw new ToolError("bad-args", "output must be a new workspace .ics file path, not a folder");
      if (!/\.[a-z0-9]+$/i.test(outRel)) outRel += ".ics"; /* loop80: like pdf_ops */
      if (!/\.ics$/i.test(outRel) || outRel.includes(".."))
        throw new ToolError("bad-args", "output must be a workspace .ics path");
      let abs: string;
      try { abs = guard.resolveWrite(outRel); }
      catch { throw new ToolError("outside-workspace", `output escapes the workspace: ${outRel}`); }
      if (existsSync(abs))
        throw new ToolError("bad-args", `output already exists: ${outRel}; pick a new name (existing files are never overwritten)`);
      const items: IcsItem49[] = [];
      for (const r of deps.store.listReminders(user)) {
        if (r.status === "cancelled" || r.badData) continue;
        const freq = r.repeat === "daily" ? "DAILY" : r.repeat === "weekly" ? "WEEKLY"
          : r.repeat === "monthly" ? "MONTHLY" : r.repeat === "yearly" ? "YEARLY" : ""; /* loopcont50 yearly */
        /* loop76: a monthly anchor on the 31st clamps to month-end
           in Life (Jan31->Feb28->Mar31); plain FREQ=MONTHLY would
           skip short months in other calendars, BYMONTHDAY=-1 is
           the exact equivalent. Only when the UTC day is also 31,
           so DTSTART and the rule cannot drift apart. */
        const rrule76 = freq === "MONTHLY" && new Date(r.dueAt).getUTCDate() === 31
          ? "FREQ=MONTHLY;BYMONTHDAY=-1" : freq ? `FREQ=${freq}` : "";
        items.push({
          uid: `reminder-${r.id}@botwork`, title: r.title, startMs: r.dueAt, /* loop84 namespace */
          ...(rrule76 ? { rrule: rrule76 } : {}),
          ...(r.note ? { description: r.note } : {}),
        });
      }
      for (const t of deps.store.listTodos(user)) {
        if (t.done || !t.dueAt) continue;
        items.push({ uid: `todo-${t.id}@botwork`, title: t.title, startMs: t.dueAt }); /* loop84 */
      }
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, toIcs49(items));
      const rel = guard.relative(abs);
      return {
        text: items.length
          ? `Exported ${items.length} reminder(s)/to-do(s) to ${rel}. Import it into Google/Apple/Outlook calendar.`
          : `Exported 0 reminder(s)/to-do(s) to ${rel} — there was nothing to export (no pending reminders or dated to-dos); the file is an empty calendar.`, /* loop84 */
        details: { path: rel, count: items.length },
        clientDetails: { v: 1, kind: "rich-card", title: rel, blocks: [{ t: "file", ref: { file: rel } }] },
        clientSummary: rel,
      };
    }
    if (action !== "preview" && action !== "import")
      throw new ToolError("bad-args", "action must be preview, import or export");
    if (args.output != null && args.output !== "")
      throw new ToolError("bad-args", "output only applies to action=export; drop it for preview/import"); /* loop80 */
    if (action === "preview" && args.confirm != null && args.confirm !== false && args.confirm !== "false") /* loop84 */
      throw new ToolError("bad-args", "confirm only applies to action=import after the user saw the preview; preview imports nothing");
    if (typeof args.text === "string" && args.text.trim() &&
        typeof args.path === "string" && args.path.trim())
      throw new ToolError("bad-args", "give either path or text, not both (one used to be silently ignored)");
    if (args.text != null && typeof args.text !== "string")
      throw new ToolError("bad-args", "text must be pasted .ics content");
    if (args.path != null && typeof args.path !== "string")
      throw new ToolError("bad-args", "path must be a workspace .ics path");
    let text = typeof args.text === "string" ? args.text : "";
    let encoding84 = "";
    if (!text && typeof args.path === "string" && args.path) {
      let abs: string;
      try { abs = guard.resolveRead(args.path); }
      catch { throw new ToolError("outside-workspace", `path escapes the workspace: ${args.path}`); }
      if (!existsSync(abs)) throw new ToolError("not-found", `file not found: ${args.path}`);
      const st84 = statSync(abs);
      if (!st84.isFile()) throw new ToolError("bad-args", `path is not a file: ${args.path}`); /* loop84 */
      if (st84.size > 5 * 1024 * 1024) throw new ToolError("bad-args", ".ics file over 5MB; split it first");
      const decoded84 = decodeIcsBytes84(readFileSync(abs)); /* loop84 UTF-16/32 */
      text = decoded84.text;
      if (decoded84.encoding !== "UTF-8") encoding84 = decoded84.encoding;
    }
    if (!text.trim()) throw new ToolError("bad-args", "calendar_ics needs path (workspace .ics) or text");
    if (text.length > 5 * 1024 * 1024) throw new ToolError("bad-args", ".ics text over 5MB");
    if (args.timeZone != null && typeof args.timeZone !== "string")
      throw new ToolError("bad-args", "timeZone must be an IANA zone name");
    /* loop76: Windows zone names and /-prefixed IANA names coerce. */
    const tzRaw76 = typeof args.timeZone === "string" && args.timeZone.trim()
      ? args.timeZone.trim().replace(/^\//, "") : DEFAULT_TIME_ZONE307;
    const tz = WIN_TZ73[tzRaw76] || tzRaw76;
    try { new Intl.DateTimeFormat("en", { timeZone: tz }); }
    catch { throw new ToolError("bad-args", `unknown timeZone "${tzRaw76}"`); }
    let daysNum: number | undefined;
    try { daysNum = coerceNum73(args.days, "days"); }
    catch (e) { throw new ToolError("bad-args", e instanceof Error ? e.message : String(e)); }
    const days = daysNum != null ? Math.min(366, Math.max(1, Math.trunc(daysNum))) : DEFAULT_CALENDAR_ICS_DAYS307;
    /* loop76: a clamped window is stated, not silent. */
    const daysNote76 = daysNum != null && Math.trunc(daysNum) !== days
      ? ` (days=${daysNum} clamped to ${days}, the supported 1-366 window)` : "";
    const now = Date.now();
    const { events, warnings } = parseIcs49(text, tz);
    if (encoding84) warnings.push(`file decoded from ${encoding84}`); /* loop84 */
    const candidates = expandIcsCandidates72(events,
      { fromMs: now - DAY, toMs: now + days * DAY, cap: 366, timeZone: tz });
    const shown = candidates.slice(0, 200);
    /* Re-importing the same file must not double every reminder:
       an existing reminder with the same title at the same instant
       counts as already imported. */
    /* loop84: dedupe is location-aware — two same-title/same-time
       events in different rooms both import (candidate dedupe kept
       both since loop80, import then ate the second as a "dup"). */
    const locOfNote84 = (note?: string): string =>
      note?.startsWith("@ ") ? note.slice(2).split("\n")[0]! : "";
    const existing = new Set(deps.store.listReminders(user)
      .filter((r) => r.status !== "cancelled" && !r.badData)
      .map((r) => `${r.title}|${r.dueAt}|${locOfNote84(r.note)}`));
    const dupKey84 = (e: IcsEvent49): string =>
      `${(e.title || "Calendar event").slice(0, 200)}|${e.startMs}|${e.location ?? ""}`;
    const isDup = (e: IcsEvent49): boolean => existing.has(dupKey84(e));
    const dupCount = shown.filter(isDup).length;
    const truncated = candidates.length - shown.length;
    const fmtLocal = new Intl.DateTimeFormat("sv-SE", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false,
    });
    const flat76 = (s: string): string => s.replace(/\s*\n\s*/g, " "); /* loop76: one line per event */
    const alarmText84 = (e: IcsEvent49): string => e.alarmAtMs != null
      ? ` (alarm ${fmtLocal.format(new Date(e.alarmAtMs))})`
      : e.alarmOffsetMs != null
        ? ` (alarm ${Math.abs(Math.round(e.alarmOffsetMs / 60000))}m ${e.alarmOffsetMs <= 0 ? "before" : "after"}${e.alarmRelatedEnd ? " end" : ""})` : "";
    const safeUrl84 = (u?: string): string => u && /^(https?:|mailto:)/i.test(u) ? flat76(u) : "";
    const list = shown.map((e) =>
      `- ${fmtLocal.format(new Date(e.startMs!))} ${tz} ${flat76(e.title ?? "(untitled)")}` +
      `${e.location ? ` @ ${flat76(e.location)}` : ""}` +
      `${e.organizer ? ` (organizer ${flat76(e.organizer)})` : ""}` +
      `${safeUrl84(e.url) ? ` ${safeUrl84(e.url)}` : ""}${alarmText84(e)}` +
      /* loop84: yesterday's events are not "upcoming". */
      `${e.startMs! <= now ? " (past — import skips)" : ""}${isDup(e) ? " (already imported)" : ""}`).join("\n");
    if (action === "preview") {
      return {
        text: `Found ${candidates.length} event(s) in the next ${days} days${daysNote76}` +
          `${shown.some((e) => e.startMs! <= now) ? ` (${shown.filter((e) => e.startMs! <= now).length} already past, import skips those)` : ""}` +
          ` (nothing imported yet — ` + /* loop84 */
          `show the user this list and ask before importing):\n${list || "(none)"}` +
          (truncated > 0 ? `\n…and ${truncated} more beyond the first ${shown.length}; import covers the first ${shown.length} only — narrow days to reach the rest.` : "") +
          (dupCount ? `\n${dupCount} already imported; import skips those.` : "") +
          (warnings.length ? `\nWarnings: ${warnings.map(flat76).join("; ")}` : ""),
        details: { count: candidates.length, duplicates: dupCount, warnings, events: shown.map((e) => ({
          title: e.title ?? "", startMs: e.startMs, endMs: e.endMs, location: e.location ?? "",
          ...(e.organizer ? { organizer: e.organizer } : {}),
          ...(safeUrl84(e.url) ? { url: safeUrl84(e.url) } : {}),
          ...(e.alarmOffsetMs != null ? { alarmOffsetMs: e.alarmOffsetMs } : {}),
          ...(e.alarmAtMs != null ? { alarmAtMs: e.alarmAtMs } : {}),
          past: e.startMs! <= now,
          duplicate: isDup(e) })) },
      };
    }
    /* loop76: weak-model confirm shapes ("true"/1) count; anything
       else still refuses — the consent gate itself is unchanged. */
    const confirm76 = args.confirm === true || args.confirm === 1 ||
      (typeof args.confirm === "string" && args.confirm.trim().toLowerCase() === "true");
    if (!confirm76)
      throw new ToolError("bad-args",
        "import needs confirm=true after the user saw the preview list; run action=preview first and ask");
    let created = 0; let duplicates = 0; const skipped: string[] = [];
    for (const e of shown) {
      if (!e.startMs || e.startMs <= now) { skipped.push(e.title ?? "(untitled)"); continue; }
      if (isDup(e)) { duplicates += 1; continue; }
      try {
        deps.store.createReminder(user, {
          title: (e.title || "Calendar event").slice(0, 200),
          dueAt: e.startMs,
          note: [e.location ? `@ ${e.location}` : "",
            e.endMs != null && e.endMs > e.startMs! ? `ends ${fmtLocal.format(new Date(e.endMs))} ${tz}` : "",
            e.organizer ? `organizer ${e.organizer}` : "",
            safeUrl84(e.url), alarmText84(e).trim().replace(/^\(|\)$/g, ""),
            e.description ?? ""].filter(Boolean).join("\n").slice(0, 500), /* loop84 */
          repeat: "none", timeZone: tz,
        });
        existing.add(dupKey84(e)); /* loop84 */
        created += 1;
      } catch { skipped.push(e.title ?? "(untitled)"); }
    }
    return {
      text: `Imported ${created} event(s) as reminders${duplicates ? `; ${duplicates} already imported, skipped` : ""}` +
        `${skipped.length ? `; skipped ${skipped.length} (past or invalid)` : ""}` +
        `${truncated > 0 ? `; ${truncated} more beyond the first ${shown.length} were NOT imported — narrow days and import again` : ""}.` +
        (warnings.length ? ` Warnings: ${warnings.map(flat76).join("; ")}` : ""),
      details: { created, duplicates, skipped: skipped.length, warnings },
    };
  };
  registry.register({
    name: "calendar_ics",
    description: "Calendar .ics import/export without OAuth. action=preview parses a workspace .ics file (path) or pasted text and lists upcoming events/to-dos — ALWAYS preview and ask the user first; action=import with confirm=true then creates reminders from that list (already-imported events are skipped, never duplicated). action=export writes the user's reminders+to-dos to a NEW workspace .ics file for Google/Apple/Outlook (existing files are never overwritten; pick a new output name if told it exists). Recurring events expand inside the days window (default 90), including edited single occurrences.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["preview", "import", "export"] },
        path: { type: "string", description: "workspace .ics path (preview/import)" },
        text: { type: "string", description: "pasted .ics content (preview/import)" },
        output: { type: "string", description: "workspace .ics output path (export)" },
        days: { type: "number", description: "preview/import window in days, 1-366, default 90" },
        timeZone: { type: "string", description: "IANA zone for floating times, default Asia/Shanghai" },
        confirm: { type: "boolean", description: "import only: true after user confirmed the preview" },
      },
      required: ["action"],
    },
    source: "builtin", riskClass: "write",
  }, calendarIcs);

  const pdfOps: ToolExecutor = async (args, ctx) => {
    const guard = guardFor(ctx);
    let plan: PdfPlan49;
    try { plan = planPdfOp49(args as Record<string, unknown>); }
    catch (e) { throw new ToolError("bad-args", e instanceof Error ? e.message : String(e)); }
    const absInputs = plan.inputs.map((p) => {
      let abs: string;
      try { abs = guard.resolveRead(p); }
      catch { throw new ToolError("outside-workspace", `input escapes the workspace: ${p}`); }
      if (!existsSync(abs)) throw new ToolError("not-found", `file not found: ${p}`);
      const st84 = statSync(abs);
      if (!st84.isFile()) throw new ToolError("bad-args", `input is not a file: ${p}`); /* loop84 */
      /* loop76: an empty .pdf gets a plain answer, not a traceback tail. */
      if (st84.size === 0) throw new ToolError("bad-args", `input PDF is empty (0 bytes): ${p}`);
      return abs;
    });
    let absOutput: string;
    try { absOutput = guard.resolveWrite(plan.output); }
    catch { throw new ToolError("outside-workspace", `output escapes the workspace: ${plan.output}`); }
    if (absInputs.includes(absOutput))
      throw new ToolError("bad-args", "output must differ from inputs (source never overwritten)");
    /* loop84: split's base output existing used to be silently
       left in place while -pN files appeared beside it. */
    if (existsSync(absOutput))
      throw new ToolError("bad-args", `output already exists: ${plan.output}; pick a new name (sources and existing files are never overwritten)`);
    try { mkdirSync(dirname(absOutput), { recursive: true }); }
    catch { throw new ToolError("bad-args", `output folder cannot be created: ${plan.output}`); }
    const wirePlan = { ...plan, inputs: absInputs, output: absOutput };
    let outcome;
    try {
      outcome = await deps.backend.run({
        command: ["python3", "-c", PDF_OPS_SCRIPT49, JSON.stringify(wirePlan)],
        cwd: guard.cwd(), timeoutMs: 120_000, network: deps.sandboxNetwork ?? "off",
      });
    } catch (error) {
      if (error instanceof SandboxError && error.code === "spawn-failed")
        throw new ToolError("module-missing", "python3 is not available in the sandbox; pdf_ops cannot run — no file was written");
      throw error;
    }
    if (outcome.exitCode !== 0) {
      const err = outcome.stderr || "";
      if (err.includes("MODULE_MISSING:pypdf"))
        throw new ToolError("module-missing",
          "PDF engine (pypdf) is not provisioned on this server; pdf_ops is unavailable and no file was written");
      if (/password-protected|encrypted/i.test(err))
        throw new ToolError("bad-args", "PDF is password-protected; unlock it first — pdf_ops never guesses passwords");
      if (/already exists/i.test(err))
        throw new ToolError("bad-args", `${err.trim().split("\n").pop()!.replace(/^ValueError:\s*/, "").slice(0, 300)}; retry with a different output name`);
      /* loop76: corrupt / renamed-non-PDF inputs named plainly. */
      if (/PdfReadError|EOF marker|Invalid PDF|not a PDF|Stream has ended|invalid pdf header/i.test(err))
        throw new ToolError("bad-args", "an input is not a readable PDF (corrupt, truncated, or not really a PDF); no file was written");
      const last = err.trim().split("\n").pop() ?? "";
      throw new ToolError("bad-args", `pdf_ops failed: ${last.slice(0, 300) || `exit ${outcome.exitCode}`}`);
    }
    let written: { path: string; pages: number }[] = [];
    try { written = (JSON.parse(outcome.stdout) as { written: typeof written }).written ?? []; }
    catch { /* handled below: never report success without output */ }
    if (!written.length)
      throw new ToolError("bad-args", "pdf_ops produced no output file; check the input PDF and retry");
    const relWritten = written.map((w) => ({ path: guard.relative(w.path), pages: w.pages }));
    const first = relWritten[0]?.path ?? plan.output;
    return {
      text: `pdf_ops ${plan.op} done: ${relWritten.map((w) => `${w.path} (${w.pages} page(s))`).join(", ")}`,
      details: { written: relWritten },
      clientDetails: { v: 1, kind: "rich-card", title: first, blocks: [{ t: "file", ref: { file: first } }] },
      clientSummary: first,
    };
  };
  registry.register({
    name: "pdf_ops",
    description: "Merge, extract pages, rotate, or split PDFs in the workspace. op=merge (inputs>=2, whole files only — no pages spec), extract/rotate/split (exactly 1 input). pages spec like \"1-3,5,8-,first,last,last-1\" (last-1 = second-last page; extract/split pick those pages; rotate rotates only those pages and keeps the rest; omit = all pages). rotateDeg 90/180/270 (op=rotate only). split writes one file per page named <output>-pN.pdf. Sources and existing files are never overwritten; output must be a new .pdf path — if told it already exists, retry with a different output name.",
    parameters: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["merge", "extract", "rotate", "split"] },
        inputs: { type: "array", items: { type: "string" } },
        output: { type: "string" },
        pages: { type: "string", description: "page spec e.g. 1-3,5,last" },
        rotateDeg: { type: "number", enum: [90, 180, 270] },
      },
      required: ["op", "inputs", "output"],
    },
    source: "builtin", riskClass: "write",
  }, pdfOps);

  const weatherCache = new Map<string, { at: number; text: string; details: Record<string, unknown> }>();
  const weather: ToolExecutor = async (args) => {
    /* loop84: stated-but-ignored args refuse by name (date= used to
       return today's forecast for a historical/future ask). */
    for (const k84 of Object.keys(args))
      if (!["place", "latitude", "longitude", "days", "units", "airQuality"].includes(k84) &&
          args[k84] != null)
        throw new ToolError("bad-args",
          `${k84} does not apply to weather (current + forecast only, no historical/specific-date lookup); drop it`);
    let daysNum: number | undefined, latNum: number | undefined, lonNum: number | undefined;
    try {
      daysNum = coerceNum73(args.days, "days");
      latNum = coerceNum73(args.latitude, "latitude");
      lonNum = coerceNum73(args.longitude, "longitude");
    } catch (e) { throw new ToolError("bad-args", e instanceof Error ? e.message : String(e)); }
    if (args.place != null && typeof args.place !== "string")
      throw new ToolError("bad-args", "place must be a city/place name");
    /* loop80: units / airQuality stated params (used to be ignored:
       asking for fahrenheit silently returned celsius + AQ). */
    const unitsRaw80 = typeof args.units === "string" ? args.units.trim().toLowerCase() : args.units;
    const units80: "celsius" | "fahrenheit" =
      unitsRaw80 == null || ["celsius", "c", "°c", "metric"].includes(unitsRaw80 as string) ? "celsius"
      : ["fahrenheit", "f", "°f", "imperial"].includes(unitsRaw80 as string) ? "fahrenheit"
      : (() => { throw new ToolError("bad-args", "units must be celsius or fahrenheit"); })();
    const aqRaw80 = args.airQuality;
    if (aqRaw80 != null && typeof aqRaw80 !== "boolean" &&
        !(typeof aqRaw80 === "string" && ["true", "false"].includes(aqRaw80.trim().toLowerCase())))
      throw new ToolError("bad-args", "airQuality must be true or false");
    const wantAq80 = !(aqRaw80 === false ||
      (typeof aqRaw80 === "string" && aqRaw80.trim().toLowerCase() === "false"));
    /* A lone coordinate used to be silently dropped for geocoding. */
    if ((latNum == null) !== (lonNum == null))
      throw new ToolError("bad-args", "latitude and longitude must be given together, or give place instead");
    const days = daysNum != null ? Math.min(7, Math.max(1, Math.trunc(daysNum))) : 3;
    /* loop76: asking for 14 days and silently getting 7 misleads. */
    const daysNote76 = daysNum != null && daysNum !== days /* loop84: 2.5 -> 2 stated too */
      ? `\n(Forecast limited to ${days} day(s); ${daysNum} requested.)` : "";
    let lat = latNum ?? NaN;
    let lon = lonNum ?? NaN;
    let place = typeof args.place === "string" ? args.place.trim() : "";
    /* loop76: place given as "31.23,121.47" coordinates. */
    if (!Number.isFinite(lat) && place) {
      const cm = place.match(/^(-?\d{1,3}(?:\.\d+)?)\s*[,，]\s*(-?\d{1,3}(?:\.\d+)?)$/);
      if (cm) { lat = Number(cm[1]); lon = Number(cm[2]); place = ""; }
    }
    if (place.length > 200) throw new ToolError("bad-args", "place name too long (max 200 chars)");
    const userLabel84 = place; /* loop84: only a user-given name is a label */
    const cacheKey = `${place.toLowerCase()}|${lat}|${lon}|${days}|${daysNum ?? ""}|${units80}|${wantAq80}`; /* loop80 */
    const hit = weatherCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 600_000) return { text: hit.text, details: { ...hit.details, cached: true } };
    const getJson = async (url: string): Promise<Record<string, any>> => {
      let res: Response;
      try { res = await fetchFn(url, { signal: AbortSignal.timeout(10000) }); }
      catch { throw new ToolError("external-unavailable", "weather service unreachable (network); try again in a moment"); }
      if (!res.ok) {
        /* loop76: Open-Meteo explains itself in {reason}; surface it. */
        let reason76 = "";
        try { reason76 = String((await res.json() as Record<string, any>).reason ?? ""); } catch { /* keep HTTP status */ }
        throw new ToolError("external-unavailable",
          `weather service answered HTTP ${res.status}${reason76 ? `: ${reason76.slice(0, 200)}` : ""}`);
      }
      try { return await res.json() as Record<string, any>; }
      catch { throw new ToolError("external-unavailable", "weather service answered invalid JSON"); }
    };
    let alternatives: string[] = [];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      if (!place) throw new ToolError("bad-args", "weather needs place (city name) or latitude+longitude");
      /* Place names geocode best in their own language (loop76:
         kana/hangul/cyrillic added to the Chinese case). */
      const lang = /[぀-ヿ]/.test(place) ? "ja"
        : /[가-힣]/.test(place) ? "ko"
        : /[Ѐ-ӿ]/.test(place) ? "ru"
        : /[؀-ۿ]/.test(place) ? "ar" /* loop80 scripts */
        : /[֐-׿]/.test(place) ? "he"
        : /[฀-๿]/.test(place) ? "th"
        : /[ऀ-ॿ]/.test(place) ? "hi"
        : /[㐀-鿿]/.test(place) ? "zh" : "en";
      const geo = await getJson(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=5&language=${lang}&format=json`);
      const results = Array.isArray(geo.results) ? geo.results : [];
      const first = results[0];
      if (!first) throw new ToolError("not-found", `place not found: ${place}; try a city name or latitude+longitude`);
      lat = Number(first.latitude); lon = Number(first.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180)
        throw new ToolError("external-unavailable", `weather service returned no coordinates for ${place}`);
      place = [first.name, first.admin1, first.country].filter(Boolean).join(", ");
      /* Same-name cities: name the other matches so the model can ask
         instead of silently reporting the wrong city's weather. */
      alternatives = [...new Set(results.slice(1)
        .map((r: Record<string, any>) => [r.name, r.admin1, r.country].filter(Boolean).join(", "))
        .filter((s: string) => s && s !== place))];
    } else if (!place) {
      place = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
    }
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180)
      /* loop76: name the likely latitude/longitude swap. */
      throw new ToolError("bad-args",
        Math.abs(lat) > 90 && Math.abs(lat) <= 180 && Math.abs(lon) <= 90
          ? `latitude ${lat} is out of -90..90 — latitude/longitude look swapped; try latitude=${lon}, longitude=${lat}`
          : "latitude must be -90..90 and longitude -180..180");
    const j = await getJson(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,pressure_msl` +
      `&hourly=temperature_2m,weather_code,precipitation_probability` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,uv_index_max,sunrise,sunset` +
      `&timezone=auto&forecast_days=${days}`);
    /* loop76: air quality is a bonus line — its failure (coverage,
       network) never fails the weather answer itself. */
    let airQuality76 = false;
    try {
      if (!wantAq80) throw new Error("air quality not requested"); /* loop80 */
      const aq = await getJson(
        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
        `&current=pm2_5,pm10,european_aqi,us_aqi&timezone=auto`);
      if (aq.current) { j.air_quality = aq; airQuality76 = true; }
    } catch { /* weather stands alone */ }
    let text = shapeWeather49(place, j, units80) + daysNote76;
    /* loop80: place name + coordinates: coordinates win and the name is
       only a label; say so instead of implying the name was geocoded. */
    if (userLabel84 && Number.isFinite(latNum) && Number.isFinite(lonNum))
      text += `\n(Coordinates ${lat}, ${lon} were given, so "${userLabel84.replace(/[\u0000-\u001f\u007f]+/g, " ")}" was used as a label only, not geocoded.)`;
    if (alternatives.length)
      text += `\nOther places with this name: ${alternatives.slice(0, 3).map((s) => s.replace(/[\u0000-\u001f\u007f]+/g, " ")).join("; ")}. ` +
        `If the user meant one of those, call weather again with that fuller name or its latitude+longitude.`;
    const details = { place, latitude: lat, longitude: lon, days, alternatives, airQuality: airQuality76, units: units80 };
    weatherCache.set(cacheKey, { at: Date.now(), text, details });
    if (weatherCache.size > 200) weatherCache.delete(weatherCache.keys().next().value!);
    return { text, details };
  };
  registry.register({
    name: "weather",
    description: "Current weather + next-24h hourly + daily forecast and air quality (Open-Meteo, free, no key) for a place name or latitude/longitude. days 1-7, default 3. units celsius (default) or fahrenheit; airQuality=false drops the air-quality line. Use this for any weather question instead of web search.",
    parameters: {
      type: "object",
      properties: {
        place: { type: "string", description: "city/place name, any language" },
        latitude: { type: "number" }, longitude: { type: "number" },
        days: { type: "number", description: "forecast days 1-7" },
        units: { type: "string", enum: ["celsius", "fahrenheit"], description: "temperature/wind units, default celsius" },
        airQuality: { type: "boolean", description: "include air quality line, default true" },
      },
    },
    source: "builtin", riskClass: "read",
  }, weather);
}
