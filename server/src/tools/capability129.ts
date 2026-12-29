// loop129 capability batch: strength_calc — deterministic strength
// training arithmetic （力量训练 最大重量 1RM 百分比负荷 杠铃片组合
// 热身组 训练量 相对力量） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no file).
// Gap evidence: the 159-tool catalog has body_calc (BMI/BMR/macros),
// pace_calc (running) and math_calc (bare arithmetic), but nothing
// knows 1RM estimation formulas, %1RM loads, barbell plate loading,
// warm-up ramps, tonnage or lift/bodyweight ratios: "100kg 做 5 次
// 极限大概多少" / "1RM 140 的 80% 用多重" / "凑 102.5kg 每边怎么
// 加片" / "热身组怎么排" / "三大项总和是体重的几倍" all fall back
// to the model recalling formulas and doing subset-sum in its head
// (plate combinations are exactly where head arithmetic drops a
// 2.5kg plate). Rules (stated in results): 1RM defaults to the
// Epley formula, stated (Brzycki / Lombardi / O'Conner selectable;
// all four shown as a range so no single estimate poses as exact);
// reps above 12 carry an accuracy warning, above 30 refuse (the
// formulas are not meaningful there). Bare weights read as kg,
// stated （斤/lb suffixes convert, stated). Percent is written 80
// not 0.8 — the decimal form refuses as ambiguous. Plate loading
// defaults to a 20kg bar and the standard 25/20/15/10/5/2.5/1.25
// denominations unlimited per side, both stated; a plates object
// {"25":2} caps the per-side count. The combination is exact
// subset-sum (fewest plates, heavier first); when the target cannot
// be loaded exactly the closest loadable totals below AND above are
// reported, never a silently rounded load. Warm-up ramp is the
// common bar/40/55/70/85% of the working weight rounded to the
// plate increment (default 2.5kg stated), stated as a common ramp,
// not a prescription. Relative strength reports ratios only — no
// rating bands are invented (standards vary by sex/age/federation
// and are never guessed). Unknown/credential-shaped/unrelated
// fields refuse by name, credential values never echoed, parameter
// errors never echo the raw string. Pick-not-type: no system-known
// candidate set (the user gives their own lifts/plates), nothing
// auto-filled or auto-run; a missing op is only inferred from an
// unambiguous field set and the inference is stated.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolFmtR1 as r1, toolFmtR2 as r2, toolSafeEcho as safeEcho, toolOptFields, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut. */
export function fmt129(n: number): string { return toolFmtNum(n); }

interface OpDef129 { zh: string; fields: string[] }
const OPS129: Record<string, OpDef129> = {
  one_rep_max: { zh: "最大重量估算（1RM）", fields: ["weight", "reps", "formula"] },
  percent: {
    zh: "百分比负荷",
    fields: ["oneRepMax", "weight", "percent", "targetReps", "formula"],
  },
  plates: { zh: "杠铃片组合", fields: ["weight", "barWeight", "plates", "platesPerSide"] },
  warmup: {
    zh: "热身组",
    fields: ["weight", "oneRepMax", "percent", "barWeight", "increment"],
  },
  volume: {
    zh: "训练量",
    fields: ["sets", "reps", "weight", "oneRepMax", "percent"],
  },
  relative: {
    zh: "相对力量",
    fields: ["bodyWeight", "squat", "bench", "deadlift", "total"],
  },
};
const OP_ALIAS129: Record<string, string> = {
  one_rep_max: "one_rep_max", "1rm": "one_rep_max", max: "one_rep_max",
  "最大重量": "one_rep_max", "极限重量": "one_rep_max", "一次最大重量": "one_rep_max",
  percent: "percent", "百分比": "percent", "百分比负荷": "percent", "强度负荷": "percent",
  plates: "plates", plate: "plates", "杠铃片": "plates", "加片": "plates",
  "杠铃片组合": "plates", "怎么加片": "plates",
  warmup: "warmup", warm_up: "warmup", "热身": "warmup", "热身组": "warmup",
  volume: "volume", tonnage: "volume", "训练量": "volume", "总吨位": "volume",
  relative: "relative", "相对力量": "relative", "体重倍数": "relative",
};

