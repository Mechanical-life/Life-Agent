// 委派链闸单一真源（AGT-2D，MCP 二期设计 §3.4/§十五）：深度/
// 环/预算三闸的阈值集中在此一处——框架内部委派（TeamDispatcher）
// 与外部面（ext/start_task、ask/delegate）在各自受理点按同一组
// 数判定，双方再取 min（ext 侧的客户端能力表 maxDepth 与我方
// maxChainHops 取较小值，2B 已落地网关转发取 min 的口径）。
// 数值出处：设计 §十五推荐值（用户 2026-11-27/28 批准的设计稿）
// ——链深 3 跳、环阈值同（链,目标,任务）≥3 次、链预算 5 积分/链。
// 同步窗原设计值 90 秒，2026-11-28 出站真机修复批改为 240 秒
// （DELEGATION_SYNC_WAIT_MS，理由见该常量注释）。改数值只改这
// 一处并在批报告里留痕。

/**
 * 同步委派等待上限（毫秒）：sync 委派（delegate_to_agent 的
 * sync 模式）与外部 ask 在窗内等终局，超时不判失败——delegate
 * 降级为异步句柄、ask 回「仍在进行」结果带句柄（见
 * team-dispatch 的 submitAndWait）。
 *
 * 取值理由（真机修复批，2026-11-28）：原 90 秒短于真实远端
 * 一轮的常态时长——远端 agent 一次模型往返＋工具执行动辄
 * 1–3 分钟，若它再停在等自家所有者审批（审批卡缺省给 30 分
 * 钟），90 秒必然到点，而旧实现把到点误报成「不可达/失败」
 * （生产实证）。240 秒覆盖「远端正常跑完一轮」的常态区间，
 * 同时仍远小于远端审批的 30 分钟缺省期限与父 run 自身的时
 * 长上限——等审批这类长等待本就不该靠同步阻塞扛，超时后由
 * 句柄＋delegation_result 接棒，这正是本上限存在的意义。
 */
export const DELEGATION_SYNC_WAIT_MS = 240_000;

export interface ChainLimits {
  /**
   * 一条链自根起最多几跳。计数口径：根 run 本身＝第 1 跳（与
   * ext 侧「外部调用落到 agent run 即第 1 跳」同口径）；会话
   * lineage depth d 的 run 是第 d+1 跳，它再委派即第 d+2 跳，
   * 超过本值拒绝。depth 0/1 的 run 可派、depth 2 不可派——与
   * 既有 ask_teammate 的 DELEGATION_MAX_DEPTH=2 逐字等价。
   */
  maxChainHops: number;
  /** 同一（根, 目标 agent, 归一任务）在一链内出现第几次起判环拒绝。 */
  loopThreshold: number;
  /** 同步等待窗（毫秒）：sync 委派/ask 在窗内等终局，超时降级异步。 */
  syncWaitMs: number;
  /**
   * 单链累计成本顶（美元）：逐跳 DispatchResult.usage.costUsd
   * 累加，达到即拒新跳。5 积分/链按框架内部成本口径折算——
   * 1 积分＝100,000 token、内部成本约 $0.20/积分量级，取
   * $0.10 保守值（宁可早拒不许超花；站点侧积分结算是权威账，
   * 本闸只是框架内的防失控兜底，两者不冲突）。
   *
   * 互派一期（1.8.28，设计稿 §2.6 M4）起本值退为「无人喂入时
   * 的兜底缺省」：装配注入 TeamDispatcher 的 chainBudgetCapUsdOf
   * （按根上下文喂入的生效顶）时以喂入顶为准——站点按根上下文
   * 定档（BW 群＝群设置、1:1 等＝账号「互派链预算」设置，缺省
   * 25 积分/链），换算率＝积分 × $0.02（与站点 billing 的
   * CREDIT_USD 同率：25 积分＝$0.50）。自托管/本地形态无人喂入，
   * 继续用本兜底，两处不再并行打架。
   */
  chainBudgetUsd: number;
  /**
   * 打回重派上限（互派一期，设计稿 §2.6/Q6）：同一条链内、同一
   * 发起会话把同一件工作打回同一目标的次数上限＝1（初派）＋
   * 本值（重派）。BW 群「同一子任务最多打回 2 次、第 3 次只能
   * 收下标注或升级问主人」由群内提示词口径推广为全链机械计数
   * （键＝(根作用域, 发起会话, 目标, 归一任务)，dispatcher 受
   * 理时判定）。键含任务文本是与 mcp2c 链契约对齐后的口径：
   * 向同一目标扇出多件不同任务是互派主力场景、不受打回上限
   * 约束；同题封顶与环闸同点，现行阈值下环闸先拒。缺省 2。
   */
  redispatchLimit: number;
}

export const CHAIN_LIMITS: ChainLimits = {
  maxChainHops: 3,
  loopThreshold: 3,
  syncWaitMs: DELEGATION_SYNC_WAIT_MS,
  chainBudgetUsd: 0.1,
  redispatchLimit: 2,
};

/** 任务归一（环判定的指纹面）：大小写/空白折叠后截断——只为
 * 「同一件事反复派给同一 agent」的模式识别，不作语义等价判定。 */
export function normalizeTaskForLoopKey(task: string): string {
  if (typeof task !== "string") {
    throw new TypeError("normalizeTaskForLoopKey: task must be a string");
  }
  // NFKC 折全角/兼容形、去零宽与方向控制符、组合记号归一、
  // 标点折空格——否则同一件工作换个写法即绕过环/打回闸
  // （全角 DELETE、del<ZWSP>ete、cafe+组合重音实测可绕）。
  // 截断按码点且放宽到 500：原 200 UTF-16 截断既劈代理对，
  // 又让仅尾部不同的长任务误判同题。
  const folded = task
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return Array.from(folded).slice(0, 500).join("");
}
