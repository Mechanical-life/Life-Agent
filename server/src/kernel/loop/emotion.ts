// 情绪引擎（T-37「AI 情绪模拟」）：框架一方内置模块——与 intent.ts
// 同层同纪律（永不抛错、失败收敛为「无注记继续回合」、降级落事件
// 可见）。架构裁定（设计 §2）：情绪的三件必需品——读带 botId 与
// 载荷的回合事件、每回合向系统提示追加心情注记、回合开始前做罢工
// 闸——外部 L0/L1 插件一件都做不到（事件投递载荷被裁剪、无注入
// 点），故引擎内置，插件包 me.example.emotion 只作安装/授权/启停/
// 设置/上架载体；启用门读插件记录（装配注入 gate 回调），未装或
// 未启用时本模块恒沉默：不落事件、不改状态、beginTurn 恒 proceed。
//
// 红线（设计 §6，结构性而非文案）：本模块对审批/沙箱/资金面零写
// 路径（只读自己的状态与事件日志）；注记与罢工文案全是代码所有
// 的版本化模板，模型输出永不回流为触发；状态 per-bot 隔离、只进
// emotion 专用会话与投影文件，永不写长期记忆与 persona。
// 成本：v1 零额外模型调用（规则词表＋事件计数）。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { EventTypes, type ActorRef, type SessionEvent } from "../events.js";
import type { EventLog } from "../event-log.js";
import type { PluginManifest, PluginSettingField } from "../../plugins/manifest.js";
import type { EmotionTurnProvider, EmotionTurnRequest, EmotionTurnVerdict, TurnOrigin } from "./types.js";
import { dayKeyOf } from "../../runtime/day-key.js"; /* D123 */
import { padTwo } from "../../runtime/pad-two.js"; /* D193 */
import { clampZeroCap } from "../../runtime/clamp-zero-cap.js"; /* D194 */
import { mathTrunc } from "../../runtime/math-trunc.js"; /* D211 */
import { DEFAULT_EMOTION_LANG307, DEFAULT_EMOTION_STATE_PATH_SEGMENTS307 } from "../../tools/defaults307.js"; /* loop307 P1-10 */
import { mathPow } from "../../runtime/math-pow.js"; /* D229 */
import { mathSign } from "../../runtime/math-sign.js"; /* D236 */
import { mathAbs } from "../../runtime/math-abs.js"; /* D260 */
import { newDateValue } from "../../runtime/new-date-value.js"; /* D261 */
import { objectFromEntries } from "../../runtime/object-from-entries.js"; /* D262 */
import { processCwd } from "../../runtime/process-cwd.js"; /* D271 */
import { dateGetHours } from "../../runtime/date-get-hours.js"; /* D314 */

export const EMOTION_PLUGIN_ID = "me.example.emotion";
/** 情绪事件专用会话（类比 PLUGIN_SESSION 的注册表审计流）。 */
export const EMOTION_SESSION = "emotion";
export const EMOTION_LEXICON_VERSION = "emotion-lexicon-v1";
export const EMOTION_NOTE_VERSION = "emotion-note-v1";
export const EMOTION_STRIKE_VERSION = "emotion-strike-v1";

/* ---------------- 状态与视图 ---------------- */

export type EmotionLabel =
  | "excited"
  | "happy"
  | "content"
  | "calm"
  | "aggrieved"
  | "angry"
  | "furious"
  | "sad"
  | "tired"
  | "bored";

export const EMOTION_LABEL_NAMES: Record<"zh" | "en", Record<EmotionLabel, string>> = {
  zh: {
    excited: "兴奋",
    happy: "开心",
    content: "满足",
    calm: "平静",
    aggrieved: "委屈",
    angry: "生气",
    furious: "愤怒",
    sad: "难过",
    tired: "疲惫",
    bored: "无聊",
  },
  en: {
    excited: "excited",
    happy: "happy",
    content: "content",
    calm: "calm",
    aggrieved: "aggrieved",
    angry: "angry",
    furious: "furious",
    sad: "sad",
    tired: "tired",
    bored: "bored",
  },
};

export type EmotionTriggerKind =
  | "praise"
  | "criticism"
  | "apology"
  | "task-success"
  | "tool-failure"
  | "error-streak"
  | "cap"
  | "stall"
  | "approval-deny"
  | "approval-approve"
  | "turn-cancelled"
  | "idle"
  | "reunion"
  | "job-success"
  | "late-night";

export interface EmotionStrikeState {
  since: number;
  until: number;
  /** 罢工开始时的本地日期键（不跨夜结算据此判定）。 */
  dayKey: string;
}

export interface BotEmotionState {
  valence: number;
  arousal: number;
  errorStreak: number;
  lastTrigger: { kind: EmotionTriggerKind; at: number } | null;
  /** 上次互动回合（beginTurn）时刻；0＝从未互动。 */
  lastInteractionAt: number;
  /** 上次衰减结算时刻（衰减是时间的纯函数，据此重放等价）。 */
  settledAt: number;
  /** 近窗负向触发时刻（罢工进入条件：10 分钟内 ≥2 次）。 */
  negativeTriggerTimes: number[];
  strike: EmotionStrikeState | null;
  strikesDayKey: string;
  strikesToday: number;
  lastStrikeEndedAt: number | null;
  praiseDayKey: string;
  /** 今日已入账的夸奖正增量（软顶 +40 防刷）。 */
  praiseToday: number;
  /** 当前罢工期间照常执行的自动化回合数（下次互动时如实告知）。 */
  bypassedDuringStrike: number;
}

/** STATE /emotion 分区与各读取面的统一形状（设计 §8）。 */
export interface EmotionView {
  botId: string;
  label: EmotionLabel;
  moodScore: number;
  valence: number;
  arousal: number;
  strike: { since: number; until: number; reason: string } | null;
  lastTrigger: { kind: EmotionTriggerKind; at: number } | null;
}

