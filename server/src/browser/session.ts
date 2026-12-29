// 浏览器会话（批 6 执行面）：一个框架会话对应一个 Chromium 进程＋
// 一个页面 Target。三原语借 Stagehand 接口形态（台账 #23，只借设计）：
// observe（无障碍树裁剪＋引用）/act（引用或签名动作＋动作缓存）/
// extract（确定性结构提取，本批不经 LLM——如实边界，见 docs/browser.md）。
// 本类只管执行，不懂审批/控制权/卡面——那些在 manager.ts 的治理面。
import { CdpConnection, launchChromium } from "./cdp.js";
import type { RemoteBrowserAllocatorPort } from "./remote-allocator.js";
import {
  elementSignature,
  findBySignature,
  pruneAxTree,
  type A11yElement,
  type PrunedTree,
} from "./a11y.js";
import { decodePng } from "./png.js";

export class BrowserError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "BrowserError";
    this.code = code;
  }
}

export interface WallState {
  loginWall: boolean;
  captchaWall: boolean;
  hasPasswordField: boolean;
}

export interface ObserveResult {
  url: string;
  title: string;
  tree: PrunedTree;
  walls: WallState;
}

export type ActKind = "click" | "type" | "select" | "press" | "scroll";

export interface ActSpec {
  kind: ActKind;
  /** observe 给出的元素引用（与 name 二选一）。 */
  ref?: string;
  /** 按可达名定位（走动作缓存）。 */
  name?: string;
  /** type/select 的文本值；press 的键名（Enter/Tab/Escape/Backspace/ArrowDown/单字符…）。 */
  text?: string;
  /** scroll 的纵向位移（像素，正向下）。 */
  deltaY?: number;
  /** 敏感动作标记（支付类）：治理面据此走独立审批卡（管线 ask 闸）。 */
  sensitive?: boolean;
  /** 敏感动作的人话标签（审批卡显形用，不执行语义）。 */
  label?: string;
}

export interface ActResult {
  kind: ActKind;
  target: string;
  cacheHit: boolean;
  url: string;
  title: string;
}

export interface ExtractResult {
  url: string;
  title: string;
  text: string;
  links: { text: string; href: string }[];
  fields: { name: string; value: string }[];
}

export interface LoginFormInfo {
  present: boolean;
  hasUsername: boolean;
  hasSubmit: boolean;
}

export interface BrowserSessionOptions {
  viewport?: { width: number; height: number };
  executable?: string;
  navigationTimeoutMs?: number;
  /** CDP ws 握手超时（远程后端跨网往返，装配侧给更宽的值）。 */
  cdpConnectTimeoutMs?: number;
  /** Opaque per-user persistent browser profile key (hash only). */
  profileKey?: string;
}

/**
 * 浏览器句柄：会话只依赖 wsUrl＋释放动作，不关心浏览器在本机
 * 进程里还是在远程服务上（本地＝杀进程，远程＝DELETE 分配）。
 */
export interface BrowserHandle {
  wsUrl: string;
  dispose: () => Promise<void>;
}

interface CachedAction {
  signature: string;
  kind: ActKind;
}

const LOGIN_URL_HINT = /login|signin|sign-in|auth|登入|登录/i;

export class BrowserSession {
  private readonly handle: BrowserHandle;
  private readonly cdp: CdpConnection;
  // 可变（T-194）：硬导航失败（DNS 等）会让 Chromium 把页面 target
  // 换掉、原 CDP 会话脱离（"Not attached to an active page"），此后
  // 截图/观察/动作全灭——pageSend 捕获该错误后经 reattach() 重挂到
  // 活着的页面 target 并换新会话号，故会话号与 target 号都是活的。
  private pageSessionId: string;
  private pageTargetId: string;
  private readonly viewport: { width: number; height: number };
  private readonly navigationTimeoutMs: number;
  private currentUrl = "about:blank";
  private currentTitle = "";
  private lastTree: PrunedTree | undefined;
  /** loopcont26: lastTree 所属页面 URL——ref 只许在本页用。 */
  private lastTreeUrl: string | undefined;
  private readonly actionCache = new Map<string, CachedAction>();
  private latestFrame: { png: Buffer; at: number } | undefined;
  private frameListener: ((png: Buffer, at: number) => void) | undefined;
  private screencastOn = false;
  private closed = false;
  readonly dialogsHandled: { type: string; message: string }[] = [];

  private constructor(
    handle: BrowserHandle,
    cdp: CdpConnection,
    pageSessionId: string,
    navigationTimeoutMs: number,
    pageTargetId = "",
    viewport: { width: number; height: number } = { width: 1280, height: 800 },
  ) {
    this.handle = handle;
    this.cdp = cdp;
    this.pageSessionId = pageSessionId;
    this.navigationTimeoutMs = navigationTimeoutMs;
    this.pageTargetId = pageTargetId;
    this.viewport = viewport;
  }

