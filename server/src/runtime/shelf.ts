// 货架服务（T-84 特色批九，P-马09）：策展一键装＋自备上架的统
// 一编排面——目录/预览/安装/卸载/台账/漂移/连接恢复都在本服务，
// faces G16 只做 HTTP 形态与错误映射（与 G13/G14 同分工）。
//
// 治理两轨（设计 §五）：
//   · 策展轨：摘要在目录内、装前现场复算（shelfPayloadDigest 与
//     条目声明不符即拒）；装后生效口径逐类按名册既有语义——技能
//     过 enableGate 才指派启用、包只落册（启用走包面原闸）、
//     MCP 连接注册即生效且连接失败不落半成品台账。
//   · 自备轨：确认门绑字节（confirmRisk＋digest 复算，防确认了 A
//     装了 B）；MCP 端点过安全关（元数据段硬拒、私网标 scope）；
//     台账恒标 origin=self＋首见摘要（TOFU）。
//
// 台账是引用型（设计 §六）：restoreFrom 只验内部完整性，目标漂
// 移/缺失在视图层呈 drifted/detached、永不拦启动（与内容型名册
// 的拒启纪律有意不同，理由在设计里）。事件经 note 桥落 "shelf"
// 会话，数据只记账目不记正文/URL/凭据（设计 §三）。

import { randomUUID } from "node:crypto";
import { EventTypes } from "../kernel/events.js";
import { SKILL_FILES_CAP, normalizeSkillFile } from "../skills/doc.js"; /* D161 */
import { SkillStore, skillContentHash, type SkillFile } from "../skills/store.js";
import { PackageStore } from "../packages/store.js";
import { callIsolatedHook, notifyPersistHook } from "./persist-guard.js"; /* D151+D155 */
import { errorMessage } from "./value-checks.js"; /* D188 */
import { structuredCloneValue } from "./structured-clone-value.js"; /* D208 */
import { includesColon } from "./includes-colon.js"; /* D275 */
import { endsWithDotLocal } from "./ends-with-dot-local.js"; /* D277 */
import { endsWithDotLocalhost } from "./ends-with-dot-localhost.js"; /* D283 */
import { endsWithDotLan } from "./ends-with-dot-lan.js"; /* D285 */
import { endsWithDotHome } from "./ends-with-dot-home.js"; /* D286 */
import { endsWithDotInternal } from "./ends-with-dot-internal.js"; /* D287 */
import { startsWithFc } from "./starts-with-fc.js"; /* D289 */
import { startsWithFd } from "./starts-with-fd.js"; /* D290 */
import {
  SHELF_CATALOG,
  mcpSpecDigest,
  shelfPayloadDigest,
  type ShelfCatalogEntry,
  type ShelfKind,
  type ShelfMcpSpec,
  type ShelfPayload,
} from "./shelf-catalog.js";
import {
  computeScorecard,
  provenanceForCatalogSkill,
  type Scorecard,
  type ScorecardInput,
} from "./scorecard.js";

export const SHELF_SESSION = "shelf";

export type ShelfOrigin = "curated" | "self";
export type ShelfInstallState = "installed" | "uninstalled";
/** 视图层现算的目标存活态：台账说装了，名册那头现在是什么样。 */
export type ShelfLiveState = "installed" | "drifted" | "detached";

export interface ShelfInstallRecord {
  id: string;
  ownerId: string;
  botId: string;
  origin: ShelfOrigin;
  entryId?: string;
  kind: ShelfKind;
  name: string;
  version: string;
  /** 安装时冻结的载荷摘要（钉/TOFU 首见钉）。 */
  digest: string;
  /** 目标引用：skill＝技能 id、package＝包 id、mcp＝serverId。 */
  targetRef: string;
  /** 技能：是否已指派启用（过闸才 true）；包恒 false（启用在包面）；MCP：注册在场时 true。 */
  enabled: boolean;
  state: ShelfInstallState;
  installedAt: number;
  uninstalledAt?: number;
  riskConfirmedBy?: string;
  riskConfirmedAt?: number;
  /** mcp 自备 http 端点的范围标注（安全关产物）。 */
  endpointScope?: "public" | "private";
  /** mcp 重连规格快照（形状 only，永不含凭据本体）。 */
  mcpSpec?: ShelfMcpSpec;
}

