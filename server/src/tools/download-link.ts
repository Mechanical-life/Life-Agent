// 文件直链工具 file_download_link（2026-12-13）：用户说 App/网页内
// 下载失败、要一个下载链接时，模型经本工具为「本 bot 工作区里的
// 一个文件」向站点内部面申请限时直达链接（72h 上限、免登录、
// 可撤销），把链接原样交给用户复制到外部浏览器下载——与 Muse
// 式「直下失败就问机器人要链接」同一体验，落点是站点既有的
// /d/<token> 签名链接面（download-links.js，2026-11-20 上线），
// 本工具只是补上「机器人可重发」这一环，不新造链接体系。
//
// 装配纪律与 shop_products 相同（干净缺席）：只在配了站点内部面
// 密钥时注册（server-main 同一 AF_SHOP_INTERNAL_SECRET 通道）。
// 身份纪律：uid/botId 只取运行上下文的 actor（托管票据映射
// bw:<site uid> + 本 bot 的框架 id），参数里永不接受 uid/bot——
// 模型无法替别的账号或别的 bot 签链接；站点侧再以 hosted_bots
// 归属簿复核（bot 不属该 uid 即 404），且先验文件真存在才签，
// 绝不发死链接。路径只许工作区相对路径，穿越段在工具侧先拒、
// 框架工作区守卫在取件时再拒（双层）。
//
// 风险分级 external：签出的链接是 bearer 凭据（持有者 72h 内
// 免登录下载），每次签发/撤销都走审批卡，用户看清文件路径再
// 放行；撤销同理。重发＝新链接，旧链接与新链接并存至过期或
// 被撤销（设计口径，站点注册表 download_links + 审计日志）。
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolExecutor } from "./types.js";
import { isHostedUserId, HOSTED_USER_PREFIX } from "../protocol/hosted-ticket.js";
import { isEmptyOrDotPathSegment } from "../runtime/value-checks.js"; /* D163 */
import { stripTrailingSlashes } from "../runtime/strip-trailing-slashes.js"; /* D191 */
import { trimLowerCase } from "../runtime/trim-lower-case.js"; /* D195 */
import { clampOneCap } from "../runtime/clamp-one-cap.js"; /* D199 */
import { abortSignalTimeout } from "../runtime/abort-signal-timeout.js"; /* D204 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { includesBackslash } from "../runtime/includes-backslash.js"; /* D302 */

export interface DownloadLinkConfig {
  /** 站点内部面基址（如 http://127.0.0.1:8899），与 shop 工具同值。 */
  baseUrl: string;
  /** 站点内部面共享密钥（与站点 shopInternalSecret 同值）。 */
  secret: string;
  /** 测试注入点；缺省用全局 fetch。 */
  fetchImpl?: typeof fetch;
  /** 单次调用超时（毫秒），缺省 15000。 */
  timeoutMs?: number;
}

export const DOWNLOAD_LINK_PRESENTATION =
  "Give the user the download URL verbatim in a code block (so it can be copied exactly), state when it expires, and say plainly that anyone holding the link can download the file until then without signing in, and that you can revoke it on request. Reply in the language the user is writing in. Never invent or shorten the URL, and do not claim the file was downloaded — only that the link is ready.";

function cleanWorkspacePath(raw: unknown): string {
  const path = typeof raw === "string" ? raw.trim() : "";
  if (!path) {
    throw new ToolError(
      "invalid-args",
      "file_download_link needs `path`: the workspace-relative path of the file (e.g. \"out/report.pdf\"). Ask the user which file, or list the workspace first — do not guess a path.",
    );
  }
  /* loop79: ".", "a/./b", NUL/newline paths and protected trees
     (.git/config, .framework/*, snapshot payloads) all minted
     bearer links before. A download link is a credential — the
     protected trees never leave through it. */
  const segs = path.split("/");
  if (path.length > 1024 || path.startsWith("/") || includesBackslash(path, "\\")
    || /[\u0000-\u001f\u007f]/.test(path)
    || segs.some(isEmptyOrDotPathSegment) /* D163 */
    || segs[0] === ".git" || segs[0] === ".framework" || segs[0] === ".bw-snapshots") {
    throw new ToolError(
      "invalid-args",
      `Path "${path}" is not a plain workspace-relative file path, or it is in a protected area (.git/.framework/.bw-snapshots) that cannot be shared by link. Use a regular file inside this bot's workspace.`,
    );
  }
  return path;
}

/* loop79: action used to default to mint for ANY non-"revoke" value
   — a typo'd "Revoke"/"delete" created a fresh bearer link instead
   of revoking. Unknown actions now refuse; case/space normalise. */
