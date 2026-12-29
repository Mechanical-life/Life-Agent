// 无人值守装配层（T-84 工作批七，规格 spec-unattended-assembly-draft
// U-1…U-11）：运行模式、装配期改写、外部工具准入、装配清单、运行
// 级收尾派生与悬挂票据处置都在本层。
//
// 在求值顺序中的位置（U-8 声明）：装配层位于策略求值（Approval-
// Policy）与信任档位视图（TrustService）之后、审批通道之前——
// 只许 ask→deny 单向改写（U-2）与准入剔除（U-5），永不把 deny
// 翻成 allow、永不绕过策略层。唯一的 allow 产出是 U-5 分级声明
// 驱动的等价裁决：声明是装配期、逐工具、带依据、入审计的人工
// 分类，它替代的是「外部工具无法自证分级」这一前提，不是赦免
// ——attended 模式下声明不生效，硬规则原样。
//
// mode 的事实源在运行：装配时由 AssemblyService.assembleRun 一
// 次性判定并以 run/assembled 事件落账（清单即 U-11 的运行记
// 录），审批日志行与队列条目只派生携带同名字段 mode。mode 运行
// 期不可变：本层没有任何把 unattended 改成 attended 的入口，
// 升级只能由人新建运行（U-1）。

import { EventTypes, type ActorRef } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type { RunMode } from "../kernel/loop/types.js";
import type { ApprovalPolicy, PolicyVerdict, RiskClass } from "../sandbox/policy.js";
import type { ToolDef } from "../tools/types.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { ApprovalGuard } from "./approval-guard.js";
import type { InterruptHub } from "./interrupts.js";

export type { RunMode };

const RISK_CLASSES: ReadonlySet<string> = new Set(["read", "write", "exec", "external"]);

export function isValidRiskClass(value: unknown): value is RiskClass {
  return typeof value === "string" && RISK_CLASSES.has(value);
}

/**
 * 外部工具分级声明（U-5）：装配配置对 (serverId|pluginId, tool)
 * 逐个声明其只读/写入性质与依据。声明本身入装配清单（审计可
 * 查）；无声明的 external 级 MCP/插件工具在无人值守下不准入。
 */
export interface ExternalToolDeclaration {
  /** MCP 工具声明用：来源服务器 id（与 pluginId 二选一）。 */
  serverId?: string;
  /** 插件工具声明用：来源插件 id（与 serverId 二选一）。 */
  pluginId?: string;
  /** 完整注册名（mcp.<serverId>.<tool> / plugin.<pluginId>.<tool>）。 */
  tool: string;
  /** 声明的等价风险类。 */
  riskClass: RiskClass;
  /** 声明依据（人话）：为什么相信该工具只是这个级别。 */
  basis: string;
}

export interface AssemblyRewriteEntry {
  tool: string;
  from: "ask";
  to: "deny";
  code: "unattended-ask-rewritten";
  /** 原裁决的机器码（改写前的策略码或声明码），供审计回指。 */
  policyCode: string;
  /** 改写依据：policy＝基线策略求值；declaration＝分级声明求值。 */
  via: "policy" | "declaration";
}

export interface AssemblyExclusionEntry {
  tool: string;
  source: "mcp" | "plugin";
  serverId?: string;
  pluginId?: string;
  code: "unattended-external-not-admitted";
}

export interface AssemblyDeclarationEntry {
  tool: string;
  serverId?: string;
  pluginId?: string;
  declaredClass: RiskClass;
  basis: string;
}

/** 装配清单（U-11）：run/assembled 事件的载荷形状，即运行记录。 */
export interface AssemblyManifest {
  sessionId: string;
  mode: RunMode;
  assembledAt: number;
  rewrites: AssemblyRewriteEntry[];
  excluded: AssemblyExclusionEntry[];
  declarations: AssemblyDeclarationEntry[];
  /** 策略预置 id（装配侧标签；无预置概念时为 null，不编造）。 */
  policyPresetId: string | null;
  /** 档位视图版本标签（装配侧标签；缺省 null）。 */
  trustView: string | null;
}

