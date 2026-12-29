// 手机伴随端参考客户端（身体 B4）：「轻伴随桥」裁断的协议
// 参考实现——用框架自有原语（DeviceIdentity 签名、signRemote-
// Headers 规范串、beginSecureHandshake 握手）把配对→推帧→
// 审批 watch/裁决全链走通。未来 Android 伴随端按同一协议契
// 约实现（契约＋行为规约见 docs/phone-companion-contract.md）；
// 本客户端是契约的活文档与盒测驱动，不冒充真 App（Android
// 生命周期/MediaProjection/Keystore 等平台面不在此实现内）。
//
// 纪律对齐服务端：签名先于一切已配对调用；E2E 会话可选
// （secure=optional 装配下明文签名模式同样成立）；错误以服
// 务端 code 原样带回（PhoneChannelError.code），不靠文案匹配。

import { signRemoteHeaders } from "./channel.js";
import type { DeviceIdentity } from "./identity.js";
import type {
  PhoneActionRecord,
  PhoneActionReportStatus,
  PhoneObservation,
} from "./phone-actions.js";
import type { PhoneApprovalView } from "./phone-approvals.js";
import type { PhoneTaskControlAction, PhoneTaskListView } from "./phone-tasks.js";
import { beginSecureHandshake, type SecureSession } from "./secure-channel.js";

export class PhoneChannelError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PhoneChannelError";
    this.status = status;
    this.code = code;
  }
}

export interface PhoneDesktopInfo {
  name: string;
  version: string;
  deviceId: string;
  fingerprint: string;
  publicKeyPem?: string;
}

export interface PhoneFrameReceipt {
  ok: true;
  stored: boolean;
  skipped?: string;
  mediaType?: string;
  bytes?: number;
}

export interface PhoneWatchResult {
  ok: true;
  revision: number;
  pending: PhoneApprovalView[];
  timedOut: boolean;
}

/** B5 动作投递 watch 回执。 */
export interface PhoneActionWatchResult {
  ok: true;
  revision: number;
  actions: PhoneActionRecord[];
  timedOut: boolean;
}

/** B5 长程面 watch 回执。 */
export interface PhoneTaskWatchResult extends PhoneTaskListView {
  ok: true;
  revision: number;
  timedOut: boolean;
}

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

export interface PhoneCompanionOptions {
  /** fetch 注入（测试/非标准宿主用）；缺省全局 fetch。 */
  fetchImpl?: FetchImpl;
}

export class PhoneCompanionClient {
  private readonly baseUrl: string;
  private readonly identity: DeviceIdentity;
  private readonly fetchImpl: FetchImpl;
  private session: SecureSession | null = null;

  constructor(baseUrl: string, identity: DeviceIdentity, options: PhoneCompanionOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.identity = identity;
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  }

  get deviceId(): string {
    return this.identity.deviceId;
  }

  get publicKeyPem(): string {
    return this.identity.publicKeyPem;
  }

  /** 未认证发现面：连入前核对「是自家那台」（指纹钉扎）。 */
  async info(): Promise<PhoneDesktopInfo & { protocol: number }> {
    const json = await this.rawJson("GET", "/v1/info");
    return json as unknown as PhoneDesktopInfo & { protocol: number };
  }

  /** 凭配对码挂 pending（码在服务端即时消费，确认与否都不复活）。 */
  async requestPairing(code: string, name: string): Promise<{ requestId: string; expiresAt: number }> {
    const json = await this.rawJson("POST", "/v1/pair/request", {
      code,
      name,
      publicKey: this.identity.publicKeyPem,
    });
    return { requestId: String(json.requestId), expiresAt: Number(json.expiresAt) };
  }

  /** 轮询配对结果：pending / paired（带桌面信息）/ gone。 */
  async pairingStatus(requestId: string): Promise<{ status: string; deviceId?: string; desktop?: PhoneDesktopInfo }> {
    const json = await this.rawJson("GET", `/v1/pair/status?requestId=${encodeURIComponent(requestId)}`);
    return {
      status: String(json.status),
      ...(typeof json.deviceId === "string" ? { deviceId: json.deviceId } : {}),
      ...(json.desktop && typeof json.desktop === "object" ? { desktop: json.desktop as PhoneDesktopInfo } : {}),
    };
  }

