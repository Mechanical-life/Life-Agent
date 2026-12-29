// loop113 capability batch: ip_calc — deterministic IPv4/IPv6 subnet
// math (CIDR info, contains, overlap, split, range->CIDRs, merge a
// CIDR list) — zero new dependencies, no credentials/cost/network,
// read-only (returns text, writes no file, resolves no hostname).
// Gap evidence: the 143-tool catalog has dev_util (hash/codec/JWT/
// UUID/cron), geo_track (GPX/KML) and osint_username_search, but
// nothing for IP/subnet arithmetic — "192.168.1.10/24 的网络地址和
// 可用范围 / 这个 IP 在不在 10.0.0.0/8 里 / 把 /24 切成 4 个子网 /
// 这段地址范围最少几个 CIDR / 这串网段合并一下" was computed by the
// model in its head, which miscounts host bits, botches IPv6 zero
// compression and invents broadcast addresses for /31 and IPv6.
// Exactness rules stated in results: all math is BigInt (IPv6 counts
// are exact, never float-rounded); IPv4 octets with leading zeros
// refuse (010 is octal-ambiguous, never guessed); IPv6 zone ids
// (%eth0) refuse instead of being silently dropped; a non-contiguous
// netmask refuses; host bits set in a network argument are normalised
// AND noted, never silent; /31 is RFC 3021 point-to-point (both
// addresses usable, no network/broadcast reservation), /32 and /128
// are single hosts; IPv6 has no broadcast — the last address is
// labelled last, not broadcast; split output is capped at 256
// subnets with the exact total stated, never silent truncation.
// Pick-not-type: there is no system-known candidate set here (the
// user supplies the addresses), so nothing is auto-filled; unknown
// fields and credential-shaped fields refuse as usual.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolOptFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

export interface Ip113 { version: 4 | 6; value: bigint; prefix?: number }
export interface Cidr113 { version: 4 | 6; base: bigint; prefix: number; hostBitsSet: boolean }

const MAX_SPLIT_OUT113 = 256;
const MAX_MERGE_IN113 = 512;

function bitsOf113(version: 4 | 6): number { return version === 4 ? 32 : 128; }

/** Strict IPv4: four decimal octets, no leading zeros (010 != 10 here). */
function parseIpv4Value113(s: string): bigint {
  const parts = s.split(".");
  if (parts.length !== 4)
    throw new Error(`"${s.slice(0, 45)}" is not an IPv4 address — need four decimal octets like 192.168.1.10`);
  let v = 0n;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p))
      throw new Error(`IPv4 octet "${p.slice(0, 12)}" is not a decimal number 0-255 in "${s.slice(0, 45)}"`);
    if (p.length > 1 && p.startsWith("0"))
      throw new Error(`IPv4 octet "${p}" has a leading zero — that is octal-ambiguous (010 could mean 8), so it is refused instead of guessed; write ${Number(p)} if decimal is meant`);
    const n = Number(p);
    if (n > 255) throw new Error(`IPv4 octet ${n} is over 255 in "${s.slice(0, 45)}"`);
    v = (v << 8n) | BigInt(n);
  }
  return v;
}

/** Strict IPv6: at most one ::, 1-4 hex digits per group, optional
 *  embedded dotted-IPv4 tail, zone ids refused by name. */
