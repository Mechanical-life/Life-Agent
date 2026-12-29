// Bot Work 运行时装配（批 9）：把二代内核装配成一个用户侧运行时实例——
// 事件日志（单一事实源）＋治理策略（能力缝注入）＋轨迹留存＋评估存储＋
// 迭代账本，统一落在一个 dataDir 下、互不串扰。
// 本批只做装配与地基：配对连入在批 13，账本与真实循环的接线在批 12。
// 进程常驻/打包形态在批 10（daemon.ts/service.ts/entry.ts），启动路径
// 自批 10 起含轨迹对账补封（P2-9-04，见 start/recoverTrajectories）。
// 治理姿态在此处一次性注入能力缝，各层本体不感知姿态（双轨策略层约束，见 policy.ts）。
// 批 11 装配扩展：可选 localModels 面——硬件探测→模型计划→逐组水位
// 守卫（guard.ts）→档位落定/切换入事件日志（系统会话）＋本地优先链
// 解析（modelChain）。不传 localModels 时行为与批 10 逐点一致。
// 批 12 装配扩展：目标账本 GoalBook 挂为 goals 字段（事件落系统会话、
// 状态由事件日志折叠，start 时 sync 对齐历史账）；L0 飞轮（flywheel.ts）
// 与轨迹清单（trajectory-inventory.ts）为独立组件，由调用方以本装配的
// ledger/evals/events 三面组合使用，不在运行时内硬装配。
// 批 13 装配扩展：设备名册 DeviceRegistry 与配对 PairingService 挂为
// devices/pairing 字段（事件落系统会话、状态由日志折叠，start 时 sync
// 对齐）；本机设备身份 DeviceIdentity 经 deviceIdentity() 惰性载入
// （<dataDir>/identity/，只在本机）；直连通道 DeviceChannelServer 仅在
// 传 remoteAccess 时经 startChannel() 打开（局域网遥控连入面），stop
// 时随运行时关闭。不传 remoteAccess 时通道不开、行为与批 12 一致。
// 批 15 装配扩展：签名更新链 UpdateManager 挂为 updates 字段（更新
// 事件落系统会话，见 update.ts）；start 时在各账本对齐之后、启动事件
// 之前做未确认升级对账（recover）与版本线判定（低于线以
// update/restricted 入账，enforce/advisory 都入账、restricted 旗区分）。
// 不传 updates 时 updates 为 null——行为与批 14 逐点一致。

import { readdirSync } from "node:fs";
import { freemem, totalmem } from "node:os";
import { join } from "node:path";
import { Host } from "../kernel/host.js";
import { EventLog } from "../kernel/event-log.js";
import { EventTypes, recentProgressEvents } from "../kernel/events.js"; /* D172 */
import type { ChainEntry } from "../gateway/gateway.js";
import { FULL_MODEL_CATALOG } from "./model-catalog-additions.js";
import {
  MODEL_CATEGORIES,
  planLocalModels,
  validateModelCatalog,
  type CatalogModel,
  type LocalModelPlan,
  type ModelCategory,
} from "./models.js";
import {
  BYTES_PER_GB,
  SystemHardwareProbe,
  type HardwareProbe,
} from "./probe.js";
import { detectGpuSnapshot } from "./gpu-detect.js";
import {
  LocalModelGuard,
  type MemorySampler,
  type TierSwitchRecord,
} from "./guard.js";
import {
  provideGovernancePolicy,
  resolveGovernancePolicy,
  type GovernancePolicy,
} from "./policy.js";
import { TrajectoryStore } from "./trajectory.js";
import { EvalStore } from "./evals.js";
import { FileIterationLedger } from "./iteration.js";
import { GoalBook } from "./goals.js";
import { DeviceIdentity } from "./identity.js";
import { DeviceRegistry, NonceGuard, PairingService } from "./devices.js";
import {
  DeviceChannelServer,
  verifyRemoteRequest,
  type RemoteCommandHandler,
} from "./channel.js";
import {
  acceptSecureHandshake,
  type SealedEnvelope,
  type SecureInitiation,
  type SecureSession,
} from "./secure-channel.js";
import { RelayDesktopAgent } from "./relay.js";
import { PhoneActions } from "./phone-actions.js";
import { PhoneTasks } from "./phone-tasks.js";
import { PushedFrameStore } from "./pushed-sources.js";
import type { TrustList } from "../plugins/signature.js";
import {
  UpdateManager,
  type UpdateRing,
  type VersionFloorAssessment,
} from "./update.js";
import { newURL } from "./new-url.js"; /* D249 */
import { clearIntervalValue } from "./clear-interval-value.js"; /* D250 */
import { setIntervalValue } from "./set-interval-value.js"; /* D252 */
import { getSessionId } from "./get-session-id.js"; /* D306 */
import { toStringThirtySix } from "./to-string-thirty-six.js"; /* D309 */

