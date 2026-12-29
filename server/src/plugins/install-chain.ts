// 市场安装续推链＋权益记账（托管面插件启用窄口批 A，2026-11-22
// 自 tools/plugin-market.ts 抽出共享）：AI 自装工具与托管票点装面
// 共用同一条 install→grant（声明全集）→enable 续推链与同一套权益
// 落账——落点同源是设计 §三的硬要求（点装与 AI 装产出的 install
// 事件/审计/归因完全同形），不许两面各写一份漂移。
import { PluginError, type PluginHost } from "./host.js";
import {
  verifyEntitlementAssertion,
  type PluginEntitlementAssertion,
} from "./entitlement.js";
import { fullGrants } from "./permissions.js";
import type { InstalledPlugin } from "./store.js";

export type PluginInstallChainResult =
  | { ok: true; record: InstalledPlugin }
  | { ok: false; code: string; message: string; staged?: boolean };

/** install→grant（声明全集）→enable 续推链：按现状态接着走，幂等。 */
export function runPluginInstallChain(
  host: PluginHost,
  bundle: unknown,
  sourceUrl: string,
): PluginInstallChainResult {
  const outcome = host.install(bundle, { kind: "link", url: sourceUrl });
  if (!outcome.ok) return { ok: false, code: outcome.code, message: outcome.message };
  if (outcome.staged) {
    return {
      ok: false,
      code: "update-staged",
      staged: true,
      message:
        "installing staged an update instead of applying it: a human must accept or reject the staged update in the plugin management face before this version takes effect",
    };
  }
  let record = outcome.record;
  try {
    if (record.state === "verified") record = host.grant(record.id, fullGrants(record.manifest));
    if (record.state === "authorized" || record.state === "disabled") {
      record = host.enable(record.id);
    } else if (record.state !== "enabled") {
      return {
        ok: false,
        code: `plugin-${record.state}`,
        message: `plugin "${record.id}" is in state ${record.state} and cannot be enabled from here`,
      };
    }
  } catch (error) {
    if (error instanceof PluginError) return { ok: false, code: error.code, message: error.message };
    throw error;
  }
  return { ok: true, record };
}

/**
 * 付费件权益落账（装成后调）：按目录价（单一事实源）给记录置
 * requiresEntitlement 标记，并把断言随记录保存——断言来源二选一：
 * 入口显式给出（点装面站点随请求带）优先，其次 bundle 内携带
 * （entitled bundle 链，批 B 站点签发）。密钥槽已配时先验签：验
 * 不过不存、回 warning 让入口响亮呈现（装本身不回滚——权益证据
 * 链的问题在调用期 fail-closed 兜底）；未配密钥时断言只存不用
 * （调用期校验缺省关，见 host.invokeTool 口径）。免费件不调。
 * 返回 warning（无问题时 undefined）。
 */
export function applyMarketEntitlement(
  host: PluginHost,
  record: InstalledPlugin,
  input: {
    priceCents: number;
    botId: string;
    bundleRaw?: unknown;
    assertion?: { exp: number; sig: string };
    entitlementSecret?: string;
  },
): string | undefined {
  // loop101: NaN/negative/non-integer price is catalog corruption, not
  // "paid" (NaN) or "free" (negative) by accident of comparison.
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) {
    return `catalog price for "${record.id}" is invalid (${String(input.priceCents)}); entitlement was not recorded`;
  }
  if (input.priceCents === 0) return undefined;
  const fromBundle = (
    input.bundleRaw as { entitlement?: { exp?: unknown; sig?: unknown } } | null | undefined
  )?.entitlement;
  const raw =
    input.assertion ??
    (fromBundle && typeof fromBundle.exp === "number" && typeof fromBundle.sig === "string"
      ? { exp: fromBundle.exp, sig: fromBundle.sig }
      : undefined);
  let assertion: PluginEntitlementAssertion | undefined;
  let warning: string | undefined;
  if (raw) {
    assertion = { botId: input.botId, pluginId: record.id, exp: raw.exp, sig: raw.sig };
    if (input.entitlementSecret) {
      const verdict = verifyEntitlementAssertion(assertion, input.entitlementSecret, {
        botId: input.botId,
        pluginId: record.id,
      });
      if (!verdict.ok) {
        warning = `entitlement assertion for "${record.id}" did not verify (${verdict.code}); it was not stored, so paid calls stay refused until a valid assertion is issued`;
        assertion = undefined;
      }
    }
  }
  host.setEntitlement(record.id, assertion, { requiresEntitlement: true });
  return warning;
}
