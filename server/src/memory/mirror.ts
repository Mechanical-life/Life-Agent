// 跨宿主记忆镜像（T-84 第二波批二十二，W2-22）：记忆的 Markdown
// 投影面——memsearch 形态（MIT 参考、借形态不搬代码，见设计 §二）：
// MEMORY.md 放记忆块、facts.md 放事实、memory/YYYY-MM-DD.md 放每
// 日笔记、tombstones.md 放墓碑。一致性靠三方哈希账钉层收敛：治理
// 真源恒是 SQLite 库，镜像是可编辑投影；账本记每条在上次同步时双
// 方一致的内容哈希，同步按 R-SYNC 分类表裁决（设计 §三定死）：
// 只有 MD 变→拉入、只有库变→推出、两边都变→事实走分类器/块进冲
// 突清单、MD 删行≠删除、库侧删除胜出（带大批删除熔断）。
// 本模块只含纯函数：格式渲染/解析、内容哈希、分类计划。落库与
// 写文件在 MemoryService.syncMirror（治理路径全走既有面）。
import { sha256Hex } from "../runtime/sha256-hex.js"; /* D143 */
import { trimLowerCase } from "../runtime/trim-lower-case.js"; /* D195 */
import { objectKeyCount } from "../runtime/object-key-count.js"; /* D206 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { dateParse } from "../runtime/date-parse.js"; /* D215 */
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { trimEnd } from "../runtime/trim-end.js"; /* D274 */
import { factKeyPart, factTripleHash } from "./store.js";
import { noteTextHash, type MemoryPackFact } from "./pack.js";
import type { MemoryBlock, MemoryFact, MemoryTombstone } from "./types.js";

export const MIRROR_FORMAT_VERSION = 1;

/* —— 内容哈希（钉层口径，设计 §3.2） —— */

export function mirrorFactHash(subject: string, predicate: string, object: string): string {
  return sha256Hex(`${subject}\n${predicate}\n${object}`); /* D183 */
}

export function mirrorBlockHash(value: string): string {
  return sha256Hex(value); /* D143: body in runtime/sha256-hex.ts */
}

/* —— 账本 —— */

export interface MirrorLedger {
  version: 1;
  botId: string;
  updatedAt: number;
  facts: Record<string, string>;
  blocks: Record<string, string>;
  notes: Record<string, string>;
  /** 已删事实的三元组哈希标记：随库中墓碑行存续（R-SYNC-13）。 */
  deletedFacts: Record<string, true>;
}

export function emptyMirrorLedger(botId: string): MirrorLedger {
  return { version: 1, botId, updatedAt: 0, facts: {}, blocks: {}, notes: {}, deletedFacts: {} };
}

export function parseMirrorLedger(input: unknown, botId: string): MirrorLedger | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  if (raw.version !== MIRROR_FORMAT_VERSION || raw.botId !== botId) return null;
  const strMap = (value: unknown): Record<string, string> => {
    const out: Record<string, string> = {};
    if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (typeof v === "string") out[k] = v;
      }
    }
    return out;
  };
  const deleted: Record<string, true> = {};
  if (raw.deletedFacts && typeof raw.deletedFacts === "object") {
    for (const k of Object.keys(raw.deletedFacts as Record<string, unknown>)) deleted[k] = true;
  }
  return {
    version: 1,
    botId,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
    facts: strMap(raw.facts),
    blocks: strMap(raw.blocks),
    notes: strMap(raw.notes),
    deletedFacts: deleted,
  };
}

/* —— MD 模型（解析产物） —— */

export interface MdFact {
  id: string | null;
  subject: string;
  predicate: string;
  object: string;
  meta: MemoryPackFact | null;
  section: "current" | "history";
  /** 文本行三元组可解析（不可解析时内容哈希无从谈起，只按 id 归属）。 */
  parseOk: boolean;
  raw: string;
}

export interface MdBlock {
  label: string;
  value: string;
  meta: { description: string; charLimit: number; resident: boolean } | null;
}

