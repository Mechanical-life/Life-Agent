// 生态增长面（SA 迁移补迁批，M-34 续；源 SA src/ecosystem.js 的
// R-27 邀请码、R-28 裂变返券、R-29 专家门）：
//   - 邀请码只存哈希＋末 4 位提示；gate/seat 两种用途；
//   - 兑换在单一同步临界区内完成（框架内存存储的事务等价物）：
//     席位守卫、发门、记裂变，一步不落；
//   - 每 invitee 一条裂变记录；自邀/同设备永不发券（flagged
//     是永久事实）；激活＝被邀人首个 succeeded run，复核在同一
//     临界区内，恰发一券；券消费＝把当日用量桶整桶让出（归档
//     钩子由装配侧接账本），空桶不烧券。
// 反滥用终局形态是「发码方承担被邀人行为连带」＋设备/支付指纹，
// 本层保持推荐时的口径，不假装更强。

import { randomBytes } from "node:crypto";
import { sha256HexCoerced as sha256 } from "./sha256-hex.js"; /* D128 */

import { nowIso } from "./now-iso.js"; /* D129 */
import { revokeOwnedRow } from "./record-copy.js"; /* D158 */
import { coerceTrimmedString } from "./coerce-trimmed-string.js"; /* D196 */
import { clampRange } from "./clamp-range.js"; /* D200 */
import { dateParse } from "./date-parse.js"; /* D215 */
import { arrayFrom } from "./array-from.js"; /* D225 */
import { arrayReverse } from "./array-reverse.js"; /* D312 */

export const EXPERT_GATE = "experts";

export type InviteKind = "gate" | "seat";

export interface Invite {
  id: string;
  codeHint: string;
  kind: InviteKind;
  gate: string;
  maxUses: number;
  uses: number;
  note: string;
  expiresAt: string;
  revoked: boolean;
  createdAt: string;
}

interface InviteRow extends Invite {
  ownerId: string;
  codeHash: string;
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const codePart = (n: number): string =>
  arrayFrom({ length: n }, () => CODE_ALPHABET[randomBytes(1)[0]! % CODE_ALPHABET.length]).join("");

export function mintInviteCode(): string {
  return `SA-${codePart(4)}-${codePart(4)}-${codePart(4)}`;
}

export class InviteStore {
  private readonly rows = new Map<string, InviteRow>();
  private readonly byHash = new Map<string, string>();
  private readonly gates = new Set<string>(); // `${userId}${gate}`

  private pub(r: InviteRow): Invite {
    const { ownerId: _o, codeHash: _h, ...pub } = r;
    return { ...pub };
  }

  /** 铸码：明文只在返回值里出现一次，库里只留哈希＋末 4 位。 */
  createInvite(input: {
    ownerId: string;
    kind?: string;
    gate?: string;
    maxUses?: number;
    note?: string;
    expiresAt?: string;
  }): { invite: Invite; code: string } {
    const code = mintInviteCode();
    const id = "inv_" + randomBytes(6).toString("hex");
    const row: InviteRow = {
      id,
      ownerId: input.ownerId,
      codeHash: sha256(code),
      codeHint: code.slice(-4),
      kind: input.kind === "seat" ? "seat" : "gate",
      gate: String(input.gate || EXPERT_GATE).slice(0, 40),
      maxUses: clampRange(1, 10_000, Math.floor(Number(input.maxUses) || 1)),
      uses: 0,
      note: String(input.note || "").slice(0, 120),
      expiresAt: String(input.expiresAt || ""),
      revoked: false,
      createdAt: nowIso(),
    };
    this.rows.set(id, row);
    this.byHash.set(row.codeHash, id);
    return { invite: this.pub(row), code };
  }

  findInviteByCode(code: string): Invite | null {
    const id = this.byHash.get(sha256(coerceTrimmedString(code).toUpperCase()));
    if (!id) return null;
    const row = this.rows.get(id);
    return row ? this.pub(row) : null;
  }

  private rowByCode(code: string): InviteRow | null {
    const id = this.byHash.get(sha256(coerceTrimmedString(code).toUpperCase()));
    return id ? (this.rows.get(id) ?? null) : null;
  }

  listInvites(ownerId: string): Invite[] {
    return arrayReverse([...this.rows.values()]
      .filter((r) => r.ownerId === ownerId))
      .map((r) => this.pub(r));
  }

  revokeInvite(id: string, ownerId: string): boolean {
    return revokeOwnedRow(this.rows, id, ownerId); /* D158 */
  }

  revokeUserInvites(ownerId: string): number {
    let n = 0;
    for (const row of this.rows.values()) {
      if (row.ownerId === ownerId && !row.revoked) {
        row.revoked = true;
        n += 1;
      }
    }
    return n;
  }

  hasGate(userId: string, gate: string): boolean {
    return this.gates.has(`${userId}${gate}`);
  }

  grantGate(userId: string, gate: string): void {
    this.gates.add(`${userId}${gate}`);
  }

