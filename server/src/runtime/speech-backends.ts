// 五官·嘴：高级语音后端（五官二期，2026-11-29）。设计正本
// senses-eye-mouth-design-2026-11-28 §3.5／§六 B3／Q5／Q7。
//
// 分层定版：builtin（Kokoro 本地声带）是固有器官、恒免费、永
// 远在；本文件是「更好的嗓子」的接入面，两档共用同一提供方
// 契约（SpeechBackend），与 builtin 共用 speak 工具面与回执格
// 式——换档不换模型侧行为：
// - slot 档：能力槽位 voice 经 FunctionalRouter 指派到某供应
//   商的 TTS 模型（SlotResolution），CloudTtsEngine 按 OpenAI
//   形 /audio/speech 契约调用（response_format=wav），凭据走
//   装配侧 credentialResolver（本模块不接触钥的存储，只在调
//   用当刻拿现值）。槽位未指派＝本档不存在（装配侧不注册），
//   speak 如实回 backend-not-wired，绝不回落 builtin 冒充。
// - plugin 档：拟真/克隆声后端以提供方契约接入——插件声明
//   plugin.<id>.speak 工具（入参 {text, voiceId?, speed?}，回
//   JSON {"audioBase64": "...", "format": "wav"}），装配侧经
//   PluginToolSpeechBackend 适配进注册表。**Q5 定版：克隆/拟
//   真声注册必须带声音授权证明声明 voiceRights（self＝本人声
//   线／licensed＝已授权声线／synthetic＝纯合成音色），缺失或
//   非法值在注册点响亮拒绝**——上架审核（站点侧）查证明原件，
//   框架注册点查声明在位，两道门缺一不可。后端类插件不适用
//   AI 自装免卡（Q7 定版），那是插件安装面的纪律、不在本层。
//
// 计费（B3 定版）：slot/plugin 按字符量折积分算调用方；
// credits = chars × creditsPer1000Chars / 1000。费率是后端声
// 明（slot 档由装配 env 给定、plugin 档由提供方声明），账目
// 经 UtteranceService 的 onBill 回调落 senses/speak-billing 事
// 件（发起方会话＋actor），不经本层直写。builtin 恒免费、不
// 走本层计费。
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  SPEECH_MAX_AUDIO_BYTES,
  SPEECH_MAX_TEXT_CHARS,
  SpeechError,
  isValidWav,
  type SpeechEngine,
} from "./speech.js";
import type { BackendCapabilitySummary } from "./speech-capability.js"; /* D26 */

/** 高级后端提供方契约（slot 与 plugin 共用，utterance 层消费）。 */
export interface SpeechBackend {
  /** 档案 backend 值："slot" | "plugin:<id>"（builtin 不经本契约）。 */
  readonly key: string;
  summary(): BackendCapabilitySummary;
  /** 每千字符积分费率（B3）；summary 与计费共用此声明。 */
  readonly creditsPer1000Chars: number;
  synthesize(input: {
    text: string;
    speaker?: number;
    speed?: number;
    voiceId?: string;
  }): Promise<{ bytes: Buffer; chars: number }>;
}

/** BackendCapabilitySummary 的高级后端缺省能力表（云端形）。 */
export function cloudCapabilitySummary(input: {
  engine: string;
  ready: boolean;
  detail: string;
  creditsPer1000Chars: number;
}): BackendCapabilitySummary {
  return {
    engine: input.engine,
    ready: input.ready,
    detail: input.detail,
    capabilities: {
      // 云端 TTS 的语气多靠 SSML/风格参数，本批契约只走纯文本＋
      // 语速：语气/重音如实报 none（不许拿 builtin 的近似表冒充
      // 云端能力），停顿靠分句物化（utterance 层）＝approximated。
      tone: "none",
      pause: "approximated",
      emphasis: "none",
      speed: "native",
      interruptible: true,
    },
    billing: "per-char",
    creditsPer1000Chars: input.creditsPer1000Chars,
  };
}

