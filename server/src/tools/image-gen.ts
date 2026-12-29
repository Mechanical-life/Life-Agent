// 生图 slot（身体接续批，P-肢07 框架侧）：generate_image /
// edit_image 两件内置工具，经**部署配置**的 OpenAI 兼容 images
// 端点出图（选型定版见 B6 报告 §三补注：框架不内置厂商、不持
// 平台钥、BYOK 不扣积分）。
//
// 常开口径（用户 2026-12-02 裁定「直接开着，没有开关了」＋同日
// 产品原则：功能不做开关）：两件工具**无条件注册**，不设任何
// 启用开关（env 开关／设置面开关／治理轨开关一概没有）。后端
// 未配置时工具照样在册，**调用**响亮失败——ToolError
// image-backend-unconfigured＋人话说明（生图服务尚未配置），
// 不许静默、不许假装成功、更不许退化成工具缺席。
//
// 配置面两轨（2026-12-14 图片直通批）：(1) 用户自带——设置里填的
// OpenAI 兼容端点/钥匙/模型随 run 逐次下发（ToolCallContext.
// imageCred，只在内存、永不落盘/入日志/进模型面），优先于部署
// 配置，生成按用户自己的服务商计费；(2) 部署 env AF_IMAGE_*
// （装配侧读）。两轨都无＝响亮失败。方言钉死（OpenAI
// images 形态）：
//   生成 POST {base}/images/generations，JSON {model, prompt,
//     n, size?, response_format:"b64_json"}；
//   编辑 POST {base}/images/edits，multipart {image, model,
//     prompt, size?, response_format:"b64_json"}；
//   应答 {data:[{b64_json}|{url}]}——两种载荷都收（有的厂商无视
//     response_format 只回 url）；url 形要再下载，下载同样过围栏
//     与类型/大小校验。
// 硬要求逐条（B6 §三补注）：
//   · 端点与下载 URL 都走既有出站围栏 checkAuxFetchUrl（https＋
//     公网字面关，SSRF/私网拒）；
//   · 应答验真实类型（字节嗅探，只收 png/jpeg/gif/webp）＋大小
//     上限（单张 10MB、单次至多 4 张）；
//   · 生成内容按**不可信输入**处理：落盘与回执元数据标来源
//     （provider=部署配置的生图端点、model 名），回执正文亦明示
//     「AI 生成」——不许冒充照片/截图；
//   · 失败响亮分类（见各 ToolError code），绝不假装出图成功；
//     部分失败（n 张里坏 k 张）回可用张＋如实计数。

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { WorkspaceGuard } from "../sandbox/workspace.js";
import { sniffImageFormat } from "../runtime/image-normalize.js";
import {
  auxAlias98,
  auxBad98,
  auxInt98,
  auxProp98,
  auxUnknown98,
  checkAuxFetchUrl,
} from "./aux-fetch.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolCallContext } from "./types.js";

export interface ImageGenConfig {
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs: number;
  /** loop178: 用户设置里的默认生图尺寸；工具未显式传 size 时用它。 */
  size?: string;
}

export interface ImageGenToolDeps {
  /** 部署配置的生图后端；缺席＝未配置——工具照常注册，调用时响亮失败（image-backend-unconfigured）。 */
  config?: ImageGenConfig;
  /** 未配置的问题清单（imageGenConfigFromEnv 的 problems），供未配置错误的人话说明。 */
  problems?: string[];
  guardFor: (ctx: ToolCallContext) => WorkspaceGuard;
  /** 与 eye/view_image 同一附件发布面；未接线时图只落盘、回执明示未呈现。 */
  publishImage?: (bytes: Buffer) => { ref: string; url: string } | undefined;
  /** 测试注入点；缺省全球 fetch。 */
  fetchImpl?: typeof fetch;
}

const MAX_IMAGES_PER_CALL = 4;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;

