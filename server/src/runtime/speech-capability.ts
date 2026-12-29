// 语音后端能力摘要公共类型叶（D26 自 runtime/utterance.ts 逐字迁出）：
// BackendCapabilitySummary 零依赖纯类型，发声队列层（utterance 的回执/
// backendSummary）与高级后端契约（speech-backends 的 SpeechBackend.
// summary/cloudCapabilitySummary）共用。独立成叶使 speech-backends 不再
// type-import utterance（五对 2 环之一，断后剩四对；反向 utterance→
// speech-backends 的 SpeechBackend 边保留）；utterance 仍 re-export 此名，
// 导出面不变，存量消费者零改。能力表逐项真值、billing/费率口径随块迁移，
// 未改一字。

export interface BackendCapabilitySummary {
  engine: string;
  ready: boolean;
  detail: string;
  /** 能力表（设计 §3.3）：逐项真值，高级后端接入时按实现覆写。 */
  capabilities: {
    tone: "native" | "approximated" | "none";
    pause: "native" | "approximated" | "none";
    emphasis: "native" | "approximated" | "none";
    speed: "native" | "approximated" | "none";
    interruptible: boolean;
  };
  billing: "free-builtin" | "per-char";
  /** B3 费率声明（per-char 后端必填；builtin 缺席）。 */
  creditsPer1000Chars?: number;
}
