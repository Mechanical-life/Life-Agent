// SSRF 钉扎拨号（loopfix12fw，收 loopfix11 残留：framework 侧自定义
// baseUrl run 时 fetch 钉扎）。纪律与 sites 侧 plugin-ssrf 同源：校验与
// 连接不许是两次独立解析——主机只解析一次（resolvePublicAddresses，
// 每个答案都必须是公网地址），pinnedRequest 经自定义 lookup 只拨已
// 验证的地址集，校验过的地址就是连上的地址。URL 主机名不动，Host 与
// TLS SNI/证书名保持原主机。零依赖，node:http/https 直拨（无 undici
// Dispatcher 可用时 net 层 lookup 是同一钉扎钩子）。
import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import type { IncomingMessage } from "node:http";

// 私有/保留分类（与 sites plugin-ssrf.isPrivateIp 同一口径，勿分叉）：
// 回环/私网/链路本地/CGNAT、多播与保留 v4、文档/基准段、ULA/链路
// 本地/多播/文档 v6，及内嵌 IPv4 的过渡形态（v4-mapped、NAT64
// 64:ff9b::/96＋64:ff9b:1::/48、6to4 2002::/16、Teredo 2001::/32）
// 按其实际抵达的 IPv4 判定。解析不了的一律按私有处理（拒绝）。
function v4Private(o: readonly number[]): boolean {
  const [a, b, c] = o as [number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224 // 多播＋保留＋广播
  );
}

function parseV4(h: string): number[] | null {
  const parts = h.split(".");
  if (parts.length !== 4) return null;
  const o = parts.map(Number);
  if (
    o.some(
      (n, i) =>
        !Number.isInteger(n) || n < 0 || n > 255 || String(n) !== String(Number(parts[i])),
    )
  ) {
    return null;
  }
  return o;
}

