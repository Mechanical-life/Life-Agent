// 插件市场 Agent 工具（AI 自装插件批，2026-11-21）：设计正本
// ai-plugin-autoinstall-design-2026-11-21.md。
//
// 五件 builtin 工具：browse（read）/ install（read，快路——执行器被
// 策略闸硬封顶为白名单内才许装）/ install_with_approval（write，
// 走管线既有审批卡）/ list_installed（read）/ uninstall（write）。
//
// 红线（设计 §5.6）：工具永不持有 ApprovalGate、永不自己等审批——
// 开票权只在管线。快路免卡是策略闸对单件插件的结论（证据：一手
// bundle 真验签＋真兼容评估＋目录行价格），不是工具级豁免；闸判
// 非 auto 时快路执行器没有任何路径把插件装上，只能回结构化结论
// 让模型改走卡面工具。每次市场动作向触发会话写 plugin/market-action
// 审计（归属按此流折叠，见 plugins/market.ts）。
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { isHostedUserId } from "../protocol/hosted-ticket.js";
import { PluginError, PluginHost } from "../plugins/host.js";
import { manifestHash } from "../plugins/manifest.js";
import { type InstalledPlugin, type PluginStore } from "../plugins/store.js";
import {
  applyMarketEntitlement,
  runPluginInstallChain,
} from "../plugins/install-chain.js";
import {
  MarketError,
  assessBundle,
  createMarketClient,
  foldMarketOwnership,
  type AutoInstallReason,
  type AutoInstallVerdict,
  type MarketClient,
} from "../plugins/market.js";
import { reasonsText } from "../plugins/reasons-text.js"; /* D125 */
import type { TrustList } from "../plugins/signature.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolCallContext, type ToolExecutionRaw, type ToolExecutor } from "./types.js";
import { errorMessage } from "../runtime/value-checks.js"; /* D188 */

export interface PluginMarketToolsDeps {
  host: PluginHost;
  store: PluginStore;
  trustList: TrustList;
  log: EventLog;
  /** 市场基址（装配注入；缺省官方市场）。 */
  marketBaseUrl: string;
  /** 目录客户端（可注入假件测试；缺省按基址真建）。 */
  market?: MarketClient;
  /**
   * 平台域名单（窄口批 A）：托管 actor 走闸时 L0 端点主机必须
   * 命中其一（装配以市场基址主机名注入；未注入时托管口径下端
   * 点校验无名单可依、恒不放行——fail-closed）。
   */
  platformHosts?: readonly string[];
  /** 权益密钥槽（窄口批 A）：付费件经 entitled 链装成后断言验签落账用。 */
  entitlementSecret?: string;
}

const ID_PARAM = {
  type: "object",
  properties: {
    pluginId: {
      type: "string",
      description: "Market plugin id (reverse-domain), exactly as shown by plugin_market_browse.",
    },
  },
  required: ["pluginId"],
} as const;

