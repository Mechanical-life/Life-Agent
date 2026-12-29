// loop120 capability batch: sun_position — the Sun's azimuth and
// altitude for a place at a moment, its path across a day (hourly
// table, sunrise/sunset azimuths, solar noon), shadow direction and
// length, and when the Sun reaches a chosen azimuth or altitude —
// zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 150-tool catalog has sun_times (sunrise/sunset
// clock times, no direction), moon_times and solar_terms, but
// nothing answers "上海今天上午九点太阳在哪个方向、高度角多少" /
// "冬至日出在哪个方位" / "我家阳台朝东南，几点太阳转到正南" /
// "一米八的人影子多长、朝哪" for an arbitrary place and date
// offline — the model estimates from memory and is routinely tens
// of degrees off (latitude, declination, equation of time). This
// was registered as a follow-up in REPORT119-cap §5 （太阳方位角）.
// Method: NOAA solar equations (declination + equation of time,
// reused from capability117) -> hour angle -> altitude/azimuth.
// City list and place resolution are capability117's, same as
// moon_times (capability118) already reuses them.
// Honesty rules stated in results: azimuth is from true north,
// clockwise; altitude is geometric (no refraction — near the
// horizon the apparent Sun sits about 0.5° higher); city-centre
// coordinates, so azimuth/altitude are good to about ±0.5° in
// general and worse near the zenith where azimuth swings fast;
// elevation and buildings/terrain blocking the Sun are NOT
// counted; shadow length assumes flat ground and a vertical
// object; a crossing below the horizon is said plainly instead of
// being presented as visible; defaults are stated.
// Pick-not-type: no system-known candidate set here (the user names
// the place/moment), so nothing is auto-filled or auto-run; the
// built-in city list is sun_times op=list.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";
import {
  numField117, readDate117, readPlace117, readTz117,
  resolvePlace117, sunParams117, sunCrossing117, type Place117,
} from "./capability117.js";
import { WEEKDAY_ZH as WEEKDAY120, localPartsInTz as localParts120, pad2 as pad2120, tzOffsetMinutes as offsetMin120 } from "./tz-format.js";

/* ---------- solar position math ---------- */

const RAD120 = Math.PI / 180;
const norm360120 = (d: number): number => ((d % 360) + 360) % 360;
/** Signed smallest angle a-b, in (-180, 180]. */
const angDiff120 = (a: number, b: number): number => {
  const d = norm360120(a - b);
  return d > 180 ? d - 360 : d;
};

export interface SunPos120 {
  azimuth: number; // degrees from true north, clockwise, 0-360
  altitude: number; // geometric degrees above the horizon
  declination: number;
  equationOfTime: number; // minutes
  hourAngle: number; // degrees, negative in the morning
}

/** Sun azimuth/altitude at a place and UTC instant (NOAA equations). */
export function sunPos120(lat: number, lon: number, msUtc: number): SunPos120 {
  const { eqTime, decl } = sunParams117(msUtc);
  const utcMin = ((msUtc / 60000) % 1440 + 1440) % 1440;
  const trueSolarMin = utcMin + eqTime + 4 * lon;
  const hourAngle = angDiff120(trueSolarMin / 4 - 180, 0);
  const latR = lat * RAD120, declR = decl * RAD120, haR = hourAngle * RAD120;
  const altitude = Math.asin(
    Math.sin(latR) * Math.sin(declR)
    + Math.cos(latR) * Math.cos(declR) * Math.cos(haR),
  ) / RAD120;
  const azimuth = norm360120(
    Math.atan2(
      Math.sin(haR),
      Math.cos(haR) * Math.sin(latR) - Math.tan(declR) * Math.cos(latR),
    ) / RAD120 + 180,
  );
  return { azimuth, altitude, declination: decl, equationOfTime: eqTime, hourAngle };
}

