// 模板检查（T-31 F4 / D5-1 诚实能力协议第 0 层）：读模型自带的
// chat template（Ollama /api/show 的 template 字段 / GGUF 元数据
// chat_template），做结构判定——这是 codegemma:2b 教训的成文
// 形态：该模型官方模板是 FIM 代码补全模板、没有聊天轮次结构，
// 旧能力面只看 /api/show 的 capabilities 数组便误判「能聊天」，
// 以 role 数组喂入后被拼成单段补全、续写出假对话（SA 条 150/154
// 实锤）。本层只回答模板形态，不回答模型质量：
//   structured ＝ 含轮次边界标记（角色分段），可按聊天形态喂入；
//   fim-only   ＝ 只有补全/FIM 标记、无轮次结构——不得登记
//                tool-calling supported、不得进对话面；
//   unknown    ＝ 读不到模板或无法判定（fail-closed，不许猜）。
// 判定是纯函数，夹具契约锁定（codegemma 式 FIM 模板负向、
// qwen ChatML 模板正向，形状出自 SA 实证过的真实模板）。

export type ChatTemplateClass = "structured" | "fim-only" | "unknown";

/** 轮次结构标记：任一命中即认为模板有角色分段。 */
const TURN_MARKERS: readonly string[] = [
  "<|im_start|>", // ChatML（Qwen 等）
  "<start_of_turn>", // Gemma 轮次
  "<|start_header_id|>", // Llama 3 header
  "[INST]", // Llama 2 / Mistral 指令段
  "<<SYS>>", // Llama 2 系统段
  "<|user|>", // 角色标签形
  "<|assistant|>",
  "<|system|>",
  "### Human:", // Alpaca/对话分隔形
  "### Assistant:",
];

/** FIM/补全标记：补全型模板的签名。 */
const FIM_MARKERS: readonly string[] = [
  "<|fim_prefix|>",
  "<|fim_suffix|>",
  "<|fim_middle|>",
  "<fim_prefix>",
  "<fim_suffix>",
  "<fim_middle>",
  "<FILL>",
  "<insert>",
];

/** 模板是否带 FIM 标记（fim-completion 证据之一）。 */
export function templateHasFimMarkers(template: string | undefined): boolean {
  if (!template) return false;
  return FIM_MARKERS.some((marker) => template.includes(marker));
}

/** 模板是否带轮次结构标记。 */
export function templateHasTurnStructure(template: string | undefined): boolean {
  if (!template) return false;
  if (TURN_MARKERS.some((marker) => template.includes(marker))) return true;
  // Go 模板形（Ollama 模板本体）：按 .Role 分段渲染消息数组，
  // 出现角色比较即轮次结构（如 {{ if eq .Role "user" }}）。
  return /\.Role\b/.test(template) && /range\s+\.Messages/.test(template);
}

/**
 * 分类一个 chat template。规则钉死：有轮次结构＝structured（同时
 * 带 FIM 标记也不降格——不少模型两者兼备，聊天形态以轮次为准）；
 * 无轮次结构但有 FIM 标记＝fim-only；其余（读不到/无标记）＝
 * unknown。
 */
export function classifyChatTemplate(template: string | undefined): ChatTemplateClass {
  if (!template || !template.trim()) return "unknown";
  if (templateHasTurnStructure(template)) return "structured";
  if (templateHasFimMarkers(template)) return "fim-only";
  return "unknown";
}
