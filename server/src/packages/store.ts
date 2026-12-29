// 领域包名册（T-84 批二十七，D-1＝A 一等记录）：与技能/插件名册并列
// 的包记录面——导入五分支（首装/幂等/同版异指纹/高版/低版）、更新整
// 包原子替换、卸载（D-5＝A）、per-bot 启用集、包钉 sourcePin 与成员
// contentHash 清单、Rechecker targets 出口。注入点与注册表运行时归
// 批二十八；配置面读面（面 2/§十需求登记、setup 读面、versionFloor
// 登记）与 faces 归批二十九（本文件 requirementsOf/setupOf）。
//
// 纪律：
// - 成员技能一律走 SkillStore.importSkill 原准入、以 draft 入册；启用
//   走 SkillStore.enableGate 原闸顺序（扫描→确认→功能关），包层只在
//   其前加包级检查（存在/未卸载/D-3 单包注入上限），不新开提权路。
// - 钉移动纪律沿批十一：钉只许被「内容真的换了」的显式重导入（走更
//   新确认）或被接受的更新移动，移动必落 PackageSourcePinChanged＋
//   显式告警；幂等重投递钉不动（来源已漂移只告警）；无 commit 的新
//   内容丢钉必告警。
// - 更新整包原子：候选先全量预校验（清单/双登记/成员文档）再挂起；
//   接受时成员同步带回滚——任一成员入册失败，已入册的新成员撤除、
//   旧成员与旧记录分毫不动。

import { EventTypes } from "../kernel/events.js";
import {
  checkSourcePin as checkPin,
  extractCommitFromRef,
  isCommitSha,
  makeSourcePin,
  type SourcePin,
  type SourcePinCheck,
} from "../kernel/source-pin.js";
import type { SourcePinRecheckTarget } from "../kernel/source-pin-recheck.js";
import { compareSemver } from "../plugins/manifest.js";
import { stableStringify } from "../tools/validate.js";
import { parseSkillDoc } from "../skills/doc.js";
import {
  SkillStore,
  skillContentHash,
  type SkillFile,
  type SkillGateCode,
  type SkillStatus,
} from "../skills/store.js";
import {
  checkDualRegistration,
  findReservedMarker,
  normalizeMemberFiles,
  packageContentHash,
  packageContentHashLegacyV1,
  parseReadmeMembers,
  validatePackageManifest,
  type PackageManifest,
} from "./manifest.js";
import { isRecord as isRecord105 } from "../runtime/is-plain-object.js"; /* D76 */
import { getRecordCopy } from "../runtime/record-copy.js"; /* D149 */
import { callIsolatedHook, notifyPersistHook } from "../runtime/persist-guard.js"; /* D151+D155 */
import { objectKeyCount } from "../runtime/object-key-count.js"; /* D206 */
import { structuredCloneValue } from "../runtime/structured-clone-value.js"; /* D208 */
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { objectFromEntries } from "../runtime/object-from-entries.js"; /* D262 */

/** 包事件的建议会话名（装配侧把 note 桥到 EventLog 时用）。 */
export const PACKAGE_SESSION = "packages";
/** D-3 数字：常驻注入单包上限（字符）——超限在启用时响亮拒绝。 */
export const PACKAGE_RESIDENT_CAP = 2000;
/** D-3 数字：轮次注入单包上限（字符）。 */
export const PACKAGE_TURN_CAP = 1000;

/** 导入输入束：清单原文（未校验）＋README 全文＋成员内容＋包内文件。 */
export interface PackageBundle {
  manifest: unknown;
  readme: string;
  members: Record<
    string,
    { content: string; files?: readonly { name?: string; content?: string }[] }
  >;
  /** 包内文件表（注入 {file} 声明按路径在此解析）。 */
  files?: Record<string, string>;
  sourcePin?: { commit: string; source?: string };
  sourceDetail?: string;
}

export type PackageStatus = "installed" | "uninstalled";

export interface PackageMemberEntry {
  name: string;
  /** 清单声明的成员版本串（未推广成员为空串——它不在清单成员表里）。 */
  version: string;
  skillId: string;
  contentHash: string;
  /** 推广分层标记（§2.2）：true＝推广集（双登记）；false＝包内草稿区。 */
  promoted: boolean;
}

export interface PackageRefusedComponent {
  point: "resident" | "turn";
  marker: string;
}

/** 挂起中的更新候选：全量预校验已过的完整候选，接受时才落册。 */
export interface PackagePendingUpdate {
  manifest: PackageManifest;
  members: PackageCandidateMember[];
  injection: { resident?: string; turn?: string };
  refusedComponents: PackageRefusedComponent[];
  contentHash: string;
  seenCommit: string | null;
  sourceText: string;
  fromVersion: string;
  /** 三方比对定位出的漂移成员（内容变化/新增/移除）。 */
  driftedMembers: string[];
  stagedAt: number;
}

export interface PackageCandidateMember {
  name: string;
  version: string;
  promoted: boolean;
  content: string;
  files: SkillFile[];
  contentHash: string;
}

export interface DomainPackageRecord {
  id: string;
  ownerId: string;
  name: string;
  version: string;
  description: string;
  category: string;
  status: PackageStatus;
  manifest: PackageManifest;
  members: PackageMemberEntry[];
  /** 已接受的注入声明文本（命中保留标记的部件不在此列，见 refusedComponents）。 */
  injection: { resident?: string; turn?: string };
  refusedComponents: PackageRefusedComponent[];
  /** 面 2 能力需求登记（只登记，不生效）。 */
  capabilities: string[];
  /** 面 4 出厂默认片段（原样保存；读取兜底归批二十九）。 */
  profileDefaults?: Record<string, unknown>;
  evalsRef?: string;
  setupMember?: string;
  /** §十裁定（批二十九）：包声明的框架版本下限——只登记，不作硬闸。 */
  versionFloor?: string;
  /** 包内容指纹（packageContentHash）：幂等判定与三方比对的基准。 */
  contentHash: string;
  sourcePin?: SourcePin;
  sourceDetail: string;
  pendingUpdate?: PackagePendingUpdate;
  createdAt: number;
  updatedAt: number;
}

export interface PackageImportOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  issues?: string[];
  record?: DomainPackageRecord;
  created?: boolean;
  staged?: { fromVersion: string; toVersion: string; driftedMembers: string[] };
  warnings: string[];
}

export type PackageGateCode =
  | SkillGateCode
  | "errPackageNotFound"
  | "errPackageUninstalled"
  | "errPackageResidentTooLong"
  | "errPackageTurnTooLong";

