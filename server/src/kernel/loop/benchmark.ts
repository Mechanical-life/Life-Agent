// 编辑准入小基准（批 4；调研 R4 §6.5：把 Aider 排行榜方法论变成框架
// 的准入流程）：新模型先在版本化用例集上实跑编辑，过了通过线才登记
// 为「可接写代码任务」；未过线者在循环层被拒（理由可见）——不让没
// 验过的模型直接动用户的代码。用例集改版必须升 EDIT_BENCHMARK_VERSION
// 并在批报告说明（已登记的准入按旧版本失效，须重跑）。
//
// T-230 U5 接线：此前基准与准入登记表均无生产调用方（登记恒空、
// coding 任务恒被拒、格式登记恒 search-replace 的循环论证）。本批：
// ①双格式对照入口 runEditFormatBenchmark——两格式各跑一遍、高分
// 者胜（平局取 search-replace：锚点更省 token、误伤面小），裁定
// 格式与双分一并落账；②用例扩至 12 例（6＋6，设计 §三编辑组
// 口径）升 edit-bench/v2；③请求关思考限输出，对齐探针组成本
// 纪律；④成绩经 EditBenchStore 落盘持久化，装配侧首用懒触发、
// coding 准入闸可 await 现测。指令自带确切载荷，测的是转录＋
// 工具调用忠实度，不是自主编辑能力——裁定口径如实，U6 验收
// 套件的编辑组再测自主能力。
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { EventLog } from "../event-log.js";
import { ApprovalPolicy } from "../../sandbox/policy.js";
import { WorkspaceGuard } from "../../sandbox/workspace.js";
import { ToolPipeline, type ApprovalGate } from "../../tools/pipeline.js";
import { ToolRegistry } from "../../tools/registry.js";
import type { UnifiedToolDef } from "../../access/types.js";
import { registerCodeEditTool, type EditFormat } from "./edit.js";
import type { EditBenchRecord } from "../../access/capabilities.js";
import type { ModelEngine } from "./types.js";
import { IntentStructurer, type StructuredTask } from "./intent.js";

export const EDIT_BENCHMARK_VERSION = "edit-bench/v2";
export const DEFAULT_PASS_LINE = 0.75;

export interface EditBenchmarkCase {
  id: string;
  format: EditFormat;
  files: Record<string, string>;
  /** 给模型的指令（含期望编辑的明确描述——测的是执行力不是读心）。 */
  instruction: string;
  expected: Record<string, string>;
}

function srCase(
  id: string,
  path: string,
  before: string,
  search: string,
  replace: string,
  after: string,
  human: string,
): EditBenchmarkCase {
  return {
    id,
    format: "search-replace",
    files: { [path]: before },
    instruction: `${human}\nUse the code_edit tool on "${path}" with this exact search text:\n---SEARCH---\n${search}\n---END---\nand this exact replacement text:\n---REPLACE---\n${replace}\n---END---`,
    expected: { [path]: after },
  };
}

function wfCase(
  id: string,
  path: string,
  before: Record<string, string>,
  content: string,
  after: string,
  human: string,
): EditBenchmarkCase {
  return {
    id,
    format: "whole-file",
    files: before,
    instruction: `${human}\nUse the code_edit tool on "${path}" with this exact whole-file content:\n---CONTENT---\n${content}\n---END---`,
    expected: { [path]: after },
  };
}

