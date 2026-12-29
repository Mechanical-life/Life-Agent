// 执行形态派生（T-31 F4 / D5-1）：按证据给模型定形态——形态是
// 注册表证据的派生量、随证据变，不许人工手填。
//   tools     ＝ chat 模板结构化＋工具探针过：走 JSON 工具调用全管线；
//   text-protocol ＝ chat 模板结构化（单轮对话探针过）但原生工具
//               通道 partial/unsupported（工具轮探针不过）：工具
//               调用改走框架文本协议（kernel/loop/text-protocol），
//               模型以 fenced tool_call 块发调用、循环解析分发；
//   codeagent ＝ chat 可用但工具探针不稳、且为 coder 向：动作以
//               代码形态表达走沙箱执行面——**本批只留档位定义，
//               本体是二期新面，不施工**；
//   chat-only ＝ 只聊天：不进工具管线，循环在组装期就不给它工具
//               定义（而不是给了再等它出错）；
//   fim-only  ＝ 模板只有补全结构：不进对话面，只许 FIM 形态的
//               代码补全类调用面使用（若框架将来开补全面）。
// 自研模型同权：派生只看证据，不看厂商名——没有主场哨。

import type { CapabilityState } from "./capabilities.js";
import type { ChatTemplateClass } from "./template-check.js";

export type ExecutionForm =
  | "tools"
  | "text-protocol"
  | "codeagent"
  | "chat-only"
  | "fim-only";

export interface ExecutionFormInput {
  templateClass: ChatTemplateClass;
  /** 注册表/探针证据里的 tool-calling 结论。 */
  toolCalling: CapabilityState;
  /** 是否 coder 向（目录 cat=code 等既有信号），只影响 codeagent 档位。 */
  coderOriented?: boolean;
}

export function deriveExecutionForm(input: ExecutionFormInput): ExecutionForm {
  // 模板形态一票定生死：fim-only 永远出不了对话面。
  if (input.templateClass === "fim-only") return "fim-only";
  // T-230 U1：工具探针/登记 supported 本身即结构化对话证据——云 API
  // 无本地模板可读（templateClass 恒 unknown），不许因此把已实证能
  // 调工具的模型打成 chat-only。模板 unknown 只在工具证据也不足时
  // 才保守落 chat-only（档位形状不等于能力放行，硬门照旧 fail-closed）。
  if (input.toolCalling === "supported") return "tools";
  if (input.toolCalling === "partial" && input.coderOriented) return "codeagent";
  // T-230 U2：模板结构化已实证（探针单轮过＝chat-template
  // supported→structured）而工具轮不过（tool-calling partial/
  // unsupported）——对话面是通的、只是原生工具通道不通，正好落
  // text-protocol 走文本回退，而不是一刀切 chat-only 把工具能力
  // 整个没收。toolCalling unknown（没探过）不落此档：证不出
  // 「工具通道不通」之前不许预设回退形态，保守 chat-only；
  // templateClass unknown 同理——没有结构化对话证据，文本协议
  // 的多轮回读无从谈起。
  if (
    input.templateClass === "structured" &&
    (input.toolCalling === "partial" || input.toolCalling === "unsupported")
  ) {
    return "text-protocol";
  }
  return "chat-only";
}

/**
 * 目录 toolGrade 口径（与 runtime/models.ts 的 ToolGrade 同名同
 * 义）：工具调用实测等级直接取执行形态——框架目录与 SA 条 138
 * 目录共用一套等级，不许两处各编。
 */
export function toolGradeOf(form: ExecutionForm): ExecutionForm {
  return form;
}
