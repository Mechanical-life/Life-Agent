// plugins 层：插件宿主（一期：链接/本地安装 + 钉版哈希 + 强制验签；市场后置）。
// 分工：manifest＝十组字段规范；signature＝Ed25519 验签与信任名单；
// permissions＝声明—授予分离；store＝注册表投影＋生命周期状态机；
// host＝安装管线/贡献注册/运行时调用（L0/L1）/密钥代调用/事件投递。

export const moduleInfo = {
  name: "plugins",
  layer: "L-plugins",
  responsibility: "第三方/自制插件的安装、验签、授权、运行与卸载",
} as const;

export {
  PLUGIN_HOST_VERSION,
  SUPPORTED_MANIFEST_VERSIONS,
  RESERVED_VENDORS,
  RESERVED_EXTENSION_POINTS,
  validateManifest,
  cleanPluginText,
  manifestHash,
  validateVersionRange,
  versionSatisfies,
  parseSemver,
  compareSemver,
  isDomainPattern,
  domainMatches,
  isLoopbackHost,
  eventPatternMatches,
  type PluginManifest,
  type PluginToolContribution,
  type PluginProviderContribution,
  type PluginSettingField,
  type PluginUiContribution,
  type PluginUiTarget,
  type PluginContributions,
  type PluginPermissions,
  type PluginSecretDeclaration,
  type ManifestVerdict,
} from "./manifest.js";
export {
  generateSignerKeyPair,
  signManifest,
  verifyBundle,
  signingPayload,
  type PluginBundle,
  type PluginSignature,
  type TrustList,
  type VerifyVerdict,
} from "./signature.js";
export {
  emptyGrants,
  fullGrants,
  normalizeGrants,
  validateGrants,
  escalationDiff,
  grantsSummary,
  type PluginGrants,
  type EscalationDiff,
} from "./permissions.js";
export {
  PluginStore,
  PluginStateError,
  canTransition,
  assertTransition,
  type PluginState,
  type PluginSource,
  type InstalledPlugin,
  type PendingUpdate,
} from "./store.js";
export {
  PluginHost,
  PluginError,
  PLUGIN_SESSION,
  type InstallOutcome,
  type InstallOptions,
  type PluginHostOptions,
  type PluginHostToolExecutor,
} from "./host.js";
export {
  HOST_CAPABILITY_VOCABULARY,
  HOST_COMPATIBILITY_PROFILE,
  SUPPORTED_RUNTIME_TIERS,
  evaluateGrantCompatibility,
  evaluatePluginCompatibility,
  requiredCapabilities,
  type PluginCompatReason,
  type PluginCompatReport,
} from "./compat.js";
export {
  AGENT_PLUGINS_SCHEMA,
  parseExternalPackage,
  importExternalPackageSkills,
  type ExternalPackageFiles,
  type ExternalManifestFormat,
  type ExternalConnectorDecl,
  type ExternalSkillComponent,
  type ExternalSkippedComponent,
  type ExternalManifestReport,
  type ExternalSkillImporter,
  type ExternalSkillImportOutcome,
} from "./external-manifest.js";
export {
  pluginsPlugin,
  type PluginsPluginHandle,
  type PluginsPluginOptions,
  type PluginsService,
} from "./plugin.js";
export {
  PLUGIN_ENTITLEMENT_DOMAIN,
  signEntitlementAssertion,
  verifyEntitlementAssertion,
  type EntitlementClaim,
  type EntitlementRefresher,
  type EntitlementVerifyFailure,
  type EntitlementVerifyVerdict,
  type PluginEntitlementAssertion,
} from "./entitlement.js";
export {
  createSitesEntitlementRefresher,
  type SitesEntitlementRefreshConfig,
} from "./entitlement-refresh.js";
export {
  PluginVisibilityService,
  foldBotPluginDisabled,
  type PluginCallCheck,
  type PluginVisibilityDeps,
} from "./visibility.js";
export {
  PluginSidebarService,
  type PluginSidebarDeps,
  type SidebarEntryView,
} from "./sidebar.js";
export {
  applyMarketEntitlement,
  runPluginInstallChain,
  type PluginInstallChainResult,
} from "./install-chain.js";
export {
  HostedPluginActions,
  type HostedPluginActionResult,
  type HostedPluginActionsDeps,
} from "./hosted-actions.js";
export {
  AUTO_INSTALL_SAFE_CAPABILITIES,
  MarketError,
  assessBundle,
  createMarketClient,
  evaluateAutoInstallPolicy,
  foldMarketOwnership,
  normalizeMarketBaseUrl,
  type AssessBundleOptions,
  type AutoInstallEvidence,
  type AutoInstallReason,
  type AutoInstallVerdict,
  type MarketCatalogRow,
  type MarketClient,
  type MarketFetch,
  type MarketOwnership,
} from "./market.js";
