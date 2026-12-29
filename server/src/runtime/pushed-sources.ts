// 五官·眼：推送型敏感源（五官二期，2026-11-29）。设计正本
// senses-eye-mouth-design-2026-11-28 §2.2/§2.7：屏幕/摄像头/
// 手机屏三源——框架不主动抓取它们，帧由所在面在用户当场授权
// 后经 POST /api/senses/frames 推入（托管网页面＝用户浏览器
// 当场共享/开启的流的帧；本地运行时＝原生捕获的帧；手机＝配
// 对设备通道回传的帧）。本模块是三源在缓冲层的落点：
//
// - 暂存（PushedFrameStore）：推入的帧先落暂存，faces 面随即
//   以 captureNow 走正常入缓冲路径（变化检测/关键帧/配额/
//   敏感门都在那条路里，本模块不另建旁路）。暂存帧 60 秒未被
//   消费即弃（授权未到位时帧不许陈年——宁丢勿囤敏感帧）。
// - 敏感门：三源恒 sensitive——captureNow 在 capture() 之前先
//   过 assertSourceAllowed（授权账 senses-grants），未授权时
//   帧留在暂存直至过期，捕获响亮拒绝。源的「启用」不在本模
//   块：grant 产生路径只有审批工具与设置面（见 eye.ts 的
//   eye_enable_source 与 faces 的 grants 面）。
// - live 判定：最近 120 秒内有推入（与缓冲窗口同长）才算活；
//   推入通道在用户面，用户不在场/离线即无推入、源自动不活
//   （设计 §2.7 托管面额外约束的代码形态）。
import type {
  CapturedImage,
  VisualBufferService,
  VisualCallContext,
  VisualSourceDescriptor,
  VisualSourceKind,
  VisualSourceProvider,
} from "./visual-buffer.js";

export type PushedSourceKind = Extract<VisualSourceKind, "screen" | "camera" | "phone">;

export const PUSHED_SOURCE_KINDS: readonly PushedSourceKind[] = ["screen", "camera", "phone"];

const LABELS: Record<PushedSourceKind, string> = {
  screen: "user screen (pushed by the hosting surface after on-the-spot consent)",
  camera: "camera (pushed by the hosting surface after on-the-spot consent)",
  phone: "paired phone screen (pushed over the device channel)",
};

/** 暂存未消费帧的存活上限：敏感帧宁丢勿囤。 */
export const PUSHED_FRAME_TTL_MS = 60_000;
/** live 判定窗口：与视觉缓冲窗口同长。 */
export const PUSHED_LIVE_WINDOW_MS = 120_000;

interface PendingFrame {
  image: CapturedImage;
  at: number;
}

export class PushedFrameStore {
  private readonly pending = new Map<string, PendingFrame>();
  private readonly lastPushAt = new Map<string, number>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  /** faces 推入面写：覆盖同源上一帧暂存（只留最新，敏感帧不堆积）。 */
  push(sourceId: string, image: CapturedImage): void {
    this.pending.set(sourceId, { image, at: this.now() });
    this.lastPushAt.set(sourceId, this.now());
  }

  /** capture() 消费：过期即弃、回 null。 */
  take(sourceId: string): CapturedImage | null {
    const entry = this.pending.get(sourceId);
    if (!entry) return null;
    this.pending.delete(sourceId);
    if (this.now() - entry.at > PUSHED_FRAME_TTL_MS) return null;
    return entry.image;
  }

  lastPush(sourceId: string): number | undefined {
    return this.lastPushAt.get(sourceId);
  }

  isLive(sourceId: string): boolean {
    const last = this.lastPushAt.get(sourceId);
    return last !== undefined && this.now() - last <= PUSHED_LIVE_WINDOW_MS;
  }
}

/** 推送型源提供面（逐 kind 一个实例，共享同一暂存）。 */
export function pushedSourceProvider(kind: PushedSourceKind, store: PushedFrameStore): VisualSourceProvider {
  return {
    kind,
    describe(_ctx: VisualCallContext, _buffers: VisualBufferService): VisualSourceDescriptor[] {
      const live = store.isLive(kind);
      return [
        {
          id: kind,
          kind,
          label: LABELS[kind],
          sensitivity: "sensitive",
          live,
          ...(live
            ? {}
            : {
                note: "no frame pushed recently — this source only carries frames the hosting surface pushes in after the user's on-the-spot consent, and capturing it needs an enable grant (eye_enable_source)",
              }),
        },
      ];
    },
    async capture(_ctx: VisualCallContext, sourceId: string): Promise<CapturedImage | null> {
      return store.take(sourceId);
    },
  };
}
