// 提示词版本化＋变更前测评门（T-84 第二波批六，W2-06）：设计正本
// t84-wave2-batch6-prompt-versions-design-2026-11-18。
//
// 定位与纪律（设计钉死）：
// - 本模块是「组装源登记表」的单一事实源：全框架可版本化的提示词
//   组装源（基线/格式/行为模板/计划/盘问/意图/省着干/停滞注记）与
//   一条只登记不接线的外通道（worldbook）在 PROMPT_SOURCES 一表收齐，
//   W2-13/W2-14 只许读本表，不许另列清单（O-05 S-5 的落点）。
// - 版本链落盘、按内容哈希绑测评账：草稿未过固定测评集
//   （prompt-regression）不许激活，拒绝响亮（PromptVersionError 带码）。
// - 基线（seq 1）以代码常量为真相源：每次加载由 baselineTexts()
//   重抽覆盖，代码升级后基线自动同步并落 baseline-synced 事件；
//   基线激活豁免测评门（它就是未接线时跑的文本），eval 恒为 null。
// - 开关值不入版本（W2-05 裁定）：入版本的是渲染模板与指令文本。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stableStringify } from "../../tools/validate.js";
import { sha256Hex } from "../../runtime/sha256-hex.js"; /* D143 */
import { callIsolatedHook } from "../../runtime/persist-guard.js"; /* D155 */
import { EventTypes } from "../events.js";
import {
  BEHAVIOR_TEMPLATE_TEXTS,
  BEHAVIOR_TEMPLATE_VERSION,
  renderBehaviorSegment,
  resolveBehaviorSettings,
  type BehaviorTemplateTexts,
} from "./behavior.js";
import { INTENT_TEMPLATES, INTENT_TEMPLATE_VERSION } from "./intent.js";
import { INTERVIEW_INSTRUCTIONS } from "./interview.js";
import { PLAN_INSTRUCTIONS } from "./plan.js";
import { compareStrings } from "../../runtime/value-checks.js"; /* D168 */
import { prettyJson } from "../../runtime/pretty-json.js"; /* D197 */
import { arrayFrom } from "../../runtime/array-from.js"; /* D225 */
import { newMap } from "../../runtime/new-map.js"; /* D258 */
import { newArray } from "../../runtime/new-array.js"; /* D266 */
import { arrayUnshift } from "../../runtime/array-unshift.js"; /* D279 */

/** 测评门线：canary 全过且 score ≥ 本线。入选例数随装配型变
 * (loop 10 例/direct 7 例），0.85 在两型下都等价于「至多错 1 例」。
 * 改线须同时过本批与 W2-17 的测试（与审查词表同纪律）；套件升版时
 * 须在变更批显式复核本线（设计 R-7）。 */
export const PROMPT_EVAL_PASS_LINE = 0.85;

/** 组装源接线面：system＝进模型系统侧提示；user-message＝进 user
 * 消息（不影响前缀指纹）；external＝组装管线外通道（只登记）。 */
export type PromptWiring = "system" | "user-message" | "external";

/** 测评装配型：loop＝完整循环装配；direct＝指令文本直测装配。 */
export type PromptAssemblyKind = "loop" | "direct";

export interface PromptSourceDef {
  id: string;
  title: string;
  wiring: PromptWiring;
  /** 是否由版本店托管（worldbook 只登记不托管：草稿/激活一律拒）。 */
  managed: boolean;
  /** 注入位置（O-05 段序口径，人读＋W2-13 消费）。 */
  position: string;
  assemblyKind: PromptAssemblyKind;
  /** 基线版本标签（代码侧标识，人读）。 */
  baselineLabel: string;
  slots: readonly string[];
  /** 基线文本抽取（纯函数，从各模块代码常量组装）。 */
  baselineTexts: () => Record<string, string>;
}

function behaviorBaselineTexts(): Record<string, string> {
  return {
    header: BEHAVIOR_TEMPLATE_TEXTS.header,
    "verbosity.concise": BEHAVIOR_TEMPLATE_TEXTS.verbosity.concise,
    "verbosity.standard": BEHAVIOR_TEMPLATE_TEXTS.verbosity.standard,
    "verbosity.detailed": BEHAVIOR_TEMPLATE_TEXTS.verbosity.detailed,
    scopeLock: BEHAVIOR_TEMPLATE_TEXTS.scopeLock,
    antiSycophancy: BEHAVIOR_TEMPLATE_TEXTS.antiSycophancy,
  };
}

