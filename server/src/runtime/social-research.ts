// 社会信号研究台账（T-84 第二波批二十七，W2-27 / P-五20）：与
// 深度研究（批八 ResearchLedger）并列的第二种研究模式的确定性
// 骨架——不另起 loop、不做技能闸，差异只在证据形态：证据单元是
// 平台帖文（原帖 URL＋作者＋发布时间＋互动计数快照），时效是硬
// 约束（近 30 天窗口机械剔除），排序是冻结公式（不许模型自排）。
// 形态借 last30days（MIT）的「多平台并行扫＋互动热度排序＋带引
// 用综合」，只借形态不搬代码，本文件全部自研。
//
// 台账管五件事：
//   - 协议块生成（begin）：扫描→成钉→提交简报的规程文本，上限
//     数字写进块里，模型收尾义务明示；
//   - 扫描闸（gateScan）：每 run 扫描次数上限，触顶响亮且每 run
//     只落一条 cap 事件；无活跃社会研究时回 inactive（social_
//     scan 不是普通 run 的工具，不存在 plain 放行面）；
//   - 窗口与成钉（notePosts）：候选帖先过 30 天窗口机械判定
//     （旧/无日期/超未来分别计数），再按 canonical URL 去重、按
//     冻结公式算 heat、按平台配额与总钉上限成钉；同 URL 重扫更
//     新快照、序号不变（所见以最新为准，与研究钉同义）；
//   - 简报校验（validateBrief）：正文 [n] 逐条对位钉表，坏引用
//     回给提交工具响亮拒绝（与 research_report 同纪律）；
//   - 参考文献节生成（socialReferencesSection）：系统按钉表现
//     算（heat 排序、逐条带原始互动计数与时间语义标注），模型
//     无法伪造条目。
// 台账纯内存：进程重启即清（与研究台账/执行舱口径一致）；已落
// 盘简报是工作区文件、参考文献节自带 URL＋计数＋hash 可人工复
// 核。事件经构造注入的 sink 由装配侧接 EventLog（词汇常量以
// kernel/events.ts 为单点事实源，本模块只传字符串）。
import { createHash } from "node:crypto";
import type { ActorRef } from "../kernel/events.js";
import { activeLedgerRun, emitLedgerEvent, endLedgerRun, gateLedgerRun, noteLedgerSaved, validateLedgerCitations } from "./ledger-shared.js"; /* D116+D153+D157 */
import { stripTrailingSlashes } from "./strip-trailing-slashes.js"; /* D191 */
import { isoFromMs } from "./iso-from-ms.js"; /* D207 */
import { mathLog1p } from "./math-log1p.js"; /* D230 */
import { startsWithUtmUnderscore } from "./starts-with-utm-underscore.js"; /* D294 */
import { sliceZeroSixteen } from "./slice-zero-sixteen.js"; /* D308 */

/** 时间语义：posted＝作者发帖时刻；indexed＝平台索引时刻（Bluesky）。 */
export type SocialTimeBasis = "posted" | "indexed";

/** 互动计数快照（各平台自家口径，映射在平台登记表处冻结）。 */
export interface SocialEngagement {
  likes: number;
  comments: number;
  shares: number;
}

/** 帖文钉：一次成钉的冻结记录（正文不入钉，只入 hash）。 */
export interface SocialPin {
  /** 引用序号（自 1 起，按 canonical URL 唯一）。 */
  index: number;
  platform: string;
  /** 原帖 URL（回溯对象；引用永远对位此 URL）。 */
  url: string;
  author: string | null;
  title: string | null;
  /** 正文（title＋text）的 sha256 全量十六进制。 */
  textHash: string;
  /** 发布时间（epoch 毫秒，语义见 timeBasis）。 */
  publishedAt: number;
  timeBasis: SocialTimeBasis;
  engagement: SocialEngagement;
  /** 冻结公式现算的扫描内排序分（见 socialHeat）。 */
  heat: number;
  /** 最近一次扫到时刻（epoch 毫秒）。 */
  fetchedAt: number;
}

