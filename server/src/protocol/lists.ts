// 审批精确名单（T-84 工作批八，G-58；候选核销第四轮采纳）。
// 逐工具/逐站点的 allow/block 常设名单：审批卡上「总是允许此工具/
// 此站点」「拉黑」长成的账。与 Mandate 分工：凭证管范围授权，名单
// 管逐项黑白；与信任档位分工：档位是挣得的派生状态，名单是用户
// 明示的输入面。
//
// 边界（红线，与批八任务书已裁口径）：
// - Block 是收紧型名单：只减权限不加权限，双轨（governed/free）
//   与双 mode（attended/unattended）均生效——自由轨免问的是确认
//   流程，不是用户的明示拒绝。管线在策略 deny 落定后、一切自动
//   放行机制（trust/list-allow/声明）之前查 Block。
// - Allow 只在 GOVERNED 轨＋attended 下减少重复询问：不越策略层
//   deny（策略 deny 先落定、根本走不到 Allow 判定），不越永不晋
//   升清单（管线以 neverPromoteReason 同门把关，含来源封顶——
//   MCP/插件不建常设放行，与 ApprovalPolicy 硬规则一致），
//   unattended 下不产生任何新的自动放行（自动放行仍只认 T2
//   包络＋Mandate＋批七声明表）。
// - 名单条目是精确值：工具名全等、站点全等（见 siteOfCall 的派生
//   口径），不做前缀/通配匹配——一个工具名 ≠ 该工具的全部参数面，
//   Allow 免问后高危参数面仍受永不晋升门与账本/守卫约束。
// - 状态由 approval/list-changed 事件流折叠派生（保留分片
//   sys.approval-list），构造即全量重建、订阅保持实时；名单变更
//   只能经本服务的 add/remove 落账，不存在第二条写路径。