/**
 * 组装源登记表（顺序即登记序；摘要计算另按 sourceId 排序）。
 * system-base/format-instructions 的基线常量在 agent-loop.ts——本表
 * 经延迟引用读取（见文件尾的 baseline 注入），避免模块循环初始化。
 */
export const PROMPT_SOURCES: readonly PromptSourceDef[] = [
  {
    id: "system-base",
    title: "基线系统提示",
    wiring: "system",
    managed: true,
    position: "段 0（基线，run 有效提示起点）",
    assemblyKind: "loop",
    baselineLabel: "code",
    slots: ["main", "no-tool"],
    baselineTexts: () => ({
      main: loopBaselines().systemBase,
      "no-tool": loopBaselines().noToolSystemBase,
    }),
  },
  {
    id: "format-instructions",
    title: "编辑格式指令",
    wiring: "system",
    managed: true,
    position: "段 0 尾（基线之后，按编辑格式取槽）",
    assemblyKind: "loop",
    baselineLabel: "code",
    slots: ["search-replace", "whole-file"],
    baselineTexts: () => ({ ...loopBaselines().formatInstructions }),
  },
  {
    id: "behavior-template",
    title: "行为段模板（W2-05 三开关渲染文本）",
    wiring: "system",
    managed: true,
    position: "段 5（组装收尾）",
    assemblyKind: "loop",
    baselineLabel: `behavior-template-v${BEHAVIOR_TEMPLATE_VERSION}`,
    slots: ["header", "verbosity.concise", "verbosity.standard", "verbosity.detailed", "scopeLock", "antiSycophancy"],
    baselineTexts: behaviorBaselineTexts,
  },
  {
    id: "plan-instructions",
    title: "计划模式指令（干跑预览）",
    wiring: "system",
    managed: true,
    position: "run 外（proposePlan 系统提示尾）",
    assemblyKind: "direct",
    baselineLabel: "code",
    slots: ["main"],
    baselineTexts: () => ({ main: PLAN_INSTRUCTIONS }),
  },
  {
    id: "interview-instructions",
    title: "盘问模式指令",
    wiring: "system",
    managed: true,
    position: "run 外（proposeInterview 系统提示尾）",
    assemblyKind: "direct",
    baselineLabel: "code",
    slots: ["main"],
    baselineTexts: () => ({ main: INTERVIEW_INSTRUCTIONS }),
  },
  {
    id: "intent-templates",
    title: "意图结构化模板",
    wiring: "system",
    managed: true,
    position: "run 外（意图管线，段 3 生产者）",
    assemblyKind: "direct",
    baselineLabel: INTENT_TEMPLATE_VERSION,
    slots: ["userTurn", "correction", "systemSide", "imagePrompt"],
    baselineTexts: () => ({
      userTurn: INTENT_TEMPLATES.userTurn,
      correction: INTENT_TEMPLATES.correction,
      systemSide: INTENT_TEMPLATES.systemSide,
      imagePrompt: INTENT_TEMPLATES.imagePrompt,
    }),
  },
  {
    id: "frugal-note",
    title: "省着干注记（frugal）",
    wiring: "user-message",
    managed: true,
    position: "首条 user 消息尾（任务正文后）",
    assemblyKind: "loop",
    baselineLabel: "code",
    slots: ["main"],
    baselineTexts: () => ({ main: loopBaselines().frugalNote }),
  },
  {
    id: "stall-guidance",
    title: "停滞纠偏注记",
    wiring: "user-message",
    managed: true,
    position: "中途 user 消息（停滞干预）",
    assemblyKind: "loop",
    baselineLabel: "code",
    slots: ["main"],
    baselineTexts: () => ({ main: loopBaselines().stallGuidance }),
  },
  {
    id: "worldbook",
    title: "世界书通道（eco）",
    wiring: "external",
    managed: false,
    position: "组装管线外（eco 通道，O-05 S-6：只登记不接线，版本化随生态面自家迭代）",
    assemblyKind: "direct",
    baselineLabel: "code",
    slots: ["main"],
    baselineTexts: () => ({ main: "" }),
  },
];

const SOURCE_BY_ID = newMap(PROMPT_SOURCES.map((def) => [def.id, def]));

export function promptSourceDef(sourceId: string): PromptSourceDef | undefined {
  return SOURCE_BY_ID.get(sourceId);
}

