// 五官·嘴：speak 工具（五官一期，2026-11-28）。设计正本
// senses-eye-mouth-design-2026-11-28 §3.2/§3.3/§3.4/§六。
//
// 具名政策（治理定版）：**「说不逐次弹卡」政策
// （senses-speak-no-card）**——speak 是 external 类动作，但发声
// 不是外发：音频只交付给当前对话面（网页语音条/本地播放），不
// 离开用户自己的会话。故在装配层以具名覆写登记免卡（server-main
// 的 SENSES_NO_CARD_OVERRIDES，与 ApprovalPolicy 的按名覆写机制
// 同路），治理只落留痕（每次调用落 senses/speak 审计事件），
// 不落在逐次卡上。效果种类注册专用 kind="sense-speak"，不许用
// other 冒充。
//
// **器官恒开（2026-11-29 用户三令定版）**：嘴是框架固有器官——
// 没有启用闸、没有开关、不设订阅闸。一期曾有的 voice.enabled
// 闸已摘除：无档案、档案无此叶、存量档案留着 enabled=false，
// 三种情形都照常发声；voice 档案只余偏好（backend/voiceId/
// speed/toneDefault），偏好不是开关。
//
// 声音解析序（§3.4）：本次参数 > 任务级临时覆盖 > voice 档案缺
// 省。临时覆盖带有效期：scope=utterance（缺省）仅当次；
// scope=task 至当前任务树（一期以会话为任务树边界近似——框架尚
// 无独立任务树 id 面，会话即最接近的稳定边界）；**绝不写回档
// 案**。档案 backend 非 builtin（一期未接入的 slot/plugin 后端）
// 时诚实回执未接入，不许拿 builtin 冒充高级后端。
//
// 落地面：合成音频经 UploadStore 暂存，回执带 uploadId——网页
// 面对话据此取音频播放（语音条），本地运行时同路。TG 面（二
// 期，2026-11-29）：本工具仍不直发 TG；TG 网关在 run 事件流
// 里认 speak 的结果（details.uploadIds＋spoken），取暂存音频
// 转码后以语音消息分条发出（序号 caption、首条前知会不可打
// 断，Q11 定版）——发送在网关面、合成在本工具，职责不混。
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { SpeechError } from "../runtime/speech.js";
import {
  SPEAK_TONES,
  UtteranceService,
  parseUtterance,
  type SpeakTone,
  type VoiceSelection,
} from "../runtime/utterance.js";
import { parseVoiceId, type VoiceRef } from "../runtime/voice-catalog.js";
import type { BotProfile } from "../runtime/bot-profiles.js";
import { ToolError, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";

export interface SpeakToolDeps {
  utterances: UtteranceService;
  /** 本 bot 的 voice 档案分区（装配层按 ctx 解析；无档案回 undefined）。 */
  voiceProfileOf: (ctx: { sessionId: string; actor?: { userId?: string; botId?: string } }) => BotProfile["voice"] | undefined;
  /** 音频暂存（UploadStore 缝）：回 uploadId；未接线回 undefined。 */
  stageAudio?: (ctx: { sessionId: string; actor?: { userId?: string; botId?: string } }, bytes: Buffer, name: string) => string | undefined;
  log: EventLog;
}

function botKeyOf(ctx: { sessionId: string; actor?: { userId?: string; botId?: string } }): string {
  return ctx.actor?.botId ?? ctx.sessionId;
}

/* loop88: stated-but-wrong speak arguments used to be silently
   ignored (speed "1.5"/100, tone "Warm"/"angry", voice "garbage",
   speaker "3"/-5/99999/2.7, voiceScope "forever", unknown keys) —
   the bot then spoke in the wrong voice/speed and the receipt said
   nothing. Tolerate the shapes models actually send (numeric
   strings, tone/scope case, null = omitted, voice as a bare sid
   number, text as a number) and refuse the rest by name. */
const SPEAK_ARGS88 = ["text", "speaker", "voice", "speed", "tone", "voiceScope"];
const flat88 = (v: unknown): string => String(v).replace(/\s+/g, " ").trim();
function bad88(message: string): never {
  throw new ToolError("invalid-args", message);
}
function rejectUnknown88(args: Record<string, unknown>, allowed: string[], tool: string): void {
  const unknown = Object.keys(args).filter((k) => !allowed.includes(k));
  if (unknown.length)
    bad88(`${tool} does not take ${unknown.map((k) => `"${k}"`).join(", ")} (allowed: ${allowed.join(", ") || "none"})`);
}
function num88(value: unknown, field: string): number {
  const n = typeof value === "string" && value.trim() ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) bad88(`${field} must be a number`);
  return n as number;
}

