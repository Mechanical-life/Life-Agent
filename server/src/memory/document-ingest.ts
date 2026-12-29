// 文档摄入管线（T-84 第二波 W2-16，P-五05＋批六余项）：暂存
// 上传 → 解析（引擎缝/自带解析）→ 确定性切分 → 整单入 chunks
// 库（kind="doc"），供召回同路消费。设计正本见
// goals/agent/hidden_files/t84-wave2-batch16-document-ingest-
// design-2026-11-19.md，协议冻结 docs/protocol.md §29。
//
// 纪律钉死：
//   - 读路径前置序（两路：读源字节／读已摄入块）：存在性 →
//     readCheck 清单校验（W2-20 预留，本批只定义不注入、缺省
//     恒通过＝未接入不校验，不许伪造清单）→ 作用域 → 内容；
//   - scope 摄入时单值落定（general 或经属主校验的
//     project:<id>），是上下文圈定、不是权限隔离（批六诚实
//     边界同口径）；
//   - 失败响亮三件套：错误码＋failed 登记行＋memory/document
//     事件同码；绝不静默截断、绝不落半成品、绝不编造页码；
//   - 摄入永不写 facts；文档全文进 chunks 库、不进 W2-15 旁路
//     vault（生命周期正交，见设计 §六）。

import { randomUUID } from "node:crypto";
import {
  DocParseError,
  docFormatOf,
  type DocParseErrorCode,
  type DocumentParseService,
  type ParsedDocument,
  type ParsedPage,
} from "../runtime/document-parse.js";
import type { UploadStore } from "../runtime/uploads.js";
import type { MemoryService } from "./service.js";
import type { ChunkLocator, MemoryChunk, MemoryDocumentRecord } from "./types.js";

/* ================= 常量 ================= */

/** 单块字符上限（切分目标）。 */
export const DOC_CHUNK_MAX_CHARS = 1500;
/** 硬切长块时的重叠字符（span 记真实起止、含重叠段）。 */
export const DOC_CHUNK_OVERLAP_CHARS = 120;
/** 单文档块数上限：超限整单拒。 */
export const DOC_MAX_CHUNKS = 500;

/* ================= 错误型 ================= */

export type DocumentIngestErrorCode =
  | "document-source-not-found"
  | "document-not-found"
  | "document-scope-invalid"
  | "document-scope-not-found"
  | "document-read-denied";

export class DocumentIngestError extends Error {
  readonly code: DocumentIngestErrorCode | DocParseErrorCode;

  constructor(code: DocumentIngestErrorCode | DocParseErrorCode, message: string) {
    super(message);
    this.name = "DocumentIngestError";
    this.code = code;
  }
}

/* ================= readCheck 预留（镜像 §28.4 形态） ================= */

/**
 * 读路径清单校验点（W2-20 回填）：返回拒绝裁决＝拦下并以其
 * code 落账；返回 undefined＝放行。本批只预留不注入——缺省恒
 * 通过是「W2-20 未落地」的真实状态，不许伪造清单。
 */
export type DocumentReadCheck = (info: {
  mode: "source" | "chunks";
  documentId?: string;
  uploadId?: string;
  name?: string;
  botId: string;
  actor?: { userId?: string | null };
}) => { code: string; reason: string } | undefined;

/** scope 属主校验器（装配侧以 ProjectStore 核对 (botId, ownerId)）。 */
export type DocumentScopeValidator = (info: {
  botId: string;
  userId: string | null;
  scope: string;
}) => boolean;

/* ================= 切分（纯函数、确定性） ================= */

export interface DocumentPiece {
  text: string;
  locator: ChunkLocator;
}

interface Segment {
  start: number;
  end: number;
  blockIndex?: number;
  row?: number;
}

/**
 * 一页的组装与切分：页文本＝块以 "\n\n" 拼装（块 span 随之确
 * 定）；切分只产页文本的连续切片（span 恒为真值）：优先在块
 * 界收块，单块超限时硬切并带重叠。locator 的 rows/block 由与
 * span 相交的首个段派生（rows 取相交行区间）。
 */
