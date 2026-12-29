// 浏览器治理面（批 6）：BrowserManager 管会话全生命周期——统一
// 配额（JobRegistry owner=browser）、闲置回收、活动状态机（卡面内容
// 的唯一写方，全部经 browser/* 内核事件入账）、控制权状态机、登录
// 墙中断、保险库填表调度、viewer 链接签发。执行细节在 session.ts。
// fail-closed 贯穿：无中断通道时接管不开、登录墙无人处理即报错、
// 控制权在用户手里时 bot 动作一律在入口阻塞（不偷跑、不排队执行）。
import { randomBytes } from "node:crypto";
import { EventTypes, type ActorRef } from "../kernel/events.js";
import { JobRegistry } from "../kernel/jobs.js";
import { type EventLog } from "../kernel/event-log.js";
import type { InterruptHub } from "../protocol/interrupts.js";
import type { InterruptResolution } from "../protocol/events.js";
import {
  TAKEOVER_RESUME_SCHEMA,
  browserStepTextEn,
  domainOf,
  scrubUrl,
  type BrowserActivityContent,
  type BrowserStatus,
  type BrowserStepTitleKey,
} from "./activity.js";
import type { AttachmentRef, AttachmentStore } from "./attachments.js";
import { decodePng } from "./png.js";
import {
  BrowserError,
  BrowserSession,
  type ActResult,
  type ActSpec,
  type ExtractResult,
  type ObserveResult,
} from "./session.js";
import type { CredentialVault } from "./vault.js";
import { RemoteBrowserAllocator, type RemoteBrowserConfig } from "./remote.js";
import { resolveChromiumExecutable } from "./cdp.js";
import { hashToken, sha256Hex } from "../runtime/sha256-hex.js"; /* D126 D183 */
import { errorMessage } from "../runtime/value-checks.js"; /* D187 */
import { structuredCloneValue } from "../runtime/structured-clone-value.js"; /* D208 */
import { promiseResolve } from "../runtime/promise-resolve.js"; /* D223 */
import { clearIntervalValue } from "../runtime/clear-interval-value.js"; /* D250 */
import { clearTimeoutValue } from "../runtime/clear-timeout-value.js"; /* D251 */
import { setIntervalValue } from "../runtime/set-interval-value.js"; /* D252 */
import { setTimeoutValue } from "../runtime/set-timeout-value.js"; /* D254 */
import { newPromise } from "../runtime/new-promise.js"; /* D259 */
import { sliceZeroFortyEight } from "../runtime/slice-zero-forty-eight.js"; /* D304 */

export class ControlError extends Error {
  readonly code: "forbidden" | "already-controlled" | "not-active" | "hub-unavailable" | "unknown-activity";
  constructor(code: ControlError["code"], message: string) {
    super(message);
    this.name = "ControlError";
    this.code = code;
  }
}

export interface BrowserManagerOptions {
  log: EventLog;
  attachments: AttachmentStore;
  vault: CredentialVault;
  maxConcurrent?: number;
  idleMs?: number;
  viewport?: { width: number; height: number };
  executable?: string;
  takeoverTimeoutMs?: number;
  loginTimeoutMs?: number;
  /**
   * 远程后端（T-155 接线批）：配了则一切会话走远程分配服务，
   * 本机不再拉 Chromium；不配＝本地后端原样。远程分配失败响亮
   * 抛错，绝不回落本地（生产机无 Chromium，回落只会换个错法）。
   */
  remote?: RemoteBrowserConfig;
  /** 远程面导航等待（跨网往返＋服务端渲染，缺省 30s；本地面仍 15s）。 */
  remoteNavigationTimeoutMs?: number;
  /** 远程面 CDP 握手超时（缺省 30s；本地面 10s）。 */
  remoteCdpConnectTimeoutMs?: number;
}

interface Managed {
  activityId: string;
  sessionId: string;
  actor?: ActorRef;
  ownerUserId: string;
  content: BrowserActivityContent;
  session?: BrowserSession;
  ready: Promise<void>;
  readyResolve: () => void;
  readyReject: (error: Error) => void;
  closedPromise: Promise<void>;
  closedResolve: () => void;
  isClosed: boolean;
  idleTimer?: NodeJS.Timeout;
  gateWaiters: (() => void)[];
  pendingTakeover: { interruptId: string; by: string } | undefined;
  pendingNote: string | undefined;
  dialogsSeen: number;
  /** loopcont26: 步进单调计数（steps 截断后 n 不许重复/倒退）。 */
  stepCounter: number;
  /** loopcont26: 同会话动作串行链（并发工具调用不许同页竞跑）。 */
  actionChain: Promise<void>;
  frameCache?: { at: number; width: number; height: number; rgba: Buffer };
}

const DEFAULT_VIEWPORT = { width: 1280, height: 800 };

export class BrowserManager {
  private readonly log: EventLog;
  private readonly attachments: AttachmentStore;
  private readonly vault: CredentialVault;
  private readonly jobs: JobRegistry;
  private readonly idleMs: number;
  private readonly viewport: { width: number; height: number };
  private readonly executable: string | undefined;
  private readonly takeoverTimeoutMs: number;
  private readonly loginTimeoutMs: number;
  private readonly remoteAllocator: RemoteBrowserAllocator | undefined;
  private readonly remoteNavigationTimeoutMs: number;
  private readonly remoteCdpConnectTimeoutMs: number;
  private hub: InterruptHub | undefined;
  private readonly bySession = new Map<string, Managed>();
  private counter = 0;
  /** viewer 链接签发钩子（协议桥在入账前登记活体 URL，见 server 装配）。 */
  viewerLinkHook: ((info: { linkId: string; url: string; expiresAt: number }) => void) | undefined;
  readonly links = new ViewerLinks();

  constructor(options: BrowserManagerOptions) {
    this.log = options.log;
    this.attachments = options.attachments;
    this.vault = options.vault;
    this.jobs = new JobRegistry({ defaultLimit: options.maxConcurrent ?? 2 });
    this.idleMs = options.idleMs ?? 180_000;
    this.viewport = options.viewport ?? DEFAULT_VIEWPORT;
    this.executable = options.executable;
    this.takeoverTimeoutMs = options.takeoverTimeoutMs ?? 600_000;
    this.loginTimeoutMs = options.loginTimeoutMs ?? 300_000;
    this.remoteAllocator = options.remote ? new RemoteBrowserAllocator(options.remote) : undefined;
    this.remoteNavigationTimeoutMs = options.remoteNavigationTimeoutMs ?? 30_000;
    this.remoteCdpConnectTimeoutMs = options.remoteCdpConnectTimeoutMs ?? 30_000;
  }

