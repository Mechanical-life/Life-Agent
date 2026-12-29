// 外部应用工具 ext_app_catalog / ext_app_action（2026-12-13）：
// Telegram / WhatsApp / 微信 / QQ / 抖音 / TikTok /
// Instagram / Facebook 在「我的空间」目录里一键下载（无 GMS/
// YouTube/Google Play，Google 应用跳过，目录应用都不需要 GMS）
// 官方包、装进云空间虚拟空间或用网页版；沙箱 AI 可用它们。
//
// 分级审批：open/read 自动（目录工具只读 + 框架浏览器打开网页版
// 会话，用户自己登录接手）；draft 审批；send/post/delete/install
// 每次显式审批（本工具 parked，审批卡写明应用、目标与正文/版本
// 与理由，永不记住、永不晋升）。执行不在服务器侧静默发生：
// 批准后得到动作包，网页版应用只经 Life 内部空间的设备
// WebView 持久会话完成（绝不用框架通用浏览器，登录态不同）、
// 原生应用经设备审批回流由用户在 Life 空间内完成；绝不声称已发送，
// 除非后续真的在会话里完成了发送并看见结果。无凭据提取、无
// 批量自动化（站点侧每日上限 + 安装尝试上限 3 次），审计在
// 站点 bw_ext_app_audit。登录只在用户设备/浏览器会话，服务器
// 不存账号凭据与会话数据。
//
// 自动换版：版本/设备不兼容时可自选备选已验签变体（arch/dpi/
// Android 版本矩阵见目录 variants），target 必须写明所选版本 +
// 理由，审批卡即以此为准；低于安全下限（floor）必须在正文里
// 明示降级警告并经用户显式批准；试装后验证启动，失败回滚
// （移出空间）并汇报；最多 3 次，绝不循环。
//
// 装配与身份纪律与 shop_products / file_download_link 相同：
// 只在配了站点内部面密钥时注册；uid/botId 只取 actor，站点侧
// 以 hosted_bots 复核。
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolExecutor } from "./types.js";
import { isHostedUserId, HOSTED_USER_PREFIX } from "../protocol/hosted-ticket.js";

