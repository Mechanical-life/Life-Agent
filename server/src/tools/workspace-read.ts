// D107: capability61/62 guardFor+readText+bad 双副本收口本叶
// （两面注册头 13 行除 61/62 后缀外逐字全等）。共同家裁决：
// types.ts 是纯助手底座（无 node: import），fs IO 不进纯底座；
// sandbox/workspace.ts 只做路径裁决不做 IO 执行（其文件头钉
// 死），且无 ToolError。故 tools 层新叶：fs 执行＋ToolError
// 文案在此单本体。内部接缝，不进 tools/index 公共面。语义原
// 样：resolveRead 任何抛错都映射 outside-workspace 句（不区
// 分 invalid/config/symlink）、not-found/超帽句逐字、帽严格
// >、utf8 读、目录读仍抛 fs 原始错误；guardFor 每次调用现读
// deps（晚绑定同原闭包）；50/55/56/59/107 的 read 变体
// not-found 文案不同，不并。
import { existsSync, readFileSync, statSync } from "node:fs";
import type { WorkspaceGuard } from "../sandbox/workspace.js";
import { ToolError, type ToolCallContext } from "./types.js";

export interface ToolGuardDeps {
  guard: WorkspaceGuard;
  guardFor?: (context: ToolCallContext) => WorkspaceGuard;
}

export function toolGuardFor(
  deps: ToolGuardDeps,
): (ctx: ToolCallContext) => WorkspaceGuard {
  return (ctx: ToolCallContext): WorkspaceGuard => deps.guardFor?.(ctx) ?? deps.guard;
}

export function toolReadText(guard: WorkspaceGuard, rel: string, capBytes: number): string {
  let abs: string;
  try { abs = guard.resolveRead(rel); }
  catch { throw new ToolError("outside-workspace", `path escapes the workspace: ${rel}`); }
  if (!existsSync(abs))
    throw new ToolError("not-found", `file not found: ${rel}; check the path with search_files`);
  const size = statSync(abs).size;
  if (size > capBytes)
    throw new ToolError("bad-args", `${rel} is ${size} bytes (cap ${capBytes}); split it first`);
  return readFileSync(abs, "utf8");
}

export function toolBad(e: unknown): ToolError {
  return new ToolError("bad-args", e instanceof Error ? e.message : String(e));
}