const SPEC129: Record<string, string[]> = {
  op: ["op", "操作", "类型", "mode_op"],
  weight: ["weight", "重量", "负荷", "目标重量"],
  reps: ["reps", "次数", "做几次"],
  formula: ["formula", "公式"],
  oneRepMax: ["oneRepMax", "1RM", "最大重量", "极限重量", "one_rep_max"],
  percent: ["percent", "百分比", "强度百分比", "百分比强度"],
  targetReps: ["targetReps", "目标次数"],
  barWeight: ["barWeight", "杠铃杆重", "杆重", "空杆重量"],
  plates: ["plates", "杠铃片", "可用杠铃片"],
  platesPerSide: ["platesPerSide", "单边片", "每边片", "每边杠铃片"],
  sets: ["sets", "组数"],
  increment: ["increment", "最小增量", "步进"],
  bodyWeight: ["bodyWeight", "体重"],
  squat: ["squat", "深蹲"],
  bench: ["bench", "卧推", "benchPress"],
  deadlift: ["deadlift", "硬拉"],
  total: ["total", "总成绩", "三项总和", "三大项总和"],
};

type Formula129 = "epley" | "brzycki" | "lombardi" | "oconner";
const FORMULA129: Record<Formula129, { zh: string; est: (w: number, r: number) => number; load: (m: number, r: number) => number }> = {
  epley: {
    zh: "Epley（重量×(1+次数/30)）",
    est: (w, r) => w * (1 + r / 30),
    load: (m, r) => m / (1 + r / 30),
  },
  brzycki: {
    zh: "Brzycki（重量×36/(37−次数)）",
    est: (w, r) => w * 36 / (37 - r),
    load: (m, r) => m * (37 - r) / 36,
  },
  lombardi: {
    zh: "Lombardi（重量×次数^0.10）",
    est: (w, r) => w * Math.pow(r, 0.10),
    load: (m, r) => m / Math.pow(r, 0.10),
  },
  oconner: {
    zh: "O'Conner（重量×(1+0.025×次数)）",
    est: (w, r) => w * (1 + 0.025 * r),
    load: (m, r) => m / (1 + 0.025 * r),
  },
};
const FORMULA_ALIAS129: Record<string, Formula129> = {
  epley: "epley", brzycki: "brzycki", lombardi: "lombardi",
  oconner: "oconner", "o'conner": "oconner", o_conner: "oconner",
};