export interface ShelfStoreSnapshot {
  version: 1;
  installs: ShelfInstallRecord[];
}

export class ShelfError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ShelfError";
    this.code = code;
  }
}

/** MCP 装配缝：生产实现走真传输＋真注册，测试注入假连接器。 */
export interface ShelfMcpConnector {
  connect(spec: ShelfMcpSpec): Promise<{ tools: string[] }>;
  disconnect(serverId: string): Promise<void>;
}

export interface ShelfServiceDeps {
  skills: SkillStore;
  packages: PackageStore;
  mcp: ShelfMcpConnector;
  /** 目录覆盖（测试缝）：缺省出厂策展目录。 */
  catalog?: readonly ShelfCatalogEntry[];
  note?: (type: string, data: Record<string, unknown>) => void;
  onPersist?: () => void;
  now?: () => number;
}

export interface ShelfInstallOutcome {
  install: ShelfInstallRecord;
  /** 技能过闸未启用时带回的稳定闸码（如 errSkillRiskConfirm）。 */
  gate?: string;
  /** 包安装的附带告警（包管线原样透出）。 */
  warnings?: string[];
}

const DIGEST_RE = /^[0-9a-f]{64}$/;

export class ShelfService {
  private readonly skills: SkillStore;
  private readonly packages: PackageStore;
  private readonly mcp: ShelfMcpConnector;
  private readonly catalog: readonly ShelfCatalogEntry[];
  private readonly noteFn: ShelfServiceDeps["note"];
  private readonly onPersist: ShelfServiceDeps["onPersist"];
  private readonly nowFn: () => number;
  private installs = new Map<string, ShelfInstallRecord>();
  /** MCP 运行时连接态（不落盘：每进程由 restoreConnections/安装动作重建）。 */
  private readonly connections = new Map<string, "connected" | "failed">();

  constructor(deps: ShelfServiceDeps) {
    this.skills = deps.skills;
    this.packages = deps.packages;
    this.mcp = deps.mcp;
    this.catalog = deps.catalog ?? SHELF_CATALOG;
    this.noteFn = deps.note;
    this.onPersist = deps.onPersist;
    this.nowFn = deps.now ?? (() => Date.now());
  }

  private note(type: string, data: Record<string, unknown>): void {
    callIsolatedHook(this, () => this.noteFn, type, data); /* D155 */
  }

  private persist(): void {
    notifyPersistHook(this, this.onPersist); /* D151 */
  }

  /* ---------------- 目录与预览 ---------------- */

  listCatalog(): ShelfCatalogEntry[] {
    return this.catalog.map((entry) => structuredCloneValue(entry));
  }

  catalogEntry(entryId: string): ShelfCatalogEntry | undefined {
    return this.catalog.find((entry) => entry.id === entryId);
  }

  /** 预览：条目＋钉现场复算结果（目录完整性读面）。 */
  preview(entryId: string): { entry: ShelfCatalogEntry; pinOk: boolean } {
    const entry = this.catalogEntry(entryId);
    if (!entry) throw new ShelfError("shelf-entry-not-found", `unknown shelf entry "${entryId}"`);
    return { entry: structuredCloneValue(entry), pinOk: shelfPayloadDigest(entry.payload) === entry.digest };
  }

  /* ---------------- 安全记分卡（W2-25，设计 R-SC） ---------------- */

  /** 条目记分卡：由条目实字节现算（纯派生、不落盘、不回写台账）。 */
  scorecardForEntry(entry: ShelfCatalogEntry): Scorecard {
    return computeScorecard(this.entryScorecardInput(entry));
  }

  private entryScorecardInput(entry: ShelfCatalogEntry): ScorecardInput {
    const pinOk = shelfPayloadDigest(entry.payload) === entry.digest;
    if (entry.payload.kind === "skill") {
      return {
        kind: "skill",
        content: entry.payload.content,
        files: entry.payload.files,
        provenance: provenanceForCatalogSkill(entry.id, entry.name),
        pinOk,
        curated: true,
      };
    }
    if (entry.payload.kind === "package") {
      return {
        kind: "package",
        members: Object.entries(entry.payload.bundle.members).map(([name, member]) => ({
          name,
          content: member.content,
          files: normalizeSelfFiles(member.files),
        })),
        pinOk,
        curated: true,
      };
    }
    return { kind: "mcp", spec: entry.payload.spec, curated: true };
  }

