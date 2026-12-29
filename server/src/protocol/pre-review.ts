// 审批预审标注（T-84 工作批八，G-57 改写后采纳；候选核销第四轮）。
// 在审批卡打开之前，用确定性规则对本次调用算一份「建议」标注，
// 随 ApprovalRequest 交给审批面呈现，并以 approval/pre-review
// 事件落账——事后可与人工裁决对位量误判率（派生面
// derivePreReviewOutcomes 在 protocol/audit.ts，与三维拒绝率审计同表）。
//
// 红线（改写点，钉死）：预审只是卡面建议标注＋审计留痕——
// - 永不构成放行依据：管线只把标注放进请求面，裁决路径（策略→
//   守卫→审批者→账本）一字不改；建议通过而人拒绝，照常拒绝；
//   建议拒绝而人批准，照常执行；
// - 永不跳批：标注不改变开票、不改变 TTL、不改变队列序；
// - 真正的自动放行只走 Mandate 凭证与挣得的自治（批六 T 档）与
//   精确名单（G-58 的 Allow，另一机制、另一把门），不由本服务开
//   任何新口；
// - 判定只用确定性规则（历史裁决统计＋信任计数折叠＋永不晋升硬
//   门），不用模型自判冒充规则——同一日志＋同一 now 必得同一标注。
//
// 口径（保守读法，报告 §口径清单同文）：永不晋升清单命中的动作
// 类别（neverPromoteReason，含来源封顶）不给「建议通过」——这类
// 动作的设计语义是永远要人仔细看，预审至多建议拒绝或不表态，
// 并附 caution 理由明示类别。

import type { EventLog } from "../kernel/event-log.js";
import type { ApprovalEffect, ToolDef } from "../tools/types.js";
import { blastRadiusTier, deriveApprovalAudit } from "./audit.js";
import {
  actionTypeKeyId,
  deriveTrustCounts,
  neverPromoteReason,
  type ActionTypeKey,
} from "./trust.js";

export type PreReviewAdvice = "suggest-allow" | "suggest-deny" | "none";

export interface PreReviewReason {
  /** 规则码（审计聚合与呈现面分组用）。 */
  code: string;
  /** 人话理由（卡面可直读）。 */
  text: string;
}

export interface ApprovalPreReview {
  advice: PreReviewAdvice;
  reasons: PreReviewReason[];
  /** 标注的证据基底（数值随标注入账，事后复算对位用）。 */
  basis: {
    windowMs: number;
    /** 窗内该工具的人工裁决件数（approve+edit+reject）。 */
    toolDecisions: number;
    /** 窗内该工具的人工拒绝率；无裁决时为 null（不编数）。 */
    toolRejectionRate: number | null;
    /** 该 (键, 作用域) 当前信任干净连串（deriveTrustCounts）。 */
    trustStreak: number;
  };
}

export interface PreReviewThresholds {
  /** 拒绝率规则的最少人工裁决样本（缺省 4）。 */
  minDecisionsForRate?: number;
  /** 拒绝率达到此值建议拒绝（缺省 0.5）。 */
  denyRateThreshold?: number;
  /** 干净史规则的最少人工裁决样本（缺省 5，须全数未拒）。 */
  minDecisionsForClean?: number;
  /** 信任连串规则的最少 streak（缺省 10，与批六晋升门槛同值）。 */
  minStreakForClean?: number;
}

export interface PreReviewServiceOptions {
  log: EventLog;
  now?: () => number;
  /** 证据窗口（缺省 30 天，与信任计数同窗）。 */
  windowMs?: number;
  thresholds?: PreReviewThresholds;
}