const FORMAT_EXT: Record<string, string> = {
  png: "png",
  jpeg: "jpg",
  gif: "gif",
  webp: "webp",
};
const FORMAT_MIME: Record<string, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** env → 配置（装配侧用）：缺 base/model 即未配（回 undefined＋问题清单，供启动日志与未配置错误说明）。 */
export function imageGenConfigFromEnv(env: NodeJS.ProcessEnv): {
  config?: ImageGenConfig;
  problems: string[];
} {
  const problems: string[] = [];
  const baseUrl = (env.AF_IMAGE_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const model = (env.AF_IMAGE_MODEL ?? "").trim();
  if (!baseUrl) problems.push("AF_IMAGE_BASE_URL not set");
  if (!model) problems.push("AF_IMAGE_MODEL not set");
  if (problems.length > 0) return { problems };
  const timeoutRaw = env.AF_IMAGE_TIMEOUT_MS;
  const timeoutMs = timeoutRaw ? Number(timeoutRaw) : NaN;
  return {
    config: {
      baseUrl,
      ...(env.AF_IMAGE_API_KEY ? { apiKey: env.AF_IMAGE_API_KEY } : {}),
      model,
      timeoutMs:
        typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0
          ? timeoutMs
          : DEFAULT_TIMEOUT_MS,
    },
    problems,
  };
}

function fenceUrl(raw: string, what: string): URL {
  const verdict = checkAuxFetchUrl(raw);
  if (!verdict.ok) {
    throw new ToolError(
      "image-endpoint-url-refused",
      `${what} refused by the outbound fence (${verdict.reason}) — image endpoints must be public https URLs`,
    );
  }
  return verdict.url;
}

interface DecodedImage {
  bytes: Buffer;
  format: string;
}

function decodePayload(bytes: Buffer, what: string): DecodedImage {
  if (bytes.length === 0) {
    throw new ToolError("image-payload-invalid", `${what}: empty payload`);
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ToolError(
      "image-payload-invalid",
      `${what}: payload is ${bytes.length} bytes, over the ${MAX_IMAGE_BYTES}-byte per-image cap`,
    );
  }
  const format = sniffImageFormat(bytes);
  if (!format || !(format in FORMAT_EXT)) {
    throw new ToolError(
      "image-payload-invalid",
      `${what}: payload is not a PNG/JPEG/GIF/WebP image (sniffed: ${format ?? "unknown"}) — refusing to save or show it`,
    );
  }
  return { bytes, format };
}

/* loop100: generate_image/edit_image parameter surface. Baseline
   probe (loop99 dist, fake fetchImpl + guard in tmp, zero network):
   prompt aliases description/text/instruction and edit path aliases
   file/image were dropped ("needs a non-empty prompt" / "needs both
   a workspace image path and a prompt"); n:"2" silently became 1,
   n:10 silently clamped to 4, n:0 became 1 and n:2.9 floored to 2;
   size "1024×1536"/"1024*1536" went upstream verbatim, size:"banana"
   was sent to the paid endpoint unchecked, size as {width,height}
   and the dimensions alias were silently dropped (default size
   used); unknown model/quality/seed/negative_prompt/style/
   output_format/background (generate) and mask/n/model (edit) were
   silently ignored while the call burned a backend request, so the
   model believed they were honoured; a 20001-char prompt was sent
   unbounded; dual prompt+description with different values silently
   took prompt. Aliases fold, size copy-shapes fold to WxH (or the
   endpoint's "auto"), unknown/conflicting/out-of-range refuse by
   name BEFORE the backend is resolved or any fetch is made (zero
   backend calls on refusal), prompt cap refuses instead of sending.
   Ordinary canonical calls send the identical upstream body and
   return identical text/details. Helpers reuse the aux-fetch base
   (auxAlias98/auxUnknown98/auxInt98), one copy only. */
const IMG_PROMPT_FIELDS100 = ["prompt", "description", "text", "instruction", "instructions"];
const IMG_N_FIELDS100 = ["n", "count", "num_images", "numImages", "number_of_images"];
const IMG_SIZE_FIELDS100 = ["size", "dimensions", "dimension", "resolution"];
const IMG_PATH_FIELDS100 = ["path", "file", "image", "input", "source", "source_path", "image_path", "file_path"];
const IMG_MAX_PROMPT100 = 20000;

function imgPrompt100(tool: string, args: Record<string, unknown>): string {
  const raw = auxAlias98(args, IMG_PROMPT_FIELDS100, "prompt");
  let prompt: string;
  if (typeof raw === "string") prompt = raw.trim();
  else if (Array.isArray(raw) && raw.length > 0 && raw.every((part) => typeof part === "string"))
    prompt = raw.map((part) => (part as string).trim()).filter(Boolean).join(" ");
  else if (raw === undefined) prompt = "";
  else return auxBad98(`${tool} prompt must be a string (aliases: ${IMG_PROMPT_FIELDS100.slice(1).join(", ")})`);
  if (prompt.length > IMG_MAX_PROMPT100)
    auxBad98(`${tool} prompt is too long (${prompt.length} chars, max ${IMG_MAX_PROMPT100}); shorten it — long prompts are refused, not truncated or sent`);
  return prompt;
}

function imgSize100(tool: string, args: Record<string, unknown>): string | undefined {
  const raw = auxAlias98(args, IMG_SIZE_FIELDS100, "size");
  if (raw === undefined) return undefined;
  let size = "";
  if (typeof raw === "string") {
    const t = raw.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, "");
    if (t === "auto") return "auto";
    if (t === "square") size = "1024x1024";
    else if (t === "portrait" || t === "vertical") size = "1024x1536";
    else if (t === "landscape" || t === "horizontal") size = "1536x1024";
    else size = t.replace(/[×*✕]/g, "x");
  } else if (Array.isArray(raw) && raw.length === 2) {
    size = `${String(raw[0])}x${String(raw[1])}`;
  } else if (typeof raw === "object" && raw !== null) {
    const rec = raw as Record<string, unknown>;
    const w = rec.width ?? rec.w;
    const h = rec.height ?? rec.h;
    if (w !== undefined && h !== undefined) size = `${String(w)}x${String(h)}`;
  }
  if (!/^[1-9][0-9]{1,4}x[1-9][0-9]{1,4}$/.test(size))
    auxBad98(`${tool} size ${JSON.stringify(raw)?.slice(0, 80)} is not shaped like 1024x1536 (or "auto"); fix it or omit size to use the user's default — an unusable size is refused here, not sent to the image endpoint`);
  return size;
}

