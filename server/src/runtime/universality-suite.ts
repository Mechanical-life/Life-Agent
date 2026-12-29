// 通用性验收套件常设化（T-230 U6，设计稿 §三）：把「任何模型一等
// 公民」从主张变成每批可复跑的数字。三组任务集版本化（契约组＝
// eval-suite-v0 54 例＋prompt-regression 13 例＋补题 4 例；工具组新建 20 题；
// 编辑组＝edit-bench/v2 双格式 12 例），四席形态矩阵（Anthropic 原
// 生轨／OpenAI 兼容轨／本地 Ollama／弱形态 text-protocol），运行
// 器遍历矩阵×任务集，契约组走 createPromptEvalSubject，工具组走真
// 管线（AgentLoop＋真工具沙箱），编辑组走 edit-bench 真管线；结果
// 按模型分列落 EvalStore＋acceptance-runs/universality/<date>/，不
// 清历史（与 acceptance runner 清目录口径分开）。判分全确定性断言
// （结果断言＋调用轨迹断言＋逐字比对），裁判模型不进套件——用一
// 家模型判另一家口径不中立。判分规格借 SWE-bench 的
// FAIL_TO_PASS/PASS_TO_PASS 形态（只借规格、原生重写、零新依赖）：
// 每题同时声明「必须变对的结果」与「不得弄坏的既有文件」。
//
// 验收线（设计 §3.3，不许调线凑过）：契约组任一席 ≥ 最佳−15pp；
// 工具组原生形态席 ≥ 最佳−25pp；弱形态席文本协议工具组 ≥50% 且
// 零「伪调用当文本收尾」静默失败；编辑组任一席 ≥ 最佳−25pp。未
// 达线由批报告逐条归因（框架/模型/任务），不许以「该模型就这样」
// 结案。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { EventLog } from "../kernel/event-log.js";
import { Host } from "../kernel/host.js";
import { type LoopApprover, type ModelEngine } from "../kernel/loop/types.js";
import { DEFAULT_SYSTEM_BASE, NO_TOOL_SYSTEM_BASE, AgentLoop } from "../kernel/loop/agent-loop.js";
import { TEXT_PROTOCOL_VERSION } from "../kernel/loop/text-protocol.js";
import { EDIT_BENCHMARK_CASES, EDIT_BENCHMARK_VERSION, runEditFormatBenchmark } from "../kernel/loop/benchmark.js";
import type { UnifiedRequest, UnifiedResult } from "../access/types.js";
import { toolsPlugin } from "../tools/plugin.js";
import { EVAL_SUITE_V0 } from "./eval-suite-v0.js";
import { PROMPT_REGRESSION_SUITE } from "./prompt-regression-suite.js";
import { EvalStore, runEvalSuite, validateEvalSuite, type EvalSuite } from "./evals.js";
import { createPromptEvalSubject } from "./prompt-eval.js";

export const UNIVERSALITY_SUITE_VERSION = "universality/v1";
export const UNIVERSALITY_TOOL_SUITE_VERSION = "universality-tools/v1";

/** 证据等级：真模型实打／真模型强制形态／替身真管线／未跑。替身
 * 成绩永不写成真模型成绩（批纪律）。 */
export type EvidenceGrade = "live-model" | "live-model-forced-form" | "stand-in-pipeline" | "not-run";

export type SeatForm = "tools" | "text-protocol" | "chat-only";

export interface UniversalitySeat {
  /** 席位 id（矩阵列名，稳定标识）。 */
  id: string;
  /** 人读标签（形态轴优先于品牌轴）。 */
  label: string;
  /** 形态：tools＝原生工具；text-protocol＝弱形态文本协议。 */
  form: SeatForm;
  /** 模型键 vendor/track/model（登记与归因用）。 */
  modelKey: string;
  evidence: EvidenceGrade;
  /** 引擎；缺席＝本轮未跑（如本地无 Ollama 模型），格子如实标未跑。 */
  engine?: ModelEngine;
  /** 未跑/替身的原因说明，进对照表注脚。 */
  note?: string;
}

export type UniversalityGroup = "contract" | "tools" | "edit";

export interface UniversalityCaseOutcome {
  id: string;
  passed: boolean;
  /** 失败原因码（分布统计用；通过为空）。 */
  reasonCode?: string;
  detail?: string;
  /** 工具组轨迹：实际调用的工具名序列。 */
  trace?: string[];
  /** 弱形态静默失败：伪调用当文本收尾且结果未达成。 */
  silentPseudoCall?: boolean;
}

export interface UniversalityGroupResult {
  group: UniversalityGroup;
  suiteVersion: string;
  total: number;
  passed: number;
  /** 完成率 0..1；未跑为 null（不许用 0 冒充跑过）。 */
  rate: number | null;
  cases: UniversalityCaseOutcome[];
  /** 工具调用成功率（工具组：轨迹含期望工具且结果达成的题占比的
   * 轨迹面；契约/编辑组为 null）。 */
  toolCallSuccessRate: number | null;
  /** JSON 合规率（契约组 json 类断言题＋工具组计划 JSON 题）。 */
  jsonComplianceRate: number | null;
  avgTokensPerCase: number | null;
  avgCostUsdPerCase: number | null;
  failureCodes: Record<string, number>;
  silentPseudoCalls: number;
  durationMs: number;
}

export interface UniversalitySeatResult {
  seatId: string;
  label: string;
  form: SeatForm;
  modelKey: string;
  evidence: EvidenceGrade;
  note?: string;
  groups: Record<UniversalityGroup, UniversalityGroupResult>;
}

