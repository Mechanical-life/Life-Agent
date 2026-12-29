// 插件包签名与验签（批 7）：Ed25519，Node 内置 crypto，零新依赖。
// 签名对象＝规范化 manifest 全文（稳定序列化），签名域前缀与框架其他
// 摘要面隔离。信任名单（signer keyId → 公钥 PEM）只从装配注入：
// 名单缺失/为空时上层必须让插件面整体不可用（fail-closed，威胁面 T-7-01）。
// 验签失败分三类原因码，与任务书负向用例组一一对应：
// signature-missing（无签名）/ signer-untrusted（签名方不在信任名单）/
// signature-invalid（签名与包不符，含畸形签名材料）。

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { stableStringify } from "../tools/validate.js";
import { cleanPluginText } from "./manifest.js"; /* loop101 */

export interface PluginSignature {
  signer: string;
  algorithm: "ed25519";
  /** base64 编码的 Ed25519 签名值。 */
  value: string;
}

/** 安装包的线上形状：manifest 本体＋签名块。manifest 先过 manifest.ts 校验。 */
export interface PluginBundle {
  manifest: unknown;
  signature?: PluginSignature;
}

/** 信任名单：signer keyId → Ed25519 公钥（PEM/SPKI）。 */
export type TrustList = ReadonlyMap<string, string>;

const SIGNING_DOMAIN = "agent-framework-plugin-v1";

export function signingPayload(manifest: unknown): string {
  return `${SIGNING_DOMAIN}\n${stableStringify(manifest)}`;
}

/** 生成一对签名密钥（操作员自签/测试夹具用；私钥保管是操作员责任）。 */
export function generateSignerKeyPair(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

/** D71: shared Ed25519 signing core (plugin manifest + update manifest).
 * Payload is a thunk so it is evaluated at the same point as before:
 * after the private key is parsed and type-checked. `label` keeps each
 * surface's original error prefix verbatim. */
export function signEd25519Payload(
  payload: () => string,
  signer: string,
  privateKeyPem: string,
  label: string,
): PluginSignature {
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error(`${label}: key for "${signer}" is not an Ed25519 private key`);
  }
  const value = sign(null, Buffer.from(payload(), "utf8"), key).toString("base64");
  return { signer, algorithm: "ed25519", value };
}

export function signManifest(manifest: unknown, signer: string, privateKeyPem: string): PluginSignature {
  return signEd25519Payload(() => signingPayload(manifest), signer, privateKeyPem, "signManifest");
}

export type VerifyVerdict =
  | { ok: true; signer: string }
  | {
      ok: false;
      code: "signature-missing" | "signer-untrusted" | "signature-invalid";
      reason: string;
    };

/** D71: shared Ed25519 verify core, three-code verdict (plugin bundle +
 * update package). Payload is a thunk evaluated inside the try, after
 * the trust lookup, exactly as both copies did. `displaySigner` keeps
 * each surface's reason-string signer rendering (plugin: cleaned,
 * update: raw). Callers keep their own pre-guards. */
export function verifyEd25519Signature(
  signature: PluginSignature | undefined,
  trust: TrustList,
  payload: () => string,
  displaySigner: (signer: string) => string = (signer) => signer,
): VerifyVerdict {
  if (!signature || typeof signature !== "object") {
    return { ok: false, code: "signature-missing", reason: "package carries no signature block" };
  }
  if (
    typeof signature.signer !== "string" ||
    !signature.signer ||
    signature.algorithm !== "ed25519" ||
    typeof signature.value !== "string" ||
    !signature.value
  ) {
    return { ok: false, code: "signature-invalid", reason: "signature block is malformed" };
  }
  const publicKeyPem = trust.get(signature.signer);
  if (!publicKeyPem) {
    return {
      ok: false,
      code: "signer-untrusted",
      reason: `signer "${displaySigner(signature.signer)}" is not in the host trust list`,
    };
  }
  try {
    const key = createPublicKey(publicKeyPem);
    if (key.asymmetricKeyType !== "ed25519") {
      return { ok: false, code: "signature-invalid", reason: `trust entry for "${displaySigner(signature.signer)}" is not an Ed25519 public key` };
    }
    const ok = verify(
      null,
      Buffer.from(payload(), "utf8"),
      key,
      Buffer.from(signature.value, "base64"),
    );
    if (!ok) {
      return { ok: false, code: "signature-invalid", reason: "signature does not match the manifest" };
    }
  } catch (error) {
    return {
      ok: false,
      code: "signature-invalid",
      reason: `signature verification failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  return { ok: true, signer: signature.signer };
}

export function verifyBundle(bundle: PluginBundle, trust: TrustList): VerifyVerdict {
  // loop101: malformed bundle/trust shapes fail closed, never throw.
  if (!bundle || typeof bundle !== "object" || !trust || typeof trust.get !== "function") {
    return { ok: false, code: "signature-missing", reason: "package carries no signature block" };
  }
  return verifyEd25519Signature(bundle.signature, trust, () => signingPayload(bundle.manifest), (signer) =>
    cleanPluginText(signer, 64),
  );
}
