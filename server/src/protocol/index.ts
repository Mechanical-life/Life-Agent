// protocol 层：框架对前端的联动协议（批 5）——AG-UI 事件层 over SSE、
// 共享状态投影与所有权分区、中断/恢复通道、Fixed Schema 组件目录、
// PWA 壳的服务端。借 AG-UI 词汇与语义（MIT，台账 #1/#2），实现自研；
// CopilotKit 只借设计不进栈（台账 #3）。

export const moduleInfo = {
  name: "protocol",
  layer: "L-protocol",
  responsibility: "AG-UI 事件层、共享状态与所有权、中断通道、组件目录、协议服务器",
} as const;

/** 健康检查响应形状（骨架契约保留）：contract 层 example 用例锁定。 */
export const healthResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["status", "modules"],
  properties: {
    status: { type: "string", enum: ["ok"] },
    modules: { type: "integer", minimum: 0 },
  },
} as const;

export interface HealthResponse {
  status: "ok";
  modules: number;
}

export function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v["status"] === "ok" &&
    typeof v["modules"] === "number" &&
    Number.isInteger(v["modules"]) &&
    (v["modules"] as number) >= 0 &&
    Object.keys(v).length === 2
  );
}

export {
  applyPatch,
  deepClone,
  diffPatch,
  isPatchArray,
  jsonEquals,
  PatchError,
  type PatchOp,
} from "./jsonpatch.js";
export {
  PROTOCOL_VERSION,
  ProtocolEventTypes,
  RESUME_DECISIONS,
  parseProtocolEvent,
  textContentParts,
  APPROVAL_TIMEOUT_REASON,
  SERVED_FALLBACK_REASONS,
  runUsageFromFinished,
  servedUsageAttribution,
  marathonUsageFromFinished,
  MARATHON_OUTCOME_WHITELIST,
  mcpRunHealthFromFinished,
  MCP_RUN_ERROR_CLASSES,
  toRunUsage,
  validateResumeRequest,
  validateStateWriteRequest,
  type ContentPart,
  type InterruptKind,
  type InterruptPayloadView,
  type InterruptResolution,
  type ProtocolEvent,
  type ProtocolEventType,
  type ProtocolParseVerdict,
  type ResumeDecision,
  type ResumeRequest,
  type ResumeVerdict,
  type RunFinishedOutcome,
  type RunUsage,
  type ServedUsageAttribution,
  type MarathonRacerUsageView,
  type MarathonUsageView,
  type McpRunServerHealthView,
  type StateWriteRequest,
  type StateWriteVerdict,
  type SubagentErrorPayload,
  type SubagentFinishedPayload,
  type SubagentStartedPayload,
} from "./events.js";
export {
  STATE_PARTITIONS,
  SessionProjector,
  checkClientPatch,
  initialSharedState,
  partitionOwnerForPath,
  projectSession,
  summarizeSession,
  type ClientPatchVerdict,
  type InterruptStateView,
  type MessageView,
  type ProjectorOptions,
  type SessionSummary,
  type SharedState,
  type StatePartition,
  type ToolCardBilling,
  type ToolCardStatus,
  type ToolCardView,
  type UsageView,
} from "./state.js";
export { ProtocolBridge, type ProtocolListener } from "./bridge.js";
export {
  HOSTED_TICKET_HEADER,
  HOSTED_TICKET_SCOPE,
  HOSTED_TICKET_TTL_MS,
  HOSTED_USER_PREFIX,
  hostedSessionPrefix,
  hostedUserId,
  isHostedIdSegment,
  isHostedUserId,
  signHostedTicket,
  verifyHostedTicket,
  type HostedTicketFailure,
  type HostedTicketPayload,
  type HostedTicketVerdict,
} from "./hosted-ticket.js";
export {
  InterruptError,
  InterruptHub,
  invalidateApprovalsForTools,
  type InterruptOpenOptions,
  type PendingInterrupt,
  type PendingInterruptDetail,
  type PendingInterruptRecord,
  type PendingInterruptStore,
} from "./interrupts.js";
export {
  EXPOSURE_CHANGE_TIMEOUT_MS,
  EXPOSURE_LOG_SESSION,
  ExposureChangeError,
  ExposureChangeService,
  exposureChangeSummary,
  type ExposureChangeProposal,
} from "./exposure-changes.js";
export { ProtocolApprover } from "./approver.js";
export { RunPauseGate } from "./run-control.js";
export {
  assembleRunSnapshot,
  foldRunFacts,
  foldRunTimeline,
  type RunCockpitStatus,
  type RunControlFacts,
  type RunSnapshotView,
  type RunTimelineEntry,
  type RunTimelineKind,
} from "./run-view.js";
export {
  foldCostLedger,
  foldRunReview,
  type CostLedger,
  type CostLedgerCalibration,
  type RunReview,
  type RunReviewEntry,
  type RunReviewKind,
} from "./run-review.js";
export {
  buildReviewPrompt,
  parseReviewReply,
  reviewInputHash,
  ReviewNoteStore,
  ReviewReplyError,
  REVIEW_NOTE_TEMPLATE_VERSION,
  type ReviewNoteRecord,
  type ReviewVerdict,
  type RunReviewFace,
} from "./review-notes.js";
export {
  HOSTED_APPROVAL_TIMEOUT_DEFAULT_MS,
  approvalTimeoutOverrideFor,
} from "./approval-timeout.js";
export {
  ApprovalPushNotifier,
  PushService,
  PushSubscriptionStore,
  PushValidationError,
  base64urlDecode,
  base64urlEncode,
  buildApprovalPushPayload,
  createVapidAuthorization,
  encryptPushPayload,
  generateVapidKeys,
  loadOrCreateVapidKeys,
  pushActorKey,
  validatePushEndpoint,
  validateSubscriptionKeys,
  type ApprovalPushNotifierOptions,
  type ApprovalPushPayload,
  type ApprovalPushPhase,
  type PushEncryptionInjection,
  type PushFetch,
  type PushStats,
  type PushSubscriptionRecord,
  type VapidKeys,
} from "./push.js";
export {
  ApprovalGuard,
  type ApprovalCheck,
  type ApprovalDenyCode,
  type ApprovalGuardOptions,
  type ApprovalTicketPersistence,
  type ApprovalTicketSnapshot,
  type ApprovalTicketState,
  type ApprovalTicketView,
  type Mandate,
} from "./approval-guard.js";
export {
  PROTOCOL_SCHEMA_VERSION,
  ProtocolStore,
  ProtocolStoreError,
  type ActionRecord,
  type ActionState,
} from "./store.js";
export {
  ToolInvocationService,
  ToolInvocationError,
  newToolInvocationId,
  TOOL_INVOCATION_SESSION_PREFIX,
  type ToolInvocationRecord,
  type ToolInvocationResult,
  type ToolInvocationState,
  type ToolInvocationStore,
  type ToolInvocationView,
  type ToolDirectoryEntry,
} from "./tool-invocations.js";
export {
  ActionLedger,
  ActionLedgerError,
  deriveIdempotencyKey,
} from "./action-ledger.js";
export {
  blastRadiusTier,
  deriveApprovalAudit,
  deriveCorrectionProposals,
  derivePreReviewOutcomes,
  type ApprovalAudit,
  type ApproverStats,
  type BlastRadiusTier,
  type CorrectionProposal,
  type ModeApprovalStats,
  type PreReviewOutcomes,
  type PreReviewToolOutcomes,
  type SessionApprovalStats,
  type ToolApprovalStats,
} from "./audit.js";
export {
  APPROVAL_LIST_GLOBAL_SCOPE,
  APPROVAL_LIST_SESSION,
  ApprovalListError,
  ApprovalListService,
  siteOfCall,
  type ApprovalListKind,
  type ApprovalListMatch,
  type ApprovalListRule,
  type ApprovalListServiceOptions,
} from "./lists.js";
export {
  DISPATCH_LINEAGE_SESSION,
  DispatchLineageProvider,
  LineageError,
  type LineageEntry,
  type LineageRootResolver,
  type DispatchLineageProviderOptions,
} from "./lineage.js";
export {
  TaskClassGrantService,
  type TaskClassGrant,
  type TaskClassGrantServiceOptions,
} from "./task-class-grants.js";
export {
  PreReviewService,
  type ApprovalPreReview,
  type PreReviewAdvice,
  type PreReviewReason,
  type PreReviewServiceOptions,
  type PreReviewThresholds,
} from "./pre-review.js";
export {
  DelegationGateService,
  type DelegationGateOptions,
  type DelegationGateVerdict,
  type DelegationRunRecord,
} from "./delegation-gate.js";
export {
  approveSequentially,
  DEFAULT_HANGING_AFTER_MS,
  deriveApprovalQueue,
  presentApprovalQueue,
  type ApprovalQueueEntry,
  type ApprovalQueuePresentation,
  type SequentialApprovalItem,
  type SequentialApprovalResult,
} from "./queue.js";
export {
  derivePendingStack,
  presentPendingStack,
  PENDING_STACK_HANGING_AFTER_MS,
  type PendingCategory,
  type PendingDecideRoute,
  type PendingStackItem,
  type PendingStackPresentation,
  type PendingStackSources,
} from "./pending-stack.js";
export {
  BriefingService,
  BriefingStore,
  briefingEnabledFor,
  briefingTimeMinFor,
  deriveBriefingContent,
  localDateString,
  renderBriefingText,
  BRIEFING_ANCHOR_FALLBACK_MS,
  BRIEFING_DEFERRED_ALERT_STREAK,
  BRIEFING_DEFAULT_TIME_MIN,
  BRIEFING_DREAMING_RUNS_LIMIT,
  BRIEFING_RETENTION_PER_BOT,
  BRIEFING_TEXT_SOFT_LIMIT,
  type BriefingContent,
  type BriefingDelivery,
  type BriefingDeriveInput,
  type BriefingGenerateResult,
  type BriefingRecord,
  type BriefingRenderOptions,
  type BriefingServiceOptions,
  type BriefingSourceBundle,
  type BriefingStatus,
  type BriefingTrigger,
} from "./briefing.js";
export {
  createRunChecklistProvider,
  deriveRunChecklist,
  RUN_CHECKLIST_ITEM_LIMIT,
  type RunChecklistSources,
  type RunChecklistWindow,
} from "./run-checklist.js";
export {
  AssemblyService,
  deriveRunOutcome,
  isValidRiskClass,
  RunAssembly,
  RUN_INCOMPLETE_DENY_CODES,
  type AssemblyDeclarationEntry,
  type AssemblyExclusionEntry,
  type AssemblyManifest,
  type AssemblyRewriteEntry,
  type AssemblyServiceOptions,
  type DeniedRunCall,
  type ExternalToolDeclaration,
  type RunOutcomeDerivation,
} from "./assembly.js";
export {
  actionTypeKeyId,
  assessPromotion,
  compareDecimal,
  countSampledClean,
  DEFAULT_TRUST_THRESHOLDS,
  defaultTrustScope,
  deriveTrustCounts,
  deriveTrustLedger,
  envelopeAllows,
  listAutoExecutions,
  META_ACTION_TOOL_NAMES,
  neverPromoteReason,
  persistentGrantExcludedReason,
  TRUST_LEDGER_SESSION,
  TRUST_REASON_CODES,
  TrustError,
  TrustService,
  type ActionTypeKey,
  type AutoExecutionRecord,
  type DeriveTrustCountsOptions,
  type PromotionAssessment,
  type TrustCheck,
  type TrustCounts,
  type TrustEnvelope,
  type TrustErrorCode,
  type TrustGrant,
  type TrustLedgerOptions,
  type TrustLedgerRow,
  type TrustProposal,
  type TrustProposalStatus,
  type TrustServiceOptions,
  type TrustState,
  type TrustThresholds,
  type TrustTier,
  type TrustTransition,
  type TrustTransitionKind,
} from "./trust.js";
export {
  ComponentCatalog,
  DEFAULT_COMPONENTS,
  createDefaultCatalog,
  registerRenderTool,
  type CatalogComponent,
  type RenderVerdict,
} from "./catalog.js";
export {
  ASSET_VERSION,
  createProtocolServer,
  type AnswerCacheAdminFace,
  type InterruptAttributionView,
  type MemoryServerFace,
  type PluginsServerFace,
  type ProtocolServerHandle,
  type ProtocolServerOptions,
  type PushServerFace,
  type RunAccountContext,
  type RunAccountRosterEntry,
} from "./server.js";
export {
  createT33FaceRouter,
  hostedFaceAccessAllowed,
  hostedApprovalRuleOwned,
  hostedApprovalScopeOwned,
  isT33FacePath,
  billingRowsOf,
  type T33FacesOptions,
  type FaceContext,
} from "./faces.js";
export {
  protocolPlugin,
  type ProtocolPluginHandle,
  type ProtocolPluginOptions,
  type ProtocolService,
} from "./plugin.js";
export {
  MARATHON_INVALID,
  MARATHON_UNAVAILABLE,
  MARATHON_MAX_RACERS,
  MARATHON_DEFAULT_MAX_MS,
  MARATHON_SHADOW_MARKER,
  isMarathonShadowSessionId,
  marathonShadowSessionId,
  validateMarathon,
  type MarathonOptions,
  type MarathonVerdict,
} from "./marathon.js";
