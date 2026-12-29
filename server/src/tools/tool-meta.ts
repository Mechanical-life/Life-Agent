// 工具注册表元数据类型叶（D27 自 tools/registry-meta.ts 逐字迁出）：
// ToolMeta 簇（ToolCategory/ToolDeclaredAvailability/ToolAvailability/
// ToolCostClass/ToolSurface/ToolMeta）零依赖纯类型，ToolDef.meta
// （tools/types.ts）与注册表元数据面（registry-meta 的行表/校验/
// 可用性派生/目录组装）共用。独立成叶使 types 不再 type-import
// registry-meta（四对 2 环之一，断后剩三对；反向 registry-meta→types
// 的 ToolDef 边保留）；registry-meta 仍 re-export 六名，导出面不变，
// 存量消费者（tools/index、tool-probe）零改。availability 诚实口径
// （静态行不许 ready/configured）与 surface 口径随块迁移，未改一字。

export type ToolCategory = "code" | "text" | "media_read" | "generate" | "system";

/** Static (declared) availability. ready/configured are probe-only. */
export type ToolDeclaredAvailability = "needs_probe" | "needs_config" | "experimental";

/** Effective availability after an optional runtime probe. */
export type ToolAvailability =
  | ToolDeclaredAvailability
  | "unknown"
  | "configured"
  | "ready"
  | "not_connected";

export type ToolCostClass = "free" | "metered" | "byok" | "unknown";

/** registry = a real ToolRegistry entry; loop_synthetic = face-only
 * meta tool injected by the agent loop (tool_search etc.), never
 * claimable as a registered tool. */
export type ToolSurface = "registry" | "loop_synthetic";

export interface ToolMeta {
  category: ToolCategory;
  /** e.g. code.git / text.write / media.video / generate.doc / system.memory */
  subcategory: string;
  tags: readonly string[];
  inputFormats: readonly string[];
  outputFormats: readonly string[];
  costClass: ToolCostClass;
  availability: ToolDeclaredAvailability;
  surface: ToolSurface;
}