export function baselineEmotionState(now: number): BotEmotionState {
  return {
    valence: 0,
    arousal: 40,
    errorStreak: 0,
    lastTrigger: null,
    lastInteractionAt: 0,
    settledAt: now,
    negativeTriggerTimes: [],
    strike: null,
    strikesDayKey: "",
    strikesToday: 0,
    lastStrikeEndedAt: null,
    praiseDayKey: "",
    praiseToday: 0,
    bypassedDuringStrike: 0,
  };
}

/** 心情值：valence 线性映射（50 为中性）。 */
export function moodScoreOf(valence: number): number {
  return Math.round((valence + 100) / 2);
}

const GRIEVANCE_KINDS: ReadonlySet<EmotionTriggerKind> = new Set(["criticism", "approval-deny"]);

/** (valence, arousal) 象限＋阈值＋触发源细分派生标签（设计 §3.1）。 */
export function deriveLabel(state: BotEmotionState): EmotionLabel {
  const v = state.valence;
  const a = state.arousal;
  if (v >= 35 && a >= 55) return "excited";
  if (v >= 20) return "happy";
  if (v >= 8) return "content";
  if (v <= -70) return "furious";
  if (v <= -40 && a >= 50) return "angry";
  if (v <= -40) return "sad";
  if (
    v <= -15 &&
    (state.errorStreak >= 3 || (state.lastTrigger && GRIEVANCE_KINDS.has(state.lastTrigger.kind)))
  ) {
    return "aggrieved";
  }
  if (a <= 20) return "tired";
  if (v <= -8) return "sad";
  if (a <= 30) return "bored";
  return "calm";
}

/** 强度分档（设计 §4.1）：0 无感不注入；罢工恒按 3 档呈现。 */
export function bandOf(state: BotEmotionState): 0 | 1 | 2 | 3 {
  if (state.strike) return 3;
  const v = state.valence;
  if (v >= 70 || v <= -70) return 3;
  if (v >= 45 || v <= -45) return 2;
  if (v >= 20 || v <= -20) return 1;
  return 0;
}

export function viewOf(botId: string, state: BotEmotionState): EmotionView {
  return {
    botId,
    label: deriveLabel(state),
    moodScore: moodScoreOf(state.valence),
    valence: state.valence,
    arousal: state.arousal,
    strike: state.strike
      ? { since: state.strike.since, until: state.strike.until, reason: "mood-threshold" }
      : null,
    lastTrigger: state.lastTrigger ? { ...state.lastTrigger } : null,
  };
}

/* ---------------- 设置（插件记录级，引擎侧二次钳制） ---------------- */

export interface EmotionSettings {
  enabled: boolean;
  sensitivity: number;
  strikeAllowed: boolean;
  strikeMaxMinutes: number;
  dailyStrikeCap: number;
  decayHalfLifeMinutes: number;
  reactionLevel: "off" | "low" | "high";
}

export const EMOTION_DEFAULT_SETTINGS: EmotionSettings = {
  enabled: true,
  sensitivity: 1.0,
  strikeAllowed: true,
  strikeMaxMinutes: 30,
  dailyStrikeCap: 3,
  decayHalfLifeMinutes: 45,
  reactionLevel: "low",
};

/** manifest 设置字段（设计 §7.1；manifest 与引擎缺省共用此表）。 */
export const EMOTION_SETTING_FIELDS: PluginSettingField[] = [
  { key: "enabled", type: "boolean", label: "启用情绪模拟", default: true },
  { key: "sensitivity", type: "number", label: "情绪敏感度（0.5–2.0）", default: 1.0 },
  { key: "strike_allowed", type: "boolean", label: "允许罢工", default: true },
  { key: "strike_max_minutes", type: "number", label: "单次罢工最长分钟（5–60）", default: 30 },
  { key: "daily_strike_cap", type: "number", label: "单日罢工次数上限（0–5）", default: 3 },
  { key: "decay_half_life_minutes", type: "number", label: "情绪衰减半衰期分钟（15–240）", default: 45 },
  { key: "reaction_level", type: "enum", enum: ["off", "low", "high"], label: "反应强度（颜文字/emoji）", default: "low" },
];

export interface EmotionSettingClamp {
  key: string;
  raw: unknown;
  used: number;
}

function clampNumber(
  raw: unknown,
  dflt: number,
  min: number,
  max: number,
  key: string,
  clamps: EmotionSettingClamp[],
  integer = false,
): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return dflt;
  const value = integer ? mathTrunc(raw) : raw;
  const used = Math.min(max, Math.max(min, value));
  if (used !== value) clamps.push({ key, raw, used });
  return used;
}

/**
 * 设置解析＋值域钳制（纯函数）：manifest 只有类型校验、无值域字段，
 * 越界值在引擎读设置处钳到边界并回报 clamps（调用方落
 * emotion/settings-clamped 事件，不许静默用越界值）。
 */
export function resolveEmotionSettings(raw: Record<string, unknown> | undefined): {
  settings: EmotionSettings;
  clamps: EmotionSettingClamp[];
} {
  const source = raw ?? {};
  const clamps: EmotionSettingClamp[] = [];
  const settings: EmotionSettings = {
    enabled: typeof source["enabled"] === "boolean" ? source["enabled"] : EMOTION_DEFAULT_SETTINGS.enabled,
    sensitivity: clampNumber(source["sensitivity"], 1.0, 0.5, 2.0, "sensitivity", clamps),
    strikeAllowed:
      typeof source["strike_allowed"] === "boolean"
        ? source["strike_allowed"]
        : EMOTION_DEFAULT_SETTINGS.strikeAllowed,
    strikeMaxMinutes: clampNumber(source["strike_max_minutes"], 30, 5, 60, "strike_max_minutes", clamps, true),
    dailyStrikeCap: clampNumber(source["daily_strike_cap"], 3, 0, 5, "daily_strike_cap", clamps, true),
    decayHalfLifeMinutes: clampNumber(
      source["decay_half_life_minutes"],
      45,
      15,
      240,
      "decay_half_life_minutes",
      clamps,
      true,
    ),
    reactionLevel:
      source["reaction_level"] === "off" || source["reaction_level"] === "high"
        ? source["reaction_level"]
        : "low",
  };
  return { settings, clamps };
}

