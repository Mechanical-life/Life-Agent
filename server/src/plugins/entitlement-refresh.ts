// 权益断言刷新客户端（窄口点亮收尾小批，2026-11-22）：PluginHost
// 的 EntitlementRefresher 注入点在 A 批只有机制、本文件是它的站点
// 实现——断言过期时向站点内部刷新面取新断言（批 B §四.4 契约）：
//
//   POST {base}/internal/plugins/entitlement-refresh
//   头 x-bw-internal-secret；body {botId, pluginId}；
//   200 {ok:true, exp, sig} 才算成功。
//
// 内部面口径与商店目录面（tools/shop.ts）逐字同源：同一把内部密
// 钥（站点 cfg.shopInternalSecret＝env BOTSWORK_SHOP_INTERNAL_
// SECRET；框架侧 AF_SHOP_INTERNAL_SECRET／BW_SHOP_INTERNAL_
// SECRET 注入同值）、同一基址缺省（AF_SHOP_CATALOG_URL／
// BW_SITES_URL／http://127.0.0.1:8899）、回环调用。其余一律
// undefined（非 200、ok 不为 true、exp/sig 形状不对、网络失败、
// 超时）——不抛错、不打日志（密钥永不落盘/入日志，shop.ts 同纪
// 律）；刷新失败的收口在 host.ensureEntitlement：同形拒＋失败码
// entitlement-refresh-failed 落审计。返回值不作信任依据：新断言
// 回 host 后仍须过 verifyEntitlementAssertion 复验才落账（纵深）。
import type { EntitlementRefresher } from "./entitlement.js";

export interface SitesEntitlementRefreshConfig {
  /** 站点内部面基址（如 http://127.0.0.1:8899），与商店目录面同值。 */
  baseUrl: string;
  /** 内部面共享密钥（与站点 BOTSWORK_SHOP_INTERNAL_SECRET 同值）。 */
  secret: string;
  /** 测试注入点；缺省用全局 fetch。 */
  fetchImpl?: typeof fetch;
  /** 单次刷新超时（毫秒），缺省 8000（商店目录面同款）。 */
  timeoutMs?: number;
}

/** 构造指向站点内部刷新面的 EntitlementRefresher。 */
export function createSitesEntitlementRefresher(
  config: SitesEntitlementRefreshConfig,
): EntitlementRefresher {
  const base = String(config.baseUrl || "").replace(/\/+$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? 8000;
  return async ({ botId, pluginId }) => {
    try {
      const res = await fetchImpl(`${base}/internal/plugins/entitlement-refresh`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-bw-internal-secret": config.secret,
        },
        body: JSON.stringify({ botId, pluginId }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return undefined;
      const data = (await res.json().catch(() => null)) as {
        ok?: unknown;
        exp?: unknown;
        sig?: unknown;
      } | null;
      if (!data || data.ok !== true) return undefined;
      if (typeof data.exp !== "number" || !Number.isFinite(data.exp) || data.exp <= 0) {
        return undefined;
      }
      if (typeof data.sig !== "string" || data.sig.length === 0) return undefined;
      return { exp: data.exp, sig: data.sig };
    } catch {
      return undefined;
    }
  };
}