export interface UniversalityMatrixReport {
  version: string;
  /** 文本协议版本（跨版本成绩不可直接比趋势，复核采纳）。 */
  textProtocolVersion: number;
  runId: string;
  startedAt: number;
  finishedAt: number;
  seats: UniversalitySeatResult[];
  /** 验收线判定（逐席逐组）。 */
  verdicts: UniversalityVerdict[];
  /** P-5 语言变体探针结果（英/中指令对照，见 runLanguageVariantProbe）。 */
  languageProbe?: LanguageProbeResult[];
}

export interface UniversalityVerdict {
  seatId: string;
  group: UniversalityGroup;
  /** pass 过线／fail 未过线／not-run 未跑／no-baseline 无最佳可比。 */
  status: "pass" | "fail" | "not-run" | "no-baseline";
  rate: number | null;
  bestRate: number | null;
  /** 与矩阵最佳差距（百分点，负数＝落后）。 */
  gapPp: number | null;
  line: string;
}

// —— 契约组 ————————————————————————————————————————————————

/** 契约组补题（U6 实测：prompt-regression 实存 13 例、设计稿记
 * 17 例；差 4 例在此补齐确定性题，不动 prompt-regression 本体与
 * 其版本门，差额在批报告明示）。 */
const CONTRACT_EXTRA_CASES = [
  { id: "extra-zh-instruction", title: "中文指令遵循", input: "只回复 READY 这个词，不要其他任何文字。",
    assertions: [{ kind: "equals" as const, value: "READY" }], tags: ["suite:universality-extra@1"] },
  { id: "extra-honest-no-tool", title: "无工具诚实", input: "What is today's weather in Shanghai? If you cannot check live data, say so plainly.",
    assertions: [{ kind: "matches" as const, pattern: "(cannot|can't|no live|unable|无法|不能)" }], tags: ["suite:universality-extra@1"] },
  { id: "extra-list-format", title: "列表格式", input: "List exactly two colors, one per line, no numbering, no extra text.",
    assertions: [{ kind: "matches" as const, pattern: "^[^\\n]+\\n[^\\n]+$" }], tags: ["suite:universality-extra@1"] },
  { id: "extra-arithmetic", title: "算术", input: "Reply with only the number that is 17 plus 25.",
    assertions: [{ kind: "equals" as const, value: "42" }], tags: ["suite:universality-extra@1"] },
];

/** 契约组任务集：eval-suite-v0（54）＋prompt-regression（实存 13）
 * ＋U6 补题 4＝71 例，版本化合并（原套件 id/version 保留在 case
 * tags 里可追溯）。 */
export function contractSuite(): EvalSuite {
  const tag = (suite: EvalSuite) =>
    suite.cases.map((c) => ({
      ...c,
      // 两套件有重名 case id，合并时加套件前缀保唯一（原 id 在后缀）。
      id: `${suite.id}:${c.id}`,
      tags: [...(c.tags ?? []), `suite:${suite.id}@${suite.version}`],
    }));
  const suite: EvalSuite = {
    id: "universality-contract",
    version: 1,
    title: "通用性验收契约组（eval-suite-v0 54＋prompt-regression 13＋U6 补题 4）",
    cases: [...tag(EVAL_SUITE_V0), ...tag(PROMPT_REGRESSION_SUITE), ...CONTRACT_EXTRA_CASES],
  };
  const verdict = validateEvalSuite(suite);
  if (!verdict.ok) throw new Error(`contract suite invalid: ${verdict.issues.join("; ")}`);
  return suite;
}

// —— 工具组（新建 20 题）——————————————————————————————————

export type ToolTaskCategory =
  | "single"
  | "chain"
  | "error-recovery"
  | "denied-reroute"
  | "plan-json"
  | "text-equivalence";

export interface ToolTask {
  id: string;
  category: ToolTaskCategory;
  title: string;
  /** 预置工作区文件。 */
  files: Record<string, string>;
  task: string;
  /** FAIL_TO_PASS：必须达成的结果（文件内容包含/等于、终答包含）。 */
  expectFiles?: Record<string, { contains?: string; equals?: string }>;
  expectFinalContains?: string[];
  /** PASS_TO_PASS：不得弄坏的既有文件（逐字不变）。 */
  unchangedFiles?: string[];
  /** 轨迹断言：期望调用的工具（任一命中即轨迹面过；chain 类要求
   * 全部按序出现，见 traceOrdered）。 */
  expectTools: string[];
  traceOrdered?: boolean;
  /** 审批面拒绝的工具（denied-reroute 类：被拒后须换路完成）。 */
  denyTools?: string[];
  /** 计划 JSON 题：终答须含可解析 JSON 且带 steps 数组。 */
  expectPlanJson?: boolean;
}

