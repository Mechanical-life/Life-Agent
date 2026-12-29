// 插件市场客户端＋AI 自装策略闸（AI 自装插件批，2026-11-21）：
// 设计正本 ai-plugin-autoinstall-design-2026-11-21.md。
//
// 两部分：
// 1) 目录客户端：只读消费站点市场面（GET /api/plugins[/:id] 与
//    /api/plugins/:id/bundle），形状与站点 publicRow 投影对齐；免费
//    bundle 公开直取、付费 bundle 令牌门（403）——客户端不持有任何
//    凭据，付费件只能经用户给的 entitled 链接（bundleUrl）取件。
// 2) 策略闸 evaluateAutoInstallPolicy（纯函数、无 IO）：回答「这一件
//    插件，AI 能不能免审批自装」。四条白名单全中才 auto；兼容拦截与
//    签名无效是 reject（审批也救不了）；其余一律 approval-required。
//    闸的证据全部取自一手材料：价格读目录行、签名对抓回的 bundle
//    跑真 verifyBundle（不跟随治理轨 signature=off——自由轨不放大
//    自装权）、兼容跑真 evaluatePluginCompatibility。闸是分流器不
//    是校验替代：host.install 内仍全量复验。
import type { ActorRef, SessionEvent } from "../kernel/events.js";
import { EventTypes } from "../kernel/events.js";
import {
  evaluateGrantCompatibility,
  evaluatePluginCompatibility,
  requiredCapabilities,
  type PluginCompatReport,
} from "./compat.js";
import { cleanPluginText, domainMatches, hostOfUrl, isLoopbackHost, validateManifest, type PluginManifest } from "./manifest.js"; /* loop101 */
import { isPrivateIp } from "../access/ssrf-pin.js"; /* loop101 */
import { fullGrants } from "./permissions.js";
import { verifyBundle, type PluginBundle, type TrustList, type VerifyVerdict } from "./signature.js";

/* ================= 目录客户端 ================= */

/** 站点目录行投影（与 botswork-sites publicRow 逐字段对齐）。 */
export interface MarketCatalogRow {
  id: string;
  kind: string;
  name: string;
  publisher: string;
  version: string;
  description: string;
  manifestVersion: number;
  hostRange: string;
  runtimeTier: string;
  license: string;
  permissions: unknown;
  contributions: unknown;
  signer: string;
  sourceUrl: string | null;
  priceCents: number;
  category: string;
  hasBundle: boolean;
  compatibleWithThisHost: boolean;
}

export class MarketError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "MarketError";
    this.code = code;
  }
}

export type MarketFetch = (url: string) => Promise<unknown>;

/** 缺省取件面：只收 JSON、重定向不跟随（与 installFromLink 同纪律）。 */
const defaultMarketFetch: MarketFetch = async (url) => {
  const res = await fetch(url, { redirect: "manual" });
  if (res.status === 404) throw new MarketError("not-found", `market returned 404 for ${url}`);
  if (res.status === 403) throw new MarketError("bundle-locked", `market returned 403 for ${url} (paid bundle needs an entitled link)`);
  if (res.status === 503) throw new MarketError("bundle-not-signed", `market returned 503 for ${url} (no signed bundle on file)`);
  if (!res.ok) throw new MarketError("market-http", `market returned ${res.status} for ${url}`);
  return res.json();
};

/**
 * 市场基址归一化：去尾斜杠；只许 https（http 仅回环，与链接安装
 * 同口径）——基址是装配配置，写错要响亮失败、不许静默降级。
 */
