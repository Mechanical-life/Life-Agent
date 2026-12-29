// 离线本地 TTS 播报（T-84 第二波 W2-11，P-五17）：五官栏语音
// 能力的「说」，与批七离线听写（P-五07，耳）成对。形态逐面同
// 构于 dictation.ts：
//   - 引擎缝 SpeechEngine：只认文本入、WAV 文件出（outPath 恒
//     由服务层在其自有临时目录内派生，引擎只写不删）；就绪探
//     测同步纯文件系统（不起进程、确定性），缺二进制/缺模型
//     组文件如实报成因，绝不假装可用；
//   - KokoroEngine：按 sherpa-onnx-offline-tts 的 Kokoro 契约
//     拼 argv（--kokoro-* 旗标＋--sid/--speed＋
//     --output-filename＋文本末位位置参数，无 shell），进程纪
//     律复用 dictation 的 runProcess（超时 SIGTERM→SIGKILL、
//     输出文件起进程前先删防陈旧结果）；二进制与模型（Kokoro
//     -82M 权重，Apache-2.0；sherpa-onnx 运行时，Apache-2.0）
//     由部署环境自备（AF_KOKORO_*），框架不下载、不随包分
//     发、不钉摘要（机主本地资产，与听写同一 provision 口
//     径）；
//   - SpeechService：文本门（空/NUL/超长）＋参数门（speaker
//     语法、speed 区间）＋并发闸（≤2，Kokoro 是 CPU 活）＋
//     临时目录每次独立、finally 整删＋输出 stat 先行（大小闸
//     前置）＋WAV 结构校验（chunk 步进）。
// 播报不落盘、不落事件：音频只以响应体回请求方本机面板（输
// 出法性质的本地动作，与听写「转写不落事件」同裁定，见设计
// §七推演 5）；全程本机、无出门通道，不经 W2-10 出门护栏
// （设计 §七推演 3 的边界）。
// 本批只做接线与引擎缝：真引擎质量验收归 V-01。

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { resolveCommandPath, runProcess, stderrTail } from "./dictation.js";

/* ================= 错误型 ================= */

export type SpeechErrorCode =
  | "speech-not-ready"
  | "speech-text-empty"
  | "speech-text-too-long"
  | "speech-invalid"
  | "speech-busy"
  | "synthesis-timeout"
  | "synthesis-failed";

export class SpeechError extends Error {
  readonly code: SpeechErrorCode;

  constructor(code: SpeechErrorCode, message: string) {
    super(message);
    this.name = "SpeechError";
    this.code = code;
  }
}

/* ================= 引擎缝 ================= */

export interface SpeechReadiness {
  ready: boolean;
  /** 引擎标识（如 "kokoro"）。 */
  engine: string;
  /** 就绪/未就绪成因（人话，面板与日志共用）。 */
  detail: string;
  /** 模型文件名（只给名不给全路径）；未配为 null。 */
  model: string | null;
}

export interface SpeechEngine {
  readonly id: string;
  readiness(): SpeechReadiness;
  /**
   * 把 text 合成为 WAV 写到 outPath（恒由服务层在其自有临时
   * 目录内派生；引擎只写该路径、不删任何文件——起进程前删旧
   * 输出防陈旧结果的那一删也由引擎对 outPath 本人做，与听写
   * 适配器删自派生输出同义）。speaker/speed 缺省由引擎配置
   * 定，回执给生效值。
   */
  synthesize(input: {
    text: string;
    speaker?: number;
    speed?: number;
    /** 段语言码（sherpa --kokoro-lang 取值，如 ja/pt-br）；英/中段不传（lexicon 路径）。 */
    lang?: string;
    outPath: string;
  }): Promise<{ speaker: number; speed: number }>;
}

/* ================= 上限常量（与听写同对数值处逐项注明） ================= */

/** 单次播报文本上限（字符）：Kokoro 24kHz/16bit 单声道、中文约 5–6 字符/秒 → 最长约 400 秒音频 ≈ 19MB，32MB 输出闸留足余量。 */
export const SPEECH_MAX_TEXT_CHARS = 2000;
/** 合成音频字节上限：stat 先行、超限不读进内存。 */
export const SPEECH_MAX_AUDIO_BYTES = 32 * 1024 * 1024;
/** 并发闸：与听写同为 2（双闸独立、不做跨引擎背压，见设计 §七推演 4）。 */
export const SPEECH_MAX_CONCURRENT = 2;
export const SPEECH_MIN_SPEED = 0.5;
export const SPEECH_MAX_SPEED = 2.0;
/** speaker 只做语法校验的上限：sid 合法性随模型版本（v1_0 0–53、v1_1 0–102），框架不内置 sid 表、越界归引擎裁决。 */
export const SPEECH_MAX_SPEAKER = 999;