function parseV6Groups(h: string): number[] | null {
  let s = h;
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    const o = parseV4(tail[1]!);
    if (!o) return null;
    s = `${s.slice(0, tail.index)}${((o[0]! << 8) | o[1]!).toString(16)}:${((o[2]! << 8) | o[3]!).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (left.length + right.length > 8) return null;
  const groups = [
    ...left,
    ...Array<string>(8 - left.length - right.length).fill("0"),
    ...right,
  ];
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some(Number.isNaN) ? null : nums;
}

const embeddedV4 = (hi: number, lo: number): number[] => [
  hi >> 8,
  hi & 255,
  lo >> 8,
  lo & 255,
];

/** IP 字面量是否为非公网地址（强口径，见文件头）。非 IP 串回 true。 */
export function isPrivateIp(ip: string): boolean {
  const h = String(ip || "")
    .trim()
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  if (!h) return true;
  if (!h.includes(":")) {
    const o = parseV4(h);
    return o ? v4Private(o) : true;
  }
  const g = parseV6Groups(h);
  if (!g) return true;
  if (g.every((n) => n === 0)) return true; // :: 未指定
  if (g.slice(0, 7).every((n) => n === 0) && g[7] === 1) return true; // ::1
  // v4-mapped ::ffff:a.b.c.d 与 v4-compatible ::a.b.c.d（含十六进制形态）
  if (g.slice(0, 5).every((n) => n === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return v4Private(embeddedV4(g[6]!, g[7]!));
  }
  if ((g[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((g[0]! & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
  if ((g[0]! & 0xff00) === 0xff00) return true; // ff00::/8 多播
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // 文档段
  if (g[0] === 0x0100 && (g[1]! & 0xffc0) === 0) return true; // 100::/64 丢弃段
  // NAT64 well-known＋local-use：内嵌 v4 在末 32 位
  if (g[0] === 0x0064 && g[1] === 0xff9b && (g[2] === 0 || g[2] === 1)) {
    return v4Private(embeddedV4(g[6]!, g[7]!));
  }
  if (g[0] === 0x2002) return v4Private(embeddedV4(g[1]!, g[2]!)); // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return v4Private(embeddedV4(g[2]!, g[3]!)); // Teredo
  return false;
}

export interface PinnedAddress {
  address: string;
  family: number;
}

export type LookupFn = (
  host: string,
  options: { all: true },
) => Promise<readonly { address: string; family: number }[]>;

/** SSRF 拒绝（私网答案/字面量）：调用方按不可重试拒绝处理。 */
export class SsrfPinError extends Error {
  readonly code: "private-address" | "unreachable";
  constructor(code: "private-address" | "unreachable", message: string) {
    super(message);
    this.name = "SsrfPinError";
    this.code = code;
  }
}

const isIpLiteral = (host: string): boolean => {
  const bare = String(host || "").replace(/^\[|\]$/g, "");
  return bare.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(bare);
};

/**
 * 主机只解析一次并校验每个答案：回连接必须钉住的地址集。任一答案
 * 非公网即整单拒绝（混合答案是 rebinding 的典型形态，不许挑公网的
 * 那个拨）。lookupFn 可注入（测试）；生产用 dns.lookup。
 */
export async function resolvePublicAddresses(
  host: string,
  lookupFn?: LookupFn,
): Promise<PinnedAddress[]> {
  const bare = String(host || "").replace(/^\[|\]$/g, "");
  if (isIpLiteral(bare)) {
    if (isPrivateIp(bare)) {
      throw new SsrfPinError("private-address", "private ip rejected");
    }
    return [{ address: bare, family: bare.includes(":") ? 6 : 4 }];
  }
  let addrs: readonly { address: string; family: number }[];
  try {
    addrs = lookupFn ? await lookupFn(bare, { all: true }) : await dnsLookup(bare, { all: true });
  } catch {
    throw new SsrfPinError("unreachable", "cannot resolve host");
  }
  if (!Array.isArray(addrs) || addrs.length === 0) {
    throw new SsrfPinError("unreachable", "cannot resolve host");
  }
  const out = addrs.map((a) => ({
    address: a.address,
    family: a.family || (String(a.address).includes(":") ? 6 : 4),
  }));
  for (const a of out) {
    if (isPrivateIp(a.address)) {
      throw new SsrfPinError("private-address", "host resolves to private address");
    }
  }
  return out;
}

export interface PinnedRequestOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
  method?: string;
  body?: string | Buffer | null;
  signal?: AbortSignal;
}

/**
 * 一次 TCP 连接钉在 addresses（已验证公网）上的 HTTP(S) 请求：自定义
 * lookup 对每次解析都回答钉住的地址集，第二次未校验的解析无从把
 * 连接带偏。响应头到达即 resolve 原始流；timeoutMs 覆盖连接＋响应
 * 头（与 fetch 传输同口径，body 流式读取不占此钟，靠 signal 取消）。
 * 不跟随重定向——重定向策略由调用方（pinned 传输）逐跳重验决定。
 */
export function pinnedRequest(
  u: URL,
  addresses: readonly PinnedAddress[],
  options: PinnedRequestOptions = {},
): Promise<IncomingMessage> {
  const { timeoutMs = 10000, headers = {}, method = "GET", body = null, signal } = options;
  return new Promise((resolve, reject) => {
    const isHttps = u.protocol === "https:";
    const lib = isHttps ? https : http;
    const lookup = (
      _hostname: string,
      opts: unknown,
      callback: (...args: unknown[]) => void,
    ): void => {
      let cb = callback;
      let o = opts as { all?: boolean } | undefined;
      if (typeof opts === "function") {
        cb = opts as (...args: unknown[]) => void;
        o = {};
      }
      if (o?.all) {
        cb(null, addresses.map((a) => ({ address: a.address, family: a.family })));
      } else {
        cb(null, addresses[0]!.address, addresses[0]!.family);
      }
    };
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const req = lib.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (isHttps ? 443 : 80),
        path: u.pathname + u.search,
        method,
        lookup: lookup as never,
        servername: isHttps && !isIpLiteral(u.hostname) ? u.hostname : undefined,
        headers,
      },
      (res) => {
        settled = true;
        if (timer) clearTimeout(timer);
        // 响应头后取消改毁响应流（与 fetch signal 覆盖 body 读取同口径）。
        signal?.removeEventListener("abort", onAbort);
        if (signal && !signal.aborted) {
          signal.addEventListener(
            "abort",
            () =>
              res.destroy(
                signal.reason instanceof Error
                  ? signal.reason
                  : new DOMException("aborted", "AbortError"),
              ),
            { once: true },
          );
        }
        resolve(res);
      },
    );
    const onAbort = (): void => {
      req.destroy(
        signal?.reason instanceof Error
          ? signal.reason
          : new DOMException("aborted", "AbortError"),
      );
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
    timer = setTimeout(() => {
      req.destroy(new DOMException(`timed out after ${timeoutMs}ms`, "TimeoutError"));
    }, timeoutMs);
    req.on("error", (err) => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (settled) return;
      settled = true;
      reject(err);
    });
    if (body !== null && body !== undefined) req.write(body);
    req.end();
  });
}