  /** 本地后端：拉起本机 Chromium（自托管形态原样）。 */
  static async launch(options: BrowserSessionOptions = {}): Promise<BrowserSession> {
    const viewport = options.viewport ?? { width: 1280, height: 800 };
    const launched = await launchChromium({
      viewport,
      ...(options.executable ? { executable: options.executable } : {}),
    });
    return BrowserSession.connect(
      { wsUrl: launched.wsUrl, dispose: () => launched.kill() },
      viewport,
      options,
    );
  }

  /**
   * 远程后端（T-155 接线批）：向分配服务要一个带围栏的远程
   * Chrome 会话，CDP 连其转发口；关闭＝显式释放远程会话。
   * 分配失败由分配器响亮抛错（不可达/名额满/鉴权），不降级。
   */
  static async launchRemote(
    allocator: RemoteBrowserAllocatorPort,
    options: BrowserSessionOptions = {},
  ): Promise<BrowserSession> {
    const viewport = options.viewport ?? { width: 1280, height: 800 };
    const remote = await allocator.allocate(options.profileKey);
    return BrowserSession.connect(
      { wsUrl: remote.wsUrl, dispose: () => remote.release() },
      viewport,
      options,
    );
  }

  private static async connect(
    handle: BrowserHandle,
    viewport: { width: number; height: number },
    options: BrowserSessionOptions,
  ): Promise<BrowserSession> {
    try {
      const cdp = await CdpConnection.connect(handle.wsUrl, options.cdpConnectTimeoutMs ?? 10_000);
      // 下载一律禁止（T-6-06）：浏览器级策略，失败不阻断（老版本无此法）。
      await cdp.send("Browser.setDownloadBehavior", { behavior: "deny" }).catch(() => undefined);
      const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", {
        url: "about:blank",
      });
      const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", {
        targetId,
        flatten: true,
      });
      const session = new BrowserSession(
        handle,
        cdp,
        sessionId,
        options.navigationTimeoutMs ?? 15_000,
        targetId,
        viewport,
      );
      await session.wirePage(sessionId);
      return session;
    } catch (error) {
      await handle.dispose();
      throw error;
    }
  }

  /**
   * 页面接线（T-194 从 connect 抽出，初挂与重挂共用）：开 Page/
   * Runtime/Accessibility、设视口、注册帧/弹窗/截帧事件处理器。
   */
  private async wirePage(sessionId: string): Promise<void> {
    const cdp = this.cdp;
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Accessibility.enable", {}, sessionId);
    // Stealth (2026-12-11, Linux UA, fail-closed): init script + UA override.
    // Only overrides navigator.webdriver (getter) and navigator.languages;
    // navigator.plugins is deliberately NOT faked (read-only length read only)
    // because hand-written fake Plugin objects are themselves detectable.
    void cdp
      .send(
        "Page.addScriptToEvaluateOnNewDocument",
        {
          source:
            "(function(){try{Object.defineProperty(navigator,\"webdriver\",{get:function(){return false;},configurable:true});}catch(e){} try{Object.defineProperty(navigator,\"languages\",{get:function(){return [\"en-US\",\"en\"];},configurable:true});}catch(e){} try{void navigator.plugins.length;}catch(e){} try{if(!window.chrome)window.chrome={}; if(!window.chrome.runtime)window.chrome.runtime={};}catch(e){}})();",
        },
        sessionId,
      )
      .catch(() => undefined);
    void cdp
      .send(
        "Emulation.setUserAgentOverride",
        {
          userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
          acceptLanguage: "en-US,en",
        },
        sessionId,
      )
      .catch(() => undefined);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: this.viewport.width, height: this.viewport.height, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );
    cdp.on(
      "Page.frameNavigated",
      (params) => {
        const frame = params.frame as { url?: string; parentId?: string } | undefined;
        if (frame && frame.parentId === undefined && typeof frame.url === "string") {
          this.currentUrl = frame.url;
        }
      },
      sessionId,
    );
    cdp.on(
      "Page.javascriptDialogOpening",
      (params) => {
        const type = typeof params.type === "string" ? params.type : "alert";
        const message = typeof params.message === "string" ? params.message : "";
        this.dialogsHandled.push({ type, message });
        if (this.dialogsHandled.length > 100) this.dialogsHandled.splice(0, this.dialogsHandled.length - 100);
        // loopcont26: confirm/prompt/beforeunload 此前一律自动
        // accept——页面一句 confirm("删除全部？") 就被无审批地
        // 点了确定。现只有 alert（无抉择）自动接受，其余一律
        // dismiss（不执行页面要确认的动作）；模型据步进记录
        // 知道弹窗被拒，需要时走 browser_act 显式动作+审批。
        void cdp
          .send("Page.handleJavaScriptDialog", { accept: type === "alert" }, sessionId)
          .catch(() => undefined);
      },
      sessionId,
    );
    cdp.on(
      "Page.screencastFrame",
      (params) => {
        const data = typeof params.data === "string" ? params.data : "";
        const sessionIdParam = typeof params.sessionId === "number" ? params.sessionId : 0;
        if (data) {
          const png = Buffer.from(data, "base64");
          this.latestFrame = { png, at: Date.now() };
          this.frameListener?.(png, this.latestFrame.at);
        }
        void cdp
          .send("Page.screencastFrameAck", { sessionId: sessionIdParam }, sessionId)
          .catch(() => undefined);
      },
      sessionId,
    );
  }

  /**
   * 重挂（T-194）：硬导航失败后原页面会话已脱离，重新 attach 到
   * 还活着的页面 target（优先原 target，其次最后一个页面 target），
   * 换新会话号并重新接线。页面真没了才响亮失败并给出路。
   */
  private healInProgress = false;

  private async reattach(): Promise<void> {
    this.healInProgress = true;
    try {
      return await this.reattachInner();
    } finally {
      this.healInProgress = false;
    }
  }

  private async reattachInner(): Promise<void> {
    const { targetInfos } = await this.cdp.send<{
      targetInfos: Array<{ targetId: string; type: string; url: string }>;
    }>("Target.getTargets");
    const pages = targetInfos.filter((t) => t.type === "page");
    // 导航失败的进程切换会留下一个 about:blank 旧 target 当诱饵、
    // 真页面在新 target 上：优先非空白页，其次原 target，再兜底。
    const target =
      pages.find((t) => t.targetId !== this.pageTargetId && typeof t.url === "string" && t.url !== "about:blank") ??
      pages.find((t) => t.targetId === this.pageTargetId) ??
      pages[pages.length - 1];
    if (!target) {
      throw new BrowserError(
        "session-connection-lost",
        "the browser page is gone. Close the browser (browser_close) and open it again to continue.",
      );
    }
    const { sessionId } = await this.cdp.send<{ sessionId: string }>("Target.attachToTarget", {
      targetId: target.targetId,
      flatten: true,
    });
    this.pageTargetId = target.targetId;
    this.pageSessionId = sessionId;
    await this.wirePage(sessionId);
  }

  /**
   * 页面级 send 的统一收口（T-194）：默认发往当前页面会话；若报
   * "Not attached to an active page"（硬导航失败把页面 target 换掉
   * 的后遗症），先 reattach() 再重试一次——截图、观察、动作、提取
   * 全家共用，不再逐个操作各自死在失败页上。发往外来会话号的
   * 调用与恢复进行中的调用不走恢复，原样直发。
   */
  private async pageSend<T>(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<T> {
    // 恢复资格：发往「当前页面会话」的调用（不传参，或传的正是现
    // 会话号——存量调用点全是显式传 pageSessionId，一律在此列）；
    // 外来会话号与恢复进行中的调用不走恢复，防递归。
    const ownSession = sessionId === undefined || sessionId === this.pageSessionId;
    if (!ownSession || this.healInProgress) {
      return this.cdp.send<T>(method, params, sessionId ?? this.pageSessionId);
    }
    // 恢复节奏（实测，T-194）：错误页的渲染进程切换窗口从几百毫秒
    // 到一点五秒不等（ERR_NAME_NOT_RESOLVED 较快、ERR_EMPTY_RESPONSE
    // 较慢），窗口内反复重挂也会扑空——重挂与纯等待交替，总预算
    // 约 3.4 秒，只走失败路径，成功路径零开销。
    const waits = [300, 600, 1000, 1500];
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.cdp.send<T>(method, params, this.pageSessionId);
      } catch (error) {
        if (!/not attached/i.test(error instanceof Error ? error.message : String(error))) throw error;
        if (attempt >= waits.length) throw error;
        if (attempt % 2 === 0) await this.reattach().catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
      }
    }
  }

  get url(): string {
    return this.currentUrl;
  }

  get title(): string {
    return this.currentTitle;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  private assertOpen(): void {
    if (this.closed) throw new BrowserError("session-closed", "browser session is closed");
    if (this.cdp.isClosed) {
      // 底层连接已断：本地＝浏览器进程已死；远程＝会话被服务端
      // 回收或服务重启。说清并给出路（关掉重开），不许含糊成
      // 「没有浏览器」。
      throw new BrowserError(
        "session-connection-lost",
        "the browser connection was lost (the browser process or remote browser session ended). Close the browser (browser_close) and open it again to continue.",
      );
    }
  }

  private async evaluate<T>(expression: string): Promise<T> {
    const response = await this.pageSend<{
      result?: { value?: T };
      exceptionDetails?: { text?: string };
    }>(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true },
      this.pageSessionId,
    );
    if (response.exceptionDetails) {
      throw new BrowserError(
        "evaluate-failed",
        `page evaluation failed: ${response.exceptionDetails.text ?? "unknown"}`,
      );
    }
    return response.result?.value as T;
  }

  private async waitForLoad(timeoutMs: number): Promise<void> {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        unsubscribe();
        resolve();
      };
      const unsubscribe = this.cdp.on("Page.loadEventFired", finish, this.pageSessionId);
      setTimeout(finish, timeoutMs).unref?.();
    });
    // load 后再等一拍，让 SPA/重定向把 DOM 与标题落定（确定性优先于极限速度）。
    await new Promise((resolve) => setTimeout(resolve, 150));
    this.currentTitle = await this.evaluate<string>("document.title").catch(() => "");
  }

  async navigate(url: string): Promise<{ url: string; title: string }> {
    this.assertOpen();
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new BrowserError("invalid-url", `invalid URL: ${url}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:" && parsed.protocol !== "about:") {
      throw new BrowserError("unsupported-protocol", `only http/https pages can be opened, got ${parsed.protocol}`);
    }
    // loopcont26: 浏览器在服务端（远程机）跑，navigate 此前可直
    // 达内网/本机/云元数据（127.0.0.1 管理面、169.254.169.254），
    // 且带凭据 URL 的凭据会进 currentUrl/卡面。口径与 aux-fetch
    // 同表：非公网主机字面量与带凭据 URL 一律拒，about: 只许
    // about:blank。（DNS 解析落点不在本层，与 aux-fetch 同边界。）
    if (parsed.protocol === "about:") {
      if (url !== "about:blank") {
        throw new BrowserError("unsupported-protocol", "only about:blank can be opened");
      }
    } else {
      if (parsed.username || parsed.password) {
        throw new BrowserError("url-not-public", "URLs with embedded credentials are refused");
      }
      if (isNonPublicBrowserHost(parsed.hostname)) {
        throw new BrowserError(
          "url-not-public",
          `host is not a public target: ${parsed.hostname}; the server browser cannot open local or private addresses`,
        );
      }
    }
    // loopcont26 任务轮：新导航即新任务页，旧页的 observe 树与
    // ref 立即作废——此前 navigate 后不 observe 直接 act ref，
    // 会拿旧页 backendNodeId 点新页（点错元素/串任务）。
    this.lastTree = undefined;
    this.lastTreeUrl = undefined;
    const result = await this.pageSend<{ errorText?: string }>(
      "Page.navigate",
      { url },
      this.pageSessionId,
    );
    if (result.errorText) {
      throw new BrowserError("navigation-failed", `navigation failed: ${result.errorText}`);
    }
    await this.waitForLoad(this.navigationTimeoutMs);
    this.currentUrl = await this.evaluate<string>("location.href").catch(() => url);
    return { url: this.currentUrl, title: this.currentTitle };
  }

  /** 观察：裁剪后的无障碍树＋墙检测（observe 原语）。 */
  async observe(): Promise<ObserveResult> {
    this.assertOpen();
    const { nodes } = await this.pageSend<{ nodes: unknown[] }>(
      "Accessibility.getFullAXTree",
      {},
      this.pageSessionId,
    );
    const tree = pruneAxTree(nodes as Parameters<typeof pruneAxTree>[0]);
    this.lastTree = tree;
    this.currentUrl = await this.evaluate<string>("location.href").catch(() => this.currentUrl);
    this.lastTreeUrl = this.currentUrl;
    this.currentTitle = await this.evaluate<string>("document.title").catch(() => this.currentTitle);
    const walls = await this.detectWalls();
    return { url: this.currentUrl, title: this.currentTitle, tree, walls };
  }

  /** 墙检测：DOM 复核（密码框真伪以 type=password 为准，a11y 不可靠）。 */
  async detectWalls(): Promise<WallState> {
    const signals = await this.evaluate<{ pw: boolean; user: boolean; captcha: boolean }>(
      `(() => {
        const pw = !!document.querySelector('input[type="password"]:not([disabled])');
        const user = !!document.querySelector('input[type="email"], input[type="text"], input:not([type])');
        const captcha = !!document.querySelector('iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="turnstile" i], .g-recaptcha, .h-captcha, [class*="captcha" i], [id*="captcha" i]')
          || /captcha|verify you are human|人机验证|确认您是真人/i.test((document.body && document.body.innerText || '').slice(0, 4000));
        return { pw, user, captcha };
      })()`,
    ).catch(() => ({ pw: false, user: false, captcha: false }));
    const loginWall =
      signals.pw && signals.user && (LOGIN_URL_HINT.test(this.currentUrl) || signals.pw);
    return {
      loginWall,
      captchaWall: signals.captcha,
      hasPasswordField: signals.pw,
    };
  }

  /** 登录表单三件的 DOM 定位（填表前复核；返回是否存在）。 */
  async detectLoginForm(): Promise<LoginFormInfo> {
    const info = await this.evaluate<{ pw: boolean; user: boolean; submit: boolean }>(
      `(() => {
        const pw = !!document.querySelector('input[type="password"]:not([disabled])');
        const user = !!document.querySelector('input[type="email"]:not([disabled]), input[type="text"]:not([disabled]), input:not([type]):not([disabled])');
        const submit = !!document.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
        return { pw, user, submit };
      })()`,
    ).catch(() => ({ pw: false, user: false, submit: false }));
    return { present: info.pw, hasUsername: info.user, hasSubmit: info.submit };
  }

  private async backendNodeId(selector: string): Promise<number | undefined> {
    const { root } = await this.pageSend<{ root: { nodeId: number } }>(
      "DOM.getDocument",
      { depth: 0 },
      this.pageSessionId,
    );
    const { nodeId } = await this.pageSend<{ nodeId: number }>(
      "DOM.querySelector",
      { nodeId: root.nodeId, selector },
      this.pageSessionId,
    );
    if (!nodeId) return undefined;
    const { node } = await this.pageSend<{ node: { backendNodeId: number } }>(
      "DOM.describeNode",
      { nodeId },
      this.pageSessionId,
    );
    return node.backendNodeId;
  }

  private async clickBackendNode(backendNodeId: number): Promise<void> {
    await this.pageSend(
      "DOM.scrollIntoViewIfNeeded",
      { backendNodeId },
      this.pageSessionId,
    ).catch(() => undefined);
    const { quads } = await this.pageSend<{ quads: number[][] }>(
      "DOM.getContentQuads",
      { backendNodeId },
      this.pageSessionId,
    );
    const quad = quads?.[0];
    if (!quad || quad.length < 8) {
      throw new BrowserError("element-not-visible", "element has no visible box to click");
    }
    const x = (quad[0]! + quad[2]! + quad[4]! + quad[6]!) / 4;
    const y = (quad[1]! + quad[3]! + quad[5]! + quad[7]!) / 4;
    await this.pageSend(
      "Input.dispatchMouseEvent",
      { type: "mouseMoved", x, y },
      this.pageSessionId,
    );
    await this.pageSend(
      "Input.dispatchMouseEvent",
      { type: "mousePressed", x, y, button: "left", clickCount: 1 },
      this.pageSessionId,
    );
    await this.pageSend(
      "Input.dispatchMouseEvent",
      { type: "mouseReleased", x, y, button: "left", clickCount: 1 },
      this.pageSessionId,
    );
  }

  private async typeIntoBackendNode(backendNodeId: number, text: string): Promise<void> {
    await this.clickBackendNode(backendNodeId);
    await this.pageSend("DOM.focus", { backendNodeId }, this.pageSessionId).catch(() => undefined);
    await this.evaluate<boolean>(
      `(() => { const el = document.activeElement; if (el && 'select' in el) { try { el.select(); } catch {} } return true; })()`,
    ).catch(() => false);
    await this.pageSend("Input.insertText", { text }, this.pageSessionId);
  }

  private async resolveElement(spec: ActSpec): Promise<{ element: A11yElement; cacheHit: boolean }> {
    if (spec.ref) {
      // loopcont26: ref 绑定观察时的页面——页面已变（导航/跳转/
      // 上一任务残留）时旧 ref 作废，响亮要求重新 observe，
      // 不许拿旧 backendNodeId 在新页上盲点。
      if (this.lastTree && this.lastTreeUrl !== undefined && this.lastTreeUrl !== this.currentUrl) {
        throw new BrowserError(
          "stale-ref",
          `element reference "${spec.ref}" belongs to a previous page; call browser_observe on the current page first`,
        );
      }
      const tree = this.lastTree ?? (await this.observe()).tree;
      const element = tree.elements.find((item) => item.ref === spec.ref);
      if (!element) {
        throw new BrowserError(
          "stale-ref",
          `element reference "${spec.ref}" is not in the latest observation; call browser_observe again`,
        );
      }
      return { element, cacheHit: false };
    }
    if (spec.name) {
      const pageKey = this.currentUrl;
      const cacheKey = `${pageKey}\n${spec.kind}\n${spec.name}`;
      const cached = this.actionCache.get(cacheKey);
      const tree = (await this.observe()).tree;
      if (cached) {
        const hit = findBySignature(tree, cached.signature);
        if (hit) return { element: hit, cacheHit: true };
        this.actionCache.delete(cacheKey);
      }
      const candidates = tree.elements.filter((item) => item.name === spec.name);
      const element = candidates[0];
      if (!element) {
        throw new BrowserError(
          "element-not-found",
          `no actionable element named "${spec.name}" on this page; call browser_observe to see what exists`,
        );
      }
      if (this.actionCache.size >= 200) {
        const oldest = this.actionCache.keys().next().value;
        if (oldest !== undefined) this.actionCache.delete(oldest);
      }
      this.actionCache.set(cacheKey, {
        signature: elementSignature(element),
        kind: spec.kind,
      });
      return { element, cacheHit: false };
    }
    throw new BrowserError("missing-target", "act requires either ref or name");
  }

  /** 执行一个动作（act 原语）；动作完成后等一拍让页面落定并刷新树。 */
  async act(spec: ActSpec): Promise<ActResult> {
    this.assertOpen();
    let target = spec.name ?? spec.ref ?? spec.kind;
    let cacheHit = false;
    if (spec.kind === "scroll") {
      const deltaY = spec.deltaY ?? 600;
      await this.evaluate<boolean>(`window.scrollBy(0, ${JSON.stringify(deltaY)}), true`).catch(
        () => false,
      );
      target = "page";
    } else if (spec.kind === "press") {
      const key = spec.text ?? "Enter";
      await this.dispatchKey(key, true);
      await this.dispatchKey(key, false);
      target = `key ${key}`;
    } else {
      const resolved = await this.resolveElement(spec);
      cacheHit = resolved.cacheHit;
      target = resolved.element.name || resolved.element.role;
      const backendNodeId = resolved.element.backendDOMNodeId;
      if (backendNodeId === undefined) {
        throw new BrowserError("element-not-addressable", `element "${target}" has no DOM node id`);
      }
      if (spec.kind === "click") {
        await this.clickBackendNode(backendNodeId);
      } else if (spec.kind === "type") {
        await this.typeIntoBackendNode(backendNodeId, spec.text ?? "");
      } else if (spec.kind === "select") {
        await this.selectBackendNode(backendNodeId, spec.text ?? "");
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    await this.observe().catch(() => undefined);
    return { kind: spec.kind, target, cacheHit, url: this.currentUrl, title: this.currentTitle };
  }

  private async selectBackendNode(backendNodeId: number, value: string): Promise<void> {
    const { object } = await this.pageSend<{ object: { objectId?: string } }>(
      "DOM.resolveNode",
      { backendNodeId },
      this.pageSessionId,
    );
    if (!object.objectId) throw new BrowserError("element-not-addressable", "select element cannot be resolved");
    await this.pageSend(
      "Runtime.callFunctionOn",
      {
        objectId: object.objectId,
        functionDeclaration:
          "function(v) { this.value = v; this.dispatchEvent(new Event('input', { bubbles: true })); this.dispatchEvent(new Event('change', { bubbles: true })); return this.value; }",
        arguments: [{ value }],
        returnByValue: true,
      },
      this.pageSessionId,
    );
  }

  /** 键名→CDP 按键（viewer 的 keysym 映射与 bot 的 press 共用此表）。 */
  async dispatchKey(key: string, down: boolean): Promise<void> {
    const def = KEY_DEFS[key] ?? (key.length === 1 ? { key, code: `Key${key.toUpperCase()}` } : { key });
    // 可打印字符的 keyDown 必须带 text 才会真正落字到输入框（CDP 语义；
    // 无 text 时页面只收按键事件、表单值不变——批 6 施工期实锤）。
    const text = def.text ?? (key.length === 1 ? def.key : undefined);
    await this.pageSend(
      "Input.dispatchKeyEvent",
      {
        type: down ? "keyDown" : "keyUp",
        key: def.key,
        ...(def.code ? { code: def.code } : {}),
        ...(def.vk !== undefined ? { windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk } : {}),
        ...(down && text ? { text } : {}),
      },
      this.pageSessionId,
    );
  }

  /** viewer 指针输入（坐标为视口像素）。 */
  async dispatchPointer(
    type: "move" | "down" | "up",
    x: number,
    y: number,
    button: "none" | "left" | "middle" | "right",
    buttonsMask: number,
  ): Promise<void> {
    this.assertOpen();
    await this.pageSend(
      "Input.dispatchMouseEvent",
      {
        type: type === "move" ? "mouseMoved" : type === "down" ? "mousePressed" : "mouseReleased",
        x,
        y,
        button,
        buttons: buttonsMask,
        ...(type === "down" ? { clickCount: 1 } : {}),
      },
      this.pageSessionId,
    );
  }

  async dispatchWheel(x: number, y: number, deltaY: number): Promise<void> {
    this.assertOpen();
    await this.pageSend(
      "Input.dispatchMouseEvent",
      { type: "mouseWheel", x, y, deltaX: 0, deltaY },
      this.pageSessionId,
    );
  }

  /** 提取（extract 原语）：确定性结构摘要——标题/正文/链接/表单值。 */
  async extract(): Promise<ExtractResult> {
    this.assertOpen();
    const data = await this.evaluate<{
      text: string;
      links: { text: string; href: string }[];
      fields: { name: string; value: string }[];
    }>(
      `(() => {
        const text = (document.body && document.body.innerText || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 12000);
        const links = Array.from(document.querySelectorAll('a[href]')).slice(0, 60).map(a => ({ text: (a.innerText || a.textContent || '').trim().slice(0, 120), href: a.href }));
        const fields = Array.from(document.querySelectorAll('input, select, textarea'))
          .filter(el => el.type !== 'hidden')
          .slice(0, 60).map(el => {
          const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || el.id || el.type || 'field';
          // loopcont26: hidden 字段（CSRF/令牌）此前原样回模型；
          // 密码框被站点切成 type=text 显示时也原样漏。hidden
          // 整行不回，密码样字段（autocomplete/name/id 含
          // password/passwd/otp/code）只回占位。
          const secretish = el.type === 'password'
            || /password|passwd|one-time-code/i.test(el.getAttribute('autocomplete') || '')
            || /pass(word|wd)?|otp|secret|token/i.test((el.name || '') + ' ' + (el.id || ''));
          const value = secretish ? '(value withheld)' : String(el.value ?? '').slice(0, 200);
          return { name: String(label).slice(0, 80), value };
        });
        return { text, links, fields };
      })()`,
    );
    this.currentTitle = await this.evaluate<string>("document.title").catch(() => this.currentTitle);
    return { url: this.currentUrl, title: this.currentTitle, ...data };
  }

  /** 当前画面 PNG（治理面据此做附件与缩略图；接管期由治理面停调）。 */
  async screenshotPng(): Promise<Buffer> {
    this.assertOpen();
    const { data } = await this.pageSend<{ data: string }>(
      "Page.captureScreenshot",
      { format: "png", fromSurface: true },
      this.pageSessionId,
    );
    return Buffer.from(data, "base64");
  }

  screenshotSize(png: Buffer): { width: number; height: number } {
    const decoded = decodePng(png);
    return { width: decoded.width, height: decoded.height };
  }

  /** 帧源（viewer）：screencast PNG 帧订阅；返回最新帧与退订。 */
  async startFrames(listener: (png: Buffer, at: number) => void): Promise<void> {
    this.assertOpen();
    this.frameListener = listener;
    if (this.screencastOn) return;
    await this.pageSend(
      "Page.startScreencast",
      { format: "png", everyNthFrame: 1 },
      this.pageSessionId,
    );
    this.screencastOn = true;
  }

  async stopFrames(): Promise<void> {
    this.frameListener = undefined;
    if (!this.screencastOn) return;
    this.screencastOn = false;
    await this.cdp.send("Page.stopScreencast", {}, this.pageSessionId).catch(() => undefined);
  }

  getLatestFrame(): { png: Buffer; at: number } | undefined {
    return this.latestFrame;
  }

  /** 种子帧（viewer 首帧兜底）：screencast 只在画面变化时出帧，
   *  静态页（登录页）可能永远没帧、viewer 一片黑。截图直接喂进
   *  latestFrame，RFB 泵下一拍就能发出。 */
  seedFrame(png: Buffer): void {
    this.latestFrame = { png, at: Date.now() };
    this.frameListener?.(png, this.latestFrame.at);
  }

  /**
   * 保险库填表（服务端执行）：凭据值只在本方法内经 CDP 输入事件进入
   * 页面，不回传、不入任何结果对象。调用方（治理面）须先校验域名。
   */
  async fillLogin(credentials: { username: string; password: string }): Promise<LoginFormInfo & { submitted: boolean }> {
    this.assertOpen();
    // loopcont26: 此前全页首个 text 输入当用户名、全页首个 submit
    // 当登录钮——搜索框/页眉表单会吃掉凭据与提交；表单 action
    // 指向异域（页面域名对、表单往外发）也不查。现以密码框所在
    // form 为界：用户名/提交只在同 form 内找，action 非同源即拒
    // 填。无 form 包裹时退回全页找（SPA 登录常见），action 关
    // 不适用。定位经 data 属性打标再走 backendNodeId。
    const tagged = await this.evaluate<{ ok: boolean; reason?: string; hasUser: boolean; hasSubmit: boolean }>(
      `(() => {
        const pw = document.querySelector('input[type="password"]:not([disabled])');
        if (!pw) return { ok: false, reason: 'no-password', hasUser: false, hasSubmit: false };
        const form = pw.form || pw.closest('form');
        if (form) {
          const action = form.getAttribute('action');
          if (action) {
            try {
              const target = new URL(action, location.href);
              if (target.origin !== location.origin) {
                return { ok: false, reason: 'cross-origin-action:' + target.origin, hasUser: false, hasSubmit: false };
              }
            } catch { return { ok: false, reason: 'bad-action', hasUser: false, hasSubmit: false }; }
          }
        }
        const scope = form || document;
        const user = scope.querySelector('input[type="email"]:not([disabled]), input[name*="user" i]:not([disabled]), input[type="text"]:not([disabled]), input:not([type]):not([disabled])');
        const submit = scope.querySelector('button[type="submit"], input[type="submit"]')
          || (form ? form.querySelector("button:not([type='button'])") : null);
        document.querySelectorAll('[data-bw-login]').forEach(el => el.removeAttribute('data-bw-login'));
        pw.setAttribute('data-bw-login', 'password');
        if (user && user !== pw) user.setAttribute('data-bw-login', 'user');
        if (submit) submit.setAttribute('data-bw-login', 'submit');
        return { ok: true, hasUser: !!(user && user !== pw), hasSubmit: !!submit };
      })()`,
    ).catch(() => ({ ok: false, reason: "evaluate-failed", hasUser: false, hasSubmit: false }));
    if (!tagged.ok) {
      if (tagged.reason?.startsWith("cross-origin-action")) {
        throw new BrowserError(
          "credential-form-cross-origin",
          `the login form submits to a different origin (${tagged.reason.slice("cross-origin-action:".length)}); refusing to fill credentials`,
        );
      }
      throw new BrowserError("login-form-not-found", "no password field on this page to fill");
    }
    const userNode = tagged.hasUser ? await this.backendNodeId('[data-bw-login="user"]') : undefined;
    const passwordNode = await this.backendNodeId('[data-bw-login="password"]');
    if (passwordNode === undefined) {
      throw new BrowserError("login-form-not-found", "no password field on this page to fill");
    }
    if (userNode !== undefined) {
      await this.typeIntoBackendNode(userNode, credentials.username);
    }
    await this.typeIntoBackendNode(passwordNode, credentials.password);
    const submitNode = tagged.hasSubmit
      ? await this.backendNodeId('[data-bw-login="submit"]')
      : undefined;
    let submitted = false;
    if (submitNode !== undefined) {
      await this.clickBackendNode(submitNode);
      submitted = true;
      await this.waitForLoad(this.navigationTimeoutMs).catch(() => undefined);
    }
    const form = await this.detectLoginForm();
    return { ...form, submitted };
  }

  /** loopcont36: IR->HTML->真 Chrome print-to-PDF（create_document PDF）。 */
  async printHtmlToPdf(html: string): Promise<Buffer> {
    this.assertOpen();
    await this.evaluate<boolean>(
      `document.open();document.write(${JSON.stringify(html)});document.close();true`,
    );
    await new Promise((r) => setTimeout(r, 300));
    const { data } = await this.pageSend<{ data: string }>(
      "Page.printToPDF",
      { printBackground: true, preferCSSPageSize: true },
      this.pageSessionId,
    );
    const pdf = Buffer.from(data, "base64");
    if (pdf.subarray(0, 4).toString("latin1") !== "%PDF")
      throw new BrowserError("pdf-render-failed", "browser print-to-PDF did not return a PDF");
    return pdf;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.stopFrames().catch(() => undefined);
    this.cdp.close();
    await this.handle.dispose();
  }
}

/** 非公网主机字面量（与 aux-fetch isNonPublicHost 同表；浏览器面本地实现避免工具层反引）。 */
function isNonPublicBrowserHost(hostnameRaw: string): boolean {
  const host = hostnameRaw.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".lan") || host.endsWith(".home")) return true;
  if (host.endsWith(".internal") || host.endsWith(".intranet") || host.endsWith(".corp")) return true;
  const parts = host.split(".");
  if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) {
    const [a, b] = parts.map(Number) as [number, number, number, number];
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (host.includes(":")) {
    if (host === "::1" || host === "::") return true;
    if (/^fe[89ab]/.test(host)) return true;
    if (host.startsWith("fc") || host.startsWith("fd")) return true;
    if (host.startsWith("ff")) return true;
    const mapped = /\.(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    if (mapped) return isNonPublicBrowserHost(mapped[1]!);
    return false;
  }
  return false;
}

interface KeyDef {
  key: string;
  code?: string;
  vk?: number;
  text?: string;
}

const KEY_DEFS: Record<string, KeyDef> = {
  Enter: { key: "Enter", code: "Enter", vk: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", vk: 9 },
  Escape: { key: "Escape", code: "Escape", vk: 27 },
  Backspace: { key: "Backspace", code: "Backspace", vk: 8 },
  Delete: { key: "Delete", code: "Delete", vk: 46 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", vk: 40 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", vk: 38 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", vk: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", vk: 39 },
  Home: { key: "Home", code: "Home", vk: 36 },
  End: { key: "End", code: "End", vk: 35 },
  PageDown: { key: "PageDown", code: "PageDown", vk: 34 },
  PageUp: { key: "PageUp", code: "PageUp", vk: 33 },
  " ": { key: " ", code: "Space", vk: 32, text: " " },
};

/** X11 keysym → 框架键名（viewer 的 RFB KeyEvent 经此表落到 CDP）。 */
export function keysymToKey(keysym: number): string | undefined {
  if (keysym >= 0x20 && keysym <= 0x7e) return String.fromCharCode(keysym);
  const map: Record<number, string> = {
    0xff0d: "Enter",
    0xff09: "Tab",
    0xff1b: "Escape",
    0xff08: "Backspace",
    0xffff: "Delete",
    0xff51: "ArrowLeft",
    0xff52: "ArrowUp",
    0xff53: "ArrowRight",
    0xff54: "ArrowDown",
    0xff50: "Home",
    0xff57: "End",
    0xff55: "PageUp",
    0xff56: "PageDown",
    0xffbe: "F1", 0xffbf: "F2", 0xffc0: "F3", 0xffc1: "F4",
    0xffc2: "F5", 0xffc3: "F6", 0xffc4: "F7", 0xffc5: "F8",
    0xffc6: "F9", 0xffc7: "F10", 0xffc8: "F11", 0xffc9: "F12",
  };
  return map[keysym];
}