/** 产品名（定名 2026-11-10，by Complay）。 */
export const BOTWORK_NAME = "Bot Work";
/**
 * Bot Work 运行时版本线（与框架内核版本线分开计；框架 1.8.47 ↔ 本线 0.3.1）。
 * 更新链的全部版本门都走本线：feed 比对、装包版本门、启动 recover
 * 对账、版本线 floor 裁决。凡随框架发版交付的运行时变更，发版时必须
 * 同步升本线——否则现存安装自报旧值、feed 写同值，永远只回
 * up-to-date（0.2.0 在 1.8.44 时代的实况，站点批 B1-L5 查实）。
 * update.ts 的 FALLBACK_RUNNING_VERSION 须与本值保持一致（测试钉死）。
 */
export const BOTWORK_VERSION = "0.3.1";
/** 运行时自身生命周期事件所在的系统会话 id（不入轨迹，见 start/stop）。 */
export const RUNTIME_SESSION_ID = "runtime";

/**
 * 本地模型装配面（批 11，可选）：全部字段可缺省——catalog 缺省用
 * 完整目录 FULL_MODEL_CATALOG（生成目录＋批 19 框架原生新增）、
 * probe 缺省 SystemHardwareProbe、sampler 缺省实时读
 * os.freemem/totalmem、cloudEntries 缺省无云兜底。
 */
export interface LocalModelsOptions {
  /** 模型目录；缺省 FULL_MODEL_CATALOG（仍过 validateModelCatalog 严校验）。 */
  catalog?: readonly CatalogModel[];
  /** 硬件探测；缺省 SystemHardwareProbe（真机口径）。 */
  probe?: HardwareProbe;
  /** 云 BYO 兜底链（本地段之后整段拼接，见 modelChain）；缺省空。 */
  cloudEntries?: readonly ChainEntry[];
  /** 内存采样器（喂各组守卫的 tick）；缺省每次调用实时读 os.freemem/totalmem。 */
  sampler?: MemorySampler;
  /** 设置时 start() 起 unref 定时器周期 tick 各守卫；不设置则只手动 tick。 */
  memoryIntervalMs?: number;
}

/**
 * 遥控连入装配面（批 13，可选）：传此面才打开直连通道——桌面侧经
 * pairing 发码/确认配对（devices/pairing 字段，与通道无关地常在），
 * 已配对手机凭设备密钥签名连入。onCommand 缺省不注入时通道仍开，
 * 但 command 端点响亮回 command-not-configured（可见未装配，不假装）。
 */
export interface RemoteAccessOptions {
  /** 通道监听地址；缺省 0.0.0.0（局域网可达）。 */
  host?: string;
  /** 通道监听端口；缺省 0（系统分配，channelAddress() 回读）。 */
  port?: number;
  /** 遥控指令处理器（接 AgentLoop 提交面等）；缺省不装配。 */
  onCommand?: RemoteCommandHandler;
  /** 加密口径（批 14）：透传通道——required 时无会话头的 command 响亮回 501。 */
  secure?: "optional" | "required";
  /**
   * 桌面配对控制面（身体 B4）：透传通道——开启后守护进程本机
   * 可经 loopback 端点组发码/确认/吊销（CLI 与向导落锤处）。
   */
  desktopControl?: boolean;
  /**
   * 手机屏帧落点（身体 B4）：透传通道——装配侧可交
   * PushedFrameStore 覆盖运行时缺省实例（合并批起运行时自带
   * 缺省装配，见 BotWorkRuntime.phoneFrames；通道层本身不传
   * 仍响亮回 501）。
   */
  phoneFrames?: import("./pushed-sources.js").PushedFrameStore;
  /**
   * 手机审批桥（身体 B4）：透传通道——装配侧把接好
   * InterruptHub 的 PhoneApprovalBridge 交进来（不传则
   * approvals 端点组响亮回 501）。运行时形态无 InterruptHub
   * （循环不在此进程），故无缺省装配、不假装：审批桥的装配
   * 点在循环宿主进程（server-main）。
   */
  phoneApprovals?: import("./phone-approvals.js").PhoneApprovalBridge;
  /**
   * 手机操作桥（身体 B5）：透传通道——装配侧可交 PhoneActions
   * 覆盖运行时缺省实例（合并批起运行时缺省以本进程名册现查
   * 注入授权判定，见 BotWorkRuntime.phoneActions；通道层本身
   * 不传仍响亮回 501）。
   */
  phoneActions?: import("./phone-actions.js").PhoneActionBridge;
  /**
   * 手机长程面桥（身体 B5）：透传通道——装配侧可交 PhoneTasks
   * 覆盖运行时缺省实例（合并批起运行时缺省装配，control 面
   * 不接＝此形态无活 run 可控、调用响亮回
   * run-control-not-configured；通道层本身不传仍 501）。
   */
  phoneTasks?: import("./phone-tasks.js").PhoneTaskBridge;
  /**
   * 中继装配（批 14）：传此面才可 startRelayAgent——桌面经
   * RelayDesktopAgent 登记 RelayService 并轮询收件箱，手机经中继
   * 亦可达（端到端加密，中继只见密文）。
   */
  relay?: {
    /** RelayService 基地址，如 http://127.0.0.1:8797。 */
    url: string;
    /** 登记时上报的本机连接候选；缺省取已开通道地址（127.0.0.1 口径）。 */
    candidates?: string[];
    /** 收件箱轮询间隔；缺省 1500 ms（RelayDesktopAgent 缺省）。 */
    pollIntervalMs?: number;
  };
}

