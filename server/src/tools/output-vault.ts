// 工具输出旁路仓（T-84 第二波批十五，W2-15；设计正本
// goals/agent/hidden_files/t84-wave2-batch15-output-bypass-design-
// 2026-11-19.md §三 R-2/R-4，协议 §28）：大工具输出的 feed 版全文落
// 本地盘、按行可检索回溯，进上下文的只剩预览＋内容寻址引用。
// 形态借 context-mode（ELv2）的「大输出落本地、只取片段」思想，
// 索引与检索全部自研实现，不含其代码。
//
// 纪律钉死：
// - 存的是 feed 版（整形过滤后）再过一遍 redactSecrets 的文本——
//   落盘/取回面不高于今日直入上下文面；raw 原文仍走 OriginalStore
//   审计面，两仓正交。
// - ref＝out-<sha256(存储文本) 前 16 hex>，内容寻址、跨重启稳定；
//   资格永不由 ref 本身决定，只认条目 meta（sessions＋botId 双查），
//   跨 bot 同文本另立条目（索引键含 bot 维度），去重只在同 bot 内。
// - 读路径前置序：存在性 → readCheck（W2-20 暴露清单校验点，本批
//   预留、缺省不注入＝恒通过，装配回填不改本文件）→ 作用域 → 内容。
// - 容量 FIFO 淘汰（500 条／64MB）：被淘汰 ref 与从未存在分码
//   （output-evicted vs output-not-found）；墓碑只在进程内，重启后
//   退化为 not-found（如实登记的边界）。

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { redactSecrets } from "../kernel/redact.js";
import type { ActorRef } from "../kernel/events.js";

export const OUTPUT_VAULT_MAX_ENTRIES = 500;
export const OUTPUT_VAULT_MAX_BYTES = 64 * 1024 * 1024;
/** meta.sessions 上限：超限丢最旧（产出会话集合只是资格账，不是历史）。 */
export const OUTPUT_VAULT_MAX_SESSIONS = 64;

export interface OutputVaultMeta {
  ref: string;
  tool: string;
  callId: string;
  createdAt: number;
  chars: number;
  lines: number;
  botId?: string;
  sessions: string[];
  untrusted: boolean;
  sourceLabel?: string;
  /** 存储文本经 redactSecrets 时是否被改动（落盘面严于呈现面的账）。 */
  redacted: boolean;
}

export interface OutputVaultEntry {
  meta: OutputVaultMeta;
  text: string;
  lines: string[];
}

export interface OutputReadCheckInfo {
  ref: string;
  mode: "search" | "read";
  sessionId: string;
  actor?: ActorRef;
}

/**
 * W2-20 暴露清单校验点（预留）：返回非 undefined 即拒绝（先于作用域
 * 与任何内容返回）；缺省不注入＝恒通过——W2-20 未落地前的真实状态。
 */
export type OutputReadCheck = (
  info: OutputReadCheckInfo,
) => { code: string; reason: string } | undefined;

export interface OutputVaultOptions {
  dir: string;
  maxEntries?: number;
  maxBytes?: number;
  readCheck?: OutputReadCheck;
}

export interface OutputVaultPutInput {
  tool: string;
  callId: string;
  sessionId: string;
  botId?: string;
  untrusted?: boolean;
  sourceLabel?: string;
}

export type OutputAccess =
  | { kind: "ok"; entry: OutputVaultEntry }
  | { kind: "denied"; code: string; reason: string }
  | { kind: "missing"; code: "output-not-found" | "output-evicted" | "output-revoked" }; /* loop78 */

interface IndexedEntry {
  entry: OutputVaultEntry;
  fileName: string;
  bytes: number;
}

function refOf(text: string): string {
  return `out-${createHash("sha256").update(text).digest("hex").slice(0, 16)}`;
}

function botSuffix(botId: string): string {
  return createHash("sha256").update(botId).digest("hex").slice(0, 8);
}

export class OutputVault {
  private readonly dir: string;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly readCheck: OutputReadCheck | undefined;
  /** 索引键＝`${botId ?? ""}|${ref}`——资格按 bot 分区，去重只在同 bot 内。 */
  private readonly index = new Map<string, IndexedEntry>();
  private readonly tombstones = new Set<string>();
  private readonly revoked78 = new Set<string>(); /* loop78 revoke != evict */
  private totalBytes = 0;