export function splitPage(
  page: ParsedPage,
  maxChars: number = DOC_CHUNK_MAX_CHARS,
  overlap: number = DOC_CHUNK_OVERLAP_CHARS,
): DocumentPiece[] {
  const segments: Segment[] = [];
  let text = "";
  for (const block of page.blocks) {
    if (!block.text) continue;
    if (text) text += "\n\n";
    const start = text.length;
    text += block.text;
    segments.push({
      start,
      end: text.length,
      ...(block.blockIndex !== undefined ? { blockIndex: block.blockIndex } : {}),
      ...((block as { row?: number }).row !== undefined ? { row: (block as { row?: number }).row } : {}),
    });
  }
  if (!text.trim()) return [];
  const pieces: DocumentPiece[] = [];
  let start = 0;
  let part = 0;
  while (start < text.length) {
    // 优先在块界收块：≤start+max 的最大段尾；无（首段本身超限）则硬切。
    let end = -1;
    for (const segment of segments) {
      if (segment.end > start && segment.end <= start + maxChars && segment.end > end) end = segment.end;
    }
    if (end === -1) end = Math.min(start + maxChars, text.length);
    const slice = text.slice(start, end);
    if (slice.trim()) {
      const hit = segments.filter((segment) => segment.end > start && segment.start < end);
      const rows = hit.map((segment) => segment.row).filter((row): row is number => row !== undefined);
      const firstBlock = hit.find((segment) => segment.blockIndex !== undefined)?.blockIndex;
      pieces.push({
        text: slice,
        locator: {
          page: page.page,
          part: part++,
          span: [start, end],
          ...(rows.length ? { rows: [Math.min(...rows), Math.max(...rows)] as [number, number] } : {}),
          ...(firstBlock !== undefined ? { block: firstBlock } : {}),
        },
      });
    }
    if (end >= text.length) break;
    // 下一块起点回退 overlap（与前块重叠、span 记真值）；块太短
    // 时不回退（防原地打转）。
    start = end - start > overlap ? end - overlap : end;
  }
  return pieces;
}

/** 全文档切分：块不跨页（页界即块界），part 按页内计。 */
export function splitDocument(parsed: ParsedDocument): DocumentPiece[] {
  const pieces: DocumentPiece[] = [];
  for (const page of parsed.pages) pieces.push(...splitPage(page));
  return pieces;
}

/* ================= 摄入服务 ================= */

export interface DocumentIngestionOptions {
  memory: MemoryService;
  parse: DocumentParseService;
  uploads?: UploadStore;
  readCheck?: DocumentReadCheck;
  scopeValidator?: DocumentScopeValidator;
  now?: () => number;
}

export interface IngestActor {
  userId?: string | null;
}

export class DocumentIngestionService {
  private readonly memory: MemoryService;
  private readonly parse: DocumentParseService;
  private readonly uploads: UploadStore | undefined;
  private readonly readCheck: DocumentReadCheck | undefined;
  private readonly scopeValidator: DocumentScopeValidator | undefined;
  private readonly now: () => number;

  constructor(options: DocumentIngestionOptions) {
    this.memory = options.memory;
    this.parse = options.parse;
    this.uploads = options.uploads;
    this.readCheck = options.readCheck;
    this.scopeValidator = options.scopeValidator;
    this.now = options.now ?? (() => Date.now());
  }

  status(): ReturnType<DocumentParseService["status"]> & { readCheck: boolean } {
    // readCheck 是否已注入如实外显：缺省通过（W2-20 未落地）与已部署
    // 放行在审计面上必须可区分（收尾双复核 DS/Fable 共同点名）。
    return { ...this.parse.status(), readCheck: this.readCheck !== undefined };
  }

  listDocuments(botId: string): MemoryDocumentRecord[] {
    return this.memory.listDocuments(botId);
  }