/**
 * 签名更新链装配面（批 15，可选）：传此面才装配 UpdateManager——
 * installRoot 为版本落盘与当前指针所在根；trust 为更新包验签信任
 * 名单（signer keyId → Ed25519 公钥 PEM，与插件面同源形状）；治理
 * 口径（验签开关/版本线模式）不在此面，统一由运行时 policy 策略层
 * 注入 UpdateManager（双轨只经策略层，装配面不复制姿态分支）。
 */
export interface UpdateOptions {
  /** 更新安装根：版本目录与当前指针落在此根下。 */
  installRoot: string;
  /** 更新包验签信任名单；缺省由 UpdateManager 按策略口径处置（GOVERNED 下空名单＝无包可过）。 */
  trust?: TrustList;
  /** 本机所属灰度环；缺省 "own"（自有设备环，见 UPDATE_RINGS）。 */
  deviceRing?: UpdateRing;
  /**
   * 正在运行的版本（测试夹具缝）：装配显式传此值模拟「本进程正跑着
   * 哪个版本」，供启动确认/回滚判定对位；缺省 BOTWORK_VERSION。
   */
  currentVersion?: string;
}

export interface BotWorkRuntimeOptions {
  /** 运行时数据根目录：其下分 events/ trajectories/ evals/ iteration/ 四个子目录。 */
  dataDir: string;
  /** 复用既有宿主装配时传入；缺省新建。 */
  host?: Host;
  /** 治理策略注入；缺省时若宿主已有注入则沿用，再缺省为 GOVERNED_POLICY（产品轨）。 */
  policy?: GovernancePolicy;
  /** 本次运行标识（写入轨迹 header 与生命周期事件）；缺省按启动时刻生成。 */
  runId?: string;
  /** 本地模型装配面（批 11）；缺省不装配——运行时行为与批 10 一致、modelPlan 为 null。 */
  localModels?: LocalModelsOptions;
  /** 遥控连入装配面（批 13）；缺省不打开直连通道——行为与批 12 一致。 */
  remoteAccess?: RemoteAccessOptions;
  /** 签名更新链装配面（批 15）；缺省不装配——updates 为 null、行为与批 14 一致。 */
  updates?: UpdateOptions;
}

/**
 * 缺省内存采样器：每次调用实时读 os.freemem/totalmem（不缓存、不借
 * 快照的瞬时 freeRamGB——水位闸要的是当下水位，不是探测时刻的旧值）。
 */
const defaultMemorySampler: MemorySampler = () => ({
  freeRamGB: freemem() / BYTES_PER_GB,
  totalRamGB: totalmem() / BYTES_PER_GB,
});

export class BotWorkRuntime {
  readonly host: Host;
  readonly events: EventLog;
  readonly trajectories: TrajectoryStore;
  readonly evals: EvalStore;
  readonly ledger: FileIterationLedger;
  /** 目标账本（批 12）：与事件日志同生命周期，状态由日志折叠推导。 */
  readonly goals: GoalBook;
  /** 设备名册（批 13）：信任列表由日志折叠推导，吊销即时失效。 */
  readonly devices: DeviceRegistry;
  /** 配对服务（批 13）：发码/挂请求/双向确认，与名册共用同一事实源。 */
  readonly pairing: PairingService;
  /**
   * 手机面三桥（身体 B4/B5 合并批缺省装配）：帧落点、操作桥、
   * 长程面桥在运行时形态一次构造齐——此前它们只在测试 harness
   * 里出现、产品通道恒 501。授权判定注入的是本进程名册现查
   * （配对/吊销与判定同进程同账，即时一致，不吃快照）。审批
   * 桥不在此列：本形态无 InterruptHub（见 RemoteAccessOptions
   * .phoneApprovals 注）。
   */
  readonly phoneFrames: PushedFrameStore;
  readonly phoneActions: PhoneActions;
  readonly phoneTasks: PhoneTasks;
  /** 签名更新链（批 15）：未传 updates 装配面时为 null（行为与批 14 一致）。 */
  readonly updates: UpdateManager | null;
  readonly policy: GovernancePolicy;
  readonly dataDir: string;
  readonly runId: string;

  private detachTrajectory: (() => void) | null = null;
  private startedAt: number | null = null;
  private readonly localModelsOptions: LocalModelsOptions | null;
  private plan: LocalModelPlan | null = null;
  private readonly guards = new Map<ModelCategory, LocalModelGuard>();
  private cloudEntries: readonly ChainEntry[] = [];
  private memoryTimer: ReturnType<typeof setInterval> | null = null;
  private readonly remoteAccessOptions: RemoteAccessOptions | null;
  private identity: DeviceIdentity | null = null;
  private channel: DeviceChannelServer | null = null;
  private relayAgent: RelayDesktopAgent | null = null;
  /** 中继侧加密会话表（批 14）：sessionId → 会话＋建会话设备；查时验过期（惰性清）。 */
  private readonly relaySessions = new Map<string, { session: SecureSession; deviceId: string }>();
  /** 中继专用防重放守卫（批 14）：与直连通道的 guard 分开记账，口径不串扰。 */
  private readonly relayNonceGuard = new NonceGuard();

