// 供应商 logo 资产面（T-40 数据面；Bot 默认头像跟所用供应商走）：
//   - 目录内供应商：站点来源域取目录事实——consoleUrl 的 origin，
//     回落 baseUrl 的 origin；回环地址（本机 Ollama）没有公网站点，
//     不入抓取路径。
//   - 自定义中转站（目录外）：按其配置 baseUrl 的 origin 抓站点
//     favicon/logo，与目录家走同一条抓取与消毒路径。
//   - 消毒纪律：只收栅格图（png/jpg/webp/ico，按魔数定型，永不信
//     扩展名与 Content-Type）；SVG 一律拒收（可藏脚本，消毒成本与
//     风险不划算）；单图上限 256KB，超限拒收。
//   - 缓存：落 <cacheDir>/provider-logos/<key>.<ext>；命中缓存不
//     发网。抓取时机在装配/配置面（添加供应商、测试连接时），本层
//     只提供机制，不自己决定何时跑。
//   - 失败不阻塞：抓不到、断网、形状不合格一律回 missing，调用方
//     走 BotWork 自家 logo 兜底（runtime/avatars.resolveAvatarChain），
//     永不抛错堵住配置流。
// fetch 经注入以便测试与装配替换；本层不做 HTTP 暴露——G1 供应商
// 面落地时接线（目录页状态、配置页测试连接顺带 ensure）。

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getProviderCatalogEntry } from "./catalog-data.js";
import { sniffImageExt } from "../runtime/avatars.js";

export const PROVIDER_LOGO_MAX_BYTES = 256 * 1024;

const LOGO_EXTS = ["ico", "png", "jpg", "webp"] as const;
export type LogoExt = (typeof LOGO_EXTS)[number];

const CANDIDATE_PATHS = ["/favicon.ico", "/apple-touch-icon.png", "/favicon.png"] as const;

export type LogoFetch = (
  url: string,
) => Promise<{ ok: boolean; status: number; bytes: Uint8Array }>;

/** 魔数定型：栅格四型。SVG/其它一律 null（拒收）。 */
export function sniffLogoExt(buf: Uint8Array | null | undefined): LogoExt | null {
  if (!buf || buf.length < 4) return null;
  // ICO：00 00 01 00（图标）/ 00 00 02 00（光标，同容器）。
  if (buf[0] === 0x00 && buf[1] === 0x00 && (buf[2] === 0x01 || buf[2] === 0x02) && buf[3] === 0x00) {
    return "ico";
  }
  return sniffImageExt(buf);
}

/** 消毒：上限＋魔数。合格回扩展名，不合格回 null。 */
export function sanitizeLogo(bytes: Uint8Array | null | undefined): LogoExt | null {
  if (!bytes || bytes.length === 0 || bytes.length > PROVIDER_LOGO_MAX_BYTES) return null;
  return sniffLogoExt(bytes);
}

function originOf(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/** 目录供应商的站点 origin（console 优先、baseUrl 回落）；无站点回 null。 */
export function providerSiteOrigin(providerId: string): string | null {
  const entry = getProviderCatalogEntry(providerId);
  if (!entry) return null;
  return originOf(entry.consoleUrl) ?? originOf(entry.baseUrl);
}

/** 缓存键：目录家用 id 本身；目录外按站点 host 的哈希（host 可含端口）。 */
export function logoKeyForProvider(providerId: string): string {
  return providerId.replace(/[^a-z0-9-]/gi, "").toLowerCase() || "unknown";
}

export function logoKeyForBaseUrl(baseUrl: string): string {
  let host = "unknown";
  try {
    host = new URL(baseUrl).host;
  } catch {
    /* 保持 unknown */
  }
  return `relay-${createHash("sha256").update(host).digest("hex").slice(0, 16)}`;
}

export type ProviderLogoResult =
  | { status: "ready"; key: string; ext: LogoExt; file: string; via: "cache" | "fetch" }
  | { status: "missing"; reason: string };

export interface ProviderLogoStore {
  /** 命中缓存回路径，不发网。 */
  cached(providerIdOrKey: string): { ext: LogoExt; file: string } | null;
  /** 缓存优先、否则抓取＋消毒＋落缓存；永不抛错。 */
  ensure(input: { providerId?: string; baseUrl?: string }): Promise<ProviderLogoResult>;
}

export function createProviderLogoStore(options: {
  cacheDir: string;
  fetch: LogoFetch;
}): ProviderLogoStore {
  const dir = join(options.cacheDir, "provider-logos");

  const cached = (key: string): { ext: LogoExt; file: string } | null => {
    for (const ext of LOGO_EXTS) {
      const file = join(dir, `${key}.${ext}`);
      if (existsSync(file)) return { ext, file };
    }
    return null;
  };

  return {
    cached,
    async ensure(input) {
      let key: string;
      let origin: string | null;
      if (input.providerId) {
        key = logoKeyForProvider(input.providerId);
        origin = providerSiteOrigin(input.providerId);
      } else if (input.baseUrl) {
        key = logoKeyForBaseUrl(input.baseUrl);
        origin = originOf(input.baseUrl);
      } else {
        return { status: "missing", reason: "no-provider-identity" };
      }
      const hit = cached(key);
      if (hit) return { status: "ready", key, ext: hit.ext, file: hit.file, via: "cache" };
      if (!origin) return { status: "missing", reason: "no-site-origin" };
      for (const path of CANDIDATE_PATHS) {
        try {
          const res = await options.fetch(`${origin}${path}`);
          if (!res.ok) continue;
          const ext = sanitizeLogo(res.bytes);
          if (!ext) continue;
          mkdirSync(dir, { recursive: true });
          const file = join(dir, `${key}.${ext}`);
          writeFileSync(file, res.bytes);
          return { status: "ready", key, ext, file, via: "fetch" };
        } catch {
          /* 单个候选失败不中断：继续下一个候选 */
        }
      }
      return { status: "missing", reason: "fetch-exhausted" };
    },
  };
}