function parseVoiceArgs(args: Record<string, unknown>): VoiceSelection {
  rejectUnknown88(args, SPEAK_ARGS88, "speak");
  const voice: VoiceSelection = {};
  if (args.speaker !== undefined && args.speaker !== null) {
    const speaker = num88(args.speaker, "speaker");
    if (!Number.isInteger(speaker) || speaker < 0 || speaker > 999)
      bad88("speaker must be an integer between 0 and 999");
    voice.speaker = speaker;
  }
  if (args.speed !== undefined && args.speed !== null) {
    const speed = num88(args.speed, "speed");
    if (speed < 0.5 || speed > 2) bad88("speed must be between 0.5 and 2");
    voice.speed = speed;
  }
  if (args.tone !== undefined && args.tone !== null) {
    if (typeof args.tone !== "string") bad88(`tone must be one of ${SPEAK_TONES.join("|")}`);
    const tone = (args.tone as string).trim().toLowerCase();
    if (!(SPEAK_TONES as readonly string[]).includes(tone))
      bad88(`tone must be one of ${SPEAK_TONES.join("|")} (got "${flat88(args.tone)}")`);
    voice.tone = tone as SpeakTone;
  }
  // 本次声线（名字/ref/auto，与档案 voiceId 同语法）：与 speaker
  // 互斥，voice 在 applyVoiceChoice 里优先（更明确的二元组选择）。
  if (args.voice !== undefined && args.voice !== null && !(typeof args.voice === "string" && !args.voice.trim())) {
    const rawVoice = typeof args.voice === "number" ? String(args.voice) : args.voice;
    if (typeof rawVoice !== "string")
      bad88('voice must be a curated voice name (e.g. zf_001), a pack:sid ref (e.g. v10:37), or "auto"');
    const parsed = parseVoiceId(rawVoice);
    if (!parsed)
      bad88(`unknown voice "${flat88(rawVoice)}" (use a curated voice name like zf_001/af_heart, a pack:sid ref like v10:37, or "auto")`);
    if (parsed.kind === "voice") voice.voice = { pack: parsed.voice.pack, sid: parsed.voice.sid };
    else if (parsed.kind === "ref") voice.voice = parsed.ref;
    else if (parsed.kind === "auto") voice.autoVoice = true;
    else voice.speaker = parsed.sid;
  }
  return voice;
}

/* loop88: text shape/length/speakability are refused up front
   instead of mid-utterance (a markers-only or punctuation-only
   text "spoke" zero sentences with a success-shaped receipt, and
   an unbounded text billed/synthesized without limit). */
function speakText88(args: Record<string, unknown>): string {
  const raw = args.text;
  const text = typeof raw === "string" ? raw
    : typeof raw === "number" && Number.isFinite(raw) || typeof raw === "boolean" ? String(raw)
    : "";
  if (!text.trim())
    bad88(`speak requires non-empty text (got ${Array.isArray(raw) ? "array" : raw === null ? "null" : typeof raw})`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))
    bad88("text contains control characters that cannot be spoken; remove them and retry");
  const clean = text.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\uFFFD");
  if ([...clean].length > 10000)
    bad88(`text is too long (${[...clean].length} chars, limit 10000); split it into several speak calls of a few sentences each`);
  if (!parseUtterance(clean).sentences.length)
    bad88("nothing speakable in text (only markers/punctuation); give words to speak");
  return clean;
}