/* ================= slot 档：云端 TTS 引擎 ================= */

export interface CloudTtsEngineConfig {
  /** 供应商端点基址（SlotResolution.baseUrl，如 https://api.openai.com/v1）。 */
  baseUrl: string;
  /** TTS 模型 id（SlotResolution.model）。 */
  model: string;
  /** 缺省声线名（请求/档案 voiceId 覆盖之）。 */
  defaultVoice?: string;
  /** 凭据现值解析（装配侧接 credentialResolver，调用当刻取）。 */
  apiKey: () => string | undefined;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * OpenAI 形云端 TTS 引擎（SpeechEngine 缝）：POST
 * {baseUrl}/audio/speech {model, input, voice, response_format:
 * "wav", speed}，响应字节即 WAV（经 SpeechService 的结构校验
 * 收口）。声线是名字不是编号：speaker 数值参数在本档无意义、
 * 忽略并在生效值里回 0（回执层据实标注）。
 */
export class CloudTtsEngine implements SpeechEngine {
  readonly id: string;
  private readonly config: CloudTtsEngineConfig;

  constructor(config: CloudTtsEngineConfig) {
    this.config = config;
    this.id = `cloud-tts:${config.model}`;
  }

  readiness(): { ready: boolean; engine: string; detail: string; model: string | null } {
    const problems: string[] = [];
    if (!this.config.baseUrl) problems.push("no baseUrl (voice slot resolution missing)");
    if (!this.config.model) problems.push("no model (voice slot resolution missing)");
    if (!this.config.apiKey()) problems.push("no API key resolved for the voice slot provider");
    return {
      ready: problems.length === 0,
      engine: this.id,
      detail: problems.length ? problems.join("; ") : `cloud TTS ${this.config.model} at ${this.config.baseUrl}`,
      model: this.config.model || null,
    };
  }

  /** 带声线名的直调（slot 后端用）：SpeechEngine 缝无 voiceId
   *  槽位，slot 档按档案声线名选声线必须走这条。 */
  async synthesizeWithVoice(input: {
    text: string;
    voice?: string;
    speed?: number;
    outPath: string;
  }): Promise<{ speaker: number; speed: number }> {
    return this.synthesize({
      text: input.text,
      ...(input.speed !== undefined ? { speed: input.speed } : {}),
      outPath: input.outPath,
      ...(input.voice !== undefined ? { voice: input.voice } : {}),
    });
  }

  async synthesize(input: {
    text: string;
    speaker?: number;
    speed?: number;
    outPath: string;
    voice?: string;
  }): Promise<{ speaker: number; speed: number }> {
    const key = this.config.apiKey();
    if (!key) throw new SpeechError("speech-not-ready", "cloud TTS: no API key resolved for the voice slot provider");
    const speed = input.speed ?? 1;
    const fetchImpl = this.config.fetchImpl ?? fetch;
    let response: Response;
    try {
      response = await fetchImpl(`${this.config.baseUrl.replace(/\/$/, "")}/audio/speech`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: this.config.model,
          input: input.text,
          voice: input.voice ?? this.config.defaultVoice ?? "alloy",
          response_format: "wav",
          speed,
        }),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 120_000),
      });
    } catch (error) {
      throw new SpeechError("synthesis-failed", `cloud TTS request failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!response.ok) {
      throw new SpeechError("synthesis-failed", `cloud TTS endpoint answered HTTP ${response.status}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0) throw new SpeechError("synthesis-failed", "cloud TTS endpoint returned no audio");
    writeFileSync(input.outPath, bytes);
    return { speaker: 0, speed };
  }
}

/* ================= plugin 档：提供方适配 ================= */

export const VOICE_RIGHTS = ["self", "licensed", "synthetic"] as const;
export type VoiceRights = (typeof VOICE_RIGHTS)[number];