  /**
   * 建 E2E 加密会话：initiation 经签名护送（POST /v1/session），
   * response 以桌面公钥验签后完成握手。此后本客户端的已配对
   * 调用自动走加密模式（POST 体 seal、响应 open）。桌面信息
   * 须带 publicKeyPem（配对完成回执/info 面取得），缺失响亮
   * 抛错——验不了对端就不建会话，不许降级假装加密。
   */
  async openSecureSession(desktop: PhoneDesktopInfo): Promise<void> {
    if (!desktop.publicKeyPem) {
      throw new Error("phone-client: desktop info carries no publicKeyPem; cannot verify the handshake response");
    }
    const handshake = beginSecureHandshake(this.identity, {
      deviceId: desktop.deviceId,
      publicKeyPem: desktop.publicKeyPem,
    });
    const bodyText = JSON.stringify(handshake.initiation());
    const json = await this.rawJson("POST", "/v1/session", undefined, {
      rawBody: bodyText,
      headers: signRemoteHeaders(this.identity, { method: "POST", path: "/v1/session", body: bodyText }),
    });
    const response = json.response as Parameters<typeof handshake.complete>[0];
    this.session = handshake.complete(response);
  }

  /** 关 E2E 会话（本地丢弃；服务端会话按 TTL 自过期）。 */
  closeSecureSession(): void {
    this.session = null;
  }

  get secureSessionActive(): boolean {
    return this.session !== null && !this.session.isExpired();
  }

  /**
   * 推一帧手机屏：dataBase64 为真帧字节；secureSurface=true
   * 只报「安全屏跳过」不带帧（伴随端在 FLAG_SECURE 界面下
   * 的如实上报形态）。回执 stored/skipped 原样带回。
   */
  async pushFrame(input: { dataBase64?: string; secureSurface?: boolean }): Promise<PhoneFrameReceipt> {
    const json = await this.signedJson("POST", "/v1/phone/frame", {
      ...(input.dataBase64 !== undefined ? { dataBase64: input.dataBase64 } : {}),
      ...(input.secureSurface !== undefined ? { secureSurface: input.secureSurface } : {}),
    });
    return json as unknown as PhoneFrameReceipt;
  }

  /** 待批列表（手机视图，服务端已消毒）。 */
  async listApprovals(): Promise<{ revision: number; pending: PhoneApprovalView[] }> {
    const json = await this.signedJson("GET", "/v1/approvals");
    return { revision: Number(json.revision), pending: json.pending as PhoneApprovalView[] };
  }

  /**
   * 长轮询 watch：revision 与 since 不同（或挂起期间一变）即
   * 回新列表；到点回 timedOut=true、列表照给——客户端应立即
   * 以回执 revision 为新 since 重连（行为规约见契约文档）。
   */
  async watchApprovals(since: number, timeoutMs = 30_000): Promise<PhoneWatchResult> {
    const path = `/v1/approvals/watch?since=${encodeURIComponent(String(since))}&timeoutMs=${encodeURIComponent(String(timeoutMs))}`;
    const json = await this.signedJson("GET", path);
    return json as unknown as PhoneWatchResult;
  }

  /** 经手机裁决一票（approver 由服务端按认证设备落账，本端不自报）。 */
  async resolveApproval(input: {
    interruptId: string;
    decision: string;
    reason?: string;
    choiceId?: string;
  }): Promise<{ interruptId: string; decision: string; resolvedAt: number }> {
    const json = await this.signedJson("POST", "/v1/approvals/resolve", { ...input });
    return json as unknown as { interruptId: string; decision: string; resolvedAt: number };
  }

  /** 信任名册（已配对设备可查；公钥为验签材料本就公开）。 */
  async roster(): Promise<unknown[]> {
    const json = await this.signedJson("GET", "/v1/roster");
    return json.devices as unknown[];
  }

  /* —— 身体 B5：手机操作投递面 —— */

  /** 本设备当前可领的已批动作（queued 且定向本设备）。 */
  async listActions(): Promise<{ revision: number; actions: PhoneActionRecord[] }> {
    const json = await this.signedJson("GET", "/v1/phone/actions");
    return { revision: Number(json.revision), actions: json.actions as PhoneActionRecord[] };
  }

  /**
   * 动作投递 watch（长轮询）：有新可领动作即回；到点回
   * timedOut=true——客户端以回执 revision 为新 since 立即重连
   * （与审批 watch 同一重连规约，见契约文档 B5 章）。
   */
  async watchActions(since: number, timeoutMs = 30_000): Promise<PhoneActionWatchResult> {
    const path = `/v1/phone/actions/watch?since=${encodeURIComponent(String(since))}&timeoutMs=${encodeURIComponent(String(timeoutMs))}`;
    const json = await this.signedJson("GET", path);
    return json as unknown as PhoneActionWatchResult;
  }

