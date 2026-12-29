// 版本线执行闸叶（D37 巨石净减第七片）：server（7160）内 restrictedNow 判定＋
// 5 处受限回绝模板收口；每次受理现问装配判定（版本线可运行中抬升），未注入/
// 未受限放行，判定抛错 fail-closed（running=unknown）。options 对象传入保两次
// 读 executionGate（判空＋try 内调用）的 getter 语义。不进 index 公共面（同 D29–D36）。
import type { ServerResponse } from "node:http";
import { sendJson } from "./http-body.js"; /* D31 */

export type ExecutionGate = () => { restricted: boolean; running: string; floor: string | null } | null;
export function rejectVersionRestricted(res: ServerResponse, options: { executionGate?: ExecutionGate }): boolean {
  if (!options.executionGate) return false;
  let assessment: ReturnType<ExecutionGate>;
  try { assessment = options.executionGate(); } catch {
    sendJson(res, 403, { error: "version-restricted", running: "unknown", floor: null });
    return true;
  }
  if (!assessment?.restricted) return false;
  sendJson(res, 403, { error: "version-restricted", running: assessment.running, floor: assessment.floor });
  return true;
}
