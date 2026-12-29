// loop116 capability batch: world_clock — many places at one
// instant, and cross-zone meeting windows — zero new dependencies
// (Intl time-zone data only), no credentials/cost/network,
// read-only (returns text, writes no file).
// Gap evidence: the 146-tool catalog has convert_units (ONE
// datetime in ONE zone converted to ONE other zone; a datetime is
// required) and date_calc (date arithmetic/lunar), but nothing
// answers "纽约现在几点？东京、伦敦、洛杉矶呢？" or "上海、柏林、
// 纽约三地都在上班的时间段是哪几个小时" — the model did that in
// its head and gets daylight-saving wrong (US/EU switch on
// different weekends, southern-hemisphere DST is inverted, some
// zones are +05:45/+13:45). This tool reads the platform IANA
// database through Intl, so offsets/abbreviations/DST are the
// real rules for that date, never a memorised table.
// Honesty rules stated in results: ambiguous abbreviations
// (CST/IST/EST...) refuse instead of guessing; a wall time that
// does not exist (spring-forward gap) refuses; a wall time that
// happens twice (fall-back fold) refuses until fold=earlier/later
// picks one; duplicate zones are de-duplicated and said so;
// meeting windows are exact intersections of each place's local
// work hours (overnight hours supported and stated), capped
// output says the total. Password-strength was considered and
// rejected for this batch: it invites pasting a real password
// into chat/tool arguments.
// Pick-not-type: no system-known candidate set here (the user
// names the places), so nothing is auto-filled or auto-run; the
// default city list is stated whenever it is used.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolIntBoolFields, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

/* ---------- zones ---------- */

export type Zone116 =
  | { kind: "iana"; id: string; label: string }
  | { kind: "fixed"; offsetMin: number; label: string };

const CITY116: Record<string, string> = {
  "北京": "Asia/Shanghai", "上海": "Asia/Shanghai", "广州": "Asia/Shanghai",
  "深圳": "Asia/Shanghai", "成都": "Asia/Shanghai", "杭州": "Asia/Shanghai",
  "武汉": "Asia/Shanghai", "西安": "Asia/Shanghai", "重庆": "Asia/Shanghai",
  "中国": "Asia/Shanghai", "北京时间": "Asia/Shanghai",
  "香港": "Asia/Hong_Kong", "台北": "Asia/Taipei", "台湾": "Asia/Taipei",
  "乌鲁木齐": "Asia/Urumqi", "拉萨": "Asia/Shanghai",
  "东京": "Asia/Tokyo", "大阪": "Asia/Tokyo", "首尔": "Asia/Seoul",
  "新加坡": "Asia/Singapore", "吉隆坡": "Asia/Kuala_Lumpur",
  "曼谷": "Asia/Bangkok", "雅加达": "Asia/Jakarta", "河内": "Asia/Ho_Chi_Minh",
  "马尼拉": "Asia/Manila", "孟买": "Asia/Kolkata", "新德里": "Asia/Kolkata",
  "印度": "Asia/Kolkata", "加德满都": "Asia/Kathmandu", "尼泊尔": "Asia/Kathmandu",
  "迪拜": "Asia/Dubai", "德黑兰": "Asia/Tehran", "伊斯坦布尔": "Europe/Istanbul",
  "莫斯科": "Europe/Moscow", "伦敦": "Europe/London", "巴黎": "Europe/Paris",
  "柏林": "Europe/Berlin", "马德里": "Europe/Madrid", "罗马": "Europe/Rome",
  "阿姆斯特丹": "Europe/Amsterdam", "苏黎世": "Europe/Zurich",
  "开罗": "Africa/Cairo", "约翰内斯堡": "Africa/Johannesburg",
  "拉各斯": "Africa/Lagos", "内罗毕": "Africa/Nairobi",
  "纽约": "America/New_York", "华盛顿": "America/New_York",
  "多伦多": "America/Toronto", "芝加哥": "America/Chicago",
  "丹佛": "America/Denver", "洛杉矶": "America/Los_Angeles",
  "旧金山": "America/Los_Angeles", "西雅图": "America/Los_Angeles",
  "温哥华": "America/Vancouver", "墨西哥城": "America/Mexico_City",
  "圣保罗": "America/Sao_Paulo", "布宜诺斯艾利斯": "America/Argentina/Buenos_Aires",
  "悉尼": "Australia/Sydney", "墨尔本": "Australia/Melbourne",
  "珀斯": "Australia/Perth", "奥克兰": "Pacific/Auckland",
  "檀香山": "Pacific/Honolulu", "夏威夷": "Pacific/Honolulu",
  "beijing": "Asia/Shanghai", "shanghai": "Asia/Shanghai", "china": "Asia/Shanghai",
  "hong kong": "Asia/Hong_Kong", "taipei": "Asia/Taipei", "tokyo": "Asia/Tokyo",
  "seoul": "Asia/Seoul", "singapore": "Asia/Singapore", "bangkok": "Asia/Bangkok",
  "jakarta": "Asia/Jakarta", "manila": "Asia/Manila", "mumbai": "Asia/Kolkata",
  "delhi": "Asia/Kolkata", "kathmandu": "Asia/Kathmandu", "dubai": "Asia/Dubai",
  "tehran": "Asia/Tehran", "istanbul": "Europe/Istanbul", "moscow": "Europe/Moscow",
  "london": "Europe/London", "paris": "Europe/Paris", "berlin": "Europe/Berlin",
  "madrid": "Europe/Madrid", "rome": "Europe/Rome", "amsterdam": "Europe/Amsterdam",
  "zurich": "Europe/Zurich", "cairo": "Africa/Cairo", "lagos": "Africa/Lagos",
  "nairobi": "Africa/Nairobi", "johannesburg": "Africa/Johannesburg",
  "new york": "America/New_York", "nyc": "America/New_York",
  "toronto": "America/Toronto", "chicago": "America/Chicago",
  "denver": "America/Denver", "los angeles": "America/Los_Angeles",
  "san francisco": "America/Los_Angeles", "seattle": "America/Los_Angeles",
  "vancouver": "America/Vancouver", "mexico city": "America/Mexico_City",
  "sao paulo": "America/Sao_Paulo", "sydney": "Australia/Sydney",
  "melbourne": "Australia/Melbourne", "perth": "Australia/Perth",
  "auckland": "Pacific/Auckland", "honolulu": "Pacific/Honolulu",
  "jst": "Asia/Tokyo", "kst": "Asia/Seoul", "hkt": "Asia/Hong_Kong",
  "sgt": "Asia/Singapore", "msk": "Europe/Moscow", "trt": "Europe/Istanbul",
};
const AMBIGUOUS116 = new Set([
  "cst", "ist", "bst", "est", "edt", "pst", "pdt", "mst", "mdt", "hst",
  "akst", "akdt", "cet", "cest", "eet", "eest", "aest", "aedt", "acst",
  "acdt", "awst", "nzst", "nzdt", "sst", "ast", "adt", "nst", "ndt",
]);