/* agent-loop 基线常量的延迟引用：agent-loop.ts 在模块加载后经
 * registerLoopPromptBaselines 注入（该文件 import 本模块的类型，
 * 本模块不反向 import 它，杜绝循环初始化）。未注入时抽取响亮抛错
 * ——装配侧必然先加载 agent-loop，抽不到是装配错误不是运行常态。 */
export interface LoopPromptBaselines {
  systemBase: string;
  noToolSystemBase: string;
  formatInstructions: Record<string, string>;
  frugalNote: string;
  stallGuidance: string;
}

let loopBaselinesRef: LoopPromptBaselines | undefined;

export function registerLoopPromptBaselines(baselines: LoopPromptBaselines): void {
  loopBaselinesRef = baselines;
}

function loopBaselines(): LoopPromptBaselines {
  if (!loopBaselinesRef) {
    throw new Error(
      "prompt-versions: loop baselines not registered (agent-loop module not loaded); assembly must load agent-loop before reading prompt baselines",
    );
  }
  return loopBaselinesRef;
}

/* ---------------- 版本记录与绑账 ---------------- */

export interface PromptEvalBinding {
  runId: string;
  suiteId: string;
  suiteVersion: number;
  /** 绑定锚：这份测评是为哪个源的哪个版本跑的（R-1）。 */
  sourceId: string;
  seq: number;
  score: number;
  passedCount: number;
  /** 入选例数（按装配型过滤后）。 */
  total: number;
  canaryPassed: boolean;
  /** 门结论（测评时算定：canary 全过且 score ≥ 门线）。 */
  passed: boolean;
  /** 引擎标识（人读溯源）。 */
  subject: string;
  /** 门只认 engine：stub 绑定是测试产物，进不了生产门（R-3）。 */
  subjectKind: "engine" | "stub";
  assemblyKind: PromptAssemblyKind;
  /** 测评时把候选代入生效链算出的组装摘要（环境漂移校验，R-1）。 */
  assemblyDigest: string;
  at: number;
  contentHash: string;
}

export interface PromptVersionRecord {
  sourceId: string;
  seq: number;
  origin: "code-baseline" | "draft";
  texts: Record<string, string>;
  contentHash: string;
  label?: string;
  createdAt: number;
  createdBy?: string;
  eval: PromptEvalBinding | null;
}

export type PromptVersionErrorCode =
  | "prompt-source-unknown"
  | "prompt-source-unmanaged"
  | "prompt-version-unknown"
  | "prompt-draft-invalid"
  | "prompt-draft-duplicate"
  | "prompt-eval-required"
  | "prompt-eval-mismatch"
  | "prompt-eval-stub"
  | "prompt-eval-stale"
  | "prompt-eval-failed"
  | "prompt-eval-in-flight";

/** 响亮拒绝：版本面的全部拒绝都带机器码，协议面原样回显。 */
export class PromptVersionError extends Error {
  readonly code: PromptVersionErrorCode;
  readonly detail?: Record<string, unknown>;
  constructor(code: PromptVersionErrorCode, message: string, detail?: Record<string, unknown>) {
    super(message);
    this.name = "PromptVersionError";
    this.code = code;
    if (detail !== undefined) this.detail = detail;
  }
}

export function promptContentHash(texts: Record<string, string>): string {
  return sha256Hex(stableStringify(texts)); /* D143: body in runtime/sha256-hex.ts */
}

/* ---------------- 组装摘要（W2-14 冻结口径，R-4） ---------------- */

interface DigestEntry {
  id: string;
  seq: number;
  hash: string;
}

/** 摘要规范形：wiring≠external 的托管源，按 sourceId 排序的
 * [{id, seq, hash}] 经 stableStringify 后 sha256。worldbook 不入
 * 摘要（激活它不改任何循环组装）；无 store 时以全基线链计算。 */
export function computeAssemblyDigest(entries: readonly DigestEntry[]): string {
  const sorted = [...entries].sort((a, b) => compareStrings(a.id, b.id)); /* D168 */
  return sha256Hex(stableStringify(sorted)); /* D183 */
}

function baselineDigestEntries(): DigestEntry[] {
  return PROMPT_SOURCES.filter((def) => def.managed && def.wiring !== "external").map((def) => ({
    id: def.id,
    seq: 1,
    hash: promptContentHash(def.baselineTexts()),
  }));
}

/** 无 store 时的组装摘要（全基线链）——与空 store 的 assemblyDigest 一致。 */
export function baselineAssemblyDigest(): string {
  return computeAssemblyDigest(baselineDigestEntries());
}

