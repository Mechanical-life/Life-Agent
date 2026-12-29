// 设备身份（批 13）：每台装了 Bot Work 的设备一份的稳定身份——
// Ed25519 密钥对（与批 7 插件验签同一套 node:crypto 基础设施，零新
// 依赖）。deviceId 与指纹都由公钥派生（SHA-256(SPKI DER)），身份不
// 依赖任何注册表：同一份公钥走到哪都是同一台设备。
// 保管口径：身份材料只存本机数据目录（<dataDir>/identity/），目录
// 0700、文件 0600；私钥永不入事件日志、永不出现在任何对外面——日志
// 与设备名册里只有 deviceId、指纹与公钥（公钥非秘密，是验签材料）。
// 与框架既有凭据纪律对齐（批 6 vault：凭据只在宿主侧、永不进模型
// 上下文/日志）：本类是「宿主托管」的落盘形态。
// 静态加密未做：规划书 §12 已把「运行时本地敏感数据加密存储」列为
// 方案待定项；本批与批 7 操作员私钥同口径——本机文件权限＋保管责任
// 在设备主人，加密口径定版后在此收口（登记 P2-13-01）。
// 导出/迁移留形（任务口径标注）：本批不做正式导出/导入流程；换机
// 临时口径＝人工拷贝 device-identity.json 到新机数据目录、旧机侧把
// 本设备从各对端名册吊销（登记 P2-13-03），产品面不作承诺。

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/** 身份文件格式版本（marker.ts 同款纪律：新格式响亮拒绝、损坏响亮抛错）。 */
export const DEVICE_IDENTITY_FORMAT = 1;
/** 设备签名域前缀：与插件验签等其他签名面隔离，签名不可跨面复用。 */
export const DEVICE_SIGNING_DOMAIN = "botwork-device-v1";
/** 身份文件名（位于 <dataDir>/identity/ 下）。 */
export const DEVICE_IDENTITY_FILENAME = "device-identity.json";

interface DeviceIdentityFile {
  format: number;
  createdAt: number;
  publicKeyPem: string;
  privateKeyPem: string;
}

/** 由 Ed25519 公钥 PEM 派生指纹（SHA-256(SPKI DER) 全量 hex）。 */
export function deviceFingerprint(publicKeyPem: string): string {
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("deviceFingerprint: public key is not Ed25519");
  }
  const der = key.export({ type: "spki", format: "der" }) as Buffer;
  return createHash("sha256").update(der).digest("hex");
}

/** 由指纹派生设备 id（指纹前 16 位 hex，前缀 dev-；指纹全量另行可查）。 */
export function deviceIdFromFingerprint(fingerprint: string): string {
  return `dev-${fingerprint.slice(0, 16)}`;
}

/** 由公钥 PEM 直接派生设备 id。 */
export function deviceIdFromPublicKey(publicKeyPem: string): string {
  return deviceIdFromFingerprint(deviceFingerprint(publicKeyPem));
}

export class DeviceIdentity {
  readonly deviceId: string;
  readonly fingerprint: string;
  readonly publicKeyPem: string;
  readonly createdAt: number;
  /** 身份文件落点（诊断面；不含任何密钥材料）。 */
  readonly path: string;
  private readonly privateKey: KeyObject;

  private constructor(path: string, file: DeviceIdentityFile) {
    this.path = path;
    this.createdAt = file.createdAt;
    this.publicKeyPem = file.publicKeyPem;
    this.fingerprint = deviceFingerprint(file.publicKeyPem);
    this.deviceId = deviceIdFromFingerprint(this.fingerprint);
    this.privateKey = createPrivateKey(file.privateKeyPem);
    if (this.privateKey.asymmetricKeyType !== "ed25519") {
      throw new Error(`DeviceIdentity: private key at ${path} is not Ed25519`);
    }
    // 公私钥必须成对：以私钥反推公钥比对，防文件被半截替换后静默错位。
    const derived = createPublicKey(this.privateKey)
      .export({ type: "spki", format: "pem" })
      .toString();
    if (derived.trim() !== file.publicKeyPem.trim()) {
      throw new Error(`DeviceIdentity: key pair mismatch at ${path}`);
    }
  }