  /** 当前后端形态（事实段组装用）：配了远程即 remote，否则 local。 */
  get backendKind(): "remote" | "local" {
    return this.remoteAllocator ? "remote" : "local";
  }

  /**
   * 工具探活健康面（probe1）：远程后端只打分配服务的 /health
   * （绝不分配会话/导航/登录），失败原样抛错由探活层降级；
   * 本地后端只 stat Chromium 可执行文件存在性（不拉起）。
   * 两者皆无回 "none"（未配置，不是故障）。
   */
  async probeHealth(): Promise<"remote" | "local" | "none"> {
    if (this.remoteAllocator) {
      await this.remoteAllocator.health();
      return "remote";
    }
    return this.executable || resolveChromiumExecutable() ? "local" : "none";
  }

  attachHub(hub: InterruptHub): void {
    this.hub = hub;
  }

  getViewport(): { width: number; height: number } {
    return this.viewport;
  }

  /** 会话是否已在（五官一期）：只探活、不建会话——eye_sources 的
   * live 判定专用，不许为探活把浏览器拉起来。 */
  hasLiveSession(sessionId: string): boolean {
    const managed = this.bySession.get(sessionId);
    return managed !== undefined && !managed.isClosed;
  }

  /**
   * loop184 硬门：只有 navigate 许拉起浏览器。observe/act/extract/
   * screenshot/login 此前经 sessionFor 懒建会话——闲聊轮一句
   * observe 就把浏览器自动启动（Liam 21:57「还在启动」），关掉/
   * 闲置回收/Stop 之后同样复活一张空页。现无活会话响亮抛
   * no-browser-session（与 screenshotExisting/action_verify 同
   * 纪律），绝不为看一眼而建。活会话走 sessionFor 原路，所有者
   * 断言不变；检查与取会话之间无 await，单线程内原子。残留页
   * （会话还活着）不在此门范围——那是 loop183 任务纪律。
   */
  private existingSessionFor184(
    sessionId: string,
    actor: ActorRef | undefined,
    tool: string,
  ): Managed {
    if (!this.hasLiveSession(sessionId)) {
      throw new BrowserError(
        "no-browser-session",
        `there is no live browser session for this conversation, so ${tool} cannot run and will not start one — only browser_navigate starts the browser. If the user asked for a browsing task this turn, begin it with browser_navigate to that task's target; if the user stopped or closed the browser, or this turn needs no web page, do not reopen it.`,
      );
    }
    return this.sessionFor(sessionId, actor);
  }

  /* —— 会话获取与生命周期 —— */

  /** 取（或建）某框架会话的浏览器：并发超限时活动以 queued 入账排队。 */
  sessionFor(sessionId: string, actor?: ActorRef): Managed {
    const existing = this.bySession.get(sessionId);
    if (existing && !existing.isClosed) {
      // 所有者断言（ForgeMind 批）：已有会话只许原 owner（user+bot）
      // 复用；actor 缺席的内部调用不冒充 owner、照旧放行（其归属由
      // 调用面会话闸保证），actor 在场且不一致＝响亮拒绝，防串话。
      const uid = actor?.userId;
      if (uid && existing.ownerUserId !== "web" && uid !== existing.ownerUserId) {
        throw new ControlError("forbidden", "browser session belongs to another user");
      }
      const bid = actor?.botId;
      if (bid && existing.actor?.botId && bid !== existing.actor.botId) {
        throw new ControlError("forbidden", "browser session belongs to another bot");
      }
      return existing;
    }
    const activityId = `bact-${++this.counter}`;
    let readyResolve!: () => void;
    let readyReject!: (error: Error) => void;
    const ready = newPromise<void>((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
    });
    ready.catch(() => undefined); // 失败经各动作入口再抛，不留未处理拒绝
    let closedResolve!: () => void;
    const closedPromise = newPromise<void>((resolve) => {
      closedResolve = resolve;
    });
    const managed: Managed = {
      activityId,
      sessionId,
      ...(actor ? { actor } : {}),
      ownerUserId: actor?.userId ?? "web",
      content: {
        activityType: "BROWSER",
        activityId,
        browserSessionId: activityId,
        sessionId,
        status: "queued",
        controlOwner: "bot",
        surface: "agent",
        stepTitle: browserStepTextEn("queued"),
        stepTitleKey: "queued",
        steps: [],
        site: { domain: "" },
        tabTitle: "",
        url: "",
        screenshot: null,
        updatedAt: Date.now(),
      },
      ready,
      readyResolve,
      readyReject,
      closedPromise,
      closedResolve,
      isClosed: false,
      gateWaiters: [],
      pendingTakeover: undefined,
      pendingNote: undefined,
      dialogsSeen: 0,
      stepCounter: 0,
      actionChain: promiseResolve(),
    };
    this.bySession.set(sessionId, managed);
    this.emit(managed);
    this.jobs.submit({
      owner: "browser",
      run: async () => {
        managed.content.status = "starting";
        this.setStepTitle(managed, "starting");
        this.emit(managed);
        try {
          managed.session = this.remoteAllocator
            ? await BrowserSession.launchRemote(this.remoteAllocator, {
                // Per-user persistent profile (Phase 4): hash of the
                // owning bot+user, so logins/cookies survive across
                // sessions for that user only; raw ids never leave.
                profileKey: sliceZeroFortyEight(sha256Hex(`bw-browser-profile:${managed.actor?.botId ?? ""}:${managed.ownerUserId}`), 0, 48), /* D183 */
                viewport: this.viewport,
                navigationTimeoutMs: this.remoteNavigationTimeoutMs,
                cdpConnectTimeoutMs: this.remoteCdpConnectTimeoutMs,
              })
            : await BrowserSession.launch({
                viewport: this.viewport,
                ...(this.executable ? { executable: this.executable } : {}),
              });
        } catch (error) {
          managed.content.status = "failed";
          this.setStepTitle(managed, "startFailed");
          this.emit(managed);
          this.log.append(sessionId, EventTypes.BrowserSession, {
            activityId,
            event: "failed",
            reason: errorMessage(error) /* D187 */,
          }, managed.actor);
          managed.readyReject(error instanceof Error ? error : new Error(String(error)));
          managed.isClosed = true;
          managed.closedResolve();
          return;
        }
        this.log.append(sessionId, EventTypes.BrowserSession, {
          activityId,
          event: "launched",
        }, managed.actor);
        managed.content.status = "working";
        this.setStepTitle(managed, "ready");
        this.emit(managed);
        managed.readyResolve();
        this.armIdle(managed);
        await managed.closedPromise; // 占住配额名额直到会话关闭
      },
    });
    return managed;
  }