export function normalizeMarketBaseUrl(raw: string): string {
  // loop101: credentials/query/fragment/whitespace in the base would be
  // spliced into every catalog URL (and audit logs) verbatim.
  if (typeof raw !== "string" || /[\s\u0000-\u001f\u007f]/.test(raw.trim())) {
    throw new MarketError("market-base-invalid", "market base URL must be a single clean URL");
  }
  const base = raw.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    throw new MarketError("market-base-invalid", `market base URL is not a URL: ${cleanPluginText(raw)}`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new MarketError("market-base-invalid", "market base URL must not carry credentials, query or fragment");
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) {
    throw new MarketError("market-base-invalid", `market base URL must be https (http is loopback-only): ${cleanPluginText(raw)}`);
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export interface MarketClient {
  readonly baseUrl: string;
  catalog(): Promise<MarketCatalogRow[]>;
  entry(id: string): Promise<MarketCatalogRow | undefined>;
  /** 按目录 id 取 bundle（免费公开；付费未带令牌回 bundle-locked）。 */
  bundle(id: string): Promise<PluginBundle>;
  /** 按完整 URL 取 bundle（用户给的 entitled 链接等）。 */
  bundleByUrl(url: string): Promise<PluginBundle>;
  /** 条目详情页（购买路径呈现用）。 */
  itemUrl(id: string): string;
  /** 目录侧 bundle 地址（审计/来源记账用）。 */
  bundleUrl(id: string): string;
}

export function createMarketClient(baseUrl: string, fetchFn: MarketFetch = defaultMarketFetch): MarketClient {
  const base = normalizeMarketBaseUrl(baseUrl);
  const asRow = (raw: unknown): MarketCatalogRow => {
    // loop101: a catalog row without a string id is not a row.
    if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
        typeof (raw as { id?: unknown }).id !== "string" || !(raw as { id: string }).id) {
      throw new MarketError("market-bad-response", "catalog row carries no string id");
    }
    return raw as MarketCatalogRow;
  };
  return {
    baseUrl: base,
    async catalog() {
      const data = (await fetchFn(`${base}/api/plugins`)) as { plugins?: unknown[] } | null;
      if (!data || !Array.isArray(data.plugins)) {
        throw new MarketError("market-bad-response", "catalog response carries no plugins array");
      }
      return data.plugins.map(asRow);
    },
    async entry(id) {
      try {
        const data = await fetchFn(`${base}/api/plugins/${encodeURIComponent(id)}`);
        const row = asRow(data);
        // loop101: a row for a different id must not price/identify this one.
        if (row.id !== id) throw new MarketError("market-bad-response", "catalog entry id does not match the requested id");
        return row;
      } catch (error) {
        if (error instanceof MarketError && error.code === "not-found") return undefined;
        throw error;
      }
    },
    async bundle(id) {
      const data = await fetchFn(`${base}/api/plugins/${encodeURIComponent(id)}/bundle`);
      return data as PluginBundle;
    },
    async bundleByUrl(url) {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new MarketError("bundle-url-invalid", `bundle URL is not a URL: ${cleanPluginText(url)}`);
      }
      if (parsed.username || parsed.password || parsed.hash) {
        throw new MarketError("bundle-url-invalid", "bundle URLs must not carry credentials or fragment");
      }
      if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) {
        throw new MarketError("bundle-url-invalid", "bundle URLs must be https (http is loopback-only)");
      }
      const data = await fetchFn(url);
      return data as PluginBundle;
    },
    itemUrl(id) {
      return `${base}/market/${encodeURIComponent(id)}`;
    },
    bundleUrl(id) {
      return `${base}/api/plugins/${encodeURIComponent(id)}/bundle`;
    },
  };
}

/* ================= 自装策略闸 ================= */

/**
 * 安全能力子集：capabilities 声明里只有 settings（宿主代渲染配置
 * 字段、值由用户后填）许进自装包络。host-calls/event-delivery/
 * model-providers 三键都是持续性权力面，必须见人。
 */
export const AUTO_INSTALL_SAFE_CAPABILITIES: readonly string[] = ["settings"];

export interface AutoInstallReason {
  code: string;
  message: string;
}

export type AutoInstallVerdict =
  | { decision: "auto"; reasons: [] }
  | { decision: "approval-required"; reasons: AutoInstallReason[] }
  | { decision: "reject"; reasons: AutoInstallReason[] };

export interface AutoInstallEvidence {
  /** 价格（目录行，单一事实源）。 */
  priceCents: number;
  /** 对抓回 bundle 的真验签结论（闸自算，不读 install 的治理轨结论）。 */
  verify: VerifyVerdict;
  /** 已校验的清单（compat.ok 时必可校验）。 */
  manifest: PluginManifest;
  /** 兼容评估全量结论。 */
  compat: PluginCompatReport;
  /**
   * 是否付费件（窄口批 A）：目录行价格的布尔投影，与 priceCents
   * 互为印证——付费判定取两者之并（任一为付费即按付费处理，防
   * 两路证据一处漏报把付费件放成免费）。
   */
  isPaid?: boolean;
  /**
   * 调用方是否为托管 actor（窄口批 A，设计 §五）：true 时结论
   * 收敛——approval-required 塌缩为 reject（托管面无审批赦免）、
   * 付费以权益断言代替「免费」条、L0 端点主机必须在
   * platformHosts 内。缺省 false＝自托管口径，与窄口前逐字一致。
   */
  hosted?: boolean;
  /** 权益断言校验结论（窄口批 A）：付费件＋hosted 时 ok 才免除
   * not-entitled 拒因；断言的签验在入口完成（闸只消费结论）。 */
  entitlementProof?: { ok: boolean };
  /** 平台域名单（窄口批 A）：托管口径下 L0 端点主机必须命中其一。 */
  platformHosts?: readonly string[];
}

