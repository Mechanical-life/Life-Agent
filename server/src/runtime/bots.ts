// bot 名册（SA 迁移批一，M-01/M-02）：多 bot 的创建/变更/移除与
// 每 bot 绑定（人设、引擎/供应商/模型、工作区目录）。
// 迁移动机：SA 的 bot 是一等实体（store.js bots 表＋/api/bots 面），
// 框架此前 bot 只以 actor.botId 隐含存在、没有名册。本模块按
// devices.ts/goals.ts 的单一事实源纪律落地：全部状态由事件日志
// 折叠推导（bot/created、bot/updated、bot/removed 三类事件落系统
// 会话），内存 Map 只是投影；写侧先校验、后 append、再重折叠，
// 校验不过零落盘。
// 边界：本模块只管名册事实——每 bot 工作区的实际目录隔离由
// sandbox WorkspaceGuard 在装配侧按 workspaceDir 解析（M-02 的
// 执行面不在此处）；人设的运行时消费（组装进系统提示）走 loop
// 上下文与 memory persona 块，本模块不复制人设正文之外的状态。

import { randomUUID } from "node:crypto";
import type { EventLog } from "../kernel/event-log.js";
import { EventTypes, type SessionEvent } from "../kernel/events.js";

export interface BotRecord {
  botId: string;
  name: string;
  /** 人设正文（系统提示的 bot 侧基底）；可为空串（未设人设）。 */
  persona: string;
  /** 引擎/供应商绑定：目录 id（access/catalog）或原生 vendor id。 */
  providerId?: string;
  /** 绑定的模型 id（在该供应商模型清单内，校验在装配/目录层）。 */
  model?: string;
  /** 每 bot 独立工作区目录（装配侧据此构造 WorkspaceGuard）。 */
  workspaceDir?: string;
  status: "active" | "removed";
  createdAt: number;
  updatedAt: number;
  removedAt?: number;
}

export interface BotCreateInput {
  botId?: string;
  name: string;
  persona?: string;
  providerId?: string;
  model?: string;
  workspaceDir?: string;
}

export interface BotPatch {
  name?: string;
  persona?: string;
  providerId?: string;
  model?: string;
  workspaceDir?: string;
}

/** 名册上限（与 SA team/store 口径对齐：名字 200、人设 20000）。 */
export const BOT_LIMITS = {
  maxNameChars: 200,
  maxPersonaChars: 20_000,
  maxModelChars: 200,
  maxProviderChars: 64,
  maxWorkspaceChars: 1024,
} as const;

interface BotCreatedData {
  botId: string;
  name: string;
  persona: string;
  providerId?: string;
  model?: string;
  workspaceDir?: string;
}

interface BotUpdatedData {
  botId: string;
  patch: BotPatch;
}

interface BotRemovedData {
  botId: string;
}