  constructor(options: OutputVaultOptions) {
    this.dir = options.dir;
    /* loop78: 0/negative/NaN caps evicted everything or nothing. */
    this.maxEntries = Number.isFinite(options.maxEntries) && (options.maxEntries as number) >= 1
      ? Math.trunc(options.maxEntries as number) : OUTPUT_VAULT_MAX_ENTRIES;
    this.maxBytes = Number.isFinite(options.maxBytes) && (options.maxBytes as number) >= 1
      ? Math.trunc(options.maxBytes as number) : OUTPUT_VAULT_MAX_BYTES;
    this.readCheck = options.readCheck;
    mkdirSync(this.dir, { recursive: true });
    for (const name of readdirSync(this.dir)) {
      if (!name.endsWith(".json")) continue;
      /* loop78: a crash between persist's tmp write and rename left
         ".tmp-*.json" behind and the next boot died parsing it. */
      if (name.startsWith(".tmp-")) continue;
      const raw = readFileSync(join(this.dir, name), "utf8");
      let parsed: { meta: OutputVaultMeta; text: string };
      try {
        parsed = JSON.parse(raw) as { meta: OutputVaultMeta; text: string };
        /* loop78: shape-checked — a malformed entry used to crash
           boot with an untyped TypeError or poison access(). */
        if (!parsed || typeof parsed.text !== "string" || !parsed.meta
          || typeof parsed.meta.ref !== "string" || !Array.isArray(parsed.meta.sessions)
          || !parsed.meta.sessions.every((x) => typeof x === "string"))
          throw new Error("shape");
      } catch {
        // 坏条目响亮抛错（与名册类 fail-closed 同纪律）：宁可装配期
        // 暴露，也不许静默丢掉用户可回溯的输出。
        throw new Error(`OutputVault: corrupt entry file "${name}" in ${this.dir}`);
      }
      const entry: OutputVaultEntry = {
        meta: parsed.meta,
        text: parsed.text,
        lines: parsed.text === "" ? [] : parsed.text.split("\n"),
      };
      const bytes = Buffer.byteLength(raw, "utf8");
      const key78 = this.keyOf(parsed.meta.botId, parsed.meta.ref);
      const prior78 = this.index.get(key78);
      /* loop78: duplicate files for one key double-counted bytes
         and the older copy could win by readdir order. */
      if (prior78 && (prior78.entry.meta.createdAt ?? 0) >= (parsed.meta.createdAt ?? 0)) continue;
      if (prior78) this.totalBytes -= prior78.bytes;
      this.index.set(key78, { entry, fileName: name, bytes });
      this.totalBytes += bytes;
    }
  }

  private keyOf(botId: string | undefined, ref: string): string {
    return `${botId ?? ""}|${ref}`;
  }

  private persist(indexed: IndexedEntry): void {
    const tmp = join(this.dir, `.tmp-${indexed.fileName}`);
    writeFileSync(tmp, JSON.stringify({ meta: indexed.entry.meta, text: indexed.entry.text }), "utf8");
    renameSync(tmp, join(this.dir, indexed.fileName));
    indexed.bytes = Buffer.byteLength(
      JSON.stringify({ meta: indexed.entry.meta, text: indexed.entry.text }),
      "utf8",
    );
  }

