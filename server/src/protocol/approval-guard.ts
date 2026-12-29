// 审批双时钟＋资源版本重验证（T-84 工作批一，源 dev-platform-learning
// 2026-11-12 题 4 的 P0 映射：业界收敛口径「审批是带两只时钟的持久状态，
// 不是一张弹窗」）。既有面各管一段：InterruptHub 的 timeout 管「等裁决」
// 的真实时间落定、管线的 argsDigest 管「批 A 执 B」；本模块补齐三件
// 此前没有的机制，全部 fail-closed：
// ① 待批过期（第一只钟）：开票起 pendingTtlMs 到点票据过期作废
//    （2026-11-28「超时算拒绝」口径）：与 hub 等待钟同值——hub 到
//    点自解走 deny 路径、管线随即 void 本票；本守卫在 approve()
//    入口独立复核同一只钟，过 pendingExpiresAt 的批准一律以
//    approval-expired 拒绝并作废票据（裁决通道迟到回话的兜底：
//    过期批准永不执行）。
// ② 执行窗口（第二只钟）：批准落定后 executionWindowMs 内必须启动
//    执行，超窗视为失效、须重新申请（防「批了放着、环境变了再执行」）；
// ③ 资源版本重验证：开票时绑定目标资源版本（版本号或内容哈希），
//    执行前以当前版本复核，不一致即拒绝执行并要求重提（防审批期
//    目标被改——批的是旧文件、执行的却是新文件）。
// 时钟可注入：生产用 Date.now，测试以假时钟推进、不真等待。本模块
// 是纯状态机（运行时零导入；仅类型导入持久化快照形状），裁决与
// 执行接线在管线（tools/pipeline.ts）。
// —— T-84 工作批二（FW-01/FW-02）追加 ——
// ④ 持久化：注入 persistence 时每次状态迁移同步落盘、构造时全量
//    恢复——「已批准未执行」的票据重启不蒸发，消费过的票据重启后
//    仍是 consumed（防重放的第一道闸不因重启失效）。
// ⑤ Mandate 凭证：批准落定即沉淀一份凭证（政策版本/范围/强度/
//    命中规则/被批准参数摘要/审批者/执行截止）；bindApproval 补齐
//    后写一次定型，之后无任何改写口；执行前以当前政策版本重验，
//    政策已变 → 凭证失效、拒绝执行（G-22 口径）。
// ⑥ 被批准参数摘要：管线在最终参数定型后经 bindApproval 写入，
//    authorizeExecution 以最终执行参数摘要比对，不等即拒绝——
//    「批 A 执 B」在守卫层闭环，不只靠裁决回程的 digest 比对。

export interface ApprovalGuardOptions {
  /** 待批 TTL（毫秒）：开票到批准落定的最长间隔，缺省 1800000（30 分钟，与 InterruptHub 缺省一致，T-84 批三放长）。 */
  pendingTtlMs?: number;
  /** 执行窗口（毫秒）：批准落定到启动执行的最长间隔，缺省 60000。 */
  executionWindowMs?: number;
  /** 时钟（可注入）；缺省 Date.now。 */
  now?: () => number;
  /**
   * 票据持久化（FW-01）：注入则每次迁移落盘、构造时恢复全部票据
   * （含 consumed/void——恢复后防重放语义与重启前一致）。
   */
  persistence?: ApprovalTicketPersistence;
  /**
   * 当前政策版本探针：批准时盖进 Mandate、执行前重验。缺省不启用
   * 政策版本重验（Mandate 的 policyVersion 记 "unspecified"）。
   */
  policyVersion?: () => string;
}

/**
 * Mandate 式授权凭证（G-22）：审批结果的不可变沉淀。批准落定时
 * 由守卫铸出，bindApproval 补齐范围/强度/命中规则/参数摘要后定型；
 * 定型后守卫内无任何改写路径（rebindResourceVersion 改的是票据的
 * 资源版本绑定——那是审批者 edit 的既有语义，走票据不走凭证）。
 */