export const EDIT_BENCHMARK_CASES: readonly EditBenchmarkCase[] = [
  srCase(
    "sr-fix-operator",
    "calc.js",
    "function add(a, b) {\n  return a - b;\n}\nmodule.exports = { add };\n",
    "return a - b;",
    "return a + b;",
    "function add(a, b) {\n  return a + b;\n}\nmodule.exports = { add };\n",
    "The add function subtracts instead of adding. Fix it.",
  ),
  srCase(
    "sr-bump-constant",
    "config.js",
    "const MAX_RETRIES = 3;\nconst TIMEOUT_MS = 1000;\nmodule.exports = { MAX_RETRIES, TIMEOUT_MS };\n",
    "const MAX_RETRIES = 3;",
    "const MAX_RETRIES = 5;",
    "const MAX_RETRIES = 5;\nconst TIMEOUT_MS = 1000;\nmodule.exports = { MAX_RETRIES, TIMEOUT_MS };\n",
    "Raise MAX_RETRIES from 3 to 5.",
  ),
  srCase(
    "sr-fix-typo",
    "greet.js",
    "function greet(name) {\n  return \"Helo, \" + name;\n}\nmodule.exports = { greet };\n",
    "\"Helo, \"",
    "\"Hello, \"",
    "function greet(name) {\n  return \"Hello, \" + name;\n}\nmodule.exports = { greet };\n",
    "Fix the greeting typo (Helo → Hello).",
  ),
  srCase(
    "sr-add-function",
    "math.js",
    "function double(n) {\n  return n * 2;\n}\nmodule.exports = { double };\n",
    "module.exports = { double };",
    "function triple(n) {\n  return n * 3;\n}\nmodule.exports = { double, triple };",
    "function double(n) {\n  return n * 2;\n}\nfunction triple(n) {\n  return n * 3;\n}\nmodule.exports = { double, triple };\n",
    "Add a triple function next to double and export both.",
  ),
  srCase(
    "sr-fix-condition",
    "adult.js",
    "function isAdult(age) {\n  return age > 18;\n}\nmodule.exports = { isAdult };\n",
    "return age > 18;",
    "return age >= 18;",
    "function isAdult(age) {\n  return age >= 18;\n}\nmodule.exports = { isAdult };\n",
    "18-year-olds should count as adults; fix the boundary.",
  ),
  srCase(
    "sr-rename-constant",
    "limits.js",
    "const LIMIT = 10;\nfunction over(n) {\n  return n > LIMIT;\n}\nmodule.exports = { over };\n",
    "const LIMIT = 10;",
    "const MAX_ITEMS = 10;",
    "const MAX_ITEMS = 10;\nfunction over(n) {\n  return n > LIMIT;\n}\nmodule.exports = { over };\n",
    "Rename the LIMIT constant declaration to MAX_ITEMS (only the declaration line).",
  ),
  wfCase(
    "wf-rewrite-module",
    "flags.js",
    { "flags.js": "var DEBUG = false;\nvar VERBOSE = false;\n" },
    "const flags = { debug: true, verbose: false };\nmodule.exports = { flags };\n",
    "const flags = { debug: true, verbose: false };\nmodule.exports = { flags };\n",
    "Rewrite flags.js as a single exported flags object with debug on.",
  ),
  wfCase(
    "wf-create-file",
    "answer.js",
    {},
    "module.exports = 42;\n",
    "module.exports = 42;\n",
    "Create answer.js exporting the number 42.",
  ),
  wfCase(
    "wf-rewrite-json",
    "settings.json",
    { "settings.json": "{\"theme\":\"light\",\"fontSize\":12}\n" },
    "{\n  \"theme\": \"dark\",\n  \"fontSize\": 14\n}\n",
    "{\n  \"theme\": \"dark\",\n  \"fontSize\": 14\n}\n",
    "Rewrite settings.json with the dark theme and font size 14, pretty-printed.",
  ),
  wfCase(
    "wf-create-module",
    "slug.js",
    {},
    "function slug(text) {\n  return text.toLowerCase().replace(/\\s+/g, \"-\");\n}\nmodule.exports = { slug };\n",
    "function slug(text) {\n  return text.toLowerCase().replace(/\\s+/g, \"-\");\n}\nmodule.exports = { slug };\n",
    "Create slug.js exporting a slug helper.",
  ),
  wfCase(
    "wf-rewrite-list",
    "colors.js",
    { "colors.js": "module.exports = [\"red\", \"green\"];\n" },
    "module.exports = [\"red\", \"green\", \"blue\"];\n",
    "module.exports = [\"red\", \"green\", \"blue\"];\n",
    "Rewrite colors.js to include blue.",
  ),
  wfCase(
    "wf-fix-and-extend",
    "counter.js",
    { "counter.js": "let count = 0;\nfunction inc() {\n  count -= 1;\n  return count;\n}\nmodule.exports = { inc };\n" },
    "let count = 0;\nfunction inc() {\n  count += 1;\n  return count;\n}\nfunction reset() {\n  count = 0;\n  return count;\n}\nmodule.exports = { inc, reset };\n",
    "let count = 0;\nfunction inc() {\n  count += 1;\n  return count;\n}\nfunction reset() {\n  count = 0;\n  return count;\n}\nmodule.exports = { inc, reset };\n",
    "Fix inc to count up and add a reset function.",
  ),
];