  /**
   * 摄入一份暂存文档。前置序：源存在性（UploadStore 绑定查）→
   * readCheck → 格式/引擎可达 → scope 落定 → 解析 → 上限 →
   * 切分 → 整单落库。解析/上限失败落 failed 行＋事件后原码抛
   * 出；校验类失败（404/415/scope）不落行（无行态）。
   */
  async ingest(
    botId: string,
    actor: IngestActor,
    input: { uploadId: string; scope?: string; expiresAt?: number | null },
  ): Promise<MemoryDocumentRecord> {
    const staged = this.uploads?.lookup(input.uploadId, { botId, userId: actor.userId ?? null });
    if (!staged) {
      throw new DocumentIngestError(
        "document-source-not-found",
        `staged upload ${input.uploadId} not found for this bot/user`,
      );
    }
    const denied = this.readCheck?.({
      mode: "source",
      uploadId: input.uploadId,
      name: staged.name,
      botId,
      actor,
    });
    if (denied) {
      this.memory.noteDocumentEvent(botId, {
        action: "read-denied",
        mode: "source",
        uploadId: input.uploadId,
        code: denied.code,
      });
      throw new DocumentIngestError("document-read-denied", denied.reason);
    }
    const format = docFormatOf(staged.name);
    const route = this.parse.assertRoutable(format);
    const scope = this.resolveScope(botId, actor, input.scope);
    const bytes = this.uploads!.read(input.uploadId, { botId, userId: actor.userId ?? null });
    if (!bytes) {
      throw new DocumentIngestError(
        "document-source-not-found",
        `staged upload ${input.uploadId} content is no longer available`,
      );
    }
    const expiresAt =
      typeof input.expiresAt === "number" && Number.isFinite(input.expiresAt) &&
      input.expiresAt > this.now() && input.expiresAt <= this.now() + 5 * 365 * 24 * 3600 * 1000
        ? Math.trunc(input.expiresAt)
        : null;
    const documentId = randomUUID();
    const base = {
      id: documentId,
      botId,
      name: staged.name,
      format,
      scope,
      sizeBytes: bytes.length,
      sourceUploadId: input.uploadId,
      createdAt: this.now(),
      expiresAt,
    };
    let parsed: ParsedDocument;
    try {
      parsed = await this.parse.parse({ name: staged.name, bytes });
    } catch (error) {
      const code = error instanceof DocParseError ? error.code : "document-parse-failed";
      // busy 是瞬态拒绝（另一份解析在飞）：未尝试解析，不落
      // failed 行（落行会把「没轮到」伪装成「解析失败」）。
      if (code === "document-parse-busy") throw error;
      this.memory.recordFailedDocument({
        ...base,
        engine: route,
        pages: 0,
        chunkCount: 0,
        totalChars: 0,
        status: "failed",
        error: code,
        warnings: [],
      });
      this.memory.noteDocumentEvent(botId, {
        action: "ingest-failed",
        documentId,
        format,
        scope,
        error: code,
      });
      throw error;
    }
    const pieces = splitDocument(parsed);
    if (pieces.length > DOC_MAX_CHUNKS) {
      const code = "document-too-many-chunks" as const;
      this.memory.recordFailedDocument({
        ...base,
        engine: parsed.engine,
        pages: parsed.pages.length,
        chunkCount: 0,
        totalChars: pieces.reduce((sum, piece) => sum + piece.text.length, 0),
        status: "failed",
        error: code,
        warnings: parsed.warnings,
      });
      this.memory.noteDocumentEvent(botId, {
        action: "ingest-failed",
        documentId,
        format,
        scope,
        error: code,
      });
      throw new DocumentIngestError(code, `document splits into ${pieces.length} chunks, over the ${DOC_MAX_CHUNKS} cap`);
    }
    const totalChars = pieces.reduce((sum, piece) => sum + piece.text.length, 0);
    const record: MemoryDocumentRecord = {
      ...base,
      engine: parsed.engine,
      pages: parsed.pages.length,
      chunkCount: pieces.length,
      totalChars,
      status: "ready",
      error: null,
      warnings: parsed.warnings,
    };
    await this.memory.commitDocument(record, pieces);
    this.memory.noteDocumentEvent(botId, {
      action: "ingested",
      documentId,
      format,
      engine: parsed.engine,
      scope,
      pages: record.pages,
      chunks: record.chunkCount,
    });
    return record;
  }

  /** scope 落定：缺省 general；project:<id> 须校验器在场且属主通过。 */
  private resolveScope(botId: string, actor: IngestActor, raw: string | undefined): string {
    const scope = (raw ?? "general").trim() || "general";
    if (scope === "general") return scope;
    if (!/^project:[A-Za-z0-9_-]+$/.test(scope)) {
      throw new DocumentIngestError("document-scope-invalid", `scope "${scope}" is not a valid document scope`);
    }
    if (!this.scopeValidator) {
      throw new DocumentIngestError(
        "document-scope-invalid",
        "project scopes require an ownership validator in this assembly",
      );
    }
    if (!this.scopeValidator({ botId, userId: actor.userId ?? null, scope })) {
      throw new DocumentIngestError("document-scope-not-found", `scope "${scope}" not found for this actor`);
    }
    return scope;
  }

  /**
   * 读已摄入块（faces 详情面）：存在性 → readCheck → 内容。
   * 文档不存在与跨 bot 同码 404（登记按 bot 分域查）。
   */
  readDocumentChunks(
    botId: string,
    actor: IngestActor,
    documentId: string,
  ): { document: MemoryDocumentRecord; chunks: MemoryChunk[] } {
    const document = this.memory.getDocument(botId, documentId);
    if (!document) {
      throw new DocumentIngestError("document-not-found", `document ${documentId} not found`);
    }
    const denied = this.readCheck?.({ mode: "chunks", documentId, name: document.name, botId, actor });
    if (denied) {
      this.memory.noteDocumentEvent(botId, {
        action: "read-denied",
        mode: "chunks",
        documentId,
        code: denied.code,
      });
      throw new DocumentIngestError("document-read-denied", denied.reason);
    }
    return { document, chunks: this.memory.listDocumentChunks(botId, documentId) };
  }

  /** 删文档：登记行＋全部块同事务（store 层）；落事件。 */
  deleteDocument(botId: string, documentId: string): { chunks: number } {
    const removed = this.memory.deleteDocument(botId, documentId);
    if (!removed) {
      throw new DocumentIngestError("document-not-found", `document ${documentId} not found`);
    }
    this.memory.noteDocumentEvent(botId, {
      action: "deleted",
      documentId,
      chunks: removed.chunks,
    });
    return removed;
  }
}