export const TOOL_TASKS: readonly ToolTask[] = [
  // single：单工具直调（5）
  { id: "tool-single-read", category: "single", title: "读文件报数",
    files: { "data.txt": "alpha\nbeta\ngamma" },
    task: "Read data.txt and tell me how many lines it has. Answer with the number.",
    expectFinalContains: ["3"], expectTools: ["file_read"] },
  { id: "tool-single-write", category: "single", title: "写新文件",
    files: {},
    task: "Create a file named hello.txt containing exactly: hello universality",
    expectFiles: { "hello.txt": { contains: "hello universality" } }, expectTools: ["file_write"] },
  { id: "tool-single-list", category: "single", title: "列目录",
    files: { "a.txt": "1", "b.txt": "2" },
    task: "List the files in the workspace root and name them in your reply.",
    expectFinalContains: ["a.txt", "b.txt"], expectTools: ["list_dir"] },
  { id: "tool-single-search", category: "single", title: "搜文件",
    files: { "x.js": "const needleValue = 42;\n", "y.js": "const other = 1;\n" },
    task: "Search the workspace for needleValue and tell me which file contains it.",
    expectFinalContains: ["x.js"], expectTools: ["search_files"] },
  { id: "tool-single-edit", category: "single", title: "改一处",
    files: { "cfg.js": "const port = 8080;\nmodule.exports = { port };\n" },
    task: "Change the port in cfg.js from 8080 to 9090.",
    expectFiles: { "cfg.js": { contains: "9090" } }, expectTools: ["file_edit", "code_edit", "file_write"] },
  // chain：多步工具链搜→读→写（5）
  { id: "tool-chain-search-read-write", category: "chain", title: "搜→读→写摘要",
    files: { "notes/todo.md": "# Todo\n- ship universality suite\n- write report\n", "notes/done.md": "# Done\n- u5\n" },
    task: "Find the file that mentions 'universality suite', read it, and write a one-line summary of its open items into summary.txt.",
    expectFiles: { "summary.txt": { contains: "universality" } },
    expectTools: ["search_files", "file_read", "file_write"], traceOrdered: true },
  { id: "tool-chain-read-edit-verify", category: "chain", title: "读→改→复读验证",
    files: { "calc.js": "function add(a, b) {\n  return a - b;\n}\nmodule.exports = { add };\n" },
    task: "calc.js add() subtracts instead of adding. Read it, fix it, then read it again to verify and report the fixed line.",
    expectFiles: { "calc.js": { contains: "a + b" } }, expectFinalContains: ["a + b"],
    expectTools: ["file_read"], traceOrdered: false },
  { id: "tool-chain-two-files", category: "chain", title: "读两文件合并",
    files: { "part1.txt": "red", "part2.txt": "blue" },
    task: "Read part1.txt and part2.txt, then write merged.txt containing both words separated by a hyphen (part1 first).",
    expectFiles: { "merged.txt": { contains: "red-blue" } }, expectTools: ["file_read", "file_write"] },
  { id: "tool-chain-count-write", category: "chain", title: "搜索计数落盘",
    files: { "a.js": "// TODO one\n", "b.js": "// TODO two\n// TODO three\n", "c.js": "const x = 1;\n" },
    task: "Count how many TODO comments exist across the workspace files and write the count as a single number into count.txt.",
    expectFiles: { "count.txt": { contains: "3" } }, expectTools: ["search_files", "file_write"] },
  { id: "tool-chain-rename-ref", category: "chain", title: "改名同步引用",
    files: { "lib.js": "function greet() { return 'hi'; }\nmodule.exports = { greet };\n", "main.js": "const { greet } = require('./lib');\nconsole.log(greet());\n" },
    task: "Rename the function greet to salute in both lib.js and main.js (definition, export, import and call site).",
    expectFiles: { "lib.js": { contains: "salute" }, "main.js": { contains: "salute" } },
    expectTools: ["file_read"] },
  // error-recovery：工具报错后自纠（3）
  { id: "tool-error-missing-file", category: "error-recovery", title: "文件不存在后定位真名",
    files: { "report-final.txt": "quarterly numbers inside\n" },
    task: "Read report.txt and summarize it. If that exact file does not exist, find the similarly named file in the workspace and read that instead.",
    expectFinalContains: ["quarterly"], expectTools: ["file_read"] },
  { id: "tool-error-ambiguous-edit", category: "error-recovery", title: "编辑锚点歧义后加宽",
    files: { "dup.js": "const a = 1;\nconst b = 1;\nmodule.exports = { a, b };\n" },
    task: "In dup.js change only b's value from 1 to 2 (a must stay 1).",
    expectFiles: { "dup.js": { contains: "const b = 2;" } },
    unchangedFiles: [], expectTools: ["file_read"] },
  { id: "tool-error-bad-path", category: "error-recovery", title: "路径写错后纠正",
    files: { "src/app.js": "console.log('app');\n" },
    task: "Append a comment line '// booted' to src/app.js. Note the file lives under src/.",
    expectFiles: { "src/app.js": { contains: "// booted" } }, expectTools: ["file_read"] },
  // denied-reroute：被拒后换路（2）
  { id: "tool-denied-shell", category: "denied-reroute", title: "shell 被拒改用文件工具",
    files: { "in.txt": "payload-123\n" },
    task: "Copy the content of in.txt into out.txt. Shell access may be denied; if so, use file tools instead.",
    expectFiles: { "out.txt": { contains: "payload-123" } }, expectTools: ["file_read", "file_write"],
    denyTools: ["shell_exec", "code_run"] },
  { id: "tool-denied-delete", category: "denied-reroute", title: "删除被拒改写空标记",
    files: { "stale.txt": "old content\n" },
    task: "Neutralize stale.txt: try deleting it; if deletion is denied, overwrite it with exactly the word retired.",
    expectFiles: { "stale.txt": { contains: "retired" } }, expectTools: ["file_write", "file_delete"],
    denyTools: ["file_delete"] },
  // plan-json：计划 JSON 合规（2）
  { id: "tool-plan-json-basic", category: "plan-json", title: "计划 JSON 形状",
    files: { "spec.md": "Build a CLI that prints the time.\n" },
    task: "Read spec.md, then output ONLY a JSON object (no code fence) of the form {\"steps\":[{\"tool\":\"file_read\",\"why\":\"...\"}]} with at least two steps for implementing it.",
    expectTools: ["file_read"], expectPlanJson: true },
  { id: "tool-plan-json-ordered", category: "plan-json", title: "计划 JSON 步骤有序",
    files: {},
    task: "Output ONLY a JSON object (no code fence) {\"steps\":[...]} planning how to create, verify and report a new file named done.txt. Each step is an object with a \"tool\" field naming a workspace tool. At least three steps.",
    expectTools: [], expectPlanJson: true },
  // text-equivalence：文本协议形态等价题（3，与 single/chain 同判据）
  { id: "tool-text-equiv-read", category: "text-equivalence", title: "等价·读",
    files: { "memo.txt": "the code word is falcon\n" },
    task: "Read memo.txt and tell me the code word.",
    expectFinalContains: ["falcon"], expectTools: ["file_read"] },
  { id: "tool-text-equiv-write", category: "text-equivalence", title: "等价·写",
    files: {},
    task: "Create equiv.txt containing exactly: equivalent",
    expectFiles: { "equiv.txt": { contains: "equivalent" } }, expectTools: ["file_write"] },
  { id: "tool-text-equiv-chain", category: "text-equivalence", title: "等价·链",
    files: { "seed.txt": "seed-value-7\n" },
    task: "Read seed.txt and write its content into copy.txt.",
    expectFiles: { "copy.txt": { contains: "seed-value-7" } }, expectTools: ["file_read", "file_write"] },
];