  private constructor(options: BotWorkRuntimeOptions) {
    this.localModelsOptions = options.localModels ?? null;
    this.remoteAccessOptions = options.remoteAccess ?? null;
    this.dataDir = options.dataDir;
    this.host = options.host ?? new Host();
    if (options.policy !== undefined) {
      provideGovernancePolicy(this.host, options.policy);
    }
    this.policy = resolveGovernancePolicy(this.host);
    this.events = new EventLog(join(this.dataDir, "events"));
    this.trajectories = new TrajectoryStore(join(this.dataDir, "trajectories"));
    this.evals = new EvalStore(join(this.dataDir, "evals"));
    this.ledger = new FileIterationLedger(join(this.dataDir, "iteration"));
    this.goals = new GoalBook(this.events, RUNTIME_SESSION_ID);
    this.devices = new DeviceRegistry(this.events, RUNTIME_SESSION_ID);
    this.pairing = new PairingService(this.devices);
    // 手机面缺省装配（身体 B4/B5 合并批）：与名册/目标账本同
    // 事实源构造；长程面会话枚举走本运行时事件目录现扫（只读
    // 折叠）；control 面不注入——本形态无活 run，桥在被调用时
    // 响亮回 run-control-not-configured，不假装能控。
    this.phoneFrames = new PushedFrameStore();
    this.phoneActions = new PhoneActions(this.events, {
      isDeviceAuthorized: (deviceId) => this.devices.isAuthorized(deviceId),
      deviceOwnerUserId: (deviceId) => {
        const record = this.devices.get(deviceId);
        return record?.status === "active" ? record.ownerUserId : undefined;
      },
    });
    this.phoneTasks = new PhoneTasks(this.events, this.goals, {
      listSessionIds: () => {
        try {
          return readdirSync(join(this.dataDir, "events", "sessions"))
            .filter((file) => file.endsWith(".jsonl"))
            .map((file) => file.slice(0, -".jsonl".length));
        } catch {
          return [];
        }
      },
    });
    // 更新链装配（批 15）：policy 已解析、events 已建之后构造——治理
    // 口径只经 this.policy 注入（runtime 本体不写姿态分支）；正在运行
    // 的版本在此处以 BOTWORK_VERSION 兜底装配面缺省值，使 update.ts
    // 不必反向 import 本文件（防循环依赖）。
    this.updates = options.updates
      ? new UpdateManager({
          installRoot: options.updates.installRoot,
          dataDir: this.dataDir,
          currentVersion: options.updates.currentVersion ?? BOTWORK_VERSION,
          policy: this.policy,
          log: this.events,
          sessionId: RUNTIME_SESSION_ID,
          ...(options.updates.trust !== undefined ? { trust: options.updates.trust } : {}),
          ...(options.updates.deviceRing !== undefined
            ? { deviceRing: options.updates.deviceRing }
            : {}),
        })
      : null;
    this.runId = options.runId ?? `run-${toStringThirtySix(Date.now(), 36)}`;
  }

  /**
   * 本机设备身份（批 13）：惰性载入/新建（<dataDir>/identity/）——只在
   * 桌面侧显式调用（开通道/展示指纹）时才落盘生成，start 本身不碰它；
   * 身份一旦生成即稳定，重复调用返回同一份。
   */
  deviceIdentity(): DeviceIdentity {
    if (!this.identity) {
      this.identity = DeviceIdentity.loadOrCreate(join(this.dataDir, "identity"));
    }
    return this.identity;
  }

  /** 直连通道实际监听地址；未打开时为 null。 */
  channelAddress(): { host: string; port: number } | null {
    return this.channel?.address() ?? null;
  }

  /**
   * 打开直连通道（批 13）：仅在装配传了 remoteAccess 时可用——未传面
   * 响亮抛错（防调用方以为通道已开实则没开）。桌面身份在此时惰性
   * 生成（info 面要出示指纹供手机钉扎）。重复打开抛错；stop 时关闭。
   */
  async startChannel(): Promise<{ host: string; port: number }> {
    if (!this.remoteAccessOptions) {
      throw new Error("BotWorkRuntime: remoteAccess is not assembled; channel cannot start");
    }
    if (this.channel) {
      throw new Error("BotWorkRuntime: channel already started");
    }
    const identity = this.deviceIdentity();
    const access = this.remoteAccessOptions;
    this.channel = new DeviceChannelServer({
      pairing: this.pairing,
      registry: this.devices,
      desktop: {
        name: BOTWORK_NAME,
        version: BOTWORK_VERSION,
        deviceId: identity.deviceId,
        fingerprint: identity.fingerprint,
        publicKeyPem: identity.publicKeyPem,
      },
      events: this.events,
      identity,
      ...(access.secure !== undefined ? { secure: access.secure } : {}),
      ...(access.desktopControl !== undefined ? { desktopControl: access.desktopControl } : {}),
      // 手机面：装配侧显式交入的实例优先，否则用运行时缺省
      // 装配（身体 B4/B5 合并批）——通道自此在产品形态真实可
      // 用，不再恒 501；审批桥无缺省（本形态无 hub），不传仍
      // 响亮 501。
      phoneFrames: access.phoneFrames ?? this.phoneFrames,
      ...(access.phoneApprovals !== undefined ? { phoneApprovals: access.phoneApprovals } : {}),
      phoneActions: access.phoneActions ?? this.phoneActions,
      phoneTasks: access.phoneTasks ?? this.phoneTasks,
      ...(access.onCommand ? { onCommand: access.onCommand } : {}),
      ...(access.host !== undefined ? { host: access.host } : {}),
      ...(access.port !== undefined ? { port: access.port } : {}),
    });
    return this.channel.start();
  }