function parseIpv6Value113(s: string): bigint {
  if (s.includes("%"))
    throw new Error(`IPv6 zone id in "${s.slice(0, 45)}" is not accepted — a zone (%eth0) names a local interface, not part of the address math; remove it and retry`);
  const halves = s.split("::");
  if (halves.length > 2)
    throw new Error(`"${s.slice(0, 45)}" has more than one "::" — IPv6 allows at most one zero-compression`);
  const parseSide = (side: string, allowV4Tail: boolean): number[] => {
    if (side === "") return [];
    const groups = side.split(":");
    const out: number[] = [];
    groups.forEach((g, i) => {
      if (g.includes(".")) {
        if (!allowV4Tail || i !== groups.length - 1)
          throw new Error(`embedded IPv4 part "${g.slice(0, 20)}" is only allowed as the last part of an IPv6 address`);
        const v4 = parseIpv4Value113(g);
        out.push(Number(v4 >> 16n), Number(v4 & 0xffffn));
        return;
      }
      if (!/^[0-9a-fA-F]{1,4}$/.test(g))
        throw new Error(`IPv6 group "${g.slice(0, 12)}" is not 1-4 hex digits in "${s.slice(0, 45)}"`);
      out.push(parseInt(g, 16));
    });
    return out;
  };
  let groups: number[];
  if (halves.length === 2) {
    const left = parseSide(halves[0]!, false);
    const right = parseSide(halves[1]!, true);
    const missing = 8 - left.length - right.length;
    if (missing < 1)
      throw new Error(`"${s.slice(0, 45)}" has too many groups for "::" to compress anything — write it without "::" or drop a group`);
    groups = [...left, ...Array(missing).fill(0), ...right];
  } else {
    groups = parseSide(s, true);
    if (groups.length !== 8)
      throw new Error(`"${s.slice(0, 45)}" has ${groups.length} group(s) — a full IPv6 address needs 8 groups, or use "::" to compress zeros`);
  }
  let v = 0n;
  for (const g of groups) v = (v << 16n) | BigInt(g);
  return v;
}

/** Parse "addr" or "addr/prefix". Hostname-looking input refuses with
 *  a pointer (this tool never resolves names — no network). */
export function parseIp113(raw: string): Ip113 {
  const s = raw.trim();
  if (s === "") throw new Error("empty address — send an IPv4/IPv6 address like 192.168.1.10/24 or 2001:db8::1/64");
  if (s.length > 80) throw new Error("address is too long to be an IP/CIDR — send just the address, e.g. 192.168.1.10/24");
  const slash = s.split("/");
  if (slash.length > 2) throw new Error(`"${s.slice(0, 45)}" has more than one "/" — CIDR form is address/prefix, e.g. 10.0.0.0/8`);
  const addr = slash[0]!.trim();
  const version: 4 | 6 = addr.includes(":") ? 6 : 4;
  if (version === 4 && !/^[\d.]+$/.test(addr))
    throw new Error(`"${addr.slice(0, 45)}" is not an IP address — ip_calc does address math only and never resolves hostnames (no network); send the numeric address`);
  const value = version === 4 ? parseIpv4Value113(addr) : parseIpv6Value113(addr);
  let prefix: number | undefined;
  if (slash.length === 2) {
    const p = slash[1]!.trim();
    if (!/^\d{1,3}$/.test(p))
      throw new Error(`prefix "/${p.slice(0, 12)}" is not a number — CIDR prefix is 0-${bitsOf113(version)} for IPv${version} (a dotted netmask goes in the netmask field, IPv4 only)`);
    prefix = Number(p);
    if (prefix > bitsOf113(version))
      throw new Error(`prefix /${prefix} is too long for IPv${version} (max /${bitsOf113(version)})`);
  }
  return prefix === undefined ? { version, value } : { version, value, prefix };
}

export function formatIp113(version: 4 | 6, value: bigint): string {
  if (version === 4) {
    const o = [24n, 16n, 8n, 0n].map((sh) => String((value >> sh) & 0xffn));
    return o.join(".");
  }
  // IPv4-mapped keeps the familiar dotted tail.
  if ((value >> 32n) === 0xffffn) return `::ffff:${formatIp113(4, value & 0xffffffffn)}`;
  const g: number[] = [];
  for (let i = 7; i >= 0; i--) g.push(Number((value >> BigInt(i * 16)) & 0xffffn));
  // RFC 5952: longest run of >=2 zero groups, first run on ties,
  // never compress a single zero group.
  let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
  g.forEach((x, i) => {
    if (x === 0) { if (curStart < 0) { curStart = i; curLen = 1; } else curLen++; }
    else { curStart = -1; curLen = 0; }
    if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; }
  });
  const hex = g.map((x) => x.toString(16));
  if (bestLen < 2) return hex.join(":");
  const left = hex.slice(0, bestStart).join(":");
  const right = hex.slice(bestStart + bestLen).join(":");
  return `${left}::${right}`;
}

