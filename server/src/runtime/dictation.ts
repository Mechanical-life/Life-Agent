// 离线语音听写（T-84 特色批七，P-五07）：五官栏第一项语音能力。
// 深探裁定（t84-feature-pool-deepdive）：子进程 whisper-cli 路线，
// 拒 WASM/原生绑定；风险在分发矩阵不在引擎。本模块三件：
//   - 引擎缝 TranscriptionEngine：只认 16kHz 单声道 WAV 文件入
//     参，出文本＋分段＋语种；就绪探测同步纯文件系统（不起进程、
//     确定性），缺二进制/缺模型如实报成因，绝不假装可用；
//   - WhisperCppEngine：按 whisper-cli 契约拼 argv（无 shell）、
//     超时 SIGTERM→SIGKILL、输出 JSON 解析（offsets 优先、
//     timestamps 兜底）；二进制与模型由部署环境自备（AF_WHISPER_*），
//     框架不下载、不随包分发、不钉摘要（机主本地资产，分发矩阵
//     使摘要钉无从维护——与 yt-dlp 钉摘要的强度差异如实标注）；
//   - DictationService：格式门（WAV 直通、其余音频需 ffmpeg 转
//     16k WAV、未配转换器 415 如实拒绝）＋体积守卫（与暂存面同
//     10MB 口径）＋并发闸（≤2，whisper 是 CPU 重活）＋临时目录
//     每次独立、finally 整删（原音频临时副本用完即删；暂存件本
//     体归 UploadStore 既有 TTL 纪律，本服务不消费不删除）。
// 转写不落事件、不落盘：文本只回调用方（面板回注用户输入框）。
// 语音输入批（2026-11-22）补二件：TG 语音的 .oga 入可转格式集；
// 引擎缝加 acceptsOriginalFormat 能力位——云端转写引擎（dictation
// -cloud.ts，Whisper API 形态）直收原始格式（ogg 等），服务层对
// 这类引擎跳过 ffmpeg 归一与 WAV 魔数门、原样递文件；whisper.cpp
// 引擎不声明此位，行为逐字不变。

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, basename, join } from "node:path";
import { tmpdir } from "node:os";
import { UPLOAD_MAX_BYTES } from "./uploads.js";
import { fileExtension as extOf } from "./file-extension.js";

/* ================= 错误型 ================= */

export type DictationErrorCode =
  | "dictation-not-ready"
  | "audio-too-large"
  | "audio-invalid"
  | "audio-format-unsupported"
  | "dictation-busy"
  | "transcription-timeout"
  | "transcription-failed";

export class DictationError extends Error {
  readonly code: DictationErrorCode;

  constructor(code: DictationErrorCode, message: string) {
    super(message);
    this.name = "DictationError";
    this.code = code;
  }
}

/* ================= 引擎缝 ================= */

export interface TranscriptionSegment {
  startMs: number;
  endMs: number;
  text: string;
}

export interface TranscriptionResult {
  text: string;
  segments: TranscriptionSegment[];
  language: string | null;
}

export interface EngineReadiness {
  ready: boolean;
  /** 引擎标识（如 "whisper.cpp"）。 */
  engine: string;
  /** 就绪/未就绪成因（人话，面板与日志共用）。 */
  detail: string;
  /** 模型文件名（只给名不给全路径）；未配为 null。 */
  model: string | null;
}

export interface TranscriptionEngine {
  readonly id: string;
  /**
   * 直收原始格式（云端转写端点形态）：为 true 时服务层不做
   * ffmpeg 归一、把原始文件（保留原扩展名）递给引擎，引擎自行
   * 上传/解码；缺省 false＝引擎只认 16kHz 单声道 WAV（服务层
   * 保证转换到位）。引擎据此位声明自己的入口形态，不许服务层
   * 猜——两种形态的差异必须显式。
   */
  readonly acceptsOriginalFormat?: boolean;
  readiness(): EngineReadiness;
  /** audioPath 形态由 acceptsOriginalFormat 决定（见上）；文件归调用方清理。 */
  transcribe(input: { audioPath: string; language?: string }): Promise<TranscriptionResult>;
}

/* ================= 子进程纪律（whisper 与 ffmpeg 共用；W2-11 起 speech.ts 的 Kokoro 适配器复用 runProcess/stderrTail，只增导出、行为不变） ================= */

const PROCESS_OUTPUT_CAP = 64 * 1024;
const KILL_GRACE_MS = 3_000;

