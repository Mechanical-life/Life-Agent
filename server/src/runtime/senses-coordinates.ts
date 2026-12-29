// 五官·坐标共享口径（五官一期，2026-11-28）：全框架唯一的坐标
// 定义源。设计正本 senses-eye-mouth-design-2026-11-28 §2.5——眼的
// 工具面说 0–1000 归一化坐标；施工时与既有坐标消费面对表结论：
//
// - browser_act（浏览器动作工具）：按元素 ref／可见名定位，**不吃
//   坐标**——无口径可冲突；将来若加坐标形态，必须吃本模块的归一
//   化类型、在浏览器边界经 pointToPixels 换算。
// - 浏览器 viewer 指针面（protocol/server 的 RFB pointer →
//   BrowserManager.viewerPointer → CDP Input.dispatchMouseEvent）：
//   吃的是**视口像素**（帧缓冲宽高内的原始像素）——这是全框架既有
//   的唯一坐标消费面，其像素口径由本模块的 pointToPixels／
//   pixelsToPoint 一对换算函数与归一化口径对齐，换算只发生在该
//   边界，不许各面自算。
// - 设备通道工具：现行无任何吃坐标的工具（无 tap/swipe 坐标形
//   态）；将来新增同样必须吃归一化类型。
//
// 归一化定义：x 向右、y 向下，原点左上，0–1000（含端点），与画面
// 宽高无关。区域用左上＋右下两点（x0<x1、y0<y1），夹紧后退化为
// 空的区域视为非法。

/** 归一化点：x/y ∈ [0, 1000]。 */
export interface NormalizedPoint {
  x: number;
  y: number;
}

/** 归一化区域：左上 (x0,y0)＋右下 (x1,y1)，归一化口径同点。 */
export interface NormalizedRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 网格密度（每多少归一化单位一条线）：设计 §2.5 定版三档。 */
export const GRID_DENSITIES = [25, 50, 100] as const;
export type GridDensity = (typeof GRID_DENSITIES)[number];
export const DEFAULT_GRID_DENSITY: GridDensity = 50;

export const NORMALIZED_MAX = 1000;

function clampCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(NORMALIZED_MAX, Math.max(0, value));
}

/** 任意输入夹成合法归一化点（非数→0，越界夹边）。 */
export function clampNormalizedPoint(input: { x?: unknown; y?: unknown }): NormalizedPoint {
  return {
    x: clampCoord(typeof input.x === "number" ? input.x : Number.NaN),
    y: clampCoord(typeof input.y === "number" ? input.y : Number.NaN),
  };
}

/**
 * 任意输入夹成合法归一化区域；夹紧后宽或高为 0（退化）回
 * undefined——调用方据此响亮报错，不许拿退化区域硬裁。
 */
export function clampNormalizedRegion(input: {
  x0?: unknown;
  y0?: unknown;
  x1?: unknown;
  y1?: unknown;
}): NormalizedRegion | undefined {
  const num = (v: unknown): number => (typeof v === "number" ? v : Number.NaN);
  const x0 = clampCoord(num(input.x0));
  const y0 = clampCoord(num(input.y0));
  const x1 = clampCoord(num(input.x1));
  const y1 = clampCoord(num(input.y1));
  if (!(x1 > x0) || !(y1 > y0)) return undefined;
  return { x0, y0, x1, y1 };
}

/** 区域中心（几何粗算，推荐点击点的第一候选——不含任何语义）。 */
export function regionCenter(region: NormalizedRegion): NormalizedPoint {
  return { x: (region.x0 + region.x1) / 2, y: (region.y0 + region.y1) / 2 };
}

/** 归一化点 → 目标画面像素坐标（viewer/CDP 边界专用换算）。 */
export function pointToPixels(
  point: NormalizedPoint,
  width: number,
  height: number,
): { x: number; y: number } {
  return {
    x: Math.min(width - 1, Math.max(0, Math.round((point.x / NORMALIZED_MAX) * width))),
    y: Math.min(height - 1, Math.max(0, Math.round((point.y / NORMALIZED_MAX) * height))),
  };
}

/** 像素坐标 → 归一化点（像素面回读归一化的唯一换算）。 */
export function pixelsToPoint(
  x: number,
  y: number,
  width: number,
  height: number,
): NormalizedPoint {
  return {
    x: width > 0 ? clampCoord((x / width) * NORMALIZED_MAX) : 0,
    y: height > 0 ? clampCoord((y / height) * NORMALIZED_MAX) : 0,
  };
}

/** 归一化区域 → 像素矩形（裁剪专用）：保证至少 1×1 且不出界。 */
export function regionToPixels(
  region: NormalizedRegion,
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } {
  const tl = pointToPixels({ x: region.x0, y: region.y0 }, width, height);
  const br = pointToPixels({ x: region.x1, y: region.y1 }, width, height);
  return {
    x: tl.x,
    y: tl.y,
    width: Math.max(1, br.x - tl.x),
    height: Math.max(1, br.y - tl.y),
  };
}