function expandIpv6_113(value: bigint): string {
  const g: string[] = [];
  for (let i = 7; i >= 0; i--)
    g.push(Number((value >> BigInt(i * 16)) & 0xffffn).toString(16).padStart(4, "0"));
  return g.join(":");
}

function maskOf113(version: 4 | 6, prefix: number): bigint {
  const bits = bitsOf113(version);
  if (prefix === 0) return 0n;
  return ((1n << BigInt(prefix)) - 1n) << BigInt(bits - prefix);
}

export function toCidr113(ip: Ip113, defaultPrefix?: number): Cidr113 {
  const prefix = ip.prefix ?? defaultPrefix ?? bitsOf113(ip.version);
  const base = ip.value & maskOf113(ip.version, prefix);
  return { version: ip.version, base, prefix, hostBitsSet: base !== ip.value };
}

function cidrText113(c: Cidr113): string {
  return `${formatIp113(c.version, c.base)}/${c.prefix}`;
}
function cidrEnd113(c: Cidr113): bigint {
  return c.base + (1n << BigInt(bitsOf113(c.version) - c.prefix)) - 1n;
}
function cidrSize113(c: Cidr113): bigint {
  return 1n << BigInt(bitsOf113(c.version) - c.prefix);
}

/** Special-use classification (IANA registries, common ranges). */
export function classify113(version: 4 | 6, value: bigint): string {
  const inNet = (base: string, prefix: number): boolean => {
    const b = parseIp113(base).value;
    return (value & maskOf113(version, prefix)) === (b & maskOf113(version, prefix));
  };
  if (version === 4) {
    if (value === 0xffffffffn) return "广播地址 (limited broadcast 255.255.255.255)";
    if (inNet("0.0.0.0", 8)) return "本网络软件范围 (0.0.0.0/8, software)";
    if (inNet("10.0.0.0", 8) || inNet("172.16.0.0", 12) || inNet("192.168.0.0", 16))
      return "私有地址 (private, RFC 1918)";
    if (inNet("100.64.0.0", 10)) return "运营商级 NAT 共享地址 (CGNAT shared, 100.64.0.0/10)";
    if (inNet("127.0.0.0", 8)) return "回环地址 (loopback, 127.0.0.0/8)";
    if (inNet("169.254.0.0", 16)) return "链路本地 (link-local, 169.254.0.0/16)";
    if (inNet("192.0.2.0", 24) || inNet("198.51.100.0", 24) || inNet("203.0.113.0", 24))
      return "文档示例地址 (documentation TEST-NET, 不可路由)";
    if (inNet("198.18.0.0", 15)) return "基准测试 (benchmarking, 198.18.0.0/15)";
    if (inNet("192.88.99.0", 24)) return "6to4 中继（已弃用）(192.88.99.0/24, deprecated)";
    if (inNet("224.0.0.0", 4)) return "组播 (multicast, 224.0.0.0/4)";
    if (inNet("240.0.0.0", 4)) return "保留 (reserved, 240.0.0.0/4)";
    return "公网地址 (global unicast)";
  }
  if (value === 0n) return "未指定地址 (unspecified ::)";
  if (value === 1n) return "回环地址 (loopback ::1)";
  if (inNet("::ffff:0.0.0.0", 96)) return "IPv4 映射地址 (IPv4-mapped ::ffff:0:0/96)";
  if (inNet("64:ff9b::", 96)) return "NAT64 转换 (64:ff9b::/96)";
  if (inNet("100::", 64)) return "丢弃前缀 (discard-only 100::/64)";
  if (inNet("2001:db8::", 32)) return "文档示例地址 (documentation 2001:db8::/32, 不可路由)";
  if (inNet("2001::", 32)) return "Teredo 隧道 (2001::/32)";
  if (inNet("2002::", 16)) return "6to4 (2002::/16)";
  if (inNet("fc00::", 7)) return "唯一本地（私有）(unique-local fc00::/7)";
  if (inNet("fe80::", 10)) return "链路本地 (link-local fe80::/10)";
  if (inNet("ff00::", 8)) return "组播 (multicast ff00::/8)";
  if (inNet("2000::", 3)) return "全球单播 (global unicast 2000::/3)";
  return "保留/未分配 (reserved/unallocated, 不在 2000::/3 全球单播内)";
}

