// loop126 capability batch: pace_calc — deterministic running pace /
// splits / race prediction / cadence / treadmill math （配速 分段
// 比赛预测 步频 步幅 跑步机坡度） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no file).
// Gap evidence: the 156-tool catalog has convert_units (unit
// conversion only), date_calc (calendar) and math_calc (bare
// arithmetic), but nothing knows pace = time/distance, per-km split
// tables, the Riegel race-prediction exponent, cadence×stride =
// speed, or treadmill grade geometry: "10 公里跑 55 分钟配速多少"
// / "全马 4 小时每公里分段" / "半马 1:50 预测全马" / "步频 180
// 配速 5 分步幅多少" / "跑步机 10km/h 坡度 5% 跑 30 分钟爬升多少"
// all fall back to the model recalling formulas and the mile factor.
// Rules (stated in results): plain numbers take the field's stated
// unit (distance = km, duration = minutes, pace = decimal min/km so
// 5.5 = 5:30/km, speed = km/h, split = km, cadence = steps/min
// counting both feet, stride = metres per step); written forms
// ("5:30/km", "5分30秒", "1:30:00", "90分钟", "8:00/mi", "10mph",
// "马拉松") are converted and the normalised value is shown. A
// two-part colon duration is MM:SS and a three-part one H:MM:SS,
// stated. Race prediction is the Riegel model with exponent 1.06
// unless the user gives one — an estimate, never a promise, stated.
// Splits assume even pace, stated. Treadmill calories are NOT
// estimated (they need body weight and a model choice — not
// invented). Unknown/credential-shaped/unrelated fields are refused
// by name, values never echoed for credential fields, parameter
// errors never echo the raw string. Pick-not-type: no system-known
// candidate set (the user names the run and its numbers), nothing
// auto-filled or auto-run; a missing op is only inferred from an
// unambiguous field set and the inference is stated.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolOnlyFields, toolSpecField, toolSpecGuard, toolShowVal as showVal, toolFmtNum, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut. */
export function fmt126(n: number): string { return toolFmtNum(n); }

const MILE_KM126 = 1.609344; // exact
const MARATHON_KM126 = 42.195;
const HALF_KM126 = 21.0975;

interface OpDef126 { zh: string; fields: string[] }
const OPS126: Record<string, OpDef126> = {
  pace: {
    zh: "配速/速度",
    fields: ["distanceKm", "duration", "pace", "speedKmh"],
  },
  splits: {
    zh: "分段配速",
    fields: ["distanceKm", "duration", "pace", "speedKmh", "splitKm"],
  },
  race: {
    zh: "比赛预测",
    fields: ["knownDistanceKm", "knownDuration", "distanceKm", "duration",
      "targetDistanceKm", "targetRace", "exponent"],
  },
  cadence: {
    zh: "步频/步幅",
    fields: ["distanceKm", "duration", "pace", "speedKmh",
      "cadenceSpm", "strideM", "steps"],
  },
  treadmill: {
    zh: "跑步机",
    fields: ["distanceKm", "duration", "pace", "speedKmh",
      "inclinePercent", "inclineDeg"],
  },
};
const OP_ALIAS126: Record<string, string> = {
  pace: "pace", "配速": "pace", "速度": "pace",
  splits: "splits", split: "splits", "分段": "splits", "分段配速": "splits",
  race: "race", prediction: "race", "比赛预测": "race", "预测": "race",
  "成绩预测": "race",
  cadence: "cadence", "步频": "cadence", "步幅": "cadence",
  treadmill: "treadmill", "跑步机": "treadmill", "坡度": "treadmill",
};

