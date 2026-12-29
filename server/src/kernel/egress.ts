// 出网足迹（T-84 第二波批二十六，W2-26，P-五15）：把「本地部署
// 不出网」从自说变自证——连过哪些域名、拦下多少，一面可见。
//
// 账的来源钉死（设计 R-EG-1/2）：足迹只来自真实出网通道在闸点发
// 的账，不许另起自报账——
//   · net/egress：guardTransport（SSRF 硬线本体，白名单/凭据作用
//     域）、web_fetch 生产 fetcher（自家 SSRF 校验）、MCP HTTP 传
//     输、provider-logo 注入 fetch 四个仪器化点在尝试出网时发账；
//   · 仅聚合的既有账：plugin/egress、plugin/event-delivered、
//     plugin/permission-denied（插件通道）、tool/outbound-masked
//     （W2-10 遮盖件数）。
// 本模块只有纯函数与常量：host 规范化、回环判定、聚合派生。聚合
// 不落第二本账——每次呈现都从事件日志现折（与 W2-17 成本台同例）。
//
// 隐私口径：足迹只记 host（含显式端口），永不记 path/query/正文。
// 读取型通道查询串里的 PII 以「根本不记」解，不做先遮再记。
import { EventTypes, type SessionEvent } from "./events.js";
import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */
import { compareStrings, isFiniteNumber } from "../runtime/value-checks.js"; /* D168+D176 */
import { coerceTrimmedString } from "../runtime/coerce-trimmed-string.js"; /* D196 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import { mathTrunc } from "../runtime/math-trunc.js"; /* D211 */
import { objectFreeze } from "../runtime/object-freeze.js"; /* D220 */
import { newTypeError } from "../runtime/type-error.js"; /* D255 */
import { endsWithDotLocalhost } from "../runtime/ends-with-dot-localhost.js"; /* D283 */
import { includesColonSlashSlash } from "../runtime/includes-colon-slash-slash.js"; /* D297 */
import { endsWithDot } from "../runtime/ends-with-dot.js"; /* D301 */

/** 足迹事件落账的伪会话 id（与 "outbox"/"router"/"exposure" 同惯例）。 */
export const EGRESS_LOG_SESSION = "egress";

/** 仪器化通道 id（net/egress 的 channel 字段取值全集）。 */
export type EgressChannel = "model-access" | "web-fetch" | "mcp" | "provider-logo";

export type EgressOutcome = "allowed" | "denied";

/** 一条足迹记录（net/egress 事件 data 的形状，写入方与聚合方共用）。 */
export interface EgressRecord {
  channel: EgressChannel;
  /** 规范化 host（小写/punycode，可带显式端口）；解析不出时 "(invalid-url)"。 */
  host: string;
  outcome: EgressOutcome;
  /** 放行依据标注：名单内／凭据作用域／aux 自家校验／运营者配置。 */
  via?: "allowlist" | "cred-scope" | "aux-ssrf-check" | "operator-config";
}

/**
 * 覆盖三态清单（设计 §二盘点同源，面上明示、不许静默）：
 * instrumented＝本批在闸点仪器化发 net/egress 的通道；
 * aggregated＝只有既有事件、本批只读聚合的通道；
 * uncovered＝已知未覆盖面，逐项点名——零出网断言只对受证通道
 * （instrumented＋aggregated）成立，面与文档都必须带这份清单。
 */
export const EGRESS_COVERAGE = {
  instrumented: ["model-access", "web-fetch", "mcp", "provider-logo"],
  aggregated: ["plugin", "outbound-masked"],
  uncovered: [
    "access-probing",
    "ollama-manage",
    "web-push",
    "source-pin-recheck",
    "mcp-stdio",
    "sandbox-subprocess",
    "outbox-adapters",
    "browser-subprocess",
  ],
} as const;
// loop87: runtime freeze too — summarizeEgress hands this object to
// presenters; a mutating consumer must not rewrite the coverage list.
for (const list of objectValues(EGRESS_COVERAGE)) objectFreeze(list);
objectFreeze(EGRESS_COVERAGE);

/**
 * URL → 规范化 host 键：WHATWG URL 解析的 hostname（小写、IDN 转
 * punycode、怪异 IPv4 归一），显式端口在场时拼 `host:port`（与域
 * 名白名单条目语义一致）；尾点去掉。解析失败回 "(invalid-url)"
 * （与 access/http.ts safeHost 的既有口径同值）。
 */