import { EventTypes, type ActorRef, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type { ToolDef } from "../tools/types.js";

/** 名单事件的保留分片（与 trust 的 sys.trust 同例）。 */
export const APPROVAL_LIST_SESSION = "sys.approval-list";

/** 名单作用域的全局值：规则对一切作用域生效。 */
export const APPROVAL_LIST_GLOBAL_SCOPE = "global";

export type ApprovalListKind = "allow" | "block";

export interface ApprovalListRule {
  id: string;
  kind: ApprovalListKind;
  /** 精确工具名（与 site 二选一）。 */
  tool?: string;
  /** 精确站点（与 tool 二选一）：派生口径见 siteOfCall。 */
  site?: string;
  /** 生效作用域："global" 或信任作用域（bot:<id>/session:<id>）。 */
  scope: string;
  createdBy?: string;
  reason?: string;
  createdAt: number;
  /** 授予上下文审计字段（任务树批）：落账时的任务树根会话与授予时 bot——只作审计、不作判定输入。 */
  rootSessionId?: string;
  grantedBotId?: string;
}

export class ApprovalListError extends Error {
  readonly code: "invalid-rule" | "unknown-rule";
  constructor(code: ApprovalListError["code"], message: string) {
    super(message);
    this.name = "ApprovalListError";
    this.code = code;
  }
}

export interface ApprovalListMatch {
  block?: ApprovalListRule;
  allow?: ApprovalListRule;
}

/**
 * 两次作用域匹配的并合（管线双作用域咨询用，2026-11-21）：主作用
 * 域（信任作用域）与次作用域（会话作用域）各查一次后并合——同类
 * 以主作用域命中优先。优先级裁决仍在管线（Block 先于一切放行），
 * 本函数只并合查表结果，不引入新语义。
 */
export function mergeApprovalListMatches(
  primary: ApprovalListMatch,
  secondary?: ApprovalListMatch,
): ApprovalListMatch {
  if (!secondary) return primary;
  const block = primary.block ?? secondary.block;
  const allow = primary.allow ?? secondary.allow;
  return {
    ...(block ? { block } : {}),
    ...(allow ? { allow } : {}),
  };
}

/**
 * 一次调用的「站点」派生（精确值口径）：外部工具认其来源 id
 * （MCP=serverId、插件=pluginId）；带 url/uri 参数的调用认其主机
 * 名（小写）。两者都没有＝无站点（站点规则永不命中）。不解析
 * 路径、不做后缀匹配——名单要的是精确记账，不是模糊围栏。
 */
export function siteOfCall(input: {
  def: ToolDef;
  args: Record<string, unknown>;
}): string | undefined {
  if (input.def.serverId !== undefined) return input.def.serverId;
  if (input.def.pluginId !== undefined) return input.def.pluginId;
  for (const key of ["url", "uri"] as const) {
    const value = input.args[key];
    if (typeof value !== "string") continue;
    try {
      const host = new URL(value).hostname;
      if (host) return host.toLowerCase();
    } catch {
      // 不是 URL 就没有站点；不猜测。
    }
  }
  return undefined;
}

export interface ApprovalListServiceOptions {
  log: EventLog;
  now?: () => number;
  /** 只读装配：只折叠不订阅（测试/审计面）。 */
  readonly?: boolean;
}

export class ApprovalListService {
  private readonly log: EventLog;
  private readonly now: () => number;
  /** 现行规则（按加入序）。 */
  private readonly active = new Map<string, ApprovalListRule>();
  /** 历史 added 事件总数：规则 id 的单调来源（重建后不撞号）。 */
  private addedCount = 0;

  constructor(options: ApprovalListServiceOptions) {
    this.log = options.log;
    this.now = options.now ?? Date.now;
    for (const event of this.log.queryAudit({ type: EventTypes.ApprovalListChanged })) {
      this.fold(event);
    }
    if (!options.readonly) {
      this.log.subscribe((event) => {
        if (event.type === EventTypes.ApprovalListChanged) this.fold(event);
      });
    }
  }

  private fold(event: SessionEvent): void {
    const data = event.data as {
      action?: string;
      rule?: ApprovalListRule;
      ruleId?: string;
    };
    if (data.action === "added" && data.rule && typeof data.rule.id === "string") {
      this.addedCount++;
      this.active.set(data.rule.id, data.rule);
    } else if (data.action === "removed" && typeof data.ruleId === "string") {
      this.active.delete(data.ruleId);
    }
  }

  /** 现行规则全量（加入序）。 */
  rules(): ApprovalListRule[] {
    return [...this.active.values()];
  }

  /**
   * 新增规则。校验：kind 合法、tool/site 恰一非空、scope 缺省
   * global。同（kind＋匹配值＋scope）的现行规则已存在时幂等返回
   * 既有规则（卡面重复点「总是允许」不是错误，也不重复落账）。
   */
  addRule(input: {
    kind: ApprovalListKind;
    tool?: string;
    site?: string;
    scope?: string;
    createdBy?: string;
    reason?: string;
    rootSessionId?: string;
    grantedBotId?: string;
    actor?: ActorRef;
  }): ApprovalListRule {
    if (input.kind !== "allow" && input.kind !== "block") {
      throw new ApprovalListError("invalid-rule", `list rule kind must be "allow" or "block", got ${String(input.kind)}`);
    }
    const tool = typeof input.tool === "string" && input.tool.length > 0 ? input.tool : undefined;
    const site = typeof input.site === "string" && input.site.length > 0 ? input.site : undefined;
    if ((tool === undefined) === (site === undefined)) {
      throw new ApprovalListError("invalid-rule", "list rule must name exactly one of tool/site");
    }
    const scope = input.scope ?? APPROVAL_LIST_GLOBAL_SCOPE;
    for (const rule of this.active.values()) {
      if (rule.kind === input.kind && rule.tool === tool && rule.site === site && rule.scope === scope) {
        return rule;
      }
    }
    const rule: ApprovalListRule = {
      id: `rule-${this.addedCount + 1}`,
      kind: input.kind,
      ...(tool !== undefined ? { tool } : {}),
      ...(site !== undefined ? { site } : {}),
      scope,
      ...(input.createdBy !== undefined ? { createdBy: input.createdBy } : {}),
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
      ...(input.rootSessionId !== undefined ? { rootSessionId: input.rootSessionId } : {}),
      ...(input.grantedBotId !== undefined ? { grantedBotId: input.grantedBotId } : {}),
      createdAt: this.now(),
    };
    this.log.append(
      APPROVAL_LIST_SESSION,
      EventTypes.ApprovalListChanged,
      { action: "added", rule },
      input.actor,
    );
    return rule;
  }

  /** 移除规则（按 id）。未知/已移除的 id 响亮抛错，不静默。 */
  removeRule(ruleId: string, options: { by?: string; actor?: ActorRef } = {}): void {
    if (!this.active.has(ruleId)) {
      throw new ApprovalListError("unknown-rule", `no active approval list rule with id "${ruleId}"`);
    }
    this.log.append(
      APPROVAL_LIST_SESSION,
      EventTypes.ApprovalListChanged,
      { action: "removed", ruleId, ...(options.by !== undefined ? { by: options.by } : {}) },
      options.actor,
    );
  }

  /**
   * 按作用域整批移除（会话收尾清理／撤销面的批量形）：scope 全等
   * 命中的现行规则逐条落 removed 事件（与 removeRule 同账同流），
   * 返回被移除的规则。无命中返回空数组而非抛错——会话轮换的
   * best-effort 清理靠此口径（残留规则的 scope 永不再命中、无害）。
   */
  removeRulesForScope(
    scope: string,
    options: { by?: string; actor?: ActorRef } = {},
  ): ApprovalListRule[] {
    const removed: ApprovalListRule[] = [];
    for (const rule of [...this.active.values()]) {
      if (rule.scope !== scope) continue;
      this.log.append(
        APPROVAL_LIST_SESSION,
        EventTypes.ApprovalListChanged,
        { action: "removed", ruleId: rule.id, ...(options.by !== undefined ? { by: options.by } : {}) },
        options.actor,
      );
      removed.push(rule);
    }
    return removed;
  }

  /**
   * 匹配一次调用：规则 scope 为 global 或与调用作用域全等才参选；
   * tool/site 精确全等命中。同类多条命中取加入序第一条（审计回指
   * 确定）。Block 与 Allow 各自独立返回——优先级由调用方（管线）
   * 按「Block 先于一切放行」落定，本函数不做裁决。
   */
  matchFor(input: { tool: string; site?: string; scope: string }): ApprovalListMatch {
    const out: ApprovalListMatch = {};
    for (const rule of this.active.values()) {
      if (rule.scope !== APPROVAL_LIST_GLOBAL_SCOPE && rule.scope !== input.scope) continue;
      const hit =
        rule.tool !== undefined
          ? rule.tool === input.tool
          : input.site !== undefined && rule.site === input.site;
      if (!hit) continue;
      if (rule.kind === "block" && out.block === undefined) out.block = rule;
      if (rule.kind === "allow" && out.allow === undefined) out.allow = rule;
      if (out.block !== undefined && out.allow !== undefined) break;
    }
    return out;
  }
}