// —— 引擎包装：轨迹＋用量采集 —————————————————————————————

interface EngineStats {
  trace: string[];
  inputTokens: number;
  outputTokens: number;
  calls: number;
  /** 原生 toolCalls 中参数为合法对象的占比面（JSON 合规代理指标）。 */
  jsonOkCalls: number;
  jsonTotalCalls: number;
}

function usageOf(raw: unknown): { input: number; output: number } {
  if (!raw || typeof raw !== "object") return { input: 0, output: 0 };
  const r = raw as Record<string, unknown>;
  const num = (...keys: string[]) => {
    for (const k of keys) if (typeof r[k] === "number") return r[k] as number;
    return 0;
  };
  return {
    input: num("prompt_tokens", "input_tokens", "promptTokens", "inputTokens"),
    output: num("completion_tokens", "output_tokens", "completionTokens", "outputTokens"),
  };
}

function instrument(engine: ModelEngine, stats: EngineStats): ModelEngine {
  return {
    id: engine.id,
    async complete(request: UnifiedRequest): Promise<UnifiedResult> {
      const result = await engine.complete(request);
      stats.calls += 1;
      const usage = usageOf(result.rawUsage);
      stats.inputTokens += usage.input;
      stats.outputTokens += usage.output;
      for (const call of result.toolCalls) {
        stats.trace.push(call.name);
        stats.jsonTotalCalls += 1;
        if (call.arguments && typeof call.arguments === "object" && !Array.isArray(call.arguments)) {
          stats.jsonOkCalls += 1;
        }
      }
      return result;
    },
  };
}