const SPEC126: Record<string, string[]> = {
  op: ["op", "操作", "类型", "mode"],
  distanceKm: ["distanceKm", "距离", "里程", "distance"],
  duration: ["duration", "时长", "用时", "时间", "durationMinutes"],
  pace: ["pace", "配速"],
  speedKmh: ["speedKmh", "速度", "speed"],
  splitKm: ["splitKm", "分段距离", "每段公里", "splitDistanceKm"],
  knownDistanceKm: ["knownDistanceKm", "已知距离"],
  knownDuration: ["knownDuration", "已知用时", "已知时长"],
  targetDistanceKm: ["targetDistanceKm", "目标距离"],
  targetRace: ["targetRace", "目标比赛", "目标赛事"],
  exponent: ["exponent", "指数", "riegelExponent"],
  cadenceSpm: ["cadenceSpm", "步频", "cadence"],
  strideM: ["strideM", "步幅", "stride"],
  steps: ["steps", "步数"],
  inclinePercent: ["inclinePercent", "坡度百分比", "坡度", "incline"],
  inclineDeg: ["inclineDeg", "坡度角度", "inclineDegrees"],
};

const RACE_KM126: Record<string, number> = {
  "马拉松": MARATHON_KM126, "全马": MARATHON_KM126, "全程马拉松": MARATHON_KM126,
  marathon: MARATHON_KM126, "42.195公里": MARATHON_KM126,
  "半马": HALF_KM126, "半程马拉松": HALF_KM126, half: HALF_KM126,
  half_marathon: HALF_KM126, "21.0975公里": HALF_KM126,
  "5公里": 5, "5k": 5, "10公里": 10, "10k": 10,
  "3公里": 3, "1公里": 1, "800米": 0.8, "1500米": 1.5,
};

