// 两层预过滤＋批量合并窗口（T-29 视频核销 B2/B3，源：视频一
// DeepSeek Super-agent 构想的「两层过滤＋批量合并判断」）：
// 渠道事件（邮件/GitHub 评论/webhook…）在唤醒大模型之前先过两道
// 闸——第一层固定规则（来源/关键词/限额，确定性、零成本），第二
// 层注入的轻量模型判定（语义二判）。只有两层都放行的事件才进入
// Router 分派（B1）。每一道裁决都带理由产出 verdict——「为什么
// 这条没被处理」永远可查，与框架的降级可见纪律一致。
// 本层不读墙钟：事件时刻经 event.at 注入、窗口判定经参数注入，
// 可测可重放（与 automations 同纪律）。

/* ---------------- events ---------------- */

/** 进入预过滤的渠道事件（装配侧把各渠道素材归一到这个形状）。 */
export interface PrefilterEvent {
  id: string;
  /** 来源渠道标识（mail/github/webhook/…）：规则按来源过滤与限额。 */
  source: string;
  /** 归属 bot（分派与收件面用；规则层不按 bot 过滤）。 */
  botId?: string;
  userId?: string;
  from?: string;
  subject?: string;
  /** 正文（关键词规则与轻量判定共用此面）。 */
  text: string;
  /** 事件时刻（epoch 毫秒）。 */
  at: number;
  /** 输入引用（文件路径/事件指针/外部引用，透传进分派单 inputRefs）。 */
  ref?: string;
}

/* ---------------- layer 1: fixed rules ---------------- */

export interface PrefilterRules {
  /** 来源白名单：非空时不在名单内的来源一律 drop；缺省/空＝全放行。 */
  allowedSources?: readonly string[];
  /** 来源黑名单（先于白名单判定）。 */
  blockedSources?: readonly string[];
  /** 关键词黑名单：subject＋text 命中任一（大小写不敏感）即 drop。 */
  denyKeywords?: readonly string[];
  /** 每来源限额：窗口内最多放行 count 条（按事件时刻滚动计）。 */
  rateLimit?: { count: number; windowMs: number };
}

/* ---------------- layer 2: light judge ---------------- */

export interface PrefilterJudgeVerdict {
  wake: boolean;
  reason?: string;
}

/**
 * 轻量判定口（装配侧以小模型实现）：一次收下全部规则放行事件、
 * 逐条回 wake/drop＋理由。批量形态与 B3 的合并窗口配套——合并后
 * 一批判一次，不逐条烧调用。
 */
export type PrefilterJudge = (
  events: readonly PrefilterEvent[],
) =>
  | Promise<ReadonlyMap<string, PrefilterJudgeVerdict>>
  | ReadonlyMap<string, PrefilterJudgeVerdict>;

export interface PrefilterVerdict {
  eventId: string;
  decision: "wake" | "drop";
  /** 裁决出自哪一层。 */
  layer: "rule" | "model";
  reason: string;
}

export interface PrefilterResult {
  /** 两层都放行的事件（保持入参顺序）。 */
  wake: PrefilterEvent[];
  /** 全部事件的裁决（与入参同序，逐条带理由）。 */
  verdicts: PrefilterVerdict[];
  /** 轻量判定异常降级（判定面挂了时为 true，裁决仍全量产出）。 */
  degraded: boolean;
}

export class Prefilter {
  private readonly rules: PrefilterRules;
  private readonly judge: PrefilterJudge | undefined;
  /** 每来源已放行事件的时刻环（限额滚动窗的跨批状态）。 */
  private readonly wakeLog = new Map<string, number[]>();

  constructor(options: { rules?: PrefilterRules; judge?: PrefilterJudge } = {}) {
    this.rules = options.rules ?? {};
    this.judge = options.judge;
  }

  /**
   * 两层评估（永不抛错）：规则层逐条判，活下来的整批交轻量判定；
   * 判定面异常/漏判一律收敛为 drop＋理由（成本闸门口径：不确定
   * 就不唤醒大模型），并以 degraded 标记使降级可见。
   */
  async evaluate(events: readonly PrefilterEvent[]): Promise<PrefilterResult> {
    const verdicts: PrefilterVerdict[] = [];
    const survivors: PrefilterEvent[] = [];
    for (const event of events) {
      const rule = this.applyRules(event, survivors);
      if (rule) {
        verdicts.push({ eventId: event.id, decision: "drop", layer: "rule", reason: rule });
      } else {
        survivors.push(event);
      }
    }
    let degraded = false;
    const woken = new Set<string>();
    if (survivors.length && this.judge) {
      let judged: ReadonlyMap<string, PrefilterJudgeVerdict> | undefined;
      try {
        judged = await this.judge(survivors);
      } catch {
        degraded = true;
      }
      for (const event of survivors) {
        const verdict = judged?.get(event.id);
        if (!judged) {
          verdicts.push({
            eventId: event.id,
            decision: "drop",
            layer: "model",
            reason: "judge-error: light judge failed; dropped fail-closed",
          });
        } else if (!verdict) {
          verdicts.push({
            eventId: event.id,
            decision: "drop",
            layer: "model",
            reason: "judge-no-verdict: light judge returned no verdict for this event",
          });
        } else if (verdict.wake) {
          woken.add(event.id);
          verdicts.push({
            eventId: event.id,
            decision: "wake",
            layer: "model",
            reason: verdict.reason || "judge-wake",
          });
        } else {
          verdicts.push({
            eventId: event.id,
            decision: "drop",
            layer: "model",
            reason: verdict.reason || "judge-drop",
          });
        }
      }
    } else {
      for (const event of survivors) {
        woken.add(event.id);
        verdicts.push({
          eventId: event.id,
          decision: "wake",
          layer: "rule",
          reason: "rules-passed (no light judge configured)",
        });
      }
    }
    // 裁决按入参顺序回排（规则层与模型层是分两段产出的）。
    const byId = new Map(verdicts.map((v) => [v.eventId, v]));
    const ordered = events
      .map((event) => byId.get(event.id))
      .filter((v): v is PrefilterVerdict => v !== undefined);
    const wake = events.filter((event) => woken.has(event.id));
    // 限额记账只记真正放行的（滚动窗状态跨批延续）。
    for (const event of wake) this.noteWake(event);
    return { wake, verdicts: ordered, degraded };
  }

