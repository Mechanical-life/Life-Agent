// 插件宿主运行时（批 7）：安装管线（校验→验签→钉版哈希→状态机）、
// 声明—授予分离、贡献注册（工具/供应商/事件订阅/设置）、L0/L1 调用、
// 密钥宿主代调用、事件投递、卸载清引用。铁律：
// - 验签无旁路：install 是唯一入口，三类验签失败一律拒装并入审计；
// - 状态只经事件日志落账后才写 store 投影（store 是投影不是真源）；
// - 插件运行时永远拿不到密钥值：provider-auth 由网关凭据缝注入、
//   host-call 由宿主代发 HTTP，密钥只出现在那一次出站请求的头里；
// - 未声明/未授予的工具、域名、密钥名尝试一律拒绝＋plugin/permission-denied 入账；
// - 启停只动贡献注册（懒激活）：真正的运行时连接在首次调用时才建立。
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";
import { createOpenAiCompatibleAdapter, type VendorAdapter } from "../access/index.js";
import { EventTypes, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import {
  checkSourcePin,
  extractCommitFromRef,
  isCommitSha,
  makeSourcePin,
  type SourcePinCheck,
} from "../kernel/source-pin.js";
import { createHttpMcpTransport, McpClient } from "../tools/mcp.js";
import { subsetSchema } from "../tools/validate.js";
import { ToolError, type ToolCallContext } from "../tools/types.js";
import { type ToolRegistry } from "../tools/registry.js";
import {
  cleanPluginText,
  compareSemver,
  domainMatches,
  eventPatternMatches,
  hostOfUrl as hostOf,
  isLoopbackHost,
  manifestHash,
  validateManifest,
  type PluginManifest,
} from "./manifest.js";
import {
  verifyBundle,
  type PluginBundle,
  type TrustList,
  type VerifyVerdict,
} from "./signature.js";
import { evaluatePluginCompatibility, type PluginCompatReason } from "./compat.js";
import type { GovernancePolicy } from "../runtime/policy.js";
import {
  emptyGrants,
  escalationDiff,
  grantsSummary,
  normalizeGrants,
  validateGrants,
  type EscalationDiff,
  type PluginGrants,
} from "./permissions.js";
import {
  assertTransition,
  type InstalledPlugin,
  type PluginSource,
  type PluginStore,
} from "./store.js";
import {
  verifyEntitlementAssertion,
  type EntitlementRefresher,
  type PluginEntitlementAssertion,
} from "./entitlement.js";
import type { PluginVisibilityService } from "./visibility.js";
import { isHostedUserId } from "../protocol/hosted-ticket.js";

/** 插件事件统一落这个会话（注册表审计流；store 据此重建投影）。 */
export const PLUGIN_SESSION = "plugins";

export class PluginError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "PluginError";
    this.code = code;
  }
}

export type InstallOutcome =
  | {
      ok: true;
      record: InstalledPlugin;
      created: boolean;
      staged?: EscalationDiff;
      /** 显式告警面（G-63②钉源）：钉定值被移动/丢弃、拉取未带 commit 等——不许静默。 */
      warnings?: string[];
    }
  | {
      ok: false;
      code: string;
      message: string;
      issues?: string[];
      /** 兼容评估拒装（plugin-incompatible）时的结构化原因全量（市场批一）。 */
      reasons?: PluginCompatReason[];
    };

/** 安装可选项（G-63②）：调用方已知的源 commit（如市场条目钉的 sha）。 */
export interface InstallOptions {
  sourceCommit?: string;
}

/** host-call「tool」型的宿主工具执行面：经管线 invoke 绑定（审批照旧）。 */
export type PluginHostToolExecutor = (
  tool: string,
  args: Record<string, unknown>,
  ctx: ToolCallContext,
) => Promise<{ text: string }>;

export interface PluginHostOptions {
  log: EventLog;
  store: PluginStore;
  trustList: TrustList;
  /**
   * 治理策略（T-84 批四十一贯通，收普查 G-01）：本面只消费
   * signature 旋钮——required（缺省）＝安装恒走 verifyBundle 强
   * 制验签（与历史行为逐字一致）；off（自由轨）＝跳过验签，记录
   * 的 signer 恒记 "unsigned"（未建立签名方身份，不许拿包内自报
   * 的 signer 冒充已验）。哈希钉源/同版哈希变化冻结等其余纪律
   * 不读策略、双轨一致照常生效。
   */
  governancePolicy?: GovernancePolicy;
  toolRegistry: ToolRegistry;
  /** 与网关共享的适配器表（启用供应商插件时增删条目）。 */
  adapters: Map<string, VendorAdapter>;
  /** 宿主密钥保管面：按名取值，未配置返回 undefined。值永不入日志。 */
  secrets: (name: string) => string | undefined;
  /** host-call「tool」型的宿主工具执行面；缺省禁用该型。 */
  toolExecutor?: PluginHostToolExecutor;
  /** 本地安装允许根（realpath 后必须落在某个根内）。 */
  localInstallRoots: readonly string[];
  /** 链接安装抓取面（可注入；缺省真 fetch，只接受 JSON）。 */
  fetchBundle?: (url: string) => Promise<unknown>;
  /** L0/host-call/事件投递的出站面（可注入；缺省真 fetch）。 */
  httpFetch?: typeof fetch;
  /** L1 连接工厂（可注入；缺省 createHttpMcpTransport（双代 auto）＋McpClient）。 */
  mcpConnect?: (endpoint: string) => Promise<{ client: McpClient; close: () => Promise<void> }>;
  /**
   * 可见性服务（窄口批 A）：在场时 invokeTool 在既有在活/授予检
   * 查之外加调用期复核（归属/enabled/平台禁用/per-bot 停用），
   * 不过时对模型呈现与未知工具名完全同形（tool_not_found），真
   * 因只落审计。缺省不在场＝既有行为逐字不变（自托管装配可不注
   * 入；产品装配恒注入）。
   */
  visibility?: PluginVisibilityService;
  /**
   * 权益断言密钥槽（窄口批 A，独立配置槽，与托管票钥分槽）：
   * 在场时付费件（requiresEntitlement）被托管 caller 调用须过断
   * 言验签；缺省不在场＝调用期权益强制关（窄口缺省关口径，其
   * 余复核照常）。
   */
  entitlementSecret?: string;
  /** 权益断言刷新面（窄口批 A）：断言过期时调用前取新；缺省无。 */
  entitlementRefresh?: EntitlementRefresher;
}

interface L0HostCall {
  kind?: unknown;
  secret?: unknown;
  method?: unknown;
  url?: unknown;
  body?: unknown;
  tool?: unknown;
  arguments?: unknown;
}

const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const MAX_HOST_CALLS = 8;

function sourceSummary(source: PluginSource): Record<string, unknown> {
  return source.kind === "link" ? { kind: "link", url: source.url } : { kind: "local", path: source.path };
}

export class PluginHost {
  private readonly fetchFn: typeof fetch;
  private readonly registeredTools = new Map<string, Set<string>>();
  private readonly registeredVendors = new Map<string, Set<string>>();
  private readonly eventUnsubscribers = new Map<string, () => void>();
  private readonly vendorProviders = new Map<string, string>();
  private readonly mcpClients = new Map<
    string,
    Promise<{ client: McpClient; close: () => Promise<void> }>
  >();

  constructor(private readonly options: PluginHostOptions) {
    this.fetchFn = options.httpFetch ?? fetch;
  }

  // ---------- 审计与投影 ----------

  /** 先落事件（携带记录快照）后写投影——顺序颠倒即审计缺口。 */
  private commit(
    type: string,
    data: Record<string, unknown>,
    record: InstalledPlugin,
  ): InstalledPlugin {
    const snapshot: InstalledPlugin = { ...record, updatedAt: Date.now() };
    this.options.log.append(PLUGIN_SESSION, type, { ...data, record: snapshot });
    this.options.store.put(snapshot);
    return snapshot;
  }