const ianaList116 = (): string[] => {
  const f = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] })
    .supportedValuesOf;
  return typeof f === "function" ? f("timeZone") : [];
};

/** Resolve a city name / IANA name / fixed offset to a zone, or throw. */
export function resolveZone116(raw: string): Zone116 {
  const s = raw.trim();
  if (!s) throw new Error("empty place/zone name");
  if (s.length > 80) throw new Error(`"${s.slice(0, 40)}…" is over 80 characters — send a city or IANA zone name`);
  const lower = s.toLowerCase();
  if (AMBIGUOUS116.has(lower))
    throw new Error(`"${s}" is ambiguous (CST = China UTC+8 / US Central / Cuba; IST = India / Israel / Ireland; EST/PST/CET/AEST are fixed offsets that ignore daylight saving) — send a city （纽约/上海） or an IANA name like America/New_York, or a fixed offset like UTC+08:00`);
  const city = CITY116[s] ?? CITY116[lower];
  if (city) return { kind: "iana", id: city, label: s };
  const fixed = /^(?:utc|gmt)\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(s)
    ?? /^([+-])(\d{1,2}):(\d{2})$/.exec(s);
  if (fixed) {
    const sign = fixed[1] === "-" ? -1 : 1;
    const hh = Number(fixed[2]), mm = Number(fixed[3] ?? 0);
    if (hh > 14 || mm > 59 || (hh === 14 && mm > 0))
      throw new Error(`fixed offset "${s}" is out of range (UTC-12:00 to UTC+14:00)`);
    const offsetMin = sign * (hh * 60 + mm);
    return { kind: "fixed", offsetMin, label: `UTC${offsetMin < 0 ? "-" : "+"}${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}` };
  }
  if (/^(utc|gmt|z)$/i.test(s)) return { kind: "fixed", offsetMin: 0, label: "UTC" };
  const wanted = s.replace(/\s+/g, "_");
  const hit = ianaList116().find((z) => z.toLowerCase() === wanted.toLowerCase());
  const candidate = hit ?? wanted;
  try {
    const canon = new Intl.DateTimeFormat("en", { timeZone: candidate })
      .resolvedOptions().timeZone;
    return { kind: "iana", id: canon, label: s === canon ? canon : s };
  } catch {
    throw new Error(`unknown place/zone "${s.slice(0, 40)}" — send a city （上海/东京/纽约/伦敦）, an IANA name like Asia/Shanghai or America/New_York, or a fixed offset like UTC+08:00 (op=list query=… searches zone names)`);
  }
}

const zoneKey116 = (z: Zone116): string =>
  z.kind === "iana" ? `iana:${z.id}` : `fixed:${z.offsetMin}`;