export function registerCapability126Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const paceCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC126, "pace_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC126, name, "pace_calc", "json");
    const present = Object.keys(SPEC126).filter((n) => field(n) !== undefined);
    const has = (n: string) => present.includes(n);

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS126[key] ?? OP_ALIAS126[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${typeof opRaw === "string" && /^[\p{L}_ -]{1,20}$/u.test(opRaw.trim()) && !/secret|token|password/i.test(opRaw) ? `"${opRaw.trim()}"` : showVal(opRaw)} — supported: ${Object.entries(OPS126).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      if (has("targetDistanceKm") || has("targetRace") || has("exponent")
        || has("knownDistanceKm") || has("knownDuration")) op = "race";
      else if (has("splitKm")) op = "splits";
      else if (has("cadenceSpm") || has("strideM") || has("steps")) op = "cadence";
      else if (has("inclinePercent") || has("inclineDeg")) op = "treadmill";
      else if (has("distanceKm") || has("duration") || has("pace") || has("speedKmh")) op = "pace";
      if (!op)
        bad(`pace_calc needs op （操作，如 配速/分段/比赛预测/步频/跑步机） — the given fields (${present.join(", ") || "none"}) do not name one op unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS126[op!]!.zh}）`;
    }
    const def = OPS126[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op");

    /* ---- parsers; raw strings never echoed ---- */
    const range = (name: string, v: number, max: number, unit: string): number => {
      if (!Number.isFinite(v) || v <= 0 || v > max)
        bad(`${name} must be > 0 and <= ${fmt126(max)} ${unit}, got ${fmt126(v)}; nothing was done`);
      return v;
    };
    const distKm = (name: string): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      if (typeof v === "number") return range(name, v, 1e5, "km");
      if (typeof v === "string") {
        const s = v.trim();
        const named = RACE_KM126[s] ?? RACE_KM126[s.toLowerCase()];
        if (named !== undefined) return named;
        const m = /^(\d+(?:\.\d+)?)\s*(km|公里|千米|mi|mile|miles|英里|m|米)?$/i.exec(s);
        if (m) {
          const u = (m[2] ?? "km").toLowerCase();
          const f = u === "mi" || u === "mile" || u === "miles" || u === "英里"
            ? MILE_KM126 : u === "m" || u === "米" ? 0.001 : 1;
          return range(name, Number(m[1]) * f, 1e5, "km");
        }
      }
      bad(`${name} must be a positive distance (plain number = km; suffixes like "10公里"/"6英里"/"800米" or "马拉松"/"半马" ok), got ${showVal(v)}; nothing was done`);
    };
    const durationMin = (name: string): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      if (typeof v === "number") return range(name, v, 1e6, "minutes");
      if (typeof v === "string") {
        const s = v.trim();
        let m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s);
        if (m) {
          if (Number(m[2]) >= 60 || Number(m[3]) >= 60)
            bad(`${name}: minutes/seconds parts of H:MM:SS must be < 60; nothing was done`);
          return range(name, Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 60, 1e6, "minutes");
        }
        m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(s);
        if (m) {
          if (Number(m[2]) >= 60)
            bad(`${name}: the seconds part of MM:SS must be < 60; nothing was done`);
          return range(name, Number(m[1]) + Number(m[2]) / 60, 1e6, "minutes");
        }
        // compound written form: 1小时30分钟 / 1h30m / 90分钟 / 5400秒
        const parts = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(小时|h|hr|hours?|分钟|分|min|mins?|秒|s|sec|secs?)/gi)];
        if (parts.length && parts.map((p) => p[0]).join("").replace(/\s/g, "") === s.replace(/\s/g, "")) {
          let total = 0;
          for (const p of parts) {
            const u = p[2]!.toLowerCase();
            total += Number(p[1]) * (u === "小时" || u.startsWith("h") ? 60
              : u === "秒" || u.startsWith("s") ? 1 / 60 : 1);
          }
          return range(name, total, 1e6, "minutes");
        }
        if (/^\d+(?:\.\d+)?$/.test(s)) return range(name, Number(s), 1e6, "minutes");
      }
      bad(`${name} must be a positive duration (plain number = minutes; "1:30:00" H:MM:SS, "55:00" MM:SS, "1小时30分钟", "90分钟" ok), got ${showVal(v)}; nothing was done`);
    };
    const paceMinKm = (): number | undefined => {
      const v = field("pace");
      if (v === undefined) return undefined;
      if (typeof v === "number") return range("pace", v, 600, "min/km");
      if (typeof v === "string") {
        const s = v.trim();
        const perMile = /(\/mi|\/mile|\/英里|每英里)$/i.test(s);
        const core = s.replace(/\s*(\/km|\/公里|\/千米|每公里|\/mi|\/mile|\/英里|每英里)$/i, "");
        let mins: number | undefined;
        let m = /^(\d+):(\d{1,2}(?:\.\d+)?)$/.exec(core);
        if (m) {
          if (Number(m[2]) >= 60)
            bad("pace: the seconds part of M:SS must be < 60; nothing was done");
          mins = Number(m[1]) + Number(m[2]) / 60;
        } else if ((m = /^(\d+(?:\.\d+)?)\s*分(?:钟)?\s*(?:(\d+(?:\.\d+)?)\s*秒)?$/.exec(core))) {
          if (m[2] !== undefined && Number(m[2]) >= 60)
            bad("pace: the 秒 part must be < 60; nothing was done");
          mins = Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0);
        } else if ((m = /^(\d+(?:\.\d+)?)\s*秒$/.exec(core))) {
          mins = Number(m[1]) / 60;
        } else if (/^\d+(?:\.\d+)?$/.test(core)) {
          mins = Number(core);
        }
        if (mins !== undefined)
          return range("pace", perMile ? mins / MILE_KM126 : mins, 600, "min/km");
      }
      bad(`pace must be a positive pace (plain number = decimal min/km, 5.5 = 5:30/km; "5:30/km", "5分30秒", "8:00/mi" ok), got ${showVal(v)}; nothing was done`);
    };
    const speedKmh = (): number | undefined => {
      const v = field("speedKmh");
      if (v === undefined) return undefined;
      if (typeof v === "number") return range("speedKmh", v, 1000, "km/h");
      if (typeof v === "string") {
        const m = /^(\d+(?:\.\d+)?)\s*(km\/h|公里\/小时|公里每小时|mph|英里\/小时|m\/s|米\/秒)?$/i.exec(v.trim());
        if (m) {
          const u = (m[2] ?? "km/h").toLowerCase();
          const f = u === "mph" || u === "英里/小时" ? MILE_KM126
            : u === "m/s" || u === "米/秒" ? 3.6 : 1;
          return range("speedKmh", Number(m[1]) * f, 1000, "km/h");
        }
      }
      bad(`speedKmh must be a positive speed (plain number = km/h; "10mph", "3米/秒" ok), got ${showVal(v)}; nothing was done`);
    };
    const plain = (name: string, max: number, unit: string,
      suffix: Record<string, number> = {}): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      if (typeof v === "number") return range(name, v, max, unit);
      if (typeof v === "string") {
        const alt = Object.keys(suffix).sort((x, y) => y.length - x.length)
          .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
        const m = new RegExp(`^\\s*(\\d+(?:\\.\\d+)?)\\s*(${alt})?\\s*$`).exec(v);
        if (m) return range(name, Number(m[1]) * (m[2] ? suffix[m[2]]! : 1), max, unit);
      }
      bad(`${name} must be a positive number in ${unit}, got ${showVal(v)}; nothing was done`);
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const put = (key: string, label: string, value: number, unit: string) => {
      if (!Number.isFinite(value)) bad(`result overflow for ${def.zh}; numbers too large — nothing was done`);
      details[key] = value;
      lines.push(`${label}：${fmt126(value)} ${unit}`);
    };
    const agree = (what: string, x: number, y: number) => {
      if (Math.abs(x - y) > 1e-6 * Math.max(x, y))
        bad(`${what} disagree: ${fmt126(x)} vs ${fmt126(y)} — send any two and the rest is derived; nothing was done`);
    };
    const clock = (minutes: number): string => {
      let sec = Math.round(minutes * 60);
      const h = Math.floor(sec / 3600); sec -= h * 3600;
      const mi = Math.floor(sec / 60); const s = sec - mi * 60;
      const ss = String(s).padStart(2, "0");
      return h > 0 ? `${h}:${String(mi).padStart(2, "0")}:${ss}` : `${mi}:${ss}`;
    };
    const paceText = (minPerKm: number): string => clock(minPerKm);

    interface Motion { dist?: number | undefined; dur?: number | undefined; pace?: number | undefined; speed?: number | undefined }
    /** Resolve distance/duration/pace/speed from any consistent subset. */
    const motion = (dist: number | undefined, dur: number | undefined): Motion => {
      const paceGiven = paceMinKm();
      const speedGiven = speedKmh();
      let pace = paceGiven;
      if (speedGiven !== undefined) {
        if (pace !== undefined) agree("pace and speedKmh (60/speed)", pace, 60 / speedGiven);
        pace = pace ?? 60 / speedGiven;
      }
      if (dist !== undefined && dur !== undefined) {
        if (pace !== undefined) agree("duration/distance and pace", dur / dist, pace);
        pace = pace ?? dur / dist;
      }
      if (pace !== undefined && dist !== undefined) {
        if (dur !== undefined) agree("pace×distance and duration", pace * dist, dur);
        dur = dur ?? pace * dist;
      }
      if (pace !== undefined && dur !== undefined) dist = dist ?? dur / pace;
      const speed = pace !== undefined ? 60 / pace : undefined;
      if (speed !== undefined && speed > 1000)
        bad(`derived speed ${fmt126(speed)} km/h exceeds the 1000 km/h cap; nothing was done`);
      return { dist, dur, pace, speed };
    };
    const showMotion = (mo: Motion) => {
      if (mo.dist !== undefined) put("distanceKm", "距离", mo.dist, "km");
      if (mo.dur !== undefined) {
        details.durationMinutes = mo.dur;
        lines.push(`用时：${clock(mo.dur)}（${fmt126(mo.dur)} 分钟）`);
      }
      if (mo.pace !== undefined) {
        details.paceMinPerKm = mo.pace;
        lines.push(`配速：${paceText(mo.pace!)} /km（${fmt126(mo.pace)} 分钟/公里）`);
        details.paceMinPerMile = mo.pace * MILE_KM126;
        lines.push(`每英里配速：${paceText(mo.pace * MILE_KM126)} /mi`);
      }
      if (mo.speed !== undefined) {
        put("speedKmh", "速度", mo.speed, "km/h");
        put("speedMs", "折合", mo.speed / 3.6, "m/s");
      }
    };

    switch (op) {
      case "pace": {
        const mo = motion(distKm("distanceKm"), durationMin("duration"));
        const known = [mo.dist, mo.dur, mo.pace].filter((v) => v !== undefined).length;
        if (known < 3)
          bad("op=pace （配速） needs any two of distanceKm （距离）/duration （用时）/pace （配速）/speedKmh （速度）; nothing was done");
        showMotion(mo);
        lines.push("（裸数字单位：距离 km、用时 分钟、配速 小数分钟/公里（5.5=5:30/km）、速度 km/h）");
        break;
      }
      case "splits": {
        const mo = motion(distKm("distanceKm"), durationMin("duration"));
        if (mo.dist === undefined || mo.pace === undefined)
          bad("op=splits （分段） needs distanceKm plus duration or pace/speedKmh; nothing was done");
        const splitGiven = distKm("splitKm");
        const split = splitGiven ?? 1;
        if (split > mo.dist!)
          bad(`splitKm ${fmt126(split)} is longer than the whole distance ${fmt126(mo.dist!)} km — give a smaller split; nothing was done`);
        const rows = Math.ceil(mo.dist! / split - 1e-9);
        if (rows > 200)
          bad(`that makes ${rows} splits, over the 200-row cap — give a larger splitKm; nothing was done`);
        showMotion(mo);
        lines.push(`分段表（每段 ${fmt126(split)} km${splitGiven === undefined ? "，未给 splitKm 按 1 km 计" : ""}，按匀速配速 ${paceText(mo.pace!)} /km）:`);
        const table: { atKm: number; splitMinutes: number; cumulativeMinutes: number }[] = [];
        for (let i = 1; i <= rows; i++) {
          const at = Math.min(i * split, mo.dist!);
          const prevAt = (i - 1) * split;
          const segKm = at - prevAt;
          const segMin = segKm * mo.pace!;
          const cumMin = at * mo.pace!;
          table.push({ atKm: at, splitMinutes: segMin, cumulativeMinutes: cumMin });
          lines.push(`第 ${i} 段（${fmt126(prevAt)}–${fmt126(at)} km${segKm < split - 1e-9 ? "，尾段不足一段" : ""}）：本段 ${clock(segMin)}，累计 ${clock(cumMin)}`);
        }
        details.splits = table;
        lines.push("（匀速假设：实际分段会随体力/地形变化，本表是目标配速参考）");
        break;
      }
      case "race": {
        const kd1 = distKm("knownDistanceKm"), kd2 = distKm("distanceKm");
        if (kd1 !== undefined && kd2 !== undefined) agree("knownDistanceKm and distanceKm", kd1, kd2);
        const knownDist = kd1 ?? kd2;
        const kt1 = durationMin("knownDuration"), kt2 = durationMin("duration");
        if (kt1 !== undefined && kt2 !== undefined) agree("knownDuration and duration", kt1, kt2);
        const knownDur = kt1 ?? kt2;
        if (knownDist === undefined || knownDur === undefined)
          bad("op=race （比赛预测） needs knownDistanceKm+knownDuration （已知成绩的距离与用时）; nothing was done");
        const targetDist = distKm("targetDistanceKm");
        const raceRaw = field("targetRace");
        let raceKm: number | undefined;
        if (raceRaw !== undefined) {
          if (typeof raceRaw !== "string"
            || (RACE_KM126[raceRaw.trim()] ?? RACE_KM126[raceRaw.trim().toLowerCase()]) === undefined)
            bad(`targetRace must name a known race （马拉松/全马/半马/半程马拉松/10公里/5公里/1500米/800米）, got ${showVal(raceRaw)}; nothing was done`);
          raceKm = RACE_KM126[(raceRaw as string).trim()]
            ?? RACE_KM126[(raceRaw as string).trim().toLowerCase()];
        }
        if (targetDist !== undefined && raceKm !== undefined)
          agree("targetDistanceKm and targetRace", targetDist, raceKm);
        const target = targetDist ?? raceKm;
        if (target === undefined)
          bad("op=race （比赛预测） needs targetDistanceKm or targetRace （目标距离/比赛，如 马拉松）; nothing was done");
        const expGiven = plain("exponent", 10, "（无单位）");
        const exponent = expGiven ?? 1.06;
        if (exponent < 0.9 || exponent > 1.3)
          bad(`exponent ${fmt126(exponent)} is outside the sane Riegel range 0.9–1.3 (default 1.06); nothing was done`);
        const predicted = knownDur! * Math.pow(target! / knownDist!, exponent);
        lines.push(`已知成绩：${fmt126(knownDist!)} km 用时 ${clock(knownDur!)}（配速 ${paceText(knownDur! / knownDist!)} /km）`);
        put("targetDistanceKm", "目标距离", target!, "km");
        details.predictedMinutes = predicted;
        lines.push(`预测用时：${clock(predicted)}（${fmt126(predicted)} 分钟）`);
        details.predictedPaceMinPerKm = predicted / target!;
        lines.push(`预测配速：${paceText(predicted / target!)} /km`);
        lines.push(`（Riegel 模型指数 ${fmt126(exponent)}${expGiven === undefined ? "（默认）" : "（你给的）"}；只是按距离缩放的估算，不含训练状态/天气/赛道爬升，不是成绩保证）`);
        break;
      }
      case "cadence": {
        const cadenceGiven = plain("cadenceSpm", 400, "步/分钟",
          { spm: 1, "步/分钟": 1, "步/分": 1 });
        const strideGiven = plain("strideM", 5, "m",
          { m: 1, "米": 1, cm: 0.01, "厘米": 0.01 });
        if (strideGiven !== undefined && strideGiven < 0.05)
          bad(`strideM ${fmt126(strideGiven)} m is below the 0.05 m floor; nothing was done`);
        const stepsGiven = plain("steps", 1e9, "步", { "步": 1 });
        if (stepsGiven !== undefined && !Number.isInteger(stepsGiven))
          bad(`steps must be a whole number, got ${fmt126(stepsGiven)}; nothing was done`);
        if (cadenceGiven === undefined && strideGiven === undefined && stepsGiven === undefined)
          bad("op=cadence （步频/步幅） needs cadenceSpm, strideM or steps plus speed/pace/distance/duration; nothing was done");
        const mo0 = motion(distKm("distanceKm"), durationMin("duration"));
        let { dist, dur } = mo0;
        let speed = mo0.speed; // km/h
        let cadence = cadenceGiven, stride = strideGiven, steps = stepsGiven;
        // derive to a fixed point; every re-derivation is agree-checked
        for (let pass = 0; pass < 6; pass++) {
          const setSpeed = (kmh: number) => {
            if (speed !== undefined) agree("speed from cadence×stride and given speed/pace", kmh, speed);
            speed = speed ?? kmh;
          };
          if (cadence !== undefined && stride !== undefined)
            setSpeed((cadence * stride * 60) / 1000);
          if (speed !== undefined && cadence !== undefined) {
            const s = (speed * 1000) / 60 / cadence;
            if (stride !== undefined) agree("strideM and speed/cadence", s, stride);
            stride = stride ?? s;
          }
          if (speed !== undefined && stride !== undefined) {
            const c = (speed * 1000) / 60 / stride;
            if (cadence !== undefined) agree("cadenceSpm and speed/stride", c, cadence);
            cadence = cadence ?? c;
          }
          if (dist !== undefined && steps !== undefined) {
            const s = (dist * 1000) / steps;
            if (stride !== undefined) agree("strideM and distance/steps", s, stride);
            stride = stride ?? s;
          }
          if (dist !== undefined && stride !== undefined) {
            const n = (dist * 1000) / stride;
            if (steps !== undefined) agree("steps and distance/stride", n, steps);
            steps = steps ?? n;
          }
          if (steps !== undefined && stride !== undefined) {
            const d = (steps * stride) / 1000;
            if (dist !== undefined) agree("distanceKm and steps×stride", d, dist);
            dist = dist ?? d;
          }
          if (steps !== undefined && dur !== undefined) {
            const c = steps / dur;
            if (cadence !== undefined) agree("cadenceSpm and steps/duration", c, cadence);
            cadence = cadence ?? c;
          }
          if (steps !== undefined && cadence !== undefined) {
            const t = steps / cadence;
            if (dur !== undefined) agree("duration and steps/cadence", t, dur);
            dur = dur ?? t;
          }
          if (dur !== undefined && cadence !== undefined) {
            const n = dur * cadence;
            if (steps !== undefined) agree("steps and duration×cadence", n, steps);
            steps = steps ?? n;
          }
          if (dist !== undefined && dur !== undefined) setSpeed((dist / dur) * 60);
          if (speed !== undefined && dur !== undefined) {
            const d = (speed * dur) / 60;
            if (dist !== undefined) agree("distanceKm and speed×duration", d, dist);
            dist = dist ?? d;
          }
          if (speed !== undefined && dist !== undefined) {
            const t = (dist / speed) * 60;
            if (dur !== undefined) agree("duration and distance/speed", t, dur);
            dur = dur ?? t;
          }
        }
        if (cadence === undefined || stride === undefined || speed === undefined)
          bad("op=cadence （步频/步幅） cannot solve from these fields — give e.g. pace+cadenceSpm, speedKmh+strideM, distanceKm+steps+duration, or cadenceSpm+strideM; nothing was done");
        if (cadence! > 400)
          bad(`derived cadence ${fmt126(cadence!)} 步/分钟 exceeds the 400 cap; nothing was done`);
        if (stride! > 5 || stride! < 0.05)
          bad(`derived stride ${fmt126(stride!)} m is outside 0.05–5 m; nothing was done`);
        put("cadenceSpm", "步频", cadence!, "步/分钟");
        put("strideM", "步幅", stride!, "m/步");
        lines.push(`步幅折合：${fmt126(stride! * 100)} 厘米/步`);
        showMotion({ dist, dur, pace: 60 / speed!, speed });
        if (steps !== undefined) put("steps", "总步数", steps, "步");
        lines.push("（步频按左右脚合计的步数/分钟计，步幅是每一步的距离；速度 = 步频 × 步幅）");
        break;
      }
      case "treadmill": {
        const mo = motion(distKm("distanceKm"), durationMin("duration"));
        if (mo.speed === undefined)
          bad("op=treadmill （跑步机） needs speedKmh or pace; nothing was done");
        if (mo.dist === undefined || mo.dur === undefined)
          bad("op=treadmill （跑步机） needs duration or distanceKm (plus speed/pace); nothing was done");
        const pctRaw = field("inclinePercent");
        const degRaw = field("inclineDeg");
        const signed = (name: string, raw: unknown, unit: string,
          lo: number, hi: number): number | undefined => {
          if (raw === undefined) return undefined;
          let v = NaN;
          if (typeof raw === "number") v = raw;
          else if (typeof raw === "string") {
            const m = /^\s*(-?\d+(?:\.\d+)?)\s*(%|％|°|度)?\s*$/.exec(raw);
            if (m) v = Number(m[1]);
          }
          if (!Number.isFinite(v) || v < lo || v > hi)
            bad(`${name} must be between ${lo} and ${hi} ${unit}, got ${showVal(raw)}; nothing was done`);
          return v;
        };
        const pctGiven = signed("inclinePercent", pctRaw, "%", -20, 100);
        const degGiven = signed("inclineDeg", degRaw, "°", -12, 45);
        let pct = pctGiven ?? 0;
        if (degGiven !== undefined) {
          const fromDeg = 100 * Math.tan((degGiven * Math.PI) / 180);
          if (pctGiven !== undefined) agree("inclinePercent and inclineDeg", pctGiven, fromDeg);
          pct = pctGiven ?? fromDeg;
        }
        const deg = (Math.atan(pct / 100) * 180) / Math.PI;
        showMotion(mo);
        put("inclinePercent", "坡度", pct, "%");
        put("inclineDeg", "坡度角", deg, "°");
        const vertical = mo.dist! * 1000 * Math.sin(Math.atan(pct / 100));
        put("verticalM", pct >= 0 ? "累计爬升" : "累计下降", Math.abs(vertical), "m");
        if (pctGiven === undefined && degGiven === undefined)
          lines.push("（未给坡度 inclinePercent，按 0% 平路计）");
        lines.push("（距离按跑带速度×时长计；不估算热量消耗——那需要体重与模型选择，本工具不编造）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（纯单位换算用 convert_units，纯算式用 math_calc；"
      + "两段冒号时长是 MM:SS、三段是 H:MM:SS）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "pace_calc",
    description: "Deterministic running pace, split, race-prediction, cadence and treadmill math — never recall formulas or the mile factor in your head （配速 分段配速 比赛预测 步频 步幅 跑步机坡度）. op=pace 配速： any two of distanceKm 距离 (plain = km, \"马拉松\"/\"半马\"/\"6英里\" ok), duration 用时 (plain = minutes; \"1:30:00\" H:MM:SS, \"55:00\" MM:SS, \"1小时30分钟\" ok), pace 配速 (plain = decimal min/km, 5.5 = 5:30/km; \"5:30/km\", \"5分30秒\", \"8:00/mi\" ok), speedKmh 速度 (plain = km/h, \"10mph\" ok) -> the rest plus per-mile pace and m/s. op=splits 分段： distanceKm + duration or pace, splitKm 每段公里 (default 1, stated) -> even-pace split table with cumulative times (max 200 rows). op=race 比赛预测： knownDistanceKm+knownDuration 已知成绩 + targetDistanceKm or targetRace 目标比赛 （马拉松/半马/10公里/5公里） -> Riegel prediction (exponent default 1.06, stated as an estimate, never a promise). op=cadence 步频/步幅： cadenceSpm 步频 (steps/min, both feet) / strideM 步幅 (m per step) / steps 步数 combined with pace/speed/distance/duration -> speed = cadence × stride solved any direction. op=treadmill 跑步机： speedKmh or pace + duration or distanceKm + inclinePercent 坡度 (or inclineDeg) -> distance, grade angle and vertical gain; calories are never estimated. Missing op is inferred only from an unambiguous field set, stated. For unit conversion alone use convert_units; for plain arithmetic use math_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC126).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "pace 配速， splits 分段， race 比赛预测， cadence 步频/步幅， treadmill 跑步机 (inferred from fields only when unambiguous)",
            distanceKm: "distance, plain number = km, suffix 英里/mi/米 ok, or 马拉松/半马 （距离）",
            duration: "duration, plain number = minutes; \"1:30:00\" H:MM:SS, \"55:00\" MM:SS, \"90分钟\" ok （用时）",
            pace: "pace, plain number = decimal min/km (5.5 = 5:30/km); \"5:30/km\", \"5分30秒\", \"8:00/mi\" ok （配速）",
            speedKmh: "speed, plain number = km/h; \"10mph\", \"3米/秒\" ok （速度）",
            splitKm: "split length in km, default 1 stated, max 200 rows （每段公里）",
            knownDistanceKm: "known race distance in km or 马拉松/半马 （已知距离）",
            knownDuration: "known race time, plain = minutes or H:MM:SS （已知用时）",
            targetDistanceKm: "target distance in km or 马拉松/半马 （目标距离）",
            targetRace: "target race name: 马拉松/全马/半马/10公里/5公里/1500米/800米 （目标比赛）",
            exponent: "Riegel exponent 0.9-1.3, default 1.06 stated （指数）",
            cadenceSpm: "cadence in steps/min counting both feet （步频）",
            strideM: "stride length metres per step, suffix 厘米 ok （步幅）",
            steps: "total step count, whole number （步数）",
            inclinePercent: "treadmill grade percent -20..100, default 0 stated （坡度）",
            inclineDeg: "treadmill grade angle degrees -12..45 （坡度角度）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, paceCalc);
}
