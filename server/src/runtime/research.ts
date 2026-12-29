// 深度研究台账（T-84 特色批八，P-肢01）：研究模式的确定性骨架。
// 形态裁定（设计正本 t84-batch8-research-design-2026-11-18）：不另
// 起第二套 loop——研究流程＝既有 AgentLoop＋run 级开关＋动态区协
// 议块＋本台账。台账按 sessionId 持一条活跃研究状态，管四件事：
//   - 协议块生成（begin）：提纲→检索→取证→综合→提交的规程文本，
//     上限数字写进块里，模型收尾义务明示；
//   - 预算闸（gateSearch/gateFetch）：检索/取证两路上限，触顶响
//     亮（工具层抛 ToolError）且每 run 每 kind 只落一条 cap 事件
//     防刷屏；无活跃研究时恒 plain——普通 run 的 web_search/
//     web_fetch 不计数、不限量、零行为变化；
//   - 来源钉（notePin）：web_fetch 真抓成功才成钉——finalUrl＋
//     标题＋正文 sha256＋抓取时刻冻结成一条可复检记录（内核
//     source-pin 的钉源纪律在研究面的落点：所引必真抓过）。同
//     finalUrl 重抓复用序号、更新 hash/时刻（引用永远对位最新
//     一次所见）；抓取失败不经本口、无钉产生；
//   - 报告校验（validateReport）：正文 [n] 引用逐条对位钉表，坏
//     引用集合回给提交工具响亮拒绝；零钉/零引用各有独立裁决。
// 台账纯内存：进程重启即清（进行中研究随 run 消失，与执行舱口
// 径一致）；已落盘报告是工作区文件、参考文献节自带 URL＋hash＋
// 时刻可人工复核。台账不落事件日志本体——事件经构造注入的 sink
// 由装配侧接 EventLog（词汇常量仍以 kernel/events.ts 为单点事
// 实源，本模块只传字符串）。
import { createHash } from "node:crypto";
import type { ActorRef } from "../kernel/events.js";
import { activeLedgerRun, emitLedgerEvent, endLedgerRun, gateLedgerRun, noteLedgerSaved, validateLedgerCitations } from "./ledger-shared.js"; /* D116+D153+D157 */
import { isoFromMs } from "./iso-from-ms.js"; /* D207 */
import { sliceZeroSixteen } from "./slice-zero-sixteen.js"; /* D308 */

/** 来源钉：一次成功抓取的冻结记录（正文不入钉，只入 hash）。 */
export interface ResearchSourcePin {
  /** 引用序号（自 1 起，按 finalUrl 唯一）。 */
  index: number;
  /** 模型请求的原始 URL。 */
  url: string;
  /** 跟随重定向后的终点 URL（钉以终点为准）。 */
  finalUrl: string;
  title: string | null;
  /** 抓取正文（抽取文本）的 sha256 全量十六进制。 */
  contentHash: string;
  /** 抓取时刻（epoch 毫秒）。 */
  fetchedAt: number;
}

export interface ResearchCaps {
  maxSearches: number;
  maxFetches: number;
}

export const RESEARCH_DEFAULT_CAPS: ResearchCaps = { maxSearches: 8, maxFetches: 12 };

export interface ResearchRunSummary {
  searches: number;
  fetches: number;
  pins: number;
  /** 任一预算曾触顶。 */
  capped: boolean;
  reportPath?: string;
}

interface ResearchRunState {
  sessionId: string;
  actor?: ActorRef;
  question: string;
  startedAt: number;
  searches: number;
  fetches: number;
  pins: ResearchSourcePin[];
  cappedSearch: boolean;
  cappedFetch: boolean;
  reportPath?: string;
}

export type ResearchEventSink = (
  sessionId: string,
  type: string,
  data: Record<string, unknown>,
  actor?: ActorRef,
) => void;

export interface ResearchLedgerOptions {
  caps?: Partial<ResearchCaps>;
  onEvent?: ResearchEventSink;
  /** 时刻注入（测试确定性）；缺省 Date.now。 */
  now?: () => number;
}

