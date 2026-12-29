// 输出纪律与 RTK 式过滤（批 3 威胁面 T-3-12）：
// - 空输出返回显式句（模型不得把「无输出」读成「没执行」）；
// - 超长输出硬截断并标注，原文经引用 id 走审计路径取回；
// - 过滤器：可配置规则（剥 ANSI、折叠重复行、按式样丢行），命中与
//   计数入报告；过滤只治信噪比，不承诺语义安全（注入防线在不可信
//   包裹，见 pipeline 对 MCP 的处理）。

import { createHash } from "node:crypto";
import { redactSecrets } from "../kernel/redact.js";
import { estimateTextTokens } from "../kernel/loop/context.js";
import type { OutputVault } from "./output-vault.js";

/** 空输出的显式回写句。 */
export const EMPTY_OUTPUT_NOTICE = "(no output)";

export type FilterRule =
  | { name: string; kind: "strip-ansi" }
  | { name: string; kind: "collapse-repeats"; maxRepeat?: number }
  | { name: string; kind: "drop-lines-matching"; pattern: string };

export const DEFAULT_FILTER_RULES: readonly FilterRule[] = [
  { name: "strip-ansi", kind: "strip-ansi" },
  { name: "collapse-repeats", kind: "collapse-repeats", maxRepeat: 3 },
];

export interface FilterHit {
  rule: string;
  affectedLines: number;
}

export interface FilterReport {
  hits: FilterHit[];
  originalLines: number;
  filteredLines: number;
}

/** 原文仓：按引用 id 存取被过滤/截断前的完整输出（进程内）。 */
export class OriginalStore {
  private entries = new Map<string, string>();
  private counter = 0;
  private totalChars = 0;
  /* loop79: the store grew without bound for the life of the
     process (every filtered/truncated output kept forever).
     LRU-cap by count and chars; the just-stored entry is never
     evicted by its own put (a dead ref is worse than over-cap). */
  private readonly maxEntries: number;
  private readonly maxCharsTotal: number;
  constructor(options: { maxEntries?: number; maxCharsTotal?: number } = {}) {
    this.maxEntries = typeof options.maxEntries === "number" && Number.isFinite(options.maxEntries) && options.maxEntries > 0
      ? Math.floor(options.maxEntries) : 200;
    this.maxCharsTotal = typeof options.maxCharsTotal === "number" && Number.isFinite(options.maxCharsTotal) && options.maxCharsTotal > 0
      ? Math.floor(options.maxCharsTotal) : 32 * 1024 * 1024;
  }

  put(text: string): string {
    const digest = createHash("sha256").update(text).digest("hex").slice(0, 12);
    const ref = `orig-${digest}-${++this.counter}`;
    this.entries.set(ref, text);
    this.totalChars += text.length;
    while (this.entries.size > 1
      && (this.entries.size > this.maxEntries || this.totalChars > this.maxCharsTotal)) {
      const oldest = this.entries.keys().next().value as string;
      this.totalChars -= this.entries.get(oldest)?.length ?? 0;
      this.entries.delete(oldest);
    }
    return ref;
  }

  get(ref: string): string | undefined {
    const text = this.entries.get(ref);
    if (text !== undefined) { /* LRU touch */
      this.entries.delete(ref);
      this.entries.set(ref, text);
    }
    return text;
  }

  /* loopcont47 P0: withheld (PostToolUse deny) originals are removed,
     not just unreferenced. */
  delete47(ref: string): boolean {
    const text = this.entries.get(ref);
    if (text !== undefined) this.totalChars -= text.length;
    return this.entries.delete(ref);
  }

  get size(): number {
    return this.entries.size;
  }
}