function imgPath100(args: Record<string, unknown>): string {
  const raw = auxAlias98(args, IMG_PATH_FIELDS100, "path");
  if (typeof raw === "string") return raw.trim();
  if (Array.isArray(raw) && raw.length === 1 && typeof raw[0] === "string") return raw[0].trim();
  if (typeof raw === "object" && raw !== null) {
    const rec = raw as Record<string, unknown>;
    const inner = rec.path ?? rec.file ?? rec.image;
    if (typeof inner === "string") return inner.trim();
  }
  if (raw === undefined) return "";
  return auxBad98(`edit_image path must be a workspace path string (aliases: ${IMG_PATH_FIELDS100.slice(1).join(", ")})`);
}

/** No-op spellings of fixed behaviour pass; anything else that names
    a capability this surface does not have refuses by name. Returns
    the args minus the consumed no-op fields. */
function imgNoOps100(tool: string, args: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...args };
  const rf = rest.response_format;
  if (rf !== undefined && rf !== null && rf !== "") {
    if (typeof rf === "string" && rf.normalize("NFKC").trim().toLowerCase() === "b64_json")
      delete rest.response_format;
    else
      auxBad98(`${tool} response_format ${JSON.stringify(rf)?.slice(0, 80)} is not supported — results always come back inline (b64_json) and are saved under images/; omit response_format`);
  }
  if (tool === "edit_image") {
    const nRaw = auxAlias98(rest, IMG_N_FIELDS100, "n");
    if (nRaw !== undefined) {
      if (auxInt98(nRaw, "edit_image n", 1, MAX_IMAGES_PER_CALL) === 1) {
        for (const f of IMG_N_FIELDS100) delete rest[f];
      } else {
        auxBad98("edit_image returns exactly one edited image; n/count above 1 is not supported — call edit_image again for another variant");
      }
    }
  }
  return rest;
}

