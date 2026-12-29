// 评估运行器（批 9）：自我迭代飞轮的另一半管线——评估集从一期就开始
// 攒，运行器只做「喂输入、收文本、按断言判分」的最薄闭环：subject 是
// 一个 (input) => output 的函数面，真实模型/循环由调用方适配进来，
// 本层不认识任何供应商与循环细节。判分口径诚实：断言全是字符串与
// JSON 形状级的确定性检查，只适合基线体检与回归护栏，不冒充语义评测。

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type EvalAssertion =
  | { kind: "contains"; needle: string }
  | { kind: "not-contains"; needle: string }
  | { kind: "equals"; value: string }
  | { kind: "matches"; pattern: string }
  | { kind: "json-has"; path: string };

export interface EvalCase {
  id: string;
  title: string;
  input: string;
  assertions: EvalAssertion[];
  tags?: string[];
}

export interface EvalSuite {
  id: string;
  version: number;
  title: string;
  cases: EvalCase[];
}

export interface EvalCaseResult {
  caseId: string;
  passed: boolean;
  failures: string[];
  durationMs: number;
}

export interface EvalRunResult {
  suiteId: string;
  suiteVersion: number;
  runId: string;
  startedAt: number;
  finishedAt: number;
  total: number;
  passed: number;
  score: number;
  cases: EvalCaseResult[];
}

/** 被测对象：吃一个输入文本、吐一个输出文本（同步/异步均可）。 */
export type EvalSubject = (input: string) => Promise<string> | string;

const ASSERTION_KINDS: readonly string[] = ["contains", "not-contains", "equals", "matches", "json-has"];

/** json-has 的点路径查找：逐段下钻对象/数组，只判「在不在」，不判真值。 */
function jsonHasPath(value: unknown, path: string): boolean {
  let current: unknown = value;
  for (const segment of path.split(".")) {
    if (!segment) return false;
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) return false;
      const index = Number(segment);
      if (index >= current.length) return false;
      current = current[index];
    } else if (current !== null && typeof current === "object") {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) return false;
      current = (current as Record<string, unknown>)[segment];
    } else {
      return false;
    }
  }
  return true;
}

/** 单条断言求值：通过返回 null，失败返回一句人话原因。 */
function checkAssertion(output: string, assertion: EvalAssertion): string | null {
  switch (assertion.kind) {
    case "contains":
      return output.includes(assertion.needle)
        ? null
        : `contains: output does not contain ${JSON.stringify(assertion.needle)}`;
    case "not-contains":
      return output.includes(assertion.needle)
        ? `not-contains: output unexpectedly contains ${JSON.stringify(assertion.needle)}`
        : null;
    case "equals":
      return output === assertion.value
        ? null
        : `equals: output ${JSON.stringify(output)} !== expected ${JSON.stringify(assertion.value)}`;
    case "matches": {
      let pattern: RegExp;
      try {
        pattern = new RegExp(assertion.pattern);
      } catch (error) {
        return `matches: pattern does not compile: ${error instanceof Error ? error.message : String(error)}`;
      }
      return pattern.test(output)
        ? null
        : `matches: output does not match /${assertion.pattern}/`;
    }
    case "json-has": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(output) as unknown;
      } catch {
        return `json-has: output is not valid JSON (path ${JSON.stringify(assertion.path)})`;
      }
      return jsonHasPath(parsed, assertion.path)
        ? null
        : `json-has: path ${JSON.stringify(assertion.path)} missing in JSON output`;
    }
  }
}

/**
 * 跑一整套评估：逐例调用 subject 并逐条断言。subject 抛错只记为该例
 * 失败（failures 带错误信息），不中断整套；score = passed / total
 * （空套件 score 记 0）。
 */