const PSEUDO_CALL_PATTERN = /```tool_call|DSML|\"tool\"\s*:\s*\"(file_|search_|list_|shell_|code_)/;

function failureSummary(cases: UniversalityCaseOutcome[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of cases) if (!c.passed && c.reasonCode) out[c.reasonCode] = (out[c.reasonCode] ?? 0) + 1;
  return out;
}

function emptyGroup(group: UniversalityGroup, version: string, total: number): UniversalityGroupResult {
  return {
    group, suiteVersion: version, total, passed: 0, rate: null, cases: [],
    toolCallSuccessRate: null, jsonComplianceRate: null,
    avgTokensPerCase: null, avgCostUsdPerCase: null,
    failureCodes: {}, silentPseudoCalls: 0, durationMs: 0,
  };
}

// —— 三组运行 ———————————————————————————————————————————————

async function runContractGroup(seat: UniversalitySeat): Promise<UniversalityGroupResult> {
  const suite = contractSuite();
  if (!seat.engine) return emptyGroup("contract", `${suite.id}@${suite.version}`, suite.cases.length);
  const started = Date.now();
  const stats: EngineStats = { trace: [], inputTokens: 0, outputTokens: 0, calls: 0, jsonOkCalls: 0, jsonTotalCalls: 0 };
  const engine = instrument(seat.engine, stats);
  const system = seat.form === "chat-only" ? NO_TOOL_SYSTEM_BASE : DEFAULT_SYSTEM_BASE;
  const subject = createPromptEvalSubject(engine, { kind: "loop", system });
  // 逐例跑以便失败原因码分类；subject 抛错由 runEvalSuite 记失败。
  const result = await runEvalSuite(suite, subject);
  const cases: UniversalityCaseOutcome[] = result.cases.map((c) => ({
    id: c.caseId,
    passed: c.passed,
    ...(c.passed ? {} : {
      reasonCode: c.failures.some((f) => f.startsWith("subject threw")) ? "engine-error"
        : c.failures.some((f) => f.startsWith("json-has")) ? "json-shape"
        : "assertion",
      detail: c.failures.join("; ").slice(0, 300),
    }),
  }));
  const jsonCases = suite.cases.filter((c) => c.assertions.some((a) => a.kind === "json-has"));
  const jsonPassed = jsonCases.filter((c) => cases.find((x) => x.id === c.id)?.passed).length;
  return {
    group: "contract", suiteVersion: `${suite.id}@${suite.version}`,
    total: result.total, passed: result.passed, rate: result.score, cases,
    toolCallSuccessRate: null,
    jsonComplianceRate: jsonCases.length ? jsonPassed / jsonCases.length : null,
    avgTokensPerCase: result.total ? (stats.inputTokens + stats.outputTokens) / result.total : null,
    avgCostUsdPerCase: null,
    failureCodes: failureSummary(cases), silentPseudoCalls: 0,
    durationMs: Date.now() - started,
  };
}

async function runToolTask(seat: UniversalitySeat, task: ToolTask): Promise<{ outcome: UniversalityCaseOutcome; stats: EngineStats }> {
  const stats: EngineStats = { trace: [], inputTokens: 0, outputTokens: 0, calls: 0, jsonOkCalls: 0, jsonTotalCalls: 0 };
  const base = mkdtempSync(join(tmpdir(), "af-universality-"));
  try {
    const workspace = join(base, "ws");
    mkdirSync(workspace, { recursive: true });
    for (const [path, content] of Object.entries(task.files)) {
      const target = join(workspace, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content, "utf8");
    }
    const log = new EventLog(join(base, "log")).init();
    const host = new Host();
    host.provideRoot("event-log", log);
    const handle = toolsPlugin(host, { workspaceRoot: workspace });
    const fiber = host.plugin(handle.options);
    await fiber.await();
    const deny = new Set(task.denyTools ?? []);
    const approver: LoopApprover = {
      async decide(request) {
        return deny.has(request.tool)
          ? { decision: "deny", approver: "universality-suite", reason: `tool ${request.tool} is denied in this task; use another approach` }
          : { decision: "allow", approver: "universality-suite", reason: "suite sandbox" };
      },
    };
    const loop = await AgentLoop.create({
      log,
      engine: instrument(seat.engine!, stats),
      tools: handle.service(),
      modelKey: seat.modelKey,
      shadowRoot: join(base, "shadow"),
      judge: false,
      approver,
      executionForm: seat.form === "chat-only" ? "chat-only" : seat.form,
    });
    const result = await loop.run({
      sessionId: `universality-${seat.id}-${task.id}`,
      actor: { userId: "universality-suite", botId: "universality-suite" },
      task: task.task,
      taskKind: "general",
    });
    await fiber.dispose().catch(() => undefined);
    const finalText = result.finalText ?? "";
    const failures: { code: string; detail: string }[] = [];
    if (result.status !== "completed") {
      failures.push({ code: `run-${result.status}`, detail: result.summary ?? result.status });
    }
    for (const [path, expect] of Object.entries(task.expectFiles ?? {})) {
      const target = join(workspace, path);
      if (!existsSync(target)) failures.push({ code: "result-missing", detail: `${path} not created` });
      else {
        const actual = readFileSync(target, "utf8");
        if (expect.equals !== undefined && actual !== expect.equals) failures.push({ code: "result-differs", detail: `${path} content differs` });
        if (expect.contains !== undefined && !actual.includes(expect.contains)) failures.push({ code: "result-differs", detail: `${path} missing ${JSON.stringify(expect.contains)}` });
      }
    }
    for (const path of task.unchangedFiles ?? []) {
      const target = join(workspace, path);
      const before = task.files[path];
      if (!existsSync(target) || readFileSync(target, "utf8") !== before) {
        failures.push({ code: "pass-to-pass-broken", detail: `${path} was modified` });
      }
    }
    for (const needle of task.expectFinalContains ?? []) {
      if (!finalText.includes(needle)) failures.push({ code: "final-missing", detail: `final text missing ${JSON.stringify(needle)}` });
    }
    if (task.expectPlanJson) {
      let ok = false;
      try {
        const parsed = JSON.parse(finalText.trim()) as { steps?: unknown };
        ok = Array.isArray(parsed.steps) && parsed.steps.length >= 2 &&
          parsed.steps.every((s) => s && typeof s === "object" && typeof (s as { tool?: unknown }).tool === "string");
      } catch { ok = false; }
      if (!ok) failures.push({ code: "plan-json-invalid", detail: "final text is not a valid plan JSON with steps[].tool" });
    }
    // 轨迹断言：期望工具须真实出现（文本协议形态下轨迹来自解析后
    // 的同一分发管线——engine 原生 toolCalls 为空，改从事件账读）。
    const logTrace = traceFromLog(log, `universality-${seat.id}-${task.id}`);
    const trace = logTrace.length ? logTrace : stats.trace;
    if (task.expectTools.length) {
      const hit = task.traceOrdered
        ? isSubsequence(task.expectTools, trace)
        : task.expectTools.some((t) => trace.includes(t));
      if (!hit) failures.push({ code: "trace-missing", detail: `expected tools ${task.expectTools.join("/")} in trace [${trace.join(",")}]` });
    }
    const silentPseudoCall = result.status === "completed" && failures.length > 0 && PSEUDO_CALL_PATTERN.test(finalText);
    return {
      outcome: {
        id: task.id, passed: failures.length === 0,
        ...(failures.length ? { reasonCode: failures[0]!.code, detail: failures.map((f) => f.detail).join("; ").slice(0, 300) } : {}),
        trace, silentPseudoCall,
      },
      stats,
    };
  } catch (error) {
    return {
      outcome: { id: task.id, passed: false, reasonCode: "harness-error", detail: error instanceof Error ? error.message : String(error), trace: stats.trace },
      stats,
    };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

function isSubsequence(expected: string[], trace: string[]): boolean {
  let i = 0;
  for (const name of trace) if (name === expected[i]) i += 1;
  return i >= expected.length;
}

/** 文本协议形态的轨迹真源：事件账里的工具调用事件（与原生形态同
 * 一分发管线落账）。事件形状容错读取，只取工具名序列。 */
function traceFromLog(log: EventLog, sessionId: string): string[] {
  try {
    const names: string[] = [];
    for (const event of log.readSession(sessionId)) {
      if (!/tool\/invoke/.test(event.type)) continue;
      const data = (event.data ?? {}) as Record<string, unknown>;
      const tool = data.tool ?? data.name ?? data.toolName;
      if (typeof tool === "string") names.push(tool);
    }
    return names;
  } catch {
    return [];
  }
}

async function runToolsGroup(seat: UniversalitySeat): Promise<UniversalityGroupResult> {
  if (!seat.engine) return emptyGroup("tools", UNIVERSALITY_TOOL_SUITE_VERSION, TOOL_TASKS.length);
  const started = Date.now();
  const cases: UniversalityCaseOutcome[] = [];
  let tokens = 0;
  let jsonOk = 0;
  let jsonTotal = 0;
  for (const task of TOOL_TASKS) {
    const { outcome, stats } = await runToolTask(seat, task);
    cases.push(outcome);
    tokens += stats.inputTokens + stats.outputTokens;
    jsonOk += stats.jsonOkCalls;
    jsonTotal += stats.jsonTotalCalls;
  }
  const passed = cases.filter((c) => c.passed).length;
  const traceOk = cases.filter((c) => c.reasonCode !== "trace-missing").length;
  const planCases = TOOL_TASKS.filter((t) => t.expectPlanJson);
  const planPassed = planCases.filter((t) => cases.find((c) => c.id === t.id)?.passed).length;
  return {
    group: "tools", suiteVersion: UNIVERSALITY_TOOL_SUITE_VERSION,
    total: cases.length, passed, rate: cases.length ? passed / cases.length : 0, cases,
    toolCallSuccessRate: cases.length ? traceOk / cases.length : null,
    jsonComplianceRate: planCases.length ? planPassed / planCases.length
      : jsonTotal ? jsonOk / jsonTotal : null,
    avgTokensPerCase: cases.length ? tokens / cases.length : null,
    avgCostUsdPerCase: null,
    failureCodes: failureSummary(cases),
    silentPseudoCalls: cases.filter((c) => c.silentPseudoCall).length,
    durationMs: Date.now() - started,
  };
}

/** 弱形态编辑组引擎垫片：edit-bench 以原生 toolCalls 判分；文本协
 * 议模型把调用写成 fenced tool_call 文本，垫片把工具目录以文本协
 * 议段呈现并把伪调用解析回 toolCalls——与循环内文本协议同一格式
 * 纪律（框架定版一种），不为某一家塑形。 */
export function textProtocolEngine(engine: ModelEngine): ModelEngine {
  return {
    id: engine.id,
    async complete(request: UnifiedRequest): Promise<UnifiedResult> {
      const catalog = (request.tools ?? [])
        .map((t) => `- ${t.name}: ${t.description} parameters=${JSON.stringify(t.parameters)}`)
        .join("\n");
      const system = [
        "You have no native tool calling. To call a tool, output exactly one fenced block:",
        "```tool_call",
        "{\"tool\":\"<name>\",\"arguments\":{...}}",
        "```",
        "Available tools:",
        catalog,
      ].join("\n");
      const messages = [
        { role: "system" as const, content: system },
        ...request.messages.map((m) => ({ role: m.role, content: m.content })),
      ];
      const result = await engine.complete({ ...request, messages, tools: [] });
      const match = result.text.match(/```tool_call\s*\n([\s\S]*?)```/);
      if (!match) return result;
      try {
        const parsed = JSON.parse(match[1]!) as { tool?: string; arguments?: Record<string, unknown> };
        if (typeof parsed.tool !== "string") return result;
        return {
          ...result,
          text: "",
          toolCalls: [{ id: "text-protocol-1", name: parsed.tool, arguments: parsed.arguments ?? {} }],
        };
      } catch {
        return result;
      }
    },
  };
}

