// 插件注册表存储（批 7）：磁盘 JSON 是事件日志的投影——每次状态
// 迁移先落 plugin/* 事件（事件 data 携带迁移后的记录快照）再写本
// 文件；启动时可据日志重建投影并对账（rebuildFromEvents，威胁面
// T-7-08）。密钥值永不进记录（只有密钥名出现在 manifest/grants 里）。
// 生命周期状态机：迁移表是唯一合法边集，表外迁移抛 PluginStateError。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SessionEvent } from "../kernel/events.js";
import type { SourcePin } from "../kernel/source-pin.js";
import type { PluginEntitlementAssertion } from "./entitlement.js";
import { manifestHash, validateManifest, type PluginManifest } from "./manifest.js"; /* loop101 */
import { emptyGrants, normalizeGrants, validateGrants, type PluginGrants } from "./permissions.js"; /* loop101 */

export type PluginState =
  | "discovered"
  | "verified"
  | "authorized"
  | "enabled"
  | "disabled"
  | "update-pending"
  | "frozen"
  | "deprecated"
  | "uninstalled";

export type PluginSource = { kind: "link"; url: string } | { kind: "local"; path: string };

export interface PendingUpdate {
  manifest: PluginManifest;
  manifestHash: string;
  version: string;
  source: PluginSource;
  /** 挂起前的状态：驳回更新时回到这里。 */
  prevState: PluginState;
  /** 挂起包携带的源 commit（G-63②）：接受更新时才据此移动记录的钉定值。 */
  sourceCommit?: string;
}

export interface InstalledPlugin {
  id: string;
  version: string;
  manifest: PluginManifest;
  manifestHash: string;
  signer: string;
  source: PluginSource;
  /**
   * 导入钉源（G-63②）：安装那一刻的源 commit 冻结于此；只许经
   * 重装/被接受的更新移动，并落 plugin/source-pin-changed 事件。
   * 后续拉取与它不一致走 InstallOutcome.warnings 显式告警。
   */
  sourcePin?: SourcePin;
  /** 信任档展示：link＝远程钉版包；local＝本地安装（降信任档）。 */
  trustTier: "link" | "local";
  /**
   * 平台显式共享标记（窄口批 A）：true＝平台预置给全体用户的件，
   * 托管形态下仍全 bot 可见。只许平台经 host.setShared 写入（落
   * plugin/shared 事件、HQ 可审计）；第三方 manifest 自带同名字段
   * 一律不读（Fable P0-3）。缺省 undefined＝未标记。
   */
  shared?: boolean;
  /**
   * 付费件标记（窄口批 A）：市场链按目录价（单一事实源）在装成
   * 后置位——调用期对托管 caller 须续查权益断言（见 entitlement
   * 字段与 host.invokeTool）。本地直装的件不经市场链、无此标记。
   */
  requiresEntitlement?: boolean;
  /**
   * 当前归属 bot 的权益断言（窄口批 A，§5.3）：装付费件时经
   * entitled 链取得、随记录保存，调用期附带给站点端点验签；过
   * 期由框架在调用前刷新。sig 永不经任何用户面流出。
   */
  entitlement?: PluginEntitlementAssertion;
  state: PluginState;
  grants: PluginGrants;
  settings: Record<string, string | number | boolean>;
  pendingUpdate?: PendingUpdate;
  installedAt: number;
  updatedAt: number;
  lastActivatedAt?: number;
}

const TRANSITIONS: Readonly<Record<PluginState, readonly PluginState[]>> = {
  discovered: ["verified", "uninstalled"],
  verified: ["authorized", "frozen", "deprecated", "uninstalled"],
  authorized: ["enabled", "frozen", "deprecated", "uninstalled", "update-pending"],
  enabled: ["disabled", "frozen", "deprecated", "uninstalled", "update-pending"],
  disabled: ["enabled", "frozen", "deprecated", "uninstalled", "update-pending"],
  "update-pending": ["authorized", "enabled", "disabled", "frozen", "uninstalled"],
  frozen: ["verified", "uninstalled"],
  deprecated: ["uninstalled"],
  uninstalled: [],
};

export class PluginStateError extends Error {
  readonly code = "plugin-state";
  constructor(from: PluginState, to: PluginState) {
    super(`plugin lifecycle: transition ${from} -> ${to} is not allowed`);
    this.name = "PluginStateError";
  }
}

export function canTransition(from: PluginState, to: PluginState): boolean {
  // loop101: a bogus persisted state is "not allowed", not a TypeError.
  return (TRANSITIONS[from] ?? []).includes(to);
}

export function assertTransition(from: PluginState, to: PluginState): void {
  if (!canTransition(from, to)) throw new PluginStateError(from, to);
}

const STORE_FILE = "installed.json";

export class PluginStore {
  private records = new Map<string, InstalledPlugin>();
  private readonly filePath: string;

  constructor(private readonly dir: string) {
    this.filePath = join(dir, STORE_FILE);
  }