function cleanAction79(raw: unknown): "mint" | "revoke" {
  if (raw === undefined || raw === null || raw === "") return "mint";
  if (typeof raw === "string") {
    const a = trimLowerCase(raw);
    if (a === "mint" || a === "revoke") return a;
  }
  throw new ToolError(
    "invalid-args",
    "file_download_link action must be \"mint\" or \"revoke\" — nothing was created or revoked.",
  );
}

export function registerDownloadLinkTool(registry: ToolRegistry, config: DownloadLinkConfig): void {
  const base = stripTrailingSlashes(String(config.baseUrl || "")) /* D191 */;
  /* loop79: a misconfigured base/secret/timeout used to surface as
     per-call mysteries (or AbortSignal throws); fail at assembly. */
  let baseOk79 = false;
  try { const u = new URL(base); baseOk79 = u.protocol === "http:" || u.protocol === "https:"; } catch { baseOk79 = false; }
  if (!baseOk79) throw new Error("download-link: baseUrl must be an http(s) URL");
  if (!config.secret) throw new Error("download-link: secret must be configured");
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = typeof config.timeoutMs === "number" && Number.isFinite(config.timeoutMs) && config.timeoutMs > 0
    ? Math.min(60000, Math.max(100, Math.floor(config.timeoutMs)))
    : 15000;

  const executor: ToolExecutor = async (args, ctx) => {
    const action = cleanAction79(args.action);
    const userId = ctx?.actor?.userId;
    const botId = ctx?.actor?.botId;
    if (!isHostedUserId(userId) || !botId) {
      throw new ToolError(
        "download-link-unavailable",
        "Download links can only be issued for a hosted account's own bot workspace. Tell the user plainly this chat cannot issue one, and point them to the files page on the website (each file has a share-link action) instead of inventing a link.",
      );
    }
    const uid = String(userId).slice(HOSTED_USER_PREFIX.length);

    let endpoint: string;
    let body: Record<string, unknown>;
    let path = "";
    if (action === "revoke") {
      const jti = typeof args.jti === "string" ? args.jti.trim() : "";
      if (jti.length > 512 || /[\u0000-\u001f\u007f]/.test(jti)) {
        throw new ToolError("invalid-args", "That jti is not a link id this tool issued — nothing was revoked.");
      }
      if (!jti) {
        throw new ToolError(
          "invalid-args",
          "Revoking needs the `jti` returned when the link was created in this conversation. If you do not have it, tell the user the link simply expires on its own (within 72 hours) and a fresh link can be issued any time.",
        );
      }
      endpoint = `${base}/internal/tg/download-link/revoke`;
      body = { uid, jti };
    } else {
      path = cleanWorkspacePath(args.path);
      /* loop79: hours -5/"abc"/{} silently became the 72h maximum —
         the longest-lived bearer link for a caller asking short.
         Absent = 72 (documented default); present-but-invalid
         refuses; over-72 clamps to the cap. */
      let hours = 72;
      if (args.hours !== undefined && args.hours !== null && args.hours !== "") {
        const rawHours = typeof args.hours === "number" || typeof args.hours === "string"
          ? Number(args.hours) : NaN;
        if (!Number.isFinite(rawHours) || rawHours <= 0) {
          throw new ToolError(
            "invalid-args",
            "hours must be a number from 1 to 72 (omit it for the 72-hour default) — no link was created.",
          );
        }
        hours = clampOneCap(72, Math.floor(rawHours));
      }
      endpoint = `${base}/internal/tg/download-link`;
      body = { uid, fwBotId: botId, path, hours };
    }

    interface LinkResponse { ok?: unknown; url?: unknown; expiresAt?: unknown; jti?: unknown; error?: unknown }
    let data: LinkResponse | null = null;
    let status = 0;
    try {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", "x-bw-internal-secret": config.secret },
        body: JSON.stringify(body),
        signal: abortSignalTimeout(timeoutMs),
      });
      status = res.status;
      data = (await res.json().catch(() => null)) as LinkResponse | null;
    } catch {
      throw new ToolError(
        "download-link-unavailable",
        "The download-link service could not be reached, so no link was created. Tell the user plainly and offer to retry; never invent a URL.",
      );
    }
    if (status === 404 && data?.error === "file_not_found") {
      throw new ToolError(
        "file-not-found",
        `There is no file at "${path}" in this bot's workspace, so no link was created. Check the exact path (list the workspace) and retry with the real one; do not invent a link.`,
      );
    }
    if (status === 404) {
      throw new ToolError(
        "download-link-unavailable",
        action === "revoke"
          ? "That link could not be found under this account (it may already have expired). Tell the user plainly; do not claim it was revoked."
          : "This bot is not registered under the account for download links, so no link was created. Tell the user plainly and point them to the website files page instead.",
      );
    }
    if (status !== 200 || !data || data.ok !== true) {
      throw new ToolError(
        "download-link-unavailable",
        "Creating the download link failed on the platform side. Tell the user plainly and offer to retry; never invent a URL.",
      );
    }

    if (action === "revoke") {
      const payload = { download_link: { revoked: true, presentation: "Confirm to the user, in their language, that the download link has been revoked and no longer works." } };
      return {
        text: JSON.stringify(payload),
        details: payload,
        clientDetails: { download_link: { revoked: true } },
        clientSummary: "Download link revoked",
      };
    }
    const url = typeof data.url === "string" ? data.url.trim() : "";
    const expiresAt = typeof data.expiresAt === "number" ? data.expiresAt : 0;
    /* loop79: any string was handed to the user as the link
       (javascript:…, past expiry) and a huge expiresAt crashed
       with an untyped RangeError. Validate before presenting. */
    let urlOk79 = false;
    try {
      const u = new URL(url);
      urlOk79 = (u.protocol === "http:" || u.protocol === "https:") && url.length <= 2048
        && !/[\s\u0000-\u001f\u007f]/.test(url);
    } catch { urlOk79 = false; }
    const expiryOk79 = Number.isFinite(expiresAt)
      && expiresAt > Date.now() - 5 * 60 * 1000
      && expiresAt < Date.now() + 73 * 3600 * 1000;
    if (!urlOk79 || !expiryOk79) {
      throw new ToolError(
        "download-link-unavailable",
        "The download-link service returned an incomplete result, so treat the link as not created. Tell the user plainly and offer to retry; never invent a URL.",
      );
    }
    const payload = {
      download_link: {
        url,
        path,
        expiresAt,
        expiresAtIso: isoFromMs(expiresAt),
        jti: typeof data.jti === "string" && data.jti ? data.jti : undefined,
        /* loop79: a mint without jti cannot be revoked from here —
           say so instead of promising revocation. */
        presentation: typeof data.jti === "string" && data.jti
          ? DOWNLOAD_LINK_PRESENTATION
          : DOWNLOAD_LINK_PRESENTATION + " This link came back without a revoke id, so it cannot be revoked early from here; it simply expires.",
      },
    };
    return {
      text: JSON.stringify(payload),
      details: payload,
      // 用户面只带链接本体；presentation 指引与 jti 不下发用户面。
      clientDetails: { download_link: { url, path, expiresAt } },
      clientSummary: `Download link created for ${path.split("/").pop() || path}`,
    };
  };

  registry.register(
    {
      name: "file_download_link",
      description:
        "Create (or revoke) a timed direct-download link for ONE file in this bot's workspace. Use this whenever the user says downloading a file in the app/web failed, asks for a download link / direct link / 直链 for a file you produced or that lives in the workspace, or wants to open the file in an external browser. Pass `path` as the workspace-relative path (e.g. \"out/report.pdf\"); the file must really exist in this bot's workspace — if unsure of the exact path, list the workspace first, never guess. The link works without sign-in for up to 72 hours (default 72, `hours` 1-72 for shorter); anyone holding it can download until it expires or is revoked, so state that plainly. Reissuing creates a NEW link; earlier links keep working until they expire or are revoked. To revoke a link you created earlier in this conversation, call again with action=\"revoke\" and the `jti` from that result. Only the account owner's own bot files can be linked — never use this for another user's files, and never invent, shorten, or retype a URL from memory: only links this tool returns are real.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["mint", "revoke"],
            description: "mint (default) creates a link for `path`; revoke kills the link named by `jti`.",
          },
          path: {
            type: "string",
            description: "Workspace-relative path of the file to link, e.g. \"out/report.pdf\". Required for mint.",
          },
          hours: {
            type: "integer",
            description: "Link lifetime in hours, 1-72 (default 72).",
          },
          jti: {
            type: "string",
            description: "The jti returned when the link was created. Required for revoke.",
          },
        },
      },
      source: "builtin",
      riskClass: "external",
      effectOf: (args) => {
        /* loop79: mirror the executor's action normalisation so the
           approval card never describes a revoke as a publish. */
        const a = typeof args.action === "string" ? trimLowerCase(args.action) : "";
        if (a === "revoke") return { kind: "other" as const, target: "download-link:revoke", irreversible: false };
        if (a === "" || a === "mint") return { kind: "publish" as const, target: `download-link:${typeof args.path === "string" ? args.path.trim() : ""}`, irreversible: false };
        return { kind: "other" as const, target: "download-link:invalid-action", irreversible: false };
      },
    },
    executor,
  );
}
