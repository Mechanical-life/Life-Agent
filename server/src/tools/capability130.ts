// loop130 capability batch: photo_calc — deterministic photography
// arithmetic （摄影 曝光值 EV 等效曝光 ND滤镜 景深 超焦距 等效焦距
// 视角 打印尺寸） — zero new dependencies, no credentials/cost/
// network, read-only (returns text, writes no file). Gap evidence:
// the 160-tool catalog reads EXIF tags (image_exif) but nothing
// computes exposure: "f/8 1/250 ISO100 是多少 EV" / "光圈收到 f/5.6
// 快门要多少" / "ND1000 后快门多长" / "50mm f/8 对焦 5 米景深
// 多少" / "半画幅 23mm 等效多少" / "6000x4000 能印多大" all fall
// back to the model doing log2 arithmetic in its head, exactly where
// a stop gets dropped. Rules (stated in results): EV is on the
// ISO 100 basis, stated; ISO defaults to 100, stated; a bare shutter
// number reads as seconds, stated, and a bare integer string ("250")
// refuses as ambiguous between 250s and 1/250s; derived shutter /
// aperture values are exact first, with the nearest standard camera
// step named as an approximation, never silently snapped. ND factor
// names are approximate (ND1000 = 9.97 stops, stated). Depth of
// field defaults to full frame with the format's circle of
// confusion, both stated; an explicit circleOfConfusion overrides.
// Equivalent aperture is depth-of-field equivalence only — exposure
// aperture does not change, stated. Print DPI defaults to 300,
// stated. Unknown/credential-shaped/unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed, parameter
// errors never echo the raw string. Pick-not-type: no system-known
// candidate set (the user gives their own camera settings), nothing
// auto-filled or auto-run; a missing op is only inferred from an
// unambiguous field set and the inference is stated.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolFmtR1 as r1, toolFmtR2 as r2, toolSafeEcho, toolCheckedParsers, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut. */
export function fmt130(n: number): string { return toolFmtNum(n); }

interface OpDef130 { zh: string; fields: string[] }
const OPS130: Record<string, OpDef130> = {
  exposure: { zh: "曝光值（EV）", fields: ["aperture", "shutter", "iso", "ev"] },
  equivalent: {
    zh: "等效曝光",
    fields: ["aperture", "shutter", "iso", "newAperture", "newShutter", "newIso"],
  },
  nd_filter: {
    zh: "ND滤镜长曝光",
    fields: ["shutter", "ndStops", "ndFactor", "ndDensity", "filteredShutter"],
  },
  depth_of_field: {
    zh: "景深",
    fields: ["focalLength", "aperture", "focusDistance", "sensor", "circleOfConfusion"],
  },
  crop: { zh: "等效焦距与视角", fields: ["focalLength", "sensor", "cropFactor", "aperture"] },
  print_size: {
    zh: "打印尺寸",
    fields: ["widthPx", "heightPx", "dpi", "printWidthCm", "printHeightCm"],
  },
};
const OP_ALIAS130: Record<string, string> = {
  exposure: "exposure", ev: "exposure", "曝光值": "exposure", "曝光": "exposure",
  equivalent: "equivalent", "等效曝光": "equivalent", "曝光换算": "equivalent",
  nd_filter: "nd_filter", nd: "nd_filter", "ND滤镜": "nd_filter",
  "减光镜": "nd_filter", "长曝光": "nd_filter",
  depth_of_field: "depth_of_field", dof: "depth_of_field",
  "景深": "depth_of_field", "超焦距": "depth_of_field",
  crop: "crop", "等效焦距": "crop", "视角": "crop", "转换系数": "crop",
  print_size: "print_size", print: "print_size",
  "打印尺寸": "print_size", "能印多大": "print_size",
};

const SPEC130: Record<string, string[]> = {
  op: ["op", "操作", "类型", "mode_op"],
  aperture: ["aperture", "光圈", "光圈值"],
  shutter: ["shutter", "快门", "快门速度", "曝光时间"],
  iso: ["iso", "ISO", "感光度"],
  ev: ["ev", "EV", "曝光值"],
  newAperture: ["newAperture", "新光圈", "目标光圈"],
  newShutter: ["newShutter", "新快门", "目标快门"],
  newIso: ["newIso", "新感光度", "目标感光度", "新ISO"],
  ndStops: ["ndStops", "ND档数", "减光档数"],
  ndFactor: ["ndFactor", "ND倍数", "ND值"],
  ndDensity: ["ndDensity", "ND密度", "光学密度"],
  filteredShutter: ["filteredShutter", "滤镜后快门", "加滤镜后快门"],
  focalLength: ["focalLength", "焦距"],
  focusDistance: ["focusDistance", "对焦距离", "拍摄距离", "物距"],
  sensor: ["sensor", "画幅", "传感器", "传感器尺寸"],
  circleOfConfusion: ["circleOfConfusion", "弥散圆", "弥散圆直径"],
  cropFactor: ["cropFactor", "转换系数", "裁切系数", "焦距转换系数"],
  widthPx: ["widthPx", "像素宽", "宽度像素"],
  heightPx: ["heightPx", "像素高", "高度像素"],
  dpi: ["dpi", "DPI", "打印分辨率"],
  printWidthCm: ["printWidthCm", "printWidth", "打印宽度", "打印宽"],
  printHeightCm: ["printHeightCm", "printHeight", "打印高度", "打印高"],
};

