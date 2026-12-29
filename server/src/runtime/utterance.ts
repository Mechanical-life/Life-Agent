// 五官·嘴：发声队列层（五官一期，2026-11-28）。设计正本
// senses-eye-mouth-design-2026-11-28 §3.2/§3.3/§3.4/§六。
//
// 定位：嘴是框架内置器官——模型决定说什么与语气，框架负责发声；
// 本层坐在既有 SpeechService（Kokoro builtin，本地离线）之上，只
// 加四件事：流式分句队列、标记解析与逐标记生效回执、显式信号打
// 断、声音临时覆盖的有效期管理。后端能力边界如实回执：builtin
// 做不到的标记降级/忽略并写明原因，不许假装生效（§3.3）。
//
// 纪律钉死：
// - 分句边界＝。！？；与英文 . ! ? ;（设计 §九.6 初值）；逐句合
//   成、逐句交付（onSegment），单句失败跳过并在回执注明，不整段
//   失败（引擎未就绪这类全局失败除外，响亮上抛）。
// - 打断＝显式信号（interrupt()）：停当前合成队列、未说句子全
//   弃、回执带 spoken 进度；已在合成中的单句跑完即弃（合成调用
//   本身不可中断，边界在句界——回执口径据实）。打断后不自动续
//   播，续说须模型重新发起。
// - 标记剥离只有一个装配点：本层产出的 plainText 即剥离后文本，
//   任何面（回执/字幕/日志）只许用 plainText，不许各自再剥一遍。
// - 临时覆盖带有效期：scope=utterance（缺省）仅当次；scope=task
//   至多当前任务树（一期以会话为任务树边界的近似，见 speak 工
//   具注释）；**绝不写回 voice 档案**（档案只经档案面变更）。
// - 计费（B3 定版）：builtin 恒免费；高级合成（slot/plugin 后
//   端）按字符算调用方——一期只有 builtin，本层在回执里带
//   backend 与 chars，计费口径随高级后端接入时在装配层落。

import { SpeechError, SpeechService, isValidWav } from "./speech.js";
import type { SpeechBackend } from "./speech-backends.js";
import {
  EN_FALLBACK_VOICE,
  PRIMARY_VOICE_PACK,
  autoVoiceFor,
  detectAnchorLanguage,
  isCoveredLang,
  kokoroLangFor,
  segmentByLanguage,
  sidLang,
  voiceByRef,
  voiceLabel,
  voicesForLang,
  type VoiceLang,
  type VoiceRef,
} from "./voice-catalog.js";
import type { BackendCapabilitySummary } from "./speech-capability.js"; /* D26 */
export type { BackendCapabilitySummary }; /* D26: 定义迁 speech-capability 叶，导出面不变 */

export const SPEAK_TONES = ["warm", "serious", "cheerful", "calm", "whisper"] as const;
export type SpeakTone = (typeof SPEAK_TONES)[number];
export const PAUSE_CAP_MS = 2000;
const DEFAULT_SAMPLE_RATE = 24000;

export interface MarkerOutcome {
  /** 标记原文（如 "[tone: warm]"、"[pause 300ms]"、"*…*"）。 */
  marker: string;
  effect: "applied" | "degraded" | "ignored";
  reason: string;
}

export interface VoiceSelection {
  speaker?: number;
  speed?: number;
  tone?: SpeakTone;
  /** 后端内声线名（slot/plugin 档用；builtin 只认 speaker 号）。 */
  voiceId?: string;
  /**
   * builtin 档选定声线（包, sid）二元组（语音实现批）：只用于
   * 与它同语的段；其余语言的段走各自 Auto 缺省。优先于 speaker。
   */
  voice?: VoiceRef;
  /** builtin 档 Auto 模式：逐段按内容语言选该语 Auto 缺省声线（缺省行为，字段仅作显式标注）。 */
  autoVoice?: boolean;
}

/** 逐语言分段回执（builtin 档）：哪种语言说了多少、用的哪个声线、没说的为什么。 */
export interface LanguageSegmentReceipt {
  lang: VoiceLang;
  chars: number;
  spoken: boolean;
  /** 实际声线标识（精选声线给名字、其余给 v11:3 形）；未发声缺席。 */
  voice?: string;
  pack?: string;
  /** 未发声原因（无覆盖/包未装配等，人话）。 */
  reason?: string;
}

/** B3 落账记录（onBill 回调入参；装配侧落 senses/speak-billing 事件）。 */
export interface SpeechBillRecord {
  botKey: string;
  sessionId?: string;
  actor?: { userId?: string; botId?: string };
  backend: string;
  utteranceId: string;
  chars: number;
  credits: number;
  creditsPer1000Chars: number;
}

export interface UtteranceSegment {
  kind: "speech" | "pause";
  /** speech 段的 WAV 字节；pause 段在物化后才有字节。 */
  bytes?: Buffer;
  chars: number;
  pauseMs?: number;
  sentenceIndex: number;
}