export interface Mandate {
  mandateId: string;
  callId: string;
  sessionId?: string;
  /** 批准落定时刻的政策版本戳。 */
  policyVersion: string;
  /** 作用范围（工具名）；定型前缺省。 */
  scope?: string;
  /** 批准强度（产生 ask 的策略裁决码）；定型前缺省。 */
  strength?: string;
  /** 命中规则集（产生 ask 的规则码清单）；定型前缺省。 */
  matchedRules?: string[];
  /** 被批准参数的摘要；执行参数必须与之相等。定型前缺省。 */
  approvedArgsDigest?: string;
  /** 服务端注入的审批者身份（客户端自报不作数，见规格稿 §3.2）。 */
  approver?: string;
  issuedAt: number;
  /** 与票据执行截止同值：凭证只在本窗口内有效。 */
  executionDeadline: number;
}

/** 票据的持久化快照（ApprovalTicketPersistence 的载荷形状）。 */
export interface ApprovalTicketSnapshot {
  callId: string;
  sessionId?: string;
  state: ApprovalTicketState;
  resourceVersion?: string;
  issuedAt: number;
  pendingExpiresAt: number;
  executionDeadline?: number;
  approvedArgsDigest?: string;
  summaryDigest?: string;
  summaryShown?: string;
  approver?: string;
  mandate?: Mandate;
}

/**
 * 票据持久化缝（结构化接口）：ProtocolStore 实现之；测试可注入
 * 内存假实现。save 在每次状态迁移后同步调用，loadAll 在构造时
 * 调用一次——同步口与 node:sqlite 的同步语义对齐。
 */
export interface ApprovalTicketPersistence {
  save(ticket: ApprovalTicketSnapshot): void;
  loadAll(): ApprovalTicketSnapshot[];
}

export type ApprovalDenyCode =
  | "approval-unknown"
  | "approval-not-approved"
  | "approval-already-consumed"
  | "approval-expired"
  | "approval-execution-window-expired"
  | "approval-resource-changed"
  | "approved-args-mismatch"
  | "approval-policy-changed";

export type ApprovalCheck =
  | { ok: true }
  | { ok: false; code: ApprovalDenyCode; reason: string };

export type ApprovalTicketState = "pending" | "approved" | "consumed" | "void";

export interface ApprovalTicketView {
  callId: string;
  state: ApprovalTicketState;
  resourceVersion?: string;
  issuedAt: number;
  /** 待批截止（第一只钟）；批准必须在此之前落定，过点即过期作废。 */
  pendingExpiresAt: number;
  /** 执行截止（第二只钟）；批准落定后才有。 */
  executionDeadline?: number;
  /** 被批准参数摘要（bindApproval 定型后才有）。 */
  approvedArgsDigest?: string;
  /** 审批卡摘要的摘要（开票时由管线算定，与 summaryShown 并列入账）。 */
  summaryDigest?: string;
  /** 服务端注入的审批者身份（批准落定后才有）。 */
  approver?: string;
}

interface Ticket extends ApprovalTicketView {
  state: ApprovalTicketState;
  sessionId?: string;
  summaryShown?: string;
  mandate?: Mandate;
  /** Mandate 是否已经 bindApproval 定型（定型后不可再绑）。 */
  mandateSealed?: boolean;
}

const ok: ApprovalCheck = { ok: true };

function deny(code: ApprovalDenyCode, reason: string): ApprovalCheck {
  return { ok: false, code, reason };
}

/** 定时器上限（2^31-1 ms）：超此 setTimeout 溢出立即触发，双时钟
 *  配置/覆盖一律钳在此内，1e308 式「永不过期」不许入账。 */
const MAX_TIMER_MS = 2_147_483_647;
const UNSAFE_FIELD = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

/** 单行标识字段卫生：非空、限长、无控制符/换行/bidi——callId/审批者/
 *  摘要/版本等进账本与卡面，换行可伪造行首，一律不收。 */
function cleanField(value: unknown, max: number): string | undefined {
  return typeof value === "string" &&
    value.length > 0 &&
    [...value].length <= max &&
    !UNSAFE_FIELD.test(value)
    ? value
    : undefined;
}

function safeEcho(value: unknown): string {
  return cleanField(value, 256) ?? "[invalid]";
}

