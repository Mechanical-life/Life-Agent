// Subagent presets (loopcont43, REPORT42-exp A2): named tool
// allowlists for delegate_to_agent. A preset is enforced by the
// agent loop (face filter + dispatch denial via
// LoopRunOptions.toolAllowlist), never by prompt wording alone:
// tools outside the list are not offered to the child model and a
// hallucinated call is denied before the pipeline. Presets only
// ever narrow — the target assistant's own disabledTools and all
// approval gates still apply on top.

// loop99: 预设表运行时冻结——readonly 只是类型层，旧口径任何
// 代码 push("shell_exec") 进 explore 数组即全局放宽只读子代理
// 白名单（实证可变）。冻结后误改响亮抛错（严格模式）或无-op。
export const SUBAGENT_PRESETS43 = Object.freeze(["explore", "plan", "doc", "sheet"] as const);
export type SubagentPreset43 = (typeof SUBAGENT_PRESETS43)[number];

/** Read-only exploration: no write/exec/delegate/send tools at all. */
const EXPLORE43: readonly string[] = [
  "file_read", "list_dir", "search_files",
  "code_diagnostics", "code_symbols", /* loopcont43 LSP-lite */
  "web_search", "web_fetch", "og_preview", "trend_hot",
  "memory_recall", "note_search", "kb_search", "kb_list",
  "view_image", "media_probe", "image_info", "read_pdf",
  "video_understand", "platform_coverage", "platform_feature_info",
];

export const SUBAGENT_PRESET_TOOLS43: Readonly<Record<SubagentPreset43, readonly string[]>> =
  Object.freeze({
    explore: Object.freeze([...EXPLORE43]),
    /* Plan = explore + the task list: it may lay out steps, never act. */
    plan: Object.freeze([...EXPLORE43, "update_tasks"]),
    /* Doc = read sources + document writers; no shell, no sending. */
    doc: Object.freeze([
      "file_read", "list_dir", "search_files", "read_pdf",
      "create_document", "convert_doc", "present_card",
      "memory_recall", "note_search", "kb_search", "kb_list",
      "web_search", "web_fetch", "view_image", "image_info",
    ]),
    /* Sheet = read data + analysis/export; no shell, no sending. */
    sheet: Object.freeze([
      "file_read", "list_dir", "search_files",
      "analyze_data", "export_analysis", "create_document", "present_card",
      "kb_search", "kb_list",
    ]),
  });

export function isSubagentPreset43(value: unknown): value is SubagentPreset43 {
  return typeof value === "string"
    && (SUBAGENT_PRESETS43 as readonly string[]).includes(value);
}

/** Brief prepended to the delegated task so the child knows its lane.
 *  This is guidance only; enforcement is the allowlist itself. */
export function subagentPresetBrief43(preset: SubagentPreset43): string {
  const lane = {
    explore: "You are an Explore subagent: investigate read-only and report findings with file/line evidence. You cannot modify anything; if a change is needed, describe it precisely for the parent to make.",
    plan: "You are a Plan subagent: investigate read-only, lay out the steps with update_tasks, and return the plan. Do not execute the steps yourself.",
    doc: "You are a Doc subagent: produce the requested document from the sources you can read, and report the delivered file path.",
    sheet: "You are a Sheet subagent: analyse the data and produce the requested table/export, and report the delivered file path and key numbers.",
  }[preset];
  // loop99: 未校验的 preset 不许拼出 "undefined" 简报发给子代理
  // （旧口径 lane 缺失照样成文）；响亮抛错，调用方本应先校验。
  if (!lane) throw new RangeError(`unknown subagent preset: ${String(preset)}`);
  return `[subagent preset: ${preset}] ${lane}\n\n`;
}