export async function runEvalSuite(
  suite: EvalSuite,
  subject: EvalSubject,
  opts?: { runId?: string },
): Promise<EvalRunResult> {
  const startedAt = Date.now();
  const caseResults: EvalCaseResult[] = [];
  for (const evalCase of suite.cases) {
    const caseStart = Date.now();
    const failures: string[] = [];
    try {
      const output = await subject(evalCase.input);
      if (typeof output !== "string") {
        failures.push(`subject returned non-string output (${typeof output})`);
      } else {
        for (const assertion of evalCase.assertions) {
          const failure = checkAssertion(output, assertion);
          if (failure !== null) failures.push(failure);
        }
      }
    } catch (error) {
      failures.push(`subject threw: ${error instanceof Error ? error.message : String(error)}`);
    }
    caseResults.push({
      caseId: evalCase.id,
      passed: failures.length === 0,
      failures,
      durationMs: Date.now() - caseStart,
    });
  }
  const finishedAt = Date.now();
  const total = caseResults.length;
  const passed = caseResults.filter((result) => result.passed).length;
  return {
    suiteId: suite.id,
    suiteVersion: suite.version,
    runId: opts?.runId ?? `eval-${startedAt}-${randomUUID()}`,
    startedAt,
    finishedAt,
    total,
    passed,
    score: total === 0 ? 0 : passed / total,
    cases: caseResults,
  };
}

/**
 * 评估集形状校验（落盘/加载的准入面）：顶层与逐例形状、case id 唯一、
 * 断言 kind 合法且载荷字段为字符串、matches 的 pattern 必须可编译。
 * 收集全部问题一次报出，不在首个问题处停。
 */