/* ---------- instant <-> wall clock ---------- */

interface Parts116 {
  year: number; month: number; day: number;
  hour: number; minute: number; second: number; weekday: string;
}
const WEEKDAY116: Record<string, string> = {
  Mon: "周一", Tue: "周二", Wed: "周三", Thu: "周四",
  Fri: "周五", Sat: "周六", Sun: "周日",
};

function partsIn116(ms: number, z: Zone116): Parts116 {
  const shifted = z.kind === "fixed" ? ms + z.offsetMin * 60000 : ms;
  const dtf = new Intl.DateTimeFormat("en-GB", {
    ...(z.kind === "iana" ? { timeZone: z.id } : { timeZone: "UTC" }),
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23", weekday: "short",
  });
  const p: Record<string, string> = {};
  for (const part of dtf.formatToParts(new Date(shifted))) p[part.type] = part.value;
  return {
    year: Number(p.year), month: Number(p.month), day: Number(p.day),
    hour: Number(p.hour) % 24, minute: Number(p.minute), second: Number(p.second),
    weekday: p.weekday ?? "",
  };
}

/** UTC offset (minutes, may carry seconds historically) at an instant. */
export function offsetMinutes116(ms: number, z: Zone116): number {
  if (z.kind === "fixed") return z.offsetMin;
  const p = partsIn116(ms, z);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return (wallAsUtc - Math.floor(ms / 1000) * 1000) / 60000;
}

function fmtOffset116(offMin: number): string {
  const sign = offMin < 0 ? "-" : "+";
  const abs = Math.abs(offMin);
  const hh = Math.floor(abs / 60), mm = Math.floor(abs % 60);
  const ss = Math.round((abs - Math.floor(abs)) * 60);
  return `UTC${sign}${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}` +
    (ss ? `:${String(ss).padStart(2, "0")}` : "");
}

function abbrev116(ms: number, z: Zone116): string {
  if (z.kind === "fixed") return z.label;
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: z.id, timeZoneName: "short", hour: "2-digit",
  }).formatToParts(new Date(ms));
  return parts.find((p) => p.type === "timeZoneName")?.value ?? "";
}

