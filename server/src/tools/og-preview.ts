// OG 卡片预览（审计跟进批 T-25，B1）：给定 URL 或现成 HTML，解析
// og:* / twitter:* 元信息，产出结构化预览数据＋逐平台缺标签诊断。
// SA 差距表核实结论：SA 只有为自家分享页「生成」og 标签的面，没有
// 「读任意页面 og 并按平台模拟卡片＋报缺」的预览工具——本模块补此面。
// 纪律：解析是纯函数（正则扫 meta，零 DOM 依赖）；取页经注入的
// OgHtmlFetcher（access 层传输只有 POST 面，GET 取页由装配提供），
// 本模块不内置网络实现、不内置任何凭据。

import { ToolError, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";

/** 字段取值来源（诊断可解释：值是从哪一层回退拿到的）。 */
export type OgFieldSource = "og" | "twitter" | "html" | "none";

export interface OgPreview {
  /** 页面最终 URL（入参 pageUrl 或 fetcher 回报的 finalUrl）。 */
  url: string;
  title: string | null;
  description: string | null;
  /** 已解析为绝对地址的图片 URL；页面没给图时为 null。 */
  image: string | null;
  type: string | null;
  siteName: string | null;
  /** twitter:card 原值（summary / summary_large_image / …），缺失为 null。 */
  card: string | null;
  source: {
    title: OgFieldSource;
    description: OgFieldSource;
    image: OgFieldSource;
  };
}

export type OgPlatform = "generic" | "x" | "wechat" | "slack";

export interface OgPlatformDiagnosis {
  platform: OgPlatform;
  /** 缺了这些，卡片在该平台会明显残缺（无图/无标题/无描述）。 */
  missing: string[];
  /** 不致命但会降级呈现的问题。 */
  warnings: string[];
}

/* —— meta 扫描：属性序不定（property 在前/后都要认），引号单双都认 —— */

interface MetaTag {
  key: string;
  content: string;
}

const META_RE = /<meta\s+(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const ATTR_RE = /([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'`=<>]+))/g;

const NAMED_ENTITIES76: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00A0",
  hellip: "\u2026", mdash: "\u2014", ndash: "\u2013", lsquo: "\u2018",
  rsquo: "\u2019", ldquo: "\u201C", rdquo: "\u201D", copy: "\u00A9",
  reg: "\u00AE", trade: "\u2122", middot: "\u00B7", bull: "\u2022",
  eacute: "\u00E9", egrave: "\u00E8", agrave: "\u00E0", ccedil: "\u00E7",
  ouml: "\u00F6", uuml: "\u00FC", auml: "\u00E4", szlig: "\u00DF",
};
function decodeEntities(text: string): string {
  // Single pass: &amp;#65; is the literal text "&#65;", never "A".
  // Out-of-range/surrogate/zero code points become U+FFFD, not a crash.
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (whole, body: string) => {
    if (body.startsWith("#")) {
      const cp = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
        ? String.fromCodePoint(cp) : "\uFFFD";
    }
    return NAMED_ENTITIES76[body.toLowerCase()] ?? whole;
  });
}

function scanMeta(html: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const tagMatch of html.matchAll(META_RE)) {
    const attrs = new Map<string, string>();
    for (const attrMatch of tagMatch[0].matchAll(ATTR_RE)) {
      attrs.set(attrMatch[1]!.toLowerCase(), decodeEntities(attrMatch[3] ?? attrMatch[4] ?? attrMatch[5] ?? ""));
    }
    const key = (attrs.get("property") ?? attrs.get("name") ?? "").toLowerCase();
    const content = attrs.get("content");
    if (key && content !== undefined && content.trim() && !found.has(key)) found.set(key, content);
  }
  return found;
}

function pick(
  meta: Map<string, string>,
  keys: readonly string[],
): { value: string | null; source: OgFieldSource } {
  for (const key of keys) {
    const value = meta.get(key)?.trim();
    if (value) {
      return { value, source: key.startsWith("og:") ? "og" : key.startsWith("twitter:") ? "twitter" : "html" };
    }
  }
  return { value: null, source: "none" };
}

function absolutize(maybeUrl: string | null, pageUrl: string): string | null {
  if (!maybeUrl) return null;
  try {
    const u = new URL(maybeUrl.trim(), pageUrl);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** 纯解析：HTML 正文＋页面 URL → 结构化预览（og 优先，twitter 回退，<title>/meta description 兜底）。 */
export function parseOgPreview(html: string, pageUrl: string): OgPreview {
  const clean76 = String(html ?? "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/style\s*>/gi, "");
  const meta = scanMeta(clean76);
  const ogTitle = pick(meta, ["og:title"]);
  const twitterTitle = pick(meta, ["twitter:title"]);
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(clean76);
  const title =
    ogTitle.value ??
    twitterTitle.value ??
    (titleTag ? decodeEntities(titleTag[1]!.replace(/\s+/g, " ").trim()) || null : null);
  const titleSource: OgFieldSource =
    ogTitle.value ? "og" : twitterTitle.value ? "twitter" : title ? "html" : "none";

  const descriptionPick = pick(meta, ["og:description", "twitter:description", "description"]);
  const imagePick = pick(meta, ["og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src"]);
  const og = (key: string): string | null => meta.get(key)?.trim() || null;

  return {
    url: absolutize(og("og:url"), pageUrl) ?? pageUrl,
    title,
    description: descriptionPick.value,
    image: absolutize(imagePick.value, pageUrl),
    type: og("og:type"),
    siteName: og("og:site_name"),
    card: og("twitter:card")?.toLowerCase() ?? null,
    source: {
      title: titleSource,
      description: descriptionPick.source === "html" ? "html" : descriptionPick.source,
      image: imagePick.source,
    },
  };
}

/** 逐平台缺标签诊断：口径见各平台分支注释；确定性，同输入同输出。 */
export function diagnoseOgPreview(preview: OgPreview): OgPlatformDiagnosis[] {
  const baseMissing: string[] = [];
  if (!preview.title) baseMissing.push("title");
  if (!preview.description) baseMissing.push("description");
  if (!preview.image) baseMissing.push("image");

  const diagnoses: OgPlatformDiagnosis[] = [];
  diagnoses.push({ platform: "generic", missing: [...baseMissing], warnings: [] });

  // X：大图卡要 twitter:card=summary_large_image；没声明时回退 og 渲染
  // 小卡（warning），完全没图则是缺图（missing）。
  const xMissing = [...baseMissing];
  const xWarnings: string[] = [];
  if (preview.image && preview.card?.toLowerCase() !== "summary_large_image") {
    xWarnings.push(
      preview.card
        ? `twitter:card is "${preview.card}", not "summary_large_image" — X renders a small card`
        : "twitter:card missing — X falls back to a small card; declare summary_large_image for a large image card",
    );
  }
  diagnoses.push({ platform: "x", missing: xMissing, warnings: xWarnings });

  // 微信：分享卡强依赖 og 三件（标题/描述/图），缺任一即残缺；图为
  // 相对地址时微信抓不到（本模块已 absolutize，仍非 http(s) 时提示）。
  const wechatWarnings: string[] = [];
  if (preview.image && !/^https?:\/\//i.test(preview.image)) {
    wechatWarnings.push("image URL is not http(s) — WeChat cannot fetch it");
  }
  diagnoses.push({ platform: "wechat", missing: [...baseMissing], warnings: wechatWarnings });

  diagnoses.push({ platform: "slack", missing: [...baseMissing], warnings: [] });
  return diagnoses;
}

/** 取页注入面：装配侧提供（GET＋跟随重定向），回报正文与最终 URL。 */
export type OgHtmlFetcher = (url: string) => Promise<{ html: string; finalUrl?: string }>;

export interface OgPreviewToolDeps {
  fetchHtml?: OgHtmlFetcher;
}

/** 人话摘要（给模型/用户读）：预览三件＋逐平台缺失清单。 */
export function summarizeOgPreview(preview: OgPreview, diagnoses: OgPlatformDiagnosis[]): string {
  const lines = [
    `Link preview for ${preview.url}`,
    `Title: ${preview.title ?? "(none)"}`,
    `Description: ${preview.description ?? "(none)"}`,
    `Image: ${preview.image ?? "(none)"}`,
  ];
  if (preview.siteName) lines.push(`Site: ${preview.siteName}`);
  if (preview.card) lines.push(`Twitter card: ${preview.card}`);
  for (const d of diagnoses) {
    if (d.missing.length) lines.push(`${d.platform}: missing ${d.missing.join(", ")}`);
    for (const w of d.warnings) lines.push(`${d.platform}: ${w}`);
  }
  if (diagnoses.every((d) => !d.missing.length && !d.warnings.length)) {
    lines.push("All checked platforms (generic/x/wechat/slack) have title, description and image.");
  }
  return lines.join("\n");
}

export function registerOgPreviewTool(registry: ToolRegistry, deps: OgPreviewToolDeps = {}): void {
  const executor: ToolExecutor = async (args) => {
    if (args.url !== undefined && typeof args.url !== "string")
      throw new ToolError("bad-args", "og_preview url must be a string");
    if (args.html !== undefined && typeof args.html !== "string")
      throw new ToolError("bad-args", "og_preview html must be a string");
    const url = typeof args.url === "string" && args.url.trim() ? args.url.trim() : null;
    if (url && !/^https?:\/\//i.test(url))
      throw new ToolError("bad-args", `og_preview url must be http(s): ${url.slice(0, 80)}`);
    const htmlArg = typeof args.html === "string" && args.html ? args.html : null;
    if (htmlArg && htmlArg.length > 2_000_000)
      throw new ToolError("bad-args", `og_preview html is ${htmlArg.length} chars (limit 2000000); pass the page head or a url instead`);
    let html = htmlArg;
    let pageUrl = url ?? "about:blank";
    if (!html) {
      if (!url) throw new ToolError("bad-args", "og_preview needs a url (to fetch) or html (to parse directly)");
      if (!deps.fetchHtml) {
        throw new ToolError(
          "fetcher-unavailable",
          "og_preview cannot fetch pages in this assembly (no page fetcher configured); pass html directly",
        );
      }
      let fetched: { html: string; finalUrl?: string };
      try {
        fetched = await deps.fetchHtml(url);
      } catch (error) {
        throw new ToolError("fetch-failed", `could not fetch ${url}: ${error instanceof Error ? error.message : String(error)}`);
      }
      html = fetched.html;
      pageUrl = fetched.finalUrl ?? url;
    }
    const preview = parseOgPreview(html, pageUrl);
    const diagnoses = diagnoseOgPreview(preview);
    return {
      text: summarizeOgPreview(preview, diagnoses),
      details: { preview, diagnoses },
    };
  };
  registry.register(
    {
      name: "og_preview",
      description:
        "Preview how a link will look when shared: parses a page's Open Graph / Twitter card tags and reports the title, description and image each platform (generic, X, WeChat, Slack) would show, plus which tags are missing. Pass url to fetch the page, or html to parse directly.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", minLength: 1, description: "Page URL to fetch and parse" },
          html: { type: "string", minLength: 1, description: "Page HTML to parse directly (skips fetching)" },
        },
      },
      source: "builtin",
      // 分级修正（2026-11-21）：只读抓取/解析公开页面头信息，
      // 归 read 级免审批（见 aux-search 同批注）。
      riskClass: "read",
    },
    executor,
  );
}