export interface UtteranceReceipt {
  id: string;
  status: "completed" | "interrupted" | "failed";
  sentencesTotal: number;
  sentencesSpoken: number;
  skippedSentences: { index: number; reason: string }[];
  markers: MarkerOutcome[];
  backend: BackendCapabilitySummary;
  /** 标记剥离后的纯文本（唯一装配点产物）。 */
  plainText: string;
  /** 物化后的全部段（pause 已合成为静音 WAV），按序播放即整段。 */
  segments: UtteranceSegment[];
  /** 全部 speech 段同格式时合并出的单一 WAV；不可合并时 undefined。 */
  mergedWav?: Buffer;
  totalChars: number;
  /** B3 落账明细（per-char 后端才有；builtin 恒免费、缺席）。 */
  billingDetail?: { chars: number; credits: number; creditsPer1000Chars: number };
  /** onBill 回调失败的留痕（发声已完成，账没落上——回执如实带出，不许静默）。 */
  billingError?: string;
  /** builtin 档逐语言分段明细（混语分段/无覆盖跳过都在此如实列明）；高级后端缺席。 */
  languageSegments?: LanguageSegmentReceipt[];
  /** 回复主体语言无声线覆盖时给其语言码：整条未按原文朗读，工具层据此明示「用英文文字回复」口径。 */
  uncoveredPrimary?: VoiceLang;
  /** 被打断时的来源标注（B-M03）：如 "voice-activity"（VAD 抢话）；显式指令打断缺席。 */
  interruptReason?: string;
}

interface ParsedSentence {
  text: string;
  tone?: SpeakTone;
  speedFactor: number;
  emphasized: boolean;
}

interface ParseResult {
  sentences: ParsedSentence[];
  /** 句子间的停顿（键＝其前句子序号，-1 表示开头）。 */
  pauses: Map<number, number>;
  markers: MarkerOutcome[];
  plainText: string;
}

/* loop88: sentence splitting used to cut at every '.' — decimals
   (3.14), versions (v2.0.27), domains (example.com), abbreviations
   (Dr. / e.g. / U.S.) and initials (J. R. Tolkien) all became fake
   sentences the voice read with full stops, "..." and "。。"
   produced punctuation-only sentences that were synthesized as
   their own segment, and a closing quote after 。 was stranded at
   the head of the next sentence. A '.' between digits or glued to
   a following letter/digit is not a boundary, known abbreviations
   and single-capital initials are not boundaries, runs of terminal
   punctuation (incl. "..." / "…") stay with their sentence along
   with closing quotes/brackets, and punctuation-only fragments are
   dropped. Ordinary sentences split exactly as before. */
const TERMINAL88 = "。！？；.!?;";
const CLOSERS88 = "”’」』）)】》〉\"'";
const ABBREV88 = new Set([
  "dr", "mr", "mrs", "ms", "prof", "st", "sr", "jr", "vs", "etc",
  "e.g", "i.e", "u.s", "u.k", "a.m", "p.m", "no", "fig", "approx",
  "dept", "est", "inc", "ltd", "co",
]);
const speakable88 = (s: string): boolean => /[\p{L}\p{N}]/u.test(s);

/* loop88: one sentence over the speech layer's 2000-char cap used
   to be skipped whole (a long paragraph without terminal
   punctuation was simply not read). Chunk long sentences at clause
   boundaries (hard split only when there is none) under the cap. */
function chunk88(sentence: string): string[] {
  if (sentence.length <= 1800) return [sentence];
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > 1800) {
    const window = rest.slice(0, 1800);
    let cut = -1;
    for (const sep of ["。", "！", "？", "；", ";", "、", "，", ",", "：", ":", "—", " "]) {
      cut = Math.max(cut, window.lastIndexOf(sep));
    }
    if (cut < 400) cut = 1799;
    // Never split a surrogate pair at a hard cut.
    if (/[\ud800-\udbff]/.test(rest[cut] ?? "")) cut -= 1;
    const head = rest.slice(0, cut + 1).trim();
    if (speakable88(head)) out.push(head);
    rest = rest.slice(cut + 1).trim();
  }
  if (speakable88(rest)) out.push(rest);
  return out.length ? out : [sentence];
}

function extract88(buf: string, final: boolean): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;
  let i = 0;
  while (i < buf.length) {
    const ch = buf[i]!;
    const isEllipsis = ch === "…" || (ch === "." && buf[i + 1] === ".");
    if (!isEllipsis && !TERMINAL88.includes(ch)) { i++; continue; }
    if (ch === "." && !isEllipsis) {
      const prev = buf[i - 1] ?? "";
      const next = buf[i + 1] ?? "";
      if (/\d/.test(prev) && /\d/.test(next)) { i++; continue; }
      if (/[\p{L}\p{N}]/u.test(next)) { i++; continue; }
      const before = buf.slice(start, i);
      const word = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(before)?.[1]?.toLowerCase();
      if (word && ABBREV88.has(word)) { i++; continue; }
      if (/(^|\s)[A-Z]$/.test(before)) { i++; continue; }
      // "总价3." at a buffer edge may continue as a decimal after a
      // marker; hold it as rest instead of sealing a fake sentence.
      if (!final && i === buf.length - 1 && /\d/.test(prev)) break;
    }
    let j = i + 1;
    if (isEllipsis) {
      while (j < buf.length && (buf[j] === "." || buf[j] === "…")) j++;
    } else {
      while (j < buf.length && TERMINAL88.includes(buf[j]!) && buf[j] !== ".") j++;
      // A '.' may join the run ("好.。" / "What?.") only when it is
      // not a decimal point.
      while (buf[j] === "." && !(/\d/.test(buf[j - 1] ?? "") && /\d/.test(buf[j + 1] ?? ""))) {
        j++;
        while (j < buf.length && TERMINAL88.includes(buf[j]!) && buf[j] !== ".") j++;
      }
    }
    while (j < buf.length && CLOSERS88.includes(buf[j]!)) j++;
    const sentence = buf.slice(start, j).trim();
    if (speakable88(sentence)) sentences.push(...chunk88(sentence));
    start = j;
    i = j;
  }
  let rest = buf.slice(start);
  if (final) {
    const tail = rest.trim();
    if (speakable88(tail)) sentences.push(...chunk88(tail));
    rest = "";
  }
  return { sentences, rest };
}