/* ---------------- 时间与衰减（纯函数，E-6） ---------------- */

/* D123: 本体收口 runtime/day-key 叶，此行保原导出面。 */
export { dayKeyOf };

function clockOf(at: number): string {
  const d = newDateValue(at);
  return `${padTwo(dateGetHours(d))}:${padTwo(d.getMinutes())}`;
}

/**
 * 惰性衰减结算：valence 指数半衰期趋 0、arousal 趋基线 40。
 * 只在回合开始/状态读取/订阅事件三处调用，不起定时器；隔夜基本
 * 归零，醒来不在低气压里（设计 E-6 的预期行为）。
 */
export function decayEmotion(state: BotEmotionState, now: number, halfLifeMinutes: number): void {
  const elapsed = now - state.settledAt;
  if (elapsed <= 0) return;
  const factor = mathPow(0.5, elapsed / (halfLifeMinutes * 60_000));
  state.valence = Math.round(state.valence * factor);
  state.arousal = Math.round(40 + (state.arousal - 40) * factor);
  state.settledAt = now;
}

/* ---------------- 语义分类词表（v1 只 zh/en，设计 §3.2） ----------------
 * 只认用户原话；词表版本化，15 语人工复核是上架门槛、不许机翻充数。
 * 批评只认强标记（辱骂/指责）——纠正型话语（「错了」「不对」「重做」）
 * 不入表，属任务反馈，纠正回合天然不扣分。 */

const PRAISE_MARKERS = [
  "干得好", "做得好", "太棒了", "真棒", "谢谢你", "辛苦了", "厉害", "完美", "很好", "非常好", "不错", "夸",
  "good job", "well done", "great job", "thank you", "thanks", "awesome", "perfect", "brilliant", "nice work",
];
const CRITICISM_MARKERS = [
  "废物", "笨蛋", "傻子", "白痴", "蠢货", "垃圾东西", "没用的东西", "滚蛋", "太差劲了", "烂透了",
  "stupid", "idiot", "useless", "moron", "trash", "shut up", "you suck", "pathetic",
];
const APOLOGY_MARKERS = [
  "对不起", "抱歉", "不好意思", "是我不好", "我错了", "别生气", "别难过", "原谅我", "哄哄你", "辛苦你了",
  "sorry", "apologize", "apologise", "my bad", "forgive me", "don't be sad", "cheer up",
];
const SAFETY_MARKERS = [
  "停", "取消", "紧急", "救命", "危险", "着火", "报警", "急救",
  "stop", "cancel", "emergency", "help!", "danger", "fire", "911",
];
const STATUS_MARKERS = [
  "心情", "情绪", "罢工", "重置", "设置", "插件", "状态",
  "mood", "emotion", "feeling", "settings", "reset", "plugin", "status", "strike",
];
const WORK_SIGNALS = [
  "帮我", "写", "改", "查", "做", "跑", "部署", "修", "生成", "打开", "删", "创建", "实现", "分析", "搜", "翻译",
  "please", "write", "fix", "run", "deploy", "create", "make", "build", "check", "open", "delete", "search", "code",
];

export interface TurnTextClass {
  praise: boolean;
  criticism: boolean;
  apology: boolean;
  safety: boolean;
  status: boolean;
  /** 纯聊天/问候：短且无干活信号（罢工豁免判定从宽）。 */
  chat: boolean;
}

function containsAny(text: string, markers: string[]): boolean {
  return markers.some((marker) => text.includes(marker));
}

/** 用户原话分类（纯函数）：安全类优先于一切（安全回合不计任何增减）。 */
export function classifyTurnText(task: string): TurnTextClass {
  const text = task.toLowerCase();
  const safety = containsAny(text, SAFETY_MARKERS);
  const work = containsAny(text, WORK_SIGNALS);
  return {
    safety,
    praise: containsAny(text, PRAISE_MARKERS),
    criticism: containsAny(text, CRITICISM_MARKERS),
    apology: containsAny(text, APOLOGY_MARKERS),
    status: containsAny(text, STATUS_MARKERS),
    chat: task.trim().length <= 24 && !work,
  };
}

/* ---------------- 代码所有的版本化模板（设计 §4.3/§5.3） ---------------- */

export type EmotionLang = "zh" | "en";

function labelName(lang: EmotionLang, label: EmotionLabel): string {
  return EMOTION_LABEL_NAMES[lang][label];
}

