// 记忆存储（批 8）：node:sqlite 单库文件（Node 内置、零新运行时依赖）。
// 纪律：
// - 隔离（T-8-01）：每条 SQL 都带 bot_id 谓词，API 无「全 bot」查询口。
// - 删除口径（T-84 批一改版）：事实行缺省只改时态列（valid_to/
//   superseded_by）；**物理删除仅经管理面真删级联**（deleteFactCascade：
//   单事务删行＋派生索引＋悬空引用＋冲突账摘除，并写无内容墓碑），
//   向量块删除仍属索引卫生（派生索引，非真源）。
// - schema 带版本号（PRAGMA user_version）：迁移在事务内逐步执行，
//   失败回滚且版本不前进；高于已知的版本响亮抛错、拒绝硬跑（T-8-08）。
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { openSqliteStore } from "../runtime/sqlite-store.js"; /* D94 */
import type {
  ChunkLocator,
  ConflictRecord,
  ConsolidationEntry,
  ConsolidationRun,
  FactLifecycle,
  FactSearchOptions,
  MemoryBlock,
  MemoryChunk,
  MemoryDocumentRecord,
  MemoryEvidenceRef,
  MemoryFact,
  MemorySource,
  MemoryTombstone,
} from "./types.js";

export const MEMORY_SCHEMA_VERSION = 7;

export class MemoryStoreError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "MemoryStoreError";
    this.code = code;
  }
}

