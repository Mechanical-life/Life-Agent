// run 级 MCP 连接器（T-170 链接器一期·框架侧方案 A，2026-12-02）：
// 把 run 本体下发的 mcpServers（access/mcp-servers.ts 已校验规格）
// 接成本 loop 私有的工具视图——连接只活在本文件产出的覆盖层注册
// 表（OverlayToolRegistry）里，绝不进进程级全局注册表；别的 loop、
// 别的租户从任何路径都看不见这批工具（隔离是构造性事实，不是过
// 滤约定）。连接随 loop 缓存同寿（协议服按 (sessionId, mcpServers
// 指纹) 缓存 loop，连接集由装配侧按同一键缓存复用）。
//
// 逐项对位停批报告 §二：
// - F-2 SSRF 公网关：guarded=true（托管形态）时连接前先过
//   assertPublicMcpUrl（checkAuxFetchUrl——与 A2A 的
//   assertPublicCardUrl 同一函数、同一口径，不新造第二套断言），
//   且传输层注入 createGuardedMcpFetch 逐请求复验（initialize 与每
//   次 tools/call 同关）。两点与 A2A guarded fetch 的差异是刻意的
//   且只关乎传输纪律重复：A2A 那份自带正文缓冲与 60s 硬顶超时，
//   MCP 传输自身已有字节上限（T14）/重定向拒绝（T19）/120s 请求
//   超时（SP-FW-65，框架 1.8.44 定版）——再叠一层会把 MCP 的请求
//   时限静默收窄到 60s。故 fetch 层复用收敛在「断言」这一安全
//   原语上：每请求先断言、不过即拒发；重定向由传输层既有纪律拒绝
//   （不跟随即无跳私网面）。本地形态 guarded=false 不施加本关
//   （本机服务是正当用途，设计 §五按形态分档）。
// - F-4 三态消费：off 的工具经客户端过滤永不注册；ask/缺省维持
//   external 缺省逐次弹卡；always 只在与属主声明 riskClass=read
//   同发时落 run 级常设放行（grants 表，管线经 runMcpGrants 钩子
//   消费，见 pipeline.ts 的 carve-out）——持久性由站点侧偏好表逐
//   run 重发承载，框架不存第二份 grant 账：连接删后重建、只要新
//   run 不再携带 always，该工具即刻回到逐次询问（不继承，有专
//   测钉死）。always＋write/exec/未声明分级不产 grant（N-8 口径：
//   写类只许经审批卡「本任务都允许」在本任务内放行，不在本批面）。
// - F-5 归因：工具名沿现行 mcp.<连接id>.<工具名>；连接建成/失败
//   落 mcp/run-connected、mcp/run-failed 事件（连接 id/名/host/
//   工具数/失败分类），工具调用沿既有 tool/invoke＋tool/approval
//   账（source=mcp、serverId=连接 id、常设放行带 matchedScope）。
// - F-6 失败语义：单连接失败（不可达/鉴权/协议/被拒）只让该连接
//   工具缺席＋健康表记 failed＋事件留痕，绝不打回整 run；健康快照
//   经 health() 供循环在终局载荷回写（完成载荷通道见
//   protocol/events.ts 的 mcpRunHealthFromFinished 白名单派生）。
import { createHash } from "node:crypto";
import type { EventLog } from "../kernel/event-log.js";
import { EventTypes, type ActorRef } from "../kernel/events.js";
import { normalizeEgressHost } from "../kernel/egress.js";
import type { RunMcpServer } from "../access/mcp-servers.js";
import { checkAuxFetchUrl } from "./aux-fetch.js";
import { ToolError } from "./types.js";
import type { RiskClass } from "../sandbox/policy.js";
import { OverlayToolRegistry, type ToolRegistry } from "./registry.js";
import {
  McpClient,
  createHttpMcpTransport,
  registerMcpServer,
  type McpCallResult,
  type McpEgressHook,
  type McpToolInfo,
  type McpTransport,
} from "./mcp.js";

/** 连接失败分类（F-6 健康回写的封闭词表；站点状态徽据此呈现）。 */
export type McpRunErrorClass = "unreachable" | "auth" | "protocol" | "refused" | "unknown";

/** 单个 run 级连接的健康快照（内部全形；出协议面经白名单派生收窄）。 */
export interface RunMcpServerHealth {
  /** 连接 id（站点登记 id，与工具注册名中段一致）。 */
  id: string;
  /** 连接显示名（属主自起）。 */
  name: string;
  status: "connected" | "failed";
  /** 失败分类（status=failed 时必带）。 */
  errorClass?: McpRunErrorClass;
  /** 已注册进本 loop 视图的工具数（status=connected 时必带；off 过滤后计数）。 */
  toolCount?: number;
}

/** run 级常设放行条目（F-4）：键为完整注册名 mcp.<连接id>.<工具名>。 */
export interface RunMcpGrant {
  connectionId: string;
  connectionName: string;
  tool: string;
}

