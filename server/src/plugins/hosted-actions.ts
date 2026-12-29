// 托管票插件四动作面（托管面插件启用窄口批 A，2026-11-22）：设
// 计正本 hosted-plugin-narrow-gate-design-2026-11-22.md §六。托
// 管 actor 经协议面 /api/plugins 的 install/uninstall/disable/
// enable 四个动作点装/管理插件——与 AI 自装同一落点（同一安装
// 链、同一市场归因折叠），审计经 via: "market-click" 区分入口。
//
// 安全口径：
// - install 只走目录行→bundle→assessBundle(hosted) 全闸：闸判
//   非 auto 即拒（审批不赦——本面根本没有审批通道）；
// - uninstall/disable/enable 在 handler 内复核归属（归属 bot 本
//   人；disable/enable 另许平台 shared 件），不过即拒并落
//   rejected 审计；
// - disable/enable 只写 per-bot 状态事件（market-action 流），
//   永不触碰进程级 enabled——停用是「这个 bot 不用它」的视图事
//   实，不是全进程下线（DS P0-4）。
import { EventTypes, type ActorRef } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import {
  verifyEntitlementAssertion,
  type PluginEntitlementAssertion,
} from "./entitlement.js";
import { PLUGIN_SESSION, PluginError, type PluginHost } from "./host.js";
import { applyMarketEntitlement, runPluginInstallChain } from "./install-chain.js";
import { manifestHash } from "./manifest.js";
import {
  MarketError,
  assessBundle,
  type MarketCatalogRow,
  type MarketClient,
} from "./market.js";
import { reasonsText } from "./reasons-text.js"; /* D125 */
import type { TrustList } from "./signature.js";
import type { PluginStore } from "./store.js";
import type { PluginVisibilityService } from "./visibility.js";

export interface HostedPluginActionsDeps {
  host: PluginHost;
  store: PluginStore;
  log: EventLog;
  visibility: PluginVisibilityService;
  market: MarketClient;
  trustList: TrustList;
  /** 权益密钥槽（与 host 同一份配置）：断言在入口验签后才喂闸。 */
  entitlementSecret?: string;
  /** 平台域名单（托管闸的端点域校验，与五工具同一份）。 */
  platformHosts?: readonly string[];
}

export interface HostedPluginActionResult {
  plugin: string;
  action: "install" | "uninstall" | "disable" | "enable";
  state?: string;
  version?: string;
}

export class HostedPluginActions {
  constructor(private readonly deps: HostedPluginActionsDeps) {}

  private audit(actor: ActorRef, data: Record<string, unknown>): void {
    this.deps.log.append(PLUGIN_SESSION, EventTypes.PluginMarketAction, data, actor);
  }

  /** 托管动作的归属前提：actor 必须带 botId（无 bot 不成归属）。 */
  private requireBotId(actor: ActorRef, pluginId: string, action: string): string {
    if (actor.botId) return actor.botId;
    this.audit(actor, {
      action,
      plugin: pluginId,
      via: "refused",
      gate: {
        decision: "reject",
        reasons: [{ code: "hosted-unattributed", message: "hosted actor carries no botId" }],
      },
    });
    throw new PluginError(
      "hosted-unattributed",
      "hosted plugin actions require a bot-bound actor",
    );
  }