const ANSI_PATTERN = /\u001b\[[0-9;?]*[A-Za-z]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[()][0-9A-B]|\u001b[@-Z\\-_]/g;
/* loop79: control/bidi/zero-width chars in filterable (command)
   output reached the model verbatim — CR-overwrite and bidi
   spoofing included. CR becomes a line break (progress output),
   the rest of the control set is stripped. Tab/newline survive. */
const CONTROL79 = /[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;
function sliceSafe79(text: string, n: number): string {
  let end = Math.min(n, text.length);
  if (end > 0 && end < text.length) {
    const c = text.charCodeAt(end - 1);
    if (c >= 0xd800 && c <= 0xdbff) end--; /* never split a surrogate pair */
  }
  return text.slice(0, end);
}

export interface ShapedOutput {
  text: string;
  empty: boolean;
  truncated: boolean;
  /** 输出经过过滤（内容被改动）时为真。 */
  filtered: boolean;
  originalRef?: string;
  filterReport?: FilterReport;
  /** 整形前总字符数。 */
  totalChars: number;
  /** 旁路引用（W2-15）：feed 全文已入 OutputVault 时的规范 ref。 */
  bypassRef?: string;
  /** 旁路账（W2-15）：供管线落 tool/output-bypassed 事件，零正文。 */
  bypass?: {
    totalChars: number;
    totalLines: number;
    previewChars: number;
    savedTokens: number;
    evicted: number;
  };
}

export interface OutputShaperOptions {
  maxChars?: number;
  rules?: readonly FilterRule[];
  store?: OriginalStore;
  /**
   * 旁路仓（W2-15）：注入后，feed 文本超 maxChars 不再头部截断，
   * 改走旁路（预览＋引用块）；未注入＝现行截断行为逐字不变。
   */
  vault?: OutputVault;
}

/** 旁路时进上下文的头部预览字符数（钉死，设计 §三 R-1）。 */
export const BYPASS_PREVIEW_CHARS = 1200;

/** 旁路的 ingest 上下文（管线在整形点给出；缺失则不旁路）。 */
export interface ShapeIngest {
  sessionId: string;
  callId: string;
  tool: string;
  botId?: string;
  untrusted?: boolean;
  sourceLabel?: string;
}

const DEFAULT_MAX_CHARS = 8000;

export class OutputShaper {
  readonly store: OriginalStore;
  /** 旁路仓（装配一致性检查与取回工具注册共用同一实例）。 */
  readonly vault?: OutputVault;
  private readonly maxChars: number;
  private readonly rules: readonly FilterRule[];

  constructor(options: OutputShaperOptions = {}) {
    /* loop79: maxChars NaN/0/negative produced nonsense truncation
       ("showing -5 of 11 chars") or none at all. */
    this.maxChars = typeof options.maxChars === "number" && Number.isFinite(options.maxChars) && options.maxChars > 0
      ? Math.floor(options.maxChars) : DEFAULT_MAX_CHARS;
    /* loop79: an invalid drop-pattern threw on every shape() call;
       compile at construction so bad config fails loudly once.
       maxRepeat 0/NaN collapsed everything to a marker line. */
    this.rules = (options.rules ?? DEFAULT_FILTER_RULES).map((rule) => {
      if (rule.kind === "drop-lines-matching") {
        try { new RegExp(rule.pattern); } catch {
          throw new TypeError(`output filter rule "${rule.name}" has an invalid pattern`);
        }
        return rule;
      }
      if (rule.kind === "collapse-repeats") {
        const m = rule.maxRepeat;
        return { ...rule, maxRepeat: typeof m === "number" && Number.isFinite(m) && m >= 1 ? Math.floor(m) : 3 };
      }
      return rule;
    });
    this.store = options.store ?? new OriginalStore();
    if (options.vault) this.vault = options.vault;
  }

  private applyFilters(raw: string): { text: string; report: FilterReport; changed: boolean } {
    const originalLines = raw === "" ? 0 : raw.split("\n").length;
    let lines = raw === "" ? [] : raw.split("\n");
    const hits: FilterHit[] = [];
    let changed = false;
    for (const rule of this.rules) {
      if (rule.kind === "strip-ansi") {
        let affected = 0;
        lines = lines.map((line) => {
          const cleaned = line.replace(ANSI_PATTERN, "");
          if (cleaned !== line) affected++;
          return cleaned;
        });
        if (affected) {
          hits.push({ rule: rule.name, affectedLines: affected });
          changed = true;
        }
      } else if (rule.kind === "collapse-repeats") {
        const maxRepeat = rule.maxRepeat ?? 3;
        const out: string[] = [];
        let affected = 0;
        let i = 0;
        while (i < lines.length) {
          let j = i + 1;
          while (j < lines.length && lines[j] === lines[i]) j++;
          const runLength = j - i;
          if (runLength > maxRepeat) {
            for (let k = 0; k < maxRepeat; k++) out.push(lines[i]!);
            out.push(`… (${runLength - maxRepeat} identical lines collapsed)`);
            affected += runLength - maxRepeat;
          } else {
            for (let k = i; k < j; k++) out.push(lines[k]!);
          }
          i = j;
        }
        if (affected) {
          hits.push({ rule: rule.name, affectedLines: affected });
          changed = true;
        }
        lines = out;
      } else if (rule.kind === "drop-lines-matching") {
        const pattern = new RegExp(rule.pattern);
        const before = lines.length;
        lines = lines.filter((line) => !pattern.test(line));
        const affected = before - lines.length;
        if (affected) {
          hits.push({ rule: rule.name, affectedLines: affected });
          changed = true;
        }
      }
    }
    return {
      text: lines.join("\n"),
      report: { hits, originalLines, filteredLines: lines.length },
      changed,
    };
  }

  /**
   * 整形一则原始输出。filterable=false 时跳过过滤（文件内容等保真面），
   * 只做空输出与截断纪律；命令类输出走 filterable=true。
   *
   * 旁路（W2-15）：装配注入 vault 且调用方给出 ingest 上下文时，feed
   * 文本超 maxChars 改走旁路——全文入 vault、进上下文的只有头部预览
   * ＋引用块。bypassEligible=false（取回工具自身）永不旁路，超限仍走
   * 现行硬截断（防 ref 套 ref 的不变量，与单回上限无关恒成立）。
   */
  shape(
    raw: string,
    options: { filterable?: boolean; bypassEligible?: boolean; ingest?: ShapeIngest } = {},
  ): ShapedOutput {
    const totalChars = raw.length;
    let text = raw;
    let filterReport: FilterReport | undefined;
    let filtered = false;
    if (options.filterable) {
      // SA 迁移批二（M-26）：命令类输出进整形前先过密钥形状脱敏
      // （模型 feed 不带明文密钥）；原文仍由 OriginalStore 保真
      // 保存——取原文走已入账的 ToolOriginalRequested 审计面，
      // 对位 SA「owner 保真、其余过表」的查看者分级。
      /* ESC survives CONTROL79 so the ANSI rule can still match;
         leftover ESC/control is stripped after filtering. */
      const redacted = redactSecrets(raw).replace(/\r\n?/g, "\n").replace(CONTROL79, "");
      const result0 = this.applyFilters(redacted);
      const cleaned79 = result0.text.replace(/\u001b/g, "").replace(CONTROL79, "");
      const result = cleaned79 === result0.text ? result0
        : { ...result0, text: cleaned79, changed: true };
      text = result.text;
      filterReport = result.report;
      filtered = result.changed || redacted !== raw;
    }
    const needsOriginal = filtered || text.length > this.maxChars;
    const originalRef = needsOriginal ? this.store.put(raw) : undefined;
    let truncated = false;
    let bypassRef: string | undefined;
    let bypass: ShapedOutput["bypass"];
    if (
      this.vault &&
      options.ingest &&
      options.bypassEligible !== false &&
      text.length > this.maxChars
    ) {
      const feedText = text;
      const totalLines = feedText === "" ? 0 : feedText.split("\n").length;
      const put = this.vault.put(feedText, {
        tool: options.ingest.tool,
        callId: options.ingest.callId,
        sessionId: options.ingest.sessionId,
        ...(options.ingest.botId ? { botId: options.ingest.botId } : {}),
        ...(options.ingest.untrusted ? { untrusted: true } : {}),
        ...(options.ingest.sourceLabel ? { sourceLabel: options.ingest.sourceLabel } : {}),
      });
      bypassRef = put.ref;
      const preview = sliceSafe79(feedText, BYPASS_PREVIEW_CHARS);
      text =
        preview +
        `\n[output bypassed: full output (${feedText.length} chars, ${totalLines} lines) stored as ${put.ref}; retrieve with output_search (find lines) or output_read (read line ranges)]`;
      truncated = true;
      bypass = {
        totalChars: feedText.length,
        totalLines,
        previewChars: preview.length,
        savedTokens: Math.max(0, estimateTextTokens(feedText) - estimateTextTokens(text)),
        evicted: put.evicted,
      };
    } else if (text.length > this.maxChars) {
      truncated = true;
      /* loop79: the denominator was the pre-filter raw length, so
         the notice misstated how much of the shown text existed. */
      const shown = sliceSafe79(text, this.maxChars);
      text =
        shown +
        `\n[output truncated: showing ${shown.length} of ${text.length} chars; full output stored as ${originalRef}]`;
    }
    const empty = text.length === 0;
    if (empty) {
      /* loop79: non-empty output filtered to nothing read as
         "(no output)" — indistinguishable from a silent command. */
      text = totalChars > 0 && filtered
        ? "(output was empty after filtering)"
        : EMPTY_OUTPUT_NOTICE;
    }
    const shaped: ShapedOutput = { text, empty, truncated, filtered, totalChars };
    if (originalRef !== undefined) shaped.originalRef = originalRef;
    if (filterReport !== undefined) shaped.filterReport = filterReport;
    if (bypassRef !== undefined) shaped.bypassRef = bypassRef;
    if (bypass !== undefined) shaped.bypass = bypass;
    return shaped;
  }
}
