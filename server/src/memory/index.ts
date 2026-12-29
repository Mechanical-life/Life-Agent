// memory 层：跨会话记忆薄层（一期自研；Mem0 二期适配同一 provider 形状）。
// 分工：types＝契约（块/时态事实/向量块/provider 形状）；store＝SQLite
// 存储（schema 版本化迁移、按 bot 隔离、物理删除仅经管理面真删级联）；
// extract＝抽取与候选校验；embed＝本地 Ollama 嵌入通道＋余弦；service＝
// 对账/召回/整合/降级状态与循环缝；tools＝agent 自编辑工具；plugin＝能力缝装配。

export const moduleInfo = {
  name: "memory",
  layer: "L-memory",
  responsibility: "跨会话记忆薄层（块＋时态事实＋向量）、抽取-对账、记忆接口（Mem0 适配预留）",
} as const;

export {
  type AdmissionVerdict,
  type BlockConsolidator,
  type BlockSpec,
  type ChunkLocator,
  type ConflictRecord,
  type ConflictStatus,
  type ConsolidationEntry,
  type ConsolidationEntryKind,
  type ConsolidationJudge,
  type ConsolidationRun,
  type ConsolidationRunStatus,
  type ConsolidationTrigger,
  type DreamingDeferReason,
  type DreamingModelOutcome,
  type DreamingOutcome,
  type EmbeddingProvider,
  type FactCandidate,
  type FactChange,
  type FactDetail,
  type FactExtractor,
  type FactLifecycle,
  type FactSearchOptions,
  type LifecycleOutcome,
  type MemoryBlock,
  type MemoryChunk,
  type MemoryDecayConfig,
  type MemoryDocumentRecord,
  type MemoryEvidenceRef,
  type MemoryFact,
  type MemoryGovernance,
  type MemoryProvider,
  type MemorySource,
  type MemoryStatus,
  type MemoryTombstone,
  type OverflowOutcome,
  type PromotionActor,
  type PromotionScore,
  type RecallGatedOut,
  type RecallGrade,
  type RecallOptions,
  type RecallResult,
  type ReconcileOp,
  type RollbackOutcome,
  type SearchRecipeName,
  type VectorHit,
} from "./types.js";
export {
  DEFAULT_DREAMING_EXPIRY_AGE_MS,
  DEFAULT_DREAMING_MAX_COST_USD,
  DEFAULT_DREAMING_NOTE_EXPIRY_AGE_MS,
  DEFAULT_DREAMING_NOTE_MERGE_AGE_MS,
  LlmConsolidationJudge,
  canonicalFactJson,
  clusterNotes,
  divergentPair,
  expiryEligible,
  rankByStrength,
  usageFromRawUsage,
} from "./dreaming.js";
export {
  MEMORY_SCHEMA_VERSION,
  MemoryStore,
  MemoryStoreError,
  blobToEmbedding,
  embeddingToBlob,
  factKeyPart,
  factTripleHash,
} from "./store.js";
export {
  EXTRACTION_SYSTEM_PROMPT,
  LlmFactExtractor,
  MAX_CANDIDATES_PER_TURN,
  buildExtractionPrompt,
  looksLikeSecret,
  parseExtractionText,
  validateCandidates,
  type MemoryModelPort,
  type ValidationOutcome,
} from "./extract.js";
export {
  EmbeddingError,
  OllamaEmbeddingProvider,
  cosineSimilarity,
  createOllamaEmbedExecutor,
  type OllamaEmbeddingOptions,
  type EmbedSlotResolutionLike,
} from "./embed.js";
export {
  AdmissionGate,
  birthEvidenceCount,
  candidateDigest,
  lifecycleForSource,
  type AdmissionDecision,
} from "./admission.js";
export {
  LexicalReranker,
  RRF_K,
  SEARCH_RECIPES,
  decayFactor,
  rankBm25,
  rrfFuse,
  tokenizeForSearch,
  type Bm25Doc,
  type Bm25Hit,
  type MemoryReranker,
  type RerankItem,
  type SearchRecipe,
} from "./retrieve.js";
export {
  LlmBlockConsolidator,
  MemoryService,
  MirrorError,
  PERSONA_LABEL,
  USER_PROFILE_LABEL,
  type DistillSourceSelection,
  type MemoryServiceOptions,
  type MirrorSyncReport,
} from "./service.js";
export {
  MIRROR_FORMAT_VERSION,
  buildLedgerFromDb,
  emptyMirrorLedger,
  mirrorBlockHash,
  mirrorFactHash,
  parseFactsMd,
  parseMemoryMd,
  parseMirrorLedger,
  parseNotesMd,
  parseTombstonesMd,
  planMirrorSync,
  renderFactsMd,
  renderMemoryMd,
  renderNotesDayMd,
  renderTombstonesMd,
  type MirrorDbModel,
  type MirrorLedger,
  type MirrorMdModel,
  type MirrorPlan,
} from "./mirror.js";
export {
  buildDistillEvalQueries,
  buildDistilledSkillDoc,
  distillTriggers,
  harvestNoteSteps,
  type DistillBuild,
  type DistillBuildInput,
  type DistillEvalQuery,
  type DistillFactInput,
  type DistillNoteInput,
} from "./distill.js";
export {
  DOC_CHUNK_MAX_CHARS,
  DOC_CHUNK_OVERLAP_CHARS,
  DOC_MAX_CHUNKS,
  DocumentIngestError,
  DocumentIngestionService,
  splitDocument,
  splitPage,
  type DocumentIngestErrorCode,
  type DocumentIngestionOptions,
  type DocumentPiece,
  type DocumentReadCheck,
  type DocumentScopeValidator,
  type IngestActor,
} from "./document-ingest.js";
export {
  DEFAULT_EXTERNAL_PROVIDER_TIMEOUT_MS,
  queryExternalProvider,
  type ExternalMemoryHit,
  type ExternalMemoryProvider,
  type ExternalMemoryScopeMode,
  type ExternalRecallContext,
  type ExternalRecallOutcome,
} from "./provider.js";
export { registerMemoryTools } from "./tools.js";
export {
  memoryPlugin,
  type MemoryPluginHandle,
  type MemoryPluginOptions,
  type MemoryPluginService,
} from "./plugin.js";

// 回访回顾生成件（T-29 B8）
export {
  ReturnRecapGenerator,
  RECAP_TEMPLATE_VERSION,
  RECAP_SYSTEM_PROMPT,
  DEFAULT_RECAP_GAP_MS,
  type RecapOutcome,
  type ReturnRecapOptions,
} from "./recap.js";

// 记忆可携带包（T-84 第二波 W2-21；格式公开文档 docs/memory-pack-format.md）
export {
  MEMORY_PACK_FORMAT,
  MEMORY_PACK_VERSION,
  validateMemoryPack,
  buildImportPlan,
  noteTextHash,
  type MemoryPack,
  type MemoryPackBlock,
  type MemoryPackFact,
  type MemoryPackNote,
  type MemoryPackTombstone,
  type ImportPlan,
  type ImportFactPlan,
  type ImportTargetState,
  type MemoryPackImportReport,
  type MemoryPackExportOutcome,
  type MemoryPackImportOutcome,
} from "./pack.js";