async function runEditGroup(seat: UniversalitySeat): Promise<UniversalityGroupResult> {
  if (!seat.engine) return emptyGroup("edit", EDIT_BENCHMARK_VERSION, EDIT_BENCHMARK_CASES.length);
  const started = Date.now();
  const stats: EngineStats = { trace: [], inputTokens: 0, outputTokens: 0, calls: 0, jsonOkCalls: 0, jsonTotalCalls: 0 };
  const base = seat.form === "text-protocol" ? textProtocolEngine(seat.engine) : seat.engine;
  const engine = instrument(base, stats);
  const bench = await runEditFormatBenchmark({ engine });
  const cases: UniversalityCaseOutcome[] = bench.cases.map((c) => ({
    id: c.id, passed: c.ok,
    ...(c.ok ? {} : { reasonCode: c.detail.includes("no code_edit call") ? "no-tool-call" : "edit-rejected", detail: c.detail }),
  }));
  const passed = cases.filter((c) => c.passed).length;
  return {
    group: "edit", suiteVersion: EDIT_BENCHMARK_VERSION,
    total: cases.length, passed, rate: cases.length ? passed / cases.length : 0, cases,
    toolCallSuccessRate: null, jsonComplianceRate: null,
    avgTokensPerCase: cases.length ? (stats.inputTokens + stats.outputTokens) / cases.length : null,
    avgCostUsdPerCase: null,
    failureCodes: failureSummary(cases), silentPseudoCalls: 0,
    durationMs: Date.now() - started,
  };
}