/** 分句（设计 §九.6 初值）：按句末标点切，标点归前句。loop88 口径见上。 */
export function splitSentences(text: string): string[] {
  return extract88(text, true).sentences;
}

/**
 * 标记解析：[tone: X]／[pause Nms]／[speed F]…[/speed]／*强调*
 * （强调写法全框架只此一种——单星号包裹，设计 §3.3）。未知标记
 * 记 ignored 并剥离（回执可见，不静默吞）。
 * loop88: only the three known marker names are markers at all —
 * other bracketed text ([note] hello) is literal spoken text and
 * used to be silently deleted. Marker name/tone case is tolerated
 * ([Tone: Warm]), [pause 0.5s]/[pause 500] read as stated, the
 * pause cap applies to the whole gap (stacked [pause 2000ms] used
 * to sum to unbounded silence), a trailing pause is reported
 * ignored instead of "applied" and dropped, [speed 100] is
 * clamped with a degraded outcome instead of a lying "applied",
 * a stray [/speed] is ignored, an unclosed [speed] is reported,
 * **bold** is emphasis, and multiplication (2 * 3 * 4) is not.
 */
export function parseUtterance(raw: string): ParseResult {
  const markers: MarkerOutcome[] = [];
  let tone: SpeakTone | undefined;
  let speedFactor = 1;
  const speedStack: number[] = [];
  const pauses = new Map<number, number>();
  const pauseMarkers: { key: number; marker: MarkerOutcome }[] = [];
  const sentences: ParsedSentence[] = [];
  let plain = "";

  const tokenRe = /\[(\/?)(tone|pause|speed)\b([^\]]*)\]|\*\*([^\s*](?:[^*]*[^\s*])?)\*\*|\*([^\s*](?:[^*]*[^\s*])?)\*/gi;
  let lastIndex = 0;
  let sentenceBuf = "";
  let sentenceTone: SpeakTone | undefined;
  let sentenceSpeed = 1;
  let sentenceEmphasized = false;

  const flushText = (text: string): void => {
    if (!text) return;
    plain += text;
    sentenceBuf += text;
    const extracted = extract88(sentenceBuf, false);
    for (const formed of extracted.sentences) {
      sentences.push({
        text: formed,
        ...(sentenceTone ? { tone: sentenceTone } : {}),
        speedFactor: sentenceSpeed,
        emphasized: sentenceEmphasized,
      });
      sentenceEmphasized = false; // 强调只属本句，句界重置
    }
    sentenceBuf = extracted.rest;
  };

  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(raw)) !== null) {
    flushText(raw.slice(lastIndex, match.index));
    lastIndex = tokenRe.lastIndex;
    const [whole, slash, rawName, openArgs, boldText, emphasisText] = match;
    const emphasis = boldText ?? emphasisText;
    if (emphasis !== undefined) {
      plain += emphasis;
      sentenceBuf += emphasis;
      sentenceEmphasized = true;
      markers.push({
        marker: whole!,
        effect: "degraded",
        reason: "builtin voice has no emphasis control; approximated by a slight slow-down of the containing sentence",
      });
      continue;
    }
    const name = (rawName ?? "").toLowerCase();
    const args = (openArgs ?? "").trim();
    if (slash) {
      if (name === "speed" && speedStack.length) {
        speedFactor = speedStack.pop()!;
        sentenceSpeed = speedFactor;
        markers.push({ marker: whole!, effect: "applied", reason: "speed scope closed; factor restored" });
      } else {
        markers.push({
          marker: whole!,
          effect: "ignored",
          reason: name === "speed" ? "closing [/speed] with no open [speed] scope" : `unknown closing marker "${name}"`,
        });
      }
      continue;
    }
    if (name === "tone") {
      const value = args.replace(/^:\s*/, "").trim().toLowerCase() as SpeakTone;
      if ((SPEAK_TONES as readonly string[]).includes(value)) {
        tone = value;
        sentenceTone = value;
        markers.push({
          marker: whole!,
          effect: "degraded",
          reason: `builtin voice has no tone control; tone "${value}" approximated by a small speed shift`,
        });
      } else {
        markers.push({ marker: whole!, effect: "ignored", reason: `unknown tone "${value}" (allowed: ${SPEAK_TONES.join("|")})` });
      }
    } else if (name === "pause") {
      const msMatch = /^(\d+(?:\.\d+)?)\s*(ms|s|sec|secs|second|seconds|毫秒|秒)?$/i.exec(args);
      if (msMatch) {
        const unit = (msMatch[2] ?? "ms").toLowerCase();
        const requested = Math.round(Number(msMatch[1]) * (unit === "ms" || unit === "毫秒" ? 1 : 1000));
        const afterSentence = sentences.length - 1 + (speakable88(sentenceBuf) ? 1 : 0);
        const already = pauses.get(afterSentence) ?? 0;
        const applied = Math.max(0, Math.min(requested, PAUSE_CAP_MS - already));
        if (applied > 0) pauses.set(afterSentence, already + applied);
        const marker: MarkerOutcome = {
          marker: whole!,
          effect: applied < requested ? "degraded" : "applied",
          reason: applied < requested
            ? `pause capped at ${PAUSE_CAP_MS}ms per gap (requested ${requested}ms${already ? `, ${already}ms already in this gap` : ""})`
            : "pause inserted between sentences",
        };
        markers.push(marker);
        pauseMarkers.push({ key: afterSentence, marker });
      } else {
        markers.push({ marker: whole!, effect: "ignored", reason: "pause marker must look like [pause 300ms] or [pause 0.5s]" });
      }
    } else if (name === "speed") {
      const factor = Number(args.replace(/^:\s*/, ""));
      if (Number.isFinite(factor) && factor > 0) {
        const clamped = Math.min(2, Math.max(0.5, factor));
        speedStack.push(speedFactor);
        speedFactor = clamped;
        sentenceSpeed = clamped;
        markers.push({
          marker: whole!,
          effect: clamped === factor ? "applied" : "degraded",
          reason: clamped === factor
            ? `speech speed factor ${factor} for the scoped span (engine clamps to its supported range)`
            : `speech speed factor ${factor} clamped to ${clamped} (supported range 0.5-2) for the scoped span`,
        });
      } else {
        markers.push({ marker: whole!, effect: "ignored", reason: "speed marker must look like [speed 1.2]" });
      }
    }
  }
  flushText(raw.slice(lastIndex));
  for (const formed of extract88(sentenceBuf, true).sentences) {
    sentences.push({
      text: formed,
      ...(sentenceTone ? { tone: sentenceTone } : {}),
      speedFactor: sentenceSpeed,
      emphasized: sentenceEmphasized,
    });
    sentenceEmphasized = false;
  }
  if (speedStack.length) {
    markers.push({
      marker: "[speed] (unclosed)",
      effect: "degraded",
      reason: "speed scope was never closed with [/speed]; it runs to the end of the utterance",
    });
  }
  // A pause after the last sentence (or with no sentence at all)
  // has no gap to sit in: it used to report "applied" and vanish.
  for (const { key, marker } of pauseMarkers) {
    if (!((key === -1 && sentences.length > 0) || (key >= 0 && key < sentences.length - 1))) {
      pauses.delete(key);
      marker.effect = "ignored";
      marker.reason = "pause after the last sentence has no following sentence to precede; not inserted";
    }
  }
  return { sentences, pauses, markers, plainText: plain.trim() };
}

