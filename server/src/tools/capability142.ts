// loop142 capability batch: grade_calc — deterministic grade /
// weighted-average / GPA arithmetic （加权平均 绩点计算 目标所需分
// 平时期末权重 去最低分） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no file).
// Gap evidence: the 172-tool catalog's math_calc does plain
// arithmetic/stats/percent/split and stats_calc does distributions
// and tests, but nothing knows grades: "高数 85 分 5 学分、英语 92
// 分 3 学分，加权平均多少" / "绩点 3.7、3.3 按学分平均" / "已修
// 60 学分均分 82，想毕业 85，剩下 40 学分每门要考多少" / "平时占
// 30% 拿了 90，期末占 70%，想总评 85 期末要多少" / "五次测验去
// 掉最低分平均多少" fall back to the model doing weighted sums in
// its head, where a credit weight or a remaining-weight slip
// changes the answer a student plans around.
// Rules (stated in results): NO school's grading system is built
// in — no score-to-grade-point mapping (4.0/5.0/百分制换算各校
// 不同）, no pass mark, no full mark is assumed. Grade points and
// credits are the user's own numbers; feasibility ("还来得及吗")
// is judged only against a maxScore the user gives, otherwise the
// needed number is stated with no cap judgement. Component
// percents must sum to 100 as given — a partial list refuses with
// its sum instead of being silently renormalised. Scores above a
// given maxScore are stated as over-max (extra credit?), never
// clamped. Drop-lowest drops by score value and names what was
// dropped; ties drop the stated count only. Unknown/credential-
// shaped/unrelated fields refuse by name (credential check via
// the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed,
// parameter errors never
// echo the raw string, course names echo only in safe shape.
// Arithmetic only — no admission, scholarship or pass/fail advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolPlainNum, toolRangedParsers, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt142(n: number): string { return toolFmtNum(n); }
/* loop143: derived values snap to display precision (10 sig digits,
   the leave_calc loop142 rule) before comparison/details — an
   exact-target components total read "总评 71.31（目标 71.31，还差
   1.421085472e-14）" and an exact-cap needed average judged
   infeasible at 100.00000000000001. zeroResid also zeroes a
   residual that is float error relative to its operand scale. */
const snap142 = (n: number): number => Number(n.toPrecision(10));
const zeroResid142 = (n: number, scale: number): number =>
  Math.abs(n) <= Math.abs(scale) * 1e-12 ? 0 : snap142(n);
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef142 { zh: string; fields: string[] }
const OPS142: Record<string, OpDef142> = {
  weighted: { zh: "加权平均", fields: ["entries", "scores", "weights", "maxScore"] },
  gpa: { zh: "绩点计算", fields: ["entries", "scores", "weights", "scaleMax"] },
  needed: { zh: "目标所需分", fields: ["currentAverage", "completedWeight", "targetAverage", "remainingWeight", "maxScore"] },
  components: { zh: "平时期末权重", fields: ["components", "targetTotal", "maxScore"] },
  percent: { zh: "得分率", fields: ["score", "percent", "maxScore"] },
  drop: { zh: "去最低分", fields: ["scores", "dropLowest", "maxScore"] },
};
const OP_ALIAS142: Record<string, string> = {
  weighted: "weighted", weighted_average: "weighted", "加权平均": "weighted", "学分加权": "weighted", "加权均分": "weighted",
  gpa: "gpa", "绩点计算": "gpa", "绩点": "gpa", "平均绩点": "gpa",
  needed: "needed", needed_score: "needed", "目标所需分": "needed", "还差多少分": "needed", "目标均分": "needed",
  components: "components", component: "components", "平时期末权重": "components", "总评计算": "components", "平时分期末分": "components",
  percent: "percent", "得分率": "percent", "百分制换算": "percent", "得分百分比": "percent",
  drop: "drop", drop_lowest: "drop", "去最低分": "drop", "去掉最低分": "drop",
};

