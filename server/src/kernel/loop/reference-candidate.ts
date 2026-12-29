// 指代候选公共类型叶（D25 自 kernel/loop/intent.ts 逐字迁出）：
// ReferenceCandidate 零依赖纯类型，意图结构化层（intent）与循环
// 公共类型（types 的 LoopRunOptions.intentReferences）共用。独立
// 成叶使 types 不再 type-import intent（六对 2 环之一，断后剩五对；
// 反向 intent→types 的 ModelEngine 边保留）；intent 仍 re-export
// 此名，导出面不变，存量消费者（loop/index、agent-loop）零改。

/** 指代候选（批四十四）：调用方按最近性组装（列表序即排序）。 */
export interface ReferenceCandidate {
  id: string;
  kind: "tool-output" | "attachment" | "file" | "approval" | "previous-task";
  /** 人话标签（呈现留痕与模型辨认共用）。 */
  label: string;
}