export function registerCapability129Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const strengthCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC129, "strength_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC129, name, "strength_calc", "json");
    const present = Object.keys(SPEC129).filter((n) => field(n) !== undefined);
    const has = (n: string) => present.includes(n);

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS129[key] ?? OP_ALIAS129[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS129).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      if (has("plates") || has("platesPerSide") || has("barWeight")) op = "plates";
      else if (has("squat") || has("bench") || has("deadlift") || has("bodyWeight") || has("total")) op = "relative";
      else if (has("sets")) op = "volume";
      else if (has("increment")) op = "warmup";
      else if (has("percent") || has("targetReps")
        || (has("oneRepMax") && has("weight"))) op = "percent";
      else if (has("weight") && has("reps")) op = "one_rep_max";
      if (!op)
        bad(`strength_calc needs op （操作，如 最大重量/百分比负荷/杠铃片组合/热身组/训练量/相对力量） — the given fields (${present.join(", ") || "none"}) do not name one op unambiguously (weight or oneRepMax alone could be several); nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS129[op!]!.zh}）`;
    }
    const def = OPS129[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op");

    /* ---- parsers; raw strings never echoed ---- */
    /** Weight in kg; bare number reads as kg, stated. */
    const weightKg = (name: string, min = 0.5, max = 1000): { kg: number; note: string } | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      let kg = NaN;
      let note = "";
      if (typeof v === "number") { kg = v; note = "（裸数字按公斤计）"; }
      else if (typeof v === "string") {
        const m = /^(\d+(?:\.\d+)?)\s*(kg|公斤|千克|斤|lb|lbs|磅)?$/i.exec(v.trim());
        if (m) {
          const unit = (m[2] ?? "").toLowerCase();
          const mult = unit === "斤" ? 0.5
            : unit === "lb" || unit === "lbs" || unit === "磅" ? 0.45359237 : 1;
          kg = Number(m[1]) * mult;
          note = unit === "" ? "（裸数字按公斤计）"
            : mult !== 1 ? `（${m[1]}${unit} 换算为公斤）` : "";
        }
      }
      if (!Number.isFinite(kg) || kg < min || kg > max)
        bad(`${name} must be between ${fmt129(min)} and ${fmt129(max)} kg (bare number = kg, suffix 斤/lb ok), got ${showVal(v)}; nothing was done`);
      return { kg, note };
    };
    const { intBetween: intField } = toolOptFields(field);
    /** Percent written 80, not 0.8; "80%" ok. */
    const percentField = (): number | undefined => {
      const v = field("percent");
      if (v === undefined) return undefined;
      let n = NaN;
      if (typeof v === "number") n = v;
      else if (typeof v === "string") {
        const m = /^(\d+(?:\.\d+)?)\s*%?$/.exec(v.trim());
        if (m) n = Number(m[1]);
      }
      if (Number.isFinite(n) && n > 0 && n <= 1)
        bad("percent must be written like 80 for 80%, not 0.8 (decimal form is ambiguous); nothing was done");
      if (!Number.isFinite(n) || n < 10 || n > 110)
        bad(`percent must be between 10 and 110 (like 80 for 80%), got ${showVal(v)}; nothing was done`);
      return n;
    };
    const formulaField = (): { key: Formula129; note: string } => {
      const v = field("formula");
      if (v === undefined) return { key: "epley", note: "（公式未指定，默认 Epley）" };
      const key = typeof v === "string"
        ? FORMULA_ALIAS129[v.trim().toLowerCase().replace(/[\s-]+/g, "_")] : undefined;
      if (!key)
        bad(`formula must be epley / brzycki / lombardi / oconner, got ${safeEcho(v)}; nothing was done`);
      return { key: key!, note: "" };
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const disclaimer = "（公式估算/一般参考，不是训练处方；动作标准与安全自负，疼痛或不适立即停止）";

    switch (op) {
      case "one_rep_max": {
        const w = weightKg("weight");
        const reps = intField("reps", 1, 30, "reps");
        if (!w || reps === undefined)
          bad("one_rep_max needs weight （重量） and reps （次数） — e.g. weight=100 reps=5; nothing was done");
        const f = formulaField();
        // 1 rep is the measured max itself; the raw formulas would
        // inflate it (Epley +3.3%), so all four read as the weight.
        const estOf = (k: Formula129) =>
          reps === 1 ? w!.kg : FORMULA129[k].est(w!.kg, reps!);
        const est = estOf(f.key);
        const all = (Object.keys(FORMULA129) as Formula129[])
          .map((k) => ({ k, v: estOf(k) }));
        const lo = Math.min(...all.map((x) => x.v));
        const hi = Math.max(...all.map((x) => x.v));
        lines.push(`${r1(w!.kg)} 公斤 × ${reps} 次${w!.note}，按 ${FORMULA129[f.key].zh}${f.note}估算最大重量（1RM）约 ${r1(est)} 公斤。`);
        lines.push(`四公式对照：${all.map((x) => `${x.k} ${r1(x.v)}`).join("、")} 公斤（区间 ${r1(lo)}–${r1(hi)}，估算不是实测，实际以状态为准）。`);
        if (reps! > 12)
          lines.push(`注意：${reps} 次已超出公式较准的范围（一般 12 次以内），估算误差会变大。`);
        if (reps === 1)
          lines.push("1 次即为实测最大重量，四公式一致。");
        const table = [95, 90, 85, 80, 75, 70, 65, 60, 55, 50]
          .map((p) => `${p}% ${r1(est * p / 100)}`).join("、");
        lines.push(`按此 1RM 的百分比重量（公斤）：${table}。`);
        details.oneRepMaxKg = est;
        details.rangeKg = [lo, hi];
        details.formula = f.key;
        break;
      }
      case "percent": {
        const max = weightKg("oneRepMax");
        const w = weightKg("weight");
        const pct = percentField();
        const targetReps = intField("targetReps", 1, 30, "reps");
        if (pct !== undefined && targetReps !== undefined)
          bad("percent and targetReps both given — send one (percent 百分比 or targetReps 目标次数）; nothing was done");
        if (targetReps !== undefined) {
          if (!max || w)
            bad("percent with targetReps needs oneRepMax （最大重量） only — weight would conflict; nothing was done");
          const f = formulaField();
          const load = targetReps === 1 ? max!.kg
            : FORMULA129[f.key].load(max!.kg, targetReps);
          lines.push(`最大重量 ${r1(max!.kg)} 公斤${max!.note}，按 ${FORMULA129[f.key].zh}${f.note}反推做 ${targetReps} 次的重量约 ${r1(load)} 公斤（约 ${r1(load / max!.kg * 100)}% 1RM）。`);
          if (targetReps > 12)
            lines.push(`注意：${targetReps} 次已超出公式较准的范围（一般 12 次以内），估算误差会变大。`);
          details.weightKg = load;
          details.percent = load / max!.kg * 100;
          details.formula = f.key;
          break;
        }
        if (has("formula"))
          bad("formula only applies with targetReps （目标次数） in percent — remove it or send targetReps; nothing was done");
        const given = [max, w, pct].filter((x) => x !== undefined).length;
        if (given < 2)
          bad("percent needs two of oneRepMax （最大重量） / weight （重量） / percent （百分比） — the third is derived; nothing was done");
        if (max && w && pct !== undefined) {
          const expect = max.kg * pct / 100;
          if (Math.abs(expect - w.kg) > Math.max(0.5, max.kg * 0.005))
            bad(`oneRepMax ${r1(max.kg)} kg at ${r1(pct)}% is ${r1(expect)} kg, not the given weight ${r1(w.kg)} kg — conflicting values, send two of the three; nothing was done`);
          lines.push(`三值一致：最大重量 ${r1(max.kg)} 公斤的 ${r1(pct)}% = ${r1(w.kg)} 公斤${w.note}。`);
          details.weightKg = w.kg; details.percent = pct; details.oneRepMaxKg = max.kg;
        } else if (max && pct !== undefined) {
          const load = max.kg * pct / 100;
          lines.push(`最大重量 ${r1(max.kg)} 公斤${max.note}的 ${r1(pct)}% = ${r1(load)} 公斤。`);
          details.weightKg = load; details.percent = pct; details.oneRepMaxKg = max.kg;
        } else if (max && w) {
          const p = w.kg / max.kg * 100;
          lines.push(`${r1(w.kg)} 公斤${w.note}是最大重量 ${r1(max.kg)} 公斤的 ${r1(p)}%。`);
          details.weightKg = w.kg; details.percent = p; details.oneRepMaxKg = max.kg;
        } else {
          const m = w!.kg * 100 / pct!;
          lines.push(`${r1(w!.kg)} 公斤${w!.note}若为 ${r1(pct!)}%，反推最大重量约 ${r1(m)} 公斤。`);
          details.weightKg = w!.kg; details.percent = pct; details.oneRepMaxKg = m;
        }
        break;
      }
      case "plates": {
        const bar = weightKg("barWeight", 0, 50);
        const barKg = bar?.kg ?? 20;
        const barNote = bar ? bar.note : "（杆重未指定，默认 20 公斤奥运杆；女子杆常为 15 公斤，请按实际给 barWeight）";
        const perSideRaw = field("platesPerSide");
        const target = weightKg("weight");
        const parsePlateList = (v: unknown, name: string): number[] => {
          if (!Array.isArray(v) || v.length === 0 || v.length > 40)
            bad(`${name} must be a non-empty array of plate weights in kg (at most 40 entries), got ${showVal(v)}; nothing was done`);
          const out: number[] = [];
          for (const x of v as unknown[]) {
            const n = typeof x === "number" ? x
              : typeof x === "string" && /^\d+(?:\.\d+)?$/.test(x.trim()) ? Number(x.trim()) : NaN;
            if (!Number.isFinite(n) || n < 0.1 || n > 50)
              bad(`${name} entries must be plate weights between 0.1 and 50 kg, got ${showVal(x)}; nothing was done`);
            out.push(n);
          }
          return out;
        };
        if (perSideRaw !== undefined) {
          if (has("plates"))
            bad("plates （可用片） and platesPerSide （每边已装片） both given — send one; nothing was done");
          const side = parsePlateList(perSideRaw, "platesPerSide");
          const totalKg = barKg + 2 * side.reduce((s, x) => s + x, 0);
          if (target && Math.abs(totalKg - target.kg) > 0.01)
            bad(`bar ${r1(barKg)} kg + 2 × (${side.map((x) => r2(x)).join("+")}) = ${r1(totalKg)} kg, not the given weight ${r1(target.kg)} kg — conflicting values; nothing was done`);
          lines.push(`杆 ${r1(barKg)} 公斤${barNote}，每边 ${side.map((x) => r2(x)).join(" + ")} 公斤，总重 ${r1(totalKg)} 公斤${target ? "（与给定重量一致）" : ""}。`);
          details.totalKg = totalKg;
          details.platesPerSide = side;
          break;
        }
        if (!target)
          bad("plates needs weight （目标总重量） — or platesPerSide （每边已装片） to total up; nothing was done");
        if (target!.kg < barKg)
          bad(`weight ${r1(target!.kg)} kg is below the bar weight ${r1(barKg)} kg — give barWeight if your bar is lighter; nothing was done`);
        // Inventory: array = denominations unlimited per side (stated);
        // object {"25":2} = per-side counts.
        let denoms: { kg: number; count: number }[] = [];
        let invNote = "";
        const platesRaw = field("plates");
        if (platesRaw === undefined) {
          denoms = [25, 20, 15, 10, 5, 2.5, 1.25].map((kg) => ({ kg, count: Infinity }));
          invNote = "（可用片未指定，默认标准片 25/20/15/10/5/2.5/1.25 公斤、每边不限量）";
        } else if (Array.isArray(platesRaw)) {
          const list = parsePlateList(platesRaw, "plates");
          denoms = [...new Set(list)].map((kg) => ({ kg, count: Infinity }));
          invNote = "（plates 数组按每种片每边不限量计；限量请用对象形 {\"25\":2} 给每边片数）";
        } else if (typeof platesRaw === "object" && platesRaw !== null) {
          const entries = Object.entries(platesRaw as Record<string, unknown>);
          if (entries.length === 0 || entries.length > 12)
            bad(`plates object must name 1-12 plate weights with per-side counts, got ${showVal(platesRaw)}; nothing was done`);
          denoms = entries.map(([k, v]) => {
            const kg = /^\d+(?:\.\d+)?$/.test(k.trim()) ? Number(k.trim()) : NaN;
            if (!Number.isFinite(kg) || kg < 0.1 || kg > 50)
              bad(`plates keys must be plate weights between 0.1 and 50 kg, got ${safeEcho(k)}; nothing was done`);
            if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 20)
              bad(`plates count for ${r2(kg)} kg must be a whole number 0-20 (per side), got ${showVal(v)}; nothing was done`);
            return { kg, count: v as number };
          }).filter((d) => d.count > 0);
          if (!denoms.length)
            bad("plates object gives no usable plates (all counts 0); nothing was done");
          invNote = "（plates 对象按每边可用片数计）";
        } else {
          bad(`plates must be an array of denominations or an object {"25":2} of per-side counts, got ${showVal(platesRaw)}; nothing was done`);
        }
        denoms.sort((x, y) => y.kg - x.kg);
        // Exact subset-sum in 0.01kg units; fewest plates, heavier first.
        const unit = (kg: number) => Math.round(kg * 100);
        const sideTarget = (target!.kg - barKg) / 2;
        const sideUnits = unit(sideTarget);
        const maxDenom = Math.max(...denoms.map((d) => unit(d.kg)));
        const capUnits = sideUnits + maxDenom;
        // dp[u] = best plate list (denom indexes) summing to u, or null.
        const dp: (number[] | null)[] = new Array(capUnits + 1).fill(null);
        dp[0] = [];
        for (let di = 0; di < denoms.length; di++) {
          const du = unit(denoms[di]!.kg);
          const tryAdd = (u: number): void => {
            const prev = dp[u];
            if (!prev) return;
            const cand = [...prev, di];
            const cur = dp[u + du];
            // fewest plates wins; ties go to the lexicographically
            // heavier combination (25+15 over 20+20)
            if (!cur || cand.length < cur.length) { dp[u + du] = cand; return; }
            if (cand.length === cur.length) {
              const ck = cand.map((x) => denoms[x]!.kg).sort((x, y) => y - x);
              const uk = cur.map((x) => denoms[x]!.kg).sort((x, y) => y - x);
              for (let i = 0; i < ck.length; i++) {
                if (ck[i]! > uk[i]!) { dp[u + du] = cand; break; }
                if (ck[i]! < uk[i]!) break;
              }
            }
          };
          if (denoms[di]!.count === Infinity) {
            // complete knapsack: ascending reuse = unlimited
            for (let u = 0; u + du <= capUnits; u++) tryAdd(u);
          } else {
            // bounded: one descending pass per available copy
            for (let c = 0; c < denoms[di]!.count; c++)
              for (let u = capUnits - du; u >= 0; u--) tryAdd(u);
          }
        }
        const describe = (u: number): { total: number; side: number[] } => ({
          total: barKg + 2 * u / 100,
          side: (dp[u] ?? []).map((di) => denoms[di]!.kg).sort((x, y) => y - x),
        });
        const fmtSide = (side: number[]) =>
          side.length ? side.map((x) => r2(x)).join(" + ") : "（空杆）";
        if (dp[sideUnits]) {
          const got = describe(sideUnits);
          lines.push(`目标 ${r1(target!.kg)} 公斤${target!.note}，杆 ${r1(barKg)} 公斤${barNote}：每边加 ${fmtSide(got.side)} 公斤${invNote}。`);
          details.totalKg = got.total;
          details.platesPerSide = got.side;
          details.exact = true;
        } else {
          let below = -1;
          for (let u = sideUnits - 1; u >= 0; u--) if (dp[u]) { below = u; break; }
          let above = -1;
          for (let u = sideUnits + 1; u <= capUnits; u++) if (dp[u]) { above = u; break; }
          lines.push(`目标 ${r1(target!.kg)} 公斤${target!.note}用现有片凑不准（杆 ${r1(barKg)} 公斤${barNote}${invNote}），不擅自取整：`);
          if (below >= 0) {
            const got = describe(below);
            lines.push(`最接近的偏轻：总重 ${r1(got.total)} 公斤，每边 ${fmtSide(got.side)} 公斤。`);
            details.below = got;
          }
          if (above >= 0) {
            const got = describe(above);
            lines.push(`最接近的偏重：总重 ${r1(got.total)} 公斤，每边 ${fmtSide(got.side)} 公斤。`);
            details.above = got;
          }
          if (below < 0 && above < 0)
            lines.push("现有片连空杆之外都凑不出（可用片不足）。");
          details.exact = false;
        }
        break;
      }
      case "warmup": {
        const bar = weightKg("barWeight", 0, 50);
        const barKg = bar?.kg ?? 20;
        const barNote = bar ? bar.note : "（杆重未指定，默认 20 公斤）";
        const incRaw = field("increment");
        let increment = 2.5;
        let incNote = "（最小增量未指定，默认按 2.5 公斤取整）";
        if (incRaw !== undefined) {
          const n = typeof incRaw === "number" ? incRaw
            : typeof incRaw === "string" && /^\d+(?:\.\d+)?$/.test(incRaw.trim())
              ? Number(incRaw.trim()) : NaN;
          if (!Number.isFinite(n) || n < 0.25 || n > 10)
            bad(`increment must be between 0.25 and 10 kg, got ${showVal(incRaw)}; nothing was done`);
          increment = n;
          incNote = "";
        }
        const w = weightKg("weight");
        const max = weightKg("oneRepMax");
        const pct = percentField();
        let working: number;
        let workNote = "";
        if (max && pct !== undefined) {
          working = max.kg * pct / 100;
          workNote = `（正式组为最大重量 ${r1(max.kg)} 公斤的 ${r1(pct)}%）`;
          if (w && Math.abs(w.kg - working) > Math.max(0.5, max.kg * 0.005))
            bad(`oneRepMax ${r1(max.kg)} kg at ${r1(pct)}% is ${r1(working)} kg, not the given weight ${r1(w.kg)} kg — conflicting values; nothing was done`);
        } else if (w && !max && pct === undefined) {
          working = w.kg;
          workNote = w.note;
        } else {
          bad("warmup needs weight （正式组重量）, or oneRepMax + percent （最大重量与百分比）; nothing was done");
        }
        if (working! <= barKg) {
          lines.push(`正式组 ${r1(working!)} 公斤不高于杆重 ${r1(barKg)} 公斤${barNote}，空杆即正式组，无需递增热身组${workNote}。`);
          details.workingKg = working!;
          details.ramp = [{ kg: barKg, reps: 10 }];
          break;
        }
        const steps: { kg: number; reps: number; label: string }[] = [
          { kg: barKg, reps: 10, label: "空杆" },
        ];
        for (const [p, reps] of [[40, 5], [55, 3], [70, 2], [85, 1]] as const) {
          const rounded = Math.round(working! * p / 100 / increment) * increment;
          if (rounded <= barKg || rounded >= working!) continue;
          if (steps.some((s) => Math.abs(s.kg - rounded) < 0.01)) continue;
          steps.push({ kg: rounded, reps, label: `${p}%` });
        }
        lines.push(`正式组 ${r1(working!)} 公斤${workNote}，常用递增热身组（杆 ${r1(barKg)} 公斤${barNote}${incNote}，百分比按正式组计、取整不超正式组）：`);
        for (const s of steps)
          lines.push(`${s.label} ${r1(s.kg)} 公斤 × ${s.reps} 次`);
        lines.push(`正式组 ${r1(working!)} 公斤。`);
        lines.push("（递增幅度为常用排法，可按动作与状态增减组数；不是处方）");
        details.workingKg = working!;
        details.ramp = steps.map((s) => ({ kg: s.kg, reps: s.reps }));
        break;
      }
      case "volume": {
        const sets = intField("sets", 1, 100, "sets");
        const reps = intField("reps", 1, 1000, "reps");
        if (sets === undefined || reps === undefined)
          bad("volume needs sets （组数） and reps （每组次数） plus weight or oneRepMax+percent; nothing was done");
        const w = weightKg("weight");
        const max = weightKg("oneRepMax");
        const pct = percentField();
        let load: number;
        let loadNote = "";
        if (max && pct !== undefined) {
          load = max.kg * pct / 100;
          loadNote = `（每组重量为最大重量 ${r1(max.kg)} 公斤的 ${r1(pct)}%）`;
          if (w && Math.abs(w.kg - load) > Math.max(0.5, max.kg * 0.005))
            bad(`oneRepMax ${r1(max.kg)} kg at ${r1(pct)}% is ${r1(load)} kg, not the given weight ${r1(w.kg)} kg — conflicting values; nothing was done`);
        } else if (w && !max && pct === undefined) {
          load = w.kg;
          loadNote = w.note;
        } else {
          bad("volume needs weight （每组重量）, or oneRepMax + percent （最大重量与百分比）; nothing was done");
        }
        const tonnage = sets! * reps! * load!;
        lines.push(`${sets} 组 × ${reps} 次 × ${r1(load!)} 公斤${loadNote}：总次数 ${sets! * reps!}，训练量（吨位）${r1(tonnage)} 公斤${tonnage >= 1000 ? `（约 ${r2(tonnage / 1000)} 吨）` : ""}。`);
        details.tonnageKg = tonnage;
        details.totalReps = sets! * reps!;
        break;
      }
      case "relative": {
        const bw = weightKg("bodyWeight", 20, 500);
        if (!bw)
          bad("relative needs bodyWeight （体重） plus squat/bench/deadlift/total; nothing was done");
        const squat = weightKg("squat");
        const bench = weightKg("bench");
        const deadlift = weightKg("deadlift");
        const total = weightKg("total", 0.5, 3000);
        if (!squat && !bench && !deadlift && !total)
          bad("relative needs at least one of squat （深蹲） / bench （卧推） / deadlift （硬拉） / total （总成绩）; nothing was done");
        const ratio = (kg: number) => r2(kg / bw!.kg);
        lines.push(`体重 ${r1(bw!.kg)} 公斤${bw!.note}：`);
        if (squat) lines.push(`深蹲 ${r1(squat.kg)} 公斤 = 体重 ${ratio(squat.kg)} 倍。`);
        if (bench) lines.push(`卧推 ${r1(bench.kg)} 公斤 = 体重 ${ratio(bench.kg)} 倍。`);
        if (deadlift) lines.push(`硬拉 ${r1(deadlift.kg)} 公斤 = 体重 ${ratio(deadlift.kg)} 倍。`);
        let totalKg: number | undefined;
        if (squat && bench && deadlift) {
          const sum = squat.kg + bench.kg + deadlift.kg;
          if (total && Math.abs(total.kg - sum) > 0.5)
            bad(`squat+bench+deadlift = ${r1(sum)} kg, not the given total ${r1(total.kg)} kg — conflicting values; nothing was done`);
          totalKg = sum;
          lines.push(`三大项总和 ${r1(sum)} 公斤 = 体重 ${ratio(sum)} 倍${total ? "（与给定总成绩一致）" : ""}。`);
        } else if (total) {
          totalKg = total.kg;
          lines.push(`总成绩 ${r1(total.kg)} 公斤 = 体重 ${ratio(total.kg)} 倍。`);
        }
        lines.push("（只给倍数不评级：力量标准随性别/年龄/协会不同，不替你套表）");
        details.bodyWeightKg = bw!.kg;
        if (totalKg !== undefined) details.totalRatio = totalKg / bw!.kg;
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（身体指标 BMI/基础代谢用 body_calc，跑步配速用 pace_calc，"
      + "纯单位换算用 convert_units；本工具不排训练计划）";
    return { text: [head, ...lines, disclaimer, footer].join("\n"), details };
  };

  registry.register({
    name: "strength_calc",
    description: "Deterministic strength-training arithmetic — never recall 1RM formulas or do plate subset-sum in your head （力量训练 最大重量 1RM 极限重量 百分比负荷 杠铃片组合 怎么加片 热身组 训练量 相对力量 深蹲 卧推 硬拉）. op=one_rep_max 最大重量： weight 重量 (bare = kg stated, 斤/lb ok) + reps 次数 1-30 -> estimated 1RM by Epley default stated (formula=brzycki/lombardi/oconner selectable; all four shown as a range), %1RM weight table; over 12 reps accuracy warning stated. op=percent 百分比负荷： two of oneRepMax 最大重量 / weight / percent 百分比 (written 80 not 0.8) -> the third; or oneRepMax + targetReps 目标次数 -> load for that many reps by the stated formula. op=plates 杠铃片组合： weight 目标总重量 + barWeight 杆重 (default 20kg stated) + plates 可用片 (array = denominations unlimited per side stated, object {\"25\":2} = per-side counts; default standard 25/20/15/10/5/2.5/1.25) -> exact per-side combination, fewest plates; unmakeable targets report closest below AND above, never silently rounded; or platesPerSide 每边已装片 -> total. op=warmup 热身组： weight 正式组重量 (or oneRepMax+percent) -> bar/40/55/70/85% ramp rounded to increment (default 2.5kg stated), common ramp not a prescription. op=volume 训练量： sets 组数 × reps 次数 × weight (or oneRepMax+percent) -> total reps and tonnage. op=relative 相对力量： bodyWeight 体重 + squat 深蹲 / bench 卧推 / deadlift 硬拉 / total 总成绩 -> lift-to-bodyweight ratios, no rating bands invented. Missing op inferred only from an unambiguous field set, stated. Estimates/reference only, not a training prescription.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC129).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "one_rep_max 最大重量估算， percent 百分比负荷， plates 杠铃片组合， warmup 热身组， volume 训练量， relative 相对力量 (inferred from fields only when unambiguous)",
            weight: "weight kg, bare number = kg stated, suffix 斤/lb ok （重量/目标重量）",
            reps: "reps done / per set, whole number （次数）",
            formula: "epley (default stated) / brzycki / lombardi / oconner （公式）",
            oneRepMax: "one-rep max kg, bare = kg stated （最大重量/1RM）",
            percent: "percent of 1RM like 80 not 0.8 （百分比）",
            targetReps: "target reps 1-30, load derived by formula （目标次数）",
            barWeight: "bar weight kg, default 20 stated （杠铃杆重）",
            plates: "available plates: [25,20,15] denominations unlimited per side, or {\"25\":2} per-side counts （可用杠铃片）",
            platesPerSide: "plates loaded per side, e.g. [25,10,2.5] -> total （每边片）",
            sets: "sets 1-100 （组数）",
            increment: "smallest load step kg, default 2.5 stated （最小增量）",
            bodyWeight: "body weight kg, bare = kg stated （体重）",
            squat: "squat kg （深蹲）",
            bench: "bench press kg （卧推）",
            deadlift: "deadlift kg （硬拉）",
            total: "competition total kg （总成绩）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, strengthCalc);
}
