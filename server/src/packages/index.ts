// 领域包层出口：清单校验/双登记/指纹在 manifest.ts，包名册/导入五
// 分支/启用集/包钉在 store.ts（批二十七）；注入注册表与渲染快照在
// injection.ts（批二十八）；配置面读面（需求登记/setup/档案兜底）
// 在 store.ts 读面与 profile-defaults.ts（批二十九）。
export {
  validatePackageManifest,
  parseReadmeMembers,
  checkDualRegistration,
  findReservedMarker,
  normalizeMemberFiles,
  packageContentHash,
  PACKAGE_RESERVED_MARKERS,
  type PackageManifest,
  type PackageManifestMemberDecl,
  type PackageManifestVerdict,
  type PackageInjectionSource,
} from "./manifest.js";
export {
  PackageStore,
  PACKAGE_SESSION,
  PACKAGE_RESIDENT_CAP,
  PACKAGE_TURN_CAP,
  type PackageBundle,
  type PackageStatus,
  type DomainPackageRecord,
  type PackageMemberEntry,
  type PackageRefusedComponent,
  type PackagePendingUpdate,
  type PackageCandidateMember,
  type PackageImportOutcome,
  type PackageGateCode,
  type PackageRequirements,
  type PackageSetupView,
  type PackageStoreSnapshot,
} from "./store.js";
export { persistPackageStore, loadPackageStore } from "./persistence.js";
export {
  resolveBotProfileWithPackageDefaults,
  effectiveGenerationParams,
  PACKAGE_PROFILE_OPEN_TABS,
  type PackageProfileResolution,
  type EffectiveGenerationParams,
  type ProfileReasoningEffort,
} from "./profile-defaults.js";
export {
  PackageInjectionRegistry,
  PackageInjector,
  injectionTextFingerprint,
  PACKAGE_RESIDENT_TOTAL_CAP,
  PACKAGE_TURN_TOTAL_CAP,
  type PackageRegistration,
} from "./injection.js";