export interface PluginSpeechBackendDeclaration {
  pluginId: string;
  /** Q5 定版必需：声音授权证明声明；缺失/非法＝注册响亮拒绝。 */
  voiceRights: VoiceRights;
  /** 提供方声明的每千字符积分费率（B3），须为正数。 */
  creditsPer1000Chars: number;
  /** 工具调用面（装配侧接插件工具执行器）：按名调用并回原始结果文本。 */
  callTool: (name: string, args: Record<string, unknown>) => Promise<{ text: string }>;
  /** 就绪自述（插件启用态等由提供方给）；缺省恒就绪。 */
  ready?: () => { ready: boolean; detail: string };
}

/**
 * 插件语音后端适配：把 plugin.<id>.speak 工具契约（回 JSON
 * {"audioBase64","format":"wav"}）适配成 SpeechBackend。契约
 * 不合（非 JSON／格式非 wav／无音频）一律响亮失败，不许拿坏
 * 字节往合成链里塞。
 */
export class PluginToolSpeechBackend implements SpeechBackend {
  readonly key: string;
  readonly creditsPer1000Chars: number;
  private readonly decl: PluginSpeechBackendDeclaration;

  constructor(decl: PluginSpeechBackendDeclaration) {
    if (!(VOICE_RIGHTS as readonly string[]).includes(decl.voiceRights)) {
      throw new Error(
        `plugin speech backend "${decl.pluginId}" refused: voiceRights declaration is required (Q5 — cloned/realistic voices must declare self|licensed|synthetic voice rights)`,
      );
    }
    if (!(typeof decl.creditsPer1000Chars === "number" && decl.creditsPer1000Chars > 0)) {
      throw new Error(`plugin speech backend "${decl.pluginId}" refused: creditsPer1000Chars must be a positive number (B3)`);
    }
    this.decl = decl;
    this.key = `plugin:${decl.pluginId}`;
    this.creditsPer1000Chars = decl.creditsPer1000Chars;
  }

  summary(): BackendCapabilitySummary {
    const ready = this.decl.ready?.() ?? { ready: true, detail: "plugin speech backend registered" };
    return cloudCapabilitySummary({
      engine: this.key,
      ready: ready.ready,
      // 权利声明随能力摘要同行（Q5 事实面：模型与用户都该看
      // 得见这把嗓子的授权形态，不许只活在注册门里）。
      detail: `${ready.detail} (voice rights: ${this.decl.voiceRights})`,
      creditsPer1000Chars: this.creditsPer1000Chars,
    });
  }

  async synthesize(input: {
    text: string;
    speaker?: number;
    speed?: number;
    voiceId?: string;
  }): Promise<{ bytes: Buffer; chars: number }> {
    const result = await this.decl.callTool(`plugin.${this.decl.pluginId}.speak`, {
      text: input.text,
      ...(input.voiceId ? { voiceId: input.voiceId } : {}),
      ...(input.speed !== undefined ? { speed: input.speed } : {}),
    });
    let parsed: { audioBase64?: unknown; format?: unknown };
    try {
      parsed = JSON.parse(result.text) as { audioBase64?: unknown; format?: unknown };
    } catch {
      throw new SpeechError("synthesis-failed", `plugin speech backend ${this.key} returned a non-JSON result (provider contract: {"audioBase64","format":"wav"})`);
    }
    if (parsed.format !== "wav" || typeof parsed.audioBase64 !== "string" || !parsed.audioBase64) {
      throw new SpeechError("synthesis-failed", `plugin speech backend ${this.key} returned an off-contract result (provider contract: {"audioBase64","format":"wav"})`);
    }
    return { bytes: Buffer.from(parsed.audioBase64, "base64"), chars: input.text.length };
  }
}

/**
 * 懒解析注册表（装配用）：slot 档后端在首次被读时才按当刻的
 * 槽位指派构造（与 vision 槽位逐调用现解析同口径——设置面改
 * 了指派，下一次 speak 即生效、不必重启）；resolve 回
 * undefined（未指派/费率非法）时 get 如实回 undefined，
 * speak 报 backend-not-wired。其余键（plugin 档）走普通 Map
 * 语义，由装配点 set 注册。
 */
