// 文档解析引擎缝（T-84 第二波 W2-16，P-五05）：把 PDF/扫描件/
// 表格变成带页码的结构化文本，供记忆摄入管线切分入 chunks 库。
// 形态逐面同构于 dictation.ts（耳）/speech.ts（说）：
//   - 引擎缝 DocParseEngine：只认「服务层自有临时目录内的源文件
//     路径＋格式」入、「带页码的块列」出；就绪探测同步纯文件系
//     统（不起进程、确定性），缺二进制如实报成因，绝不假装可
//     解析；
//   - MineruEngine：按 MinerU 公开 CLI 契约拼 argv（mineru -p
//     <in> -o <outdir> -b <backend>，无 shell），产物以
//     <stem>_content_list.json 组页（块带 page_idx）；content_
//     list 缺失时回落 .md 全文为单页且 page=null——页码不可用
//     如实标注，绝不伪造页码（设计 §二.1）；
//   - PaddleOcrEngine：按 PaddleOCR 3.x CLI 契约拼 argv
//     （paddleocr ocr -i <img> --save_path <dir>），读 *_res.json
//     的 res.rec_texts 逐行成块（图片本体即一页，page=1 为真）；
//   - BuiltinTextParser：框架自带解析（非引擎）——txt/md 直读、
//     csv/tsv 确定性结构化（逐行渲染「字段: 值」）。纯格式转换
//     无识别不确定性，不依赖外部引擎，与「引擎未就绪响亮不可
//     用」不冲突：不可用的只是需识别/版面理解的格式；
//   - DocumentParseService：格式→引擎路由＋并发闸（1，解析是
//     重 CPU 活）＋超时＋临时目录每次独立、finally 整删。
// 二进制与模型由部署环境自备（AF_DOCPARSE_*/AF_MINERU_*/
// AF_PADDLEOCR_*），框架不下载、不随包分发、不钉摘要（与听
// 写/播报同一 provision 口径）。MinerU/PaddleOCR 均 Apache
// 许可，本批只以子进程引件、不搬其代码（盘点钉死）。
// 本批只做接线与引擎缝：真引擎解析质量归 V 类验证（盒子
// provision 后执行），见设计 §十。

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { tmpdir } from "node:os";
import { resolveCommandPath, runProcess, stderrTail } from "./dictation.js";

/* ================= 错误型 ================= */

export type DocParseErrorCode =
  | "document-parse-not-ready"
  | "document-format-unsupported"
  | "document-parse-busy"
  | "document-parse-timeout"
  | "document-parse-failed"
  | "document-too-large"
  | "document-too-many-pages"
  | "document-too-much-text"
  | "document-too-many-chunks";

export class DocParseError extends Error {
  readonly code: DocParseErrorCode;

  constructor(code: DocParseErrorCode, message: string) {
    super(message);
    this.name = "DocParseError";
    this.code = code;
  }
}

/* ================= 产物形状 ================= */

/** 解析块：引擎产物内的一个内容块（段落/表格/OCR 行组）。 */
export interface ParsedBlock {
  text: string;
  /** 引擎产物内的块序（MinerU content_list 下标）；自带解析/OCR 逐行为 undefined。 */
  blockIndex?: number;
}

/** 解析页：page=null＝页码不可用（.md 回落/纯文本），如实标注、绝不伪造。 */
export interface ParsedPage {
  page: number | null;
  blocks: ParsedBlock[];
}

export interface ParsedDocument {
  pages: ParsedPage[];
  /** 实际产出解析的引擎/解析器 id（"mineru"|"paddleocr"|"builtin"）。 */
  engine: string;
  /** 非致命降级注记（如 mineru-md-fallback：content_list 缺失、页码未标）。 */
  warnings: string[];
}

/* ================= 引擎缝 ================= */

export interface DocParseReadiness {
  ready: boolean;
  /** 引擎标识（"mineru"|"paddleocr"）。 */
  engine: string;
  /** 就绪/未就绪成因（人话，面板与日志共用）。 */
  detail: string;
}

export interface DocParseEngine {
  readonly id: string;
  readiness(): DocParseReadiness;
  /**
   * 解析 sourcePath（恒由服务层在其自有临时目录内派生）为带页
   * 码的块列。workDir 是引擎自有产物目录（服务层建、服务层
   * 删）。失败抛 DocParseError（parse-failed/timeout）。
   */
  parse(input: { sourcePath: string; format: string; workDir: string }): Promise<ParsedDocument>;
}

/* ================= 上限常量 ================= */