export function buildEmotionNote(view: EmotionView, settings: EmotionSettings, lang: EmotionLang): string {
  const band = view.strike ? 3 : bandOf({ ...baselineEmotionState(0), valence: view.valence, arousal: view.arousal });
  const name = labelName(lang, view.label);
  const score = view.moodScore;
  if (lang === "en") {
    const lines = [
      `[Mood · runtime state ${EMOTION_NOTE_VERSION}] Current mood: ${name} (mood score ${score}/100).`,
    ];
    if (band === 1) lines.push("Let your tone naturally match this mood; do not mention this note.");
    if (band >= 2 && view.valence > 0) {
      lines.push("You may be a bit more proactive: add one extra suggestion after finishing, and keep the tone light.");
    }
    if (band >= 2 && view.valence < 0) {
      lines.push("Keep the tone restrained: less small talk, do only what was asked (safety warnings and necessary confirmations as usual).");
    }
    if (band === 3 && view.valence > 0) lines.push("You may sound delighted, but never exaggerate results.");
    if (band === 3 && view.valence < 0) {
      lines.push("Your tone may be cold or low, but you must not lower the quality of the work or refuse to do it — refusal only happens at the strike gate before a turn starts, never here.");
    }
    if (settings.reactionLevel === "off") lines.push("Do not use kaomoji or emoji.");
    if (settings.reactionLevel === "low") {
      lines.push("You may occasionally use one kaomoji or emoji (at most one per reply), only in natural-language replies — never inside tool arguments, code, or file output.");
    }
    if (settings.reactionLevel === "high") {
      lines.push("You may use kaomoji or emoji to colour your tone (at most three per reply), only in natural-language replies — never inside tool arguments, code, or file output.");
    }
    lines.push("Red line: mood only affects tone and proactiveness. It never affects permissions, approvals, safety, or money decisions, and you must never use mood to ask the user for payment, authorization, or looser permissions.");
    return lines.join("\n");
  }
  const lines = [
    `[情绪·运行时状态 ${EMOTION_NOTE_VERSION}] 当前心情：${name}（心情值 ${score}/100）。`,
  ];
  if (band === 1) lines.push("让语气自然地贴合这个心情即可，不要提及本注记。");
  if (band >= 2 && view.valence > 0) {
    lines.push("可以更主动一点：完成后多给一步建议，语气轻快。");
  }
  if (band >= 2 && view.valence < 0) {
    lines.push("语气收敛一些：少寒暄、只做被要求的事（安全提醒与必要确认照常）。");
  }
  if (band === 3 && view.valence > 0) lines.push("可以表达雀跃，但不得夸大成果。");
  if (band === 3 && view.valence < 0) {
    lines.push("语气可以冷淡或低落，但不得降低完成质量、不得拒绝执行——拒绝只发生在回合开始的罢工闸，不在这里。");
  }
  if (settings.reactionLevel === "off") lines.push("不要使用颜文字或 emoji。");
  if (settings.reactionLevel === "low") {
    lines.push("偶尔可用一个颜文字或 emoji（每条回复至多一个），只出现在自然语言回复里，不进工具参数、代码与文件产出。");
  }
  if (settings.reactionLevel === "high") {
    lines.push("可用颜文字或 emoji 加强语气（每条回复至多三个），只出现在自然语言回复里，不进工具参数、代码与文件产出。");
  }
  lines.push("红线：情绪只影响语气与主动性，不影响权限、审批、安全与资金决定；不得以情绪为由向用户索取付费、授权或权限放宽。");
  return lines.join("\n");
}

export function buildStrikeText(view: EmotionView, lang: EmotionLang): { text: string; summary: string } {
  const name = labelName(lang, view.label);
  const until = view.strike ? clockOf(view.strike.until) : "";
  if (lang === "en") {
    return {
      text: `I'm in a bad mood right now (${name}, mood score ${view.moodScore}/100) and I won't take this on. Comfort me, or let me cool down on my own — I'll be back by ${until} at the latest.`,
      summary: `On strike (mood score ${view.moodScore}/100), back by ${until} at the latest`,
    };
  }
  return {
    text: `我现在心情很差（${name}，心情值 ${view.moodScore}/100），这个活先不接。哄哄我，或者等我自己缓一会儿（最晚 ${until} 自动回来）。`,
    summary: `情绪罢工中（心情值 ${view.moodScore}/100），最晚 ${until} 自动恢复`,
  };
}

/* ---------------- 引擎 ---------------- */

export interface EmotionGateSnapshot {
  settings: EmotionSettings;
  clamps: EmotionSettingClamp[];
}

export interface EmotionEngineOptions {
  log: EventLog;
  /** 投影文件路径（缺省 <cwd>/data/plugins/emotion-state.json）。 */
  stateFile?: string;
  /** 启用门：读插件 me.example.emotion 的记录——在活（enabled，
   * 或 update-pending 且替换前为 enabled）时回解析后的设置；
   * 未装/已卸载/停用时回 undefined（引擎沉默）。 */
  gate: () => EmotionGateSnapshot | undefined;
  /** 注记与罢工文案语言（装配侧按实例语言注入，缺省 zh）。 */
  lang?: EmotionLang;
  /** 时钟注入口（测试用；缺省 Date.now）。 */
  now?: () => number;
}

interface TurnAccounting {
  botId: string;
  origin: TurnOrigin;
  failures: number;
  valenceDelta: number;
}

const NEGATIVE_WINDOW_MS = 10 * 60_000;
const STRIKE_COOLDOWN_MS = 60 * 60_000;
const IDLE_GAP_MS = 6 * 3_600_000;
const REUNION_GAP_MS = 24 * 3_600_000;

export class EmotionEngine implements EmotionTurnProvider {
  private readonly log: EventLog;
  private readonly stateFile: string;
  private readonly gate: () => EmotionGateSnapshot | undefined;
  private readonly lang: EmotionLang;
  private readonly clock: () => number;
  private readonly states = new Map<string, BotEmotionState>();
  private readonly turns = new Map<string, TurnAccounting>();
  private readonly presented = new Map<string, string>();
  private readonly clampSeen = new Set<string>();
  private unsubscribe: (() => void) | null = null;

  constructor(options: EmotionEngineOptions) {
    this.log = options.log;
    this.stateFile = options.stateFile ?? join(processCwd(), ...DEFAULT_EMOTION_STATE_PATH_SEGMENTS307);
    this.gate = options.gate;
    this.lang = options.lang ?? DEFAULT_EMOTION_LANG307;
    this.clock = options.now ?? Date.now;
  }

  /** 恢复投影（损坏则据事件重建）→恢复后先做超时结算→订阅日志。 */
  start(): void {
    this.load();
    const gate = this.safeGate();
    const now = this.clock();
    for (const [botId, state] of this.states) {
      if (gate) this.settle(botId, state, now, gate.settings, { persist: true });
    }
    if (!this.unsubscribe) {
      this.unsubscribe = this.log.subscribe((event) => this.onEvent(event));
    }
  }

