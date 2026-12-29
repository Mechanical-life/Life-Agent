// loop306 human-fit P1-9 审批疲劳治理：同任务内同类低风险审批
// 记住选择 + 每任务审批计数。
//
// 现状缺口：审批卡已有「本任务都允许／始终允许」（精确单工具
// 名单规则）与信任档位，但用户点「允许一次」后，同任务内同类
// 低风险写操作（连写几个文件、连建几条提醒）仍逐张开卡——
// 高频卡把人训练成无脑点允许，反而削弱真危险时的注意力
// （human-fit REPORT §4 / P1-9）。
//
// 本叶的口径（作用域明确、危险类永不记忆）：
// - 只记「人亲手批准」这一种选择：种子来自审批通道的 allow
//   （非 edited——改后批准是收窄的选择，不外推）；拒绝不清
//   种子的反面——真人拒绝同族即撤销该族记忆（人改主意了），
//   超时自解不算人的选择，既不种子也不撤销。
// - 作用域 = 同一任务（任务树根会话，lineage 未登记时为本
//   会话）＋ actor 身份（userId/botId 在场时并入键，防共享
//   管线跨户串记）。记忆只活在管线进程内存，重启即忘；不落
//   盘、不进名单、不跨任务、不跨 bot。
// - 低风险 = 显式家庭表（下）∩ builtin ∩ write 分级 ∩ 效果
//   无/「other」且不可逆标记为假、无金额。表外工具永不记忆：
//   删除类（file_delete/kb_delete）、执行类（shell_exec/
//   code_run）、外部类（ext_app_action/browser_login）、
//   MCP/插件、付费生成（generate_image/edit_image）、规则
//   类（hook_rule_*）、设备类（device_intent）全部逐次开卡。
//   家庭表只收加法/可逆型写：写文件（有快照可 undo）、建/改
//   提醒笔记待办、记忆追加、文档/日历文件生成、知识库摄入。
// - 永不晋升硬门仍在管线侧把关：neverPromoteReason 除 N-8
//   （效果不可分类——表内工具多无 effectOf、缺省 other，
//   与 N-8 类级任务授权同理，只在同任务内、由人的批准种子）
//   外任何命中（动钱 N-1/不可逆 N-2·N-7/生产 N-3/结构
//   N-4/元动作 N-5/凭据 N-6/外部来源封顶）一律不记忆、
//   不自动。hook 强制 ask、信任抽检样本、无人值守同样不
//   自动（管线侧门控，本叶只管分类与记账）。
// - 封顶：每（任务，家庭）自动放行至多 20 次，耗尽后重新
//   开卡问人（再批准即重新种子、计数清零）；作用域表至多
//   256 个任务，超限淘汰最旧——静默外推有界，内存有界。
// - 计数：每任务记 cardsAsked（真开卡数）、rememberedAuto
//   （记住选择省下的卡数）、seeded、clearedByDeny。管线把
//   计数随每次自动放行的审批事件落账（by=remembered306），
//   protocol/audit 派生面按会话汇总——统计每任务审批次数
//   不新建存储、事件溯源可回放。
//
// 本叶是纯分类＋内存记账，不读事件日志、不改策略、不构成
// 授权来源之外的任何放行：管线仍先过策略 deny、名单 Block、
// hook、既有自动机制，本机制只在「本该开卡」处省一张卡。

import type { ApprovalEffect, ToolSource } from "./types.js";
import type { RiskClass } from "../sandbox/policy.js";

/** 每（任务，家庭）记住选择自动放行封顶；耗尽重新开卡。 */
export const REMEMBERED_AUTO_CAP306 = 20;
/** 记忆作用域（任务）表封顶；超限淘汰最旧作用域。 */
export const REMEMBERED_SCOPE_CAP306 = 256;

/**
 * 低风险同类家庭表：工具名 → 家庭键。显式逐件列名，不按
 * 前缀猜——新工具默认不记忆，入表须逐件审（加法/可逆、无
 * 外发、无动钱、无删除、无执行）。
 */
export const LOW_RISK_FAMILY306: Readonly<Record<string, string>> = {
  // 工作区文件写（写前快照、file_undo 可撤销；file_delete 不入）
  file_write: "workspace-file",
  file_edit: "workspace-file",
  file_rename: "workspace-file",
  // 提醒建/改（无删除件入表）
  reminder_create: "reminder",
  reminder_update: "reminder",
  // 笔记/待办建/改
  note_create: "notes-todos",
  note_update: "notes-todos",
  todo_create: "notes-todos",
  todo_update: "notes-todos",
  // 记忆追加型写（整块覆写 memory_block_set、撤回
  // memory_fact_retract 不入）
  memory_block_append: "memory-append",
  memory_fact_assert: "memory-append",
  memory_note_add: "memory-append",
  // 文档/日历文件生成（落工作区文件，无外发）
  create_document: "document-create",
  calendar_ics: "document-create",
  // 知识库摄入（kb_delete 不入）
  kb_ingest: "knowledge-ingest",
};

export interface RememberableInput306 {
  tool: string;
  source: ToolSource;
  riskClass: RiskClass;
  effect?: ApprovalEffect;
}