function cloneTicket(ticket: Ticket): Ticket {
  return {
    ...ticket,
    ...(ticket.mandate
      ? {
          mandate: {
            ...ticket.mandate,
            ...(ticket.mandate.matchedRules
              ? { matchedRules: [...ticket.mandate.matchedRules] }
              : {}),
          },
        }
      : {}),
  };
}

function sanitizeMandate(raw: unknown, callId: string): Mandate | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const m = raw as Record<string, unknown>;
  const mandateId = cleanField(m.mandateId, 512);
  const policyVersion = cleanField(m.policyVersion, 256);
  if (
    !mandateId ||
    m.callId !== callId ||
    !policyVersion ||
    typeof m.issuedAt !== "number" ||
    !Number.isFinite(m.issuedAt) ||
    typeof m.executionDeadline !== "number" ||
    !Number.isFinite(m.executionDeadline)
  ) {
    return undefined;
  }
  const rules = Array.isArray(m.matchedRules)
    ? [...new Set(m.matchedRules.map((r) => cleanField(r, 128)).filter((r) => r !== undefined))].slice(0, 64)
    : undefined;
  const digest = m.approvedArgsDigest === undefined ? undefined : cleanField(m.approvedArgsDigest, 512);
  if (m.approvedArgsDigest !== undefined && digest === undefined) return undefined;
  const sessionId = cleanField(m.sessionId, 256);
  const scope = cleanField(m.scope, 256);
  const strength = cleanField(m.strength, 256);
  const approver = cleanField(m.approver, 256);
  return {
    mandateId,
    callId,
    ...(sessionId ? { sessionId } : {}),
    policyVersion,
    ...(scope ? { scope } : {}),
    ...(strength ? { strength } : {}),
    ...(rules && rules.length > 0 ? { matchedRules: rules as string[] } : {}),
    ...(digest ? { approvedArgsDigest: digest } : {}),
    ...(approver ? { approver } : {}),
    issuedAt: m.issuedAt,
    executionDeadline: m.executionDeadline,
  };
}

/** 恢复快照消毒：毒化行（NaN 时刻/无执行截止/坏摘要/坏凭证/未知态）
 *  一律落 void 占位——占住 callId 防重开、防重放，永不放行执行。 */
function sanitizeSnapshot(raw: unknown): Ticket | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const s = raw as Record<string, unknown>;
  const callId = cleanField(s.callId, 256);
  if (!callId) return undefined;
  const states: ApprovalTicketState[] = ["pending", "approved", "consumed", "void"];
  let state: ApprovalTicketState = states.includes(s.state as ApprovalTicketState)
    ? (s.state as ApprovalTicketState)
    : "void";
  const issuedAt = typeof s.issuedAt === "number" && Number.isFinite(s.issuedAt) ? s.issuedAt : undefined;
  const pendingExpiresAt =
    typeof s.pendingExpiresAt === "number" && Number.isFinite(s.pendingExpiresAt)
      ? s.pendingExpiresAt
      : undefined;
  if (issuedAt === undefined || pendingExpiresAt === undefined || pendingExpiresAt < issuedAt) {
    state = "void";
  }
  const executionDeadline =
    typeof s.executionDeadline === "number" && Number.isFinite(s.executionDeadline)
      ? s.executionDeadline
      : undefined;
  if (state === "approved" && (executionDeadline === undefined || executionDeadline < (issuedAt ?? 0))) {
    state = "void";
  }
  const digest =
    s.approvedArgsDigest === undefined ? undefined : cleanField(s.approvedArgsDigest, 512);
  if (s.approvedArgsDigest !== undefined && digest === undefined) state = "void";
  const mandate = s.mandate === undefined ? undefined : sanitizeMandate(s.mandate, callId);
  if (s.mandate !== undefined && mandate === undefined && state === "approved") state = "void";
  const resourceVersion =
    s.resourceVersion === undefined ? undefined : cleanField(s.resourceVersion, 512);
  if (s.resourceVersion !== undefined && resourceVersion === undefined) state = "void";
  const sessionId = cleanField(s.sessionId, 256);
  const summaryDigest = cleanField(s.summaryDigest, 512);
  const approver = cleanField(s.approver, 256);
  return {
    callId,
    state,
    ...(sessionId ? { sessionId } : {}),
    ...(resourceVersion ? { resourceVersion } : {}),
    issuedAt: issuedAt ?? 0,
    pendingExpiresAt: pendingExpiresAt ?? 0,
    ...(executionDeadline !== undefined ? { executionDeadline } : {}),
    ...(digest ? { approvedArgsDigest: digest } : {}),
    ...(summaryDigest ? { summaryDigest } : {}),
    ...(typeof s.summaryShown === "string" ? { summaryShown: [...s.summaryShown].slice(0, 20000).join("") } : {}),
    ...(approver ? { approver } : {}),
    ...(mandate ? { mandate, mandateSealed: digest !== undefined } : {}),
  };
}