/* ---------------- diff（逐槽位行级 LCS） ---------------- */

export interface PromptDiffLine {
  type: "context" | "add" | "del";
  text: string;
}

export interface PromptSlotDiff {
  slot: string;
  changed: boolean;
  lines: PromptDiffLine[];
}

export interface PromptDiff {
  sourceId: string;
  fromSeq: number;
  toSeq: number;
  changed: boolean;
  slots: PromptSlotDiff[];
}

function diffLines(before: string, after: string): PromptDiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  // LCS 动态规划（提示词文本量级小，O(n·m) 可接受）。
  const dp: number[][] = arrayFrom({ length: a.length + 1 }, () => newArray<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: PromptDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: "context", text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ type: "del", text: a[i]! });
      i++;
    } else {
      out.push({ type: "add", text: b[j]! });
      j++;
    }
  }
  while (i < a.length) out.push({ type: "del", text: a[i++]! });
  while (j < b.length) out.push({ type: "add", text: b[j++]! });
  return out;
}

/** 逐槽位 diff：同源两版本槽位集合恒等（草稿校验保证），逐槽对位。 */
export function diffPromptTexts(
  sourceId: string,
  fromSeq: number,
  from: Record<string, string>,
  toSeq: number,
  to: Record<string, string>,
): PromptDiff {
  const def = promptSourceDef(sourceId);
  const slotNames = def ? def.slots : Object.keys(from);
  const slots: PromptSlotDiff[] = slotNames.map((slot) => {
    const before = from[slot] ?? "";
    const after = to[slot] ?? "";
    if (before === after) return { slot, changed: false, lines: [] };
    return { slot, changed: true, lines: diffLines(before, after) };
  });
  return { sourceId, fromSeq, toSeq, changed: slots.some((s) => s.changed), slots };
}

/* ---------------- 版本店 ---------------- */

interface SourceChain {
  activeSeq: number;
  versions: PromptVersionRecord[];
}

interface StoreFile {
  version: 1;
  sources: Record<string, SourceChain>;
}

export interface PromptVersionStoreOptions {
  /** 事件出口（装配侧接 EventLog；未注入不落账、不影响功能）。 */
  onEvent?: (type: string, data: Record<string, unknown>) => void;
  /** 当前测评套件版本（装配侧注入 PROMPT_REGRESSION_SUITE.version；
   * 门据此判绑定是否过期。未注入时不判套件版本（内核单测口径，
   * 生产装配恒注入）。 */
  evalSuiteVersion?: number;
  now?: () => number;
}

/**
 * 循环消费的只读视图（AgentLoopOptions.promptTexts 的形状）：取生效
 * 文本＋生效链摘要。store 本身实现本视图；取不到（源未托管/槽位
 * 不存在）回 undefined，调用方回落代码常量。
 */
export interface PromptTextsView {
  text(sourceId: string, slot: string): string | undefined;
  assemblyDigest(): string;
  activeChain(): { sourceId: string; seq: number; contentHash: string }[];
}

export class PromptVersionStore implements PromptTextsView {
  private readonly dir: string;
  private readonly file: string;
  private readonly onEvent: PromptVersionStoreOptions["onEvent"];
  private readonly evalSuiteVersion: number | undefined;
  private readonly now: () => number;
  private chains = new Map<string, SourceChain>();

  constructor(dir: string, options: PromptVersionStoreOptions = {}) {
    this.dir = dir;
    this.file = join(dir, "prompt-versions.json");
    this.onEvent = options.onEvent;
    this.evalSuiteVersion = options.evalSuiteVersion;
    this.now = options.now ?? Date.now;
    this.load();
  }

  private emit(type: string, data: Record<string, unknown>): void {
    callIsolatedHook(this, () => this.onEvent, type, data); /* D155 */
  }

