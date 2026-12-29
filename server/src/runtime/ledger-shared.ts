// 台账共享叶（D116 解耦）：深度研究（research.ts）与社会信号研究
// （social-research.ts）两台账逐字同体的两小件单本体——[n] 引用
// 校验与事件 sink 故障隔离。运行时零内部依赖（只 type 引
// kernel/events ActorRef）；不进 runtime/index.ts 公共面（内部
// 接缝，两台账导出面不变）。D153 续收 active/validate/
// noteSaved/end 四同体（键名/字段/事件名注入）；D157 续收
// gateSearch/gateFetch/gateScan 三闸（计数字段/触顶字段/上限
// thunk/事件名/kind/无活跃字面注入，求值序同原形）；异形不并：
// pinsOf/summary 等字段各异，留各台账。
import type { ActorRef } from "../kernel/events.js";

/** [n] 引用校验（纯判定）：n<1 或 n>pinCount 为坏引用，同号多次
 * 只记一次、坏引用升序；非字符串经 String(markdown ?? "") 归一。 */
export function validateCitations(markdown: string, pinCount: number): { badCitations: number[]; citationCount: number; pinCount: number } {
  const seen = new Set<number>();
  const bad = new Set<number>();
  for (const match of String(markdown ?? "").matchAll(/\[(\d+)\]/g)) {
    const n = Number(match[1]);
    seen.add(n);
    if (n < 1 || n > pinCount) bad.add(n);
  }
  return {
    badCitations: [...bad].sort((a, b) => a - b),
    citationCount: seen.size,
    pinCount,
  };
}

/** 台账事件 sink（与 Research/SocialEventSink 同形，结构等价）。 */
export type LedgerEventSink = (sessionId: string, type: string, data: Record<string, unknown>, actor?: ActorRef) => void;

/** 台账事件发出：sink 缺省跳过，抛错吞掉不回滚已落账状态
 * （事实源优先，与循环 turnEndHook 同纪律）。 */
export function emitLedgerEvent(onEvent: LedgerEventSink | undefined, state: { sessionId: string; actor?: ActorRef }, type: string, data: Record<string, unknown>): void {
  if (!onEvent) return;
  try {
    onEvent(state.sessionId, type, data, state.actor);
  } catch {
    // 见上：sink 故障不回滚已落账状态。
  }
}

/** 台账活跃视图 (D153): 无条目回 undefined; 否则 {[key]: state[key],
 * ...summaryOf(state)}——key 先读、summary 后算、展开序同原形
 * (summary 同名键覆盖 key)。question/topic 键名由调用方注入。 */
export function activeLedgerRun<S, T, K extends string & keyof S>(
  runs: ReadonlyMap<string, S>,
  sessionId: string,
  key: K,
  summaryOf: (state: S) => T,
): (T & Record<K, S[K]>) | undefined {
  const state = runs.get(sessionId);
  if (!state) return undefined;
  return { [key]: state[key], ...summaryOf(state) } as T & Record<K, S[K]>;
}

/** 台账引用校验入口 (D153): 无条目回 undefined, 否则以钉数
 * validateCitations(markdown, state.pins.length) (序同原形)。 */
export function validateLedgerCitations<S extends { pins: readonly unknown[] }>(
  runs: ReadonlyMap<string, S>,
  sessionId: string,
  markdown: string,
): { badCitations: number[]; citationCount: number; pinCount: number } | undefined {
  const state = runs.get(sessionId);
  if (!state) return undefined;
  return validateCitations(markdown, state.pins.length);
}

/** 台账落盘回写 (D153): 无条目静默; 否则先 assign 路径字段
 * (reportPath/briefPath 由调用方注入), 再发 saved 事件
 * {path, pins: state.pins.length} (pins 在 assign 后读, 序同
 * 原形; 事件经 emitLedgerEvent 故障隔离, 同原 private emit)。 */
export function noteLedgerSaved<S extends { sessionId: string; actor?: ActorRef; pins: readonly unknown[] }>(
  runs: ReadonlyMap<string, S>,
  sessionId: string,
  path: string,
  eventType: string,
  assign: (state: S, path: string) => void,
  onEvent: LedgerEventSink | undefined,
): void {
  const state = runs.get(sessionId);
  if (!state) return;
  assign(state, path);
  emitLedgerEvent(onEvent, state, eventType, { path, pins: state.pins.length });
}

/** 台账收尾 (D153): 无条目回 undefined 且不删; 否则先 delete
 * 再 summaryOf(state)。info.sessionId 读两次 (get/delete 各一,
 * 同原形)。 */
export function endLedgerRun<S, T>(
  runs: Map<string, S>,
  info: { sessionId: string },
  summaryOf: (state: S) => T,
): T | undefined {
  const state = runs.get(info.sessionId);
  if (!state) return undefined;
  runs.delete(info.sessionId);
  return summaryOf(state);
}

/** 台账预算闸 (D157): 无条目回 inactive 字面 (plain/inactive 由
 * 调用方注入); 计数 >= limitOf() 时触顶——触顶字段未置才置位
 * 并发 cap 事件 {kind, limit: limitOf()} (limit 二读、data 先
 * 构后读 onEventOf, 序同原形; 事件经 emitLedgerEvent 故障
 * 隔离, 同原 private emit); 否则计数二读 +1 回 "go"。计数/
 * 触顶字段名注入, 上限与 sink 以 thunk 注入保原求值时点
 * (无条目时两者皆不读)。 */
export function gateLedgerRun<S extends { sessionId: string; actor?: ActorRef }, I extends string>(
  runs: ReadonlyMap<string, S>,
  sessionId: string,
  inactive: I,
  countKey: string & keyof S,
  cappedKey: string & keyof S,
  limitOf: () => number,
  eventType: string,
  kind: string,
  onEventOf: () => LedgerEventSink | undefined,
): I | "go" | "capped" {
  const state = runs.get(sessionId);
  if (!state) return inactive;
  const rec = state as Record<string, unknown>;
  if ((rec[countKey] as number) >= limitOf()) {
    if (!rec[cappedKey]) {
      rec[cappedKey] = true;
      const data = { kind, limit: limitOf() };
      emitLedgerEvent(onEventOf(), state, eventType, data);
    }
    return "capped";
  }
  rec[countKey] = (rec[countKey] as number) + 1;
  return "go";
}