/** 协议块正文：规程用英文（与既有动态块同语），上限数字逐 run 填入。 */
export function researchProtocolBlock(question: string, caps: ResearchCaps): string {
  return [
    "[Deep research mode]",
    `The user asked a research question: "${question}"`,
    "Work this run as a structured research task, in this order:",
    "1. Reply first with a short research outline: the sub-questions you will investigate.",
    `2. Search with web_search (at most ${caps.maxSearches} searches this run). Search snippets are leads, not evidence.`,
    `3. Read the most relevant sources in full with web_fetch (at most ${caps.maxFetches} fetches this run). Only pages web_fetch actually retrieved can be cited: each successful fetch is pinned as a source and its receipt ends with "Research source pin: [n] <url>" — n is the only citation number you may use for that source.`,
    "4. Cross-check key claims against at least two independent sources where possible, and say so in the report.",
    "5. Finish by calling research_report with a title and a markdown report. Cite pinned sources inline as [n]. Citations to anything that was not pinned are rejected at submission and you will have to fix and resubmit.",
    "6. After research_report succeeds, give the user a short summary in chat and stop.",
    "If a search/fetch budget runs out the tools refuse loudly — wrap up with the sources already pinned. Never invent a source, a URL, or a citation number.",
  ].join("\n");
}

export class ResearchLedger {
  private readonly caps: ResearchCaps;
  private readonly onEvent: ResearchEventSink | undefined;
  private readonly now: () => number;
  private readonly runs = new Map<string, ResearchRunState>();

  constructor(options: ResearchLedgerOptions = {}) {
    this.caps = {
      maxSearches: Math.max(1, Math.floor(options.caps?.maxSearches ?? RESEARCH_DEFAULT_CAPS.maxSearches)),
      maxFetches: Math.max(1, Math.floor(options.caps?.maxFetches ?? RESEARCH_DEFAULT_CAPS.maxFetches)),
    };
    this.onEvent = options.onEvent;
    this.now = options.now ?? Date.now;
  }

  get limits(): ResearchCaps {
    return { ...this.caps };
  }

  /** 有活跃研究（含已收尾未 end 的）时回状态只读视图。 */
  active(sessionId: string): ResearchRunSummary & { question: string } | undefined {
    return activeLedgerRun(this.runs, sessionId, "question", (state) => this.summaryOf(state)); /* D153 */
  }

  /**
   * 开研究（loop hooks.begin 的实现面）：建条目并回协议块与上限。
   * 同会话已有活跃条目时整条替换（server 串行闸下不可达，属防
   * 御性口径——旧条目不留残账）。
   */
  begin(info: { sessionId: string; actor?: ActorRef; task: string }): { block: string; caps: ResearchCaps } {
    const state: ResearchRunState = {
      sessionId: info.sessionId,
      ...(info.actor ? { actor: info.actor } : {}),
      question: info.task,
      startedAt: this.now(),
      searches: 0,
      fetches: 0,
      pins: [],
      cappedSearch: false,
      cappedFetch: false,
    };
    this.runs.set(info.sessionId, state);
    return { block: researchProtocolBlock(info.task, this.caps), caps: { ...this.caps } };
  }

  /** 检索闸：plain＝无活跃研究（不计数）；go＝已计数放行；capped＝触顶。 */
  gateSearch(sessionId: string): "plain" | "go" | "capped" {
    return gateLedgerRun(this.runs, sessionId, "plain", "searches", "cappedSearch", () => this.caps.maxSearches, "research/cap-reached", "search", () => this.onEvent); /* D157 */
  }

  /** 取证闸：与检索闸同式（计数在取页动作发生时扣，失败亦计）。 */
  gateFetch(sessionId: string): "plain" | "go" | "capped" {
    return gateLedgerRun(this.runs, sessionId, "plain", "fetches", "cappedFetch", () => this.caps.maxFetches, "research/cap-reached", "fetch", () => this.onEvent); /* D157 */
  }

