// 动作账本公共类型叶（D23 自 protocol/store.ts 逐字迁出）：
// ActionState/ActionRecord 零依赖纯类型，store 落表与
// action-ledger 状态机共用；ActionLedgerStore 是账本对持久面
// 的最小结构缝（同 ToolInvocationStore/PendingInterruptStore
// 先例），ProtocolStore 结构满足。独立成叶使 action-ledger
// 不再 type-import store（15 文件类型层 SCC 的枢纽边，断后
// 15→6）；store/action-ledger 仍 re-export 两名，存量消费者零改。

/* —— 动作账本行（ActionLedger 的持久形态；状态机在 action-ledger.ts） —— */

export type ActionState =
  | "intent"
  | "executing"
  | "done"
  | "not-done"
  | "unknown"
  | "voided";

export interface ActionRecord {
  actionId: string;
  /** 经审批的动作必填（＝管线 callId，票据同键）；策略直放缺省。 */
  approvalId?: string;
  sessionId: string;
  tool: string;
  source: string;
  argsDigest: string;
  idempotencyKey: string;
  state: ActionState;
  /** 执行器/provider 回执的外部 id（探查与对账靠它）。 */
  providerRef?: string;
  /** 该工具是否支持按 key/ref 查状态（注册表能力位，缺省 false）。 */
  supportsProbe: boolean;
  intentAt: number;
  outcomeAt?: number;
  /** 收尾细节（done 的回执摘要／not-done 的错误码／unknown 的原因）。 */
  outcomeDetail?: Record<string, unknown>;
  /** 收尾来源：exec（执行器直报）/ probe（探查回填）/ recovery（重启对账）。 */
  via?: "exec" | "probe" | "recovery";
}

/**
 * ActionLedger 对持久面的最小缝（D23）：仅账本实际调用的五法，
 * 签名同 ProtocolStore 的动作账本面（listActions 的缺省参数
 * 在接口侧写可选）。实现方为 ProtocolStore 的 action_ledger
 * 表；账本不依赖 store 类本身，装配侧注入不变。
 */
export interface ActionLedgerStore {
  insertAction(record: ActionRecord): void;
  updateAction(record: ActionRecord): void;
  getAction(actionId: string): ActionRecord | undefined;
  getActionByIdempotencyKey(idempotencyKey: string): ActionRecord | undefined;
  listActions(filter?: { sessionId?: string; state?: ActionState }): ActionRecord[];
}
