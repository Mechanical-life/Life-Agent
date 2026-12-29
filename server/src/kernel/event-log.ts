// 追加式事件日志：单一事实源的落盘实现。
// 形态：JSONL 按会话分片（<dir>/sessions/<sessionId>.jsonl）＋全局序号
// （meta.json 持久化计数）＋事件 schema 版本标记（events.ts）。
// 审计视图＝按 actor/session/type 过滤同一条日志；回放＝按 sessionSeq 顺序
// 折叠；fork＝取「最后一个 turn/end 之前的连续前缀」为种子（定版口径）。
// 借设计：DSH 追加式会话事件日志（台账 #5，只借设计）；实现自研。

import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  EVENT_MAX_TIME,
  EVENT_SCHEMA_VERSION,
  EventTypes,
  validateEventShape,
  type ActorRef,
  type SessionEvent,
} from "./events.js";
import { cleanAuditText } from "../runtime/clean-audit-text.js"; /* D114 */
import { subscribeListener } from "../runtime/listener-set.js"; /* D148 */
import { utf8ByteLength } from "../runtime/utf8-byte-length.js"; /* D203 */
import { numberIsSafeInteger } from "../runtime/number-is-safe-integer.js"; /* D218 */
import { mathRandom } from "../runtime/math-random.js"; /* D219 */
import { newTypeError } from "../runtime/type-error.js"; /* D255 */
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { endsWithDot } from "../runtime/ends-with-dot.js"; /* D301 */
import { toStringThirtySix } from "../runtime/to-string-thirty-six.js"; /* D309 */

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// loop102: Windows device names and a trailing dot name a different file
// (or no file) on Windows checkouts of the same data dir; >200 chars
// overflowed the filesystem name limit with a raw ENAMETOOLONG that
// leaked the data path. All refuse up front, message single-line.
const RESERVED_SESSION_ID = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const EVENT_TYPE_PATTERN = /^[a-z0-9][a-z0-9/_-]{0,127}$/;

/* D114: 本体收口 runtime/clean-audit-text 叶, 本面默认帽 160 钉死 (同 D55)。 */
const cleanLogText = (value: unknown, max = 160): string => cleanAuditText(value, max);

export function assertSessionId(sessionId: string): void {
  if (
    typeof sessionId !== "string" ||
    sessionId.length > 200 ||
    !SESSION_ID_PATTERN.test(sessionId) ||
    endsWithDot(sessionId, ".") ||
    RESERVED_SESSION_ID.test(sessionId)
  ) {
    throw newTypeError(`EventLog: invalid sessionId "${cleanLogText(sessionId, 64)}"`);
  }
}

/** One recovery finding from init()/append-time sync (loop102). */
export interface EventLogRecoveryIssue {
  kind: string;
  sessionId?: string;
  detail: string;
}

/**
 * fork 切分点（纯函数）：返回「可作种子的前缀长度」——即最后一个
 * `turn/end` 事件之后一位。半截轮次（有 turn/start 无 turn/end）被整体
 * 排除；从无完整轮次时返回 0。
 */
/**
 * fork 切点：缺省＝最后一个 turn/end 之后（全量已完成轮次）；
 * turnIndex 给定＝第 turnIndex 个 turn/end 之后（任意一轮岔开，
 * P-马04）；turnIndex=0＝空种子；超出已有轮数＝钳到最后一轮。
 */
export function computeForkCut(events: readonly SessionEvent[], turnIndex?: number): number {
  // loop102: NaN silently meant "all turns", 1.5 meant 2, -1 meant 0.
  if (
    turnIndex !== undefined &&
    (!numberIsSafeInteger(turnIndex) || turnIndex < 0)
  ) {
    throw newTypeError("EventLog: turnIndex must be a non-negative integer");
  }
  if (!Array.isArray(events)) throw newTypeError("EventLog: events must be an array");
  if (turnIndex === 0) return 0;
  let cut = 0;
  let seen = 0;
  for (let i = 0; i < events.length; i++) {
    if (events[i]!.type === EventTypes.TurnEnd) {
      seen++;
      cut = i + 1;
      if (turnIndex !== undefined && seen >= turnIndex) break;
    }
  }
  return cut;
}

export interface AuditQuery {
  userId?: string;
  botId?: string;
  sessionId?: string;
  type?: string;
}

/** 追加订阅者（批 5 协议桥用）：事件落盘并入索引后同步回调。 */
export type EventListener = (event: SessionEvent) => void;