const IMG_HINTS100: Record<string, string> = {
  model: "the image model is chosen in Settings → Image generation (or the deployment config), not per call; a model field is not read",
  quality: "quality is not a supported option here; describe the detail level in the prompt instead",
  style: "style is not a supported option here; describe the style in the prompt instead",
  seed: "seed is not supported by this surface; results are not reproducible by seed",
  negative_prompt: "negative_prompt is not supported; state what to avoid inside the prompt itself",
  negativePrompt: "negativePrompt is not supported; state what to avoid inside the prompt itself",
  background: "background is not a supported option here; describe the background in the prompt instead",
  output_format: "the saved format follows what the endpoint returns (png/jpeg/gif/webp); output_format is not read",
  format: "the saved format follows what the endpoint returns (png/jpeg/gif/webp); a format field is not read",
  aspect_ratio: "use size as WxH instead, e.g. size \"1536x1024\" for landscape",
  aspectRatio: "use size as WxH instead, e.g. size \"1536x1024\" for landscape",
  mask: "masked edits are not supported by this surface; describe the region to change in the prompt",
  api_key: "never pass an image API key in a tool call; the user sets their endpoint in Settings → Image generation",
  apiKey: "never pass an image API key in a tool call; the user sets their endpoint in Settings → Image generation",
  base_url: "the image endpoint is set in Settings → Image generation, not per call",
  endpoint: "the image endpoint is set in Settings → Image generation, not per call",
  output: "the save path is chosen by the system under images/; an output field is not accepted",
  output_path: "the save path is chosen by the system under images/; an output_path field is not accepted",
  filename: "the save path is chosen by the system under images/; a filename field is not accepted",
};