const DEFAULT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export class PreReviewService {
  private readonly log: EventLog;
  private readonly now: () => number;
  private readonly windowMs: number;
  private readonly minDecisionsForRate: number;
  private readonly denyRateThreshold: number;
  private readonly minDecisionsForClean: number;
  private readonly minStreakForClean: number;

  constructor(options: PreReviewServiceOptions) {
    this.log = options.log;
    this.now = options.now ?? Date.now;
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    this.minDecisionsForRate = options.thresholds?.minDecisionsForRate ?? 4;
    this.denyRateThreshold = options.thresholds?.denyRateThreshold ?? 0.5;
    this.minDecisionsForClean = options.thresholds?.minDecisionsForClean ?? 5;
    this.minStreakForClean = options.thresholds?.minStreakForClean ?? 10;
  }

  /**
   * 算一份标注（纯派生：只读日志，不落账——落账由管线在确定开票
   * 后以 approval/pre-review 事件记，避免为不开票的调用留标注账）。
   */
  review(input: {
    key: ActionTypeKey;
    scope: string;
    effect?: ApprovalEffect;
    toolDef?: ToolDef;
    /** 有效 N-8 类级任务授权在场（管线按根键咨询后传入）：此时 never-auto-class 不再是拦截理由、不封顶 advice。 */
    taskClassGrantActive?: boolean;
  }): ApprovalPreReview {
    const now = this.now();
    const reasons: PreReviewReason[] = [];
    let deny = false;
    let allow = false;

    // —— 历史裁决规则（拒绝率审计同源数据） ——
    const audit = deriveApprovalAudit(this.log, { windowMs: this.windowMs, now });
    const stats = audit.byTool[input.key.tool];
    const decisions = stats ? stats.approve + stats.edit + stats.reject : 0;
    const rejectionRate = stats?.rejectionRate ?? null;
    if (
      stats &&
      decisions >= this.minDecisionsForRate &&
      rejectionRate !== null &&
      rejectionRate >= this.denyRateThreshold
    ) {
      deny = true;
      reasons.push({
        code: "recent-rejection-rate",
        text: `approvers rejected ${stats.reject} of the last ${decisions} decisions for this tool in the window`,
      });
    }
    if (stats && decisions >= this.minDecisionsForClean && stats.reject === 0) {
      allow = true;
      reasons.push({
        code: "recent-clean-history",
        text: `approvers approved all ${decisions} recent decisions for this tool in the window`,
      });
    }

    // —— 信任计数规则（同 (键, 作用域) 的干净连串） ——
    let trustStreak = 0;
    const countsMap = deriveTrustCounts(this.log, { now, windowMs: this.windowMs });
    for (const entry of countsMap.values()) {
      if (entry.scope === input.scope && actionTypeKeyId(entry.key) === actionTypeKeyId(input.key)) {
        trustStreak = entry.counts.streak;
        if (entry.counts.streak >= this.minStreakForClean && entry.counts.incidents === 0) {
          allow = true;
          reasons.push({
            code: "clean-trust-streak",
            text: `this action type has a clean streak of ${entry.counts.streak} in this scope`,
          });
        }
        break;
      }
    }

    // —— 硬门类别标注（只附理由＋封顶建议，不单独产出建议） ——
    const rawNever = neverPromoteReason({
      key: input.key,
      ...(input.toolDef !== undefined ? { toolDef: input.toolDef } : {}),
      ...(input.effect !== undefined ? { effect: input.effect } : {}),
    });
    // N-8 任务授权自洽：唯一命中理由是 N-8 且授权有效时，该理由不成立。
    const never = rawNever === "N-8" && input.taskClassGrantActive === true ? undefined : rawNever;
    if (never !== undefined) {
      reasons.push({
        code: "never-auto-class",
        text: `this action class (${never}) is never auto-approved; it always needs a careful human decision`,
      });
    }
    if (input.effect !== undefined && blastRadiusTier(input.effect) === "high") {
      reasons.push({
        code: "high-blast-radius",
        text: "high blast radius: irreversible or money-moving effect",
      });
    }

    // 裁决合成：拒绝规则优先；永不晋升类别封顶「不表态」。
    const advice: PreReviewAdvice = deny
      ? "suggest-deny"
      : allow && never === undefined
        ? "suggest-allow"
        : "none";
    return {
      advice,
      reasons,
      basis: {
        windowMs: this.windowMs,
        toolDecisions: decisions,
        toolRejectionRate: rejectionRate,
        trustStreak,
      },
    };
  }
}