export interface MdNote {
  id: string | null;
  text: string;
  createdAt: number | null;
  scope: string | null;
}

export interface MdTombstone {
  categoryKey: string;
  keyHash: string;
  deletedAt: number;
}

export interface MirrorMdModel {
  blocks: MdBlock[];
  /** MEMORY.md 首个块段之前的自由文本（外来内容，原样保留）。 */
  blocksPreamble: string;
  facts: MdFact[];
  /** facts.md 里无法归属的行（原样保留到 ## Unfiled）。 */
  factsForeign: string[];
  notes: MdNote[];
  tombstones: MdTombstone[];
}

export function emptyMdModel(): MirrorMdModel {
  return { blocks: [], blocksPreamble: "", facts: [], factsForeign: [], notes: [], tombstones: [] };
}

/* —— 渲染 —— */

const FACT_META_PREFIX = "<!-- botwork:fact ";
const NOTE_META_PREFIX = "<!-- botwork:note ";
const BLOCK_META_PREFIX = "<!-- botwork:block ";

function metaComment(prefix: string, value: unknown): string {
  return `${prefix}${JSON.stringify(value)} -->`;
}

function parseMetaComment<T>(line: string, prefix: string): T | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith(prefix) || !trimmed.endsWith("-->")) return null;
  try {
    return JSON.parse(trimmed.slice(prefix.length, -3).trim()) as T;
  } catch {
    return null;
  }
}

/** 块值转义：以 "## " 开头的行前缀反斜杠（防被误切为新段），解析时还原。 */
function escapeBlockValue(value: string): string {
  return value
    .split("\n")
    .map((line) => (line.startsWith("## ") || line.startsWith("\\## ") ? `\\${line}` : line))
    .join("\n");
}

function unescapeBlockValue(value: string): string {
  return value
    .split("\n")
    .map((line) => (line.startsWith("\\## ") ? line.slice(1) : line))
    .join("\n");
}

export function renderMemoryMd(blocks: readonly MemoryBlock[], preamble = ""): string {
  const lines: string[] = ["# Memory blocks", ""];
  if (preamble.trim()) lines.push(trimEnd(preamble), "");
  const sorted = [...blocks].sort((a, b) => a.label.localeCompare(b.label));
  for (const block of sorted) {
    lines.push(`## ${block.label}`);
    lines.push(
      metaComment(BLOCK_META_PREFIX, {
        label: block.label,
        description: block.description,
        charLimit: block.limit,
        resident: block.resident,
        updatedAt: block.updatedAt,
      }),
    );
    lines.push(escapeBlockValue(block.value));
    lines.push("");
  }
  return lines.join("\n");
}

export function factLineOf(subject: string, predicate: string, object: string): string {
  return `- **${subject}** · ${predicate} · **${object}**`;
}

export function renderFactsMd(
  facts: readonly MemoryFact[],
  packFactOf: (fact: MemoryFact) => MemoryPackFact,
  foreign: readonly string[] = [],
): string {
  const current = facts.filter((f) => f.validTo === null);
  const history = facts.filter((f) => f.validTo !== null);
  const byKey = (a: MemoryFact, b: MemoryFact) =>
    `${a.subject}\n${a.predicate}\n${a.object}`.localeCompare(`${b.subject}\n${b.predicate}\n${b.object}`);
  const lines: string[] = ["# Facts", "", "## Current", ""];
  for (const fact of [...current].sort(byKey)) {
    lines.push(factLineOf(fact.subject, fact.predicate, fact.object));
    lines.push(metaComment(FACT_META_PREFIX, packFactOf(fact)));
  }
  lines.push("", "## History", "");
  for (const fact of [...history].sort((a, b) => a.validFrom - b.validFrom)) {
    lines.push(factLineOf(fact.subject, fact.predicate, fact.object));
    lines.push(metaComment(FACT_META_PREFIX, packFactOf(fact)));
  }
  if (foreign.length) {
    lines.push("", "## Unfiled", "", ...foreign);
  }
  lines.push("");
  return lines.join("\n");
}

