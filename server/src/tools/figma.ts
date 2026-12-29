// loopcont44: figma_read — read-only Figma REST access with
// the user's own personal access token (PAT), bypassing the Figma
// remote-MCP dead end recorded in mcp-presets.ts (OAuth-only,
// directory-listed clients; a PAT cannot connect it). REST + PAT is
// the documented path for exactly this: GET file / nodes / comments /
// images with header X-Figma-Token, scopes file_content:read +
// file_comments:read.
//
// Credential discipline (same as MCP presets): the token lives in the
// vault under ref "figma/pat", resolved by the assembly via
// resolveSecret; it is never a tool argument, never in chat, never
// echoed in results or errors (error bodies are scrubbed of it).
// No token = honest not-connected text with setup steps, no call made.
// GET-only, host pinned to api.figma.com, redirects refused, timeout
// + response-size caps. Rate limits are real (per-plan tiers; View/
// Collab seats get very few Tier-1 calls) — file reads default to
// depth=2 and the digest is capped so one call serves many questions.
//
// Cross-model shape: one flat tool, action enum + url-or-key. The
// model pastes the Figma link the user gave; key/node-id parsing,
// digesting the node tree (pages/frames/texts/type counts) happens
// here so weak models never face raw multi-MB file JSON.

import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolCallContext, type ToolExecutor } from "./types.js";
import { personalUserKey } from "./personal.js";

/* Per-user vault ref: figma-pat:<userKey> (never one shared
   platform token — one user's PAT must not serve another). */
export const FIGMA_CREDENTIAL_REF = "figma/pat";
export const figmaPatRef44 = (userKey: string): string => `figma-pat:${userKey}`;
const API_BASE = "https://api.figma.com/v1";
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

export class FigmaError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

/* ---------------- URL / ref parsing (pure) ---------------- */

export interface FigmaRef { fileKey: string; nodeId?: string }

export function parseFigmaRef(input: string): FigmaRef {
  const raw = String(input ?? "").trim();
  if (!raw) throw new FigmaError("bad-args", "figma_read needs a Figma file URL (or file key)");
  if (/^[A-Za-z0-9]{16,40}$/.test(raw)) return { fileKey: raw };
  let url: URL;
  try { url = new URL(raw); } catch {
    throw new FigmaError("bad-args", `not a Figma URL or file key: ${raw.slice(0, 120)}`);
  }
  if (url.protocol !== "https:" || !/^(www\.)?figma\.com$/.test(url.hostname)) {
    throw new FigmaError("bad-args", `only https://www.figma.com links are accepted, got host "${url.hostname}"`);
  }
  const m = /^\/(design|file|proto|board|slides)\/([A-Za-z0-9]+)(?:\/|$)/.exec(url.pathname);
  if (!m) throw new FigmaError("bad-args", `no file key in Figma URL path "${url.pathname.slice(0, 120)}"`);
  const ref: FigmaRef = { fileKey: m[2]! };
  const nodeId = url.searchParams.get("node-id");
  if (nodeId) ref.nodeId = normalizeNodeId(nodeId);
  return ref;
}

/** URL form "12-34" / "12%3A34" -> API form "12:34". Instance ids keep ";". */
export function normalizeNodeId(id: string): string {
  if (String(id).length > 200)
    throw new FigmaError("bad-args", "invalid Figma node id (too long)");
  let decoded: string;
  try { decoded = decodeURIComponent(String(id)).trim(); }
  catch { throw new FigmaError("bad-args", `invalid Figma node id: ${String(id).slice(0, 60)}`); }
  const normalized = decoded.replace(/^(\d+)-(\d+)$/, "$1:$2");
  if (!/^[A-Za-z0-9:;_-]+$/.test(normalized)) {
    throw new FigmaError("bad-args", `invalid Figma node id: ${String(id).slice(0, 60)}`);
  }
  return normalized;
}

/* ---------------- digest (pure) ---------------- */