/** 语气 → builtin 近似语速因子（降级映射，设计 §3.3 的近似口径）。 */
function toneSpeedFactor(tone: SpeakTone | undefined): number {
  switch (tone) {
    case "cheerful":
      return 1.05;
    case "warm":
      return 1.02;
    case "serious":
      return 0.95;
    case "calm":
      return 0.97;
    case "whisper":
      return 0.9;
    default:
      return 1;
  }
}

/** PCM WAV 头解析（合并/静音物化用）：只认规范 PCM WAV。 */
export function parseWavHeader(bytes: Buffer): { sampleRate: number; channels: number; bitsPerSample: number; dataStart: number; dataLength: number } | undefined {
  if (bytes.length < 44) return undefined;
  if (bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WAVE") return undefined;
  // 遍历 chunk 找 fmt 与 data（sherpa 输出为规范 44 字节头，但不假设）。
  let offset = 12;
  let fmt: { sampleRate: number; channels: number; bitsPerSample: number } | undefined;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("latin1", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    if (id === "fmt ") {
      const audioFormat = bytes.readUInt16LE(offset + 8);
      if (audioFormat !== 1) return undefined;
      fmt = {
        channels: bytes.readUInt16LE(offset + 10),
        sampleRate: bytes.readUInt32LE(offset + 12),
        bitsPerSample: bytes.readUInt16LE(offset + 22),
      };
    } else if (id === "data") {
      if (!fmt) return undefined;
      return { ...fmt, dataStart: offset + 8, dataLength: Math.min(size, bytes.length - (offset + 8)) };
    }
    offset += 8 + size + (size % 2);
  }
  return undefined;
}

function silenceWav(ms: number, sampleRate: number): Buffer {
  const frames = Math.round((ms / 1000) * sampleRate);
  const dataLength = frames * 2; // mono 16-bit
  const out = Buffer.alloc(44 + dataLength);
  out.write("RIFF", 0, "latin1");
  out.writeUInt32LE(36 + dataLength, 4);
  out.write("WAVE", 8, "latin1");
  out.write("fmt ", 12, "latin1");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "latin1");
  out.writeUInt32LE(dataLength, 40);
  return out;
}

/** 同格式 PCM WAV 合并（格式不齐回 undefined，调用方走分段交付）。 */
export function mergeWavs(wavs: Buffer[]): Buffer | undefined {
  if (wavs.length === 0) return undefined;
  if (wavs.length === 1) return wavs[0];
  const headers = wavs.map(parseWavHeader);
  const first = headers[0];
  if (!first || headers.some((h) => !h || h.sampleRate !== first.sampleRate || h.channels !== first.channels || h.bitsPerSample !== first.bitsPerSample)) {
    return undefined;
  }
  const dataParts = wavs.map((w, i) => w.subarray(headers[i]!.dataStart, headers[i]!.dataStart + headers[i]!.dataLength));
  const totalData = dataParts.reduce((s, p) => s + p.length, 0);
  const head = Buffer.from(wavs[0]!.subarray(0, first.dataStart));
  head.writeUInt32LE(36 + totalData + (first.dataStart - 44), 4);
  // data chunk size 位于 dataStart-4。
  head.writeUInt32LE(totalData, first.dataStart - 4);
  return Buffer.concat([head, ...dataParts]);
}

export interface UtteranceRequest {
  botKey: string;
  text: string;
  voice?: VoiceSelection;
  onSegment?: (segment: UtteranceSegment) => void;
  /**
   * 后端档（档案 backend 值）：缺省/"builtin"＝内置声带；
   * "slot"/"plugin:<id>"＝注册表里的高级后端（未注册由工具层
   * 先行回 backend-not-wired、本层再兜底响亮失败）。
   */
  backend?: string;
  /** 发起方会话与 actor（B3 落账归属：算调用方）。 */
  sessionId?: string;
  actor?: { userId?: string; botId?: string };
}