export interface ExtAppsConfig {
  baseUrl: string;
  secret: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const APP_IDS = [
  "telegram", "whatsapp", "wechat", "qq", "douyin",
  "tiktok", "instagram", "facebook",
] as const;

async function callInternal(
  config: ExtAppsConfig, path: string, body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const base = String(config.baseUrl || "").replace(/\/+$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  let data: Record<string, unknown> | null = null;
  let status = 0;
  try {
    const res = await fetchImpl(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-bw-internal-secret": config.secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs ?? 15000),
    });
    status = res.status;
    data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  } catch {
    throw new ToolError(
      "ext-apps-unavailable",
      "The external-apps catalog could not be reached. Tell the user plainly and offer to retry; never invent app state, versions or links.",
    );
  }
  if (!data || data.ok !== true) {
    const code = typeof data?.error === "string" ? data.error : `http_${status}`;
    throw new ToolError(
      code === "daily_cap" || code === "attempt_limit" ? "ext-apps-cap" : "ext-apps-unavailable",
      code === "daily_cap"
        ? "The daily cap for this action kind is reached (anti-mass-automation guardrail). Tell the user plainly, do not retry in a loop, and offer to continue tomorrow or do it manually in the app."
        : code === "attempt_limit"
          ? "Install attempts for this app reached the limit of 3 today. Stop, report what was tried and what failed, and do not loop. Offer the device-import variant or manual install from the catalog."
          : `External-apps request failed (${code}). Tell the user plainly; never invent app state or claim the action happened.`,
    );
  }
  return data;
}

function actorIds(ctx: { actor?: { userId?: string; botId?: string } } | undefined) {
  const userId = ctx?.actor?.userId;
  const botId = ctx?.actor?.botId;
  if (!isHostedUserId(userId) || !botId) {
    throw new ToolError(
      "ext-apps-unavailable",
      "External apps belong to a hosted account's workspace. Tell the user plainly this chat cannot reach their catalog, and point them to My Space （我的空间） in the app/web instead of inventing state.",
    );
  }
  return { uid: String(userId).slice(HOSTED_USER_PREFIX.length), fwBotId: botId };
}

export function registerExtAppsTools(registry: ToolRegistry, config: ExtAppsConfig): void {
  const catalogExecutor: ToolExecutor = async (_args, ctx) => {
    const ids = actorIds(ctx);
    const data = await callInternal(config, "/internal/ext-apps/catalog", { ...ids });
    const apps = Array.isArray(data.apps) ? data.apps as Array<Record<string, unknown>> : [];
    const lines = apps.map((a) => {
      const d = (a.download ?? {}) as Record<string, unknown>;
      const st = (a.state ?? {}) as Record<string, unknown>;
      return `${a.id} ${a.name} pkg=${a.pkg} status=${st.status}`
        + `${d.versionName ? ` catalogVersion=${d.versionName}` : ""}`
        + `${st.installedVersion ? ` installed=${st.installedVersion}` : ""}`
        + `${st.updateAvailable ? " UPDATE_AVAILABLE" : ""}`
        + ` download=${d.kind}:${d.url} source=${d.source}`
        + `${d.sha256 ? ` sha256=${String(d.sha256).slice(0, 16)}… signature-verified` : ""}`
        + ` web=${a.webUrl ?? "none"}(${a.webKind}) readiness=${a.readiness ?? "unknown"} needsGms=false stateSource=${st.source ?? "none"} verified=${st.verified ?? false} cloudSpace=${a.cloudSpaceUrl}`;
    });
    lines.push(
      "Rules: packages are official only (hosted verified / official direct / official page); no GMS/YouTube/Google Play in the catalog and no catalog app requires GMS; "
      + "never bundle, repackage or mirror. Login is on the user's device/browser session only — "
      + "never ask for passwords or codes in chat. Open/read is in the Life internal space session (device WebView, persistent login) — never the framework generic browser, whose profile is a different login; "
      + "draft/send/post/delete/install go through ext_app_action approval every time. "
      + "Variant matrix and security floors are in the catalog payload details; "
      + "install attempts max 3/day/app, audit-logged, rollback on launch failure.",
    );
    return {
      text: lines.join("\n"),
      details: data,
      clientSummary: `External apps catalog (${apps.length} apps)`,
    };
  };
  registry.register(
    {
      name: "ext_app_catalog",
      description:
        "Read the user's external-apps catalog in My Space: Telegram, WhatsApp, WeChat （微信）, QQ, Douyin （抖音）, TikTok, Instagram, Facebook (no GMS/YouTube/Google Play; Google apps are skipped) — per-app status (downloaded / in Life space / web / removed), official download source, catalog version, size, signature-verified SHA-256 where hosted, update availability, web-session URL and Life space link, plus the variant matrix (arch/dpi/Android) and security floors for auto version-swap. Use before answering where to download/install these apps, whether one is installed, or which variant fits the device. One-tap download/install lives in My Space （我的空间 → 外部应用）. Read-only; never invent versions, hashes or installed state.",
      parameters: { type: "object", properties: {} },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: () => ({ kind: "other", target: "ext-apps:catalog", irreversible: false }),
    },
    catalogExecutor,
  );

  const actionExecutor: ToolExecutor = async (args, ctx) => {
    const ids = actorIds(ctx);
    const appId = typeof args.appId === "string" ? args.appId : "";
    const kind = typeof args.kind === "string" ? args.kind : "";
    if (!(APP_IDS as readonly string[]).includes(appId)) {
      throw new ToolError("invalid-args", `appId must be one of: ${APP_IDS.join(", ")}`);
    }
    if (!["draft", "send", "post", "delete", "install"].includes(kind)) {
      throw new ToolError(
        "invalid-args",
        "kind must be draft, send, post, delete or install. Open/read needs no approval: use ext_app_catalog and the Life internal space; never the generic browser for these apps.",
      );
    }
    const target = typeof args.target === "string" ? args.target.trim() : "";
    const text = typeof args.text === "string" ? args.text.trim() : "";
    if ((kind === "draft" || kind === "send" || kind === "post") && !text) {
      throw new ToolError("invalid-args", `${kind} needs the exact text in \`text\` so the approval card shows what will go out.`);
    }
    if (kind === "delete" && !target) {
      throw new ToolError("invalid-args", "delete needs `target` naming exactly what will be deleted.");
    }
    if (kind === "install" && !target) {
      throw new ToolError(
        "invalid-args",
        "install needs `target` naming the chosen variant + version + reason (e.g. \"official-direct Telegram 13.4.6: hosted primary, device is arm64\"). If the chosen version is below the catalog security floor, state the downgrade warning explicitly in target and text.",
      );
    }
    const data = await callInternal(config, "/internal/ext-apps/action", {
      ...ids, appId, kind, target, text,
    });
    const action = (data.action ?? {}) as Record<string, unknown>;
    const execution = data.execution === "life_space" ? "life_space" : "device";
    const appInfo = (data.app ?? {}) as Record<string, unknown>;
    const payload = {
      ext_app_action: {
        id: action.id, appId, kind, target, status: action.status, execution,
        spaceUrl: typeof appInfo.spaceUrl === "string" ? appInfo.spaceUrl : undefined,
        presentation:
          execution === "life_space"
            ? "Approved and queued to the Life internal space (the persistent device WebView session the user sees in My Space). Do NOT use browser_navigate/browser_observe/browser_act or any generic browser for this: that profile is a different login and will hit a login wall. Tell the user to tap Execute in Life space on the approved action (My Space / device dispatch); Life opens the app inside its own space and carries out the exact approved text there. If that space session is not signed in, Life stops at the login wall and the user signs in once inside the space, then taps Execute again — never ask for credentials or codes in chat. Never claim it was sent/posted until the action status reads done."
            : "Approved packet recorded. Native-app execution happens on the user's device via device approval return — give the user the exact approved text/target and the deep link, and never claim it was sent, posted, deleted or installed until the user or a later catalog read confirms it. For install: trial-install in the virtual space, verify launch, roll back (remove from space) on failure, report each attempt; max 3 attempts, never loop.",
      },
    };
    return {
      text: JSON.stringify(payload),
      details: payload,
      clientDetails: { ext_app_action: { id: action.id, appId, kind, status: action.status } },
      clientSummary: `${appId} ${kind} approved`,
    };
  };
  registry.register(
    {
      name: "ext_app_action",
      description:
        "Request an approved action in an external app (Telegram, WhatsApp, WeChat, QQ, Douyin, TikTok, Instagram, Facebook): kind=draft|send|post|delete|install. Every call raises an approval card showing the app, target and exact text (or chosen variant+version+reason for install) — approval is per-call, never remembered. Use for drafting/sending messages, posting, deleting, or installing/swapping a version in the Life independent space. Auto version-swap: if a version/device is incompatible, pick an alternate verified variant from ext_app_catalog's matrix (official signature only), name version+reason in target, warn explicitly on any downgrade below the security floor, trial-install, verify launch, roll back on failure, report; max 3 attempts/day/app. No credential extraction, no mass automation, respect each app's ToS and rate limits. Open/read visible content needs no approval — it happens in the Life internal space session, never the framework generic browser (different login). Never ask the user to paste passwords, codes or session data in chat.",
      parameters: {
        type: "object",
        properties: {
          appId: { type: "string", enum: [...APP_IDS], description: "Which external app." },
          kind: {
            type: "string",
            enum: ["draft", "send", "post", "delete", "install"],
            description: "draft = prepare text; send/post = publish it; delete = remove target; install = install/swap variant in virtual space.",
          },
          target: {
            type: "string",
            description: "Recipient/channel/post to act on; for install: chosen variant + version + reason (+ downgrade warning if below floor).",
          },
          text: {
            type: "string",
            description: "Exact draft/message/post text shown on the approval card.",
          },
        },
        required: ["appId", "kind"],
      },
      source: "builtin",
      riskClass: "external",
      approvalClass: "parked",
      // Safety loop: per-call approval, never promoted to standing/task grants.
      neverPromote: ["production"],
      effectOf: (args) => ({
        kind: args.kind === "delete" ? "delete"
          : args.kind === "send" ? "send"
          : args.kind === "post" ? "publish" : "other",
        target: `ext-app:${typeof args.appId === "string" ? args.appId : ""}:${typeof args.target === "string" ? args.target : ""}`,
        irreversible: args.kind === "delete",
      }),
    },
    actionExecutor,
  );
}
