// 记忆工具面（批 8）：agent 自编辑记忆的七个内置工具——兜底路径的
// 写入口（抽取管线关停时靠它＋定时整合维持记忆，验收「兜底降级」条）。
// 身份纪律：botId 只从 ToolCallContext.actor 取，缺失即 fail-closed
// （T-8-01）；读类 read、写类 write（写经管线审批，批 3 既有策略）。
import { ToolError, type ToolExecutor } from "../tools/types.js";
import type { ToolRegistry } from "../tools/registry.js";
import { validateCandidates } from "./extract.js";
import type { MemoryService } from "./service.js";
import type { MemorySource } from "./types.js";

function botIdOf(context: { actor?: { botId?: string } }): string {
  const botId = context.actor?.botId;
  if (!botId) {
    throw new ToolError(
      "memory-no-bot",
      "memory tools require an actor with a botId; memory is per-bot and cannot be addressed anonymously",
    );
  }
  return botId;
}

function sourceOf(context: { sessionId: string }): MemorySource {
  return { kind: "tool", sessionId: context.sessionId };
}

function needString(args: Record<string, unknown>, field: string): string {
  const value = args[field];
  if (typeof value !== "string" || !value.trim()) {
    throw new ToolError("memory-bad-args", `argument "${field}" must be a non-empty string`);
  }
  return value;
}