const SPEC142: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  entries: ["entries", "课程清单", "成绩清单"],
  scores: ["scores", "分数清单", "各科分数"],
  weights: ["weights", "学分清单", "权重清单"],
  maxScore: ["maxScore", "满分", "最高分"],
  scaleMax: ["scaleMax", "绩点满分", "绩点上限"],
  currentAverage: ["currentAverage", "当前均分", "已修均分"],
  completedWeight: ["completedWeight", "已修学分", "已完成权重"],
  targetAverage: ["targetAverage", "目标均分", "目标平均分"],
  remainingWeight: ["remainingWeight", "剩余学分", "剩余权重"],
  components: ["components", "组成部分", "权重组成"],
  targetTotal: ["targetTotal", "目标总评", "目标总分"],
  score: ["score", "得分", "分数"],
  percent: ["percent", "百分比", "得分率值"],
  dropLowest: ["dropLowest", "去掉个数", "去最低个数"],
};

export function registerCapability142Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const gradeCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC142, "grade_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC142, name, "grade_calc", "json");
    const present = Object.keys(SPEC142).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS142[key] ?? OP_ALIAS142[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS142).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (plain arithmetic/stats are math_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("components") && subset(OPS142.components!.fields)) op = "components";
      else if (has("dropLowest") && subset(OPS142.drop!.fields)) op = "drop";
      else if (has("currentAverage", "targetAverage", "completedWeight", "remainingWeight") && subset(OPS142.needed!.fields)) op = "needed";
      else if (has("scaleMax") && subset(OPS142.gpa!.fields)) op = "gpa";
      else if ((has("entries") || (has("scores") && has("weights"))) && subset(OPS142.weighted!.fields)) op = "weighted";
      else if (has("score", "percent") && subset(OPS142.percent!.fields)) op = "percent";
      if (!op)
        bad(`grade_calc needs op （类型，如 加权平均/绩点计算/目标所需分/平时期末权重/得分率/去最低分） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS142[op!]!.zh}）`;
    }
    const def = OPS142[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string */
    /* D99: numOf 收口既有核心 toolPlainNum(D97), tinyNote="" 钉死原语义 */
    const numOf = (v: unknown, name: string): number => toolPlainNum(v, name, "");
    /* D100: ranged/optRanged/numIn 收口 types 核心 toolRangedParsers */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    /* entries rows: [name, value, weight] or [value, weight];
       or parallel scores+weights. value = score or grade point. */
    const rowsOf = (valueZh: string, valueMax: number): { name?: string; value: number; weight: number }[] => {
      const hasEntries = field("entries") !== undefined;
      const hasScores = field("scores") !== undefined;
      const hasWeights = field("weights") !== undefined;
      if (hasEntries && (hasScores || hasWeights))
        bad(`give entries （课程清单） or scores+weights （分数清单+学分清单）, not both — which set governs is not guessed; nothing was done`);
      if (!hasEntries && !(hasScores && hasWeights))
        bad(`op=${op} (${def.zh}) needs entries like [["高数",85,5],["英语",92,3]] （课程名，${valueZh}，学分） or scores+weights parallel lists; nothing was done`);
      const rows: { name?: string; value: number; weight: number }[] = [];
      if (hasEntries) {
        const ev = field("entries");
        if (!Array.isArray(ev) || !ev.length || ev.length > 200)
          bad(`entries （课程清单） must be a list of 1-200 rows like [["高数",85,5]], got ${showVal(ev)}; nothing was done`);
        for (const [i, rawRow] of (ev as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3))
            bad(`entries row ${i + 1} must be [${valueZh},学分] or [课程名，${valueZh},学分], got ${showVal(row)}; nothing was done`);
          const named = row.length === 3;
          if (named && typeof row[0] !== "string")
            bad(`entries row ${i + 1} course name must be text, got ${showVal(row[0])}; nothing was done`);
          rows.push({
            ...(named ? { name: row[0] as string } : {}),
            value: numIn(row[named ? 1 : 0], `entries row ${i + 1} ${valueZh}`, 0, valueMax),
            weight: numIn(row[named ? 2 : 1], `entries row ${i + 1} 学分/权重`, 0, 10000, true),
          });
        }
      } else {
        const sv = field("scores") as unknown[], wv = field("weights") as unknown[];
        if (!Array.isArray(sv) || !Array.isArray(wv) || !sv.length || sv.length > 200 || sv.length !== wv.length)
          bad(`scores and weights must be parallel lists of the same length 1-200, got ${showVal(sv)} / ${showVal(wv)}; nothing was done`);
        for (let i = 0; i < sv.length; i++)
          rows.push({
            value: numIn(sv[i], `scores[${i}] ${valueZh}`, 0, valueMax),
            weight: numIn(wv[i], `weights[${i}] 学分/权重`, 0, 10000, true),
          });
      }
      return rows;
    };
    const scoreListOf = (): number[] => {
      const sv = field("scores");
      if (!Array.isArray(sv) || !sv.length || sv.length > 200)
        bad(`op=${op} (${def.zh}) needs scores （分数清单） as a list of 1-200 numbers, got ${showVal(sv)}; nothing was done`);
      return (sv as unknown[]).map((v, i) => numIn(v, `scores[${i}] 分数`, 0, 100000));
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "weighted":
      case "gpa": {
        const isGpa = op === "gpa";
        const rows = rowsOf(isGpa ? "绩点" : "分数", isGpa ? 100 : 100000);
        const cap = isGpa ? optRanged("scaleMax", "绩点满分", 0, 100, true)
          : optRanged("maxScore", "满分", 0, 100000, true);
        const totalWeight = snap142(rows.reduce((s, r) => s + r.weight, 0)); /* loop143 */
        const weightedSum = rows.reduce((s, r) => s + r.value * r.weight, 0);
        const avg = snap142(weightedSum / rows.reduce((s, r) => s + r.weight, 0)); /* loop143 */
        const plainAvg = snap142(rows.reduce((s, r) => s + r.value, 0) / rows.length); /* loop143 */
        const over = cap === undefined ? [] : rows.filter((r) => r.value > cap);
        Object.assign(details, { count: rows.length, totalWeight, weightedAverage: avg,
          plainAverage: plainAvg, ...(cap !== undefined ? { [isGpa ? "scaleMax" : "maxScore"]: cap, overMaxCount: over.length } : {}) });
        lines.push(`${rows.length} 门、总${isGpa ? "学分" : "权重/学分"} ${fmt142(totalWeight)}，${isGpa ? "平均绩点" : "加权平均"} ${fmt142(avg)}（不加权简单平均 ${fmt142(plainAvg)}，仅作对照）`);
        if (rows.some((r) => r.name !== undefined) && rows.length <= 20)
          lines.push(rows.map((r) => `${r.name !== undefined ? `${safeEcho(r.name)} ` : ""}${fmt142(r.value)}×${fmt142(r.weight)}`).join("，"));
        if (over.length)
          lines.push(`（有 ${over.length} 门${isGpa ? "绩点" : "分数"}超过你给的${isGpa ? "绩点满分" : "满分"} ${fmt142(cap!)}，未截断——若是填错请核对）`);
        if (isGpa && cap === undefined)
          lines.push("（绩点由你给，未内置任何分数→绩点换算表——各校换算不同；给了 scaleMax 绩点满分才核对是否超上限）");
        break;
      }
      case "needed": {
        const cur = ranged("currentAverage", "当前均分", 0, 100000);
        const doneW = ranged("completedWeight", "已修学分", 0, 1000000, true);
        const target = ranged("targetAverage", "目标均分", 0, 100000);
        const restW = ranged("remainingWeight", "剩余学分", 0, 1000000, true);
        const cap = optRanged("maxScore", "满分", 0, 100000, true);
        const need = zeroResid142( /* loop143 */
          (target * (doneW + restW) - cur * doneW) / restW,
          (Math.abs(target) * (doneW + restW) + Math.abs(cur) * doneW) / restW);
        Object.assign(details, { currentAverage: cur, completedWeight: doneW,
          targetAverage: target, remainingWeight: restW, neededAverage: need,
          ...(cap !== undefined ? { maxScore: cap, feasible: need <= cap } : {}) });
        lines.push(`已修 ${fmt142(doneW)} 学分均分 ${fmt142(cur)}，想总均分 ${fmt142(target)}，剩余 ${fmt142(restW)} 学分平均需要 ${fmt142(need)}`);
        if (need <= 0)
          lines.push("（已锁定：剩余学分哪怕 0 分，总均分也已达到目标）");
        else if (cap !== undefined)
          lines.push(need <= cap
            ? `（按满分 ${fmt142(cap)} 算可达，剩余平均要拿到满分的 ${fmt142(need / cap * 100)}%）`
            : `（按满分 ${fmt142(cap)} 算不可达：剩余全满分总均分也只有 ${fmt142(snap142((cur * doneW + cap * restW) / (doneW + restW)))}）`); /* loop143 */
        else
          lines.push("（未给满分 maxScore，不判断可不可达——给了满分才核对）");
        break;
      }
      case "components": {
        const cv = field("components");
        if (!Array.isArray(cv) || !cv.length || cv.length > 50)
          bad(`op=components （平时期末权重） needs components like [["平时",30,90],["期末",70]] （名称，占比%，得分可省略=还没考）, got ${showVal(cv)}; nothing was done`);
        const cap = optRanged("maxScore", "满分", 0, 100000, true);
        const target = optRanged("targetTotal", "目标总评", 0, 100000);
        const parts: { name?: string; pct: number; score?: number }[] = [];
        for (const [i, rawRow] of (cv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length < 2 || row.length > 3)
            bad(`components row ${i + 1} must be [名称，占比%] or [名称，占比%，得分] or [占比%，得分], got ${showVal(row)}; nothing was done`);
          const named = typeof row[0] === "string";
          const pctAt = named ? 1 : 0;
          if (row.length - pctAt < 1 || row.length - pctAt > 2)
            bad(`components row ${i + 1} must be [名称，占比%] or [名称，占比%，得分] or [占比%，得分], got ${showVal(row)}; nothing was done`);
          parts.push({
            ...(named ? { name: row[0] as string } : {}),
            pct: numIn(row[pctAt], `components row ${i + 1} 占比%`, 0, 100, true),
            ...(row.length - pctAt === 2
              ? { score: numIn(row[pctAt + 1], `components row ${i + 1} 得分`, 0, 100000) } : {}),
          });
        }
        const pctSum = snap142(parts.reduce((s, p) => s + p.pct, 0)); /* loop143 */
        if (Math.abs(pctSum - 100) > 1e-6)
          bad(`components percents sum to ${fmt142(pctSum)}%, not 100% — a partial list is not silently renormalised; give every component or fix the percents; nothing was done`);
        const scored = parts.filter((p) => p.score !== undefined);
        const unscored = parts.filter((p) => p.score === undefined);
        const earned = snap142(scored.reduce((s, p) => s + p.pct / 100 * p.score!, 0)); /* loop143 */
        const restPct = snap142(unscored.reduce((s, p) => s + p.pct, 0)); /* loop143 */
        const over = cap === undefined ? [] : scored.filter((p) => p.score! > cap);
        Object.assign(details, { percentSum: pctSum, earnedPoints: earned,
          remainingPercent: restPct, scoredCount: scored.length, unscoredCount: unscored.length,
          ...(target !== undefined ? { targetTotal: target } : {}),
          ...(cap !== undefined ? { maxScore: cap, overMaxCount: over.length } : {}) });
        lines.push(parts.map((p) => `${p.name !== undefined ? `${safeEcho(p.name)} ` : ""}占 ${fmt142(p.pct)}%${p.score !== undefined ? ` 得 ${fmt142(p.score)}` : " 未考"}`).join("，"));
        if (!unscored.length) {
          details.finalTotal = earned;
          lines.push(`总评 ${fmt142(earned)}${target !== undefined ? `（目标 ${fmt142(target)}，${earned >= target ? "已达到" : `还差 ${fmt142(snap142(target - earned))}`}）` : ""}`); /* loop143 */
        } else {
          lines.push(`已锁定 ${fmt142(earned)} 分（已考部分折算），还剩 ${fmt142(restPct)}% 未考`);
          if (cap !== undefined)
            lines.push(`（剩余全满分 ${fmt142(cap)} 时总评最高 ${fmt142(earned + restPct / 100 * cap)}）`);
          if (target !== undefined) {
            const need = zeroResid142((target - earned) / (restPct / 100), /* loop143 */
              (Math.abs(target) + Math.abs(earned)) / (restPct / 100));
            details.neededAverage = need;
            if (cap !== undefined) details.feasible = need <= cap;
            lines.push(need <= 0
              ? `想总评 ${fmt142(target)}：已锁定，剩余 0 分也够`
              : `想总评 ${fmt142(target)}：剩余部分平均需要 ${fmt142(need)}${cap !== undefined ? (need <= cap ? `（满分 ${fmt142(cap)}，可达）` : `（超过满分 ${fmt142(cap)}，不可达）`) : "（未给满分，不判断可不可达）"}`);
          }
        }
        if (over.length)
          lines.push(`（有 ${over.length} 部分得分超过你给的满分 ${fmt142(cap!)}，未截断——若是填错请核对）`);
        break;
      }
      case "percent": {
        const hasScore = field("score") !== undefined;
        const hasPercent = field("percent") !== undefined;
        if (hasScore === hasPercent)
          bad(`op=percent （得分率） needs exactly one of score （得分） or percent （百分比，如 85 表示 85%）, plus maxScore （满分）; nothing was done`);
        if (field("maxScore") === undefined)
          bad(`op=percent （得分率） needs maxScore （满分） — 100 分制不默认（各科满分不同，给你的）; nothing was done`);
        const cap = ranged("maxScore", "满分", 0, 100000, true);
        if (hasScore) {
          const score = ranged("score", "得分", 0, 100000);
          const pct = snap142(score / cap * 100); /* loop143 */
          Object.assign(details, { score, maxScore: cap, percent: pct, lostPoints: snap142(cap - score) });
          lines.push(`得分 ${fmt142(score)} / 满分 ${fmt142(cap)} = ${fmt142(pct)}%${score > cap ? "（超过满分，未截断）" : `，失 ${fmt142(cap - score)} 分`}`);
        } else {
          const pct = ranged("percent", "百分比", 0, 10000);
          const score = snap142(pct / 100 * cap); /* loop143 */
          Object.assign(details, { percent: pct, maxScore: cap, score });
          lines.push(`满分 ${fmt142(cap)} 的 ${fmt142(pct)}% = ${fmt142(score)} 分${pct > 100 ? "（超过 100%，未截断）" : ""}`);
        }
        break;
      }
      case "drop": {
        const scores = scoreListOf();
        const dropRaw = field("dropLowest");
        if (dropRaw === undefined)
          bad(`op=drop （去最低分） needs dropLowest （去掉个数，如 1） plus scores （分数清单）; nothing was done`);
        const dropN = numOf(dropRaw, "dropLowest");
        if (!Number.isInteger(dropN) || dropN < 1 || dropN >= scores.length)
          bad(`dropLowest （去掉个数） must be a whole number from 1 to ${scores.length - 1} (at least one score must remain), got ${fmt142(dropN)}; nothing was done`);
        const cap = optRanged("maxScore", "满分", 0, 100000, true);
        const sorted = [...scores].sort((x, y) => x - y);
        const dropped = sorted.slice(0, dropN);
        const kept = sorted.slice(dropN);
        const avgBefore = snap142(scores.reduce((s, x) => s + x, 0) / scores.length); /* loop143 */
        const avgAfter = snap142(kept.reduce((s, x) => s + x, 0) / kept.length); /* loop143 */
        const over = cap === undefined ? 0 : scores.filter((x) => x > cap).length;
        Object.assign(details, { count: scores.length, dropLowest: dropN,
          dropped, keptCount: kept.length, averageBefore: avgBefore, averageAfter: avgAfter,
          ...(cap !== undefined ? { maxScore: cap, overMaxCount: over } : {}) });
        lines.push(`${scores.length} 个分数去掉最低 ${dropN} 个（${dropped.map(fmt142).join("、")}），平均 ${fmt142(avgBefore)} → ${fmt142(avgAfter)}（剩 ${kept.length} 个）`);
        if (over)
          lines.push(`（有 ${over} 个分数超过你给的满分 ${fmt142(cap!)}，未截断——若是填错请核对）`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（分数/绩点/学分/占比/满分一律由你给，不内置任何学校的分数→绩点换算、及格线或满分制；"
      + "只算数，不判断录取/奖学金/及格与否；普通算术与统计用 math_calc/stats_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "grade_calc",
    description: "Deterministic grade, weighted-average and GPA maths — never weight scores by credits or solve for a needed final score in your head （加权平均 绩点计算 目标所需分 平时期末权重 得分率 去最低分）. No school grading system built in: no score-to-grade-point mapping, pass mark or full mark assumed — grade points, credits, percents and maxScore are the user's, and feasibility is judged only against a given maxScore. op=weighted entries [[name,score,credits],...] or scores+weights (+maxScore) -> credit-weighted average. op=gpa entries [[name,gradePoint,credits],...] (+scaleMax) -> average grade point. op=needed currentAverage+completedWeight+targetAverage+remainingWeight (+maxScore) -> average needed on the rest. op=components [[name,percent,score?],...] percents must sum to 100 (+targetTotal, +maxScore) -> locked points, remaining weight, needed average. op=percent score or percent + maxScore (required, 100 not assumed) -> the other. op=drop scores+dropLowest -> average before/after. Missing op inferred only from an unambiguous field set. Plain arithmetic/stats are math_calc/stats_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC142).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weighted 加权平均， gpa 绩点计算， needed 目标所需分， components 平时期末权重， percent 得分率， drop 去最低分 (inferred from an unambiguous field set only)",
            entries: "rows [[course,score,credits],...] or [[score,credits],...] （课程清单）; for gpa the middle value is the user's grade point",
            scores: "parallel score list （分数清单）, with weights for weighted/gpa, alone for drop",
            weights: "parallel credits/weights list （学分清单）, same length as scores",
            maxScore: "full mark given by the user （满分）; required for percent, never assumed 100",
            scaleMax: "grade-point scale maximum given by the user, e.g. 4 or 5 （绩点满分）; optional cap check only",
            currentAverage: "average so far （当前均分）",
            completedWeight: "credits already completed （已修学分）",
            targetAverage: "target overall average （目标均分）",
            remainingWeight: "credits remaining （剩余学分）",
            components: "rows [[name,percent,score?],...] （组成部分）; percents must sum to 100, score omitted = not taken yet",
            targetTotal: "target final total for components （目标总评）",
            score: "score obtained （得分）, with maxScore",
            percent: "percent value, 85 means 85% （百分比）, with maxScore",
            dropLowest: "how many lowest scores to drop （去掉个数）, whole number, at least one score remains",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, gradeCalc);
}