/** 笔记按 createdAt 的 UTC 日分组（memsearch 日记形态）。 */
export function noteDayOf(createdAt: number): string {
  return isoFromMs(createdAt).slice(0, 10);
}

export function renderNotesDayMd(notes: readonly { id: string; text: string; createdAt: number; scope: string }[]): string {
  const day = notes.length ? noteDayOf(notes[0]!.createdAt) : "";
  const lines: string[] = [`# ${day}`, ""];
  for (const note of [...notes].sort((a, b) => a.createdAt - b.createdAt)) {
    lines.push(note.text.trim());
    lines.push(metaComment(NOTE_META_PREFIX, { id: note.id, createdAt: note.createdAt, scope: note.scope }));
    lines.push("");
  }
  return lines.join("\n");
}

export function renderTombstonesMd(tombstones: readonly MemoryTombstone[]): string {
  const lines: string[] = ["# Tombstones", ""];
  for (const t of [...tombstones].sort((a, b) => a.deletedAt - b.deletedAt)) {
    lines.push(`- ${t.categoryKey} · ${t.keyHash} · ${isoFromMs(t.deletedAt)}`);
  }
  lines.push("");
  return lines.join("\n");
}

/* —— 解析 —— */

export function parseMemoryMd(text: string): { blocks: MdBlock[]; preamble: string } {
  const blocks: MdBlock[] = [];
  const preambleLines: string[] = [];
  let current: { label: string; meta: MdBlock["meta"]; body: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    blocks.push({
      label: current.label,
      value: unescapeBlockValue(current.body.join("\n").replace(/\n+$/, "")),
      meta: current.meta,
    });
    current = null;
  };
  for (const line of text.split("\n")) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) {
      flush();
      current = { label: heading[1]!.trim(), meta: null, body: [] };
      continue;
    }
    if (!current) {
      if (!line.startsWith("# ")) preambleLines.push(line);
      continue;
    }
    if (current.body.length === 0 && current.meta === null) {
      const meta = parseMetaComment<{ description?: unknown; charLimit?: unknown; resident?: unknown }>(
        line,
        BLOCK_META_PREFIX,
      );
      if (meta) {
        current.meta = {
          description: typeof meta.description === "string" ? meta.description : "",
          charLimit: typeof meta.charLimit === "number" ? meta.charLimit : 2000,
          resident: meta.resident === true,
        };
        continue;
      }
    }
    current.body.push(line);
  }
  flush();
  return { blocks, preamble: preambleLines.join("\n").trim() };
}

const FACT_LINE_RE = /^- \*\*(.+?)\*\* · (.+?) · \*\*(.+?)\*\*\s*$/;

export function parseFactsMd(text: string): { facts: MdFact[]; foreign: string[] } {
  const facts: MdFact[] = [];
  const foreign: string[] = [];
  let section: "current" | "history" = "current";
  let pending: MdFact | null = null;
  const flushPending = () => {
    if (pending) facts.push(pending);
    pending = null;
  };
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) {
      flushPending();
      const name = trimLowerCase(line.slice(3));
      if (name === "history") section = "history";
      else if (name === "current") section = "current";
      continue;
    }
    if (line.startsWith("# ")) continue;
    const meta = parseMetaComment<MemoryPackFact>(line, FACT_META_PREFIX);
    if (meta && pending) {
      pending.meta = meta;
      pending.id = typeof meta.id === "string" ? meta.id : null;
      flushPending();
      continue;
    }
    if (line.startsWith("- ")) {
      flushPending();
      const match = FACT_LINE_RE.exec(line);
      if (match) {
        pending = {
          id: null,
          subject: match[1]!,
          predicate: match[2]!,
          object: match[3]!,
          meta: null,
          section,
          parseOk: true,
          raw: line,
        };
      } else {
        foreign.push(line);
      }
      continue;
    }
    if (line.trim()) {
      flushPending();
      foreign.push(line);
    }
  }
  flushPending();
  return { facts, foreign };
}

