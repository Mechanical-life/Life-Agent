// access 层：模型接入（能力注册表、探测三层、十二家十三轨适配器、托管原生能力、
// 服务端会话）。定版 v2 §2.5；批 2 落地。注：降级梯子（degrade.ts）与
// 本层上下文组装（context.ts）已于 T-230 U4 第三段整件删除——梯子
// 全仓零生产调用、研究循环本体不存在；组装真源在 kernel/loop/context.ts，
// 本层同名件零生产引用且指纹口径分叉。deep-research/citations 能力键
// 登记保留（数据不动）。
export const moduleInfo = {
  name: "access",
  layer: "L-access",
  responsibility: "模型供应商接入与能力映射（工具调用/计算机操作/深度研究/代码执行/长上下文/多模态）",
} as const;

export {
  AccessError,
  type AdapterCallContext,
  type HttpTransport,
  type ImageInputMode,
  type ReasoningEffort,
  type RuntimeObservation,
  type UnifiedChunk,
  type UnifiedCitation,
  type UnifiedContentBlock,
  type UnifiedMessage,
  type UnifiedRequest,
  type UnifiedResult,
  type UnifiedThinkingBlock,
  type UnifiedToolCall,
  type UnifiedToolDef,
  type VendorAdapter,
} from "./types.js";
export { repairTransport, classifyProviderError, sanitizeSchema, getCompatFacts, learnCompatFacts, factsKey, keyFingerprint as compatKeyFingerprint } from "./compat.js";
export { fetchTransport, createPinnedCredTransport, pinnedCredTransport, httpError, isRetryableStatus, rateLimitSignal, RATE_LIMIT_WAIT_CAP_MS, wrapTransportError, safeHost, type PinnedCredTransportDeps } from "./http.js";
export { isPrivateIp, resolvePublicAddresses, pinnedRequest, SsrfPinError, type PinnedAddress } from "./ssrf-pin.js";
export {
  DomainAllowlist,
  allowlistEntryOf,
  registryAllowlistEntries,
  guardTransport,
  isPrivateNetworkHost,
  runWithCredEndpoints,
  currentCredEndpointEntries,
  credEndpointAllows,
  type DomainAllowlistOptions,
} from "./domain-allowlist.js";
export {
  CapabilityKeys,
  CapabilityRegistry,
  CORRECTION_TTL_MS,
  CORRECTION_MIN_OBSERVATIONS,
  CORRECTION_MAX_RECORDS,
  type CapabilityEntry,
  type CapabilityKey,
  type CapabilityState,
  type CapabilityVerdict,
  type CorrectionSuggestion,
  type CorrectionOutcome,
  type TokenizerClass,
  type CapabilityEvidenceSource,
} from "./capabilities.js";
export { REGISTRY_SEED } from "./registry-data.js";
export {
  createOpenAiCompatibleAdapter,
  toWireMessages,
  toWireTools,
  toStrictSchema,
  parseWireCompletion,
  buildWireBody,
  assertNoHostedMutex,
  applyExtraBody,
  EXTRA_BODY_PROTECTED_KEYS,
  type OpenAiCompatibleConfig,
} from "./openai-compatible.js";
export {
  createQwenResponsesAdapter,
  buildResponsesBody,
  parseResponsesResult,
  QWEN_BASE_URL,
} from "./qwen-responses.js";
export {
  createOllamaAdapter,
  buildOllamaBody,
  parseOllamaResult,
  normalizeOllamaArguments,
  deriveOllamaNumCtx,
  estimateTokens,
  estimateRequestTokens,
  OLLAMA_BASE_URL,
  OLLAMA_NUM_CTX_DEFAULT,
  OLLAMA_NUM_CTX_MAX,
  OLLAMA_NUM_CTX_MIN,
  type OllamaAdapterOptions,
} from "./ollama.js";
export {
  DEFAULT_CONTEXT_WINDOW_TOKENS,
  IMAGE_TOKENS_PER_REF,
  MAX_HISTORY_TOKENS_CAP,
  MAX_HISTORY_TOKENS_FLOOR,
  deriveMaxHistoryTokens,
  estimateCodeTokens,
  estimateMessagesTokens,
  estimateRequestTokens as estimateUnifiedRequestTokens,
  estimateTextTokens,
  estimateToolDefsTokens,
  type EstimateOptions,
} from "./token-estimate.js";
export {
  VENDOR_SPECS,
  VENDOR_DIRECTORY,
  createAllAdapters,
  defaultTrackForVendor,
  getVendorDirectoryEntry,
  resolveApiKey,
  countApiKeys,
  keyRef,
  type VendorAccess,
  type VendorDirectoryEntry,
  type VendorKind,
  type VendorSpec,
} from "./vendors.js";
export {
  OPENAI_COMPATIBLE_PROVIDER,
  BASE_URL_NATIVE_PROVIDERS,
  MODEL_CRED_INVALID,
  BYOK_REQUIRED,
  MAX_MODEL_CRED_GROUP,
  validateModelCred,
  validateModelCreds,
  AUX_SLOTS,
  validateAuxCreds,
  modelCredFingerprint,
  modelCredGroupFingerprint,
  modelCredChainEntry,
  modelCredModelKey,
  type RunModelCred,
  type AuxSlot,
  type AuxCreds,
  type AuxCredsVerdict,
  type ModelCredVerdict,
  type ModelCredGroupVerdict,
} from "./model-cred.js";
export {
  MCP_SERVERS_INVALID,
  MAX_MCP_SERVERS_PER_RUN,
  validateMcpServers,
  mcpServersFingerprint,
  type RunMcpServer,
  type RunMcpServersPayload,
  type RunMcpToolState,
  type McpToolState,
  type McpToolRiskClass,
  type McpServersVerdict,
} from "./mcp-servers.js";
export {
  createAnthropicAdapter,
  buildAnthropicBody,
  parseAnthropicResult,
  toAnthropicMessages,
  anthropicThinkingTier,
  anthropicThinkingConfig,
  reasoningObservations,
  ANTHROPIC_BASE_URL,
  ANTHROPIC_VERSION,
  type AnthropicThinkingTier,
} from "./anthropic.js";
export {
  probeOllama,
  probeCloudVendor,
  verifyRuntime,
  ollamaShowToCapabilities,
  type ProbeResult,
} from "./probing.js";
export {
  PersistentVault,
  VaultError,
  type VaultEntrySummary,
} from "./vault.js";
export {
  testProviderConnection,
  type ConnectionTestOptions,
  type ConnectionTestResult,
} from "./connect.js";
export {
  ProviderConfigService,
  ProviderConfigError,
  VAULT_KEY_REF_PREFIX,
  type ProviderCatalogView,
  type ProviderInstanceView,
  type SlotTableView,
} from "./provider-config.js";
export {
  HostedTools,
  parseSearchHits,
  hitsToCitations,
  renderCitations,
  hostedToolNames,
  hostedSearchToolDef,
  DEEPSEEK_TOOLS_BASE,
  type HostedSearchHit,
} from "./hosted.js";
export {
  ServerSessionStore,
  selectMessagesForPlan,
  QWEN_RESPONSE_ID_TTL_MS,
  type SessionChainEntry,
  type SessionPlan,
} from "./session.js";
export {
  KeyQuotaLedger,
  isAuthError,
  isQuotaError,
  keyFingerprint,
  type KeyAttributionContext,
  type KeyDisableReason,
  type KeyHealth,
  type KeyLedgerOptions,
  type KeyQuotaLimits,
  type KeySnapshot,
  type KeyTaskUsage,
  type KeyUsageTotals,
} from "./key-ledger.js";
export {
  applyOpenRouterModelVariant,
  buildOpenRouterProviderField,
  validateOpenRouterRouting,
  type OpenRouterMaxPrice,
  type OpenRouterModelVariant,
  type OpenRouterPercentileCutoffs,
  type OpenRouterRoutingOptions,
  type OpenRouterServiceTier,
  type OpenRouterSort,
  type OpenRouterSortObject,
  type OpenRouterThreshold,
} from "./openrouter.js";
export {
  OPENROUTER_KEY_INFO_URL,
  OpenRouterKeyReconciler,
  OpenRouterReconcileAuthLatch,
  createOpenRouterKeyInfoFetcher,
  isPlausibleOpenRouterKey,
  parseOpenRouterKeyInfo,
  type OpenRouterDriftFinding,
  type OpenRouterDriftKind,
  type OpenRouterKeyInfo,
  type OpenRouterKeyInfoFetcher,
  type OpenRouterKeyInfoFetcherOptions,
  type OpenRouterKeyReconcilerOptions,
  type OpenRouterReconcileResult,
} from "./openrouter-reconcile.js";
export {
  createModelAccessService,
  modelAccessPlugin,
  type ModelAccessService,
  type ModelAccessPluginOptions,
} from "./plugin.js";
export {
  OllamaPullManager,
  OllamaManageError,
  type PullState,
  type InstalledModel,
} from "./ollama-manage.js";
export {
  CAPABILITY_SLOTS,
  FunctionalRouter,
  sanitizeSlotAssignments,
  type CapabilitySlot,
  type SlotAssignments,
  type SlotAssignmentTable,
  type SlotResolution,
} from "./slots.js";
export {
  ProviderInstanceError,
  ProviderInstanceRegistry,
  InMemoryProviderInstanceStore,
  FileProviderInstanceStore,
  validateProviderInstance,
  resolveInstanceCall,
  type ProviderInstance,
  type ProviderInstanceStore,
  type ResolvedInstanceCall,
} from "./instances.js";
export {
  VertexError,
  VertexTokenCustodian,
  parseVertexServiceAccount,
  buildVertexJwt,
  vertexBaseUrl,
  fetchVertexTokenTransport,
  VERTEX_TOKEN_URL,
  VERTEX_SCOPE,
  type VertexServiceAccount,
  type VertexTokenTransport,
  type VertexCustodianStatus,
  type VertexTokenCustodianOptions,
} from "./vertex.js";
export {
  FunctionalDispatcher,
  FunctionalDispatchError,
  type FunctionalExecutor,
} from "./functional-dispatch.js";
export {
  WIRE_TOOL_NAME_PATTERN,
  collectRequestToolNames,
  createWireNameSession,
  decodeWireToolName,
  encodeWireToolName,
  isWireLegalToolName,
  type WireNameSession,
} from "./wire-names.js";
export {
  classifyChatTemplate,
  templateHasFimMarkers,
  templateHasTurnStructure,
  type ChatTemplateClass,
} from "./template-check.js";
export {
  CAPABILITY_PROBE_SUITE_VERSION,
  probeReportToCapabilityEntry,
  runCapabilityProbeSuite,
  type CapabilityProbeReport,
  type ProbeCaller,
  type ProbeCheckId,
  type ProbeCheckResult,
} from "./probe-suite.js";
export {
  deriveExecutionForm,
  toolGradeOf,
  type ExecutionForm,
  type ExecutionFormInput,
} from "./execution-form.js";
export {
  ensureCapabilityEvidence,
  needsCapabilityProbe,
  executionFormFor,
  parseModelMetadata,
  tokenizerClassOf,
  type CapabilityTarget,
  type ModelMetadata,
  type EnsureCapabilityDeps,
  type EnsureCapabilityResult,
} from "./capability-runtime.js";
export {
  parseModelKey,
  modelKeyOf,
  trackWildcardKey,
  type ParsedModelKey,
} from "./model-key.js";