/**
 * 包名册快照（T-84 批三十五）：落盘形状——记录本体（含挂起更新候
 * 选的成员正文，候选不在技能名册里、正文只能随包名册走）＋per-bot
 * 启用集；记录序即落册序（注入注册序），恢复必须原样保序。恢复的
 * 纪律在 PackageStore.restoreFrom：逐包重算 packageContentHash 与
 * 记录落盘值比对、挂起候选逐成员重算 contentHash、成员引用对技能
 * 名册做结构对位（存在＋反向 packageId＋同名）——任一不符响亮拒
 * 收、整表不恢复。成员正文本身的指纹复算归技能名册自己的恢复纪
 * 律（批三十四），包面不重复验正文，只验自身指纹与结构引用。
 */
export interface PackageStoreSnapshot {
  version: 1;
  records: DomainPackageRecord[];
  /** botId → 有序启用行。 */
  enablement: Record<string, { packageId: string; enabled: boolean }[]>;
}

/**
 * 面 2＋§十 需求登记读面（批二十九）：包声明的能力需求与框架版本
 * 下限都只是**登记**——advisory 逐条说明登记了什么、为何不生效；
 * 启用闸（enableGate）不读本面，需求不满足不拦启用、不改路由。
 */
export interface PackageRequirements {
  packageId: string;
  /** 面 2 能力需求登记（D-6＝A：只登记＋启用前提示）。 */
  capabilities: string[];
  /** §十裁定：包声明的框架版本下限（只登记＋启用前提示，不作硬闸）。 */
  versionFloor?: string;
  /** 启用前提示的人读注记（登记内容＋不生效的口径说明）。 */
  advisory: string[];
}

/**
 * setup 读面（批二十九，§十裁定落形）：setup 生成物就是一名普通
 * 成员技能——本视图只指出它是谁、现在是什么状态；它在技能名册
 * 里是 draft 还是 active、过不过闸，与任何其他成员完全同规矩，
 * setup 身份本身不授予指派、不绕启用闸、无任何特权。
 */
export interface PackageSetupView {
  packageId: string;
  /** setup 所指名的成员技能名（清单 setup 字段原文）。 */
  member: string;
  skillId: string;
  /** 该成员在技能名册中的现行状态（记录被移除时为 "missing"）。 */
  skillStatus: SkillStatus | "missing";
  /** 是否推广集成员（决定它是否受包启用闸与指派面覆盖）。 */
  promoted: boolean;
}

/* loop105: persisted-shape helpers (restore must refuse dirty shapes
 * loudly instead of crashing later in enable/inject paths). */
const MEMBER_NAME_RE105 = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HEX64_RE105 = /^[0-9a-f]{64}$/;

interface PreparedPackage {
  manifest: PackageManifest;
  members: PackageCandidateMember[];
  injection: { resident?: string; turn?: string };
  refusedComponents: PackageRefusedComponent[];
  contentHash: string;
  /** loop105: legacy v1 hash of the same content, for idempotent
   * re-import against records persisted before the v2 framing. */
  legacyContentHash: string;
  warnings: string[];
}

type PrepareResult =
  | { ok: true; prepared: PreparedPackage }
  | { ok: false; code: string; message: string; issues: string[] };

export class PackageStore {
  private readonly records = new Map<string, DomainPackageRecord>();
  /** per-bot 启用集（与技能指派同构：botId → 有序行）。 */
  private readonly enablement = new Map<string, { packageId: string; enabled: boolean }[]>();
  private readonly skills: SkillStore;
  private readonly noteFn: ((type: string, data: Record<string, unknown>) => void) | undefined;
  private readonly onPersist: (() => void) | undefined;

  constructor(options: {
    skills: SkillStore;
    note?: (type: string, data: Record<string, unknown>) => void;
    /**
     * 持久化通知（T-84 批三十五）：每次名册状态变更落定后调用一
     * 次，装配侧据此整表落盘。必须覆盖全部变更点——导入（首装落
     * 册／挂起更新）、更新裁决（接受／拒绝）、卸载、启用集开关；
     * 幂等重投递与被拒导入不改状态、不触发。钩子放在 store 本体而
     * 非调用点：faces 现只有读面，将来任何写入口落到本实例都自动
     * 落盘（批三十四技能面教训）。恢复（restoreFrom）是载入动作，
     * 不触发本钩子。
     */
    onPersist?: () => void;
  }) {
    this.skills = options.skills;
    this.noteFn = options.note;
    this.onPersist = options.onPersist;
  }

  private note(type: string, data: Record<string, unknown>): void {
    callIsolatedHook(this, () => this.noteFn, type, data); /* D155 */
  }

  private notifyPersist(): void {
    notifyPersistHook(this, this.onPersist); /* D151 */
  }

  private noteRejected(packageId: string, code: string, issues: string[]): void {
    this.note(EventTypes.PackageRejected, { package: packageId, code, issues });
  }

  get(id: string): DomainPackageRecord | undefined {
    return getRecordCopy(this.records, id); /* D149 */
  }

  list(): DomainPackageRecord[] {
    return [...this.records.values()].map((r) => ({ ...r }));
  }

  /* ---------------- prepare（全量预校验，零副作用） ---------------- */