  /**
   * 台账行记分卡：策展行按条目现算；自备 skill 按现存字节现算
   * （漂移由 liveState 另行呈报）；自备 mcp 按规格快照。目标已
   * 消失时返回 undefined（视图层如实缺席，不编造分数）。
   */
  scorecardForInstall(record: ShelfInstallRecord): Scorecard | undefined {
    if (record.entryId) {
      const entry = this.catalogEntry(record.entryId);
      return entry ? this.scorecardForEntry(entry) : undefined;
    }
    if (record.kind === "skill") {
      const skill = this.skills.get(record.targetRef);
      const content = skill ? this.skills.contentOf(record.targetRef) : undefined;
      if (!skill || content === undefined) return undefined;
      return computeScorecard({
        kind: "skill",
        content,
        files: skill.files,
        provenance: "self",
        // 自备件 repro 恒为 TOFU 档（R-SC-7）：装后漂移由 liveState
        // 呈报，不折算进本维分（分数绑当前字节、漂移另有读面）。
        pinOk: true,
        curated: false,
      });
    }
    if (record.kind === "package") {
      const pkg = this.packages.get(record.targetRef);
      if (!pkg) return undefined;
      const members: { name: string; content: string; files: SkillFile[] }[] = [];
      for (const member of pkg.members) {
        const content = this.skills.contentOf(member.skillId);
        const skill = this.skills.get(member.skillId);
        if (content === undefined || !skill) return undefined;
        members.push({ name: member.name, content, files: skill.files });
      }
      return computeScorecard({
        kind: "package",
        members,
        pinOk: pkg.contentHash === record.digest,
        curated: record.origin === "curated",
      });
    }
    if (record.mcpSpec) {
      return computeScorecard({ kind: "mcp", spec: record.mcpSpec, curated: record.origin === "curated" });
    }
    return undefined;
  }

  /**
   * 下架留痕（R-SC-11）：已装台账行所属策展条目已下架者逐条落
   * shelf/scorecard-delisted 事件。装配侧启动时调用一次即完备——
   * 目录与规则皆代码常量，进程内下架集不变，变更必经重启。
   * 返回受影响行数供启动日志。
   */
  auditDelistedInstalls(): number {
    let affected = 0;
    for (const record of this.installs.values()) {
      if (record.state !== "installed" || !record.entryId) continue;
      const entry = this.catalogEntry(record.entryId);
      if (!entry) continue;
      const card = this.scorecardForEntry(entry);
      if (!card.delisted) continue;
      affected += 1;
      this.note(EventTypes.ShelfScorecardDelisted, {
        install: record.id,
        entry: entry.id,
        total: card.total,
        ruleVersion: card.ruleVersion,
        ...(card.hardFail ? { hardFail: card.hardFail } : {}),
      });
    }
    return affected;
  }

  /* ---------------- 台账读面 ---------------- */

  listForOwner(ownerId: string): ShelfInstallRecord[] {
    return [...this.installs.values()]
      .filter((record) => record.ownerId === ownerId)
      .map((record) => structuredCloneValue(record));
  }

  getInstall(id: string): ShelfInstallRecord | undefined {
    const found = this.installs.get(id);
    return found ? structuredCloneValue(found) : undefined;
  }

  /** 目标现活态：拿名册现值与台账冻结摘要对位（漂移读面，设计 §四）。 */
  liveState(record: ShelfInstallRecord): ShelfLiveState {
    if (record.state !== "installed") return "detached";
    if (record.kind === "skill") {
      const skill = this.skills.get(record.targetRef);
      if (!skill) return "detached";
      return skill.contentHash === record.digest ? "installed" : "drifted";
    }
    if (record.kind === "package") {
      const pkg = this.packages.get(record.targetRef);
      if (!pkg || pkg.status !== "installed") return "detached";
      return pkg.contentHash === record.digest ? "installed" : "drifted";
    }
    // mcp：注册在场与否由连接态表回答（连接成功即在场）。
    return this.connections.get(record.id) === "connected" ? "installed" : "detached";
  }

  connectionOf(record: ShelfInstallRecord): "connected" | "failed" | undefined {
    if (record.kind !== "mcp" || record.state !== "installed") return undefined;
    return this.connections.get(record.id);
  }