/** 单文件字节上限：与 UploadStore 暂存上限同值（摄入段复核）。 */
export const DOC_MAX_BYTES = 10 * 1024 * 1024;
/** 单文档页数上限：超限整单拒（不截断——截断让出处与完整性双双失真）。 */
export const DOC_MAX_PAGES = 200;
/** 全文字符上限：超限整单拒。 */
export const DOC_MAX_TOTAL_CHARS = 2_000_000;
/** 并发闸：解析是重 CPU 活，全局 1。 */
export const DOC_PARSE_MAX_CONCURRENT = 1;
export const DOC_PARSE_DEFAULT_TIMEOUT_MS = 300_000;
export const DOC_PARSE_MAX_TIMEOUT_MS = 900_000;

/* ================= 格式分类 ================= */

export type DocFormatRoute = "builtin" | "mineru" | "paddleocr" | "unsupported";

/** 扩展名（小写、无点）→ 路由。AF_DOCPARSE_ENGINE 偏好在服务层裁决（见 routeFor）。 */
export const DOC_FORMAT_ROUTES: Readonly<Record<string, DocFormatRoute>> = {
  txt: "builtin",
  md: "builtin",
  markdown: "builtin",
  csv: "builtin",
  tsv: "builtin",
  pdf: "mineru",
  docx: "mineru",
  pptx: "mineru",
  xlsx: "mineru",
  png: "mineru",
  jpg: "mineru",
  jpeg: "mineru",
  bmp: "mineru",
  tiff: "mineru",
  tif: "mineru",
  webp: "mineru",
};

export function docFormatOf(name: string): string {
  return extname(name).replace(/^\./, "").toLowerCase();
}

const IMAGE_FORMATS = new Set(["png", "jpg", "jpeg", "bmp", "tiff", "tif", "webp"]);

/* ================= 自带解析（builtin） ================= */

/**
 * 确定性 CSV/TSV 解析：引号字段、双引号转义、CRLF/LF 行界。
 * 返回逐行字段数组（空行剔除）。无表头概念——渲染层把首行作
 * 表头（见 renderTablePages），单行文件即只有表头、零数据行。
 */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  rows.push(row);
  return rows.filter((r) => !(r.length === 1 && r[0]!.trim() === ""));
}

/** 表格渲染：一行一块，文本＝逐字段「表头: 值」（无表头列名时用 列N）。 */
export function renderTableRow(headers: readonly string[], cells: readonly string[]): string {
  return cells
    .map((value, index) => `${headers[index]?.trim() || `列${index + 1}`}: ${value.trim()}`)
    .join("\n");
}

/**
 * 自带解析入口（纯函数、同步）：txt/md → 单页逐段成块；
 * csv/tsv → 单页逐行成块（块附 rowNumber 供切分层写 locator.rows）。
 * 行号经 ParsedTableBlock 的 row 字段旁路（见 splitDocument 在
 * document-ingest.ts 对 builtin 表格的专门处理：本函数对表格
 * 返回带 row 标记的块）。
 */
export interface BuiltinBlock extends ParsedBlock {
  /** csv/tsv 数据行号（1 起，表头为 0）；文本格式为 undefined。 */
  row?: number;
}

export function parseBuiltinDocument(bytes: Buffer, format: string): { pages: { page: null; blocks: BuiltinBlock[] }[] } {
  const text = bytes.toString("utf8");
  if (format === "csv" || format === "tsv") {
    const rows = parseDelimited(text, format === "csv" ? "," : "\t");
    if (rows.length === 0) return { pages: [{ page: null, blocks: [] }] };
    const headers = rows[0]!;
    const blocks: BuiltinBlock[] = rows.slice(1).map((cells, index) => ({
      text: renderTableRow(headers, cells),
      row: index + 1,
    }));
    return { pages: [{ page: null, blocks }] };
  }
  const blocks: BuiltinBlock[] = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => ({ text: paragraph }));
  return { pages: [{ page: null, blocks }] };
}

/* ================= MinerU 适配器 ================= */

export interface MineruConfig {
  /** 二进制命令名或路径，缺省 "mineru"（env AF_MINERU_PATH）。 */
  command?: string;
  /** 后端，缺省 "pipeline"（env AF_MINERU_BACKEND）。 */
  backend?: string;
  /** 单次解析超时（env AF_DOCPARSE_TIMEOUT_MS 在服务层裁决后传入）。 */
  timeoutMs?: number;
}

interface MineruContentBlock {
  type?: string;
  text?: string;
  text_level?: number;
  table_body?: string;
  img_caption?: string[];
  page_idx?: number;
}