  async install(
    actor: ActorRef,
    pluginId: string,
    input: { assertion?: { exp: number; sig: string } } = {},
  ): Promise<HostedPluginActionResult> {
    const { host, market } = this.deps;
    const botId = this.requireBotId(actor, pluginId, "install");
    let entry: MarketCatalogRow | undefined;
    try {
      entry = await market.entry(pluginId);
    } catch (error) {
      if (error instanceof MarketError) throw new PluginError(error.code, error.message);
      throw new PluginError("market-unreachable", `plugin market request failed: ${String(error)}`);
    }
    if (!entry) {
      this.audit(actor, {
        action: "install",
        plugin: pluginId,
        via: "refused",
        gate: {
          decision: "reject",
          reasons: [{ code: "plugin-not-in-catalog", message: "not in the market catalog" }],
        },
      });
      throw new PluginError("plugin-not-in-catalog", `plugin "${pluginId}" is not in the market catalog`);
    }
    if (!entry.hasBundle) {
      this.audit(actor, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "refused",
        gate: {
          decision: "reject",
          reasons: [{ code: "no-signed-bundle", message: "catalog row carries no signed bundle" }],
        },
      });
      throw new PluginError("no-signed-bundle", `plugin "${pluginId}" has no signed bundle in the catalog`);
    }
    // 取件：付费件优先 entitled 变体（站点令牌门——能取回本身即
    // 权益证据之一）；站点未支持该变体且为免费件时回落公开件。
    const entitledUrl = `${market.bundleUrl(pluginId)}?entitled=1`;
    let bundle: unknown;
    let viaEntitledUrl = false;
    try {
      if (entry.priceCents > 0) {
        bundle = await market.bundleByUrl(entitledUrl);
        viaEntitledUrl = true;
      } else {
        bundle = await market.bundle(pluginId);
      }
    } catch (error) {
      if (error instanceof MarketError) {
        this.audit(actor, {
          action: "install",
          plugin: pluginId,
          version: entry.version,
          signer: entry.signer,
          via: "refused",
          gate: { decision: "reject", reasons: [{ code: error.code, message: error.message }] },
        });
        throw new PluginError(error.code, error.message);
      }
      throw new PluginError("market-unreachable", `plugin market request failed: ${String(error)}`);
    }
    const claimedId = (bundle as { manifest?: { id?: unknown } } | null)?.manifest?.id;
    if (claimedId !== pluginId) {
      this.audit(actor, {
        action: "install",
        plugin: pluginId,
        via: "refused",
        gate: {
          decision: "reject",
          reasons: [
            {
              code: "bundle-plugin-mismatch",
              message: `bundle id "${String(claimedId)}" != requested "${pluginId}"`,
            },
          ],
        },
      });
      throw new PluginError(
        "bundle-plugin-mismatch",
        `the bundle is for "${String(claimedId)}", not for the requested "${pluginId}"`,
      );
    }
    // 权益证据（付费件）：请求显式断言验签 / bundle 携带断言验签 /
    // entitled 链接取回本身（站点令牌门）——任一成立即 proof。
    let proofOk = false;
    if (entry.priceCents > 0) {
      const candidates: PluginEntitlementAssertion[] = [];
      if (input.assertion) {
        candidates.push({ botId, pluginId, exp: input.assertion.exp, sig: input.assertion.sig });
      }
      const carried = (bundle as { entitlement?: { exp?: unknown; sig?: unknown } }).entitlement;
      if (carried && typeof carried.exp === "number" && typeof carried.sig === "string") {
        candidates.push({ botId, pluginId, exp: carried.exp, sig: carried.sig });
      }
      for (const candidate of candidates) {
        if (!this.deps.entitlementSecret) {
          // 密钥槽未配：断言只存不用（调用期强制同为关），在场即
          // 视为证据在链（与 applyMarketEntitlement 同口径）。
          proofOk = true;
          break;
        }
        if (
          verifyEntitlementAssertion(candidate, this.deps.entitlementSecret, { botId, pluginId }).ok
        ) {
          proofOk = true;
          break;
        }
      }
      if (!proofOk && viaEntitledUrl) proofOk = true;
    }
    const assessed = assessBundle(bundle, entry.priceCents, this.deps.trustList, {
      hosted: true,
      isPaid: entry.priceCents > 0,
      entitlementProof: { ok: proofOk },
      ...(this.deps.platformHosts ? { platformHosts: this.deps.platformHosts } : {}),
    });
    const verdict = assessed.verdict;
    if (verdict.decision !== "auto") {
      this.audit(actor, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "refused",
        gate: { decision: "reject", reasons: verdict.reasons },
      });
      throw new PluginError(
        verdict.reasons[0]?.code ?? "plugin-rejected",
        `${pluginId} cannot be installed on the hosted surface: ${reasonsText(verdict.reasons)}`,
      );
    }
    const chain = runPluginInstallChain(
      host,
      bundle,
      viaEntitledUrl ? entitledUrl : market.bundleUrl(pluginId),
    );
    if (!chain.ok) {
      this.audit(actor, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "refused",
        gate: { decision: "auto", reasons: [] },
        installError: chain.code,
        ...(chain.staged ? { outcome: "update-staged" } : {}),
      });
      throw new PluginError(chain.code, chain.message);
    }
    const warning = applyMarketEntitlement(host, chain.record, {
      priceCents: entry.priceCents,
      botId,
      bundleRaw: bundle,
      ...(input.assertion ? { assertion: input.assertion } : {}),
      ...(this.deps.entitlementSecret ? { entitlementSecret: this.deps.entitlementSecret } : {}),
    });
    this.audit(actor, {
      action: "install",
      plugin: pluginId,
      version: chain.record.version,
      signer: chain.record.signer,
      manifestHash: chain.record.manifestHash,
      via: "market-click",
      gate: { decision: "auto", reasons: [] },
      ...(warning ? { entitlementWarning: warning } : {}),
    });
    return {
      plugin: pluginId,
      action: "install",
      state: chain.record.state,
      version: chain.record.version,
    };
  }

  async uninstall(actor: ActorRef, pluginId: string): Promise<HostedPluginActionResult> {
    const botId = this.requireBotId(actor, pluginId, "uninstall");
    const record = this.deps.store.get(pluginId);
    if (!record || record.state === "uninstalled") {
      throw new PluginError("plugin-not-found", `plugin "${pluginId}" is not installed`);
    }
    if (this.deps.visibility.ownerBotId(pluginId) !== botId) {
      this.audit(actor, {
        action: "uninstall",
        plugin: pluginId,
        version: record.version,
        signer: record.signer,
        via: "refused",
        gate: {
          decision: "reject",
          reasons: [{ code: "plugin-foreign", message: "not installed by this bot" }],
        },
      });
      throw new PluginError(
        "plugin-foreign",
        `plugin "${pluginId}" was not installed by this bot; only its owner bot can uninstall it`,
      );
    }
    const saved = this.deps.host.uninstall(pluginId);
    this.audit(actor, {
      action: "uninstall",
      plugin: pluginId,
      version: saved.version,
      signer: saved.signer,
      manifestHash: manifestHash(saved.manifest),
      via: "market-click",
      gate: { decision: "owner", reasons: [] },
    });
    return { plugin: pluginId, action: "uninstall", state: saved.state, version: saved.version };
  }

  /** disable/enable 共用前置：记录在册＋（归属本人或平台 shared）。 */
  private requireManageable(actor: ActorRef, pluginId: string, action: "disable" | "enable"): void {
    const botId = this.requireBotId(actor, pluginId, action);
    const record = this.deps.store.get(pluginId);
    if (!record || record.state === "uninstalled") {
      throw new PluginError("plugin-not-found", `plugin "${pluginId}" is not installed`);
    }
    if (this.deps.visibility.ownerBotId(pluginId) !== botId && record.shared !== true) {
      this.audit(actor, {
        action,
        plugin: pluginId,
        via: "refused",
        gate: {
          decision: "reject",
          reasons: [
            { code: "plugin-foreign", message: "not installed by this bot and not platform-shared" },
          ],
        },
      });
      throw new PluginError(
        "plugin-foreign",
        `plugin "${pluginId}" is not managed by this bot`,
      );
    }
  }

  async disable(actor: ActorRef, pluginId: string): Promise<HostedPluginActionResult> {
    this.requireManageable(actor, pluginId, "disable");
    // 只写 per-bot 状态事件：进程级 enabled 分毫不动（他 bot 与站
    // 长视图不受影响）；已停用再停用＝幂等成功、不重复落账。
    if (!this.deps.visibility.disabledFor(actor.botId).has(pluginId)) {
      this.audit(actor, { action: "disable", plugin: pluginId, via: "market-click" });
    }
    return { plugin: pluginId, action: "disable" };
  }

  async enable(actor: ActorRef, pluginId: string): Promise<HostedPluginActionResult> {
    this.requireManageable(actor, pluginId, "enable");
    if (this.deps.visibility.disabledFor(actor.botId).has(pluginId)) {
      this.audit(actor, { action: "enable", plugin: pluginId, via: "market-click" });
    }
    return { plugin: pluginId, action: "enable" };
  }
}
