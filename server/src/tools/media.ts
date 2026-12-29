// 媒体工具（SA 迁移批二，M-17）：SA tools.js 的 read_pdf /
// ocr_image / image_info / process_image / convert_doc /
// media_probe / view_image 七件——框架形态经 SandboxBackend 调
// python 帮手（逐次 argv 调用，不经 shell）。纪律（SA 模块面
// 同口径）：依赖缺失时**明示 module-missing**，绝不假装成功、
// 绝不返回编造内容；能纯 stdlib 做的（图片头解析、探针）不依赖
// 第三方包。view_image 走框架的引用面（一期多模态＝文本＋图片
// 引用占位）：本体经装配注入的 publishImage 落附件面，工具只回
// 引用与元信息，与 browser_screenshot 同形态。
//
// 生产接线（1.6.5）：tools/plugin.ts 在内置工具之后同注册表注
// 册本七件，guardFor 租户守卫与 builtins/aux 同口径（逐调用按
// actor 解析）；publishImage 由 server-main 在 browser 装配后经
// ToolsService.attachMediaPublisher 晚绑定 AttachmentStore（与
// attachGate 同例）——未绑定/绑定方回 undefined 时 view_image
// 走「无发布面」诚实回落，与未注入同文案。

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import {
  SandboxError,
  type NetworkMode,
  type SandboxBackend,
} from "../sandbox/runner.js";
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolCallContext, type ToolExecutor } from "./types.js";

/** 图片发布面：登记成功回引用；发布面未就绪/该图不可发布回 undefined。 */
export type MediaImagePublisher = (
  absPath: string,
  bytes: Buffer,
) => { ref: string; url: string } | undefined;

export interface MediaToolDeps {
  guard: WorkspaceGuard;
  /**
   * 逐调用工作区守卫解析（与 builtins/aux 同口径）：装配层按调用
   * actor 给出该租户的守卫（如托管用户的 tenants/<botId> 根）；
   * 缺省恒用 guard（本地自用形态原样）。
   */
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
  backend: SandboxBackend;
  /** 图片发布面（装配侧接 AttachmentStore）：把工作区图片登记为引用。 */
  publishImage?: MediaImagePublisher;
  pythonBin?: string;
  timeoutMs?: number;
  /**
   * 执行面缺省网络档（T-84 批四十一，治理 sandbox 旋钮装配落点，
   * 与 builtins 同口径）：缺省 "off"。
   */
  sandboxNetwork?: NetworkMode;
}

const MODULE_MISSING_PREFIX = "MODULE_MISSING:";

const PROBE_SCRIPT = `
import json, os, struct, sys
path = sys.argv[1]
out = {"path": path, "bytes": os.path.getsize(path), "kind": "file"}
with open(path, "rb") as fh:
    head = fh.read(32)
def u32be(b): return struct.unpack(">I", b)[0]
try:
    if head.startswith(b"\\x89PNG\\r\\n\\x1a\\n"):
        out.update(kind="image", format="png", width=u32be(head[16:20]), height=u32be(head[20:24]))
    elif head.startswith(b"\\xff\\xd8"):
        out.update(kind="image", format="jpeg")
    elif head[:6] in (b"GIF87a", b"GIF89a"):
        out.update(kind="image", format="gif", width=struct.unpack("<H", head[6:8])[0], height=struct.unpack("<H", head[8:10])[0])
    elif head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        out.update(kind="image", format="webp")
    elif head.startswith(b"%PDF-"):
        out.update(kind="document", format="pdf")
except Exception:
    pass
print(json.dumps(out))
`.trim();

const READ_PDF_SCRIPT = `
import json, sys
try:
    from pypdf import PdfReader
except ImportError:
    sys.stderr.write("MODULE_MISSING:pypdf")
    sys.exit(3)
path, max_pages = sys.argv[1], int(sys.argv[2])
reader = PdfReader(path)
pages = []
for i, page in enumerate(reader.pages[:max_pages]):
    pages.append({"page": i + 1, "text": page.extract_text() or ""})
print(json.dumps({"pages_total": len(reader.pages), "pages": pages}))
`.trim();

const OCR_SCRIPT = `
import sys
try:
    import pytesseract
    from PIL import Image
except ImportError as e:
    sys.stderr.write("MODULE_MISSING:" + ("pytesseract" if "pytesseract" in str(e) else "PIL"))
    sys.exit(3)
try:
    lang = sys.argv[2] if len(sys.argv) > 2 else ""
    text = pytesseract.image_to_string(Image.open(sys.argv[1]), lang=lang or None)
except Exception as e:
    if "tesseract" in str(e).lower():
        sys.stderr.write("MODULE_MISSING:tesseract")
        sys.exit(3)
    raise
sys.stdout.write(text)
`.trim();

const PROCESS_IMAGE_SCRIPT = `
import json, sys
try:
    from PIL import Image
except ImportError:
    sys.stderr.write("MODULE_MISSING:PIL")
    sys.exit(3)
src, dst, spec = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
img = Image.open(src)
if spec.get("width") or spec.get("height"):
    w = int(spec.get("width") or img.width)
    h = int(spec.get("height") or img.height)
    img = img.resize((w, h))
if spec.get("format"):
    img.save(dst, format=spec["format"])
else:
    img.save(dst)
print(json.dumps({"width": img.width, "height": img.height, "saved": dst}))
`.trim();


/* loopcont40 ffmpeg concurrency gate: at most 2 ffmpeg/ffprobe
   processes at once across all runs (CPU protection, PDF precedent). */
let ffmpegActive40 = 0;
const ffmpegWaiters40: (() => void)[] = [];
async function ffmpegGate40(): Promise<void> {
  if (ffmpegActive40 < 2) { ffmpegActive40 += 1; return; }
  await new Promise<void>((resolve) => ffmpegWaiters40.push(resolve));
  ffmpegActive40 += 1;
}
function ffmpegRelease40(): void {
  ffmpegActive40 = Math.max(0, ffmpegActive40 - 1);
  const next = ffmpegWaiters40.shift();
  if (next) next();
}