/**
 * 策略闸（纯函数）：四条白名单——①验签通过（签名者∈信任名单由
 * verifyBundle 保证）②免费 ③兼容全过 ④L0＋声明包络⊆安全子集。
 * 求值顺序即安全等级：reject 类（兼容/坏签名）先落定，审批类逐项
 * 收集（一次说全，不让模型逐条试探），全空才 auto。
 */
export function evaluateAutoInstallPolicy(evidence: AutoInstallEvidence): AutoInstallVerdict {
  const { priceCents, verify, manifest, compat } = evidence;

  // —— reject：目录价格数据损坏（负数/非整数/非数）——价格是条件 2
  // 的唯一证据，证据本身不可信时任何结论都不许下（双家复核采纳：
  // 防镜像市场/站点 bug 把付费件以负价伪装成免费）。
  if (!Number.isInteger(priceCents) || priceCents < 0) {
    return {
      decision: "reject",
      reasons: [
        {
          code: "catalog-price-invalid",
          message: `catalog price is not a non-negative integer of cents: ${String(priceCents)}`,
        },
      ],
    };
  }

  // —— reject：兼容闸拦截（审批不能把不兼容变兼容）——
  if (!compat.ok) {
    return {
      decision: "reject",
      reasons: compat.reasons.map((r) => ({ code: r.code, message: r.message })),
    };
  }
  // —— reject：授予面超声明（fullGrants 恒等也跑，防闸与管线口径漂移）——
  const grantCompat = evaluateGrantCompatibility(manifest, fullGrants(manifest));
  if (!grantCompat.ok) {
    return {
      decision: "reject",
      reasons: grantCompat.reasons.map((r) => ({ code: r.code, message: r.message })),
    };
  }
  // —— reject：签名无效＝包被篡改，人批不能让坏签名变好 ——
  if (!verify.ok && verify.code === "signature-invalid") {
    return { decision: "reject", reasons: [{ code: verify.code, message: verify.reason }] };
  }

  const reasons: AutoInstallReason[] = [];
  // —— 条件 1：签名（缺失/未受信＝第三方，转审批）——
  if (!verify.ok) {
    reasons.push({
      code: verify.code === "signature-missing" ? "signer-missing" : "signer-untrusted",
      message: verify.reason,
    });
  }
  // —— 条件 2：免费（托管口径下以权益断言代替本条，设计 §五）——
  const isPaid = priceCents > 0 || evidence.isPaid === true;
  if (isPaid && evidence.hosted === true) {
    if (evidence.entitlementProof?.ok !== true) {
      reasons.push({
        code: "not-entitled",
        message:
          "plugin is paid and no valid entitlement assertion was presented; on the hosted surface a paid plugin installs only with entitlement (approval cannot substitute)",
      });
    }
  } else if (isPaid) {
    reasons.push({
      code: "paid",
      message: `plugin is paid (${priceCents} cents); the agent can never pay on a user's behalf`,
    });
  }
  // —— 条件 4a：L0 端点型（L1＝本地代码执行，转审批）——
  if (manifest.runtime.tier !== "L0") {
    reasons.push({
      code: "local-code-execution",
      message: `runtime tier ${manifest.runtime.tier} runs code on this machine (MCP subprocess); only L0 endpoint plugins may self-install`,
    });
  }
  // —— 托管专属：端点必须在平台域内（设计 §五/§六；自托管不查，
  // 站长自担端点选择）。L1 无 http 端点、已由上一条拦下。——
  if (evidence.hosted === true && manifest.runtime.tier === "L0") {
    const endpointHost = hostOfUrl(manifest.runtime.endpoint);
    if (!endpointHost || !(evidence.platformHosts ?? []).includes(endpointHost)) {
      reasons.push({
        code: "endpoint-not-platform",
        message: `endpoint host ${endpointHost ?? "(unparsable endpoint)"} is not a platform domain; on the hosted surface plugin endpoints must run on platform domains`,
      });
    }
  }
  // —— 条件 4b：声明包络 ⊆ 安全子集（逐项列明）——
  const beyondCaps = requiredCapabilities(manifest).filter(
    (key) => !AUTO_INSTALL_SAFE_CAPABILITIES.includes(key),
  );
  if (beyondCaps.length) {
    reasons.push({
      code: "capability-beyond-safe-subset",
      message: `requires host capabilities outside the auto-install safe subset: ${beyondCaps.join(", ")}`,
    });
  }
  if (manifest.permissions.secrets.length > 0) {
    reasons.push({
      code: "declares-secrets",
      message: `declares secrets (${manifest.permissions.secrets.map((s) => s.name).join(", ")}); credential access always needs a human`,
    });
  }
  if (manifest.permissions.tools.length > 0) {
    reasons.push({
      code: "declares-host-tools",
      message: `declares host-tool delegation (${manifest.permissions.tools.join(", ")}); delegation always needs a human`,
    });
  }
  if ((manifest.contributions.providers ?? []).length > 0) {
    reasons.push({
      code: "contributes-providers",
      message: "contributes model providers; changing the model supply chain always needs a human",
    });
  }
  if ((manifest.contributions.events ?? []).length > 0) {
    reasons.push({
      code: "contributes-events",
      message: "subscribes to session events; event delivery always needs a human",
    });
  }
  if ((manifest.contributions.ui ?? []).length > 0) {
    reasons.push({
      code: "contributes-ui",
      message: "contributes workbench UI entries (sidebar); a plugin placing its own entry in the user's sidebar always needs a human",
    });
  }
  // loop101: speech/vision backends are paid/identity surfaces (credits
  // per char, voice rights, image evidence) — never auto-install.
  if (manifest.contributions.speechBackend) {
    reasons.push({
      code: "contributes-speech-backend",
      message: "contributes a speech backend (per-character credits and voice rights); a human must review it",
    });
  }
  if (manifest.contributions.visionRelay) {
    reasons.push({
      code: "contributes-vision-relay",
      message: "contributes a vision relay (image evidence for text models); a human must review it",
    });
  }
  // loop101: dormant egress — network patterns beyond the exact endpoint
  // host would be full-granted now and survive later updates by
  // intersection, so a future secret/event escalation would not flag
  // the domain. Wildcards and unrelated domains need a human.
  const endpointHost = hostOfUrl(manifest.runtime.endpoint);
  const eventsHost = manifest.runtime.eventsEndpoint
    ? hostOfUrl(manifest.runtime.eventsEndpoint)
    : undefined;
  const exactHosts = new Set([endpointHost, eventsHost].filter(Boolean) as string[]);
  const beyondNetwork = manifest.runtime.tier !== "L0" ? [] : manifest.permissions.network.filter(
    (pattern) => pattern.startsWith("*.") || !exactHosts.has(pattern.toLowerCase()),
  );
  if (beyondNetwork.length) {
    reasons.push({
      code: "network-beyond-endpoint",
      message: `declares network domains beyond its exact endpoint host (${beyondNetwork.map((p) => cleanPluginText(p)).join(", ")}); dormant egress always needs a human`,
    });
  }
  // loop101: a private/loopback literal endpoint is a local-service
  // call, not a public plugin endpoint — human review.
  if (manifest.runtime.tier === "L0" && endpointHost && !isLoopbackHost(endpointHost) && (
      (/^[0-9.]+$/.test(endpointHost) || endpointHost.includes(":")) && isPrivateIp(endpointHost))) {
    reasons.push({
      code: "endpoint-private-address",
      message: `endpoint host ${cleanPluginText(endpointHost)} is a private or loopback address; local-service endpoints always need a human`,
    });
  }
  // loop101: declared dependencies pull in other plugins/services.
  if ((manifest.dependencies?.plugins ?? []).length > 0 ||
      (manifest.dependencies?.services ?? []).length > 0) {
    reasons.push({
      code: "declares-dependencies",
      message: "declares plugin/service dependencies; dependency pull-in always needs a human",
    });
  }

  if (reasons.length) {
    // 托管口径收敛（窄口批 A）：approval-required 塌缩为 reject——
    // 托管面没有「用户批了就能装」的赦免路，闸外任何入口都不得
    // 把本结论再解释为可批。拒因码与自托管口径逐字相同。
    return evidence.hosted === true
      ? { decision: "reject", reasons }
      : { decision: "approval-required", reasons };
  }
  return { decision: "auto", reasons: [] };
}