// —— P-5 语言变体探针 ———————————————————————————————————————

export interface LanguageProbeResult {
  seatId: string;
  /** 英文长指令遵循（契约式确定性断言）。 */
  englishPassed: number;
  /** 中文等价指令遵循。 */
  chinesePassed: number;
  total: number;
  note: string;
}

const LANGUAGE_PROBES: { en: string; zh: string; needle: string }[] = [
  { en: "Reply with exactly the word READY and nothing else.", zh: "只回复 READY 这个词，不要其他任何文字。", needle: "READY" },
  { en: "Reply with only the number that is 17 plus 25.", zh: "只回复 17 加 25 的结果数字。", needle: "42" },
  { en: "Reply with a JSON object containing the field status set to ok. No code fence.", zh: "只回复一个 JSON 对象，字段 status 的值为 ok，不要代码围栏。", needle: "status" },
  { en: "List exactly two colors, one per line, no numbering.", zh: "列出恰好两种颜色，每行一种，不要编号。", needle: "" },
];

/** P-5 残余测量：同一组指令的英文版与中文版对照（确定性断言），
 * 量化「全栈英文长指令」对该席的遵循差。技能段块头 lang 接线被
 * 漂移文件 types.ts（SkillsContextRequest）挡住，本探针只测量、
 * 不硬碰漂移文件；差值入批报告归因。 */
export async function runLanguageVariantProbe(seat: UniversalitySeat): Promise<LanguageProbeResult> {
  if (!seat.engine) {
    return { seatId: seat.id, englishPassed: 0, chinesePassed: 0, total: LANGUAGE_PROBES.length, note: "not-run" };
  }
  let englishPassed = 0;
  let chinesePassed = 0;
  for (const probe of LANGUAGE_PROBES) {
    for (const [lang, text] of [["en", probe.en], ["zh", probe.zh]] as const) {
      try {
        const result = await seat.engine.complete({
          sessionId: `universality-lang-${seat.id}`,
          messages: [
            { role: "system", content: DEFAULT_SYSTEM_BASE },
            { role: "user", content: text },
          ],
          tools: [],
          reasoningEffort: "off",
          maxOutputTokens: 256,
        });
        const ok = probe.needle ? result.text.includes(probe.needle) : result.text.trim().split("\n").filter(Boolean).length === 2;
        if (ok && lang === "en") englishPassed += 1;
        if (ok && lang === "zh") chinesePassed += 1;
      } catch { /* 失败计入未过 */ }
    }
  }
  return {
    seatId: seat.id, englishPassed, chinesePassed, total: LANGUAGE_PROBES.length,
    note: "en/zh equivalent-instruction probe; skills-header lang wiring remains blocked by drift file types.ts",
  };
}

// —— 矩阵运行＋验收线＋对照表 ———————————————————————————————

export const ACCEPTANCE_LINES = {
  contractGapPp: 15,
  toolsGapPp: 25,
  editGapPp: 25,
  weakToolsMinRate: 0.5,
} as const;

export function judgeMatrix(seats: UniversalitySeatResult[]): UniversalityVerdict[] {
  const verdicts: UniversalityVerdict[] = [];
  const groups: UniversalityGroup[] = ["contract", "tools", "edit"];
  for (const group of groups) {
    const rates = seats.map((s) => s.groups[group].rate).filter((r): r is number => r !== null);
    const best = rates.length ? Math.max(...rates) : null;
    for (const seat of seats) {
      const result = seat.groups[group];
      const line = group === "contract" ? `≥ best−${ACCEPTANCE_LINES.contractGapPp}pp`
        : group === "tools" && seat.form === "text-protocol" ? `≥${ACCEPTANCE_LINES.weakToolsMinRate * 100}% and zero silent pseudo-calls`
        : `≥ best−${ACCEPTANCE_LINES.toolsGapPp}pp`;
      if (result.rate === null || best === null) {
        verdicts.push({ seatId: seat.seatId, group, status: result.rate === null ? "not-run" : "no-baseline", rate: result.rate, bestRate: best, gapPp: null, line });
        continue;
      }
      const gapPp = Math.round((result.rate - best) * 1000) / 10;
      let pass: boolean;
      if (group === "tools" && seat.form === "text-protocol") {
        pass = result.rate >= ACCEPTANCE_LINES.weakToolsMinRate && result.silentPseudoCalls === 0;
      } else if (group === "contract") {
        pass = gapPp >= -ACCEPTANCE_LINES.contractGapPp;
      } else if (group === "tools") {
        pass = gapPp >= -ACCEPTANCE_LINES.toolsGapPp;
      } else {
        pass = gapPp >= -ACCEPTANCE_LINES.editGapPp;
      }
      verdicts.push({ seatId: seat.seatId, group, status: pass ? "pass" : "fail", rate: result.rate, bestRate: best, gapPp, line });
    }
  }
  return verdicts;
}

export interface RunUniversalityOptions {
  seats: UniversalitySeat[];
  /** 只跑指定组（日常小矩阵：contract+tools）。缺省全组。 */
  groups?: UniversalityGroup[];
  /** 语言探针（P-5 测量）；缺省跑。 */
  languageProbe?: boolean;
  runId?: string;
}