function scope88(args: Record<string, unknown>, hasCallVoice: boolean): "utterance" | "task" {
  const raw = args.voiceScope;
  if (raw === undefined || raw === null) return "utterance";
  if (typeof raw !== "string" || !["utterance", "task"].includes(raw.trim().toLowerCase()))
    bad88('voiceScope must be "utterance" or "task"');
  // scope=task with no voice settings stores nothing; the receipt
  // must not claim task scope for an utterance-only call.
  return raw.trim().toLowerCase() === "task" && hasCallVoice ? "task" : "utterance";
}

/** voiceId（档案）→ builtin speaker 号：纯数字串才可解析。 */
function speakerFromVoiceId(voiceId: string | undefined): number | undefined {
  if (voiceId === undefined) return undefined;
  return /^\d+$/.test(voiceId.trim()) ? Number(voiceId.trim()) : undefined;
}

/**
 * 声线选择互斥应用：voice（ 二元组）/speaker（legacy 号）/
 * autoVoice 三者只留其一，后应用的覆盖先应用的——解析序的每
 * 一层都经此函数落位，防档案声线与本次 speaker 同时在场打架。
 */
function applyVoiceChoice(
  target: VoiceSelection,
  choice: { voice?: VoiceRef; speaker?: number; autoVoice?: boolean },
): void {
  if (choice.voice) {
    target.voice = choice.voice;
    delete target.speaker;
    target.autoVoice = false;
  } else if (choice.speaker !== undefined) {
    target.speaker = choice.speaker;
    delete target.voice;
    target.autoVoice = false;
  } else if (choice.autoVoice) {
    target.autoVoice = true;
    delete target.voice;
    delete target.speaker;
  }
}

