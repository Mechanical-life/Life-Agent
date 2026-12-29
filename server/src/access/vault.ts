// 持久加密保险库（SA 迁移批一，M-07）：供应商 key 等秘密的本地
// 加密存储——AES-256-GCM 静态加密、主口令经 scrypt 派生、条目按
// ref 寻址、lock/unlock 显式状态机。
// 对齐 SA vault.js 的迁移面形状（密文自包含 iv/tag、主口令错即解
// 不开、明文不落日志），按框架纪律重写：
//   - 文件只存密文与 KDF 参数；口令校验靠一条 verifier 密文，错
//     口令在 unlock 时响亮失败，不产生半解锁状态。
//   - 锁定态下 get/set/remove 一律拒绝（fail-closed）；list 只给
//     ref 与更新时间，永不带秘密本体——与 browser/vault.ts 的
//     「凭据不入模型上下文」口径一致：取本体只许装配/出网路径。
//   - 落盘原子写（tmp＋rename）＋0600 权限；changePassword 全量
//     重封，旧口令随即失效。
// 本模块不接事件日志：保险库内容是秘密本体，按框架纪律秘密不入
// 审计链（审计只记「用了哪把 key」的 ref，见 gateway 凭据解析）。

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import {
  chmodSync,
  existsSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";

const VAULT_FILE_VERSION = 1;
const VERIFIER_PLAINTEXT = "botwork-vault-verifier-v1";
const SCRYPT = { N: 16384, r: 8, p: 1, keyLen: 32 } as const;

export class VaultError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "VaultError";
    this.code = code;
  }
}

interface SealedBox {
  iv: string;
  tag: string;
  ct: string;
}

interface VaultFile {
  v: number;
  kdf: { salt: string; N: number; r: number; p: number };
  verifier: SealedBox;
  entries: Record<string, { sealed: SealedBox; updatedAt: number }>;
}

export interface VaultEntrySummary {
  ref: string;
  updatedAt: number;
}

function seal(key: Buffer, plaintext: string): SealedBox {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  };
}

function unseal(key: Buffer, box: SealedBox): string {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"));
  decipher.setAuthTag(Buffer.from(box.tag, "base64"));
  const pt = Buffer.concat([decipher.update(Buffer.from(box.ct, "base64")), decipher.final()]);
  return pt.toString("utf8");
}