export interface RunMcpConnectionSet {
  /** 本 loop 的工具视图（base 全局面＋本连接集工具；写只落覆盖层）。 */
  view: OverlayToolRegistry;
  /** 健康快照（连接建成时定格；连接级失败不随调用漂移）。 */
  health: readonly RunMcpServerHealth[];
  /** 常设放行表（完整注册名 → 放行条目）；管线钩子只读消费。 */
  grants: ReadonlyMap<string, RunMcpGrant>;
  /** 关闭全部连接（装配侧在连接集被淘汰时调用；与 loop 缓存同寿时可不调）。 */
  close: () => Promise<void>;
}

export interface ConnectRunMcpServersOptions {
  /** 已校验的连接规格（access/mcp-servers.ts 的 validateMcpServers 产物）。 */
  servers: readonly RunMcpServer[];
  /** 进程级全局注册表（只读委托面，绝不写入）。 */
  baseRegistry: ToolRegistry;
  log: EventLog;
  sessionId: string;
  actor?: ActorRef;
  /** true＝托管形态：施加 SSRF 公网关（连接前断言＋逐请求复验）。 */
  guarded: boolean;
  /** 出网足迹钩子（装配侧 mcpEgressHook；与货架连接同账）。 */
  onEgress?: McpEgressHook;
  /** 图像块发布面（装配侧透传；缺省回执响亮注明未呈现，与货架同口径）。 */
  publishImage?: (bytes: Buffer, mediaType: string) => { ref: string; url: string } | undefined;
  /**
   * 底层传输缝（测试/盒测专用）：替代连接器自建的 fetch（含闸口
   * 径）——生产装配永不传（连接器按 guarded 自建带闸或裸 fetch）。
   */
  fetchImpl?: typeof fetch;
}

/**
 * 公网断言（F-2）：与 A2A 的 assertPublicCardUrl 同一底层函数
 * （checkAuxFetchUrl：https＋公网主机＋无带内凭据），只换错误形
 * 式为连接器内部分类（refused）。返回规范化 URL 串。
 */
export function assertPublicMcpUrl(rawUrl: string): { ok: true; url: string } | { ok: false; reason: string } {
  const verdict = checkAuxFetchUrl(rawUrl);
  if (!verdict.ok) return { ok: false, reason: verdict.reason };
  return { ok: true, url: verdict.url.toString() };
}

/**
 * 带闸 fetch（F-2）：每个请求发出前先过公网断言，不过即抛
 * mcp-endpoint-refused、请求根本不发。重定向跟随不在本层发生：
 * MCP 传输以 redirect:"manual" 发请求并对 3xx 响亮拒绝（T19 既
 * 有纪律），故「逐跳复检」在本形态等价于「逐请求复检」——没有
 * 被跟随的跳。
 */
export function createGuardedMcpFetch(baseFetch: typeof fetch = fetch): typeof fetch {
  const guarded = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const verdict = checkAuxFetchUrl(url);
    if (!verdict.ok) {
      throw new ToolError("mcp-endpoint-refused", `MCP endpoint refused by the public-target gate: ${verdict.reason}`);
    }
    return baseFetch(input, init);
  };
  return guarded as typeof fetch;
}

/** 失败分类（保守口径：只认结构化信号与稳定文案，不猜）。 */
export function classifyMcpRunError(error: unknown): McpRunErrorClass {
  if (error instanceof ToolError) {
    if (error.code === "mcp-endpoint-refused" || error.code === "mcp-endpoint-invalid") return "refused";
    if (error.code === "mcp-timeout") return "unreachable";
    if (error.code.startsWith("mcp-era") || error.code === "mcp-header-param-unverifiable") return "protocol";
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/\b401\b|\b403\b|unauthorized|forbidden/i.test(message)) return "auth";
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|socket|network|timed? ?out|aborted/i.test(message)) {
    return "unreachable";
  }
  if (/mcp|json-rpc|protocol|parse|initialize/i.test(message)) return "protocol";
  return "unknown";
}

function hostOf(url: string): string {
  try {
    return normalizeEgressHost(url);
  } catch {
    return "invalid";
  }
}

/**
 * 过滤客户端（F-4 的 off 落点）：listTools 恒剔除 off 集——注册与
 * 调用前清单校验（assertMcpToolsCurrent）走同一 listTools，off
 * 工具在任何路径下都不会（重新）出现。callTool 对 off 工具直拒
 * （注册面已不可见，此为纵深防线）。
 */
class RunMcpClient extends McpClient {
  constructor(
    transport: McpTransport,
    private readonly disabled: ReadonlySet<string>,
  ) {
    super(transport);
  }

  override async listTools(): Promise<McpToolInfo[]> {
    const tools = await super.listTools();
    if (this.disabled.size === 0) return tools;
    return tools.filter((tool) => !this.disabled.has(tool.name));
  }

  override async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    if (this.disabled.has(name)) {
      throw new ToolError("mcp-tool-disabled", `MCP tool "${name}" is disabled for this connection by the account owner's per-tool setting`);
    }
    return super.callTool(name, args);
  }
}