/** Minimal CIDR cover of [start, end] (same version, start<=end). */
export function rangeToCidrs113(version: 4 | 6, start: bigint, end: bigint): Cidr113[] {
  const bits = bitsOf113(version);
  const out: Cidr113[] = [];
  let cur = start;
  while (cur <= end) {
    // Largest block aligned at cur that still fits in the range.
    let maxSize = cur === 0n ? 1n << BigInt(bits) : cur & (-cur);
    const remaining = end - cur + 1n;
    while (maxSize > remaining) maxSize >>= 1n;
    let hostBits = 0;
    while ((1n << BigInt(hostBits)) < maxSize) hostBits++;
    out.push({ version, base: cur, prefix: bits - hostBits, hostBitsSet: false });
    cur += maxSize;
  }
  return out;
}

/** Merge overlapping/adjacent CIDRs into the minimal cover. */
export function mergeCidrs113(cidrs: Cidr113[]): Cidr113[] {
  if (!cidrs.length) return [];
  const version = cidrs[0]!.version;
  const intervals = cidrs
    .map((c) => [c.base, cidrEnd113(c)] as const)
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : 1));
  const merged: [bigint, bigint][] = [];
  for (const [s, e] of intervals) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1] + 1n) { if (e > last[1]) last[1] = e; }
    else merged.push([s, e]);
  }
  return merged.flatMap(([s, e]) => rangeToCidrs113(version, s, e));
}

const SPEC113: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation"],
  address: ["address", "ip", "host", "addr"],
  network: ["network", "cidr", "subnet", "net"],
  prefix: ["prefix", "prefixLength", "maskBits", "cidrPrefix"],
  netmask: ["netmask", "mask", "subnetMask"],
  a: ["a", "first", "start", "from"],
  b: ["b", "second", "end", "to"],
  newPrefix: ["newPrefix", "new_prefix", "toPrefix", "splitPrefix"],
  count: ["count", "parts", "subnets", "into"],
  networks: ["networks", "list", "cidrs", "nets"],
};
const OP113: Record<string, string> = {
  info: "info", describe: "info", query: "info", "信息": "info", "查询": "info", "子网": "info",
  contains: "contains", contain: "contains", includes: "contains", "包含": "contains", "在不在": "contains",
  overlap: "overlap", overlaps: "overlap", "重叠": "overlap", "冲突": "overlap",
  split: "split", divide: "split", "划分": "split", "拆分": "split", "切分": "split",
  range: "range", "范围": "range", "区间": "range",
  merge: "merge", summarize: "merge", aggregate: "merge", "合并": "merge", "汇总": "merge", "聚合": "merge",
};

