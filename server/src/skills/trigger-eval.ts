// 技能触发评测（K-75）：description 承担技能的全部触发责任——
// 准入安全关（scanSkill）查的是「装上危不危险」，本面补的是功
// 能关：「装上了能不能被正确触发」。评测集约定与 agentskills.io
// 官方格式兼容：技能目录旁置 evals/eval_queries.json，每条
// {query, should_trigger}；应触发与不应触发各半，不应触发的贵
// 在 near-miss（共享关键词、实属邻近任务）。
// 跑法（官方口径逐项对位）：每条跑多次（缺省 3）算触发率，率过
// 阈值（缺省 0.5，严格大于/小于，恰等不算过）判该条通过；查询
// 集按类别分层 60/40 切 train/validation（种子固定、跨轮不变），
// 改 description 只许看 train 失败；多轮迭代按 validation 通过
// 率选最佳而非最后一轮，约 5 轮封顶（TRIGGER_EVAL_MAX_ROUNDS）。
// 判定面是注入缝（TriggerJudge）：本模块不内置任何判定实现，
// 评测跑法确定性可重放（同种子同判定序列恒同结果）。生产实现
// 在 skills/trigger-judge.ts（批二十三裁定）：按技能 manifest
// 的触发声明做确定性匹配、判定理由逐次入账——触发层不用模
// 型判定（批十一文件头曾预设「模型读 description 决定」，该预
// 设就此作废）；确定性判定下同条查询多次运行结果恒同，触发
// 率收敛为 0/1，评测测的是触发声明的质量。

import { mathImul } from "../runtime/math-imul.js"; /* D232 */
import { jsonStringify } from "../runtime/json-stringify.js"; /* D270 */

/** 评测集在技能目录中的旁置约定路径（与官方格式兼容）。 */
export const EVAL_QUERIES_REL_PATH = "evals/eval_queries.json";
export const TRIGGER_EVAL_DEFAULT_RUNS = 3;
export const TRIGGER_EVAL_DEFAULT_THRESHOLD = 0.5;
/** 迭代轮数上限（官方口径：约 5 轮；超过多半是查询集本身的问题）。 */
export const TRIGGER_EVAL_MAX_ROUNDS = 5;
/** 切分缺省种子：固定值保证同一查询集跨轮切分不变。 */
export const TRIGGER_EVAL_DEFAULT_SEED = 20261112;

export interface EvalQuery {
  query: string;
  shouldTrigger: boolean;
}

/**
 * 解析 eval_queries.json（官方形状：数组 of {query, should_trigger}；
 * 同时容忍 shouldTrigger 驼峰写法）。形状不合响亮抛错——把坏的评
 * 测集静默当空集，会让「评测通过」变成无证据的空话。
 */
export function parseEvalQueries(jsonText: string): EvalQuery[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(String(jsonText || ""));
  } catch (error) {
    throw new Error(`eval queries: not valid JSON (${(error as Error).message})`);
  }
  if (!Array.isArray(parsed)) throw new Error("eval queries: expected a JSON array of {query, should_trigger}");
  return parsed.map((entry, i) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`eval queries: entry ${i} is not an object`);
    }
    const rec = entry as Record<string, unknown>;
    const query = typeof rec.query === "string" ? rec.query.trim() : "";
    if (!query) throw new Error(`eval queries: entry ${i} has no query text`);
    const flag = rec.should_trigger ?? rec.shouldTrigger;
    if (typeof flag !== "boolean") throw new Error(`eval queries: entry ${i} ("${query.slice(0, 40)}") has no boolean should_trigger`);
    return { query, shouldTrigger: flag };
  });
}

/** D171 同体收口：eval_queries.json 随附文件序列化原在
 * skills/life-pack 以 lifePackEvalFile(skill) 一份、
 * skills/official-pack 以 officialPackEvalFile(entry) 一份，
 * 两体逐字全等（裸数组 {query, should_trigger}、JSON.stringify
 * 两空格缩进、文件名为 eval_queries.json；不 trim、不校验、
 * 不去重，额外字段丢弃，query/shouldTrigger 原样透传——
 * undefined 字段由 JSON.stringify 省略、非有限数转 null、
 * toJSON/BigInt/循环引用走 stringify 原样语义）。本叶已是
 * EvalQuery 与 parseEvalQueries（逆向解析）的家，序列化收口
 * 于此；两面留原名原签名包装委托，调用点与导出面零改，
 * 本函数不进 skills/index 公共面。异形不并：memory/distill
 * 只组装 should_trigger 查询数组（非文件形状）、teach 派生
 * starter 查询，留原面。类型外非法容器（evalQueries 非数组）
 * 双树同抛 TypeError，仅 V8 消息中变量名由 skill/entry.evalQueries
 * 变为 queries（unit215 钉死此唯一差异面）。 */
export function evalQueriesFile(queries: readonly EvalQuery[]): { name: string; content: string } {
  return {
    name: "eval_queries.json",
    content: jsonStringify(
      queries.map((q) => ({ query: q.query, should_trigger: q.shouldTrigger })),
      null,
      2,
    ),
  };
}

/**
 * 触发判定面（装配注入）：给定技能名＋description＋一条查询，
 * 回答「在这条查询下该技能会不会被加载」。runIndex 供判定面区
 * 分同条多次运行（若判定面是非确定性的，这正是要跑多次的原
 * 因；生产确定性实现忽略它，只入账）。
 */
