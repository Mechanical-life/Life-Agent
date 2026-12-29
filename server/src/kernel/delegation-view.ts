// 委托链可视化数据面（审计跟进批 T-25，B3）：把根 run 与各级委派
// 子 run 的运行记录组装成树形状态数据——谁在做什么、进度到哪、
// 花了多少。SA 差距表核实结论：SA 有委托机制与来源徽标，但没有
// 委托链树/泳道数据面——本模块补数据面与查询面，呈现留给客户端。
// 纪律：纯构建（同输入同输出、定序稳定）；父指针成环断环明示，
// 不无限递归；重复 runId 首条为准、余者计数明示，不静默吞。

import type { DispatchOrder, DispatchResult } from "./loop/types.js";
import { compareStrings, isFiniteNumber, isPositiveFinite } from "../runtime/value-checks.js"; /* D168+D175+D176 */
import { clampZeroCap } from "../runtime/clamp-zero-cap.js"; /* D194 */
import { clampOneCap } from "../runtime/clamp-one-cap.js"; /* D199 */
import { arrayUnshift } from "../runtime/array-unshift.js"; /* D279 */

export type DelegationRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "rejected"
  | "canceled"
  | "stalled"
  | "capped";

export interface DelegationRunRecord {
  runId: string;
  /** 父 run（根 run 缺省）。 */
  parentRunId?: string;
  /** 产生本 run 的分派单 id（直发 run 缺省）。 */
  orderId?: string;
  botId: string;
  botName?: string;
  /** 任务摘要（人话一行）。 */
  task?: string;
  /** 链归属打标（AGT-2D）：本跳所属链 id 与代发起主体，跨线视图据此串链。 */
  chainId?: string;
  onBehalfOf?: string;
  status: DelegationRunStatus;
  steps?: number;
  maxSteps?: number;
  usage?: { costUsd?: number; tokens?: number };
  startedAt?: number;
  endedAt?: number;
  error?: string;
}

export interface DelegationProgress {
  steps: number;
  maxSteps?: number;
  /** steps/maxSteps（两者齐备且 maxSteps>0 时给出，夹到 [0,1]）。 */
  ratio?: number;
}

export interface DelegationNode extends DelegationRunRecord {
  progress: DelegationProgress;
  /** 父指针成环被断开（本节点因此成为根/孤儿）。 */
  cycleBroken?: boolean;
  children: DelegationNode[];
}

export interface DelegationTotals {
  runs: number;
  byStatus: Record<DelegationRunStatus, number>;
  costUsd: number;
  tokens: number;
  /** 被忽略的重复 runId 条数（首条为准）。 */
  duplicates: number;
}

export interface DelegationTree {
  roots: DelegationNode[];
  /** 父 run 不在记录集内的节点（数据不全时的诚实落点，不假装是根）。 */
  orphans: DelegationNode[];
  totals: DelegationTotals;
}

// loop99 数值卫生：NaN/Infinity/负数不许毒化进度与合计（旧口径
// costUsd=NaN 合计变 NaN、steps=NaN ratio=NaN、负花费把总账
// 拉负）。坏值按 0/缺省计，呈现面不编造。
// 上限 1e9：单条 1e308 合计求和仍溢出 Infinity（fuzz 实证）。
const saneCount = (value: unknown): number =>
  isPositiveFinite(value) /* D175 */
    ? Math.min(1e9, Math.floor(value))
    : 0;
const saneAmount = (value: unknown): number =>
  isPositiveFinite(value) ? Math.min(1e9, value) : 0; /* D175 */
const KNOWN_STATUSES: ReadonlySet<string> = new Set([
  "running", "completed", "failed", "rejected", "canceled", "stalled", "capped",
]);

function progressOf(record: DelegationRunRecord): DelegationProgress {
  const steps = saneCount(record.steps);
  const maxSteps = saneCount(record.maxSteps);
  const progress: DelegationProgress = {
    steps,
    ...(maxSteps > 0 ? { maxSteps } : {}),
  };
  if (maxSteps > 0) {
    progress.ratio = clampZeroCap(1, steps / maxSteps);
  }
  return progress;
}

