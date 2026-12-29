// 五官·授权账：敏感源启用 grant＋敏感帧入群 grant（五官二期，
// 2026-11-29）。设计正本 senses-eye-mouth-design-2026-11-28
// §2.7／§五推演 5／Q8。
//
// 一期只有骨架（SensesGrantStore 接口＋DENY_ALL 恒拒实现）：判
// 定点在位、授权永不成立。二期把账接实：
// - 敏感源启用 grant：逐 bot、逐源落账；作用域两档——"task"＝
//   本任务树（以会话为任务树边界近似，与 speak 临时覆盖同口
//   径，绑授予时的 sessionId）、"always"＝逐源长期允许（可撤
//   销）。授予只许经两条人控路径产生：eye_enable_source 工具
//   （模型发起、审批 parked 落账后执行）与设置面 faces 端点
//   （用户本人操作）。模型无任何自批路径。
// - 敏感帧入群 grant（Q8 定版）：敏感源的帧进 BW 群共享上下
//   文，缺省不许；逐群、逐源由用户显式开启，可撤销；判定面
//   groupFrameAllowed 是群上下文组装侧的唯一检查点（组装在站
//   点侧，经 faces 读本账判定，不许站点自建第二本账）。
// - 审计：本账每次变更经 hooks.onChange 外报（装配侧落盘＋落
//   senses/grant 事件）；账本身只存现行有效 grant，撤销即删行
//   （撤销事实在事件账里，不在本账留墓碑——与设备吊销同口径）。
// - 持久化：serialize/restore（与 AutomationStore 同形态），
//   装配侧落 data/senses-grants.json；恢复时逐行消毒，脏行丢
//   弃不整表拒收（授权账宁缺毋滥：丢弃方向恒偏拒绝）。
import type { SensesGrantStore } from "./visual-buffer.js";

export type GrantScope = "task" | "always";

export interface SourceGrant {
  botId: string;
  sourceId: string;
  scope: GrantScope;
  /** scope=task 时绑定授予会话（任务树边界近似）；always 时缺席。 */
  sessionId?: string;
  grantedAt: number;
  /** 授予路径：tool＝eye_enable_source 审批通过；face＝设置面用户直操。 */
  via: "tool" | "face";
}

export interface GroupGrant {
  groupId: string;
  sourceId: string;
  grantedAt: number;
  via: "tool" | "face";
}

export interface SensesGrantsSnapshot {
  version: 1;
  sources: SourceGrant[];
  groups: GroupGrant[];
}

export interface SensesGrantStoreHooks {
  onChange?: (change: {
    kind: "source-granted" | "source-revoked" | "group-granted" | "group-revoked";
    source?: SourceGrant;
    group?: GroupGrant;
  }) => void;
}

function cleanString(value: unknown, max = 128): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || /[\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  return trimmed;
}

function cleanSourceGrant(raw: unknown): SourceGrant | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const botId = cleanString(rec.botId);
  const sourceId = cleanString(rec.sourceId);
  if (!botId || !sourceId) return undefined;
  if (rec.scope !== "task" && rec.scope !== "always") return undefined;
  const sessionId = cleanString(rec.sessionId);
  if (rec.scope === "task" && !sessionId) return undefined;
  if (typeof rec.grantedAt !== "number" || !Number.isFinite(rec.grantedAt)) return undefined;
  return {
    botId,
    sourceId,
    scope: rec.scope,
    ...(rec.scope === "task" && sessionId ? { sessionId } : {}),
    grantedAt: rec.grantedAt,
    via: rec.via === "face" ? "face" : "tool",
  };
}

function cleanGroupGrant(raw: unknown): GroupGrant | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  const groupId = cleanString(rec.groupId);
  const sourceId = cleanString(rec.sourceId);
  if (!groupId || !sourceId) return undefined;
  if (typeof rec.grantedAt !== "number" || !Number.isFinite(rec.grantedAt)) return undefined;
  return { groupId, sourceId, grantedAt: rec.grantedAt, via: rec.via === "face" ? "face" : "tool" };
}

export class SensesGrants implements SensesGrantStore {
  private sources: SourceGrant[] = [];
  private groups: GroupGrant[] = [];
  private readonly hooks: SensesGrantStoreHooks;
  private readonly now: () => number;

  constructor(hooks: SensesGrantStoreHooks = {}, now: () => number = () => Date.now()) {
    this.hooks = hooks;
    this.now = now;
  }

  /* —— SensesGrantStore 判定面（visual-buffer 捕获前消费） —— */