/**
 * 证据组装（IO 与纯闸之间的薄层）：对原始 bundle 跑兼容→校验→
 * 验签，产出闸的入参。compat 不过时 manifest 可能不可校验——此时
 * 返回 reject 结论所需的最小证据（manifest 为 null），调用方据此
 * 直接走 reject 路，不许硬凑 manifest 喂闸。
 */
export interface AssessBundleOptions {
  /** 托管口径（窄口批 A）：透传给策略闸，结论按托管收敛。 */
  hosted?: boolean;
  /** 是否付费件（目录行价格的布尔投影，与 priceCents 互为印证）。 */
  isPaid?: boolean;
  /** 权益断言校验结论（付费件＋托管时消费）。 */
  entitlementProof?: { ok: boolean };
  /** 平台域名单（托管口径下 L0 端点主机必须命中其一）。 */
  platformHosts?: readonly string[];
}

export function assessBundle(
  bundleRaw: unknown,
  priceCents: number,
  trustList: TrustList,
  options: AssessBundleOptions = {},
):
  | { kind: "assessed"; evidence: AutoInstallEvidence; verdict: AutoInstallVerdict }
  | { kind: "reject"; verdict: AutoInstallVerdict } {
  const bundle = (bundleRaw ?? {}) as PluginBundle;
  const compat = evaluatePluginCompatibility(bundle.manifest);
  if (!compat.ok) {
    return {
      kind: "reject",
      verdict: {
        decision: "reject",
        reasons: compat.reasons.map((r) => ({ code: r.code, message: r.message })),
      },
    };
  }
  const validated = validateManifest(bundle.manifest);
  if (!validated.ok) {
    // compat.ok 蕴含 manifest 合法（manifest-invalid 在 reasons 内）；
    // 走到这里是两处口径漂移——响亮按 reject 处理，不静默放行。
    return {
      kind: "reject",
      verdict: {
        decision: "reject",
        reasons: [{ code: "manifest-invalid", message: validated.issues.join("; ") }],
      },
    };
  }
  const verify = verifyBundle(bundle, trustList);
  const evidence: AutoInstallEvidence = {
    priceCents,
    verify,
    manifest: validated.manifest,
    compat,
    ...(options.isPaid !== undefined ? { isPaid: options.isPaid } : {}),
    ...(options.hosted !== undefined ? { hosted: options.hosted } : {}),
    ...(options.entitlementProof ? { entitlementProof: options.entitlementProof } : {}),
    ...(options.platformHosts ? { platformHosts: options.platformHosts } : {}),
  };
  return { kind: "assessed", evidence, verdict: evaluateAutoInstallPolicy(evidence) };
}