export function registerMemoryTools(registry: ToolRegistry, service: MemoryService): void {
  const recall: ToolExecutor = async (args, context) => {
    const botId = botIdOf(context);
    const query = needString(args, "query");
    const result = await service.recall(botId, query);
    return {
      text: result.text || "(no memory stored yet for this bot)",
      details: { paths: result.paths, factIds: result.factIds, vectorSkipped: result.vectorSkipped },
    };
  };
  registry.register(
    {
      name: "memory_recall",
      description:
        "Recall this bot's long-term memory relevant to a query: resident blocks (persona, user profile) plus matching facts and notes across all past sessions.",
      parameters: {
        type: "object",
        properties: { query: { type: "string", minLength: 1 } },
        required: ["query"],
      },
      source: "builtin",
      riskClass: "read",
    },
    recall,
  );

  const blockGet: ToolExecutor = async (args, context) => {
    const botId = botIdOf(context);
    const label = needString(args, "label");
    const block = service.getBlock(botId, label);
    if (!block) {
      const labels = service.listBlocks(botId).map((b) => b.label);
      return { text: `no block labeled "${label}". Existing blocks: ${labels.join(", ") || "(none)"}` };
    }
    return {
      text: `[${block.label}] (${block.value.length}/${block.limit} chars${block.resident ? ", resident" : ""})\n${block.description}\n---\n${block.value}`,
    };
  };
  registry.register(
    {
      name: "memory_block_get",
      description: "Read one of this bot's memory blocks by label (e.g. persona, user_profile).",
      parameters: {
        type: "object",
        properties: { label: { type: "string", minLength: 1 } },
        required: ["label"],
      },
      source: "builtin",
      riskClass: "read",
    },
    blockGet,
  );

  const blockSet: ToolExecutor = async (args, context) => {
    const botId = botIdOf(context);
    const label = needString(args, "label");
    const value = needString(args, "value");
    const { block, overflow } = await service.setBlockValue(botId, label, value, sourceOf(context));
    return {
      text:
        overflow.strategy === "none"
          ? `block "${label}" saved (${block.value.length}/${block.limit} chars)`
          : `block "${label}" saved after ${overflow.strategy} (${overflow.beforeChars} → ${overflow.afterChars} chars; limit ${block.limit})`,
      details: { overflow },
    };
  };
  registry.register(
    {
      name: "memory_block_set",
      description:
        "Replace a memory block's full content. Over-limit content is consolidated or truncated (the result says which). Use for persona and user_profile upkeep.",
      parameters: {
        type: "object",
        properties: {
          label: { type: "string", minLength: 1 },
          value: { type: "string", minLength: 1 },
        },
        required: ["label", "value"],
      },
      source: "builtin",
      riskClass: "write",
    },
    blockSet,
  );

  const blockAppend: ToolExecutor = async (args, context) => {
    const botId = botIdOf(context);
    const label = needString(args, "label");
    const text = needString(args, "text");
    const { block, overflow } = await service.appendBlockValue(botId, label, text, sourceOf(context));
    return {
      text:
        overflow.strategy === "none"
          ? `appended to block "${label}" (${block.value.length}/${block.limit} chars)`
          : `appended to block "${label}" after ${overflow.strategy} (${overflow.beforeChars} → ${overflow.afterChars} chars; limit ${block.limit})`,
      details: { overflow },
    };
  };
  registry.register(
    {
      name: "memory_block_append",
      description: "Append text to a memory block (creating it if needed), with the same over-limit handling as memory_block_set.",
      parameters: {
        type: "object",
        properties: {
          label: { type: "string", minLength: 1 },
          text: { type: "string", minLength: 1 },
        },
        required: ["label", "text"],
      },
      source: "builtin",
      riskClass: "write",
    },
    blockAppend,
  );

  const factAssert: ToolExecutor = async (args, context) => {
    const botId = botIdOf(context);
    // 工具调用本身即 Agent 的明确自编辑动作：intent="update" 使同键异值
    // 走显式更新 supersede（规格 §3.4），不误入冲突账本。
    const { candidates, dropped } = validateCandidates([
      { op: "assert", intent: "update", subject: args.subject, predicate: args.predicate, object: args.object },
    ]);
    if (!candidates.length) {
      throw new ToolError(
        "memory-fact-rejected",
        `fact rejected by validation (dropped=${dropped}): fields must be non-empty, within length limits, and must not look like credentials`,
      );
    }
    const changes = await service.reconcile(botId, candidates, sourceOf(context));
    const change = changes[0]!;
    return {
      text: `fact ${change.op}: ${change.fact.subject} ${change.fact.predicate}: ${change.fact.object} (reason: ${change.reason})`,
      details: { change },
    };
  };
  registry.register(
    {
      name: "memory_fact_assert",
      description:
        "Store a durable fact (subject / predicate / object). Goes through temporal reconciliation: a contradicting current fact is superseded, not deleted.",
      parameters: {
        type: "object",
        properties: {
          subject: { type: "string", minLength: 1 },
          predicate: { type: "string", minLength: 1 },
          object: { type: "string", minLength: 1 },
        },
        required: ["subject", "predicate", "object"],
      },
      source: "builtin",
      riskClass: "write",
    },
    factAssert,
  );

  const factRetract: ToolExecutor = async (args, context) => {
    const botId = botIdOf(context);
    const { candidates } = validateCandidates([
      { op: "retract", subject: args.subject, predicate: args.predicate },
    ]);
    if (!candidates.length) {
      throw new ToolError("memory-fact-rejected", "retract rejected by validation: subject and predicate are required");
    }
    const changes = await service.reconcile(botId, candidates, sourceOf(context));
    return {
      text: changes.length
        ? `retracted ${changes.length} fact(s) for ${String(args.subject)} / ${String(args.predicate)} (kept in history as invalidated, not deleted)`
        : `no current fact matched ${String(args.subject)} / ${String(args.predicate)}; nothing retracted`,
      details: { changes },
    };
  };
  registry.register(
    {
      name: "memory_fact_retract",
      description:
        "Withdraw the current fact for a subject/predicate pair (e.g. the user changed their mind). The fact is invalidated with provenance, never deleted.",
      parameters: {
        type: "object",
        properties: {
          subject: { type: "string", minLength: 1 },
          predicate: { type: "string", minLength: 1 },
        },
        required: ["subject", "predicate"],
      },
      source: "builtin",
      riskClass: "write",
    },
    factRetract,
  );

  const noteAdd: ToolExecutor = async (args, context) => {
    const botId = botIdOf(context);
    const text = needString(args, "text");
    const { chunkId } = await service.addNote(botId, text, sourceOf(context));
    return { text: `note stored (${chunkId}); it is recallable by memory_recall`, details: { chunkId } };
  };
  registry.register(
    {
      name: "memory_note_add",
      description: "Store a free-form note in long-term memory (indexed for recall alongside facts).",
      parameters: {
        type: "object",
        properties: { text: { type: "string", minLength: 1 } },
        required: ["text"],
      },
      source: "builtin",
      riskClass: "write",
    },
    noteAdd,
  );
}