export function parseNotesMd(text: string): MdNote[] {
  // 归属规则（可判定）：元数据注释描述它正上方整块文本（内部空
  // 行属正文——渲染往返无损的第一位）；文件尾最后一个注释之后
  // 的无注释区是手写区，按空行分段、每段一条新笔记候选（mem-
  // search 日记的手写形态）。全文无注释时整份按段落切分。
  const notes: MdNote[] = [];
  let buffer: string[] = [];
  const pushBound = (meta: { id?: unknown; createdAt?: unknown; scope?: unknown }) => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (!body) return;
    notes.push({
      id: typeof meta.id === "string" ? meta.id : null,
      text: body,
      createdAt: typeof meta.createdAt === "number" ? meta.createdAt : null,
      scope: typeof meta.scope === "string" ? meta.scope : null,
    });
  };
  for (const line of text.split("\n")) {
    if (line.startsWith("# ")) continue;
    const meta = parseMetaComment<{ id?: unknown; createdAt?: unknown; scope?: unknown }>(line, NOTE_META_PREFIX);
    if (meta) {
      pushBound(meta);
      continue;
    }
    buffer.push(line);
  }
  const tail = buffer.join("\n").trim();
  if (tail) {
    for (const p of tail.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) {
      notes.push({ id: null, text: p, createdAt: null, scope: null });
    }
  }
  return notes;
}

export function parseTombstonesMd(text: string): MdTombstone[] {
  const out: MdTombstone[] = [];
  for (const line of text.split("\n")) {
    const match = /^- (.+?) · ([0-9a-f]{64}) · (\S+)\s*$/.exec(line);
    if (!match) continue;
    const deletedAt = dateParse(match[3]!);
    if (!Number.isFinite(deletedAt)) continue;
    out.push({ categoryKey: match[1]!, keyHash: match[2]!, deletedAt });
  }
  return out;
}

/* —— 同步分类（R-SYNC 纯计划） —— */

export interface MirrorDbModel {
  facts: readonly MemoryFact[];
  blocks: readonly MemoryBlock[];
  notes: readonly { id: string; text: string; createdAt: number; scope: string }[];
  tombstones: readonly MemoryTombstone[];
}

export interface MirrorPlan {
  /** R-SYNC-1b：MD 单方改当前事实值（键不变）→ reconcile manual 路。 */
  factEdits: { dbFact: MemoryFact; md: MdFact }[];
  /** 走 W2-21 分类器的事实（新增/键变/双方都改/未知 id）。 */
  factClassifier: { md: MdFact; reason: "new" | "key-changed" | "both-changed" | "unknown-id" }[];
  /** 块拉入（改值或新建）；existing=null 为新建。 */
  blockPulls: { md: MdBlock; existing: MemoryBlock | null }[];
  blockConflicts: string[];
  /** 笔记拉入（全新段落或改过的文本——笔记不可变，改即新）。 */
  notePulls: MdNote[];
  tombstoneMerges: MdTombstone[];
  historyEditsIgnored: number;
  mdDeletionsIgnored: number;
  dbDeletionsPropagated: number;
  metadataRepairs: number;
  foreignPreserved: number;
  /** 无法解析又无法归属的事实行原文（渲染时原样回填）。 */
  preserveFactLines: string[];
  guard: { deletions: number; ledgerItems: number; tripped: boolean };
}

function key2Of(subject: string, predicate: string): string {
  return `${factKeyPart(subject)}${factKeyPart(predicate)}`;
}