export interface FigmaDigest {
  name?: string;
  pages: { id: string; name: string; frames: { id: string; name: string; type: string }[];
    framesTotal?: number }[];
  pagesTotal?: number;
  typeCounts: Record<string, number>;
  texts: { nodeId: string; name: string; characters: string }[];
  nodesVisited: number;
  truncated: boolean;
}

const MAX_VISIT = 2000;
const MAX_TEXTS = 50;

export function digestDocument(doc: any, fileName?: string): FigmaDigest {
  const digest: FigmaDigest = {
    ...(fileName ? { name: fileName } : {}),
    pages: [], typeCounts: {}, texts: [], nodesVisited: 0, truncated: false,
  };
  /* loopcont46: iterative walk with depth cap — recursive visit
     stack-overflowed on deeply nested documents. */
  const visit = (rootNode: any): void => {
    const stack: { node: any; depth: number }[] = [{ node: rootNode, depth: 0 }];
    while (stack.length) {
      const { node, depth } = stack.pop()!;
      if (!node || typeof node !== "object") continue;
      if (digest.nodesVisited >= MAX_VISIT || depth > 64) { digest.truncated = true; continue; }
      digest.nodesVisited++;
      const type = String(node.type ?? "UNKNOWN");
      digest.typeCounts[type] = (digest.typeCounts[type] ?? 0) + 1;
      if (type === "TEXT" && typeof node.characters === "string" && digest.texts.length < MAX_TEXTS) {
        digest.texts.push({
          nodeId: String(node.id ?? ""), name: String(node.name ?? "").slice(0, 80),
          characters: node.characters.slice(0, 300),
        });
      }
      const kids = Array.isArray(node.children) ? node.children : [];
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], depth: depth + 1 });
    }
  };
  /* loopcont47 P1-10: pages/frames caps stated with totals. */
  const pages = Array.isArray(doc?.children) ? doc.children : [];
  digest.pagesTotal = pages.length;
  if (pages.length > 100) digest.truncated = true;
  for (const page of pages.slice(0, 100)) {
    const allFrames = Array.isArray(page?.children) ? page.children : [];
    if (allFrames.length > 100) digest.truncated = true;
    const frames = allFrames
      .slice(0, 100)
      .map((f: any) => ({ id: String(f?.id ?? ""), name: String(f?.name ?? "").slice(0, 120), type: String(f?.type ?? "") }));
    digest.pages.push({ id: String(page?.id ?? ""), name: String(page?.name ?? "").slice(0, 120),
      frames, framesTotal: allFrames.length });
  }
  visit(doc);
  return digest;
}