  /** 领取一个动作（单领先到者胜；领后执行租约开始计时）。 */
  async claimAction(actionId: string): Promise<PhoneActionRecord> {
    const json = await this.signedJson("POST", "/v1/phone/actions/claim", { actionId });
    return json.action as PhoneActionRecord;
  }

  /**
   * 回报执行结果：done/failed/refused＋可选动作后观察。观察里
   * 报 secureSurface=true（或 refused＋code=secure-surface）
   * 时框架落「安全屏禁操作」明示终态——伴随端在 FLAG_SECURE
   * 面上必须这样报，不许重试绕过。
   */
  async reportActionResult(input: {
    actionId: string;
    status: PhoneActionReportStatus;
    code?: string;
    note?: string;
    observation?: PhoneObservation;
  }): Promise<PhoneActionRecord> {
    const json = await this.signedJson("POST", "/v1/phone/actions/result", { ...input });
    return json.action as PhoneActionRecord;
  }

  /* —— 身体 B5：手机长程面 —— */

  /** 长程面投影：目标账本进度＋接续点、在飞 run 状态。 */
  async listTasks(): Promise<PhoneTaskListView & { revision: number }> {
    const json = await this.signedJson("GET", "/v1/phone/tasks");
    return json as unknown as PhoneTaskListView & { revision: number };
  }

  /** 长程面 watch（长轮询）：投影 revision 变即回新投影。 */
  async watchTasks(since: number, timeoutMs = 30_000): Promise<PhoneTaskWatchResult> {
    const path = `/v1/phone/tasks/watch?since=${encodeURIComponent(String(since))}&timeoutMs=${encodeURIComponent(String(timeoutMs))}`;
    const json = await this.signedJson("GET", path);
    return json as unknown as PhoneTaskWatchResult;
  }

  /** 对活 run 下控制指令（pause/resume/cancel；签名即主人授权）。 */
  async controlTask(input: {
    sessionId: string;
    action: PhoneTaskControlAction;
  }): Promise<{ controlled: string; sessionId: string }> {
    const json = await this.signedJson("POST", "/v1/phone/tasks/control", { ...input });
    return json as unknown as { controlled: string; sessionId: string };
  }

  /* —— 内部 —— */

  private async rawJson(
    method: string,
    path: string,
    body?: unknown,
    options: { rawBody?: string; headers?: Record<string, string> } = {},
  ): Promise<Record<string, unknown>> {
    const bodyText = options.rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined);
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      ...(bodyText !== undefined
        ? { headers: { "content-type": "application/json", ...(options.headers ?? {}) }, body: bodyText }
        : options.headers
          ? { headers: options.headers }
          : {}),
    });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok || json.ok === false) {
      throw new PhoneChannelError(
        response.status,
        typeof json.code === "string" ? json.code : "channel-error",
        typeof json.error === "string" ? json.error : `channel request failed (${response.status})`,
      );
    }
    return json;
  }

  /**
   * 已配对调用：签名恒在（签名对象是线上字节）；有 E2E 会话
   * 时 POST 体先 seal 再签、响应 envelope 先验签再 open——与
   * 服务端「先签后解」口径对位。
   */
  private async signedJson(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const session = this.secureSessionActive ? this.session : null;
    let bodyText: string | undefined;
    if (method !== "GET" && body !== undefined) {
      bodyText = session
        ? JSON.stringify(session.seal(JSON.stringify(body)))
        : JSON.stringify(body);
    }
    const headers: Record<string, string> = {
      ...signRemoteHeaders(this.identity, { method, path, body: bodyText ?? "" }),
      ...(session ? { "x-botwork-session": session.sessionId } : {}),
    };
    const json = await this.rawJson(method, path, undefined, {
      ...(bodyText !== undefined ? { rawBody: bodyText } : {}),
      headers,
    });
    if (session && json.encrypted === true && json.envelope && typeof json.envelope === "object") {
      const opened = session.open(json.envelope as Parameters<SecureSession["open"]>[0]);
      return JSON.parse(opened.toString("utf8")) as Record<string, unknown>;
    }
    return json;
  }
}