  /**
   * 敏感源是否已获启用授权：always 命中即许；task 须同会话。
   * sessionId 缺席时只认 always（判定方拿不到任务边界时偏拒）。
   */
  sensitiveSourceAllowed(botId: string, sourceId: string, sessionId?: string): boolean {
    for (const grant of this.sources) {
      if (grant.botId !== botId || grant.sourceId !== sourceId) continue;
      if (grant.scope === "always") return true;
      if (sessionId && grant.sessionId === sessionId) return true;
    }
    return false;
  }

  /* —— 授予/撤销（只许人控路径调用：审批通过的工具、设置面） —— */

  grantSource(input: {
    botId: string;
    sourceId: string;
    scope: GrantScope;
    sessionId?: string;
    via: "tool" | "face";
  }): SourceGrant {
    const botId = cleanString(input.botId);
    const sourceId = cleanString(input.sourceId);
    if (!botId || !sourceId) throw new Error("senses grant: botId and sourceId are required");
    const sessionId = input.scope === "task" ? cleanString(input.sessionId) : undefined;
    if (input.scope === "task" && !sessionId) {
      throw new Error("senses grant: task-scope grants require the granting sessionId");
    }
    // 同 bot 同源只留一行：新授予覆盖旧行（作用域以最新裁决为准）。
    this.sources = this.sources.filter((g) => !(g.botId === botId && g.sourceId === sourceId));
    const grant: SourceGrant = {
      botId,
      sourceId,
      scope: input.scope,
      ...(sessionId ? { sessionId } : {}),
      grantedAt: this.now(),
      via: input.via,
    };
    this.sources.push(grant);
    this.hooks.onChange?.({ kind: "source-granted", source: grant });
    return grant;
  }

  revokeSource(botId: string, sourceId: string): boolean {
    const before = this.sources.length;
    this.sources = this.sources.filter((g) => !(g.botId === botId && g.sourceId === sourceId));
    if (this.sources.length === before) return false;
    this.hooks.onChange?.({ kind: "source-revoked", source: { botId, sourceId, scope: "always", grantedAt: 0, via: "face" } });
    return true;
  }

  sourceGrants(botId: string): SourceGrant[] {
    return this.sources.filter((g) => g.botId === botId).map((g) => ({ ...g }));
  }

  /* —— 敏感帧入群 grant（Q8：逐群逐源、缺省拒绝） —— */

  grantGroup(input: { groupId: string; sourceId: string; via: "tool" | "face" }): GroupGrant {
    const groupId = cleanString(input.groupId);
    const sourceId = cleanString(input.sourceId);
    if (!groupId || !sourceId) throw new Error("senses group grant: groupId and sourceId are required");
    this.groups = this.groups.filter((g) => !(g.groupId === groupId && g.sourceId === sourceId));
    const grant: GroupGrant = { groupId, sourceId, grantedAt: this.now(), via: input.via };
    this.groups.push(grant);
    this.hooks.onChange?.({ kind: "group-granted", group: grant });
    return grant;
  }

  revokeGroup(groupId: string, sourceId: string): boolean {
    const before = this.groups.length;
    this.groups = this.groups.filter((g) => !(g.groupId === groupId && g.sourceId === sourceId));
    if (this.groups.length === before) return false;
    this.hooks.onChange?.({ kind: "group-revoked", group: { groupId, sourceId, grantedAt: 0, via: "face" } });
    return true;
  }

  /** 群上下文组装侧的唯一判定点：无 grant 即拒（fail-closed）。 */
  groupFrameAllowed(groupId: string, sourceId: string): boolean {
    return this.groups.some((g) => g.groupId === groupId && g.sourceId === sourceId);
  }

  groupGrants(groupId?: string): GroupGrant[] {
    return this.groups.filter((g) => groupId === undefined || g.groupId === groupId).map((g) => ({ ...g }));
  }

  /* —— 持久化（装配侧落盘/恢复） —— */

  serialize(): string {
    const snapshot: SensesGrantsSnapshot = { version: 1, sources: this.sources, groups: this.groups };
    return JSON.stringify(snapshot);
  }

  static restore(json: string, hooks: SensesGrantStoreHooks = {}, now?: () => number): SensesGrants {
    const parsed = JSON.parse(json) as Partial<SensesGrantsSnapshot>;
    if (parsed.version !== 1 || !Array.isArray(parsed.sources) || !Array.isArray(parsed.groups)) {
      throw new Error("senses grants: unrecognized snapshot shape");
    }
    const store = new SensesGrants(hooks, now);
    for (const raw of parsed.sources) {
      const grant = cleanSourceGrant(raw);
      if (grant) store.sources.push(grant);
    }
    for (const raw of parsed.groups) {
      const grant = cleanGroupGrant(raw);
      if (grant) store.groups.push(grant);
    }
    return store;
  }
}