/** 声明驱动的等价裁决（U-5）：按声明等级走默认表语义。 */
function declaredVerdict(decl: ExternalToolDeclaration): PolicyVerdict {
  const reason = `external tool "${decl.tool}" admitted under an assembly-time classification declaration (declared ${decl.riskClass}: ${decl.basis})`;
  if (decl.riskClass === "read") {
    return { decision: "allow", code: "declared-read-allow", reason, by: "default" };
  }
  return {
    decision: "ask",
    code: `declared-${decl.riskClass}-ask`,
    reason,
    by: "default",
  };
}

/**
 * 单次运行的装配产物：不可变（构造后冻结）。管线经会话解析拿到
 * 它，只读消费——改写判定、准入判定、声明查询、工具面过滤。
 */
export class RunAssembly {
  readonly mode: RunMode;
  readonly sessionId: string;
  readonly manifest: AssemblyManifest;
  private readonly rewriteMap: ReadonlyMap<string, AssemblyRewriteEntry>;
  private readonly declarationMap: ReadonlyMap<string, ExternalToolDeclaration>;
  private readonly excludedSet: ReadonlySet<string>;

  constructor(input: {
    manifest: AssemblyManifest;
    declarations: ReadonlyMap<string, ExternalToolDeclaration>;
  }) {
    this.manifest = input.manifest;
    this.mode = input.manifest.mode;
    this.sessionId = input.manifest.sessionId;
    this.rewriteMap = new Map(input.manifest.rewrites.map((entry) => [entry.tool, entry]));
    this.declarationMap = input.declarations;
    this.excludedSet = new Set(input.manifest.excluded.map((entry) => entry.tool));
    for (const entry of [
      ...input.manifest.rewrites,
      ...input.manifest.excluded,
      ...input.manifest.declarations,
    ]) {
      Object.freeze(entry);
    }
    Object.freeze(input.manifest.rewrites);
    Object.freeze(input.manifest.excluded);
    Object.freeze(input.manifest.declarations);
    Object.freeze(input.manifest);
    Object.freeze(this);
  }

  /** 该工具的 ask 是否在装配期被改写为 deny（U-2）。 */
  rewriteFor(tool: string): AssemblyRewriteEntry | undefined {
    return this.rewriteMap.get(tool);
  }

  /** 该工具的分级声明（U-5）；声明的归属 id 与工具定义不符时不认。 */
  declarationFor(def: ToolDef): ExternalToolDeclaration | undefined {
    const decl = this.declarationMap.get(def.name);
    if (!decl) return undefined;
    if (decl.serverId !== undefined && def.serverId !== decl.serverId) return undefined;
    if (decl.pluginId !== undefined && def.pluginId !== decl.pluginId) return undefined;
    return decl;
  }

  /** 声明驱动的等价裁决；无声明返回 undefined（走基线策略）。 */
  declaredVerdictFor(def: ToolDef): PolicyVerdict | undefined {
    const decl = this.declarationFor(def);
    return decl ? declaredVerdict(decl) : undefined;
  }

  /** 该工具是否被准入剔除（U-5，unattended 装配的产物）。 */
  isExcluded(def: ToolDef): boolean {
    return this.excludedSet.has(def.name);
  }

  /** 模型可见工具面（U-5）：剔除项从清单里消失——看不见就不会反复尝试。 */
  visibleDefs(defs: readonly ToolDef[]): ToolDef[] {
    if (this.excludedSet.size === 0) return [...defs];
    return defs.filter((def) => !this.excludedSet.has(def.name));
  }
}

export interface AssemblyServiceOptions {
  log: EventLog;
  /** 全局分级声明表（U-5）：装配侧配置，逐工具显式声明。 */
  declarations?: readonly ExternalToolDeclaration[];
  /** 策略预置 id 标签（U-11 清单字段；无预置概念时不传）。 */
  policyPresetId?: string;
  /** 档位视图版本标签（U-11 清单字段；缺省不记）。 */
  trustView?: string;
  now?: () => number;
}

