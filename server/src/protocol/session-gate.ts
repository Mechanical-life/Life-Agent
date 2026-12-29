// 会话守卫共享叶（D34 巨石净减第四片）：protocol/server.ts（7451，
// 第一巨石）内 28 处同一守卫模板——会话 id 形状非法回 400
// invalid-session-id、归属闸不过回 403 session-forbidden（27 处
// 路由面 return、1 处 canvasLoop return null，模板逐字相同，apply
// 内重构断言全等）。现收口本叶 rejectSessionGate：已回绝回 true，
// 调用点 `if (rejectSessionGate(...)) return;` 顺序/错误码不变。
// 归属判以 thunk 传入而非布尔：原模板先 assert 后判归属，非法 id
// 绝不触发 sessionAccessAllowed（其 ownerOf 读日志并写归属缓存，
// 先判即改副作用序）；thunk 保求值顺序逐字。形状不同三处不并入
// （run-estimate/interview 夹托管 400、handoff 失败先复位草稿）。
// 不进 protocol/index.ts 公共面（内部接缝，同 D29–D33 口径）。
import type { ServerResponse } from "node:http";
import { assertSessionId } from "../kernel/event-log.js";
import { sendJson } from "./http-body.js"; /* D31 */

export function rejectSessionGate(
  res: ServerResponse,
  sessionId: string,
  accessAllowed: () => boolean,
): boolean {
  try {
    assertSessionId(sessionId);
  } catch {
    sendJson(res, 400, { error: "invalid-session-id" });
    return true;
  }
  if (!accessAllowed()) {
    sendJson(res, 403, { error: "session-forbidden" });
    return true;
  }
  return false;
}

/** 在册判收口（D36 巨石净减第六片）：server（7191）内 15 处同一模板——不在册回
 * 404 session-not-found（14 return＋canvasLoop return null）；list 恰调用一次。 */
export function rejectUnknownSession(res: ServerResponse, sessionId: string, listSessionIds: () => string[]): boolean {
  if (listSessionIds().includes(sessionId)) return false;
  sendJson(res, 404, { error: "session-not-found" });
  return true;
}

/** 守卫＋在册连排收口（D38 巨石净减第八片）：server（7130）内 13 处两行连排
 * （12 return＋canvasLoop return null）合流；短路序同原两行，list 恰在守卫过后调用。 */
export function rejectKnownSessionGate(res: ServerResponse, sessionId: string, accessAllowed: () => boolean, listSessionIds: () => string[]): boolean {
  return rejectSessionGate(res, sessionId, accessAllowed) || rejectUnknownSession(res, sessionId, listSessionIds);
}