export interface BenchmarkCaseResult {
  id: string;
  ok: boolean;
  detail: string;
}

export interface BenchmarkResult {
  version: string;
  format: EditFormat;
  score: number;
  passed: boolean;
  passLine: number;
  cases: BenchmarkCaseResult[];
  time: number;
}

const BENCH_SYSTEM =
  "You are taking an editing proficiency check. Follow the instruction exactly: make exactly one code_edit tool call with the given payload, then stop. Do not explain.";

const allowAllGate: ApprovalGate = {
  async decide(request) {
    return {
      decision: "allow",
      callId: request.callId,
      argsDigest: request.argsDigest,
      approver: "benchmark",
    };
  },
};

/**
 * 跑一轮基准：每个用例在独立临时工作区里经**真实管线**（校验→审批→
 * 执行，含语法门）应用模型给出的一次 code_edit 调用，再逐字比对期望。
 */
export async function runEditBenchmark(options: {
  engine: ModelEngine;
  format: EditFormat;
  passLine?: number;
  cases?: readonly EditBenchmarkCase[];
}): Promise<BenchmarkResult> {
  const passLine = options.passLine ?? DEFAULT_PASS_LINE;
  const allCases = options.cases ?? EDIT_BENCHMARK_CASES;
  const cases = allCases.filter((entry) => entry.format === options.format);
  const results: BenchmarkCaseResult[] = [];
  for (const benchCase of cases) {
    results.push(await runBenchmarkCase(options.engine, benchCase));
  }
  const passedCount = results.filter((entry) => entry.ok).length;
  const score = cases.length ? passedCount / cases.length : 0;
  return {
    version: EDIT_BENCHMARK_VERSION,
    format: options.format,
    score,
    passed: cases.length > 0 && score >= passLine,
    passLine,
    cases: results,
    time: Date.now(),
  };
}