export class LazySlotBackendMap extends Map<string, SpeechBackend> {
  constructor(
    private readonly resolveSlot: () => SpeechBackend | undefined,
    private readonly resolvePlugin?: (pluginId: string) => SpeechBackend | undefined,
  ) {
    super();
  }

  override get(key: string): SpeechBackend | undefined {
    if (key === "slot" && !super.has("slot")) {
      const backend = this.resolveSlot();
      if (backend) super.set("slot", backend);
    }
    // plugin 档（C-M01）：逐调用现解析、不缓存——插件装卸/升级
    // 即时生效，陈旧后端对象不许在缓存里续命（与 slot 档「设置
    // 面改了下一次 speak 即生效」同口径）。
    if (key.startsWith("plugin:") && this.resolvePlugin) {
      return this.resolvePlugin(key.slice("plugin:".length)) ?? super.get(key);
    }
    return super.get(key);
  }

  override has(key: string): boolean {
    return this.get(key) !== undefined;
  }
}

/* ================= slot 档：SpeechBackend 适配 ================= */

/**
 * slot 档后端：包 CloudTtsEngine，自带与 SpeechService 同口径
 * 的三道门（文本空/NUL/超长）＋并发闸（2）＋临时文件纪律＋
 * WAV/体积校验。为什么不经 SpeechService：其 SpeechEngine 缝
 * 无 voiceId 槽位，slot 档必须按档案声线名选声线；门与校验
 * 在此逐条对齐 SpeechService，不许比 builtin 路更松。
 */
export class SlotSpeechBackend implements SpeechBackend {
  readonly key = "slot";
  readonly creditsPer1000Chars: number;
  private active = 0;

  constructor(
    private readonly engine: CloudTtsEngine,
    options: { creditsPer1000Chars: number },
  ) {
    this.creditsPer1000Chars = options.creditsPer1000Chars;
  }

  summary(): BackendCapabilitySummary {
    const status = this.engine.readiness();
    return cloudCapabilitySummary({
      engine: status.engine,
      ready: status.ready,
      detail: status.detail,
      creditsPer1000Chars: this.creditsPer1000Chars,
    });
  }

  async synthesize(input: {
    text: string;
    speaker?: number;
    speed?: number;
    voiceId?: string;
  }): Promise<{ bytes: Buffer; chars: number }> {
    const text = input.text;
    if (!text.trim()) throw new SpeechError("speech-text-empty", "text is empty");
    if (text.includes("\u0000")) throw new SpeechError("speech-invalid", "text contains NUL characters");
    if (text.length > SPEECH_MAX_TEXT_CHARS) {
      throw new SpeechError("speech-text-too-long", `text is ${text.length} characters; the limit is ${SPEECH_MAX_TEXT_CHARS}`);
    }
    if (this.active >= 2) throw new SpeechError("speech-busy", "cloud TTS is busy with 2 concurrent syntheses; retry shortly");
    this.active += 1;
    const dir = mkdtempSync(join(tmpdir(), "bw-slot-tts-"));
    try {
      const outPath = join(dir, "speech.wav");
      await this.engine.synthesizeWithVoice({
        text,
        ...(input.voiceId ? { voice: input.voiceId } : {}),
        ...(input.speed !== undefined ? { speed: input.speed } : {}),
        outPath,
      });
      const size = statSync(outPath).size;
      if (size > SPEECH_MAX_AUDIO_BYTES) {
        throw new SpeechError("synthesis-failed", `cloud TTS produced ${size} bytes of audio; the cap is ${SPEECH_MAX_AUDIO_BYTES}`);
      }
      const bytes = readFileSync(outPath);
      if (!isValidWav(bytes)) throw new SpeechError("synthesis-failed", "cloud TTS output is not a valid WAV file");
      return { bytes, chars: text.length };
    } finally {
      this.active -= 1;
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
