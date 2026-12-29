// 嵌入通道（批 8）：任务书两通道之一——本地 Ollama /api/embed，经
// 接入层同一 HttpTransport 出网（录制回放契约测试以脚本化 transport
// 收口，实打以 env 门控待总验收）。经网关调托管厂商 /embeddings 的
// 通道面留 P2（见台账 P2-8-01）：网关现为 chat 形态，需扩 embed
// 路由与计费口径后再接，不在本批内绕过网关纪律私自出网。
import type { HttpTransport } from "../access/types.js";
import { OLLAMA_BASE_URL } from "../endpoints.js"; // decouple D1
import type { EmbeddingProvider } from "./types.js";

export class EmbeddingError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "EmbeddingError";
    this.code = code;
  }
}

/** 余弦相似度（检索全扫的核心算子；维度不一致直接抛错、不混算）。 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) {
    throw new EmbeddingError("dim-mismatch", `cosine: dimension mismatch ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export interface OllamaEmbeddingOptions {
  /** Ollama 基址（缺省本地 11434，与接入层 Ollama 轨同址）。 */
  baseUrl?: string;
  model: string;
  /** 模型维度（构造时定版；首批响应维度不符即响亮失败）。 */
  dimensions: number;
  transport: HttpTransport;
  timeoutMs?: number;
  /** Ollama keep_alive（2026-12-20）：模型驻留时长。缺省 "30m"——
   * bge-m3 冷加载实测 11.33s、热嵌入 0.10s，Ollama 缺省 5m 驻留
   * 让闲置后第一条消息独付冷加载；30m 把冷付频率压到闲置半小时
   * 以上。驻留占约 1.2GB 内存，故不设 -1 永久驻留。传空串＝不带
   * 该字段、回 Ollama 缺省。 */
  keepAlive?: string;
}

export class OllamaEmbeddingProvider implements EmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly transport: HttpTransport;
  private readonly timeoutMs: number;
  private readonly keepAlive: string;

  constructor(options: OllamaEmbeddingOptions) {
    this.baseUrl = (options.baseUrl ?? OLLAMA_BASE_URL).replace(/\/$/, "");
    this.model = options.model;
    this.dimensions = options.dimensions;
    this.transport = options.transport;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.keepAlive = options.keepAlive ?? "30m";
    this.id = `ollama/${options.model}`;
  }

  async embed(texts: readonly string[]): Promise<Float32Array[]> {
    if (!texts.length) return [];
    let response: { status: number; json: unknown };
    try {
      response = await this.transport.postJson(`${this.baseUrl}/api/embed`, {
        headers: {},
        body: {
          model: this.model,
          input: [...texts],
          ...(this.keepAlive ? { keep_alive: this.keepAlive } : {}),
        },
        timeoutMs: this.timeoutMs,
      });
    } catch (error) {
      throw new EmbeddingError(
        "embed-http",
        `ollama embed request failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (response.status < 200 || response.status >= 300) {
      throw new EmbeddingError("embed-http", `ollama embed failed: HTTP ${response.status}`);
    }
    const parsed = response.json as { embeddings?: unknown } | null;
    if (!parsed || typeof parsed !== "object") {
      throw new EmbeddingError("embed-parse", "ollama embed response is not a JSON object");
    }
    if (!Array.isArray(parsed.embeddings) || parsed.embeddings.length !== texts.length) {
      throw new EmbeddingError("embed-shape", "ollama embed response embeddings missing or count mismatch");
    }
    return parsed.embeddings.map((row, index) => {
      if (!Array.isArray(row) || row.length !== this.dimensions || row.some((v) => typeof v !== "number")) {
        throw new EmbeddingError(
          "embed-dim",
          `ollama embed row ${index} is not a ${this.dimensions}-dim numeric vector`,
        );
      }
      return Float32Array.from(row as number[]);
    });
  }
}

/** 槽位解析结果的结构形状（与 access 层 SlotResolution 对位，避免 memory 反向依赖 slots 实现）。 */
export interface EmbedSlotResolutionLike {
  providerId: string;
  model: string;
  baseUrl: string;
  nativeVendor?: string;
}

/**
 * embed 槽位的运行时执行器（T-26 槽位接线）：供 FunctionalDispatcher
 * 登记——每次调用按解析结果（模型＋端点）取/建 OllamaEmbeddingProvider，
 * 指派一改，下一次调用即换模型/换端点，不经任何静默回落。指派落到
 * 非 Ollama 家时响亮报 mismatch（该家的 embed 执行器须由其装配另行
 * 登记），不许拿 Ollama 通道冒充别家。
 * 目录里 Ollama 端点带 /v1 后缀（OpenAI 兼容面），原生 /api/embed
 * 在根路径上，故解析基址先剥 /v1。
 */
export function createOllamaEmbedExecutor(options: {
  transport: HttpTransport;
  dimensions: number;
  timeoutMs?: number;
}): (resolution: EmbedSlotResolutionLike, texts: readonly string[]) => Promise<Float32Array[]> {
  const cache = new Map<string, OllamaEmbeddingProvider>();
  return async (resolution, texts) => {
    if (resolution.nativeVendor !== "ollama") {
      throw new EmbeddingError(
        "embed-executor-mismatch",
        `embed slot is assigned to provider "${resolution.providerId}", which the Ollama embed executor cannot serve — wire that provider's own embed executor`,
      );
    }
    const base = resolution.baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
    const key = `${base}|${resolution.model}`;
    let provider = cache.get(key);
    if (!provider) {
      provider = new OllamaEmbeddingProvider({
        baseUrl: base,
        model: resolution.model,
        dimensions: options.dimensions,
        transport: options.transport,
        ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      });
      cache.set(key, provider);
    }
    return provider.embed(texts);
  };
}