interface ActiveUtterance {
  id: string;
  interrupted: boolean;
  /** 播放参考（B-M03）：起始时刻与当前句序，供采集端 AEC/VAD 对位。 */
  startedAt: number;
  sentenceIndex: number;
  interruptReason?: string;
  /** 发起方会话（B-M03 第二批）：自动打断（新消息抢话）只认
   * 同会话，跨会话不许误杀；缺席＝无归属，自动打断不生效。 */
  sessionId?: string;
}

/**
 * 播放参考（B-M03 全双工的框架侧职责）：设计 §3.6 定版 AEC 归
 * 采集端——框架不做回声消除，但必须把「正在播什么、何时开始、
 * 播到第几句」作为参考信号暴露给采集端，采集端据此做 VAD 判
 * 断与 AEC 参考对齐。无进行中 utterance 时缺席。
 */
export interface PlaybackReference {
  utteranceId: string;
  startedAt: number;
  sentenceIndex: number;
  /** 发起方会话（在场时）：采集端据此把 AEC/VAD 限定在本对话。 */
  sessionId?: string;
}

/** 句内跨语言切换的段间静音（毫秒）：短停顿，听感为自然换气。 */
const LANG_SWITCH_GAP_MS = 120;

interface ResolvedSelection {
  /** 选定声线（二元组）；缺席＝Auto 模式。 */
  voice?: VoiceRef;
  /** 选定声线的语言（只用于与它同语的段）；判不出时为 undefined。 */
  voiceLang?: VoiceLang | undefined;
}

/**
 * 声音解析（builtin 档）：voice 二元组优先；裸 speaker 视为
 * 主包 legacy sid 折成二元组（其语言按包内 sid 段判定）；都
 * 没有＝Auto（逐段按语言选缺省）。选定声线只管同语段——混
 * 语回复里其余语言段各走各的 Auto 缺省（用户 2026-11-30 口
 * 径：按语言分段切换声线/模型）。
 */
function resolveSelection(voice: VoiceSelection): ResolvedSelection {
  if (voice.voice) {
    const curated = voiceByRef(voice.voice);
    return { voice: voice.voice, voiceLang: curated?.lang ?? sidLang(voice.voice.pack, voice.voice.sid) };
  }
  if (voice.speaker !== undefined) {
    const ref: VoiceRef = { pack: PRIMARY_VOICE_PACK, sid: voice.speaker };
    return { voice: ref, voiceLang: sidLang(ref.pack, ref.sid) };
  }
  return {};
}

type SegmentRoute =
  | { action: "speak"; pack: string; speaker?: number; kokoroLang?: string; ref?: VoiceRef }
  | { action: "skip"; reason: string };

/**
 * 段路由（builtin 档，规则写死处）：无字母段（und）沿选定声
 * 线/引擎缺省走主包（旧行为）；无覆盖语言段不合成（用户
 * 2026-11-30 11:16 令：不许拿别的声线硬念）；同语段用选定
 * 声线、其余段用该语 Auto 缺省；目标包未装配/未就绪时——英
 * 文回落主包 af_sol（精选批定版），其余语言如实跳过注明。
 */
function routeSegment(lang: VoiceLang, selection: ResolvedSelection, speech: SpeechService): SegmentRoute {
  if (lang === "und") {
    return {
      action: "speak",
      pack: selection.voice?.pack ?? PRIMARY_VOICE_PACK,
      ...(selection.voice ? { speaker: selection.voice.sid } : {}),
      ...(selection.voice ? { ref: selection.voice } : {}),
    };
  }
  if (!isCoveredLang(lang)) {
    return {
      action: "skip",
      reason: `no voice coverage for language "${lang}" — segment not spoken (standing rule: content in a language without a voice is answered in English text and never read aloud with another language's voice)`,
    };
  }
  // Auto 缺省缺失（目录表被改到只剩非 auto 声线）时回落该语
  // 首个精选声线——isCoveredLang 只保证表里有行，不保证有 auto。
  const autoRef = autoVoiceFor(lang) ?? voicesForLang(lang)[0];
  let ref: VoiceRef =
    selection.voice && selection.voiceLang === lang ? selection.voice : autoRef!;
  const status = speech.packStatus(ref.pack);
  if (!status || !status.ready) {
    if (lang === "en" && ref.pack !== PRIMARY_VOICE_PACK) {
      const fallbackStatus = speech.packStatus(EN_FALLBACK_VOICE.pack);
      if (fallbackStatus?.ready) {
        ref = { pack: EN_FALLBACK_VOICE.pack, sid: EN_FALLBACK_VOICE.sid };
      } else {
        return { action: "skip", reason: `voice pack "${ref.pack}" is not provisioned/ready in this assembly and the English fallback voice is unavailable — segment not spoken` };
      }
    } else {
      return {
        action: "skip",
        reason: `voice pack "${ref.pack}" is ${status ? "not ready" : "not provisioned"} in this assembly — segment not spoken`,
      };
    }
  }
  const kl = kokoroLangFor(lang);
  return {
    action: "speak",
    pack: ref.pack,
    speaker: ref.sid,
    ...(kl ? { kokoroLang: kl } : {}),
    ref,
  };
}

let utteranceCounter = 0;

export class UtteranceService {
  private readonly speech: SpeechService;
  private readonly backends: ReadonlyMap<string, SpeechBackend>;
  private readonly onBill?: (bill: SpeechBillRecord) => void;
  private readonly active = new Map<string, ActiveUtterance>();
  /** 任务级临时覆盖（botKey → 会话 → 覆盖）：绝不写回档案。 */
  private readonly taskOverrides = new Map<string, VoiceSelection>();