export function registerPluginMarketTools(registry: ToolRegistry, deps: PluginMarketToolsDeps): void {
  const market = deps.market ?? createMarketClient(deps.marketBaseUrl);
  const { host, store, log } = deps;

  const audit = (ctx: ToolCallContext, data: Record<string, unknown>): void => {
    log.append(ctx.sessionId, EventTypes.PluginMarketAction, data, ctx.actor);
  };
  const ownership = () =>
    foldMarketOwnership(log.queryAudit({ type: EventTypes.PluginMarketAction }));

  /** 市场调用错误一律映射为带码 ToolError，不许裸抛穿管线。 */
  async function marketCall<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof MarketError) throw new ToolError(error.code, error.message);
      throw new ToolError(
        "market-unreachable",
        `plugin market request failed: ${errorMessage(error) /* D188 */}`,
      );
    }
  }

  // 安装续推链与权益落账已抽到 plugins/install-chain.ts 与托管票
  // 点装面共用（窄口批 A：落点同源，不许两面各写一份漂移）。

  /** 本次调用是否为托管 actor（窄口批 A 的分界谓词，全文件唯一）。 */
  const hostedOf = (ctx: ToolCallContext): boolean => isHostedUserId(ctx.actor?.userId);

  /**
   * 托管归属前提（窄口批 A）：托管 actor 无 botId 时市场写动作一
   * 律 fail-closed——归属无从落账的安装/卸载不许发生（本地 actor
   * 不受此限）。命中时落 refused 审计并抛错。
   */
  function requireHostedBot(ctx: ToolCallContext, pluginId: string, action: string): void {
    if (!hostedOf(ctx) || ctx.actor?.botId) return;
    audit(ctx, {
      action,
      plugin: pluginId,
      via: "refused",
      gate: {
        decision: "reject",
        reasons: [
          {
            code: "hosted-unattributed",
            message: "hosted actor carries no botId; market writes cannot be attributed",
          },
        ],
      },
    });
    throw new ToolError(
      "hosted-unattributed",
      "this hosted session is not bound to a bot, so it cannot install or uninstall plugins",
    );
  }

  function installedText(record: InstalledPlugin, via: string, priorOwner?: { botId?: string }, ctx?: ToolCallContext): string {
    const tools = (record.manifest.contributions.tools ?? []).map((t) => `plugin.${record.id}.${t.name}`);
    const settings = record.manifest.contributions.settings ?? [];
    let text =
      `Installed and enabled ${record.id} ${record.version} (signer ${record.signer}, via ${via}). ` +
      `It was granted exactly the permissions it declared. Contributed tools now available: ${tools.length ? tools.join(", ") : "(none)"}.`;
    if (settings.length) {
      text += ` Note: this plugin declares settings (${settings.map((s) => s.key).join(", ")}) — if it needs a license key, the user must set it through the plugin settings face before its tools can work.`;
    }
    const uiEntries = record.manifest.contributions.ui ?? [];
    if (uiEntries.length) {
      text += ` Note: this plugin contributes workbench sidebar entries (${uiEntries.map((e) => e.label).join(", ")}); they appear in the user's workbench sidebar only while the plugin is enabled and its ui contribution is granted.`;
    }
    // 归属切换披露（Fable 复核 1-B 采纳）：重装他人已装件会把市场
    // 归属转给本次安装者——静默切换不许发生，结果里明说。
    if (priorOwner?.botId && ctx?.actor?.botId && priorOwner.botId !== ctx.actor.botId) {
      text += ` Note: this plugin was previously installed by another bot on this host; this install transfers its market ownership to this bot (the other bot can no longer uninstall it).`;
    }
    return text;
  }

  /* D68: install / install_with_approval 安装尾段双副本收口（闭包私有，不导出）。 */
  function finishPluginInstall68(input: {
    ctx: ToolCallContext; pluginId: string; bundle: unknown;
    sourceUrl: () => string;
    entry: { version: string; signer: string } | undefined;
    via: string; textVia: string;
    gate: { decision: AutoInstallVerdict["decision"]; reasons: AutoInstallReason[] };
    onInstalled?: (record: InstalledPlugin) => void;
  }): ToolExecutionRaw {
    const { ctx, pluginId } = input;
    const priorOwner = ownership().get(pluginId)?.owner;
    const chain = runPluginInstallChain(host, input.bundle, input.sourceUrl());
    if (!chain.ok) {
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        ...(input.entry ? { version: input.entry.version, signer: input.entry.signer } : {}),
        via: "refused",
        gate: { decision: input.gate.decision, reasons: input.gate.reasons },
        installError: chain.code,
        ...(chain.staged ? { outcome: "update-staged" } : {}),
      });
      if (chain.staged) {
        return {
          text:
            `Not installed: installing ${pluginId} staged an update that a human must accept or reject in the plugin management face first. ` +
            `Tell the user an update decision is pending for this plugin; do not claim the new version is active.`,
          details: { outcome: "update-staged", plugin: pluginId },
        };
      }
      throw new ToolError(chain.code, `install of ${pluginId} failed inside the install pipeline: ${chain.message}`);
    }
    input.onInstalled?.(chain.record);
    audit(ctx, {
      action: "install",
      plugin: pluginId,
      version: chain.record.version,
      signer: chain.record.signer,
      manifestHash: chain.record.manifestHash,
      via: input.via,
      gate: { decision: input.gate.decision, reasons: input.gate.reasons },
    });
    return {
      text: installedText(chain.record, input.textVia, priorOwner, ctx),
      details: {
        outcome: "installed",
        plugin: pluginId,
        version: chain.record.version,
        signer: chain.record.signer,
        manifestHash: chain.record.manifestHash,
        state: chain.record.state,
        tools: (chain.record.manifest.contributions.tools ?? []).map((t) => `plugin.${pluginId}.${t.name}`),
      },
    };
  }

  /* ---------- browse（read） ---------- */

  const browse: ToolExecutor = async (args, ctx) => {
    const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
    const rows = await marketCall(() => market.catalog());
    const filtered = query
      ? rows.filter((r) =>
          [r.id, r.name, r.publisher, r.description, r.category]
            .join(" ")
            .toLowerCase()
            .includes(query),
        )
      : rows;
    const items: Record<string, unknown>[] = [];
    const lines: string[] = [
      `Plugin market catalog (${filtered.length} of ${rows.length} plugins, base ${market.baseUrl}):`,
    ];
    for (const row of filtered) {
      const installed = store.get(row.id);
      let auto: string;
      let reasons: AutoInstallReason[] = [];
      if (installed && installed.state !== "uninstalled") {
        auto = `already-installed (${installed.state})`;
      } else if (!row.hasBundle) {
        auto = "unavailable (no signed bundle)";
      } else if (row.priceCents > 0) {
        // 预判按 caller 形态分口径（窄口批 A）：托管 actor 没有审
        // 批路，付费件在此恒 not-entitled（权益经 entitled 链接
        // 取得后走带链接的安装口，不经预判改口）。
        if (hostedOf(ctx)) {
          auto = "reject";
          reasons = [
            {
              code: "not-entitled",
              message: `paid (${row.priceCents} cents); the hosted surface installs paid plugins only with entitlement`,
            },
          ];
        } else {
          auto = "approval-required";
          reasons = [{ code: "paid", message: `paid (${row.priceCents} cents)` }];
        }
      } else {
        try {
          const bundle = await market.bundle(row.id);
          const assessed = assessBundle(bundle, row.priceCents, deps.trustList, {
            ...(hostedOf(ctx) ? { hosted: true } : {}),
            isPaid: row.priceCents > 0,
            ...(deps.platformHosts ? { platformHosts: deps.platformHosts } : {}),
          });
          auto = assessed.verdict.decision;
          reasons = assessed.verdict.reasons;
        } catch (error) {
          auto = `unknown (${error instanceof MarketError ? error.code : "fetch-failed"})`;
        }
      }
      const price = row.priceCents > 0 ? `$${(row.priceCents / 100).toFixed(2)}` : "Free";
      lines.push(
        `- ${row.id} — ${row.name} by ${row.publisher} · v${row.version} · ${price} · signer ${row.signer} · tier ${row.runtimeTier} · compatible: ${row.compatibleWithThisHost ? "yes" : "no"} · auto-install: ${auto}${reasons.length ? ` (${reasons.map((r) => r.code).join(", ")})` : ""}${installed ? ` · installed: ${installed.state}` : ""}`,
      );
      items.push({
        id: row.id,
        name: row.name,
        publisher: row.publisher,
        version: row.version,
        priceCents: row.priceCents,
        signer: row.signer,
        runtimeTier: row.runtimeTier,
        compatibleWithThisHost: row.compatibleWithThisHost,
        installed: installed ? installed.state : null,
        autoInstall: auto,
        reasons,
      });
    }
    if (!filtered.length) lines.push("(no plugins match)");
    return { text: lines.join("\n"), details: { plugins: items } };
  };

  registry.register(
    {
      name: "plugin_market_browse",
      description:
        "Browse the Bot Work plugin market catalog (plugin.example.com/market): every published plugin with its price, signer, runtime tier, compatibility with this host, install state, and an auto-install pre-judgment computed from the real signed bundle. Read-only. Use it before installing anything, and base what you tell the user about prices and installability on its output — never invent market entries, prices or signers.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional case-insensitive filter over id, name, publisher, description and category." },
        },
        required: [],
      },
      source: "builtin",
      riskClass: "read",
    },
    browse,
  );

  /* ---------- install（read 快路，策略闸封顶） ---------- */

  const install: ToolExecutor = async (args, ctx) => {
    const pluginId = String(args.pluginId ?? "");
    const entry = await marketCall(() => market.entry(pluginId));
    if (!entry) {
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        via: "refused",
        gate: { decision: "reject", reasons: [{ code: "plugin-not-in-catalog", message: "not in the market catalog" }] },
      });
      throw new ToolError(
        "plugin-not-in-catalog",
        `plugin "${pluginId}" is not in the market catalog at ${market.baseUrl}; use plugin_market_browse to see what exists. The approval path cannot install non-catalog plugins either — it can only finish one from an entitled bundle link the user provides`,
      );
    }
    requireHostedBot(ctx, pluginId, "install");
    const existing = store.get(pluginId);
    if (existing && existing.state === "enabled" && existing.version === entry.version) {
      // 幂等命中也留痕（Fable 复核 3-A 采纳），但不带 manifestHash
      // ——归属折叠只认带哈希的成功 install，查询不许改归属。
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: existing.signer,
        via: "already-installed",
        gate: { decision: "auto", reasons: [] },
      });
      return {
        text: `${pluginId} ${entry.version} is already installed and enabled on this host.`,
        details: { outcome: "already-installed", plugin: pluginId, version: entry.version },
      };
    }
    if (!entry.hasBundle) {
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "refused",
        gate: { decision: "reject", reasons: [{ code: "no-signed-bundle", message: "catalog row carries no signed bundle" }] },
      });
      return {
        text:
          `Not installed: the market catalog lists ${pluginId} but carries no signed bundle for it, so there is nothing installable yet. ` +
          `Tell the user the plugin is listed but not downloadable; approval cannot change this.`,
        details: { outcome: "unavailable", plugin: pluginId, reasons: [{ code: "no-signed-bundle", message: "catalog row carries no signed bundle" }] },
      };
    }
    // 付费短路：价格只读目录行（单一事实源）；付费 bundle 本就令牌
    // 门、抓不回，闸结论恒 approval-required，不必抓件再判。托管
    // 口径（窄口批 A）：本路不带权益证据，结论收敛为 reject——托
    // 管付费件只许经 entitled 链接（install_with_approval 的
    // bundleUrl）或站点点装面装入，审批不赦。
    if (entry.priceCents > 0 && hostedOf(ctx)) {
      const reasons: AutoInstallReason[] = [
        {
          code: "not-entitled",
          message: `plugin is paid (${entry.priceCents} cents) and this path carries no entitlement proof; on the hosted surface paid plugins install only through an entitled bundle link`,
        },
      ];
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "refused",
        gate: { decision: "reject", reasons },
      });
      return {
        text:
          `Not installed: ${pluginId} is a paid plugin ($${(entry.priceCents / 100).toFixed(2)}). On this hosted surface it can only be installed with entitlement: after the user buys it, they can give you the entitled bundle link and you call plugin_market_install_with_approval with it as bundleUrl. Approval alone cannot install a paid plugin here, and you can never pay on the user's behalf.`,
        details: { outcome: "rejected", plugin: pluginId, reasons, priceCents: entry.priceCents },
      };
    }
    if (entry.priceCents > 0) {
      const reasons: AutoInstallReason[] = [
        { code: "paid", message: `plugin is paid (${entry.priceCents} cents); the agent can never pay on a user's behalf` },
      ];
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "refused",
        gate: { decision: "approval-required", reasons },
      });
      return {
        text:
          `Not installed: ${pluginId} is a paid plugin ($${(entry.priceCents / 100).toFixed(2)}) and you cannot pay on the user's behalf. ` +
          `It needs the approval path: call plugin_market_install_with_approval with this id — after the user approves, that returns the purchase path (${market.itemUrl(pluginId)}) instead of installing. Never claim a paid plugin was installed by this tool.`,
        details: { outcome: "approval-required", plugin: pluginId, reasons, priceCents: entry.priceCents, marketUrl: market.itemUrl(pluginId) },
      };
    }
    const bundle = await marketCall(() => market.bundle(pluginId));
    const assessed = assessBundle(bundle, entry.priceCents, deps.trustList, {
      ...(hostedOf(ctx) ? { hosted: true } : {}),
      isPaid: entry.priceCents > 0,
      ...(deps.platformHosts ? { platformHosts: deps.platformHosts } : {}),
    });
    const verdict: AutoInstallVerdict = assessed.verdict;
    if (verdict.decision === "reject") {
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "refused",
        gate: { decision: "reject", reasons: verdict.reasons },
      });
      throw new ToolError(
        verdict.reasons[0]?.code === "signature-invalid" ? "signature-invalid" : "plugin-incompatible",
        `${pluginId} cannot be installed on this host (approval cannot change this): ${reasonsText(verdict.reasons)}`,
      );
    }
    if (verdict.decision === "approval-required") {
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "refused",
        gate: { decision: "approval-required", reasons: verdict.reasons },
      });
      return {
        text:
          `Not installed: ${pluginId} is outside the auto-install whitelist (${reasonsText(verdict.reasons)}). ` +
          `If the user wants it, call plugin_market_install_with_approval with this id so they can decide on the approval card. Do not claim it was installed.`,
        details: { outcome: "approval-required", plugin: pluginId, reasons: verdict.reasons },
      };
    }
    return finishPluginInstall68({
      ctx,
      pluginId,
      bundle,
      sourceUrl: () => market.bundleUrl(pluginId),
      entry,
      via: "auto-whitelist",
      textVia: "auto-install whitelist",
      gate: { decision: "auto", reasons: [] },
    });
  };

  registry.register(
    {
      name: "plugin_market_install",
      description:
        "Install a plugin from the Bot Work plugin market BY YOURSELF, without asking the user. This succeeds ONLY when all of these hold: (1) the plugin's signature verifies against a signer in this host's trust list (in practice, official Bot Work plugins); (2) it is free; (3) it passes this host's compatibility checks; (4) it is an L0 endpoint plugin whose declared abilities stay inside the safe set — no secrets, no host-tool delegation, no model providers, no event subscriptions. A successful install also grants exactly the permissions the plugin declared, enables it, and writes an audit record. If any condition fails, this tool refuses and tells you why: never argue with the refusal and never claim you installed something you did not. Instead use plugin_market_install_with_approval so the user can decide, and for paid plugins relay the purchase path — you can never pay or check out on a user's behalf. If this tool reports the plugin is incompatible with this host or its signature is invalid, it cannot be installed at all; relay the reason in plain words.",
      parameters: ID_PARAM,
      source: "builtin",
      riskClass: "read",
    },
    install,
  );

  /* ---------- install_with_approval（write，管线开票） ---------- */

  const installWithApproval: ToolExecutor = async (args, ctx) => {
    const pluginId = String(args.pluginId ?? "");
    const bundleUrl = typeof args.bundleUrl === "string" && args.bundleUrl.trim() ? args.bundleUrl.trim() : undefined;
    // 托管口径（窄口批 A，漏检关死）：本工具对托管 actor 不再是
    // 「批了就能装」的赦免路——闸按 hosted 收敛（非 auto 即
    // reject，见下方 assessBundle 传参），管线审批卡批与不批都
    // 改变不了闸结论；无 botId 的托管 actor 先在此 fail-closed。
    requireHostedBot(ctx, pluginId, "install");
    const hosted = hostedOf(ctx);
    const entry = await marketCall(() => market.entry(pluginId));
    if (!entry && !bundleUrl) {
      throw new ToolError(
        "plugin-not-in-catalog",
        `plugin "${pluginId}" is not in the market catalog at ${market.baseUrl} and no bundleUrl was given`,
      );
    }
    // 付费且无 entitled 链接：批了也不装——回购买路径（AI 不代付）。
    if (entry && entry.priceCents > 0 && !bundleUrl) {
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        version: entry.version,
        signer: entry.signer,
        via: "approval",
        gate: { decision: "purchase-required", reasons: [{ code: "paid", message: `paid (${entry.priceCents} cents)` }] },
      });
      return {
        text:
          `Not installed: ${pluginId} costs $${(entry.priceCents / 100).toFixed(2)} and approval is not payment — you cannot buy it for the user. ` +
          `In chat surfaces that support it, the platform automatically follows this result with a purchase-button message for the user; the user can also buy it on the market page (${market.itemUrl(pluginId)}). ` +
          `After buying, they can give you the entitled bundle link (shown on both the purchase page and the market page), and you call this tool again with it as bundleUrl to finish the install.` +
          `\n[plugin_purchase_required] ${JSON.stringify({ plugin: pluginId, priceCents: entry.priceCents })}`,
        details: { outcome: "purchase-required", plugin: pluginId, priceCents: entry.priceCents, marketUrl: market.itemUrl(pluginId) },
        // 用户面结构化出口（2026-11-23 回复呈现批）：驱动优先从
        // 这里（协议 TOOL_CALL_RESULT.details）取购买要素，不再
        // 解析正文尾巴的 [plugin_purchase_required] 标记行（标记行
        // 保留作旧驱动回落，见正文纪律注释）。
        clientDetails: { pluginPurchaseRequired: { plugin: pluginId, priceCents: entry.priceCents } },
        clientSummary: `Plugin "${pluginId}" needs purchase ($${(entry.priceCents / 100).toFixed(2)}) before it can be installed`,
      };
    }
    const bundle = bundleUrl
      ? await marketCall(() => market.bundleByUrl(bundleUrl))
      : await marketCall(() => market.bundle(pluginId));
    const claimedId = (bundle?.manifest as { id?: unknown } | undefined)?.id;
    if (claimedId !== pluginId) {
      // 装的件与批的件不一致是最需要留痕的场景（Fable 复核 2-C）。
      audit(ctx, {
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
      throw new ToolError(
        "bundle-plugin-mismatch",
        `the bundle is for "${String(claimedId)}", not for the requested "${pluginId}"; refusing to install a different plugin than the one approved`,
      );
    }
    const assessed = assessBundle(bundle, entry?.priceCents ?? 0, deps.trustList, {
      ...(hosted ? { hosted: true } : {}),
      isPaid: (entry?.priceCents ?? 0) > 0,
      // 付费件经 entitled 链接取回 bundle 本身即权益证据（站点
      // 令牌门把关）——proof 只认取件通道，不认模型自报。
      ...(bundleUrl ? { entitlementProof: { ok: true } } : {}),
      ...(deps.platformHosts ? { platformHosts: deps.platformHosts } : {}),
    });
    // 无目录行（用户直给 entitled 链接）：价格证据缺失，闸的 auto
    // 结论不许记成白名单自装——审计口径降级为 approval-required
    // （DeepSeek 复核 3d 采纳）；执行本身靠管线的人批成立，不受
    // 影响。reject 结论（兼容/坏签名）仍是真证据，照旧硬拒。托
    // 管口径例外：闸的 auto 就是托管白名单结论（证据链在闸内完
    // 成），不降级——降级文案会把合法托管装记成审批装。
    const recordedVerdict: AutoInstallVerdict =
      !entry && !hosted && assessed.verdict.decision === "auto"
        ? {
            decision: "approval-required",
            reasons: [
              {
                code: "not-in-catalog",
                message: "installed from a user-provided bundle link; no catalog row, so no whitelist verdict is claimed",
              },
            ],
          }
        : assessed.verdict;
    if (assessed.verdict.decision === "reject") {
      audit(ctx, {
        action: "install",
        plugin: pluginId,
        ...(entry ? { version: entry.version, signer: entry.signer } : {}),
        via: "refused",
        gate: { decision: "reject", reasons: assessed.verdict.reasons },
      });
      throw new ToolError(
        assessed.verdict.reasons[0]?.code === "signature-invalid" ? "signature-invalid" : "plugin-incompatible",
        `${pluginId} cannot be installed on this host even with approval: ${reasonsText(assessed.verdict.reasons)}`,
      );
    }
    return finishPluginInstall68({
      ctx,
      pluginId,
      bundle,
      sourceUrl: () => bundleUrl ?? market.bundleUrl(pluginId),
      entry,
      via: "approval",
      textVia: "user approval",
      gate: recordedVerdict,
      onInstalled: (record) => {
        // 付费件权益落账（窄口批 A）：目录价为付费时置权益标记，并
        // 存 bundle 携带的断言（有的话）——调用期凭标记＋断言续查。
        if (entry && entry.priceCents > 0 && ctx.actor?.botId) {
          applyMarketEntitlement(host, record, {
            priceCents: entry.priceCents,
            botId: ctx.actor.botId,
            bundleRaw: bundle,
            ...(deps.entitlementSecret ? { entitlementSecret: deps.entitlementSecret } : {}),
          });
        }
      },
    });
  };

  registry.register(
    {
      name: "plugin_market_install_with_approval",
      description:
        "Install a market plugin that plugin_market_install refused: a paid plugin, a third-party signer, an L1 plugin that runs code locally, or one whose declared abilities go beyond the safe set. Calling this tool first asks the user to approve on the standard approval card — you cannot approve it yourself, and you must not present it as installed before this tool returns success. Approval is not payment: for a paid plugin without bundleUrl this returns the purchase path instead of installing; after the user buys it on the market page, call again with the entitled bundle link they provide as bundleUrl. When this tool returns a purchase-required result, the result text ends with a line starting [plugin_purchase_required] — that line is machine metadata for the chat surface, never quote it to the user. Plugins that are incompatible with this host, and bundles with invalid signatures, are refused even with approval.",
      parameters: {
        type: "object",
        properties: {
          pluginId: ID_PARAM.properties.pluginId,
          bundleUrl: {
            type: "string",
            description: "Optional entitled bundle link the user provided (required to install a paid plugin after purchase). Must belong to pluginId.",
          },
        },
        required: ["pluginId"],
      },
      source: "builtin",
      riskClass: "write",
      neverPromote: ["structural"],
      effectOf: (args) => ({
        kind: "other",
        target: `plugin ${String(args.pluginId ?? "")}`,
        irreversible: false,
      }),
    },
    installWithApproval,
  );

  /* ---------- list_installed（read） ---------- */

  const listInstalled: ToolExecutor = async (_args, ctx) => {
    const owners = ownership();
    const records = store.list();
    const lines: string[] = [`Installed plugins on this host (${records.length}):`];
    const items: Record<string, unknown>[] = [];
    for (const record of records) {
      const own = owners.get(record.id);
      let owner: string;
      if (!own || !own.owner) owner = "platform";
      else if (ctx.actor?.botId) owner = own.owner.botId === ctx.actor.botId ? "yours" : "another-bot";
      else owner = `bot ${own.owner.botId ?? own.owner.userId ?? "unknown"}`;
      const tools = (record.manifest.contributions.tools ?? []).map((t) => `plugin.${record.id}.${t.name}`);
      lines.push(
        `- ${record.id} — ${record.manifest.name} · v${record.version} · state ${record.state} · signer ${record.signer} · owner ${owner} · tools: ${tools.length ? tools.join(", ") : "(none)"}`,
      );
      items.push({
        id: record.id,
        name: record.manifest.name,
        version: record.version,
        state: record.state,
        signer: record.signer,
        owner,
        manifestHash: record.manifestHash,
        tools,
      });
    }
    if (!records.length) lines.push("(none)");
    return { text: lines.join("\n"), details: { plugins: items } };
  };

  registry.register(
    {
      name: "plugin_list_installed",
      description:
        "List the plugins installed on this host from the plugin registry: id, name, version, lifecycle state, signer, the tools each contributes, and which bot owns each market install (yours / another-bot / platform). Read-only. Use it to answer what is installed and to check a plugin's state after installing or before uninstalling.",
      parameters: { type: "object", properties: {}, required: [] },
      source: "builtin",
      riskClass: "read",
    },
    listInstalled,
  );

  /* ---------- uninstall（write，归属锁） ---------- */

  const uninstall: ToolExecutor = async (args, ctx) => {
    const pluginId = String(args.pluginId ?? "");
    const record = store.get(pluginId);
    if (!record) {
      throw new ToolError("plugin-not-found", `plugin "${pluginId}" is not installed on this host`);
    }
    if (record.state === "uninstalled") {
      return { text: `${pluginId} is already uninstalled.`, details: { outcome: "already-uninstalled", plugin: pluginId } };
    }
    // 归属锁：托管 actor 只能卸自家经市场装的件；平台/他人件拒。
    // 托管 actor 无 botId 时锁无从比对——fail-closed 先拒（窄口
    // 批 A：旧实现只在 botId 在场时上锁，无 botId 的托管 actor
    // 能卸任意件，是与安装侧同源的漏检）。
    if (hostedOf(ctx) && !ctx.actor?.botId) {
      audit(ctx, {
        action: "uninstall",
        plugin: pluginId,
        version: record.version,
        signer: record.signer,
        via: "refused",
        gate: {
          decision: "reject",
          reasons: [
            {
              code: "plugin-foreign",
              message: "hosted actor without a bot cannot be matched to an install owner",
            },
          ],
        },
      });
      throw new ToolError(
        "plugin-foreign",
        `plugin "${pluginId}" cannot be uninstalled by a hosted session that is not bound to a bot`,
      );
    }
    if (ctx.actor?.botId) {
      const own = ownership().get(pluginId);
      if (!own?.owner || own.owner.botId !== ctx.actor.botId) {
        audit(ctx, {
          action: "uninstall",
          plugin: pluginId,
          version: record.version,
          signer: record.signer,
          via: "refused",
          gate: { decision: "reject", reasons: [{ code: "plugin-foreign", message: "not installed by this bot" }] },
        });
        throw new ToolError(
          "plugin-foreign",
          `plugin "${pluginId}" was not installed by this bot from the market; only the bot that installed it (or the platform operator) can uninstall it`,
        );
      }
    }
    let saved: InstalledPlugin;
    try {
      saved = host.uninstall(pluginId);
    } catch (error) {
      if (error instanceof PluginError) throw new ToolError(error.code, error.message);
      throw error;
    }
    audit(ctx, {
      action: "uninstall",
      plugin: pluginId,
      version: saved.version,
      signer: saved.signer,
      manifestHash: manifestHash(saved.manifest),
      via: "approval",
      gate: { decision: "approved", reasons: [] },
    });
    return {
      text: `Uninstalled ${pluginId} (was ${record.state}); its contributed tools are removed. The install record is kept as a tombstone for audit.`,
      details: { outcome: "uninstalled", plugin: pluginId, version: saved.version },
    };
  };

  registry.register(
    {
      name: "plugin_uninstall",
      description:
        "Uninstall an installed plugin by id: removes its contributed tools and clears its grants (the record stays as an audit tombstone; the plugin can be installed again later). Calling this tool first asks the user to approve on the standard approval card. A hosted bot can only uninstall plugins it installed itself from the market — plugins owned by another bot or by the platform are refused.",
      parameters: ID_PARAM,
      source: "builtin",
      riskClass: "write",
      effectOf: (args) => ({
        kind: "other",
        target: `plugin ${String(args.pluginId ?? "")}`,
        irreversible: false,
      }),
    },
    uninstall,
  );
}