export interface ForkResult {
  /** 新会话 id。 */
  sessionId: string;
  /** 实际复制的种子事件（已按新会话重戳）。 */
  events: SessionEvent[];
  /** 原会话中种子前缀的最后一个全局 seq（空种子为 0）。 */
  cutSeq: number;
}

export class EventLog {
  private readonly dir: string;
  private readonly sessionsDir: string;
  private readonly metaPath: string;
  private globalSeq = 0;
  private sessionSeqs = new Map<string, number>();
  private index: SessionEvent[] = [];
  /** 按会话分组的内存索引（与 index 同源同对象，只多一层分组引用）；
   * 供 readSessionFromIndex 走内存、不再逐会话重读磁盘（T-198）。 */
  private bySession = new Map<string, SessionEvent[]>();
  private initialized = false;
  private listeners = new Set<EventListener>();
  private listenerFailures = 0;
  private lastListenerError: string | undefined;
  // loop102 recovery state: sessions whose shard could not be trusted at
  // init (corrupt complete line, id mismatch, duplicate sessionSeq,
  // symlink/non-file shard). They stay out of the index, reads/appends
  // refuse loudly, and every other session still loads — one bad shard
  // previously bricked the whole log (and service start) at init.
  private quarantined = new Map<string, string>();
  private recovery: EventLogRecoveryIssue[] = [];
  /** Byte size of each shard as last seen by this instance; a change
   * means another writer (CLI process) appended — sync before writing. */
  private knownSizes = new Map<string, number>();
  private persistFailures = 0;
  private lastPersistError: string | undefined;

  /**
   * 订阅追加事件（批 5 追加，只增不改）：返回退订函数。监听器在事件
   * 落盘＋入索引之后同步调用；监听器抛错不回滚已落盘事件（事实源优先），
   * 错误计入 listenerErrorCount 并保留最近一条信息供诊断。
   */
  subscribe(listener: EventListener): () => void {
    return subscribeListener(this.listeners, listener); /* D148 */
  }

  /** 监听器累计抛错次数（诊断面；>0 说明某个订阅者有 bug，不影响落盘）。 */
  get listenerErrorCount(): number {
    return this.listenerFailures;
  }

  get listenerLastError(): string | undefined {
    return this.lastListenerError;
  }

  /** Recovery findings from the last init()/external sync (copies). */
  get recoveryIssues(): EventLogRecoveryIssue[] {
    return this.recovery.map((issue) => ({ ...issue }));
  }

  /** Sessions quarantined at init because their shard was untrustworthy. */
  get quarantinedSessions(): string[] {
    return [...this.quarantined.keys()];
  }

  get persistErrorCount(): number {
    return this.persistFailures;
  }

  get persistLastError(): string | undefined {
    return this.lastPersistError;
  }

  private noteRecovery(kind: string, detail: string, sessionId?: string): void {
    const issue: EventLogRecoveryIssue = { kind, detail: cleanLogText(detail) };
    if (sessionId !== undefined) issue.sessionId = sessionId;
    this.recovery.push(issue);
  }

  constructor(dir: string) {
    this.dir = dir;
    this.sessionsDir = join(dir, "sessions");
    this.metaPath = join(dir, "meta.json");
  }