export function normalizeEgressHost(rawUrl: string): string {
  if (typeof rawUrl !== "string" || !rawUrl) return "(invalid-url)";
  try {
    const url = new URL(rawUrl);
    let host = url.hostname.toLowerCase();
    if (endsWithDot(host, ".")) host = host.slice(0, -1);
    if (!host) return "(invalid-url)";
    return url.port ? `${host}:${url.port}` : host;
  } catch {
    return "(invalid-url)";
  }
}

/**
 * 回环判定（字面集合，绝不做 DNS 解析——解析本身即出网）：剥掉
 * 端口后判 localhost／*.localhost／127.0.0.0/8／::1。其余一律
 * external（含私网字面 IP：私网出网也是出网，只是不算回环）。
 */
export function isLoopbackEgressHost(host: string): boolean {
  let bare = coerceTrimmedString(host).toLowerCase();
  if (bare.startsWith("[") && bare.includes("]")) {
    bare = bare.slice(1, bare.indexOf("]"));
  } else if (/:\d+$/.test(bare) && bare.split(":").length === 2) {
    bare = bare.slice(0, bare.lastIndexOf(":"));
  }
  if (endsWithDot(bare, ".")) bare = bare.slice(0, -1);
  if (bare === "localhost" || endsWithDotLocalhost(bare, ".localhost")) return true;
  if (bare === "::1") return true;
  const octets = bare.split(".");
  // loop87: canonical decimal only — 127.999.1.1 is not a loopback
  // address and 0127 is not decimal 127 in inet_aton reading.
  if (
    octets.length === 4 &&
    octets.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)
  ) {
    return Number(octets[0]) === 127;
  }
  return false;
}

export interface EgressHostRow {
  host: string;
  class: "loopback" | "external";
  channels: string[];
  allowed: number;
  denied: number;
  /** 事件 time（epoch 毫秒）的 min/max。 */
  firstAt: number;
  lastAt: number;
}

export interface EgressSummary {
  hosts: EgressHostRow[];
  totals: {
    allowed: number;
    denied: number;
    /** W2-10 遮盖件数（与 allowed 正交、可重叠，只入 totals 不归 host）。 */
    masked: number;
    externalAllowed: number;
    loopbackAllowed: number;
  };
  maskedTypes: { type: string; count: number }[];
  /** 零出网断言：受证通道内 external 类 allowed 为 0（denied 不破此断言）。 */
  zeroExternalEgress: boolean;
  coverage: typeof EGRESS_COVERAGE;
}

/**
 * 聚合侧 host 键规范化（收尾复核加固）：net/egress 写账时已规范
 * 化，但插件既有账的 host 来自各写入点的 URL 解析原值（大小写/
 * 尾点形态可能不一）——聚合是单一派生面，在此把裸 host 也过一
 * 遍同一规范化，防同一主机分裂成多行。解析不出时保留原值（不
 * 吞账）。
 */
function hostKey(raw: string): string {
  const normalized = normalizeEgressHost(includesColonSlashSlash(raw, "://") ? raw : `https://${raw}`);
  if (normalized !== "(invalid-url)") return normalized;
  // loop87: an unparseable retained host must not carry control
  // characters / unbounded length into the footprint surface.
  const clean = raw.replace(/[\u0000-\u0020\u007f]/g, "");
  return clean && clean.length <= 300 ? clean : "(invalid-url)";
}

const KNOWN_CHANNELS: ReadonlySet<string> = new Set([
  "model-access", "web-fetch", "mcp", "provider-logo", "plugin",
]);

/**
 * 聚合派生（纯函数）：只消费六类事件，其余忽略。
 * - net/egress：按 data.channel/host/outcome 计 allowed/denied。
 * - plugin/egress（bundle-fetch）：host 计 allowed（channel=plugin）。
 * - plugin/event-delivered：ok=true 计 allowed；ok=false 是网络结
 *   果非闸拒，不计 allowed 也不计 denied。
 * - plugin/permission-denied 且 kind="event-egress"：host 计 denied。
 * - tool/outbound-masked：hits 计数入 totals.masked 与 maskedTypes，
 *   事件本无 host，不虚构 host 归属。
 */