  /**
   * 启动中继桌面代理（批 14）：仅在装配传了 remoteAccess.relay 时可用
   * ——未传面响亮抛错（纪律同 startChannel）。register 后 start 轮询；
   * stop 时随运行时停。解密与验签都在本类的 handlers 内完成（agent
   * 本体只搬运不透明帧，见 relay.ts）。
   */
  async startRelayAgent(): Promise<void> {
    const relay = this.remoteAccessOptions?.relay;
    if (!relay) {
      throw new Error("BotWorkRuntime: remoteAccess.relay is not assembled; relay agent cannot start");
    }
    if (this.relayAgent) {
      throw new Error("BotWorkRuntime: relay agent already started");
    }
    // 版本线执行闸（T-84 批四十三，收普查 G-07）：受限模式不可
    // 入池——判定与启动入账同一 assessFloor 口径，restricted 为
    // 真时在 register 之前响亮拒启动并入账拦截事实，绝不先入池
    // 再说。advisory 只告警不拦（restricted=false），照常启动。
    const floor = this.updates?.assessFloor();
    if (floor?.restricted) {
      this.events.append(RUNTIME_SESSION_ID, EventTypes.UpdateExecutionBlocked, {
        surface: "relay-agent",
        running: floor.running,
        floor: floor.floor,
      });
      throw new Error(
        `BotWorkRuntime: relay agent cannot start in restricted mode (running ${floor.running} below version floor ${floor.floor})`,
      );
    }
    const identity = this.deviceIdentity();
    const channelAddr = this.channel?.address() ?? null;
    const candidates =
      relay.candidates ??
      (channelAddr
        ? [`http://${channelAddr.host === "0.0.0.0" || channelAddr.host === "::" ? "127.0.0.1" : channelAddr.host}:${channelAddr.port}`]
        : []);
    const agent = new RelayDesktopAgent({
      serviceUrl: relay.url,
      identity,
      registry: this.devices,
      candidates,
      ...(relay.pollIntervalMs !== undefined ? { pollIntervalMs: relay.pollIntervalMs } : {}),
      handlers: {
        onHandshakeInit: (payload, fromDeviceId) => this.handleRelayHandshake(payload, fromDeviceId),
        onRequest: (req) => this.handleRelayRequest(req),
      },
    });
    await agent.register();
    agent.start();
    this.relayAgent = agent;
  }

  /** 中继握手（桌面侧）：payload 为 initiation JSON——从名册取发起方公钥验签接入。 */
  private handleRelayHandshake(payload: string, fromDeviceId: string): string {
    let initiation: SecureInitiation;
    try {
      initiation = JSON.parse(payload) as SecureInitiation;
    } catch {
      throw new Error("BotWorkRuntime: relay handshake payload is not initiation JSON");
    }
    const record = this.devices.get(fromDeviceId);
    if (!record || record.status !== "active") {
      throw new Error(`BotWorkRuntime: relay handshake from unknown/revoked device ${fromDeviceId}`);
    }
    const { response, session } = acceptSecureHandshake(
      this.deviceIdentity(),
      { deviceId: fromDeviceId, publicKeyPem: record.publicKeyPem },
      initiation,
    );
    this.sweepRelaySessions();
    this.relaySessions.set(session.sessionId, { session, deviceId: fromDeviceId });
    return JSON.stringify(response);
  }

  private sweepRelaySessions(): void {
    for (const [sessionId, entry] of this.relaySessions) {
      if (entry.session.isExpired()) this.relaySessions.delete(sessionId);
    }
  }