  private prepare(bundle: PackageBundle): PrepareResult {
    /* loop105: runtime-dirty bundles refuse, never throw. */
    if (!isRecord105(bundle) || !isRecord105(bundle.members ?? {})) {
      const issues = ["bundle: must be an object with a members table"];
      return { ok: false, code: "manifest-invalid", message: issues[0] as string, issues };
    }
    if (objectKeyCount(bundle.members ?? {}) > 256) {
      const issues = ["bundle.members: at most 256 bundled members"];
      return { ok: false, code: "manifest-invalid", message: issues[0] as string, issues };
    }
    const verdict = validatePackageManifest(bundle.manifest);
    if (!verdict.ok) {
      return {
        ok: false,
        code: verdict.code,
        message: `package manifest rejected (${verdict.issues.length} issue(s))`,
        issues: verdict.issues,
      };
    }
    const manifest = verdict.manifest;
    const bundleMembers = bundle.members ?? {};
    const bundleNames = new Set(Object.keys(bundleMembers));
    const registrationIssues = checkDualRegistration(
      manifest.members,
      parseReadmeMembers(typeof bundle.readme === "string" ? bundle.readme : ""),
      bundleNames,
    );
    if (registrationIssues.length > 0) {
      return {
        ok: false,
        code: "registration-mismatch",
        message: "dual-registration invariant violated (§2.4) — nothing was imported",
        issues: registrationIssues,
      };
    }
    const memberIssues: string[] = [];
    if (manifest.setup !== undefined && !bundleNames.has(manifest.setup)) {
      memberIssues.push(`setup: "${manifest.setup}" does not name a bundled member skill`);
    }
    const declByName = newMap(manifest.members.map((m) => [m.name, m.version]));
    const members: PackageCandidateMember[] = [];
    for (const [memberName, entry] of Object.entries(bundleMembers)) {
      const content = entry?.content;
      if (typeof content !== "string") {
        memberIssues.push(`members.${memberName}: skill content must be a string`);
        continue;
      }
      let parsedName: string;
      try {
        parsedName = parseSkillDoc(content).name;
      } catch (err) {
        memberIssues.push(`members.${memberName}: ${(err as Error).message}`);
        continue;
      }
      if (parsedName !== memberName) {
        memberIssues.push(
          `members.${memberName}: SKILL.md declares name "${parsedName}" — bundle key and document name must agree`,
        );
        continue;
      }
      if (entry.files !== undefined && !Array.isArray(entry.files)) {
        memberIssues.push(`members.${memberName}: files must be an array`);
        continue;
      }
      const files = normalizeMemberFiles(entry.files);
      members.push({
        name: memberName,
        version: declByName.get(memberName) ?? "",
        promoted: declByName.has(memberName),
        content,
        files,
        contentHash: skillContentHash(content, files),
      });
    }
    if (memberIssues.length > 0) {
      return {
        ok: false,
        code: "member-invalid",
        message: "one or more member skills failed pre-validation — nothing was imported",
        issues: memberIssues,
      };
    }
    // 注入声明解析＋保留标记扫描：命中标记只拒该部件（§2.3 第 6 条），
    // 包本体照常；被拒部件在记录上留 refusedComponents 证据＋响亮告警。
    const injection: { resident?: string; turn?: string } = {};
    const refusedComponents: PackageRefusedComponent[] = [];
    const warnings: string[] = [];
    for (const point of ["resident", "turn"] as const) {
      const src = manifest.injection?.[point];
      if (!src) continue;
      let text: string | undefined;
      if ("text" in src) {
        text = src.text;
      } else {
        /* loop105: own-property + string only — {file:"__proto__"} or
         * {file:"constructor"} used to resolve through the prototype
         * chain and crash the marker scan; non-string values likewise. */
        const filesTable = isRecord105(bundle.files) ? bundle.files : {};
        text = Object.hasOwn(filesTable, src.file) ? filesTable[src.file] : undefined;
        if (typeof text !== "string") {
          return {
            ok: false,
            code: "manifest-invalid",
            message: `injection.${point}: file "${src.file}" not found in the bundle`,
            issues: [`injection.${point}: file "${src.file}" not found in the bundle`],
          };
        }
      }
      const marker = findReservedMarker(text);
      if (marker) {
        refusedComponents.push({ point, marker });
        warnings.push(
          `injection.${point} refused: the text contains the framework-reserved marker "${marker}" (§2.3 — package content must not impersonate framework identity); the rest of the package is unaffected`,
        );
        continue;
      }
      injection[point] = text;
    }
    const hashInput = {
      manifest,
      memberHashes: members.map((m) => ({ name: m.name, contentHash: m.contentHash })),
      ...(injection.resident !== undefined ? { resident: injection.resident } : {}),
      ...(injection.turn !== undefined ? { turn: injection.turn } : {}),
    };
    const contentHash = packageContentHash(hashInput);
    const legacyContentHash = packageContentHashLegacyV1(hashInput);
    return {
      ok: true,
      prepared: { manifest, members, injection, refusedComponents, contentHash, legacyContentHash, warnings },
    };
  }

  /* ---------------- member sync（带回滚的成员落册） ---------------- */

  /**
   * 把候选成员同步进技能名册：同名同指纹的旧成员记录原样保留（其
   * 生命周期/确认绑定不被无谓重置）；新增或内容变化的成员以 draft
   * 重新走 importSkill 原准入；候选里消失的旧成员记录移除。任一入册
   * 抛错＝已入册的新成员全部撤除后原样抛出（整包原子）。
   */
  private applyMembers(
    packageId: string,
    ownerId: string,
    previous: readonly PackageMemberEntry[],
    candidates: readonly PackageCandidateMember[],
    now: number,
  ): PackageMemberEntry[] {
    const importedIds: string[] = [];
    const result: PackageMemberEntry[] = [];
    const kept = new Set<string>();
    try {
      for (const candidate of candidates) {
        const prev = previous.find(
          (e) => e.name === candidate.name && e.contentHash === candidate.contentHash,
        );
        if (prev) {
          result.push({
            name: candidate.name,
            version: candidate.version,
            skillId: prev.skillId,
            contentHash: candidate.contentHash,
            promoted: candidate.promoted,
          });
          kept.add(prev.skillId);
          continue;
        }
        const record = this.skills.importSkill({
          ownerId,
          content: candidate.content,
          files: candidate.files,
          sourceType: "package",
          sourceDetail: packageId,
          status: "draft",
          packageId,
          now,
        });
        importedIds.push(record.id);
        kept.add(record.id);
        result.push({
          name: candidate.name,
          version: candidate.version,
          skillId: record.id,
          contentHash: record.contentHash,
          promoted: candidate.promoted,
        });
      }
    } catch (err) {
      for (const id of importedIds) this.skills.remove(id);
      throw err;
    }
    for (const prev of previous) {
      if (!kept.has(prev.skillId)) this.skills.remove(prev.skillId);
    }
    return result;
  }

  /* ---------------- import（五分支） ---------------- */

