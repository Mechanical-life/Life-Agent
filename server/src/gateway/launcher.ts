// 薄 launcher 契约（吸收 FCC「每 harness 一个薄 launcher」设计，独立实现）：
// 接入差异收敛在 launcher 声明里——它只声明「哪个门、哪家厂商、声称的
// 上游端点」，网关本体保持协议中立。上游声明必须过允许清单校验，
// 这是 SSRF 面的闸门（威胁面 T-2-02）：精确主机名匹配、禁 userinfo、
// 云厂商强制 https、私有/回环/链路本地地址一律拒绝（Ollama 本地轨除外
// 且必须显式 local）。
import { AccessError } from "../access/types.js";
import { VENDOR_SPECS } from "../access/vendors.js";

export type DoorKind = "anthropic" | "openai-chat" | "openai-responses";

export interface LauncherDeclaration {
  id: string;
  door: DoorKind;
  vendor: string;
  /** 声称的上游端点（将由网关校验后用作该接入方的 base）。 */
  upstreamBaseUrl: string;
}

export interface UpstreamVerdict {
  ok: boolean;
  reason?: string;
  /** 归一化后的 base（去尾斜杠）。 */
  normalized?: string;
}

const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "::1" || host === "[::1]") return true;
  if (!IPV4_PATTERN.test(host)) return false;
  const parts = host.split(".").map(Number);
  const [a, b] = parts as [number, number, number, number];
  if (a === 10 || a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true; // 链路本地（含云元数据）
  if (a === 0) return true;
  return false;
}

/**
 * 上游地址校验（纯函数）：extraAllowedHosts 为管理员显式加白名单
 * （自托管形态），不在其中且非官方端点的地址一律拒绝。
 */
export function validateUpstream(
  vendor: string,
  urlString: string,
  extraAllowedHosts: readonly string[] = [],
): UpstreamVerdict {
  const spec = VENDOR_SPECS[vendor];
  if (!spec) return { ok: false, reason: `unknown vendor "${vendor}"` };
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return { ok: false, reason: "unparsable URL" };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "URL userinfo is forbidden" };
  }
  const host = url.hostname.toLowerCase();
  const isLocalHost = isPrivateOrLocalHost(host);
  if (spec.local) {
    // 本地轨：只许回环，明文 http 可（本机面）。
    if (!isLocalHost) return { ok: false, reason: "local vendor requires a loopback host" };
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: false, reason: "unsupported protocol" };
    }
  } else {
    if (url.protocol !== "https:") {
      return { ok: false, reason: "cloud vendors require https" };
    }
    if (isLocalHost) {
      return { ok: false, reason: "private/loopback/link-local hosts are forbidden for cloud vendors" };
    }
    const allowed = new Set([...spec.officialHosts, ...extraAllowedHosts.map((h) => h.toLowerCase())]);
    // 精确主机名匹配：后缀伪装（api.deepseek.com.evil.com）在此落败。
    if (!allowed.has(host)) {
      return { ok: false, reason: `host "${host}" is not on the allowlist for ${vendor}` };
    }
  }
  const normalized = urlString.replace(/\/+$/, "");
  return { ok: true, normalized };
}

export class LauncherRegistry {
  private launchers = new Map<string, LauncherDeclaration & { baseUrl: string }>();
  private readonly extraAllowedHosts: readonly string[];

  constructor(extraAllowedHosts: readonly string[] = []) {
    this.extraAllowedHosts = extraAllowedHosts;
  }

  /** 注册一个 launcher：上游声明不过校验即抛错（fail-closed，不留半注册）。 */
  register(declaration: LauncherDeclaration): void {
    const verdict = validateUpstream(declaration.vendor, declaration.upstreamBaseUrl, this.extraAllowedHosts);
    if (!verdict.ok) {
      throw new AccessError(
        "launcher-upstream-denied",
        `launcher "${declaration.id}": upstream denied: ${verdict.reason ?? "invalid"}`,
      );
    }
    this.launchers.set(declaration.id, { ...declaration, baseUrl: verdict.normalized! });
  }

  get(id: string): (LauncherDeclaration & { baseUrl: string }) | undefined {
    return this.launchers.get(id);
  }

  list(): (LauncherDeclaration & { baseUrl: string })[] {
    return [...this.launchers.values()];
  }
}