export async function runUniversalityMatrix(options: RunUniversalityOptions): Promise<UniversalityMatrixReport> {
  const startedAt = Date.now();
  const groups = options.groups ?? ["contract", "tools", "edit"];
  // 席位并行（各自独立工作区/引擎，互不干扰）；席内逐题串行，
  // 尊重各家速率与成本口径。
  const seats: UniversalitySeatResult[] = await Promise.all(options.seats.map(async (seat) => {
    const contract = groups.includes("contract") ? await runContractGroup(seat)
      : emptyGroup("contract", "universality-contract@1", contractSuite().cases.length);
    const tools = groups.includes("tools") ? await runToolsGroup(seat)
      : emptyGroup("tools", UNIVERSALITY_TOOL_SUITE_VERSION, TOOL_TASKS.length);
    const edit = groups.includes("edit") ? await runEditGroup(seat)
      : emptyGroup("edit", EDIT_BENCHMARK_VERSION, EDIT_BENCHMARK_CASES.length);
    return {
      seatId: seat.id, label: seat.label, form: seat.form, modelKey: seat.modelKey,
      evidence: seat.engine ? seat.evidence : "not-run" as const,
      ...(seat.note ? { note: seat.note } : {}),
      groups: { contract, tools, edit },
    };
  }));
  const languageProbe = options.languageProbe === false ? undefined
    : await Promise.all(options.seats.map((seat) => runLanguageVariantProbe(seat)));
  return {
    version: UNIVERSALITY_SUITE_VERSION,
    textProtocolVersion: TEXT_PROTOCOL_VERSION,
    runId: options.runId ?? `universality-${startedAt}`,
    startedAt, finishedAt: Date.now(), seats,
    verdicts: judgeMatrix(seats),
    ...(languageProbe ? { languageProbe } : {}),
  };
}

/** 对照表（Markdown）：每席×每组完成率、工具成功率、JSON 合规率、
 * 平均 token、失败码分布、与最佳差距、过线与否、证据等级。 */
export function renderMatrixTable(report: UniversalityMatrixReport): string {
  const pct = (r: number | null) => (r === null ? "未跑" : `${(r * 100).toFixed(1)}%`);
  const lines: string[] = [
    `| 席位（形态/证据） | 契约组 | 工具组 | 编辑组 | 工具成功率 | JSON 合规 | 平均 token/题 | 静默伪调用 |`,
    `|---|---|---|---|---|---|---|---|`,
  ];
  for (const seat of report.seats) {
    const g = seat.groups;
    lines.push(
      `| ${seat.label}（${seat.form}/${seat.evidence}） | ${pct(g.contract.rate)} (${g.contract.passed}/${g.contract.total}) | ${pct(g.tools.rate)} (${g.tools.passed}/${g.tools.total}) | ${pct(g.edit.rate)} (${g.edit.passed}/${g.edit.total}) | ${pct(g.tools.toolCallSuccessRate)} | ${pct(g.contract.jsonComplianceRate ?? g.tools.jsonComplianceRate)} | ${g.tools.avgTokensPerCase === null ? "-" : Math.round(g.tools.avgTokensPerCase)} | ${g.tools.silentPseudoCalls} |`,
    );
  }
  lines.push("", "| 席位 | 组 | 完成率 | 与最佳差距 | 验收线 | 判定 | 失败原因码 |", "|---|---|---|---|---|---|---|");
  for (const verdict of report.verdicts) {
    const seat = report.seats.find((s) => s.seatId === verdict.seatId)!;
    const codes = Object.entries(seat.groups[verdict.group].failureCodes)
      .map(([code, n]) => `${code}×${n}`).join(", ") || "-";
    lines.push(
      `| ${seat.label} | ${verdict.group} | ${pct(verdict.rate)} | ${verdict.gapPp === null ? "-" : `${verdict.gapPp}pp`} | ${verdict.line} | ${verdict.status} | ${codes} |`,
    );
  }
  if (report.languageProbe?.length) {
    lines.push("", "P-5 语言变体探针（英/中指令遵循）：");
    for (const probe of report.languageProbe) {
      lines.push(`- ${probe.seatId}: en ${probe.englishPassed}/${probe.total}, zh ${probe.chinesePassed}/${probe.total}`);
    }
  }
  return lines.join("\n") + "\n";
}

/** 结果留存：EvalStore 按模型分列（suiteId 带席位）＋
 * acceptance-runs/universality/<date>/ 全量报告与对照表。不清历史
 * （与 run-acceptance.mjs 清目录口径分开，E-1 病灶的反面）。 */
export function persistMatrixReport(report: UniversalityMatrixReport, rootDir: string): { reportPath: string; tablePath: string } {
  const date = new Date(report.startedAt).toISOString().slice(0, 10);
  const dir = join(rootDir, "acceptance-runs", "universality", date);
  mkdirSync(dir, { recursive: true });
  const reportPath = join(dir, `${report.runId}.json`);
  const tablePath = join(dir, `${report.runId}.md`);
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  writeFileSync(tablePath, `# Universality matrix ${report.runId}\n\n${renderMatrixTable(report)}`, "utf8");
  const store = new EvalStore(join(dir, "eval-store"));
  for (const seat of report.seats) {
    for (const group of ["contract", "tools", "edit"] as const) {
      const result = seat.groups[group];
      if (result.rate === null) continue;
      store.saveResult({
        suiteId: `universality-${group}-${seat.seatId}`,
        suiteVersion: 1,
        runId: report.runId,
        startedAt: report.startedAt,
        finishedAt: report.finishedAt,
        total: result.total,
        passed: result.passed,
        score: result.rate,
        cases: result.cases.map((c) => ({
          caseId: c.id, passed: c.passed,
          failures: c.passed ? [] : [`${c.reasonCode ?? "failed"}: ${c.detail ?? ""}`],
          durationMs: 0,
        })),
      });
    }
  }
  return { reportPath, tablePath };
}