/**
 * 本次调用是否可记/可自动：返回家庭键，不可记返回 undefined。
 * 危险类在此一票否决（来源/分级/效果任一不合即不记），
 * neverPromoteReason 硬门由管线侧叠加（本叶不引 trust 层，
 * 避免 tools→protocol 的新环；管线本就同处调用两者）。
 */
export function rememberableFamily306(
  input: RememberableInput306,
): string | undefined {
  if (input.source !== "builtin") return undefined;
  if (input.riskClass !== "write") return undefined;
  const family = LOW_RISK_FAMILY306[input.tool];
  if (family === undefined) return undefined;
  const effect = input.effect;
  if (effect !== undefined) {
    // 效果一旦可分类就只认 other：payment/send/delete/publish/
    // exec/external-write/sense-* 等全是逐次类，永不记忆。
    if (effect.kind !== "other") return undefined;
    if (effect.irreversible) return undefined;
    if (effect.amount !== undefined) return undefined;
  }
  return family;
}

export interface TaskApprovalCounts306 {
  /** 本任务真开卡数（交审批通道裁决的次数）。 */
  cardsAsked: number;
  /** 记住选择自动放行数（省下的卡）。 */
  rememberedAuto: number;
  /** 人亲手批准种子数。 */
  seeded: number;
  /** 真人拒绝撤销记忆数。 */
  clearedByDeny: number;
}

interface FamilyMemory306 {
  /** 种子工具名（审计回指：哪件工具的批准外推到同族）。 */
  seededByTool: string;
  autoUsed: number;
}

interface ScopeMemory306 {
  families: Map<string, FamilyMemory306>;
  counts: TaskApprovalCounts306;
}

/**
 * 同任务记住选择记账（管线实例内内存态）。作用域键由管线
 * 组装（任务树根会话＋actor 身份），本类只认不透明字符串键。
 */
export class ApprovalFatigue306 {
  private readonly scopes = new Map<string, ScopeMemory306>();

  private scopeOf(scopeKey: string): ScopeMemory306 {
    let scope = this.scopes.get(scopeKey);
    if (!scope) {
      if (this.scopes.size >= REMEMBERED_SCOPE_CAP306) {
        // 淘汰最旧作用域（Map 插入序）：被淘汰任务下次同类
        // 照常开卡，不产生任何放行。
        const oldest = this.scopes.keys().next().value;
        if (oldest !== undefined) this.scopes.delete(oldest);
      }
      scope = {
        families: new Map(),
        counts: { cardsAsked: 0, rememberedAuto: 0, seeded: 0, clearedByDeny: 0 },
      };
      this.scopes.set(scopeKey, scope);
    }
    return scope;
  }

  /** 真开卡记一笔（每任务审批次数的分子）。 */
  noteCardAsked(scopeKey: string): void {
    this.scopeOf(scopeKey).counts.cardsAsked++;
  }

  /** 人亲手批准（非 edited）后种子同族记忆，自动计数清零。 */
  seed(scopeKey: string, family: string, tool: string): void {
    const scope = this.scopeOf(scopeKey);
    scope.families.set(family, { seededByTool: tool, autoUsed: 0 });
    scope.counts.seeded++;
  }

  /** 真人拒绝同族：撤销记忆（人改主意，后续照常开卡）。 */
  clearOnDeny(scopeKey: string, family: string): boolean {
    const scope = this.scopes.get(scopeKey);
    if (!scope || !scope.families.delete(family)) return false;
    scope.counts.clearedByDeny++;
    return true;
  }

  /**
   * 咨询记忆：命中且未耗封顶则消费一次自动放行并返回审计
   * 材料；未命中/已耗尽返回 undefined（管线照常开卡）。
   * 耗尽时顺手删记忆——再批准重新种子，不留僵尸计数。
   */
  consume(
    scopeKey: string,
    family: string,
  ): { seededByTool: string; autoUsed: number; counts: TaskApprovalCounts306 } | undefined {
    const scope = this.scopes.get(scopeKey);
    const memory = scope?.families.get(family);
    if (!scope || !memory) return undefined;
    if (memory.autoUsed >= REMEMBERED_AUTO_CAP306) {
      scope.families.delete(family);
      return undefined;
    }
    memory.autoUsed++;
    scope.counts.rememberedAuto++;
    return {
      seededByTool: memory.seededByTool,
      autoUsed: memory.autoUsed,
      counts: { ...scope.counts },
    };
  }

  /** 每任务计数快照（统计面；无记录的作用域不编数、缺席）。 */
  countsOf(scopeKey: string): TaskApprovalCounts306 | undefined {
    const scope = this.scopes.get(scopeKey);
    return scope ? { ...scope.counts } : undefined;
  }

  /** 全部作用域计数快照（作用域键为管线组装的不透明键）。 */
  snapshot(): Record<string, TaskApprovalCounts306> {
    const out: Record<string, TaskApprovalCounts306> = {};
    for (const [key, scope] of this.scopes) out[key] = { ...scope.counts };
    return out;
  }
}