  constructor(deps: {
    speech: SpeechService;
    /** 高级后端注册表（slot/plugin，二期）；缺省空表＝只有 builtin。 */
    backends?: ReadonlyMap<string, SpeechBackend>;
    /** B3 落账口（装配侧落事件）；缺省不落账——但 per-char 后端无 onBill 时回执带 billingError 留痕。 */
    onBill?: (bill: SpeechBillRecord) => void;
  }) {
    this.speech = deps.speech;
    this.backends = deps.backends ?? new Map();
    if (deps.onBill) this.onBill = deps.onBill;
  }

  /** 后端能力摘要（platform-facts 器官片段与回执共用同一份事实）。 */
  backendSummary(): BackendCapabilitySummary {
    const status = this.speech.status();
    return {
      engine: status.engine,
      ready: status.ready,
      detail: status.detail,
      capabilities: {
        tone: "approximated",
        pause: "native",
        emphasis: "approximated",
        speed: "native",
        interruptible: true,
      },
      billing: "free-builtin",
    };
  }

  /**
   * 按档取能力摘要：builtin 走内置声带；高级档查注册表——未
   * 注册回 undefined（工具层据此回 backend-not-wired 诚实回
   * 执，绝不拿 builtin 冒充）。
   */
  backendSummaryFor(backendKey: string | undefined): BackendCapabilitySummary | undefined {
    if (!backendKey || backendKey === "builtin") return this.backendSummary();
    return this.backends.get(backendKey)?.summary();
  }

  /**
   * 显式打断信号：有进行中 utterance 才生效，回是否命中。
   * reason 区分打断来源（B-M03）：缺省＝显式指令打断；
   * "voice-activity"＝采集端 VAD 判定用户开口（全双工抢话）。
   */
  interrupt(botKey: string, reason?: string): boolean {
    const current = this.active.get(botKey);
    if (!current) return false;
    current.interrupted = true;
    if (reason) current.interruptReason = reason;
    return true;
  }

  /**
   * 按会话打断（B-M03 第二批）：自动打断信号（如用户在同一对
   * 话里发出新消息）只许打断归属该会话的 utterance——同 bot
   * 的其他会话正在说的话不许被误杀；utterance 无会话归属时
   * 不生效（fail-closed，自动路径不许凭 botKey 宽泛命中）。
   * 显式停播（speak_stop／停播面）仍走 interrupt() 无条件口径，
   * 不经本方法。
   */
  interruptForSession(botKey: string, sessionId: string, reason?: string): boolean {
    const current = this.active.get(botKey);
    if (!current || current.sessionId !== sessionId) return false;
    current.interrupted = true;
    if (reason) current.interruptReason = reason;
    return true;
  }

  isSpeaking(botKey: string): boolean {
    return this.active.has(botKey);
  }

  /** 当前播放参考（B-M03）：无进行中 utterance 回 undefined。 */
  playbackReference(botKey: string): PlaybackReference | undefined {
    const current = this.active.get(botKey);
    if (!current) return undefined;
    return {
      utteranceId: current.id,
      startedAt: current.startedAt,
      sentenceIndex: current.sentenceIndex,
      ...(current.sessionId ? { sessionId: current.sessionId } : {}),
    };
  }

  /** 任务级覆盖存取（speak 工具 scope=task 时写；同会话后续 speak 读）。 */
  setTaskOverride(botKey: string, sessionId: string, voice: VoiceSelection): void {
    this.taskOverrides.set(`${botKey}::${sessionId}`, { ...voice });
  }

  taskOverride(botKey: string, sessionId: string): VoiceSelection | undefined {
    return this.taskOverrides.get(`${botKey}::${sessionId}`);
  }

  clearTaskOverride(botKey: string, sessionId: string): void {
    this.taskOverrides.delete(`${botKey}::${sessionId}`);
  }