export function registerSpeakTool(registry: ToolRegistry, deps: SpeakToolDeps): void {
  const speak: ToolExecutor = async (args, ctx) => {
    const botKey = botKeyOf(ctx);
    const text = speakText88(args as Record<string, unknown>);
    const callVoice = parseVoiceArgs(args as Record<string, unknown>);
    const hasCallVoice =
      callVoice.speaker !== undefined || callVoice.speed !== undefined || callVoice.tone !== undefined || callVoice.voice !== undefined || callVoice.autoVoice !== undefined;
    const scope = scope88(args as Record<string, unknown>, hasCallVoice);
    // 器官恒开：无档案＝空偏好，照常发声（2026-11-29 定版摘闸）。
    const profile = deps.voiceProfileOf(ctx) ?? {};
    const backend = profile.backend ?? "builtin";
    // 高级后端（二期）：档案选了 slot/plugin 档时查注册表——在
    // 册走该档（更好的嗓子），不在册如实回未接入，绝不拿
    // builtin 冒充（一期纪律延续）。builtin 恒在、恒免费。
    if (backend !== "builtin" && !deps.utterances.backendSummaryFor(backend)) {
      deps.log.append(ctx.sessionId, EventTypes.SensesSpeak, { tool: "speak", spoken: false, reason: "backend-not-wired", backend }, ctx.actor);
      return {
        text:
          `speak: this bot's voice profile selects backend "${flat88(backend)}", which is not wired in this assembly (no such backend is registered — for "slot" the voice capability slot must be assigned, for "plugin:<id>" that plugin's speech backend must be installed). ` +
          "Nothing was spoken, and the builtin voice was NOT silently substituted.",
        details: { spoken: false, reason: "backend-not-wired", backend },
      };
    }
    // 解析序（§3.4）：档案缺省垫底、任务级临时覆盖居中、本次参数居上。
    const taskOverride = deps.utterances.taskOverride(botKey, ctx.sessionId);
    const resolved: VoiceSelection = {};
    if (backend === "builtin") {
      // builtin 声线语法（语音实现批）：档案 voiceId 经目录解
      // 析——精选声线名/（包, sid）二元组/legacy 裸号/auto；
      // 未设或认不出＝Auto（逐段按语言选缺省声线）。
      const parsed = parseVoiceId(profile.voiceId);
      if (parsed?.kind === "voice") applyVoiceChoice(resolved, { voice: { pack: parsed.voice.pack, sid: parsed.voice.sid } });
      else if (parsed?.kind === "ref") applyVoiceChoice(resolved, { voice: parsed.ref });
      else if (parsed?.kind === "legacy") applyVoiceChoice(resolved, { speaker: parsed.sid });
      else applyVoiceChoice(resolved, { autoVoice: true });
    } else {
      const profileSpeaker = speakerFromVoiceId(profile.voiceId);
      if (profileSpeaker !== undefined) resolved.speaker = profileSpeaker;
      // 声线名原样透传（slot/plugin 档按名选声线；builtin 不走此路）。
      if (profile.voiceId !== undefined) resolved.voiceId = profile.voiceId;
    }
    if (profile.speed !== undefined) resolved.speed = profile.speed;
    if (profile.toneDefault) resolved.tone = profile.toneDefault as SpeakTone;
    if (taskOverride) applyVoiceChoice(resolved, taskOverride);
    if (taskOverride?.speed !== undefined) resolved.speed = taskOverride.speed;
    if (taskOverride?.tone !== undefined) resolved.tone = taskOverride.tone;
    applyVoiceChoice(resolved, callVoice);
    if (callVoice.speed !== undefined) resolved.speed = callVoice.speed;
    if (callVoice.tone !== undefined) resolved.tone = callVoice.tone;
    /* loop88: scope validated with the arguments above. */
    if (hasCallVoice && scope === "task") {
      deps.utterances.setTaskOverride(botKey, ctx.sessionId, { ...(taskOverride ?? {}), ...callVoice });
    }
    let receipt;
    try {
      receipt = await deps.utterances.speak({
        botKey,
        text,
        voice: resolved,
        ...(backend !== "builtin" ? { backend } : {}),
        sessionId: ctx.sessionId,
        ...(ctx.actor ? { actor: ctx.actor } : {}),
      });
    } catch (error) {
      // 全局失败（如引擎未就绪）同样落审计再上抛——「说」的治理
      // 留痕不许只记成功程（与后端未接入一路同纪律）。
      deps.log.append(
        ctx.sessionId,
        EventTypes.SensesSpeak,
        {
          tool: "speak",
          spoken: false,
          reason: error instanceof SpeechError ? error.code : "speak-failed",
        },
        ctx.actor,
      );
      if (error instanceof SpeechError) throw new ToolError(error.code, error.message);
      throw error;
    }
    // 音频交付：合并 WAV 优先单产物；不可合并则逐段暂存。
    const uploadIds: string[] = [];
    if (deps.stageAudio) {
      if (receipt.mergedWav) {
        const id = deps.stageAudio(ctx, receipt.mergedWav, `${receipt.id}.wav`);
        if (id) uploadIds.push(id);
      } else {
        receipt.segments.forEach((segment, i) => {
          if (!segment.bytes) return;
          const id = deps.stageAudio!(ctx, segment.bytes, `${receipt.id}-${i}.wav`);
          if (id) uploadIds.push(id);
        });
      }
    }
    deps.log.append(
      ctx.sessionId,
      EventTypes.SensesSpeak,
      {
        tool: "speak",
        spoken: receipt.sentencesSpoken > 0,
        utteranceId: receipt.id,
        status: receipt.status,
        sentences: receipt.sentencesSpoken,
        sentencesTotal: receipt.sentencesTotal,
        chars: receipt.totalChars,
        backend: receipt.backend.engine,
        billing: receipt.backend.billing,
        ...(receipt.billingDetail
          ? {
              billedChars: receipt.billingDetail.chars,
              credits: receipt.billingDetail.credits,
              creditsPer1000Chars: receipt.billingDetail.creditsPer1000Chars,
            }
          : {}),
        ...(receipt.billingError ? { billingError: receipt.billingError } : {}),
        ...(receipt.languageSegments ? { languageSegments: receipt.languageSegments } : {}),
        ...(receipt.uncoveredPrimary ? { uncoveredPrimary: receipt.uncoveredPrimary } : {}),
        scope,
      },
      ctx.actor,
    );
    const markerLines = receipt.markers.map((m) => `  - ${flat88(m.marker)} → ${m.effect} (${flat88(m.reason)})`);
    const lines: string[] = [
      `speak ${receipt.id}: ${receipt.status} — spoke ${receipt.sentencesSpoken}/${receipt.sentencesTotal} sentence(s), ${receipt.totalChars} chars.`,
      `Spoken text (markers stripped at the single assembly point): ${flat88(receipt.plainText)}`,
      backend === "builtin"
        ? `Backend: ${flat88(receipt.backend.engine)} (builtin, local/offline, free — policy B3) ready=${receipt.backend.ready}; capabilities: tone=${receipt.backend.capabilities.tone}, pause=${receipt.backend.capabilities.pause}, emphasis=${receipt.backend.capabilities.emphasis}, speed=${receipt.backend.capabilities.speed}, interruptible=${receipt.backend.capabilities.interruptible}.`
        : `Backend: ${flat88(receipt.backend.engine)} (advanced backend "${flat88(backend)}", billed per character — policy B3) ready=${receipt.backend.ready}; capabilities: tone=${receipt.backend.capabilities.tone}, pause=${receipt.backend.capabilities.pause}, emphasis=${receipt.backend.capabilities.emphasis}, speed=${receipt.backend.capabilities.speed}, interruptible=${receipt.backend.capabilities.interruptible}.` +
          (receipt.billingDetail
            ? ` Billed: ${receipt.billingDetail.chars} chars × ${receipt.billingDetail.creditsPer1000Chars} credits/1000 chars = ${receipt.billingDetail.credits} credits, charged to the caller and recorded in the senses/speak-billing ledger.`
            : "") +
          (receipt.billingError ? ` BILLING WARNING: charges were computed but NOT recorded (${flat88(receipt.billingError)}).` : ""),
      ...(receipt.skippedSentences.length
        ? [`Skipped sentences: ${receipt.skippedSentences.map((s) => `#${s.index + 1} (${flat88(s.reason)})`).join("; ")}`]
        : []),
      ...(receipt.languageSegments?.length
        ? [
            `Voice routing by language: ${receipt.languageSegments
              .map((s) =>
                s.spoken
                  ? `${s.lang} → voice ${s.voice ?? "default"} (pack ${s.pack ?? "?"}), ${s.chars} chars`
                  : `${s.lang} → NOT spoken (${s.chars} chars)${s.reason ? `: ${s.reason}` : ""}`,
              )
              .join("; ")}.`,
          ]
        : []),
      ...(receipt.uncoveredPrimary
        ? [
            `Uncovered language: the reply's main language "${receipt.uncoveredPrimary}" has no built-in voice, so it was not read aloud. Standing rule (user, 2026-11-30): content in a language without voice coverage is answered in English text and not spoken — do not ask another language's voice to read it.`,
          ]
        : []),
      ...(markerLines.length ? ["Marker outcomes:", ...markerLines] : ["Marker outcomes: (no markers in text)"]),
      ...(uploadIds.length
        ? [
            ctx.surface === "telegram"
              ? `Audio: ${uploadIds.map((id) => `upload ${flat88(id)} (GET /api/uploads/${flat88(id)})`).join(", ")} — on this Telegram surface the gateway sends it as voice message(s) (${uploadIds.length > 1 ? `${uploadIds.length} parts, each captioned with its sequence number` : "one voice bubble"}). Telegram voice messages cannot be interrupted once sent (surface fact, design Q11): keep each speak call to a few sentences on this surface.`
              : `Audio: ${uploadIds.map((id) => `upload ${flat88(id)} (GET /api/uploads/${flat88(id)})`).join(", ")} — the current surface plays it from there (web voice bar / local panel).`,
          ]
        : ["Audio: synthesized but no upload staging is wired in this assembly, so the audio cannot be delivered to a surface here."]),
      ...(receipt.status === "interrupted"
        ? ["Interrupted by explicit signal: remaining sentences were dropped; speaking does not auto-resume — call speak again to continue."]
        : []),
      `Voice scope: this call's voice settings apply to ${scope === "task" ? "the current task (session-bounded in phase 1)" : "this utterance only"}; the voice profile was not modified.`,
    ];
    return {
      text: lines.join("\n"),
      details: { spoken: receipt.sentencesSpoken > 0, utteranceId: receipt.id, status: receipt.status, uploadIds },
      clientDetails: { kind: "speech", utteranceId: receipt.id, status: receipt.status, uploadIds, text: receipt.plainText },
    };
  };
  registry.register(
    {
      name: "speak",
      description:
        "Speak text aloud with the framework's built-in voice (local/offline Kokoro; free). The mouth is a built-in organ of the framework — always on, with no enable switch and no subscription gate; it is never something to ask the user to turn on in settings. The text may carry performance markers — [tone: warm|serious|cheerful|calm|whisper], [pause 300ms] (cap 2000ms), [speed 1.2]...[/speed], and *emphasis* — and the receipt reports per-marker whether each was applied, degraded (approximated) or ignored, with reasons. Voices: the bot's voice profile picks a curated voice (by name, e.g. zf_001/af_heart, or a pack:sid ref) or Auto; in Auto (the default) each language is spoken by that language's default voice. Mixed-language text is split by language and each part is spoken with its own language's voice and model pack — a selected voice only covers its own language, other languages fall back to their Auto defaults. Languages without a voice (e.g. Korean, German, Russian, Arabic, Indonesian, Vietnamese) are NOT spoken at all: write such content in English text instead of calling speak for it. Delivery: the audio is staged for the current surface to play (web voice bar / local panel; on Telegram the gateway sends it as voice message(s) — those cannot be interrupted once sent, so keep Telegram utterances short). Speaking never raises an approval card (policy senses-speak-no-card). The bot's voice profile carries preferences only (backend/voice/speed/tone defaults); optional speaker/voice/speed/tone override this utterance only (voiceScope=task extends it to the current task); overrides never modify the voice profile.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", minLength: 1 },
          speaker: { type: "number" },
          voice: { type: "string", description: "Curated voice name (e.g. zf_001), a pack:sid ref (e.g. v10:37), or \"auto\"; overrides the profile voice for this utterance." },
          speed: { type: "number", minimum: 0.5, maximum: 2 },
          tone: { type: "string", enum: [...SPEAK_TONES] },
          voiceScope: { type: "string", enum: ["utterance", "task"] },
        },
        required: ["text"],
      },
      source: "builtin",
      riskClass: "external",
      approvalClass: "none",
      effectOf: () => ({ kind: "sense-speak", target: "voice", irreversible: false }),
      usesModel: false,
    },
    speak,
  );

  const speakStop: ToolExecutor = async (args, ctx) => {
    rejectUnknown88(args as Record<string, unknown>, [], "speak_stop"); /* loop88 */
    const botKey = botKeyOf(ctx);
    const hit = deps.utterances.interrupt(botKey);
    deps.log.append(ctx.sessionId, EventTypes.SensesSpeak, { tool: "speak_stop", interrupted: hit }, ctx.actor);
    return {
      text: hit
        ? "speak_stop: interrupt signal sent — the current utterance stops at the next sentence boundary and its remaining sentences are dropped (no auto-resume)."
        : "speak_stop: nothing is currently speaking for this bot, so there was nothing to interrupt.",
      details: { interrupted: hit },
    };
  };
  registry.register(
    {
      name: "speak_stop",
      description:
        "Interrupt the bot's current utterance (explicit stop signal): synthesis stops at the next sentence boundary, unsaid sentences are dropped, and speaking does not auto-resume.",
      parameters: { type: "object", properties: {} },
      source: "builtin",
      riskClass: "external",
      approvalClass: "none",
      effectOf: () => ({ kind: "sense-speak", target: "voice", irreversible: false }),
      usesModel: false,
    },
    speakStop,
  );
}
