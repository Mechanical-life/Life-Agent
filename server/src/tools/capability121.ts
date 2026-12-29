// loop121 capability batch: geo_distance — straight-line
// (great-circle) distance and bearing between two places, the
// destination point reached by travelling a bearing for a distance,
// and ranking candidate places by distance from an origin — zero
// new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 151-tool catalog has geo_track (statistics of a
// GPX/KML track file only), sun_position (the Sun's bearing, not a
// place's), weather/world_clock (conditions and clocks), but
// nothing answers "上海到北京直线多远、朝哪个方向" / "从上海往
// 东南走 500 公里到哪" / "杭州南京苏州离上海哪个最近" offline —
// the model estimates from memory and is routinely hundreds of
// kilometres or tens of degrees off. City list and place
// resolution are capability117's (same reuse as moon_times and
// sun_position); the 16-point compass is capability120's.
// Honesty rules stated in results: spherical Earth (R=6371 km),
// city-centre coordinates, straight-line great-circle distance —
// NOT road/rail/flight-route distance, which is longer; the
// bearing is the initial great-circle bearing and changes along
// the way (final bearing also given); elevation not counted;
// identical points have no bearing and that is said plainly
// instead of printing a fake direction; near-antipodal bearings
// and midpoints are unstable and flagged. No default origin: a
// missing endpoint is refused, never silently assumed.
// Pick-not-type: no system-known candidate set here (the user
// names the places), so nothing is auto-filled or auto-run.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolNestedKeysGuard, toolCheckedParsers, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";
import { resolvePlace117, type Place117 } from "./capability117.js";
import { compass120 } from "./capability120.js";

/* ---------- great-circle math (spherical Earth) ---------- */

const RAD121 = Math.PI / 180;
const EARTH_R121 = 6371.0088; // IUGG mean radius, km
const HALF_CIRC121 = Math.PI * EARTH_R121; // antipodal distance, km
const norm360121 = (d: number): number => ((d % 360) + 360) % 360;
const normLon121 = (d: number): number => ((d + 540) % 360) - 180;
const round1121 = (n: number): number => Math.round(n * 10) / 10;
const round3121 = (n: number): number => Math.round(n * 1000) / 1000;

export interface GeoPoint121 { lat: number; lon: number }
export interface GeoBetween121 {
  distanceKm: number;
  initialBearing: number | null; // null when identical points
  finalBearing: number | null;
  midpoint: GeoPoint121 | null; // null near the antipode
}

/** Great-circle distance/bearings/midpoint between two points. */
export function geoBetween121(a: GeoPoint121, b: GeoPoint121): GeoBetween121 {
  const lat1 = a.lat * RAD121, lat2 = b.lat * RAD121;
  const dLat = (b.lat - a.lat) * RAD121;
  const dLon = (b.lon - a.lon) * RAD121;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const ang = 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  const distanceKm = EARTH_R121 * ang;
  if (distanceKm < 0.001)
    return { distanceKm, initialBearing: null, finalBearing: null, midpoint: { ...a } };
  const bearing = (fromLat: number, toLat: number, dl: number): number =>
    norm360121(Math.atan2(
      Math.sin(dl) * Math.cos(toLat),
      Math.cos(fromLat) * Math.sin(toLat)
        - Math.sin(fromLat) * Math.cos(toLat) * Math.cos(dl),
    ) / RAD121);
  const initialBearing = bearing(lat1, lat2, dLon);
  const finalBearing = norm360121(bearing(lat2, lat1, -dLon) + 180);
  let midpoint: GeoPoint121 | null = null;
  if (ang / RAD121 < 179.5) {
    const bx = Math.cos(lat2) * Math.cos(dLon);
    const by = Math.cos(lat2) * Math.sin(dLon);
    midpoint = {
      lat: Math.atan2(
        Math.sin(lat1) + Math.sin(lat2),
        Math.sqrt((Math.cos(lat1) + bx) ** 2 + by ** 2),
      ) / RAD121,
      lon: normLon121(a.lon + Math.atan2(by, Math.cos(lat1) + bx) / RAD121),
    };
  }
  return { distanceKm, initialBearing, finalBearing, midpoint };
}