const COMPASS120: [string, string][] = [
  ["正北", "N"], ["北北东", "NNE"], ["东北", "NE"], ["东北东", "ENE"],
  ["正东", "E"], ["东南东", "ESE"], ["东南", "SE"], ["南南东", "SSE"],
  ["正南", "S"], ["南南西", "SSW"], ["西南", "SW"], ["西南西", "WSW"],
  ["正西", "W"], ["西北西", "WNW"], ["西北", "NW"], ["北北西", "NNW"],
];

/** 16-point compass name for an azimuth. */
export function compass120(azimuth: number): { zh: string; en: string } {
  const [zh, en] = COMPASS120[Math.round(norm360120(azimuth) / 22.5) % 16]!;
  return { zh, en };
}

const round1120 = (n: number): number => Math.round(n * 10) / 10;
const round2120 = (n: number): number => Math.round(n * 100) / 100;

/**
 * UTC ms for a local wall time, or null when that wall time does not
 * exist (spring-forward gap). `fold` says the wall time occurs twice
 * (fall-back) and which occurrence was picked.
 */
function wallToMs120(
  date: string, hh: number, mm: number, ss: number, tz: string,
): { ms: number; fold?: "first" | "second" } | null {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const wallAsUtc = Date.UTC(y, mo - 1, d, hh, mm, ss);
  let ms = wallAsUtc - offsetMin120(wallAsUtc, tz) * 60000;
  ms = wallAsUtc - offsetMin120(ms, tz) * 60000;
  const back = localParts120(ms, tz);
  const wantClock = `${pad2120(hh)}:${pad2120(mm)}`;
  if (back.date !== date || back.clock !== wantClock) return null;
  // Ambiguous wall time: the same clock also occurs an hour away.
  for (const delta of [-3600000, 3600000]) {
    const other = localParts120(ms + delta, tz);
    if (other.date === date && other.clock === wantClock)
      return { ms, fold: delta < 0 ? "second" : "first" };
  }
  return { ms };
}

/* ---------- tool registration ---------- */

const SPEC120: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation", "操作"],
  place: ["place", "city", "location", "name", "地点", "城市"],
  lat: ["lat", "latitude", "纬度"],
  lon: ["lon", "lng", "longitude", "经度"],
  timeZone: ["timeZone", "timezone", "zone", "tz", "时区"],
  date: ["date", "day", "日期"],
  time: ["time", "clock", "时刻", "时间"],
  datetime: ["datetime", "dateTime", "at", "日期时间"],
  height: ["height", "heightM", "物高", "物体高度"],
  targetAzimuth: ["targetAzimuth", "azimuth", "方位角", "目标方位角"],
  targetAltitude: ["targetAltitude", "altitude", "高度角", "目标高度角"],
};
const OP120: Record<string, string> = {
  at: "at", now: "at", position: "at", shadow: "at",
  "现在": "at", "此刻": "at", "当前": "at", "位置": "at", "方位": "at",
  "影子": "at", "影长": "at", "朝向": "at", "采光": "at",
  day: "day", hourly: "day", path: "day",
  "全天": "day", "一天": "day", "逐时": "day", "日出方位": "day",
  "日落方位": "day", "太阳轨迹": "day",
  when: "when", crossing: "when",
  "何时": "when", "什么时候": "when", "几点": "when", "到达": "when",
};

