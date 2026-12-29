// 视觉路由决策（框架打磨·视觉面多模型辅助批，2026-11-21）：按
// 「档案偏好 × 主模型视觉能力 × 视觉证据桥就绪」三事实，为带图 run
// 决定生效的图片输入模式。设计正本：vision-routing-design-2026-11-21。
//
// 纪律：
// - 纯函数、无 IO：事实由装配侧（server-main 的 resolver 闭包）现查
//   现喂——档案走 resolveBotProfileWithPackageDefaults、能力查与网关
//   同一实例的 CapabilityRegistry、桥就绪走 visionService.status()。
// - mention-only 是用户的显式终局选择，先行短路、永不被策略覆盖
//   （短路只辖档案偏好；run 显式 mode 根本不进本函数，见循环接缝）。
// - 主模型被注册表明确登记为 unsupported 时，图片永不 inline 直发
//   盲模型：桥就绪→vision-first 取证；桥未就绪→mention-only。
// - both 偏好在盲主模型下折叠为 vision-first 是有意为之：both 的
//   语义是「证据＋原图」，原图既不能发，生效形态即 vision-first；
//   决策事件恒带 profileMode，审计可分辨折叠与原样。
// - 能力 unknown（含注册表 partial 归一）时不猜：偏好原样执行，
//   vision-first 的桥失败由循环既有降级接住。
import type { ImageInputMode } from "../access/types.js";

/** 注册表 lookup 的 state 映射：supported/unsupported 直取，其余
 * （partial/unknown/缺失/过期）一律归 unknown——路由只认三态知识。 */
export type VisionCapability = "supported" | "unsupported" | "unknown";

export type VisionRouteReason =
  | "profile-mention-only"
  | "main-blind-assisted"
  | "main-blind-no-bridge"
  | "profile-mode"
  | "bridge-missing-main-sees"
  | "bridge-missing-both-to-inline"
  | "capability-unknown-profile";

export interface VisionRouteInput {
  /** 档案偏好（bot 档案 route.imageInputMode）。 */
  profileMode: ImageInputMode;
  /** 主模型 image-input 能力三态（映射口径见 VisionCapability）。 */
  capability: VisionCapability;
  /** 视觉证据桥就绪：image 或 ocr 槽位已指派。 */
  bridgeReady: boolean;
}

export interface VisionRouteDecision {
  /** 生效模式（循环首条 user 消息按此组装）。 */
  mode: ImageInputMode;
  reason: VisionRouteReason;
  /** 生效模式经视觉桥（vision-first/both）且与偏好不同、或由能力触发。 */
  assisted: boolean;
}

/**
 * resolver 回执（循环接缝形状）：决策＋决策所依据的事实快照——
 * 循环据此落 loop/vision-route 事件，payload 的 capability/
 * capabilityRaw/bridgeReady 均取自本回执，审计可复算决策。
 */
export interface VisionRouteResolution extends VisionRouteDecision {
  profileMode: ImageInputMode;
  capability: VisionCapability;
  /** 注册表 lookup 的原始 verdict.state（partial/unknown 原样保留，
   * 与映射后的 capability 对照可分辨「登记 partial」与「查无此项」）。 */
  capabilityRaw: string;
  bridgeReady: boolean;
}

/** 决策表穷举：4 偏好 × 3 能力 × 2 桥态（mention-only 先行短路）。 */
export function decideVisionRoute(input: VisionRouteInput): VisionRouteDecision {
  const { profileMode, capability, bridgeReady } = input;

  // 用户显式终局选择：任何能力/桥态下都不覆盖。
  if (profileMode === "mention-only") {
    return { mode: "mention-only", reason: "profile-mention-only", assisted: false };
  }

  // 主模型明确不能看图：永不 inline 直发——桥在则取证，桥不在则只提及。
  if (capability === "unsupported") {
    return bridgeReady
      ? { mode: "vision-first", reason: "main-blind-assisted", assisted: true }
      : { mode: "mention-only", reason: "main-blind-no-bridge", assisted: false };
  }

  // 能力未知：不猜，偏好原样（桥失败由循环既有降级接住）。
  if (capability === "unknown") {
    return { mode: profileMode, reason: "capability-unknown-profile", assisted: false };
  }

  // 主模型能看：偏好原样；偏好经桥而桥未就绪→回落 inline（不丢图），
  // both 与 vision-first 的回落理由分开记账（审计可分辨偏好来源）。
  switch (profileMode) {
    case "inline":
      return { mode: "inline", reason: "profile-mode", assisted: false };
    case "both":
      return bridgeReady
        ? { mode: "both", reason: "profile-mode", assisted: false }
        : { mode: "inline", reason: "bridge-missing-both-to-inline", assisted: false };
    case "vision-first":
      return bridgeReady
        ? { mode: "vision-first", reason: "profile-mode", assisted: false }
        : { mode: "inline", reason: "bridge-missing-main-sees", assisted: false };
  }
}