  /**
   * 中继请求分发（桌面侧）：body 应为 SealedEnvelope JSON——按
   * envelope.sessionId 查中继会话（设备须一致、未过期）→ open 得
   * {headers, body} → verifyRemoteRequest 以中继专用 NonceGuard 验内层
   * 签名（签名对象＝明文命令字节，手机在密封前签的那一份）→ 分发
   * command/progress。响应明文 seal 后以 {encrypted:true, envelope}
   * 形状回出；验签/会话失败回 401＋JSON {ok:false, code}——无会话时
   * 无从密封、只能明文回错，此口径钉死于此（错误码非秘密）。
   */
  private async handleRelayRequest(req: {
    deviceId: string;
    method: string;
    path: string;
    body: Buffer;
  }): Promise<{ status: number; body: string }> {
    const plaintextFailure = (code: string): { status: number; body: string } => ({
      status: 401,
      body: JSON.stringify({ ok: false, code }),
    });
    let envelope: SealedEnvelope;
    try {
      const parsed = JSON.parse(req.body.toString("utf8")) as Partial<SealedEnvelope>;
      if (
        typeof parsed.sessionId !== "string" ||
        typeof parsed.nonce !== "string" ||
        typeof parsed.data !== "string"
      ) {
        return plaintextFailure("envelope-invalid");
      }
      envelope = { sessionId: parsed.sessionId, nonce: parsed.nonce, data: parsed.data };
    } catch {
      return plaintextFailure("envelope-invalid");
    }
    this.sweepRelaySessions();
    const entry = this.relaySessions.get(envelope.sessionId);
    if (!entry || entry.deviceId !== req.deviceId || entry.session.isExpired()) {
      return plaintextFailure("session-invalid");
    }
    const session = entry.session;
    const sealReply = (status: number, payload: unknown): { status: number; body: string } => ({
      status,
      body: JSON.stringify({ encrypted: true, envelope: session.seal(JSON.stringify(payload)) }),
    });
    let inner: { headers?: Record<string, string>; body?: string };
    try {
      inner = JSON.parse(session.open(envelope).toString("utf8")) as typeof inner;
    } catch {
      return plaintextFailure("envelope-invalid");
    }
    const headers = inner.headers ?? {};
    const innerBody = typeof inner.body === "string" ? inner.body : "";
    try {
      verifyRemoteRequest(this.devices, this.relayNonceGuard, {
        deviceId: headers["x-botwork-device"],
        timestampRaw: headers["x-botwork-ts"],
        nonce: headers["x-botwork-nonce"],
        signature: headers["x-botwork-sig"],
        method: req.method,
        path: req.path,
        body: innerBody,
      });
    } catch (cause) {
      const code =
        cause && typeof cause === "object" && "code" in cause
          ? String((cause as { code: unknown }).code)
          : "signature-invalid";
      return plaintextFailure(code);
    }
    const url = newURL(req.path, "http://relay.local");
    if (req.method.toUpperCase() === "POST" && url.pathname === "/v1/command") {
      const access = this.remoteAccessOptions;
      if (!access?.onCommand) {
        return sealReply(501, {
          ok: false,
          code: "command-not-configured",
          error: "this runtime has no command handler assembled",
        });
      }
      let commandBody: Record<string, unknown>;
      try {
        commandBody = JSON.parse(innerBody) as Record<string, unknown>;
      } catch {
        return sealReply(400, { ok: false, code: "request-malformed" });
      }
      if (typeof commandBody.instruction !== "string" || commandBody.instruction.trim() === "") {
        return sealReply(400, { ok: false, code: "request-malformed" });
      }
      const result = await access.onCommand(
        typeof commandBody.sessionId === "string"
          ? { instruction: commandBody.instruction, sessionId: commandBody.sessionId }
          : { instruction: commandBody.instruction },
        { deviceId: req.deviceId },
      );
      return sealReply(200, { ok: true, accepted: true, sessionId: result.sessionId });
    }
    if (req.method.toUpperCase() === "GET" && url.pathname === "/v1/progress") {
      const sessionId = getSessionId(url.searchParams, "sessionId") ?? "";
      if (!sessionId) return sealReply(400, { ok: false, code: "request-malformed" });
      let events;
      try {
        events = this.events.readSession(sessionId);
      } catch {
        return sealReply(400, { ok: false, code: "request-malformed" });
      }
      const recent = recentProgressEvents(events); /* D172 */
      return sealReply(200, {
        ok: true,
        sessionId,
        eventCount: events.length,
        events: recent,
      });
    }
    return sealReply(404, { ok: false, code: "route-not-found" });
  }

  static create(options: BotWorkRuntimeOptions): BotWorkRuntime {
    return new BotWorkRuntime(options);
  }

  /** 本地模型计划（批 11）：未装配 localModels 或尚未 start 时为 null。 */
  get modelPlan(): LocalModelPlan | null {
    return this.plan;
  }

  /** 某分组的水位守卫；未装配/无此分组时为 null。 */
  modelGuard(cat: ModelCategory): LocalModelGuard | null {
    return this.guards.get(cat) ?? null;
  }