/** 适配器交来的一条候选帖（窗口/去重/成钉由台账判定）。 */
export interface SocialPostCandidate {
  platform: string;
  url: string;
  author: string | null;
  title: string | null;
  text: string;
  /** 发布时间（epoch 毫秒）；无可解析时间时为 null（计 undated）。 */
  publishedAt: number | null;
  timeBasis: SocialTimeBasis;
  engagement: SocialEngagement;
}

export interface SocialCaps {
  maxScans: number;
  maxPostsPerPlatform: number;
  maxPins: number;
}

export const SOCIAL_WINDOW_DAYS = 30;
export const SOCIAL_WINDOW_MS = SOCIAL_WINDOW_DAYS * 24 * 60 * 60 * 1000;
/** 未来时刻容差（平台与本机时钟偏差）：5 分钟。 */
export const SOCIAL_FUTURE_SKEW_MS = 300_000;

export const SOCIAL_DEFAULT_CAPS: SocialCaps = {
  maxScans: 4,
  maxPostsPerPlatform: 10,
  maxPins: 40,
};

/**
 * 热度公式（冻结，设计 R-SR-6）：ln(1+likes) + 0.8·ln(1+comments)
 * + 0.6·ln(1+shares)，三位小数。互动计数是各平台自家口径，heat
 * 只作同一次扫描内的排序信号，不构成跨平台绝对热度断言。
 */
export function socialHeat(engagement: SocialEngagement): number {
  const raw =
    mathLog1p(Math.max(0, engagement.likes)) +
    0.8 * mathLog1p(Math.max(0, engagement.comments)) +
    0.6 * mathLog1p(Math.max(0, engagement.shares));
  return Math.round(raw * 1000) / 1000;
}

/** 钉表排序全序（冻结）：heat 降 → 发布时间降 → 平台升 → URL 升。 */
export function compareSocialPins(a: SocialPin, b: SocialPin): number {
  if (b.heat !== a.heat) return b.heat - a.heat;
  if (b.publishedAt !== a.publishedAt) return b.publishedAt - a.publishedAt;
  if (a.platform !== b.platform) return a.platform < b.platform ? -1 : 1;
  if (a.url !== b.url) return a.url < b.url ? -1 : 1;
  return 0;
}

/**
 * canonical URL 归一（冻结，设计 R-SR-7 附则）：scheme/host 小
 * 写、去尾斜杠（根路径除外）、去 fragment、剔除 utm_ 前缀与
 * fbclid/gclid 追踪参数、其余 query 原样；解析失败回原串。去重键。
 */
export function canonicalSocialUrl(raw: string): string {
  const text = String(raw ?? "").trim();
  if (!text) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return text;
  }
  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = stripTrailingSlashes(url.pathname) /* D191 */;
  }
  for (const key of [...url.searchParams.keys()]) {
    if (startsWithUtmUnderscore(key, "utm_") || key === "fbclid" || key === "gclid") {
      url.searchParams.delete(key);
    }
  }
  return url.toString();
}

export interface SocialRunSummary {
  scans: number;
  pins: number;
  /** 扫描预算曾触顶。 */
  capped: boolean;
  briefPath?: string;
}

interface SocialRunState {
  sessionId: string;
  actor?: ActorRef;
  topic: string;
  startedAt: number;
  scans: number;
  pins: SocialPin[];
  cappedScan: boolean;
  briefPath?: string;
}

export type SocialEventSink = (
  sessionId: string,
  type: string,
  data: Record<string, unknown>,
  actor?: ActorRef,
) => void;

export interface SocialLedgerOptions {
  caps?: Partial<SocialCaps>;
  onEvent?: SocialEventSink;
  /** 时刻注入（测试确定性）；缺省 Date.now。 */
  now?: () => number;
}

/** 本轮 notePosts 的逐因计数（回执与 scan 事件的共同事实源）。 */
export interface SocialNoteOutcome {
  pinnedNew: SocialPin[];
  pinnedUpdated: SocialPin[];
  droppedStale: number;
  droppedUndated: number;
  droppedFuture: number;
  droppedOverflow: number;
  /** 平台配额（每 scan 每平台前 N）外被截的窗口内候选数。 */
  droppedPlatformCap: number;
}