export interface ProcessOutcome {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError: string | null;
}

export function runProcess(command: string, args: string[], timeoutMs: number): Promise<ProcessOutcome> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let spawnError: string | null = null;
    let graceTimer: NodeJS.Timeout | undefined;
    const finish = (code: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (graceTimer) clearTimeout(graceTimer);
      resolvePromise({ code, stdout, stderr, timedOut, spawnError });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      graceTimer = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (stdout.length < PROCESS_OUTPUT_CAP) stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      if (stderr.length < PROCESS_OUTPUT_CAP) stderr += chunk;
    });
    child.on("error", (error) => {
      spawnError = error.message;
      finish(null);
    });
    child.on("close", (code) => finish(code));
  });
}

export function stderrTail(stderr: string): string {
  const tail = stderr.trim().slice(-500);
  return tail ? `: ${tail}` : "";
}

/** 命令名 → 二进制绝对路径（纯文件系统查找，不起进程；与 aux-video 同纹路）。 */
export function resolveCommandPath(command: string): string | null {
  if (command.includes("/") || command.includes("\\")) {
    return existsSync(command) ? command : null;
  }
  const dirs = [
    ...(process.env.PATH ?? "").split(delimiter).filter(Boolean),
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/opt/homebrew/bin",
  ];
  const candidates = process.platform === "win32" ? [command, `${command}.exe`] : [command];
  for (const dir of dirs) {
    for (const candidate of candidates) {
      const path = join(dir, candidate);
      if (existsSync(path)) return path;
    }
  }
  return null;
}

/** 语言码清洗：只许语种码形状——防请求侧把 "-m" 之类伪装成语言码塞进 argv 当旗标。 */
export function sanitizeLanguage(raw: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (!/^[a-zA-Z]{2,3}([-_][a-zA-Z0-9]{2,8})?$/.test(value)) return undefined;
  return value;
}

/* ================= whisper.cpp 适配器 ================= */

export interface WhisperCppConfig {
  /** 二进制命令名或路径，缺省 "whisper-cli"（env AF_WHISPER_PATH）。 */
  command?: string;
  /** 模型文件路径（env AF_WHISPER_MODEL）；未配即未就绪。 */
  modelPath?: string;
  /** 缺省语言（env AF_WHISPER_LANG）；请求侧语言优先。 */
  language?: string;
  /** VAD 模型路径（env AF_WHISPER_VAD_MODEL）；配了才启用 --vad 抑制静音幻觉。 */
  vadModelPath?: string;
  /** 单次转写超时，缺省 120s、硬顶 600s（env AF_WHISPER_TIMEOUT_MS）。 */
  timeoutMs?: number;
}

export const WHISPER_DEFAULT_TIMEOUT_MS = 120_000;
export const WHISPER_MAX_TIMEOUT_MS = 600_000;
const WHISPER_OUTPUT_JSON_MAX_BYTES = 32 * 1024 * 1024;

export class WhisperCppEngine implements TranscriptionEngine {
  readonly id = "whisper.cpp";
  private readonly command: string;
  private readonly modelPath: string | undefined;
  private readonly language: string | undefined;
  private readonly vadModelPath: string | undefined;
  private readonly timeoutMs: number;

  constructor(config: WhisperCppConfig = {}) {
    this.command = config.command ?? "whisper-cli";
    this.modelPath = config.modelPath;
    this.language = sanitizeLanguage(config.language);
    this.vadModelPath = config.vadModelPath;
    const requested = config.timeoutMs;
    this.timeoutMs =
      typeof requested === "number" && Number.isFinite(requested) && requested > 0
        ? Math.min(WHISPER_MAX_TIMEOUT_MS, Math.floor(requested))
        : WHISPER_DEFAULT_TIMEOUT_MS;
  }

  readiness(): EngineReadiness {
    const problems: string[] = [];
    if (!resolveCommandPath(this.command)) {
      problems.push(`whisper binary not found: ${this.command} (set AF_WHISPER_PATH)`);
    }
    if (!this.modelPath) {
      problems.push("model not configured (set AF_WHISPER_MODEL)");
    } else if (!existsSync(this.modelPath)) {
      problems.push(`model file not found: ${basename(this.modelPath)}`);
    }
    if (this.vadModelPath && !existsSync(this.vadModelPath)) {
      problems.push(`VAD model file not found: ${basename(this.vadModelPath)}`);
    }
    return {
      ready: problems.length === 0,
      engine: this.id,
      detail: problems.length ? problems.join("; ") : "whisper-cli and model are present",
      model: this.modelPath ? basename(this.modelPath) : null,
    };
  }