  /* ---------------- 安装：策展轨 ---------------- */

  async installCurated(
    entryId: string,
    actor: { userId: string; botId: string },
  ): Promise<ShelfInstallOutcome> {
    const entry = this.catalogEntry(entryId);
    if (!entry) throw new ShelfError("shelf-entry-not-found", `unknown shelf entry "${entryId}"`);
    const refuse = (code: string, message: string): never => {
      this.note(EventTypes.ShelfInstallRefused, {
        kind: entry.kind,
        origin: "curated",
        entry: entry.id,
        code,
      });
      throw new ShelfError(code, message);
    };
    // 安全记分卡下架禁装（W2-25 R-SC-10，本批唯一语义变更，协议
    // §38 留痕）：未过审（硬失败或总分 <60）的条目在钉校验之前就
    // 拒绝——下架是当前审查结论，先于目录完整性与已装状态判定。
    const card = this.scorecardForEntry(entry);
    if (card.delisted) {
      refuse(
        "shelf-delisted",
        `shelf entry "${entry.id}" is delisted by its safety scorecard (${card.hardFail ? `hard fail: ${card.hardFail}` : `score ${card.total} below the pass line`}, rules ${card.ruleVersion}) — it cannot be installed`,
      );
    }
    // 钉现场复算：目录载荷与声明摘要不符＝目录被改坏，装不出去。
    if (shelfPayloadDigest(entry.payload) !== entry.digest) {
      refuse(
        "shelf-pin-mismatch",
        `shelf entry "${entry.id}": payload digest does not match the catalog pin — refusing to install`,
      );
    }
    const existing = [...this.installs.values()].find(
      (r) => r.ownerId === actor.userId && r.entryId === entry.id && r.state === "installed",
    );
    if (existing) {
      if (existing.digest === entry.digest) {
        refuse("shelf-already-installed", `shelf entry "${entry.id}" is already installed`);
      }
      refuse(
        "shelf-catalog-drift",
        `shelf entry "${entry.id}" changed since it was installed (pin ${existing.digest.slice(0, 12)}… → ${entry.digest.slice(0, 12)}…); uninstall the old copy first — the shelf never swaps content silently`,
      );
    }
    return this.installPayload(entry.payload, {
      actor,
      origin: "curated",
      entryId: entry.id,
      name: entry.name,
      version: entry.version,
      digest: entry.digest,
    });
  }

  /* ---------------- 安装：自备轨 ---------------- */

  async installSelfSkill(
    input: {
      content: string;
      files?: readonly { name?: string; content?: string }[];
      confirmRisk?: boolean;
      digest?: string;
    },
    actor: { userId: string; botId: string },
  ): Promise<ShelfInstallOutcome> {
    const files = normalizeSelfFiles(input.files);
    const digest = skillContentHash(input.content, files);
    this.requireSelfConfirm("skill", input, digest);
    const payload: ShelfPayload = { kind: "skill", content: input.content, files };
    const parsedName = safeSkillName(input.content);
    return this.installPayload(payload, {
      actor,
      origin: "self",
      name: parsedName,
      version: "self",
      digest,
      riskConfirmed: true,
    });
  }