/** subject/predicate 的对账键规范化（大小写/空白不敏感）。 */
export function factKeyPart(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

/** 事实三元组哈希（T-84 批一）：墓碑与复活抑制的比对键——
 * sha256(subjectKey|predicateKey|objectKey)，只入哈希、永不存原文。 */
export function factTripleHash(subject: string, predicate: string, object: string): string {
  return createHash("sha256")
    .update(`${factKeyPart(subject)}|${factKeyPart(predicate)}|${factKeyPart(object)}`)
    .digest("hex");
}

const MIGRATIONS: readonly { version: number; up: (db: DatabaseSync) => void }[] = [
  {
    version: 1,
    up: (db) => {
      db.exec(`
        CREATE TABLE blocks (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL,
          label TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          value TEXT NOT NULL DEFAULT '',
          char_limit INTEGER NOT NULL,
          resident INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          UNIQUE(bot_id, label)
        );
        CREATE TABLE facts (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL,
          subject TEXT NOT NULL,
          predicate TEXT NOT NULL,
          object TEXT NOT NULL,
          subject_key TEXT NOT NULL,
          predicate_key TEXT NOT NULL,
          valid_from INTEGER NOT NULL,
          valid_to INTEGER,
          superseded_by TEXT,
          invalidated_reason TEXT,
          source TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX facts_bot_current ON facts(bot_id, valid_to);
        CREATE INDEX facts_bot_key ON facts(bot_id, subject_key, predicate_key);
        CREATE TABLE chunks (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          ref_id TEXT,
          text TEXT NOT NULL,
          model TEXT NOT NULL,
          dim INTEGER NOT NULL,
          embedding BLOB,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX chunks_bot ON chunks(bot_id);
        CREATE INDEX chunks_fact ON chunks(bot_id, ref_id);
      `);
    },
  },
  {
    version: 2,
    up: (db) => {
      // 合并溯源列：胜出条记录被合并进来的事实 id 列表（JSON）。
      db.exec(`ALTER TABLE facts ADD COLUMN merged_from TEXT NOT NULL DEFAULT '[]'`);
    },
  },
  {
    version: 3,
    up: (db) => {
      // 批 9（记忆准入/生命周期/冲突账本/分型衰减）：
      // facts 加生命周期与证据面列＋认知轴失效时刻（K-42）＋访问统计；
      // chunks 加访问统计（笔记衰减/强化读它）；新表 conflicts（冲突账本）。
      db.exec(`
        ALTER TABLE facts ADD COLUMN lifecycle TEXT NOT NULL DEFAULT 'tentative';
        ALTER TABLE facts ADD COLUMN evidence_count INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE facts ADD COLUMN assertion_count INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE facts ADD COLUMN contested INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE facts ADD COLUMN deprecation_reason TEXT;
        ALTER TABLE facts ADD COLUMN expired_at INTEGER;
        ALTER TABLE facts ADD COLUMN last_accessed_at INTEGER;
        ALTER TABLE facts ADD COLUMN last_asserted_at INTEGER;
        ALTER TABLE facts ADD COLUMN scope TEXT NOT NULL DEFAULT 'general';
        ALTER TABLE chunks ADD COLUMN last_accessed_at INTEGER;
        ALTER TABLE chunks ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE conflicts (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL,
          fact_ids TEXT NOT NULL,
          subject_key TEXT NOT NULL,
          predicate_key TEXT NOT NULL,
          detected_by TEXT NOT NULL,
          tier INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'open',
          resolution TEXT,
          created_at INTEGER NOT NULL,
          resolved_at INTEGER,
          resolved_by TEXT
        );
        CREATE INDEX conflicts_bot_status ON conflicts(bot_id, status, created_at);
      `);
      // 存量回填（JS 侧解析 source，避免依赖 SQLite JSON1 函数集）：
      // 生命周期按来源信任类（manual/seed→confirmed，其余 tentative）；
      // 证据量同口径（manual/seed 1、其余 0，规格 §1.5）；
      // 认知轴失效时刻先以现实轴 valid_to 近似（存量无更细记录）；
      // 最近断言时刻以创建时刻起步。
      const rows = db
        .prepare("SELECT id, source, valid_to, created_at FROM facts")
        .all() as unknown as { id: string; source: string; valid_to: number | null; created_at: number }[];
      const update = db.prepare(
        "UPDATE facts SET lifecycle = ?, evidence_count = ?, expired_at = ?, last_asserted_at = ? WHERE id = ?",
      );
      for (const row of rows) {
        let kind = "";
        try {
          kind = (JSON.parse(row.source) as MemorySource).kind ?? "";
        } catch {
          kind = "";
        }
        const trusted = kind === "manual" || kind === "seed";
        update.run(
          trusted ? "confirmed" : "tentative",
          trusted ? 1 : 0,
          row.valid_to,
          row.created_at,
          row.id,
        );
      }
    },
  },
  {
    version: 4,
    up: (db) => {
      // T-84 批一（记忆管理面真删）：墓碑表——真删后唯一的库内留痕，
      // 只存时间＋类别＋三元组哈希＋操作者类型，零原文（裁决口径）。
      db.exec(`
        CREATE TABLE tombstones (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL,
          fact_id TEXT NOT NULL,
          category_key TEXT NOT NULL,
          key_hash TEXT NOT NULL,
          actor_kind TEXT NOT NULL,
          deleted_at INTEGER NOT NULL
        );
        CREATE INDEX tombstones_bot_time ON tombstones(bot_id, deleted_at);
        CREATE INDEX tombstones_bot_hash ON tombstones(bot_id, key_hash);
      `);
    },
  },
  {
    version: 5,
    up: (db) => {
      // T-84 第二波批八（W2-08 睡眠巩固）：变更单两表——运行账＋
      // 条目账（before/after 库内行快照、回滚状态）。快照是库内
      // 数据、不是事件账；真删级联同事务擦除引用被删事实的条目
      // 快照（见 deleteFactCascade），防内容借回滚复活。
      db.exec(`
        CREATE TABLE consolidation_runs (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL,
          trigger_kind TEXT NOT NULL,
          status TEXT NOT NULL,
          defer_reason TEXT,
          started_at INTEGER NOT NULL,
          finished_at INTEGER,
          counts TEXT NOT NULL DEFAULT '{}',
          model_calls INTEGER NOT NULL DEFAULT 0,
          cost_usd REAL NOT NULL DEFAULT 0,
          model_outcome TEXT NOT NULL DEFAULT 'done',
          cost_note TEXT,
          error TEXT
        );
        CREATE INDEX consolidation_runs_bot ON consolidation_runs(bot_id, started_at);
        CREATE TABLE consolidation_entries (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          bot_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          kind TEXT NOT NULL,
          fact_ids TEXT NOT NULL DEFAULT '[]',
          chunk_ids TEXT,
          conflict_id TEXT,
          ref_entry_id TEXT,
          reason TEXT NOT NULL,
          before_json TEXT,
          after_json TEXT,
          score TEXT,
          rolled_back_at INTEGER,
          rolled_back_by TEXT,
          rollback_blocked TEXT,
          created_at INTEGER NOT NULL,
          UNIQUE(run_id, seq)
        );
        CREATE INDEX consolidation_entries_run ON consolidation_entries(run_id, seq);
        CREATE INDEX consolidation_entries_bot ON consolidation_entries(bot_id, created_at);
      `);
    },
  },
  {
    version: 6,
    up: (db) => {
      // T-84 第二波批十六（W2-16 文档解析入脑）：chunks 补 scope
      // 列（存量回填 'general'——fact/note 块的既有语义）与
      // locator 列（来源定位 JSON，仅 doc 块有，存量为 null）；
      // 新表 documents＝摄入文档登记名册（ready/failed 两态）。
      db.exec(`
        ALTER TABLE chunks ADD COLUMN scope TEXT NOT NULL DEFAULT 'general';
        ALTER TABLE chunks ADD COLUMN locator TEXT;
        CREATE TABLE documents (
          id TEXT PRIMARY KEY,
          bot_id TEXT NOT NULL,
          name TEXT NOT NULL,
          format TEXT NOT NULL,
          engine TEXT NOT NULL DEFAULT '',
          scope TEXT NOT NULL DEFAULT 'general',
          pages INTEGER NOT NULL DEFAULT 0,
          chunk_count INTEGER NOT NULL DEFAULT 0,
          total_chars INTEGER NOT NULL DEFAULT 0,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          source_upload_id TEXT,
          status TEXT NOT NULL,
          error TEXT,
          warnings TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL
        );
        CREATE INDEX documents_bot ON documents(bot_id, created_at);
      `);
    },
  },
  {
    // Phase 4: knowledge-base document expiry (null = no expiry).
    version: 7,
    up: (db) => {
      const cols = db.prepare("PRAGMA table_info(documents)").all() as unknown as { name: string }[];
      if (cols.length && !cols.some((c) => c.name === "expires_at")) {
        db.exec("ALTER TABLE documents ADD COLUMN expires_at INTEGER");
      }
    },
  },
];

interface FactRow {
  id: string;
  bot_id: string;
  subject: string;
  predicate: string;
  object: string;
  valid_from: number;
  valid_to: number | null;
  superseded_by: string | null;
  invalidated_reason: string | null;
  merged_from: string;
  source: string;
  created_at: number;
  lifecycle: string;
  evidence_count: number;
  assertion_count: number;
  contested: number;
  deprecation_reason: string | null;
  expired_at: number | null;
  last_accessed_at: number | null;
  last_asserted_at: number | null;
  scope: string;
}

interface BlockRow {
  id: string;
  bot_id: string;
  label: string;
  description: string;
  value: string;
  char_limit: number;
  resident: number;
  created_at: number;
  updated_at: number;
}

interface ChunkRow {
  id: string;
  bot_id: string;
  kind: string;
  ref_id: string | null;
  text: string;
  model: string;
  dim: number;
  embedding: Uint8Array | null;
  created_at: number;
  last_accessed_at: number | null;
  access_count: number;
  scope: string;
  locator: string | null;
}

interface DocumentRow {
  id: string;
  bot_id: string;
  name: string;
  format: string;
  engine: string;
  scope: string;
  pages: number;
  chunk_count: number;
  total_chars: number;
  size_bytes: number;
  source_upload_id: string | null;
  status: string;
  error: string | null;
  warnings: string;
  created_at: number;
  expires_at: number | null;
}

interface ConflictRow {
  id: string;
  bot_id: string;
  fact_ids: string;
  subject_key: string;
  predicate_key: string;
  detected_by: string;
  tier: number;
  status: string;
  resolution: string | null;
  created_at: number;
  resolved_at: number | null;
  resolved_by: string | null;
}

interface TombstoneRow {
  id: string;
  bot_id: string;
  fact_id: string;
  category_key: string;
  key_hash: string;
  actor_kind: string;
  deleted_at: number;
}

function toFact(row: FactRow): MemoryFact {
  return {
    id: row.id,
    botId: row.bot_id,
    subject: row.subject,
    predicate: row.predicate,
    object: row.object,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    supersededBy: row.superseded_by,
    invalidatedReason: row.invalidated_reason,
    mergedFrom: JSON.parse(row.merged_from) as string[],
    source: JSON.parse(row.source) as MemorySource,
    createdAt: row.created_at,
    lifecycle: row.lifecycle as FactLifecycle,
    evidenceCount: row.evidence_count,
    assertionCount: row.assertion_count,
    contested: row.contested === 1,
    deprecationReason: row.deprecation_reason,
    expiredAt: row.expired_at,
    lastAccessedAt: row.last_accessed_at,
    lastAssertedAt: row.last_asserted_at,
    scope: row.scope,
  };
}

function toConflict(row: ConflictRow): ConflictRecord {
  return {
    id: row.id,
    botId: row.bot_id,
    factIds: JSON.parse(row.fact_ids) as string[],
    subjectKey: row.subject_key,
    predicateKey: row.predicate_key,
    detectedBy: row.detected_by as ConflictRecord["detectedBy"],
    tier: row.tier as ConflictRecord["tier"],
    status: row.status as ConflictRecord["status"],
    resolution: row.resolution,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    resolvedBy: row.resolved_by,
  };
}

function toTombstone(row: TombstoneRow): MemoryTombstone {
  return {
    id: row.id,
    botId: row.bot_id,
    factId: row.fact_id,
    categoryKey: row.category_key,
    keyHash: row.key_hash,
    actorKind: row.actor_kind,
    deletedAt: row.deleted_at,
  };
}

interface ConsolidationRunRow {
  id: string;
  bot_id: string;
  trigger_kind: string;
  status: string;
  defer_reason: string | null;
  started_at: number;
  finished_at: number | null;
  counts: string;
  model_calls: number;
  cost_usd: number;
  model_outcome: string;
  cost_note: string | null;
  error: string | null;
}

interface ConsolidationEntryRow {
  id: string;
  run_id: string;
  bot_id: string;
  seq: number;
  kind: string;
  fact_ids: string;
  chunk_ids: string | null;
  conflict_id: string | null;
  ref_entry_id: string | null;
  reason: string;
  before_json: string | null;
  after_json: string | null;
  score: string | null;
  rolled_back_at: number | null;
  rolled_back_by: string | null;
  rollback_blocked: string | null;
  created_at: number;
}

function toConsolidationRun(row: ConsolidationRunRow): ConsolidationRun {
  return {
    id: row.id,
    botId: row.bot_id,
    trigger: row.trigger_kind as ConsolidationRun["trigger"],
    status: row.status as ConsolidationRun["status"],
    ...(row.defer_reason ? { deferReason: row.defer_reason as NonNullable<ConsolidationRun["deferReason"]> } : {}),
    startedAt: row.started_at,
    ...(row.finished_at !== null ? { finishedAt: row.finished_at } : {}),
    counts: JSON.parse(row.counts) as ConsolidationRun["counts"],
    modelCalls: row.model_calls,
    costUsd: row.cost_usd,
    modelOutcome: row.model_outcome as ConsolidationRun["modelOutcome"],
    ...(row.cost_note ? { costNote: row.cost_note } : {}),
    ...(row.error ? { error: row.error } : {}),
  };
}

function toConsolidationEntry(row: ConsolidationEntryRow): ConsolidationEntry {
  return {
    id: row.id,
    runId: row.run_id,
    botId: row.bot_id,
    seq: row.seq,
    kind: row.kind as ConsolidationEntry["kind"],
    factIds: JSON.parse(row.fact_ids) as string[],
    ...(row.chunk_ids ? { chunkIds: JSON.parse(row.chunk_ids) as string[] } : {}),
    ...(row.conflict_id ? { conflictId: row.conflict_id } : {}),
    ...(row.ref_entry_id ? { refEntryId: row.ref_entry_id } : {}),
    reason: row.reason,
    before: row.before_json === null ? null : (JSON.parse(row.before_json) as unknown),
    after: row.after_json === null ? null : (JSON.parse(row.after_json) as unknown),
    ...(row.score ? { score: JSON.parse(row.score) as NonNullable<ConsolidationEntry["score"]> } : {}),
    ...(row.rolled_back_at !== null ? { rolledBackAt: row.rolled_back_at } : {}),
    ...(row.rolled_back_by ? { rolledBackBy: row.rolled_back_by } : {}),
    ...(row.rollback_blocked ? { rollbackBlocked: row.rollback_blocked as NonNullable<ConsolidationEntry["rollbackBlocked"]> } : {}),
    createdAt: row.created_at,
  };
}

function toBlock(row: BlockRow): MemoryBlock {
  return {
    id: row.id,
    botId: row.bot_id,
    label: row.label,
    description: row.description,
    value: row.value,
    limit: row.char_limit,
    resident: row.resident === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toChunk(row: ChunkRow): MemoryChunk {
  let locator: ChunkLocator | null = null;
  if (row.locator) {
    try {
      locator = JSON.parse(row.locator) as ChunkLocator;
    } catch {
      locator = null;
    }
  }
  return {
    id: row.id,
    botId: row.bot_id,
    kind: row.kind as "fact" | "note" | "doc",
    refId: row.ref_id,
    text: row.text,
    model: row.model,
    dim: row.dim,
    createdAt: row.created_at,
    lastAccessedAt: row.last_accessed_at,
    accessCount: row.access_count,
    scope: row.scope ?? "general",
    locator,
  };
}

function toDocument(row: DocumentRow): MemoryDocumentRecord {
  let warnings: string[] = [];
  try {
    const parsed = JSON.parse(row.warnings) as unknown;
    if (Array.isArray(parsed)) warnings = parsed.filter((item): item is string => typeof item === "string");
  } catch {
    warnings = [];
  }
  return {
    id: row.id,
    botId: row.bot_id,
    name: row.name,
    format: row.format,
    engine: row.engine,
    scope: row.scope,
    pages: row.pages,
    chunkCount: row.chunk_count,
    totalChars: row.total_chars,
    sizeBytes: row.size_bytes,
    sourceUploadId: row.source_upload_id,
    status: row.status === "failed" ? "failed" : "ready",
    error: row.error,
    warnings,
    createdAt: row.created_at,
    expiresAt: row.expires_at ?? null,
  };
}

export function embeddingToBlob(vec: Float32Array): Buffer {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

export function blobToEmbedding(blob: Uint8Array): Float32Array {
  const copy = new ArrayBuffer(blob.byteLength);
  new Uint8Array(copy).set(blob);
  return new Float32Array(copy);
}

export class MemoryStore {
  private readonly db: DatabaseSync;
  readonly schemaVersion: number;

  constructor(dir: string) {
    const opened = openSqliteStore({
      dir, file: "memory.db", label: "memory",
      schemaVersion: MEMORY_SCHEMA_VERSION, migrations: MIGRATIONS,
      makeError: (code, message) => new MemoryStoreError(code, message),
    });
    this.db = opened.db;
    this.schemaVersion = opened.schemaVersion;
  }

  close(): void {
    this.db.close();
  }

  /* —— 块 —— */

  getBlock(botId: string, label: string): MemoryBlock | undefined {
    const row = this.db
      .prepare("SELECT * FROM blocks WHERE bot_id = ? AND label = ?")
      .get(botId, label) as BlockRow | undefined;
    return row ? toBlock(row) : undefined;
  }

  listBlocks(botId: string): MemoryBlock[] {
    const rows = this.db
      .prepare("SELECT * FROM blocks WHERE bot_id = ? ORDER BY created_at, label")
      .all(botId) as unknown as BlockRow[];
    return rows.map(toBlock);
  }

  insertBlock(block: MemoryBlock): void {
    this.db
      .prepare(
        `INSERT INTO blocks (id, bot_id, label, description, value, char_limit, resident, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        block.id,
        block.botId,
        block.label,
        block.description,
        block.value,
        block.limit,
        block.resident ? 1 : 0,
        block.createdAt,
        block.updatedAt,
      );
  }

  updateBlockValue(botId: string, label: string, value: string, updatedAt: number): void {
    this.db
      .prepare("UPDATE blocks SET value = ?, updated_at = ? WHERE bot_id = ? AND label = ?")
      .run(value, updatedAt, botId, label);
  }

  /* —— 事实 —— */

  insertFact(fact: MemoryFact): void {
    this.db
      .prepare(
        `INSERT INTO facts (id, bot_id, subject, predicate, object, subject_key, predicate_key,
           valid_from, valid_to, superseded_by, invalidated_reason, merged_from, source, created_at,
           lifecycle, evidence_count, assertion_count, contested, deprecation_reason, expired_at,
           last_accessed_at, last_asserted_at, scope)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        fact.id,
        fact.botId,
        fact.subject,
        fact.predicate,
        fact.object,
        factKeyPart(fact.subject),
        factKeyPart(fact.predicate),
        fact.validFrom,
        fact.validTo,
        fact.supersededBy,
        fact.invalidatedReason,
        JSON.stringify(fact.mergedFrom),
        JSON.stringify(fact.source),
        fact.createdAt,
        fact.lifecycle,
        fact.evidenceCount,
        fact.assertionCount,
        fact.contested ? 1 : 0,
        fact.deprecationReason,
        fact.expiredAt,
        fact.lastAccessedAt,
        fact.lastAssertedAt,
        fact.scope,
      );
  }

  getFact(botId: string, id: string): MemoryFact | undefined {
    const row = this.db
      .prepare("SELECT * FROM facts WHERE bot_id = ? AND id = ?")
      .get(botId, id) as FactRow | undefined;
    return row ? toFact(row) : undefined;
  }

  /** 含历史的全部事实（溯源/整合面；按 created_at 序）。 */
  allFacts(botId: string): MemoryFact[] {
    const rows = this.db
      .prepare("SELECT * FROM facts WHERE bot_id = ? ORDER BY created_at, id")
      .all(botId) as unknown as FactRow[];
    return rows.map(toFact);
  }

  currentFacts(botId: string): MemoryFact[] {
    const rows = this.db
      .prepare("SELECT * FROM facts WHERE bot_id = ? AND valid_to IS NULL ORDER BY created_at, id")
      .all(botId) as unknown as FactRow[];
    return rows.map(toFact);
  }

  /** 时点回溯：at 时刻为真的集合（valid_from <= at < valid_to）。 */
  factsAt(botId: string, at: number): MemoryFact[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM facts WHERE bot_id = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to > ?)
         ORDER BY created_at, id`,
      )
      .all(botId, at, at) as unknown as FactRow[];
    return rows.map(toFact);
  }

  /** 同键（subject+predicate 规范化）的当前事实（对账冲突判定面）。 */
  findCurrentByKey(botId: string, subject: string, predicate: string): MemoryFact[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM facts WHERE bot_id = ? AND subject_key = ? AND predicate_key = ? AND valid_to IS NULL
         ORDER BY created_at, id`,
      )
      .all(botId, factKeyPart(subject), factKeyPart(predicate)) as unknown as FactRow[];
    return rows.map(toFact);
  }

  /**
   * 管理面检索（T-84 批一）：关键词/生命周期/作用域/来源过滤＋分页。
   * SQL 只收 bot＋时态两维（与既有查询同口径），其余过滤在 JS 侧做
   * （source 是 JSON 列、不依赖 SQLite JSON1 函数集——v3 迁移同例）；
   * total 为全部过滤后的总数，页切片在过滤之后。
   */
  searchFacts(botId: string, options: FactSearchOptions = {}): { facts: MemoryFact[]; total: number } {
    const currentOnly = options.currentOnly ?? true;
    const rows = this.db
      .prepare(
        currentOnly
          ? "SELECT * FROM facts WHERE bot_id = ? AND valid_to IS NULL ORDER BY created_at, id"
          : "SELECT * FROM facts WHERE bot_id = ? ORDER BY created_at, id",
      )
      .all(botId) as unknown as FactRow[];
    let facts = rows.map(toFact);
    if (options.q?.trim()) {
      const needle = options.q.trim().toLowerCase();
      facts = facts.filter(
        (f) =>
          f.subject.toLowerCase().includes(needle) ||
          f.predicate.toLowerCase().includes(needle) ||
          f.object.toLowerCase().includes(needle),
      );
    }
    if (options.lifecycle) facts = facts.filter((f) => f.lifecycle === options.lifecycle);
    if (options.scope) facts = facts.filter((f) => f.scope === options.scope);
    if (options.sourceKind) facts = facts.filter((f) => f.source.kind === options.sourceKind);
    const total = facts.length;
    const offset = Math.max(0, options.offset ?? 0);
    const limit = options.limit === undefined ? total : Math.max(0, options.limit);
    return { facts: facts.slice(offset, offset + limit), total };
  }

  /** 失效一条事实（置时态列，不删行）。expiredAt＝认知轴失效时刻
   * （K-42：系统处理本次失效的时刻；缺省以 validTo 近似——调用方
   * 有真实处理时刻时应显式传入）。 */
  retireFact(
    botId: string,
    id: string,
    patch: { validTo: number; supersededBy: string | null; reason: string; expiredAt?: number },
  ): void {
    this.db
      .prepare(
        "UPDATE facts SET valid_to = ?, superseded_by = ?, invalidated_reason = ?, expired_at = ? WHERE bot_id = ? AND id = ? AND valid_to IS NULL",
      )
      .run(patch.validTo, patch.supersededBy, patch.reason, patch.expiredAt ?? patch.validTo, botId, id);
  }

  setMergedFrom(botId: string, id: string, mergedFrom: string[]): void {
    this.db
      .prepare("UPDATE facts SET merged_from = ? WHERE bot_id = ? AND id = ?")
      .run(JSON.stringify(mergedFrom), botId, id);
  }

  /** 计数吸收（W2-08 合并）：keeper 吸收被并条的证据/断言计数——
   * 与 duplicate 重述的计数语义一致（同一事实被多次断言）。 */
  absorbFactCounts(botId: string, id: string, evidence: number, assertions: number): void {
    this.db
      .prepare(
        "UPDATE facts SET evidence_count = evidence_count + ?, assertion_count = assertion_count + ? WHERE bot_id = ? AND id = ?",
      )
      .run(evidence, assertions, botId, id);
  }

  /** 快照恢复（W2-08 回滚专用原语）：把一行事实全列覆写为给定
   * 快照。只许回滚路径调用——调用方（服务层）已做 after 快照漂移
   * 校验与墓碑校验，本原语不自作主张。 */
  restoreFactSnapshot(botId: string, fact: MemoryFact): void {
    this.db
      .prepare(
        `UPDATE facts SET subject = ?, predicate = ?, object = ?, valid_from = ?, valid_to = ?,
           superseded_by = ?, invalidated_reason = ?, merged_from = ?, source = ?, lifecycle = ?,
           evidence_count = ?, assertion_count = ?, contested = ?, deprecation_reason = ?,
           expired_at = ?, last_accessed_at = ?, last_asserted_at = ?, scope = ?
         WHERE bot_id = ? AND id = ?`,
      )
      .run(
        fact.subject,
        fact.predicate,
        fact.object,
        fact.validFrom,
        fact.validTo,
        fact.supersededBy,
        fact.invalidatedReason,
        JSON.stringify(fact.mergedFrom),
        JSON.stringify(fact.source),
        fact.lifecycle,
        fact.evidenceCount,
        fact.assertionCount,
        fact.contested ? 1 : 0,
        fact.deprecationReason,
        fact.expiredAt,
        fact.lastAccessedAt,
        fact.lastAssertedAt,
        fact.scope,
        botId,
        fact.id,
      );
  }

  /* —— 批 9：生命周期/证据/访问面（小步更新，只改点名列） —— */

  /** 同值重述入账（分诊档 1）：证据 +1（另加新证据引用条数）、
   * 断言 +1、最近断言时刻刷新、新证据引用与重述者会话并入 source（去重）。 */
  recordDuplicate(
    botId: string,
    id: string,
    at: number,
    newEvidence: readonly MemoryEvidenceRef[],
    attestedBySessionId?: string,
  ): MemoryFact | undefined {
    const fact = this.getFact(botId, id);
    if (!fact) return undefined;
    const known = new Set((fact.source.evidence ?? []).map((e) => e.ref));
    const fresh = newEvidence.filter((e) => !known.has(e.ref));
    let source: MemorySource = fresh.length
      ? { ...fact.source, evidence: [...(fact.source.evidence ?? []), ...fresh] }
      : fact.source;
    if (
      attestedBySessionId &&
      attestedBySessionId !== fact.source.sessionId &&
      !(source.alsoAttestedBy ?? []).includes(attestedBySessionId)
    ) {
      source = { ...source, alsoAttestedBy: [...(source.alsoAttestedBy ?? []), attestedBySessionId] };
    }
    this.db
      .prepare(
        `UPDATE facts SET evidence_count = evidence_count + ?, assertion_count = assertion_count + 1,
           last_asserted_at = ?, source = ? WHERE bot_id = ? AND id = ?`,
      )
      .run(1 + fresh.length, at, JSON.stringify(source), botId, id);
    return this.getFact(botId, id);
  }

  /** 生命周期迁移：只动 lifecycle（与 deprecation_reason，当给出时）。 */
  setLifecycle(
    botId: string,
    id: string,
    lifecycle: FactLifecycle,
    deprecationReason?: string | null,
  ): void {
    if (deprecationReason !== undefined) {
      this.db
        .prepare("UPDATE facts SET lifecycle = ?, deprecation_reason = ? WHERE bot_id = ? AND id = ?")
        .run(lifecycle, deprecationReason, botId, id);
    } else {
      this.db
        .prepare("UPDATE facts SET lifecycle = ? WHERE bot_id = ? AND id = ?")
        .run(lifecycle, botId, id);
    }
  }

  setContested(botId: string, ids: readonly string[], contested: boolean): void {
    const stmt = this.db.prepare("UPDATE facts SET contested = ? WHERE bot_id = ? AND id = ?");
    for (const id of ids) stmt.run(contested ? 1 : 0, botId, id);
  }

  /** 访问强化（事实）：被召回命中即刷新最近访问时刻（衰减读它）。 */
  touchFacts(botId: string, ids: readonly string[], at: number): void {
    const stmt = this.db.prepare("UPDATE facts SET last_accessed_at = ? WHERE bot_id = ? AND id = ?");
    for (const id of ids) stmt.run(at, botId, id);
  }

  /** 访问强化（向量块/笔记）：刷新最近访问时刻并累计次数。 */
  touchChunks(botId: string, ids: readonly string[], at: number): void {
    const stmt = this.db.prepare(
      "UPDATE chunks SET last_accessed_at = ?, access_count = access_count + 1 WHERE bot_id = ? AND id = ?",
    );
    for (const id of ids) stmt.run(at, botId, id);
  }

  /* —— 批 9：冲突账本 —— */

  insertConflict(record: ConflictRecord): void {
    this.db
      .prepare(
        `INSERT INTO conflicts (id, bot_id, fact_ids, subject_key, predicate_key, detected_by,
           tier, status, resolution, created_at, resolved_at, resolved_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.botId,
        JSON.stringify(record.factIds),
        record.subjectKey,
        record.predicateKey,
        record.detectedBy,
        record.tier,
        record.status,
        record.resolution,
        record.createdAt,
        record.resolvedAt,
        record.resolvedBy,
      );
  }

  getConflict(botId: string, id: string): ConflictRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM conflicts WHERE bot_id = ? AND id = ?")
      .get(botId, id) as ConflictRow | undefined;
    return row ? toConflict(row) : undefined;
  }

  /** 账本查询：created_at 最老优先（人裁队列的老化保底靠这个序）。 */
  listConflicts(botId: string, status?: string): ConflictRecord[] {
    const rows = (
      status
        ? this.db
            .prepare("SELECT * FROM conflicts WHERE bot_id = ? AND status = ? ORDER BY created_at, id")
            .all(botId, status)
        : this.db.prepare("SELECT * FROM conflicts WHERE bot_id = ? ORDER BY created_at, id").all(botId)
    ) as unknown as ConflictRow[];
    return rows.map(toConflict);
  }

  /** 同键既有 open 账（新涉事方并入它，不重复开账）。 */
  findOpenConflictByKey(botId: string, subjectKey: string, predicateKey: string): ConflictRecord | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM conflicts WHERE bot_id = ? AND subject_key = ? AND predicate_key = ?
           AND status = 'open' ORDER BY created_at, id LIMIT 1`,
      )
      .get(botId, subjectKey, predicateKey) as ConflictRow | undefined;
    return row ? toConflict(row) : undefined;
  }

  /** 牵连某事实的 open 账（晋级硬门/打分读它）。 */
  openConflictsForFact(botId: string, factId: string): ConflictRecord[] {
    return this.listConflicts(botId, "open").filter((c) => c.factIds.includes(factId));
  }

  updateConflict(
    botId: string,
    id: string,
    patch: {
      factIds?: string[];
      status?: ConflictRecord["status"];
      resolution?: string | null;
      resolvedAt?: number | null;
      resolvedBy?: string | null;
    },
  ): void {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.factIds !== undefined) {
      sets.push("fact_ids = ?");
      values.push(JSON.stringify(patch.factIds));
    }
    if (patch.status !== undefined) {
      sets.push("status = ?");
      values.push(patch.status);
    }
    if (patch.resolution !== undefined) {
      sets.push("resolution = ?");
      values.push(patch.resolution);
    }
    if (patch.resolvedAt !== undefined) {
      sets.push("resolved_at = ?");
      values.push(patch.resolvedAt);
    }
    if (patch.resolvedBy !== undefined) {
      sets.push("resolved_by = ?");
      values.push(patch.resolvedBy);
    }
    if (!sets.length) return;
    this.db
      .prepare(`UPDATE conflicts SET ${sets.join(", ")} WHERE bot_id = ? AND id = ?`)
      .run(...(values as never[]), botId, id);
  }

  /* —— T-84 批一：墓碑与真删级联 —— */

  /** 墓碑列表（管理面「已删记录」：新删在前）。 */
  listTombstones(botId: string, limit?: number): MemoryTombstone[] {
    const rows = this.db
      .prepare("SELECT * FROM tombstones WHERE bot_id = ? ORDER BY deleted_at DESC, id")
      .all(botId) as unknown as TombstoneRow[];
    const all = rows.map(toTombstone);
    return limit === undefined ? all : all.slice(0, Math.max(0, limit));
  }

  /**
   * 外来墓碑落账（W2-21 可携带包导入）：把包内墓碑并入本 bot 墓碑
   * 表。同 (key_hash, deleted_at) 已在册 → 返回 false 不重复落
   * （同一删除事件不双记）；actorKind 由调用方给（导入恒 "import"，
   * 与本地真删可区分，裁定 D-3）。factId 仅作对账定位符（包内
   * 来源 id），行在目标端不存在属常态。
   */
  insertTombstoneRecord(
    botId: string,
    record: { id: string; factId: string; categoryKey: string; keyHash: string; actorKind: string; deletedAt: number },
  ): boolean {
    const dupe = this.db
      .prepare("SELECT id FROM tombstones WHERE bot_id = ? AND key_hash = ? AND deleted_at = ? LIMIT 1")
      .get(botId, record.keyHash, record.deletedAt);
    if (dupe) return false;
    this.db
      .prepare(
        "INSERT INTO tombstones (id, bot_id, fact_id, category_key, key_hash, actor_kind, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(record.id, botId, record.factId, record.categoryKey, record.keyHash, record.actorKind, record.deletedAt);
    return true;
  }

  /** 复活抑制查：某三元组哈希在 since 之后是否有墓碑（保留期判定在服务层）。 */
  findTombstoneByHash(botId: string, keyHash: string, since: number): MemoryTombstone | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM tombstones WHERE bot_id = ? AND key_hash = ? AND deleted_at >= ?
         ORDER BY deleted_at DESC LIMIT 1`,
      )
      .get(botId, keyHash, since) as TombstoneRow | undefined;
    return row ? toTombstone(row) : undefined;
  }

  /**
   * 真删级联（管理面唯一物理删除口，单事务）：删派生索引（chunks
   * kind=fact）→清 mergedFrom/supersededBy 悬空引用→冲突账摘除该 id
   * （open 账剩 <2 条自动结案 "party-deleted"、剩余方 contested 按
   * 其余 open 账重算）→写墓碑→删事实行本体。事实不存在返回
   * undefined（不抛错）；事务失败整体回滚、删除不半成。
   */
  deleteFactCascade(
    botId: string,
    factId: string,
    tombstone: { id: string; actorKind: string; deletedAt: number },
  ): { fact: MemoryFact; tombstone: MemoryTombstone } | undefined {
    const fact = this.getFact(botId, factId);
    if (!fact) return undefined;
    const record: MemoryTombstone = {
      id: tombstone.id,
      botId,
      factId,
      categoryKey: factKeyPart(fact.predicate),
      keyHash: factTripleHash(fact.subject, fact.predicate, fact.object),
      actorKind: tombstone.actorKind,
      deletedAt: tombstone.deletedAt,
    };
    this.db.exec("BEGIN");
    try {
      // 派生索引穿透：向量/BM25 同源 chunks 表，同事务删净。
      this.db.prepare("DELETE FROM chunks WHERE bot_id = ? AND ref_id = ?").run(botId, factId);
      // mergedFrom 悬空引用摘除（keeper 行保留、只摘被删 id）。
      for (const other of this.allFacts(botId)) {
        if (other.id !== factId && other.mergedFrom.includes(factId)) {
          this.setMergedFrom(botId, other.id, other.mergedFrom.filter((id) => id !== factId));
        }
      }
      // supersededBy 悬空指针置空（旧行保留退役态；删除权优先于溯源，裁决口径）。
      this.db
        .prepare("UPDATE facts SET superseded_by = NULL WHERE bot_id = ? AND superseded_by = ?")
        .run(botId, factId);
      // 冲突账摘除：open 账 <2 条自动结案；剩余方 contested 按其余 open 账重算。
      const touchedParties = new Set<string>();
      for (const conflict of this.listConflicts(botId)) {
        if (!conflict.factIds.includes(factId)) continue;
        const remaining = conflict.factIds.filter((id) => id !== factId);
        for (const id of remaining) touchedParties.add(id);
        if (conflict.status === "open" && remaining.length < 2) {
          this.updateConflict(botId, conflict.id, {
            factIds: remaining,
            status: "dismissed",
            resolution: "party-deleted",
            resolvedAt: tombstone.deletedAt,
            resolvedBy: "management-delete",
          });
        } else {
          this.updateConflict(botId, conflict.id, { factIds: remaining });
        }
      }
      if (touchedParties.size) {
        const open = this.listConflicts(botId, "open");
        for (const partyId of touchedParties) {
          this.setContested(botId, [partyId], open.some((c) => c.factIds.includes(partyId)));
        }
      }
      // 墓碑（零原文）与事实行删除同事务：删了必有碑、碑在必已删。
      this.db
        .prepare(
          `INSERT INTO tombstones (id, bot_id, fact_id, category_key, key_hash, actor_kind, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(record.id, record.botId, record.factId, record.categoryKey, record.keyHash, record.actorKind, record.deletedAt);
      // 变更单擦除（W2-08，同事务）：引用被删事实的条目快照含原文，
      // 必须随真删一并抹除并标记不可回滚——防内容借回滚复活。
      this.scrubConsolidationEntriesForFact(botId, factId);
      this.db.prepare("DELETE FROM facts WHERE bot_id = ? AND id = ?").run(botId, factId);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return { fact, tombstone: record };
  }

  /* —— W2-08 睡眠巩固变更单（运行账＋条目账） —— */

  insertConsolidationRun(run: ConsolidationRun): void {
    this.db
      .prepare(
        `INSERT INTO consolidation_runs (id, bot_id, trigger_kind, status, defer_reason, started_at,
           finished_at, counts, model_calls, cost_usd, model_outcome, cost_note, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        run.id,
        run.botId,
        run.trigger,
        run.status,
        run.deferReason ?? null,
        run.startedAt,
        run.finishedAt ?? null,
        JSON.stringify(run.counts),
        run.modelCalls,
        run.costUsd,
        run.modelOutcome,
        run.costNote ?? null,
        run.error ?? null,
      );
  }

  updateConsolidationRun(
    botId: string,
    id: string,
    patch: Partial<{
      status: ConsolidationRun["status"];
      finishedAt: number;
      counts: ConsolidationRun["counts"];
      modelCalls: number;
      costUsd: number;
      modelOutcome: ConsolidationRun["modelOutcome"];
      costNote: string;
      error: string;
    }>,
  ): void {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (patch.status !== undefined) { sets.push("status = ?"); values.push(patch.status); }
    if (patch.finishedAt !== undefined) { sets.push("finished_at = ?"); values.push(patch.finishedAt); }
    if (patch.counts !== undefined) { sets.push("counts = ?"); values.push(JSON.stringify(patch.counts)); }
    if (patch.modelCalls !== undefined) { sets.push("model_calls = ?"); values.push(patch.modelCalls); }
    if (patch.costUsd !== undefined) { sets.push("cost_usd = ?"); values.push(patch.costUsd); }
    if (patch.modelOutcome !== undefined) { sets.push("model_outcome = ?"); values.push(patch.modelOutcome); }
    if (patch.costNote !== undefined) { sets.push("cost_note = ?"); values.push(patch.costNote); }
    if (patch.error !== undefined) { sets.push("error = ?"); values.push(patch.error); }
    if (!sets.length) return;
    this.db
      .prepare(`UPDATE consolidation_runs SET ${sets.join(", ")} WHERE bot_id = ? AND id = ?`)
      .run(...(values as never[]), botId, id);
  }

  getConsolidationRun(botId: string, id: string): ConsolidationRun | undefined {
    const row = this.db
      .prepare("SELECT * FROM consolidation_runs WHERE bot_id = ? AND id = ?")
      .get(botId, id) as ConsolidationRunRow | undefined;
    return row ? toConsolidationRun(row) : undefined;
  }

  /** 运行账列表（新→旧）。 */
  listConsolidationRuns(botId: string, limit = 20): ConsolidationRun[] {
    const rows = this.db
      .prepare("SELECT * FROM consolidation_runs WHERE bot_id = ? ORDER BY started_at DESC, id DESC")
      .all(botId) as unknown as ConsolidationRunRow[];
    return rows.slice(0, Math.max(0, limit)).map(toConsolidationRun);
  }

  /** 插入条目：seq 由库内 MAX+1 分配（run 内只进不退，UNIQUE 兜底）。 */
  insertConsolidationEntry(entry: Omit<ConsolidationEntry, "seq">): ConsolidationEntry {
    const row = this.db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM consolidation_entries WHERE run_id = ?")
      .get(entry.runId) as { max_seq: number };
    const seq = row.max_seq + 1;
    this.db
      .prepare(
        `INSERT INTO consolidation_entries (id, run_id, bot_id, seq, kind, fact_ids, chunk_ids,
           conflict_id, ref_entry_id, reason, before_json, after_json, score, rolled_back_at,
           rolled_back_by, rollback_blocked, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.runId,
        entry.botId,
        seq,
        entry.kind,
        JSON.stringify(entry.factIds),
        entry.chunkIds ? JSON.stringify(entry.chunkIds) : null,
        entry.conflictId ?? null,
        entry.refEntryId ?? null,
        entry.reason,
        entry.before === null || entry.before === undefined ? null : JSON.stringify(entry.before),
        entry.after === null || entry.after === undefined ? null : JSON.stringify(entry.after),
        entry.score ? JSON.stringify(entry.score) : null,
        entry.rolledBackAt ?? null,
        entry.rolledBackBy ?? null,
        entry.rollbackBlocked ?? null,
        entry.createdAt,
      );
    return { ...entry, seq };
  }

  getConsolidationEntry(botId: string, id: string): ConsolidationEntry | undefined {
    const row = this.db
      .prepare("SELECT * FROM consolidation_entries WHERE bot_id = ? AND id = ?")
      .get(botId, id) as ConsolidationEntryRow | undefined;
    return row ? toConsolidationEntry(row) : undefined;
  }

  /** 该事实是否已有未决的晋级提议条目（跨轮去重用，W2-08 Fable 复核修正）。 */
  hasLiveConsolidationProposal(botId: string, factId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM consolidation_entries
         WHERE bot_id = ? AND kind = 'promotion-proposed' AND rolled_back_at IS NULL
           AND fact_ids LIKE ?`,
      )
      .get(botId, `%"${factId}"%`) as { n: number };
    return row.n > 0;
  }

  /** 一轮的全部条目（seq 升序＝加工顺序）。 */
  listConsolidationEntries(botId: string, runId: string): ConsolidationEntry[] {
    const rows = this.db
      .prepare("SELECT * FROM consolidation_entries WHERE bot_id = ? AND run_id = ? ORDER BY seq")
      .all(botId, runId) as unknown as ConsolidationEntryRow[];
    return rows.map(toConsolidationEntry);
  }

  markConsolidationEntryRolledBack(botId: string, id: string, at: number, actorTag: string): void {
    this.db
      .prepare("UPDATE consolidation_entries SET rolled_back_at = ?, rolled_back_by = ? WHERE bot_id = ? AND id = ?")
      .run(at, actorTag, botId, id);
  }

  /** 真删擦除（deleteFactCascade 同事务调用）：引用被删事实的条目
   * 快照置空＋标记不可回滚。返回擦除条数。 */
  scrubConsolidationEntriesForFact(botId: string, factId: string): number {
    const result = this.db
      .prepare(
        `UPDATE consolidation_entries SET before_json = NULL, after_json = NULL, rollback_blocked = 'tombstone'
         WHERE bot_id = ? AND fact_ids LIKE ?`,
      )
      .run(botId, `%"${factId}"%`) as { changes?: number };
    return Number(result.changes ?? 0);
  }

  /* —— 向量块（派生索引） —— */

  insertChunk(chunk: MemoryChunk, embedding: Float32Array | null): void {
    this.db
      .prepare(
        `INSERT INTO chunks (id, bot_id, kind, ref_id, text, model, dim, embedding, created_at, scope, locator)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        chunk.id,
        chunk.botId,
        chunk.kind,
        chunk.refId,
        chunk.text,
        chunk.model,
        chunk.dim,
        embedding ? embeddingToBlob(embedding) : null,
        chunk.createdAt,
        chunk.scope ?? "general",
        chunk.locator ? JSON.stringify(chunk.locator) : null,
      );
  }

  /** 快照恢复（W2-08 回滚专用）：按原 id/时刻/访问统计重插一块。
   * id 已存在时抛错（调用方先做漂移校验）。 */
  restoreChunk(chunk: MemoryChunk, embedding: Float32Array | null): void {
    this.db
      .prepare(
        `INSERT INTO chunks (id, bot_id, kind, ref_id, text, model, dim, embedding, created_at,
           last_accessed_at, access_count, scope, locator)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        chunk.id,
        chunk.botId,
        chunk.kind,
        chunk.refId,
        chunk.text,
        chunk.model,
        chunk.dim,
        embedding ? embeddingToBlob(embedding) : null,
        chunk.createdAt,
        chunk.lastAccessedAt ?? null,
        chunk.accessCount ?? 0,
        chunk.scope ?? "general",
        chunk.locator ? JSON.stringify(chunk.locator) : null,
      );
  }

  /** 本 bot 全部向量块（含向量本体，供检索全扫——一期规模口径）。 */
  listChunks(botId: string): {
    chunk: MemoryChunk; embedding: Float32Array | null }[] {
    this.purgeExpiredDocuments(botId);
    const rows = this.db
      .prepare("SELECT * FROM chunks WHERE bot_id = ? ORDER BY created_at, id")
      .all(botId) as unknown as ChunkRow[];
    return rows.map((row) => ({
      chunk: toChunk(row),
      embedding: row.embedding ? blobToEmbedding(row.embedding) : null,
    }));
  }

  /** 笔记块清单（W2-21 导出专用轻量读：只要文本面，不要嵌入）。 */
  listNoteChunks(botId: string): MemoryChunk[] {
    const rows = this.db
      .prepare("SELECT * FROM chunks WHERE bot_id = ? AND kind = 'note' ORDER BY created_at, id")
      .all(botId) as unknown as ChunkRow[];
    return rows.map(toChunk);
  }

  chunksForFact(botId: string, factId: string): MemoryChunk[] {
    const rows = this.db
      .prepare("SELECT * FROM chunks WHERE bot_id = ? AND ref_id = ?")
      .all(botId, factId) as unknown as ChunkRow[];
    return rows.map(toChunk);
  }

  /** 索引卫生专用：删向量块（派生数据，非真源；事实行永不走此口）。 */
  deleteChunk(botId: string, id: string): void {
    this.db.prepare("DELETE FROM chunks WHERE bot_id = ? AND id = ?").run(botId, id);
  }

  /* —— 文档登记（W2-16） —— */

  private insertDocumentRow(doc: MemoryDocumentRecord): void {
    this.db
      .prepare(
        `INSERT INTO documents (id, bot_id, name, format, engine, scope, pages, chunk_count,
           total_chars, size_bytes, source_upload_id, status, error, warnings, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        doc.id,
        doc.botId,
        doc.name,
        doc.format,
        doc.engine,
        doc.scope,
        doc.pages,
        doc.chunkCount,
        doc.totalChars,
        doc.sizeBytes,
        doc.sourceUploadId,
        doc.status,
        doc.error,
        JSON.stringify(doc.warnings),
        doc.createdAt,
        doc.expiresAt ?? null,
      );
  }

  /** 失败登记行（零块）：解析/上限失败的响亮留痕面。 */
  insertDocumentRecord(doc: MemoryDocumentRecord): void {
    this.insertDocumentRow(doc);
  }

  /**
   * 整单落库（W2-16 裁定）：ready 登记行＋全部 doc 块单事务同生
   * 同灭——失败整单回滚，不存在「行在块缺/块在行缺」的半成品。
   */
  insertDocumentWithChunks(
    doc: MemoryDocumentRecord,
    chunks: readonly { chunk: MemoryChunk; embedding: Float32Array | null }[],
  ): void {
    this.db.exec("BEGIN");
    try {
      this.insertDocumentRow(doc);
      for (const { chunk, embedding } of chunks) this.insertChunk(chunk, embedding);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Phase 4 expiry sweep: expired documents lose row + chunks together.
   * Called before document listing and chunk retrieval so expired
   * knowledge is never served, even between sweeps. */
  purgeExpiredDocuments(botId: string, now: number = Date.now()): number {
    const rows = this.db
      .prepare("SELECT id FROM documents WHERE bot_id = ? AND expires_at IS NOT NULL AND expires_at <= ?")
      .all(botId, now) as unknown as { id: string }[];
    for (const row of rows) this.deleteDocument(botId, row.id);
    return rows.length;
  }

  listDocuments(botId: string): MemoryDocumentRecord[] {
    this.purgeExpiredDocuments(botId);
    const rows = this.db
      .prepare("SELECT * FROM documents WHERE bot_id = ? ORDER BY created_at, id")
      .all(botId) as unknown as DocumentRow[];
    return rows.map(toDocument);
  }

  getDocument(botId: string, id: string): MemoryDocumentRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM documents WHERE bot_id = ? AND id = ?")
      .get(botId, id) as unknown as DocumentRow | undefined;
    return row ? toDocument(row) : undefined;
  }

  /** 某文档的全部块（created_at/id 序＝摄入切分序）。 */
  listDocumentChunks(botId: string, documentId: string): MemoryChunk[] {
    const rows = this.db
      .prepare("SELECT * FROM chunks WHERE bot_id = ? AND kind = 'doc' AND ref_id = ? ORDER BY created_at, id")
      .all(botId, documentId) as unknown as ChunkRow[];
    return rows.map(toChunk);
  }

  /** 删文档＝删登记行＋其全部块（同事务）；返回删除块数，不存在返回 undefined。 */
  deleteDocument(botId: string, id: string): { chunks: number } | undefined {
    const existing = this.getDocument(botId, id);
    if (!existing) return undefined;
    this.db.exec("BEGIN");
    try {
      const removed = this.db
        .prepare("DELETE FROM chunks WHERE bot_id = ? AND kind = 'doc' AND ref_id = ?")
        .run(botId, id) as { changes?: number };
      this.db.prepare("DELETE FROM documents WHERE bot_id = ? AND id = ?").run(botId, id);
      this.db.exec("COMMIT");
      return { chunks: Number(removed.changes ?? 0) };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  counts(botId: string): { blocks: number; facts: number; currentFacts: number; chunks: number } {
    const one = (sql: string): number =>
      (this.db.prepare(sql).get(botId) as { n: number }).n;
    return {
      blocks: one("SELECT COUNT(*) AS n FROM blocks WHERE bot_id = ?"),
      facts: one("SELECT COUNT(*) AS n FROM facts WHERE bot_id = ?"),
      currentFacts: one("SELECT COUNT(*) AS n FROM facts WHERE bot_id = ? AND valid_to IS NULL"),
      chunks: one("SELECT COUNT(*) AS n FROM chunks WHERE bot_id = ?"),
    };
  }
}