  /**
   * 发声主程：分句→逐句合成→逐段交付。打断在句界生效；单句失
   * 败跳过注明；引擎未就绪等全局失败响亮上抛（SpeechError）。
   */
  async speak(request: UtteranceRequest): Promise<UtteranceReceipt> {
    const backendKey = request.backend && request.backend !== "builtin" ? request.backend : "builtin";
    const advanced = backendKey !== "builtin" ? this.backends.get(backendKey) : undefined;
    if (backendKey !== "builtin" && !advanced) {
      // 工具层已先行回 not-wired 回执；本层是第二道：响亮失败，
      // 绝不静默回落 builtin 冒充高级后端。
      throw new SpeechError("speech-not-ready", `speech backend "${backendKey}" is not wired in this assembly`);
    }
    const backend = advanced ? advanced.summary() : this.backendSummary();
    if (!backend.ready) {
      throw new SpeechError("speech-not-ready", backend.detail);
    }
    const parsed = parseUtterance(request.text);
    if (advanced) remapMarkerOutcomes(parsed.markers, backend);
    // builtin 档混语分段的准备：锚定语言＝全文字母占优的语言
    //（分段检测的回落基准，与回复语言同源，不另起判定）；选
    // 定声线解析为二元组；逐语言回执在此聚合。
    const anchor = advanced ? undefined : detectAnchorLanguage(parsed.plainText);
    const selection = advanced ? undefined : resolveSelection(request.voice ?? {});
    const langRecords = new Map<VoiceLang, LanguageSegmentReceipt>();
    const mergeLangRecord = (target: Map<VoiceLang, LanguageSegmentReceipt>, entry: LanguageSegmentReceipt): void => {
      const existing = target.get(entry.lang);
      if (!existing) {
        target.set(entry.lang, { ...entry });
        return;
      }
      existing.chars += entry.chars;
      if (entry.spoken) {
        existing.spoken = true;
        if (entry.voice) existing.voice = entry.voice;
        if (entry.pack) existing.pack = entry.pack;
        delete existing.reason;
      } else if (!existing.spoken && entry.reason) {
        existing.reason = entry.reason;
      }
    };
    const recordLangInto = (target: Map<VoiceLang, LanguageSegmentReceipt>) =>
      (lang: VoiceLang, chars: number, spoken: boolean, ref?: VoiceRef, reason?: string): void => {
        mergeLangRecord(target, {
          lang,
          chars,
          spoken,
          ...(ref ? { voice: voiceLabel(ref), pack: ref.pack } : {}),
          ...(!spoken && reason ? { reason } : {}),
        });
      };
    // 语言段回执逐句缓冲：句子真交付（或整句跳过留原因）后才并入总回执——
    // 句中被打断丢弃的句子不许把已合成段谎报成 spoken（Fable 复核 P2）。
    const flushLangRecords = (from: Map<VoiceLang, LanguageSegmentReceipt>): void => {
      for (const entry of from.values()) mergeLangRecord(langRecords, entry);
    };
    const id = `utt-${++utteranceCounter}`;
    const state: ActiveUtterance = {
      id,
      interrupted: false,
      startedAt: Date.now(),
      sentenceIndex: -1,
      ...(request.sessionId ? { sessionId: request.sessionId } : {}),
    };
    this.active.set(request.botKey, state);
    const segments: UtteranceSegment[] = [];
    const skipped: { index: number; reason: string }[] = [];
    let spoken = 0;
    let sampleRate = DEFAULT_SAMPLE_RATE;
    try {
      // 开头停顿（pause 出现在首句之前，键 -1）：以缺省采样率物化。
      const headPause = parsed.pauses.get(-1);
      if (headPause && parsed.sentences.length > 0) {
        const pauseSegment: UtteranceSegment = {
          kind: "pause",
          bytes: silenceWav(headPause, sampleRate),
          chars: 0,
          pauseMs: headPause,
          sentenceIndex: -1,
        };
        segments.push(pauseSegment);
        request.onSegment?.(pauseSegment);
      }
      for (let i = 0; i < parsed.sentences.length; i++) {
        if (state.interrupted) break;
        const sentence = parsed.sentences[i]!;
        const voice = request.voice ?? {};
        const speed = clampSpeed(
          (voice.speed ?? 1) * sentence.speedFactor * toneSpeedFactor(sentence.tone ?? voice.tone) * (sentence.emphasized ? 0.92 : 1),
        );
        // 本句要交付的 WAV（按序）与计入回执的字符数：高级后端
        // 恒一段；builtin 按语言分段合成后在本句内拼回一段。
        let delivered: Buffer[] = [];
        let deliveredChars = 0;
        // 本句的语言段回执缓冲（仅 builtin 分段路）：交付/跳过时并入，
        // 句中打断丢弃时不并入（见 flushLangRecords 注释）。
        let sentenceRecords: Map<VoiceLang, LanguageSegmentReceipt> | undefined;
        try {
          if (advanced) {
            const out = await advanced.synthesize({
              text: sentence.text,
              ...(voice.speaker !== undefined ? { speaker: voice.speaker } : {}),
              speed,
              ...(voice.voiceId !== undefined ? { voiceId: voice.voiceId } : {}),
            });
            if (!isValidWav(out.bytes)) {
              throw new SpeechError("synthesis-failed", `speech backend "${backendKey}" returned audio that is not a structurally valid WAV file`);
            }
            delivered = [out.bytes];
            deliveredChars = out.chars;
          } else {
            const parts: Buffer[] = [];
            let partRate = sampleRate;
            let sentenceError: string | undefined;
            sentenceRecords = new Map<VoiceLang, LanguageSegmentReceipt>();
            const recordSentenceLang = recordLangInto(sentenceRecords);
            for (const langSeg of segmentByLanguage(sentence.text, anchor)) {
              if (state.interrupted) break;
              const route = routeSegment(langSeg.lang, selection!, this.speech);
              if (route.action === "skip") {
                recordSentenceLang(langSeg.lang, langSeg.text.length, false, undefined, route.reason);
                sentenceError ??= route.reason;
                continue;
              }
              try {
                const result = await this.speech.synthesize({
                  text: langSeg.text,
                  ...(route.speaker !== undefined ? { speaker: route.speaker } : {}),
                  speed,
                  pack: route.pack,
                  ...(route.kokoroLang !== undefined ? { lang: route.kokoroLang } : {}),
                });
                const header = parseWavHeader(result.bytes);
                if (header) partRate = header.sampleRate;
                // 句内换语言（或换包）时插一段短静音，听感为自然换气。
                if (parts.length) parts.push(silenceWav(LANG_SWITCH_GAP_MS, partRate));
                parts.push(result.bytes);
                deliveredChars += result.chars;
                recordSentenceLang(langSeg.lang, langSeg.text.length, true, route.ref);
              } catch (error) {
                if (error instanceof SpeechError && error.code === "speech-not-ready") throw error;
                const message = error instanceof Error ? error.message : String(error);
                recordSentenceLang(langSeg.lang, langSeg.text.length, false, undefined, message);
                sentenceError ??= message;
              }
            }
            if (!parts.length) {
              // 整句无一段能合成：按旧纪律整句跳过并注明（原
              // 因取首个失败/跳过缘由）。
              throw new Error(sentenceError ?? "no language segment of this sentence could be synthesized");
            }
            const merged = parts.length === 1 ? parts[0]! : mergeWavs(parts);
            // 格式不齐无法合并时逐段交付（保序），不丢已合成的部分。
            delivered = merged ? [merged] : parts;
          }
        } catch (error) {
          if (error instanceof SpeechError && error.code === "speech-not-ready") throw error;
          // 整句跳过也要把逐语言段的跳过原因留在回执上。
          if (sentenceRecords) flushLangRecords(sentenceRecords);
          skipped.push({ index: i, reason: error instanceof Error ? error.message : String(error) });
          continue;
        }
        if (state.interrupted) break; // 合成中被打断：本句弃、不交付（段回执缓冲随之丢弃，不谎报 spoken）
        let partIndex = 0;
        for (const bytes of delivered) {
          const header = parseWavHeader(bytes);
          if (header) sampleRate = header.sampleRate;
          // 字符数只记在首段上（多段交付时防重复计数）。
          const segment: UtteranceSegment = { kind: "speech", bytes, chars: partIndex === 0 ? deliveredChars : 0, sentenceIndex: i };
          partIndex++;
          segments.push(segment);
          request.onSegment?.(segment);
        }
        spoken += 1;
        state.sentenceIndex = i;
        if (sentenceRecords) flushLangRecords(sentenceRecords);
        const pauseMs = parsed.pauses.get(i);
        if (pauseMs && i < parsed.sentences.length - 1 && !state.interrupted) {
          const pauseSegment: UtteranceSegment = {
            kind: "pause",
            bytes: silenceWav(pauseMs, sampleRate),
            chars: 0,
            pauseMs,
            sentenceIndex: i,
          };
          segments.push(pauseSegment);
          request.onSegment?.(pauseSegment);
        }
      }
    } finally {
      if (this.active.get(request.botKey) === state) this.active.delete(request.botKey);
    }
    // 合并口径：全部段（含静音）同为同格式 WAV 时才合并，保序拼接。
    const allWavs = segments.every((s) => s.bytes) ? segments.map((s) => s.bytes!) : [];
    const mergedWav = allWavs.length > 0 ? mergeWavs(allWavs) : undefined;
    // B3 落账（per-char 后端）：按实际合成字符（已说句子）折积
    // 分算调用方；builtin 恒免费不走此路。落账失败不吞——回执
    // 带 billingError、工具层写进审计，发声本身已完成不回滚。
    let billingDetail: UtteranceReceipt["billingDetail"];
    let billingError: string | undefined;
    if (advanced && backend.billing === "per-char" && spoken > 0) {
      const billedChars = segments.filter((s) => s.kind === "speech").reduce((sum, s) => sum + s.chars, 0);
      const rate = backend.creditsPer1000Chars ?? advanced.creditsPer1000Chars;
      const credits = Math.round((billedChars * rate) / 1000 * 10_000) / 10_000;
      billingDetail = { chars: billedChars, credits, creditsPer1000Chars: rate };
      if (this.onBill) {
        try {
          this.onBill({
            botKey: request.botKey,
            ...(request.sessionId ? { sessionId: request.sessionId } : {}),
            ...(request.actor ? { actor: request.actor } : {}),
            backend: backendKey,
            utteranceId: id,
            chars: billedChars,
            credits,
            creditsPer1000Chars: rate,
          });
        } catch (error) {
          billingError = error instanceof Error ? error.message : String(error);
        }
      } else {
        billingError = "no billing sink wired in this assembly (onBill missing) — charges were computed but not recorded";
      }
    }
    return {
      id,
      status: state.interrupted ? "interrupted" : "completed",
      sentencesTotal: parsed.sentences.length,
      sentencesSpoken: spoken,
      skippedSentences: skipped,
      markers: parsed.markers,
      backend,
      plainText: parsed.plainText,
      segments,
      ...(mergedWav ? { mergedWav } : {}),
      totalChars: parsed.plainText.length,
      ...(billingDetail ? { billingDetail } : {}),
      ...(billingError ? { billingError } : {}),
      ...(state.interruptReason ? { interruptReason: state.interruptReason } : {}),
      ...(!advanced && langRecords.size
        ? { languageSegments: [...langRecords.values()] }
        : {}),
      ...(!advanced && anchor && anchor !== "und" && !isCoveredLang(anchor)
        ? { uncoveredPrimary: anchor }
        : {}),
    };
  }
}