  /**
   * 兑换：临界区内一次判清。deps.hasAccount 决定 seat 码的席位
   * 目标是否存在；裂变记账由 onReferral 在同一临界区内完成。
   * 拒绝码与 SA 路由层同集：bad/expired/used/owner。
   */
  redeemInvite(
    code: string,
    user: { id: string; deviceId?: string },
    deps: {
      hasAccount: (id: string) => boolean;
      onReferral?: (input: { inviterId: string; inviteeId: string; deviceId: string }) => void;
    },
  ):
    | { ok: true; invite: Invite; gate: string; inviterId: string }
    | { ok: false; error: "errInviteBad" | "errInviteExpired" | "errInviteUsed" | "errInviteOwner" } {
    const row = this.rowByCode(code);
    if (!row || row.revoked) return { ok: false, error: "errInviteBad" };
    if (row.expiresAt && dateParse(row.expiresAt) < Date.now()) return { ok: false, error: "errInviteExpired" };
    if (row.uses >= row.maxUses) return { ok: false, error: "errInviteUsed" };
    if (row.ownerId === user.id) return { ok: false, error: "errInviteOwner" };
    // seat 码：铸码时钉死的席位目标账号必须存在（防把席位发给空气）。
    if (row.kind === "seat") {
      const target = row.gate;
      if (!target || !deps.hasAccount(target)) return { ok: false, error: "errInviteBad" };
    }
    row.uses += 1;
    this.grantGate(user.id, row.gate);
    deps.onReferral?.({
      inviterId: row.ownerId,
      inviteeId: user.id,
      deviceId: String(user.deviceId || ""),
    });
    return { ok: true, invite: this.pub(row), gate: row.gate, inviterId: row.ownerId };
  }
}

/* ------------------------- R-28 referrals ------------------------- */

export interface Referral {
  inviterId: string;
  inviteeId: string;
  flagged: boolean;
  flagReason: string;
  activatedAt: string;
  couponId: string;
  createdAt: string;
}

export interface Coupon {
  id: string;
  usedAt: string;
  archivedTokens: number;
  archivedStamp?: string;
}

export class ReferralLedger {
  private readonly referrals = new Map<string, Referral>(); // inviteeId -> row
  private readonly coupons = new Map<string, Coupon[]>(); // inviterId -> coupons
  private seq = 0;

  referralOf(inviteeId: string): Referral | null {
    const r = this.referrals.get(inviteeId);
    return r ? { ...r } : null;
  }

  /**
   * 记一条裂变（兑换流程的尾巴）：每 invitee 唯一（已有行直接回
   * 既有行——重复兑换记录不了第二次）。自邀与同设备标记
   * flagged，且是永久事实。
   */
  recordReferral(input: { inviterId: string; inviteeId: string; deviceId?: string }): Referral | null {
    const { inviterId, inviteeId } = input;
    if (!inviterId || !inviteeId) return null;
    const existing = this.referrals.get(inviteeId);
    if (existing) return { ...existing };
    let flagged = false;
    let reason = "";
    if (inviterId === inviteeId) {
      flagged = true;
      reason = "self-invite";
    }
    const row: Referral = {
      inviterId,
      inviteeId,
      flagged,
      flagReason: reason,
      activatedAt: "",
      couponId: "",
      createdAt: nowIso(),
    };
    this.referrals.set(inviteeId, row);
    return { ...row };
  }

  /** 同设备补标（装配侧在拿到双方设备号时调用）：标了不发券。 */
  flagSameDevice(inviteeId: string): void {
    const row = this.referrals.get(inviteeId);
    if (row && !row.flagged) {
      row.flagged = true;
      row.flagReason = "same-device";
    }
  }

  /**
   * 首个 succeeded run 触发的激活复核：在同一临界区内重查
   * referral 行——flagged 或已发券直接返回；否则恰发一券。
   */
  maybeActivateReferral(inviteeId: string): { activated: boolean; couponId?: string } {
    const row = this.referrals.get(inviteeId);
    if (!row || row.flagged || row.couponId) return { activated: false };
    const coupon: Coupon = { id: `cpn_${++this.seq}_${randomBytes(4).toString("hex")}`, usedAt: "", archivedTokens: 0 };
    const list = this.coupons.get(row.inviterId) ?? [];
    list.push(coupon);
    this.coupons.set(row.inviterId, list);
    row.activatedAt = nowIso();
    row.couponId = coupon.id;
    return { activated: true, couponId: coupon.id };
  }

  /**
   * 用一张券把当日用量清零：deps.archiveDay 把当日桶归档到
   * 审计作用域并清零，返回归档量。没有当日用量就不烧券
   * （返回 {ok:false, error:'errCouponEmptyDay'}）。
   */
  consumeCoupon(
    userId: string,
    deps: { archiveDay: (userId: string) => { tokens: number; stamp?: string } },
  ): { ok: boolean; couponId?: string; archivedTokens?: number; error?: string } {
    const mine = (this.coupons.get(userId) ?? []).filter((c) => !c.usedAt);
    if (!mine.length) return { ok: false, error: "errCouponNone" };
    const archived = deps.archiveDay(userId);
    if (!archived || !(archived.tokens > 0)) return { ok: false, error: "errCouponEmptyDay" };
    const coupon = mine[0] as Coupon;
    coupon.usedAt = nowIso();
    coupon.archivedTokens = archived.tokens;
    if (archived.stamp) coupon.archivedStamp = archived.stamp;
    return { ok: true, couponId: coupon.id, archivedTokens: archived.tokens };
  }

  userGrowth(userId: string): {
    invited: number;
    activated: number;
    coupons: number;
    couponsUsed: number;
  } {
    let invited = 0;
    let activated = 0;
    for (const r of this.referrals.values()) {
      if (r.inviterId !== userId) continue;
      invited += 1;
      if (r.activatedAt) activated += 1;
    }
    const mine = this.coupons.get(userId) ?? [];
    return {
      invited,
      activated,
      coupons: mine.filter((c) => !c.usedAt).length,
      couponsUsed: mine.filter((c) => c.usedAt).length,
    };
  }
}
