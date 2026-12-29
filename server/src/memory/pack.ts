// 记忆可携带包（T-84 第二波 W2-21 · P-马20）：开放格式 v1 的
// 类型/校验/导入分类器。格式公开文档见 docs/memory-pack-format.md，
// 裁决规则正本见设计 §四（R-IMP-1…6）——本模块是纯函数：给定包与
// 目标端状态快照，产出确定性导入计划（同输入恒同计划），服务层
// 只负责按计划落库/索引/开账。分类不读时钟之外的任何状态，now 与
// 保留期由调用方注入。
import { createHash } from "node:crypto";
import { factKeyPart, factTripleHash } from "./store.js";
import type { MemoryBlock, MemoryFact, MemorySource, MemoryTombstone } from "./types.js";
import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */
import { compareStrings, finiteOr as num, isNonEmptyString } from "../runtime/value-checks.js"; /* D130+D168+D177 */

export const MEMORY_PACK_FORMAT = "botwork-memory-pack";
export const MEMORY_PACK_VERSION = 1;

/** 包内事实：MemoryFact 行形状去掉 botId（归属由导入目标决定）。 */
export type MemoryPackFact = Omit<MemoryFact, "botId">;

export interface MemoryPackBlock {
  label: string;
  description: string;
  value: string;
  limit: number;
  resident: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryPackNote {
  text: string;
  createdAt: number;
  scope: string;
}

/** 包内墓碑：零原文——只有类别/三元组哈希/删除时刻（与库内墓碑同口径）。 */
export interface MemoryPackTombstone {
  categoryKey: string;
  keyHash: string;
  deletedAt: number;
}

export interface MemoryPack {
  format: typeof MEMORY_PACK_FORMAT;
  version: typeof MEMORY_PACK_VERSION;
  exportedAt: number;
  source: {
    botId: string;
    schemaVersion: number;
    consolidationBoundary: string | null;
  };
  blocks: MemoryPackBlock[];
  facts: MemoryPackFact[];
  notes: MemoryPackNote[];
  tombstones: MemoryPackTombstone[];
}

const CAPS = { facts: 100_000, notes: 10_000, blocks: 1_000, tombstones: 100_000 } as const;

function reqString(value: unknown): string | undefined {
  return isNonEmptyString(value) ? value : undefined; /* D177 */
}
function optString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** 导入硬门校验：形状不对整包拒绝（不部分导入）；单条事实的可选
 * 治理字段缺失按缺省补齐，不因可选字段拒绝整包（设计 §二）。 */
export function validateMemoryPack(
  input: unknown,
): { ok: true; pack: MemoryPack } | { ok: false; reason: string } {
  if (!isRecord(input)) return { ok: false, reason: "pack-not-object" };
  if (input.format !== MEMORY_PACK_FORMAT) return { ok: false, reason: "pack-format-mismatch" };
  if (input.version !== MEMORY_PACK_VERSION) return { ok: false, reason: "pack-version-unsupported" };
  const exportedAt = num(input.exportedAt, NaN);
  if (!Number.isFinite(exportedAt)) return { ok: false, reason: "pack-exported-at-invalid" };
  const sourceRaw = isRecord(input.source) ? input.source : {};
  const source = {
    botId: typeof sourceRaw.botId === "string" ? sourceRaw.botId : "",
    schemaVersion: num(sourceRaw.schemaVersion, 0),
    consolidationBoundary:
      typeof sourceRaw.consolidationBoundary === "string" ? sourceRaw.consolidationBoundary : null,
  };
  const sections = {
    blocks: input.blocks ?? [],
    facts: input.facts ?? [],
    notes: input.notes ?? [],
    tombstones: input.tombstones ?? [],
  };
  for (const key of ["blocks", "facts", "notes", "tombstones"] as const) {
    if (!Array.isArray(sections[key])) return { ok: false, reason: `pack-${key}-not-array` };
    if (sections[key].length > CAPS[key]) return { ok: false, reason: `pack-${key}-too-many` };
  }
  const blocks: MemoryPackBlock[] = [];
  for (const raw of sections.blocks as unknown[]) {
    if (!isRecord(raw) || !reqString(raw.label)) return { ok: false, reason: "pack-block-invalid" };
    blocks.push({
      label: raw.label as string,
      description: typeof raw.description === "string" ? raw.description : "",
      value: typeof raw.value === "string" ? raw.value : "",
      limit: num(raw.limit, 2000),
      resident: raw.resident === true,
      createdAt: num(raw.createdAt, exportedAt),
      updatedAt: num(raw.updatedAt, exportedAt),
    });
  }
  const facts: MemoryPackFact[] = [];
  for (const raw of sections.facts as unknown[]) {
    if (!isRecord(raw)) return { ok: false, reason: "pack-fact-invalid" };
    const id = reqString(raw.id);
    const subject = reqString(raw.subject);
    const predicate = reqString(raw.predicate);
    const object = reqString(raw.object);
    if (!id || !subject || !predicate || !object) return { ok: false, reason: "pack-fact-invalid" };
    const validFrom = num(raw.validFrom, NaN);
    if (!Number.isFinite(validFrom)) return { ok: false, reason: "pack-fact-invalid" };
    const lifecycle =
      raw.lifecycle === "confirmed" || raw.lifecycle === "deprecated" ? raw.lifecycle : "tentative";
    facts.push({
      id, subject, predicate, object,
      validFrom,
      validTo: raw.validTo === null || raw.validTo === undefined ? null : num(raw.validTo, NaN),
      supersededBy: optString(raw.supersededBy),
      invalidatedReason: optString(raw.invalidatedReason),
      mergedFrom: Array.isArray(raw.mergedFrom)
        ? raw.mergedFrom.filter((x): x is string => typeof x === "string")
        : [],
      source: (isRecord(raw.source) ? (raw.source as unknown as MemorySource) : { kind: "manual" }) ,
      createdAt: num(raw.createdAt, validFrom),
      lifecycle,
      evidenceCount: Math.max(0, Math.floor(num(raw.evidenceCount, 0))),
      assertionCount: Math.max(1, Math.floor(num(raw.assertionCount, 1))),
      contested: raw.contested === true,
      deprecationReason: optString(raw.deprecationReason),
      expiredAt: raw.expiredAt === null || raw.expiredAt === undefined ? null : num(raw.expiredAt, NaN),
      lastAccessedAt:
        raw.lastAccessedAt === null || raw.lastAccessedAt === undefined ? null : num(raw.lastAccessedAt, NaN),
      lastAssertedAt:
        raw.lastAssertedAt === null || raw.lastAssertedAt === undefined ? null : num(raw.lastAssertedAt, NaN),
      scope: typeof raw.scope === "string" && raw.scope.trim() ? raw.scope : "general",
    });
    const fact = facts[facts.length - 1]!;
    if (fact.validTo !== null && !Number.isFinite(fact.validTo)) return { ok: false, reason: "pack-fact-invalid" };
    if (fact.expiredAt !== null && !Number.isFinite(fact.expiredAt)) fact.expiredAt = null;
    if (fact.lastAccessedAt !== null && !Number.isFinite(fact.lastAccessedAt)) fact.lastAccessedAt = null;
    if (fact.lastAssertedAt !== null && !Number.isFinite(fact.lastAssertedAt)) fact.lastAssertedAt = null;
  }
  const notes: MemoryPackNote[] = [];
  for (const raw of sections.notes as unknown[]) {
    if (!isRecord(raw) || !reqString(raw.text)) return { ok: false, reason: "pack-note-invalid" };
    notes.push({
      text: (raw.text as string).trim(),
      createdAt: num(raw.createdAt, exportedAt),
      scope: typeof raw.scope === "string" && raw.scope.trim() ? raw.scope : "general",
    });
  }
  const tombstones: MemoryPackTombstone[] = [];
  for (const raw of sections.tombstones as unknown[]) {
    if (!isRecord(raw) || !reqString(raw.keyHash) || !reqString(raw.categoryKey)) {
      return { ok: false, reason: "pack-tombstone-invalid" };
    }
    const deletedAt = num(raw.deletedAt, NaN);
    if (!Number.isFinite(deletedAt)) return { ok: false, reason: "pack-tombstone-invalid" };
    tombstones.push({ categoryKey: raw.categoryKey as string, keyHash: raw.keyHash as string, deletedAt });
  }
  return { ok: true, pack: { format: MEMORY_PACK_FORMAT, version: MEMORY_PACK_VERSION, exportedAt, source, blocks, facts, notes, tombstones } };
}

/* —— 服务层结果形状（导出/导入裁决单） —— */

export type MemoryPackExportOutcome =
  | { ok: true; pack: MemoryPack }
  | { ok: false; reasonCode: "consolidation-in-flight" };

/* D59: 导入计数 16 字段原在报告与计划 counts 双副本逐字同，收口为文件内基接口（不导出）。 */
interface MemoryPackImportCounts {
  factsApplied: number;
  factsDuplicate: number;
  factsSuppressed: number;
  tombstoneExpired: number;
  conflictsOpened: number;
  historyApplied: number;
  historyDuplicates: number;
  historyOverlaps: number;
  idsRemapped: number;
  blocksApplied: number;
  blocksSkipped: number;
  blockConflicts: number;
  notesApplied: number;
  notesDuplicate: number;
  tombstonesMerged: number;
  /** 入册事实的引用（supersededBy/mergedFrom）指向未入册事实而被摘除的项数。 */
  referencesDropped: number;
}

export interface MemoryPackImportReport extends MemoryPackImportCounts {
  dryRun: boolean;
  sourceBotId: string;
  exportedAt: number;
  /** apply 时实际开/并的冲突账 id（dryRun 恒空——id 在落库时分配）。 */
  conflictIds: string[];
  /** 未覆盖的记忆块 label 清单（留主人手改）。 */
  blockConflictsList: string[];
}

export type MemoryPackImportOutcome =
  | { ok: true; report: MemoryPackImportReport }
  | { ok: false; reasonCode: "invalid-pack" | "consolidation-in-flight"; reason?: string };

/** 笔记判重键：sha256(去首尾空白后的文本)——与 addNote 的 trim 口径一致。 */
export function noteTextHash(text: string): string {
  return createHash("sha256").update(text.trim()).digest("hex");
}

/* —— 导入分类（设计 §四 R-IMP-1…6，纯函数） —— */

export interface ImportTargetState {
  /** 目标端全部事实（当前＋历史）。 */
  facts: readonly MemoryFact[];
  /** 目标端导入前墓碑全量。 */
  tombstones: readonly MemoryTombstone[];
  blocks: readonly MemoryBlock[];
  noteHashes: ReadonlySet<string>;
}

export type ImportFactAction =
  | "apply-current"
  | "apply-history"
  | "duplicate"
  | "history-duplicate"
  | "suppressed"
  | "conflict";

export interface ImportFactPlan {
  packFact: MemoryPackFact;
  action: ImportFactAction;
  /** 落库 id（apply/conflict 时为最终 id；duplicate 时为既有目标 id；suppressed 时为 null）。 */
  targetId: string | null;
  /** conflict 时的对方活条 id 集（目标既有＋本包先行落账条）。 */
  conflictWith: string[];
  /** apply-current 且同键只有 deprecated 活条时，要退役的对方 id 集。 */
  retireDeprecated: string[];
  /** 命中过已过期墓碑（未被抑制但值得报告，裁定 D-1）。 */
  matchedExpiredTombstone: boolean;
}

export interface ImportPlan {
  factPlans: ImportFactPlan[];
  /** 包内 id → 目标 id（suppressed 为 null：引用重写时丢弃）。 */
  idMap: Map<string, string | null>;
  blockPlans: { block: MemoryPackBlock; action: "create" | "skip" | "conflict" }[];
  notePlans: { note: MemoryPackNote; action: "apply" | "duplicate" }[];
  tombstonesToMerge: MemoryPackTombstone[];
  counts: MemoryPackImportCounts;
}

// 复合键用 JSON 元组串（无分隔符撞键面；与 factKeyPart 规范化叠加）。
const key2Of = (subject: string, predicate: string) =>
  JSON.stringify([factKeyPart(subject), factKeyPart(predicate)]);
const tripleOf = (subject: string, predicate: string, object: string) =>
  JSON.stringify([factKeyPart(subject), factKeyPart(predicate), factKeyPart(object)]);

interface RunningFact {
  id: string;
  triple: string;
  key2: string;
  lifecycle: MemoryFact["lifecycle"];
}

export function buildImportPlan(
  pack: MemoryPack,
  target: ImportTargetState,
  options: { now: number; tombstoneRetentionMs: number; newId: () => string },
): ImportPlan {
  const { now, tombstoneRetentionMs } = options;
  const sorted = [...pack.facts].sort(
    (a, b) => a.validFrom - b.validFrom || a.createdAt - b.createdAt || compareStrings(a.id, b.id), /* D168 */
  );

  // 目标端运行态（分类过程中随包内先行条目演进，保证包内自洽）。
  const usedIds = new Set(target.facts.map((f) => f.id));
  const currents: RunningFact[] = [];
  const currentByTriple = new Map<string, string>();
  const historyByKey = new Map<string, string>(); // triple|validFrom → id
  for (const fact of target.facts) {
    const triple = tripleOf(fact.subject, fact.predicate, fact.object);
    if (fact.validTo === null) {
      currents.push({ id: fact.id, triple, key2: key2Of(fact.subject, fact.predicate), lifecycle: fact.lifecycle });
      if (!currentByTriple.has(triple)) currentByTriple.set(triple, fact.id);
    } else {
      const hk = `${triple}|${fact.validFrom}`;
      if (!historyByKey.has(hk)) historyByKey.set(hk, fact.id);
    }
  }
  const liveTombstones = new Set<string>();
  const expiredTombstones = new Set<string>();
  for (const tomb of target.tombstones) {
    if (tomb.deletedAt >= now - tombstoneRetentionMs) liveTombstones.add(tomb.keyHash);
    else expiredTombstones.add(tomb.keyHash);
  }

  const idMap = new Map<string, string | null>();
  const factPlans: ImportFactPlan[] = [];
  const counts: ImportPlan["counts"] = {
    factsApplied: 0, factsDuplicate: 0, factsSuppressed: 0, tombstoneExpired: 0,
    conflictsOpened: 0, historyApplied: 0, historyDuplicates: 0, historyOverlaps: 0,
    idsRemapped: 0, blocksApplied: 0, blocksSkipped: 0, blockConflicts: 0,
    notesApplied: 0, notesDuplicate: 0, tombstonesMerged: 0, referencesDropped: 0,
  };

  for (const packFact of sorted) {
    const triple = tripleOf(packFact.subject, packFact.predicate, packFact.object);
    const key2 = key2Of(packFact.subject, packFact.predicate);
    const hash = factTripleHash(packFact.subject, packFact.predicate, packFact.object);
    // R-IMP-1：墓碑抑制先于一切分类（只查目标端导入前墓碑）。
    if (liveTombstones.has(hash)) {
      idMap.set(packFact.id, null);
      factPlans.push({ packFact, action: "suppressed", targetId: null, conflictWith: [], retireDeprecated: [], matchedExpiredTombstone: false });
      counts.factsSuppressed++;
      continue;
    }
    const matchedExpiredTombstone = expiredTombstones.has(hash);
    if (matchedExpiredTombstone) counts.tombstoneExpired++;
    const freshId = (): string => {
      if (!usedIds.has(packFact.id)) {
        usedIds.add(packFact.id);
        return packFact.id;
      }
      const id = options.newId();
      usedIds.add(id);
      counts.idsRemapped++;
      return id;
    };

    if (packFact.validTo !== null) {
      // —— 历史条 ——
      const hk = `${triple}|${packFact.validFrom}`;
      const existingId = historyByKey.get(hk);
      if (existingId !== undefined) {
        idMap.set(packFact.id, existingId);
        factPlans.push({ packFact, action: "history-duplicate", targetId: existingId, conflictWith: [], retireDeprecated: [], matchedExpiredTombstone });
        counts.historyDuplicates++;
        continue;
      }
      const id = freshId();
      idMap.set(packFact.id, id);
      historyByKey.set(hk, id);
      // D-2：与目标当前集同键异值的重叠只计数报告，不拦不裁。
      if (currents.some((c) => c.key2 === key2 && c.triple !== triple)) counts.historyOverlaps++;
      factPlans.push({ packFact, action: "apply-history", targetId: id, conflictWith: [], retireDeprecated: [], matchedExpiredTombstone });
      counts.historyApplied++;
      continue;
    }

    // —— 当前条 ——
    const duplicateId = currentByTriple.get(triple);
    if (duplicateId !== undefined) {
      idMap.set(packFact.id, duplicateId);
      factPlans.push({ packFact, action: "duplicate", targetId: duplicateId, conflictWith: [], retireDeprecated: [], matchedExpiredTombstone });
      counts.factsDuplicate++;
      continue;
    }
    const keyMates = currents.filter((c) => c.key2 === key2);
    const liveMates = keyMates.filter((c) => c.lifecycle !== "deprecated");
    const id = freshId();
    idMap.set(packFact.id, id);
    currents.push({ id, triple, key2, lifecycle: packFact.lifecycle });
    currentByTriple.set(triple, id);
    if (liveMates.length > 0) {
      factPlans.push({
        packFact, action: "conflict", targetId: id,
        conflictWith: liveMates.map((c) => c.id), retireDeprecated: [], matchedExpiredTombstone,
      });
      counts.conflictsOpened++;
    } else {
      factPlans.push({
        packFact, action: "apply-current", targetId: id, conflictWith: [],
        retireDeprecated: keyMates.map((c) => c.id), matchedExpiredTombstone,
      });
      counts.factsApplied++;
    }
  }

  const blockPlans = pack.blocks.map((block) => {
    const existing = target.blocks.find((b) => b.label === block.label);
    const action = !existing ? "create" : existing.value === block.value ? "skip" : "conflict";
    if (action === "create") counts.blocksApplied++;
    else if (action === "skip") counts.blocksSkipped++;
    else counts.blockConflicts++;
    return { block, action } as ImportPlan["blockPlans"][number];
  });

  const noteHashes = new Set(target.noteHashes);
  const notePlans = pack.notes.map((note) => {
    const hash = noteTextHash(note.text);
    const action = noteHashes.has(hash) ? "duplicate" : "apply";
    if (action === "apply") {
      noteHashes.add(hash);
      counts.notesApplied++;
    } else counts.notesDuplicate++;
    // 时间钳制（收尾复核采纳）：包内时刻晚于目标端当前时刻者按当前时刻计
    // ——防伪造未来时间污染近时召回窗；过去时刻原样保留（迁移保真）。
    return { note: { ...note, createdAt: Math.min(note.createdAt, now) }, action } as ImportPlan["notePlans"][number];
  });

  // 时间钳制（收尾复核采纳）：墓碑 deletedAt 晚于目标端当前时刻者按当前
  // 时刻计——否则一份构造包可让抑制期任意延长（deletedAt 越未来、抑制越久）。
  const tombstonesToMerge = pack.tombstones
    .map((tomb) => ({ ...tomb, deletedAt: Math.min(tomb.deletedAt, now) }))
    .filter(
      (tomb) => !target.tombstones.some((t) => t.keyHash === tomb.keyHash && t.deletedAt === tomb.deletedAt),
    );
  counts.tombstonesMerged = tombstonesToMerge.length;

  // 引用摘除计数（收尾复核采纳）：idMap 已建完，入册事实的引用指向
  // 被抑制/不在包内者，在 rewritePackFact 里会被摘除——在此先行计数，
  // dryRun 与 apply 同数（重写规则是纯函数、两边一致）。
  for (const factPlan of factPlans) {
    if (
      factPlan.action !== "apply-current" &&
      factPlan.action !== "apply-history" &&
      factPlan.action !== "conflict"
    ) {
      continue;
    }
    const refs: (string | null)[] = [factPlan.packFact.supersededBy, ...factPlan.packFact.mergedFrom];
    for (const ref of refs) {
      if (ref === null) continue;
      const mapped = idMap.get(ref);
      if (mapped === undefined || mapped === null) counts.referencesDropped++;
    }
  }

  return { factPlans, idMap, blockPlans, notePlans, tombstonesToMerge, counts };
}

/** 引用重写（R-IMP-3）：supersededBy 经 idMap 映射，映射为 null/缺失
 * → null；mergedFrom 逐项映射、丢弃映射不到的。 */
export function rewritePackFact(
  packFact: MemoryPackFact,
  targetId: string,
  botId: string,
  idMap: ReadonlyMap<string, string | null>,
): MemoryFact {
  const mapRef = (ref: string | null): string | null => {
    if (ref === null) return null;
    const mapped = idMap.get(ref);
    return mapped === undefined ? null : mapped;
  };
  return {
    ...packFact,
    id: targetId,
    botId,
    supersededBy: mapRef(packFact.supersededBy),
    mergedFrom: packFact.mergedFrom
      .map((ref) => idMap.get(ref))
      .filter((ref): ref is string => typeof ref === "string"),
  };
}