function byStartThenId(a: DelegationRunRecord, b: DelegationRunRecord): number {
  const startOf = (r: DelegationRunRecord): number =>
    typeof r.startedAt === "number" && Number.isFinite(r.startedAt) ? r.startedAt : 0;
  const dt = startOf(a) - startOf(b);
  return dt !== 0 ? dt : compareStrings(a.runId, b.runId); /* D168 */
}

/** 纯构建：运行记录集 → 委托树（根/孤儿分列）＋全局合计。 */
export function buildDelegationTree(
  records: readonly DelegationRunRecord[],
): DelegationTree {
  const byId = new Map<string, DelegationRunRecord>();
  let duplicates = 0;
  for (const record of records) {
    if (byId.has(record.runId)) {
      duplicates++;
      continue;
    }
    byId.set(record.runId, record);
  }

  const nodes = new Map<string, DelegationNode>();
  for (const record of byId.values()) {
    // loop99: 节点数值字段消毒、usage 拷贝（调用方事后改不回
    // 写树）、输入自带 cycleBroken 不认（只有真断环才标）。
    const { cycleBroken: _spoofed, steps: _steps, maxSteps: _maxSteps, usage: _usage, ...rest } =
      record as DelegationRunRecord & { cycleBroken?: boolean };
    nodes.set(record.runId, {
      ...rest,
      steps: saneCount(record.steps),
      ...(saneCount(record.maxSteps) > 0 ? { maxSteps: saneCount(record.maxSteps) } : {}),
      ...(record.usage
        ? { usage: { costUsd: saneAmount(record.usage.costUsd), tokens: saneCount(record.usage.tokens) } }
        : {}),
      progress: progressOf(record),
      children: [],
    });
  }

  // loop99 环检测 O(n)：父指针是函数图，迭代标记找环成员（旧
  // 口径每节点沿父链全程上行 O(n²)，4000 深链构建 2 秒、20000
  // 深链 >60 秒未完——呈现面查询可被深链记录拖死）。语义不变：
  // 环成员断环归 orphans 标 cycleBroken；链入环的非环节点照常
  // 挂在父节点下。
  const inCycle = new Set<string>();
  const settled = new Set<string>();
  for (const start of nodes.values()) {
    if (settled.has(start.runId)) continue;
    const path: DelegationNode[] = [];
    const pathAt = new Map<string, number>();
    let cursor: DelegationNode | undefined = start;
    while (cursor && !settled.has(cursor.runId)) {
      const seenAt = pathAt.get(cursor.runId);
      if (seenAt !== undefined) {
        for (let i = seenAt; i < path.length; i++) inCycle.add(path[i]!.runId);
        break;
      }
      pathAt.set(cursor.runId, path.length);
      path.push(cursor);
      cursor = cursor.parentRunId ? nodes.get(cursor.parentRunId) : undefined;
    }
    for (const node of path) settled.add(node.runId);
  }

  const roots: DelegationNode[] = [];
  const orphans: DelegationNode[] = [];
  for (const node of nodes.values()) {
    if (!node.parentRunId) {
      roots.push(node);
      continue;
    }
    const parent = nodes.get(node.parentRunId);
    if (!parent) {
      orphans.push(node);
      continue;
    }
    if (inCycle.has(node.runId)) {
      node.cycleBroken = true;
      orphans.push(node);
      continue;
    }
    parent.children.push(node);
  }

  // loop99: 迭代排序，深链不爆栈（旧 sortDeep 递归）。
  const sortDeep = (list: DelegationNode[]): void => {
    const stack: DelegationNode[][] = [list];
    while (stack.length) {
      const current = stack.pop()!;
      current.sort(byStartThenId);
      for (const node of current) {
        if (node.children.length) stack.push(node.children);
      }
    }
  };
  sortDeep(roots);
  sortDeep(orphans);

  const totals: DelegationTotals = {
    runs: nodes.size,
    byStatus: { running: 0, completed: 0, failed: 0, rejected: 0, canceled: 0, stalled: 0, capped: 0 },
    costUsd: 0,
    tokens: 0,
    duplicates,
  };
  for (const node of nodes.values()) {
    // loop99: 未知 status 不许往 byStatus 塞键（"weird"/"__proto__"/
    // "constructor" 旧口径产 NaN 键污染合计形状）；只计已知态，
    // 节点本身仍在树里诚实呈现。
    if (KNOWN_STATUSES.has(node.status)) totals.byStatus[node.status]++;
    totals.costUsd += saneAmount(node.usage?.costUsd);
    totals.tokens += saneCount(node.usage?.tokens);
  }
  return { roots, orphans, totals };
}