function cleanString(value: unknown, field: string, max: number, required: boolean): string | undefined {
  if (value === undefined || value === null) {
    if (required) throw new Error(`BotRegistry: ${field} is required`);
    return undefined;
  }
  if (typeof value !== "string") throw new Error(`BotRegistry: ${field} must be a string`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new Error(`BotRegistry: ${field} must not be empty`);
  if (trimmed.length > max) throw new Error(`BotRegistry: ${field} exceeds ${max} characters`);
  return trimmed;
}

export class BotRegistry {
  private readonly log: EventLog;
  private readonly sessionId: string;
  private readonly records = new Map<string, BotRecord>();

  constructor(log: EventLog, options: { sessionId?: string } = {}) {
    this.log = log;
    this.sessionId = options.sessionId ?? "runtime";
    const relevant = this.log
      .queryAudit({ sessionId: this.sessionId })
      .filter(
        (event) =>
          event.type === EventTypes.BotCreated ||
          event.type === EventTypes.BotUpdated ||
          event.type === EventTypes.BotRemoved,
      );
    for (const event of relevant) this.fold(event);
  }

  private fold(event: SessionEvent): void {
    if (event.type === EventTypes.BotCreated) {
      const data = event.data as BotCreatedData;
      this.records.set(data.botId, {
        botId: data.botId,
        name: data.name,
        persona: data.persona ?? "",
        ...(data.providerId !== undefined ? { providerId: data.providerId } : {}),
        ...(data.model !== undefined ? { model: data.model } : {}),
        ...(data.workspaceDir !== undefined ? { workspaceDir: data.workspaceDir } : {}),
        status: "active",
        createdAt: event.time,
        updatedAt: event.time,
      });
    } else if (event.type === EventTypes.BotUpdated) {
      const data = event.data as BotUpdatedData;
      const existing = this.records.get(data.botId);
      if (!existing || existing.status !== "active") return; // 折叠容忍
      Object.assign(existing, data.patch);
      existing.updatedAt = event.time;
    } else if (event.type === EventTypes.BotRemoved) {
      const data = event.data as BotRemovedData;
      const existing = this.records.get(data.botId);
      if (!existing) return;
      existing.status = "removed";
      existing.removedAt = event.time;
      existing.updatedAt = event.time;
    }
  }

  private refold(botId: string): BotRecord {
    const relevant = this.log
      .queryAudit({ sessionId: this.sessionId })
      .filter(
        (event) =>
          (event.data as { botId?: string } | null)?.botId === botId &&
          (event.type === EventTypes.BotCreated ||
            event.type === EventTypes.BotUpdated ||
            event.type === EventTypes.BotRemoved),
      );
    this.records.delete(botId);
    for (const event of relevant) this.fold(event);
    const record = this.records.get(botId);
    if (!record) throw new Error(`BotRegistry: bot "${botId}" vanished after append`);
    return { ...record };
  }

  /** 创建 bot：同 id 已存在（无论状态）响亮拒绝，防名册双写。 */
  create(input: BotCreateInput): BotRecord {
    const botId = input.botId ?? `bot-${randomUUID()}`;
    if (typeof botId !== "string" || !botId.trim()) {
      throw new Error("BotRegistry: botId must be a non-empty string");
    }
    if (this.records.has(botId)) {
      throw new Error(`BotRegistry: bot "${botId}" already exists`);
    }
    const data: BotCreatedData = {
      botId,
      name: cleanString(input.name, "name", BOT_LIMITS.maxNameChars, true) as string,
      persona: cleanString(input.persona ?? "", "persona", BOT_LIMITS.maxPersonaChars, false) ?? "",
    };
    const providerId = cleanString(input.providerId, "providerId", BOT_LIMITS.maxProviderChars, false);
    if (providerId !== undefined) data.providerId = providerId;
    const model = cleanString(input.model, "model", BOT_LIMITS.maxModelChars, false);
    if (model !== undefined) data.model = model;
    const workspaceDir = cleanString(input.workspaceDir, "workspaceDir", BOT_LIMITS.maxWorkspaceChars, false);
    if (workspaceDir !== undefined) data.workspaceDir = workspaceDir;
    this.log.append(this.sessionId, EventTypes.BotCreated, data);
    return this.refold(botId);
  }

  /** 变更绑定：只许改白名单字段；已移除的 bot 不可改。 */
  update(botId: string, patch: BotPatch): BotRecord {
    const existing = this.records.get(botId);
    if (!existing) throw new Error(`BotRegistry: unknown bot "${botId}"`);
    if (existing.status !== "active") throw new Error(`BotRegistry: bot "${botId}" is removed`);
    const clean: BotPatch = {};
    if (patch.name !== undefined) {
      clean.name = cleanString(patch.name, "name", BOT_LIMITS.maxNameChars, true) as string;
    }
    if (patch.persona !== undefined) {
      clean.persona = cleanString(patch.persona, "persona", BOT_LIMITS.maxPersonaChars, false) ?? "";
    }
    if (patch.providerId !== undefined) {
      const value = cleanString(patch.providerId, "providerId", BOT_LIMITS.maxProviderChars, false);
      if (value !== undefined) clean.providerId = value;
    }
    if (patch.model !== undefined) {
      const value = cleanString(patch.model, "model", BOT_LIMITS.maxModelChars, false);
      if (value !== undefined) clean.model = value;
    }
    if (patch.workspaceDir !== undefined) {
      const value = cleanString(patch.workspaceDir, "workspaceDir", BOT_LIMITS.maxWorkspaceChars, false);
      if (value !== undefined) clean.workspaceDir = value;
    }
    if (Object.keys(clean).length === 0) return { ...existing };
    const data: BotUpdatedData = { botId, patch: clean };
    this.log.append(this.sessionId, EventTypes.BotUpdated, data);
    return this.refold(botId);
  }

  /** 软删：记录保留、状态转 removed，名册默认清单不再列出。 */
  remove(botId: string): BotRecord {
    const existing = this.records.get(botId);
    if (!existing) throw new Error(`BotRegistry: unknown bot "${botId}"`);
    if (existing.status === "removed") return { ...existing };
    const data: BotRemovedData = { botId };
    this.log.append(this.sessionId, EventTypes.BotRemoved, data);
    return this.refold(botId);
  }

  get(botId: string): BotRecord | undefined {
    const record = this.records.get(botId);
    return record ? { ...record } : undefined;
  }

  /** 名册清单（创建序）；默认只列 active，includeRemoved 连软删一起给。 */
  list(options: { includeRemoved?: boolean } = {}): BotRecord[] {
    return [...this.records.values()]
      .filter((record) => options.includeRemoved || record.status === "active")
      .map((record) => ({ ...record }));
  }
}

/**
 * 记忆定时整合名单（M-04，收网关波移交 spec）：全部在册（active）
 * botId＋恒含 "web"，去重保序。装配期以只读折叠现算——名册本体
 * 是日志折叠投影，另起一个只读 BotRegistry 实例读同一份日志与主
 * 实例等价、不落任何事件；记忆装配在装配序上早于主名册构造，故
 * 不依赖主实例。运行期新建的 bot 下次重启才进名单（装配期快照
 * 口径，与 spec 一致）。
 */
export function consolidationBotIds(log: EventLog): string[] {
  const ids = new BotRegistry(log).list().map((record) => record.botId);
  return [...new Set([...ids, "web"])];
}