  private load(): void {
    let raw: StoreFile | undefined;
    if (existsSync(this.file)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(this.file, "utf8")) as unknown;
      } catch {
        throw new Error("PromptVersionStore: stored version table is not valid JSON; refusing to load");
      }
      raw = validateStoreFile(parsed);
    }
    let dirty = raw === undefined;
    const loaded = raw?.sources ?? {};
    for (const def of PROMPT_SOURCES) {
      if (!def.managed) continue;
      const chain = loaded[def.id];
      if (!chain) {
        this.chains.set(def.id, { activeSeq: 1, versions: [this.baselineRecord(def)] });
        dirty = true;
        continue;
      }
      // 基线真相源（R-2）：seq 1 文本恒由代码常量重抽，存盘旧值
      // 只作对照——不符即同步并落事件（代码升级路径）。
      const fresh = this.baselineRecord(def);
      const storedBaseline = chain.versions.find((v) => v.seq === 1);
      if (!storedBaseline) {
        arrayUnshift(chain.versions, fresh);
        dirty = true;
      } else if (storedBaseline.contentHash !== fresh.contentHash) {
        const oldHash = storedBaseline.contentHash;
        storedBaseline.texts = fresh.texts;
        storedBaseline.contentHash = fresh.contentHash;
        dirty = true;
        this.emit(EventTypes.PromptBaselineSynced, {
          sourceId: def.id,
          oldHash,
          newHash: fresh.contentHash,
        });
      }
      if (!chain.versions.some((v) => v.seq === chain.activeSeq)) {
        throw new Error(
          `PromptVersionStore: stored chain for "${def.id}" has activeSeq ${chain.activeSeq} with no such version; refusing to load a corrupt version table`,
        );
      }
      this.chains.set(def.id, chain);
    }
    if (dirty) this.persist();
  }

  private baselineRecord(def: PromptSourceDef): PromptVersionRecord {
    const texts = def.baselineTexts();
    return {
      sourceId: def.id,
      seq: 1,
      origin: "code-baseline",
      texts,
      contentHash: promptContentHash(texts),
      createdAt: this.now(),
      eval: null,
    };
  }

  private persist(): void {
    mkdirSync(this.dir, { recursive: true });
    const sources: Record<string, SourceChain> = {};
    for (const [id, chain] of this.chains) sources[id] = chain;
    const file: StoreFile = { version: 1, sources };
    writeFileSync(this.file, prettyJson(file) + "\n", "utf8");
  }

  private def(sourceId: string): PromptSourceDef {
    const def = promptSourceDef(sourceId);
    if (!def) {
      throw new PromptVersionError("prompt-source-unknown", `unknown prompt source "${sourceId}"`);
    }
    if (!def.managed) {
      throw new PromptVersionError(
        "prompt-source-unmanaged",
        `prompt source "${sourceId}" is registered but not version-managed in this batch`,
      );
    }
    return def;
  }

  private chain(sourceId: string): SourceChain {
    this.def(sourceId);
    return this.chains.get(sourceId)!;
  }

  /* —— 读面 —— */

  /** 登记表＋逐源生效摘要（协议面 GET /api/prompt-versions 的形状）。 */
  sourceSummaries(): {
    def: PromptSourceDef;
    managed: boolean;
    activeSeq: number | null;
    versionCount: number;
    activeContentHash: string | null;
  }[] {
    return PROMPT_SOURCES.map((def) => {
      const chain = this.chains.get(def.id);
      const active = chain?.versions.find((v) => v.seq === chain.activeSeq);
      return {
        def,
        managed: def.managed,
        activeSeq: chain ? chain.activeSeq : null,
        versionCount: chain ? chain.versions.length : 0,
        activeContentHash: active ? active.contentHash : null,
      };
    });
  }

  listVersions(sourceId: string): PromptVersionRecord[] {
    return [...this.chain(sourceId).versions].sort((a, b) => a.seq - b.seq);
  }

  getVersion(sourceId: string, seq: number): PromptVersionRecord {
    const record = this.chain(sourceId).versions.find((v) => v.seq === seq);
    if (!record) {
      throw new PromptVersionError(
        "prompt-version-unknown",
        `prompt source "${sourceId}" has no version seq ${seq}`,
      );
    }
    return record;
  }

  activeVersion(sourceId: string): PromptVersionRecord {
    const chain = this.chain(sourceId);
    return chain.versions.find((v) => v.seq === chain.activeSeq)!;
  }

  /** 生效文本（视图口）：未托管源/未知槽位回 undefined。 */
  text(sourceId: string, slot: string): string | undefined {
    const chain = this.chains.get(sourceId);
    if (!chain) return undefined;
    const active = chain.versions.find((v) => v.seq === chain.activeSeq);
    const value = active?.texts[slot];
    return typeof value === "string" && value ? value : undefined;
  }

  /** 全部托管源的生效文本表（测评装配与 W2-13 计量消费）。 */
  activeTextMap(): Record<string, Record<string, string>> {
    const out: Record<string, Record<string, string>> = {};
    for (const def of PROMPT_SOURCES) {
      if (!def.managed) continue;
      out[def.id] = { ...this.activeVersion(def.id).texts };
    }
    return out;
  }

  activeChain(): { sourceId: string; seq: number; contentHash: string }[] {
    const out: { sourceId: string; seq: number; contentHash: string }[] = [];
    for (const def of PROMPT_SOURCES) {
      if (!def.managed) continue;
      const active = this.activeVersion(def.id);
      out.push({ sourceId: def.id, seq: active.seq, contentHash: active.contentHash });
    }
    return out;
  }

  assemblyDigest(): string {
    const entries: DigestEntry[] = [];
    for (const def of PROMPT_SOURCES) {
      if (!def.managed || def.wiring === "external") continue;
      const active = this.activeVersion(def.id);
      entries.push({ id: def.id, seq: active.seq, hash: active.contentHash });
    }
    return computeAssemblyDigest(entries);
  }

  /** 假设某版本生效时的组装摘要（测评绑账与门的环境漂移校验）。 */
  digestWith(sourceId: string, seq: number): string {
    const target = this.getVersion(sourceId, seq);
    const entries: DigestEntry[] = [];
    for (const def of PROMPT_SOURCES) {
      if (!def.managed || def.wiring === "external") continue;
      if (def.id === sourceId) {
        entries.push({ id: def.id, seq, hash: target.contentHash });
      } else {
        const active = this.activeVersion(def.id);
        entries.push({ id: def.id, seq: active.seq, hash: active.contentHash });
      }
    }
    return computeAssemblyDigest(entries);
  }

  diff(sourceId: string, fromSeq: number, toSeq: number): PromptDiff {
    const from = this.getVersion(sourceId, fromSeq);
    const to = this.getVersion(sourceId, toSeq);
    return diffPromptTexts(sourceId, fromSeq, from.texts, toSeq, to.texts);
  }

  /* —— 写面 —— */

  createDraft(
    sourceId: string,
    texts: Record<string, string>,
    opts: { label?: string; createdBy?: string } = {},
  ): PromptVersionRecord {
    const def = this.def(sourceId);
    const issues: string[] = [];
    const expected = new Set(def.slots);
    for (const key of Object.keys(texts)) {
      if (!expected.has(key)) issues.push(`unexpected slot "${key}"`);
    }
    for (const slot of def.slots) {
      if (!(slot in texts)) issues.push(`missing slot "${slot}"`);
      else if (typeof texts[slot] !== "string" || !texts[slot]) issues.push(`slot "${slot}" must be a non-empty string`);
    }
    if (issues.length) {
      throw new PromptVersionError("prompt-draft-invalid", `invalid draft for "${sourceId}": ${issues.join("; ")}`, {
        issues,
      });
    }
    const contentHash = promptContentHash(texts);
    const chain = this.chain(sourceId);
    const duplicate = chain.versions.find((v) => v.contentHash === contentHash);
    if (duplicate) {
      throw new PromptVersionError(
        "prompt-draft-duplicate",
        `draft text for "${sourceId}" is identical to existing seq ${duplicate.seq}; re-run eval on that version instead of creating a duplicate`,
        { existingSeq: duplicate.seq },
      );
    }
    const seq = Math.max(...chain.versions.map((v) => v.seq)) + 1;
    const record: PromptVersionRecord = {
      sourceId,
      seq,
      origin: "draft",
      texts: { ...texts },
      contentHash,
      ...(opts.label ? { label: opts.label } : {}),
      createdAt: this.now(),
      ...(opts.createdBy ? { createdBy: opts.createdBy } : {}),
      eval: null,
    };
    chain.versions.push(record);
    this.persist();
    this.emit(EventTypes.PromptVersionCreated, {
      sourceId,
      seq,
      origin: record.origin,
      contentHash,
    });
    return record;
  }

  /**
   * 测评绑账（内核内 API，生产唯一调用方是测评运行器——见设计
   * R-1 的信任边界）。基线版本只落事件不写 eval（基线 eval 恒
   * null，结果在 EvalStore 里可溯）。
   */
  recordEval(sourceId: string, seq: number, binding: PromptEvalBinding): PromptVersionRecord {
    const record = this.getVersion(sourceId, seq);
    if (binding.sourceId !== sourceId || binding.seq !== seq) {
      throw new PromptVersionError("prompt-eval-mismatch", "eval binding anchor does not match the target version", {
        bindingSourceId: binding.sourceId,
        bindingSeq: binding.seq,
      });
    }
    if (binding.contentHash !== record.contentHash) {
      throw new PromptVersionError("prompt-eval-stale", "eval binding content hash does not match the version text", {
        bindingHash: binding.contentHash,
        versionHash: record.contentHash,
      });
    }
    if (record.origin === "draft") {
      record.eval = binding;
      this.persist();
    }
    this.emit(EventTypes.PromptVersionEval, {
      sourceId,
      seq,
      runId: binding.runId,
      score: binding.score,
      canaryPassed: binding.canaryPassed,
      passed: binding.passed,
      subjectKind: binding.subjectKind,
    });
    return record;
  }

  /** 激活（回退＝激活历史 seq，同一入口）。门规则见设计 §四/R-1。 */
  activate(sourceId: string, seq: number): PromptVersionRecord {
    const chain = this.chain(sourceId);
    const record = chain.versions.find((v) => v.seq === seq);
    if (!record) {
      throw new PromptVersionError("prompt-version-unknown", `prompt source "${sourceId}" has no version seq ${seq}`);
    }
    const refuse = (code: PromptVersionErrorCode, message: string, detail?: Record<string, unknown>): never => {
      this.emit(EventTypes.PromptActivationRefused, {
        sourceId,
        seq,
        code,
        targetContentHash: record.contentHash,
      });
      throw new PromptVersionError(code, message, detail);
    };
    if (record.origin === "draft") {
      const binding = record.eval;
      if (!binding) {
        refuse("prompt-eval-required", `draft seq ${seq} of "${sourceId}" has no eval binding; run the prompt-regression suite before activation`);
      }
      if (binding!.sourceId !== sourceId || binding!.seq !== seq) {
        refuse("prompt-eval-mismatch", "eval binding anchor does not match this version");
      }
      if (binding!.subjectKind !== "engine") {
        refuse("prompt-eval-stub", "eval binding was produced by a stub subject; stub results cannot open the production gate");
      }
      if (
        (this.evalSuiteVersion !== undefined && binding!.suiteVersion !== this.evalSuiteVersion) ||
        binding!.contentHash !== record.contentHash ||
        binding!.assemblyDigest !== this.digestWith(sourceId, seq)
      ) {
        refuse(
          "prompt-eval-stale",
          "eval binding is stale (suite version, content hash, or assembly environment changed since the eval run); re-run the eval",
          { bindingSuiteVersion: binding!.suiteVersion, currentSuiteVersion: this.evalSuiteVersion ?? null },
        );
      }
      if (!binding!.passed) {
        refuse("prompt-eval-failed", `eval for seq ${seq} of "${sourceId}" did not pass the gate`, {
          score: binding!.score,
          canaryPassed: binding!.canaryPassed,
        });
      }
    }
    const previous = chain.versions.find((v) => v.seq === chain.activeSeq)!;
    chain.activeSeq = seq;
    this.persist();
    this.emit(EventTypes.PromptVersionActivated, {
      sourceId,
      seq,
      previousSeq: previous.seq,
      contentHash: record.contentHash,
      previousContentHash: previous.contentHash,
    });
    return record;
  }
}

