// 入站原语（T-84 第二波批十八，W2-18，P-肢08）：渠道入站消息的
// 落盘箱——落盘＋去重＋标记消费，仅此三件。设计正本
// t84-wave2-batch18-outbox-design-2026-11-19.md §九，口径冻结于
// docs/protocol.md §31。
//
// 休眠边界（钉死）：本店不接主循环、不自动开 run——消费方下批
// 以 listPending/markConsumed 显式拉取接入。事件只作索引
// （inbox/received 只记 id/botId/channel，正文永不进事件）。
// 落盘纪律与 OutboxStore 同形：临时文件＋rename 原子替换，坏
// 文件响亮抛错、拒绝带病启动。

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { EventTypes } from "./events.js";
import { OUTBOX_LOG_SESSION, OUTBOX_TEXT_MAX, type OutboxEventSink } from "./outbox.js";

export type InboxStatus = "pending" | "consumed";

export interface InboxRecord {
  id: string;
  botId: string;
  channel: string;
  /** 渠道侧发件人 id。 */
  externalId: string;
  /** 渠道侧消息 id（在场时为去重权威键）。 */
  externalMsgId?: string;
  text: string;
  receivedAt: number;
  status: InboxStatus;
  consumedAt?: number;
}

export interface InboxReceiveInput {
  botId: string;
  channel: string;
  externalId: string;
  externalMsgId?: string;
  text: string;
  receivedAt?: number;
}

interface InboxFile {
  version: 1;
  counter: number;
  records: InboxRecord[];
}

export class InboxStore {
  private readonly path: string;
  private readonly events: OutboxEventSink | undefined;
  private readonly now: () => number;
  private counter = 0;
  private records: InboxRecord[] = [];

  constructor(
    path: string,
    options: { events?: OutboxEventSink; now?: () => number } = {},
  ) {
    this.path = path;
    this.events = options.events;
    this.now = options.now ?? (() => Date.now());
    if (existsSync(path)) {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
      const file = (parsed ?? {}) as Partial<InboxFile>;
      if (file.version !== 1 || !Number.isInteger(file.counter) || !Array.isArray(file.records)) {
        throw new Error(`InboxStore: stored file at ${path} is invalid (version/counter/records shape)`);
      }
      for (const raw of file.records) {
        const r = raw as InboxRecord;
        if (
          typeof r?.id !== "string" ||
          typeof r?.botId !== "string" ||
          typeof r?.channel !== "string" ||
          typeof r?.externalId !== "string" ||
          typeof r?.text !== "string" ||
          (r?.status !== "pending" && r?.status !== "consumed")
        ) {
          throw new Error(`InboxStore: stored record in ${path} is invalid (id/bot/channel/externalId/text/status)`);
        }
      }
      this.counter = file.counter as number;
      this.records = file.records as InboxRecord[];
    }
  }

  private persist(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    const file: InboxFile = { version: 1, counter: this.counter, records: this.records };
    writeFileSync(tmp, JSON.stringify(file, null, 2) + "\n", "utf8");
    renameSync(tmp, this.path);
  }

  /** 去重键：有渠道消息 id 用三元组；否则发件人＋正文＋接收分钟桶指纹。 */
  private dedupeKeyOf(record: InboxRecord): string {
    return record.externalMsgId !== undefined
      ? `msg:${record.channel}:${record.externalId}:${record.externalMsgId}`
      : `fp:${record.channel}:${record.externalId}:${createHash("sha256")
          .update(`${record.text}\n${Math.floor(record.receivedAt / 60_000)}`, "utf8")
          .digest("hex")}`;
  }

  /**
   * 入站落箱：形状非法抛 TypeError（调用面是渠道适配器，坏帧响亮
   * 失败不落箱）；重复帧返回既有记录（deduped），不重复落盘、
   * 不重复发事件。
   */
  receive(input: InboxReceiveInput): { record: InboxRecord; deduped: boolean } {
    if (!input.botId || !input.channel || !input.externalId) {
      throw new TypeError("InboxStore.receive: botId/channel/externalId are required");
    }
    if (typeof input.text !== "string" || input.text.trim().length === 0) {
      throw new TypeError("InboxStore.receive: text is required");
    }
    if (input.text.length > OUTBOX_TEXT_MAX) {
      throw new TypeError(`InboxStore.receive: text exceeds ${OUTBOX_TEXT_MAX} characters (refused, never truncated)`);
    }
    const receivedAt = input.receivedAt ?? this.now();
    const probe: InboxRecord = {
      id: "",
      botId: input.botId,
      channel: input.channel,
      externalId: input.externalId,
      ...(input.externalMsgId !== undefined ? { externalMsgId: input.externalMsgId } : {}),
      text: input.text,
      receivedAt,
      status: "pending",
    };
    const key = this.dedupeKeyOf(probe);
    const existing = this.records.find((r) => this.dedupeKeyOf(r) === key);
    if (existing) return { record: existing, deduped: true };
    const record: InboxRecord = { ...probe, id: `inbox-${++this.counter}` };
    this.records.push(record);
    this.persist();
    this.events?.append(
      OUTBOX_LOG_SESSION,
      EventTypes.InboxReceived,
      { id: record.id, botId: record.botId, channel: record.channel },
      { botId: record.botId },
    );
    return { record, deduped: false };
  }

  get(id: string): InboxRecord | undefined {
    return this.records.find((r) => r.id === id);
  }

  get size(): number {
    return this.records.length;
  }

  listPending(botId: string): InboxRecord[] {
    return this.records.filter((r) => r.botId === botId && r.status === "pending");
  }

  listForBot(botId: string): InboxRecord[] {
    return this.records.filter((r) => r.botId === botId);
  }

  /** 标记消费（幂等：已消费再标返回原记录、consumedAt 不动）。 */
  markConsumed(id: string): InboxRecord | undefined {
    const record = this.get(id);
    if (!record) return undefined;
    if (record.status === "consumed") return record;
    record.status = "consumed";
    record.consumedAt = this.now();
    this.persist();
    return record;
  }
}