/**
 * 高级后端的标记回执重映射：parseUtterance 的逐标记结论按
 * builtin 能力写死（tone/emphasis 降级近似）；高级后端能力表
 * 不同（云端形 tone/emphasis=none、speed=native、pause 靠分句
 * 物化），回执必须按实际后端重述，不许拿 builtin 的结论冒充
 * 云端生效情况。pause/speed 的结论与后端无关（分句与参数传
 * 递在本层），原样保留；只重写 tone 与 emphasis 两类。
 */
function remapMarkerOutcomes(markers: MarkerOutcome[], backend: BackendCapabilitySummary): void {
  for (const marker of markers) {
    if (marker.marker.startsWith("[tone:")) {
      if (backend.capabilities.tone === "none") {
        marker.effect = "ignored";
        marker.reason = `backend ${backend.engine} has no tone control; the tone marker was not applied`;
      } else if (backend.capabilities.tone === "native") {
        marker.effect = "applied";
        marker.reason = `backend ${backend.engine} applies tone natively`;
      }
    } else if (marker.marker.startsWith("*") && marker.marker.endsWith("*")) {
      if (backend.capabilities.emphasis === "none") {
        marker.effect = "ignored";
        marker.reason = `backend ${backend.engine} has no emphasis control; the emphasis marker was not applied (and the builtin slow-down approximation does not apply to this backend)`;
      } else if (backend.capabilities.emphasis === "native") {
        marker.effect = "applied";
        marker.reason = `backend ${backend.engine} applies emphasis natively`;
      }
    }
  }
}

function clampSpeed(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  return Math.min(2, Math.max(0.5, value));
}