/** 落盘形状校验：坏表响亮抛错，不带病运行（EvalStore 同纪律）。 */
function validateStoreFile(value: unknown): StoreFile {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("PromptVersionStore: stored version table is not an object; refusing to load");
  }
  const record = value as Record<string, unknown>;
  if (record.version !== 1 || !record.sources || typeof record.sources !== "object") {
    throw new Error("PromptVersionStore: stored version table has an unsupported shape; refusing to load");
  }
  const sources = record.sources as Record<string, unknown>;
  for (const [id, chainRaw] of Object.entries(sources)) {
    const chain = chainRaw as Record<string, unknown>;
    if (!chain || typeof chain !== "object" || !Number.isInteger(chain.activeSeq) || !Array.isArray(chain.versions)) {
      throw new Error(`PromptVersionStore: stored chain for "${id}" is malformed; refusing to load`);
    }
    for (const versionRaw of chain.versions as unknown[]) {
      const v = versionRaw as Record<string, unknown>;
      if (
        !v ||
        typeof v !== "object" ||
        v.sourceId !== id ||
        !Number.isInteger(v.seq) ||
        (v.origin !== "code-baseline" && v.origin !== "draft") ||
        !v.texts ||
        typeof v.texts !== "object" ||
        typeof v.contentHash !== "string"
      ) {
        throw new Error(`PromptVersionStore: stored version in chain "${id}" is malformed; refusing to load`);
      }
      // 哈希自洽：落盘哈希与文本不符＝表被动过，响亮拒绝。
      if (promptContentHash(v.texts as Record<string, string>) !== v.contentHash) {
        throw new Error(
          `PromptVersionStore: stored version ${id}#${String(v.seq)} content hash does not match its texts; refusing to load a tampered version table`,
        );
      }
    }
  }
  return value as StoreFile;
}