export function registerMediaTools(registry: ToolRegistry, deps: MediaToolDeps): void {
  const python = deps.pythonBin ?? "python3";
  const timeoutMs = deps.timeoutMs ?? 60_000;
  const guardFor = (context: ToolCallContext): WorkspaceGuard =>
    deps.guardFor?.(context) ?? deps.guard;

  function moduleMissing(name: string): ToolError {
    return new ToolError(
      "module-missing",
      `media helper dependency is not installed in the sandbox: ${name}. Install the sandbox module or use another approach — this tool cannot fake its output.`,
    );
  }

  function resolve(guard: WorkspaceGuard, path: string): string {
    let abs: string;
    try {
      abs = guard.resolveRead(path);
    } catch {
      throw new ToolError("outside-workspace", `path escapes the workspace: ${path}`);
    }
    if (!existsSync(abs)) throw new ToolError("not-found", `file not found: ${path}`);
    return abs;
  }

  async function runPython(
    guard: WorkspaceGuard,
    script: string,
    argv: string[],
  ): Promise<string> {
    let outcome;
    try {
      outcome = await deps.backend.run({
        command: [python, "-c", script, ...argv],
        cwd: guard.cwd(),
        timeoutMs,
        network: deps.sandboxNetwork ?? "off",
      });
    } catch (error) {
      // python3 本体缺失时后端以 spawn-failed 直拒（ENOENT 不成
      // outcome）——按本模块纪律归 module-missing，不许裸抛。
      if (error instanceof SandboxError && error.code === "spawn-failed") {
        throw moduleMissing(python);
      }
      throw error;
    }
    if (outcome.exitCode !== 0) {
      const missing = outcome.stderr.split("\n").find((l) => l.includes(MODULE_MISSING_PREFIX));
      if (missing || outcome.stderr.includes(MODULE_MISSING_PREFIX)) {
        const name = (outcome.stderr.split(MODULE_MISSING_PREFIX)[1] || "unknown").split(/[\s"]/)[0];
        throw moduleMissing(name || "unknown");
      }
      // 经 unshare 包装时解释器本体缺失呈 exit 127＋No such file。
      if (outcome.exitCode === 127 && /No such file/i.test(outcome.stderr)) {
        throw moduleMissing(python);
      }
      throw new ToolError(
        "media-helper-failed",
        `media helper failed (exit ${outcome.exitCode}): ${outcome.stderr.slice(0, 300)}`,
      );
    }
    return outcome.stdout;
  }


  /* loop104: media remaining-tools parameter surface. Baseline probe
     (loop103 dist, temp workspace, real python/PIL/ffmpeg, pandoc/
     pypdf/pytesseract absent locally): every alias (file/image/pdf/
     input/out/w/targetFormat/video/frameCount/operation) was refused
     as "file not found: undefined" and copy shapes (`a.png`) refused;
     unknown fields were silently IGNORED giving the wrong result
     (process_image rotate/quality/crop produced an unrotated copy,
     audio_edit volume/speed/fadeIn produced plain audio, extract
     start/end were dropped, view_image question/zoom and
     video_understand prompt/fps ignored, read_pdf password/pages and
     ocr psm never refused); type coercion misled (path:123/object ->
     not-found "123"/"[object Object]", width:"32" silently unresized,
     maxPages:true/999 silently clamped, lang:123 silently dropped,
     frames:2.5 silently truncated to 2, trim end+duration silently
     used end, "0:90" silently meant 90s); format/ext mismatch wrote
     PNG bytes into .jpg and mp3 bytes into .wav; process_image
     overwrote existing files AND its own source; a directory path
     leaked a python traceback; image_info on a text file reported
     kind "file" as if that answered the question; audio start/end as
     numbers passed the executor but not the schema. Aliases fold,
     copy shapes fold, unknown/conflicting/out-of-range refuse by
     name BEFORE any helper/ffmpeg/claim (zero mutation on refusal),
     caps refuse instead of clamping/truncating, outputs are new
     files claimed O_EXCL (process_image/convert_doc, same discipline
     as audio_edit/compose_video). Ordinary canonical calls return
     identical text/details. No new dependency, no new tool. */
  const bad104 = (message: string): never => {
    throw new ToolError("bad-args", message);
  };
  const strip104 = (t: string): string => t
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, "")
    .trim().replace(/^`+|`+$/g, "").replace(/^["']|["']$/g, "").trim();
  const foldPath104 = (tool: string, field: string) => (v: unknown): string | undefined => {
    if (v === undefined) return undefined;
    let t: string;
    if (typeof v === "string") t = v;
    else if (Array.isArray(v) && v.length === 1 && typeof v[0] === "string") t = v[0];
    else return bad104(`${tool} ${field} must be a workspace path string`);
    t = strip104(t);
    if (!t) return undefined;
    if ([...t].length > 1000)
      bad104(`${tool} ${field} path is too long (${[...t].length} > 1000 chars)`);
    return t;
  };
  const foldNum104 = (tool: string, field: string, suffix = "") => (v: unknown): number | undefined => {
    if (v === undefined) return undefined;
    if (typeof v === "number") return v;
    if (typeof v === "string") {
      let t = v.trim().replace(/[０-９．]/g,
        (c) => c === "．" ? "." : String.fromCharCode(c.charCodeAt(0) - 0xfee0));
      if (suffix) t = t.replace(new RegExp(`\\s*(${suffix})$`, "i"), "");
      if (t !== "" && Number.isFinite(Number(t))) return Number(t);
    }
    return bad104(`${tool} ${field} must be a number, not ${Array.isArray(v) ? "an array" : typeof v}`);
  };
  const checkUnknown104 = (
    tool: string, args: Record<string, unknown>,
    spec: Record<string, string[]>, hints: Record<string, string>,
  ): void => {
    const allowed = Object.values(spec).flat();
    const extra = Object.keys(args).filter((k) => !allowed.includes(k) && args[k] !== undefined);
    if (!extra.length) return;
    const hinted = extra.filter((k) => hints[k]).map((k) => `${k}: ${hints[k]}`);
    bad104(`${tool} unknown field(s) ${extra.join(", ")} — allowed: ${Object.keys(spec).join(", ")} (plus aliases)`
      + (hinted.length ? ` (${hinted.join("; ")})` : "") + "; nothing was done");
  };
  const field104 = <T>(
    tool: string, args: Record<string, unknown>,
    spec: Record<string, string[]>, field: string,
    fold: (v: unknown) => T | undefined,
  ): T | undefined => {
    const present = spec[field]!
      .filter((n) => args[n] !== undefined)
      .map((n) => [n, fold(args[n])] as const)
      .filter(([, v]) => v !== undefined);
    if (!present.length) return undefined;
    const shapes = [...new Set(present.map(([, v]) => JSON.stringify(v)))];
    if (shapes.length > 1)
      bad104(`${tool} got different ${field} values via ${present.map(([n]) => n).join(", ")}; send one — nothing was done`);
    return present[0]![1];
  };
  const needPath104 = (tool: string, path: string | undefined): string =>
    path ?? bad104(`${tool} needs path (a workspace-relative file path)`);
  const checkFile104 = (tool: string, abs: string, path: string): void => {
    if (statSync(abs).isDirectory())
      bad104(`${tool} path is a directory, not a file: ${path}`);
  };
  const claim104 = (tool: string, outAbs: string, output: string): void => {
    try {
      mkdirSync(dirname(outAbs), { recursive: true });
      closeSync(openSync(outAbs, "wx"));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException)?.code;
      if (code === "EEXIST" || existsSync(outAbs))
        throw new ToolError("already-exists",
          `${tool} output already exists: ${output}; choose a new file name (existing files are never overwritten)`);
      throw new ToolError("bad-args",
        `${tool} output cannot be created: ${output}${code ? ` (${code})` : ""}; choose another output path`);
    }
  };
  const release104 = (outAbs: string): void => {
    try { unlinkSync(outAbs); } catch { /* gone */ }
  };
  const PATH104 = ["path", "file", "input", "src", "source", "filePath", "file_path"];
  const OUT104 = ["output", "out", "outPath", "outputPath", "dest", "destination"];
  const schema104 = (spec: Record<string, string[]>, notes: Record<string, string>) => ({
    type: "object" as const,
    properties: Object.fromEntries(Object.entries(spec).flatMap(([field, names]) =>
      names.map((n, i) => [n, { description: i === 0 ? (notes[field] ?? field) : `Alias of ${field}` }]))),
    required: [] as string[],
  });

  const PROBE_SPEC104 = { path: PATH104 };
  const probe104 = async (tool: string, args: Record<string, unknown>, ctx: ToolCallContext,
    spec: Record<string, string[]> = PROBE_SPEC104) => {
    checkUnknown104(tool, args, spec, {
      detailed: "the probe already returns size/kind/format/dimensions; there is no deeper mode",
      deep: "the probe already returns size/kind/format/dimensions; there is no deeper mode",
      metadata: "only size/kind/format/dimensions are probed; EXIF/metadata are not read",
      exif: "EXIF is not read; only format and dimensions",
      hash: "hashing is not part of the probe",
    });
    const guard = guardFor(ctx);
    const path = needPath104(tool, field104(tool, args, spec, "path", foldPath104(tool, "path")));
    const abs = resolve(guard, path);
    checkFile104(tool, abs, path);
    const out = await runPython(guard, PROBE_SCRIPT, [abs]);
    const info = JSON.parse(out) as Record<string, unknown>;
    info.path = guard.relative(abs);
    if (tool === "image_info" && info.kind !== "image")
      bad104(`image_info: ${path} is not an image (kind ${String(info.kind ?? "file")}); use media_probe for non-image files`);
    return { text: JSON.stringify(info), details: info };
  };
  const mediaProbe: ToolExecutor = async (args, ctx) =>
    probe104("media_probe", args as Record<string, unknown>, ctx);
  registry.register(
    {
      name: "media_probe",
      description: "Probe a workspace media file: byte size, kind, and (for images) format and dimensions. Pure-stdlib helper; always available.",
      parameters: schema104(PROBE_SPEC104, { path: "Workspace file path (aliases: file, input, src, source)" }),
      source: "builtin",
      riskClass: "read",
    },
    mediaProbe,
  );

  const IMAGE_SPEC104 = { path: [...PATH104, "image", "photo", "picture"] };
  const imageInfo: ToolExecutor = async (args, ctx) =>
    probe104("image_info", args as Record<string, unknown>, ctx, IMAGE_SPEC104);
  registry.register(
    {
      name: "image_info",
      description: "Get an image file's format and dimensions (workspace-relative path).",
      parameters: schema104(IMAGE_SPEC104, { path: "Workspace image path (aliases: file, input, image, photo, picture)" }),
      source: "builtin",
      riskClass: "read",
    },
    imageInfo,
  );

  const READ_PDF_SPEC104 = {
    path: [...PATH104, "pdf"],
    maxPages: ["maxPages", "max_pages", "pageCount", "pages", "limit"],
  };
  const readPdf: ToolExecutor = async (args, ctx) => {
    const a = args as Record<string, unknown>;
    checkUnknown104("read_pdf", a, READ_PDF_SPEC104, {
      password: "encrypted PDFs are not unlocked here; decrypt the file first",
      encrypted: "encrypted PDFs are not unlocked here; decrypt the file first",
      startPage: "reading always starts at page 1; cap with maxPages",
      page: "reading always starts at page 1; cap with maxPages",
      fromPage: "reading always starts at page 1; cap with maxPages",
      ocr: "read_pdf extracts embedded text only; scanned pages need ocr_image per page image",
      extractImages: "images are not extracted; only page text",
      images: "images are not extracted; only page text",
      metadata: "only page text and counts are returned",
    });
    const guard = guardFor(ctx);
    const path = needPath104("read_pdf",
      field104("read_pdf", a, READ_PDF_SPEC104, "path", foldPath104("read_pdf", "path")));
    const rawMax = field104("read_pdf", a, READ_PDF_SPEC104, "maxPages", (v) => {
      if (typeof v === "string" && /^\s*\d+\s*[-–~]\s*\d+\s*$/.test(v))
        bad104("read_pdf maxPages is a count of pages from page 1 (1-50), not a page range");
      return foldNum104("read_pdf", "maxPages", "pages?|页")(v);
    });
    if (rawMax !== undefined && (!Number.isInteger(rawMax) || rawMax < 1 || rawMax > 50))
      bad104(`read_pdf maxPages must be a whole number of pages between 1 and 50, not ${rawMax}`);
    const abs = resolve(guard, path);
    checkFile104("read_pdf", abs, path);
    const maxPages = rawMax ?? 10;
    const out = await runPython(guard, READ_PDF_SCRIPT, [abs, String(maxPages)]);
    const data = JSON.parse(out) as { pages_total: number; pages: { page: number; text: string }[] };
    const text = data.pages.map((p) => `--- page ${p.page} ---\n${p.text}`).join("\n");
    return {
      text: text || "(no extractable text in the pages read)",
      details: { pagesTotal: data.pages_total, pagesRead: data.pages.length },
    };
  };
  registry.register(
    {
      name: "read_pdf",
      description: "Extract text from a PDF in the workspace (page-capped). Needs the pypdf sandbox module; reports module-missing when absent.",
      parameters: schema104(READ_PDF_SPEC104, {
        path: "Workspace PDF path (aliases: file, input, pdf)",
        maxPages: "Pages to read from page 1, 1-50 (default 10; aliases: pageCount, pages, limit)",
      }),
      source: "builtin",
      riskClass: "read",
    },
    readPdf,
  );

  const OCR_SPEC104 = {
    path: [...PATH104, "image", "photo", "picture"],
    lang: ["lang", "language", "langs", "languages"],
  };
  const OCR_LANGS104: Record<string, string> = {
    en: "eng", english: "eng", zh: "chi_sim", "zh-cn": "chi_sim", chinese: "chi_sim",
    "中文": "chi_sim", "简体中文": "chi_sim", "zh-tw": "chi_tra", "繁体中文": "chi_tra",
    ja: "jpn", japanese: "jpn", "日语": "jpn", ko: "kor", korean: "kor", "韩语": "kor",
    fr: "fra", french: "fra", de: "deu", german: "deu", es: "spa", spanish: "spa",
    ru: "rus", russian: "rus", ar: "ara", arabic: "ara", hi: "hin", hindi: "hin",
  };
  const ocrImage: ToolExecutor = async (args, ctx) => {
    const a = args as Record<string, unknown>;
    checkUnknown104("ocr_image", a, OCR_SPEC104, {
      psm: "page segmentation mode is fixed by the helper",
      engine: "the OCR engine is fixed (tesseract via pytesseract)",
      config: "tesseract config is not accepted",
      region: "the whole image is OCRed; crop it first with process_image if needed",
      crop: "the whole image is OCRed; crop it first with process_image if needed",
    });
    const guard = guardFor(ctx);
    const path = needPath104("ocr_image",
      field104("ocr_image", a, OCR_SPEC104, "path", foldPath104("ocr_image", "path")));
    const lang = field104("ocr_image", a, OCR_SPEC104, "lang", (v) => {
      if (v === undefined) return undefined;
      const parts: unknown[] = Array.isArray(v) ? v : [v];
      const folded = parts.map((part) => {
        if (typeof part !== "string")
          bad104(`ocr_image lang must be a language string like 'eng' or 'chi_sim', not ${Array.isArray(part) ? "an array" : typeof part}`);
        return (part as string).split("+").map((one) => {
          const t = one.trim().toLowerCase().replace(/\s+/g, "_");
          return OCR_LANGS104[t] ?? t;
        }).filter(Boolean);
      }).flat();
      const joined = [...new Set(folded)].join("+");
      if (joined && !/^[a-z0-9_]+(\+[a-z0-9_]+)*$/.test(joined))
        bad104(`ocr_image lang ${JSON.stringify(joined.slice(0, 60))} is not a tesseract language code like 'eng' or 'chi_sim'`);
      return joined || undefined;
    }) ?? "";
    const abs = resolve(guard, path);
    checkFile104("ocr_image", abs, path);
    // 空 lang 不进 argv：沙箱后端拒空 argv 段（invalid-spec），
    // 缺省语言由脚本侧 argv 缺位回 None 处理（1.6.5 盒测实证）。
    const out = await runPython(guard, OCR_SCRIPT, lang ? [abs, lang] : [abs]);
    return { text: out.trim() || "(no text recognized)" };
  };
  registry.register(
    {
      name: "ocr_image",
      description: "OCR an image in the workspace (optional lang like 'eng' or 'chi_sim'). Needs pytesseract + tesseract in the sandbox; reports module-missing when absent.",
      parameters: schema104(OCR_SPEC104, {
        path: "Workspace image path (aliases: file, input, image)",
        lang: "Tesseract language like 'eng' or 'chi_sim' (aliases: language; '中文'/'en' also fold)",
      }),
      source: "builtin",
      riskClass: "read",
    },
    ocrImage,
  );

  const PROCESS_SPEC104 = {
    path: [...PATH104, "image", "photo", "picture"],
    output: OUT104,
    width: ["width", "w"],
    height: ["height", "h"],
    format: ["format", "to", "targetFormat"],
  };
  const IMG_FORMATS104: Record<string, string> = {
    png: "PNG", jpg: "JPEG", jpeg: "JPEG", webp: "WEBP", gif: "GIF",
    bmp: "BMP", tif: "TIFF", tiff: "TIFF",
  };
  const processImage: ToolExecutor = async (args, ctx) => {
    const a = args as Record<string, unknown>;
    checkUnknown104("process_image", a, PROCESS_SPEC104, {
      rotate: "rotation is not supported; only resize and format conversion",
      rotation: "rotation is not supported; only resize and format conversion",
      crop: "cropping is not supported; only resize and format conversion",
      quality: "encoding quality is fixed by the helper",
      compress: "there is no compression knob; resize or convert format instead",
      resize: "send width and/or height directly",
      scale: "send width and/or height in pixels, not a scale factor",
      percent: "send width and/or height in pixels, not a percentage",
      background: "background replacement is not supported",
      flip: "flipping is not supported; only resize and format conversion",
      overwrite: "existing files are never overwritten; pick a new output name",
    });
    const guard = guardFor(ctx);
    const path = needPath104("process_image",
      field104("process_image", a, PROCESS_SPEC104, "path", foldPath104("process_image", "path")));
    const output = field104("process_image", a, PROCESS_SPEC104, "output",
      foldPath104("process_image", "output")) ?? "";
    if (!output) throw new ToolError("bad-args", "process_image needs an output path");
    const dim = (field: "width" | "height"): number | undefined => {
      const v = field104("process_image", a, PROCESS_SPEC104, field,
        foldNum104("process_image", field, "px|像素"));
      if (v !== undefined && (!Number.isInteger(v) || v < 1 || v > 8192))
        bad104(`process_image ${field} must be a whole number of pixels between 1 and 8192, not ${v}`);
      return v;
    };
    const width = dim("width");
    const height = dim("height");
    const format = field104("process_image", a, PROCESS_SPEC104, "format", (v) => {
      if (v === undefined) return undefined;
      if (typeof v !== "string")
        bad104(`process_image format must be a format name like 'png' or 'jpeg', not ${Array.isArray(v) ? "an array" : typeof v}`);
      const t = (v as string).trim().toLowerCase().replace(/^\./, "");
      if (!t) return undefined;
      const folded = IMG_FORMATS104[t];
      if (!folded)
        bad104(`process_image format ${JSON.stringify(t.slice(0, 40))} is not supported; use png/jpeg/webp/gif/bmp/tiff`);
      return folded;
    });
    const outExt = (output.split(".").pop() || "").toLowerCase();
    const srcExt = (path.split(".").pop() || "").toLowerCase();
    if (format && IMG_FORMATS104[outExt] && IMG_FORMATS104[outExt] !== format)
      bad104(`process_image format ${format.toLowerCase()} does not match output extension .${outExt}; rename the output or drop format — nothing was written`);
    if (!width && !height && !format) {
      if (!IMG_FORMATS104[outExt])
        bad104("process_image needs width, height, or format (or an output name ending .png/.jpg/.webp/.gif/.bmp/.tiff to convert by extension)");
      if (IMG_FORMATS104[outExt] === IMG_FORMATS104[srcExt])
        bad104("process_image needs width, height, or format; a same-format copy changes nothing — nothing was written");
    }
    const abs = resolve(guard, path);
    checkFile104("process_image", abs, path);
    let outAbs: string;
    try {
      outAbs = guard.resolveWrite(output);
    } catch {
      throw new ToolError("outside-workspace", `output escapes the workspace: ${output}`);
    }
    if (outAbs === abs)
      bad104("process_image output must be a new file; the source is never overwritten");
    const spec: Record<string, unknown> = {};
    if (width !== undefined) spec.width = width;
    if (height !== undefined) spec.height = height;
    if (format !== undefined) spec.format = format;
    claim104("process_image", outAbs, output);
    let out: string;
    try {
      out = await runPython(guard, PROCESS_IMAGE_SCRIPT, [abs, outAbs, JSON.stringify(spec)]);
    } catch (e) { release104(outAbs); throw e; }
    return { text: out.trim(), details: JSON.parse(out) as Record<string, unknown> };
  };
  registry.register(
    {
      name: "process_image",
      description: "Resize and/or convert an image inside the workspace (PIL). Needs the PIL sandbox module; reports module-missing when absent.",
      parameters: schema104(PROCESS_SPEC104, {
        path: "Workspace image path (aliases: file, input, image)",
        output: "New workspace output path, never overwritten (aliases: out, outPath, dest)",
        width: "New width in pixels 1-8192 (alias: w)",
        height: "New height in pixels 1-8192 (alias: h)",
        format: "png/jpeg/webp/gif/bmp/tiff (aliases: to, targetFormat)",
      }),
      source: "builtin",
      riskClass: "write",
    },
    processImage,
  );

  const CONVERT_SPEC104 = {
    path: [...PATH104, "doc", "document"],
    to: ["to", "target", "targetFormat", "format", "toFormat"],
    output: OUT104,
  };
  const convertDoc: ToolExecutor = async (args, ctx) => {
    const a = args as Record<string, unknown>;
    checkUnknown104("convert_doc", a, CONVERT_SPEC104, {
      overwrite: "existing files are never overwritten; pick a new output name",
      replace: "existing files are never overwritten; pick a new output name",
      from: "the source format is inferred from the file; only the target is needed",
      inputFormat: "the source format is inferred from the file; only the target is needed",
      sourceFormat: "the source format is inferred from the file; only the target is needed",
      template: "pandoc templates are not accepted",
      css: "styling is not accepted; plain conversion only",
      metadata: "metadata is not set; plain conversion only",
      title: "metadata is not set; plain conversion only",
    });
    const guard = guardFor(ctx);
    const path = needPath104("convert_doc",
      field104("convert_doc", a, CONVERT_SPEC104, "path", foldPath104("convert_doc", "path")));
    const to = field104("convert_doc", a, CONVERT_SPEC104, "to", (v) => {
      if (v === undefined) return undefined;
      if (typeof v !== "string")
        bad104(`convert_doc to must be a target format string like 'docx' or 'md', not ${Array.isArray(v) ? "an array" : typeof v}`);
      const t = (v as string).trim().toLowerCase().replace(/^\./, "");
      if (!t) return undefined;
      return ({ markdown: "md", text: "txt", word: "docx" } as Record<string, string>)[t] ?? t;
    }) ?? "";
    if (!/^[a-z0-9]+$/.test(to)) throw new ToolError("bad-args", "convert_doc needs a target format like 'docx' or 'md'");
    const output = field104("convert_doc", a, CONVERT_SPEC104, "output",
      foldPath104("convert_doc", "output")) ?? `${path}.${to}`;
    const outExt = (output.split(".").pop() || "").toLowerCase();
    const extFolded = ({ markdown: "md", text: "txt" } as Record<string, string>)[outExt] ?? outExt;
    if (output.includes(".") && extFolded !== to)
      bad104(`convert_doc output extension .${outExt} does not match target format ${to}; rename the output or drop it — nothing was converted`);
    const abs = resolve(guard, path);
    checkFile104("convert_doc", abs, path);
    let outAbs: string;
    try {
      outAbs = guard.resolveWrite(output);
    } catch {
      throw new ToolError("outside-workspace", `output escapes the workspace: ${output}`);
    }
    if (outAbs === abs)
      bad104("convert_doc output must be a new file; the source is never overwritten");
    claim104("convert_doc", outAbs, output);
    let outcome;
    try {
      outcome = await deps.backend.run({
        command: ["pandoc", abs, "-o", outAbs],
        cwd: guard.cwd(),
        timeoutMs,
        network: deps.sandboxNetwork ?? "off",
      });
    } catch (error) {
      release104(outAbs); /* loop104: no claimed placeholder left */
      // pandoc 本体缺失时后端以 spawn-failed 直拒（ENOENT 不成
      // outcome）——与下方 exit 127 同归 module-missing。
      if (error instanceof SandboxError && error.code === "spawn-failed") {
        throw moduleMissing("pandoc");
      }
      throw error;
    }
    if (outcome.exitCode !== 0) {
      release104(outAbs); /* loop104: same-class claim cleanup */
      if (/not found|No such file/i.test(outcome.stderr) || outcome.exitCode === 127) {
        throw moduleMissing("pandoc");
      }
      throw new ToolError("convert-failed", `pandoc failed (exit ${outcome.exitCode}): ${outcome.stderr.slice(0, 300)}`);
    }
    return { text: `converted ${guard.relative(abs)} -> ${guard.relative(outAbs)}` };
  };
  registry.register(
    {
      name: "convert_doc",
      description: "Convert a document inside the workspace with pandoc (e.g. md -> docx). Reports module-missing when pandoc is absent.",
      parameters: schema104(CONVERT_SPEC104, {
        path: "Workspace document path (aliases: file, input, doc)",
        to: "Target format like 'docx' or 'md' (aliases: target, targetFormat, format)",
        output: "New workspace output path, never overwritten (aliases: out, outPath, dest)",
      }),
      source: "builtin",
      riskClass: "write",
    },
    convertDoc,
  );

  const VIEW_SPEC104 = { path: [...PATH104, "image", "photo", "picture"] };
  const viewImage: ToolExecutor = async (args, ctx) => {
    const a = args as Record<string, unknown>;
    checkUnknown104("view_image", a, VIEW_SPEC104, {
      question: "view_image only shows the image; ask your question in your reply after looking at it",
      prompt: "view_image only shows the image; there is no prompt knob",
      zoom: "the whole image is shown; there is no zoom knob",
      crop: "the whole image is shown; crop it first with process_image if needed",
      region: "the whole image is shown; crop it first with process_image if needed",
      detail: "there is no detail knob; the published image is shown as-is",
      describe: "view_image only shows the image; you describe it after looking",
    });
    const guard = guardFor(ctx);
    const path = needPath104("view_image",
      field104("view_image", a, VIEW_SPEC104, "path", foldPath104("view_image", "path")));
    const abs = resolve(guard, path);
    checkFile104("view_image", abs, path);
    const stat = statSync(abs);
    // 发布面未注入、或注入方回 undefined（晚绑定未就绪/该图不可
    // 发布）——同一条诚实回落，不许假装已展示。
    const ref = deps.publishImage?.(abs, readFileSync(abs));
    if (!ref) {
      return {
        text: `image at ${guard.relative(abs)} (${stat.size} bytes). No image publisher is wired in this assembly, so the image itself cannot be shown to the model here.`,
        details: { shown: false, bytes: stat.size },
      };
    }
    return {
      text: `image ${guard.relative(abs)} published as ${ref.ref} (${ref.url}) and attached below. Look at it and describe concretely what it shows (subjects, actions, setting, any on-screen text) before answering; do not stop at this metadata. If you cannot actually see the attached image, say so plainly instead of guessing.`, /* loopcont41 */
      details: { shown: true, ref },
      // U4 图片块（正文 ref 注记行保留作降级轨）。
      contentBlocks: [{ type: "image-ref", ref: ref.ref }],
    };
  };
  registry.register(
    {
      name: "view_image",
      description: "Show a workspace image to the vision surface: publishes it as an attachment reference (never inline base64).",
      parameters: schema104(VIEW_SPEC104, { path: "Workspace image path (aliases: file, input, image, photo, picture)" }),
      source: "builtin",
      riskClass: "read",
    },
    viewImage,
  );

  /* ---------------- loopcont40: video_understand + audio_edit ----------------
     ffmpeg/ffprobe argv through the sandbox backend (never shell),
     workspace guard first, size/timeout/concurrency gates. Frames go
     to the user's own BYOK vision model via publishImage — zero
     platform model cost; no subtitle = say so, never invent dialogue. */
  const FFMPEG_MAX_BYTES40 = 512 * 1024 * 1024;
  async function runFfmpeg40(guard: WorkspaceGuard, argv: string[], timeout: number): Promise<string> {
    await ffmpegGate40();
    try {
      let outcome;
      try {
        outcome = await deps.backend.run({
          command: argv, cwd: guard.cwd(), timeoutMs: timeout,
          network: deps.sandboxNetwork ?? "off",
        });
      } catch (error) {
        if (error instanceof SandboxError && error.code === "spawn-failed")
          throw moduleMissing(argv[0]!);
        throw error;
      }
      if (outcome.exitCode !== 0) {
        if (outcome.exitCode === 127 && /No such file/i.test(outcome.stderr))
          throw moduleMissing(argv[0]!);
        throw new ToolError("media-helper-failed",
          `${argv[0]} failed (exit ${outcome.exitCode}): ${outcome.stderr.slice(0, 300)}`);
      }
      return outcome.stdout;
    } finally {
      ffmpegRelease40();
    }
  }
  const frameTimestamps40 = (durationSec: number, count: number): number[] => {
    const n = Math.max(1, Math.min(12, Math.trunc(count) || 8));
    if (!(durationSec > 0)) return [0];
    if (n === 1) return [Math.round(durationSec / 2 * 10) / 10];
    const lo = durationSec * 0.02, hi = durationSec * 0.98;
    return Array.from({ length: n }, (_, i) =>
      Math.round((lo + (hi - lo) * i / (n - 1)) * 10) / 10);
  };
  const srtToText40 = (srt: string): string => {
    const text = srt.split(/\r?\n/)
      .filter((l) => l.trim() && !/^\d+$/.test(l.trim()) && !l.includes("-->"))
      .join("\n").replace(/<[^>]+>/g, "");
    return text.length > 20000 ? `${text.slice(0, 20000)}\n[subtitle truncated]` : text;
  };

  const VIDEO_SPEC104 = {
    path: [...PATH104, "video"],
    frames: ["frames", "frameCount", "frame_count", "count", "numFrames", "n"],
  };
  const videoUnderstand: ToolExecutor = async (args, ctx) => {
    const a = args as Record<string, unknown>;
    checkUnknown104("video_understand", a, VIDEO_SPEC104, {
      prompt: "there is no prompt knob; frames and subtitles are returned for you to describe",
      question: "there is no question knob; frames and subtitles are returned for you to describe",
      fps: "frames are sampled evenly by count (frames 1-12), not by fps",
      start: "the whole video is sampled (first 2h); trim first with audio_edit/ffmpeg tools if needed",
      end: "the whole video is sampled (first 2h); trim first if needed",
      trim: "the whole video is sampled (first 2h); trim first if needed",
      subtitles: "embedded subtitles are extracted automatically when present",
      transcribe: "speech is not transcribed here; offer the existing speech path instead",
      audio: "audio is reported as present/absent only; use audio_edit/transcription for content",
    });
    const guard = guardFor(ctx);
    const path = needPath104("video_understand",
      field104("video_understand", a, VIDEO_SPEC104, "path", foldPath104("video_understand", "path")));
    const frames104 = field104("video_understand", a, VIDEO_SPEC104, "frames", (v) => {
      const n = foldNum104("video_understand", "frames", "frames?|帧")(v);
      return n;
    });
    if (frames104 !== undefined
      && (!Number.isInteger(frames104) || frames104 < 1 || frames104 > 12))
      throw new ToolError("bad-args", "frames must be a number between 1 and 12");
    const abs = resolve(guard, path);
    checkFile104("video_understand", abs, path);
    const size = statSync(abs).size;
    if (size > FFMPEG_MAX_BYTES40)
      throw new ToolError("bad-args", `video is ${Math.round(size / 1048576)}MB; limit is 512MB — trim or compress it first`);
    const probeOut = await runFfmpeg40(guard, [
      "ffprobe", "-v", "error", "-show_entries",
      "format=duration,size:stream=index,codec_type,codec_name:stream_tags=language,title",
      "-of", "json", abs,
    ], 30_000);
    let probe: { durationSec: number; hasVideo: boolean; hasAudio: boolean;
      subtitleStreams: { index: number; codec: string; language: string }[] };
    try {
      const root = JSON.parse(probeOut) as Record<string, unknown>;
      const streams = Array.isArray(root.streams) ? root.streams as Record<string, unknown>[] : [];
      const format = (root.format ?? {}) as Record<string, unknown>;
      probe = {
        durationSec: Number(format.duration) || 0,
        hasVideo: streams.some((s) => s.codec_type === "video"),
        hasAudio: streams.some((s) => s.codec_type === "audio"),
        subtitleStreams: streams.filter((s) => s.codec_type === "subtitle").map((s) => ({
          index: Number(s.index), codec: String(s.codec_name ?? ""),
          language: String((s.tags as Record<string, unknown> | undefined)?.language ?? ""),
        })),
      };
    } catch {
      throw new ToolError("media-helper-failed", "could not read this file as media; do not describe its contents");
    }
    if (!probe.hasVideo)
      throw new ToolError("bad-args", "this file has no video stream (audio only?) — use audio_edit or transcription instead");
    const notes: string[] = [];
    const span = Math.min(probe.durationSec, 2 * 3600);
    if (probe.durationSec > 2 * 3600)
      notes.push(`Video is ${Math.round(probe.durationSec / 60)} min; frames sampled from the first 2 h only.`);
    const stamps = frameTimestamps40(span, frames104 ?? 8);
    const dirRel = `.bw-media40/${randomBytes(6).toString("base64url")}`;
    const frameRefs: { ref: string; url: string; at: number }[] = []; /* loopcont41 */
    const framePaths: string[] = [];
    for (const [i, at] of stamps.entries()) {
      const rel = `${dirRel}/frame-${String(i + 1).padStart(2, "0")}.jpg`;
      const outAbs = guard.resolveWrite(rel);
      mkdirSync(dirname(outAbs), { recursive: true });
      await runFfmpeg40(guard, [
        "ffmpeg", "-v", "error", "-ss", String(at), "-i", abs,
        "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", "-y", outAbs,
      ], 30_000);
      if (!existsSync(outAbs) || statSync(outAbs).size === 0) continue;
      framePaths.push(rel);
      const published = deps.publishImage?.(outAbs, readFileSync(outAbs));
      if (published) frameRefs.push({ ...published, at }); /* loopcont41 */
    }
    let subtitles: string | null = null;
    const sub = probe.subtitleStreams[0];
    if (sub) {
      try {
        const srtRel = `${dirRel}/subtitles.srt`;
        const srtAbs = guard.resolveWrite(srtRel);
        mkdirSync(dirname(srtAbs), { recursive: true });
        await runFfmpeg40(guard, [
          "ffmpeg", "-v", "error", "-i", abs, "-map", `0:${sub.index}`,
          "-c:s", "srt", "-y", srtAbs,
        ], 60_000);
        if (existsSync(srtAbs)) subtitles = srtToText40(readFileSync(srtAbs, "utf8")) || null;
      } catch { subtitles = null; }
    }
    if (!subtitles)
      notes.push("No embedded subtitle text: describe only what the frames show; do not invent dialogue. Offer transcription via the existing speech path if the user wants spoken content.");
    if (!frameRefs.length)
      notes.push("Frames were extracted to the workspace but no image publisher is wired, so the model cannot see them here; do not describe the picture from filenames.");
    /* loopcont41: metadata-only result text made the model report
       metadata and skip the pictures (combo40 rerun). Name every
       attached frame and order a concrete per-frame description;
       text blocks inside contentBlocks are dropped by the loop, so
       the labels must live in this text. */
    const frameGuide41 = frameRefs.length
      ? `The ${frameRefs.length} frames are attached below in order: ${frameRefs.map((r, i) => `frame ${i + 1} at ${r.at}s`).join(", ")}. Look at each frame and describe concretely what it shows (subjects, actions, setting, any on-screen text), note what changes between frames, then summarise the video. Do not stop at the metadata above. If you cannot actually see the attached frames, say so plainly instead of guessing.`
      : null;
    const lines = [
      `Video ${guard.relative(abs)}: ${Math.round(probe.durationSec)}s, audio ${probe.hasAudio ? "yes" : "no"}, ${framePaths.length} frames at ${stamps.join(", ")}s${frameRefs.length ? " (published for vision, in timestamp order)" : ""}.`,
      ...(frameGuide41 ? [frameGuide41] : []),
      ...notes,
      ...(subtitles ? [`Subtitles:\n${subtitles}`] : []),
    ];
    return {
      text: lines.join("\n"),
      details: { durationSec: probe.durationSec, hasAudio: probe.hasAudio,
        frames: framePaths, frameRefs, subtitles, notes },
      ...(frameRefs.length
        ? { contentBlocks: frameRefs.map((r) => ({ type: "image-ref" as const, ref: r.ref, mediaType: "image/jpeg" })) } /* loopcont41 */
        : {}),
      clientSummary: guard.relative(abs),
    };
  };
  registry.register(
    {
      name: "video_understand",
      description: "Understand a workspace video file: probes duration/streams, extracts up to 12 evenly spaced frames (default 8, 640px) published for your vision, and extracts embedded subtitle text when present. Then look at every attached frame and describe concretely what each shows (subjects, actions, setting, on-screen text) and what changes between frames before summarising — never report metadata alone. Describe only what frames/subtitles actually show — with no subtitles never invent dialogue (offer transcription instead). Source limit 512MB; videos over 2h are sampled from the first 2h with an explicit note. If your model cannot see images, say so and rely on subtitles/metadata only.",
      parameters: schema104(VIDEO_SPEC104, {
        path: "Workspace video path (aliases: file, input, video)",
        frames: "Frames to extract, 1-12 (default 8; aliases: frameCount, count, numFrames)",
      }),
      source: "builtin",
      riskClass: "read",
    },
    videoUnderstand,
  );


  /* loopcont45: claim the output with O_EXCL before ffmpeg runs.
     The existsSync check alone raced (two concurrent calls, same
     output, both passed, second overwrote first, both reported
     success) and a dangling symlink read as "not exists". The
     placeholder is a regular file ffmpeg -y overwrites; failure
     paths unlink it so a retry is not blocked by our own claim. */
  const claimOutput45 = (outAbs: string, output: string): void => {
    mkdirSync(dirname(outAbs), { recursive: true });
    try { closeSync(openSync(outAbs, "wx")); }
    catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === "EEXIST")
        throw new ToolError("already-exists", `output already exists: ${output}; choose a new file name (existing files are never overwritten)`);
      throw e;
    }
  };
  const releaseClaim45 = (outAbs: string): void => {
    // loop103: unlink the claimed file whatever its size — a failed
    // ffmpeg can leave a partial (>0 byte) file that otherwise
    // blocks every retry with already-exists and looks deliverable.
    // The O_EXCL claim is ours alone, so this never deletes user data.
    try { unlinkSync(outAbs); } catch { /* gone */ }
  };

  const AUDIO_CODECS40: Record<string, string> = {
    mp3: "libmp3lame", m4a: "aac", wav: "pcm_s16le", ogg: "libvorbis", flac: "flac",
  };
  const parseTs40 = (v: unknown): number | null => {
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
    if (typeof v === "string") {
      /* loop104: fullwidth digits and s/秒 suffix fold; clock parts
         after the first must be < 60 ("0:90" used to silently mean
         90s instead of refusing a malformed mm:ss). */
      const t = v.trim()
        .replace(/[０-９．：]/g, (c) => c === "．" ? "." : c === "：" ? ":"
          : String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/\s*(s|sec|secs|second|seconds|秒)$/i, "");
      if (t.includes(":")) {
        const parts = t.split(":").map((one) => one.trim() === "" ? Number.NaN : Number(one));
        if (parts.length >= 2 && parts.length <= 3
          && parts.every((n) => Number.isFinite(n) && n >= 0)
          && parts.slice(1).every((n) => n < 60))
          return parts.reduce((a, n) => a * 60 + n, 0);
        return null;
      }
      const n = t === "" ? Number.NaN : Number(t);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return null;
  };
  const AUDIO_SPEC104 = {
    path: [...PATH104, "audio"],
    op: ["op", "operation", "action", "mode"],
    output: OUT104,
    start: ["start", "startTime", "from", "begin"],
    end: ["end", "endTime", "to", "until"],
    duration: ["duration", "length"],
    format: ["format", "codec", "targetFormat"],
  };
  const audioEdit: ToolExecutor = async (args, ctx) => {
    const a = args as Record<string, unknown>;
    checkUnknown104("audio_edit", a, AUDIO_SPEC104, {
      volume: "volume/gain adjustment is not supported; loudnorm normalizes loudness",
      gain: "volume/gain adjustment is not supported; loudnorm normalizes loudness",
      speed: "speed/tempo change is not supported",
      tempo: "speed/tempo change is not supported",
      pitch: "pitch change is not supported",
      fadeIn: "fades are not supported",
      fadeOut: "fades are not supported",
      fade: "fades are not supported",
      overwrite: "existing files are never overwritten; pick a new output name",
      bitrate: "encoding bitrate is fixed by the codec defaults",
      sampleRate: "sample rate is kept from the source",
      channels: "channel layout is kept from the source",
      normalize: "use op loudnorm for loudness normalization",
    });
    const guard = guardFor(ctx);
    const path = needPath104("audio_edit",
      field104("audio_edit", a, AUDIO_SPEC104, "path", foldPath104("audio_edit", "path")));
    const op = field104("audio_edit", a, AUDIO_SPEC104, "op", (v) => {
      if (v === undefined) return undefined;
      if (typeof v !== "string")
        bad104(`audio_edit op must be trim, transcode, extract, or loudnorm, not ${Array.isArray(v) ? "an array" : typeof v}`);
      const t = (v as string).trim().toLowerCase().replace(/[\s-]+/g, "_");
      if (!t) return undefined;
      return ({
        cut: "trim", clip: "trim", convert: "transcode", reencode: "transcode",
        extract_audio: "extract", normalize: "loudnorm", loudness: "loudnorm",
      } as Record<string, string>)[t] ?? t;
    }) ?? "";
    if (!["trim", "transcode", "extract", "loudnorm"].includes(op))
      throw new ToolError("bad-args", "op must be trim, transcode, extract, or loudnorm");
    const output = field104("audio_edit", a, AUDIO_SPEC104, "output",
      foldPath104("audio_edit", "output")) ?? "";
    if (!output) throw new ToolError("bad-args", "audio_edit needs an output path (a new file; the source is never overwritten)");
    const startRaw = field104("audio_edit", a, AUDIO_SPEC104, "start", (v) => v);
    const endRaw = field104("audio_edit", a, AUDIO_SPEC104, "end", (v) => v);
    const durationRaw = field104("audio_edit", a, AUDIO_SPEC104, "duration", (v) => v);
    if (op !== "trim" && (startRaw !== undefined || endRaw !== undefined || durationRaw !== undefined))
      bad104(`audio_edit start/end/duration only apply to op trim; op ${op} uses the whole file — nothing was written`);
    const abs = resolve(guard, path);
    checkFile104("audio_edit", abs, path);
    if (statSync(abs).size > FFMPEG_MAX_BYTES40)
      throw new ToolError("bad-args", "source is over the 512MB limit");
    let outAbs: string;
    try { outAbs = guard.resolveWrite(output); }
    catch { throw new ToolError("outside-workspace", `output escapes the workspace: ${output}`); }
    if (outAbs === abs)
      throw new ToolError("bad-args", "output must be a new file; the source is never overwritten");
    /* loopcont44/45: "new file" means new — claimed O_EXCL below,
       right before ffmpeg (after validations that can throw). */
    const ext = (output.split(".").pop() || "").toLowerCase();
    const formatGiven = field104("audio_edit", a, AUDIO_SPEC104, "format", (v) => {
      if (v === undefined) return undefined;
      if (typeof v !== "string")
        bad104(`audio_edit format must be mp3/m4a/wav/ogg/flac, not ${Array.isArray(v) ? "an array" : typeof v}`);
      const t = (v as string).trim().toLowerCase().replace(/^\./, "");
      return t || undefined;
    });
    const format = formatGiven ?? ext;
    const codec = AUDIO_CODECS40[format];
    if (!codec)
      throw new ToolError("bad-args", `unsupported output format ".${ext}"; use mp3/m4a/wav/ogg/flac`);
    if (!AUDIO_CODECS40[ext] || ext !== format)
      bad104(`audio_edit format ${format} does not match output extension .${ext}; rename the output to .${format} or drop format — nothing was written`);
    /* loopcont41: ffmpeg exits 0 with a header-only file when trim
       start is past the end (76B wav, duration N/A) — probe the
       source first, refuse start >= duration, and probe the output
       so an empty result can never report success. */
    const probeDur41 = async (file: string): Promise<number | null> => {
      try {
        const out = await runFfmpeg40(guard, [
          "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", file,
        ], 30_000);
        const d = Number((JSON.parse(out) as { format?: { duration?: unknown } }).format?.duration);
        return Number.isFinite(d) && d > 0 ? d : null;
      } catch (e) {
        if (e instanceof ToolError && e.code === "module-missing") throw e;
        return null;
      }
    };
    const argv = ["ffmpeg", "-v", "error", "-i", abs, "-vn"];
    if (op === "trim") {
      const start = parseTs40(startRaw ?? 0);
      const end = parseTs40(endRaw);
      const duration = parseTs40(durationRaw);
      if (start === null) throw new ToolError("bad-args", "trim start must be seconds or mm:ss");
      if (endRaw !== undefined && end === null) throw new ToolError("bad-args", "trim end must be seconds or mm:ss");
      if (durationRaw !== undefined && duration === null) throw new ToolError("bad-args", "trim duration must be seconds or mm:ss");
      if (end === null && duration === null) throw new ToolError("bad-args", "trim needs end or duration");
      if (end !== null && duration !== null && Math.abs(end - (start + duration)) > 0.001)
        bad104(`audio_edit trim got both end ${end}s and duration ${duration}s from start ${start}s, which disagree; send one — nothing was written`);
      if (end !== null && end <= start) throw new ToolError("bad-args", "trim end must be after start");
      if (duration !== null && duration <= 0) throw new ToolError("bad-args", "trim duration must be > 0");
      const srcDur = await probeDur41(abs);
      if (srcDur !== null && start >= srcDur)
        throw new ToolError("bad-args",
          `trim start ${start}s is at or after the end of the source (${Math.round(srcDur * 1000) / 1000}s); give a start inside the file`);
      argv.push("-ss", String(start), ...(end !== null ? ["-to", String(end)] : ["-t", String(duration)]));
    }
    if (op === "loudnorm") argv.push("-af", "loudnorm=I=-16:TP=-1.5:LRA=11");
    argv.push("-c:a", codec, "-y", outAbs);
    claimOutput45(outAbs, output);
    try { await runFfmpeg40(guard, argv, 180_000); }
    catch (e) { releaseClaim45(outAbs); throw e; }
    if (!existsSync(outAbs) || statSync(outAbs).size === 0) {
      releaseClaim45(outAbs); /* loop103: same-class claim cleanup */
      throw new ToolError("media-helper-failed", "ffmpeg produced no output (no audio stream?)");
    }
    const outDur = await probeDur41(outAbs);
    if (outDur === null) {
      try { unlinkSync(outAbs); } catch { /* already gone */ }
      throw new ToolError("media-helper-failed",
        "ffmpeg produced an empty audio file (no audio in that range?); nothing was delivered — check start/end against the source duration");
    }
    const rel = guard.relative(outAbs);
    const bytes = statSync(outAbs).size;
    return {
      text: `Audio ${op} done: ${rel} (${bytes} bytes, ${format}). It is in the conversation file card and the file library.${op === "loudnorm" ? " Loudness normalization is single-pass EBU R128 (approximate)." : ""}`,
      details: { path: rel, op, format, bytes },
      clientDetails: { v: 1, kind: "rich-card", blocks: [{ t: "file", ref: { file: rel } }] },
      clientSummary: rel,
    };
  };
  registry.register(
    {
      name: "audio_edit",
      description: "Edit audio in the workspace with ffmpeg: trim {start, end|duration} (seconds or mm:ss), transcode {format}, extract (audio track out of a video), loudnorm (EBU R128 single-pass loudness normalize). Output is always a NEW workspace file (mp3/m4a/wav/ogg/flac); the source is never overwritten. Delivered as a file card.",
      parameters: schema104(AUDIO_SPEC104, {
        path: "Workspace audio/video path (aliases: file, input, audio)",
        op: "trim, transcode, extract, or loudnorm (aliases: operation, action, mode)",
        output: "New workspace output path mp3/m4a/wav/ogg/flac, never overwritten (aliases: out, outPath, dest)",
        start: "trim start: seconds or mm:ss (aliases: startTime, from)",
        end: "trim end: seconds or mm:ss (aliases: endTime, to, until)",
        duration: "trim length: seconds or mm:ss (alias: length)",
        format: "mp3/m4a/wav/ogg/flac, must match output extension (aliases: codec, targetFormat)",
      }),
      source: "builtin",
      riskClass: "write",
    },
    audioEdit,
  );

  /* ---------------- loopcont43: compose_video ----------------
     Local slideshow composition (REPORT42-exp A5): images +
     optional captions (mov_text track) + optional audio -> mp4 via
     the same ffmpeg gate. This is composition, not AI generation,
     and the result text says so. */

  /* loop103: compose_video parameter surface. Baseline probe
     (loop102 dist, temp workspace, real ffmpeg, zero network):
     every alias (imagePaths/out/…) was refused by executor and
     schema alike; unknown fields were silently IGNORED giving the
     wrong video (resolution/fps/format/overwrite/music produced a
     plain 1280x720 mp4 with no music); captions as one string and
     audio as an object were silently DROPPED (no subtitle track,
     no soundtrack); a caption object burned "[object Object]" into
     the subtitle track; secondsPerImage:true silently meant 1s and
     "0.5" passed the executor but not the schema; effect "Zoom",
     output with surrounding spaces, and markdown copy-shape image
     paths were refused. Aliases fold, copy shapes fold, unknown/
     conflicting/out-of-range refuse by name BEFORE any claim or
     ffmpeg run (zero mutation on refusal), caps stated. Ordinary
     canonical calls return identical text/details. */
  const COMPOSE_ALIASES103: Record<string, string[]> = {
    images: ["images", "imagePaths", "image_paths", "photos", "pictures", "slides"],
    output: ["output", "out", "outPath", "outputPath", "file"],
    secondsPerImage: ["secondsPerImage", "seconds_per_image", "durationPerImage", "perImageSeconds", "interval"],
    captions: ["captions", "caption", "subtitles", "subtitle"],
    audio: ["audio", "audioPath", "music", "soundtrack", "bgm"],
    effect: ["effect", "effects", "animation"],
  };
  const badCompose103 = (message: string): never => {
    throw new ToolError("bad-args", message);
  };
  const foldPath103 = (v: unknown, field: string): string | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "string")
      return badCompose103(`compose_video ${field} must be a workspace path string`);
    const t = v.replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f\ufeff]/g, "")
      .trim().replace(/^`+|`+$/g, "").replace(/^["']|["']$/g, "").trim();
    if (!t) return badCompose103(`compose_video ${field} must not be blank; omit it or send a workspace path`);
    if ([...t].length > 1000)
      badCompose103(`compose_video ${field} path is too long (${[...t].length} > 1000 chars)`);
    return t;
  };
  const composeArgs103 = (args: Record<string, unknown>) => {
    const allowed = Object.values(COMPOSE_ALIASES103).flat();
    const hints: Record<string, string> = {
      resolution: "output is fixed 1280x720", width: "output is fixed 1280x720",
      height: "output is fixed 1280x720", fps: "frame rate is fixed by the composer",
      format: "output is always .mp4", container: "output is always .mp4",
      codec: "output is always .mp4 (h264)", overwrite: "existing files are never overwritten; pick a new output name",
      replace: "existing files are never overwritten; pick a new output name",
      transition: "only effect none/zoom exists; there are no transitions",
      loop: "the slideshow plays once; there is no loop knob",
      quality: "encoding quality is fixed", crf: "encoding quality is fixed",
      title: "there is no title overlay; use captions per image",
      prompt: "this is local slideshow composition, not AI video generation",
      voice: "narration is not synthesized; pass an audio file via audio",
      tts: "narration is not synthesized; pass an audio file via audio",
      narration: "narration is not synthesized; pass an audio file via audio",
    };
    const extra = Object.keys(args).filter((k) => !allowed.includes(k) && args[k] !== undefined);
    if (extra.length) {
      const hinted = extra.filter((k) => hints[k]).map((k) => `${k}: ${hints[k]}`);
      badCompose103(`compose_video unknown field(s) ${extra.join(", ")} — allowed: ${Object.keys(COMPOSE_ALIASES103).join(", ")} (plus aliases)`
        + (hinted.length ? ` (${hinted.join("; ")})` : "") + "; nothing was composed");
    }
    const pick = (field: string): unknown => {
      const present = COMPOSE_ALIASES103[field]!
        .filter((n) => args[n] !== undefined)
        .map((n) => [n, args[n]] as const);
      if (!present.length) return undefined;
      const shapes = [...new Set(present.map(([, v]) => JSON.stringify(v)))];
      if (shapes.length > 1)
        badCompose103(`compose_video got different ${field} values via ${present.map(([n]) => n).join(", ")}; send one — nothing was composed`);
      return present[0]![1];
    };
    const rawImages = pick("images");
    const imageList: unknown[] = rawImages === undefined ? []
      : Array.isArray(rawImages) ? rawImages : [rawImages];
    const images = imageList.map((v, i) => foldPath103(v, `images[${i}]`)!);
    if (!images.length || images.length > 30)
      badCompose103("compose_video needs 1-30 workspace image paths");
    const output = foldPath103(pick("output"), "output") ?? "";
    if (!/\.mp4$/i.test(output))
      badCompose103("compose_video output must be a new .mp4 workspace path");
    const rawPer = pick("secondsPerImage");
    let per = 3;
    if (rawPer !== undefined) {
      if (typeof rawPer === "number") per = rawPer;
      else if (typeof rawPer === "string") {
        const t = rawPer.trim()
          .replace(/[０-９．]/g, (c) => c === "．" ? "." : String.fromCharCode(c.charCodeAt(0) - 0xfee0))
          .replace(/\s*(s|sec|secs|second|seconds|秒)$/i, "");
        per = t === "" ? Number.NaN : Number(t);
      } else {
        badCompose103(`compose_video secondsPerImage must be a number of seconds (0.5-10), not ${Array.isArray(rawPer) ? "an array" : typeof rawPer}`);
      }
      if (!Number.isFinite(per) || per < 0.5 || per > 10)
        badCompose103("secondsPerImage must be between 0.5 and 10");
    }
    const rawCaptions = pick("captions");
    let captions: string[] = [];
    if (rawCaptions !== undefined) {
      const list: unknown[] = Array.isArray(rawCaptions) ? rawCaptions : [rawCaptions];
      if (!Array.isArray(rawCaptions) && images.length > 1)
        badCompose103(`compose_video captions as one string only fits a single image; send one caption per image (${images.length} images)`);
      captions = list.map((v, i) => {
        if (v === null || v === undefined) return "";
        if (typeof v === "string") return v.replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f\ufeff]/g, "");
        if (typeof v === "number" && Number.isFinite(v)) return String(v);
        return badCompose103(`compose_video captions[${i}] must be a caption string (empty string for none)`);
      });
      if (captions.length && captions.length !== images.length)
        badCompose103("captions must have exactly one entry per image (empty string for none)");
      if (captions.some((c) => c.length > 200))
        badCompose103("each caption is capped at 200 chars");
    }
    const audio = foldPath103(pick("audio"), "audio");
    const rawEffect = pick("effect");
    let effect = "none";
    if (rawEffect !== undefined) {
      if (typeof rawEffect !== "string")
        badCompose103('compose_video effect must be "none" or "zoom"');
      const t = (rawEffect as string).trim().toLowerCase();
      if (["none", "static", "still", "off", ""].includes(t)) effect = "none";
      else if (["zoom", "ken-burns", "kenburns", "ken burns", "slow-zoom", "slow zoom"].includes(t)) effect = "zoom";
      else badCompose103('effect must be "none" or "zoom"');
    }
    return { images, output, per, captions, audio, effect };
  };
  const composeVideo43: ToolExecutor = async (args, ctx) => {
    const guard = guardFor(ctx);
    const { images, output, per, captions, audio, effect } =
      composeArgs103(args as Record<string, unknown>);
    const totalSec = per * images.length;
    if (totalSec > 180)
      throw new ToolError("bad-args", `total duration ${totalSec}s exceeds the 180s cap; use fewer images or shorter secondsPerImage`);
    let outAbs: string;
    try { outAbs = guard.resolveWrite(output); }
    catch { throw new ToolError("outside-workspace", `output escapes the workspace: ${output}`); }
    /* loopcont44/45 P1: NEW .mp4 only — O_EXCL claim below. */
    const imgAbs = images.map((p) => {
      if (!/\.(png|jpe?g|webp)$/i.test(p))
        throw new ToolError("bad-args", `not a supported image (png/jpg/webp): ${p}`);
      const abs = resolve(guard, p);
      if (statSync(abs).size > FFMPEG_MAX_BYTES40)
        throw new ToolError("bad-args", `image over the 512MB limit: ${p}`);
      if (abs === outAbs)
        throw new ToolError("bad-args", "output must be a new file; sources are never overwritten");
      return abs;
    });
    let audioAbs: string | null = null;
    if (audio) {
      audioAbs = resolve(guard, audio);
      if (statSync(audioAbs).size > FFMPEG_MAX_BYTES40)
        throw new ToolError("bad-args", "audio is over the 512MB limit");
      if (audioAbs === outAbs)
        throw new ToolError("bad-args", "output must be a new file; sources are never overwritten");
    }
    const zoom = effect === "zoom";
    // Concat list + optional SRT in a scratch dir inside the workspace.
    const dirRel = `.bw-media40/compose-${randomBytes(6).toString("base64url")}`;
    const listAbs = guard.resolveWrite(`${dirRel}/list.txt`);
    const scratchAbs44 = dirname(listAbs);
    mkdirSync(scratchAbs44, { recursive: true });
    /* loopcont44: scratch (concat list + captions.srt) is removed
       on success AND failure — it used to accumulate forever and
       caption text rode along in workspace packages. */
    try {
    const esc = (p: string) => p.replace(/'/g, "'\\''");
    writeFileSync(listAbs,
      imgAbs.map((abs) => `file '${esc(abs)}'\nduration ${per}`).join("\n")
      + `\nfile '${esc(imgAbs[imgAbs.length - 1]!)}'\n`);
    let srtAbs: string | null = null;
    if (captions.some((c) => c.trim())) {
      srtAbs = guard.resolveWrite(`${dirRel}/captions.srt`);
      const ts = (sec: number) => {
        const ms = Math.round(sec * 1000);
        const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
        const m = String(Math.floor(ms / 60000) % 60).padStart(2, "0");
        const s = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
        return `${h}:${m}:${s},${String(ms % 1000).padStart(3, "0")}`;
      };
      writeFileSync(srtAbs, captions.map((c, i) =>
        `${i + 1}\n${ts(i * per)} --> ${ts((i + 1) * per)}\n${c.replace(/\s*\n\s*/g, " ")}\n`).join("\n"));
    }
    const vf = zoom
      ? `scale=2560:1440:force_original_aspect_ratio=increase,crop=2560:1440,zoompan=z='min(zoom+0.0015,1.5)':d=${Math.round(per * 30)}:s=1280x720:fps=30,format=yuv420p`
      : "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p";
    const argv = ["ffmpeg", "-v", "error", "-f", "concat", "-safe", "0", "-i", listAbs];
    if (audioAbs) argv.push("-i", audioAbs);
    if (srtAbs) argv.push("-i", srtAbs);
    argv.push("-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23");
    if (audioAbs) argv.push("-map", "0:v", "-map", "1:a", "-c:a", "aac", "-shortest");
    if (srtAbs) argv.push("-map", `${audioAbs ? 2 : 1}:s`, "-c:s", "mov_text");
    argv.push("-t", String(totalSec), "-movflags", "+faststart", "-y", outAbs);
    claimOutput45(outAbs, output);
    try { await runFfmpeg40(guard, argv, 300_000); }
    catch (e) { releaseClaim45(outAbs); throw e; }
    if (!existsSync(outAbs) || statSync(outAbs).size === 0) {
      releaseClaim45(outAbs); /* loop103: no claimed placeholder left */
      throw new ToolError("media-helper-failed", "ffmpeg produced no video; check the images are readable");
    }
    // Probe the result: an empty/header-only mp4 must never pass.
    let durationSec = 0;
    try {
      const probeOut = await runFfmpeg40(guard, [
        "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", outAbs,
      ], 30_000);
      durationSec = Number((JSON.parse(probeOut) as { format?: { duration?: unknown } }).format?.duration) || 0;
    } catch (e) {
      if (e instanceof ToolError && e.code === "module-missing") throw e;
    }
    if (!(durationSec > 0)) {
      try { unlinkSync(outAbs); } catch { /* already gone */ }
      throw new ToolError("media-helper-failed", "composed video has no playable duration; nothing was delivered");
    }
    const rel = guard.relative(outAbs);
    const bytes = statSync(outAbs).size;
    return {
      text: `Composed video (local slideshow composition, not AI-generated): ${rel} — ${images.length} image(s) × ${per}s = ${Math.round(durationSec * 10) / 10}s, 1280×720 mp4 (${bytes} bytes)${audioAbs ? ", with audio track" : ""}${srtAbs ? ", captions as a subtitle track (enable subtitles in the player)" : ""}. It is in the conversation file card and the file library.`,
      details: { path: rel, images: images.length, secondsPerImage: per, durationSec, bytes,
        hasAudio: !!audioAbs, hasCaptions: !!srtAbs, effect: zoom ? "zoom" : "none" },
      clientDetails: { v: 1, kind: "rich-card", blocks: [{ t: "file", ref: { file: rel } }] },
      clientSummary: rel,
    };
    } finally {
      try { rmSync(scratchAbs44, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  };
  registry.register(
    {
      name: "compose_video",
      description: "Compose a slideshow video locally with ffmpeg (no AI generation, no key, no platform cost): 1-30 workspace images (png/jpg/webp) shown secondsPerImage each (0.5-10, default 3, total ≤180s) at 1280×720 into a new .mp4, with optional per-image captions (subtitle track), optional audio track, and optional slow-zoom (Ken Burns) effect. Delivered as a file card. For AI-generated video this tool does not apply — say so instead of faking it.",
      parameters: {
        type: "object",
        properties: {
          images: { description: "Workspace image paths in order (1-30; one path string also accepted; aliases: imagePaths, photos, pictures, slides)" },
          imagePaths: { description: "Alias of images" },
          image_paths: { description: "Alias of images" },
          photos: { description: "Alias of images" },
          pictures: { description: "Alias of images" },
          slides: { description: "Alias of images" },
          output: { description: "New .mp4 workspace path (aliases: out, outPath, outputPath, file)" },
          out: { description: "Alias of output" },
          outPath: { description: "Alias of output" },
          outputPath: { description: "Alias of output" },
          file: { description: "Alias of output" },
          secondsPerImage: { description: "0.5-10, default 3 (numeric string accepted; aliases: durationPerImage, perImageSeconds, interval)" },
          seconds_per_image: { description: "Alias of secondsPerImage" },
          durationPerImage: { description: "Alias of secondsPerImage" },
          perImageSeconds: { description: "Alias of secondsPerImage" },
          interval: { description: "Alias of secondsPerImage" },
          captions: { description: "One caption per image (empty string for none); becomes a subtitle track (aliases: caption, subtitles, subtitle)" },
          caption: { description: "Alias of captions" },
          subtitles: { description: "Alias of captions" },
          subtitle: { description: "Alias of captions" },
          audio: { description: "Optional workspace audio file for the soundtrack (aliases: audioPath, music, soundtrack, bgm)" },
          audioPath: { description: "Alias of audio" },
          music: { description: "Alias of audio" },
          soundtrack: { description: "Alias of audio" },
          bgm: { description: "Alias of audio" },
          effect: { description: "none or zoom (slow Ken Burns zoom; aliases: effects, animation)" },
          effects: { description: "Alias of effect" },
          animation: { description: "Alias of effect" },
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    composeVideo43,
  );
}