  /**
   * 读盘恢复投影；文件不存在＝空表。损坏 JSON 响亮失败（不静默清表）。
   * 载入复验（T-84 批二十九，设计 §一残余缺口①处置）：每条记录的
   * manifest 当场重算 manifestHash 与落盘值比对（挂起更新的候选清单
   * 同验）——投影被篡改/写坏时响亮抛错、不带病恢复；此前只能靠
   * rebuildFromEvents 对账在非常规路径发现。注：签名值不随记录落盘
   * （记录只有 signer 名，信任名单在装配/宿主层），载入侧无从复验
   * 签，验签仍只在安装/更新面（host.install/update）——本复验管的
   * 是「清单内容与落盘指纹是否还是同一份」。
   */
  load(): this {
    mkdirSync(this.dir, { recursive: true });
    if (existsSync(this.filePath)) {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as { records?: InstalledPlugin[] };
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.records)) {
        throw new Error(`plugin store: malformed projection in ${this.filePath} (records must be an array)`);
      }
      const records = parsed.records;
      const seenIds = new Set<string>();
      for (const record of records) {
        if (!record || typeof record.id !== "string" || !record.manifest) {
          throw new Error(`plugin store: malformed record in ${this.filePath} (missing id/manifest)`);
        }
        // loop101: hash alone does not make a record trustworthy —
        // grants beyond the declaration, bogus states, id/version
        // mismatch and duplicate records are tamper/corruption too.
        const refuse = (why: string): never => {
          throw new Error(`plugin store: ${why} for "${record.id}" in ${this.filePath}; refusing to load`);
        };
        if (seenIds.has(record.id)) refuse("duplicate record");
        seenIds.add(record.id);
        const manifestVerdict = validateManifest(record.manifest);
        if (!manifestVerdict.ok) refuse(`stored manifest is invalid (${manifestVerdict.issues[0] ?? "unknown"})`);
        if (record.manifest.id !== record.id) refuse("record id does not match manifest id");
        if (record.version !== record.manifest.version) refuse("record version does not match manifest version");
        if (!(record.state in TRANSITIONS)) refuse(`unknown lifecycle state "${String(record.state)}"`);
        const grants = normalizeGrants(record.grants);
        if (!grants) refuse("malformed grants");
        const grantIssues = validateGrants(record.manifest, grants!);
        if (grantIssues.length) refuse(`grants exceed the declaration (${grantIssues[0]})`);
        record.grants = grants!;
        if (!record.settings || typeof record.settings !== "object" || Array.isArray(record.settings) ||
            Object.values(record.settings).some((v) => !["string", "number", "boolean"].includes(typeof v))) {
          refuse("malformed settings");
        }
        if (record.shared !== undefined && typeof record.shared !== "boolean") refuse("malformed shared flag");
        if (record.requiresEntitlement !== undefined && typeof record.requiresEntitlement !== "boolean") {
          refuse("malformed requiresEntitlement flag");
        }
        const actual = manifestHash(record.manifest);
        if (actual !== record.manifestHash) {
          throw new Error(
            `plugin store: manifest hash mismatch for "${record.id}" in ${this.filePath} — stored ${record.manifestHash}, recomputed ${actual}; the on-disk projection does not match its manifests (tampered or corrupt), refusing to load`,
          );
        }
        if (record.pendingUpdate) {
          if (!record.pendingUpdate.manifest ||
              record.pendingUpdate.manifest.id !== record.id ||
              record.pendingUpdate.version !== record.pendingUpdate.manifest.version ||
              !(record.pendingUpdate.prevState in TRANSITIONS) ||
              !validateManifest(record.pendingUpdate.manifest).ok) {
            throw new Error(
              `plugin store: malformed pending update for "${record.id}" in ${this.filePath}; refusing to load`,
            );
          }
          const pendingActual = manifestHash(record.pendingUpdate.manifest);
          if (pendingActual !== record.pendingUpdate.manifestHash) {
            throw new Error(
              `plugin store: pending-update manifest hash mismatch for "${record.id}" in ${this.filePath} — stored ${record.pendingUpdate.manifestHash}, recomputed ${pendingActual}; refusing to load`,
            );
          }
        }
      }
      this.records = new Map(records.map((r) => [r.id, r]));
    }
    return this;
  }

  private persist(): void {
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify({ records: [...this.records.values()] }, null, 2), "utf8");
    renameSync(tmp, this.filePath);
  }

  get(id: string): InstalledPlugin | undefined {
    return this.records.get(id);
  }

  list(): InstalledPlugin[] {
    return [...this.records.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** 写入/更新一条记录并落盘。调用方必须先落事件日志（顺序纪律）。 */
  put(record: InstalledPlugin): void {
    this.records.set(record.id, record);
    this.persist();
  }

  /** 迁移状态：校验合法边后改状态＋更新时间并落盘，返回新记录。 */
  transition(record: InstalledPlugin, to: PluginState): InstalledPlugin {
    assertTransition(record.state, to);
    const next: InstalledPlugin = { ...record, state: to, updatedAt: Date.now() };
    if (to !== "update-pending") delete next.pendingUpdate;
    this.put(next);
    return next;
  }

  /**
   * 据事件日志重建投影（T-7-08 自检面）：折叠 plugin/* 事件中携带的
   * 记录快照（record 字段），后写覆盖先写；返回重建出的记录集。
   * 纯函数，不触盘。
   */
  static rebuildFromEvents(events: readonly SessionEvent[]): InstalledPlugin[] {
    const byId = new Map<string, InstalledPlugin>();
    for (const event of events) {
      if (!event || typeof event.type !== "string" || !event.type.startsWith("plugin/")) continue;
      const data = event.data as { record?: InstalledPlugin } | null;
      if (data && typeof data === "object" && data.record && typeof data.record.id === "string" && data.record.id) {
        byId.set(data.record.id, structuredClone(data.record)); /* loop101: no aliasing */
      }
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** 新记录的空授予基线（授权前恒为空集）。 */
  static emptyGrants(): PluginGrants {
    return emptyGrants();
  }
}
