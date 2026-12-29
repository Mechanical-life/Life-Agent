// 技能草稿转例程（G-62 余项③）：把一份技能（典型是 teach 草
// 稿）的规程正文转成一条 AutomationRecord——例程触发时，代理
// 按这份规程执行。通道只走第九批已落的 AutomationStore（同一
// 名册、同一限额、同一条「永远要问」钉死纪律），不在技能面另
// 起调度。转换是搬运不是背书：转出的例程缺省停用＋预运行审
// 批开启，人复核后自行启用/放宽——草稿技能本身能不能启用仍
// 由技能面自己的准入闸（风险确认/试跑/触发评测）管，本通道不
// 替它放行任何一关。

import type { AutomationRecord, AutomationStore, AutomationTrigger } from "../kernel/automations.js";
import { parseSkillDoc } from "./doc.js";
import type { SkillStore } from "./store.js";

export interface SkillToAutomationOptions {
  /** 新例程的 id（AutomationStore 内唯一，重复会响亮抛错）。 */
  id: string;
  /** 例程归属的 bot（记录的 userId 取技能 ownerId）。 */
  botId: string;
  /** 触发形态由调用方选（定时/事件/webhook/监视）——转换本身不猜触发时机。 */
  trigger: AutomationTrigger;
  /** 缺省取技能名。 */
  name?: string;
  /** 缺省 false：转出先停用，人复核后启用。 */
  enabled?: boolean;
  /** 缺省 true：每轮先过预运行审批，人可显式放宽（watch 型由名册钉死为 true）。 */
  requiresApproval?: boolean;
  now?: number;
}

/**
 * 转换一份技能为一条例程记录。技能不存在响亮抛错；规程正文取
 * SKILL.md 的 body 全文（四段卡的检查点与先问人段随正文一起进
 * 例程 prompt——它们是规程的一部分，不许在转换时被裁掉）。
 */
export function convertSkillToAutomation(
  store: SkillStore,
  automations: AutomationStore,
  skillId: string,
  options: SkillToAutomationOptions,
): AutomationRecord {
  const record = store.get(skillId);
  if (!record) throw new Error(`convertSkillToAutomation: unknown skill "${skillId}"`);
  const content = store.contentOf(skillId);
  if (!content) throw new Error(`convertSkillToAutomation: skill "${skillId}" has no content`);
  let body = content;
  try {
    body = parseSkillDoc(content).body;
  } catch {
    // 正文解析不出就整份带走——转换不因格式问题吞掉规程内容。
  }
  const prompt = [
    `Converted from skill "${record.name}" (v${record.currentVersion}) — follow this procedure exactly; its checkpoints and ask-first rules still apply.`,
    "",
    body,
  ].join("\n");
  return automations.create({
    id: options.id,
    userId: record.ownerId,
    botId: options.botId,
    name: options.name ?? record.name,
    prompt,
    trigger: options.trigger,
    enabled: options.enabled ?? false,
    requiresApproval: options.requiresApproval ?? true,
    ...(options.now !== undefined ? { createdAt: options.now } : {}),
  });
}