/** Point reached from a start along an initial bearing for km. */
export function geoDestination121(
  start: GeoPoint121, bearingDeg: number, distanceKm: number,
): GeoPoint121 & { finalBearing: number } {
  const ang = distanceKm / EARTH_R121;
  const brg = bearingDeg * RAD121;
  const lat1 = start.lat * RAD121, lon1 = start.lon * RAD121;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(ang)
    + Math.cos(lat1) * Math.sin(ang) * Math.cos(brg),
  );
  const lon2 = lon1 + Math.atan2(
    Math.sin(brg) * Math.sin(ang) * Math.cos(lat1),
    Math.cos(ang) - Math.sin(lat1) * Math.sin(lat2),
  );
  const dest = { lat: lat2 / RAD121, lon: normLon121(lon2 / RAD121) };
  const back = geoBetween121(dest, start).initialBearing;
  return { ...dest, finalBearing: back === null ? bearingDeg : norm360121(back + 180) };
}

/* ---------- tool registration ---------- */

const SPEC121: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation", "操作"],
  from: ["from", "fromPlace", "origin", "start", "起点", "出发地", "从"],
  to: ["to", "toPlace", "end", "终点", "目的地", "到"],
  fromLat: ["fromLat", "fromLatitude", "起点纬度"],
  fromLon: ["fromLon", "fromLng", "fromLongitude", "起点经度"],
  toLat: ["toLat", "toLatitude", "终点纬度"],
  toLon: ["toLon", "toLng", "toLongitude", "终点经度"],
  bearing: ["bearing", "azimuth", "heading", "direction", "方位角", "方向", "朝向"],
  distance: ["distance", "距离"],
  distanceKm: ["distanceKm", "公里", "公里数"],
  unit: ["unit", "单位"],
  places: ["places", "candidates", "候选地点", "地点列表"],
};
const OP121: Record<string, string> = {
  between: "between", distance: "between", dist: "between",
  "距离": "between", "两地": "between", "直线距离": "between",
  "多远": "between", "相距": "between",
  destination: "destination", dest: "destination", reach: "destination",
  "到达点": "destination", "往哪走": "destination", "推算终点": "destination",
  nearest: "nearest", rank: "nearest", closest: "nearest",
  "最近": "nearest", "哪个近": "nearest", "排序": "nearest", "远近": "nearest",
};
const COMPASS_WORD121: Record<string, number> = {
  "正北": 0, "北": 0, "北北东": 22.5, "东北": 45, "东北东": 67.5,
  "正东": 90, "东": 90, "东南东": 112.5, "东南": 135, "南南东": 157.5,
  "正南": 180, "南": 180, "南南西": 202.5, "西南": 225, "西南西": 247.5,
  "正西": 270, "西": 270, "西北西": 292.5, "西北": 315, "北北西": 337.5,
  n: 0, north: 0, nne: 22.5, ne: 45, northeast: 45, ene: 67.5,
  e: 90, east: 90, ese: 112.5, se: 135, southeast: 135, sse: 157.5,
  s: 180, south: 180, ssw: 202.5, sw: 225, southwest: 225, wsw: 247.5,
  w: 270, west: 270, wnw: 292.5, nw: 315, northwest: 315, nnw: 337.5,
};
const UNIT121: Record<string, { km: number; label: string }> = {
  km: { km: 1, label: "公里" }, "公里": { km: 1, label: "公里" },
  "千米": { km: 1, label: "公里" },
  mi: { km: 1.609344, label: "英里" }, mile: { km: 1.609344, label: "英里" },
  miles: { km: 1.609344, label: "英里" }, "英里": { km: 1.609344, label: "英里" },
  m: { km: 0.001, label: "米" }, "米": { km: 0.001, label: "米" },
  "里": { km: 0.5, label: "里" },
  nmi: { km: 1.852, label: "海里" }, "海里": { km: 1.852, label: "海里" },
};

