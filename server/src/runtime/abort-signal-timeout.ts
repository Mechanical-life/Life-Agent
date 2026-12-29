// abort-signal-timeout 共享叶（D204 去重）：超时信号
// AbortSignal.timeout(EXPR) 内联原在 stage 内十面十四处
// 各一份（server-main 1、tools/tool-probe 1、tools/
// aux-fetch 1、tools/aux-video-parse 1、tools/mcp 2、
// tools/shop 1、tools/trend-hot 1、tools/download-link 1、
// browser/remote 3、access/connect 2；EXPR 含字面量
// 2_500/10_000、局部 remaining/budget/timeoutMs、属性读
// this.requestTimeoutMs/this.versionTimeoutMs，新旧两形
// EXPR 恰求值一次、AbortSignal.timeout 属性恰读一次，
// 续接 signal: 字段/三元分支原样保留）。现收口本叶单
// 本体，十面各加一条边到本零 import 叶，调用结构与十面
// 导出面零改。口径逐字保留不借去重收紧：回 EXPR 毫秒后
// 以 TimeoutError 为 reason abort 的 AbortSignal，0 于
// 下一计时轮 abort，小数走同一调用的 WebIDL 转换；非
// 有限/负数/非 number 运行时值走同一 AbortSignal.
// timeout 调用抛同一错同讯，不校验、不钳制入参（除该
// 调用本身）。异形不并：AbortSignal.any([...]) 组合
// （全量树三处 dispatch/external-agents、gateway/
// gateway、kernel/router，其中两处内包未入 stage 面
// 的 timeout）、new AbortController 手工 abort 计时
// （stage 十处、全量树二十八处十八面，生命周期不同）、
// sites JS 同式十三处（未碰 sites）、注释提及无调用
// （stage tools/mcp 2、access/connect 1，全量树另
// tools/osint 1）、未入 stage 面同式内联十八处（十三
// 面：tools/capability49 1、tools/aux-search 1、tools/
// ext-apps 1、tools/image-gen 2、tools/osint 1、
// runtime/speech-backends 1、access/openrouter-
// reconcile 1、access/probing 3、access/vertex 1、
// dispatch/external-agents 2、kernel/router 2、kernel/
// source-pin-recheck 1、plugins/entitlement-refresh
// 1），留原面登记。零 import（AbortSignal 全局）、不进
// runtime/index 公共面（同 D203 口径）。

export function abortSignalTimeout(timeoutMs: number): AbortSignal {
  return AbortSignal.timeout(timeoutMs);
}
