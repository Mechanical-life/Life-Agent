// 云端语音转写引擎（语音输入批，2026-11-22）：听写引擎缝
// （runtime/dictation.ts）的第二形态——OpenAI 兼容转写端点
// （Whisper API 形态：POST {baseUrl}/audio/transcriptions，
// multipart 上传）。与本机 whisper.cpp 的分工：
//   - whisper.cpp：离线、零出门，只认 16k WAV（服务层 ffmpeg
//     归一），是自托管形态的缺省耳朵；
//   - 本引擎：直收原始格式（acceptsOriginalFormat，ogg/mp3/
//     wav/m4a…端点自解码），不需要 ffmpeg，是托管形态可用的
//     耳朵。选哪个由装配 env 决定（AF_STT_ENGINE，server-main），
//     引擎缝之上（DictationService/预处理/听写面）无感知。
// 纪律与本机引擎同口径：就绪探测纯配置检查（不起网络、不发
// 请求），未配齐如实报成因；key 只进 Authorization 头，不落
// 日志、不落事件、不进错误消息；超时/端点错误一律映射成
// DictationError 如实上抛，绝不返回空文本冒充成功。

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import {
  DictationError,
  sanitizeLanguage,
  type EngineReadiness,
  type TranscriptionEngine,
  type TranscriptionResult,
  type TranscriptionSegment,
} from "./dictation.js";
import { fileExtension as extOf } from "./file-extension.js";

export interface OpenAiTranscriptionConfig {
  /** 端点根（env AF_STT_BASE_URL），如 https://api.openai.com/v1；转写路径在其后拼 /audio/transcriptions。 */
  baseUrl?: string;
  /** 端点密钥（env AF_STT_API_KEY）；只进 Authorization 头。 */
  apiKey?: string;
  /** 转写模型名（env AF_STT_MODEL），缺省 "whisper-1"。 */
  model?: string;
  /** 单次转写超时（env AF_STT_TIMEOUT_MS），缺省 120s、硬顶 600s。 */
  timeoutMs?: number;
  /** 测试注入口；缺省全局 fetch。 */
  fetchImpl?: typeof fetch;
}

export const STT_CLOUD_DEFAULT_TIMEOUT_MS = 120_000;
export const STT_CLOUD_MAX_TIMEOUT_MS = 600_000;
export const STT_CLOUD_DEFAULT_MODEL = "whisper-1";

const MIME_BY_EXT: Record<string, string> = {
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".aac": "audio/aac",
  ".webm": "audio/webm",
};

/** 端点错误体摘录：只取前 300 字（端点回的错误不含我方 key，摘录安全）。 */
function bodyExcerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim().slice(0, 300);
  return flat ? `: ${flat}` : "";
}

export class OpenAiTranscriptionEngine implements TranscriptionEngine {
  readonly id = "openai-transcription";
  readonly acceptsOriginalFormat = true;
  private readonly baseUrl: string | undefined;
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: OpenAiTranscriptionConfig = {}) {
    this.baseUrl = config.baseUrl?.trim().replace(/\/+$/, "") || undefined;
    this.apiKey = config.apiKey?.trim() || undefined;
    this.model = config.model?.trim() || STT_CLOUD_DEFAULT_MODEL;
    const requested = config.timeoutMs;
    this.timeoutMs =
      typeof requested === "number" && Number.isFinite(requested) && requested > 0
        ? Math.min(STT_CLOUD_MAX_TIMEOUT_MS, Math.floor(requested))
        : STT_CLOUD_DEFAULT_TIMEOUT_MS;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  readiness(): EngineReadiness {
    const problems: string[] = [];
    if (!this.baseUrl) problems.push("base URL not configured (set AF_STT_BASE_URL)");
    if (!this.apiKey) problems.push("API key not configured (set AF_STT_API_KEY)");
    let host = "";
    if (this.baseUrl) {
      try {
        host = new URL(this.baseUrl).host;
      } catch {
        problems.push("base URL is not a valid URL (set AF_STT_BASE_URL)");
      }
    }
    return {
      ready: problems.length === 0,
      engine: this.id,
      detail: problems.length
        ? problems.join("; ")
        : `transcription endpoint ${host} configured (model ${this.model})`,
      model: this.model,
    };
  }

  async transcribe(input: { audioPath: string; language?: string }): Promise<TranscriptionResult> {
    const readiness = this.readiness();
    if (!readiness.ready) {
      throw new DictationError("dictation-not-ready", readiness.detail);
    }
    const name = basename(input.audioPath);
    const bytes = readFileSync(input.audioPath);
    const form = new FormData();
    form.append(
      "file",
      new Blob([bytes], { type: MIME_BY_EXT[extOf(name)] ?? "application/octet-stream" }),
      name,
    );
    form.append("model", this.model);
    // verbose_json 才有分段与语种；端点不支持时回的仍是 {text}
    // 形状，解析侧兜底（分段空、语种 null），不因此判失败。
    form.append("response_format", "verbose_json");
    const language = sanitizeLanguage(input.language);
    if (language) form.append("language", language);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/audio/transcriptions`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.apiKey}` },
        body: form,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new DictationError(
          "transcription-timeout",
          `transcription endpoint exceeded the ${this.timeoutMs}ms budget and was aborted`,
        );
      }
      throw new DictationError(
        "transcription-failed",
        `transcription endpoint could not be reached: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
    const raw = await response.text();
    if (!response.ok) {
      throw new DictationError(
        "transcription-failed",
        `transcription endpoint returned HTTP ${response.status}${bodyExcerpt(raw)}`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new DictationError("transcription-failed", "transcription endpoint returned a non-JSON body");
    }
    return parseTranscriptionResponse(parsed);
  }
}

/** Whisper API verbose_json → 缝面结果：分段时间是秒（浮点），换算毫秒；只有 {text} 时分段空、语种 null。 */
export function parseTranscriptionResponse(parsed: unknown): TranscriptionResult {
  const root = (parsed ?? {}) as {
    text?: unknown;
    language?: unknown;
    segments?: unknown;
  };
  const segments: TranscriptionSegment[] = [];
  if (Array.isArray(root.segments)) {
    for (const entry of root.segments as Record<string, unknown>[]) {
      const text = typeof entry?.text === "string" ? entry.text.trim() : "";
      if (!text) continue;
      const startMs = typeof entry?.start === "number" ? Math.round(entry.start * 1000) : 0;
      const endMs = typeof entry?.end === "number" ? Math.round(entry.end * 1000) : startMs;
      segments.push({ startMs, endMs, text });
    }
  }
  const text =
    typeof root.text === "string" && root.text.trim()
      ? root.text.replace(/\s+/g, " ").trim()
      : segments.map((segment) => segment.text).join(" ").replace(/\s+/g, " ").trim();
  return {
    text,
    segments,
    language: typeof root.language === "string" ? root.language : null,
  };
}