export function registerCapability121Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const geoDistance: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC121, "geo_distance");
    const field = (name: string): unknown => toolSpecField(a, SPEC121, name, "geo_distance", "json");
    const presentFields = Object.keys(SPEC121).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      op = typeof opRaw === "string"
        ? OP121[opRaw.trim()] ?? OP121[opRaw.trim().toLowerCase()] : undefined;
      if (!op) bad(`op must be between, destination, or nearest, got "${String(opRaw).slice(0, 40)}"`);
    } else if (field("places") !== undefined) {
      op = "nearest"; opNote = "（未指定 op，按 places 字段排远近）";
    } else if (field("bearing") !== undefined || field("distance") !== undefined
      || field("distanceKm") !== undefined) {
      op = "destination"; opNote = "（未指定 op，按 bearing/distance 字段推算到达点）";
    } else {
      op = "between";
    }
    const onlyFields = (names: string[]): void => toolOnlyFields(presentFields, names, `op=${op}`, "op");
    const { numValue } = toolCheckedParsers(field);
    const resolveCity = (raw: string): Place117 => {
      try { return resolvePlace117(raw); }
      catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return bad(msg.replace(" (op=list shows all); for anywhere else send lat+lon (and timeZone) instead",
          "; for anywhere else send fromLat/fromLon or toLat/toLon coordinates instead"));
      }
    };
    interface NamedPoint extends GeoPoint121 { label: string; source: "city" | "coords" }
    const readPoint = (side: "from" | "to"): NamedPoint => {
      const placeRaw = field(side);
      const latRaw = field(`${side}Lat`);
      const lonRaw = field(`${side}Lon`);
      if (placeRaw !== undefined && (latRaw !== undefined || lonRaw !== undefined))
        bad(`send either ${side} (a built-in city) or ${side}Lat+${side}Lon, not both — which one should win is ambiguous (nothing was done)`);
      if ((latRaw === undefined) !== (lonRaw === undefined))
        bad(`${side}Lat and ${side}Lon must come together — one coordinate alone does not fix a place (nothing was done)`);
      if (placeRaw !== undefined) {
        if (typeof placeRaw !== "string" || !placeRaw.trim())
          bad(`${side} must be a city name string like 上海 or London (or use ${side}Lat+${side}Lon)`);
        const p = resolveCity(placeRaw as string);
        return { label: p.label, lat: p.lat, lon: p.lon, source: "city" };
      }
      if (latRaw !== undefined && lonRaw !== undefined) {
        const lat = numValue(latRaw, `${side}Lat`, -90, 90);
        const lon = numValue(lonRaw, `${side}Lon`, -180, 180);
        return { label: `坐标 ${lat}, ${lon}`, lat, lon, source: "coords" };
      }
      return bad(`op=${op} needs ${side} (a built-in city like 上海) or ${side}Lat+${side}Lon — no default place is assumed (nothing was done)`);
    };
    const fmtKm = (km: number): string => km < 1
      ? `${Math.round(km * 1000)} 米`
      : `${km < 10 ? round3121(km) : round1121(km)} 公里`;
    const bearingText = (deg: number): string => {
      const c = compass120(deg);
      return `${round1121(deg)}°（${c.zh} ${c.en}）`;
    };
    const footer = "（球面大圆直线距离，地球半径 6371 公里；城市按市中心坐标计；"
      + "不是公路/铁路/航线距离，实际路线更长；方位角以正北为 0°、顺时针计，"
      + "是出发时的初始方位，大圆航线途中方位会变；海拔未计。"
      + "轨迹文件统计用 geo_track，太阳方位用 sun_position）";

    if (op === "between") {
      onlyFields(["from", "to", "fromLat", "fromLon", "toLat", "toLon"]);
      const from = readPoint("from");
      const to = readPoint("to");
      const r = geoBetween121(from, to);
      const lines = [
        `${from.label} → ${to.label} 直线距离${opNote}：${fmtKm(r.distanceKm)}`
        + `（约 ${round1121(r.distanceKm / 1.609344)} 英里 / ${round1121(r.distanceKm * 2)} 里）`,
      ];
      const details: Record<string, unknown> = {
        op, from: from.label, to: to.label,
        fromLat: from.lat, fromLon: from.lon, toLat: to.lat, toLon: to.lon,
        distanceKm: round3121(r.distanceKm),
        distanceMi: round3121(r.distanceKm / 1.609344),
      };
      if (r.initialBearing === null) {
        lines.push("两地是同一点（距离为零），没有方向可言，不给假方位");
        details.samePoint = true;
      } else {
        lines.push(`从${from.label}出发的初始方位角 ${bearingText(r.initialBearing)}；`
          + `到达${to.label}时的方位角 ${bearingText(r.finalBearing!)}`);
        details.initialBearing = round1121(r.initialBearing);
        details.initialCompass = compass120(r.initialBearing).zh;
        details.finalBearing = round1121(r.finalBearing!);
        if (r.midpoint) {
          lines.push(`大圆中点约在 ${round3121(r.midpoint.lat)}, ${round3121(r.midpoint.lon)}`);
          details.midpoint = {
            lat: round3121(r.midpoint.lat), lon: round3121(r.midpoint.lon),
          };
        } else {
          lines.push("两地接近对跖点（地球正对面），中点与方位都不稳定，只作参考");
          details.nearAntipodal = true;
        }
      }
      lines.push(footer);
      return { text: lines.join("\n"), details };
    }

    if (op === "destination") {
      onlyFields(["from", "fromLat", "fromLon", "bearing", "distance", "distanceKm", "unit"]);
      const from = readPoint("from");
      const bearingRaw = field("bearing");
      if (bearingRaw === undefined)
        bad("op=destination needs bearing (0-360 from north clockwise, or a compass word like 东南/SE) — nothing was done");
      let bearing: number;
      let bearingNote = "";
      if (typeof bearingRaw === "string"
        && !/^[+-]?\d+(\.\d+)?$/.test(bearingRaw.trim())) {
        const word = bearingRaw.trim();
        const hit = COMPASS_WORD121[word] ?? COMPASS_WORD121[word.toLowerCase()];
        if (hit === undefined)
          bad(`bearing "${word.slice(0, 40)}" is neither a number 0-360 nor a compass word （正北/东北/东南/正南/西南/正西/西北 or N/NE/SE/S/SW/W/NW) — nothing was done`);
        bearing = hit!;
        bearingNote = `（方向「${word}」按方位角 ${bearing}° 计）`;
      } else {
        bearing = numValue(bearingRaw, "bearing", 0, 360);
        if (bearing === 360) {
          bearing = 0;
          bearingNote = "（bearing 360° 即正北 0°）";
        }
      }
      const distRaw = field("distance");
      const distKmRaw = field("distanceKm");
      const unitRaw = field("unit");
      if (distRaw !== undefined && distKmRaw !== undefined)
        bad("send either distance (+unit) or distanceKm, not both — which one should win is ambiguous (nothing was done)");
      if (distRaw === undefined && distKmRaw === undefined)
        bad("op=destination needs distance (with optional unit, default 公里） or distanceKm — nothing was done");
      if (distKmRaw !== undefined && unitRaw !== undefined)
        bad("unit only goes with distance; distanceKm is already kilometres — remove unit or use distance (nothing was done)");
      let distanceKm: number;
      let distNote = "";
      if (distKmRaw !== undefined) {
        distanceKm = numValue(distKmRaw, "distanceKm", 0, round1121(HALF_CIRC121));
      } else {
        const unitKey = unitRaw === undefined ? "km"
          : typeof unitRaw === "string" ? unitRaw.trim() : "";
        const unit = UNIT121[unitKey] ?? UNIT121[unitKey.toLowerCase()];
        if (!unit)
          bad(`unit "${String(unitRaw).slice(0, 40)}" is not known — use 公里/km, 英里/mi, 米/m, 里, or 海里/nmi (nothing was done)`);
        const value = numValue(distRaw, "distance", 0, 1e9);
        distanceKm = value * unit!.km;
        if (distanceKm > HALF_CIRC121)
          bad(`distance ${value} ${unit!.label} is over half the Earth's circumference (${round1121(HALF_CIRC121)} 公里） — past the antipode the direction reverses; send a distance within that (nothing was done)`);
        distNote = unitRaw === undefined
          ? "（distance 未指定 unit，按公里计）"
          : `（${value} ${unit!.label} = ${round3121(distanceKm)} 公里）`;
      }
      const dest = geoDestination121(from, bearing, distanceKm);
      const lines = [
        `从${from.label}沿方位角 ${bearingText(bearing)} 走 ${fmtKm(distanceKm)}${opNote}${bearingNote}${distNote}：`
        + `到达点约在 ${round3121(dest.lat)}, ${round3121(dest.lon)}`
        + `（纬度 ${round3121(Math.abs(dest.lat))}°${dest.lat >= 0 ? "北" : "南"}、`
        + `经度 ${round3121(Math.abs(dest.lon))}°${dest.lon >= 0 ? "东" : "西"}）`,
      ];
      if (distanceKm === 0)
        lines.push("距离为零，到达点就是出发点，方向不起作用");
      else
        lines.push(`到达时方位角 ${bearingText(dest.finalBearing)}（大圆航线途中方位会变）`);
      if (distanceKm > HALF_CIRC121 - 100)
        lines.push("注意：接近对跖点（地球正对面），到达点对出发方位极敏感，只作参考");
      lines.push(footer);
      return {
        text: lines.join("\n"),
        details: {
          op, from: from.label, fromLat: from.lat, fromLon: from.lon,
          bearing: round1121(bearing), compass: compass120(bearing).zh,
          distanceKm: round3121(distanceKm),
          destLat: round3121(dest.lat), destLon: round3121(dest.lon),
          finalBearing: round1121(dest.finalBearing),
        },
      };
    }

    // nearest: rank candidate places by distance from the origin.
    onlyFields(["from", "fromLat", "fromLon", "places"]);
    const from = readPoint("from");
    const placesRaw = field("places");
    if (!Array.isArray(placesRaw) || !placesRaw.length)
      bad("op=nearest needs places: a non-empty list of city names or {lat, lon} points (max 20) — nothing was done");
    if ((placesRaw as unknown[]).length > 20)
      bad(`places has ${(placesRaw as unknown[]).length} entries, over the cap of 20 — split the list (nothing was done)`);
    const points: NamedPoint[] = [];
    for (const [i, item] of (placesRaw as unknown[]).entries()) {
      if (typeof item === "string") {
        if (!item.trim()) bad(`places[${i}] is an empty string — send a city name or {lat, lon}`);
        const p = resolveCity(item);
        points.push({ label: p.label, lat: p.lat, lon: p.lon, source: "city" });
      } else if (item && typeof item === "object" && !Array.isArray(item)) {
        const o = item as Record<string, unknown>;
        toolNestedKeysGuard(Object.keys(o), ["place", "city", "lat", "lon", "lng", "label", "name"],
          (k) => `places[${i}]: "${k}" looks like a credential — credentials never go in tool arguments or chat; remove it and retry (nothing was done)`,
          (k) => `places[${i}] unknown field "${k}" — allowed: place, lat, lon, label (nothing was done)`);
        const placeName = o.place ?? o.city;
        const hasLat = o.lat !== undefined && o.lat !== null;
        const hasLon = (o.lon ?? o.lng) !== undefined && (o.lon ?? o.lng) !== null;
        if (placeName !== undefined && (hasLat || hasLon))
          bad(`places[${i}]: send either place or lat+lon, not both (nothing was done)`);
        if (placeName !== undefined) {
          if (typeof placeName !== "string" || !placeName.trim())
            bad(`places[${i}].place must be a city name string like 上海`);
          const p = resolveCity(placeName as string);
          points.push({ label: p.label, lat: p.lat, lon: p.lon, source: "city" });
        } else if (hasLat && hasLon) {
          const lat = numValue(o.lat, `places[${i}].lat`, -90, 90);
          const lon = numValue(o.lon ?? o.lng, `places[${i}].lon`, -180, 180);
          const labelRaw = o.label ?? o.name;
          if (labelRaw !== undefined
            && (typeof labelRaw !== "string" || !labelRaw.trim() || labelRaw.length > 80))
            bad(`places[${i}].label must be a short string (max 80 characters)`);
          points.push({
            label: typeof labelRaw === "string" ? labelRaw.trim() : `坐标 ${lat}, ${lon}`,
            lat, lon, source: "coords",
          });
        } else {
          bad(`places[${i}] needs place (a built-in city) or lat+lon together (nothing was done)`);
        }
      } else {
        bad(`places[${i}] must be a city name string or a {lat, lon} object (nothing was done)`);
      }
    }
    const seen = new Set<string>();
    const unique = points.filter((p) => {
      const key = `${p.label}|${p.lat}|${p.lon}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const dupNote = unique.length < points.length
      ? `（places 里有 ${points.length - unique.length} 个重复项，已去重）` : "";
    const ranked = unique
      .map((p) => ({ p, r: geoBetween121(from, p) }))
      .sort((x, y) => x.r.distanceKm - y.r.distanceKm);
    const lines = [
      `离${from.label}的远近排序（近→远，共 ${ranked.length} 个）${opNote}${dupNote}：`,
      ...ranked.map(({ p, r }, i) =>
        `${i + 1}. ${p.label}：${fmtKm(r.distanceKm)}`
        + (r.initialBearing === null
          ? "（就是出发点本身）"
          : `，方位角 ${bearingText(r.initialBearing)}`)),
    ];
    if (ranked.length > 1)
      lines.push(`最近的是${ranked[0]!.p.label}，最远的是${ranked[ranked.length - 1]!.p.label}`);
    lines.push(footer);
    return {
      text: lines.join("\n"),
      details: {
        op, from: from.label, fromLat: from.lat, fromLon: from.lon,
        ranked: ranked.map(({ p, r }) => ({
          place: p.label, lat: p.lat, lon: p.lon,
          distanceKm: round3121(r.distanceKm),
          bearing: r.initialBearing === null ? null : round1121(r.initialBearing),
          compass: r.initialBearing === null ? null : compass120(r.initialBearing).zh,
        })),
        nearest: ranked[0]!.p.label,
        farthest: ranked[ranked.length - 1]!.p.label,
      },
    };
  };

  registry.register({
    name: "geo_distance",
    description: "Straight-line great-circle distance and bearing between places — never estimate these from memory （两地距离 直线距离 相距多远 方位角 方向 中点 哪个近 最近）. op=between (default) from+to (built-in cities 上海/北京/London, or fromLat/fromLon + toLat/toLon) -> distance in km/miles/里， initial and final bearing with compass name, great-circle midpoint. op=destination from + bearing (0-360 from north clockwise, or 东南/SE) + distanceKm or distance+unit （公里/英里/米/里/海里） -> destination lat/lon. op=nearest from + places (up to 20 city names or {lat,lon}) -> ranked near-to-far with distance and bearing each. Spherical Earth, city-centre coordinates; straight-line only, NOT road/rail/flight-route distance; no default origin — missing endpoints are refused. For GPX/KML track statistics use geo_track; for the Sun's bearing use sun_position.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC121).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "between (default), destination, or nearest",
            from: "origin built-in city name, Chinese or English （上海 / London); or use fromLat+fromLon",
            to: "destination built-in city name (op=between); or use toLat+toLon",
            fromLat: "origin latitude -90 to 90 (with fromLon, instead of from)",
            fromLon: "origin longitude -180 to 180, east positive (with fromLat)",
            toLat: "destination latitude -90 to 90 (with toLon, instead of to)",
            toLon: "destination longitude -180 to 180, east positive (with toLat)",
            bearing: "initial bearing 0-360 from north clockwise, or a compass word like 东南/SE (op=destination)",
            distance: "distance value with unit (op=destination; unit defaults to 公里）",
            distanceKm: "distance in kilometres 0 to 20015.1 (op=destination, instead of distance+unit)",
            unit: "公里/km, 英里/mi, 米/m, 里, or 海里/nmi (with distance)",
            places: "candidate list, max 20: city names or {lat, lon, label} points (op=nearest)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, geoDistance);
}