export function digestText(d: FigmaDigest): string {
  const lines: string[] = [];
  if (d.name) lines.push(`Figma file: ${d.name}`);
  if ((d.pagesTotal ?? d.pages.length) > d.pages.length)
    lines.push(`Pages: showing ${d.pages.length} of ${d.pagesTotal} (truncated).`);
  for (const page of d.pages) {
    const ft = page.framesTotal ?? page.frames.length;
    lines.push(`Page "${page.name}" (${page.id}): ${ft} top-level node(s)${ft > page.frames.length ? ` (showing first ${page.frames.length})` : ""}`);
    for (const f of page.frames.slice(0, 30)) lines.push(`  - ${f.type} "${f.name}" (${f.id})`);
    if (page.frames.length > 30) lines.push(`  … ${page.frames.length - 30} more`);
  }
  const counts = Object.entries(d.typeCounts).sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${t}×${n}`).join(", ");
  lines.push(`Node types (${d.nodesVisited} visited${d.truncated ? ", truncated" : ""}): ${counts || "(none)"}`);
  if (d.texts.length) {
    lines.push(`Text content (${d.texts.length}${d.texts.length >= MAX_TEXTS ? ", capped" : ""}):`);
    for (const t of d.texts) lines.push(`  [${t.nodeId}] ${JSON.stringify(t.characters)}`);
  }
  return lines.join("\n");
}

/* ---------------- client ---------------- */

export type FigmaAction = "file" | "node" | "comments" | "image" | "me";

export interface FigmaDeps {
  /** Assembly vault read (PersistentVault.get shape). */
  resolveSecret?: (ref: string) => string | undefined;
  /** loopcont44: per-call user key for the per-user vault ref. */
  userKeyFor?: (context: unknown) => string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

const SETUP_TEXT =
  `Figma is not connected: no personal access token saved for this account. ` +
  `To connect: in Figma open Settings → Security → Personal access tokens, generate a token with ` +
  `scopes file_content:read and file_comments:read, then save it in Life capability → Connectors → ` +
  `Figma personal access token (never paste it into chat). The Figma MCP preset cannot substitute: ` +
  `it is OAuth-only for directory-listed clients.`;

export async function figmaRequest(
  deps: FigmaDeps, path: string, query: Record<string, string> = {}, userKey44?: string,
): Promise<any> {
  /* loopcont46: vault resolveSecret throwing (locked/corrupt)
     used to penetrate as a raw error, possibly carrying internal
     paths. Wrap it; never echo the original message. */
  let token: string | undefined;
  try {
    token = deps.resolveSecret?.(userKey44 ? figmaPatRef44(userKey44) : FIGMA_CREDENTIAL_REF);
  } catch {
    throw new FigmaError("vault-unavailable",
      "The credential vault is unavailable, so the saved Figma token could not be read. Nothing was sent to Figma; retry once the vault is back.");
  }
  if (!token) throw new FigmaError("not-connected", SETUP_TEXT);
  const url = new URL(API_BASE + path);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  if (url.hostname !== "api.figma.com") throw new FigmaError("bad-args", "refusing non-Figma API host");
  const fetchFn = deps.fetchFn ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? 20_000);
  /* loopcont45 P1: the 8MB cap was fake — the timer was cleared
     when headers arrived and res.text() buffered the whole body
     before the size check. Stream the body with a running byte
     count, cancel past the cap, and keep the abort timer armed
     until the body is fully read (slow-body timeout included). */
  let bodyText: string;
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: "GET",
      headers: { "X-Figma-Token": token, Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    const declared45 = Number(res.headers.get("content-length") ?? 0);
    if (declared45 > MAX_RESPONSE_BYTES) {
      try { await res.body?.cancel(); } catch { /* already gone */ }
      throw new FigmaError("too-large", `Figma response exceeded ${MAX_RESPONSE_BYTES} bytes; narrow with action=node or a smaller depth`);
    }
    if (res.body && typeof res.body.getReader === "function") {
      const reader45 = res.body.getReader();
      /* Abort must interrupt a stalled body read even if the fetch
         implementation is slow to propagate the signal. */
      const onAbort45 = () => { void reader45.cancel().catch(() => undefined); };
      controller.signal.addEventListener("abort", onAbort45, { once: true });
      const chunks45: Uint8Array[] = [];
      let total45 = 0;
      for (;;) {
        const { done, value } = await reader45.read();
        if (done) break;
        if (value) {
          total45 += value.byteLength;
          if (total45 > MAX_RESPONSE_BYTES) {
            try { await reader45.cancel(); } catch { /* already gone */ }
            throw new FigmaError("too-large", `Figma response exceeded ${MAX_RESPONSE_BYTES} bytes; narrow with action=node or a smaller depth`);
          }
          chunks45.push(value);
        }
      }
      controller.signal.removeEventListener("abort", onAbort45);
      if (controller.signal.aborted)
        throw new FigmaError("timeout", "Figma API did not answer in time (非自由网络下可能打不开)");
      bodyText = Buffer.concat(chunks45).toString("utf8");
    } else {
      bodyText = await res.text();
      if (Buffer.byteLength(bodyText, "utf8") > MAX_RESPONSE_BYTES)
        throw new FigmaError("too-large", `Figma response exceeded ${MAX_RESPONSE_BYTES} bytes; narrow with action=node or a smaller depth`);
    }
  } catch (e) {
    if (e instanceof FigmaError) throw e;
    const aborted = (e as Error)?.name === "AbortError";
    throw new FigmaError(aborted ? "timeout" : "network",
      aborted ? "Figma API did not answer in time (非自由网络下可能打不开)"
        : `Figma API unreachable: ${String((e as Error)?.message ?? e).slice(0, 200)} (非自由网络下可能打不开)`);
  } finally {
    clearTimeout(timer);
  }
  const scrub = (s: string) => s.split(token).join("[redacted]").slice(0, 300);
  if (!res.ok) {
    const hint =
      res.status === 401 ? "token invalid or expired — generate a new PAT and update the vault"
      : res.status === 403 ? "token lacks the needed scope (file_content:read / file_comments:read) or the plan/seat cannot call this endpoint"
      : res.status === 404 ? "file not found, or the token's account has no access to it"
      : res.status === 429 ? `rate limited by Figma${res.headers.get("retry-after") ? `, retry after ${res.headers.get("retry-after")}s` : ""} — wait, and prefer action=node over repeated whole-file reads`
      : `HTTP ${res.status}`;
    throw new FigmaError(`figma-http-${res.status}`, `Figma API: ${hint}. ${scrub(bodyText)}`);
  }
  try { return JSON.parse(bodyText); }
  catch { throw new FigmaError("bad-response", `Figma API returned non-JSON: ${scrub(bodyText)}`); }
}

/* ---------------- tool factory (integration shape) ---------------- */

export function makeFigmaReadTool(deps: FigmaDeps) {
  return {
    name: "figma_read",
    description:
      "Read a Figma design file (read-only) with the user's own Figma personal access token: " +
      "action=file digests pages/frames/texts of the whole file, action=node digests one node " +
      "(node-id taken from the URL or nodeId), action=comments lists comments, action=image renders " +
      "node(s) to image URLs (png/jpg/svg/pdf), action=me verifies the token. Pass the Figma link " +
      "the user gave as url. If it reports not connected, relay the setup steps — never ask the user " +
      "to paste a token into chat. Example: " +
      '{"action":"file","url":"https://www.figma.com/design/abc123/My-App?node-id=12-34"}.',
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["file", "node", "comments", "image", "me"] },
        url: { type: "string", description: "Figma file URL (or bare file key); not needed for action=me" },
        nodeId: { type: "string", description: "Node id like 12:34 (overrides URL node-id)" },
        depth: { type: "integer", description: "action=file tree depth 1-5, default 2 (rate limits: keep small)" },
        format: { type: "string", enum: ["png", "jpg", "svg", "pdf"], description: "action=image format, default png" },
        scale: { type: "number", description: "action=image scale 0.01-4, default 2" },
      },
      required: ["action"],
    },
    source: "builtin",
    riskClass: "external", // outbound read with user credential; no writes exist in this tool
    async execute(args: Record<string, unknown>, context?: unknown) {
      const userKey44 = deps.userKeyFor?.(context);
      const action = String(args.action ?? "") as FigmaAction;
      if (!["file", "node", "comments", "image", "me"].includes(action)) {
        throw new FigmaError("bad-args", "action must be file|node|comments|image|me");
      }
      if (action === "me") {
        const me = await figmaRequest(deps, "/me", {}, userKey44);
        return {
          text: `Figma token OK: ${String(me?.handle ?? "unknown account").slice(0, 120)}`, /* loopcont45: never echo the account email into model context */
          details: { handle: typeof me?.handle === "string" ? me.handle.slice(0, 120) : null },
        };
      }
      const ref = parseFigmaRef(String(args.url ?? ""));
      const nodeId = args.nodeId ? normalizeNodeId(String(args.nodeId)) : ref.nodeId;

      if (action === "file") {
        const depth = Math.min(5, Math.max(1, Math.floor(Number(args.depth ?? 2)) || 2));
        const data = await figmaRequest(deps, `/files/${ref.fileKey}`, { depth: String(depth) }, userKey44);
        const digest = digestDocument(data?.document, data?.name);
        return {
          text: digestText(digest) +
            `\n(lastModified ${String(data?.lastModified ?? "?")}, version ${String(data?.version ?? "?")}, depth ${depth})`,
          details: { digest, fileKey: ref.fileKey },
        };
      }
      if (action === "node") {
        if (!nodeId) throw new FigmaError("bad-args", "action=node needs a node-id in the URL or nodeId like 12:34");
        const data = await figmaRequest(deps, `/files/${ref.fileKey}/nodes`, { ids: nodeId }, userKey44);
        const entry = data?.nodes?.[nodeId];
        if (!entry?.document) throw new FigmaError("not-found", `node ${nodeId} not found in file ${ref.fileKey}`);
        const digest = digestDocument(
          { type: "DOCUMENT", children: [{ id: "0:0", name: data?.name ?? "", type: "CANVAS", children: [entry.document] }] },
          data?.name,
        );
        return { text: digestText(digest), details: { digest, fileKey: ref.fileKey, nodeId } };
      }
      if (action === "comments") {
        const data = await figmaRequest(deps, `/files/${ref.fileKey}/comments`, {}, userKey44);
        const allComments47 = Array.isArray(data?.comments) ? data.comments : [];
        const comments = allComments47.slice(0, 100);
        const lines = comments.map((c: any) =>
          `- ${String(c?.user?.handle ?? "?").slice(0, 60)} @ ${String(c?.created_at ?? "?")}` +
          `${c?.resolved_at ? " [resolved]" : ""}: ${String(c?.message ?? "").slice(0, 300)}`);
        return {
          text: comments.length ? `${allComments47.length} comment(s)${allComments47.length > comments.length ? ` (showing first ${comments.length})` : ""}:\n${lines.join("\n")}` : "No comments on this file.",
          details: { count: allComments47.length, truncated: allComments47.length > comments.length },
        };
      }
      // image
      if (!nodeId) throw new FigmaError("bad-args", "action=image needs a node-id in the URL or nodeId like 12:34");
      const format = ["png", "jpg", "svg", "pdf"].includes(String(args.format)) ? String(args.format) : "png";
      const scale = Math.min(4, Math.max(0.01, Number(args.scale ?? 2) || 2));
      const query: Record<string, string> = { ids: nodeId, format };
      if (format !== "svg") query.scale = String(scale);
      const data = await figmaRequest(deps, `/images/${ref.fileKey}`, query, userKey44);
      const imageUrl = data?.images?.[nodeId];
      /* loopcont47: only https image URLs reach the client. */
      if (imageUrl && !/^https:\/\/[^\s]+$/i.test(String(imageUrl))) {
        throw new FigmaError("render-failed", "Figma returned a non-https image URL; refusing to pass it on");
      }
      if (!imageUrl) {
        throw new FigmaError("render-failed",
          `Figma returned no image for node ${nodeId}${data?.err ? `: ${String(data.err).slice(0, 200)}` : ""}`);
      }
      return {
        text: `Rendered node ${nodeId} as ${format}${format === "svg" ? "" : ` @${scale}x`}: ${imageUrl}\n` +
          `(Figma image links expire after ~30 days; download it into the workspace if it must persist.)`,
        details: { imageUrl, nodeId, format, scale },
      };
    },
  };
}

/* loopcont44 integration: external riskClass, per-user PAT from
   the vault (saved via capability → Connectors). */
export function registerFigmaReadTool(
  registry: ToolRegistry,
  deps: { resolveSecret?: (ref: string) => string | undefined },
): void {
  const tool44 = makeFigmaReadTool({
    ...(deps.resolveSecret ? { resolveSecret: deps.resolveSecret } : {}),
    userKeyFor: (context) => personalUserKey((context as ToolCallContext | undefined)?.actor),
  });
  const executor44: ToolExecutor = async (args, context) => {
    try {
      return await tool44.execute(args, context);
    } catch (error) {
      if (error instanceof FigmaError) throw new ToolError(error.code, error.message);
      throw error;
    }
  };
  registry.register({
    name: tool44.name, description: tool44.description,
    parameters: tool44.parameters as never, source: "builtin", riskClass: "external",
  }, executor44);
}