export const KOKORO_DEFAULT_TIMEOUT_MS = 120_000;
export const KOKORO_MAX_TIMEOUT_MS = 600_000;

/* ================= WAV 结构校验 ================= */

/**
 * 合成产物的结构校验（比 12 字节魔数多走一步）：RIFF/WAVE 魔
 * 数＋chunk 步进（每 chunk 长度不越文件界）＋fmt 与 data 两
 * chunk 齐备。不做采样率/位深白名单（引擎实现细节，结构合法
 * 即放行；解码质量归 V-01）。
 */
export function isValidWav(bytes: Buffer): boolean {
  if (bytes.length < 44) return false;
  if (bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WAVE") {
    return false;
  }
  let offset = 12;
  let hasFmt = false;
  let hasData = false;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("latin1", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    if (offset + 8 + size > bytes.length) return false;
    if (id === "fmt ") hasFmt = true;
    if (id === "data") {
      // 空 data chunk 结构合法但无声：引擎静默失败不得以 200
      // 无声 WAV 蒙混（收尾复核 DS P2 采纳）。
      hasData = size > 0;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  return hasFmt && hasData;
}

/* ================= Kokoro 适配器（sherpa-onnx-offline-tts） ================= */

export interface KokoroConfig {
  /** 二进制命令名或路径，缺省 "sherpa-onnx-offline-tts"（env AF_KOKORO_PATH）。 */
  command?: string;
  /** 模型目录（env AF_KOKORO_MODEL_DIR）：派生 model.onnx/voices.bin/tokens.txt、espeak-ng-data（在场则用）、lexicon-*.txt（排序合并）。 */
  modelDir?: string;
  /** 模型文件路径（env AF_KOKORO_MODEL），覆盖目录派生。 */
  modelPath?: string;
  /** 声线文件路径（env AF_KOKORO_VOICES），覆盖目录派生。 */
  voicesPath?: string;
  /** token 文件路径（env AF_KOKORO_TOKENS），覆盖目录派生。 */
  tokensPath?: string;
  /** espeak-ng-data 目录（env AF_KOKORO_DATA_DIR），覆盖目录派生。 */
  dataDir?: string;
  /** 词典文件（env AF_KOKORO_LEXICON 逗号分隔），覆盖目录派生；配了每件必须在场。 */
  lexiconPaths?: string[];
  /** 规则 FST（env AF_KOKORO_RULE_FSTS 逗号分隔）；配了每件必须在场。 */
  ruleFsts?: string[];
  /** 缺省声线 sid（env AF_KOKORO_SID）；请求侧优先。 */
  defaultSpeaker?: number;
  /** 单次合成超时，缺省 120s、硬顶 600s（env AF_KOKORO_TIMEOUT_MS，与听写同一对数值）。 */
  timeoutMs?: number;
  /**
   * sherpa 推理线程数（env AF_KOKORO_NUM_THREADS）。T-233 实测
   * （生产机 4 核、负载 0.5）：缺省单线程下 15 字短句冷启合成
   * 约 18s、35 字约 51s；2 线程同等总 CPU 下墙钟降约三分之一
   * （33s），4 线程只再快一点点却多烧近四成 CPU——故缺省 2、
   * 合法域 1..8，越界/未配一律落 2。
   */
  numThreads?: number;
}

/** T-233：sherpa --num-threads 缺省值与合法域（实测依据见 KokoroConfig.numThreads）。 */
export const KOKORO_DEFAULT_NUM_THREADS = 2;
export const KOKORO_MAX_NUM_THREADS = 8;

export class KokoroEngine implements SpeechEngine {
  readonly id = "kokoro";
  private readonly command: string;
  private readonly modelPath: string | undefined;
  private readonly voicesPath: string | undefined;
  private readonly tokensPath: string | undefined;
  private readonly dataDir: string | undefined;
  private readonly lexiconPaths: string[];
  private readonly ruleFsts: string[];
  private readonly defaultSpeaker: number;
  private readonly timeoutMs: number;
  private readonly numThreads: number;

  constructor(config: KokoroConfig = {}) {
    this.command = config.command ?? "sherpa-onnx-offline-tts";
    const dir = config.modelDir;
    this.modelPath = config.modelPath ?? (dir ? join(dir, "model.onnx") : undefined);
    this.voicesPath = config.voicesPath ?? (dir ? join(dir, "voices.bin") : undefined);
    this.tokensPath = config.tokensPath ?? (dir ? join(dir, "tokens.txt") : undefined);
    this.dataDir = config.dataDir ?? (dir ? join(dir, "espeak-ng-data") : undefined);
    this.lexiconPaths = config.lexiconPaths ?? (dir ? deriveLexiconPaths(dir) : []);
    this.ruleFsts = config.ruleFsts ?? [];
    const speaker = config.defaultSpeaker;
    this.defaultSpeaker =
      typeof speaker === "number" && Number.isInteger(speaker) && speaker >= 0 && speaker <= SPEECH_MAX_SPEAKER
        ? speaker
        : 0;
    const requested = config.timeoutMs;
    this.timeoutMs =
      typeof requested === "number" && Number.isFinite(requested) && requested > 0
        ? Math.min(KOKORO_MAX_TIMEOUT_MS, Math.floor(requested))
        : KOKORO_DEFAULT_TIMEOUT_MS;
    const threads = config.numThreads;
    this.numThreads =
      typeof threads === "number" && Number.isInteger(threads) && threads >= 1 && threads <= KOKORO_MAX_NUM_THREADS
        ? threads
        : KOKORO_DEFAULT_NUM_THREADS;
  }

  readiness(): SpeechReadiness {
    const problems: string[] = [];
    if (!resolveCommandPath(this.command)) {
      problems.push(`kokoro binary not found: ${this.command} (set AF_KOKORO_PATH)`);
    }
    if (!this.modelPath) {
      problems.push("model not configured (set AF_KOKORO_MODEL_DIR or AF_KOKORO_MODEL)");
    } else if (!existsSync(this.modelPath)) {
      problems.push(`model file not found: ${basename(this.modelPath)}`);
    }
    if (!this.voicesPath) {
      problems.push("voices not configured (set AF_KOKORO_MODEL_DIR or AF_KOKORO_VOICES)");
    } else if (!existsSync(this.voicesPath)) {
      problems.push(`voices file not found: ${basename(this.voicesPath)}`);
    }
    if (!this.tokensPath) {
      problems.push("tokens not configured (set AF_KOKORO_MODEL_DIR or AF_KOKORO_TOKENS)");
    } else if (!existsSync(this.tokensPath)) {
      problems.push(`tokens file not found: ${basename(this.tokensPath)}`);
    }
    if (this.dataDir && !existsSync(this.dataDir)) {
      problems.push(`espeak data dir not found: ${basename(this.dataDir)}`);
    }
    for (const lexicon of this.lexiconPaths) {
      if (!existsSync(lexicon)) problems.push(`lexicon file not found: ${basename(lexicon)}`);
    }
    for (const fst of this.ruleFsts) {
      if (!existsSync(fst)) problems.push(`rule fst file not found: ${basename(fst)}`);
    }
    return {
      ready: problems.length === 0,
      engine: this.id,
      detail: problems.length ? problems.join("; ") : "sherpa-onnx-offline-tts and kokoro model files are present",
      model: this.modelPath ? basename(this.modelPath) : null,
    };
  }

  async synthesize(input: {
    text: string;
    speaker?: number;
    speed?: number;
    lang?: string;
    outPath: string;
  }): Promise<{ speaker: number; speed: number }> {
    const readiness = this.readiness();
    if (!readiness.ready) {
      throw new SpeechError("speech-not-ready", readiness.detail);
    }
    // lang 是要进 argv 的值：只许 sherpa 语言码形态（ja/es/fr/
    // hi/it/pt-br），其余响亮拒绝，不许把任意串拼进命令行。
    if (input.lang !== undefined && !/^[a-z]{2}(-[a-z]{2})?$/.test(input.lang)) {
      throw new SpeechError("speech-invalid", `kokoro lang must look like "ja" or "pt-br", got "${input.lang}"`);
    }
    const speaker = input.speaker ?? this.defaultSpeaker;
    const speed = input.speed ?? 1;
    // 输出路径由服务层派生且每次独立，起进程前仍先删旧文件：
    // 引擎失败没写文件时绝不许读到任何陈旧 WAV 冒充本轮合成
    // （听写批陈旧输出实锤的同钉）。
    rmSync(input.outPath, { force: true });
    const args = [
      `--kokoro-model=${this.modelPath!}`,
      `--kokoro-voices=${this.voicesPath!}`,
      `--kokoro-tokens=${this.tokensPath!}`,
    ];
    if (this.dataDir) args.push(`--kokoro-data-dir=${this.dataDir}`);
    if (this.lexiconPaths.length) args.push(`--kokoro-lexicon=${this.lexiconPaths.join(",")}`);
    if (this.ruleFsts.length) args.push(`--tts-rule-fsts=${this.ruleFsts.join(",")}`);
    // 语言码在 lexicon 之上按段附加（精选批实测配方：lexicon
    // 常驻必传，--kokoro-lang 单独用必报 No lexicon available）。
    if (input.lang) args.push(`--kokoro-lang=${input.lang}`);
    args.push(`--num-threads=${this.numThreads}`);
    args.push(`--sid=${speaker}`, `--speed=${speed}`, `--output-filename=${input.outPath}`);
    // 文本是唯一位置参数（sherpa 契约，无 stdin/文件入参）：
    // 以 "-" 开头时前置一个空格——argv 元素以空格开头，任何
    // 参数解析器都不会视作旗标；前导空白被分句天然吞掉，无
    // 可闻差异。变换只在适配器内部，缝面文本逐字不变。
    args.push(input.text.startsWith("-") ? ` ${input.text}` : input.text);
    const outcome = await runProcess(resolveCommandPath(this.command)!, args, this.timeoutMs);
    if (outcome.timedOut) {
      throw new SpeechError(
        "synthesis-timeout",
        `sherpa-onnx-offline-tts exceeded the ${this.timeoutMs}ms budget and was killed`,
      );
    }
    if (outcome.spawnError) {
      throw new SpeechError("synthesis-failed", `sherpa-onnx-offline-tts could not start: ${outcome.spawnError}`);
    }
    if (outcome.code !== 0) {
      throw new SpeechError(
        "synthesis-failed",
        `sherpa-onnx-offline-tts exited with code ${outcome.code ?? "unknown"}${stderrTail(outcome.stderr)}`,
      );
    }
    if (!existsSync(input.outPath)) {
      throw new SpeechError("synthesis-failed", "sherpa-onnx-offline-tts produced no output file");
    }
    return { speaker, speed };
  }
}

/** 模型目录 → lexicon-*.txt 按文件名排序的路径列；目录不在场回空列（readiness 会以模型组文件缺失报成因）。 */
function deriveLexiconPaths(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((name) => /^lexicon-.*\.txt$/.test(name))
      .sort()
      .map((name) => join(dir, name));
  } catch {
    return [];
  }
}

/* ================= 播报服务 ================= */

export interface SpeechServiceDeps {
  /** 主包引擎（缺省路由落点；双包形态下即 v11 包）。 */
  engine: SpeechEngine;
  /**
   * 声线包映射（语音实现批，2026-11-30）：pack id → 该包引擎。
   * sid 是包内命名空间，跨包合成必须经此按（包, sid）路由；
   * 主包不在映射里时以 engine 补入。缺省＝只有主包。
   */
  packs?: ReadonlyMap<string, SpeechEngine>;
  /** 主包 id（缺省 "v11"）。 */
  primaryPack?: string;
  /** 临时目录根，缺省 os.tmpdir()（测试注入口）。 */
  tmpRoot?: string;
  maxConcurrent?: number;
}

export interface SpeechResult {
  bytes: Buffer;
  engine: string;
  /** 实际合成所用声线包 id（双包路由回执；高级后端合成的合成结果缺席）。 */
  pack?: string;
  speaker: number;
  speed: number;
  chars: number;
}

/** 逐包就绪态（目录面/状态面共用）。 */
export interface SpeechPackStatus extends SpeechReadiness {
  pack: string;
}

export class SpeechService {
  private readonly engines = new Map<string, SpeechEngine>();
  private readonly primaryPack: string;
  private readonly tmpRoot: string;
  private readonly maxConcurrent: number;
  private active = 0;

  constructor(deps: SpeechServiceDeps) {
    this.primaryPack = deps.primaryPack ?? "v11";
    if (deps.packs) {
      for (const [pack, engine] of deps.packs) this.engines.set(pack, engine);
    }
    if (!this.engines.has(this.primaryPack)) this.engines.set(this.primaryPack, deps.engine);
    this.tmpRoot = deps.tmpRoot ?? tmpdir();
    this.maxConcurrent = deps.maxConcurrent ?? SPEECH_MAX_CONCURRENT;
  }

  /** 主包引擎（deps.engine 本人；包路由内部用）。 */
  private get primaryEngine(): SpeechEngine {
    return this.engines.get(this.primaryPack)!;
  }

  /** 主包就绪态（状态面旧口径：恒报主包）。 */
  status(): SpeechReadiness {
    return this.primaryEngine.readiness();
  }

  /** 某包是否已装配（引擎在册；就绪与否另看 packStatus）。 */
  hasPack(pack: string): boolean {
    return this.engines.has(pack);
  }

  /** 某包就绪态；未装配回 undefined。 */
  packStatus(pack: string): SpeechPackStatus | undefined {
    const engine = this.engines.get(pack);
    return engine ? { pack, ...engine.readiness() } : undefined;
  }

  /** 全部已装配包的就绪态（主包在前）。 */
  packStatuses(): SpeechPackStatus[] {
    const out: SpeechPackStatus[] = [];
    for (const [pack, engine] of this.engines) out.push({ pack, ...engine.readiness() });
    return out.sort((a, b) => (a.pack === this.primaryPack ? -1 : b.pack === this.primaryPack ? 1 : a.pack.localeCompare(b.pack)));
  }

  async synthesize(input: { text?: unknown; speaker?: unknown; speed?: unknown; pack?: unknown; lang?: unknown }): Promise<SpeechResult> {
    const text = typeof input.text === "string" ? input.text.trim() : "";
    if (!text) {
      throw new SpeechError("speech-text-empty", "nothing to speak: text is empty");
    }
    if (text.includes("\0")) {
      throw new SpeechError("speech-invalid", "text contains a NUL character, which cannot be passed to the engine");
    }
    if (text.length > SPEECH_MAX_TEXT_CHARS) {
      throw new SpeechError(
        "speech-text-too-long",
        `text exceeds the ${SPEECH_MAX_TEXT_CHARS} character cap (${text.length} characters)`,
      );
    }
    let speaker: number | undefined;
    if (input.speaker !== undefined) {
      if (
        typeof input.speaker !== "number" ||
        !Number.isInteger(input.speaker) ||
        input.speaker < 0 ||
        input.speaker > SPEECH_MAX_SPEAKER
      ) {
        throw new SpeechError(
          "speech-invalid",
          `speaker must be an integer between 0 and ${SPEECH_MAX_SPEAKER}`,
        );
      }
      speaker = input.speaker;
    }
    let speed: number | undefined;
    if (input.speed !== undefined) {
      if (
        typeof input.speed !== "number" ||
        !Number.isFinite(input.speed) ||
        input.speed < SPEECH_MIN_SPEED ||
        input.speed > SPEECH_MAX_SPEED
      ) {
        throw new SpeechError(
          "speech-invalid",
          `speed must be a number between ${SPEECH_MIN_SPEED} and ${SPEECH_MAX_SPEED}`,
        );
      }
      speed = input.speed;
    }
    // 包路由：pack 指定时落该包引擎（未装配响亮报 not-ready——
    // sid 是包内命名空间，绝不许拿主包同号 sid 顶替）；缺省主包。
    let pack = this.primaryPack;
    if (input.pack !== undefined) {
      if (typeof input.pack !== "string" || !input.pack) {
        throw new SpeechError("speech-invalid", "pack must be a non-empty voice pack id string");
      }
      pack = input.pack;
    }
    const engine = this.engines.get(pack);
    if (!engine) {
      throw new SpeechError("speech-not-ready", `voice pack "${pack}" is not provisioned in this assembly`);
    }
    let lang: string | undefined;
    if (input.lang !== undefined) {
      if (typeof input.lang !== "string" || !input.lang) {
        throw new SpeechError("speech-invalid", "lang must be a non-empty language code string");
      }
      lang = input.lang;
    }
    const readiness = engine.readiness();
    if (!readiness.ready) {
      throw new SpeechError("speech-not-ready", readiness.detail);
    }
    if (this.active >= this.maxConcurrent) {
      throw new SpeechError(
        "speech-busy",
        `too many syntheses in flight (cap ${this.maxConcurrent}); try again shortly`,
      );
    }
    this.active++;
    const dir = mkdtempSync(join(this.tmpRoot, "af-speech-"));
    try {
      const outPath = join(dir, "speech.wav");
      const effective = await engine.synthesize({
        text,
        ...(speaker !== undefined ? { speaker } : {}),
        ...(speed !== undefined ? { speed } : {}),
        ...(lang !== undefined ? { lang } : {}),
        outPath,
      });
      // 大小闸前置：先 stat，超限不把文件读进内存。
      const size = statSync(outPath).size;
      if (size > SPEECH_MAX_AUDIO_BYTES) {
        throw new SpeechError(
          "synthesis-failed",
          `synthesized audio exceeds the ${SPEECH_MAX_AUDIO_BYTES} byte cap (${size} bytes)`,
        );
      }
      const bytes = readFileSync(outPath);
      if (!isValidWav(bytes)) {
        throw new SpeechError("synthesis-failed", "engine output is not a structurally valid WAV file");
      }
      return { bytes, engine: engine.id, pack, speaker: effective.speaker, speed: effective.speed, chars: text.length };
    } finally {
      this.active--;
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
