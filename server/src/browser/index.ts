// browser 层（批 6）：浏览器执行面（自研 CDP 主干＋Stagehand 式
// 三原语，台账 #23 只借设计）＋治理面（统一配额/活动状态机/控制权/
// 登录墙中断/保险库填表）＋浏览器卡内容面＋RFB/WebSocket viewer。
// 借设计：Stagehand 三原语与动作缓存（MIT，台账 #23）；RFB 按
// IETF RFC 6143 自研。运行时零依赖不变。

export const moduleInfo = {
  name: "browser",
  layer: "L-browser",
  responsibility: "浏览器 provider 注册、RFB/WebSocket 画面通道、可视卡协议挂接",
} as const;

export {
  CdpConnection,
  CdpError,
  launchChromium,
  resolveChromiumExecutable,
  type LaunchedBrowser,
  type LaunchOptions,
} from "./cdp.js";
export { decodePng, encodePng, PngError, type DecodedPng } from "./png.js";
export {
  pruneAxTree,
  elementSignature,
  findBySignature,
  type A11yElement,
  type PrunedTree,
} from "./a11y.js";
export {
  BrowserError,
  BrowserSession,
  keysymToKey,
  type ActKind,
  type ActResult,
  type ActSpec,
  type BrowserHandle,
  type BrowserSessionOptions,
  type ExtractResult,
  type LoginFormInfo,
  type ObserveResult,
  type WallState,
} from "./session.js";
export {
  BROWSER_ACTIVITY_TYPE,
  TAKEOVER_RESUME_SCHEMA,
  VIEWER_CUSTOM_SCHEMA,
  domainOf,
  scrubUrl,
  type BrowserActivityContent,
  type BrowserStatus,
  type BrowserStep,
  type ControlOwner,
} from "./activity.js";
export { AttachmentStore, type AttachmentRef } from "./attachments.js";
export {
  CredentialVault,
  type CredentialSummary,
  type SiteCredential,
} from "./vault.js";
export {
  BrowserManager,
  ControlError,
  ViewerLinks,
  type BrowserManagerOptions,
  type ClaimVerdict,
  type ViewerSessionGrant,
} from "./manager.js";
export {
  DEFAULT_PIXEL_FORMAT,
  RfbError,
  RfbServerSession,
  type RfbFrame,
  type RfbFrameSource,
  type RfbInputSink,
  type RfbPixelFormat,
} from "./rfb.js";
export {
  acceptWsUpgrade,
  attachWsChannel,
  wsAccept,
  WsError,
  type WsChannel,
} from "./ws.js";
export { registerBrowserTools } from "./tools.js";
export {
  RemoteBrowserAllocator,
  rewriteWsOrigin,
  type RemoteBrowserConfig,
  type RemoteBrowserHandle,
} from "./remote.js";
export {
  BrowserTimelineRecorder,
  FileBrowserTimelineStore,
  InMemoryBrowserTimelineStore,
  type BrowserTimeline,
  type BrowserTimelineStep,
  type BrowserTimelineStepInput,
  type BrowserTimelineStepKind,
  type BrowserTimelineStore,
  type BrowserTimelineSummary,
} from "./timeline.js";
export {
  browserPlugin,
  type BrowserPluginHandle,
  type BrowserPluginOptions,
  type BrowserService,
} from "./plugin.js";