export class AssemblyService {
  private readonly log: EventLog;
  private readonly declarations: ReadonlyMap<string, ExternalToolDeclaration>;
  private readonly policyPresetId: string | null;
  private readonly trustView: string | null;
  private readonly now: () => number;
  /** 会话 → 最近一次装配的 mode（构造时由 run/assembled 事件流折叠重建）。 */
  private readonly modes = new Map<string, RunMode>();

  constructor(options: AssemblyServiceOptions) {
    this.log = options.log;
    this.declarations = new Map((options.declarations ?? []).map((decl) => [decl.tool, decl]));
    this.policyPresetId = options.policyPresetId ?? null;
    this.trustView = options.trustView ?? null;
    this.now = options.now ?? Date.now;
    for (const event of this.log.queryAudit({ type: EventTypes.RunAssembled })) {
      const data = event.data as { mode?: unknown };
      if (data.mode === "attended" || data.mode === "unattended") {
        this.modes.set(event.sessionId, data.mode);
      }
    }
  }

  /**
   * 装配一次运行（U-1/U-2/U-5/U-11）：以装配时刻的注册表与策略
   * 一次性算定改写清单与准入剔除，产出清单并以 run/assembled
   * 事件入运行记录。attended 运行只落 mode 与空清单（改写与剔除
   * 是无人值守专属）。
   */
  assembleRun(input: {
    sessionId: string;
    mode: RunMode;
    registry: ToolRegistry;
    policy: ApprovalPolicy;
    tier: "read-only" | "workspace-write" | "container";
    actor?: ActorRef;
  }): RunAssembly {
    const { sessionId, mode, registry, policy, tier } = input;
    const rewrites: AssemblyRewriteEntry[] = [];
    const excluded: AssemblyExclusionEntry[] = [];
    const declarationEntries: AssemblyDeclarationEntry[] = [];
    if (mode === "unattended") {
      for (const def of registry.list()) {
        if (def.source === "mcp" || def.source === "plugin") {
          const decl = this.declarationForDef(def);
          const uncertified = def.riskClass === "external" || !isValidRiskClass(def.riskClass);
          if (uncertified && !decl) {
            excluded.push({
              tool: def.name,
              source: def.source,
              ...(def.serverId !== undefined ? { serverId: def.serverId } : {}),
              ...(def.pluginId !== undefined ? { pluginId: def.pluginId } : {}),
              code: "unattended-external-not-admitted",
            });
            continue;
          }
          if (decl) {
            declarationEntries.push({
              tool: def.name,
              ...(decl.serverId !== undefined ? { serverId: decl.serverId } : {}),
              ...(decl.pluginId !== undefined ? { pluginId: decl.pluginId } : {}),
              declaredClass: decl.riskClass,
              basis: decl.basis,
            });
            const verdict = declaredVerdict(decl);
            if (verdict.decision === "ask") {
              rewrites.push({
                tool: def.name,
                from: "ask",
                to: "deny",
                code: "unattended-ask-rewritten",
                policyCode: verdict.code,
                via: "declaration",
              });
            }
            continue;
          }
          // 已分级（非 external）的外部工具：落回基线策略求值。
        }
        const verdict = policy.evaluate({
          tool: def.name,
          source: def.source,
          riskClass: isValidRiskClass(def.riskClass) ? def.riskClass : "write",
          tier,
        });
        if (verdict.decision === "ask") {
          rewrites.push({
            tool: def.name,
            from: "ask",
            to: "deny",
            code: "unattended-ask-rewritten",
            policyCode: verdict.code,
            via: "policy",
          });
        }
      }
    }
    const manifest: AssemblyManifest = {
      sessionId,
      mode,
      assembledAt: this.now(),
      rewrites,
      excluded,
      declarations: declarationEntries,
      policyPresetId: this.policyPresetId,
      trustView: this.trustView,
    };
    const assembly = new RunAssembly({ manifest, declarations: this.declarations });
    this.log.append(sessionId, EventTypes.RunAssembled, { ...manifest }, input.actor);
    this.modes.set(sessionId, mode);
    return assembly;
  }