/* ---------------- 测评装配（纯函数，subject 工厂在 runtime 层） ---------------- */

export interface PromptEvalAssembly {
  kind: PromptAssemblyKind;
  /** 系统侧文本（direct 的 intent 装配无 system、走 userPrefix）。 */
  system?: string;
  /** 拼在 case input 之前（intent 模板直测）。 */
  userPrefix?: string;
  /** 拼在 case input 之后（frugal 注记直测）。 */
  userSuffix?: string;
}

/** 行为探针设置：三叶全 explicit、两开关开——模板文本的最大渲染，
 * 是唯一可测形态（关态不渲染、无文本可测，设计 R-5）。 */
export function probeBehaviorSegment(behaviorTexts: Record<string, string>): string {
  const template: BehaviorTemplateTexts = {
    header: behaviorTexts["header"] ?? BEHAVIOR_TEMPLATE_TEXTS.header,
    verbosity: {
      concise: behaviorTexts["verbosity.concise"] ?? BEHAVIOR_TEMPLATE_TEXTS.verbosity.concise,
      standard: behaviorTexts["verbosity.standard"] ?? BEHAVIOR_TEMPLATE_TEXTS.verbosity.standard,
      detailed: behaviorTexts["verbosity.detailed"] ?? BEHAVIOR_TEMPLATE_TEXTS.verbosity.detailed,
    },
    scopeLock: behaviorTexts["scopeLock"] ?? BEHAVIOR_TEMPLATE_TEXTS.scopeLock,
    antiSycophancy: behaviorTexts["antiSycophancy"] ?? BEHAVIOR_TEMPLATE_TEXTS.antiSycophancy,
  };
  const resolved = resolveBehaviorSettings(
    { verbosity: "standard", scopeLock: true, antiSycophancy: true },
    undefined,
  )!;
  return renderBehaviorSegment(resolved, { reviewTask: true }, template);
}