/** 记录来源注入面：装配侧接运行记录的真源（事件折叠/账本/内存）。 */
export interface DelegationRecordSource {
  listRuns(): DelegationRunRecord[];
}

/**
 * 内存记录源（T-33 G6）：委派发生面（ask_teammate 工具等）经
 * record() 写入，DelegationView 从此读。同 runId 后写覆盖先写
 * （状态推进语义：running→completed 是同一条记录的两次落账）。
 * 进程内有界（默认 500 条，超限丢最旧），不落盘——委托链是
 * 运行时呈现面，审计真源仍是各会话事件日志。
 */
export class InMemoryDelegationRecordSource implements DelegationRecordSource {
  private readonly records = new Map<string, DelegationRunRecord>();
  private readonly cap: number;

  constructor(cap = 500) {
    // loop99: cap=NaN/Infinity 旧口径 size>cap 恒 false 变无界
    // 内存；坏值回默认 500，合法值取整夹 [1, 100000]。
    this.cap =
      isFiniteNumber(cap) /* D176 */
        ? clampOneCap(100000, Math.floor(cap))
        : 500;
  }

  record(record: DelegationRunRecord): void {
    if (!record || typeof record.runId !== "string" || !record.runId) return;
    this.records.delete(record.runId);
    // loop99: 存拷贝，调用方事后改记录/usage 不回写记录源。
    this.records.set(record.runId, {
      ...record,
      ...(record.usage ? { usage: { ...record.usage } } : {}),
    });
    while (this.records.size > this.cap) {
      const oldest = this.records.keys().next().value as string;
      this.records.delete(oldest);
    }
  }

  listRuns(): DelegationRunRecord[] {
    return [...this.records.values()].map((record) => ({
      ...record,
      ...(record.usage ? { usage: { ...record.usage } } : {}),
    }));
  }
}

/** 查询面：树/子树/祖先链/逐 bot 聚合，全部从同一构建结果派生。 */
export class DelegationView {
  private readonly source: DelegationRecordSource;

  constructor(source: DelegationRecordSource) {
    this.source = source;
  }

  tree(): DelegationTree {
    return buildDelegationTree(this.source.listRuns());
  }

  /** 租户过滤树（ForgeMind 批）：只留 botId 命中或 onBehalfOf 命中
   * 的记录——托管面据票据 actor 调用，他人链条不进投影。 */
  treeFor(filter: { botId?: string | undefined; userId?: string | undefined }): DelegationTree {
    return buildDelegationTree(this.source.listRuns().filter((r) =>
      (filter.botId !== undefined && r.botId === filter.botId) ||
      (filter.userId !== undefined && r.onBehalfOf === filter.userId)));
  }