  private note(type: string, data: Record<string, unknown>): void {
    this.options.log.append(PLUGIN_SESSION, type, data);
  }

  private reject(code: string, message: string, extra: Record<string, unknown> = {}): InstallOutcome {
    this.note(EventTypes.PluginRejected, { code, message, ...extra });
    return {
      ok: false,
      code,
      message,
      ...(extra["issues"] ? { issues: extra["issues"] as string[] } : {}),
      ...(extra["reasons"] ? { reasons: extra["reasons"] as PluginCompatReason[] } : {}),
    };
  }

  private require(id: string): InstalledPlugin {
    const record = this.options.store.get(id);
    if (!record) throw new PluginError("plugin-not-found", `plugin "${id}" is not installed`);
    return record;
  }

  /**
   * 「在活」判定：enabled 本身，或更新挂起中且挂起前为 enabled（挂起期
   * 旧版贡献不摘、按旧授予继续运行——record.manifest 仍是旧版，待裁决
   * 后才切换）。其余状态一律不在活。
   */
  private isLive(record: InstalledPlugin): boolean {
    return (
      record.state === "enabled" ||
      (record.state === "update-pending" && record.pendingUpdate?.prevState === "enabled")
    );
  }

  // ---------- 安装管线 ----------

  /**
   * 唯一安装入口（链接/本地最终都汇到这里）：校验→验签→哈希比对→
   * 状态机。返回 InstallOutcome；流程性拒绝不抛错（抛错只给编程错误）。
   */
  install(bundleInput: unknown, source: PluginSource, options: InstallOptions = {}): InstallOutcome {
    const bundle = bundleInput as PluginBundle | null;
    const manifestRaw =
      bundle && typeof bundle === "object" ? (bundle as { manifest?: unknown }).manifest : undefined;
    const claimedId =
      manifestRaw && typeof manifestRaw === "object"
        ? (manifestRaw as { id?: unknown }).id
        : undefined;
    this.note(EventTypes.PluginDiscovered, {
      plugin: typeof claimedId === "string" ? claimedId : null,
      source: sourceSummary(source),
    });
    if (!manifestRaw || typeof manifestRaw !== "object" || Array.isArray(manifestRaw)) {
      return this.reject("bundle-malformed", "bundle must be an object carrying a manifest object");
    }
    // 兼容评估（插件市场批一）：清单合法 ≠ 本机装得了——格式版本/宿主
    // 范围/运行档/能力词表四项结构化判定前置于合法性校验：validateManifest
    // 把其中三项混在合法性里一并判，若不前置，不兼容的包只会落一个笼统的
    // manifest-invalid、拿不到精确原因码。有精确兼容码即以
    // plugin-incompatible 拒装、reasons 全量入回执；纯形状错误仍走下面
    // 的 manifest-invalid 原路（设计 plugin-market-design §2.3b）。
    const compat = evaluatePluginCompatibility(manifestRaw);
    const compatBlockers = compat.reasons.filter((r) => r.code !== "manifest-invalid");
    if (compatBlockers.length) {
      return this.reject(
        "plugin-incompatible",
        `plugin is not compatible with this host (${compatBlockers.map((r) => r.code).join(", ")})`,
        { plugin: typeof claimedId === "string" ? claimedId : null, reasons: compat.reasons },
      );
    }
    const verdict = validateManifest(manifestRaw);
    if (!verdict.ok) {
      return this.reject("manifest-invalid", "manifest failed validation", {
        plugin: typeof claimedId === "string" ? claimedId : null,
        issues: verdict.issues,
      });
    }
    const manifest = verdict.manifest;
    // 钉源（G-63②）：显式给的 commit 形状不合直接拒——拿分支名
    // 冒充 commit 钉进来等于没钉，不许静默降级。本次所见 commit
    // ＝显式给出者，否则从链接来源里提取（GitHub /tree/<sha> 等）。
    if (options.sourceCommit !== undefined && !isCommitSha(options.sourceCommit)) {
      const badCommit = String(options.sourceCommit);
      return this.reject(
        "source-commit-invalid",
        `sourceCommit "${badCommit.slice(0, 48)}" is not a full 40-char lowercase commit sha`,
        { plugin: manifest.id },
      );
    }
    const sourceText = source.kind === "link" ? source.url : source.path;
    const seenCommit =
      options.sourceCommit ?? (source.kind === "link" ? extractCommitFromRef(source.url) : null);
    // 验签门（批四十一）：signature 旋钮的插件面消费点——off 时
    // 整段跳过（包内签名块在与不在、真与假都不裁决），signer 记
    // "unsigned"；required 时与此前逐字一致。
    const verify: VerifyVerdict =
      this.options.governancePolicy?.signature === "off"
        ? { ok: true, signer: "unsigned" }
        : verifyBundle(bundle as PluginBundle, this.options.trustList);
    if (!verify.ok) {
      return this.reject(verify.code, verify.reason, { plugin: manifest.id });
    }
    const hash = manifestHash(manifest);
    const existing = this.options.store.get(manifest.id);

    if (!existing || existing.state === "uninstalled") {
      const now = Date.now();
      const record: InstalledPlugin = {
        id: manifest.id,
        version: manifest.version,
        manifest,
        manifestHash: hash,
        signer: verify.signer,
        source,
        ...(seenCommit ? { sourcePin: makeSourcePin(seenCommit, sourceText, now) } : {}),
        trustTier: source.kind,
        state: "verified",
        grants: emptyGrants(),
        settings: {},
        installedAt: now,
        updatedAt: now,
      };
      const saved = this.commit(EventTypes.PluginInstalled, { plugin: manifest.id, created: true }, record);
      return { ok: true, record: saved, created: true };
    }

    if (existing.state === "deprecated") {
      return this.reject("plugin-deprecated", `plugin "${manifest.id}" is deprecated; uninstall it before reinstalling`, {
        plugin: manifest.id,
      });
    }
    if (existing.state === "update-pending") {
      return this.reject("update-already-staged", `plugin "${manifest.id}" already has a staged update awaiting resolution`, {
        plugin: manifest.id,
      });
    }

    // 钉源比对（G-63②）：钉定值只许被「内容真的换了」的显式安
    // 装/更新移动，且移动必落 plugin/source-pin-changed 事件＋
    // outcome 告警；幂等重投递与挂起阶段都不动钉。
    const pinCheck = checkSourcePin(existing.sourcePin, seenCommit);
    const warnings: string[] = [];
    const followPin = (rec: InstalledPlugin, via: string): InstalledPlugin => {
      const prev = existing.sourcePin;
      const nextPin = seenCommit ? makeSourcePin(seenCommit, sourceText) : undefined;
      if (prev && prev.commit !== nextPin?.commit) {
        this.note(EventTypes.PluginSourcePinChanged, {
          plugin: manifest.id,
          from: prev.commit,
          to: nextPin?.commit ?? null,
          via,
        });
        warnings.push(
          nextPin
            ? `source pin changed from ${prev.commit} to ${nextPin.commit}: the pin followed this explicit install and the change was recorded`
            : `new content carries no source commit — the previous source pin (${prev.commit}) was dropped`,
        );
      }
      const out: InstalledPlugin = { ...rec };
      if (nextPin) out.sourcePin = nextPin;
      else delete out.sourcePin;
      return out;
    };
    const withWarnings = <T extends { ok: true }>(outcome: T): T & { warnings?: string[] } =>
      warnings.length ? { ...outcome, warnings: [...warnings] } : outcome;

    const versionCmp = compareSemver(manifest.version, existing.version);
    if (versionCmp < 0) {
      return this.reject(
        "version-downgrade",
        `refusing downgrade ${existing.version} -> ${manifest.version} for "${manifest.id}"`,
        { plugin: manifest.id },
      );
    }
    if (versionCmp === 0) {
      if (hash === existing.manifestHash) {
        // 同版同哈希：幂等重投递，不动状态（冻结中亦然——冻结针对的是另一哈希）。
        // 钉也不动：内容分毫未变时，来源自称换了 commit 只是未证
        // 的出处声明——告警给调用方，钉定值不跟未经证实的声明走。
        if (pinCheck.status === "changed") {
          warnings.push(
            `source pin mismatch on redelivery: the record is pinned at ${pinCheck.pin.commit} but this bundle claims ${pinCheck.seenCommit} — content is identical (same manifest hash), so the pin was not moved`,
          );
        } else if (pinCheck.status === "unpinned-fetch") {
          warnings.push(`this install carries no source commit — the record stays pinned at ${pinCheck.pin.commit}`);
        }
        return withWarnings({ ok: true as const, record: existing, created: false });
      }
      // 同版不同哈希：内容在版本号下被替换——冻结＋授予清零，等再审。
      this.teardownContributions(existing);
      const frozen: InstalledPlugin = followPin(
        {
          ...existing,
          manifest,
          manifestHash: hash,
          signer: verify.signer,
          source,
          grants: emptyGrants(),
          state: "frozen",
        },
        "same-version-replace",
      );
      delete frozen.pendingUpdate;
      const saved = this.commit(
        EventTypes.PluginFrozen,
        { plugin: manifest.id, reason: "same-version-hash-changed", previousHash: existing.manifestHash },
        frozen,
      );
      return withWarnings({ ok: true as const, record: saved, created: false });
    }

    // 更高版本
    if (existing.state === "verified") {
      const replaced: InstalledPlugin = followPin(
        {
          ...existing,
          version: manifest.version,
          manifest,
          manifestHash: hash,
          signer: verify.signer,
          source,
          state: "verified",
        },
        "update",
      );
      const saved = this.commit(
        EventTypes.PluginInstalled,
        { plugin: manifest.id, created: false, replaced: true },
        replaced,
      );
      return withWarnings({ ok: true as const, record: saved, created: false });
    }
    if (existing.state === "frozen") {
      const replaced: InstalledPlugin = followPin(
        {
          ...existing,
          version: manifest.version,
          manifest,
          manifestHash: hash,
          signer: verify.signer,
          source,
          grants: emptyGrants(),
          state: "frozen",
        },
        "update-while-frozen",
      );
      const saved = this.commit(
        EventTypes.PluginFrozen,
        { plugin: manifest.id, reason: "update-while-frozen" },
        replaced,
      );
      return withWarnings({ ok: true as const, record: saved, created: false });
    }
    // authorized / enabled / disabled：挂起更新，旧版继续按旧授予运行。
    // 钉定值此刻不动——挂起包的 commit 只记在 pendingUpdate 上，
    // 接受更新时才随内容一起生效（resolveUpdate）。
    if (pinCheck.status === "changed") {
      warnings.push(
        `staged update carries source commit ${pinCheck.seenCommit} but the record is pinned at ${pinCheck.pin.commit} — the pin follows only if the update is accepted`,
      );
    } else if (pinCheck.status === "unpinned-fetch") {
      warnings.push(
        `staged update carries no source commit — if it is accepted, the source pin (${pinCheck.pin.commit}) will be dropped`,
      );
    }
    const diff = escalationDiff(manifest, existing.grants);
    const staged: InstalledPlugin = {
      ...existing,
      state: "update-pending",
      pendingUpdate: {
        manifest,
        manifestHash: hash,
        version: manifest.version,
        source,
        prevState: existing.state,
        ...(seenCommit ? { sourceCommit: seenCommit } : {}),
      },
    };
    const saved = this.commit(
      EventTypes.PluginUpdateStaged,
      { plugin: manifest.id, diff, fromVersion: existing.version, toVersion: manifest.version },
      staged,
    );
    return withWarnings({ ok: true as const, record: saved, created: false, staged: diff });
  }

