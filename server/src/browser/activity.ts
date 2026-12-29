// 浏览器卡内容面（定版 2.8.1）：ACTIVITY_SNAPSHOT/DELTA 的内容对象
// 形状——内核事件 browser/activity 携带全量内容快照，协议桥据相邻
// 两份内容生成 ACTIVITY_DELTA，投影器把最新一份折进共享状态
// /browsers 分区。三处共用本文件定义，保证逐字段一致。
// 纪律：内容里只有截图引用（AttachmentRef）没有 base64 本体；URL
// 经敏感参数打码后才进内容（T-6-09）。

import type { AttachmentRef } from "./attachments.js";

export const BROWSER_ACTIVITY_TYPE = "BROWSER";
/** CUSTOM 事件 browser.viewer 的自有 schema 版本（定版：CUSTOM＋版本号承接）。 */
export const VIEWER_CUSTOM_SCHEMA = 1;
/** 接管 resume 负载的自有 schema 版本（负载本体走既有 resume 通道，此号随 detail 声明）。 */
export const TAKEOVER_RESUME_SCHEMA = 1;

export type BrowserStatus =
  | "queued"
  | "starting"
  | "working"
  | "waiting_user"
  | "paused"
  | "completed"
  | "failed"
  | "ended";

export type ControlOwner = "bot" | "user";

export interface BrowserStep {
  n: number;
  /** 步骤标题：英文回退文本（新数据恒为英文；旧投影可能为中文原文）。 */
  title: string;
  /** 步骤标题的 i18n 键（`browser.step.<key>`，客户端据此译文；旧投影无此字段）。 */
  titleKey?: string;
  titleVars?: Record<string, string>;
  status: "done" | "current" | "failed";
  at: number;
}

export interface BrowserActivityContent {
  activityType: typeof BROWSER_ACTIVITY_TYPE;
  activityId: string;
  /** 浏览器会话内部 id（与 activityId 一对一，本批同值不同名以备多 tab 扩展）。 */
  browserSessionId: string;
  sessionId: string;
  status: BrowserStatus;
  controlOwner: ControlOwner;
  /** 双浏览器区分（ForgeMind 批）：agent＝服务端代理浏览器；用户浏览器不在此活动面。 */
  surface?: "agent";
  /** 当前步骤的人话标题：英文回退文本（新数据恒为英文；旧投影可能为中文原文）。 */
  stepTitle: string;
  /** 当前步骤标题的 i18n 键（`browser.step.<key>`；旧投影无此字段）。 */
  stepTitleKey?: string;
  stepTitleVars?: Record<string, string>;
  steps: BrowserStep[];
  site: { domain: string };
  tabTitle: string;
  /** 打码后的 URL（卡面与日志同值；敏感 query 参数值已替换）。 */
  url: string;
  screenshot: AttachmentRef | null;
  updatedAt: number;
}

/** 浏览器步骤标题键（T-64：服务端只发 key＋变量，译文一律走客户端 i18n）。 */
export type BrowserStepTitleKey =
  | "queued" | "starting" | "startFailed" | "ready"
  | "closedDone" | "stoppedByUser" | "closedService" | "idleRecycled"
  | "waitLogin" | "waitCaptcha" | "userHandled" | "userActing" | "userReturned"
  | "dialogHandled" | "opened" | "openFailed" | "observed"
  | "typed" | "clicked" | "pressed" | "selected" | "scrolled"
  | "actionFailed" | "extracted" | "screenshot" | "loginFilled";

/** 各 key 的英文回退文本（与客户端 `browser.step.<key>` 的 en 词条逐字一致）。 */
export const BROWSER_STEP_TEXT_EN: Record<BrowserStepTitleKey, string> = {
  queued: "Waiting for a browser slot",
  starting: "Starting the browser…",
  startFailed: "Browser failed to start",
  ready: "Browser ready",
  closedDone: "Task finished, browser closed",
  stoppedByUser: "You stopped the browser",
  closedService: "Service shutting down, browser reclaimed",
  idleRecycled: "Idle timeout — browser reclaimed",
  waitLogin: "Waiting for you to handle sign-in",
  waitCaptcha: "Waiting for you to complete the human check",
  userHandled: "You handled it — continuing",
  userActing: "You are in control",
  userReturned: "You handed control back",
  dialogHandled: "Handled dialog ({type})",
  opened: "Opened {domain}",
  openFailed: "Failed to open the page",
  observed: "Inspected the page structure",
  typed: "Typed into “{target}”",
  clicked: "Clicked “{target}”",
  pressed: "Pressed {target}",
  selected: "Selected “{target}”",
  scrolled: "Scrolled the page",
  actionFailed: "Action failed ({kind})",
  extracted: "Extracted page content",
  screenshot: "Captured the current screen",
  loginFilled: "Filled the sign-in form ({domain})",
};

/** 英文回退文本：key＋变量代入（与客户端 translate 的占位符口径一致）。 */
export function browserStepTextEn(key: BrowserStepTitleKey, vars?: Record<string, string>): string {
  let text = BROWSER_STEP_TEXT_EN[key];
  if (vars) for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, value);
  return text;
}

const SENSITIVE_QUERY = /token|key|password|passwd|secret|session|auth|code/i;

/** URL 敏感参数打码：疑似密钥类 query 参数值替换为 •••（键名保留）。 */
export function scrubUrl(raw: string): string {
  try {
    const url = new URL(raw);
    for (const key of [...url.searchParams.keys()]) {
      if (SENSITIVE_QUERY.test(key)) url.searchParams.set(key, "•••");
    }
    return url.toString();
  } catch {
    return raw;
  }
}

export function domainOf(raw: string): string {
  try {
    return new URL(raw).hostname;
  } catch {
    return "";
  }
}