  async transcribe(input: { audioPath: string; language?: string }): Promise<TranscriptionResult> {
    const readiness = this.readiness();
    if (!readiness.ready) {
      throw new DictationError("dictation-not-ready", readiness.detail);
    }
    // 输出前缀按输入文件派生（同目录多次调用不相撞），且起进程
    // 前先删旧输出——引擎失败没写文件时绝不许读到上一轮的陈旧
    // 结果冒充本轮转写。
    const outPrefix = `${input.audioPath}.whisper-out`;
    const outFile = `${outPrefix}.json`;
    rmSync(outFile, { force: true });
    const args = [
      "-m", this.modelPath!,
      "-f", input.audioPath,
      "-oj",
      "-of", outPrefix,
      "-np",
    ];
    const language = sanitizeLanguage(input.language) ?? this.language;
    if (language) args.push("-l", language);
    if (this.vadModelPath) args.push("--vad", "-vm", this.vadModelPath);
    const outcome = await runProcess(resolveCommandPath(this.command)!, args, this.timeoutMs);
    if (outcome.timedOut) {
      throw new DictationError(
        "transcription-timeout",
        `whisper-cli exceeded the ${this.timeoutMs}ms budget and was killed`,
      );
    }
    if (outcome.spawnError) {
      throw new DictationError("transcription-failed", `whisper-cli could not start: ${outcome.spawnError}`);
    }
    if (outcome.code !== 0) {
      throw new DictationError(
        "transcription-failed",
        `whisper-cli exited with code ${outcome.code ?? "unknown"}${stderrTail(outcome.stderr)}`,
      );
    }
    if (!existsSync(outFile)) {
      throw new DictationError("transcription-failed", "whisper-cli produced no output file");
    }
    let parsed: unknown;
    try {
      const raw = readFileSync(outFile, "utf8");
      if (raw.length > WHISPER_OUTPUT_JSON_MAX_BYTES) {
        throw new Error(`output exceeds the ${WHISPER_OUTPUT_JSON_MAX_BYTES} byte cap`);
      }
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new DictationError(
        "transcription-failed",
        `whisper-cli output could not be parsed (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    return parseWhisperOutput(parsed);
  }
}

/** "00:01:02,500" → 毫秒；形状不符回 null。 */
function parseWhisperTimestamp(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const match = raw.match(/^(\d+):(\d{2}):(\d{2})[,.](\d{3})$/);
  if (!match) return null;
  return (
    Number(match[1]) * 3_600_000 + Number(match[2]) * 60_000 + Number(match[3]) * 1_000 + Number(match[4])
  );
}

/** whisper-cli -oj 输出 → 缝面结果：offsets（毫秒）优先、timestamps 兜底；全文顺序拼接折叠空白。 */
export function parseWhisperOutput(parsed: unknown): TranscriptionResult {
  const root = (parsed ?? {}) as {
    result?: { language?: unknown };
    transcription?: unknown;
  };
  const language = typeof root.result?.language === "string" ? root.result.language : null;
  const segments: TranscriptionSegment[] = [];
  if (Array.isArray(root.transcription)) {
    for (const entry of root.transcription as Record<string, unknown>[]) {
      const text = typeof entry?.text === "string" ? entry.text : "";
      if (!text.trim()) continue;
      const offsets = (entry?.offsets ?? {}) as { from?: unknown; to?: unknown };
      const timestamps = (entry?.timestamps ?? {}) as { from?: unknown; to?: unknown };
      const startMs =
        typeof offsets.from === "number" ? offsets.from : (parseWhisperTimestamp(timestamps.from) ?? 0);
      const endMs =
        typeof offsets.to === "number" ? offsets.to : (parseWhisperTimestamp(timestamps.to) ?? startMs);
      segments.push({ startMs, endMs, text: text.trim() });
    }
  }
  const text = segments.map((segment) => segment.text).join(" ").replace(/\s+/g, " ").trim();
  return { text, segments, language };
}

/* ================= 听写服务 ================= */

/** 无需转换直通引擎的格式（引擎只认 WAV）。 */
export const DICTATION_WAV_EXT = ".wav";
/** 需转换器归一到 16kHz 单声道 WAV 的格式（浏览器录音与常见音频文件；.oga 是 TG 语音的 OGG Opus 落盘名）。 */
export const DICTATION_CONVERTIBLE_EXTS = new Set([".mp3", ".ogg", ".oga", ".flac", ".m4a", ".aac", ".webm", ".opus"]);

export const DICTATION_MAX_CONCURRENT = 2;
export const DICTATION_CONVERT_TIMEOUT_MS = 60_000;

export function isWavBytes(bytes: Buffer): boolean {
  return (
    bytes.length >= 12 &&
    bytes.toString("latin1", 0, 4) === "RIFF" &&
    bytes.toString("latin1", 8, 12) === "WAVE"
  );
}


/* loopcont32: silence guard. Whisper hallucinates ("you") on pure
   silence; near-silent WAV must return empty text without calling
   the engine. Energy VAD on PCM/float WAV samples: peak and RMS
   both below threshold = no speech. Unparseable/non-WAV returns
   null (unknown — engine decides, never block real audio). */
export function wavSilence32(bytes: Buffer): boolean | null {
  if (!isWavBytes(bytes) || bytes.length < 44) return null;
  let fmt: { audioFormat: number; channels: number; bits: number } | null = null;
  let dataOff = -1; let dataLen = 0;
  let off = 12;
  while (off + 8 <= bytes.length) {
    const id = bytes.toString("latin1", off, off + 4);
    const size = bytes.readUInt32LE(off + 4);
    if (id === "fmt " && size >= 16 && off + 8 + 16 <= bytes.length) {
      fmt = {
        audioFormat: bytes.readUInt16LE(off + 8),
        channels: Math.max(1, bytes.readUInt16LE(off + 10)),
        bits: bytes.readUInt16LE(off + 22),
      };
    } else if (id === "data") {
      dataOff = off + 8;
      dataLen = Math.min(size, bytes.length - dataOff);
      break;
    }
    off += 8 + size + (size % 2);
  }
  if (!fmt || dataOff < 0 || dataLen <= 0) return null;
  const bytesPerSample = Math.floor(fmt.bits / 8);
  if (bytesPerSample <= 0 || bytesPerSample > 8) return null;
  const frame = bytesPerSample * fmt.channels;
  const frames = Math.floor(dataLen / frame);
  if (frames <= 0) return true;
  const step = Math.max(1, Math.floor(frames / 200000));
  let peak = 0; let sumSq = 0; let n = 0;
  for (let i = 0; i < frames; i += step) {
    const pos = dataOff + i * frame;
    let v = 0;
    if (fmt.audioFormat === 3 && fmt.bits === 32) v = bytes.readFloatLE(pos);
    else if (fmt.bits === 16) v = bytes.readInt16LE(pos) / 32768;
    else if (fmt.bits === 8) v = (bytes[pos]! - 128) / 128;
    else if (fmt.bits === 24) {
      const raw = bytes[pos]! | (bytes[pos + 1]! << 8) | (bytes[pos + 2]! << 16);
      v = (raw & 0x800000 ? raw - 0x1000000 : raw) / 8388608;
    } else if (fmt.bits === 32) v = bytes.readInt32LE(pos) / 2147483648;
    else return null;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sumSq += v * v; n++;
  }
  if (!n) return true;
  const rms = Math.sqrt(sumSq / n);
  return peak < 0.01 && rms < 0.002;
}

export interface DictationServiceDeps {
  engine: TranscriptionEngine;
  /** ffmpeg 命令名或路径（env AF_FFMPEG_PATH）；未配时非 WAV 输入如实 415。 */
  ffmpegPath?: string;
  /** 临时目录根，缺省 os.tmpdir()（测试注入口）。 */
  tmpRoot?: string;
  maxConcurrent?: number;
  convertTimeoutMs?: number;
}

export class DictationService {
  private readonly engine: TranscriptionEngine;
  private readonly ffmpegPath: string | undefined;
  private readonly tmpRoot: string;
  private readonly maxConcurrent: number;
  private readonly convertTimeoutMs: number;
  private active = 0;

  constructor(deps: DictationServiceDeps) {
    this.engine = deps.engine;
    this.ffmpegPath = deps.ffmpegPath;
    this.tmpRoot = deps.tmpRoot ?? tmpdir();
    this.maxConcurrent = deps.maxConcurrent ?? DICTATION_MAX_CONCURRENT;
    this.convertTimeoutMs = deps.convertTimeoutMs ?? DICTATION_CONVERT_TIMEOUT_MS;
  }

  status(): EngineReadiness {
    return this.engine.readiness();
  }

  async transcribe(input: {
    bytes: Buffer;
    name: string;
    language?: string;
  }): Promise<TranscriptionResult & { engine: string }> {
    if (input.bytes.length > UPLOAD_MAX_BYTES) {
      throw new DictationError(
        "audio-too-large",
        `audio exceeds the ${UPLOAD_MAX_BYTES} byte cap (${input.bytes.length} bytes)`,
      );
    }
    const readiness = this.engine.readiness();
    if (!readiness.ready) {
      throw new DictationError("dictation-not-ready", readiness.detail);
    }
    if (this.active >= this.maxConcurrent) {
      throw new DictationError(
        "dictation-busy",
        `too many transcriptions in flight (cap ${this.maxConcurrent}); try again shortly`,
      );
    }
    const ext = extOf(input.name);
    const isWav = ext === DICTATION_WAV_EXT;
    if (!isWav && !DICTATION_CONVERTIBLE_EXTS.has(ext)) {
      throw new DictationError(
        "audio-format-unsupported",
        `unsupported audio format "${ext || "(no extension)"}"; use WAV or a common audio file`,
      );
    }
    // 直收原始格式的引擎（云端端点）：跳过 WAV 魔数门与 ffmpeg
    // 归一——格式校验由端点自己做，服务层只把关体积/格式集/并发。
    const rawEngine = this.engine.acceptsOriginalFormat === true;
    if (!rawEngine && isWav && !isWavBytes(input.bytes)) {
      throw new DictationError("audio-invalid", "file is named .wav but has no RIFF/WAVE header");
    }
    if (!rawEngine && !isWav && !this.ffmpegPath) {
      throw new DictationError(
        "audio-format-unsupported",
        `format "${ext}" needs a converter to reach 16kHz WAV; none is configured (set AF_FFMPEG_PATH) — WAV input works without one`,
      );
    }
    this.active++;
    const dir = mkdtempSync(join(this.tmpRoot, "af-dictation-"));
    try {
      let audioPath: string;
      if (rawEngine) {
        audioPath = join(dir, `input${ext}`);
        writeFileSync(audioPath, input.bytes);
      } else if (isWav) {
        audioPath = join(dir, "input.wav");
        writeFileSync(audioPath, input.bytes);
      } else {
        const rawPath = join(dir, `input${ext}`);
        writeFileSync(rawPath, input.bytes);
        audioPath = await this.convertToWav(rawPath, join(dir, "converted.wav"));
      }
      /* loopcont32: silence guard on the WAV the engine would
         hear (direct WAV or ffmpeg-converted); raw-format cloud
         engines only get the guard when input itself is WAV. */
      try {
        const wavBytes = !rawEngine || isWav ? readFileSync(audioPath) : null;
        if (wavBytes && wavSilence32(wavBytes) === true) {
          return { text: "", segments: [], language: null, engine: this.engine.id };
        }
      } catch { /* guard failure never blocks transcription */ }
      const result = await this.engine.transcribe({
        audioPath,
        ...(input.language ? { language: input.language } : {}),
      });
      return { ...result, engine: this.engine.id };
    } finally {
      this.active--;
      rmSync(dir, { recursive: true, force: true });
    }
  }

  private async convertToWav(rawPath: string, outPath: string): Promise<string> {
    const ffmpeg = resolveCommandPath(this.ffmpegPath!);
    if (!ffmpeg) {
      throw new DictationError(
        "audio-format-unsupported",
        `configured converter not found: ${this.ffmpegPath} (set AF_FFMPEG_PATH)`,
      );
    }
    const outcome = await runProcess(
      ffmpeg,
      ["-y", "-i", rawPath, "-ar", "16000", "-ac", "1", outPath],
      this.convertTimeoutMs,
    );
    if (outcome.timedOut) {
      throw new DictationError(
        "transcription-timeout",
        `audio conversion exceeded the ${this.convertTimeoutMs}ms budget and was killed`,
      );
    }
    if (outcome.spawnError) {
      throw new DictationError("transcription-failed", `converter could not start: ${outcome.spawnError}`);
    }
    if (outcome.code !== 0 || !existsSync(outPath)) {
      throw new DictationError(
        "audio-invalid",
        `audio could not be decoded as its named format${stderrTail(outcome.stderr)}`,
      );
    }
    return outPath;
  }
}
