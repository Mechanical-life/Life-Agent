// protocol HTTP 体/JSON 应答共享叶（D31 巨石净减首片）：MAX_BODY_BYTES/
// sendJson/readJsonBody/readRawBody 原在 server.ts 与 faces.ts 各一份
// 近逐字副本（faces 的 readJsonBody 多一道对象体校验），现收口本叶，
// 两巨石同依赖本叶、调用点零改（faces 以别名取 readJsonObjectBody）。
// 零相对 import（仅 node:http 类型），不进 protocol/index.ts 公共面
// （内部接缝，同 D29/D30 口径）；上限/错误码/应答头口径逐字不变。
import type { IncomingMessage, ServerResponse } from "node:http";

/** JSON 体上限（2026-12-19 无硬限制批：256KB→4MB）：长消息/
 * 文本附件内联（站点侧 50 万字）不许在框架门口被掐；本面只对
 * 站点网关/本地开放，4MB 仍是内存保护界。 */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  let text: string;
  try {
    text = JSON.stringify(body ?? {}) ?? "{}"; /* loopcont35: never an empty body */
  } catch {
    // loop90: BigInt/循环引用体旧实现直接抛穿 handler（catch 路再抛
    // 即无应答挂死）；应答叶永不抛，降级 internal-error 明示。
    status = status >= 400 ? status : 500;
    text = JSON.stringify({ error: "internal-error" });
  }
  if (!res.headersSent) {
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(text), /* loopcont35: chunked loss was undetectable */
    });
  }
  res.end(text);
}

/** 捕获错误应答收口（D35 巨石净减第五片）：server（7254）与
 * faces（4930）两巨石内 34 处同一四行模板（21+13，含 faces
 * fallback 变量码）——{error:code,message:error instanceof
 * Error?error.message:String(error)}，状态/错误码逐字不变。
 * 带额外字段、字面 message、单行形不并入（单行零净减）。 */
export function sendCaughtError(res: ServerResponse, status: number, code: string, error: unknown): void {
  sendJson(res, status, {
    error: code,
    message: describeCaught(error),
  });
}

/** loop90: 非 Error 抛出物人话化（旧 String({})="[object Object]"）。 */
function describeCaught(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    const text = JSON.stringify(error);
    if (text) return text.length > 200 ? `${text.slice(0, 200)}…` : text;
  } catch { /* fall through */ }
  return String(error);
}

export async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new Error("body-too-large");
    chunks.push(buf);
  }
  let text: string;
  try {
    // loop90: 非法 UTF-8 旧实现静默 U+FFFD 改体；明拒（SyntaxError
    // 类保留，调用方 invalid-json 映射不变）。
    text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new SyntaxError("body-not-utf8");
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // BOM 容忍
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // 不把体片段带进错误消息（sendCaughtError 会回客户端）。
    throw new SyntaxError("body-not-json");
  }
}

/** faces 面 JSON 体口径（原 faces.ts readJsonBody）：在 readJsonBody
 * 之上只收对象体——空体已由 readJsonBody 回 {}，数组/标量/null
 * 一律 body-not-object，校验行与错误码同原实现逐字。 */
export async function readJsonObjectBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parsed = await readJsonBody(req);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("body-not-object");
  }
  return parsed as Record<string, unknown>;
}

/** 原始字节体读取（上传面用）：上限独立于 JSON 体，超限抛 body-too-large。 */
export async function readRawBody(req: IncomingMessage, cap: number): Promise<Buffer> {
  // loop90: cap=NaN 时 size>cap 恒假=无界读；坏 cap 明拒（编程错误）。
  if (!Number.isFinite(cap) || cap < 0) throw new Error("body-cap-invalid");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buf.length;
    if (size > cap) throw new Error("body-too-large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

/** faces 未注入/不存在面 404 收口（D39 巨石净减第九片）：faces（4891）内 77 处
 * 同一应答（42 四行 if 块＋35 两行形，含 senses-grants 缺账 5 处）合流，体与回 true 逐字。 */
export function sendNotFound(res: ServerResponse, pathname: string): true {
  sendJson(res, 404, { error: "not-found", path: pathname });
  return true;
}

/** faces 已处理应答收口（D40 巨石净减第十片）：faces（4730）内 263 处
 * sendJson 后紧跟 return true（145 四行/多行 if 块＋118 两行/多行形）合流，参数与回 true 逐字。 */
export function sendJsonHandled(res: ServerResponse, status: number, body: unknown): true {
  sendJson(res, status, body);
  return true;
}

/** server 400 error+issues 收口（D43 巨石净减第十三片）：server（7117）内
 * 35 处同一校验应答（11 四行多行形＋24 单行形，含 1 处 extra interview）
 * 合流，状态/键序 error/issues/extra 逐字不变。 */
export function send400Issues(res: ServerResponse, error: string, issues: string[], extra?: Record<string, unknown>): void {
  // loop90: extra 不得覆写 error/issues 本体（旧展开序可劫持）。
  sendJson(res, 400, { ...extra, error, issues });
}