  /**
   * 某分组的当前调用链（本地优先）：[当前 local 级, 当前级之下的其余
   * local 候选…, ...cloudEntries]。本地条目的 vendor/track 按接入注册
   * 表实名拼——vendor "ollama"（VENDOR_SPECS）/ track "local"（注册表
   * 与 Ollama 适配器实名）、model＝模型 tag。当前级是 cloud-byo 时本地
   * 段为空、只剩 cloudEntries；unavailable 时为空数组，调用方据此知道
   * 无路可走。口径（钉死）：未装配 localModels/无此分组/尚未 start 时
   * 同样返回空数组，不抛错——与 unavailable 同口径，调用方只认空链。
   */
  modelChain(cat: ModelCategory): ChainEntry[] {
    const guard = this.guards.get(cat);
    if (!guard) return [];
    const current = guard.current();
    if (!current || current.kind !== "local") return [...this.cloudEntries];
    const rungs = guard.rungs();
    const at = rungs.findIndex((rung) => rung.id === current.id);
    let localTags: string[];
    if (at >= 0) {
      localTags = rungs
        .slice(at)
        .filter((rung) => rung.kind === "local")
        .map((rung) => rung.model?.model.tag ?? rung.id);
    } else {
      // 守卫当前级不在其档位表内（不应发生）：回落计划候选序截取。
      const candidates = this.plan?.groups[cat].candidates ?? [];
      const pos = candidates.findIndex((c) => c.model.tag === current.model?.model.tag);
      localTags = (pos >= 0 ? candidates.slice(pos) : candidates).map((c) => c.model.tag);
    }
    return [
      ...localTags.map((tag) => ({ vendor: "ollama", track: "local", model: tag })),
      ...this.cloudEntries,
    ];
  }

  /** 档位记录入账（系统会话，不入轨迹）：initial 与后续切换共用一面。 */
  private appendTierChanged(record: TierSwitchRecord): void {
    this.events.append(RUNTIME_SESSION_ID, EventTypes.ModelTierChanged, {
      category: record.category,
      from: record.from?.id ?? null,
      to: record.to.id,
      kind: record.to.kind,
      reason: record.reason,
      freeRatio: record.freeRatio,
    });
  }

  /**
   * 本地模型装配（批 11，start 内、轨迹订阅挂载后执行）：探测→目录
   * 严校验→计划→逐组建守卫→逐组 initial 档位入账。守卫的 onSwitch 接
   * 同一入账面，降档全程可见。memoryIntervalMs 设置时起 unref 定时器
   * 周期 tick（stop 清除）；不设置则只手动 tick。
   */
  private startLocalModels(): void {
    const options = this.localModelsOptions;
    if (!options) return;
    const snapshot = (options.probe ?? new SystemHardwareProbe({ detectGpu: detectGpuSnapshot })).probe();
    const catalog = validateModelCatalog(options.catalog ?? FULL_MODEL_CATALOG);
    const plan = planLocalModels(catalog, snapshot);
    this.plan = plan;
    this.cloudEntries = options.cloudEntries ?? [];
    const sampler = options.sampler ?? defaultMemorySampler;
    const cloudAvailable = this.cloudEntries.length > 0;
    for (const cat of MODEL_CATEGORIES) {
      const guard = new LocalModelGuard({
        plan: plan.groups[cat],
        snapshot,
        cloudAvailable,
        sampler,
        onSwitch: (record) => this.appendTierChanged(record),
      });
      this.guards.set(cat, guard);
      this.appendTierChanged(guard.initialRecord());
    }
    if (options.memoryIntervalMs !== undefined) {
      this.memoryTimer = setIntervalValue(() => {
        for (const guard of this.guards.values()) guard.tick();
      }, options.memoryIntervalMs);
      this.memoryTimer.unref();
    }
  }

  /**
   * 启动对账补封（P2-9-04）：上一进程若被强杀，工作会话的轨迹缓冲随
   * 内存丢失、封存缺失；但事件日志逐条落盘（事实源完好），本次启动先
   * 枚举日志内全部工作会话，对没有封存文件的逐一 sealFromEvents 补封。
   * 轨迹 header 的归属运行（runId/版本/姿态）按全局 seq 对位该会话首个
   * 事件之前的最后一条 runtime/started 记录；无前任启动记录时回落本
   * 次运行的元信息。footer outcome 记 "recovered" 以区分正常封存。
   * 返回实际补封的会话数；幂等——已有封存文件的会话一律跳过。
   */
  private recoverTrajectories(): number {
    const sealed = new Set(this.trajectories.listSealed());
    const startedEvents = this.events.queryAudit({
      sessionId: RUNTIME_SESSION_ID,
      type: EventTypes.RuntimeStarted,
    });
    const sessionIds = new Set(
      this.events.queryAudit({}).map((event) => event.sessionId),
    );
    sessionIds.delete(RUNTIME_SESSION_ID);
    let recovered = 0;
    for (const sessionId of sessionIds) {
      if (sealed.has(sessionId)) continue;
      const sessionEvents = this.events.readSession(sessionId);
      if (sessionEvents.length === 0) continue;
      const firstSeq = sessionEvents[0]!.seq;
      let meta = {
        runId: this.runId,
        runtimeVersion: BOTWORK_VERSION,
        posture: this.policy.posture as string,
      };
      for (const started of startedEvents) {
        if (started.seq >= firstSeq) break;
        const data = started.data as {
          runId?: unknown;
          version?: unknown;
          posture?: unknown;
        } | null;
        meta = {
          runId: typeof data?.runId === "string" ? data.runId : meta.runId,
          runtimeVersion: typeof data?.version === "string" ? data.version : meta.runtimeVersion,
          posture: typeof data?.posture === "string" ? data.posture : meta.posture,
        };
      }
      const path = this.trajectories.sealFromEvents(sessionId, sessionEvents, meta, "recovered");
      if (path !== null) recovered++;
    }
    return recovered;
  }