  byBotFor(filter: { botId?: string | undefined; userId?: string | undefined }) {
    const rows = this.source.listRuns().filter((r) =>
      (filter.botId !== undefined && r.botId === filter.botId) ||
      (filter.userId !== undefined && r.onBehalfOf === filter.userId));
    const aggregate = new Map<string, { botId: string; runs: number; failed: number; costUsd: number; tokens: number }>();
    for (const record of rows) {
      const entry = aggregate.get(record.botId) ?? { botId: record.botId, runs: 0, failed: 0, costUsd: 0, tokens: 0 };
      entry.runs++;
      if (record.status === "failed" || record.status === "rejected") entry.failed++;
      entry.costUsd += saneAmount(record.usage?.costUsd);
      entry.tokens += saneCount(record.usage?.tokens);
      aggregate.set(record.botId, entry);
    }
    return [...aggregate.values()].sort((a, b) => compareStrings(a.botId, b.botId)); /* D168 */
  }

  private index(): Map<string, DelegationNode> {
    const tree = this.tree();
    const map = new Map<string, DelegationNode>();
    // loop99: 迭代遍历，深链不爆栈。
    const stack: DelegationNode[] = [...tree.roots, ...tree.orphans];
    while (stack.length) {
      const node = stack.pop()!;
      map.set(node.runId, node);
      for (const child of node.children) stack.push(child);
    }
    return map;
  }

  subtree(runId: string): DelegationNode | undefined {
    return this.index().get(runId);
  }

  /** 根 → 该 run 的祖先链（含自身）；runId 不存在返回空数组。 */
  chainTo(runId: string): DelegationNode[] {
    const records = this.source.listRuns();
    // loop99: 重复 runId 首条为准，与 buildDelegationTree 同口径
    // （旧口径 Map 后写覆盖，chainTo 父指针与树里节点不是一条）。
    const byId = new Map<string, DelegationRunRecord>();
    for (const record of records) {
      if (!byId.has(record.runId)) byId.set(record.runId, record);
    }
    if (!byId.has(runId)) return [];
    const nodes = this.index();
    const chain: DelegationNode[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined = runId;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const node = nodes.get(cursor);
      if (!node) break;
      arrayUnshift(chain, node);
      cursor = byId.get(cursor)?.parentRunId;
    }
    return chain;
  }

  /** 逐 bot 聚合：跑了多少、失败多少、花了多少。 */
  byBot(): { botId: string; runs: number; failed: number; costUsd: number; tokens: number }[] {
    const aggregate = new Map<string, { botId: string; runs: number; failed: number; costUsd: number; tokens: number }>();
    for (const record of this.source.listRuns()) {
      const entry = aggregate.get(record.botId) ?? {
        botId: record.botId,
        runs: 0,
        failed: 0,
        costUsd: 0,
        tokens: 0,
      };
      entry.runs++;
      if (record.status === "failed" || record.status === "rejected") entry.failed++;
      entry.costUsd += saneAmount(record.usage?.costUsd);
      entry.tokens += saneCount(record.usage?.tokens);
      aggregate.set(record.botId, entry);
    }
    return [...aggregate.values()].sort((a, b) => compareStrings(a.botId, b.botId)); /* D168 */
  }
}

/**
 * Dispatch 适配：既有分派单＋结果＋装配元数据 → 运行记录。
 * status/usage 直映 DispatchResult 形状，不另造口径。
 */
export function recordFromDispatch(
  order: DispatchOrder,
  result: DispatchResult,
  meta: { runId: string; parentRunId?: string; botName?: string; startedAt?: number; endedAt?: number },
): DelegationRunRecord {
  return {
    runId: meta.runId,
    ...(meta.parentRunId ? { parentRunId: meta.parentRunId } : {}),
    orderId: order.id,
    botId: order.targetBotId,
    ...(meta.botName ? { botName: meta.botName } : {}),
    task: order.task,
    ...(order.chain ? { chainId: order.chain.chainId, onBehalfOf: order.chain.onBehalfOf } : {}),
    status: result.status,
    ...(result.usage ? { usage: { ...result.usage } } : {}),
    ...(meta.startedAt !== undefined ? { startedAt: meta.startedAt } : {}),
    ...(meta.endedAt !== undefined ? { endedAt: meta.endedAt } : {}),
    ...(result.error ? { error: result.error } : {}),
  };
}