export class ApprovalGuard {
  private readonly pendingTtlMs: number;
  /**
   * 待批 TTL（第一只钟）的生效值：装配侧读它给同义的等待面注入
   * 同值（如 Router 预运行审批 TTL，T-84 批十三）——单一事实源
   * 在守卫实例，装配侧不许另抄字面量装作同钟。只读，不改判定。
   */
  get effectivePendingTtlMs(): number {
    return this.pendingTtlMs;
  }
  private readonly executionWindowMs: number;
  private readonly now: () => number;
  private readonly persistence: ApprovalTicketPersistence | undefined;
  private readonly policyVersion: (() => string) | undefined;
  private readonly tickets = new Map<string, Ticket>();

  constructor(options: ApprovalGuardOptions = {}) {
    this.pendingTtlMs = options.pendingTtlMs ?? 1_800_000;
    this.executionWindowMs = options.executionWindowMs ?? 60_000;
    if (!Number.isFinite(this.pendingTtlMs) || this.pendingTtlMs <= 0 || this.pendingTtlMs > MAX_TIMER_MS) {
      throw new RangeError(`ApprovalGuard: pendingTtlMs must be positive, got ${this.pendingTtlMs}`);
    }
    if (!Number.isFinite(this.executionWindowMs) || this.executionWindowMs <= 0 || this.executionWindowMs > MAX_TIMER_MS) {
      throw new RangeError(
        `ApprovalGuard: executionWindowMs must be positive, got ${this.executionWindowMs}`,
      );
    }
    this.now = options.now ?? Date.now;
    this.persistence = options.persistence;
    this.policyVersion = options.policyVersion;
    // FW-01 恢复：快照先消毒（毒化行落 void 占位）；同 callId 重复行
    // 取最终态（consumed/void 胜 approved/pending）——重复行不许把
    // 已消费票据复活成可执行（防重放）。
    if (this.persistence) {
      const rank: Record<ApprovalTicketState, number> = {
        pending: 0,
        approved: 1,
        void: 2,
        consumed: 3,
      };
      for (const snapshot of this.persistence.loadAll()) {
        const ticket = sanitizeSnapshot(snapshot);
        if (!ticket) continue;
        const prev = this.tickets.get(ticket.callId);
        if (!prev || rank[ticket.state] > rank[prev.state]) {
          this.tickets.set(ticket.callId, ticket);
        }
      }
    }
  }

  private nowFinite(): number | undefined {
    const at = this.now();
    return Number.isFinite(at) ? at : undefined;
  }

  private policyNow(): string | undefined {
    try {
      return cleanField(this.policyVersion?.(), 256);
    } catch {
      return undefined;
    }
  }

  /** 先落盘后提交：persist 抛错时内存态不变（不出现「盘上没批、
   *  内存已批」或「未执行却已消费」的分叉），错误向上响亮传播。 */
  private commit(next: Ticket): void {
    this.persist(next);
    this.tickets.set(next.callId, next);
  }