  /** 某会话最近一次装配的 mode；从未装配过返回 undefined。 */
  modeForSession(sessionId: string): RunMode | undefined {
    return this.modes.get(sessionId);
  }

  /**
   * 委派继承（U-1）：子运行的 mode 就是发起运行的 mode 原样——
   * 本函数只做原样回传，不存在任何「继承时升级」的分支。
   */
  inheritMode(parentSessionId: string): RunMode | undefined {
    return this.modeForSession(parentSessionId);
  }

  /**
   * 重启恢复处置（U-7 特例）：恢复出的、属于无人值守运行的
   * pending 票据一律直接落 deny，不等 TTL。ApprovalGuard 侧作废
   * （void 后该票永不执行）；InterruptHub 侧经 invalidatePending
   * 落 reject。处置逐会话以 run/hanging-tickets 事件入账。
   * attended 运行的票据一律不动（人的待批不许被装配层判死）。
   */
  denyRecoveredUnattendedTickets(input: {
    guard?: ApprovalGuard;
    hub?: InterruptHub;
  }): { guardVoided: string[]; hubDenied: string[] } {
    const guardVoided: string[] = [];
    const hubDenied: string[] = [];
    if (input.guard) {
      const bySession = new Map<string, string[]>();
      for (const ticket of input.guard.pendingTickets()) {
        if (!ticket.sessionId) continue;
        if (this.modeForSession(ticket.sessionId) !== "unattended") continue;
        input.guard.void(ticket.callId);
        guardVoided.push(ticket.callId);
        const list = bySession.get(ticket.sessionId) ?? [];
        list.push(ticket.callId);
        bySession.set(ticket.sessionId, list);
      }
      for (const [sessionId, callIds] of bySession) {
        this.log.append(sessionId, EventTypes.RunHangingTickets, {
          phase: "restart-recovery",
          surface: "approval-guard",
          callIds,
          disposition: "denied-on-recovery",
        });
      }
    }
    if (input.hub) {
      // 先快照待否决条目的所属会话：invalidatePending 落定即从
      // hub 删条目，事后再用 sessionOf(id) 查一律是 undefined，
      // 审计事件（run/hanging-tickets）会永远丢（批十三装配测
      // 试 wb13-5 实证）。判定本身（谓词＋落定）零改动，只修
      // 审计归属的取数时序。
      const sessionById = new Map<string, string>();
      for (const pending of input.hub.pending()) {
        if (
          pending.kind === "approval" &&
          this.modeForSession(pending.sessionId) === "unattended"
        ) {
          sessionById.set(pending.id, pending.sessionId);
        }
      }
      const denied = input.hub.invalidatePending(
        (pending) =>
          pending.kind === "approval" &&
          this.modeForSession(pending.sessionId) === "unattended",
        "unattended run: pending approval ticket denied on restart recovery (U-7)",
      );
      hubDenied.push(...denied);
      const bySession = new Map<string, string[]>();
      for (const id of denied) {
        const sessionId = sessionById.get(id);
        if (!sessionId) continue;
        const list = bySession.get(sessionId) ?? [];
        list.push(id);
        bySession.set(sessionId, list);
      }
      for (const [sessionId, interruptIds] of bySession) {
        this.log.append(sessionId, EventTypes.RunHangingTickets, {
          phase: "restart-recovery",
          surface: "interrupt-hub",
          interruptIds,
          disposition: "denied-on-recovery",
        });
      }
    }
    return { guardVoided, hubDenied };
  }

  private declarationForDef(def: ToolDef): ExternalToolDeclaration | undefined {
    const decl = this.declarations.get(def.name);
    if (!decl) return undefined;
    if (decl.serverId !== undefined && def.serverId !== decl.serverId) return undefined;
    if (decl.pluginId !== undefined && def.pluginId !== decl.pluginId) return undefined;
    return decl;
  }
}