  importPackage(
    bundle: PackageBundle,
    options: { ownerId: string; now?: number },
  ): PackageImportOutcome {
    /* loop105: NaN/Infinity clocks and empty owners must not land in
     * the registry (a NaN timestamp serializes to null and bricks the
     * next restore). */
    const now =
      typeof options?.now === "number" && Number.isFinite(options.now)
        ? options.now
        : Date.now();
    if (typeof options?.ownerId !== "string" || options.ownerId.trim() === "") {
      return { ok: false, code: "owner-invalid", message: "ownerId must be a non-empty string", warnings: [] };
    }
    const claimedId =
      typeof (bundle as { manifest?: { id?: unknown } } | null)?.manifest?.id === "string"
        ? ((bundle.manifest as { id: string }).id as string)
        : "(unknown)";
    const prep = this.prepare(bundle);
    if (!prep.ok) {
      this.noteRejected(claimedId, prep.code, prep.issues);
      return { ok: false, code: prep.code, message: prep.message, issues: prep.issues, warnings: [] };
    }
    const prepared = prep.prepared;
    const id = prepared.manifest.id;
    // 钉源解析：显式钉优先；否则从来源引用里提取 commit。
    if (bundle.sourcePin && !isCommitSha(bundle.sourcePin.commit)) {
      const message = "sourcePin.commit is not a full 40-char commit sha";
      const issues = [message];
      this.noteRejected(id, "source-commit-invalid", issues);
      return { ok: false, code: "source-commit-invalid", message, issues, warnings: [] };
    }
    const sourceText =
      bundle.sourcePin?.source ?? bundle.sourceDetail ?? prepared.manifest.source ?? "";
    const seenCommit =
      bundle.sourcePin?.commit ??
      extractCommitFromRef(bundle.sourceDetail ?? prepared.manifest.source ?? "");
    const existing = this.records.get(id);

    // 分支一：首装（含卸载后重装——旧记录只作 createdAt 与同指纹成员
    // 记录的复用基底，其余按全新包落册）。
    if (!existing || existing.status === "uninstalled") {
      let members: PackageMemberEntry[];
      try {
        members = this.applyMembers(
          id,
          options.ownerId,
          existing?.status === "uninstalled" ? existing.members : [],
          prepared.members,
          now,
        );
      } catch (err) {
        return {
          ok: false,
          code: "member-invalid",
          message: `member import failed and was rolled back: ${(err as Error).message}`,
          warnings: [],
        };
      }
      const record: DomainPackageRecord = {
        id,
        ownerId: options.ownerId,
        name: prepared.manifest.name,
        version: prepared.manifest.version,
        description: prepared.manifest.description,
        category: prepared.manifest.category,
        status: "installed",
        manifest: prepared.manifest,
        members,
        injection: prepared.injection,
        refusedComponents: prepared.refusedComponents,
        capabilities: prepared.manifest.capabilities,
        ...(prepared.manifest.profileDefaults !== undefined
          ? { profileDefaults: prepared.manifest.profileDefaults }
          : {}),
        ...(prepared.manifest.evals !== undefined ? { evalsRef: prepared.manifest.evals } : {}),
        ...(prepared.manifest.setup !== undefined ? { setupMember: prepared.manifest.setup } : {}),
        ...(prepared.manifest.versionFloor !== undefined
          ? { versionFloor: prepared.manifest.versionFloor }
          : {}),
        contentHash: prepared.contentHash,
        ...(seenCommit ? { sourcePin: makeSourcePin(seenCommit, sourceText, now) } : {}),
        sourceDetail: sourceText,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      this.records.set(id, record);
      this.notifyPersist();
      this.note(EventTypes.PackageImported, {
        package: id,
        created: true,
        version: record.version,
        members: members.map((m) => m.name),
        contentHash: record.contentHash,
      });
      return { ok: true, record: { ...record }, created: true, warnings: [...prepared.warnings] };
    }

    if (existing.pendingUpdate) {
      const message = `package "${id}" already has a staged update (${existing.pendingUpdate.fromVersion} → ${existing.pendingUpdate.manifest.version}); resolve it before importing again`;
      this.noteRejected(id, "update-already-staged", [message]);
      return { ok: false, code: "update-already-staged", message, warnings: [] };
    }

    const cmp = compareSemver(prepared.manifest.version, existing.version);
    // 分支五：低版拒收。
    if (cmp < 0) {
      const message = `package "${id}" version ${prepared.manifest.version} is below the installed ${existing.version} — downgrades are refused`;
      this.noteRejected(id, "version-downgrade", [message]);
      return { ok: false, code: "version-downgrade", message, warnings: [] };
    }
    const pinCheck = checkPin(existing.sourcePin, seenCommit);
    // 分支二：同版同指纹＝幂等。钉不动；来源已漂移只告警。
    if (
      cmp === 0 &&
      (prepared.contentHash === existing.contentHash ||
        prepared.legacyContentHash === existing.contentHash)
    ) {
      /* loop105: upgrade a legacy v1 hash in place on idempotent
       * re-delivery so the registry converges on v2 framing. */
      if (existing.contentHash !== prepared.contentHash) {
        existing.contentHash = prepared.contentHash;
        this.notifyPersist();
      }
      const warnings = [...prepared.warnings];
      if (pinCheck.status === "changed") {
        warnings.push(
          `source pin NOT moved: the package content is identical to the installed one, but the source now points at ${pinCheck.seenCommit} while the pin stays at ${pinCheck.pin.commit} — an identical re-delivery never moves a pin`,
        );
      } else if (pinCheck.status === "unpinned-fetch") {
        warnings.push(
          "this delivery carries no source commit; the existing source pin was left untouched (content is identical)",
        );
      }
      return { ok: true, record: { ...existing }, created: false, warnings };
    }
    // 分支三/四：同版异指纹或高版＝挂起待确认，确认前现行包分毫不动。
    const driftedMembers = diffMembers(existing.members, prepared.members);
    existing.pendingUpdate = {
      manifest: prepared.manifest,
      members: prepared.members,
      injection: prepared.injection,
      refusedComponents: prepared.refusedComponents,
      contentHash: prepared.contentHash,
      seenCommit,
      sourceText,
      fromVersion: existing.version,
      driftedMembers,
      stagedAt: now,
    };
    existing.updatedAt = now;
    this.notifyPersist();
    const warnings = [...prepared.warnings];
    if (pinCheck.status === "changed") {
      warnings.push(
        `the update's source commit ${pinCheck.seenCommit} differs from the pinned ${pinCheck.pin.commit}; the pin moves only if this update is accepted`,
      );
    } else if (pinCheck.status === "unpinned-fetch") {
      warnings.push(
        "the update carries no source commit; accepting it drops the existing source pin",
      );
    }
    this.note(EventTypes.PackageUpdateStaged, {
      package: id,
      fromVersion: existing.version,
      toVersion: prepared.manifest.version,
      sameVersion: cmp === 0,
      driftedMembers,
    });
    return {
      ok: true,
      record: { ...existing },
      created: false,
      staged: { fromVersion: existing.version, toVersion: prepared.manifest.version, driftedMembers },
      warnings,
    };
  }

  /* ---------------- update resolution ---------------- */

  resolveUpdate(
    id: string,
    accept: boolean,
    options: { now?: number } = {},
  ): PackageImportOutcome {
    const now =
      typeof options?.now === "number" && Number.isFinite(options.now)
        ? options.now
        : Date.now();
    const record = this.records.get(id);
    if (!record) {
      return { ok: false, code: "package-not-found", message: `unknown package "${id}"`, warnings: [] };
    }
    /* loop105: a staged update on an uninstalled package (only
     * reachable via a crafted restore) must not silently apply. */
    if (record.status === "uninstalled") {
      return { ok: false, code: "package-uninstalled", message: `package "${id}" is uninstalled`, warnings: [] };
    }
    const pending = record.pendingUpdate;
    if (!pending) {
      return {
        ok: false,
        code: "no-pending-update",
        message: `package "${id}" has no staged update`,
        warnings: [],
      };
    }
    if (!accept) {
      delete record.pendingUpdate;
      record.updatedAt = now;
      this.notifyPersist();
      this.note(EventTypes.PackageUpdateResolved, {
        package: id,
        accepted: false,
        fromVersion: pending.fromVersion,
        toVersion: pending.manifest.version,
      });
      return { ok: true, record: { ...record }, warnings: [] };
    }
    const previousMembers = record.members;
    let members: PackageMemberEntry[];
    try {
      members = this.applyMembers(id, record.ownerId, previousMembers, pending.members, now);
    } catch (err) {
      // 原子性：候选成员入册失败已回滚，现行包与挂起候选都原样保留，
      // 操作者可修正来源后重试或拒绝。
      return {
        ok: false,
        code: "member-invalid",
        message: `update apply failed and was rolled back; the installed package is unchanged: ${(err as Error).message}`,
        warnings: [],
      };
    }
    const warnings: string[] = [];
    const prevPin = record.sourcePin;
    if (pending.seenCommit) {
      if (!prevPin || prevPin.commit !== pending.seenCommit) {
        record.sourcePin = makeSourcePin(pending.seenCommit, pending.sourceText, now);
        if (prevPin) {
          this.note(EventTypes.PackageSourcePinChanged, {
            package: id,
            from: prevPin.commit,
            to: pending.seenCommit,
            via: "update",
          });
          warnings.push(
            `source pin moved ${prevPin.commit} → ${pending.seenCommit} (accepted update)`,
          );
        }
      }
    } else if (prevPin) {
      delete record.sourcePin;
      this.note(EventTypes.PackageSourcePinChanged, {
        package: id,
        from: prevPin.commit,
        to: null,
        via: "update",
      });
      warnings.push(
        "the accepted update carries no source commit — the previous source pin was dropped",
      );
    }
    record.manifest = pending.manifest;
    record.name = pending.manifest.name;
    record.version = pending.manifest.version;
    record.description = pending.manifest.description;
    record.category = pending.manifest.category;
    record.members = members;
    record.injection = pending.injection;
    record.refusedComponents = pending.refusedComponents;
    record.capabilities = pending.manifest.capabilities;
    if (pending.manifest.profileDefaults !== undefined) {
      record.profileDefaults = pending.manifest.profileDefaults;
    } else {
      delete record.profileDefaults;
    }
    if (pending.manifest.evals !== undefined) record.evalsRef = pending.manifest.evals;
    else delete record.evalsRef;
    if (pending.manifest.setup !== undefined) record.setupMember = pending.manifest.setup;
    else delete record.setupMember;
    if (pending.manifest.versionFloor !== undefined) {
      record.versionFloor = pending.manifest.versionFloor;
    } else {
      delete record.versionFloor;
    }
    record.contentHash = pending.contentHash;
    record.sourceDetail = pending.sourceText;
    delete record.pendingUpdate;
    record.updatedAt = now;
    this.notifyPersist();
    // 指派面同步：已移除成员的指派已随 SkillStore.remove 剥离；新成员
    // 只在已 active 时补指派到原已启用该包的 bot（draft 成员等启用闸）。
    const previousIds = new Set(previousMembers.map((m) => m.skillId));
    for (const [botId, rows] of this.enablement) {
      if (!rows.some((r) => r.packageId === id && r.enabled)) continue;
      for (const member of members) {
        if (!member.promoted || previousIds.has(member.skillId)) continue;
        const skill = this.skills.get(member.skillId);
        if (skill?.status === "active") this.skills.assign(member.skillId, botId, true);
      }
    }
    this.note(EventTypes.PackageUpdateResolved, {
      package: id,
      accepted: true,
      fromVersion: pending.fromVersion,
      toVersion: record.version,
      driftedMembers: pending.driftedMembers,
    });
    return { ok: true, record: { ...record }, warnings };
  }

  /* ---------------- uninstall（D-5＝A） ---------------- */

  uninstall(id: string, options: { now?: number } = {}): PackageImportOutcome {
    const now =
      typeof options?.now === "number" && Number.isFinite(options.now)
        ? options.now
        : Date.now();
    const record = this.records.get(id);
    if (!record) {
      return { ok: false, code: "package-not-found", message: `unknown package "${id}"`, warnings: [] };
    }
    if (record.status === "uninstalled") {
      return {
        ok: false,
        code: "already-uninstalled",
        message: `package "${id}" is already uninstalled`,
        warnings: [],
      };
    }
    // 停用：全部 bot 的启用行置否＋成员指派停用（只动已有指派行）。
    for (const [botId, rows] of this.enablement) {
      for (const row of rows) {
        if (row.packageId === id) row.enabled = false;
      }
      const assigned = newMap(
        this.skills.assignmentsForBot(botId).map((r) => [r.skillId, r.enabled]),
      );
      for (const member of record.members) {
        if (member.promoted && assigned.has(member.skillId)) {
          this.skills.assign(member.skillId, botId, false);
        }
      }
    }
    // 成员保留：记录不删，状态收回 draft 归包名下。
    for (const member of record.members) {
      const skill = this.skills.get(member.skillId);
      if (skill && skill.packageId === id && skill.status !== "draft") {
        this.skills.setStatus(member.skillId, "draft");
      }
    }
    delete record.pendingUpdate;
    record.status = "uninstalled";
    record.updatedAt = now;
    this.notifyPersist();
    this.note(EventTypes.PackageUninstalled, { package: id, version: record.version });
    return { ok: true, record: { ...record }, warnings: [] };
  }

  /* ---------------- enablement（per-bot 启用集＋启用闸） ---------------- */

  private enableCheck(
    id: string,
    userId: string,
  ): { code: PackageGateCode; member?: string } | null {
    const record = this.records.get(id);
    if (!record) return { code: "errPackageNotFound" };
    if (record.status === "uninstalled") return { code: "errPackageUninstalled" };
    if (
      record.injection.resident !== undefined &&
      record.injection.resident.length > PACKAGE_RESIDENT_CAP
    ) {
      return { code: "errPackageResidentTooLong" };
    }
    if (record.injection.turn !== undefined && record.injection.turn.length > PACKAGE_TURN_CAP) {
      return { code: "errPackageTurnTooLong" };
    }
    for (const member of record.members) {
      if (!member.promoted) continue;
      const code = this.skills.enableGate(this.skills.get(member.skillId), userId);
      if (code) return { code, member: member.name };
    }
    return null;
  }

  /** 启用闸：null＝可启用。包级检查（D-3 上限）在前，成员一律复用
   * 技能原闸顺序；未推广成员不设闸（它们永不指派、永不注入）。 */
  enableGate(id: string, userId: string): PackageGateCode | null {
    return this.enableCheck(id, userId)?.code ?? null;
  }

  setEnabled(
    botId: string,
    id: string,
    enabled: boolean,
    userId: string,
  ): { ok: boolean; code?: PackageGateCode; member?: string; record?: DomainPackageRecord } {
    const record = this.records.get(id);
    if (!record) return { ok: false, code: "errPackageNotFound" };
    if (enabled) {
      const failure = this.enableCheck(id, userId);
      if (failure) {
        return failure.member !== undefined
          ? { ok: false, code: failure.code, member: failure.member }
          : { ok: false, code: failure.code };
      }
      const rows = this.enablement.get(botId) ?? [];
      const row = rows.find((r) => r.packageId === id);
      if (row) row.enabled = true;
      else rows.push({ packageId: id, enabled: true });
      this.enablement.set(botId, rows);
      for (const member of record.members) {
        if (member.promoted) this.skills.assign(member.skillId, botId, true);
      }
      this.notifyPersist();
      this.note(EventTypes.PackageEnabled, { package: id, bot: botId });
      return { ok: true, record: { ...record } };
    }
    const rows = this.enablement.get(botId) ?? [];
    /* loop105: clear every row for the package — duplicate rows (crafted
     * restore) previously left a second enabled row behind, so disable
     * silently did not disable. */
    const wasEnabled = rows.some((r) => r.packageId === id && r.enabled);
    let touched = false;
    for (const row of rows) {
      if (row.packageId === id && row.enabled) {
        row.enabled = false;
        touched = true;
      }
    }
    if (touched) this.notifyPersist();
    if (wasEnabled) {
      for (const member of record.members) {
        if (member.promoted) this.skills.assign(member.skillId, botId, false);
      }
      this.note(EventTypes.PackageDisabled, { package: id, bot: botId });
    }
    return { ok: true, record: { ...record } };
  }

  enablementForBot(botId: string): { packageId: string; enabled: boolean }[] {
    return (this.enablement.get(botId) ?? []).map((r) => ({ ...r }));
  }

  /** 包对某 bot 是否生效：启用行置真且包未卸载（批二十八装配过滤的读面）。 */
  isEnabledForBot(botId: string, id: string): boolean {
    const record = this.records.get(id);
    if (!record || record.status !== "installed") return false;
    return (this.enablement.get(botId) ?? []).some((r) => r.packageId === id && r.enabled);
  }

  /* ---------------- source pin ---------------- */

  /** 只读比对（复核永不移钉）：未知包响亮抛错，与 SkillStore 同口径。 */
  checkSourcePin(id: string, seenCommit: string | null | undefined): SourcePinCheck {
    const record = this.records.get(id);
    if (!record) throw new Error(`PackageStore: unknown package "${id}"`);
    return checkPin(record.sourcePin, seenCommit);
  }

  /* ---------------- 配置面读面（批二十九） ---------------- */

  /**
   * 需求登记读面（面 2＋versionFloor）：未知包响亮抛错（与
   * checkSourcePin 同口径）。本面是「启用前提示」的数据侧——
   * 调用方（faces/装配）在启用动作之前把它呈现给人看；提示归
   * 提示，闸还是原来的闸（D-6＝A、§十裁定：只登记不联动）。
   */
  requirementsOf(id: string): PackageRequirements {
    const record = this.records.get(id);
    if (!record) throw new Error(`PackageStore: unknown package "${id}"`);
    const advisory: string[] = [];
    for (const capability of record.capabilities) {
      advisory.push(
        `capability requirement "${capability}" is registered only: it does not gate enablement and does not change model routing (D-6)`,
      );
    }
    if (record.versionFloor !== undefined) {
      advisory.push(
        `declared framework version floor ${record.versionFloor} is registered only: it does not gate enablement or injection in v1 (§十 ruling — no linkage to the governance versionFloor knob)`,
      );
    }
    return {
      packageId: id,
      capabilities: [...record.capabilities],
      ...(record.versionFloor !== undefined ? { versionFloor: record.versionFloor } : {}),
      advisory,
    };
  }

  /**
   * setup 读面：包未声明 setup 时返回 undefined；未知包响亮抛错。
   * 只读识别——setup 成员的入册（普通 draft）、指派与启用闸在
   * 批二十七的成员同步与启用闸里，与其他成员同一条路。
   */
  setupOf(id: string): PackageSetupView | undefined {
    const record = this.records.get(id);
    if (!record) throw new Error(`PackageStore: unknown package "${id}"`);
    if (record.setupMember === undefined) return undefined;
    const entry = record.members.find((m) => m.name === record.setupMember);
    if (!entry) return undefined;
    const skill = this.skills.get(entry.skillId);
    return {
      packageId: id,
      member: entry.name,
      skillId: entry.skillId,
      skillStatus: skill ? skill.status : "missing",
      promoted: entry.promoted,
    };
  }

  /** 批二十四 Rechecker 的 targets 出口：已装且有钉的包逐条现读。 */
  recheckTargets(): SourcePinRecheckTarget[] {
    const out: SourcePinRecheckTarget[] = [];
    for (const record of this.records.values()) {
      if (record.status !== "installed" || !record.sourcePin) continue;
      const pin = record.sourcePin;
      out.push({
        kind: "package",
        id: record.id,
        pin,
        check: (seenCommit) => this.checkSourcePin(record.id, seenCommit),
      });
    }
    return out;
  }

  /* ---------------- persistence seam（批三十五） ---------------- */

  /**
   * 导出整表快照（纯数据，可 JSON 序列化）：记录（落册序）＋启用
   * 集。生产接线见 packages/persistence.ts（装配经 loadPackageStore
   * 载入、变更经 onPersist 钩子整表落盘）。
   */
  snapshot(): PackageStoreSnapshot {
    return structuredCloneValue({
      version: 1,
      records: [...this.records.values()],
      enablement: objectFromEntries(
        [...this.enablement].map(([botId, rows]) => [botId, rows.map((r) => ({ ...r }))]),
      ),
    });
  }

  /**
   * 从快照恢复整表（要求本表为空，防静默合并）。先全量校验、全过
   * 才落表（验一半落一半比整表拒收更糟）：
   * - 清单结构与记录对位：落盘的是校验归一形（config 已拆），
   *   validatePackageManifest 吃的是原始形、不可重跑——完整性锚
   *   是下面的指纹全量重算（与技能面 contentHash 复算同纪律），
   *   本步只验结构（清单是对象、id 与记录一致、成员表/注入是正
   *   常形状），防坏形状让重算以类型错误收场而非响亮拒收；
   * - 记录派生字段（name/version/description/category/capabilities
   *   与 setup/evals/versionFloor/profileDefaults 的有无与取值）须
   *   与清单逐项对位（导入/接受更新时由清单机械派生）；
   * - 逐包重算 packageContentHash（清单＋成员指纹清单＋已接受注
   *   入文本）与记录落盘值比对——清单、成员清单、注入文本任一被
   *   动过，指纹必不符；
   * - 挂起更新候选同验：候选指纹重算＋候选成员逐个重算
   *   skillContentHash（候选正文只住在包名册里，必须自带复算）；
   * - 成员结构对位：成员 skillId 必须在技能名册中存在、其记录的
   *   packageId 必须反指本包、技能名必须与成员名一致——故技能名
   *   册必须先于包名册恢复（装配序由 loadPackageStore 的入参钉
   *   住）；成员正文的指纹复算归技能名册自己的恢复纪律；
   * - 包钉形状（40 位 commit＋钉定时戳）、状态枚举、启用集引用
   *   （不许指向不存在的包）逐项验。
   * 任一不符响亮抛错、整表不恢复（fail-closed，与 SkillStore
   * .restoreFrom／PluginStore.load 同纪律）。恢复是载入动作，不
   * 触发 onPersist。
   */
  restoreFrom(snapshot: PackageStoreSnapshot): void {
    if (this.records.size > 0) {
      throw new Error("PackageStore: restoreFrom requires an empty store (no silent merge)");
    }
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.records)) {
      throw new Error("PackageStore: unrecognized snapshot shape (expected version 1)");
    }
    const seen = new Set<string>();
    for (const record of snapshot.records) {
      if (!record || typeof record.id !== "string" || !record.manifest) {
        throw new Error("PackageStore: persisted package record is missing its id or manifest, refusing to restore");
      }
      if (seen.has(record.id)) {
        throw new Error(`PackageStore: persisted registry lists package "${record.id}" twice, refusing to restore`);
      }
      seen.add(record.id);
      this.verifyRestoredRecord(record);
    }
    if (snapshot.enablement !== undefined && !isRecord105(snapshot.enablement)) {
      throw new Error("PackageStore: persisted enablement is not an object, refusing to restore");
    }
    for (const [botId, rows] of Object.entries(snapshot.enablement ?? {})) {
      if (!Array.isArray(rows)) {
        throw new Error(
          `PackageStore: persisted enablement for bot "${botId}" is not an array, refusing to restore`,
        );
      }
      const seenRows = new Set<string>();
      for (const row of rows) {
        if (!isRecord105(row) || typeof row.packageId !== "string" || typeof row.enabled !== "boolean") {
          throw new Error(
            `PackageStore: persisted enablement for bot "${botId}" has a malformed row, refusing to restore`,
          );
        }
        if (seenRows.has(row.packageId)) {
          throw new Error(
            `PackageStore: persisted enablement for bot "${botId}" lists package "${row.packageId}" twice, refusing to restore`,
          );
        }
        seenRows.add(row.packageId);
        if (!seen.has(row.packageId)) {
          throw new Error(
            `PackageStore: persisted enablement for bot "${botId}" references unknown package "${row.packageId}", refusing to restore`,
          );
        }
      }
    }
    for (const record of snapshot.records) {
      this.records.set(record.id, structuredCloneValue(record));
    }
    for (const [botId, rows] of Object.entries(snapshot.enablement ?? {})) {
      this.enablement.set(botId, rows.map((r) => ({ ...r })));
    }
  }

  /** restoreFrom 的逐包校验（见 restoreFrom 纪律清单）。 */
  private verifyRestoredRecord(record: DomainPackageRecord): void {
    const refuse = (detail: string): Error =>
      new Error(`PackageStore: persisted package "${record.id}" ${detail}, refusing to restore`);
    const manifest = record.manifest;
    if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
      throw refuse("has a manifest that is not an object");
    }
    if (manifest.id !== record.id) {
      throw refuse(`has a manifest whose id "${String(manifest.id)}" disagrees with the record id`);
    }
    if (!Array.isArray(record.members)) {
      throw refuse("has a member list that is not an array");
    }
    if (typeof record.injection !== "object" || record.injection === null || Array.isArray(record.injection)) {
      throw refuse("has an injection table that is not an object");
    }
    /* loop105 shape hardening: dirty persisted shapes refuse here with
     * a named reason instead of crashing enable/inject/profile paths
     * later (non-string injection, string capabilities, null members,
     * duplicate members, NaN timestamps, null pin/pending tables). */
    if (
      typeof record.ownerId !== "string" || record.ownerId === "" ||
      typeof record.name !== "string" || typeof record.version !== "string" ||
      typeof record.description !== "string" || typeof record.category !== "string" ||
      typeof record.sourceDetail !== "string" ||
      !Number.isFinite(record.createdAt) || !Number.isFinite(record.updatedAt) ||
      !Array.isArray(record.capabilities) ||
      record.capabilities.some((c) => typeof c !== "string") ||
      !Array.isArray(manifest.members) ||
      !Array.isArray(manifest.capabilities) ||
      manifest.capabilities.some((c) => typeof c !== "string") ||
      (manifest.profileDefaults !== undefined && !isRecord105(manifest.profileDefaults))
    ) {
      throw refuse("has malformed scalar/capability fields");
    }
    for (const [point, text] of Object.entries(record.injection)) {
      if ((point !== "resident" && point !== "turn") || typeof text !== "string" || text.length > 20000) {
        throw refuse(`has a malformed injection.${point}`);
      }
    }
    if (!Array.isArray(record.refusedComponents)) {
      throw refuse("has a malformed refusedComponents list");
    }
    {
      const names = new Set<string>();
      const skillIds = new Set<string>();
      for (const m of record.members) {
        if (
          !isRecord105(m) || typeof m.name !== "string" || !MEMBER_NAME_RE105.test(m.name) ||
          typeof m.version !== "string" || typeof m.skillId !== "string" || m.skillId === "" ||
          typeof m.contentHash !== "string" || !HEX64_RE105.test(m.contentHash) ||
          typeof m.promoted !== "boolean" || names.has(m.name) || skillIds.has(m.skillId)
        ) {
          throw refuse("has a malformed or duplicate member entry");
        }
        names.add(m.name);
        skillIds.add(m.skillId);
      }
    }
    if (
      record.name !== manifest.name ||
      record.version !== manifest.version ||
      record.description !== manifest.description ||
      record.category !== manifest.category ||
      stableStringify(record.capabilities) !== stableStringify(manifest.capabilities)
    ) {
      throw refuse("has record fields that disagree with its manifest");
    }
    const derived: [unknown, unknown, string][] = [
      [record.setupMember, manifest.setup, "setupMember"],
      [record.evalsRef, manifest.evals, "evalsRef"],
      [record.versionFloor, manifest.versionFloor, "versionFloor"],
      [record.profileDefaults, manifest.profileDefaults, "profileDefaults"],
    ];
    for (const [field, fromManifest, label] of derived) {
      if (stableStringify(field) !== stableStringify(fromManifest)) {
        throw refuse(`has a ${label} that disagrees with its manifest`);
      }
    }
    if (record.status !== "installed" && record.status !== "uninstalled") {
      throw refuse(`has an unknown status "${String(record.status)}"`);
    }
    const hashInput105 = {
      manifest,
      memberHashes: record.members.map((m) => ({ name: m.name, contentHash: m.contentHash })),
      ...(record.injection.resident !== undefined ? { resident: record.injection.resident } : {}),
      ...(record.injection.turn !== undefined ? { turn: record.injection.turn } : {}),
    };
    const actual = packageContentHash(hashInput105);
    /* loop105: accept the legacy v1 framing once and upgrade in place
     * (restoreFrom clones after verification, so this mutation is the
     * value that lands in the registry). */
    if (actual !== record.contentHash && packageContentHashLegacyV1(hashInput105) === record.contentHash) {
      record.contentHash = actual;
    }
    if (actual !== record.contentHash) {
      throw new Error(
        `PackageStore: persisted content hash mismatch for package "${record.id}" — stored ${record.contentHash}, recomputed ${actual}; refusing to restore`,
      );
    }
    for (const member of record.members) {
      const skill = this.skills.get(member.skillId);
      if (!skill) {
        throw refuse(
          `member "${member.name}" references skill "${member.skillId}" which is not in the skill registry — the skill registry must be restored before the package registry`,
        );
      }
      if (skill.packageId !== record.id) {
        throw refuse(
          `member "${member.name}" references skill "${member.skillId}" which does not belong to this package`,
        );
      }
      if (skill.name !== member.name) {
        throw refuse(
          `member "${member.name}" references skill "${member.skillId}" whose name is "${skill.name}"`,
        );
      }
    }
    if (record.sourcePin !== undefined) {
      if (
        !isRecord105(record.sourcePin) ||
        !isCommitSha(record.sourcePin.commit) ||
        !Number.isFinite(record.sourcePin.pinnedAt)
      ) {
        throw refuse("has a malformed source pin");
      }
    }
    if (record.pendingUpdate !== undefined) {
      const pending = record.pendingUpdate;
      if (
        !isRecord105(pending) || !isRecord105(pending.injection) ||
        !Array.isArray(pending.refusedComponents) || !Array.isArray(pending.driftedMembers) ||
        pending.driftedMembers.some((d) => typeof d !== "string") ||
        typeof pending.sourceText !== "string" || !Number.isFinite(pending.stagedAt) ||
        (pending.seenCommit !== null && !isCommitSha(pending.seenCommit)) ||
        Object.entries(pending.injection).some(
          ([point, text]) => (point !== "resident" && point !== "turn") || typeof text !== "string",
        )
      ) {
        throw refuse("has a malformed staged update");
      }
      if (pending.fromVersion !== record.version) {
        throw refuse("has a staged update whose fromVersion disagrees with the installed version");
      }
      if (!pending.manifest || pending.manifest.id !== record.id || !Array.isArray(pending.members)) {
        throw refuse("has a staged update whose manifest or member list is malformed");
      }
      for (const m of pending.members) {
        if (
          !isRecord105(m) || typeof m.name !== "string" || !MEMBER_NAME_RE105.test(m.name) ||
          typeof m.content !== "string" || !Array.isArray(m.files) ||
          typeof m.contentHash !== "string" || !HEX64_RE105.test(m.contentHash)
        ) {
          throw refuse("has a malformed staged member entry");
        }
      }
      const pendingHashInput105 = {
        manifest: pending.manifest,
        memberHashes: pending.members.map((m) => ({ name: m.name, contentHash: m.contentHash })),
        ...(pending.injection.resident !== undefined ? { resident: pending.injection.resident } : {}),
        ...(pending.injection.turn !== undefined ? { turn: pending.injection.turn } : {}),
      };
      const pendingActual = packageContentHash(pendingHashInput105);
      if (
        pendingActual !== pending.contentHash &&
        packageContentHashLegacyV1(pendingHashInput105) === pending.contentHash
      ) {
        pending.contentHash = pendingActual;
      }
      if (pendingActual !== pending.contentHash) {
        throw new Error(
          `PackageStore: persisted content hash mismatch for the staged update of package "${record.id}" — stored ${pending.contentHash}, recomputed ${pendingActual}; refusing to restore`,
        );
      }
      for (const member of pending.members) {
        const memberActual = skillContentHash(member.content, member.files);
        if (memberActual !== member.contentHash) {
          throw new Error(
            `PackageStore: persisted content hash mismatch for staged member "${member.name}" of package "${record.id}" — stored ${member.contentHash}, recomputed ${memberActual}; refusing to restore`,
          );
        }
      }
    }
  }
}

/** 三方比对之成员漂移定位：候选与现行逐名对 contentHash——变化、
 * 新增、移除的成员名（候选序在前、移除项殿后）。 */
function diffMembers(
  current: readonly PackageMemberEntry[],
  candidates: readonly PackageCandidateMember[],
): string[] {
  const currentByName = newMap(current.map((m) => [m.name, m.contentHash]));
  const candidateNames = new Set(candidates.map((m) => m.name));
  const drifted: string[] = [];
  for (const candidate of candidates) {
    const before = currentByName.get(candidate.name);
    if (before === undefined || before !== candidate.contentHash) drifted.push(candidate.name);
  }
  for (const member of current) {
    if (!candidateNames.has(member.name)) drifted.push(member.name);
  }
  return drifted;
}