export function summarizeEgress(events: readonly SessionEvent[]): EgressSummary {
  // loop87: non-array input is a programming error, not "zero
  // egress" — silently returning an empty summary would fabricate
  // the zeroExternalEgress assertion.
  if (!Array.isArray(events)) throw newTypeError("summarizeEgress: events must be an array");
  const rows = new Map<string, EgressHostRow>();
  const maskedByType = new Map<string, number>();
  let masked = 0;

  const bump = (rawHost: string, rawChannel: string, outcome: EgressOutcome, rawTime: number): void => {
    const host = hostKey(rawHost);
    // loop87: channel is a closed vocabulary; arbitrary strings
    // (newline injection, unbounded distinct values) fold to unknown.
    const channel = KNOWN_CHANNELS.has(rawChannel) ? rawChannel : "unknown";
    const time = isFiniteNumber(rawTime) ? rawTime : 0; /* D176 */
    let row = rows.get(host);
    if (!row) {
      row = {
        host,
        class: isLoopbackEgressHost(host) ? "loopback" : "external",
        channels: [],
        allowed: 0,
        denied: 0,
        firstAt: time,
        lastAt: time,
      };
      rows.set(host, row);
    }
    if (!row.channels.includes(channel)) row.channels.push(channel);
    row[outcome] += 1;
    if (time < row.firstAt) row.firstAt = time;
    if (time > row.lastAt) row.lastAt = time;
  };

  for (const event of events) {
    // loop87: dirty log rows are skipped, never crash the footprint.
    if (!isRecord(event)) continue;
    const data = isRecord(event.data) ? event.data : {};
    if (event.type === EventTypes.NetEgress) {
      const host = typeof data.host === "string" && data.host ? data.host : "(invalid-url)";
      const channel = typeof data.channel === "string" && data.channel ? data.channel : "unknown";
      if (data.outcome === "allowed" || data.outcome === "denied") {
        bump(host, channel, data.outcome, (event.time as number));
      }
    } else if (event.type === EventTypes.PluginEgress) {
      if (typeof data.host === "string" && data.host) {
        bump(data.host, "plugin", "allowed", (event.time as number));
      }
    } else if (event.type === EventTypes.PluginEventDelivered) {
      if (data.ok === true && typeof data.host === "string" && data.host) {
        bump(data.host, "plugin", "allowed", (event.time as number));
      }
    } else if (event.type === EventTypes.PluginPermissionDenied) {
      if (data.kind === "event-egress" && typeof data.host === "string" && data.host) {
        bump(data.host, "plugin", "denied", (event.time as number));
      }
    } else if (event.type === EventTypes.ToolOutboundMasked) {
      const hits = Array.isArray(data.hits) ? data.hits : [];
      for (const hit of hits) {
        if (!isRecord(hit)) continue;
        // loop87: Infinity/NaN counts poisoned totals (JSON null);
        // type is length/control capped like channel.
        const count =
          typeof hit.count === "number" && Number.isFinite(hit.count) && hit.count > 0
            ? Math.min(mathTrunc(hit.count), 1_000_000_000)
            : 0;
        const rawType = typeof hit.type === "string" ? hit.type.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
        const type = rawType ? rawType.slice(0, 64) : "unknown";
        if (count > 0) {
          masked += count;
          maskedByType.set(type, (maskedByType.get(type) ?? 0) + count);
        }
      }
    }
  }

  const hosts = [...rows.values()].sort((a, b) => compareStrings(a.host, b.host)); /* D168 */
  let allowed = 0;
  let denied = 0;
  let externalAllowed = 0;
  let loopbackAllowed = 0;
  for (const row of hosts) {
    allowed += row.allowed;
    denied += row.denied;
    if (row.class === "external") externalAllowed += row.allowed;
    else loopbackAllowed += row.allowed;
  }
  return {
    hosts,
    totals: { allowed, denied, masked, externalAllowed, loopbackAllowed },
    maskedTypes: [...maskedByType.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => compareStrings(a.type, b.type)), /* D168 */
    zeroExternalEgress: externalAllowed === 0,
    // loop87: copy, so presenter mutation cannot reach the constant.
    coverage: {
      instrumented: [...EGRESS_COVERAGE.instrumented],
      aggregated: [...EGRESS_COVERAGE.aggregated],
      uncovered: [...EGRESS_COVERAGE.uncovered],
    } as typeof EGRESS_COVERAGE,
  };
}