function mineruBlockText(block: MineruContentBlock): string {
  if (block.type === "table") return (block.table_body ?? block.text ?? "").trim();
  if (block.type === "image") return (block.img_caption ?? []).join("\n").trim();
  return (block.text ?? "").trim();
}

/** content_list.json → 页组（纯函数，可测）：按 page_idx 分组、块序即数组序。
 *  页码只取合法整数 page_idx（+1）；漂移/缺失的块入 page=null 桶并记警告，
 *  绝不静默标成第 1 页（收尾双复核 DS/Fable 共同点名，2026-11-19）。 */
export function mineruPagesFromContentList(raw: unknown): { pages: ParsedPage[]; warnings: string[] } | null {
  if (!Array.isArray(raw)) return null;
  const byPage = new Map<number, ParsedBlock[]>();
  const unpaged: ParsedBlock[] = [];
  let skipped = 0;
  raw.forEach((item, index) => {
    if (!item || typeof item !== "object") { skipped++; return; }
    const block = item as MineruContentBlock;
    const text = mineruBlockText(block);
    if (!text) return;
    if (typeof block.page_idx === "number" && Number.isInteger(block.page_idx) && block.page_idx >= 0) {
      const list = byPage.get(block.page_idx + 1) ?? [];
      list.push({ text, blockIndex: index });
      byPage.set(block.page_idx + 1, list);
    } else {
      unpaged.push({ text, blockIndex: index });
    }
  });
  if (byPage.size === 0 && unpaged.length === 0) return null;
  const warnings: string[] = [];
  if (skipped > 0) warnings.push("mineru-content-list-skipped");
  const pages: ParsedPage[] = [...byPage.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([page, blocks]) => ({ page, blocks }));
  if (unpaged.length > 0) {
    warnings.push("mineru-content-list-unpaged");
    pages.push({ page: null, blocks: unpaged });
  }
  return { pages, warnings };
}

export class MineruEngine implements DocParseEngine {
  readonly id = "mineru";
  private readonly command: string;
  private readonly backend: string;
  private readonly timeoutMs: number;

  constructor(config: MineruConfig = {}) {
    this.command = config.command ?? "mineru";
    this.backend = config.backend ?? "pipeline";
    this.timeoutMs = config.timeoutMs ?? DOC_PARSE_DEFAULT_TIMEOUT_MS;
  }

  readiness(): DocParseReadiness {
    if (!resolveCommandPath(this.command)) {
      return {
        ready: false,
        engine: this.id,
        detail: `mineru binary not found: ${this.command} (set AF_MINERU_PATH)`,
      };
    }
    return { ready: true, engine: this.id, detail: `mineru ready (backend ${this.backend})` };
  }

  async parse(input: { sourcePath: string; format: string; workDir: string }): Promise<ParsedDocument> {
    const outDir = join(input.workDir, "out");
    const args = ["-p", input.sourcePath, "-o", outDir, "-b", this.backend];
    const outcome = await runProcess(resolveCommandPath(this.command)!, args, this.timeoutMs);
    if (outcome.timedOut) {
      throw new DocParseError("document-parse-timeout", `mineru timed out after ${this.timeoutMs}ms`);
    }
    if (outcome.spawnError) {
      throw new DocParseError("document-parse-failed", `mineru failed to start: ${outcome.spawnError}`);
    }
    if (outcome.code !== 0) {
      throw new DocParseError(
        "document-parse-failed",
        `mineru exited with code ${outcome.code}${stderrTail(outcome.stderr)}`,
      );
    }
    const stem = basename(input.sourcePath).replace(/\.[^.]*$/, "");
    const docDir = join(outDir, stem);
    const contentListPath = join(docDir, `${stem}_content_list.json`);
    if (existsSync(contentListPath)) {
      let grouped: { pages: ParsedPage[]; warnings: string[] } | null = null;
      try {
        grouped = mineruPagesFromContentList(JSON.parse(readFileSync(contentListPath, "utf8")));
      } catch {
        grouped = null;
      }
      if (grouped) return { pages: grouped.pages, engine: this.id, warnings: grouped.warnings };
    }
    const mdPath = join(docDir, `${stem}.md`);
    if (existsSync(mdPath)) {
      const text = readFileSync(mdPath, "utf8").trim();
      if (text) {
        // 页码不可用如实标注（page=null），绝不伪造第 1 页。
        return {
          pages: [{ page: null, blocks: [{ text }] }],
          engine: this.id,
          warnings: ["mineru-md-fallback"],
        };
      }
    }
    throw new DocParseError(
      "document-parse-failed",
      `mineru produced no readable output (missing ${stem}_content_list.json and ${stem}.md)`,
    );
  }
}