  /**
   * 存入一则 feed 版全文。返回规范 ref 与本次触发的淘汰条数。
   * 同 bot 同文本＝同条目：只并入产出会话（资格账），不重复落盘正文。
   */
  put(feedText: string, input: OutputVaultPutInput): { ref: string; evicted: number } {
    const stored = redactSecrets(feedText);
    const ref = refOf(stored);
    const key = this.keyOf(input.botId, ref);
    const existing = this.index.get(key);
    if (existing) {
      const sessions = existing.entry.meta.sessions;
      if (!sessions.includes(input.sessionId)) {
        sessions.push(input.sessionId);
        while (sessions.length > OUTPUT_VAULT_MAX_SESSIONS) sessions.shift();
        const before = existing.bytes;
        this.persist(existing);
        this.totalBytes += existing.bytes - before;
      }
      return { ref, evicted: 0 };
    }
    const meta: OutputVaultMeta = {
      ref,
      tool: input.tool,
      callId: input.callId,
      createdAt: Date.now(),
      chars: stored.length,
      lines: stored === "" ? 0 : stored.split("\n").length,
      ...(input.botId ? { botId: input.botId } : {}),
      sessions: [input.sessionId],
      untrusted: input.untrusted ?? false,
      ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}),
      redacted: stored !== feedText,
    };
    const fileName = input.botId ? `${ref}-${botSuffix(input.botId)}.json` : `${ref}.json`;
    const indexed: IndexedEntry = {
      entry: { meta, text: stored, lines: stored === "" ? [] : stored.split("\n") },
      fileName,
      bytes: 0,
    };
    this.persist(indexed);
    this.index.set(key, indexed);
    this.totalBytes += indexed.bytes;
    this.tombstones.delete(key);
    this.revoked78.delete(key);
    return { ref, evicted: this.evictOverflow(key) };
  }

  /* loopcont47 P0: PostToolUse deny must also revoke vault access.
     The full text was put() during shaping, before the hook verdict;
     removing this session from the qualification list (and deleting
     the entry when no session remains) closes output_read retrieval
     of a withheld result. Other sessions that legitimately produced
     the same text keep their own qualification. */
  revokeSession47(ref: string, sessionId: string, botId?: string): boolean {
    const keys = botId ? [this.keyOf(botId, ref)]
      : [...this.index.keys()].filter((k) => k.endsWith(`|${ref}`));
    let hit = false;
    for (const key of keys) {
      const indexed = this.index.get(key);
      if (!indexed) continue;
      const sessions = indexed.entry.meta.sessions;
      const at = sessions.indexOf(sessionId);
      if (at < 0) continue;
      hit = true;
      sessions.splice(at, 1);
      if (!sessions.length) {
        this.index.delete(key);
        this.totalBytes -= indexed.bytes;
        this.revoked78.add(key); /* loop78: withheld, not capacity-evicted */
        try { rmSync(join(this.dir, indexed.fileName)); } catch { /* index is truth */ }
      } else {
        const before = indexed.bytes;
        this.persist(indexed);
        this.totalBytes += indexed.bytes - before;
      }
    }
    return hit;
  }

  private evictOverflow(protectKey78?: string): number {
    let evicted = 0;
    while (this.index.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      let oldestKey: string | undefined;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [key, indexed] of this.index) {
        /* loop78: a single entry larger than the byte cap evicted
           ITSELF — put() handed back a ref that was already dead.
           The just-stored entry is never the victim; older entries
           go first and the cap may be exceeded by that one entry. */
        if (key === protectKey78) continue;
        if (indexed.entry.meta.createdAt < oldestAt) {
          oldestAt = indexed.entry.meta.createdAt;
          oldestKey = key;
        }
      }
      if (oldestKey === undefined) break;
      const victim = this.index.get(oldestKey)!;
      this.index.delete(oldestKey);
      this.totalBytes -= victim.bytes;
      this.tombstones.add(oldestKey);
      try {
        rmSync(join(this.dir, victim.fileName));
      } catch {
        // 文件已不在盘上：索引为准，淘汰事实不变。
      }
      evicted++;
    }
    return evicted;
  }

  /**
   * 取回前置序的唯一入口：存在性 → readCheck → 作用域。
   * 内容本身不经此返回加工——包裹/整形由调用方（取回工具）负责。
   */
  access(
    ref: string,
    mode: "search" | "read",
    context: { sessionId: string; actor?: ActorRef },
  ): OutputAccess {
    const candidates = [...this.index.entries()].filter(([, v]) => v.entry.meta.ref === ref);
    if (candidates.length === 0) {
      if ([...this.revoked78].some((k) => k.endsWith(`|${ref}`)))
        return { kind: "missing", code: "output-revoked" }; /* loop78 */
      const evicted = [...this.tombstones].some((k) => k.endsWith(`|${ref}`));
      return { kind: "missing", code: evicted ? "output-evicted" : "output-not-found" };
    }
    if (this.readCheck) {
      const verdict = this.readCheck({
        ref,
        mode,
        sessionId: context.sessionId,
        ...(context.actor ? { actor: context.actor } : {}),
      });
      if (verdict) return { kind: "denied", code: verdict.code, reason: verdict.reason };
    }
    const actorBot = context.actor?.botId;
    /* loop78: fail closed — an actor with no botId could read any
       bot's entry from a shared session id. Legacy bot-less entries
       stay readable in their producing session. */
    const inScope = (meta: OutputVaultMeta): boolean =>
      meta.sessions.includes(context.sessionId) &&
      (meta.botId === undefined || meta.botId === actorBot);
    const scoped = candidates.find(([, v]) => inScope(v.entry.meta));
    if (!scoped) {
      return {
        kind: "denied",
        code: "output-scope",
        reason: `output ${ref} was not produced in this session (retrieval is limited to the producing session)`,
      };
    }
    return { kind: "ok", entry: scoped[1].entry };
  }

  /** 行检索：全部词元都是行内子串（不分大小写）才算命中（AND 语义）。 */
  searchLines(
    entry: OutputVaultEntry,
    query: string,
    contextLines: number,
  ): { lineNo: number; from: number; to: number }[] {
    /* loop93: width-fold both sides — "ABC" never matched a stored
       full-width "ＡＢＣ" line and vice versa. */
    const fold93 = (v: string): string => v.normalize("NFKC").toLowerCase();
    const terms = query.split(/\s+/).filter((t) => t.length > 0).map(fold93);
    if (terms.length === 0) return [];
    contextLines = Number.isFinite(contextLines)
      ? Math.max(0, Math.min(5, Math.trunc(contextLines))) : 0; /* loop78 */
    const hits: { lineNo: number; from: number; to: number }[] = [];
    const total = entry.lines.length;
    for (let i = 0; i < total; i++) {
      const lower = fold93(entry.lines[i]!); /* loop93 */
      if (terms.every((t) => lower.includes(t))) {
        hits.push({
          lineNo: i + 1,
          from: Math.max(1, i + 1 - contextLines),
          to: Math.min(total, i + 1 + contextLines),
        });
      }
    }
    return hits;
  }

  status(): { entries: number; totalBytes: number } {
    return { entries: this.index.size, totalBytes: this.totalBytes };
  }

  /** 目录（装配/测试观察用）。 */
  get directory(): string {
    return this.dir;
  }

  hasFile(ref: string): boolean {
    return existsSync(join(this.dir, `${ref}.json`));
  }
}