export function registerCapability120Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const sunPosition: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC120, "sun_position");
    const field = (name: string): unknown => toolSpecField(a, SPEC120, name, "sun_position", "json");
    const presentFields = Object.keys(SPEC120).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      op = typeof opRaw === "string"
        ? OP120[opRaw.trim()] ?? OP120[opRaw.trim().toLowerCase()] : undefined;
      if (!op) bad(`op must be at, day, or when, got "${String(opRaw).slice(0, 40)}"`);
    } else if (field("targetAzimuth") !== undefined || field("targetAltitude") !== undefined) {
      op = "when"; opNote = "（未指定 op，按 target 字段查太阳何时到达）";
    } else if (field("date") !== undefined && field("time") === undefined
      && field("datetime") === undefined && field("height") === undefined) {
      op = "day"; opNote = "（未指定 op，只给了日期，按全天轨迹列）";
    } else {
      op = "at";
    }
    const onlyFields = (names: string[]): void => toolOnlyFields(presentFields, names, `op=${op}`, "op");
    const numField = (name: string, lo: number, hi: number): number | undefined =>
      numField117(field, name, lo, hi);
    const readTz = (): string | undefined => readTz117(field);
    const readPlace = (): { place: Place117; note: string } => readPlace117(field);
    const checkDate = (date: string): void => {
      const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
        bad(`date "${date}" is not a real calendar date`);
      if (y < 1900 || y > 2100) bad(`date year ${y} is outside the supported 1900-2100 range`);
    };
    const readDate = (place: Place117): { date: string; note: string } =>
      readDate117(field, () => place.label, () => localParts120(Date.now(), place.tz).date);
    const footer = (place: Place117): string =>
      `（方位角以正北为 0°、顺时针计；高度角为几何值未含大气折射，地平线附近视位置约高 0.5°；`
      + `${place.source === "city" ? `按${place.label}市中心坐标 ${place.lat}, ${place.lon} 计算，一般约 ±0.5°` : `按坐标 ${place.lat}, ${place.lon} 计算`}`
      + `，接近天顶时方位变化快、误差更大；海拔与建筑/地形遮挡未计；时区 ${place.tz}。`
      + `日出日落时刻与昼长用 sun_times，节气用 solar_terms，月相用 moon_times）`;
    const posText = (p: SunPos120): string => {
      const c = compass120(p.azimuth);
      return `方位角 ${round1120(p.azimuth)}°（${c.zh} ${c.en}），高度角 ${round1120(p.altitude)}°`;
    };
    const posDetail = (p: SunPos120) => ({
      azimuth: round1120(p.azimuth), compass: compass120(p.azimuth).zh,
      compassEn: compass120(p.azimuth).en, altitude: round1120(p.altitude),
      declination: round1120(p.declination), hourAngle: round1120(p.hourAngle),
    });

    if (op === "at") {
      onlyFields(["place", "lat", "lon", "timeZone", "date", "time", "datetime", "height"]);
      const { place, note } = readPlace();
      const heightRaw = field("height");
      const height = heightRaw === undefined ? undefined : numField("height", 0.01, 1000);
      const dtRaw = field("datetime");
      let ms: number;
      let whenNote = "";
      if (dtRaw !== undefined) {
        if (field("date") !== undefined || field("time") !== undefined)
          bad("send either datetime or date+time, not both — which one should win is ambiguous (nothing was done)");
        if (typeof dtRaw !== "string")
          bad("datetime must be a string like \"2026-12-25 09:00\" (local at the place) or with an offset \"2026-12-25T09:00+08:00\"");
        const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?\s*(Z|[+-]\d{2}:?\d{2})?$/i
          .exec((dtRaw as string).trim());
        if (!m)
          bad(`datetime "${(dtRaw as string).slice(0, 40)}" must look like "2026-12-25 09:00" or "2026-12-25T09:00+08:00" (nothing was done)`);
        const [, date, hhS, mmS, ssS, offset] = m as unknown as
          [string, string, string, string, string | undefined, string | undefined];
        checkDate(date);
        const hh = Number(hhS), mm = Number(mmS), ss = Number(ssS ?? 0);
        if (hh > 23 || mm > 59 || ss > 59)
          bad(`datetime time ${hhS}:${mmS} is not a real clock time`);
        if (offset) {
          const iso = `${date}T${hhS}:${mmS}:${pad2120(ss)}`
            + (offset.toUpperCase() === "Z" ? "Z"
              : offset.replace(/^([+-]\d{2})(\d{2})$/, "$1:$2"));
          ms = Date.parse(iso);
          if (!Number.isFinite(ms)) bad(`datetime "${(dtRaw as string).slice(0, 40)}" could not be parsed`);
          whenNote = `（datetime 带时区偏移，按绝对时刻换算到 ${place.tz} 显示）`;
        } else {
          const w = wallToMs120(date, hh, mm, ss, place.tz);
          if (!w)
            bad(`datetime ${date} ${hhS}:${mmS} does not exist in ${place.tz} (spring-forward gap) — pick a time outside the skipped hour (nothing was done)`);
          ms = w!.ms;
          if (w!.fold)
            whenNote = `（${place.tz} 这天 ${hhS}:${mmS} 出现两次，夏令时回拨；按第${w!.fold === "first" ? "一" : "二"}次计）`;
        }
      } else if (field("date") !== undefined || field("time") !== undefined) {
        const { date } = readDate(place);
        const timeRaw = field("time");
        let hh = 12, mm = 0, ss = 0;
        if (timeRaw === undefined) {
          whenNote = "（只给了日期、没给 time，按当地 12:00 计）";
        } else {
          if (typeof timeRaw !== "string"
            || !/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.test(timeRaw.trim()))
            bad("time must be \"HH:MM\" (24-hour local time at the place)");
          const tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((timeRaw as string).trim())!;
          hh = Number(tm[1]); mm = Number(tm[2]); ss = Number(tm[3] ?? 0);
          if (hh > 23 || mm > 59 || ss > 59)
            bad(`time "${(timeRaw as string).slice(0, 20)}" is not a real clock time`);
        }
        const w = wallToMs120(date, hh, mm, ss, place.tz);
        if (!w)
          bad(`${date} ${pad2120(hh)}:${pad2120(mm)} does not exist in ${place.tz} (spring-forward gap) — pick a time outside the skipped hour (nothing was done)`);
        ms = w!.ms;
        if (w!.fold)
          whenNote += `（${place.tz} 这天 ${pad2120(hh)}:${pad2120(mm)} 出现两次，夏令时回拨；按第${w!.fold === "first" ? "一" : "二"}次计）`;
      } else {
        ms = Date.now();
        whenNote = `（未指定时刻，按现在计）`;
      }
      const local = localParts120(ms, place.tz);
      const p = sunPos120(place.lat, place.lon, ms);
      const lines = [
        `${place.label} ${local.date} ${local.clock}（${local.weekday}）太阳位置${opNote}${note}${whenNote}：${posText(p)}`,
      ];
      const details: Record<string, unknown> = {
        op, place: place.label, lat: place.lat, lon: place.lon, timeZone: place.tz,
        date: local.date, clock: local.clock, weekday: local.weekday, ...posDetail(p),
      };
      if (p.altitude > 0) {
        const shadowAz = norm360120(p.azimuth + 180);
        const ratio = 1 / Math.tan(p.altitude * RAD120);
        const sc = compass120(shadowAz);
        lines.push(`太阳在地平线上；影子朝${sc.zh}（方位角 ${round1120(shadowAz)}°），`
          + `平地上每 1 米高影长约 ${round2120(ratio)} 米`
          + (height !== undefined
            ? `；${height} 米高的物体影长约 ${round2120(height * ratio)} 米`
            : ""));
        details.shadowAzimuth = round1120(shadowAz);
        details.shadowCompass = sc.zh;
        details.shadowPerMetre = round2120(ratio);
        if (height !== undefined) {
          details.height = height;
          details.shadowLength = round2120(height * ratio);
        }
      } else {
        const band = p.altitude > -6 ? "民用晨昏蒙影内，天还亮着"
          : p.altitude > -12 ? "航海晨昏蒙影内"
          : p.altitude > -18 ? "天文晨昏蒙影内"
          : "天文夜，完全黑透";
        lines.push(`太阳在地平线下 ${round1120(-p.altitude)}°（${band}），没有影子`
          + (height !== undefined ? "，影长不计" : ""));
        details.belowHorizon = true;
      }
      if (p.altitude > 89)
        lines.push("注意：太阳接近天顶，方位角变化极快，这一刻的方位只作参考");
      lines.push(`太阳赤纬 ${round1120(p.declination)}°`);
      lines.push(footer(place));
      return { text: lines.join("\n"), details };
    }

    if (op === "day") {
      onlyFields(["place", "lat", "lon", "timeZone", "date"]);
      const { place, note } = readPlace();
      const { date, note: dateNote } = readDate(place);
      const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
      const weekday = WEEKDAY120[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]!;
      const lines = [`${place.label} ${date}（${weekday}）太阳全天轨迹${opNote}${note}${dateNote}：`];
      const details: Record<string, unknown> = {
        op, place: place.label, lat: place.lat, lon: place.lon,
        timeZone: place.tz, date, weekday,
      };
      // Sunrise/sunset azimuths at the same crossing instants
      // sun_times reports (zenith 90.833°, refraction included there).
      const rise = sunCrossing117(place.lat, place.lon, y, mo, d, 90.833, "rise");
      const set = sunCrossing117(place.lat, place.lon, y, mo, d, 90.833, "set");
      const eventOf = (r: { utcMin: number } | { never: "above" | "below" }) => {
        if (!("utcMin" in r)) return undefined;
        const ms = Date.UTC(y, mo - 1, d) + Math.round(r.utcMin) * 60000;
        const local = localParts120(ms, place.tz);
        const p = sunPos120(place.lat, place.lon, ms);
        return {
          clock: local.clock
            + (local.date === date ? "" : local.date > date ? "（次日）" : "（前日）"),
          azimuth: round1120(p.azimuth), compass: compass120(p.azimuth).zh,
        };
      };
      const sunrise = eventOf(rise), sunset = eventOf(set);
      if (!sunrise && !sunset) {
        const polar = "never" in rise && rise.never === "above" ? "day" : "night";
        lines.push(polar === "day"
          ? "极昼：太阳整日不落，没有日出日落方位；方位一整天绕一圈"
          : "极夜：太阳整日不升，没有日出日落方位；下面方位都在地平线下");
        details.polar = polar;
      } else {
        if (sunrise) lines.push(`日出 ${sunrise.clock}，方位角 ${sunrise.azimuth}°（${sunrise.compass}）`);
        if (sunset) lines.push(`日落 ${sunset.clock}，方位角 ${sunset.azimuth}°（${sunset.compass}）`);
        if (!sunrise || !sunset)
          lines.push("极昼/极夜交界日：今天只有一次日出或日落");
        if (sunrise) details.sunrise = sunrise;
        if (sunset) details.sunset = sunset;
      }
      // Solar noon (refined once at the event itself).
      let noonUtcMin = 720 - 4 * place.lon
        - sunParams117(Date.UTC(y, mo - 1, d, 12)).eqTime;
      noonUtcMin = 720 - 4 * place.lon
        - sunParams117(Date.UTC(y, mo - 1, d) + noonUtcMin * 60000).eqTime;
      const noonMs = Date.UTC(y, mo - 1, d) + Math.round(noonUtcMin) * 60000;
      const noonLocal = localParts120(noonMs, place.tz);
      const noonPos = sunPos120(place.lat, place.lon, noonMs);
      lines.push(`太阳正午 ${noonLocal.clock}`
        + (noonLocal.date === date ? "" : noonLocal.date > date ? "（次日）" : "（前日）")
        + `，${posText(noonPos)}（全天最高）`);
      details.solarNoon = {
        clock: noonLocal.clock, ...posDetail(noonPos),
      };
      // Hourly table on local wall-clock hours.
      const hourly: Record<string, unknown>[] = [];
      const rows: string[] = [];
      let gapNote = "";
      for (let hh = 0; hh < 24; hh++) {
        const w = wallToMs120(date, hh, 0, 0, place.tz);
        if (!w) {
          gapNote = `（${pad2120(hh)}:00 这天不存在，夏令时跳时，表中跳过）`;
          continue;
        }
        const p = sunPos120(place.lat, place.lon, w.ms);
        const c = compass120(p.azimuth);
        rows.push(`${pad2120(hh)}:00 方位 ${round1120(p.azimuth)}°（${c.zh}）高度 ${round1120(p.altitude)}°${p.altitude <= 0 ? "（地平线下）" : ""}`);
        hourly.push({ clock: `${pad2120(hh)}:00`, ...posDetail(p) });
      }
      lines.push(`逐时（当地整点）${gapNote}：\n${rows.join("\n")}`);
      details.hourly = hourly;
      lines.push(footer(place));
      return { text: lines.join("\n"), details };
    }

    // when: crossings of a target azimuth or altitude on a local date.
    onlyFields(["place", "lat", "lon", "timeZone", "date", "targetAzimuth", "targetAltitude"]);
    const { place, note } = readPlace();
    const { date, note: dateNote } = readDate(place);
    const targetAzRaw = field("targetAzimuth");
    const targetAltRaw = field("targetAltitude");
    if (targetAzRaw !== undefined && targetAltRaw !== undefined)
      bad("send either targetAzimuth or targetAltitude, not both — ask one crossing at a time (nothing was done)");
    if (targetAzRaw === undefined && targetAltRaw === undefined)
      bad("op=when needs targetAzimuth (0-360, from north clockwise) or targetAltitude (-90 to 90) — nothing was done");
    let targetAz: number | undefined;
    let targetAlt: number | undefined;
    let targetNote = "";
    if (targetAzRaw !== undefined) {
      targetAz = numField("targetAzimuth", 0, 360);
      if (targetAz === 360) {
        targetAz = 0;
        targetNote = "（targetAzimuth 360° 即正北 0°）";
      }
    } else {
      targetAlt = numField("targetAltitude", -90, 90);
    }
    const start = wallToMs120(date, 0, 0, 0, place.tz);
    if (!start)
      bad(`${date} 00:00 does not exist in ${place.tz} (spring-forward at midnight) — pick another date (nothing was done)`);
    const dayStart = start!.ms;
    const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
    const nextDate = new Date(Date.UTC(y, mo - 1, d + 1));
    const nextDateStr = `${nextDate.getUTCFullYear()}-${pad2120(nextDate.getUTCMonth() + 1)}-${pad2120(nextDate.getUTCDate())}`;
    const endW = wallToMs120(nextDateStr, 0, 0, 0, place.tz);
    const dayEnd = endW ? endW.ms : dayStart + 86400000;
    const value = (ms: number): number => {
      const p = sunPos120(place.lat, place.lon, ms);
      return targetAz !== undefined
        ? angDiff120(p.azimuth, targetAz)
        : p.altitude - targetAlt!;
    };
    const stepMs = 2 * 60000;
    const crossings: number[] = [];
    let prevMs = dayStart, prevV = value(dayStart);
    let maxAlt = -Infinity, minAlt = Infinity;
    for (let ms = dayStart; ms <= dayEnd; ms += stepMs) {
      const alt = sunPos120(place.lat, place.lon, ms).altitude;
      if (alt > maxAlt) maxAlt = alt;
      if (alt < minAlt) minAlt = alt;
      if (ms === dayStart) continue;
      const v = value(ms);
      // A jump across the ±180° wrap is not a target crossing.
      if (Math.abs(v - prevV) <= 180 && (prevV === 0 || prevV * v < 0)) {
        let lo = prevMs, hi = ms, loV = prevV;
        for (let i = 0; i < 40; i++) {
          const mid = (lo + hi) / 2, midV = value(mid);
          if (loV === 0 || loV * midV <= 0) hi = mid;
          else { lo = mid; loV = midV; }
        }
        const at = (lo + hi) / 2;
        if (!crossings.length || at - crossings[crossings.length - 1]! > 60000)
          crossings.push(at);
      }
      prevMs = ms; prevV = v;
    }
    const weekday = WEEKDAY120[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]!;
    const targetText = targetAz !== undefined
      ? `方位角 ${targetAz}°（${compass120(targetAz).zh}）`
      : `高度角 ${targetAlt}°`;
    const lines = [
      `${place.label} ${date}（${weekday}）太阳到达${targetText}的时刻${opNote}${note}${dateNote}${targetNote}：`,
    ];
    const shown = crossings.slice(0, 8);
    const crossingDetails = shown.map((ms) => {
      const local = localParts120(ms, place.tz);
      const p = sunPos120(place.lat, place.lon, ms);
      return {
        clock: local.clock
          + (local.date === date ? "" : local.date > date ? "（次日）" : "（前日）"),
        ...posDetail(p), belowHorizon: p.altitude <= 0,
      };
    });
    if (!crossings.length) {
      lines.push(targetAlt !== undefined
        ? `这一天太阳到不了高度角 ${targetAlt}°：全天最高约 ${round1120(maxAlt)}°、最低约 ${round1120(minAlt)}°`
        : `这一天太阳方位角不经过 ${targetAz}°（全天高度最高约 ${round1120(maxAlt)}°、最低约 ${round1120(minAlt)}°）`);
    } else {
      for (const c of crossingDetails)
        lines.push(`${c.clock}：方位角 ${c.azimuth}°（${c.compass}），高度角 ${c.altitude}°`
          + (c.belowHorizon ? "（地平线下，看不见，只是方位转到这里）" : ""));
      if (crossings.length > shown.length)
        lines.push(`（共 ${crossings.length} 次，只列前 ${shown.length} 次）`);
    }
    lines.push(footer(place));
    return {
      text: lines.join("\n"),
      details: {
        op, place: place.label, lat: place.lat, lon: place.lon,
        timeZone: place.tz, date, weekday,
        ...(targetAz !== undefined ? { targetAzimuth: targetAz } : { targetAltitude: targetAlt }),
        crossings: crossingDetails, crossingCount: crossings.length,
        maxAltitude: round1120(maxAlt), minAltitude: round1120(minAlt),
      },
    };
  };

  registry.register({
    name: "sun_position",
    description: "The Sun's position and shadow for a place and moment — never estimate these from memory （太阳方位角 高度角 太阳位置 影子 朝向 采光 摄影 日出方位 日落方位 正午太阳）. op=at (default) place （上海/伦敦/London, built-in cities) or lat+lon (+timeZone) + datetime or date+time (default now) + optional height (metres) -> azimuth from true north clockwise with compass name, altitude, shadow direction and length per metre (or for that height); below-horizon/twilight said plainly. op=day place + date (default today there) -> sunrise/sunset azimuths, solar noon, and an hourly azimuth/altitude table. op=when place + date + targetAzimuth (0-360) or targetAltitude -> the clock times the Sun reaches it that day (below-horizon crossings flagged). Geometric altitude, no refraction; city-centre coordinates about ±0.5°, elevation/buildings not counted; lat/lon without timeZone is shown in UTC and said so. For sunrise/sunset times and day length use sun_times; for solar terms use solar_terms; for moon phase use moon_times.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC120).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "at (default), day, or when",
            place: "built-in city name, Chinese or English （上海 / London); or use lat+lon",
            lat: "latitude -90 to 90 (with lon, instead of place)",
            lon: "longitude -180 to 180, east positive (with lat)",
            timeZone: "IANA zone or UTC+08:00; overrides the city zone, required for local times with lat/lon",
            date: "local date YYYY-MM-DD at the place (default today there)",
            time: "local clock HH:MM at the place (op=at, with date)",
            datetime: "\"YYYY-MM-DD HH:MM\" local at the place, or with offset \"2026-12-25T09:00+08:00\" (op=at)",
            height: "object height in metres 0.01-1000 for shadow length (op=at)",
            targetAzimuth: "azimuth 0-360 from north clockwise to find crossings of (op=when)",
            targetAltitude: "altitude -90 to 90 degrees to find crossings of (op=when)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, sunPosition);
}