/* ================= PaddleOCR 适配器 ================= */

export interface PaddleOcrConfig {
  /** 二进制命令名或路径，缺省 "paddleocr"（env AF_PADDLEOCR_PATH）。 */
  command?: string;
  timeoutMs?: number;
}

/** *_res.json → 单页块列（纯函数，可测）：rec_texts 逐行成块。 */
export function paddlePagesFromResult(raw: unknown): ParsedPage[] | null {
  const res = (raw as { res?: { rec_texts?: unknown } } | null)?.res;
  const texts = res?.rec_texts;
  if (!Array.isArray(texts)) return null;
  const blocks = texts
    .map((line) => (typeof line === "string" ? line.trim() : ""))
    .filter(Boolean)
    .map((text) => ({ text }));
  if (blocks.length === 0) return null;
  return [{ page: 1, blocks }];
}

export class PaddleOcrEngine implements DocParseEngine {
  readonly id = "paddleocr";
  private readonly command: string;
  private readonly timeoutMs: number;

  constructor(config: PaddleOcrConfig = {}) {
    this.command = config.command ?? "paddleocr";
    this.timeoutMs = config.timeoutMs ?? DOC_PARSE_DEFAULT_TIMEOUT_MS;
  }

  readiness(): DocParseReadiness {
    if (!resolveCommandPath(this.command)) {
      return {
        ready: false,
        engine: this.id,
        detail: `paddleocr binary not found: ${this.command} (set AF_PADDLEOCR_PATH)`,
      };
    }
    return { ready: true, engine: this.id, detail: "paddleocr ready" };
  }

  async parse(input: { sourcePath: string; format: string; workDir: string }): Promise<ParsedDocument> {
    const saveDir = join(input.workDir, "out");
    const args = [
      "ocr",
      "-i", input.sourcePath,
      "--save_path", saveDir,
      "--use_doc_orientation_classify", "False",
      "--use_doc_unwarping", "False",
      "--use_textline_orientation", "False",
    ];
    const outcome = await runProcess(resolveCommandPath(this.command)!, args, this.timeoutMs);
    if (outcome.timedOut) {
      throw new DocParseError("document-parse-timeout", `paddleocr timed out after ${this.timeoutMs}ms`);
    }
    if (outcome.spawnError) {
      throw new DocParseError("document-parse-failed", `paddleocr failed to start: ${outcome.spawnError}`);
    }
    if (outcome.code !== 0) {
      throw new DocParseError(
        "document-parse-failed",
        `paddleocr exited with code ${outcome.code}${stderrTail(outcome.stderr)}`,
      );
    }
    let files: string[] = [];
    try {
      files = readdirSync(saveDir).filter((name) => name.endsWith("_res.json")).sort();
    } catch {
      files = [];
    }
    for (const file of files) {
      try {
        const pages = paddlePagesFromResult(JSON.parse(readFileSync(join(saveDir, file), "utf8")));
        if (pages) return { pages, engine: this.id, warnings: [] };
      } catch {
        // 坏 JSON 不猜：继续看下一个产物文件，全无才失败。
      }
    }
    throw new DocParseError("document-parse-failed", "paddleocr produced no readable result JSON (rec_texts missing)");
  }
}

/* ================= 解析服务（路由＋闸＋临时纪律） ================= */

export interface DocParseServiceOptions {
  mineru?: DocParseEngine;
  paddleocr?: DocParseEngine;
  /** 引擎偏好（env AF_DOCPARSE_ENGINE）：缺省 auto——图片先 MinerU 后 PaddleOCR，其余按格式表。 */
  preference?: "auto" | "mineru" | "paddleocr";
}

export interface DocParseStatus {
  /** 任一引擎就绪或格式可自带解析时为 true（逐格式面在 formats）。 */
  ready: boolean;
  detail: string;
  engines: DocParseReadiness[];
  formats: { format: string; route: DocFormatRoute | "paddleocr" }[];
}

export class DocumentParseService {
  private readonly mineru: DocParseEngine | undefined;
  private readonly paddleocr: DocParseEngine | undefined;
  private readonly preference: "auto" | "mineru" | "paddleocr";
  private inFlight = 0;

  constructor(options: DocParseServiceOptions = {}) {
    this.mineru = options.mineru;
    this.paddleocr = options.paddleocr;
    this.preference = options.preference ?? "auto";
  }

