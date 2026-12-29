// 能力槽位指派＋功能模型路由（SA 迁移批一，M-11）：条 135 口径——
// 聊天之外的功能（生图/视频/语音/OCR/向量/搜索）逐槽位指派到某个
// 供应商的某个模型；指派值必须落在该供应商的模型清单内，清单外
// 的值在单一关口（sanitizeSlotAssignments）被丢弃，脏指派存不进来。
// FunctionalRouter 是解析面：给定槽位＋全局指派表，解析出
// {providerId, model, baseUrl, nativeVendor?}；未指派返回
// undefined（调用方据此明示「未指派」，不许静默回落聊天模型——
// 功能槽位与聊天模型是两回事，SA 口径如此，框架沿之）。

import { getProviderCatalogEntry } from "./catalog-data.js";

/** 非聊天能力槽位（与 SA CAP_KEYS 同口径）。 */
export const CAPABILITY_SLOTS = ["image", "video", "voice", "ocr", "embed", "search"] as const;
export type CapabilitySlot = (typeof CAPABILITY_SLOTS)[number];

/** 一个供应商的槽位指派：槽位→模型 id（须在该供应商模型清单内）；缺席＝未指派。 */
export type SlotAssignments = Partial<Record<CapabilitySlot, string>>;

/** 全局指派表：providerId → 该供应商的槽位指派。 */
export type SlotAssignmentTable = Readonly<Record<string, SlotAssignments>>;

/**
 * 指派消毒（SA sanitizeCaps 的框架形态）：非对象输入返回 null
 * （调用方据此区分「未提供」）；每个槽位只保留「非空且在模型
 * 清单内」的值，其余一律置空丢弃。返回全槽位形状（空串＝未指派），
 * 存储侧据此落盘，不存半消毒数据。
 */
export function sanitizeSlotAssignments(
  caps: unknown,
  models: readonly string[],
): Record<CapabilitySlot, string> | null {
  if (!caps || typeof caps !== "object" || Array.isArray(caps)) return null;
  const known = new Set(models.map((m) => String(m)));
  const record = caps as Record<string, unknown>;
  const out = {} as Record<CapabilitySlot, string>;
  for (const slot of CAPABILITY_SLOTS) {
    const raw = typeof record[slot] === "string" ? (record[slot] as string).trim() : "";
    out[slot] = raw && known.has(raw) ? raw : "";
  }
  return out;
}

export interface SlotResolution {
  slot: CapabilitySlot;
  providerId: string;
  model: string;
  baseUrl: string;
  nativeVendor?: string;
}

/**
 * 槽位端点学习（E-02）：实例自填的 baseUrl 优先于目录值——用户给某家
 * 配了自建/中转端点（实例 baseUrl）时期望功能槽位也走该端点，而不是
 * 恒走目录官方地址。取值序：默认实例自填 → 恰一个实例自填时用它 →
 * 目录值。多个实例自填且无默认实例时不猜（回目录值，避免把 A 实例
 * 的端点配给 B 实例的模型）。
 */
export function pickInstanceBaseUrl(
  catalogBaseUrl: string,
  instances: readonly { baseUrl?: string; isDefault?: boolean }[],
): string {
  const withUrl = instances.filter((i) => typeof i.baseUrl === "string" && i.baseUrl.trim() !== "");
  const def = withUrl.find((i) => i.isDefault);
  // loopcont27: 返回归一值（trim+剥尾随斜杠），与实例端点口径一致，
  // 防槽位拼址双斜杠/带空格 URL。
  if (def) return def.baseUrl!.trim().replace(/\/+$/, "");
  if (withUrl.length === 1) return withUrl[0]!.baseUrl!.trim().replace(/\/+$/, "");
  return catalogBaseUrl.trim().replace(/\/+$/, "");
}

/** 功能模型路由：按槽位在指派表里找第一个有效指派并解析端点。 */
export class FunctionalRouter {
  private readonly table: SlotAssignmentTable;
  private readonly baseUrlFor: ((providerId: string, catalogBaseUrl: string) => string) | undefined;

  constructor(
    table: SlotAssignmentTable,
    options?: { baseUrlFor?: (providerId: string, catalogBaseUrl: string) => string },
  ) {
    this.table = table;
    this.baseUrlFor = options?.baseUrlFor;
  }

  resolve(slot: CapabilitySlot): SlotResolution | undefined {
    for (const [providerId, assignments] of Object.entries(this.table)) {
      const model = assignments?.[slot];
      if (!model) continue;
      const entry = getProviderCatalogEntry(providerId);
      if (!entry) continue;
      // 指派若已不在目录种子清单内（供应商后来改了清单），装配侧
      // 应以 sanitize 后的表构造本路由；此处再验一道，脏值不解析。
      if (!entry.models.includes(model)) continue;
      return {
        slot,
        providerId,
        model,
        baseUrl: this.baseUrlFor ? this.baseUrlFor(providerId, entry.baseUrl) : entry.baseUrl,
        ...(entry.nativeVendor !== undefined ? { nativeVendor: entry.nativeVendor } : {}),
      };
    }
    return undefined;
  }

  /** 全部已指派槽位一览（设置面用）：槽位→解析结果，未指派缺席。 */
  resolveAll(): Partial<Record<CapabilitySlot, SlotResolution>> {
    const out: Partial<Record<CapabilitySlot, SlotResolution>> = {};
    for (const slot of CAPABILITY_SLOTS) {
      const resolution = this.resolve(slot);
      if (resolution) out[slot] = resolution;
    }
    return out;
  }
}
