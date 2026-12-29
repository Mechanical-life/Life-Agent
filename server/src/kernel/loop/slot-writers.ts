// 槽位确定性写入者（T-84 批十七，C-24 先决条件 2 的落形）：槽位只许
// 从**结构化来源**更新——intent 结构化层的产出（StructuredTask）、
// 文件类工具的结构化调用参数＋成功结局。不许由模型自由散文回填、
// 不做任何文本解析抽取；没有结构化来源的组（decisions）本批不设
// 写入者，schema 与 API 先行（见批十七报告 §五缺口）。
import type { StructuredTask } from "./intent.js";
import type { SlotTable, SlotWriteResult } from "./slot-table.js";

/**
 * intent 合流（r4 §2.3：目标与约束不另立第二份状态）：StructuredTask
 * 的 goal/constraints 写 goal 组，missing（缺失信息＝待外部回答的
 * 问题）写 open 组。列表型条目以最近一次非空产出为准：本轮产出为
 * 空列表时不写（不拿空值冲掉上一轮的有效条目），取舍见报告口径。
 */
export function applyIntentToSlots(table: SlotTable, task: StructuredTask): SlotWriteResult[] {
  const results: SlotWriteResult[] = [];
  if (task.goal.trim()) results.push(table.write("goal", "goal", task.goal.trim()));
  if (task.constraints.length) {
    results.push(table.write("goal", "constraints", task.constraints.join("; ")));
  }
  if (task.missing.length) {
    results.push(table.write("open", "missing", task.missing.join("; ")));
  }
  return results;
}

/** 有确定性状态语义的文件类工具（写/改/删/改名；file_read 不改状态，不入槽）。 */
export const FILE_SLOT_TOOLS = new Set(["file_write", "file_edit", "file_delete", "file_rename"]);

/**
 * 文件状态写入：只认成功结局（status==="ok"）与结构化参数里的路径
 * ——工具调用参数是结构化通道，结局状态来自管线裁决，两者都不经
 * 散文。改名同时写新旧两条：旧路径记 renamed to、新路径记
 * renamed from，文件状态的权威副本由此自洽。
 */
export function applyFileToolToSlots(
  table: SlotTable,
  toolName: string,
  args: Record<string, unknown> | undefined,
  status: string,
): SlotWriteResult[] {
  if (status !== "ok" || !args) return [];
  const path = typeof args.path === "string" && args.path ? args.path : null;
  switch (toolName) {
    case "file_write":
      return path ? [table.write("files", path, "written")] : [];
    case "file_edit":
      return path ? [table.write("files", path, "edited")] : [];
    case "file_delete":
      return path ? [table.write("files", path, "deleted")] : [];
    case "file_rename": {
      const from = typeof args.from === "string" && args.from ? args.from : null;
      const to = typeof args.to === "string" && args.to ? args.to : null;
      if (!from || !to) return [];
      return [
        table.write("files", from, `renamed to ${to}`),
        table.write("files", to, `renamed from ${from}`),
      ];
    }
    default:
      return [];
  }
}