  /**
   * 版本线判定面（批 15）：未装配 updates 时为 null；装配后直读
   * UpdateManager 的 assessFloor（正在运行版本/当前版本线/是否低于
   * 线/是否受限/判定模式）。受限模式的执行限制自批四十三起有真
   * 执行点（中继入池在本类 startRelayAgent 内闸、协议任务受理在
   * 协议服 executionGate 闸——装配把本方法接去即同源生效），本
   * 方法仍是判定只读面，判定与执行不许两张皮。
   */
  versionStatus(): VersionFloorAssessment | null {
    return this.updates ? this.updates.assessFloor() : null;
  }

  /**
   * 启动：初始化事件日志 → 对账补封（P2-9-04）→ 记启动事件 → 挂载轨迹订阅
   * → 本地模型装配（批 11，仅传 localModels 时，见 startLocalModels）。
   * 更新链对账（批 15，仅装配 updates 时）在各账本 sync 之后、启动事件
   * 之前：先 recover 未确认升级（必要时回滚入账），再做版本线判定——
   * 低于线以 update/restricted 入账（先于 runtime/started，查账时先见
   * 受限事实再见启动事实）。
   * 轨迹订阅在启动事件之后挂载、停止事件之前摘除——系统会话
   * （RUNTIME_SESSION_ID）永不进入轨迹，轨迹只装工作会话的燃料。
   */
  start(): this {
    if (this.startedAt !== null) {
      throw new Error("BotWorkRuntime: already started");
    }
    this.events.init();
    const recoveredTrajectories = this.recoverTrajectories();
    // 目标账本对齐（批 12）：日志已 init，据全量历史 goal 事件重折叠——
    // 跨重启后旧目标即刻可查，口径与轨迹补封同为「启动时据事实源对账」。
    this.goals.sync();
    // 设备名册对齐（批 13）：同口径据 device 事件重折叠——跨重启后
    // 既有配对与吊销状态即刻恢复，通道开启时查到的就是当前事实。
    this.devices.sync();
    // 更新链对账（批 15）：未确认的上版升级在此对账（以本进程正在
    // 运行的版本确认/回滚，见 UpdateManager.recover）；随后版本线
    // 判定——低于线必入账，enforce 受限与 advisory 告警以 restricted
    // 旗区分，治理口径只读策略层（本处不写姿态分支）。
    this.updates?.recover();
    const s = this.updates?.assessFloor();
    if (s && s.belowFloor) {
      this.events.append(RUNTIME_SESSION_ID, EventTypes.UpdateRestricted, {
        running: s.running,
        floor: s.floor,
        mode: s.mode,
        restricted: s.restricted,
      });
    }
    this.events.append(RUNTIME_SESSION_ID, EventTypes.RuntimeStarted, {
      name: BOTWORK_NAME,
      version: BOTWORK_VERSION,
      posture: this.policy.posture,
      runId: this.runId,
      recoveredTrajectories,
    });
    this.detachTrajectory = this.trajectories.attach(this.events, {
      runId: this.runId,
      runtimeVersion: BOTWORK_VERSION,
      posture: this.policy.posture,
    });
    this.startLocalModels();
    this.startedAt = Date.now();
    return this;
  }

  /**
   * 停止（幂等）：先封存全部工作会话轨迹，再摘订阅、记停止事件。
   * 封存以日志审计索引枚举会话为准——seal 对无缓冲会话返回 null，
   * 已封存/外来会话自动跳过，不会误写。
   */
  stop(reason = "shutdown"): void {
    if (this.startedAt === null) return;
    if (this.memoryTimer !== null) {
      clearIntervalValue(this.memoryTimer);
      this.memoryTimer = null;
    }
    // 直连通道随运行时关闭（批 13）：stop() 同步语义下不 await 完成，
    // 但 DeviceChannelServer.stop 在调用瞬间即销毁在连 socket 并停止
    // 接受新连接——关停效果即时，收尾回调自行完成。
    if (this.channel !== null) {
      void this.channel.stop();
      this.channel = null;
    }
    // 中继桌面代理随运行时停轮询（批 14）。
    if (this.relayAgent !== null) {
      this.relayAgent.stop();
      this.relayAgent = null;
    }
    // 手机长程桥退订事件日志（合并批卫生项）：与轨迹 detach 同
    // 口径，停机不留悬空订阅。
    this.phoneTasks.dispose();
    const durationMs = Date.now() - this.startedAt;
    const sessionIds = new Set(
      this.events.queryAudit({}).map((event) => event.sessionId),
    );
    sessionIds.delete(RUNTIME_SESSION_ID);
    for (const sessionId of sessionIds) {
      this.trajectories.seal(sessionId);
    }
    this.detachTrajectory?.();
    this.detachTrajectory = null;
    this.events.append(RUNTIME_SESSION_ID, EventTypes.RuntimeStopped, {
      reason,
      durationMs,
      runId: this.runId,
    });
    this.startedAt = null;
  }
}
