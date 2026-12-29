// 头像机制（SA 迁移补迁批，M-44；源 SA src/avatars.js v0.14.2 条 44）：
// bot 与账号共用一套头像形状 { kind, value }：
//   kind 'image'  — value 是头像目录下的服务端文件名，上传时按
//                   魔数嗅探定型（永不信扩展名/声明 mime）；
//   kind 'preset' — value 是 AVATAR_PRESETS 之一，客户端渲染
//                   CSS 渐变，不落图；
//   kind 'letter' — value 是 AVATAR_COLORS 之一，客户端渲染
//                   实体首字母＋底色。
// 缺失或畸形一律归一到「按名字派生底色的字母头像」，所以任何
// 实体永远渲染得出东西；存量无头像字段的行读作 null（客户端
// 回落其默认面）。本层是纯逻辑＋唯一的文件删除路径，不做 HTTP。

import { unlinkSync } from "node:fs";
import { join } from "node:path";

export interface AvatarPreset {
  readonly id: string;
  readonly css: string;
}

export interface AvatarColor {
  readonly id: string;
  readonly css: string;
}

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  { id: "sunset", css: "radial-gradient(120% 120% at 20% 15%, #FF9F2E 0%, #B04FE0 48%, #2743A6 100%)" },
  { id: "lagoon", css: "linear-gradient(135deg, #123B2F, #0FA87A)" },
  { id: "amber", css: "linear-gradient(135deg, #3A2A12, #E8A33D)" },
  { id: "ocean", css: "linear-gradient(135deg, #12283B, #3D7BE8)" },
  { id: "orchid", css: "linear-gradient(135deg, #2B1230, #E84D9B)" },
  { id: "brand", css: "linear-gradient(135deg, #6C5CE7, #00CEC9)" },
  { id: "slate", css: "linear-gradient(135deg, #23272E, #5A6672)" },
  { id: "ember", css: "linear-gradient(135deg, #3B1410, #E85D3D)" },
];

export const AVATAR_COLORS: readonly AvatarColor[] = [
  { id: "violet", css: "#6C5CE7" },
  { id: "teal", css: "#0FA87A" },
  { id: "amber", css: "#E8A33D" },
  { id: "blue", css: "#3D7BE8" },
  { id: "pink", css: "#E84D9B" },
  { id: "red", css: "#D64550" },
  { id: "gray", css: "#5A6672" },
  { id: "lime", css: "#7A9E2E" },
];

const presetIds = new Set(AVATAR_PRESETS.map((p) => p.id));
const colorIds = new Set(AVATAR_COLORS.map((c) => c.id));

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/**
 * 上传文件名由服务端铸造：av_ 前缀＋16 字节随机 hex＋嗅探出的
 * 扩展名。此模式是读取路径唯一接受的形状——用户可控路径永不
 * 到达文件系统。
 */
export const AVATAR_FILE_RE = /^av_[0-9a-f]{32}\.(png|jpg|webp)$/;

export type AvatarKind = "image" | "preset" | "letter";

export interface Avatar {
  kind: AvatarKind;
  value: string;
}

/** 按名字确定性派生底色：同一实体在任何面、任何设备上同色。 */
export function colorForName(name: string): string {
  const s = String(name || "?");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (AVATAR_COLORS[h % AVATAR_COLORS.length] as AvatarColor).id;
}

export function letterForName(name: string): Avatar {
  return { kind: "letter", value: colorForName(name) };
}

/**
 * 校验＋归一客户端给的头像对象。形状不可用返回 null——调用方
 * 决定那是 400（显式设置）还是静默回落（存量数据）。
 */
export function normalizeAvatar(raw: unknown): Avatar | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const kind = String(rec.kind || "");
  const value = String(rec.value || "");
  if (kind === "preset" && presetIds.has(value)) return { kind, value };
  if (kind === "letter" && colorIds.has(value)) return { kind, value };
  if (kind === "image" && AVATAR_FILE_RE.test(value)) return { kind, value };
  return null;
}

export function parseStoredAvatar(json: string | null | undefined): Avatar | null {
  if (!json) return null;
  try {
    return normalizeAvatar(JSON.parse(json));
  } catch {
    return null;
  }
}

/** 三种接受格式的魔数嗅探。声明 mime 与文件名从不参与判断。 */
export function sniffImageExt(buf: Uint8Array | null | undefined): "png" | "jpg" | "webp" | null {
  if (!buf || buf.length < 12) return null;
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  const head = Buffer.from(buf.subarray(0, 12)).toString("ascii");
  if (head.slice(0, 4) === "RIFF" && head.slice(8, 12) === "WEBP") return "webp";
  return null;
}

export const AVATAR_MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

/**
 * 图片头像文件的唯一删除路径（SA v0.21.0 审计 F-12/F-26）：先经
 * normalizeAvatar＋AVATAR_FILE_RE 再校验，存量值永远变不成路径
 * 穿越；preset/letter（无文件）是 no-op。尽力而为：只有真的
 * unlink 成功才返回 true。调用方：bot 删除、账号删除、换图路径。
 */
export function deleteAvatarImageFile(dataDir: string, avatar: unknown): boolean {
  const av = normalizeAvatar(avatar);
  if (!av || av.kind !== "image" || !dataDir) return false;
  try {
    unlinkSync(join(dataDir, "avatars", av.value));
    return true;
  } catch {
    return false;
  }
}

/* —— T-40 默认头像解析链（渲染期描述，不是存储形状） ——
 * 用户 2026-11-11 21:09/21:10 定：Bot 默认头像＝所用模型供应商的
 * logo（随线路变）；优先级钉死：用户自定义 ＞ 供应商 logo ＞
 * BotWork 自家 logo 兜底。字母/预设只在用户主动选时出现——即它们
 * 只能经「自定义」这一层进来，永不充当默认。本函数只做裁决：
 * 供应商 logo 是否可用由调用方按资产面（access/provider-logo）
 * 的结果传入，本层不发网、不读盘。 */

export type ResolvedAvatar =
  | { source: "custom"; avatar: Avatar }
  | { source: "provider"; providerId: string }
  | { source: "house" };

export function resolveAvatarChain(input: {
  /** 存储形状的自定义头像（normalizeAvatar 不认＝没设）。 */
  custom?: unknown;
  /** 当前线路的供应商 id（目录 id 或 custom 的标识）。 */
  providerId?: string | null;
  /** 该供应商的 logo 资产当前是否拿得到（缓存/抓取结果）。 */
  providerLogoAvailable?: boolean;
}): ResolvedAvatar {
  const custom = normalizeAvatar(input.custom);
  if (custom) return { source: "custom", avatar: custom };
  if (input.providerId && input.providerLogoAvailable) {
    return { source: "provider", providerId: input.providerId };
  }
  return { source: "house" };
}