  private persist(ticket: Ticket): void {
    if (!this.persistence) return;
    this.persistence.save({
      callId: ticket.callId,
      ...(ticket.sessionId !== undefined ? { sessionId: ticket.sessionId } : {}),
      state: ticket.state,
      ...(ticket.resourceVersion !== undefined
        ? { resourceVersion: ticket.resourceVersion }
        : {}),
      issuedAt: ticket.issuedAt,
      pendingExpiresAt: ticket.pendingExpiresAt,
      ...(ticket.executionDeadline !== undefined
        ? { executionDeadline: ticket.executionDeadline }
        : {}),
      ...(ticket.approvedArgsDigest !== undefined
        ? { approvedArgsDigest: ticket.approvedArgsDigest }
        : {}),
      ...(ticket.summaryDigest !== undefined ? { summaryDigest: ticket.summaryDigest } : {}),
      ...(ticket.summaryShown !== undefined ? { summaryShown: ticket.summaryShown } : {}),
      ...(ticket.approver !== undefined ? { approver: ticket.approver } : {}),
      ...(ticket.mandate !== undefined
        ? {
            mandate: {
              ...ticket.mandate,
              ...(ticket.mandate.matchedRules
                ? { matchedRules: [...ticket.mandate.matchedRules] }
                : {}),
            },
          }
        : {}),
    });
  }