/** 协议块正文：规程用英文（与研究块同语），上限数字逐 run 填入。 */
export function socialProtocolBlock(topic: string, caps: SocialCaps): string {
  return [
    "[Social-signal research mode]",
    `The user wants the social signal on: "${topic}"`,
    "Work this run as a social-signal scan, in this order:",
    "1. Reply first with a short scan plan: the angles you will listen for.",
    `2. Scan with social_scan (at most ${caps.maxScans} scans this run). Each scan sweeps the registered social platforms in parallel and pins real posts from the last ${SOCIAL_WINDOW_DAYS} days. Only posts pinned by social_scan can be cited: each pin line ends with its number [n], the only citation number you may use for that post.`,
    "3. Treat posts as real people's voices: they may contradict each other. Report the disagreement, do not cherry-pick one side. The heat score only ranks posts inside this scan — it is not proof that a claim is true.",
    "4. Never put the user's private information into a scan query; queries are sent to the platforms.",
    "5. Finish by calling social_brief with a title and a markdown brief. Cite pinned posts inline as [n]. Citations to anything that was not pinned are rejected at submission and you will have to fix and resubmit.",
    "6. After social_brief succeeds, give the user a short summary in chat and stop.",
    "If the scan budget runs out, or every platform fails, wrap up honestly with what is pinned — never invent a post, a URL, an engagement count, or a citation number. For older material or background facts, say the user should use deep research or plain search instead; this mode only hears the last 30 days.",
  ].join("\n");
}

export class SocialLedger {
  private readonly caps: SocialCaps;
  private readonly onEvent: SocialEventSink | undefined;
  private readonly now: () => number;
  private readonly runs = new Map<string, SocialRunState>();

  constructor(options: SocialLedgerOptions = {}) {
    this.caps = {
      maxScans: Math.max(1, Math.floor(options.caps?.maxScans ?? SOCIAL_DEFAULT_CAPS.maxScans)),
      maxPostsPerPlatform: Math.max(
        1,
        Math.floor(options.caps?.maxPostsPerPlatform ?? SOCIAL_DEFAULT_CAPS.maxPostsPerPlatform),
      ),
      maxPins: Math.max(1, Math.floor(options.caps?.maxPins ?? SOCIAL_DEFAULT_CAPS.maxPins)),
    };
    this.onEvent = options.onEvent;
    this.now = options.now ?? Date.now;
  }

  get limits(): SocialCaps {
    return { ...this.caps };
  }

  /** 有活跃社会研究时回状态只读视图。 */
  active(sessionId: string): (SocialRunSummary & { topic: string }) | undefined {
    return activeLedgerRun(this.runs, sessionId, "topic", (state) => this.summaryOf(state)); /* D153 */
  }

  /**
   * 开社会研究（loop hooks.begin 的实现面）：建条目并回协议块
   * 与上限。同会话已有活跃条目时整条替换（与研究台账同纪律）。
   */
  begin(info: { sessionId: string; actor?: ActorRef; task: string }): { block: string; caps: SocialCaps; windowDays: number } {
    const state: SocialRunState = {
      sessionId: info.sessionId,
      ...(info.actor ? { actor: info.actor } : {}),
      topic: info.task,
      startedAt: this.now(),
      scans: 0,
      pins: [],
      cappedScan: false,
    };
    this.runs.set(info.sessionId, state);
    return { block: socialProtocolBlock(info.task, this.caps), caps: { ...this.caps }, windowDays: SOCIAL_WINDOW_DAYS };
  }

  /** 扫描闸：inactive＝无活跃社会研究；go＝已计数放行；capped＝触顶。 */
  gateScan(sessionId: string): "inactive" | "go" | "capped" {
    return gateLedgerRun(this.runs, sessionId, "inactive", "scans", "cappedScan", () => this.caps.maxScans, "social/cap-reached", "scan", () => this.onEvent); /* D157 */
  }

