// 诊断包导出（T-29 B10，源 Aru 走查「诊断摘要化隐私口径」）：
// 用户把运行状态发给支持方排障时，给的是**摘要**不是原始数据——
// 正文、密钥、原始错误一律不出本机；所有自由文本过脱敏器
// （scrubText 的 other 视角：密钥形状/私网地址/家目录路径全打码），
// 包头明示脱敏口径，收件方知道自己拿到的是什么、没拿到什么。
// 纯函数：输入由调用方从运行面组装（健康快照/成本 rollup 等），
// 本件只负责成形与脱敏，不读任何全局状态。

import type { TaskCostRollup } from "../gateway/platform.js";
import { scrubText } from "../kernel/redact.js";

export const DIAGNOSTICS_FORMAT_VERSION = "diagnostics-v1";

export interface DiagnosticsProviderLine {
  id: string;
  status: string;
  /** 原始错误文本——进包前必过脱敏，调用方不要预脱敏（统一口径）。 */
  lastError?: string;
}

export interface DiagnosticsBundleInput {
  generatedAt: number;
  runtime: { version: string; nodeVersion: string; platform: string; uptimeSec?: number };
  sessions?: { total: number; active: number };
  providers?: DiagnosticsProviderLine[];
  /** 每成功任务成本 rollup（B4）；null/缺省＝本机尚无任务账本。 */
  tasks?: TaskCostRollup | null;
  /** 自由备注（连接回执摘要等）；逐条脱敏后进包。 */
  notes?: string[];
}

const scrub = (text: string): string => scrubText(text, { viewer: "other" });

function money(value: number | null): string {
  return value === null ? "n/a" : value.toFixed(6);
}

/**
 * 打包为可分享的纯文本。返回值可直接下载/粘贴给支持方；本函数
 * 本身不发送、不落盘——往哪发是调用方的决定（隐私边界在调用面）。
 */
export function buildDiagnosticsBundle(input: DiagnosticsBundleInput): string {
  const lines: string[] = [];
  lines.push("Bot Work diagnostics bundle");
  lines.push(
    `Format: ${DIAGNOSTICS_FORMAT_VERSION} · Generated: ${new Date(input.generatedAt).toISOString()}`,
  );
  lines.push(
    "Privacy: this bundle is a scrubbed summary. API keys, tokens, private network addresses and home paths are redacted; conversation content and raw error payloads are NOT included.",
  );
  lines.push("");
  lines.push("Runtime");
  lines.push(`- app version: ${scrub(input.runtime.version)}`);
  lines.push(`- node: ${scrub(input.runtime.nodeVersion)} · platform: ${scrub(input.runtime.platform)}`);
  if (input.runtime.uptimeSec !== undefined) {
    lines.push(`- uptime: ${Math.round(input.runtime.uptimeSec)}s`);
  }
  if (input.sessions) {
    lines.push("");
    lines.push("Sessions");
    lines.push(`- total: ${input.sessions.total} · active: ${input.sessions.active}`);
  }
  if (input.providers?.length) {
    lines.push("");
    lines.push("Providers");
    for (const provider of input.providers) {
      lines.push(`- ${scrub(provider.id)}: ${scrub(provider.status)}`);
      if (provider.lastError) lines.push(`  last error (scrubbed): ${scrub(provider.lastError)}`);
    }
  }
  lines.push("");
  lines.push("Tasks (cost per successful task)");
  const tasks = input.tasks;
  if (!tasks || tasks.tasks === 0) {
    lines.push("- no task ledger recorded yet");
  } else {
    lines.push(`- tasks: ${tasks.tasks} · succeeded: ${tasks.succeeded} · failed: ${tasks.failed}`);
    lines.push(
      `- success cost (${tasks.currency ?? "unpriced"}): total ${money(tasks.successCostTotal)} · mean ${money(tasks.successCostMean)} · p50 ${money(tasks.successCostP50)} · p90 ${money(tasks.successCostP90)}`,
    );
    lines.push(`- failed cost total: ${money(tasks.failedCostTotal)}`);
    lines.push(`- tokens: success ${tasks.successTokens} · failed ${tasks.failedTokens}`);
    if (tasks.unbilledRuns > 0) lines.push(`- ledger runs without a run record: ${tasks.unbilledRuns}`);
  }
  if (input.notes?.length) {
    lines.push("");
    lines.push("Notes");
    for (const note of input.notes) lines.push(`- ${scrub(note)}`);
  }
  return lines.join("\n");
}