export function registerImageGenTools(registry: ToolRegistry, deps: ImageGenToolDeps): void {
  const fetchImpl = deps.fetchImpl ?? fetch;

  /**
   * 后端关口：未配置时每次调用都从这里响亮失败——工具常开
   * 在册，但没有后端就明说没有后端（image-backend-unconfigured），
   * 绝不静默、绝不假装出图。
   */
  interface ResolvedBackend {
    config: ImageGenConfig;
    source: "user" | "deployment";
    host: string;
  }

  /**
   * 后端解析：本 run 带用户自带凭据就用用户的（端点同样过出站
   * 围栏——https＋公网，私网/明文一律拒，钥匙绝不发往围栏外）；
   * 形状非法响亮失败、绝不静默回退部署钥（烧谁的账不许有惊喜）。
   * 无用户凭据才看部署配置；都没有＝未配置响亮失败。
   */
  function resolveBackend(ctx: ToolCallContext): ResolvedBackend {
    const user = ctx.imageCred;
    if (user !== undefined) {
      const baseUrl = String(user.baseUrl ?? "").trim().replace(/\/+$/, "");
      const model = String(user.model ?? "").trim();
      const key = String(user.key ?? "").trim();
      if (!baseUrl || !model || !key || baseUrl.length > 500 || model.length > 200 || key.length > 512) {
        throw new ToolError(
          "image-cred-invalid",
          "the user's own image endpoint settings are incomplete or too long (endpoint, key and model are all required) — nothing was generated; ask the user to check Settings → Image generation",
        );
      }
      /* loop178: 默认尺寸形状再验一道（协议层已验；直注 ctx 的
         其它路径同样不许把任意串塞进上游请求）。非法响亮失败，
         不静默忽略——用户选了竖版却出方图是最难查的假象。 */
      const size = typeof user.size === "string" ? user.size.trim() : "";
      if (size && !/^[1-9][0-9]{1,4}x[1-9][0-9]{1,4}$/.test(size)) {
        throw new ToolError(
          "image-cred-invalid",
          "the user's saved image size is not shaped like 1024x1536 — nothing was generated; ask the user to re-pick it in Settings → Image generation",
        );
      }
      const url = fenceUrl(baseUrl, "the user's image endpoint");
      if (url.username || url.password) {
        throw new ToolError("image-cred-invalid", "the user's image endpoint must not embed credentials in the URL — nothing was generated");
      }
      return {
        config: { baseUrl, apiKey: key, model, timeoutMs: DEFAULT_TIMEOUT_MS, ...(size ? { size } : {}) }, /* loop178 */
        source: "user",
        host: url.hostname,
      };
    }
    if (!deps.config) {
      const why = deps.problems && deps.problems.length > 0 ? deps.problems.join("; ") : "AF_IMAGE_BASE_URL / AF_IMAGE_MODEL not set";
      throw new ToolError(
        "image-backend-unconfigured",
        `no image backend is available for this run: the platform image service is not configured (${why}) and the user has not set their own image endpoint — nothing was generated or edited. The user can add their own OpenAI-compatible image endpoint (endpoint, key, model) in Settings → Image generation, billed by their provider; or the operator can configure AF_IMAGE_BASE_URL / AF_IMAGE_MODEL.`,
      );
    }
    let host = "";
    try { host = new URL(deps.config.baseUrl).hostname; } catch { /* fence below reports */ }
    return { config: deps.config, source: "deployment", host };
  }

  const endpoint = (backend: ResolvedBackend, path: string): URL =>
    fenceUrl(`${backend.config.baseUrl}${path}`, "the image endpoint");

  async function callEndpoint(backend: ResolvedBackend, path: string, init: RequestInit): Promise<unknown> {
    const config = backend.config;
    const url = endpoint(backend, path);
    let response: Response;
    try {
      response = await fetchImpl(url, {
        ...init,
        headers: {
          ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
    } catch (error) {
      throw new ToolError(
        "image-endpoint-unreachable",
        `image endpoint ${url.origin} could not be reached: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const text = await response.text().catch(() => "");
    if (!response.ok) {
      // 厂商错误正文可能回显请求（含钥匙）——摘录前先把本轨钥匙
      // 全文抹掉再截 300 字，钥匙永不进错误/日志/模型面。
      const safe = config.apiKey ? text.split(config.apiKey).join("[redacted]") : text;
      throw new ToolError(
        "image-http-error",
        `image endpoint answered HTTP ${response.status}${safe ? `: ${safe.slice(0, 300)}` : ""}`,
      );
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ToolError("image-response-shape", "image endpoint answered non-JSON — cannot read the result");
    }
  }

  async function downloadImage(backend: ResolvedBackend, rawUrl: string): Promise<DecodedImage> {
    const url = fenceUrl(rawUrl, "an image download URL returned by the endpoint");
    let response: Response;
    try {
      response = await fetchImpl(url, { signal: AbortSignal.timeout(backend.config.timeoutMs) });
    } catch (error) {
      throw new ToolError(
        "image-download-failed",
        `downloading a returned image failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      throw new ToolError("image-download-failed", `downloading a returned image answered HTTP ${response.status}`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    return decodePayload(bytes, "downloaded image");
  }

  async function collectImages(
    backend: ResolvedBackend,
    payload: unknown,
  ): Promise<{ images: DecodedImage[]; revisedPrompts: string[]; failures: string[] }> {
    const data = (payload as { data?: unknown }).data;
    if (!Array.isArray(data) || data.length === 0) {
      throw new ToolError(
        "image-response-shape",
        "image endpoint answered without a data[] of images — nothing was generated (or the endpoint speaks a different dialect than the OpenAI images shape)",
      );
    }
    const images: DecodedImage[] = [];
    const revisedPrompts: string[] = [];
    const failures: string[] = [];
    for (const entry of data.slice(0, MAX_IMAGES_PER_CALL)) {
      const record = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
      if (typeof record.revised_prompt === "string" && record.revised_prompt) {
        revisedPrompts.push(record.revised_prompt);
      }
      try {
        if (typeof record.b64_json === "string" && record.b64_json) {
          images.push(decodePayload(Buffer.from(record.b64_json, "base64"), "generated image"));
        } else if (typeof record.url === "string" && record.url) {
          images.push(await downloadImage(backend, record.url));
        } else {
          failures.push("an entry carried neither b64_json nor url");
        }
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }
    if (images.length === 0) {
      throw new ToolError(
        "image-payload-invalid",
        `image endpoint returned ${data.length} entr${data.length === 1 ? "y" : "ies"} but none carried a usable image (${failures.join("; ") || "no detail"})`,
      );
    }
    // 部分失败不整批翻车：可用张照常交付，坏张经 failures
    // 如实计数进回执（present 写明）。
    return { images, revisedPrompts, failures };
  }

  async function present(
    ctx: ToolCallContext,
    backend: ResolvedBackend,
    payload: unknown,
    kind: "generated" | "edited",
  ): Promise<{ text: string; details: unknown; clientDetails?: unknown; clientSummary?: string; contentBlocks?: { type: "image-ref"; ref: string; mediaType: string }[] }> {
    const { images, revisedPrompts, failures } = await collectImages(backend, payload);
    const guard = deps.guardFor(ctx);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const saved: { path: string; ref?: string; mediaType: string }[] = [];
    images.forEach((image, index) => {
      const rel = `images/${kind}-${stamp}-${index + 1}.${FORMAT_EXT[image.format]}`;
      const abs = guard.resolveWrite(rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, image.bytes);
      const published = deps.publishImage?.(image.bytes);
      saved.push({
        path: guard.relative(abs),
        ...(published ? { ref: published.ref } : {}),
        mediaType: FORMAT_MIME[image.format]!,
      });
    });
    const lines = [
      `${kind === "generated" ? "Generated" : "Edited"} ${saved.length} image(s) with ${backend.source === "user" ? `the user's own image endpoint (${backend.host}, model ${backend.config.model}, billed by the user's provider)` : `the deployment-configured image endpoint (model ${backend.config.model})`}. ` +
        `These are AI-generated images — present them as such, never as photos or screenshots.`,
      ...saved.map(
        (entry) =>
          `- ${entry.path}${entry.ref ? ` (published as ${entry.ref} for the vision surface)` : " (saved to the workspace; no image publisher is wired in this assembly, so it is not shown inline)"}`,
      ),
    ];
    if (revisedPrompts.length > 0) {
      lines.push(`the endpoint revised the prompt to: ${revisedPrompts.join(" | ")}`);
    }
    if (failures.length > 0) {
      lines.push(`note: ${failures.length} returned entr${failures.length === 1 ? "y was" : "ies were"} unusable and skipped (${failures.join("; ")})`);
    }
    const imageBlocks = saved
      .filter((entry) => entry.ref)
      .map((entry) => ({ type: "image-ref" as const, ref: entry.ref!, mediaType: entry.mediaType }));
    /* loopcont47 (Liam device: 24s, only "view process", no image,
       no bubble): this tool returned details+contentBlocks only —
       TOOL_CALL_RESULT carries clientDetails/clientSummary, and
       contentBlocks cross the protocol as counts only, so the
       image never reached the client; delivery depended on the
       post-run workspace-diff card + the model remembering to
       write a final line. The rich card now rides clientDetails
       (live, settled and /state recovery all render it). */
    const cardBlocks47: unknown[] = [];
    for (const entry of saved) {
      cardBlocks47.push({ t: "image", ref: { file: entry.path },
        alt: entry.path.split("/").pop() ?? entry.path,
        caption: entry.path.split("/").pop() ?? entry.path });
      cardBlocks47.push({ t: "file", ref: { file: entry.path } });
    }
    return {
      text: lines.join("\n"),
      /* loopcont48: never emit an empty rich card / empty summary. */
      ...(cardBlocks47.length ? {
        clientDetails: { v: 1, kind: "rich-card",
          title: kind === "generated" ? "AI-generated image" : "AI-edited image",
          blocks: cardBlocks47 },
        clientSummary: saved.map((e) => e.path.split("/").pop() ?? e.path).join(", "),
      } : {}),
      // U4 图片块（正文 ref 注记行保留作降级轨）。
      ...(imageBlocks.length ? { contentBlocks: imageBlocks } : {}),
      details: {
        ...(saved[0]?.ref ? { ref: saved[0].ref } : {}),
        images: saved,
        provenance: { source: backend.source === "user" ? "user-image-endpoint" : "image-endpoint", host: backend.host, model: backend.config.model, kind },
      },
    };
  }

  registry.register(
    {
      name: "generate_image",
      description:
        "Generate an image from a text prompt (OpenAI-compatible images API). Backend, in order: the user's own image endpoint from Settings → Image generation (rides this run only, billed by their provider), else a deployment-configured endpoint (AF_IMAGE_* env). The framework ships no built-in image vendor and holds no platform key; with neither backend the call fails explicitly with image-backend-unconfigured — tell the user to add their own endpoint in Settings instead of pretending to draw. Never ask the user to paste an image API key into chat. The image is saved into the workspace under images/ and published to the vision surface. Results are AI-generated — say so when presenting them.",
      parameters: {
        type: "object",
        properties: {
          prompt: auxProp98("What to draw, in plain language, max 20000 chars (aliases: description, text, instruction)"),
          description: auxProp98("Alias of prompt"), text: auxProp98("Alias of prompt"),
          instruction: auxProp98("Alias of prompt"), instructions: auxProp98("Alias of prompt"),
          size: auxProp98("Optional size WxH, e.g. 1024x1536 (aliases: dimensions, resolution; \"1024×1536\", {width,height}, square/portrait/landscape and \"auto\" also fold). Omit it to use the user's default image size from Settings → Image generation when they set one; pass it only when the user asks for specific dimensions or orientation this turn"),
          dimensions: auxProp98("Alias of size"), dimension: auxProp98("Alias of size"),
          resolution: auxProp98("Alias of size"),
          n: auxProp98("How many images, whole number 1-4, default 1 (aliases: count, num_images); out-of-range is refused, not clamped"),
          count: auxProp98("Alias of n"), num_images: auxProp98("Alias of n"),
          numImages: auxProp98("Alias of n"), number_of_images: auxProp98("Alias of n"),
          response_format: auxProp98("Only b64_json (the fixed behaviour); any other value is refused by name"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    async (args, ctx) => {
      /* loop100: argument discipline runs before the backend is
         resolved — a refused call makes zero backend requests. */
      const rest = imgNoOps100("generate_image", args);
      auxUnknown98("generate_image", rest,
        [...IMG_PROMPT_FIELDS100, ...IMG_SIZE_FIELDS100, ...IMG_N_FIELDS100], IMG_HINTS100);
      const prompt = imgPrompt100("generate_image", rest);
      if (!prompt) throw new ToolError("bad-args", "generate_image needs a non-empty prompt");
      const n = auxInt98(auxAlias98(rest, IMG_N_FIELDS100, "n"),
        "generate_image n", 1, MAX_IMAGES_PER_CALL) ?? 1;
      const size100 = imgSize100("generate_image", rest);
      const backend = resolveBackend(ctx);
      const config = backend.config;
      const payload = await callEndpoint(backend, "/images/generations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: config.model,
          prompt,
          n,
          /* loop178: 本轮显式 size 优先；未传用用户设置默认尺寸；
             两者皆无不带 size 字段（端点自定，旧行为不变）。 */
          ...(size100 || config.size
            ? { size: size100 ?? config.size }
            : {}),
          response_format: "b64_json",
        }),
      });
      return present(ctx, backend, payload, "generated");
    },
  );

  registry.register(
    {
      name: "edit_image",
      description:
        "Edit a workspace image with a text instruction (OpenAI-compatible images edits API). Backend, in order: the user's own image endpoint from Settings → Image generation (rides this run only, billed by their provider), else a deployment-configured endpoint (AF_IMAGE_* env). With neither backend the call fails explicitly with image-backend-unconfigured — tell the user to add their own endpoint in Settings instead of pretending to edit. Never ask the user to paste an image API key into chat. The result is saved as a NEW file under images/ (the source is never overwritten) and published to the vision surface. Results are AI-generated — say so when presenting them.",
      parameters: {
        type: "object",
        properties: {
          path: auxProp98("Workspace path of the source image (aliases: file, image, input, source)"),
          file: auxProp98("Alias of path"), image: auxProp98("Alias of path"),
          input: auxProp98("Alias of path"), source: auxProp98("Alias of path"),
          source_path: auxProp98("Alias of path"), image_path: auxProp98("Alias of path"),
          file_path: auxProp98("Alias of path"),
          prompt: auxProp98("The edit instruction, in plain language, max 20000 chars (aliases: description, text, instruction)"),
          description: auxProp98("Alias of prompt"), text: auxProp98("Alias of prompt"),
          instruction: auxProp98("Alias of prompt"), instructions: auxProp98("Alias of prompt"),
          size: auxProp98("Optional size WxH, e.g. 1024x1536 (aliases: dimensions, resolution; copy-shapes fold as in generate_image). Omit it to use the user's default image size from Settings → Image generation when they set one; pass it only when the user asks for specific dimensions or orientation this turn"),
          dimensions: auxProp98("Alias of size"), dimension: auxProp98("Alias of size"),
          resolution: auxProp98("Alias of size"),
          n: auxProp98("Only 1 (one edited image per call); above 1 is refused by name"),
          count: auxProp98("Alias of n"), num_images: auxProp98("Alias of n"),
          numImages: auxProp98("Alias of n"), number_of_images: auxProp98("Alias of n"),
          response_format: auxProp98("Only b64_json (the fixed behaviour); any other value is refused by name"),
        },
        required: [],
      },
      source: "builtin",
      riskClass: "write",
    },
    async (args, ctx) => {
      /* loop100: same discipline as generate_image, before backend. */
      const rest = imgNoOps100("edit_image", args);
      auxUnknown98("edit_image", rest,
        [...IMG_PATH_FIELDS100, ...IMG_PROMPT_FIELDS100, ...IMG_SIZE_FIELDS100], IMG_HINTS100);
      const path = imgPath100(rest);
      const prompt = imgPrompt100("edit_image", rest);
      if (!path || !prompt) throw new ToolError("bad-args", "edit_image needs both a workspace image path and a prompt");
      const size100 = imgSize100("edit_image", rest);
      const backend = resolveBackend(ctx);
      const config = backend.config;
      const guard = deps.guardFor(ctx);
      const abs = guard.resolveRead(path);
      const source = decodePayload(readFileSync(abs), "source image");
      const form = new FormData();
      form.append(
        "image",
        new Blob([new Uint8Array(source.bytes)], { type: FORMAT_MIME[source.format] }),
        `source.${FORMAT_EXT[source.format]}`,
      );
      form.append("model", config.model);
      form.append("prompt", prompt);
      form.append("response_format", "b64_json");
      /* loop178: 同 generate——显式优先，缺省用用户设置尺寸。 */
      const editSize = size100 ?? config.size;
      if (editSize) form.append("size", editSize);
      const payload = await callEndpoint(backend, "/images/edits", { method: "POST", body: form });
      return present(ctx, backend, payload, "edited");
    },
  );
}