interface Sensor130 { zh: string; w: number; h: number; crop: number; coc: number }
const SENSORS130: Record<string, Sensor130> = {
  full_frame: { zh: "全画幅", w: 36, h: 24, crop: 1, coc: 0.029 },
  aps_c: { zh: "APS-C 半画幅", w: 23.6, h: 15.7, crop: 1.5, coc: 0.019 },
  aps_c_canon: { zh: "佳能 APS-C 半画幅", w: 22.3, h: 14.9, crop: 1.6, coc: 0.018 },
  m43: { zh: "M43（四三）", w: 17.3, h: 13, crop: 2, coc: 0.015 },
  one_inch: { zh: "一英寸", w: 13.2, h: 8.8, crop: 2.7, coc: 0.011 },
};
const SENSOR_ALIAS130: Record<string, string> = {
  full_frame: "full_frame", fullframe: "full_frame", ff: "full_frame",
  "全画幅": "full_frame", "135": "full_frame",
  aps_c: "aps_c", "aps-c": "aps_c", apsc: "aps_c", "半画幅": "aps_c",
  aps_c_canon: "aps_c_canon", "佳能半画幅": "aps_c_canon", canon_aps_c: "aps_c_canon",
  m43: "m43", "m4/3": "m43", "四三": "m43", micro_four_thirds: "m43",
  one_inch: "one_inch", "1inch": "one_inch", "一英寸": "one_inch", "1英寸": "one_inch",
};

const STD_DENOM130 = [16000, 8000, 6400, 5000, 4000, 3200, 2500, 2000, 1600, 1250,
  1000, 800, 640, 500, 400, 320, 250, 200, 160, 125, 100, 80, 60, 50, 40, 30,
  25, 20, 15, 13, 10, 8, 6, 5, 4, 3, 2];
const STD_SEC130 = [1, 1.3, 1.6, 2, 2.5, 3.2, 4, 5, 6, 8, 10, 13, 15, 20, 25, 30];
const STD_F130 = [0.7, 0.95, 1, 1.2, 1.4, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4,
  4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 18, 20, 22, 25, 29, 32,
  36, 40, 45, 51, 57, 64];

/** Exact shutter text plus nearest standard step when it differs. */
function fmtShutter130(sec: number): string {
  let exact: string;
  if (sec >= 3600) exact = `${r2(sec / 3600)} 小时`;
  else if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = sec - m * 60;
    exact = s < 0.05 ? `${m} 分钟` : `${m} 分 ${r1(s)} 秒`;
  } else if (sec >= 1) exact = `${r2(sec)} 秒`;
  else exact = `1/${r1(1 / sec)} 秒`;
  const stds = [...STD_DENOM130.map((d) => 1 / d), ...STD_SEC130];
  let best = stds[0]!;
  for (const s of stds)
    if (Math.abs(Math.log2(s / sec)) < Math.abs(Math.log2(best / sec))) best = s;
  const off = Math.abs(Math.log2(best / sec));
  if (off < 0.02) return exact;
  const stdText = best >= 1 ? `${fmt130(best)} 秒` : `1/${fmt130(1 / best)} 秒`;
  return `${exact}（相机标准档约 ${stdText}，差 ${r2(off)} 档）`;
}
function fmtF130(n: number): string {
  let best = STD_F130[0]!;
  for (const s of STD_F130)
    if (Math.abs(Math.log2(s / n)) < Math.abs(Math.log2(best / n))) best = s;
  const exact = `f/${r2(n)}`;
  return Math.abs(Math.log2(best / n)) < 0.02
    ? exact : `${exact}（标准光圈档约 f/${fmt130(best)}）`;
}

