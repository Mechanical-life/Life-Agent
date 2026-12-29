// run 作用域公共类型叶（D22 自 kernel/loop/types.ts 逐字迁出）：
// RunMode/RunImageCred 零依赖纯类型，tools 层与 loop 层共用。
// 独立成叶使 tools/types 不再 type-import kernel/loop/types
// （27 文件类型层 SCC 的枢纽边，断后 27→15）；kernel/loop/types
// 仍 re-export 两名，存量消费者零改。

/**
 * 运行模式（T-84 工作批七，U-1）：每次运行在装配期一次性判定，
 * 运行期不可变。attended＝有人在场（交互发起）；unattended＝无人
 * 值守（自动化触发/后台守护）。来源映射与继承规则见
 * protocol/assembly.ts；unattended→attended 只能由人新建运行，
 * 不存在中途升级路径。字段名合流为 mode（运行记录/装配清单/
 * 审批日志行/队列条目四处同名，只许这一个名）。
 */
export type RunMode = "attended" | "unattended";

/**
 * 本 run 的用户自带生图凭据（2026-12-14 图片直通批）：用户在设置里
 * 填的 OpenAI 兼容 images 端点/钥匙/模型，随 run 本体逐次下发、
 * 只在进程内存里活到本 run（及它 detach 的工具任务）结束——
 * 永不落盘、永不入日志/事件、永不进模型上下文。与 modelCred
 * 同纪律：出现即校验、非法整 run 拒绝，绝不静默换钥。
 */
export interface RunImageCred {
  baseUrl: string;
  key: string;
  model: string;
  /**
   * loop178: 用户在设置「图片生成」选的默认尺寸（如 1024x1536），
   * 随凭据同轨下发；generate_image/edit_image 未显式传 size 时用它，
   * 模型显式传的 size（用户本轮指定横竖）优先。缺省＝不带 size，
   * 端点自定（旧行为逐字不变）。
   */
  size?: string;
}