  /**
   * 载入或新建设备身份：目录/文件不存在则生成新密钥对并落盘（0700/
   * 0600）；已存在则严格校验格式后载入——损坏或未知格式响亮抛错，
   * 绝不静默重建（重建＝换身份，会让全部既有配对失效，必须可见）。
   */
  static loadOrCreate(
    dir: string,
    options: { now?: () => number } = {},
  ): DeviceIdentity {
    const path = join(dir, DEVICE_IDENTITY_FILENAME);
    if (existsSync(path)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(path, "utf8"));
      } catch (cause) {
        throw new Error(`DeviceIdentity: identity file at ${path} is not valid JSON`, { cause });
      }
      const file = parsed as Partial<DeviceIdentityFile> | null;
      if (
        !file ||
        typeof file !== "object" ||
        file.format !== DEVICE_IDENTITY_FORMAT ||
        typeof file.createdAt !== "number" ||
        !Number.isFinite(file.createdAt) ||
        file.createdAt < 0 ||
        typeof file.publicKeyPem !== "string" ||
        file.publicKeyPem.length > 4096 ||
        typeof file.privateKeyPem !== "string" ||
        file.privateKeyPem.length > 4096
      ) {
        throw new Error(
          `DeviceIdentity: identity file at ${path} has unsupported or corrupt format ` +
            `(expected format ${DEVICE_IDENTITY_FORMAT}); refusing to regenerate — ` +
            `regenerating would change this device's identity and break all pairings`,
        );
      }
      return new DeviceIdentity(path, file as DeviceIdentityFile);
    }
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const file: DeviceIdentityFile = {
      format: DEVICE_IDENTITY_FORMAT,
      createdAt: (options.now ?? Date.now)(),
      publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
      privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    };
    writeFileSync(path, JSON.stringify(file, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    chmodSync(path, 0o600);
    return new DeviceIdentity(path, file);
  }

  /** 身份文件当前权限位（诊断/用例面：断言 0600 口径用）。 */
  fileMode(): number {
    return statSync(this.path).mode & 0o777;
  }

  /**
   * 以设备私钥签任意载荷（域前缀隔离）：返回 base64 签名。配对通道的
   * 请求签名（channel.ts 规范串）与未来控制面信令共用此面。
   */
  signPayload(payload: string | Buffer): string {
    const body = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
    const framed = Buffer.concat([Buffer.from(`${DEVICE_SIGNING_DOMAIN}\n`, "utf8"), body]);
    return sign(null, framed, this.privateKey).toString("base64");
  }

  /** 以任意 Ed25519 公钥验签（名册内对端公钥走此面）；畸形材料一律 false、不抛错。 */
  static verifyPayload(publicKeyPem: string, payload: string | Buffer, signatureB64: string): boolean {
    try {
      // loop115: canonical base64 only, bounded — Buffer.from silently
      // swallows junk characters, so many distinct strings verified as
      // the same signature (malleability) and huge inputs parsed free.
      if (typeof signatureB64 !== "string" || signatureB64.length > 256 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(signatureB64)) return false;
      const signature = Buffer.from(signatureB64, "base64");
      if (signature.toString("base64") !== signatureB64) return false;
      const key = createPublicKey(publicKeyPem);
      if (key.asymmetricKeyType !== "ed25519") return false;
      const body = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
      const framed = Buffer.concat([Buffer.from(`${DEVICE_SIGNING_DOMAIN}\n`, "utf8"), body]);
      return verify(null, framed, key, signature);
    } catch {
      return false;
    }
  }
}

/** D70：channel/relay 签名规范串一处实现（format=各面域格式串）。 */
export function signaturePayload(format: string, input: { method: string; path: string; timestamp: number; nonce: string; body: string | Buffer }): string {
  const bodyHash = createHash("sha256")
    .update(typeof input.body === "string" ? Buffer.from(input.body, "utf8") : input.body)
    .digest("hex");
  const fields = [format, input.method.toUpperCase(), input.path, String(input.timestamp), input.nonce, bodyHash];
  // loop115: newline-joined fields were shiftable — a nonce containing
  // "\n<ts>\n<nonce2>" produced the identical payload as a different
  // path/timestamp/nonce tuple. Legit fields never contain CR/LF and
  // keep the byte-identical legacy framing; any field that does gets an
  // injective JSON framing (exactly one newline, cannot collide with
  // the five-newline legacy join).
  if (fields.some((field) => /[\r\n]/.test(field))) {
    return `json-v1\n${JSON.stringify(fields)}`;
  }
  return fields.join("\n");
}

/** D70：channel/relay 签名头一处实现；timestamp/nonce 可注入。 */
export function signedHeaders(format: string, identity: DeviceIdentity, input: { method: string; path: string; body?: string | Buffer; timestamp?: number; nonce?: string }): Record<string, string> {
  const timestamp = input.timestamp ?? Date.now();
  const nonce = input.nonce ?? randomBytes(16).toString("hex");
  if (!Number.isFinite(timestamp) || typeof nonce !== "string" || !nonce || nonce.length > 128 || /[\r\n]/.test(nonce)) {
    throw new Error("signedHeaders: timestamp/nonce shape invalid");
  }
  const payload = signaturePayload(format, { method: input.method, path: input.path, timestamp, nonce, body: input.body ?? "" });
  return {
    "x-botwork-device": identity.deviceId,
    "x-botwork-ts": String(timestamp),
    "x-botwork-nonce": nonce,
    "x-botwork-sig": identity.signPayload(payload),
  };
}