function loopAssemblySystem(texts: Record<string, Record<string, string>>): string {
  const base = texts["system-base"]!["main"]!;
  const format = texts["format-instructions"]!["search-replace"]!;
  const segment = probeBehaviorSegment(texts["behavior-template"]!);
  return segment ? `${base}\n${format}\n\n${segment}` : `${base}\n${format}`;
}

/**
 * 测评装配：候选源文本代入、其余源取生效文本（测的是这次变更在
 * 现行系统上的增量效果）。active 是 store.activeTextMap() 的形状，
 * 候选以 {sourceId, texts} 覆盖一份。
 */
export function buildPromptEvalAssembly(
  active: Record<string, Record<string, string>>,
  candidate: { sourceId: string; texts: Record<string, string> },
): PromptEvalAssembly {
  const def = promptSourceDef(candidate.sourceId);
  if (!def) {
    throw new PromptVersionError("prompt-source-unknown", `unknown prompt source "${candidate.sourceId}"`);
  }
  const texts: Record<string, Record<string, string>> = { ...active, [candidate.sourceId]: candidate.texts };
  switch (candidate.sourceId) {
    case "frugal-note":
      return { kind: "loop", system: loopAssemblySystem(texts), userSuffix: candidate.texts["main"]! };
    case "stall-guidance":
      return { kind: "loop", system: `${loopAssemblySystem(texts)}\n\n${candidate.texts["main"]!}` };
    case "plan-instructions":
    case "interview-instructions": {
      const base = texts["system-base"]!["main"]!;
      const format = texts["format-instructions"]!["search-replace"]!;
      return { kind: "direct", system: `${base}\n${format}\n${candidate.texts["main"]!}` };
    }
    case "intent-templates":
      return { kind: "direct", userPrefix: candidate.texts["userTurn"]! };
    default:
      // system-base / format-instructions / behavior-template：循环装配。
      return { kind: "loop", system: loopAssemblySystem(texts) };
  }
}