export function planMirrorSync(db: MirrorDbModel, md: MirrorMdModel, ledger: MirrorLedger): MirrorPlan {
  const plan: MirrorPlan = {
    factEdits: [],
    factClassifier: [],
    blockPulls: [],
    blockConflicts: [],
    notePulls: [],
    tombstoneMerges: [],
    historyEditsIgnored: 0,
    mdDeletionsIgnored: 0,
    dbDeletionsPropagated: 0,
    metadataRepairs: 0,
    foreignPreserved: md.factsForeign.length + (md.blocksPreamble ? 1 : 0),
    preserveFactLines: [],
    guard: { deletions: 0, ledgerItems: 0, tripped: false },
  };

  /* —— 事实 —— */
  const dbFactsById = newMap(db.facts.map((f) => [f.id, f]));
  const mdFactsById = new Map<string, MdFact>();
  for (const entry of md.facts) {
    if (entry.id) mdFactsById.set(entry.id, entry);
  }
  const mdHashOf = (entry: MdFact): string | null =>
    entry.parseOk ? mirrorFactHash(entry.subject, entry.predicate, entry.object) : null;

  for (const fact of db.facts) {
    const dbHash = mirrorFactHash(fact.subject, fact.predicate, fact.object);
    const base = ledger.facts[fact.id];
    const entry = mdFactsById.get(fact.id);
    if (!entry) {
      if (base !== undefined) plan.mdDeletionsIgnored += 1;
      continue;
    }
    const mdHash = mdHashOf(entry);
    if (fact.validTo !== null) {
      // 历史不可变（R-SYNC-6）：MD 改了历史行只计数、不拉入。
      if (mdHash !== null && mdHash !== dbHash) plan.historyEditsIgnored += 1;
      continue;
    }
    if (mdHash === null) continue; // 行不可解析：以库为准，渲染修复
    if (entry.meta && (
      entry.meta.lifecycle !== fact.lifecycle ||
      entry.meta.validFrom !== fact.validFrom ||
      entry.meta.scope !== fact.scope
    )) {
      plan.metadataRepairs += 1;
    }
    if (mdHash === dbHash) continue;
    if (base !== undefined && dbHash === base) {
      // 只有 MD 变了。但键上有争议（任一当前条 contested）时不许
      // 走 manual 直通：manual 更新会取代全部现任并自动结案，等
      // 于镜像替主人静默裁决——降级走分类器开账（收尾复核 DS-2
      // 采纳；不变量：镜像永不静默收敛一场争议）。
      const keyContested = db.facts.some(
        (other) =>
          other.validTo === null &&
          other.contested &&
          key2Of(other.subject, other.predicate) === key2Of(fact.subject, fact.predicate),
      );
      if (keyContested) {
        plan.factClassifier.push({ md: entry, reason: "both-changed" });
      } else if (key2Of(entry.subject, entry.predicate) === key2Of(fact.subject, fact.predicate)) {
        plan.factEdits.push({ dbFact: fact, md: entry });
      } else {
        plan.factClassifier.push({ md: entry, reason: "key-changed" });
      }
      continue;
    }
    if (base !== undefined && mdHash === base) continue; // 只有库变了→推出
    plan.factClassifier.push({ md: entry, reason: "both-changed" });
  }
  for (const entry of md.facts) {
    if (entry.id && dbFactsById.has(entry.id)) continue;
    if (entry.id && ledger.facts[entry.id] !== undefined) {
      // 账本有、库无＝库侧删除胜出（R-SYNC-8）
      plan.dbDeletionsPropagated += 1;
      continue;
    }
    if (!entry.parseOk) {
      plan.foreignPreserved += 1;
      plan.preserveFactLines.push(entry.raw);
      continue;
    }
    plan.factClassifier.push({ md: entry, reason: entry.id ? "unknown-id" : "new" });
  }

  /* —— 记忆块 —— */
  const dbBlocksByLabel = newMap(db.blocks.map((b) => [b.label, b]));
  const mdBlocksByLabel = newMap(md.blocks.map((b) => [b.label, b]));
  for (const block of db.blocks) {
    const dbHash = mirrorBlockHash(block.value);
    const base = ledger.blocks[block.label];
    const entry = mdBlocksByLabel.get(block.label);
    if (!entry) {
      if (base !== undefined) plan.mdDeletionsIgnored += 1;
      continue;
    }
    const mdHash = mirrorBlockHash(entry.value);
    if (entry.meta && (
      entry.meta.description !== block.description ||
      entry.meta.charLimit !== block.limit ||
      entry.meta.resident !== block.resident
    )) {
      plan.metadataRepairs += 1;
    }
    if (mdHash === dbHash) continue;
    if (base !== undefined && dbHash === base) {
      plan.blockPulls.push({ md: entry, existing: block });
      continue;
    }
    if (base !== undefined && mdHash === base) continue; // 只有库变了
    plan.blockConflicts.push(block.label); // 双方都改/无基线分歧：不覆盖
  }
  for (const entry of md.blocks) {
    if (dbBlocksByLabel.has(entry.label)) continue;
    if (ledger.blocks[entry.label] !== undefined) {
      plan.dbDeletionsPropagated += 1;
      continue;
    }
    plan.blockPulls.push({ md: entry, existing: null });
  }

  /* —— 笔记 —— */
  const dbNotesById = newMap(db.notes.map((n) => [n.id, n]));
  const mdNoteIds = new Set<string>();
  for (const note of md.notes) {
    if (note.id) mdNoteIds.add(note.id);
    const existing = note.id ? dbNotesById.get(note.id) : undefined;
    if (!existing) {
      if (note.id && ledger.notes[note.id] !== undefined) {
        plan.dbDeletionsPropagated += 1;
        continue;
      }
      plan.notePulls.push(note);
      continue;
    }
    if (noteTextHash(note.text) !== noteTextHash(existing.text)) {
      // 笔记不可变：改过的文本按新笔记拉入（R-SYNC-11），原件不动。
      plan.notePulls.push({ ...note, id: null });
    }
  }
  for (const note of db.notes) {
    if (!mdNoteIds.has(note.id) && ledger.notes[note.id] !== undefined) {
      plan.mdDeletionsIgnored += 1;
    }
  }

  /* —— 墓碑：只并入（R-SYNC-13） —— */
  const dbTombstoneHashes = new Set(db.tombstones.map((t) => t.keyHash));
  for (const t of md.tombstones) {
    if (!dbTombstoneHashes.has(t.keyHash)) plan.tombstoneMerges.push(t);
  }

  /* —— 大批删除熔断（R-SYNC-8） —— */
  const ledgerItems =
    objectKeyCount(ledger.facts) + objectKeyCount(ledger.blocks) + objectKeyCount(ledger.notes);
  plan.guard = {
    deletions: plan.dbDeletionsPropagated,
    ledgerItems,
    // 熔断线（设计轮＋复核轮两轮裁定的折中）：下限 5 防小账本误
    // 熔断（3 条删 2 不触发），又不让中等账本（8 条全删）溜过。
    tripped: plan.dbDeletionsPropagated > Math.max(5, Math.floor(ledgerItems / 2)),
  };
  return plan;
}

/** 收敛后账本：按库真值重建（GC 天然成立，R-SYNC-9/13）。 */
export function buildLedgerFromDb(botId: string, db: MirrorDbModel, now: number): MirrorLedger {
  const ledger = emptyMirrorLedger(botId);
  ledger.updatedAt = now;
  for (const fact of db.facts) {
    ledger.facts[fact.id] = mirrorFactHash(fact.subject, fact.predicate, fact.object);
  }
  for (const block of db.blocks) ledger.blocks[block.label] = mirrorBlockHash(block.value);
  for (const note of db.notes) ledger.notes[note.id] = noteTextHash(note.text);
  const liveTriples = new Set(
    db.facts.filter((f) => f.validTo === null).map((f) => factTripleHash(f.subject, f.predicate, f.object)),
  );
  for (const t of db.tombstones) {
    if (!liveTriples.has(t.keyHash)) ledger.deletedFacts[t.keyHash] = true;
  }
  return ledger;
}
