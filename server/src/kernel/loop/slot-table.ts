// 会话状态槽位表（T-84 工作队第十七批，C-24 窄口径试点；社区队 r2
// §C-24＋r4 §2.3 可行性注记定版）：给会话内一小组高价值、高频变的
// 状态一份**结构化权威副本**——现行组装里事实的权威副本是散文摘要，
// 批十四/十五基线已实证其两类失败：被压消息第二句的事实直接丢失、
// 被取代事实无消除机制（成对结局几乎全 conflicted、陈旧值无限期
// 留存）。槽位表治这两点：状态变更一发生就以结构化形态落槽，组装
// 时以槽位块注入动态区（前缀之后、历史之前），压缩永不选材到它。
//
// 纪律（r4 先决条件 1/2/3 的落形）：
// - schema 钉死四组（goal/files/decisions/open），不多不少；未知组
//   写入抛错——schema 增删走规格变更，不许运行时自扩。
// - 写入只经 write() 的版本纪律：每条目带单调递增版本号，旧版本
//   写入拒绝并留痕（rejections 计数＋逐条结果返回给调用方入事件
//   账）；同版本同值是幂等重放（接受），同版本异值是冲突（拒绝）。
// - 本类不做任何散文解析：值的来源是结构化通道（见 slot-writers.ts
//   与循环接线），它只负责存与呈现。
// 进程内态：与循环的 lastUnderstandings 同级（会话重启后由后续结构
// 化写入重建）；snapshot/restore 提供值拷贝面供测试与后续持久化用。

import { compareStrings } from "../../runtime/value-checks.js"; /* D168 */

/** 槽位块标记（组装产物中槽位块的识别头；判定层据此识别权威区）。 */
export const SLOT_MARKER = "[session-state]";

/** 槽位组（钉死集合，顺序即渲染顺序）。 */
export const SLOT_GROUPS = ["goal", "files", "decisions", "open"] as const;
export type SlotGroup = (typeof SLOT_GROUPS)[number];

const GROUP_LABELS: Record<SlotGroup, string> = {
  goal: "Goal and constraints",
  files: "Files",
  decisions: "Decisions",
  open: "Open items",
};

export interface SlotEntry {
  key: string;
  value: string;
  /** 单调递增版本号（写入序；探针回放内为脚本轮次序）。 */
  version: number;
}

export type SlotWriteRejection = "stale-version" | "version-conflict";

export interface SlotWriteResult {
  group: SlotGroup;
  key: string;
  applied: boolean;
  /** applied 时为落定版本；rejected 时为被拒的尝试版本。 */
  version: number;
  /** rejected 时的现行版本（留痕对位）。 */
  currentVersion?: number;
  reason?: SlotWriteRejection;
}

export interface SlotTableSnapshot {
  clock: number;
  rejections: number;
  groups: Record<SlotGroup, SlotEntry[]>;
}

function isSlotGroup(value: string): value is SlotGroup {
  return (SLOT_GROUPS as readonly string[]).includes(value);
}

export class SlotTable {
  private readonly groups = new Map<SlotGroup, Map<string, SlotEntry>>();
  /** 全表写入时钟：无显式版本时自增发号；显式版本只许把时钟推前。 */
  private clock = 0;
  private rejectionCount = 0;

  constructor() {
    for (const group of SLOT_GROUPS) this.groups.set(group, new Map());
  }

  /**
   * 版本化写入：version 省略时以表内时钟自增。现行条目版本 ≥ 尝试
   * 版本时拒绝（同版本同值视为幂等重放、接受且不推进）；通过时条目
   * 整体替换为新值——旧值不留副本，这是覆盖消解的结构来源。
   */
  write(group: SlotGroup, key: string, value: string, version?: number): SlotWriteResult {
    if (!isSlotGroup(group)) {
      throw new Error(`SlotTable: unknown slot group "${String(group)}" (schema is pinned: ${SLOT_GROUPS.join("/")})`);
    }
    if (!key) throw new Error("SlotTable: slot key must be non-empty");
    const attempted = version ?? this.clock + 1;
    if (!Number.isInteger(attempted) || attempted < 1) {
      throw new Error(`SlotTable: version must be a positive integer, got ${attempted}`);
    }
    const bucket = this.groups.get(group)!;
    const current = bucket.get(key);
    if (current && attempted < current.version) {
      this.rejectionCount++;
      return { group, key, applied: false, version: attempted, currentVersion: current.version, reason: "stale-version" };
    }
    if (current && attempted === current.version && current.value !== value) {
      this.rejectionCount++;
      return { group, key, applied: false, version: attempted, currentVersion: current.version, reason: "version-conflict" };
    }
    this.clock = Math.max(this.clock, attempted);
    if (current && attempted === current.version && current.value === value) {
      return { group, key, applied: true, version: attempted };
    }
    bucket.set(key, { key, value, version: attempted });
    return { group, key, applied: true, version: attempted };
  }

  get(group: SlotGroup, key: string): SlotEntry | undefined {
    const entry = this.groups.get(group)?.get(key);
    return entry ? { ...entry } : undefined;
  }

  /** 一组条目按 key 排序的拷贝（渲染/快照共用，顺序确定性）。 */
  entries(group: SlotGroup): SlotEntry[] {
    const bucket = this.groups.get(group);
    if (!bucket) return [];
    return [...bucket.values()]
      .sort((a, b) => compareStrings(a.key, b.key)) /* D168 */
      .map((e) => ({ ...e }));
  }

  get size(): number {
    let n = 0;
    for (const bucket of this.groups.values()) n += bucket.size;
    return n;
  }

  get isEmpty(): boolean {
    return this.size === 0;
  }

  /** 被拒写入总数（留痕计数；逐条明细由调用方随事件入账）。 */
  get rejections(): number {
    return this.rejectionCount;
  }

  /**
   * 渲染组装用槽位块：空表返回 null（组装不注入任何东西，既有行为
   * 逐字不变）。非空时首行恒为 SLOT_MARKER＋权威性框定语：与历史
   * 叙述冲突时以本块为准——这是覆盖型事实的消解面，框定语是行为
   * 指令不是注释（与 SUMMARY_FRAMING_INVARIANT 同纪律）。
   */
  renderBlock(): string | null {
    if (this.isEmpty) return null;
    const lines: string[] = [
      `${SLOT_MARKER} Current session state — the authoritative record of the state below. Where the conversation history and this block disagree, this block holds the current value; history mentions may be superseded.`,
    ];
    for (const group of SLOT_GROUPS) {
      const entries = this.entries(group);
      if (!entries.length) continue;
      lines.push(`${GROUP_LABELS[group]}:`);
      for (const entry of entries) lines.push(`- ${entry.key}: ${entry.value}`);
    }
    return lines.join("\n");
  }

  snapshot(): SlotTableSnapshot {
    const groups = {} as Record<SlotGroup, SlotEntry[]>;
    for (const group of SLOT_GROUPS) groups[group] = this.entries(group);
    return { clock: this.clock, rejections: this.rejectionCount, groups };
  }

  static restore(snapshot: SlotTableSnapshot): SlotTable {
    const table = new SlotTable();
    for (const group of SLOT_GROUPS) {
      const bucket = table.groups.get(group)!;
      for (const entry of snapshot.groups[group] ?? []) {
        bucket.set(entry.key, { ...entry });
      }
    }
    table.clock = snapshot.clock;
    table.rejectionCount = snapshot.rejections;
    return table;
  }
}