export type TriggerJudge = (input: {
  skillName: string;
  description: string;
  query: string;
  runIndex: number;
}) => boolean | Promise<boolean>;

export type EvalSplit = "train" | "validation";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = mathImul(t ^ (t >>> 15), t | 1);
    t ^= t + mathImul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 分层切分：正/负例各自洗牌后按 60/40 切，两侧保持类别比例；
 * 同一查询集＋同一种子恒得同一切分（跨轮可比的前提）。
 */
export function splitEvalQueries(
  queries: readonly EvalQuery[],
  seed: number = TRIGGER_EVAL_DEFAULT_SEED,
): { train: EvalQuery[]; validation: EvalQuery[] } {
  const rng = mulberry32(seed);
  const shuffled = (list: EvalQuery[]): EvalQuery[] => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j] as EvalQuery, out[i] as EvalQuery];
    }
    return out;
  };
  const train: EvalQuery[] = [];
  const validation: EvalQuery[] = [];
  for (const cls of [true, false]) {
    const group = shuffled(queries.filter((q) => q.shouldTrigger === cls));
    const cut = Math.round(group.length * 0.6);
    train.push(...group.slice(0, cut));
    validation.push(...group.slice(cut));
  }
  return { train, validation };
}

export interface TriggerEvalCase {
  query: string;
  shouldTrigger: boolean;
  split: EvalSplit;
  /** 实际执行的判定次数（判定面抛错的次数单记 errors，不并入分母）。 */
  runs: number;
  triggered: number;
  errors: number;
  rate: number;
  passed: boolean;
}

export interface TriggerEvalSummary {
  total: number;
  passed: number;
  passRate: number;
}

export interface TriggerEvalResult {
  skillName: string;
  description: string;
  runs: number;
  threshold: number;
  seed: number;
  cases: TriggerEvalCase[];
  train: TriggerEvalSummary;
  validation: TriggerEvalSummary;
  all: TriggerEvalSummary;
  /** 全集每条都过才算过（启用门的口径：功能关不放半吊子）。 */
  passed: boolean;
  ranAt: number;
}

function summarize(cases: readonly TriggerEvalCase[]): TriggerEvalSummary {
  const passed = cases.filter((c) => c.passed).length;
  return { total: cases.length, passed, passRate: cases.length ? passed / cases.length : 0 };
}

/**
 * 跑一轮触发评测。判定面单次抛错按「该次不计」处理并计数——测
 * 量工具不许因一次抖动整轮作废，也不许把错误吞成触发或未触发。
 * 全部判定都抛错的条目 rate=0、passed=false（如实不及格）。
 */
export async function runTriggerEval(input: {
  skillName: string;
  description: string;
  queries: readonly EvalQuery[];
  judge: TriggerJudge;
  runs?: number;
  threshold?: number;
  seed?: number;
  now?: number;
}): Promise<TriggerEvalResult> {
  const runs = Math.max(1, Math.floor(input.runs ?? TRIGGER_EVAL_DEFAULT_RUNS));
  const threshold = input.threshold ?? TRIGGER_EVAL_DEFAULT_THRESHOLD;
  const seed = input.seed ?? TRIGGER_EVAL_DEFAULT_SEED;
  const { train, validation } = splitEvalQueries(input.queries, seed);
  const tagged: { q: EvalQuery; split: EvalSplit }[] = [
    ...train.map((q) => ({ q, split: "train" as const })),
    ...validation.map((q) => ({ q, split: "validation" as const })),
  ];
  const cases: TriggerEvalCase[] = [];
  for (const { q, split } of tagged) {
    let triggered = 0;
    let errors = 0;
    let done = 0;
    for (let runIndex = 0; runIndex < runs; runIndex++) {
      try {
        const hit = await input.judge({
          skillName: input.skillName,
          description: input.description,
          query: q.query,
          runIndex,
        });
        done++;
        if (hit) triggered++;
      } catch {
        errors++;
      }
    }
    const rate = done ? triggered / done : 0;
    cases.push({
      query: q.query,
      shouldTrigger: q.shouldTrigger,
      split,
      runs: done,
      triggered,
      errors,
      rate,
      passed: done > 0 && (q.shouldTrigger ? rate > threshold : rate < threshold),
    });
  }
  const trainCases = cases.filter((c) => c.split === "train");
  const validationCases = cases.filter((c) => c.split === "validation");
  return {
    skillName: input.skillName,
    description: input.description,
    runs,
    threshold,
    seed,
    cases,
    train: summarize(trainCases),
    validation: summarize(validationCases),
    all: summarize(cases),
    passed: cases.length > 0 && cases.every((c) => c.passed),
    ranAt: input.now ?? Date.now(),
  };
}

/**
 * 多轮迭代选最佳（官方口径）：按 validation 通过率选，依次以
 * train 通过率、全集通过率打破平局，再平局取最早一轮——最后一
 * 轮不天然最优（可能已对 train 过拟合）。空输入返回 -1。
 */
export function selectBestTriggerEvalRound(results: readonly TriggerEvalResult[]): number {
  let best = -1;
  const score = (r: TriggerEvalResult): [number, number, number] => [
    r.validation.total ? r.validation.passRate : r.train.passRate,
    r.train.passRate,
    r.all.passRate,
  ];
  for (let i = 0; i < results.length; i++) {
    if (best < 0) {
      best = i;
      continue;
    }
    const a = score(results[i] as TriggerEvalResult);
    const b = score(results[best] as TriggerEvalResult);
    if (a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2])))) best = i;
  }
  return best;
}