  getManaged(sessionId: string, activityId: string): Managed | undefined {
    const managed = this.bySession.get(sessionId);
    return managed && managed.activityId === activityId ? managed : undefined;
  }

  /** agent 主动关（browser_close）：终局 completed。 */
  async closeFromBot(sessionId: string, actor?: ActorRef): Promise<void> {
    const managed = this.bySession.get(sessionId);
    if (!managed || managed.isClosed) return;
    // loopcont26: 带 actor 的关闭须与会话所有者一致（与
    // sessionFor 所有者断言同口径），防串话关掉别人的浏览器。
    const uid = actor?.userId;
    if (uid && managed.ownerUserId !== "web" && uid !== managed.ownerUserId) {
      throw new ControlError("forbidden", "browser session belongs to another user");
    }
    const bid = actor?.botId;
    if (bid && managed.actor?.botId && bid !== managed.actor.botId) {
      throw new ControlError("forbidden", "browser session belongs to another bot");
    }
    await this.finishSession(managed, "completed", "closed", "closedDone");
  }

  /** 用户点 Stop：终局 ended，在途与后续动作以 session-closed 失败。 */
  async stop(sessionId: string, activityId: string, userId: string): Promise<void> {
    const managed = this.getManaged(sessionId, activityId);
    if (!managed) throw new ControlError("unknown-activity", `unknown browser activity "${activityId}"`);
    if (userId !== managed.ownerUserId) {
      throw new ControlError("forbidden", "only the session owner can stop this browser");
    }
    await this.finishSession(managed, "ended", "stopped", "stoppedByUser");
  }

  async closeAll(): Promise<void> {
    for (const managed of [...this.bySession.values()]) {
      if (!managed.isClosed) {
        await this.finishSession(managed, "ended", "closed", "closedService");
      }
    }
    this.jobs.close();
  }

  private async finishSession(
    managed: Managed,
    status: BrowserStatus,
    event: string,
    stepKey: BrowserStepTitleKey,
  ): Promise<void> {
    if (managed.isClosed) return;
    managed.isClosed = true;
    if (managed.idleTimer) clearTimeoutValue(managed.idleTimer);
    // loopcont26: viewer 补拍定时器与指针掩码此前不在终局清理
    // ——会话关了补拍仍每 1.2s 对已关 session 截图（泄漏+报错
    // 循环），掩码表只增不减。
    const viewerTimer = this.viewerPolls.get(managed.activityId);
    if (viewerTimer) { clearIntervalValue(viewerTimer); this.viewerPolls.delete(managed.activityId); }
    this.pointerMasks.delete(managed.activityId);
    managed.content.status = status;
    this.setStepTitle(managed, stepKey);
    this.emit(managed);
    this.log.append(managed.sessionId, EventTypes.BrowserSession, {
      activityId: managed.activityId,
      event,
    }, managed.actor);
    // 放行一切门控等待者：它们会在入口复检 isClosed 并响亮失败。
    for (const waiter of managed.gateWaiters.splice(0)) waiter();
    // 关闭失败不许静默吞（1.8.33）：底层会话关不掉（远程 DELETE
    // 发不出/本地进程杀不掉）必须留痕——事件账 close-failed＋
    // stderr，运维与复盘能看见，不再只剩服务端回收兜底默默收尾。
    await managed.session?.close().catch((error: unknown) => {
      const reason = errorMessage(error) /* D187 */;
      console.error(
        `browser: session close failed (activity=${managed.activityId} session=${managed.sessionId}): ${reason}`,
      );
      this.log.append(managed.sessionId, EventTypes.BrowserSession, {
        activityId: managed.activityId,
        event: "close-failed",
        reason,
      }, managed.actor);
    });
    managed.closedResolve();
    if (this.bySession.get(managed.sessionId) === managed) {
      this.bySession.delete(managed.sessionId);
    }
  }

  private armIdle(managed: Managed): void {
    if (managed.idleTimer) clearTimeoutValue(managed.idleTimer);
    if (this.idleMs <= 0) return;
    managed.idleTimer = setTimeoutValue(() => {
      // 挂起保活（T-156）：会话正等用户裁决（登录墙/人机验证，
      // content.status=waiting_user）或用户正接管操作
      // （controlOwner=user）时不许回收——墙窗口（缺省 300s）与
      // 接管窗口（缺省 600s）都长于 idleMs（缺省 180s），无此守卫
      // 会话必在裁决到达前被回收，用户点完只剩 session-closed。
      // 顺延一个 idle 周期再看，等待结束自然后退。
      if (managed.content.status === "waiting_user" || managed.content.controlOwner === "user") {
        this.armIdle(managed);
        return;
      }
      void this.finishSession(managed, "ended", "recycled", "idleRecycled");
    }, this.idleMs);
    managed.idleTimer.unref?.();
  }

  private emit(managed: Managed): void {
    managed.content.updatedAt = Date.now();
    this.log.append(
      managed.sessionId,
      EventTypes.BrowserActivity,
      { activityId: managed.activityId, content: structuredCloneValue(managed.content) },
      managed.actor,
    );
  }

  /**
   * 浏览器动作安全摘要入账（身体接续批，P-肢26）：与桌面
   * desktop/action、手机 phone/action 同纹路，供统一轨迹带富
   * 化浏览器条目。只记工具名、页面域名与动作种类/计数——永不
   * 记输入正文、页面内容、元素可见名与凭据。只在成功路径写
   * （失败由 tool/result 的状态在轨迹里呈现，不伪造动作摘要）。
   */
  private noteBrowserAction(
    managed: Managed,
    tool: string,
    summary: string,
    target?: string,
  ): void {
    this.log.append(
      managed.sessionId,
      EventTypes.BrowserAction,
      {
        tool,
        ok: true,
        summary,
        ...(target !== undefined ? { target } : {}),
      },
      managed.actor,
    );
  }

  /** 步骤标题走 key（T-64）：服务端只发 key＋变量，译文由客户端 i18n 出；stepTitle 填英文回退。 */
  private setStepTitle(managed: Managed, key: BrowserStepTitleKey, vars?: Record<string, string>): void {
    managed.content.stepTitleKey = key;
    if (vars === undefined) delete managed.content.stepTitleVars;
    else managed.content.stepTitleVars = vars;
    managed.content.stepTitle = browserStepTextEn(key, vars);
  }