  /**
   * 钉源只读比对（G-63②）：后续拉取先拿所见 commit 问这里——
   * changed/unpinned-fetch 即显式告警面，调用方不许当没看见。
   * 本方法不落账、不动钉（移动钉定值只经 install/resolveUpdate）。
   */
  verifySourcePin(id: string, seenCommit: string | null | undefined): SourcePinCheck {
    return checkSourcePin(this.require(id).sourcePin, seenCommit);
  }

  /** 链接安装：抓取 bundle JSON（出网入审计）后走统一管线。 */
  async installFromLink(url: string, options: InstallOptions = {}): Promise<InstallOutcome> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return this.reject("link-invalid", `not a URL: ${cleanPluginText(url)}`);
    }
    if (parsed.username || parsed.password) {
      return this.reject("link-credentials", "link installs must not embed credentials in the URL");
    }
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) {
      return this.reject("link-scheme", "link installs require https (http is loopback-only)");
    }
    let bundle: unknown;
    try {
      bundle = this.options.fetchBundle
        ? await this.options.fetchBundle(url)
        : await (await this.fetchFn(url, { redirect: "manual" })).json();
    } catch (error) {
      return this.reject("bundle-fetch", `failed to fetch bundle: ${(error as Error).message}`);
    }
    this.note(EventTypes.PluginEgress, { kind: "bundle-fetch", host: parsed.hostname });
    return this.install(bundle, { kind: "link", url }, options);
  }

  /** 本地安装：路径必须落在装配声明的安装根内（realpath 断言，防穿越）。 */
  installFromLocal(path: string, options: InstallOptions = {}): InstallOutcome {
    const candidate = isAbsolute(path) ? path : resolve(path);
    let real: string;
    try {
      real = realpathSync(candidate);
    } catch {
      return this.reject("local-not-found", `local path does not exist: ${path}`);
    }
    const roots = this.options.localInstallRoots.map((root) => {
      try {
        return realpathSync(root);
      } catch {
        return resolve(root);
      }
    });
    const inside = roots.some((root) => real === root || real.startsWith(root + sep));
    if (!inside) {
      return this.reject("local-path-outside-roots", `local path "${path}" is outside the configured install roots`);
    }
    let bundle: unknown;
    try {
      if (statSync(real).isDirectory()) {
        // loop101: a symlinked plugin.json/signature.json must not read
        // outside the install roots the directory itself was checked in.
        const containedFile = (name: string): string => {
          const fileReal = realpathSync(join(real, name));
          if (!roots.some((root) => fileReal === root || fileReal.startsWith(root + sep))) {
            throw new Error(`${name} resolves outside the configured install roots`);
          }
          return fileReal;
        };
        const manifest = JSON.parse(readFileSync(containedFile("plugin.json"), "utf8")) as unknown;
        const signaturePath = join(real, "signature.json");
        const signature = existsSync(signaturePath)
          ? (JSON.parse(readFileSync(containedFile("signature.json"), "utf8")) as unknown)
          : undefined;
        bundle = { manifest, ...(signature ? { signature } : {}) };
      } else {
        bundle = JSON.parse(readFileSync(real, "utf8")) as unknown;
      }
    } catch (error) {
      return this.reject("bundle-malformed", `failed to read local bundle: ${(error as Error).message}`);
    }
    return this.install(bundle, { kind: "local", path: real }, options);
  }

  // ---------- 授权 ----------

  /** 授予（替换式）：必须是声明子集；enabled 时按新授予重挂贡献。 */
  grant(id: string, grants: PluginGrants): InstalledPlugin {
    const record = this.require(id);
    if (record.state === "uninstalled" || record.state === "deprecated") {
      throw new PluginError("plugin-retired", `plugin "${id}" is ${record.state}`);
    }
    if (record.state === "frozen") {
      throw new PluginError("plugin-frozen", `plugin "${id}" is frozen pending re-review`);
    }
    if (record.state === "update-pending") {
      throw new PluginError("plugin-update-pending", `plugin "${id}" has a staged update; resolve it before granting`);
    }
    const issues = validateGrants(record.manifest, grants);
    if (issues.length) {
      throw new PluginError("grants-invalid", `grants exceed the declaration: ${issues.join("; ")}`);
    }
    // loop101: store a normalized copy — mutating the caller's grants
    // object after grant() must not widen the granted set.
    grants = normalizeGrants(grants)!;
    const diff = escalationDiff(record.manifest, record.grants);
    const wasEnabled = record.state === "enabled";
    if (wasEnabled) this.teardownContributions(record);
    const next: InstalledPlugin = {
      ...record,
      grants,
      state: record.state === "verified" ? "authorized" : record.state,
    };
    if (record.state === "verified") assertTransition("verified", "authorized");
    const saved = this.commit(
      EventTypes.PluginGranted,
      { plugin: id, grants: grantsSummary(grants), previousDiff: diff },
      next,
    );
    if (wasEnabled) this.registerContributions(saved);
    return saved;
  }

  // ---------- 启停与生命周期 ----------

  enable(id: string): InstalledPlugin {
    const record = this.require(id);
    assertTransition(record.state, "enabled");
    // 注：供应商 wire 在 manifest 校验层已钉死 openai-compatible（一期），
    // 到 enable 的记录必然可由现成适配器工厂承接，无需在此再设门。
    this.registerContributions(record);
    const saved = this.commit(EventTypes.PluginEnabled, { plugin: id }, { ...record, state: "enabled" });
    return saved;
  }

  disable(id: string): InstalledPlugin {
    const record = this.require(id);
    assertTransition(record.state, "disabled");
    this.teardownContributions(record);
    return this.commit(EventTypes.PluginDisabled, { plugin: id }, { ...record, state: "disabled" });
  }

  deprecate(id: string): InstalledPlugin {
    const record = this.require(id);
    assertTransition(record.state, "deprecated");
    this.teardownContributions(record);
    const next: InstalledPlugin = { ...record, state: "deprecated" };
    delete next.pendingUpdate;
    return this.commit(EventTypes.PluginDeprecated, { plugin: id }, next);
  }

  /** 冻结再审：内容已换、哈希已钉——回 verified，授予保持清零，须重新授权。 */
  review(id: string): InstalledPlugin {
    const record = this.require(id);
    assertTransition(record.state, "verified");
    return this.commit(
      EventTypes.PluginReviewed,
      { plugin: id, manifestHash: record.manifestHash },
      { ...record, state: "verified", grants: emptyGrants() },
    );
  }

  /** 更新裁决：接受＝新版生效、授予按新声明交集收敛（提权部分不自动授予，
   * 须另行 grant）；拒绝＝回挂起前状态，旧版旧授予分毫不动。 */
  resolveUpdate(id: string, accept: boolean): InstalledPlugin {
    const record = this.require(id);
    if (record.state !== "update-pending" || !record.pendingUpdate) {
      throw new PluginError("update-not-staged", `plugin "${id}" has no staged update`);
    }
    const pending = record.pendingUpdate;
    if (!accept) {
      const next: InstalledPlugin = { ...record, state: pending.prevState };
      delete next.pendingUpdate;
      return this.commit(
        EventTypes.PluginUpdateResolved,
        { plugin: id, resolution: "rejected", toVersion: pending.version },
        next,
      );
    }
    const wasLive = pending.prevState === "enabled";
    if (wasLive) this.teardownContributions(record);
    const pruned = pruneGrants(pending.manifest, record.grants);
    const grantsEmpty =
      pruned.network.length === 0 &&
      pruned.secrets.length === 0 &&
      pruned.tools.length === 0 &&
      pruned.contributions.tools.length === 0 &&
      !pruned.contributions.providers &&
      !pruned.contributions.events &&
      !pruned.contributions.settings &&
      !pruned.contributions.ui;
    const nextState = grantsEmpty ? "verified" : wasLive ? "disabled" : "authorized";
    const next: InstalledPlugin = {
      ...record,
      version: pending.version,
      manifest: pending.manifest,
      manifestHash: pending.manifestHash,
      source: pending.source,
      grants: pruned,
      state: nextState,
    };
    delete next.pendingUpdate;
    // 钉源随被接受的更新生效（G-63②）：挂起期记在 pendingUpdate
    // 的 commit 此刻才移动记录的钉；挂起包没带 commit 则钉被丢
    // 弃——两种变更都落 plugin/source-pin-changed，不许静默。
    const nextPin = pending.sourceCommit
      ? makeSourcePin(
          pending.sourceCommit,
          pending.source.kind === "link" ? pending.source.url : pending.source.path,
        )
      : undefined;
    if (record.sourcePin && record.sourcePin.commit !== nextPin?.commit) {
      this.note(EventTypes.PluginSourcePinChanged, {
        plugin: id,
        from: record.sourcePin.commit,
        to: nextPin?.commit ?? null,
        via: "update-accepted",
      });
    }
    if (nextPin) next.sourcePin = nextPin;
    else delete next.sourcePin;
    const saved = this.commit(
      EventTypes.PluginUpdateResolved,
      {
        plugin: id,
        resolution: "accepted",
        toVersion: pending.version,
        grants: grantsSummary(pruned),
        note: "escalated permissions are not auto-granted; grant explicitly to widen",
      },
      next,
    );
    this.commit(EventTypes.PluginInstalled, { plugin: id, created: false, updated: true }, saved);
    return saved;
  }

  /** 卸载：贡献全摘、引用清零，记录以墓碑形态保留（审计真源另在日志）。 */
  uninstall(id: string): InstalledPlugin {
    const record = this.require(id);
    assertTransition(record.state, "uninstalled");
    this.teardownContributions(record);
    const tombstone: InstalledPlugin = {
      ...record,
      state: "uninstalled",
      grants: emptyGrants(),
      settings: {},
    };
    delete tombstone.pendingUpdate;
    // 权益痕迹随卸载清零（窄口批 A）：墓碑不留断言，重装须重新
    // 经 entitled 链取得——旧断言不许跨安装周期复活。
    delete tombstone.entitlement;
    delete tombstone.requiresEntitlement;
    return this.commit(EventTypes.PluginUninstalled, { plugin: id }, tombstone);
  }

  /**
   * 平台共享标记（窄口批 A）：只有平台能标（入口在协议面本地
   * 形态，托管票无此动作）——标后该件在托管形态下仍全 bot 可
   * 见。第三方 manifest 自带同名字段永不读到这里（记录字段只由
   * 本方法写）。落 plugin/shared 事件、HQ 可审计。
   */
  setShared(id: string, shared: boolean): InstalledPlugin {
    const record = this.require(id);
    if (record.state === "uninstalled" || record.state === "deprecated") {
      throw new PluginError("plugin-retired", `plugin "${id}" is ${record.state}`);
    }
    const next: InstalledPlugin = { ...record };
    if (shared) next.shared = true;
    else delete next.shared;
    return this.commit(EventTypes.PluginShared, { plugin: id, shared }, next);
  }

  /**
   * 权益断言落账（窄口批 A）：市场链装付费件后置标记＋存断言、
   * 调用期刷新续期都经此一口（落 plugin/entitlement 事件，记录
   * 快照随行）。assertion 省略＝清断言；requiresEntitlement 省
   * 略＝标记不动。
   */
  setEntitlement(
    id: string,
    assertion: PluginEntitlementAssertion | undefined,
    options: { requiresEntitlement?: boolean } = {},
  ): InstalledPlugin {
    const record = this.require(id);
    const next: InstalledPlugin = { ...record };
    if (assertion) next.entitlement = { ...assertion }; /* loop101 */
    else delete next.entitlement;
    if (options.requiresEntitlement !== undefined) {
      if (options.requiresEntitlement) next.requiresEntitlement = true;
      else delete next.requiresEntitlement;
    }
    return this.commit(
      EventTypes.PluginEntitlement,
      {
        plugin: id,
        hasAssertion: assertion !== undefined,
        ...(assertion ? { botId: assertion.botId, exp: assertion.exp } : {}),
        requiresEntitlement: next.requiresEntitlement === true,
      },
      next,
    );
  }

  // ---------- 设置 ----------

  setSettings(id: string, values: Record<string, unknown>): InstalledPlugin {
    if (!values || typeof values !== "object" || Array.isArray(values)) {
      throw new PluginError("settings-type", "settings values must be an object");
    }
    const record = this.require(id);
    if (record.state === "uninstalled" || record.state === "deprecated") {
      throw new PluginError("plugin-retired", `plugin "${id}" is ${record.state}`);
    }
    const fields = new Map((record.manifest.contributions.settings ?? []).map((f) => [f.key, f]));
    const next = { ...record.settings };
    for (const [key, value] of Object.entries(values)) {
      const field = fields.get(key);
      if (!field) throw new PluginError("settings-undeclared", `setting "${cleanPluginText(key, 64)}" is not declared by "${id}"`);
      const ok =
        (field.type === "string" &&
          typeof value === "string" &&
          (field.maxLength === undefined || value.length <= field.maxLength)) ||
        (field.type === "enum" && typeof value === "string" && (field.enum ?? []).includes(value)) ||
        (field.type === "number" && typeof value === "number" && Number.isFinite(value)) ||
        (field.type === "boolean" && typeof value === "boolean");
      if (!ok) throw new PluginError("settings-type", `setting "${key}" expects ${field.type}`);
      next[key] = value as string | number | boolean;
    }
    return this.commit(
      EventTypes.PluginSettings,
      { plugin: id, keys: Object.keys(values) },
      { ...record, settings: next },
    );
  }

  // ---------- 贡献注册 ----------

  private registerContributions(record: InstalledPlugin): void {
    const { manifest, grants } = record;
    const toolNames = new Set<string>();
    for (const tool of manifest.contributions.tools ?? []) {
      if (!grants.contributions.tools.includes(tool.name)) continue;
      const registeredName = `plugin.${record.id}.${tool.name}`;
      // schema 子集整形（T-230 U4 第三段，与 MCP 注册同法）：清单
      // 声明的 parameters 映射进校验器子集再注册，降级逐条经
      // host log 落 mcp/schema-subset（plugin 字段标来源）；清单
      // 本体不动，manifestHash 仍按原始声明算。
      const input = subsetSchema(tool.parameters, registeredName);
      if (input.degradations.length) {
        this.note(EventTypes.McpSchemaSubset, {
          plugin: record.id,
          tool: registeredName,
          degradations: input.degradations.map((d) => ({ ...d, schema: "input" })),
        });
      }
      this.options.toolRegistry.register(
        {
          name: registeredName,
          description: tool.description,
          parameters: input.schema,
          source: "plugin",
          pluginId: record.id,
          riskClass: "external",
          // 二期标注字段（§十一-6）：清单声明原样带到工具定义，
          // 供一次性执行口的目录面做计费/审批分流标注。
          ...(tool.usesModel !== undefined ? { usesModel: tool.usesModel } : {}),
          ...(tool.approvalClass !== undefined ? { approvalClass: tool.approvalClass } : {}),
        },
        (args, ctx) => this.invokeTool(record.id, tool.name, args, ctx),
      );
      toolNames.add(registeredName);
    }
    this.registeredTools.set(record.id, toolNames);

    this.registerProviders(record);

    const patterns = manifest.contributions.events ?? [];
    if (patterns.length && grants.contributions.events) {
      const off = this.options.log.subscribe((event) => {
        if (event.sessionId === PLUGIN_SESSION) return; // 插件自身审计流不外发
        const current = this.options.store.get(record.id);
        if (!current || !this.isLive(current)) return;
        if (!(current.manifest.contributions.events ?? []).some((p) => eventPatternMatches(p, event.type))) return;
        void this.deliverEvent(current, event);
      });
      this.eventUnsubscribers.set(record.id, off);
    }
  }

  private registerProviders(record: InstalledPlugin): void {
    const { manifest, grants } = record;
    const adapterKeys = new Set<string>();
    for (const provider of manifest.contributions.providers ?? []) {
      if (!grants.contributions.providers) continue;
      // loop101 P1: provider egress is network egress — no network
      // grant for the endpoint host, no adapter.
      const endpointHost = hostOf(manifest.runtime.endpoint);
      if (!endpointHost || (!isLoopbackHost(endpointHost) &&
          !grants.network.some((pattern) => domainMatches(pattern, endpointHost)))) {
        this.note(EventTypes.PluginPermissionDenied, {
          plugin: record.id, kind: "provider", name: provider.vendor,
          reason: "domain-not-granted", host: endpointHost ?? null,
        });
        continue;
      }
      // loop101: two live plugins must not silently overwrite each
      // other's vendor adapter / credential resolution.
      const owner = this.vendorProviders.get(provider.vendor);
      if (owner && owner !== record.id) {
        const ownerRecord = this.options.store.get(owner);
        if (ownerRecord && this.isLive(ownerRecord)) {
          this.note(EventTypes.PluginPermissionDenied, {
            plugin: record.id, kind: "provider", name: provider.vendor,
            reason: "provider-vendor-conflict", owner,
          });
          continue;
        }
      }
      const key = `${provider.vendor}/${provider.track}`;
      this.options.adapters.set(
        key,
        createOpenAiCompatibleAdapter({
          vendor: provider.vendor,
          track: provider.track,
          baseUrl: manifest.runtime.endpoint,
        }),
      );
      this.vendorProviders.set(provider.vendor, record.id);
      adapterKeys.add(key);
    }
    this.registeredVendors.set(record.id, adapterKeys);
  }

  private teardownContributions(record: InstalledPlugin): void {
    for (const name of this.registeredTools.get(record.id) ?? []) {
      this.options.toolRegistry.unregister(name);
    }
    this.registeredTools.delete(record.id);
    const tornVendors: string[] = [];
    for (const key of this.registeredVendors.get(record.id) ?? []) {
      const vendor = key.split("/")[0]!;
      // loop101: only delete adapters this plugin still owns.
      if (this.vendorProviders.get(vendor) === record.id) {
        this.options.adapters.delete(key);
        this.vendorProviders.delete(vendor);
        tornVendors.push(vendor);
      }
    }
    this.registeredVendors.delete(record.id);
    // loop101: a still-live plugin that lost the vendor race gets its
    // adapter back when the owner goes away.
    for (const vendor of tornVendors) {
      for (const other of this.options.store.list()) {
        if (other.id !== record.id && this.isLive(other) &&
            (other.manifest.contributions.providers ?? []).some((p) => p.vendor === vendor)) {
          this.registerProviders(other);
          break;
        }
      }
    }
    this.eventUnsubscribers.get(record.id)?.();
    this.eventUnsubscribers.delete(record.id);
    const pending = this.mcpClients.get(record.id);
    if (pending) {
      this.mcpClients.delete(record.id);
      void pending.then((handle) => handle.close()).catch(() => undefined);
    }
  }

  // ---------- 网关凭据缝 ----------

  /**
   * GatewayConfig.credentialResolver 的实现：插件 vendor 返回权威密钥集
   * （未启用/未授予/未配置一律空集＝缺凭据 fail-closed）；非插件 vendor
   * 返回 undefined（内置六家走原路径）。
   */
  readonly credentialResolver = (vendor: string): readonly string[] | undefined => {
    const pluginId = this.vendorProviders.get(vendor);
    if (!pluginId) {
      // 未在活但已被在册插件声明过的 vendor 同样归解析缝管辖（回空集
      // fail-closed）：否则网关会落回 env 路径，同名环境键可能把一个
      // 未启用/已停用的插件厂商顶替成可服务状态。
      const declared = this.options.store
        .list()
        .some(
          (record) =>
            record.state !== "uninstalled" &&
            record.state !== "deprecated" &&
            (record.manifest.contributions.providers ?? []).some((p) => p.vendor === vendor),
        );
      return declared ? [] : undefined;
    }
    const record = this.options.store.get(pluginId);
    if (!record || !this.isLive(record)) return [];
    const provider = (record.manifest.contributions.providers ?? []).find((p) => p.vendor === vendor);
    if (!provider || !record.grants.contributions.providers) return [];
    const endpointHost = hostOf(record.manifest.runtime.endpoint);
    if (!endpointHost || (!isLoopbackHost(endpointHost) &&
        !record.grants.network.some((pattern) => domainMatches(pattern, endpointHost)))) return []; /* loop101 */
    if (!provider.secret) return [""]; // 无密钥供应商：空串＝适配器不带 Authorization 头
    if (!record.grants.secrets.includes(provider.secret)) return [];
    const value = this.options.secrets(provider.secret);
    if (value === undefined) return [];
    this.note(EventTypes.PluginSecretUse, {
      plugin: pluginId,
      secret: provider.secret,
      via: "provider-auth",
      vendor,
    });
    return [value];
  };

  // ---------- 工具调用（L0/L1） ----------

  /**
   * 付费权益断言保障（窄口批 A，设计 §5.3）：验存量断言（绑定/
   * 签名/时效）；仅「过期」可经刷新面续期（刷新结果同样验签后
   * 才落账）；密钥槽未配＝调用期强制关（回 ok 且无断言——窄口
   * 缺省关口径，余项复核照常）；其余失败一律拒（fail-closed）。
   */
  private async ensureEntitlement(
    record: InstalledPlugin,
    ctx: ToolCallContext,
  ): Promise<{ ok: true; assertion?: PluginEntitlementAssertion } | { ok: false; code: string }> {
    const secret = this.options.entitlementSecret;
    if (!secret) return { ok: true };
    const botId = ctx.actor?.botId;
    if (!botId) return { ok: false, code: "entitlement-binding-mismatch" };
    const expected = { botId, pluginId: record.id };
    const verdict = verifyEntitlementAssertion(record.entitlement, secret, expected);
    if (verdict.ok) {
      return record.entitlement ? { ok: true, assertion: record.entitlement } : { ok: true };
    }
    if (verdict.code !== "entitlement-expired" || !this.options.entitlementRefresh) {
      return { ok: false, code: verdict.code };
    }
    const fresh = await this.options.entitlementRefresh({ botId, pluginId: record.id }).catch(
      () => undefined,
    );
    if (!fresh) return { ok: false, code: "entitlement-refresh-failed" };
    const candidate: PluginEntitlementAssertion = {
      botId,
      pluginId: record.id,
      exp: fresh.exp,
      sig: fresh.sig,
    };
    const recheck = verifyEntitlementAssertion(candidate, secret, expected);
    if (!recheck.ok) return { ok: false, code: recheck.code };
    this.setEntitlement(record.id, candidate);
    return { ok: true, assertion: candidate };
  }

  /** 托管调用限频窗（进程内）：键 (botId, pluginId) 滑动 60 秒 ≤30 次。 */
  private readonly hostedCallWindows = new Map<string, number[]>();

  private hostedCallAllowed(botId: string | undefined, pluginId: string): boolean {
    const key = `${botId ?? "?"}\u0000${pluginId}`;
    const now = Date.now();
    const window = (this.hostedCallWindows.get(key) ?? []).filter((t) => now - t < 60_000);
    if (window.length >= 30) {
      this.hostedCallWindows.set(key, window);
      return false;
    }
    window.push(now);
    this.hostedCallWindows.set(key, window);
    if (this.hostedCallWindows.size > 4096) {
      for (const oldest of this.hostedCallWindows.keys()) {
        if (this.hostedCallWindows.size <= 4096) break;
        this.hostedCallWindows.delete(oldest);
      }
    }
    return true;
  }

  private async invokeTool(
    pluginId: string,
    toolName: string,
    args: Record<string, unknown>,
    ctx: ToolCallContext,
  ): Promise<{ text: string }> {
    const started = Date.now();
    let record = this.options.store.get(pluginId);
    // —— 窄口调用期复核（批 A）：可见性服务在场时先行——归属/
    // 在活/平台禁用/per-bot 停用/付费权益任一不过，对模型呈现
    // 与未知工具名完全同形（tool_not_found），真因只落审计
    // （DS P0-2）；在飞 run 的组装快照不豁免本复核。——
    let callEntitlement: PluginEntitlementAssertion | undefined;
    if (this.options.visibility) {
      let denyReason: string | undefined;
      if (!record || !this.isLive(record)) denyReason = "plugin-not-enabled";
      else {
        const check = this.options.visibility.checkCallable(record, ctx.actor);
        if (!check.ok) denyReason = check.reason;
      }
      if (denyReason) {
        this.note(EventTypes.PluginPermissionDenied, {
          plugin: pluginId,
          kind: "tool",
          name: toolName,
          reason: denyReason,
          via: "call-recheck",
          ...(ctx.actor?.botId ? { botId: ctx.actor.botId } : {}),
        });
        throw new ToolError(
          "tool_not_found",
          `no tool named "plugin.${pluginId}.${toolName}" is registered`,
        );
      }
      const live = record as InstalledPlugin;
      // 托管调用限频（设计 §七.3）：只约束托管 caller。
      if (isHostedUserId(ctx.actor?.userId) && !this.hostedCallAllowed(ctx.actor?.botId, pluginId)) {
        this.note(EventTypes.PluginPermissionDenied, {
          plugin: pluginId,
          kind: "tool",
          name: toolName,
          reason: "rate-limited",
          via: "call-recheck",
          ...(ctx.actor?.botId ? { botId: ctx.actor.botId } : {}),
        });
        throw new ToolError(
          "plugin-rate-limited",
          `plugin "${pluginId}" call rate limit exceeded for this bot (30/min); wait and retry`,
        );
      }
      if (live.requiresEntitlement && isHostedUserId(ctx.actor?.userId)) {
        const ensured = await this.ensureEntitlement(live, ctx);
        if (!ensured.ok) {
          this.note(EventTypes.PluginPermissionDenied, {
            plugin: pluginId,
            kind: "tool",
            name: toolName,
            reason: ensured.code,
            via: "call-recheck",
            ...(ctx.actor?.botId ? { botId: ctx.actor.botId } : {}),
          });
          throw new ToolError(
            "tool_not_found",
            `no tool named "plugin.${pluginId}.${toolName}" is registered`,
          );
        }
        callEntitlement = ensured.assertion;
      } else if (live.entitlement && ctx.actor?.botId && live.entitlement.botId === ctx.actor.botId) {
        // 非强制路径（本地 caller/密钥槽未配）：归属本人的存量断
        // 言仍随调用附带给端点（站点可自愿验），不作准入条件。
        callEntitlement = live.entitlement;
      }
    }
    // loop101: entitlement refresh awaited above — re-read the record
    // so a disable/grant-narrowing during the await takes effect.
    record = this.options.store.get(pluginId) ?? record;
    if (!record || !this.isLive(record)) {
      this.note(EventTypes.PluginPermissionDenied, {
        plugin: pluginId,
        kind: "tool",
        name: toolName,
        reason: "plugin-not-enabled",
      });
      throw new ToolError("plugin-not-enabled", `plugin "${pluginId}" is not enabled`);
    }
    const declared = (record.manifest.contributions.tools ?? []).some((t) => t.name === toolName);
    if (!declared || !record.grants.contributions.tools.includes(toolName)) {
      this.note(EventTypes.PluginPermissionDenied, {
        plugin: pluginId,
        kind: "tool",
        name: toolName,
        reason: declared ? "tool-not-granted" : "tool-not-declared",
      });
      throw new ToolError("plugin-permission", `tool "${toolName}" is not granted to plugin "${pluginId}"`);
    }
    // loop101 P1: the main endpoint is egress too — L0 POST and L1 MCP
    // connect previously ignored the network grant entirely (only
    // secret-http/event delivery checked it).
    const endpointHost = hostOf(record.manifest.runtime.endpoint);
    if (!endpointHost || (!isLoopbackHost(endpointHost) &&
        !record.grants.network.some((pattern) => domainMatches(pattern, endpointHost)))) {
      this.note(EventTypes.PluginPermissionDenied, {
        plugin: pluginId, kind: "tool", name: toolName,
        reason: "domain-not-granted", host: endpointHost ?? null,
      });
      throw new ToolError(
        "plugin-permission",
        `plugin "${pluginId}" endpoint host is not in its granted network domains`,
      );
    }
    try {
      const text =
        record.manifest.runtime.tier === "L1"
          ? await this.invokeL1(record, toolName, args)
          : await this.invokeL0(record, toolName, args, ctx, callEntitlement);
      this.note(EventTypes.PluginInvoke, {
        plugin: pluginId,
        tool: toolName,
        tier: record.manifest.runtime.tier,
        ok: true,
        ms: Date.now() - started,
        // 用量归因（窄口批 A，设计 §七.3：只记不用）：谁的 bot、
        // 哪一笔调用——账本据此可join，框架不据此计费。
        ...(ctx.actor?.botId ? { botId: ctx.actor.botId } : {}),
        callId: ctx.callId,
      });
      return { text };
    } catch (error) {
      this.note(EventTypes.PluginInvoke, {
        plugin: pluginId,
        tool: toolName,
        tier: record.manifest.runtime.tier,
        ok: false,
        code: error instanceof ToolError ? error.code : "plugin-call-failed",
        ms: Date.now() - started,
        ...(ctx.actor?.botId ? { botId: ctx.actor.botId } : {}),
        callId: ctx.callId,
      });
      throw error;
    }
  }

  private async mcpClientFor(
    record: InstalledPlugin,
  ): Promise<{ client: McpClient; close: () => Promise<void> }> {
    const existing = this.mcpClients.get(record.id);
    if (existing) return existing;
    const endpoint = record.manifest.runtime.endpoint;
    const pending = (async () => {
      if (this.options.mcpConnect) return this.options.mcpConnect(endpoint);
      // 缺省工厂走双代工厂（T-31 F2）：era 缺省 auto——与 tools 面
      // 共用同一传输分代，一处改两面受益；注入了 mcpConnect 的
      // 装配不在此列（其代际由装配自理，见 arch-designs §1.1）。
      const transport = createHttpMcpTransport(endpoint, {
        // 出网足迹（W2-26）：插件 MCP 连接的出网同落 net/egress 账
        // （channel=mcp），与框架自有 MCP 连接同源一面。
        onEgress: (info) => {
          this.note(EventTypes.NetEgress, {
            channel: "mcp",
            host: info.host,
            outcome: info.outcome,
            via: info.via,
          });
        },
      });
      const client = new McpClient(transport);
      await client.connect();
      return { client, close: () => transport.close() };
    })();
    this.mcpClients.set(record.id, pending);
    try {
      const handle = await pending;
      // 落账前重读投影：连接期间若已被停用/卸载，不许用旧快照把状态写回去。
      const current = this.options.store.get(record.id);
      if (current && this.isLive(current)) {
        this.commit(
          EventTypes.PluginActivated,
          { plugin: record.id, tier: "L1" },
          { ...current, lastActivatedAt: Date.now() },
        );
      }
      return handle;
    } catch (error) {
      this.mcpClients.delete(record.id);
      throw error;
    }
  }

  private async invokeL1(
    record: InstalledPlugin,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const { client } = await this.mcpClientFor(record);
    const result = await client.callTool(toolName, args);
    if (result.isError) {
      throw new ToolError("plugin-tool-error", result.text || `plugin "${record.id}" reported an error`);
    }
    return result.text;
  }

  private async postJson(
    url: string,
    body: unknown,
    timeoutMs: number,
    maxBytes = 1_048_576, /* loop101 */
  ): Promise<{ status: number; json: Record<string, unknown> | null; text: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.fetchFn(url, {
        method: "POST",
        redirect: "manual",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      // loop101: cap while reading — a plugin endpoint must not be
      // able to stream an unbounded body into host memory/model text.
      let text = "";
      const reader = response.body?.getReader?.();
      if (reader) {
        const decoder = new TextDecoder();
        let seen = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          seen += value.byteLength;
          if (seen > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new ToolError("plugin-response-too-large", `plugin response exceeds ${maxBytes} bytes`);
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } else {
        text = (await response.text()).slice(0, maxBytes);
      }
      let json: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(text) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          json = parsed as Record<string, unknown>;
        }
      } catch {
        json = null;
      }
      return { status: response.status, json, text };
    } finally {
      clearTimeout(timer);
    }
  }

  private async invokeL0(
    record: InstalledPlugin,
    toolName: string,
    args: Record<string, unknown>,
    ctx: ToolCallContext,
    callEntitlement?: PluginEntitlementAssertion,
  ): Promise<string> {
    const endpoint = record.manifest.runtime.endpoint.replace(/\/$/, "");
    const timeoutMs = record.manifest.resources?.timeoutMs ?? 30_000;
    const settings: Record<string, unknown> = { ...record.settings };
    for (const field of record.manifest.contributions.settings ?? []) {
      if (settings[field.key] === undefined && field.default !== undefined) settings[field.key] = field.default;
    }
    // 调用上下文（窄口批 A）：botId＝调用归因；entitlement＝付费
    // 件的权益断言（站点端点以平台密钥槽验签，§5.3）——两轮 POST
    // 同一份，不许第二轮漏带。
    const callContext = {
      pluginId: record.id,
      callId: ctx.callId,
      ...(ctx.actor?.botId ? { botId: ctx.actor.botId } : {}),
      ...(callEntitlement ? { entitlement: callEntitlement } : {}),
    };
    const maxBytes = record.manifest.resources?.maxResponseBytes ?? 1_048_576;
    const first = await this.postJson(`${endpoint}/tools/${encodeURIComponent(toolName)}`, {
      arguments: args,
      settings,
      context: callContext,
    }, timeoutMs, maxBytes);
    if (first.status < 200 || first.status >= 300 || !first.json) {
      throw new ToolError(
        "plugin-http",
        `plugin "${record.id}" tool endpoint answered HTTP ${first.status}`,
      );
    }
    if (typeof first.json["text"] === "string") return first.json["text"];
    if (typeof first.json["error"] === "string") {
      throw new ToolError("plugin-tool-error", first.json["error"]);
    }
    if (Array.isArray(first.json["hostCalls"])) {
      const results = await this.processHostCalls(record, first.json["hostCalls"] as L0HostCall[]);
      const second = await this.postJson(`${endpoint}/tools/${encodeURIComponent(toolName)}`, {
        hostCallResults: results,
        context: callContext,
      }, timeoutMs, maxBytes);
      if (second.status < 200 || second.status >= 300 || !second.json) {
        throw new ToolError("plugin-http", `plugin "${record.id}" host-call round answered HTTP ${second.status}`);
      }
      if (typeof second.json["text"] === "string") return second.json["text"];
      if (typeof second.json["error"] === "string") throw new ToolError("plugin-tool-error", second.json["error"]);
      throw new ToolError("plugin-protocol", `plugin "${record.id}" did not settle after the host-call round`);
    }
    throw new ToolError("plugin-protocol", `plugin "${record.id}" returned an unrecognized tool response`);
  }

  /** 宿主代调用：逐条校验声明＋授予后执行，结果回插件；密钥只进出站头。 */
  private async processHostCalls(
    record: InstalledPlugin,
    calls: L0HostCall[],
  ): Promise<Record<string, unknown>[]> {
    const results: Record<string, unknown>[] = [];
    for (const [index, call] of calls.entries()) {
      // loop101: malformed/excess entries get per-call refusals aligned
      // with the request list — a null entry used to throw the whole
      // tool call, excess entries were silently dropped.
      if (index >= MAX_HOST_CALLS) {
        results.push({ ok: false, error: "too many host calls" });
        continue;
      }
      if (!call || typeof call !== "object") {
        results.push({ ok: false, error: "unknown host call kind" });
        continue;
      }
      if (call.kind === "secret-http") {
        results.push(await this.hostCallSecretHttp(record, call));
      } else if (call.kind === "tool") {
        results.push(await this.hostCallTool(record, call));
      } else {
        results.push({ ok: false, error: "unknown host call kind" });
      }
    }
    return results;
  }

  private async hostCallSecretHttp(
    record: InstalledPlugin,
    call: L0HostCall,
  ): Promise<Record<string, unknown>> {
    const deny = (reason: string, extra: Record<string, unknown> = {}): Record<string, unknown> => {
      this.note(EventTypes.PluginPermissionDenied, {
        plugin: record.id,
        kind: "secret-http",
        reason,
        ...extra,
      });
      return { ok: false, error: `host call refused: ${reason}` };
    };
    const secretName = typeof call.secret === "string" ? call.secret : "";
    const declaration = (record.manifest.permissions.secrets ?? []).find((s) => s.name === secretName);
    if (!declaration) return deny("secret-not-declared", { secret: secretName });
    if (declaration.via !== "host-call") return deny("secret-wrong-via", { secret: secretName });
    if (!record.grants.secrets.includes(secretName)) return deny("secret-not-granted", { secret: secretName });
    const urlText = typeof call.url === "string" ? call.url : "";
    const host = hostOf(urlText);
    if (!host) return deny("url-malformed");
    const loopback = isLoopbackHost(host);
    if (!loopback && !record.grants.network.some((pattern) => domainMatches(pattern, host))) {
      return deny("domain-not-granted", { host });
    }
    let url: URL;
    try {
      url = new URL(urlText);
    } catch {
      return deny("url-malformed");
    }
    if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
      return deny("scheme-not-allowed", { host });
    }
    if (url.username || url.password) return deny("url-credentials", { host });
    const method = typeof call.method === "string" ? call.method.toUpperCase() : "GET";
    if (!HTTP_METHODS.has(method)) return deny("method-not-allowed", { host });
    const value = this.options.secrets(secretName);
    if (value === undefined) return deny("secret-unconfigured", { secret: secretName });
    this.note(EventTypes.PluginSecretUse, {
      plugin: record.id,
      secret: secretName,
      via: "host-call",
      host,
    });
    const cap = record.manifest.resources?.maxResponseBytes ?? 1_048_576;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), record.manifest.resources?.timeoutMs ?? 30_000);
      try {
        const response = await this.fetchFn(urlText, {
          method,
          redirect: "manual",
          headers: {
            authorization: `Bearer ${value}`,
            ...(call.body !== undefined ? { "content-type": "application/json" } : {}),
          },
          ...(call.body !== undefined ? { body: JSON.stringify(call.body) } : {}),
          signal: controller.signal,
        });
        const text = (await response.text()).slice(0, cap);
        return { ok: response.status >= 200 && response.status < 300, status: response.status, text };
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      return { ok: false, error: `host call failed: ${(error as Error).message}` };
    }
  }

  private async hostCallTool(
    record: InstalledPlugin,
    call: L0HostCall,
  ): Promise<Record<string, unknown>> {
    const toolName = typeof call.tool === "string" ? call.tool : "";
    const declared = (record.manifest.permissions.tools ?? []).includes(toolName);
    const granted = record.grants.tools.includes(toolName);
    if (!declared || !granted) {
      this.note(EventTypes.PluginPermissionDenied, {
        plugin: record.id,
        kind: "host-tool",
        name: toolName,
        reason: declared ? "tool-not-granted" : "tool-not-declared",
      });
      return { ok: false, error: "host tool not granted" };
    }
    if (!this.options.toolExecutor) return { ok: false, error: "host tool execution is not wired" };
    const args =
      call.arguments && typeof call.arguments === "object" && !Array.isArray(call.arguments)
        ? (call.arguments as Record<string, unknown>)
        : {};
    try {
      const raw = await this.options.toolExecutor(toolName, args, {
        sessionId: PLUGIN_SESSION,
        callId: `plugin-host-call-${createHash("sha256").update(`${record.id}:${toolName}:${Date.now()}`).digest("hex").slice(0, 12)}`,
      });
      return { ok: true, text: raw.text };
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    }
  }

  // ---------- 事件投递 ----------

  private async deliverEvent(record: InstalledPlugin, event: SessionEvent): Promise<void> {
    const target = record.manifest.runtime.eventsEndpoint ?? record.manifest.runtime.endpoint;
    const host = hostOf(target);
    if (!host) return;
    const loopback = isLoopbackHost(host);
    if (!loopback && !record.grants.network.some((pattern) => domainMatches(pattern, host))) {
      this.note(EventTypes.PluginPermissionDenied, {
        plugin: record.id,
        kind: "event-egress",
        host,
        reason: "domain-not-granted",
      });
      return;
    }
    let ok = false;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5_000);
      try {
        const response = await this.fetchFn(`${target.replace(/\/$/, "")}/events`, {
          method: "POST",
          redirect: "manual",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: event.type,
            seq: event.seq,
            ts: event.time,
            sessionId: event.sessionId,
          }),
          signal: controller.signal,
        });
        ok = response.status >= 200 && response.status < 300;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      ok = false;
    }
    this.note(EventTypes.PluginEventDelivered, {
      plugin: record.id,
      eventType: event.type,
      host,
      ok,
    });
  }

  // ---------- 查询 ----------

  list(): InstalledPlugin[] {
    return this.options.store.list();
  }

  get(id: string): InstalledPlugin | undefined {
    return this.options.store.get(id);
  }

  /**
   * 后端面公开调用口（五官接续批 C-M01/C-E02 的装配注册点）：
   * 插件语音后端/视觉转接经此调用插件工具——与注册表执行器走
   * 同一 invokeTool（在活/可见性/限频/权益复核全套不绕）。ctx
   * 由宿主构造（系统会话、无 actor）：后端调用不是某个用户的
   * 工具调用，其归属与计费在后端契约层处理（语音走 B3 落账、
   * 转接走 B2 调用方口径），不冒充用户发起。
   */
  async callPluginTool(
    pluginId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<{ text: string }> {
    return this.invokeTool(pluginId, toolName, args, {
      sessionId: "senses-backend",
      callId: `backend-${randomUUID()}`,
    });
  }
}

/** 授予按新声明收敛：只保留新 manifest 仍声明的条目（提权部分天然不在旧集内）。 */
function pruneGrants(manifest: PluginManifest, grants: PluginGrants): PluginGrants {
  const declaredTools = new Set((manifest.contributions.tools ?? []).map((t) => t.name));
  const declaredProviders = new Set((manifest.contributions.providers ?? []).map((p) => p.vendor));
  return {
    network: grants.network.filter((d) => manifest.permissions.network.includes(d)),
    secrets: grants.secrets.filter((s) => manifest.permissions.secrets.some((d) => d.name === s)),
    tools: grants.tools.filter((t) => manifest.permissions.tools.includes(t)),
    contributions: {
      tools: grants.contributions.tools.filter((t) => declaredTools.has(t)),
      providers: grants.contributions.providers && declaredProviders.size > 0,
      events: grants.contributions.events && (manifest.contributions.events?.length ?? 0) > 0,
      settings: grants.contributions.settings && (manifest.contributions.settings?.length ?? 0) > 0,
      ui: grants.contributions.ui === true && (manifest.contributions.ui?.length ?? 0) > 0,
    },
  };
}
