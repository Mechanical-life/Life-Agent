// dispatch/（T-31 F5）：分派运行时的 A2A 适配层——JCS 规范化、
// Agent Card 生成与签名、本地分派运行时、A2A 入站 JSON-RPC 面
// 与出站客户端。分派语义只有一份（kernel/loop 的 DispatchOrder/
// DispatchResult/DispatchTaskExecutor），本层只是 transport。
export { canonicalizeJson } from "./jcs.js";
export {
  buildAgentCard,
  signAgentCard,
  verifySignedAgentCard,
  signedCardDocument,
  verifySignedCardDocument,
  type A2aAgentCard,
  type A2aCardConfig,
  type A2aSupportedInterface,
  type SignedAgentCard,
} from "./card.js";
export {
  LocalDispatchRuntime,
  DispatchTaskNotFoundError,
  dispatchExecutorOf,
  subagentRunIdForOrder,
  subagentRunIdForRemoteTask,
  type DispatchRunner,
  type DispatchRunnerContext,
  type SubagentLifecycleEvent,
} from "./runtime.js";
export {
  PersistentDispatchRuntime,
  newDispatchTaskId,
  type DispatchTaskRecord,
  type DispatchTaskStore,
} from "./persistent-runtime.js";
export {
  handleA2aJsonRpc,
  handleAgentCardRequest,
  type A2aServerDeps,
  type A2aWaitingProjection,
  type JsonRpcResponse,
} from "./server.js";
export {
  RemoteA2aExecutor,
  discoverRemoteAgent,
  REMOTE_RESULT_TEXT_MAX_CHARS,
  type RemoteA2aOptions,
  type RemoteDescriptorView,
} from "./client.js";
export {
  ExternalAgentRegistry,
  ExternalAgentError,
  createGuardedA2aFetch,
  guardedTimeoutMs,
  summarizeAgentCard,
  assertPublicCardUrl,
  externalAgentVisibleToUser,
  type CachedAgentCard,
  type ExternalAgentRecord,
  type ExternalAgentStore,
  type ExternalAgentChange,
  type ExternalAgentRegistryOptions,
  type GuardedA2aFetchOptions,
} from "./external-agents.js";