/* ---------------- 运行级收尾派生（U-6b） ---------------- */

/** 触发 incomplete 降格的装配拒绝码（U-6b 子情形 b 的全集）。 */
export const RUN_INCOMPLETE_DENY_CODES: ReadonlySet<string> = new Set([
  "unattended-ask-rewritten",
  "approval-unavailable",
]);

export interface DeniedRunCall {
  callId: string;
  tool: string;
  argsDigest?: string;
  code: string;
}

export interface RunOutcomeDerivation {
  outcome: "success" | "incomplete";
  /** 未被替代的装配拒绝（降格依据，逐条列入运行摘要）。 */
  deniedCalls: DeniedRunCall[];
  /** 被后续同工具同参数成功调用替代的拒绝（不降格）。 */
  substituted: DeniedRunCall[];
}

/**
 * 「没确认」按失败收尾的派生器（U-6b，纯函数）：扫本运行的审批
 * 日志——存在改写 deny 或 approval-unavailable deny、且无后续同
 * 工具同 argsDigest 的成功调用可视作替代的，运行 outcome 降格
 * 为 incomplete。「替代」只认同工具同参数摘要的成功记录近似，
 * 不做语义等价判定——宁可误报 incomplete，不可误报 success。
 */
export function deriveRunOutcome(
  log: EventLog,
  sessionId: string,
  options: { afterSessionSeq?: number } = {},
): RunOutcomeDerivation {
  const events = log
    .readSession(sessionId)
    .filter(
      (event) => options.afterSessionSeq === undefined || event.sessionSeq > options.afterSessionSeq,
    );
  const invokes = new Map<string, { tool: string; argsDigest?: string; sessionSeq: number }>();
  const invokeList: { tool: string; argsDigest?: string; sessionSeq: number; callId: string }[] = [];
  const results = new Map<string, string>();
  for (const event of events) {
    const data = event.data as { callId?: string; tool?: string; argsDigest?: string; status?: string };
    if (typeof data.callId !== "string") continue;
    if (event.type === EventTypes.ToolInvoke) {
      const entry = {
        tool: typeof data.tool === "string" ? data.tool : "",
        ...(typeof data.argsDigest === "string" ? { argsDigest: data.argsDigest } : {}),
        sessionSeq: event.sessionSeq,
      };
      invokes.set(data.callId, entry);
      invokeList.push({ ...entry, callId: data.callId });
    } else if (event.type === EventTypes.ToolResult) {
      if (typeof data.status === "string") results.set(data.callId, data.status);
    }
  }
  const deniedCalls: DeniedRunCall[] = [];
  const substituted: DeniedRunCall[] = [];
  for (const event of events) {
    if (event.type !== EventTypes.ToolApproval) continue;
    const data = event.data as { callId?: string; tool?: string; decision?: string; code?: string };
    if (data.decision !== "deny" || typeof data.code !== "string") continue;
    if (!RUN_INCOMPLETE_DENY_CODES.has(data.code)) continue;
    if (typeof data.callId !== "string") continue;
    const invoke = invokes.get(data.callId);
    const denied: DeniedRunCall = {
      callId: data.callId,
      tool: typeof data.tool === "string" ? data.tool : (invoke?.tool ?? ""),
      ...(invoke?.argsDigest !== undefined ? { argsDigest: invoke.argsDigest } : {}),
      code: data.code,
    };
    const replaced =
      denied.argsDigest !== undefined &&
      invokeList.some(
        (candidate) =>
          candidate.sessionSeq > event.sessionSeq &&
          candidate.tool === denied.tool &&
          candidate.argsDigest === denied.argsDigest &&
          results.get(candidate.callId) === "ok",
      );
    (replaced ? substituted : deniedCalls).push(denied);
  }
  return {
    outcome: deniedCalls.length > 0 ? "incomplete" : "success",
    deniedCalls,
    substituted,
  };
}
