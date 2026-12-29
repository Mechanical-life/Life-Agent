// 网站凭据保险库（批 6 凭据面）：凭据只以 ref 寻址、只存服务端
// 内存——不落盘、不入事件日志、不经工具参数/结果往返。填表在
// session 层经 CDP 服务端完成（凭据永不进模型上下文，定版 §2.7）。
// 本批的种子注入面是装配层（测试直接构造、进程入口经 env JSON 注入）；
// 与 SA 保险库的迁移面形状在迁移收口阶段对齐，本批不做持久化。

export interface SiteCredential {
  /** 模型与用户共同引用的凭据名（如 "site-main"）。 */
  ref: string;
  /** 允许填入的域名（填表前强制校验当前页域名一致，防填错站）。 */
  domain: string;
  username: string;
  password: string;
}

export interface CredentialSummary {
  ref: string;
  domain: string;
  username: string;
}

export class CredentialVault {
  private readonly entries = new Map<string, SiteCredential>();

  constructor(entries: readonly SiteCredential[] = []) {
    for (const entry of entries) {
      if (this.entries.has(entry.ref)) {
        throw new Error(`CredentialVault: duplicate credential ref "${entry.ref}"`);
      }
      this.entries.set(entry.ref, entry);
    }
  }

  /** 按 ref 取凭据本体——只许 session 填表路径调用，结果永不外传。 */
  get(ref: string): SiteCredential | undefined {
    return this.entries.get(ref);
  }

  /** 可见面清单（无密码）：给设置面/工具描述用。 */
  list(): CredentialSummary[] {
    return [...this.entries.values()].map(({ ref, domain, username }) => ({
      ref,
      domain,
      username,
    }));
  }
}