  private pushStep(managed: Managed, key: BrowserStepTitleKey, vars: Record<string, string> | undefined, status: "done" | "failed"): void {
    const title = browserStepTextEn(key, vars);
    // loopcont26: n 此前以截断后 length+1 计，满 50 步后恒为 51
    // ——前端任务轮指纹（steps.length+last.n+title）因此把新一轮
    // 真工作误判成旧卡重放。单调计数独立于截断。
    managed.stepCounter++;
    managed.content.steps = [
      ...managed.content.steps.slice(-49),
      { n: managed.stepCounter, title, titleKey: key, ...(vars ? { titleVars: vars } : {}), status, at: Date.now() },
    ];
    this.setStepTitle(managed, key, vars);
  }

  private syncSite(managed: Managed): void {
    const session = managed.session;
    if (!session) return;
    managed.content.url = scrubUrl(session.url);
    managed.content.tabTitle = session.title;
    managed.content.site = { domain: domainOf(session.url) };
  }

  /** 步进后刷新缩略图：仅 bot 持有控制权时（接管期停更，T-6-05）。 */
  private async refreshThumbnail(managed: Managed): Promise<void> {
    if (managed.content.controlOwner !== "bot" || !managed.session) return;
    try {
      const png = await managed.session.screenshotPng();
      const size = managed.session.screenshotSize(png);
      const ref = this.attachments.put(png, size);
      managed.content.screenshot = ref;
    } catch {
      // 截图失败不拖垮动作本身：卡面保留上一张，步进结果照常。
    }
  }

  /* —— 控制权门控 —— */

  private async passGate(managed: Managed): Promise<void> {
    while (managed.content.controlOwner === "user" && !managed.isClosed) {
      await newPromise<void>((resolve) => {
        managed.gateWaiters.push(resolve);
      });
    }
    if (managed.isClosed) {
      throw new BrowserError("session-closed", "browser session was closed while waiting");
    }
    if (!managed.session) {
      throw new BrowserError("session-closed", "browser session is not available");
    }
  }