  async installSelfMcp(
    input: {
      name: string;
      transport: "http" | "stdio";
      url?: string;
      command?: string;
      args?: readonly string[];
      authType?: "none" | "token";
      credentialRef?: string;
      confirmRisk?: boolean;
      digest?: string;
    },
    actor: { userId: string; botId: string },
  ): Promise<ShelfInstallOutcome> {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name) {
      throw new ShelfError("shelf-spec-invalid", "a self-provided MCP server needs a name");
    }
    let endpointScope: "public" | "private" | undefined;
    if (input.transport === "http") {
      if (typeof input.url !== "string" || !input.url) {
        throw new ShelfError("shelf-spec-invalid", "an http MCP server needs a url");
      }
      const verdict = classifyShelfEndpoint(input.url);
      if (!verdict.ok) {
        this.note(EventTypes.ShelfInstallRefused, { kind: "mcp", origin: "self", code: "shelf-endpoint-refused" });
        throw new ShelfError("shelf-endpoint-refused", `MCP endpoint refused: ${verdict.reason}`);
      }
      endpointScope = verdict.scope;
    } else if (input.transport === "stdio") {
      if (typeof input.command !== "string" || !input.command.trim()) {
        throw new ShelfError("shelf-spec-invalid", "a stdio MCP server needs a command");
      }
    } else {
      throw new ShelfError("shelf-spec-invalid", `unknown MCP transport "${String(input.transport)}"`);
    }
    const provisional: ShelfMcpSpec = {
      id: "self",
      name,
      transport: input.transport,
      ...(input.url ? { url: input.url } : {}),
      ...(input.command ? { command: input.command } : {}),
      ...(input.args ? { args: input.args } : {}),
      authType: input.authType ?? "none",
      ...(input.credentialRef ? { credentialRef: input.credentialRef } : {}),
    };
    const digest = mcpSpecDigest(provisional);
    const serverId = `self-${slugify(name)}-${digest.slice(0, 8)}`;
    const spec: ShelfMcpSpec = { ...provisional, id: serverId };
    this.requireSelfConfirm("mcp", input, digest);
    const payload: ShelfPayload = { kind: "mcp", spec };
    return this.installPayload(payload, {
      actor,
      origin: "self",
      name,
      version: "self",
      digest,
      riskConfirmed: true,
      ...(endpointScope ? { endpointScope } : {}),
    });
  }

  /** 确认门：confirmRisk 必备＋digest 必须与服务端复算一致（绑字节）。 */
  private requireSelfConfirm(
    kind: ShelfKind,
    input: { confirmRisk?: boolean; digest?: string },
    computedDigest: string,
  ): void {
    if (input.confirmRisk !== true) {
      this.note(EventTypes.ShelfInstallRefused, { kind, origin: "self", code: "shelf-risk-confirm-required" });
      throw new ShelfError(
        "shelf-risk-confirm-required",
        "self-provided items install only after an explicit risk confirmation — the source is not vetted by the framework",
      );
    }
    if (input.digest !== computedDigest) {
      this.note(EventTypes.ShelfInstallRefused, { kind, origin: "self", code: "shelf-confirm-stale" });
      throw new ShelfError(
        "shelf-confirm-stale",
        "the confirmation digest does not match the submitted payload — confirm the exact bytes you are installing",
      );
    }
  }

  /* ---------------- 安装：共同落点 ---------------- */

  private async installPayload(
    payload: ShelfPayload,
    meta: {
      actor: { userId: string; botId: string };
      origin: ShelfOrigin;
      entryId?: string;
      name: string;
      version: string;
      digest: string;
      riskConfirmed?: boolean;
      endpointScope?: "public" | "private";
    },
  ): Promise<ShelfInstallOutcome> {
    const { actor } = meta;
    // 自备同件重复装（同 owner＋同目标）在落点统一拦：策展已在上层
    // 按 entryId 判过，此处管自备（targetRef 由规格派生）。
    let targetRef: string;
    let enabled = false;
    let gate: string | undefined;
    let warnings: string[] | undefined;

    if (payload.kind === "skill") {
      const record = this.skills.importSkill({
        ownerId: actor.userId,
        content: payload.content,
        files: payload.files,
        sourceType: meta.origin === "curated" ? "shelf" : "shelf-self",
        sourceDetail:
          meta.origin === "curated" ? `shelf:${meta.entryId}@${meta.version}` : "shelf:self-provided",
      });
      targetRef = record.id;
      if (record.contentHash !== meta.digest) {
        this.skills.remove(record.id);
        this.note(EventTypes.ShelfInstallRefused, { kind: "skill", origin: meta.origin, code: "shelf-pin-mismatch" });
        throw new ShelfError(
          "shelf-pin-mismatch",
          "installed skill fingerprint does not match the confirmed digest — rolled back",
        );
      }
      const gateCode = this.skills.enableGate(record, actor.userId);
      if (gateCode === null) {
        this.skills.assign(record.id, actor.botId, true);
        enabled = true;
      } else {
        gate = gateCode;
      }
    } else if (payload.kind === "package") {
      const outcome = this.packages.importPackage(payload.bundle, { ownerId: actor.userId });
      if (!outcome.ok || !outcome.record) {
        this.note(EventTypes.ShelfInstallRefused, {
          kind: "package",
          origin: meta.origin,
          code: outcome.code ?? "shelf-import-failed",
        });
        throw new ShelfError(
          outcome.code ?? "shelf-import-failed",
          outcome.message ?? "package import failed",
        );
      }
      targetRef = outcome.record.id;
      if (outcome.record.contentHash !== meta.digest) {
        // 同版幂等再装会走到这里的上层分支（importPackage 的五分支
        // 里同指纹是幂等成功）——指纹对不上说明装进去的不是确认的
        // 那份字节，按钉纪律拒绝并卸载刚落册的包。
        this.packages.uninstall(outcome.record.id);
        this.note(EventTypes.ShelfInstallRefused, { kind: "package", origin: meta.origin, code: "shelf-pin-mismatch" });
        throw new ShelfError(
          "shelf-pin-mismatch",
          "installed package fingerprint does not match the catalog pin — rolled back",
        );
      }
      warnings = outcome.warnings;
      enabled = false; // 包的 per-bot 启用是包面原闸的第二步（设计 §五）。
    } else {
      targetRef = payload.spec.id;
      const duplicate = [...this.installs.values()].find(
        (r) => r.ownerId === actor.userId && r.kind === "mcp" && r.targetRef === targetRef && r.state === "installed",
      );
      if (duplicate) {
        this.note(EventTypes.ShelfInstallRefused, { kind: "mcp", origin: meta.origin, code: "shelf-already-installed" });
        throw new ShelfError("shelf-already-installed", `MCP server "${targetRef}" is already installed`);
      }
      // MCP 注册是进程级事实（既有形态）：同一 serverId 已由他人装
      // 上且连着时不再重复注册（注册表会以重名响亮拒绝），本条台
      // 账直接共享那份连接——卸载侧同理按引用计数收口（见 uninstall）。
      const sharedLive = [...this.installs.values()].some(
        (r) =>
          r.kind === "mcp" &&
          r.targetRef === targetRef &&
          r.state === "installed" &&
          this.connections.get(r.id) === "connected",
      );
      if (!sharedLive) {
        try {
          await this.mcp.connect(payload.spec);
        } catch (error) {
          this.note(EventTypes.ShelfInstallRefused, { kind: "mcp", origin: meta.origin, code: "shelf-connect-failed" });
          throw new ShelfError(
            "shelf-connect-failed",
            `MCP server "${payload.spec.name}" could not be connected: ${errorMessage(error) /* D188 */}`,
          );
        }
      }
      enabled = true;
    }

    const now = this.nowFn();
    const record: ShelfInstallRecord = {
      id: `shelf-${randomUUID()}`,
      ownerId: actor.userId,
      botId: actor.botId,
      origin: meta.origin,
      ...(meta.entryId ? { entryId: meta.entryId } : {}),
      kind: payload.kind,
      name: meta.name,
      version: meta.version,
      digest: meta.digest,
      targetRef,
      enabled,
      state: "installed",
      installedAt: now,
      ...(meta.riskConfirmed
        ? { riskConfirmedBy: actor.userId, riskConfirmedAt: now }
        : {}),
      ...(meta.endpointScope ? { endpointScope: meta.endpointScope } : {}),
      ...(payload.kind === "mcp" ? { mcpSpec: structuredCloneValue(payload.spec) } : {}),
    };
    this.installs.set(record.id, record);
    if (payload.kind === "mcp") this.connections.set(record.id, "connected");
    this.persist();
    this.note(EventTypes.ShelfInstalled, {
      install: record.id,
      kind: record.kind,
      origin: record.origin,
      ...(record.entryId ? { entry: record.entryId } : {}),
      digest: record.digest,
      target: record.targetRef,
    });
    return {
      install: structuredCloneValue(record),
      ...(gate ? { gate } : {}),
      ...(warnings && warnings.length ? { warnings } : {}),
    };
  }

  /* ---------------- 卸载 ---------------- */

  async uninstall(
    installId: string,
    actor: { userId: string; botId: string },
  ): Promise<{ install: ShelfInstallRecord; detached: boolean }> {
    const record = this.installs.get(installId);
    // 非本人与不存在同码（不泄露存在性，G13 同例）。
    if (!record || record.ownerId !== actor.userId) {
      throw new ShelfError("shelf-install-not-found", `unknown shelf install "${installId}"`);
    }
    if (record.state !== "installed") {
      throw new ShelfError("shelf-not-installed", `shelf install "${installId}" is not installed`);
    }
    let detached = false;
    if (record.kind === "skill") {
      detached = !this.skills.remove(record.targetRef);
    } else if (record.kind === "package") {
      const pkg = this.packages.get(record.targetRef);
      if (!pkg || pkg.status !== "installed") {
        detached = true;
      } else {
        const outcome = this.packages.uninstall(record.targetRef);
        if (!outcome.ok && outcome.code !== "already-uninstalled") {
          throw new ShelfError(outcome.code ?? "shelf-uninstall-failed", outcome.message ?? "package uninstall failed");
        }
      }
    } else {
      // 引用计数收口：还有其他已装台账行共用同一 serverId 时不断开
      // 进程级注册（与 installPayload 的共享连接同一纪律）。
      const stillShared = [...this.installs.values()].some(
        (r) => r.id !== record.id && r.kind === "mcp" && r.targetRef === record.targetRef && r.state === "installed",
      );
      if (!stillShared) {
        await this.mcp.disconnect(record.targetRef);
      }
      this.connections.delete(record.id);
    }
    record.state = "uninstalled";
    record.uninstalledAt = this.nowFn();
    record.enabled = false;
    this.persist();
    this.note(EventTypes.ShelfUninstalled, {
      install: record.id,
      kind: record.kind,
      origin: record.origin,
      target: record.targetRef,
      detached,
    });
    return { install: structuredCloneValue(record), detached };
  }

  /* ---------------- 连接恢复（启动面） ---------------- */

  /**
   * 逐条重连已装 MCP（装配毕调用）：单条失败只标 failed＋落事件、
   * 不阻塞后续、不拒启（设计 §六）。返回成功/失败计数供启动日志。
   */
  async restoreConnections(): Promise<{ connected: number; failed: number }> {
    let connected = 0;
    let failed = 0;
    const liveServers = new Set<string>();
    for (const record of this.installs.values()) {
      if (record.kind !== "mcp" || record.state !== "installed" || !record.mcpSpec) continue;
      if (liveServers.has(record.targetRef)) {
        // 同一 serverId 的第二条台账行共享首条的连接（进程级注册）。
        this.connections.set(record.id, "connected");
        connected += 1;
        continue;
      }
      try {
        await this.mcp.connect(record.mcpSpec);
        this.connections.set(record.id, "connected");
        liveServers.add(record.targetRef);
        connected += 1;
      } catch (error) {
        this.connections.set(record.id, "failed");
        failed += 1;
        this.note(EventTypes.ShelfConnectionFailed, {
          install: record.id,
          server: record.targetRef,
          reason: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200),
        });
      }
    }
    return { connected, failed };
  }

  /* ---------------- 快照（引用型台账：只验内部完整性） ---------------- */

  snapshot(): ShelfStoreSnapshot {
    return structuredCloneValue({ version: 1, installs: [...this.installs.values()] });
  }

  restoreFrom(snapshot: ShelfStoreSnapshot): void {
    if (this.installs.size > 0) {
      throw new Error("ShelfService: restoreFrom requires an empty ledger (no silent merge)");
    }
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.installs)) {
      throw new Error("ShelfService: unrecognized snapshot shape (expected version 1)");
    }
    for (const record of snapshot.installs) {
      const bad = (why: string): Error =>
        new Error(`ShelfService: persisted install record is malformed (${why}); refusing to restore a corrupt shelf ledger`);
      if (!record || typeof record !== "object") throw bad("not an object");
      if (typeof record.id !== "string" || !record.id) throw bad("id missing");
      if (typeof record.ownerId !== "string" || !record.ownerId) throw bad("ownerId missing");
      if (record.origin !== "curated" && record.origin !== "self") throw bad("origin invalid");
      if (record.kind !== "skill" && record.kind !== "package" && record.kind !== "mcp") throw bad("kind invalid");
      if (typeof record.digest !== "string" || !DIGEST_RE.test(record.digest)) throw bad("digest not a sha256 hex");
      if (typeof record.targetRef !== "string" || !record.targetRef) throw bad("targetRef missing");
      if (record.state !== "installed" && record.state !== "uninstalled") throw bad("state invalid");
      if (record.kind === "mcp" && record.state === "installed" && !record.mcpSpec) {
        throw bad("installed mcp record without its spec snapshot");
      }
    }
    for (const record of snapshot.installs) {
      this.installs.set(record.id, structuredCloneValue(record));
    }
  }
}