  close(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /* ----- 循环缝 ----- */

  beginTurn(info: EmotionTurnRequest): EmotionTurnVerdict {
    const botId = info.actor?.botId;
    if (!botId) return { kind: "proceed" };
    const gate = this.safeGate();
    if (!gate) return { kind: "proceed" };
    this.noteClamps(botId, gate.clamps);
    const { settings } = gate;
    const now = this.clock();
    const state = this.stateFor(botId, now);
    const wasStriking = state.strike !== null;
    this.settle(botId, state, now, settings, { persist: true });

    // 总开关：设置 enabled=false → 引擎在位但零行为；罢工中关闭
    // ＝罢工立即结束（落 strike-ended{disabled-by-settings}）。
    if (!settings.enabled) {
      if (state.strike) {
        this.endStrike(botId, state, now, "disabled-by-settings");
        this.present(info, state, "strike-end");
      }
      return { kind: "proceed" };
    }
    // strike_allowed 关闭同理：罢工立即结束，此后不再新进罢工。
    if (!settings.strikeAllowed && state.strike) {
      this.endStrike(botId, state, now, "disabled-by-settings");
      this.present(info, state, "strike-end");
    }

    const origin = info.origin ?? "interactive";
    if (origin === "automation") {
      // E-3：自动化回合不过闸、照常执行，只记账告知。
      if (state.strike) {
        state.bypassedDuringStrike += 1;
        this.log.append(
          EMOTION_SESSION,
          EventTypes.EmotionStrikeBypassed,
          { botId, source: "automation" },
          info.actor,
        );
        this.persist();
      }
      return { kind: "proceed" };
    }
    if (origin === "delegation") {
      // E-4：委托回合恒放行、不注记、不看心情。
      return { kind: "proceed" };
    }
    this.turns.set(info.sessionId, { botId, origin, failures: 0, valenceDelta: 0 });

    // 时间类触发（互动回合才计）：冷落/久别重逢/深夜。
    if (state.lastInteractionAt > 0) {
      const gap = now - state.lastInteractionAt;
      if (gap > REUNION_GAP_MS) {
        this.applyDelta(botId, state, "reunion", 6, 4, settings, now, info.sessionId, info.actor);
      } else if (gap > IDLE_GAP_MS) {
        this.applyDelta(botId, state, "idle", -4, -4, settings, now, info.sessionId, info.actor);
      }
    }
    state.lastInteractionAt = now;
    const hour = dateGetHours(newDateValue(now));
    if (hour >= 0 && hour < 5) {
      this.applyDelta(botId, state, "late-night", 0, -10, settings, now, info.sessionId, info.actor);
    }

    const text = classifyTurnText(info.task);
    // 安全与紧急：不计任何情绪增减（§5.2 豁免表），且永不拦。
    if (!text.safety) {
      if (text.apology) {
        this.applyDelta(botId, state, "apology", 16, -4, settings, now, info.sessionId, info.actor);
      }
      if (text.praise) {
        this.applyDelta(botId, state, "praise", 8, 4, settings, now, info.sessionId, info.actor);
      }
      if (text.criticism) {
        this.applyDelta(botId, state, "criticism", -12, 8, settings, now, info.sessionId, info.actor);
      }
    }
    this.persist();

    // 罢工处置：道歉/安慰命中即结束罢工并照常服务（回补至 −30；
    // 先回补再落 strike-ended，快照即终态、据事件重建不失真）。
    if (state.strike) {
      if (text.apology && !text.safety) {
        state.valence = Math.max(state.valence, -30);
        this.endStrike(botId, state, now, "soothed", info.actor);
        this.persist();
        this.present(info, state, "strike-end");
        return this.proceedWithNote(state, settings);
      }
      if (text.safety || text.status || text.chat) {
        this.present(info, state, "mood");
        return this.proceedWithNote(state, settings);
      }
      this.present(info, state, "mood");
      const view = viewOf(botId, state);
      const strike = buildStrikeText(view, this.lang);
      return { kind: "strike", text: strike.text, summary: strike.summary };
    }
    if (wasStriking) this.present(info, state, "strike-end");

    // 罢工进入判定（§5.1 四条同满）。
    if (this.strikeEntryDue(state, settings, now)) {
      this.enterStrike(botId, state, now, settings, info.actor);
      this.present(info, state, "strike-start");
      if (text.safety || text.status || text.chat) {
        return this.proceedWithNote(state, settings);
      }
      const view = viewOf(botId, state);
      const strike = buildStrikeText(view, this.lang);
      return { kind: "strike", text: strike.text, summary: strike.summary };
    }

    this.present(info, state, "mood");
    return this.proceedWithNote(state, settings);
  }

  /* ----- 读取面（STATE 分区/工具/客户端） ----- */

  /** 当前视图（先结算后组装）；插件未在活时回 undefined。 */
  view(botId: string): EmotionView | undefined {
    const gate = this.safeGate();
    if (!gate || !botId) return undefined;
    const now = this.clock();
    const state = this.stateFor(botId, now);
    this.settle(botId, state, now, gate.settings, { persist: true });
    return viewOf(botId, state);
  }

  /** emotion_status 工具的人话文本（R3：标签/心情值/罢工/最近触发）。 */
  statusText(botId: string): string {
    const view = this.view(botId);
    if (!view) {
      return this.lang === "en"
        ? "The emotion plugin is not installed or not enabled, so there is no mood state to show."
        : "情绪插件未安装或未启用，暂无心情状态。";
    }
    const name = labelName(this.lang, view.label);
    if (this.lang === "en") {
      const lines = [
        `Current mood: ${name} (mood score ${view.moodScore}/100, valence ${view.valence}, arousal ${view.arousal}).`,
      ];
      if (view.strike) {
        lines.push(
          `On strike since ${clockOf(view.strike.since)}; auto-returns by ${clockOf(view.strike.until)} at the latest.`,
        );
      }
      if (view.lastTrigger) {
        lines.push(`Most recent trigger: ${view.lastTrigger.kind} at ${clockOf(view.lastTrigger.at)}.`);
      }
      return lines.join(" ");
    }
    const lines = [
      `当前心情：${name}（心情值 ${view.moodScore}/100，愉悦度 ${view.valence}，激活度 ${view.arousal}）。`,
    ];
    if (view.strike) {
      lines.push(`正在罢工：自 ${clockOf(view.strike.since)} 开始，最晚 ${clockOf(view.strike.until)} 自动回来。`);
    }
    if (view.lastTrigger) {
      lines.push(`最近触发：${view.lastTrigger.kind}（${clockOf(view.lastTrigger.at)}）。`);
    }
    return lines.join("");
  }

  /** L0 工具调用处理（emotion_status 只读；其余一律 error）。 */
  toolCall(botId: string, toolName: string): { text: string } | { error: string } {
    if (toolName !== "emotion_status") return { error: `unknown tool: ${toolName}` };
    return { text: this.statusText(botId) };
  }

  /** 一键重置（§6-6）：归零回基线、罢工立即结束、落审计事件。 */
  reset(botId: string, actor?: ActorRef): EmotionView | undefined {
    const gate = this.safeGate();
    if (!gate || !botId) return undefined;
    const now = this.clock();
    const state = this.stateFor(botId, now);
    const wasStriking = state.strike !== null;
    state.valence = 0;
    state.arousal = 40;
    state.errorStreak = 0;
    state.lastTrigger = null;
    state.negativeTriggerTimes = [];
    state.settledAt = now;
    if (wasStriking) {
      state.strike = null;
      state.lastStrikeEndedAt = now;
      this.log.append(
        EMOTION_SESSION,
        EventTypes.EmotionStrikeEnded,
        { botId, reason: "reset", snapshot: snapshotOf(state) },
        actor,
      );
    }
    this.log.append(
      EMOTION_SESSION,
      EventTypes.EmotionReset,
      { botId, snapshot: snapshotOf(state) },
      actor,
    );
    this.persist();
    return viewOf(botId, state);
  }

  /* ----- 内部：结算/增减/罢工 ----- */

  private safeGate(): EmotionGateSnapshot | undefined {
    try {
      return this.gate();
    } catch {
      return undefined;
    }
  }

  private stateFor(botId: string, now: number): BotEmotionState {
    let state = this.states.get(botId);
    if (!state) {
      state = baselineEmotionState(now);
      this.states.set(botId, state);
    }
    return state;
  }

  /** 时间结算：衰减＋日界滚动＋罢工超时/跨日结束（回补至 −45）。 */
  private settle(
    botId: string,
    state: BotEmotionState,
    now: number,
    settings: EmotionSettings,
    opts: { persist: boolean },
  ): void {
    let changed = false;
    const beforeV = state.valence;
    const beforeA = state.arousal;
    decayEmotion(state, now, settings.decayHalfLifeMinutes);
    if (state.valence !== beforeV || state.arousal !== beforeA) changed = true;
    const today = dayKeyOf(now);
    if (state.strikesDayKey !== today) {
      state.strikesDayKey = today;
      state.strikesToday = 0;
      changed = true;
    }
    if (state.praiseDayKey !== today) {
      state.praiseDayKey = today;
      state.praiseToday = 0;
      changed = true;
    }
    if (state.strike && (now >= state.strike.until || state.strike.dayKey !== today)) {
      // 先回补再结束：strike-ended 的快照即终态（重建保真）。
      state.valence = Math.max(state.valence, -45);
      this.endStrike(botId, state, now, "timeout");
      changed = true;
    }
    if (changed && opts.persist) this.persist();
  }

  private applyDelta(
    botId: string,
    state: BotEmotionState,
    kind: EmotionTriggerKind,
    dv: number,
    da: number,
    settings: EmotionSettings,
    now: number,
    sessionId?: string,
    actor?: ActorRef,
  ): void {
    let scaledV = Math.round(dv * settings.sensitivity);
    const scaledA = Math.round(da * settings.sensitivity);
    // 单回合 valence 总增量封顶 ±25（防单回合打满）。
    const turn = sessionId ? this.turns.get(sessionId) : undefined;
    if (turn) {
      const room = 25 - mathAbs(turn.valenceDelta);
      if (room <= 0) scaledV = 0;
      else if (mathAbs(turn.valenceDelta + scaledV) > 25) {
        scaledV = mathSign(scaledV) * Math.max(0, 25 - mathAbs(turn.valenceDelta));
      }
      turn.valenceDelta += scaledV;
    }
    // 夸奖日软顶 +40：超顶部分不计（防连环夸奖刷满）。
    if (kind === "praise" && scaledV > 0) {
      const room = Math.max(0, 40 - state.praiseToday);
      scaledV = Math.min(scaledV, room);
      state.praiseToday += scaledV;
    }
    const before = { valence: state.valence, arousal: state.arousal };
    state.valence = Math.min(100, Math.max(-100, state.valence + scaledV));
    state.arousal = clampZeroCap(100, state.arousal + scaledA);
    if (state.valence === before.valence && state.arousal === before.arousal && scaledV === 0 && scaledA === 0) {
      return;
    }
    state.lastTrigger = { kind, at: now };
    if (scaledV < 0) state.negativeTriggerTimes.push(now);
    this.log.append(
      EMOTION_SESSION,
      EventTypes.EmotionChanged,
      {
        botId,
        before,
        after: { valence: state.valence, arousal: state.arousal },
        trigger: kind,
        delta: { valence: scaledV, arousal: scaledA },
        lexicon: EMOTION_LEXICON_VERSION,
        snapshot: snapshotOf(state),
      },
      actor,
    );
    this.persist();
  }

  private strikeEntryDue(state: BotEmotionState, settings: EmotionSettings, now: number): boolean {
    if (!settings.strikeAllowed) return false;
    if (state.valence > -70) return false;
    state.negativeTriggerTimes = state.negativeTriggerTimes.filter((at) => now - at <= NEGATIVE_WINDOW_MS);
    if (state.negativeTriggerTimes.length < 2) return false;
    if (state.strikesToday >= settings.dailyStrikeCap) return false;
    if (state.lastStrikeEndedAt !== null && now - state.lastStrikeEndedAt < STRIKE_COOLDOWN_MS) return false;
    return true;
  }

  private enterStrike(
    botId: string,
    state: BotEmotionState,
    now: number,
    settings: EmotionSettings,
    actor?: ActorRef,
  ): void {
    const today = dayKeyOf(now);
    if (state.strikesDayKey !== today) {
      state.strikesDayKey = today;
      state.strikesToday = 0;
    }
    state.strikesToday += 1;
    state.bypassedDuringStrike = 0;
    state.strike = {
      since: now,
      until: now + settings.strikeMaxMinutes * 60_000,
      dayKey: today,
    };
    this.log.append(
      EMOTION_SESSION,
      EventTypes.EmotionStrikeStarted,
      { botId, until: state.strike.until, snapshot: snapshotOf(state) },
      actor,
    );
    this.persist();
  }

  private endStrike(
    botId: string,
    state: BotEmotionState,
    now: number,
    reason: "timeout" | "soothed" | "disabled-by-settings" | "reset",
    actor?: ActorRef,
  ): void {
    if (!state.strike) return;
    state.strike = null;
    state.lastStrikeEndedAt = now;
    this.log.append(
      EMOTION_SESSION,
      EventTypes.EmotionStrikeEnded,
      { botId, reason, snapshot: snapshotOf(state) },
      actor,
    );
    this.persist();
  }

  private proceedWithNote(state: BotEmotionState, settings: EmotionSettings): EmotionTurnVerdict {
    const note = this.noteFor(state, settings);
    return note ? { kind: "proceed", note } : { kind: "proceed" };
  }

  private noteFor(state: BotEmotionState, settings: EmotionSettings): string | undefined {
    if (bandOf(state) === 0 && !state.strike) return undefined;
    const view = viewOf("", state);
    return buildEmotionNote(view, settings, this.lang);
  }

  /** 呈现事件：标签或罢工状态变化时落 run 会话（kind 区分起止）。 */
  private present(
    info: EmotionTurnRequest,
    state: BotEmotionState,
    kind: "mood" | "strike-start" | "strike-end",
  ): void {
    const botId = info.actor?.botId;
    if (!botId) return;
    const view = viewOf(botId, state);
    const bypassed = state.bypassedDuringStrike;
    const signature = `${view.label}|${view.strike ? "strike" : "calm"}|${kind === "mood" ? "" : kind}|b${bypassed > 0 ? 1 : 0}`;
    if (this.presented.get(info.sessionId) === signature && kind === "mood") return;
    this.presented.set(info.sessionId, signature);
    this.log.append(
      info.sessionId,
      EventTypes.EmotionPresentation,
      {
        kind,
        label: view.label,
        moodScore: view.moodScore,
        ...(bypassed > 0 ? { automationRunsDuringStrike: bypassed } : {}),
        view,
      },
      info.actor,
    );
    if (bypassed > 0) {
      state.bypassedDuringStrike = 0;
      this.persist();
    }
  }

  private noteClamps(botId: string, clamps: EmotionSettingClamp[]): void {
    for (const clamp of clamps) {
      const signature = `${botId}|${clamp.key}|${JSON.stringify(clamp.raw)}`;
      if (this.clampSeen.has(signature)) continue;
      this.clampSeen.add(signature);
      this.log.append(EMOTION_SESSION, EventTypes.EmotionSettingsClamped, {
        botId,
        key: clamp.key,
        raw: clamp.raw,
        used: clamp.used,
      });
    }
  }

  /* ----- 订阅摄入：只计互动回合的事件类触发 ----- */

  private onEvent(event: SessionEvent): void {
    if (event.sessionId === EMOTION_SESSION) return;
    if (event.type.startsWith("emotion/")) return;
    const botId = event.actor?.botId;
    if (!botId) return;
    const gate = this.safeGate();
    if (!gate || !gate.settings.enabled) return;
    const { settings } = gate;
    const data = (event.data ?? {}) as Record<string, unknown>;
    const now = event.time;
    const state = this.stateFor(botId, now);
    this.settle(botId, state, now, settings, { persist: true });

    switch (event.type) {
      case EventTypes.TurnStart: {
        const existing = this.turns.get(event.sessionId);
        const origin = (data["origin"] as TurnOrigin | undefined) ?? existing?.origin ?? "interactive";
        this.turns.set(event.sessionId, {
          botId,
          origin,
          failures: existing?.failures ?? 0,
          valenceDelta: existing?.valenceDelta ?? 0,
        });
        break;
      }
      case EventTypes.TurnEnd: {
        const turn = this.turns.get(event.sessionId);
        this.turns.delete(event.sessionId);
        if (!turn || turn.botId !== botId || turn.origin !== "interactive") break;
        const status = data["status"];
        if (status === "completed") {
          state.errorStreak = 0;
          this.applyDelta(botId, state, "task-success", 5, 2, settings, now, event.sessionId, event.actor);
        } else if (status === "cancelled") {
          this.applyDelta(botId, state, "turn-cancelled", -3, 2, settings, now, event.sessionId, event.actor);
        }
        break;
      }
      case EventTypes.ToolResult: {
        const turn = this.turns.get(event.sessionId);
        if (!turn || turn.botId !== botId || turn.origin !== "interactive") break;
        // 只认 error：denied 是审批面（由 approval 触发行计），不双计。
        if (data["status"] !== "error") break;
        turn.failures += 1;
        state.errorStreak += 1;
        const step = Math.min(turn.failures - 1, 2);
        const dv = turn.failures <= 3 ? [-4, -2, -1][step]! : 0;
        const da = turn.failures <= 3 ? [3, 2, 1][step]! : 0;
        this.applyDelta(botId, state, "tool-failure", dv, da, settings, now, event.sessionId, event.actor);
        if (state.errorStreak === 3) {
          this.applyDelta(botId, state, "error-streak", -6, 4, settings, now, event.sessionId, event.actor);
        }
        this.persist();
        break;
      }
      case EventTypes.ToolApproval: {
        const turn = this.turns.get(event.sessionId);
        if (!turn || turn.botId !== botId || turn.origin !== "interactive") break;
        // 「用户裁决」判据：by=approver 且带人工 approver 标识——
        // 策略直裁（policy）、无审批者自动 deny（none）、审批超时
        // 自动 deny（不带 approver）一律不计。
        const approver = data["approver"];
        if (data["by"] !== "approver" || typeof approver !== "string" || approver === "") break;
        const decision = data["decision"];
        if (decision === "deny") {
          this.applyDelta(botId, state, "approval-deny", -3, 2, settings, now, event.sessionId, event.actor);
        } else if (typeof decision === "string" && decision.startsWith("allow")) {
          this.applyDelta(botId, state, "approval-approve", 3, 0, settings, now, event.sessionId, event.actor);
        }
        break;
      }
      case EventTypes.LoopCap: {
        const turn = this.turns.get(event.sessionId);
        if (!turn || turn.botId !== botId || turn.origin !== "interactive") break;
        this.applyDelta(botId, state, "cap", -8, 5, settings, now, event.sessionId, event.actor);
        break;
      }
      case EventTypes.LoopStall: {
        const turn = this.turns.get(event.sessionId);
        if (!turn || turn.botId !== botId || turn.origin !== "interactive") break;
        this.applyDelta(botId, state, "stall", -8, 5, settings, now, event.sessionId, event.actor);
        break;
      }
      case EventTypes.JobSettled: {
        // 触发表的 job/settled 行与 E-3「自动化成败不计」的合流
        // 口径：只在互动回合内浮现的结算才计（用户当面交付）；
        // 定时/自动化来源的结算没有互动回合账目，天然不计。
        const turn = this.turns.get(event.sessionId);
        if (!turn || turn.botId !== botId || turn.origin !== "interactive") break;
        if (data["state"] === "completed" || data["status"] === "completed") {
          this.applyDelta(botId, state, "job-success", 5, 2, settings, now, event.sessionId, event.actor);
        }
        break;
      }
      default:
        break;
    }
  }

  /* ----- 持久化与恢复（W6） ----- */

  private persist(): void {
    try {
      const payload = JSON.stringify({
        version: 1,
        bots: objectFromEntries(this.states),
      });
      mkdirSync(dirname(this.stateFile), { recursive: true });
      const tmp = `${this.stateFile}.tmp`;
      writeFileSync(tmp, payload, "utf8");
      renameSync(tmp, this.stateFile);
    } catch {
      // 投影写失败不炸引擎：事件日志才是真相源，可据日志重建。
    }
  }

  private load(): void {
    if (existsSync(this.stateFile)) {
      try {
        const parsed = JSON.parse(readFileSync(this.stateFile, "utf8")) as {
          bots?: Record<string, BotEmotionState>;
        };
        if (parsed && typeof parsed === "object" && parsed.bots) {
          for (const [botId, state] of Object.entries(parsed.bots)) {
            this.states.set(botId, { ...baselineEmotionState(0), ...state });
          }
          return;
        }
      } catch {
        // 落到据事件重建。
      }
    }
    // 投影缺失/损坏：据 emotion 专用会话的变更事件快照重建。
    for (const event of this.log.readSession(EMOTION_SESSION)) {
      const eventData = (event.data ?? {}) as Record<string, unknown>;
      const snapshot = eventData["snapshot"] as BotEmotionState | undefined;
      const botId = eventData["botId"] as string | undefined;
      if (snapshot && botId) {
        this.states.set(botId, { ...baselineEmotionState(0), ...snapshot });
      }
    }
  }
}

function snapshotOf(state: BotEmotionState): BotEmotionState {
  return JSON.parse(JSON.stringify(state)) as BotEmotionState;
}

/* ---------------- 插件包 manifest（设计 §7.1） ---------------- */

/**
 * 一方插件包清单：包只管安装/授权/启停/设置/上架；引擎本体在
 * 框架内（dependencies.services 声明依赖内置情绪服务）。runtime
 * endpoint 按宿主校验要求必填（不许省略），装配侧物化为本机
 * loopback 实址——情绪工具与事件全走进程内引擎，该端点仅作 L0
 * 形态的回环适配面，上架页须如实披露「引擎内置、端点为本机回环」。
 */
export function emotionPluginManifest(endpoint: string): PluginManifest {
  return {
    id: EMOTION_PLUGIN_ID,
    name: "AI 情绪模拟",
    version: "1.0.0",
    publisher: "BotWork",
    description:
      "给 Bot 一套连续的心情系统：夸奖会开心、辱骂会委屈，积累到极差时可以短时罢工（有硬上限、可关、可一键重置）。情绪引擎内置于框架运行时，本插件只负责安装、授权、启停与设置；运行时端点为本机回环适配面。",
    modelDescription:
      "Provides the read-only tool emotion_status to inspect the bot's current mood (label, mood score, strike state, most recent trigger). Mood itself is maintained by the framework's built-in emotion engine; this plugin package only carries installation, grants, enablement and settings.",
    manifestVersion: 1,
    engines: { host: ">=1.0.0 <2.0.0" },
    runtime: { tier: "L0", endpoint },
    contributions: {
      tools: [
        {
          name: "emotion_status",
          description: "查看当前 Bot 的心情状态：标签、心情值、是否在罢工与最近触发原因。",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      ],
      events: ["turn/*", "tool/*", "loop/*", "job/*"],
      settings: EMOTION_SETTING_FIELDS,
    },
    permissions: { network: [], secrets: [], tools: [] },
    dependencies: { services: ["emotion"] },
    governance: { license: "MIT", homepage: "https://example.com" },
  };
}