  /** 建目录、恢复全局序号并重建审计索引（扫描既有分片）。可重复调用。
   * loop102 恢复口径：meta 只是计数缓存（分片扫描才是真源），损坏/
   * 非安全整数时忽略并登记；杂散文件/目录/符号链接分片跳过登记；
   * 单会话分片损坏只隔离该会话（quarantinedSessions/recoveryIssues
   * 可见，读/写响亮拒绝），其余会话照常恢复——此前任一坏行/坏
   * meta/杂散文件让 init 整体抛错、服务起不来。崩溃撕尾（末行无
   * 换行且解析失败＝未提交的半截追加）截断到最后一个完整行并
   * 登记；完整行损坏永不静默跳过（隔离＋读面抛 corrupt）。 */
  init(): this {
    mkdirSync(this.sessionsDir, { recursive: true });
    this.globalSeq = 0;
    this.index = [];
    this.bySession.clear();
    this.sessionSeqs.clear();
    this.quarantined.clear();
    this.recovery = [];
    this.knownSizes.clear();
    if (existsSync(this.metaPath)) {
      try {
        const meta = JSON.parse(readFileSync(this.metaPath, "utf8")) as { globalSeq?: unknown };
        if (numberIsSafeInteger(meta.globalSeq) && (meta.globalSeq as number) >= 0) {
          this.globalSeq = meta.globalSeq as number;
        } else {
          this.noteRecovery("meta-ignored", "meta.json globalSeq is not a non-negative safe integer; shard scan is authoritative");
        }
      } catch (error) {
        this.noteRecovery("meta-ignored", `meta.json unreadable (${cleanLogText(error instanceof Error ? error.message : error, 80)}); shard scan is authoritative`);
      }
    }
    const seenGlobalSeq = new Map<number, string>();
    for (const file of readdirSync(this.sessionsDir).sort()) {
      if (!file.endsWith(".jsonl")) continue;
      const sessionId = file.slice(0, -".jsonl".length);
      try {
        assertSessionId(sessionId);
      } catch {
        this.noteRecovery("stray-shard-skipped", `skipped shard with invalid session id in file name "${cleanLogText(file, 64)}"`);
        continue;
      }
      const path = join(this.sessionsDir, file);
      let stat;
      try {
        stat = lstatSync(path);
      } catch (error) {
        this.quarantined.set(sessionId, "shard could not be stat-ed at recovery");
        this.noteRecovery("session-quarantined", cleanLogText(error instanceof Error ? error.message : error, 120), sessionId);
        continue;
      }
      if (stat.isSymbolicLink() || !stat.isFile()) {
        // loop102: a symlinked shard appends/reads outside the data dir.
        this.quarantined.set(sessionId, "shard is not a regular file (symlink or directory)");
        this.noteRecovery("session-quarantined", "shard is not a regular file (symlink or directory)", sessionId);
        continue;
      }
      let parsed: { events: SessionEvent[]; tornTail: boolean; completeBytes: number; needsNewline: boolean };
      try {
        parsed = this.parseSessionText(sessionId, readFileSync(path, "utf8"), true);
      } catch (error) {
        this.quarantined.set(sessionId, cleanLogText(error instanceof Error ? error.message : error, 160));
        this.noteRecovery("session-quarantined", this.quarantined.get(sessionId)!, sessionId);
        continue;
      }
      if (parsed.tornTail) {
        try {
          truncateSync(path, parsed.completeBytes);
          this.noteRecovery("torn-tail-truncated", "dropped an uncommitted torn final line left by a crash mid-append", sessionId);
        } catch (error) {
          this.quarantined.set(sessionId, "torn final line could not be truncated");
          this.noteRecovery("session-quarantined", cleanLogText(error instanceof Error ? error.message : error, 120), sessionId);
          continue;
        }
      } else if (parsed.needsNewline) {
        try {
          appendFileSync(path, "\n", "utf8");
          this.noteRecovery("newline-restored", "final complete line was missing its newline; restored", sessionId);
        } catch {
          this.quarantined.set(sessionId, "final line newline could not be restored");
          this.noteRecovery("session-quarantined", "final line newline could not be restored", sessionId);
          continue;
        }
      }
      const events = parsed.events;
      let maxSessionSeq = 0;
      for (const event of events) {
        this.index.push(event);
        if (event.sessionSeq > maxSessionSeq) maxSessionSeq = event.sessionSeq;
        if (event.seq > this.globalSeq) this.globalSeq = event.seq;
        const prior = seenGlobalSeq.get(event.seq);
        if (prior !== undefined) {
          // Two writers minted the same global seq (pre-loop102). Both
          // events are real history; keep both, surface the collision,
          // and continue above the maximum — never reuse a seq.
          this.noteRecovery("duplicate-global-seq", `global seq ${event.seq} also present in session "${prior}"`, sessionId);
        } else {
          seenGlobalSeq.set(event.seq, sessionId);
        }
      }
      if (events.length) {
        this.sessionSeqs.set(sessionId, maxSessionSeq);
        this.bySession.set(sessionId, [...events]);
      }
      try {
        this.knownSizes.set(sessionId, statSync(path).size);
      } catch {
        this.knownSizes.delete(sessionId);
      }
    }
    this.index.sort((a, b) => a.seq - b.seq);
    this.initialized = true;
    return this;
  }