/* ---------------- 自备端点安全关（设计 §五） ---------------- */

/**
 * 自备 MCP http 端点分类：只判 URL 字面形状（与 checkAuxFetchUrl
 * 同界——DNS 落点不在本层）。元数据/链路本地无条件拒绝；私网与
 * 回环是本地框架的正当形态，标 private 放行（确认门同覆）。
 */
export function classifyShelfEndpoint(
  rawUrl: string,
): { ok: true; scope: "public" | "private"; url: string } | { ok: false; reason: string } {
  let url: URL;
  try {
    url = new URL(String(rawUrl ?? "").trim());
  } catch {
    return { ok: false, reason: "not a parseable absolute URL" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: `only http/https endpoints are allowed (got ${url.protocol.replace(":", "") || "no scheme"})` };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "URLs with embedded credentials are refused" };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (host === "metadata.google.internal" || host === "metadata") {
    return { ok: false, reason: "cloud metadata endpoints are refused unconditionally" };
  }
  const octets = ipv4Octets(host);
  if (octets) {
    const [a, b] = octets as [number, number, number, number];
    if (a === 169 && b === 254) {
      return { ok: false, reason: "link-local / cloud metadata addresses are refused unconditionally" };
    }
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
      return { ok: true, scope: "private", url: url.toString() };
    }
    return { ok: true, scope: "public", url: url.toString() };
  }
  if (includesColon(host, ":")) {
    if (/^fe[89ab]/.test(host)) {
      return { ok: false, reason: "link-local addresses are refused unconditionally" };
    }
    if (host === "::1" || startsWithFc(host, "fc") || startsWithFd(host, "fd")) {
      return { ok: true, scope: "private", url: url.toString() };
    }
    return { ok: true, scope: "public", url: url.toString() };
  }
  if (
    host === "localhost" ||
    endsWithDotLocalhost(host, ".localhost") ||
    endsWithDotLocal(host, ".local") ||
    endsWithDotInternal(host, ".internal") ||
    endsWithDotLan(host, ".lan") ||
    endsWithDotHome(host, ".home")
  ) {
    return { ok: true, scope: "private", url: url.toString() };
  }
  return { ok: true, scope: "public", url: url.toString() };
}

