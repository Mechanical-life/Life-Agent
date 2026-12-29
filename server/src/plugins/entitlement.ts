// 插件权益断言（托管面插件启用窄口批 A，2026-11-22）：设计正本
// hosted-plugin-narrow-gate-design-2026-11-22.md §5.3＋评审折入二
// P0-5。付费官方插件被托管 bot 调用时，框架须向站点端点证明「这
// 个 bot 对这个插件有未过期权益」——证明形态是站点签发的短时效
// HMAC 断言：
//
//   sig = base64url(HMAC-SHA256(secret,
//             "plugin-entitlement-v1|" + botId + "|" + pluginId + "|" + exp))
//
// 钉死口径：
// - 密钥是独立配置槽 pluginEntitlementSecret（装配经
//   AF_PLUGIN_ENTITLEMENT_SECRET 注入），与托管票钥分槽分域——域
//   分隔前缀只是纵深，不是复用理由（DS P0-3 采纳）。
// - 签名载荷字段钉死 {v:1, botId, pluginId, exp}＋域分隔前缀；校
//   验时 botId/pluginId 必须与当前调用一致且未过期——跨 bot、跨
//   插件重放不成立（Fable P0-5 采纳）。
// - 断言不含用户身份明文（只有 botId 与 pluginId）。
// - 框架侧只验不签：signEntitlementAssertion 是签验同源的参考实
//   现（供站点批 B 对拍与测试铸造），框架生产路径不调用它签发。
import { createHmac, timingSafeEqual } from "node:crypto";
import { keyBytes } from "../runtime/key-bytes.js"; /* D127 */
import { bufferFrom } from "../runtime/buffer-from.js"; /* D257 */
import { digestBase64url } from "../runtime/digest-base64url.js"; /* D284 */
import { digestBuffer } from "../runtime/digest-buffer.js"; /* D288 */

/** 断言签名域（版本随载荷形状走，改形状必须升域）。 */
export const PLUGIN_ENTITLEMENT_DOMAIN = "plugin-entitlement-v1";

/** 随安装记录保存的断言投影（sig 只在框架↔站点这一跳与记录内出现，
 * 永不经任何用户面流出）。 */
export interface PluginEntitlementAssertion {
  botId: string;
  pluginId: string;
  /** 过期时刻（ms epoch）——即新鲜度窗口（Fable P1-4）。 */
  exp: number;
  sig: string;
}

export type EntitlementVerifyFailure =
  | "entitlement-secret-missing"
  | "entitlement-malformed"
  | "entitlement-signature-mismatch"
  | "entitlement-expired"
  | "entitlement-binding-mismatch";

export type EntitlementVerifyVerdict =
  | { ok: true }
  | { ok: false; code: EntitlementVerifyFailure };

/** 待签载荷（不含 sig 本身）。 */
export interface EntitlementClaim {
  botId: string;
  pluginId: string;
  exp: number;
}

export function entitlementSigningPayload(claim: EntitlementClaim): string {
  return `${PLUGIN_ENTITLEMENT_DOMAIN}|${claim.botId}|${claim.pluginId}|${claim.exp}`;
}

/**
 * 签发（站点侧动作的参考实现；框架生产装配只验不签——此函数供批
 * B 对拍与测试铸造，签验同源同形状，与 hosted-ticket 的 sign 先例
 * 同款纪律）。
 */
/** loop101: payload fields are "|"-joined; ids containing the separator
 * (or controls) would let one assertion replay as another bot/plugin.
 * Legit bot/plugin ids never contain them, so reject at sign and verify
 * without changing the v1 payload format the site signs. */
function claimShapeOk(claim: { botId: unknown; pluginId: unknown; exp: unknown }): boolean {
  const idOk = (v: unknown): v is string =>
    typeof v === "string" && v.length > 0 && v.length <= 256 && !/[|\u0000-\u001f\u007f]/.test(v);
  return (
    idOk(claim.botId) && idOk(claim.pluginId) &&
    typeof claim.exp === "number" && Number.isInteger(claim.exp) && claim.exp > 0
  );
}

export function signEntitlementAssertion(
  claim: EntitlementClaim,
  secret: string | Buffer,
): PluginEntitlementAssertion {
  const key = keyBytes(secret);
  if (key.length === 0) throw new Error("plugin entitlement secret must not be empty");
  if (!claim || !claimShapeOk(claim)) throw new Error("plugin entitlement claim is malformed"); /* loop101 */
  const sig = digestBase64url(
    createHmac("sha256", key).update(entitlementSigningPayload(claim)),
    "base64url",
  );
  return { botId: claim.botId, pluginId: claim.pluginId, exp: claim.exp, sig };
}

/**
 * 验断言：形状→绑定（botId/pluginId 与当前调用一致）→签名→时效，
 * 任一环不合即拒（fail-closed）。expected 绑定由调用方按当前调用
 * 的归属 bot 与插件给出，防跨 bot/跨插件重放。
 */
export function verifyEntitlementAssertion(
  assertion: PluginEntitlementAssertion | undefined,
  secret: string | Buffer | undefined,
  expected: { botId: string; pluginId: string },
  now: number = Date.now(),
): EntitlementVerifyVerdict {
  if (secret === undefined || keyBytes(secret).length === 0) {
    return { ok: false, code: "entitlement-secret-missing" };
  }
  if (
    !assertion ||
    !claimShapeOk(assertion) ||
    !expected || !claimShapeOk({ ...expected, exp: 1 }) ||
    typeof now !== "number" || !Number.isFinite(now) ||
    typeof assertion.sig !== "string" ||
    assertion.sig.length === 0 ||
    assertion.sig.length > 512
  ) {
    // loop101: NaN `now` previously made exp<=now false (expired
    // assertions verified); delimiter ids enabled cross-binding replay.
    return { ok: false, code: "entitlement-malformed" };
  }
  if (assertion.botId !== expected.botId || assertion.pluginId !== expected.pluginId) {
    return { ok: false, code: "entitlement-binding-mismatch" };
  }
  const expectedSig = digestBuffer(
    createHmac("sha256", keyBytes(secret)).update(entitlementSigningPayload(assertion)),
  );
  let given: Buffer;
  try {
    given = bufferFrom(assertion.sig, "base64url");
  } catch {
    return { ok: false, code: "entitlement-malformed" };
  }
  if (given.length !== expectedSig.length || !timingSafeEqual(given, expectedSig)) {
    return { ok: false, code: "entitlement-signature-mismatch" };
  }
  if (assertion.exp <= now) {
    return { ok: false, code: "entitlement-expired" };
  }
  return { ok: true };
}

/**
 * 断言刷新面（框架侧机制，批 B 站点签发面为其实现）：断言过期时
 * 框架在调用前经此面取新断言；返回 undefined＝刷新失败（付费件
 * 调用拒、免费件不受影响）。装配未注入时恒无刷新能力。
 */
export type EntitlementRefresher = (input: {
  botId: string;
  pluginId: string;
}) => Promise<{ exp: number; sig: string } | undefined>;