  /** Parse one shard. Complete corrupt lines throw (never silently
   * skipped); with allowTornTail, a final newline-less fragment that
   * does not parse is reported as a torn tail instead. */
  private parseSessionText(
    sessionId: string,
    rawText: string,
    allowTornTail: boolean,
  ): { events: SessionEvent[]; tornTail: boolean; completeBytes: number; needsNewline: boolean } {
    const text = rawText.startsWith("\uFEFF") ? rawText.slice(1) : rawText;
    const bomBytes = rawText.length - text.length ? 3 : 0;
    const events: SessionEvent[] = [];
    const seenSessionSeq = new Set<number>();
    const lines = text.split("\n");
    let tornTail = false;
    let needsNewline = false;
    let completeBytes = bomBytes;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const isLastFragment = i === lines.length - 1;
      if (!line.trim()) {
        if (!isLastFragment) completeBytes += utf8ByteLength(line) + 1;
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        if (allowTornTail && isLastFragment && !text.endsWith("\n")) {
          tornTail = true;
          break;
        }
        throw new Error(`EventLog: corrupt line ${i + 1} in ${sessionId}.jsonl: not valid JSON`);
      }
      const verdict = validateEventShape(parsed);
      if (!verdict.ok) {
        if (allowTornTail && isLastFragment && !text.endsWith("\n")) {
          tornTail = true;
          break;
        }
        throw new Error(
          `EventLog: corrupt line ${i + 1} in ${sessionId}.jsonl: ${verdict.issues.join("; ")}`,
        );
      }
      const event = verdict.event;
      if (event.sessionId !== sessionId) {
        throw new Error(
          `EventLog: corrupt line ${i + 1} in ${sessionId}.jsonl: event sessionId does not match its shard`,
        );
      }
      if (seenSessionSeq.has(event.sessionSeq)) {
        throw new Error(
          `EventLog: corrupt line ${i + 1} in ${sessionId}.jsonl: duplicate sessionSeq ${event.sessionSeq} (replayed line?)`,
        );
      }
      seenSessionSeq.add(event.sessionSeq);
      events.push(event);
      completeBytes += utf8ByteLength(line) + 1;
      if (isLastFragment && !text.endsWith("\n")) needsNewline = true;
    }
    events.sort((a, b) => a.sessionSeq - b.sessionSeq);
    return { events, tornTail, completeBytes, needsNewline };
  }

  private assertReady(): void {
    if (!this.initialized) throw new Error("EventLog: init() must be called before use");
  }

  private sessionPath(sessionId: string): string {
    assertSessionId(sessionId);
    return join(this.sessionsDir, `${sessionId}.jsonl`);
  }

  private persistMeta(): void {
    // loop102: unique tmp name — two writers sharing meta.json.tmp could
    // rename each other's half-written counter over the real one.
    const tmp = `${this.metaPath}.${process.pid}.${toStringThirtySix(mathRandom(), 36).slice(2, 10)}.tmp`;
    writeFileSync(tmp, JSON.stringify({ globalSeq: this.globalSeq }), "utf8");
    renameSync(tmp, this.metaPath);
  }

  /** loop102: another writer (CLI process on the same data dir) may have
   * appended since init/last append. Refresh the global counter from
   * meta and, if this session's shard changed size, re-read it so
   * seq/sessionSeq are never re-minted. Sequential interleaving is
   * fully covered; truly simultaneous writers still need a lock file
   * (registered, not silently claimed). */
  private syncExternal(sessionId: string, path: string): void {
    try {
      const meta = JSON.parse(readFileSync(this.metaPath, "utf8")) as { globalSeq?: unknown };
      if (
        numberIsSafeInteger(meta.globalSeq) &&
        (meta.globalSeq as number) > this.globalSeq
      ) {
        this.globalSeq = meta.globalSeq as number;
      }
    } catch {
      // meta is a cache; the shard scan below is authoritative.
    }
    let size: number | undefined;
    try {
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new Error(`EventLog: refusing to append to session "${sessionId}": shard is not a regular file`);
      }
      size = stat.size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error;
    }
    const known = this.knownSizes.get(sessionId);
    if (size === undefined) {
      if (known !== undefined && known > 0) {
        throw new Error(
          `EventLog: refusing to append to session "${sessionId}": shard disappeared since recovery (external deletion?)`,
        );
      }
      return;
    }
    if (known !== undefined && size === known) return;
    if (known === undefined && !this.bySession.has(sessionId) && size === 0) {
      this.knownSizes.set(sessionId, 0);
      return;
    }
    const parsed = this.parseSessionText(sessionId, readFileSync(path, "utf8"), false);
    const events = parsed.events;
    this.index = this.index.filter((event) => event.sessionId !== sessionId);
    let maxSessionSeq = 0;
    for (const event of events) {
      this.index.push(event);
      if (event.sessionSeq > maxSessionSeq) maxSessionSeq = event.sessionSeq;
      if (event.seq > this.globalSeq) this.globalSeq = event.seq;
    }
    this.index.sort((a, b) => a.seq - b.seq);
    if (events.length) {
      this.bySession.set(sessionId, [...events]);
      this.sessionSeqs.set(sessionId, maxSessionSeq);
    } else {
      this.bySession.delete(sessionId);
      this.sessionSeqs.delete(sessionId);
    }
    this.knownSizes.set(sessionId, size);
    this.noteRecovery("external-append-synced", "shard changed under this instance; re-read before appending", sessionId);
  }

  /**
   * 追加一条事件并落盘。序号在此统一分配（全局＋会话内），调用方不得自带。
   * 返回落盘后的完整事件对象。
   */
  append<Data = unknown>(
    sessionId: string,
    type: string,
    data: Data,
    actor?: ActorRef,
    time: number = Date.now(),
  ): SessionEvent<Data> {
    this.assertReady();
    const path = this.sessionPath(sessionId);
    // loop102 P1: the old order burned seq/sessionSeq before validating
    // or serializing (circular/BigInt/bad-type appends left permanent
    // gaps), wrote data=undefined as a line with NO data key (the next
    // restart then refused the whole log as corrupt), and aliased the
    // caller's data/actor objects into the index (mutating them later
    // rewrote history in memory while disk said otherwise). Now:
    // validate + serialize + round-trip FIRST, commit counters only
    // after the line is on disk, and index exactly the parsed line.
    const quarantined = this.quarantined.get(sessionId);
    if (quarantined !== undefined) {
      throw new Error(
        `EventLog: refusing to append to quarantined session "${sessionId}": ${quarantined}`,
      );
    }
    if (typeof type !== "string" || !EVENT_TYPE_PATTERN.test(type)) {
      throw new Error(
        "EventLog: refusing to append malformed event: type must be a lowercase token (a-z0-9/_-, at most 128 characters)",
      );
    }
    if (typeof time !== "number" || !Number.isFinite(time) || time < 0 || time > EVENT_MAX_TIME) {
      throw new Error(
        "EventLog: refusing to append malformed event: time must be a finite epoch within Date range",
      );
    }
    let cleanActor: ActorRef | undefined;
    if (actor !== undefined) {
      if (!actor || typeof actor !== "object" || Array.isArray(actor)) {
        throw new Error("EventLog: refusing to append malformed event: actor must be an object when present");
      }
      cleanActor = {};
      for (const [key, value] of Object.entries(actor)) {
        if (key !== "userId" && key !== "botId") {
          throw new Error(
            `EventLog: refusing to append malformed event: unknown actor key "${cleanLogText(key, 40)}"`,
          );
        }
        if (value === undefined || value === "") continue; // empty id = no id
        if (typeof value !== "string" || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value)) {
          throw new Error(
            `EventLog: refusing to append malformed event: actor.${key} must be a string of at most 256 characters without control characters`,
          );
        }
        cleanActor[key] = value;
      }
      if (!cleanActor.userId && !cleanActor.botId) cleanActor = undefined;
    }
    this.syncExternal(sessionId, path);
    const seq = this.globalSeq + 1;
    const sessionSeq = (this.sessionSeqs.get(sessionId) ?? 0) + 1;
    if (!numberIsSafeInteger(seq) || !numberIsSafeInteger(sessionSeq)) {
      throw new Error("EventLog: refusing to append: sequence space exhausted");
    }
    const event: SessionEvent<Data> = {
      v: EVENT_SCHEMA_VERSION,
      seq,
      sessionSeq,
      time,
      sessionId,
      type,
      data: (data === undefined ? null : data) as Data,
    };
    if (cleanActor !== undefined) event.actor = cleanActor;
    let line: string;
    try {
      line = JSON.stringify(event);
    } catch (error) {
      throw newTypeError(
        `EventLog: refusing to append non-serializable event data (${cleanLogText(error instanceof Error ? error.message : error, 100)})`,
      );
    }
    const stored = JSON.parse(line) as SessionEvent;
    const verdict = validateEventShape(stored);
    if (!verdict.ok) {
      throw new Error(`EventLog: refusing to append malformed event: ${verdict.issues.join("; ")}`);
    }
    try {
      appendFileSync(path, line + "\n", "utf8");
    } catch (error) {
      // Counters stay uncommitted; a partial write is a torn tail that
      // the next init() truncates. Forget the known size so a retry in
      // this process re-reads the shard instead of concatenating blind.
      this.knownSizes.delete(sessionId);
      throw error;
    }
    this.globalSeq = seq;
    this.sessionSeqs.set(sessionId, sessionSeq);
    this.index.push(stored);
    const sessionEvents = this.bySession.get(sessionId);
    if (sessionEvents) sessionEvents.push(stored);
    else this.bySession.set(sessionId, [stored]);
    this.knownSizes.set(
      sessionId,
      (this.knownSizes.get(sessionId) ?? 0) + utf8ByteLength(line) + 1,
    );
    try {
      this.persistMeta();
    } catch (error) {
      // The event line is the fact; meta is a rebuildable counter cache
      // (init rescans shards). Surface the failure, do not pretend the
      // append failed and invite a duplicate retry.
      this.persistFailures++;
      this.lastPersistError = cleanLogText(error instanceof Error ? error.message : error);
      this.noteRecovery("meta-persist-failed", this.lastPersistError, sessionId);
    }
    for (const listener of [...this.listeners]) {
      try {
        // Each listener gets its own copy: mutating it must not rewrite
        // the index or the caller's returned event.
        listener(JSON.parse(line) as SessionEvent);
      } catch (error) {
        this.listenerFailures++;
        this.lastListenerError = cleanLogText(error instanceof Error ? error.message : error);
      }
    }
    return JSON.parse(line) as SessionEvent<Data>;
  }

  /** 读回一个会话的全部事件（按 sessionSeq 顺序）；不存在返回空数组。 */
  readSession(sessionId: string): SessionEvent[] {
    const path = this.sessionPath(sessionId);
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return [];
      throw error;
    }
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`EventLog: corrupt shard ${sessionId}.jsonl: not a regular file`);
    }
    // Complete corrupt lines still throw here (never silently skipped);
    // only init() performs torn-tail recovery, with a recovery record.
    return this.parseSessionText(sessionId, readFileSync(path, "utf8"), false).events;
  }

  /**
   * 从内存索引读回一个会话的全部事件（按 sessionSeq 顺序），内容与
   * readSession 逐字段一致——索引在 init 时由同一批文件解析建成、
   * append 时同步入组，与磁盘同进程同源（T-198 对照测试钉死）。
   * 与 readSession 的区别只在来源：readSession 每次从磁盘重读重析
   * （兼作坏行检出面，语义保留给单会话读面）；本方法零磁盘 IO，
   * 供列表型端点等高频全量读面使用。返回的事件对象与索引共享
   * 引用（与 queryAudit 同契约），调用方只许读、不许改。
   * 不存在该会话返回空数组。
   */
  readSessionFromIndex(sessionId: string): SessionEvent[] {
    this.assertReady();
    assertSessionId(sessionId);
    const quarantined = this.quarantined.get(sessionId);
    if (quarantined !== undefined) {
      throw new Error(`EventLog: session "${sessionId}" is quarantined: ${quarantined}`);
    }
    const events = this.bySession.get(sessionId);
    if (!events) return [];
    return [...events].sort((a, b) => a.sessionSeq - b.sessionSeq);
  }

  /* loop56: per-bot session counts from the in-memory index.
     sessionCountOf used to readdir + readSession (full disk re-read
     and re-parse of every .jsonl) once PER BOT on every botView —
     ~0.85s of synchronous event-loop block per bot at 572 sessions,
     so group/state and /bots floored at ~4.4s for 5 bots and every
     other face queued behind the scans (status spikes, image
     precheck receipts at 21s). The index is built from the same
     files at init and appended in-process, so counts are identical;
     cached against globalSeq, recomputed only after new events. */
  private botSessionCounts56: { seq: number; counts: Map<string, number> } | undefined;
  sessionCountsByBotId(): Map<string, number> {
    this.assertReady();
    if (this.botSessionCounts56 && this.botSessionCounts56.seq === this.globalSeq)
      // loop102: hand out a copy — the cached Map itself was poisonable
      // by any caller until the next append.
      return newMap(this.botSessionCounts56.counts);
    const counts = new Map<string, number>();
    for (const events of this.bySession.values()) {
      const seen = new Set<string>();
      for (const event of events) {
        const botId = event.actor?.botId;
        if (botId && !seen.has(botId)) {
          seen.add(botId);
          counts.set(botId, (counts.get(botId) ?? 0) + 1);
        }
      }
    }
    this.botSessionCounts56 = { seq: this.globalSeq, counts };
    return newMap(counts);
  }

  hasSession(sessionId: string): boolean {
    return existsSync(this.sessionPath(sessionId));
  }

  /** 审计索引中的事件总数。 */
  get size(): number {
    return this.index.length;
  }

  get lastSeq(): number {
    return this.globalSeq;
  }

  /**
   * 回放（resume＝重放）：按序把会话事件折叠到归约器上，返回终态。
   * 归约器必须是纯函数——同一日志在任何进程重放出同一状态。
   */
  replay<State>(
    sessionId: string,
    fold: (state: State, event: SessionEvent) => State,
    initial: State,
  ): State {
    let state = initial;
    for (const event of this.readSession(sessionId)) {
      state = fold(state, event);
    }
    return state;
  }

  /** fork 种子：原会话日志中切点之前的连续前缀（原样事件）；turnIndex 见 computeForkCut。 */
  forkSeed(fromSessionId: string, turnIndex?: number): SessionEvent[] {
    const events = this.readSession(fromSessionId);
    return events.slice(0, computeForkCut(events, turnIndex));
  }

  /**
   * fork 出一个新会话：种子前缀按新会话重戳（sessionId/sessionSeq/全局 seq
   * 重新分配，type/data/actor/time 原样），末尾追加 `session/forked` 标记。
   * 标记事件带发起方 actor（fork 是可审计动作，必须可归属）。
   */
  fork(fromSessionId: string, toSessionId: string, actor?: ActorRef, turnIndex?: number): ForkResult {
    this.assertReady();
    assertSessionId(toSessionId);
    if (this.hasSession(toSessionId)) {
      throw new Error(`EventLog: fork target "${toSessionId}" already exists`);
    }
    // loop102: forking a typo'd/nonexistent source silently created a
    // marker-only session that looked like a real fork.
    assertSessionId(fromSessionId);
    if (!this.hasSession(fromSessionId)) {
      throw new Error(`EventLog: fork source "${cleanLogText(fromSessionId, 64)}" does not exist`);
    }
    const seed = this.forkSeed(fromSessionId, turnIndex);
    const copied: SessionEvent[] = [];
    for (const event of seed) {
      copied.push(this.append(toSessionId, event.type, event.data, event.actor, event.time));
    }
    this.append(
      toSessionId,
      EventTypes.SessionForked,
      {
        from: fromSessionId,
        seedCount: seed.length,
        cutSeq: seed.length ? seed[seed.length - 1]!.seq : 0,
        ...(turnIndex !== undefined ? { turnIndex } : {}),
      },
      actor,
    );
    return {
      sessionId: toSessionId,
      events: copied,
      cutSeq: seed.length ? seed[seed.length - 1]!.seq : 0,
    };
  }

  /** 审计视图：按 user/bot/session/type 过滤同一条日志（结果按全局 seq）。 */
  queryAudit(query: AuditQuery): SessionEvent[] {
    this.assertReady();
    // loop102: unknown/mistyped filter fields were silently ignored, so
    // a typo'd audit query returned the whole log looking like a match.
    if (!query || typeof query !== "object" || Array.isArray(query)) {
      throw newTypeError("EventLog: audit query must be an object");
    }
    for (const [key, value] of Object.entries(query)) {
      if (key !== "userId" && key !== "botId" && key !== "sessionId" && key !== "type") {
        throw newTypeError(`EventLog: unknown audit query field "${cleanLogText(key, 40)}"`);
      }
      if (value !== undefined && typeof value !== "string") {
        throw newTypeError(`EventLog: audit query field "${key}" must be a string`);
      }
    }
    return this.index.filter((event) => {
      if (query.sessionId !== undefined && event.sessionId !== query.sessionId) return false;
      if (query.type !== undefined && event.type !== query.type) return false;
      if (query.userId !== undefined && event.actor?.userId !== query.userId) return false;
      if (query.botId !== undefined && event.actor?.botId !== query.botId) return false;
      return true;
    });
  }
}