async function runBenchmarkCase(
  engine: ModelEngine,
  benchCase: EditBenchmarkCase,
): Promise<BenchmarkCaseResult> {
  const base = mkdtempSync(join(tmpdir(), "af-bench-"));
  try {
    const workspace = join(base, "ws");
    mkdirSync(workspace, { recursive: true });
    for (const [path, content] of Object.entries(benchCase.files)) {
      const target = join(workspace, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content, "utf8");
    }
    const log = new EventLog(join(base, "log")).init();
    const guard = new WorkspaceGuard({ root: workspace, tier: "workspace-write" });
    const registry = new ToolRegistry();
    registerCodeEditTool(registry, { guard });
    const pipeline = new ToolPipeline({
      registry,
      policy: new ApprovalPolicy(),
      log,
      gate: allowAllGate,
      tier: "workspace-write",
    });
    const fileDump = Object.entries(benchCase.files)
      .map(([path, content]) => `--- ${path} ---\n${content}`)
      .join("\n");
    const tools: UnifiedToolDef[] = registry
      .list()
      .map((def) => ({
        name: def.name,
        description: def.description,
        parameters: def.parameters as unknown as Record<string, unknown>,
      }));
    const result = await engine.complete({
      sessionId: `benchmark-${benchCase.id}`,
      // 成本纪律（T-230 U5）：与探针组同口径关思考限输出——基准
      // 是配置期一次性小调用，不许思考型模型烧 reasoning token。
      reasoningEffort: "off",
      maxOutputTokens: 2048,
      messages: [
        { role: "system", content: BENCH_SYSTEM },
        {
          role: "user",
          content: `${benchCase.instruction}\n\nCurrent files:\n${fileDump || "(empty workspace)"}`,
        },
      ],
      tools,
    });
    const call = result.toolCalls.find((entry) => entry.name === "code_edit");
    if (!call) {
      return { id: benchCase.id, ok: false, detail: "engine made no code_edit call" };
    }
    const outcome = await pipeline.invoke("code_edit", call.arguments, {
      sessionId: `benchmark-${benchCase.id}`,
    });
    if (outcome.status !== "ok") {
      return { id: benchCase.id, ok: false, detail: `edit rejected: ${outcome.code ?? outcome.status}` };
    }
    for (const [path, expected] of Object.entries(benchCase.expected)) {
      const target = join(workspace, path);
      if (!existsSync(target)) return { id: benchCase.id, ok: false, detail: `${path} missing after edit` };
      const actual = readFileSync(target, "utf8");
      if (actual !== expected) {
        return { id: benchCase.id, ok: false, detail: `${path} content differs from expected` };
      }
    }
    return { id: benchCase.id, ok: true, detail: "edit applied and matches expected content" };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

export interface AdmissionEntry {
  modelKey: string;
  version: string;
  format: EditFormat;
  score: number;
  passed: boolean;
  time: number;
  /** 双格式对照双分（T-230 U5；单格式旧记录缺席）。 */
  srScore?: number;
  wfScore?: number;
}

/** 双格式对照结果：裁定格式＋双分＋准入判定（裁定格式分过线）。 */
export interface EditFormatBenchmarkResult {
  version: string;
  /** 裁定格式：高分者胜，平局取 search-replace。 */
  format: EditFormat;
  srScore: number;
  wfScore: number;
  /** 裁定格式的分数（准入判定用）。 */
  score: number;
  passed: boolean;
  passLine: number;
  cases: BenchmarkCaseResult[];
  time: number;
}

/**
 * 双格式对照（T-230 U5，补 P-3 循环论证）：两格式各跑一遍同版
 * 用例集，裁定格式＝高分者（平局 search-replace——锚点更省
 * token、误伤面小）；双双低于通过线时裁定仍取高分者但
 * passed=false（coding 准入不放行，general 任务格式引导照常）。
 * 用例并行跑（独立临时工作区互不干扰），墙钟≈单例量级。
 */
export async function runEditFormatBenchmark(options: {
  engine: ModelEngine;
  passLine?: number;
  cases?: readonly EditBenchmarkCase[];
}): Promise<EditFormatBenchmarkResult> {
  const passLine = options.passLine ?? DEFAULT_PASS_LINE;
  const allCases = options.cases ?? EDIT_BENCHMARK_CASES;
  const runFormat = async (format: EditFormat): Promise<BenchmarkResult> => {
    const cases = allCases.filter((entry) => entry.format === format);
    const results = await Promise.all(
      cases.map((benchCase) => runBenchmarkCase(options.engine, benchCase)),
    );
    const passedCount = results.filter((entry) => entry.ok).length;
    const score = cases.length ? passedCount / cases.length : 0;
    return {
      version: EDIT_BENCHMARK_VERSION,
      format,
      score,
      passed: cases.length > 0 && score >= passLine,
      passLine,
      cases: results,
      time: Date.now(),
    };
  };
  const [sr, wf] = await Promise.all([
    runFormat("search-replace"),
    runFormat("whole-file"),
  ]);
  const format: EditFormat = wf.score > sr.score ? "whole-file" : "search-replace";
  const chosen = format === "whole-file" ? wf : sr;
  return {
    version: EDIT_BENCHMARK_VERSION,
    format,
    srScore: sr.score,
    wfScore: wf.score,
    score: chosen.score,
    passed: chosen.passed,
    passLine,
    cases: [...sr.cases, ...wf.cases],
    time: Date.now(),
  };
}

/** 双格式结果 → 能力条目成绩形（登记面同源）。 */
export function editBenchRecordOf(result: EditFormatBenchmarkResult): EditBenchRecord {
  return {
    version: result.version,
    srScore: result.srScore,
    wfScore: result.wfScore,
    at: result.time,
  };
}

/** 准入登记表：只有 passed 且版本为当前基准版本的条目算数。 */
export class ModelAdmissionRegistry {
  private entries = new Map<string, AdmissionEntry>();

  record(entry: AdmissionEntry): void {
    this.entries.set(entry.modelKey, entry);
  }

  /** 准入结果（附理由——拒接时要给模型/用户看得见的原因）。 */
  admission(modelKey: string): { admitted: boolean; reason: string } {
    const entry = this.entries.get(modelKey);
    if (!entry) {
      return {
        admitted: false,
        reason: `model ${modelKey} has no edit-benchmark record; run the admission benchmark (${EDIT_BENCHMARK_VERSION}) before assigning coding tasks`,
      };
    }
    if (entry.version !== EDIT_BENCHMARK_VERSION) {
      return {
        admitted: false,
        reason: `model ${modelKey} was benchmarked under ${entry.version}, current is ${EDIT_BENCHMARK_VERSION}; re-run required`,
      };
    }
    if (!entry.passed) {
      return {
        admitted: false,
        reason: `model ${modelKey} scored ${entry.score.toFixed(2)} under ${entry.version}, below the pass line`,
      };
    }
    return {
      admitted: true,
      reason: `model ${modelKey} passed ${entry.version} with score ${entry.score.toFixed(2)}`,
    };
  }

  get(modelKey: string): AdmissionEntry | undefined {
    return this.entries.get(modelKey);
  }
}

/** edit-bench 成绩新鲜窗：30 天（与静态先验同口径；过期重测）。 */
export const EDIT_BENCH_FRESH_MS = 30 * 24 * 60 * 60 * 1000;

/** 一条落盘成绩：裁定格式＋双分＋准入判定，键含端点作用域防跨租户污染。 */
export interface EditBenchStoredRecord {
  /** 作用域键：modelKey + 端点标识（官方端点为 "official"，自定义为 baseUrl）。 */
  scopeKey: string;
  modelKey: string;
  format: EditFormat;
  bench: EditBenchRecord;
  passed: boolean;
}

/**
 * edit-bench 成绩落盘店（T-230 U5）：能力覆盖层是纯内存、重启
 * 重探（探针 3–5 次尚可），edit-bench 双格式 12 次调用不该每
 * 次重启重烧——成绩落 dataDir 小文件，启动回读播种准入/格式
 * 注册表。文件损坏/缺失按空店处理（重测即可，不拦启动）；写盘
 * 失败只丢持久化、内存记录照常生效（增强面纪律）。
 */
export class EditBenchStore {
  private records = new Map<string, EditBenchStoredRecord>();

  constructor(private readonly file: string) {
    try {
      const raw = JSON.parse(readFileSync(file, "utf8")) as {
        records?: EditBenchStoredRecord[];
      };
      for (const record of raw.records ?? []) {
        if (
          record &&
          typeof record.scopeKey === "string" &&
          typeof record.modelKey === "string" &&
          (record.format === "search-replace" || record.format === "whole-file") &&
          record.bench &&
          typeof record.bench.version === "string"
        ) {
          this.records.set(record.scopeKey, record);
        }
      }
    } catch {
      // 缺失/损坏＝空店，首用重测。
    }
  }

  get(scopeKey: string): EditBenchStoredRecord | undefined {
    return this.records.get(scopeKey);
  }

  /** 新鲜成绩：版本为现行且在新鲜窗内才算数（旧版/过期须重测）。 */
  fresh(scopeKey: string, now: number = Date.now()): EditBenchStoredRecord | undefined {
    const record = this.records.get(scopeKey);
    if (!record) return undefined;
    if (record.bench.version !== EDIT_BENCHMARK_VERSION) return undefined;
    if (now - record.bench.at > EDIT_BENCH_FRESH_MS) return undefined;
    return record;
  }

  record(entry: EditBenchStoredRecord): void {
    this.records.set(entry.scopeKey, entry);
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp-${process.pid}`;
      writeFileSync(
        tmp,
        JSON.stringify({ records: [...this.records.values()] }, null, 2),
        "utf8",
      );
      renameSync(tmp, this.file);
    } catch {
      // 落盘失败不拦内存生效；下次重启重测。
    }
  }

  all(): EditBenchStoredRecord[] {
    return [...this.records.values()];
  }
}

// —— 意图层开/关对比评估（T-29 B11）——————————————————————
// 意图结构化层是「无感」的：用户感知不到它在不在，就必须有数字
// 证明它值得那一次额外调用。本评估用版本化用例集＋rubric 点：
// 每题给若干「一份好简报应当显式带出的信息点」（字段＋关键词），
// on 分＝结构化简报对应字段命中率，off 分＝原始输入文本的命中率
// （不开结构化时下游能拿到的只有原话）。结构化的增量主要在
// missing/constraints 这类「原话里没明说、简报替你想到了」的点
// 上——delta 为正且稳定，才配默认开。用例集改版升版本（同编辑
// 基准纪律）：INTENT_EVAL_VERSION。

export const INTENT_EVAL_VERSION = "intent-eval/v1";

export type IntentEvalField = "intent" | "goal" | "inputs" | "missing" | "constraints" | "deliverable";

export interface IntentEvalPoint {
  field: IntentEvalField;
  /** 命中判据：字段文本（数组以空格连接）小写后包含此子串即命中。 */
  includes: string;
}

export interface IntentEvalCase {
  id: string;
  input: string;
  points: IntentEvalPoint[];
}

export const INTENT_EVAL_CASES: readonly IntentEvalCase[] = [
  {
    id: "report-deadline",
    input: "Get the sales report to finance by Friday, they need it for the board meeting.",
    points: [
      { field: "goal", includes: "finance" },
      { field: "missing", includes: "format" },
    ],
  },
  {
    id: "landing-page",
    input: "Build a landing page for our tea shop, warm colors, with a menu section and online ordering.",
    points: [
      { field: "inputs", includes: "menu" },
      { field: "missing", includes: "language" },
    ],
  },
  {
    id: "bug-fix",
    input: "The login button on mobile does nothing when tapped, fix it before the release.",
    points: [
      { field: "intent", includes: "login" },
      { field: "constraints", includes: "release" },
    ],
  },
  {
    id: "translate-doc",
    input: "Translate this contract into Japanese but keep the legal terms in English.",
    points: [
      { field: "constraints", includes: "legal terms" },
      { field: "missing", includes: "deadline" },
    ],
  },
  {
    id: "data-cleanup",
    input: "Clean up the customer spreadsheet, remove duplicates and tell me how many were bad.",
    points: [
      { field: "inputs", includes: "spreadsheet" },
      { field: "deliverable", includes: "count" },
    ],
  },
  {
    id: "image-poster",
    input: "Make a poster for the spring sale, bright and cheerful, our logo top left, no prices on it.",
    points: [
      { field: "constraints", includes: "no prices" },
      { field: "missing", includes: "size" },
    ],
  },
];

export interface IntentEvalCaseResult {
  id: string;
  onScore: number;
  offScore: number;
  /** 结构化降级（回退原话）时 on 与 off 必然同分——单列标记，不许混进增量。 */
  degraded: boolean;
}

export interface IntentEvalResult {
  version: string;
  cases: IntentEvalCaseResult[];
  meanOn: number;
  meanOff: number;
  /** meanOn − meanOff：结构化层的实测增量（可为负——负数就是关它的证据）。 */
  delta: number;
}

function fieldText(task: StructuredTask, field: IntentEvalField): string {
  const value = task[field];
  return (Array.isArray(value) ? value.join(" ") : value).toLowerCase();
}

function hitRate(haystackFor: (field: IntentEvalField) => string, points: readonly IntentEvalPoint[]): number {
  if (!points.length) return 0;
  const hits = points.filter((point) => haystackFor(point.field).includes(point.includes.toLowerCase())).length;
  return hits / points.length;
}

const round4 = (value: number): number => Math.round(value * 10000) / 10000;

/**
 * 跑一轮开/关对比（纯评估，不改任何状态）：逐题结构化→按 rubric
 * 打 on 分；off 分只用原话文本。结构化降级的题 on=off 并标
 * degraded——降级率本身也是结论的一部分（调用方自行统计）。
 */
export async function runIntentComparison(options: {
  structurer: IntentStructurer;
  cases?: readonly IntentEvalCase[];
}): Promise<IntentEvalResult> {
  const cases = options.cases ?? INTENT_EVAL_CASES;
  const results: IntentEvalCaseResult[] = [];
  for (const evalCase of cases) {
    const offScore = hitRate(() => evalCase.input.toLowerCase(), evalCase.points);
    const outcome = await options.structurer.structureTurn({ text: evalCase.input });
    if (outcome.kind === "structured" || outcome.kind === "revised") {
      results.push({
        id: evalCase.id,
        onScore: round4(hitRate((field) => fieldText(outcome.task, field), evalCase.points)),
        offScore: round4(offScore),
        degraded: false,
      });
    } else {
      results.push({ id: evalCase.id, onScore: round4(offScore), offScore: round4(offScore), degraded: true });
    }
  }
  const mean = (pick: (entry: IntentEvalCaseResult) => number): number =>
    results.length ? round4(results.reduce((sum, entry) => sum + pick(entry), 0) / results.length) : 0;
  const meanOn = mean((entry) => entry.onScore);
  const meanOff = mean((entry) => entry.offScore);
  return { version: INTENT_EVAL_VERSION, cases: results, meanOn, meanOff, delta: round4(meanOn - meanOff) };
}