  /**
   * 钉源：web_fetch 真抓成功后调用。无活跃研究回 undefined（普通
   * run 零变化）。同 finalUrl 已有钉时复用序号并更新内容（所见
   * 变了以最新为准），仍落一条 source-pinned 事件现形。
   */
  notePin(
    sessionId: string,
    fetched: { url: string; finalUrl: string; title: string | null; text: string },
  ): ResearchSourcePin | undefined {
    const state = this.runs.get(sessionId);
    if (!state) return undefined;
    const contentHash = createHash("sha256").update(fetched.text).digest("hex");
    const fetchedAt = this.now();
    const existing = state.pins.find((pin) => pin.finalUrl === fetched.finalUrl);
    if (existing) {
      existing.url = fetched.url;
      existing.title = fetched.title;
      existing.contentHash = contentHash;
      existing.fetchedAt = fetchedAt;
      this.emit(state, "research/source-pinned", {
        index: existing.index,
        url: existing.url,
        finalUrl: existing.finalUrl,
        title: existing.title,
        contentHash: existing.contentHash,
        updated: true,
      });
      return { ...existing };
    }
    const pin: ResearchSourcePin = {
      index: state.pins.length + 1,
      url: fetched.url,
      finalUrl: fetched.finalUrl,
      title: fetched.title,
      contentHash,
      fetchedAt,
    };
    state.pins.push(pin);
    this.emit(state, "research/source-pinned", {
      index: pin.index,
      url: pin.url,
      finalUrl: pin.finalUrl,
      title: pin.title,
      contentHash: pin.contentHash,
      updated: false,
    });
    return { ...pin };
  }

  /** 钉表只读副本（提交校验与参考文献节生成的事实源）。 */
  pinsOf(sessionId: string): readonly ResearchSourcePin[] {
    const state = this.runs.get(sessionId);
    return state ? state.pins.map((pin) => ({ ...pin })) : [];
  }

  /**
   * 报告引用校验（纯判定）：提取正文全部 [n] 标记（n 为整数），
   * 逐条对位钉表——n<1 或 n>钉数即坏引用（同号多次只记一次）。
   * 抓取失败的源从未成钉，凭摘要/记忆写出的序号在此必被抓出。
   */
  validateReport(
    sessionId: string,
    markdown: string,
  ): { badCitations: number[]; citationCount: number; pinCount: number } | undefined {
    return validateLedgerCitations(this.runs, sessionId, markdown); /* D153 */
  }

  /** 报告落盘回写：路径记账＋report-saved 事件（只记路径与钉数）。 */
  noteReportSaved(sessionId: string, path: string): void {
    noteLedgerSaved(this.runs, sessionId, path, "research/report-saved", (state, savedPath) => { state.reportPath = savedPath; }, this.onEvent); /* D153 */
  }

  /** 收尾（loop hooks.end 的实现面）：清条目并回汇总；无条目回 undefined。 */
  end(info: { sessionId: string }): ResearchRunSummary | undefined {
    return endLedgerRun(this.runs, info, (state) => this.summaryOf(state)); /* D153 */
  }

  private summaryOf(state: ResearchRunState): ResearchRunSummary {
    return {
      searches: state.searches,
      fetches: state.fetches,
      pins: state.pins.length,
      capped: state.cappedSearch || state.cappedFetch,
      ...(state.reportPath ? { reportPath: state.reportPath } : {}),
    };
  }

  private emit(state: ResearchRunState, type: string, data: Record<string, unknown>): void {
    emitLedgerEvent(this.onEvent, state, type, data);
  }
}

/** 参考文献节（提交工具按钉表生成，模型无法伪造条目）。 */
export function researchReferencesSection(pins: readonly ResearchSourcePin[]): string {
  const lines = ["", "## References", ""];
  for (const pin of pins) {
    const when = isoFromMs(pin.fetchedAt);
    lines.push(
      `- [${pin.index}] ${pin.title ?? "(untitled)"} — ${pin.finalUrl} (fetched ${when}, sha256 ${sliceZeroSixteen(pin.contentHash, 0, 16)})`,
    );
  }
  return `${lines.join("\n")}\n`;
}
