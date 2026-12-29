// 辅助模块 A5（T-84 批四十八）：F4 登录态 Cookie 治理——辅助模块
// 末批。设计口径（framework-aux-module-design-2026-11-14 §一/§二
// F4/§四，主会话裁定）：
//
// - 只走本地轨：Cookie 是用户本机凭证。本工具归 credential 级
//   （AUX_TOOL_GRADES，批四十五留位、本批接上）——托管 actor
//   （bw: 前缀）在执行器入口以 not-found 拒，不可见＝不存在，
//   与 faces 越级 404 同形态，不泄露装配构成。
// - 框架不经手 Cookie 值：由外部件 yt-dlp 以 --cookies-from-
//   browser 在其自己进程内直读用户本机浏览器 Cookie；框架只传
//   浏览器名与目标 URL——不接收、不落盘、不进日志、不进事件，
//   连内存透传都不做（比 BYOK 中转红线更严一档）。框架侧只留
//   使用事实元信息（浏览器/平台/时刻，见 fetchAuxVideoInfo 的
//   details.loginState），供审计回看。
// - 每次单独审批、硬规则双轨不降档：ToolDef 声明 neverPromote
//   ["credentials"]（N-6）——治理 relaxed 放行、挣得的自治、名单
//   Allow 三条免问路径在管线里同过 neverPromoteReason 硬门，本
//   工具恒开票问人，FREE 轨不降此档；审批呈现（effectOf）写明
//   浏览器登录态＋平台＋单次口径。
// - 失败响亮专码、绝不静默降级：浏览器不在场＝cookies-browser-
//   missing、档案读不动＝cookies-unreadable、平台拒收＝cookies-
//   rejected（归类在 aux-video.ts 的 classifyAuxCookieFailure）；
//   带 Cookie 失败后不许改走匿名重试。
// - 单件获取本体不重写：与 video_info 共用 fetchAuxVideoInfo，
//   仅多传 cookiesFromBrowser 选项（白名单/缺口/探测/落盘口径
//   全部同一份）。回填 A3 缺口：抖音/西瓜在批四十六卡 Cookie，
//   本工具即其正路（真 Cookie 真平台实测归用户机）。

import { ToolError, type ApprovalEffect, type ToolCallContext, type ToolExecutor } from "./types.js";
import type { ToolRegistry } from "./registry.js";
import { auxToolAllowedForActor } from "./aux-fetch.js";
import { identifyAuxPlatform } from "./aux-platforms.js";
import {
  AUX_COOKIE_BROWSERS,
  createAuxYtdlpRunner,
  fetchAuxVideoInfo,
  resolveAuxCookiesBrowser,
  type AuxVideoToolDeps,
} from "./aux-video.js";

export const AUX_COOKIE_TOOL_NAME = "video_info_with_cookies";

/**
 * 审批呈现（effectOf）：卡面必须一眼看清三件事——用哪个浏览器
 * 的登录态、访问哪个平台、批准只管这一次。浏览器名在此只作呈
 * 现（软解析，不抛错）；执行器内另有硬校验。
 */
export function videoInfoWithCookiesEffect(args: Record<string, unknown>): ApprovalEffect | undefined {
  if (!args || typeof args !== "object" || Array.isArray(args)) return undefined;
  const rawUrl = typeof args.url === "string" && args.url.trim() ? args.url.trim() : null;
  if (!rawUrl) return undefined;
  /* loop81: the approval card is a trust surface — model-supplied
     browser/url text used to ride verbatim (newlines, bidi, 500
     chars) into the card the human approves, and an unparseable or
     javascript: URL was presented as the site being read. Only a
     whitelisted browser name and a parsed http(s) host / known
     platform label are ever shown; anything else is stated as
     invalid-and-will-be-refused, never echoed. */
  const browserRaw = typeof args.browser === "string" ? args.browser.trim().toLowerCase() : "";
  const browser = (AUX_COOKIE_BROWSERS as readonly string[]).includes(browserRaw)
    ? browserRaw
    : "a browser on this machine (the named browser is missing or unsupported and the call will be refused)";
  let platformLabel = "the site in the supplied URL (not a valid https video URL — the call will be refused)";
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "https:" && !url.username && !url.password) {
      const entry = identifyAuxPlatform(rawUrl);
      platformLabel = entry ? `${entry.labelZh} (${entry.labelEn})` : url.hostname.slice(0, 120);
    }
  } catch {
    // 呈现层尽力而为：URL 形状的硬校验在执行器里。
  }
  return {
    kind: "other",
    target:
      `Use the ${browser} login state on this machine to read ${platformLabel}: ` +
      "yt-dlp reads that browser's cookies inside its own process — the framework never receives the cookie values. " +
      "This approval covers this single call only; every use asks again.",
    irreversible: false,
  };
}

export function registerAuxCookieTools(registry: ToolRegistry, deps: AuxVideoToolDeps): void {
  const runner = createAuxYtdlpRunner(deps);
  const executor: ToolExecutor = async (args: Record<string, unknown>, context: ToolCallContext) => {
    if (!auxToolAllowedForActor(AUX_COOKIE_TOOL_NAME, context.actor)) {
      // 托管面不可见：只说不存在（credential 级闸，批四十五判定面）。
      throw new ToolError("not-found", "tool not available in this context");
    }
    // 浏览器名硬校验在任何外部件调用之前（bad-args 响亮拒）。
    const browser = resolveAuxCookiesBrowser(args.browser);
    return fetchAuxVideoInfo(deps, runner, args, context, { cookiesFromBrowser: browser });
  };
  registry.register(
    {
      name: AUX_COOKIE_TOOL_NAME,
      description:
        "Like video_info, but for video pages that refuse anonymous reads (Douyin and iXigua are the known cases): the locally installed yt-dlp reads the cookies of a browser on THIS machine inside its own process (--cookies-from-browser). Cookie values never enter the framework — they are not received, stored, written to disk, or logged; only the browser name, platform, and time of use are recorded. Local machines only: this tool does not exist for hosted tenants. Every single call is approved individually — approval is never remembered or promoted, on either governance track. If the named browser is not installed, its cookies cannot be read, or the platform rejects them, the tool fails loudly with a specific code and never silently retries without cookies.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", minLength: 1, description: "Absolute https URL of the video page" },
          browser: {
            type: "string",
            enum: [...AUX_COOKIE_BROWSERS],
            description: "Browser on this machine whose login state yt-dlp should read (inside its own process)",
          },
          subtitles: { type: "boolean", description: "Also fetch platform subtitle text (manual subtitles preferred over auto captions)" },
          subtitleLangs: {
            type: "array",
            items: { type: "string" },
            description: "Preferred subtitle language codes (default: original language, then Chinese, then English; at most 3 are fetched)",
          },
          save: { type: "boolean", description: "Also save the raw extractor metadata JSON into the workspace (aux/)" },
        },
        required: ["url", "browser"],
      },
      source: "builtin",
      riskClass: "external",
      // N-6 凭据类永不晋升：每次使用单独审批，不许「记住」豁免，
      // 治理双轨不降档（设计 §二 F4 硬规则）。
      neverPromote: ["credentials"],
      effectOf: videoInfoWithCookiesEffect,
    },
    executor,
  );
}
