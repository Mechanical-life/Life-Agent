// listener-set 共享叶（D148 去重）：subscribe 本体原在
// kernel/event-log（EventLog.subscribe）与 runtime/phone-
// revision（PhoneRevision.subscribe）各一份、体逐字全等，
// protocol/bridge（ProtocolBridge.subscribe）ensureSession
// 前缀后同尾——均为 listeners.add(listener) 后返回
// () => listeners.delete(listener) 退订闭包。现收口本叶作
// subscribeListener，三面留原名 subscribe 委托、调用点与
// 导出面零改（bridge 的 ensureSession 仍在原面）。口径逐字
// 保留：Set 语义——同 listener 重复订阅只占一位（插入序不
// 变）、任一退订闭包即删之、退订可重复调用（delete 未命中
// 静默）、不捕获监听器异常（本叶不调用 listener）。异形不
// 并：kernel/disposable-list push/unshift 撤销形（Map 序号
// ＋WeakMap，同值多次注册各记一位，语义异）；phone 三桥
// subscribe 已委托 PhoneRevision（经本叶间接收口，不动三
// 桥）。零 import（只取 Set 结构），不进 runtime/index.ts
// 公共面（内部接缝，同 D147 hash-framing / D146 value-
// checks 口径）。

export function subscribeListener<T>(listeners: Set<T>, listener: T): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