/** DST by offset comparison within the local year (stated as inferred). */
function isDst116(ms: number, z: Zone116): boolean {
  if (z.kind === "fixed") return false;
  const year = partsIn116(ms, z).year;
  const offs = [0, 3, 6, 9].map((m) => offsetMinutes116(Date.UTC(year, m, 15, 12), z));
  const max = Math.max(...offs), min = Math.min(...offs);
  return max > min && offsetMinutes116(ms, z) === max;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");
export function formatInZone116(ms: number, z: Zone116): string {
  const p = partsIn116(ms, z);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${WEEKDAY116[p.weekday] ?? p.weekday} ${pad2(p.hour)}:${pad2(p.minute)}`;
}
const dateStr116 = (ms: number, z: Zone116): string => {
  const p = partsIn116(ms, z);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
};

/** All UTC instants whose wall clock in z equals the given wall time:
 *  0 = spring-forward gap, 1 = normal, 2 = fall-back fold. */
export function wallCandidates116(
  y: number, mo: number, d: number, h: number, mi: number, s: number, z: Zone116,
): number[] {
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi, s);
  if (z.kind === "fixed") return [wallAsUtc - z.offsetMin * 60000];
  const offsets = new Set<number>();
  for (const probe of [-36, -12, 0, 12, 36])
    offsets.add(offsetMinutes116(wallAsUtc + probe * 3600000, z));
  const out: number[] = [];
  for (const off of offsets) {
    const cand = wallAsUtc - off * 60000;
    const p = partsIn116(cand, z);
    if (p.year === y && p.month === mo && p.day === d &&
        p.hour === h && p.minute === mi && p.second === s && !out.includes(cand))
      out.push(cand);
  }
  return out.sort((x, y2) => x - y2);
}

/* ---------- meeting windows ---------- */

export interface Window116 { startMs: number; endMs: number }

/** Exact intersection of each zone's local work hours over the range.
 *  workEndMin <= workStartMin means overnight (ends next local day). */
export function meetingWindows116(
  zones: Zone116[], rangeStartMs: number, rangeEndMs: number,
  workStartMin: number, workEndMin: number, includeWeekends: boolean,
): { windows: Window116[]; warnings: string[] } {
  const warnings: string[] = [];
  let current: Window116[] = [{ startMs: rangeStartMs, endMs: rangeEndMs }];
  for (const z of zones) {
    const mine: Window116[] = [];
    // Local dates that can overlap the range (±2 days covers offsets).
    const first = partsIn116(rangeStartMs - 2 * 86400000, z);
    let cursor = Date.UTC(first.year, first.month - 1, first.day);
    const lastMs = rangeEndMs + 2 * 86400000;
    while (cursor <= lastMs) {
      const d = new Date(cursor);
      const y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1, day = d.getUTCDate();
      const dow = d.getUTCDay();
      if (includeWeekends || (dow !== 0 && dow !== 6)) {
        const endCursor = workEndMin > workStartMin ? cursor : cursor + 86400000;
        const ed = new Date(endCursor);
        const startCands = wallCandidates116(y, mo, day,
          Math.floor(workStartMin / 60), workStartMin % 60, 0, z);
        const endCands = wallCandidates116(ed.getUTCFullYear(), ed.getUTCMonth() + 1,
          ed.getUTCDate(), Math.floor(workEndMin / 60) % 24, workEndMin % 60, 0, z);
        if (!startCands.length || !endCands.length) {
          warnings.push(`${z.label} ${y}-${pad2(mo)}-${pad2(day)} 的工作时段边界落在夏令时跳时空档内，该日已跳过`);
        } else {
          // Fold: widest reading (earliest start, latest end), stated once.
          if (startCands.length > 1 || endCands.length > 1)
            warnings.push(`${z.label} ${y}-${pad2(mo)}-${pad2(day)} 工作时段边界在夏令时回拨重复时段内，按最宽口径（最早开始、最晚结束）计`);
          const iv = { startMs: startCands[0]!, endMs: endCands[endCands.length - 1]! };
          if (iv.endMs > iv.startMs) mine.push(iv);
        }
      }
      cursor += 86400000;
    }
    const next: Window116[] = [];
    for (const a of current) for (const b of mine) {
      const s = Math.max(a.startMs, b.startMs), e = Math.min(a.endMs, b.endMs);
      if (e > s) next.push({ startMs: s, endMs: e });
    }
    current = next.sort((x, y2) => x.startMs - y2.startMs);
    if (!current.length) break;
  }
  // Merge touching windows (adjacent days / overnight seams).
  const merged: Window116[] = [];
  for (const w of current) {
    const last = merged[merged.length - 1];
    if (last && w.startMs <= last.endMs) last.endMs = Math.max(last.endMs, w.endMs);
    else merged.push({ ...w });
  }
  return { windows: merged, warnings: [...new Set(warnings)].slice(0, 6) };
}

/* ---------- tool registration ---------- */

const SPEC116: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation"],
  zones: ["zones", "cities", "places", "locations", "zone", "city"],
  datetime: ["datetime", "time", "at", "instant", "timestamp"],
  fromZone: ["fromZone", "from_zone", "sourceZone", "baseZone"],
  fold: ["fold", "occurrence"],
  date: ["date", "day", "startDate"],
  days: ["days", "dayCount"],
  workStart: ["workStart", "work_start", "startHour"],
  workEnd: ["workEnd", "work_end", "endHour"],
  durationMinutes: ["durationMinutes", "duration", "minutes", "meetingMinutes"],
  includeWeekends: ["includeWeekends", "weekends"],
  query: ["query", "q", "search"],
};
const OP116: Record<string, string> = {
  now: "now", current: "now", "现在": "now", "世界时钟": "now", "几点": "now",
  at: "at", convert: "at", "换算": "at", "时区换算": "at", "几点钟": "at",
  meeting: "meeting", overlap: "meeting", "会议": "meeting",
  "开会时间": "meeting", "重叠": "meeting", "共同时间": "meeting",
  list: "list", search: "list", "列表": "list", "搜索时区": "list", "时区列表": "list",
};
const DEFAULT_ZONES116 = ["上海", "东京", "伦敦", "纽约", "洛杉矶"];

export function registerCapability116Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const worldClock: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC116, "world_clock");
    const field = (name: string): unknown => toolSpecField(a, SPEC116, name, "world_clock", "json");
    const presentFields = Object.keys(SPEC116).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    const op = opRaw === undefined ? "now"
      : typeof opRaw === "string" ? OP116[opRaw.trim()] ?? OP116[opRaw.trim().toLowerCase()] : undefined;
    if (!op) bad(`op must be now, at, meeting, or list, got "${String(opRaw).slice(0, 40)}"`);
    const onlyFields = (names: string[]): void => toolOnlyFields(presentFields, names, `op=${op}`, "op");
    const { intField, boolField } = toolIntBoolFields(field, "world_clock", op);

    /** Zones in user order, duplicates removed and said so. */
    const readZones = (required: boolean): { zones: Zone116[]; note: string } => {
      const raw = field("zones");
      if (raw === undefined) {
        if (required)
          bad(`world_clock op=${op} needs zones: an array like ["上海","柏林","纽约"] or a string "上海,柏林,纽约" — nothing was done`);
        const zones = DEFAULT_ZONES116.map((c) => resolveZone116(c));
        return { zones, note: `（未指定地点，用默认五地：${DEFAULT_ZONES116.join("、")}）` };
      }
      let list: unknown[];
      if (Array.isArray(raw)) list = raw;
      else if (typeof raw === "string")
        list = raw.split(/[\n,，、;；]+/).map((s) => s.trim()).filter(Boolean);
      else return bad("zones must be an array of cities/zone names or a comma separated string");
      if (!list.length) bad("zones is empty — send at least one city/zone, or omit zones for the default five");
      if (list.length > 20) bad(`zones has ${list.length} entries — cap is 20 places per call`);
      const zones: Zone116[] = [];
      const dropped: string[] = [];
      for (const [i, x] of list.entries()) {
        if (typeof x !== "string" || !x.trim())
          bad(`zones[${i}] must be a city/zone name string, got ${Array.isArray(x) ? "an array" : typeof x}`);
        let z: Zone116;
        try { z = resolveZone116(x as string); }
        catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
        const dup = zones.find((w) => zoneKey116(w) === zoneKey116(z!));
        if (dup) dropped.push(`${(x as string).trim()}（与 ${dup.label} 同区）`);
        else zones.push(z!);
      }
      return {
        zones,
        note: dropped.length ? `（已去重：${dropped.join("、")}，同区只列一次）` : "",
      };
    };

    const renderInstant = (ms: number, zones: Zone116[], header: string, note: string) => {
      const ref = zones[0]!;
      const refOff = offsetMinutes116(ms, ref);
      const refDate = dateStr116(ms, ref);
      const rows = zones.map((z, i) => {
        const off = offsetMinutes116(ms, z);
        const diffMin = off - refOff;
        const diff = i === 0 ? "（基准）"
          : `（比${ref.label}${diffMin === 0 ? "同偏移" :
              `${diffMin > 0 ? "快" : "慢"} ${Math.floor(Math.abs(diffMin) / 60)} 小时${Math.abs(diffMin) % 60 ? ` ${Math.abs(diffMin) % 60} 分` : ""}`}` +
            `${dateStr116(ms, z) === refDate ? "" :
              dateStr116(ms, z) > refDate ? "，日期晚一天" : "，日期早一天"}）`;
        const dst = isDst116(ms, z) ? "，夏令时中" : "";
        return {
          zone: z.kind === "iana" ? z.id : z.label, label: z.label,
          local: formatInZone116(ms, z), offset: fmtOffset116(off),
          abbrev: abbrev116(ms, z), dst: dst !== "",
          text: `${z.label}：${formatInZone116(ms, z)}（${fmtOffset116(off)}${abbrev116(ms, z) && abbrev116(ms, z) !== fmtOffset116(off) ? ` ${abbrev116(ms, z)}` : ""}${dst}）${diff}`,
        };
      });
      return {
        text: `${header}${note}\n` + rows.map((r) => r.text).join("\n") +
          `\n（同一时刻的各地墙上时间；偏移/夏令时按该日 IANA 时区规则）`,
        details: {
          op, utc: new Date(ms).toISOString(),
          places: rows.map(({ text: _t, ...r }) => r),
        },
      };
    };

    if (op === "now") {
      onlyFields(["zones"]);
      const { zones, note } = readZones(false);
      const ms = Date.now();
      return renderInstant(ms, zones,
        `现在（UTC ${new Date(ms).toISOString().slice(0, 16).replace("T", " ")}）各地时间：`, note);
    }

    if (op === "list") {
      onlyFields(["query"]);
      const qRaw = field("query");
      const all = ianaList116();
      if (qRaw === undefined) {
        const cities = [...new Set(Object.keys(CITY116).filter((k) => /[一-鿿]/.test(k)))];
        return {
          text: `可直接用城市名：${cities.join("、")} 等；也可写 IANA 名（如 Asia/Shanghai、America/New_York、Europe/London）或固定偏移 UTC+08:00。IANA 时区共 ${all.length} 个，用 op=list query=america 搜索。未指定地点时默认五地：${DEFAULT_ZONES116.join("、")}。`,
          details: { op, ianaCount: all.length, defaultZones: DEFAULT_ZONES116 },
        };
      }
      if (typeof qRaw !== "string" || !qRaw.trim())
        bad("query must be a non-empty string like \"america\" or \"纽约\"");
      const q = (qRaw as string).trim();
      if (q.length > 80) bad("query is over 80 characters — send a short search word");
      const cityHits = Object.entries(CITY116)
        .filter(([k]) => k.toLowerCase().includes(q.toLowerCase()))
        .map(([k, v]) => `${k} → ${v}`);
      const zoneHits = all.filter((z) => z.toLowerCase().includes(q.toLowerCase().replace(/\s+/g, "_")));
      const shown = [...cityHits, ...zoneHits].slice(0, 50);
      const total = cityHits.length + zoneHits.length;
      if (!total)
        bad(`no city/zone matches "${q.slice(0, 40)}" — try an English fragment like "america"/"europe", a Chinese city name, or a fixed offset like UTC+08:00 (nothing was done)`);
      return {
        text: `匹配「${q}」共 ${total} 条${total > shown.length ? `，只列前 ${shown.length} 条（截断已明说，缩小 query 看全）` : ""}：\n${shown.join("\n")}`,
        details: { op, query: q, total, shown },
      };
    }

    if (op === "at") {
      onlyFields(["zones", "datetime", "fromZone", "fold"]);
      const dtRaw = field("datetime");
      if (dtRaw === undefined)
        bad("world_clock op=at needs datetime: \"2026-12-26 09:00\" (wall time in fromZone, default 上海）, an ISO instant with offset, or an epoch timestamp — nothing was done");
      const { zones, note } = readZones(false);
      let ms: number;
      let header: string;
      if (typeof dtRaw === "number") {
        if (!Number.isFinite(dtRaw)) bad("datetime timestamp must be a finite number");
        if (field("fromZone") !== undefined || field("fold") !== undefined)
          bad("an epoch timestamp is already an absolute instant — fromZone/fold do not apply; remove them (nothing was done)");
        const isSeconds = Math.abs(dtRaw as number) < 1e11;
        ms = isSeconds ? (dtRaw as number) * 1000 : (dtRaw as number);
        header = `时间戳 ${dtRaw}（按${isSeconds ? "秒" : "毫秒"}解释）对应各地时间：`;
      } else if (typeof dtRaw === "string") {
        const s = dtRaw.trim();
        const iso = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})$/.exec(s);
        const wall = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
        const validDate = (y: number, mo: number, d: number): boolean => {
          const dt = new Date(Date.UTC(y, mo - 1, d));
          return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
        };
        if (iso) {
          if (field("fromZone") !== undefined || field("fold") !== undefined)
            bad("datetime already carries its own offset — fromZone/fold would be ignored; remove them (nothing was done)");
          const [, y, mo, d, h, mi, sec, off] = iso;
          if (!validDate(+y!, +mo!, +d!) || +h! > 23 || +mi! > 59 || +(sec ?? 0) > 59)
            bad(`datetime "${s.slice(0, 40)}" is not a real date/time — check month/day/hour ranges`);
          ms = Date.parse(s.replace(" ", "T"));
          if (!Number.isFinite(ms)) bad(`datetime "${s.slice(0, 40)}" could not be parsed`);
          header = `${s} 对应各地时间：`;
          void off;
        } else if (wall) {
          const [, y, mo, d, h, mi, sec] = wall;
          const yy = +y!, mm = +mo!, dd = +d!;
          const hh = h === undefined ? 0 : +h, mn = mi === undefined ? 0 : +mi;
          const ss = sec === undefined ? 0 : +sec;
          if (!validDate(yy, mm, dd) || hh > 23 || mn > 59 || ss > 59)
            bad(`datetime "${s.slice(0, 40)}" is not a real date/time — check month/day/hour ranges (e.g. Feb has no 30th)`);
          if (yy < 1970 || yy > 2100)
            bad(`datetime year ${yy} is outside the supported 1970-2100 range`);
          const fromRaw = field("fromZone");
          let from: Zone116;
          try { from = resolveZone116(fromRaw === undefined ? "上海" : String(fromRaw)); }
          catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
          if (fromRaw !== undefined && typeof fromRaw !== "string")
            bad("fromZone must be a city/zone name string like 上海 or America/New_York");
          const cands = wallCandidates116(yy, mm, dd, hh, mn, ss, from!);
          const shownWall = `${yy}-${pad2(mm)}-${pad2(dd)} ${pad2(hh)}:${pad2(mn)}${ss ? `:${pad2(ss)}` : ""}`;
          if (!cands.length)
            bad(`${from!.label} ${shownWall} does not exist — clocks jump forward over it that day (daylight-saving gap); pick a time outside the skipped hour (nothing was done)`);
          if (cands.length > 1) {
            const foldRaw = field("fold");
            const fold = foldRaw === undefined ? undefined
              : ["earlier", "first", "第一次", "夏令时"].includes(String(foldRaw).trim().toLowerCase()) ? 0
              : ["later", "second", "第二次", "标准时"].includes(String(foldRaw).trim().toLowerCase()) ? 1
              : undefined;
            if (fold === undefined)
              bad(`${from!.label} ${shownWall} happens twice that day (daylight-saving fall-back): earlier = UTC ${new Date(cands[0]!).toISOString()}, later = UTC ${new Date(cands[1]!).toISOString()} — send fold=earlier or fold=later to pick one (nothing was done)`);
            ms = cands[fold!]!;
          } else {
            if (field("fold") !== undefined)
              bad(`fold does not apply — ${from!.label} ${shownWall} happens only once; remove fold (nothing was done)`);
            ms = cands[0]!;
          }
          header = `${from!.label} ${shownWall}${h === undefined ? "（日期按当地 00:00 计）" : ""}${fromRaw === undefined ? "（fromZone 未指定，按上海计）" : ""} 对应各地时间：`;
        } else {
          return bad(`datetime "${s.slice(0, 40)}" is not understood — write "2026-12-26 09:00" (wall time in fromZone), "2026-12-26T09:00:00+08:00", or an epoch timestamp number`);
        }
      } else {
        return bad("datetime must be a string or an epoch timestamp number");
      }
      if (ms! < Date.UTC(1970, 0, 1) || ms! > Date.UTC(2100, 11, 31))
        bad("datetime is outside the supported 1970-2100 range");
      return renderInstant(ms!, zones, header!, note);
    }

    // meeting
    onlyFields(["zones", "date", "days", "workStart", "workEnd", "durationMinutes", "includeWeekends"]);
    const { zones, note } = readZones(true);
    if (zones.length < 2)
      bad("op=meeting needs at least 2 different places to overlap — for one place use op=now or op=at (nothing was done)");
    const days = intField("days", 1, 14) ?? 1;
    const duration = intField("durationMinutes", 1, 1440) ?? 30;
    const includeWeekends = boolField("includeWeekends") ?? true;
    const parseClock = (name: string, dflt: string, allow24: boolean): number => {
      const v = field(name);
      if (v === undefined) {
        const [h, m] = dflt.split(":").map(Number);
        return h! * 60 + m!;
      }
      let mins: number;
      if (typeof v === "number" && Number.isFinite(v)) {
        mins = Math.round(v * 60);
        if (Math.abs(v * 60 - mins) > 1e-9)
          bad(`${name}=${v} is not a whole minute — write "09:30" instead`);
      } else if (typeof v === "string") {
        const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(v.trim());
        if (!m) return bad(`${name} "${v.slice(0, 40)}" is not a clock time — write "09:00"`);
        mins = Number(m[1]) * 60 + Number(m[2] ?? 0);
        if (Number(m[2] ?? 0) > 59) bad(`${name} "${v.slice(0, 40)}" has minutes over 59`);
      } else return bad(`${name} must be a clock string like "09:00" or an hour number`);
      const cap = allow24 ? 1440 : 1439;
      if (mins < 0 || mins > cap)
        bad(`${name} must be within 00:00-${allow24 ? "24:00" : "23:59"}`);
      return mins;
    };
    const workStart = parseClock("workStart", "09:00", false);
    const workEnd = parseClock("workEnd", "18:00", true);
    if (workStart === workEnd)
      bad("workStart equals workEnd — that is either zero hours or 24 hours; send different times (nothing was done)");
    const overnight = workEnd < workStart;
    const ref = zones[0]!;
    const dateRaw = field("date");
    let startDate: string;
    if (dateRaw === undefined) startDate = dateStr116(Date.now(), ref);
    else {
      if (typeof dateRaw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateRaw.trim()))
        bad("date must be \"YYYY-MM-DD\" (the first day, in the first place's local date)");
      startDate = (dateRaw as string).trim();
      const [y, mo, d] = startDate.split("-").map(Number);
      const dt = new Date(Date.UTC(y!, mo! - 1, d!));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo! - 1 || dt.getUTCDate() !== d)
        bad(`date "${startDate}" is not a real calendar date`);
      if (y! < 1970 || y! > 2100) bad(`date year ${y} is outside the supported 1970-2100 range`);
    }
    const [sy, smo, sd] = startDate.split("-").map(Number);
    const rangeStartCands = wallCandidates116(sy!, smo!, sd!, 0, 0, 0, ref);
    if (!rangeStartCands.length)
      bad(`${ref.label} ${startDate} 00:00 does not exist (daylight-saving gap at midnight) — pick the next date (nothing was done)`);
    const rangeStart = rangeStartCands[0]!;
    const endDateObj = new Date(Date.UTC(sy!, smo! - 1, sd!) + days * 86400000);
    const rangeEndCands = wallCandidates116(
      endDateObj.getUTCFullYear(), endDateObj.getUTCMonth() + 1, endDateObj.getUTCDate(),
      0, 0, 0, ref);
    const rangeEnd = rangeEndCands.length ? rangeEndCands[rangeEndCands.length - 1]!
      : rangeStart + days * 86400000;
    const { windows, warnings } = meetingWindows116(
      zones, rangeStart, rangeEnd, workStart, workEnd, includeWeekends);
    const clock = (mins: number): string =>
      `${pad2(Math.floor(mins / 60) % 24)}:${pad2(mins % 60)}`;
    const rule = `各地当地 ${clock(workStart)}–${clock(workEnd)}${overnight ? "（跨夜，结束在次日）" : ""}、${includeWeekends ? "含周末" : "不含周末（各地当地周六日排除）"}、至少 ${duration} 分钟`;
    const usable = windows.filter((w) => w.endMs - w.startMs >= duration * 60000);
    const longest = windows.length
      ? Math.max(...windows.map((w) => Math.round((w.endMs - w.startMs) / 60000))) : 0;
    if (!usable.length) {
      const hint = zones.map((z) => {
        const c = wallCandidates116(sy!, smo!, sd!,
          Math.floor(workStart / 60), workStart % 60, 0, z);
        return c.length ? `${z.label} ${clock(workStart)} = ${ref.label} ${formatInZone116(c[0]!, ref).slice(11)}` : "";
      }).filter(Boolean).join("；");
      return {
        text: `${zones.map((z) => z.label).join("、")} 在 ${startDate} 起 ${days} 天内没有共同窗口${note}（${rule}）。` +
          (windows.length ? `有重叠但最长只有 ${longest} 分钟，不够 ${duration} 分钟。` : "工作时段完全不重叠。") +
          (hint ? `\n参考（${startDate} 各地开始上班时刻）：${hint}。放宽 workStart/workEnd、减小 durationMinutes 或增加 days 再试。` : "") +
          (warnings.length ? `\n注意：${warnings.join("；")}` : ""),
        details: { op, zones: zones.map((z) => z.label), startDate, days, overnight, windows: [], longestMinutes: longest },
      };
    }
    const shown = usable.slice(0, 20);
    const lines = shown.map((w, i) => {
      const mins = Math.round((w.endMs - w.startMs) / 60000);
      const per = zones.map((z) =>
        `${z.label} ${formatInZone116(w.startMs, z)}–${formatInZone116(w.endMs, z).slice(11)}`).join("；");
      return `${i + 1}. ${per}（${mins >= 60 ? `${Math.floor(mins / 60)} 小时${mins % 60 ? ` ${mins % 60} 分` : ""}` : `${mins} 分钟`}）`;
    });
    return {
      text: `${zones.map((z) => z.label).join("、")} 共同窗口（${startDate} 起 ${days} 天，${rule}）${note}：\n` +
        lines.join("\n") +
        (usable.length > shown.length
          ? `\n（共 ${usable.length} 个窗口，只列前 ${shown.length} 个，截断已明说）` : "") +
        (warnings.length ? `\n注意：${warnings.join("；")}` : "") +
        `\n（窗口为各地当地工作时段的精确交集，夏令时按该日规则）`,
      details: {
        op, zones: zones.map((z) => z.label), startDate, days,
        workStart: clock(workStart), workEnd: clock(workEnd), overnight,
        includeWeekends, durationMinutes: duration,
        totalWindows: usable.length,
        windows: shown.map((w) => ({
          startUtc: new Date(w.startMs).toISOString(),
          endUtc: new Date(w.endMs).toISOString(),
          minutes: Math.round((w.endMs - w.startMs) / 60000),
        })),
      },
    };
  };

  registry.register({
    name: "world_clock",
    description: "World clock and cross-zone meeting windows — never work out time zones or daylight saving in your head （世界时钟 现在几点 各地时间 时区 开会时间 会议时间 共同时间 夏令时）. op=now (default) zones [cities] -> current local date/time, UTC offset, abbreviation and DST state in each place (default 上海/东京/伦敦/纽约/洛杉矶）. op=at datetime \"2026-12-26 09:00\" + fromZone （上海） + zones -> that same instant in every place; ISO with offset and epoch timestamps also accepted; nonexistent (spring-forward) and twice-occurring (fall-back, needs fold=earlier/later) wall times refuse honestly. op=meeting zones [上海，柏林，纽约] + date + days + workStart/workEnd (local hours each place, default 09:00-18:00, overnight allowed) + durationMinutes -> exact windows when every place is inside work hours. op=list query -> search city/IANA zone names. Places may be Chinese/English city names, IANA names (America/New_York), or fixed offsets (UTC+08:00); ambiguous abbreviations (CST/EST) refuse. For converting ONE datetime between TWO zones convert_units also works.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC116).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "now (default), at, meeting, or list",
            zones: "array of cities/IANA zones/fixed offsets, or \"上海，纽约，伦敦\" string (first = reference)",
            datetime: "\"2026-12-26 09:00\" wall time in fromZone, ISO with offset, or epoch timestamp (op=at)",
            fromZone: "zone the wall datetime is in (op=at, default 上海）",
            fold: "earlier or later when the wall time happens twice at fall-back (op=at)",
            date: "first day YYYY-MM-DD in the first place's local date (op=meeting, default today there)",
            days: "how many days to search 1-14 (op=meeting, default 1)",
            workStart: "local work start \"09:00\" in every place (op=meeting)",
            workEnd: "local work end \"18:00\"; earlier than workStart = overnight (op=meeting)",
            durationMinutes: "minimum window length (op=meeting, default 30)",
            includeWeekends: "default true; false excludes each place's Sat/Sun (op=meeting)",
            query: "search word for city/zone names (op=list)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, worldClock);
}