  /**
   * 规则层单条判定：返回 drop 理由，放行返回 null。batchSurvivors
   * 是本批已过规则层的同源前序事件——限额按「历史放行＋本批已放行」
   * 一起计，否则一整批同源事件能整批穿透限额。
   */
  private applyRules(event: PrefilterEvent, batchSurvivors: readonly PrefilterEvent[]): string | null {
    const rules = this.rules;
    if (rules.blockedSources?.includes(event.source)) {
      return `source-blocked: ${event.source}`;
    }
    if (rules.allowedSources?.length && !rules.allowedSources.includes(event.source)) {
      return `source-not-allowed: ${event.source}`;
    }
    if (rules.denyKeywords?.length) {
      const haystack = `${event.subject ?? ""}\n${event.text}`.toLowerCase();
      for (const keyword of rules.denyKeywords) {
        const needle = keyword.trim().toLowerCase();
        if (needle && haystack.includes(needle)) return `deny-keyword: ${keyword}`;
      }
    }
    if (rules.rateLimit) {
      const { count, windowMs } = rules.rateLimit;
      const history = this.prunedLog(event.source, event.at, windowMs).length;
      const inBatch = batchSurvivors.filter(
        (e) => e.source === event.source && event.at - e.at < windowMs && e.at <= event.at,
      ).length;
      if (history + inBatch >= count) {
        return `rate-limit: source ${event.source} already woke ${count} events within ${windowMs}ms`;
      }
    }
    return null;
  }

  private prunedLog(source: string, at: number, windowMs: number): number[] {
    const log = (this.wakeLog.get(source) ?? []).filter((t) => at - t < windowMs);
    this.wakeLog.set(source, log);
    return log;
  }

  private noteWake(event: PrefilterEvent): void {
    if (!this.rules.rateLimit) return;
    const log = this.prunedLog(event.source, event.at, this.rules.rateLimit.windowMs);
    log.push(event.at);
  }
}

/* ---------------- B3: coalescing window ---------------- */

export interface CoalesceBatch {
  /** 分组键（默认 source|botId|from）。 */
  key: string;
  events: PrefilterEvent[];
  firstAt: number;
  lastAt: number;
}

export interface EventCoalescerOptions {
  /** 合并窗口（毫秒）：同组事件在窗口内攒批，窗口到点整批放行。 */
  windowMs: number;
  /** 单批上限：攒满即不等窗口、立即成批。 */
  maxBatch: number;
  keyOf?: (event: PrefilterEvent) => string;
}

const defaultKeyOf = (event: PrefilterEvent): string =>
  `${event.source}|${event.botId ?? ""}|${event.from ?? ""}`;

/**
 * 批量合并窗口（B3）：同源事件先攒成一批再过预过滤/分派——
 * 逐条处理既烧判定调用又让上下文碎片化。双触发：窗口到点
 * （drain(now)）或攒满上限（push 直接回批）。时钟经参数注入。
 */
export class EventCoalescer {
  private readonly windowMs: number;
  private readonly maxBatch: number;
  private readonly keyOf: (event: PrefilterEvent) => string;
  private readonly groups = new Map<string, PrefilterEvent[]>();

  constructor(options: EventCoalescerOptions) {
    if (!Number.isFinite(options.windowMs) || options.windowMs <= 0) {
      throw new RangeError("EventCoalescer: windowMs must be positive");
    }
    if (!Number.isInteger(options.maxBatch) || options.maxBatch < 1) {
      throw new RangeError("EventCoalescer: maxBatch must be a positive integer");
    }
    this.windowMs = options.windowMs;
    this.maxBatch = options.maxBatch;
    this.keyOf = options.keyOf ?? defaultKeyOf;
  }

  /** 入队一条事件；攒满上限时立即成批返回（否则 null）。 */
  push(event: PrefilterEvent): CoalesceBatch | null {
    const key = this.keyOf(event);
    const group = this.groups.get(key) ?? [];
    group.push(event);
    if (group.length >= this.maxBatch) {
      this.groups.delete(key);
      return toBatch(key, group);
    }
    this.groups.set(key, group);
    return null;
  }

  /** 取走全部窗口已到点的批次（以组内最早事件时刻起算窗口）。 */
  drain(now: number): CoalesceBatch[] {
    const out: CoalesceBatch[] = [];
    for (const [key, group] of this.groups) {
      const first = group[0];
      if (first && now - first.at >= this.windowMs) {
        out.push(toBatch(key, group));
        this.groups.delete(key);
      }
    }
    return out;
  }

  /** 强制放行全部在攒批次（关停/排空用）。 */
  flush(): CoalesceBatch[] {
    const out = [...this.groups.entries()].map(([key, group]) => toBatch(key, group));
    this.groups.clear();
    return out;
  }

  get pendingCount(): number {
    let n = 0;
    for (const group of this.groups.values()) n += group.length;
    return n;
  }
}

function toBatch(key: string, events: PrefilterEvent[]): CoalesceBatch {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  return {
    key,
    events: sorted,
    firstAt: sorted[0]?.at ?? 0,
    lastAt: sorted[sorted.length - 1]?.at ?? 0,
  };
}