function deriveKey(password: string, salt: Buffer): Buffer {
  return scryptSync(password, salt, SCRYPT.keyLen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
}

export class PersistentVault {
  private readonly path: string;
  private file: VaultFile;
  private key: Buffer | null = null;

  private constructor(path: string, file: VaultFile) {
    this.path = path;
    // loopcont27: entries 归一无原型对象——ref="__proto__" 此前
    // set 进原型、落盘即丢（秘密静默丢失）；"toString" 的 get/
    // remove 经原型链误判在场。
    file.entries = Object.assign(Object.create(null), file.entries);
    this.file = file;
  }

  /** 新建保险库文件并以给定主口令解锁；文件已存在响亮拒绝。 */
  static create(path: string, password: string): PersistentVault {
    if (existsSync(path)) {
      throw new VaultError("already-exists", `PersistentVault: vault file already exists at ${path}`);
    }
    if (typeof password !== "string" || password.length < 8) {
      throw new VaultError("weak-password", "PersistentVault: master password must be at least 8 characters");
    }
    const salt = randomBytes(16);
    const key = deriveKey(password, salt);
    const file: VaultFile = {
      v: VAULT_FILE_VERSION,
      kdf: { salt: salt.toString("base64"), N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p },
      verifier: seal(key, VERIFIER_PLAINTEXT),
      entries: {},
    };
    const vault = new PersistentVault(path, file);
    vault.key = key;
    vault.persist();
    return vault;
  }

  /** 打开既有保险库（锁定态）；文件不存在/形状不对响亮拒绝。 */
  static open(path: string): PersistentVault {
    if (!existsSync(path)) {
      throw new VaultError("not-found", `PersistentVault: no vault file at ${path}`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      throw new VaultError("corrupt", `PersistentVault: vault file at ${path} is not valid JSON`);
    }
    const file = parsed as VaultFile;
    if (
      !file ||
      typeof file !== "object" ||
      Array.isArray(file) ||
      file.v !== VAULT_FILE_VERSION ||
      typeof file.kdf?.salt !== "string" ||
      !file.kdf.salt ||
      typeof file.verifier?.iv !== "string" ||
      typeof file.verifier?.tag !== "string" ||
      typeof file.verifier?.ct !== "string" ||
      typeof file.entries !== "object" ||
      file.entries === null ||
      Array.isArray(file.entries) ||
      Object.values(file.entries).some(
        (entry) =>
          !entry ||
          typeof entry !== "object" ||
          typeof entry.sealed?.iv !== "string" ||
          typeof entry.sealed?.tag !== "string" ||
          typeof entry.sealed?.ct !== "string" ||
          typeof entry.updatedAt !== "number" ||
          !Number.isFinite(entry.updatedAt),
      )
    ) {
      throw new VaultError("corrupt", `PersistentVault: vault file at ${path} has an unsupported shape`);
    }
    return new PersistentVault(path, file);
  }

  get locked(): boolean {
    return this.key === null;
  }

  /** 以主口令解锁：verifier 解密＋常量时间比对，错口令零状态变更。 */
  unlock(password: string): void {
    const key = deriveKey(password, Buffer.from(this.file.kdf.salt, "base64"));
    let plain: string;
    try {
      plain = unseal(key, this.file.verifier);
    } catch {
      key.fill(0);
      throw new VaultError("bad-password", "PersistentVault: master password does not match");
    }
    const a = Buffer.from(plain, "utf8");
    const b = Buffer.from(VERIFIER_PLAINTEXT, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      key.fill(0);
      throw new VaultError("bad-password", "PersistentVault: master password does not match");
    }
    if (this.key && this.key !== key) this.key.fill(0);
    this.key = key;
  }

  lock(): void {
    if (this.key) this.key.fill(0);
    this.key = null;
  }

  private requireKey(): Buffer {
    if (!this.key) throw new VaultError("locked", "PersistentVault: vault is locked");
    return this.key;
  }

  private persist(): void {
    const tmp = `${this.path}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.file, null, 2), { encoding: "utf8", mode: 0o600 });
    renameSync(tmp, this.path);
    try {
      chmodSync(this.path, 0o600);
    } catch {
      /* 权限收紧失败不阻断（个别文件系统不支持），内容本身已加密 */
    }
  }

  /** 存入/覆盖一条秘密（按 ref 寻址）；明文只在本调用内出现。 */
  set(ref: string, secret: string, now: number = Date.now()): void {
    const key = this.requireKey();
    if (typeof ref !== "string" || !ref.trim() || ref !== ref.trim() || /[\u0000-\u001f\u007f]/.test(ref)) {
      throw new VaultError("bad-ref", "PersistentVault: ref must be a non-empty string");
    }
    if (typeof secret !== "string" || !secret) {
      throw new VaultError("bad-secret", "PersistentVault: secret must be a non-empty string");
    }
    const previous = Object.hasOwn(this.file.entries, ref) ? this.file.entries[ref] : undefined;
    this.file.entries[ref] = { sealed: seal(key, secret), updatedAt: now };
    try {
      this.persist();
    } catch (error) {
      // loopcont27: 落盘失败回滚内存——此前内存已换新钥、盘上旧钥，
      // 本进程与重启后读到的不是同一把（串钥/假存好）。
      if (previous) this.file.entries[ref] = previous;
      else delete this.file.entries[ref];
      throw error;
    }
  }

  /** 取秘密本体——只许装配/出网路径调用，结果永不入日志/模型上下文。 */
  get(ref: string): string | undefined {
    const key = this.requireKey();
    if (!Object.hasOwn(this.file.entries, ref)) return undefined;
    const entry = this.file.entries[ref]!;
    try {
      return unseal(key, entry.sealed);
    } catch {
      throw new VaultError("corrupt-entry", `PersistentVault: entry "${ref}" cannot be decrypted`);
    }
  }

  remove(ref: string): boolean {
    this.requireKey();
    if (!Object.hasOwn(this.file.entries, ref)) return false;
    const previous = this.file.entries[ref]!;
    delete this.file.entries[ref];
    try {
      this.persist();
    } catch (error) {
      this.file.entries[ref] = previous;
      throw error;
    }
    return true;
  }

  /** 可见面清单（无秘密本体）：给设置面/审计面用。 */
  list(): VaultEntrySummary[] {
    return Object.entries(this.file.entries)
      .map(([ref, entry]) => ({ ref, updatedAt: entry.updatedAt }))
      .sort((a, b) => a.ref.localeCompare(b.ref));
  }

  /** 改主口令：验旧口令→全量重封→旧口令失效。锁定态拒绝。 */
  changePassword(oldPassword: string, newPassword: string): void {
    const oldKey = this.requireKey();
    // 先证当前解锁口令与 oldPassword 一致（防借已解锁会话改口令）。
    const probe = deriveKey(oldPassword, Buffer.from(this.file.kdf.salt, "base64"));
    const probeOk = probe.length === oldKey.length && timingSafeEqual(probe, oldKey);
    probe.fill(0);
    if (!probeOk) {
      throw new VaultError("bad-password", "PersistentVault: old password does not match");
    }
    if (typeof newPassword !== "string" || newPassword.length < 8) {
      throw new VaultError("weak-password", "PersistentVault: master password must be at least 8 characters");
    }
    const plaintexts = new Map<string, { secret: string; updatedAt: number }>();
    for (const [ref, entry] of Object.entries(this.file.entries)) {
      plaintexts.set(ref, { secret: unseal(oldKey, entry.sealed), updatedAt: entry.updatedAt });
    }
    const salt = randomBytes(16);
    const newKey = deriveKey(newPassword, salt);
    const entries: VaultFile["entries"] = Object.create(null);
    for (const [ref, { secret, updatedAt }] of plaintexts) {
      entries[ref] = { sealed: seal(newKey, secret), updatedAt };
    }
    const previousFile = this.file;
    this.file = {
      v: VAULT_FILE_VERSION,
      kdf: { salt: salt.toString("base64"), N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p },
      verifier: seal(newKey, VERIFIER_PLAINTEXT),
      entries,
    };
    this.key = newKey;
    try {
      this.persist();
    } catch (error) {
      // loopcont27: 落盘失败回滚到旧文件/旧钥，不留半换口令状态。
      this.file = previousFile;
      this.key = oldKey;
      newKey.fill(0);
      throw error;
    }
    oldKey.fill(0);
  }
}