export function validateEvalSuite(
  value: unknown,
): { ok: true; suite: EvalSuite } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issues: ["suite must be a plain object"] };
  }
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || !record.id) issues.push("suite.id must be a non-empty string");
  if (!Number.isInteger(record.version) || (record.version as number) < 0) {
    issues.push("suite.version must be a non-negative integer");
  }
  if (typeof record.title !== "string" || !record.title) {
    issues.push("suite.title must be a non-empty string");
  }
  if (!Array.isArray(record.cases)) {
    issues.push("suite.cases must be an array");
    return { ok: false, issues };
  }
  const seenIds = new Set<string>();
  record.cases.forEach((rawCase, caseIndex) => {
    const at = `cases[${caseIndex}]`;
    if (!rawCase || typeof rawCase !== "object" || Array.isArray(rawCase)) {
      issues.push(`${at} must be a plain object`);
      return;
    }
    const evalCase = rawCase as Record<string, unknown>;
    if (typeof evalCase.id !== "string" || !evalCase.id) {
      issues.push(`${at}.id must be a non-empty string`);
    } else if (seenIds.has(evalCase.id)) {
      issues.push(`duplicate case id "${evalCase.id}"`);
    } else {
      seenIds.add(evalCase.id);
    }
    if (typeof evalCase.title !== "string" || !evalCase.title) {
      issues.push(`${at}.title must be a non-empty string`);
    }
    if (typeof evalCase.input !== "string") issues.push(`${at}.input must be a string`);
    if (evalCase.tags !== undefined) {
      if (!Array.isArray(evalCase.tags) || evalCase.tags.some((tag) => typeof tag !== "string")) {
        issues.push(`${at}.tags must be an array of strings when present`);
      }
    }
    if (!Array.isArray(evalCase.assertions)) {
      issues.push(`${at}.assertions must be an array`);
      return;
    }
    evalCase.assertions.forEach((rawAssertion, assertionIndex) => {
      const aAt = `${at}.assertions[${assertionIndex}]`;
      if (!rawAssertion || typeof rawAssertion !== "object" || Array.isArray(rawAssertion)) {
        issues.push(`${aAt} must be a plain object`);
        return;
      }
      const assertion = rawAssertion as Record<string, unknown>;
      if (typeof assertion.kind !== "string" || !ASSERTION_KINDS.includes(assertion.kind)) {
        issues.push(`${aAt}.kind must be one of ${ASSERTION_KINDS.join("/")}, got ${String(assertion.kind)}`);
        return;
      }
      switch (assertion.kind) {
        case "contains":
        case "not-contains":
          if (typeof assertion.needle !== "string") issues.push(`${aAt}.needle must be a string`);
          break;
        case "equals":
          if (typeof assertion.value !== "string") issues.push(`${aAt}.value must be a string`);
          break;
        case "matches":
          if (typeof assertion.pattern !== "string") {
            issues.push(`${aAt}.pattern must be a string`);
          } else {
            try {
              new RegExp(assertion.pattern);
            } catch (error) {
              issues.push(
                `${aAt}.pattern does not compile: ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          }
          break;
        case "json-has":
          if (typeof assertion.path !== "string" || !assertion.path) {
            issues.push(`${aAt}.path must be a non-empty string`);
          }
          break;
      }
    });
  });
  if (issues.length) return { ok: false, issues };
  return { ok: true, suite: value as EvalSuite };
}

/** 落盘文件名安全：id/runId 只许安全字符集，防路径逃逸（口径同 EventLog 的 sessionId）。 */
const EVAL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function assertEvalFileId(kind: string, id: string): void {
  if (!EVAL_ID_PATTERN.test(id) || id === "." || id === "..") {
    throw new TypeError(`EvalStore: invalid ${kind} "${id}"`);
  }
}

/**
 * 评估集与结果的磁盘存储：套件在 `<dir>/suites/<id>.json`，结果在
 * `<dir>/results/<suiteId>/<runId>.json`。套件保存前先过形状校验，
 * 加载时同样校验——坏套件响亮失败，不带病进运行器。
 */
export class EvalStore {
  private readonly dir: string;
  private readonly suitesDir: string;
  private readonly resultsDir: string;

  constructor(dir: string) {
    this.dir = dir;
    this.suitesDir = join(dir, "suites");
    this.resultsDir = join(dir, "results");
  }

  saveSuite(suite: EvalSuite): void {
    const verdict = validateEvalSuite(suite);
    if (!verdict.ok) {
      throw new Error(`EvalStore: refusing to save invalid suite: ${verdict.issues.join("; ")}`);
    }
    assertEvalFileId("suite id", suite.id);
    mkdirSync(this.suitesDir, { recursive: true });
    writeFileSync(join(this.suitesDir, `${suite.id}.json`), JSON.stringify(suite, null, 2) + "\n", "utf8");
  }

  /** 读回一套评估集；不存在返回 null，存在但形状坏抛错。 */
  loadSuite(id: string): EvalSuite | null {
    assertEvalFileId("suite id", id);
    const path = join(this.suitesDir, `${id}.json`);
    if (!existsSync(path)) return null;
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    const verdict = validateEvalSuite(parsed);
    if (!verdict.ok) {
      throw new Error(`EvalStore: stored suite "${id}" is invalid: ${verdict.issues.join("; ")}`);
    }
    return verdict.suite;
  }

  /** 存一份运行结果，返回文件路径。 */
  saveResult(result: EvalRunResult): string {
    assertEvalFileId("suite id", result.suiteId);
    assertEvalFileId("run id", result.runId);
    const suiteResultsDir = join(this.resultsDir, result.suiteId);
    mkdirSync(suiteResultsDir, { recursive: true });
    const path = join(suiteResultsDir, `${result.runId}.json`);
    writeFileSync(path, JSON.stringify(result, null, 2) + "\n", "utf8");
    return path;
  }

  /** 已知套件 id 并集（suites 与 results 两目录；W2-17 评测台只读
   * 枚举用——目录不存在即无套件，回空数组，不抛错）。 */
  suiteIds(): string[] {
    const ids = new Set<string>();
    for (const dir of [this.suitesDir, this.resultsDir]) {
      if (!existsSync(dir)) continue;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) ids.add(entry.name);
        else if (entry.name.endsWith(".json")) ids.add(entry.name.slice(0, -".json".length));
      }
    }
    return [...ids].sort();
  }

  /** 某套件的全部历史结果（按 startedAt 升序、同刻按 runId 序）；无结果返回空数组。 */
  listResults(suiteId: string): EvalRunResult[] {
    assertEvalFileId("suite id", suiteId);
    const suiteResultsDir = join(this.resultsDir, suiteId);
    if (!existsSync(suiteResultsDir)) return [];
    const results: EvalRunResult[] = [];
    for (const file of readdirSync(suiteResultsDir)) {
      if (!file.endsWith(".json")) continue;
      results.push(JSON.parse(readFileSync(join(suiteResultsDir, file), "utf8")) as EvalRunResult);
    }
    results.sort((a, b) => a.startedAt - b.startedAt || a.runId.localeCompare(b.runId));
    return results;
  }
}