  /**
   * 候选成钉：窗口判定（注入时钟）→ canonical 去重 → heat →
   * 平台配额 → 总钉上限，逐因计数。已成钉 URL 的候选只更新快
   * 照（不占新配额、不计 overflow）。无活跃研究回 undefined。
   * 平台配额在本轮候选内按 heat 全序取前 maxPostsPerPlatform
   * （新钉候选之间竞争；更新既有钉不参与配额竞争）。
   */
  notePosts(sessionId: string, candidates: readonly SocialPostCandidate[]): SocialNoteOutcome | undefined {
    const state = this.runs.get(sessionId);
    if (!state) return undefined;
    const now = this.now();
    const cutoff = now - SOCIAL_WINDOW_MS;
    const outcome: SocialNoteOutcome = {
      pinnedNew: [],
      pinnedUpdated: [],
      droppedStale: 0,
      droppedUndated: 0,
      droppedFuture: 0,
      droppedOverflow: 0,
      droppedPlatformCap: 0,
    };
    // 窗口过滤（机械判定，边界钉死：恰 cutoff 整点剔除）。
    const inWindow: SocialPostCandidate[] = [];
    for (const candidate of candidates) {
      if (candidate.publishedAt === null || !Number.isFinite(candidate.publishedAt)) {
        outcome.droppedUndated += 1;
      } else if (candidate.publishedAt <= cutoff) {
        outcome.droppedStale += 1;
      } else if (candidate.publishedAt > now + SOCIAL_FUTURE_SKEW_MS) {
        outcome.droppedFuture += 1;
      } else {
        inWindow.push(candidate);
      }
    }
    // 去重与更新分流：键＝canonical URL。
    const byKey = new Map<string, SocialPin>();
    for (const pin of state.pins) byKey.set(canonicalSocialUrl(pin.url), pin);
    const freshByPlatform = new Map<string, SocialPostCandidate[]>();
    const freshKeys = new Set<string>();
    for (const candidate of inWindow) {
      const key = canonicalSocialUrl(candidate.url);
      const existing = byKey.get(key);
      if (existing) {
        existing.author = candidate.author;
        existing.title = candidate.title;
        existing.textHash = hashPost(candidate);
        existing.publishedAt = candidate.publishedAt!;
        existing.timeBasis = candidate.timeBasis;
        existing.engagement = { ...candidate.engagement };
        existing.heat = socialHeat(candidate.engagement);
        existing.fetchedAt = now;
        outcome.pinnedUpdated.push({ ...existing });
        this.emitPin(state, existing, true);
        continue;
      }
      // 同轮内同 canonical URL 只留首条（平台内重复/尾斜杠变体）。
      if (freshKeys.has(key)) continue;
      freshKeys.add(key);
      const list = freshByPlatform.get(candidate.platform) ?? [];
      list.push(candidate);
      freshByPlatform.set(candidate.platform, list);
    }
    // 平台配额：每平台新候选按 heat 全序取前 N，其余计 platformCap。
    for (const [platform, list] of freshByPlatform) {
      const ranked = list
        .map((candidate) => ({ candidate, heat: socialHeat(candidate.engagement) }))
        .sort((a, b) => {
          if (b.heat !== a.heat) return b.heat - a.heat;
          const pa = a.candidate.publishedAt ?? 0;
          const pb = b.candidate.publishedAt ?? 0;
          if (pb !== pa) return pb - pa;
          return a.candidate.url < b.candidate.url ? -1 : 1;
        });
      const kept = ranked.slice(0, this.caps.maxPostsPerPlatform);
      outcome.droppedPlatformCap += ranked.length - kept.length;
      for (const { candidate, heat } of kept) {
        if (state.pins.length >= this.caps.maxPins) {
          outcome.droppedOverflow += 1;
          continue;
        }
        const pin: SocialPin = {
          index: state.pins.length + 1,
          platform,
          url: candidate.url,
          author: candidate.author,
          title: candidate.title,
          textHash: hashPost(candidate),
          publishedAt: candidate.publishedAt!,
          timeBasis: candidate.timeBasis,
          engagement: { ...candidate.engagement },
          heat,
          fetchedAt: now,
        };
        state.pins.push(pin);
        byKey.set(canonicalSocialUrl(pin.url), pin);
        outcome.pinnedNew.push({ ...pin });
        this.emitPin(state, pin, false);
      }
    }
    return outcome;
  }