/**
 * 建成一个 run 的连接集：逐连接独立成败（F-6），全部连接处理完才
 * 返回——本函数除编程错误外不抛（单连接失败落健康表＋事件）。
 */
export async function connectRunMcpServers(
  options: ConnectRunMcpServersOptions,
): Promise<RunMcpConnectionSet> {
  const view = new OverlayToolRegistry(options.baseRegistry);
  const guardedFetch = options.guarded ? createGuardedMcpFetch() : undefined;
  /* loopcont48 MCP parallel (REPORT48-code shape): servers connect in
     bounded waves of 4 with an 8s per-server deadline instead of
     serially taxing every new session; results merge in declared
     order so tool-name collisions resolve deterministically. */
  interface One48 {
    health: RunMcpServerHealth;
    own?: OverlayToolRegistry;
    grants: [string, RunMcpGrant][];
    client?: McpClient;
  }
  const connectOne48 = async (server: ConnectRunMcpServersOptions["servers"][number]): Promise<One48> => {
    const fail = (errorClass: McpRunErrorClass): One48 => {
      options.log.append(
        options.sessionId,
        EventTypes.McpRunFailed,
        { serverId: server.id, name: server.name, host: hostOf(server.url), errorClass },
        options.actor,
      );
      return { health: { id: server.id, name: server.name, status: "failed", errorClass }, grants: [] };
    };
    let client: McpClient | undefined;
    try {
      let url = server.url;
      if (options.guarded) {
        const verdict = assertPublicMcpUrl(server.url);
        if (!verdict.ok) return fail("refused");
        url = verdict.url;
      }
      const states = new Map((server.toolStates ?? []).map((entry) => [entry.tool, entry]));
      const disabled = new Set(
        (server.toolStates ?? []).filter((entry) => entry.state === "off").map((entry) => entry.tool),
      );
      const headers: Record<string, string> = {};
      if (server.credential !== undefined) headers.authorization = `Bearer ${server.credential}`;
      const transport = createHttpMcpTransport(url, {
        headers,
        serverId: `run:${server.id}:${createHash("sha256").update(url).digest("hex").slice(0, 8)}`,
        log: options.log,
        sessionId: options.sessionId,
        ...(options.onEgress ? { onEgress: options.onEgress } : {}),
        fetchImpl: options.fetchImpl ?? guardedFetch,
      });
      client = new RunMcpClient(transport, disabled);
      const own = new OverlayToolRegistry(options.baseRegistry);
      const registered = await Promise.race([
        registerMcpServer(own, client, server.id, {
          log: options.log,
          sessionId: options.sessionId,
          classifyTool: (toolName) => {
            const entry = states.get(toolName);
            if (!entry || entry.riskClass === undefined) return undefined;
            return { riskClass: entry.riskClass as RiskClass };
          },
          ...(options.publishImage ? { publishImage: options.publishImage } : {}),
        }),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new ToolError("mcp-timeout", "MCP connect deadline exceeded")), 8000)),
      ]);
      const grants: [string, RunMcpGrant][] = [];
      for (const tool of registered) {
        const entry = states.get(tool.name);
        if (entry?.state === "always" && entry.riskClass === "read") {
          grants.push([`mcp.${server.id}.${tool.name}`, {
            connectionId: server.id, connectionName: server.name, tool: tool.name,
          }]);
        }
      }
      options.log.append(
        options.sessionId,
        EventTypes.McpRunConnected,
        { serverId: server.id, name: server.name, host: hostOf(server.url), toolCount: registered.length },
        options.actor,
      );
      return {
        health: { id: server.id, name: server.name, status: "connected", toolCount: registered.length },
        own, grants, client,
      };
    } catch (error) {
      if (client) void client.close().catch(() => {});
      return { ...fail(classifyMcpRunError(error)), ...(client ? { client } : {}) };
    }
  };
  const results: One48[] = new Array(options.servers.length);
  for (let wave = 0; wave < options.servers.length; wave += 4) {
    const slice = options.servers.slice(wave, wave + 4);
    const settled = await Promise.allSettled(slice.map((server) => connectOne48(server)));
    settled.forEach((r, i) => {
      results[wave + i] = r.status === "fulfilled" ? r.value
        : { health: { id: slice[i]!.id, name: slice[i]!.name, status: "failed" as const, errorClass: "unknown" as const }, grants: [] };
    });
  }
  const health: RunMcpServerHealth[] = [];
  const grants = new Map<string, RunMcpGrant>();
  const clients: McpClient[] = [];
  const merged48 = new Set<string>();
  for (const one of results) {
    health.push(one.health);
    if (one.client) clients.push(one.client);
    if (one.own) {
      for (const def of one.own.ownList()) {
        const entry = one.own.get(def.name);
        if (!entry || merged48.has(def.name)) continue;
        try { view.register(entry.def, entry.executor); merged48.add(def.name); } catch { /* declared-order first wins */ }
      }
    }
    for (const [k, v] of one.grants) if (!grants.has(k)) grants.set(k, v);
  }
  return {
    view,
    health,
    grants,
    close: async () => {
      for (const client of clients) await client.close().catch(() => {});
    },
  };
}
