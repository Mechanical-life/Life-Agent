// sandbox 层：沙箱执行面（批 3）——工作区守卫（路径收口）、风险分级
// 与审批策略引擎（与工作区档位正交存储）、进程级隔离运行器。
// container 档仅接口留形（ContainerBackend），调用即拒（fail-closed）。

export const moduleInfo = {
  name: "sandbox",
  layer: "L-sandbox",
  responsibility: "工作区守卫、审批策略引擎、进程级沙箱执行、资源限额",
} as const;

export {
  WorkspaceGuard,
  WorkspaceError,
  type WorkspacePolicy,
  type WorkspaceTier,
  type WorkspaceErrorCode,
} from "./workspace.js";
export {
  ApprovalPolicy,
  matchDangerousCommand,
  normalizeCommandText,
  type ApprovalPolicyOptions,
  type PolicyDecision,
  type PolicyQuery,
  type PolicyVerdict,
  type RiskClass,
} from "./policy.js";
export {
  ProcessBackend,
  ContainerBackend,
  SandboxError,
  backendForTier,
  createAllowlistSimulationBackend,
  hostAllowed,
  scrubSandboxEnv,
  startAllowlistProxy,
  sandboxTierInfo,
  type NetworkMode,
  type ProcessBackendOptions,
  type RunOutcome,
  type RunSpec,
  type SandboxBackend,
  type SandboxErrorCode,
  type SandboxTierInfo,
} from "./runner.js";
export {
  WindowsProcessBackend,
  buildWindowsJobScript,
  WINDOWS_TIER,
  WINDOWS_NETWORK_DOWNGRADE_NOTE,
  type SpawnPowerShell,
  type WindowsJobResult,
  type WindowsJobSpec,
  type WindowsNetworkPolicy,
  type WindowsProcessBackendOptions,
} from "./windows-job.js";