function ipv4Octets(host: string): number[] | undefined {
  const parts = host.split(".");
  if (parts.length !== 4) return undefined;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return undefined;
  return octets;
}

function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return slug || "mcp";
}

function normalizeSelfFiles(
  files: readonly { name?: string; content?: string }[] | undefined,
): SkillFile[] {
  // 与 SkillStore.importSkill 的归一同式（确认摘要必须绑落册后的字节）。
  return (files ?? []).slice(0, SKILL_FILES_CAP).map(normalizeSkillFile); /* D161 */
}

function safeSkillName(content: string): string {
  // 名字只作台账展示；解析失败时安装管线（importSkill）自己会响亮拒绝。
  const match = /^---\n[\s\S]*?^name:\s*(.+)$/m.exec(content);
  return match ? match[1]!.trim().replace(/^["']|["']$/g, "") : "self-skill";
}

/** 自备技能确认摘要的公开复算口（faces 预览/前端确认同式）。 */
export function selfSkillDigest(content: string, files?: readonly { name?: string; content?: string }[]): string {
  return skillContentHash(content, normalizeSelfFiles(files));
}

/** 自备 MCP 确认摘要的公开复算口（与 installSelfMcp 内部同式）。 */
export function selfMcpDigest(input: {
  name: string;
  transport: "http" | "stdio";
  url?: string;
  command?: string;
  args?: readonly string[];
  authType?: "none" | "token";
  credentialRef?: string;
}): string {
  return mcpSpecDigest({
    id: "self",
    name: input.name.trim(),
    transport: input.transport,
    ...(input.url ? { url: input.url } : {}),
    ...(input.command ? { command: input.command } : {}),
    ...(input.args ? { args: input.args } : {}),
    authType: input.authType ?? "none",
    ...(input.credentialRef ? { credentialRef: input.credentialRef } : {}),
  });
}
