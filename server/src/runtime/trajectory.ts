// 运行轨迹留存（批 9）：自我迭代飞轮的燃料管线之一——把一次运行的
// 会话事件按定版格式（JSONL：header＋event lines＋footer）封存，供
// 后续回放、分析与评估集攒料。轨迹不是第二事实源：事实源仍是内核
// 事件日志（kernel/event-log.ts）；本层只是订阅日志并做格式投影。
// 审计口径继承内核日志：网关/工具事件只带元数据、loop/message 带
// 正文，投影层默认原样保留 data，不在此另设脱敏/截断口径。

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { assertSessionId, type EventLog } from "../kernel/event-log.js";
import { EventTypes, type ActorRef, type SessionEvent } from "../kernel/events.js";

/** 轨迹文件格式版本。格式变更必须升此版本，读回时按版本校验。 */
export const TRAJECTORY_FORMAT_VERSION = 1;

export interface TrajectoryHeader {
  kind: "botwork-trajectory";
  format: 1;
  runId: string;
  sessionId: string;
  startedAt: number;
  runtimeVersion: string;
  posture: string;
}

export interface TrajectoryEventLine {
  kind: "event";
  /** 回指内核日志的坐标（全局 seq＋会话内 sessionSeq），可据此对账原事件。 */
  ref: { seq: number; sessionSeq: number };
  time: number;
  type: string;
  actor?: ActorRef;
  data: unknown;
}

export interface TrajectoryFooter {
  kind: "sealed";
  endedAt: number;
  eventCount: number;
  outcome?: string;
}

/**
 * 事件→轨迹行投影（纯函数，不改入参）。
 * 规则：默认 data 原样保留（继承内核日志的审计口径）；唯一例外是
 * `loop/stream-delta`——它是投递侧信道、不参与历史折叠（见 events.ts
 * 的定版注释），故返回 null，不入轨迹。
 */
export function projectEventForTrajectory(event: SessionEvent): TrajectoryEventLine | null {
  if (event.type === EventTypes.LoopStreamDelta) return null;
  const line: TrajectoryEventLine = {
    kind: "event",
    ref: { seq: event.seq, sessionSeq: event.sessionSeq },
    time: event.time,
    type: event.type,
    data: event.data,
  };
  if (event.actor !== undefined) line.actor = { ...event.actor };
  return line;
}

interface SessionBuffer {
  runId: string;
  runtimeVersion: string;
  posture: string;
  /** 该会话首个被观察事件的 time（哪怕首个事件被投影过滤也算观察到）。 */
  startedAt: number;
  lines: TrajectoryEventLine[];
}

const TRAJ_SUFFIX = ".traj.jsonl";

export class TrajectoryStore {
  private readonly dir: string;
  private buffers = new Map<string, SessionBuffer>();

  constructor(dir: string) {
    this.dir = dir;
  }

  /**
   * 订阅事件日志并按 sessionId 在内存缓冲轨迹行；返回 detach（即日志的
   * 退订函数），detach 后新事件不再入缓冲（已缓冲内容仍可 seal）。
   * startedAt 取该会话首个被观察事件的 time——观察发生在投影之前，
   * 故首个事件即使是 stream-delta 也定 startedAt，只是它本身不入行。
   */
  attach(log: EventLog, meta: { runId: string; runtimeVersion: string; posture: string }): () => void {
    return log.subscribe((event) => {
      let buffer = this.buffers.get(event.sessionId);
      if (!buffer) {
        buffer = {
          runId: meta.runId,
          runtimeVersion: meta.runtimeVersion,
          posture: meta.posture,
          startedAt: event.time,
          lines: [],
        };
        this.buffers.set(event.sessionId, buffer);
      }
      const line = projectEventForTrajectory(event);
      if (line !== null) buffer.lines.push(line);
    });
  }

  private filePath(sessionId: string): string {
    assertSessionId(sessionId);
    return join(this.dir, `${sessionId}${TRAJ_SUFFIX}`);
  }

  /** 该会话是否已有封存文件（只看落盘存在性，不校验内容）。 */
  hasSealed(sessionId: string): boolean {
    return existsSync(this.filePath(sessionId));
  }

  /** 共用落盘：header＋lines＋footer 一次写成 `.traj.jsonl`，返回路径。 */
  private writeSealed(
    sessionId: string,
    header: TrajectoryHeader,
    lines: TrajectoryEventLine[],
    outcome?: string,
  ): string {
    const footer: TrajectoryFooter = {
      kind: "sealed",
      endedAt: Date.now(),
      eventCount: lines.length,
    };
    if (outcome !== undefined) footer.outcome = outcome;
    mkdirSync(this.dir, { recursive: true });
    const rows: unknown[] = [header, ...lines, footer];
    const path = this.filePath(sessionId);
    writeFileSync(path, rows.map((row) => JSON.stringify(row)).join("\n") + "\n", "utf8");
    return path;
  }