  /** 格式 → 实际承接方（考虑偏好与就绪态；unsupported＝无路可走）。 */
  routeFor(format: string): DocFormatRoute {
    const base = DOC_FORMAT_ROUTES[format];
    if (!base) return "unsupported";
    if (base === "builtin") return "builtin";
    if (IMAGE_FORMATS.has(format)) {
      if (this.preference === "paddleocr") return this.paddleocr ? "paddleocr" : "unsupported";
      if (this.preference === "mineru") return this.mineru ? "mineru" : "unsupported";
      if (this.mineru?.readiness().ready) return "mineru";
      if (this.paddleocr?.readiness().ready) return "paddleocr";
      return this.mineru ? "mineru" : this.paddleocr ? "paddleocr" : "unsupported";
    }
    return this.mineru ? "mineru" : "unsupported";
  }

  status(): DocParseStatus {
    const engines: DocParseReadiness[] = [];
    if (this.mineru) engines.push(this.mineru.readiness());
    if (this.paddleocr) engines.push(this.paddleocr.readiness());
    const formats = Object.keys(DOC_FORMAT_ROUTES).map((format) => ({
      format,
      route: this.routeFor(format),
    }));
    const anyEngineReady = engines.some((entry) => entry.ready);
    return {
      ready: true,
      detail: anyEngineReady
        ? "builtin text/table parsing available; engine-backed formats ready"
        : "builtin text/table parsing available; engine-backed formats not ready (no parse engine provisioned)",
      engines,
      formats,
    };
  }

  /** 引擎路就绪检查（摄入前置：未就绪响亮 503，不进解析）。 */
  assertRoutable(format: string): DocFormatRoute {
    const route = this.routeFor(format);
    if (route === "unsupported") {
      throw new DocParseError("document-format-unsupported", `document format ".${format}" is not supported`);
    }
    if (route === "mineru" || route === "paddleocr") {
      const engine = route === "mineru" ? this.mineru : this.paddleocr;
      const readiness = engine?.readiness();
      if (!readiness?.ready) {
        throw new DocParseError(
          "document-parse-not-ready",
          readiness?.detail ?? `${route} engine is not provisioned`,
        );
      }
    }
    return route;
  }

  /**
   * 解析一份文档字节：自带路直接纯函数解析；引擎路落服务临时
   * 文件（保留原扩展名——MinerU 按扩展名/内容判定格式）后走
   * 引擎缝，临时目录 finally 整删。
   */
  async parse(input: { name: string; bytes: Buffer }): Promise<ParsedDocument> {
    const format = docFormatOf(input.name);
    const route = this.assertRoutable(format);
    if (input.bytes.length > DOC_MAX_BYTES) {
      throw new DocParseError(
        "document-too-large",
        `document exceeds the ${DOC_MAX_BYTES} byte cap (${input.bytes.length} bytes)`,
      );
    }
    if (route === "builtin") {
      const parsed = parseBuiltinDocument(input.bytes, format);
      const document: ParsedDocument = { pages: parsed.pages, engine: "builtin", warnings: [] };
      assertParsedLimits(document);
      return document;
    }
    if (this.inFlight >= DOC_PARSE_MAX_CONCURRENT) {
      throw new DocParseError("document-parse-busy", "a document parse is already in flight");
    }
    this.inFlight++;
    const workDir = mkdtempSync(join(tmpdir(), "af-docparse-"));
    try {
      const safeName = basename(input.name).replace(/[^\w.\-]+/g, "_") || `document.${format}`;
      const sourcePath = join(workDir, safeName);
      writeFileSync(sourcePath, input.bytes);
      const engine = route === "mineru" ? this.mineru! : this.paddleocr!;
      const parsed = await engine.parse({ sourcePath, format, workDir });
      assertParsedLimits(parsed);
      return parsed;
    } finally {
      this.inFlight--;
      rmSync(workDir, { recursive: true, force: true });
    }
  }
}

/** 解析产物上限校验（页数/全文字符）：超限整单拒、绝不截断。 */
export function assertParsedLimits(parsed: ParsedDocument): void {
  if (parsed.pages.length > DOC_MAX_PAGES) {
    throw new DocParseError(
      "document-too-many-pages",
      `document has ${parsed.pages.length} pages, over the ${DOC_MAX_PAGES} page cap`,
    );
  }
  let total = 0;
  for (const page of parsed.pages) {
    for (const block of page.blocks) total += block.text.length;
  }
  if (total > DOC_MAX_TOTAL_CHARS) {
    throw new DocParseError(
      "document-too-much-text",
      `document text is ${total} chars, over the ${DOC_MAX_TOTAL_CHARS} char cap`,
    );
  }
}
