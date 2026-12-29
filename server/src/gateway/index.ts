// gateway 层：自研轻网关（定版裁决 3：一步到位自研，吸收 failover 语义，
// 设计独立实现）。批 2 落地：路由/failover/限流预算/计费归一/多门入站/launcher。
export const moduleInfo = {
  name: "gateway",
  layer: "L-gateway",
  responsibility: "模型请求路由、failover、统一计费与限流（自研轻网关）",
} as const;

export {
  Gateway,
  chainEntryId,
  estimateRequestTokens,
  type CallContext,
  type ChainEntry,
  type GatewayConfig,
  type GatewayResult,
  type RouteConfig,
  type ServedBy,
  type ToolImageResolver,
} from "./gateway.js";
export {
  normalizeUsage,
  usageEquals,
  BillingLedger,
  USAGE_DIALECT_TOTAL_INCLUDES_CACHE,
  isUsageDialect,
  type BillingAttribution,
  type BillingEntry,
  type NormalizedUsage,
  type UsageDialect,
} from "./billing.js";
export { BudgetGate, GatewayDeniedError, type BudgetLimits } from "./budget.js";
export {
  LauncherRegistry,
  validateUpstream,
  type DoorKind,
  type LauncherDeclaration,
  type UpstreamVerdict,
} from "./launcher.js";
export {
  createInboundServer,
  hashToken,
  parseModelRef,
  anthropicToUnified,
  openAiChatToUnified,
  openAiResponsesToUnified,
  unifiedToAnthropicResult,
  unifiedToOpenAiChatResult,
  unifiedToOpenAiResponsesResult,
  type InboundPrincipal,
  type InboundServerConfig,
  type InboundTranslation,
} from "./inbound.js";
export { gatewayPlugin, type GatewayPluginHandle, type GatewayPluginOptions } from "./plugin.js";
export { RateLimiter, defaultRateLimiter, rateHit, type RateLimitVerdict } from "./ratelimit.js";
export {
  InMemoryPlatformKv,
  FilePlatformKv,
  dayKey,
  filterLedger,
  sumLedger,
  ledgerCsv,
  getPriceBook,
  setPriceBook,
  priceFor,
  costFor,
  estimateRun,
  getRunCap,
  setRunCap,
  POOL_THRESHOLDS,
  POOL_PERIODS,
  periodInfo,
  BudgetPoolStore,
  POLICY_RULE_KEYS,
  getPolicyLog,
  appendPolicyLog,
  buildLeaderboard,
  taskCostRollup,
  AttestationStore,
  isolationSummary,
  type PlatformKv,
  type PlatformLedgerRow,
  type PlatformRunRow,
  type PriceEntry,
  type RunEstimate,
  type BudgetPool,
  type PoolEvent,
  type PoolEvaluation,
  type UsageTotalsProvider,
  type LeaderboardEntry,
  type TaskCostRollup,
  type Attestation,
  type PolicyLogEntry,
} from "./platform.js";