export function registerCapability113Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const ipCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC113, "ip_calc");
    const field = (name: string): unknown => toolSpecField(a, SPEC113, name, "ip_calc", "json");
    const parse = (name: string, required: boolean): Ip113 | undefined => {
      const v = field(name);
      if (v === undefined) {
        if (required) bad(`ip_calc needs ${name}: an IPv4/IPv6 address or CIDR, e.g. "192.168.1.0/24" — nothing was done`);
        return undefined;
      }
      if (typeof v !== "string") bad(`${name} must be an address string like "192.168.1.10/24", got ${Array.isArray(v) ? "an array" : typeof v}`);
      try { return parseIp113(v as string); }
      catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
    };
    const { intField } = toolOptFields(field);

    const opRaw = field("op");
    const op = opRaw === undefined ? "info"
      : typeof opRaw === "string" ? OP113[opRaw.trim()] ?? OP113[opRaw.trim().toLowerCase()] : undefined;
    if (!op) bad(`op must be info, contains, overlap, split, range, or merge, got "${String(opRaw).slice(0, 40)}"`);

    // Prefix from the prefix field and/or a dotted IPv4 netmask; the
    // two must agree when both are sent.
    const prefixField = intField("prefix");
    let netmaskPrefix: number | undefined;
    const netmaskRaw = field("netmask");
    if (netmaskRaw !== undefined) {
      if (typeof netmaskRaw !== "string" || netmaskRaw.includes(":"))
        bad("netmask must be a dotted IPv4 mask like \"255.255.255.0\" (IPv6 uses a /prefix instead)");
      let mv: bigint;
      try { mv = parseIpv4Value113((netmaskRaw as string).trim()); }
      catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
      const inv = (~mv) & 0xffffffffn;
      if ((inv & (inv + 1n)) !== 0n)
        bad(`netmask "${netmaskRaw}" is not contiguous (ones then zeros) — a subnet mask like 255.255.255.0 has no holes; nothing was done`);
      netmaskPrefix = mv.toString(2).split("1").length - 1;
    }
    if (prefixField !== undefined && netmaskPrefix !== undefined && prefixField !== netmaskPrefix)
      bad(`prefix /${prefixField} and netmask ${String(netmaskRaw)} (/${netmaskPrefix}) disagree — send one; nothing was done`);
    const givenPrefix = prefixField ?? netmaskPrefix;
    const withGivenPrefix = (ip: Ip113, name: string): Ip113 => {
      if (givenPrefix === undefined) return ip;
      if (givenPrefix > bitsOf113(ip.version))
        bad(`prefix /${givenPrefix} is too long for IPv${ip.version} (max /${bitsOf113(ip.version)})`);
      if (netmaskPrefix !== undefined && ip.version === 6)
        bad("a dotted netmask only applies to IPv4 — for IPv6 send prefix (e.g. 64) instead");
      if (ip.prefix !== undefined && ip.prefix !== givenPrefix)
        bad(`${name} already carries /${ip.prefix} but prefix /${givenPrefix} was also sent — send one; nothing was done`);
      return { ...ip, prefix: givenPrefix };
    };
    const sameVersion = (x: Ip113, y: Ip113, what: string): void => {
      if (x.version !== y.version)
        bad(`${what}: IPv${x.version} and IPv${y.version} cannot be compared in one call — send two IPv${x.version} or two IPv${y.version} values; nothing was done`);
    };
    const hostNote = (c: Cidr113, original: string): string =>
      c.hostBitsSet ? `（注意：${original} 主机位非零，已按网络地址 ${cidrText113(c)} 计算）` : "";

    if (op === "info") {
      const raw = field("address") !== undefined ? parse("address", true)! : parse("network", true)!;
      const ip = withGivenPrefix(raw, "address");
      const addr = formatIp113(ip.version, ip.value);
      const lines = [`${addr}（IPv${ip.version}，${classify113(ip.version, ip.value)}）`];
      const details: Record<string, unknown> = {
        op, version: ip.version, address: addr, classification: classify113(ip.version, ip.value),
      };
      if (ip.version === 6) { lines.push(`展开：${expandIpv6_113(ip.value)}`); details.expanded = expandIpv6_113(ip.value); }
      if (ip.version === 4) {
        const bin = [24n, 16n, 8n, 0n].map((sh) => Number((ip.value >> sh) & 0xffn).toString(2).padStart(8, "0")).join(".");
        lines.push(`二进制：${bin}`); details.binary = bin;
      }
      if (ip.prefix === undefined) {
        lines.push("未给前缀：只判类型。给 /24（或 netmask 255.255.255.0）可算网络地址、可用范围与主机数——不默认猜 /24。");
        details.prefix = null;
      } else {
        const c = toCidr113(ip);
        const end = cidrEnd113(c);
        const size = cidrSize113(c);
        lines.push(`网段：${cidrText113(c)}${hostNote(c, addr)}，共 ${size.toString()} 个地址`);
        details.network = cidrText113(c); details.prefix = c.prefix;
        details.totalAddresses = size.toString();
        details.firstAddress = formatIp113(c.version, c.base);
        details.lastAddress = formatIp113(c.version, end);
        if (c.version === 4) {
          const mask = formatIp113(4, maskOf113(4, c.prefix));
          const wild = formatIp113(4, (~maskOf113(4, c.prefix)) & 0xffffffffn);
          lines.push(`子网掩码：${mask}，反掩码（wildcard）：${wild}`);
          details.netmask = mask; details.wildcard = wild;
          if (c.prefix <= 30) {
            lines.push(`网络地址：${formatIp113(4, c.base)}，广播地址：${formatIp113(4, end)}`);
            lines.push(`可用主机：${formatIp113(4, c.base + 1n)} – ${formatIp113(4, end - 1n)}，共 ${(size - 2n).toString()} 个`);
            details.broadcast = formatIp113(4, end);
            details.firstUsable = formatIp113(4, c.base + 1n);
            details.lastUsable = formatIp113(4, end - 1n);
            details.usableHosts = (size - 2n).toString();
          } else if (c.prefix === 31) {
            lines.push(`点对点链路（RFC 3021）：${formatIp113(4, c.base)} 与 ${formatIp113(4, end)} 两个地址都可用，无网络/广播预留`);
            details.firstUsable = formatIp113(4, c.base);
            details.lastUsable = formatIp113(4, end);
            details.usableHosts = "2";
          } else {
            lines.push("单主机路由（/32）：就这一个地址");
            details.firstUsable = addr; details.lastUsable = addr; details.usableHosts = "1";
          }
        } else {
          lines.push(`首地址：${formatIp113(6, c.base)}，末地址：${formatIp113(6, end)}（IPv6 无广播地址）`);
          if (c.prefix === 128) lines.push("单主机路由（/128）：就这一个地址");
          if (c.prefix === 127) lines.push("点对点链路（RFC 6164 常用 /127）：两个地址都可用");
          details.usableHosts = size.toString();
        }
        details.isNetworkAddress = !c.hostBitsSet;
      }
      return { text: lines.join("\n"), details };
    }

    if (op === "contains") {
      const netRaw = parse("network", true)!;
      const addrRaw = parse("address", true)!;
      sameVersion(netRaw, addrRaw, "contains");
      const net = toCidr113(withGivenPrefix(netRaw, "network"), bitsOf113(netRaw.version));
      const inner = toCidr113(addrRaw);
      const inside = inner.base >= net.base && cidrEnd113(inner) <= cidrEnd113(net);
      const what = addrRaw.prefix === undefined
        ? formatIp113(addrRaw.version, addrRaw.value) : cidrText113(inner);
      return {
        text: `${what} ${inside ? "在" : "不在"} ${cidrText113(net)} 内${hostNote(net, formatIp113(netRaw.version, netRaw.value))}（网段范围 ${formatIp113(net.version, net.base)} – ${formatIp113(net.version, cidrEnd113(net))}）`,
        details: { op, network: cidrText113(net), address: what, contains: inside },
      };
    }

    if (op === "overlap") {
      const aRaw = parse("a", true)!;
      const bRaw = parse("b", true)!;
      sameVersion(aRaw, bRaw, "overlap");
      const ca = toCidr113(aRaw), cb = toCidr113(bRaw);
      const aInB = ca.base >= cb.base && cidrEnd113(ca) <= cidrEnd113(cb);
      const bInA = cb.base >= ca.base && cidrEnd113(cb) <= cidrEnd113(ca);
      const relation = aInB && bInA ? "equal" : bInA ? "a_contains_b" : aInB ? "b_contains_a" : "disjoint";
      const text = relation === "equal" ? `${cidrText113(ca)} 与 ${cidrText113(cb)} 是同一网段`
        : relation === "a_contains_b" ? `${cidrText113(ca)} 包含 ${cidrText113(cb)}（重叠）`
        : relation === "b_contains_a" ? `${cidrText113(cb)} 包含 ${cidrText113(ca)}（重叠）`
        : `${cidrText113(ca)} 与 ${cidrText113(cb)} 不重叠（CIDR 网段只会嵌套或分离，不会部分交叉）`;
      return {
        text: text + hostNote(ca, formatIp113(aRaw.version, aRaw.value)) + hostNote(cb, formatIp113(bRaw.version, bRaw.value)),
        details: { op, a: cidrText113(ca), b: cidrText113(cb), overlap: relation !== "disjoint", relation },
      };
    }

    if (op === "split") {
      const netRaw = field("network") !== undefined ? parse("network", true)! : parse("address", true)!;
      const net = toCidr113(withGivenPrefix(netRaw, "network"));
      if (netRaw.prefix === undefined && givenPrefix === undefined)
        bad(`split needs a prefix on the network, e.g. "${formatIp113(net.version, net.base)}/24" — nothing was done`);
      const bits = bitsOf113(net.version);
      const newPrefixField = intField("newPrefix");
      const countField = intField("count");
      if (newPrefixField !== undefined && countField !== undefined)
        bad("send newPrefix (target prefix length) or count (how many subnets), not both — nothing was done");
      let newPrefix: number;
      let roundedNote = "";
      if (newPrefixField !== undefined) {
        newPrefix = newPrefixField;
        if (newPrefix <= net.prefix)
          bad(`newPrefix /${newPrefix} must be longer than the network's /${net.prefix} to split it (equal = no split, shorter = a bigger network)`);
        if (newPrefix > bits) bad(`newPrefix /${newPrefix} is too long for IPv${net.version} (max /${bits})`);
      } else if (countField !== undefined) {
        if (countField < 2) bad("count must be at least 2 (splitting into 1 is the network itself)");
        let add = 0;
        while ((1n << BigInt(add)) < BigInt(countField)) add++;
        newPrefix = net.prefix + add;
        if (newPrefix > bits)
          bad(`cannot split ${cidrText113(net)} into ${countField} subnets — it only has ${cidrSize113(net).toString()} addresses`);
        if ((1n << BigInt(add)) !== BigInt(countField))
          roundedNote = `（${countField} 不是 2 的幂，按 ${(1n << BigInt(add)).toString()} 个等分子网划分）`;
      } else {
        return bad("split needs newPrefix (e.g. 26 to cut a /24 into /26s) or count (e.g. 4 subnets) — nothing was done");
      }
      const total = 1n << BigInt(newPrefix - net.prefix);
      const each = 1n << BigInt(bits - newPrefix);
      const show = total > BigInt(MAX_SPLIT_OUT113) ? MAX_SPLIT_OUT113 : Number(total);
      const subnets: string[] = [];
      for (let i = 0; i < show; i++)
        subnets.push(cidrText113({ version: net.version, base: net.base + BigInt(i) * each, prefix: newPrefix, hostBitsSet: false }));
      const truncNote = total > BigInt(show)
        ? `\n只列前 ${show} 个，共 ${total.toString()} 个子网（未静默截断：总数在此明说，可缩小范围再查）` : "";
      return {
        text: `${cidrText113(net)}${hostNote(net, formatIp113(netRaw.version, netRaw.value))} 划分为 ${total.toString()} 个 /${newPrefix} 子网${roundedNote}，每个 ${each.toString()} 个地址：\n${subnets.join("\n")}${truncNote}`,
        details: { op, network: cidrText113(net), newPrefix, totalSubnets: total.toString(), addressesEach: each.toString(), subnets, truncated: total > BigInt(show) },
      };
    }

    if (op === "range") {
      const aRaw = parse("a", true)!;
      const bRaw = parse("b", true)!;
      sameVersion(aRaw, bRaw, "range");
      if (aRaw.prefix !== undefined || bRaw.prefix !== undefined)
        bad("range takes two plain addresses (start and end), not CIDRs — drop the /prefix, or use op=merge for a CIDR list");
      if (aRaw.value > bRaw.value)
        bad(`range start ${formatIp113(aRaw.version, aRaw.value)} is after end ${formatIp113(bRaw.version, bRaw.value)} — swap them; nothing was done`);
      const cidrs = rangeToCidrs113(aRaw.version, aRaw.value, bRaw.value);
      const total = bRaw.value - aRaw.value + 1n;
      return {
        text: `${formatIp113(aRaw.version, aRaw.value)} – ${formatIp113(bRaw.version, bRaw.value)}（共 ${total.toString()} 个地址）最少 ${cidrs.length} 个 CIDR 覆盖：\n${cidrs.map(cidrText113).join("\n")}`,
        details: { op, start: formatIp113(aRaw.version, aRaw.value), end: formatIp113(bRaw.version, bRaw.value), totalAddresses: total.toString(), cidrs: cidrs.map(cidrText113) },
      };
    }

    // merge
    const listRaw = field("networks");
    if (listRaw === undefined)
      bad("merge needs networks: an array of CIDRs, e.g. [\"10.0.0.0/25\",\"10.0.0.128/25\"] — nothing was done");
    const items = typeof listRaw === "string"
      ? listRaw.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean)
      : Array.isArray(listRaw) ? listRaw : bad("networks must be an array of CIDR strings (or one comma/space separated string)");
    if (!(items as unknown[]).length) bad("networks is empty — send at least one CIDR");
    if ((items as unknown[]).length > MAX_MERGE_IN113)
      bad(`networks has ${(items as unknown[]).length} entries — cap is ${MAX_MERGE_IN113} per call; split the list`);
    const parsed: Ip113[] = (items as unknown[]).map((x, i) => {
      if (typeof x !== "string") bad(`networks[${i}] must be a CIDR string like "10.0.0.0/24"`);
      try { return parseIp113(x as string); }
      catch (e) { return bad(`networks[${i}]: ${e instanceof Error ? e.message : String(e)}`); }
    });
    const version = parsed[0]!.version;
    if (parsed.some((p) => p.version !== version))
      bad("networks mixes IPv4 and IPv6 — merge one family per call; nothing was done");
    const cidrsIn = parsed.map((p) => toCidr113(p));
    const normalised = cidrsIn.filter((c) => c.hostBitsSet).length;
    const merged = mergeCidrs113(cidrsIn);
    const total = merged.reduce((sum, c) => sum + cidrSize113(c), 0n);
    const notes = normalised ? `（其中 ${normalised} 条主机位非零，已按网络地址计算）` : "";
    return {
      text: `${cidrsIn.length} 条网段${notes}合并为最少 ${merged.length} 条（共 ${total.toString()} 个地址）：\n${merged.map(cidrText113).join("\n")}`,
      details: { op, inputCount: cidrsIn.length, normalised, cidrs: merged.map(cidrText113), totalAddresses: total.toString() },
    };
  };

  registry.register({
    name: "ip_calc",
    description: "Deterministic IPv4/IPv6 subnet math — never compute network addresses, host counts or CIDR splits in your head （子网划分 网段 CIDR 网络地址 广播地址 可用主机 子网掩码）. op=info (default) address like \"192.168.1.10/24\" or \"2001:db8::1/64\" (+netmask \"255.255.255.0\" for IPv4) -> classification (private/public/loopback/CGNAT/link-local/documentation…), network, broadcast (IPv4; /31 point-to-point and IPv6 have none, stated), usable range and exact address count. op=contains network+address -> is it inside. op=overlap a+b -> nested or disjoint. op=split network + newPrefix or count -> subnet list (cap 256 shown, exact total stated). op=range a+b (start/end addresses) -> minimal CIDR cover. op=merge networks [CIDRs] -> minimal merged list. Strict parsing: leading-zero octets (010) and IPv6 zone ids (%eth0) refuse instead of guessing; hostnames are never resolved (no network).",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC113).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "info (default), contains, overlap, split, range, or merge",
            address: "IPv4/IPv6 address, optionally with /prefix, e.g. \"192.168.1.10/24\"",
            network: "CIDR network, e.g. \"10.0.0.0/8\" (contains/split/info)",
            prefix: "prefix length as a number, e.g. 24 (alternative to /24 in the address)",
            netmask: "dotted IPv4 netmask, e.g. \"255.255.255.0\"",
            a: "first CIDR/address (overlap/range)",
            b: "second CIDR/address (overlap/range)",
            newPrefix: "split target prefix length, e.g. 26",
            count: "split into this many subnets (rounded up to a power of two, stated)",
            networks: "array of CIDR strings to merge, e.g. [\"10.0.0.0/25\",\"10.0.0.128/25\"]",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, ipCalc);
}