  /**
   * loopcont26: 同一浏览器会话的动作串行执行。此前并发工具调用
   * （async detach/多 run 同会话）可在同一页面上竞跑：navigate
   * 与 act 交错、pendingNote/dialogsSeen 互相踩、maybeWall 双开
   * 中断。串行链按会话排队，前一动作失败不堵后一动作。
   */
  private serialize<T>(managed: Managed, run: () => Promise<T>): Promise<T> {
    const result = managed.actionChain.then(run, run);
    managed.actionChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private takeNote(managed: Managed): string | undefined {
    const note = managed.pendingNote;
    managed.pendingNote = undefined;
    return note;
  }

  /* —— 动作面（工具经此进入） —— */

  private async beforeAction(managed: Managed): Promise<BrowserSession> {
    await managed.ready;
    await this.passGate(managed);
    this.armIdle(managed);
    return managed.session!;
  }

  private async afterAction(managed: Managed, withShot: boolean): Promise<void> {
    this.syncSite(managed);
    // 弹窗增量记步（session 层自动处理，这里把处理记录显形为步进）。
    const session = managed.session;
    if (session && session.dialogsHandled.length > managed.dialogsSeen) {
      for (let i = managed.dialogsSeen; i < session.dialogsHandled.length; i++) {
        const dialog = session.dialogsHandled[i]!;
        this.pushStep(managed, "dialogHandled", { type: dialog.type }, "done");
      }
      managed.dialogsSeen = session.dialogsHandled.length;
    }
    if (withShot) await this.refreshThumbnail(managed);
    this.emit(managed);
    // 注：用户摘要（接管交还/墙处理）不在此处取——它可能由紧随其后
    // 的 maybeWall 在本次动作内产生；各动作在 maybeWall 之后统一取。
  }

  async navigate(
    sessionId: string,
    actor: ActorRef | undefined,
    url: string,
  ): Promise<{ url: string; title: string; note?: string }> {
    const managed = this.sessionFor(sessionId, actor);
    return this.serialize(managed, () => this.navigateInner(sessionId, actor, url));
  }

  private async navigateInner(
    sessionId: string,
    actor: ActorRef | undefined,
    url: string,
  ): Promise<{ url: string; title: string; note?: string }> {
    const managed = this.sessionFor(sessionId, actor);
    const session = await this.beforeAction(managed);
    let result: { url: string; title: string };
    try {
      result = await session.navigate(url);
      this.pushStep(managed, "opened", { domain: domainOf(result.url) || result.url }, "done");
    } catch (error) {
      this.pushStep(managed, "openFailed", undefined, "failed");
      this.syncSite(managed);
      // T-194：失败页也是画面——导航失败（DNS/超时/被拒）时浏览器停在
      // 错误页上，卡面必须带这张截图，用户才看得见浏览器到底撞了什么；
      // 旧路径只记失败步、截图恒 null，托管对话里等于没画面。
      await this.refreshThumbnail(managed).catch(() => undefined);
      this.emit(managed);
      throw error;
    }
    await this.afterAction(managed, true);
    await this.maybeWall(managed);
    this.noteBrowserAction(managed, "browser_navigate", `navigate ${domainOf(result.url) || result.url}`, domainOf(result.url) || result.url);
    const note = this.takeNote(managed);
    return { ...result, ...(note ? { note } : {}) };
  }

  async observe(
    sessionId: string,
    actor: ActorRef | undefined,
  ): Promise<ObserveResult & { note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_observe");
    return this.serialize(managed, () => this.observeInner(sessionId, actor));
  }

  private async observeInner(
    sessionId: string,
    actor: ActorRef | undefined,
  ): Promise<ObserveResult & { note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_observe");
    const session = await this.beforeAction(managed);
    const result = await session.observe();
    this.pushStep(managed, "observed", undefined, "done");
    await this.afterAction(managed, false);
    await this.maybeWall(managed);
    this.noteBrowserAction(
      managed,
      "browser_observe",
      `observe ${domainOf(result.url) || result.url} (${result.tree.elements.length} elements)`,
      domainOf(result.url) || result.url,
    );
    const note = this.takeNote(managed);
    return { ...result, ...(note ? { note } : {}) };
  }

  async act(
    sessionId: string,
    actor: ActorRef | undefined,
    spec: ActSpec,
  ): Promise<ActResult & { note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_act");
    return this.serialize(managed, () => this.actInner(sessionId, actor, spec));
  }

  private async actInner(
    sessionId: string,
    actor: ActorRef | undefined,
    spec: ActSpec,
  ): Promise<ActResult & { note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_act");
    const session = await this.beforeAction(managed);
    let result: ActResult;
    try {
      result = await session.act(spec);
      this.pushStep(
        managed,
        spec.kind === "type" ? "typed"
          : spec.kind === "click" ? "clicked"
            : spec.kind === "press" ? "pressed"
              : spec.kind === "select" ? "selected"
                : "scrolled",
        spec.kind === "scroll" ? undefined : { target: result.target },
        "done",
      );
    } catch (error) {
      this.pushStep(managed, "actionFailed", { kind: spec.kind }, "failed");
      this.syncSite(managed);
      // T-194：与 navigate 失败同口径——动作失败也要留当时的画面。
      await this.refreshThumbnail(managed).catch(() => undefined);
      this.emit(managed);
      throw error;
    }
    await this.afterAction(managed, true);
    await this.maybeWall(managed);
    this.noteBrowserAction(
      managed,
      "browser_act",
      `${spec.kind} ${domainOf(result.url) || result.url}`,
      spec.ref ?? (domainOf(result.url) || result.url),
    );
    const note = this.takeNote(managed);
    return { ...result, ...(note ? { note } : {}) };
  }

  async extract(
    sessionId: string,
    actor: ActorRef | undefined,
  ): Promise<ExtractResult & { note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_extract");
    return this.serialize(managed, () => this.extractInner(sessionId, actor));
  }

  private async extractInner(
    sessionId: string,
    actor: ActorRef | undefined,
  ): Promise<ExtractResult & { note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_extract");
    const session = await this.beforeAction(managed);
    const result = await session.extract();
    this.pushStep(managed, "extracted", undefined, "done");
    await this.afterAction(managed, false);
    this.noteBrowserAction(
      managed,
      "browser_extract",
      `extract ${domainOf(result.url) || result.url} (text ${result.text.length} chars, ${result.links.length} links)`,
      domainOf(result.url) || result.url,
    );
    const note = this.takeNote(managed);
    return { ...result, ...(note ? { note } : {}) };
  }

  /** 主动截图（工具面）：接管期拒绝——画面归用户，不给模型留新截图。 */
  async screenshot(
    sessionId: string,
    actor: ActorRef | undefined,
  ): Promise<AttachmentRef & { note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_screenshot");
    return this.serialize(managed, () => this.screenshotInner(sessionId, actor));
  }

  private async screenshotInner(
    sessionId: string,
    actor: ActorRef | undefined,
  ): Promise<AttachmentRef & { note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_screenshot");
    const result = await this.screenshotOf(managed);
    // 动作摘要只记工具面截图：眼睛捕获面走 screenshotExisting
    // 共用 screenshotOf，不许冒充 browser_screenshot 动作入轨迹。
    const pageUrl = managed.session?.url ?? "";
    this.noteBrowserAction(
      managed,
      "browser_screenshot",
      `screenshot ${domainOf(pageUrl) || pageUrl} (${result.width}x${result.height})`,
      domainOf(pageUrl) || pageUrl,
    );
    return result;
  }

  /**
   * 只拍已在会话（眼睛捕获面专用）：没有活会话就响亮抛
   * no-browser-session，**绝不为捕获拉起新会话**。眼睛的 scan
   * 采样若经 screenshot() 懒建会话，机器人关浏览器后采样 tick
   * 会静默重建一个无人拥有的会话（远程名额/本地进程双漏，
   * 1.8.33 修复）；捕获面契约本就是「无会话回 null/抛错」，
   * 建会话只许发生在浏览器工具面。
   */
  async screenshotExisting(
    sessionId: string,
    _actor: ActorRef | undefined,
  ): Promise<AttachmentRef & { note?: string }> {
    const managed = this.bySession.get(sessionId);
    if (!managed || managed.isClosed) {
      throw new BrowserError(
        "no-browser-session",
        "there is no live browser session for this conversation to capture from; open a page with the browser tools first (capturing never starts a browser on its own)",
      );
    }
    return this.screenshotOf(managed);
  }

  private async screenshotOf(managed: Managed): Promise<AttachmentRef & { note?: string }> {
    const session = await this.beforeAction(managed);
    const png = await session.screenshotPng();
    const size = session.screenshotSize(png);
    const ref = this.attachments.put(png, size);
    managed.content.screenshot = ref;
    this.pushStep(managed, "screenshot", undefined, "done");
    await this.afterAction(managed, false);
    const note = this.takeNote(managed);
    return { ...ref, ...(note ? { note } : {}) };
  }

  /**
   * 保险库填表：域名校验→服务端填表→入账（只记 ref 与域名）。
   * 凭据值从保险库直达 session.fillLogin，不经本方法之外任何面。
   */
  async login(
    sessionId: string,
    actor: ActorRef | undefined,
    credentialRef: string,
  ): Promise<{ domain: string; submitted: boolean; note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_login");
    return this.serialize(managed, () => this.loginInner(sessionId, actor, credentialRef));
  }

  private async loginInner(
    sessionId: string,
    actor: ActorRef | undefined,
    credentialRef: string,
  ): Promise<{ domain: string; submitted: boolean; note?: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_login");
    const session = await this.beforeAction(managed);
    const credential = this.vault.get(credentialRef);
    if (!credential) {
      throw new BrowserError(
        "unknown-credential",
        `no credential stored under ref "${credentialRef}"`,
      );
    }
    const currentDomain = domainOf(session.url);
    if (currentDomain !== credential.domain) {
      this.log.append(sessionId, EventTypes.BrowserLogin, {
        activityId: managed.activityId,
        ref: credentialRef,
        domain: credential.domain,
        outcome: "domain-mismatch",
        currentDomain,
      }, managed.actor);
      throw new BrowserError(
        "credential-domain-mismatch",
        `credential "${credentialRef}" is registered for ${credential.domain} but the current page is on ${currentDomain || "(no page)"}; refusing to fill`,
      );
    }
    const outcome = await session.fillLogin({
      username: credential.username,
      password: credential.password,
    });
    this.log.append(sessionId, EventTypes.BrowserLogin, {
      activityId: managed.activityId,
      ref: credentialRef,
      domain: credential.domain,
      outcome: outcome.submitted ? "filled-submitted" : "filled",
    }, managed.actor);
    this.pushStep(managed, "loginFilled", { domain: credential.domain }, "done");
    await this.afterAction(managed, true);
    this.noteBrowserAction(managed, "browser_login", `login ${credential.domain}`, credential.domain);
    const note = this.takeNote(managed);
    return {
      domain: credential.domain,
      submitted: outcome.submitted,
      ...(note ? { note } : {}),
    };
  }

  /* —— 登录墙 / CAPTCHA：自动暂停交用户 —— */

  private async maybeWall(managed: Managed): Promise<void> {
    const session = managed.session;
    if (!session || managed.isClosed) return;
    if (managed.content.controlOwner === "user") return; // 用户正操作，不叠中断
    const walls = await session.detectWalls().catch(() => undefined);
    if (!walls || (!walls.loginWall && !walls.captchaWall)) return;
    const reason = walls.loginWall ? "login-wall" : "captcha-wall";
    managed.content.status = "waiting_user";
    this.setStepTitle(managed, walls.loginWall ? "waitLogin" : "waitCaptcha");
    this.emit(managed);
    if (!this.hub) {
      throw new BrowserError(
        "wall-unresolved",
        `the page presents a ${reason} and no user channel is attached to resolve it`,
      );
    }
    let promise: Promise<InterruptResolution>;
    try {
      ({ promise } = this.hub.open({
      sessionId: managed.sessionId,
      kind: "login",
      detail: {
        activityId: managed.activityId,
        reason,
        url: scrubUrl(session.url),
        domain: domainOf(session.url),
      },
      timeoutMs: this.loginTimeoutMs,
      ...(managed.actor ? { actor: managed.actor } : {}),
      }));
    } catch (error) {
      // loopcont26: hub.open 抛错时 status 已翻 waiting_user——
      // 不复位则卡面永挂等待、idle 保活永不回收。
      if (!managed.isClosed) {
        managed.content.status = "working";
        this.emit(managed);
      }
      throw error;
    }
    const resolution = await promise;
    if (managed.isClosed) {
      throw new BrowserError("session-closed", "browser session closed while waiting for the user");
    }
    managed.content.status = "working";
    this.setStepTitle(managed, "userHandled");
    this.emit(managed);
    if (resolution.decision !== "confirm") {
      throw new BrowserError(
        "wall-unresolved",
        `the ${reason} was not resolved (decision: ${resolution.decision}); the user did not complete it`,
      );
    }
    managed.pendingNote =
      `用户已亲自处理${walls.loginWall ? "登录" : "人机验证"}：${resolution.userSummary ?? "已确认完成"}`;
    if (walls.loginWall) {
      managed.pendingNote += `。${this.vaultNote(domainOf(session.url))}`;
    }
  }

  /**
   * 保险库口径（T-156）：登录墙处理完后如实告诉模型本站凭据在不在
   * 库里——在库给出 ref（模型可据此调 browser_login 自动填入），
   * 不在库明说没存过、本次未做自动填入。此前墙回执对保险库只字
   * 不提，用户无从知道「没存过这个站的密码」。只带 ref 与域名
   * （保险库的可见面口径），凭据本体永不出现。
   */
  private vaultNote(domain: string): string {
    const cred = this.vault.list().find((entry) => entry.domain === domain);
    return cred
      ? `保险库里存有 ${domain} 的凭据（ref "${cred.ref}"），下次可用 browser_login 自动填入`
      : `保险库里没有 ${domain} 的凭据，本次未做自动填入；如需下次自动登录，请提醒用户先把该站密码存入保险库`;
  }

  /* —— 接管（单控制者独占） —— */

  /**
   * 用户接管：同步裁决（校验＋翻转同 tick 完成，双端并发只有先到者
   * 得手）；bot 后续动作经 passGate 阻塞到交还。返回中断 id——交还
   * 经既有 resume 通道（decision=confirm＋userSummary）完成。
   */
  requestControl(sessionId: string, activityId: string, userId: string): { interruptId: string } {
    const managed = this.getManaged(sessionId, activityId);
    if (!managed) throw new ControlError("unknown-activity", `unknown browser activity "${activityId}"`);
    if (userId !== managed.ownerUserId) {
      throw new ControlError("forbidden", "only the session owner can take control of this browser");
    }
    if (!this.hub) {
      throw new ControlError("hub-unavailable", "no interrupt channel attached; takeover is unavailable (fail-closed)");
    }
    if (managed.isClosed || ["completed", "failed", "ended"].includes(managed.content.status)) {
      throw new ControlError("not-active", `browser activity is ${managed.content.status}; cannot take control`);
    }
    if (managed.content.controlOwner === "user") {
      throw new ControlError("already-controlled", "the user already holds control of this browser");
    }
    managed.content.controlOwner = "user";
    managed.content.status = "paused";
    this.setStepTitle(managed, "userActing");
    this.emit(managed);
    this.log.append(sessionId, EventTypes.BrowserControl, {
      activityId,
      from: "bot",
      to: "user",
      by: userId,
    }, managed.actor);
    let opened: { id: string; promise: Promise<InterruptResolution> };
    try {
      opened = this.hub.open({
      sessionId,
      kind: "takeover",
      detail: {
        activityId,
        schema: TAKEOVER_RESUME_SCHEMA,
        from: "bot",
        to: "user",
      },
      timeoutMs: this.takeoverTimeoutMs,
      ...(managed.actor ? { actor: managed.actor } : {}),
      });
    } catch (error) {
      // loopcont26: hub.open 抛错时控制权已翻 user 且无交还通道
      // ——bot 动作经 passGate 永挂。回滚到 bot 并放行等待者。
      managed.content.controlOwner = "bot";
      managed.content.status = "working";
      this.setStepTitle(managed, "userReturned");
      this.emit(managed);
      for (const waiter of managed.gateWaiters.splice(0)) waiter();
      throw error;
    }
    const { id, promise } = opened;
    managed.pendingTakeover = { interruptId: id, by: userId };
    void promise.then((resolution) => this.finishTakeover(managed, resolution));
    return { interruptId: id };
  }

  private finishTakeover(managed: Managed, resolution: InterruptResolution): void {
    if (managed.isClosed) return;
    const by = managed.pendingTakeover?.by ?? managed.ownerUserId;
    managed.pendingTakeover = undefined;
    managed.content.controlOwner = "bot";
    managed.content.status = "working";
    this.setStepTitle(managed, "userReturned");
    const summary =
      resolution.userSummary ??
      (resolution.decision === "timeout" ? "接管超时，自动交还" : "用户已交还控制（未附摘要）");
    managed.pendingNote = `用户接管期间的操作摘要：${summary}`;
    this.log.append(managed.sessionId, EventTypes.BrowserControl, {
      activityId: managed.activityId,
      from: "user",
      to: "bot",
      by,
      decision: resolution.decision,
      ...(resolution.userSummary !== undefined ? { userSummary: resolution.userSummary } : {}),
    }, managed.actor);
    this.emit(managed);
    for (const waiter of managed.gateWaiters.splice(0)) waiter();
  }

  /**
   * loopcont36: 模型主动请用户接管（browser_takeover 工具）。
   * 须有活会话（loop184 纪律：不拉起新浏览器）；status=waiting_user
   * 卡保留，用户操作后 confirm 交还、pendingNote 回注模型续跑。
   * cancel/timeout 诚实抛 wall-unresolved，不假装完成。
   */
  async requestUserTakeover(
    sessionId: string,
    actor: ActorRef | undefined,
    reason: string,
  ): Promise<{ note: string; url: string; domain: string }> {
    const managed = this.existingSessionFor184(sessionId, actor, "browser_takeover");
    return this.serialize(managed, async () => {
      const session = await this.beforeAction(managed);
      if (managed.content.controlOwner === "user")
        throw new BrowserError("already-controlled", "the user already holds control of this browser");
      if (!this.hub)
        throw new BrowserError("wall-unresolved", "no user channel is attached for takeover");
      managed.content.status = "waiting_user";
      this.setStepTitle(managed, "waitLogin");
      this.emit(managed);
      let promise: Promise<InterruptResolution>;
      try {
        ({ promise } = this.hub.open({
          sessionId: managed.sessionId,
          kind: "login",
          detail: {
            activityId: managed.activityId,
            reason: "model-requested-takeover",
            takeoverReason: reason.slice(0, 500),
            url: scrubUrl(session.url),
            domain: domainOf(session.url),
          },
          timeoutMs: this.loginTimeoutMs,
          ...(managed.actor ? { actor: managed.actor } : {}),
        }));
      } catch (error) {
        if (!managed.isClosed) { managed.content.status = "working"; this.emit(managed); }
        throw error;
      }
      const resolution = await promise;
      if (managed.isClosed)
        throw new BrowserError("session-closed", "browser session closed while waiting for the user");
      managed.content.status = "working";
      this.setStepTitle(managed, "userHandled");
      this.emit(managed);
      if (resolution.decision !== "confirm")
        throw new BrowserError("wall-unresolved",
          `the user did not complete the takeover step (decision: ${resolution.decision}); do not pretend it was done`);
      const note = `用户已接管并完成：${resolution.userSummary ?? "已确认完成"}（模型请求原因：${reason.slice(0, 200)}）`;
      managed.pendingNote = note;
      this.noteBrowserAction(managed, "browser_takeover", `takeover ${domainOf(session.url) || session.url}`, domainOf(session.url) || session.url);
      return { note: this.takeNote(managed) ?? note, url: session.url, domain: domainOf(session.url) };
    });
  }

  /**
   * loopcont36: 独立会话打印 PDF（不绑对话会话、用完关闭）。
   * 远程后端走韩国 Chrome；本地无 Chromium 时诚实抛错由调用方降级。
   */
  /* loopcont37: PDF prints share the Korea Chrome quota with live
     browser sessions — serialize prints through one chain so a burst
     of create_document pdf calls cannot starve/starve-out sessions. */
  private pdfChain37: Promise<unknown> = promiseResolve();
  async printHtmlToPdf(html: string): Promise<Buffer> {
    const run = this.pdfChain37.then(() => this.printHtmlToPdfInner37(html));
    this.pdfChain37 = run.catch(() => undefined);
    return run;
  }
  private async printHtmlToPdfInner37(html: string): Promise<Buffer> {
    const session = this.remoteAllocator
      ? await BrowserSession.launchRemote(this.remoteAllocator, {
          viewport: this.viewport,
          navigationTimeoutMs: this.remoteNavigationTimeoutMs,
          cdpConnectTimeoutMs: this.remoteCdpConnectTimeoutMs,
        })
      : await BrowserSession.launch({
          viewport: this.viewport,
          ...(this.executable ? { executable: this.executable } : {}),
        });
    try {
      return await session.printHtmlToPdf(html);
    } finally {
      await session.close().catch(() => undefined);
    }
  }

  /* —— viewer：帧面与输入面 —— */

  /** viewer 帧（解码缓存）：RFB 源从此取最新 RGBA 帧。 */
  viewerFrame(managed: Managed): { width: number; height: number; rgba: Buffer; at: number } | undefined {
    const session = managed.session;
    if (!session) return undefined;
    const frame = session.getLatestFrame();
    if (!frame) return undefined;
    if (managed.frameCache && managed.frameCache.at === frame.at) return managed.frameCache;
    try {
      const decoded = decodePng(frame.png);
      managed.frameCache = {
        at: frame.at,
        width: decoded.width,
        height: decoded.height,
        rgba: decoded.rgba,
      };
      return managed.frameCache;
    } catch {
      return undefined;
    }
  }

  private readonly viewerPolls = new Map<string, ReturnType<typeof setInterval>>();

  /** viewer 接入：开始帧流（幂等）。
   *  首帧兜底（2026-12-14 黑屏修复）：旧实现种子只刷卡面缩略图、
   *  不喂 latestFrame，screencast 对静态页又不出帧，viewer 永远黑。
   *  现在截图直接 seedFrame；且帧龄超过 2.5s 就补拍一张——
   *  screencast 挂了/静态页也保持有画面（约 1fps 兜底，真帧流
   *  正常时补拍不触发）。补拍只喂 viewer，不进模型截图面。 */
  async viewerAttach(managed: Managed): Promise<void> {
    await managed.ready;
    const session = managed.session;
    if (!session) return;
    await session.startFrames(() => undefined).catch(() => undefined);
    const seed = async (): Promise<void> => {
      const png = await session.screenshotPng().catch(() => undefined);
      if (png) session.seedFrame(png);
    };
    if (!session.getLatestFrame()) await seed();
    if (!this.viewerPolls.has(managed.activityId)) {
      const timer = setIntervalValue(() => {
        const frame = session.getLatestFrame();
        if (!frame || Date.now() - frame.at > 2500) void seed();
      }, 1200);
      timer.unref?.();
      this.viewerPolls.set(managed.activityId, timer);
    }
  }

  async viewerDetach(managed: Managed): Promise<void> {
    const timer = this.viewerPolls.get(managed.activityId);
    if (timer) { clearIntervalValue(timer); this.viewerPolls.delete(managed.activityId); }
    await managed.session?.stopFrames().catch(() => undefined);
  }

  /**
   * viewer 输入落点：仅当用户持有控制权时才执行（看≠控，T-6-04）；
   * 非控制期输入一律丢弃并返回 false。
   */
  viewerPointer(managed: Managed, x: number, y: number, mask: number): boolean {
    if (managed.content.controlOwner !== "user" || !managed.session) return false;
    const session = managed.session;
    const prevMask = managed.content ? (this.pointerMasks.get(managed.activityId) ?? 0) : 0;
    this.pointerMasks.set(managed.activityId, mask);
    const buttons: ("left" | "middle" | "right")[] = ["left", "middle", "right"];
    void (async () => {
      for (let bit = 0; bit < 3; bit++) {
        const was = (prevMask & (1 << bit)) !== 0;
        const is = (mask & (1 << bit)) !== 0;
        if (is && !was) await session.dispatchPointer("down", x, y, buttons[bit]!, mask).catch(() => undefined);
        else if (!is && was) await session.dispatchPointer("up", x, y, buttons[bit]!, mask).catch(() => undefined);
      }
      // 滚轮位（bit3 上滚/bit4 下滚）：按下沿触发一次滚动。
      if (mask & 8 && !(prevMask & 8)) await session.dispatchWheel(x, y, -600).catch(() => undefined);
      if (mask & 16 && !(prevMask & 16)) await session.dispatchWheel(x, y, 600).catch(() => undefined);
      if (mask === prevMask || (mask & 0x7) === (prevMask & 0x7)) {
        if ((mask & 0x7) === 0) await session.dispatchPointer("move", x, y, "none", mask).catch(() => undefined);
      }
    })();
    return true;
  }

  private readonly pointerMasks = new Map<string, number>();

  viewerKey(managed: Managed, keyName: string, down: boolean): boolean {
    if (managed.content.controlOwner !== "user" || !managed.session) return false;
    void managed.session.dispatchKey(keyName, down).catch(() => undefined);
    return true;
  }

  /* —— viewer 链接 —— */

  /** 签发一次性 viewer 链接：事件入账只记哈希（T-6-09），明文只经钩子与响应外传。 */
  mintViewerLink(
    sessionId: string,
    activityId: string,
    userId: string,
    ttlMs = 120_000,
  ): { linkId: string; url: string; expiresAt: number } {
    const managed = this.getManaged(sessionId, activityId);
    if (!managed) throw new ControlError("unknown-activity", `unknown browser activity "${activityId}"`);
    if (userId !== managed.ownerUserId) {
      throw new ControlError("forbidden", "only the session owner can open a viewer link for this browser");
    }
    const minted = this.links.mint({ sessionId, activityId, userId, ttlMs });
    this.viewerLinkHook?.({ linkId: minted.linkId, url: minted.url, expiresAt: minted.expiresAt });
    this.log.append(sessionId, EventTypes.BrowserViewerLink, {
      activityId,
      linkId: minted.linkId,
      tokenHash: minted.tokenHash,
      expiresAt: minted.expiresAt,
    }, managed.actor);
    return { linkId: minted.linkId, url: minted.url, expiresAt: minted.expiresAt };
  }
}

/* —— viewer 链接服务（一次性短 TTL＋领取派生会话密钥） —— */

interface LinkRecord {
  linkId: string;
  tokenHash: string;
  sessionId: string;
  activityId: string;
  userId: string;
  expiresAt: number;
  claimed: boolean;
}

export interface ViewerSessionGrant {
  wsKey: string;
  sessionId: string;
  activityId: string;
  userId: string;
  expiresAt: number;
}

interface ViewerSessionRecord extends ViewerSessionGrant {
  activeWs: number;
}

export type ClaimVerdict =
  | { ok: true; grant: ViewerSessionGrant }
  | { ok: false; code: "unknown" | "expired" | "used" };

export class ViewerLinks {
  private readonly links = new Map<string, LinkRecord>();
  private readonly grants = new Map<string, ViewerSessionRecord>();
  private counter = 0;