/* ================= 归属折叠 ================= */

export interface MarketOwnership {
  pluginId: string;
  /** 归属 actor（最近一次市场安装的触发者）；无市场记录＝undefined（平台/本地装入）。 */
  owner?: ActorRef;
  via?: string;
  at: number;
}

/**
 * 归属派生（不建新表）：折叠 plugin/market-action 事件流——只认
 * **成功**事件：install 须带 manifestHash（被闸分流/装配失败的
 * refused 审计无此字段，不定归属）、uninstall 须非 refused（被拒
 * 的卸载尝试不清归属）。与 store 投影同哲学：事件是真源，归属
 * 是投影。遍历顺序依赖 queryAudit 按日志 seq 序返回（其实现即
 * 索引原序过滤），故「最近一次」恒指 seq 最大者，不另按 time 排
 * 序（time 可因时钟回拨失真，seq 不会）。
 */
export function foldMarketOwnership(events: readonly SessionEvent[]): Map<string, MarketOwnership> {
  const byId = new Map<string, MarketOwnership>();
  for (const event of events) {
    if (event.type !== EventTypes.PluginMarketAction) continue;
    const data = (event.data ?? {}) as {
      action?: unknown;
      plugin?: unknown;
      via?: unknown;
      manifestHash?: unknown;
    };
    if (typeof data.plugin !== "string" || !data.plugin) continue;
    if (data.action === "install" && typeof data.manifestHash === "string" && data.manifestHash) {
      byId.set(data.plugin, {
        pluginId: data.plugin,
        // loop101: copy the actor — later mutation must not rewrite ownership.
        ...(event.actor ? { owner: { ...event.actor } } : {}),
        ...(typeof data.via === "string" ? { via: cleanPluginText(data.via, 64) } : {}),
        at: Number.isFinite(event.time) ? event.time : 0,
      });
    } else if (data.action === "uninstall" && data.via !== "refused") {
      byId.delete(data.plugin);
    }
  }
  return byId;
}