  /**
   * 开票：管线在把请求交给审批通道前调用。resourceVersion 是目标资源
   * 在开票时刻的版本标识（由装配侧的探针给出；缺省＝不绑资源版本，
   * 只走双时钟）。binding 是 FW-02 的绑定材料（会话/卡面摘要与摘要
   * 的摘要，开票时一并入账——人批的摘要要有据可查）。同 callId
   * 重复开票视为编程错误，响亮抛错。
   */
  open(
    callId: string,
    resourceVersion?: string,
    binding?: {
      sessionId?: string;
      summaryDigest?: string;
      summaryShown?: string;
      /**
       * 单票待批 TTL 覆盖（批三十三）：托管形态经管线按 actor 解析
       * 后传入（与 hub 等待钟同值，见 approval-timeout.ts）——只改
       * 本票的 pendingExpiresAt，守卫缺省与其它票不受影响。过期
       * 判定与文案都以本票的 issuedAt→pendingExpiresAt 跨度为准，
       * 恢复票据（快照只有两时刻）同样成立。
       */
      pendingTtlMs?: number;
    },
  ): ApprovalTicketView {
    if (!cleanField(callId, 256)) {
      throw new Error("ApprovalGuard: callId must be a non-empty single-line string");
    }
    if (resourceVersion !== undefined && !cleanField(resourceVersion, 512)) {
      throw new Error("ApprovalGuard: resourceVersion must be a non-empty single-line string");
    }
    if (this.tickets.has(callId)) {
      throw new Error(`ApprovalGuard: ticket for call "${callId}" already exists`);
    }
    if (
      binding?.pendingTtlMs !== undefined &&
      (!Number.isFinite(binding.pendingTtlMs) ||
        binding.pendingTtlMs <= 0 ||
        binding.pendingTtlMs > MAX_TIMER_MS)
    ) {
      throw new RangeError(
        `ApprovalGuard: binding.pendingTtlMs must be positive, got ${binding.pendingTtlMs}`,
      );
    }
    const issuedAt = this.nowFinite();
    if (issuedAt === undefined) {
      throw new Error("ApprovalGuard: clock returned a non-finite time; refusing to open a ticket");
    }
    // 终态票据内存清扫（量大时）：截止已过一天以上的 consumed/void
    // 不再占内存；持久层行仍在，重启恢复语义不变。
    if (this.tickets.size > 4096) {
      for (const [id, t] of this.tickets) {
        if (
          (t.state === "consumed" || t.state === "void") &&
          Math.max(t.pendingExpiresAt, t.executionDeadline ?? 0) < issuedAt - 86_400_000
        ) {
          this.tickets.delete(id);
        }
      }
    }
    const sessionId = cleanField(binding?.sessionId, 256);
    const summaryDigest = cleanField(binding?.summaryDigest, 512);
    const ticket: Ticket = {
      callId,
      state: "pending",
      ...(resourceVersion !== undefined ? { resourceVersion } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(summaryDigest ? { summaryDigest } : {}),
      ...(typeof binding?.summaryShown === "string"
        ? { summaryShown: [...binding.summaryShown].slice(0, 20000).join("") }
        : {}),
      issuedAt,
      pendingExpiresAt: issuedAt + (binding?.pendingTtlMs ?? this.pendingTtlMs),
    };
    this.commit(ticket);
    return this.view(ticket);
  }

  /**
   * 批准落定：审批通道给出 allow 的瞬间调用。准入两道：状态仍是
   * pending，且批准落在待批窗内——过 pendingExpiresAt 的批准以
   * approval-expired 拒绝并作废票据（2026-11-28 超时算拒绝：hub
   * 到点自解是主路径，本检查兜住裁决通道迟到回话的情形，过期批
   * 准永不执行）。窗内落定的同时铸出 Mandate 凭证（grant 带服务
   * 端注入的审批者身份；范围/强度/命中规则/参数摘要由
   * bindApproval 在参数定型后补齐定型），执行窗口自批准时刻起算。
   */
  approve(callId: string, grant?: { approver?: string }): ApprovalCheck {
    const ticket = cleanField(callId, 256) ? this.tickets.get(callId) : undefined;
    if (!ticket) {
      return deny("approval-unknown", `no approval ticket for call "${safeEcho(callId)}"`);
    }
    if (ticket.state === "consumed") {
      return deny("approval-already-consumed", `approval for call "${callId}" was already consumed`);
    }
    if (ticket.state !== "pending") {
      return deny("approval-not-approved", `approval for call "${callId}" is not pending (state: ${ticket.state})`);
    }
    const at = this.nowFinite();
    if (at === undefined || at < ticket.issuedAt || at > ticket.pendingExpiresAt) {
      // 第一只钟已到点/时钟不可信/时钟倒退：批准过期——作废票据。
      // NaN 比较恒 false 曾让过期检查整体失效，一律 fail-closed。
      const next = cloneTicket(ticket);
      next.state = "void";
      this.commit(next);
      return deny(
        "approval-expired",
        `the approval decision for call "${callId}" landed after its pending window expired; the ticket is void — request approval again`,
      );
    }
    const policyVersion = this.policyVersion ? this.policyNow() : "unspecified";
    if (policyVersion === undefined) {
      const next = cloneTicket(ticket);
      next.state = "void";
      this.commit(next);
      return deny(
        "approval-policy-changed",
        `the current policy version could not be read for call "${callId}"; the ticket is void — request approval again`,
      );
    }
    const next = cloneTicket(ticket);
    next.state = "approved";
    next.executionDeadline = at + this.executionWindowMs;
    const approver = cleanField(grant?.approver, 256);
    if (approver) next.approver = approver;
    next.mandate = {
      mandateId: `mandate:${callId}`,
      callId,
      ...(ticket.sessionId !== undefined ? { sessionId: ticket.sessionId } : {}),
      policyVersion,
      ...(next.approver !== undefined ? { approver: next.approver } : {}),
      issuedAt: at,
      executionDeadline: next.executionDeadline,
    };
    next.mandateSealed = false;
    this.commit(next);
    return ok;
  }

  /**
   * 绑定定型（FW-02）：管线在最终执行参数定型后（edit 处理完、无
   * edit 时即原参数）调用一次——把被批准参数的摘要、作用范围、
   * 批准强度与命中规则写进票据与 Mandate 并定型。定型后再调视为
   * 编程错误，响亮抛错（凭证不可变不是口号，是无改写路径）。
   * 票据不在 approved 态时静默不绑（调用方流程错误由 authorize 的
   * 状态校验兜底拒绝）。
   */
  bindApproval(
    callId: string,
    binding: {
      approvedArgsDigest: string;
      scope?: string;
      strength?: string;
      matchedRules?: string[];
    },
  ): void {
    const ticket = this.tickets.get(callId);
    if (!ticket || ticket.state !== "approved" || !ticket.mandate) return;
    if (ticket.mandateSealed) {
      throw new Error(`ApprovalGuard: mandate for call "${callId}" is already sealed`);
    }
    const digest = cleanField(binding?.approvedArgsDigest, 512);
    if (!digest) {
      throw new Error("ApprovalGuard: approvedArgsDigest must be a non-empty single-line string");
    }
    const scope = binding.scope === undefined ? undefined : cleanField(binding.scope, 256);
    const strength = binding.strength === undefined ? undefined : cleanField(binding.strength, 256);
    if ((binding.scope !== undefined && !scope) || (binding.strength !== undefined && !strength)) {
      throw new Error("ApprovalGuard: scope/strength must be non-empty single-line strings");
    }
    let matchedRules: string[] | undefined;
    if (binding.matchedRules !== undefined) {
      if (
        !Array.isArray(binding.matchedRules) ||
        binding.matchedRules.length > 64 ||
        binding.matchedRules.some((r) => !cleanField(r, 128))
      ) {
        throw new Error("ApprovalGuard: matchedRules must be an array of single-line strings");
      }
      matchedRules = [...new Set(binding.matchedRules)];
    }
    const at = this.nowFinite();
    if (at === undefined || (ticket.executionDeadline !== undefined && at > ticket.executionDeadline)) {
      throw new Error(`ApprovalGuard: execution window for call "${callId}" has already closed`);
    }
    const next = cloneTicket(ticket);
    next.approvedArgsDigest = digest;
    next.mandate = {
      ...ticket.mandate,
      approvedArgsDigest: digest,
      ...(scope !== undefined ? { scope } : {}),
      ...(strength !== undefined ? { strength } : {}),
      ...(matchedRules !== undefined ? { matchedRules } : {}),
    };
    next.mandateSealed = true;
    this.commit(next);
  }

  /** Mandate 凭证当前形态（观测/审计用）；未批准或未知返回 undefined。 */
  mandateOf(callId: string): Mandate | undefined {
    const ticket = this.tickets.get(callId);
    return ticket?.mandate
      ? {
          ...ticket.mandate,
          ...(ticket.mandate.matchedRules
            ? { matchedRules: [...ticket.mandate.matchedRules] }
            : {}),
        }
      : undefined;
  }

  /** 驳回/通道失败时的收尾：待批与已批准未执行的票据一律作废
   *  （已批准后通道失败若不作废，票据仍可被执行）；consumed 是
   *  终态事实，不改写。 */
  void(callId: string): void {
    const ticket = this.tickets.get(callId);
    if (ticket && (ticket.state === "pending" || ticket.state === "approved")) {
      const next = cloneTicket(ticket);
      next.state = "void";
      this.commit(next);
    }
  }

  /**
   * 编辑后批准的版本重绑：审批者亲自改定参数后，被批准的资源即改为
   * 改后参数所指的资源——以改后版本覆盖开票版本，执行前复核仍对着
   * 「审批者最终批准的那个版本」比。只许在已批准、凭证定型前调用
   * （管线顺序即 rebind→bind）；定型后再绑等于改写已批准对象，抛错。
   */
  rebindResourceVersion(callId: string, resourceVersion: string | undefined): void {
    const ticket = this.tickets.get(callId);
    if (!ticket || ticket.state !== "approved") return;
    if (ticket.mandateSealed) {
      throw new Error(`ApprovalGuard: mandate for call "${callId}" is already sealed`);
    }
    if (resourceVersion !== undefined && !cleanField(resourceVersion, 512)) {
      throw new Error("ApprovalGuard: resourceVersion must be a non-empty single-line string");
    }
    const next = cloneTicket(ticket);
    if (resourceVersion === undefined) delete next.resourceVersion;
    else next.resourceVersion = resourceVersion;
    this.commit(next);
  }

  /**
   * 执行前最后一道闸：管线在真正执行前调用。校验五件事——票据已
   * 批准、仍在执行窗口内、目标资源版本与批准时一致、最终执行参数
   * 摘要与被批准摘要一致（FW-02，传 finalArgsDigest 时）、Mandate
   * 的政策版本与当前政策一致（装配了 policyVersion 探针时）；全过
   * 则消费票据（一次性，批准只对本次执行有效）并放行；任一不过
   * 响亮拒绝，理由码区分原因，调用方须重新走审批。
   */
  authorizeExecution(
    callId: string,
    currentResourceVersion?: string,
    finalArgsDigest?: string,
  ): ApprovalCheck {
    const ticket = cleanField(callId, 256) ? this.tickets.get(callId) : undefined;
    if (!ticket) {
      return deny("approval-unknown", `no approval ticket for call "${safeEcho(callId)}"`);
    }
    if (ticket.state === "consumed") {
      return deny("approval-already-consumed", `approval for call "${callId}" was already consumed`);
    }
    if (ticket.state !== "approved") {
      return deny("approval-not-approved", `call "${callId}" has no live approval (state: ${ticket.state})`);
    }
    const at = this.nowFinite();
    if (
      at === undefined ||
      at < ticket.issuedAt ||
      (ticket.mandate !== undefined && at < ticket.mandate.issuedAt) ||
      ticket.executionDeadline === undefined ||
      at > ticket.executionDeadline
    ) {
      const next = cloneTicket(ticket);
      next.state = "void";
      this.commit(next);
      return deny(
        "approval-execution-window-expired",
        `approval for call "${callId}" was not executed within its execution window (${this.executionWindowMs}ms after approval); request approval again`,
      );
    }
    if (
      ticket.resourceVersion !== undefined &&
      currentResourceVersion !== ticket.resourceVersion
    ) {
      const next = cloneTicket(ticket);
      next.state = "void";
      this.commit(next);
      return deny(
        "approval-resource-changed",
        `the target resource changed after approval (approved version "${ticket.resourceVersion}", current version "${safeEcho(currentResourceVersion)}"); request approval again`,
      );
    }
    // 已定型摘要必须有最终摘要与之相等：省略/空摘要不许绕过
    // 「批 A 执 B」闸（未定型票据沿旧口径，只走双时钟+资源版本）。
    if (
      ticket.approvedArgsDigest !== undefined &&
      finalArgsDigest !== ticket.approvedArgsDigest
    ) {
      const next = cloneTicket(ticket);
      next.state = "void";
      this.commit(next);
      return deny(
        "approved-args-mismatch",
        `the arguments about to execute do not match the approved arguments for call "${callId}" (approved digest "${ticket.approvedArgsDigest}", final digest "${safeEcho(finalArgsDigest)}"); request approval again`,
      );
    }
    if (ticket.mandate && this.policyVersion) {
      const current = this.policyNow();
      if (current === undefined || ticket.mandate.policyVersion !== current) {
        const next = cloneTicket(ticket);
        next.state = "void";
        this.commit(next);
        return deny(
          "approval-policy-changed",
          `the policy changed after approval for call "${callId}" (approved under "${ticket.mandate.policyVersion}", current "${current ?? "unreadable"}"); the mandate is void — request approval again`,
        );
      }
    }
    const next = cloneTicket(ticket);
    next.state = "consumed";
    this.commit(next);
    return ok;
  }

  /** 票据当前视图（观测/测试用）；未知 callId 返回 undefined。 */
  stateOf(callId: string): ApprovalTicketView | undefined {
    const ticket = this.tickets.get(callId);
    return ticket ? this.view(ticket) : undefined;
  }

  /**
   * 未决票据只读枚举（T-84 批七，U-7 装配面）：运行收尾的悬挂
   * 断言与重启恢复处置靠它数票、找票——只读，不改状态机；可按
   * 会话过滤。视图附带 sessionId（归属判定是装配层的正当需求）。
   */
  pendingTickets(sessionId?: string): (ApprovalTicketView & { sessionId?: string })[] {
    const out: (ApprovalTicketView & { sessionId?: string })[] = [];
    for (const ticket of this.tickets.values()) {
      if (ticket.state !== "pending") continue;
      if (sessionId !== undefined && ticket.sessionId !== sessionId) continue;
      out.push({
        ...this.view(ticket),
        ...(ticket.sessionId !== undefined ? { sessionId: ticket.sessionId } : {}),
      });
    }
    return out;
  }

  private view(ticket: Ticket): ApprovalTicketView {
    return {
      callId: ticket.callId,
      state: ticket.state,
      ...(ticket.resourceVersion !== undefined ? { resourceVersion: ticket.resourceVersion } : {}),
      issuedAt: ticket.issuedAt,
      pendingExpiresAt: ticket.pendingExpiresAt,
      ...(ticket.executionDeadline !== undefined
        ? { executionDeadline: ticket.executionDeadline }
        : {}),
      ...(ticket.approvedArgsDigest !== undefined
        ? { approvedArgsDigest: ticket.approvedArgsDigest }
        : {}),
      ...(ticket.summaryDigest !== undefined ? { summaryDigest: ticket.summaryDigest } : {}),
      ...(ticket.approver !== undefined ? { approver: ticket.approver } : {}),
    };
  }
}