export function registerCapability130Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const photoCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC130, "photo_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC130, name, "photo_calc", "json");
    const present = Object.keys(SPEC130).filter((n) => field(n) !== undefined);
    const has = (n: string) => present.includes(n);
    const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS130[key] ?? OP_ALIAS130[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS130).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      if (has("ndStops") || has("ndFactor") || has("ndDensity") || has("filteredShutter")) op = "nd_filter";
      else if (has("widthPx") || has("heightPx") || has("dpi")
        || has("printWidthCm") || has("printHeightCm")) op = "print_size";
      else if (has("newAperture") || has("newShutter") || has("newIso")) op = "equivalent";
      else if (has("focalLength") && has("focusDistance")) op = "depth_of_field";
      else if (has("focalLength") && (has("sensor") || has("cropFactor"))) op = "crop";
      else if (has("aperture") || has("shutter") || has("ev")) op = "exposure";
      if (!op)
        bad(`photo_calc needs op （操作，如 曝光值/等效曝光/ND滤镜/景深/等效焦距/打印尺寸） — the given fields (${present.join(", ") || "none"}) do not name one op unambiguously (focalLength or iso alone could be several); nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS130[op!]!.zh}）`;
    }
    const def = OPS130[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op");

    /* ---- parsers; raw strings never echoed ---- */
    const { between: numField } = toolCheckedParsers(field);
    const apertureField = (name: string): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      let n = NaN;
      if (typeof v === "number") n = v;
      else if (typeof v === "string") {
        const m = /^(?:f\s*\/\s*|f)?(\d+(?:\.\d+)?)$/i.exec(v.trim());
        if (m) n = Number(m[1]);
      }
      if (!Number.isFinite(n) || n < 0.7 || n > 64)
        bad(`${name} must be an f-number between 0.7 and 64 (like 2.8 or "f/2.8"), got ${showVal(v)}; nothing was done`);
      return n;
    };
    /** Shutter seconds; bare number = seconds stated, "1/250" ok,
     *  bare integer string refuses (250s vs 1/250s ambiguous). */
    const shutterField = (name: string): { sec: number; note: string } | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      let sec = NaN;
      let note = "";
      if (typeof v === "number") { sec = v; note = "（裸数字按秒计）"; }
      else if (typeof v === "string") {
        const s = v.trim();
        const frac = /^1\s*\/\s*(\d+(?:\.\d+)?)\s*(?:s|秒)?$/i.exec(s);
        const secs = /^(\d+(?:\.\d+)?)\s*(?:s|秒)$/i.exec(s);
        const dec = /^0\.\d+$/.test(s) ? Number(s) : NaN;
        if (frac) sec = 1 / Number(frac[1]);
        else if (secs) sec = Number(secs[1]);
        else if (Number.isFinite(dec)) { sec = dec; note = "（小数按秒计）"; }
        else if (/^\d+$/.test(s))
          bad(`${name} as a bare integer string is ambiguous — write it as a fraction like "1/250" for a fast shutter or with a unit like "2秒" for seconds; nothing was done`);
      }
      if (!Number.isFinite(sec) || sec < 1 / 16000 || sec > 86400)
        bad(`${name} must be a shutter speed between 1/16000s and 86400s (like "1/250", 0.004 or "2秒"), got ${showVal(v)}; nothing was done`);
      return { sec, note };
    };
    const isoField = (name: string): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      let n = NaN;
      if (typeof v === "number") n = v;
      else if (typeof v === "string") {
        const m = /^(?:iso\s*)?(\d+(?:\.\d+)?)$/i.exec(v.trim());
        if (m) n = Number(m[1]);
      }
      if (!Number.isFinite(n) || n < 6 || n > 409600)
        bad(`${name} must be an ISO between 6 and 409600 (like 100 or "ISO400"), got ${showVal(v)}; nothing was done`);
      return n;
    };
    const sensorField = (): { key: string; s: Sensor130 } | undefined => {
      const v = field("sensor");
      if (v === undefined) return undefined;
      const key = typeof v === "string"
        ? SENSOR_ALIAS130[v.trim().toLowerCase().replace(/\s+/g, "_")]
          ?? SENSOR_ALIAS130[v.trim()] : undefined;
      if (!key)
        bad(`sensor must be full_frame 全画幅 / aps_c 半画幅 / aps_c_canon 佳能半画幅 / m43 / one_inch 一英寸， got ${safeEcho(v)}; nothing was done`);
      return { key: key!, s: SENSORS130[key!]! };
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const disclaimer = "（公式计算/一般参考，实际以相机测光、镜头标称与现场光线为准）";

    switch (op) {
      case "exposure": {
        const n = apertureField("aperture");
        const t = shutterField("shutter");
        const iso = isoField("iso");
        const evGiven = numField("ev", -10, 25, "EV (ISO 100 basis)");
        const isoUsed = iso ?? 100;
        const isoNote = iso === undefined ? "（ISO 未指定，按 100 计）" : "";
        const given = [n, t, evGiven].filter((x) => x !== undefined).length;
        if (given < 2)
          bad("exposure needs two of aperture （光圈） / shutter （快门） / ev （曝光值， ISO100 基准） — the third is derived; iso alone is not enough; nothing was done");
        // ev is scene EV on the ISO 100 basis, stated:
        // ev = log2(N^2/t) - log2(iso/100)
        const evOf = (nn: number, tt: number) =>
          Math.log2(nn * nn / tt) - Math.log2(isoUsed / 100);
        let ev: number;
        if (n !== undefined && t && evGiven !== undefined) {
          const computed = evOf(n, t.sec);
          if (Math.abs(computed - evGiven) > 0.15)
            bad(`f/${r2(n)} at ${fmtShutter130(t.sec)} ISO${fmt130(isoUsed)} is EV${r2(computed)} (ISO 100 basis), not the given EV${r2(evGiven)} — conflicting values, send two of the three; nothing was done`);
          ev = evGiven;
          lines.push(`三值一致：${fmtF130(n)}、${fmtShutter130(t.sec)}${t.note}、ISO${fmt130(isoUsed)}${isoNote}对应曝光值 EV${r2(ev)}（ISO100 基准）。`);
        } else if (n !== undefined && t) {
          ev = evOf(n, t.sec);
          lines.push(`${fmtF130(n)}、${fmtShutter130(t.sec)}${t.note}、ISO${fmt130(isoUsed)}${isoNote}的曝光值约为 EV${r2(ev)}（ISO100 基准；EV 每差 1 即差一档光）。`);
        } else if (n !== undefined && evGiven !== undefined) {
          ev = evGiven;
          const sec = n * n / Math.pow(2, ev + Math.log2(isoUsed / 100));
          lines.push(`EV${r2(ev)}（ISO100 基准）、${fmtF130(n)}、ISO${fmt130(isoUsed)}${isoNote}需要快门 ${fmtShutter130(sec)}。`);
          details.shutterSec = sec;
        } else {
          ev = evGiven!;
          const nn = Math.sqrt(t!.sec * Math.pow(2, ev + Math.log2(isoUsed / 100)));
          lines.push(`EV${r2(ev)}（ISO100 基准）、快门 ${fmtShutter130(t!.sec)}${t!.note}、ISO${fmt130(isoUsed)}${isoNote}需要光圈 ${fmtF130(nn)}。`);
          details.aperture = nn;
        }
        details.ev100 = ev;
        details.iso = isoUsed;
        const combos = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16]
          .map((nn) => ({ nn, sec: nn * nn / Math.pow(2, ev + Math.log2(isoUsed / 100)) }))
          .filter((c) => c.sec >= 1 / 8000 && c.sec <= 30)
          .map((c) => `f/${fmt130(c.nn)}→${fmtShutter130(c.sec).split("（")[0]}`);
        if (combos.length)
          lines.push(`同曝光组合（ISO${fmt130(isoUsed)}）：${combos.join("、")}。`);
        break;
      }
      case "equivalent": {
        const n = apertureField("aperture");
        const t = shutterField("shutter");
        if (n === undefined || !t)
          bad("equivalent needs aperture （光圈） and shutter （快门） as the current exposure, plus one of newAperture/newShutter/newIso; nothing was done");
        const iso = isoField("iso") ?? 100;
        const isoNote = has("iso") ? "" : "（ISO 未指定，按 100 计）";
        const nn = apertureField("newAperture");
        const nt = shutterField("newShutter");
        const niso = isoField("newIso");
        const targets = [nn, nt, niso].filter((x) => x !== undefined).length;
        if (targets !== 1)
          bad("equivalent needs exactly one of newAperture （目标光圈） / newShutter （目标快门） / newIso （目标感光度）; nothing was done");
        lines.push(`当前 ${fmtF130(n!)}、${fmtShutter130(t!.sec)}${t!.note}、ISO${fmt130(iso)}${isoNote}，保持曝光量不变：`);
        if (nn !== undefined) {
          const stops = Math.log2((nn / n!) * (nn / n!));
          const sec = t!.sec * Math.pow(2, stops);
          const iso2 = iso * Math.pow(2, stops);
          lines.push(`光圈改到 ${fmtF130(nn)}（${stops >= 0 ? "收" : "开"} ${r2(Math.abs(stops))} 档）：快门改为 ${fmtShutter130(sec)}（ISO 不变），或快门不变把 ISO 改为 ${r1(iso2)}。`);
          details.stops = stops; details.shutterSec = sec; details.iso = iso2;
        } else if (nt) {
          const stops = Math.log2(t!.sec / nt.sec); // positive = faster
          const n2 = n! / Math.pow(2, stops / 2);
          const iso2 = iso * Math.pow(2, stops);
          lines.push(`快门改到 ${fmtShutter130(nt.sec)}${nt.note}（${stops >= 0 ? "快" : "慢"} ${r2(Math.abs(stops))} 档）：光圈改为 ${fmtF130(n2)}（ISO 不变），或光圈不变把 ISO 改为 ${r1(iso2)}。`);
          details.stops = stops; details.aperture = n2; details.iso = iso2;
        } else {
          const stops = Math.log2(niso! / iso);
          const sec = t!.sec / Math.pow(2, stops);
          const n2 = n! * Math.sqrt(Math.pow(2, stops));
          lines.push(`ISO 改到 ${fmt130(niso!)}（${stops >= 0 ? "升" : "降"} ${r2(Math.abs(stops))} 档）：快门改为 ${fmtShutter130(sec)}（光圈不变），或快门不变把光圈改为 ${fmtF130(n2)}。`);
          details.stops = stops; details.shutterSec = sec; details.aperture = n2;
        }
        if (typeof details.aperture === "number"
          && (details.aperture < 0.7 || details.aperture > 64))
          lines.push("注意：算出的光圈超出常见镜头范围（f/0.7–f/64），请改走另一条（动 ISO 或快门）。");
        if (typeof details.iso === "number"
          && (details.iso < 6 || details.iso > 409600))
          lines.push("注意：算出的 ISO 超出常见相机范围（6–409600），请改走另一条（动光圈或快门）。");
        break;
      }
      case "nd_filter": {
        const t = shutterField("shutter");
        const ft = shutterField("filteredShutter");
        const ndStops = numField("ndStops", 0.1, 20, "stops");
        const ndFactor = numField("ndFactor", 2, 1048576, "x (like 1000 for ND1000)");
        const ndDensity = numField("ndDensity", 0.1, 6, "density (0.3 = 1 stop)");
        const forms: { stops: number; label: string }[] = [];
        if (ndStops !== undefined) forms.push({ stops: ndStops, label: `${r2(ndStops)} 档` });
        if (ndFactor !== undefined)
          forms.push({ stops: Math.log2(ndFactor), label: `ND${fmt130(ndFactor)}（约 ${r2(Math.log2(ndFactor))} 档，ND 标称是近似值）` });
        if (ndDensity !== undefined)
          forms.push({ stops: ndDensity / 0.3, label: `密度 ${r2(ndDensity)}（${r2(ndDensity / 0.3)} 档）` });
        if (forms.length > 1) {
          const ss = forms.map((f) => f.stops);
          if (Math.max(...ss) - Math.min(...ss) > 0.2)
            bad(`the ND values disagree (${forms.map((f) => f.label).join(" vs ")}) — send one of ndStops/ndFactor/ndDensity; nothing was done`);
        }
        const nd = forms[0];
        if (t && ft) {
          if (ft.sec <= t.sec)
            bad(`filteredShutter ${fmtShutter130(ft.sec)} is not longer than shutter ${fmtShutter130(t.sec)} — an ND filter only lengthens the exposure; nothing was done`);
          const stops = Math.log2(ft.sec / t.sec);
          if (nd && Math.abs(nd.stops - stops) > 0.2)
            bad(`${fmtShutter130(t.sec)} with ${nd.label} gives ${fmtShutter130(t.sec * Math.pow(2, nd.stops))}, not the given filteredShutter ${fmtShutter130(ft.sec)} — conflicting values; nothing was done`);
          lines.push(`快门从 ${fmtShutter130(t.sec)}${t.note}拉长到 ${fmtShutter130(ft.sec)}${ft.note}，需要约 ${r2(stops)} 档 ND（约 ND${r1(Math.pow(2, stops))}，密度约 ${r2(stops * 0.3)}）。`);
          details.ndStops = stops;
        } else if (t && nd) {
          const sec = ndFactor !== undefined && forms.length === 1
            ? t.sec * ndFactor : t.sec * Math.pow(2, nd.stops);
          lines.push(`基础快门 ${fmtShutter130(t.sec)}${t.note}加 ${nd.label} 后，快门约为 ${fmtShutter130(sec)}。`);
          details.filteredShutterSec = sec;
          details.ndStops = nd.stops;
        } else if (ft && nd) {
          const sec = ft.sec / Math.pow(2, nd.stops);
          lines.push(`加 ${nd.label} 后快门 ${fmtShutter130(ft.sec)}${ft.note}，反推不用滤镜的基础快门约为 ${fmtShutter130(sec)}。`);
          details.shutterSec = sec;
          details.ndStops = nd.stops;
        } else {
          bad("nd_filter needs shutter （基础快门） plus one of ndStops （档数） / ndFactor （如 1000) / ndDensity （密度）, or shutter + filteredShutter （滤镜后快门）; nothing was done");
        }
        lines.push("（数码长曝光按此算；胶片还有倒易律失效要另加修正，本工具不含）");
        break;
      }
      case "depth_of_field": {
        const focal = numField("focalLength", 4, 2000, "mm (bare number = mm)");
        const n = apertureField("aperture");
        const distRaw = field("focusDistance");
        let distM = NaN;
        let distNote = "";
        if (typeof distRaw === "number") { distM = distRaw; distNote = "（裸数字按米计）"; }
        else if (typeof distRaw === "string") {
          const m = /^(\d+(?:\.\d+)?)\s*(m|米|cm|厘米|mm|毫米)?$/i.exec(distRaw.trim());
          if (m) {
            const unit = (m[2] ?? "").toLowerCase();
            const mult = unit === "cm" || unit === "厘米" ? 0.01
              : unit === "mm" || unit === "毫米" ? 0.001 : 1;
            distM = Number(m[1]) * mult;
            distNote = unit === "" ? "（裸数字按米计）"
              : mult !== 1 ? `（${m[1]}${unit} 换算为米）` : "";
          }
        }
        if (distRaw !== undefined
          && (!Number.isFinite(distM) || distM < 0.05 || distM > 10000))
          bad(`focusDistance must be between 0.05 and 10000 m (bare number = m, suffix cm/mm ok), got ${showVal(distRaw)}; nothing was done`);
        if (focal === undefined || n === undefined || distRaw === undefined)
          bad("depth_of_field needs focalLength （焦距 mm) + aperture （光圈） + focusDistance （对焦距离，裸数字按米）; sensor 画幅 optional; nothing was done");
        const sensor = sensorField();
        const cocGiven = numField("circleOfConfusion", 0.001, 0.1, "mm");
        const coc = cocGiven ?? sensor?.s.coc ?? SENSORS130.full_frame!.coc;
        const cocNote = cocGiven !== undefined
          ? `（弥散圆按给定的 ${fmt130(coc)}mm 计${sensor ? "，覆盖画幅默认值" : ""}）`
          : sensor
            ? `（${sensor.s.zh}弥散圆按 ${fmt130(coc)}mm 计）`
            : `（画幅未指定，默认全画幅、弥散圆 ${fmt130(coc)}mm）`;
        const s = distM * 1000; // mm
        if (s <= focal!)
          bad(`focusDistance ${r2(distM)} m is not beyond the focal length ${fmt130(focal!)} mm — check the units （焦距 mm、对焦距离 m); nothing was done`);
        const hyper = focal! * focal! / (n! * coc) + focal!; // mm
        const near = s * (hyper - focal!) / (hyper + s - 2 * focal!);
        const far = s < hyper ? s * (hyper - focal!) / (hyper - s) : Infinity;
        const fmtM = (mm: number) => mm >= 1000 ? `${r2(mm / 1000)} 米` : `${r1(mm / 10)} 厘米`;
        lines.push(`${fmt130(focal!)}mm、${fmtF130(n!)}、对焦 ${r2(distM)} 米${distNote}${cocNote}：`);
        lines.push(`景深约 ${fmtM(near)} – ${far === Infinity ? "无穷远" : fmtM(far)}${far === Infinity ? "" : `（总深约 ${fmtM(far - near)}，焦点前 ${fmtM(s - near)}、后 ${fmtM(far - s)}）`}。`);
        lines.push(`超焦距约 ${fmtM(hyper)}：对焦在超焦距处，景深约 ${fmtM(hyper / 2)} – 无穷远。`);
        if (s < 10 * focal!)
          lines.push("注意：对焦距离很近（微距范围），薄透镜公式只是近似，实际景深以实拍为准。");
        details.nearM = near / 1000;
        details.farM = far === Infinity ? null : far / 1000;
        details.hyperfocalM = hyper / 1000;
        details.circleOfConfusionMm = coc;
        break;
      }
      case "crop": {
        const focal = numField("focalLength", 4, 2000, "mm (bare number = mm)");
        if (focal === undefined)
          bad("crop needs focalLength （焦距 mm) plus sensor （画幅） or cropFactor （转换系数）; nothing was done");
        const sensor = sensorField();
        const cropGiven = numField("cropFactor", 0.5, 10, "x");
        if (!sensor && cropGiven === undefined)
          bad("crop needs sensor （画幅，如 半画幅/m43） or cropFactor （转换系数，如 1.5); nothing was done");
        if (sensor && cropGiven !== undefined
          && Math.abs(sensor.s.crop - cropGiven) > 0.05)
          bad(`${sensor.s.zh} crop factor is about ${fmt130(sensor.s.crop)}x, not the given ${fmt130(cropGiven)}x — conflicting values, send one; nothing was done`);
        const crop = cropGiven ?? sensor!.s.crop;
        const equiv = focal! * crop;
        const basis = sensor
          ? `${sensor.s.zh}（转换系数约 ${fmt130(crop)}x）`
          : `转换系数 ${fmt130(crop)}x`;
        lines.push(`${basis}上 ${fmt130(focal!)}mm 镜头，等效焦距约 ${r1(equiv)}mm（全画幅视角）。`);
        const dims = sensor ? sensor.s : SENSORS130.full_frame!;
        const fForAngle = sensor ? focal! : equiv;
        const angle = (d: number) => 2 * Math.atan(d / (2 * fForAngle)) * 180 / Math.PI;
        const diag = Math.sqrt(dims.w * dims.w + dims.h * dims.h);
        lines.push(`视角约：水平 ${r1(angle(dims.w))}°、垂直 ${r1(angle(dims.h))}°、对角 ${r1(angle(diag))}°${sensor ? "" : "（按全画幅等效焦距计）"}。`);
        const n = apertureField("aperture");
        if (n !== undefined) {
          lines.push(`${fmtF130(n)} 的景深等效约 f/${r2(n * crop)}（只指景深/虚化程度；曝光光圈仍是 ${fmtF130(n)}，快门 ISO 不用改）。`);
          details.equivalentAperture = n * crop;
        }
        details.equivalentFocalMm = equiv;
        details.cropFactor = crop;
        break;
      }
      case "print_size": {
        const wpx = numField("widthPx", 1, 100000, "px");
        const hpx = numField("heightPx", 1, 100000, "px");
        const dpiGiven = numField("dpi", 10, 2400, "dpi");
        const dpi = dpiGiven ?? 300;
        const dpiNote = dpiGiven === undefined ? "（DPI 未指定，按 300 计）" : "";
        const wcm = numField("printWidthCm", 0.1, 1000, "cm (bare number = cm)");
        const hcm = numField("printHeightCm", 0.1, 1000, "cm (bare number = cm)");
        const hasPx = wpx !== undefined || hpx !== undefined;
        const hasCm = wcm !== undefined || hcm !== undefined;
        if (hasPx && (wpx === undefined || hpx === undefined))
          bad("print_size needs both widthPx （像素宽） and heightPx （像素高）; nothing was done");
        if (hasCm && (wcm === undefined || hcm === undefined))
          bad("print_size needs both printWidthCm （打印宽 cm) and printHeightCm （打印高 cm); nothing was done");
        if (!hasPx && !hasCm)
          bad("print_size needs widthPx+heightPx （像素宽高） or printWidthCm+printHeightCm （打印宽高 cm), dpi optional; nothing was done");
        if (hasPx && hasCm) {
          const expectW = wpx! / dpi * 2.54;
          const expectH = hpx! / dpi * 2.54;
          if (Math.abs(expectW - wcm!) > Math.max(0.2, wcm! * 0.02)
            || Math.abs(expectH - hcm!) > Math.max(0.2, hcm! * 0.02))
            bad(`${fmt130(wpx!)}x${fmt130(hpx!)} px at ${fmt130(dpi)} dpi prints ${r1(expectW)}x${r1(expectH)} cm, not the given ${r1(wcm!)}x${r1(hcm!)} cm — conflicting values; nothing was done`);
          lines.push(`三值一致：${fmt130(wpx!)}×${fmt130(hpx!)} 像素在 ${fmt130(dpi)} DPI${dpiNote}下印 ${r1(wcm!)}×${r1(hcm!)} 厘米。`);
        } else if (hasPx) {
          const wIn = wpx! / dpi;
          const hIn = hpx! / dpi;
          lines.push(`${fmt130(wpx!)}×${fmt130(hpx!)} 像素（约 ${r2(wpx! * hpx! / 1e6)} 百万像素）在 ${fmt130(dpi)} DPI${dpiNote}下可印约 ${r1(wIn * 2.54)}×${r1(hIn * 2.54)} 厘米（${r2(wIn)}×${r2(hIn)} 英寸）。`);
          if (dpi !== 150)
            lines.push(`放宽到 150 DPI（大图远看常用）约 ${r1(wpx! / 150 * 2.54)}×${r1(hpx! / 150 * 2.54)} 厘米，清晰度相应下降。`);
          details.printWidthCm = wIn * 2.54;
          details.printHeightCm = hIn * 2.54;
          details.megapixels = wpx! * hpx! / 1e6;
        } else {
          const needW = Math.round(wcm! / 2.54 * dpi);
          const needH = Math.round(hcm! / 2.54 * dpi);
          lines.push(`印 ${r1(wcm!)}×${r1(hcm!)} 厘米（裸数字按厘米计）在 ${fmt130(dpi)} DPI${dpiNote}下需要约 ${fmt130(needW)}×${fmt130(needH)} 像素（约 ${r2(needW * needH / 1e6)} 百万像素）。`);
          details.widthPx = needW;
          details.heightPx = needH;
          details.megapixels = needW * needH / 1e6;
        }
        const ratio = hasPx ? wpx! / hpx! : wcm! / hcm!;
        lines.push(`长宽比约 ${ratio >= 1 ? `${r2(ratio)}:1` : `1:${r2(1 / ratio)}`}。`);
        details.dpi = dpi;
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（照片 EXIF 参数用 image_exif，纯单位换算用 convert_units，"
      + "几何图形用 geometry_calc；本工具不测光、不修图）";
    return { text: [head, ...lines, disclaimer, footer].join("\n"), details };
  };

  registry.register({
    name: "photo_calc",
    description: "Deterministic photography arithmetic — never do log2 stop arithmetic in your head （摄影 曝光值 EV 光圈 快门 ISO 等效曝光 ND滤镜 减光镜 长曝光 景深 超焦距 等效焦距 视角 打印尺寸）. op=exposure 曝光值： two of aperture 光圈 (2.8 or \"f/2.8\") / shutter 快门 (\"1/250\", 0.004 or \"2秒\"; bare number = seconds stated, bare integer string refuses as ambiguous) / ev 曝光值 (ISO 100 basis stated) -> the third, iso 感光度 optional default 100 stated; same-exposure combination table. op=equivalent 等效曝光： aperture+shutter (+iso) plus exactly one of newAperture 目标光圈 / newShutter 目标快门 / newIso 目标感光度 -> the other two settings that keep the exposure, exact value first with nearest standard camera step named, never silently snapped. op=nd_filter ND滤镜： shutter 基础快门 plus ndStops 档数 / ndFactor ND倍数 (1000 for ND1000, stated approximate 9.97 stops) / ndDensity 密度 (0.3 = 1 stop) -> filtered shutter; or shutter+filteredShutter -> required ND; film reciprocity not included, stated. op=depth_of_field 景深： focalLength 焦距 mm + aperture + focusDistance 对焦距离 (bare = m stated, cm/mm suffix ok) + sensor 画幅 (full_frame 全画幅 default stated / aps_c 半画幅 / aps_c_canon / m43 / one_inch 一英寸， circle of confusion per format stated, circleOfConfusion 弥散圆 overrides) -> near/far depth and hyperfocal distance. op=crop 等效焦距： focalLength + sensor or cropFactor 转换系数 -> full-frame equivalent focal length and field of view; aperture optional -> depth-of-field equivalent aperture (exposure aperture unchanged, stated). op=print_size 打印尺寸： widthPx 像素宽 + heightPx 像素高 (+dpi default 300 stated) -> print size cm/inch and megapixels, or printWidthCm 打印宽 + printHeightCm 打印高 -> required pixels. Missing op inferred only from an unambiguous field set, stated. Formula reference only, not a light meter.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC130).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "exposure 曝光值， equivalent 等效曝光， nd_filter ND滤镜， depth_of_field 景深， crop 等效焦距， print_size 打印尺寸 (inferred from fields only when unambiguous)",
            aperture: "f-number like 2.8 or \"f/2.8\" （光圈）",
            shutter: "shutter speed \"1/250\", 0.004 or \"2秒\"; bare number = seconds stated （快门）",
            iso: "ISO like 100 or \"ISO400\", default 100 stated （感光度）",
            ev: "exposure value on the ISO 100 basis （曝光值）",
            newAperture: "target f-number （目标光圈）",
            newShutter: "target shutter speed （目标快门）",
            newIso: "target ISO （目标感光度）",
            ndStops: "ND strength in stops like 10 （ND档数）",
            ndFactor: "ND factor like 1000 for ND1000, approximate stated （ND倍数）",
            ndDensity: "ND optical density, 0.3 = 1 stop （ND密度）",
            filteredShutter: "shutter with the ND filter on （滤镜后快门）",
            focalLength: "focal length mm, bare number = mm （焦距）",
            focusDistance: "focus distance, bare number = m stated, cm/mm suffix ok （对焦距离）",
            sensor: "full_frame 全画幅 (default stated) / aps_c 半画幅 / aps_c_canon 佳能半画幅 / m43 / one_inch 一英寸 （画幅）",
            circleOfConfusion: "circle of confusion mm, overrides the format default （弥散圆）",
            cropFactor: "crop factor like 1.5 （转换系数）",
            widthPx: "image width in pixels （像素宽）",
            heightPx: "image height in pixels （像素高）",
            dpi: "print dpi, default 300 stated （打印分辨率）",
            printWidthCm: "print width cm, bare number = cm （打印宽）",
            printHeightCm: "print height cm, bare number = cm （打印高）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, photoCalc);
}