  /** loopcont26: 过期链接/授权顺手清理，两表不许只增不减。 */
  private pruneExpired(): void {
    const now = Date.now();
    // 保留过期 1 小时内的记录：claim 对刚过期链接仍须回
    // "expired" 而非 "unknown"（既有口径），只清陈年记录。
    for (const [key, record] of this.links) {
      if (now > record.expiresAt + 3_600_000) this.links.delete(key);
    }
    for (const [key, grant] of this.grants) {
      if (now > grant.expiresAt + 3_600_000 && grant.activeWs === 0) this.grants.delete(key);
    }
  }

  mint(input: {
    sessionId: string;
    activityId: string;
    userId: string;
    ttlMs: number;
  }): { linkId: string; token: string; tokenHash: string; url: string; expiresAt: number } {
    this.pruneExpired();
    const token = randomBytes(32).toString("base64url");
    const linkId = `vlink-${++this.counter}-${randomBytes(3).toString("hex")}`;
    // loopcont26: TTL 上限钳制——天文数字/NaN 不许签出永不过期
    // 链接；负数生来过期是 fail-closed 既有口径，保留。
    const ttlMs = Number.isFinite(input.ttlMs)
      ? Math.min(input.ttlMs, 600_000)
      : 120_000;
    const expiresAt = Date.now() + ttlMs;
    const tokenHash = hashToken(token);
    this.links.set(tokenHash, {
      linkId,
      tokenHash,
      sessionId: input.sessionId,
      activityId: input.activityId,
      userId: input.userId,
      expiresAt,
      claimed: false,
    });
    return { linkId, token, tokenHash, url: `/viewer/${token}`, expiresAt };
  }