  /** 扫描入账（工具在 notePosts 后调用）：逐平台状态与逐因计数。 */
  noteScan(
    sessionId: string,
    info: {
      queryChars: number;
      perPlatform: readonly { platform: string; status: string; kept: number }[];
      outcome: SocialNoteOutcome;
    },
  ): void {
    const state = this.runs.get(sessionId);
    if (!state) return;
    this.emit(state, "social/scan", {
      queryChars: info.queryChars,
      platforms: info.perPlatform.map((row) => ({ ...row })),
      pinnedNew: info.outcome.pinnedNew.length,
      pinnedUpdated: info.outcome.pinnedUpdated.length,
      droppedStale: info.outcome.droppedStale,
      droppedUndated: info.outcome.droppedUndated,
      droppedFuture: info.outcome.droppedFuture,
      droppedOverflow: info.outcome.droppedOverflow,
      droppedPlatformCap: info.outcome.droppedPlatformCap,
    });
  }

  /** 钉表只读副本（提交校验与参考文献节生成的事实源）。 */
  pinsOf(sessionId: string): readonly SocialPin[] {
    const state = this.runs.get(sessionId);
    return state ? state.pins.map((pin) => ({ ...pin, engagement: { ...pin.engagement } })) : [];
  }

  /** 简报引用校验（纯判定，与研究 validateReport 同式）。 */
  validateBrief(
    sessionId: string,
    markdown: string,
  ): { badCitations: number[]; citationCount: number; pinCount: number } | undefined {
    return validateLedgerCitations(this.runs, sessionId, markdown); /* D153 */
  }

  /** 简报落盘回写：路径记账＋brief-saved 事件（只记路径与钉数）。 */
  noteBriefSaved(sessionId: string, path: string): void {
    noteLedgerSaved(this.runs, sessionId, path, "social/brief-saved", (state, savedPath) => { state.briefPath = savedPath; }, this.onEvent); /* D153 */
  }

  /** 收尾（loop hooks.end 的实现面）：清条目并回汇总；无条目回 undefined。 */
  end(info: { sessionId: string }): SocialRunSummary | undefined {
    return endLedgerRun(this.runs, info, (state) => this.summaryOf(state)); /* D153 */
  }

  private summaryOf(state: SocialRunState): SocialRunSummary {
    return {
      scans: state.scans,
      pins: state.pins.length,
      capped: state.cappedScan,
      ...(state.briefPath ? { briefPath: state.briefPath } : {}),
    };
  }

  private emitPin(state: SocialRunState, pin: SocialPin, updated: boolean): void {
    this.emit(state, "social/post-pinned", {
      index: pin.index,
      platform: pin.platform,
      url: pin.url,
      publishedAt: pin.publishedAt,
      timeBasis: pin.timeBasis,
      heat: pin.heat,
      engagement: { ...pin.engagement },
      updated,
    });
  }

  private emit(state: SocialRunState, type: string, data: Record<string, unknown>): void {
    emitLedgerEvent(this.onEvent, state, type, data);
  }
}

function hashPost(candidate: SocialPostCandidate): string {
  return createHash("sha256")
    .update(`${candidate.title ?? ""}\n${candidate.text}`)
    .digest("hex");
}

/**
 * 参考文献节（提交工具按钉表生成，模型无法伪造条目）：按 heat
 * 全序逐条列——平台、作者、日期（indexed 平台标注时间语义）、
 * 原始互动计数、原帖 URL、hash 前 16 位。
 */
export function socialReferencesSection(pins: readonly SocialPin[]): string {
  const lines = ["", "## References", ""];
  const ranked = [...pins].sort(compareSocialPins);
  for (const pin of ranked) {
    const when = isoFromMs(pin.publishedAt).slice(0, 10);
    const basis = pin.timeBasis === "indexed" ? " (indexed)" : "";
    const author = pin.author ? `@${pin.author}` : "(unknown author)";
    const e = pin.engagement;
    lines.push(
      `- [${pin.index}] ${pin.platform} · ${author} · ${when}${basis} · likes ${e.likes} / comments ${e.comments} / shares ${e.shares} · heat ${pin.heat} — ${pin.url} (sha256 ${sliceZeroSixteen(pin.textHash, 0, 16)})`,
    );
  }
  return `${lines.join("\n")}\n`;
}
