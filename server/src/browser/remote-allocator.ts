// 远程浏览器分配端口叶（D29 分层解耦）：断 browser remote↔session
// 环——remote.ts 运行时 import session.ts 的 BrowserError，而
// session.ts 原先只为 launchRemote 的参数类型反向 type import
// 具体类 RemoteBrowserAllocator（实际只调用 allocate 一法）。
// 本叶零 import：RemoteBrowserHandle 自 remote.ts 逐字迁入，
// RemoteBrowserAllocatorPort 为 session 真正依赖的最小接口；
// remote.ts 的具体类 implements 本端口并 re-export
// RemoteBrowserHandle（browser/index 等存量消费者零改、导出面
// 不变），manager.ts 装配处仍传具体类实例（结构满足端口）。
// 纪律随迁不改：分配失败由分配器响亮抛 BrowserError、不降级
// 本地（见 remote.ts 头注）；profileKey 只传不透明哈希键。

export interface RemoteBrowserHandle {
  remoteSessionId: string;
  wsUrl: string;
  browserVersion: string | undefined;
  /** 释放远程会话（DELETE；幂等，失败不抛但 stderr 留痕——服务端 reaper 是兜底而非依赖）。 */
  release: () => Promise<void>;
}

/**
 * session 依赖的分配端口：要一个远程会话句柄（CDP wsUrl＋释放
 * 动作），不关心分配服务的鉴权/退避/回收细节——那些留在
 * remote.ts 的具体分配器里。
 */
export interface RemoteBrowserAllocatorPort {
  /** 分配一个远程会话并解析出可直连的 CDP wsUrl；profileKey 为不透明哈希键（可缺省）。 */
  allocate(profileKey?: string): Promise<RemoteBrowserHandle>;
}