  /**
   * 封存一个会话的缓冲为 `<dir>/<sessionId>.traj.jsonl`，返回文件路径；
   * 无缓冲（从未观察到该会话、或已 seal 过）返回 null。seal 后清缓冲，
   * 同一会话不可重复 seal 同一批缓冲。
   */
  seal(sessionId: string, outcome?: string): string | null {
    const buffer = this.buffers.get(sessionId);
    if (!buffer) return null;
    this.buffers.delete(sessionId);
    const header: TrajectoryHeader = {
      kind: "botwork-trajectory",
      format: TRAJECTORY_FORMAT_VERSION,
      runId: buffer.runId,
      sessionId,
      startedAt: buffer.startedAt,
      runtimeVersion: buffer.runtimeVersion,
      posture: buffer.posture,
    };
    return this.writeSealed(sessionId, header, buffer.lines, outcome);
  }

  /**
   * 补封（P2-9-04）：从事件日志里已落盘的事件序列直接重建轨迹封存——
   * 用于进程被强杀、内存缓冲丢失后，下一次启动据事实源（事件日志逐条
   * 已落盘）对账补封。语义与实时 seal 对齐：startedAt 取首个事件的 time
   * （哪怕它被投影过滤），行经同一投影（stream-delta 不入行）。
   * 已有封存文件、该会话有实时缓冲（归属当前进程）、或事件为空 → 返回
   * null 不动。footer 的 outcome 由调用方给出（启动补封传 "recovered"）。
   */
  sealFromEvents(
    sessionId: string,
    events: readonly SessionEvent[],
    meta: { runId: string; runtimeVersion: string; posture: string },
    outcome?: string,
  ): string | null {
    if (events.length === 0) return null;
    if (this.buffers.has(sessionId)) return null;
    if (this.hasSealed(sessionId)) return null;
    const lines: TrajectoryEventLine[] = [];
    for (const event of events) {
      const line = projectEventForTrajectory(event);
      if (line !== null) lines.push(line);
    }
    const header: TrajectoryHeader = {
      kind: "botwork-trajectory",
      format: TRAJECTORY_FORMAT_VERSION,
      runId: meta.runId,
      sessionId,
      startedAt: events[0]!.time,
      runtimeVersion: meta.runtimeVersion,
      posture: meta.posture,
    };
    return this.writeSealed(sessionId, header, lines, outcome);
  }

  /**
   * 读回一份已封存轨迹并校验格式：首行须为 kind=botwork-trajectory 且
   * format=当前版本、末行须为 sealed、中间行须为 event、footer 的
   * eventCount 须与行数一致；坏文件响亮抛错。文件不存在返回 null。
   */
  read(
    sessionId: string,
  ): { header: TrajectoryHeader; lines: TrajectoryEventLine[]; footer: TrajectoryFooter } | null {
    const path = this.filePath(sessionId);
    if (!existsSync(path)) return null;
    const rows: unknown[] = [];
    for (const raw of readFileSync(path, "utf8").split("\n")) {
      if (!raw.trim()) continue;
      rows.push(JSON.parse(raw) as unknown);
    }
    if (rows.length < 2) {
      throw new Error(`TrajectoryStore: corrupt trajectory for "${sessionId}": fewer than 2 lines`);
    }
    const header = rows[0] as Partial<TrajectoryHeader> | null;
    if (!header || typeof header !== "object" || header.kind !== "botwork-trajectory") {
      throw new Error(`TrajectoryStore: corrupt trajectory for "${sessionId}": bad header kind`);
    }
    if (header.format !== TRAJECTORY_FORMAT_VERSION) {
      throw new Error(
        `TrajectoryStore: unsupported trajectory format ${String(header.format)} for "${sessionId}" (expected ${TRAJECTORY_FORMAT_VERSION})`,
      );
    }
    const footer = rows[rows.length - 1] as Partial<TrajectoryFooter> | null;
    if (!footer || typeof footer !== "object" || footer.kind !== "sealed") {
      throw new Error(`TrajectoryStore: corrupt trajectory for "${sessionId}": bad footer kind`);
    }
    const lines: TrajectoryEventLine[] = [];
    for (const row of rows.slice(1, -1)) {
      const line = row as Partial<TrajectoryEventLine> | null;
      if (!line || typeof line !== "object" || line.kind !== "event") {
        throw new Error(`TrajectoryStore: corrupt trajectory for "${sessionId}": bad event line kind`);
      }
      lines.push(line as TrajectoryEventLine);
    }
    if (footer.eventCount !== lines.length) {
      throw new Error(
        `TrajectoryStore: corrupt trajectory for "${sessionId}": footer eventCount ${String(footer.eventCount)} != ${lines.length} lines`,
      );
    }
    return {
      header: header as TrajectoryHeader,
      lines,
      footer: footer as TrajectoryFooter,
    };
  }

  /** 已封存的 sessionId 清单（按名排序）；目录不存在返回空数组。 */
  listSealed(): string[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter((file) => file.endsWith(TRAJ_SUFFIX))
      .map((file) => file.slice(0, -TRAJ_SUFFIX.length))
      .sort();
  }
}