  /** 领取：一次性——成功即废原链接，派生 viewer 会话（wsKey＋到期）。 */
  claim(token: string, viewerTtlMs = 600_000): ClaimVerdict {
    this.pruneExpired();
    const record = this.links.get(hashToken(token));
    if (!record) return { ok: false, code: "unknown" };
    if (Date.now() > record.expiresAt) return { ok: false, code: "expired" };
    if (record.claimed) return { ok: false, code: "used" };
    record.claimed = true;
    const viewerTtl = Number.isFinite(viewerTtlMs)
      ? Math.min(viewerTtlMs, 3_600_000)
      : 600_000;
    const wsKey = randomBytes(32).toString("base64url");
    const grant: ViewerSessionRecord = {
      wsKey,
      sessionId: record.sessionId,
      activityId: record.activityId,
      userId: record.userId,
      expiresAt: Date.now() + viewerTtl,
      activeWs: 0,
    };
    this.grants.set(wsKey, grant);
    const { activeWs: _ignored, ...pub } = grant;
    return { ok: true, grant: pub };
  }

  /** WS 握手校验：key 存在、未过期、userId 与签发绑定一致。 */
  validateWs(wsKey: string, userId: string): ViewerSessionGrant | undefined {
    const grant = this.grants.get(wsKey);
    if (!grant) return undefined;
    if (Date.now() > grant.expiresAt) return undefined;
    if (grant.userId !== userId) return undefined;
    const { activeWs: _ignored, ...pub } = grant;
    return pub;
  }

  /** 同一 viewer 会话同一时刻只许一条活跃 WS（并发第二条拒）。 */
  acquireWs(wsKey: string): boolean {
    const grant = this.grants.get(wsKey);
    if (!grant || Date.now() > grant.expiresAt) return false;
    if (grant.activeWs > 0) return false;
    grant.activeWs++;
    return true;
  }

  releaseWs(wsKey: string): void {
    const grant = this.grants.get(wsKey);
    if (grant && grant.activeWs > 0) grant.activeWs--;
  }
}
