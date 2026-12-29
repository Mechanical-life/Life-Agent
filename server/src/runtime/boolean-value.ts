// boolean-value 共享叶（D209 去重）：真值强制转换
// Boolean(EXPR) 内联原在 stage 内九面三十三处各一份
// （server-main 12、runtime/eco 6、gateway/platform 7、
// tools/personal 3、runtime/vision-evidence 1、
// kernel/loop/stall 1、plugins/manifest 1、skills/doc 1、
// packages/agent-package 1；EXPR 含局部/形参 at/m/e/
// userId/vaultOk/shopCatalogSecret/marketBaseUrl/
// memoryService、成员读 input.monitor/autoFix/autoPublish、
// sig.hardBlocker、slots.image ?? slots.ocr、
// imageGenConfig.config、entry.runError、
// prefs.quietStart/quietEnd、(e as ...).match/at/text、
// raw.hasCredential || raw.credential、tools ||
// network !== null || files !== null、box && token &&
// box.tokenHash === sha256(token)、多行 env.AF_KOKORO_*
// || 链、env.AF_EMBED_MODEL && Number(env.AF_EMBED_DIM)
// > 0、可选链读 record.persona?.trim() 与
// process.env.AF_GITHUB_TOKEN?.trim()、调用
// imageGenConfigFromEnv(env).config 与
// providerVault?.get(`figma-pat:${...}`) /
// providerVault.get(`figma-pat:${userKey}`)，三十三处皆
// 单实参、无零实参/多实参形，新旧两形 EXPR 恰求值一次、
// Boolean 全局恰读一次、皆裸函数调用（模块严格模式 this
// 为 undefined），续接 && / || / !== / 三元分支 / 属性值
// / return 原样保留）。现收口本叶单本体，九面各加一条边
// 到本零 import 叶，调用结构与九面导出面零改，签名
// (value: unknown): boolean。本叶不是类型守卫、不新增
// 窄化：原调用点在 Boolean(...) 后的 as 强转 / 非空断言
// / typeof 检查原样保留。口径逐字保留不借去重收紧：
// ToBoolean 强制转换（undefined/null/false/+0/-0/NaN/
// 0n/"" 为 false；其余皆 true，含 "false"、"0"、[]、
// {}、Symbol()，及带 valueOf/Symbol.toPrimitive 的对象
// ——不调用它们）；不校验入参（除该调用本身）。
// 异形不并：Boolean 作回调引用传递（filter(Boolean) /
// some(Boolean) / every(Boolean) / find(Boolean)；stage
// 内 filter 十六面三十处、some 一面二处、every 一面一
// 处、find 一面一处——回调收 (value, index, array) 且
// filter(Boolean) 带 TS 特殊窄化）；未入 stage 面同式
// 内联十一处（八面：access/provider-config 4、
// tools/data-analysis 1、tools/tasks 1、protocol/faces
// 1、protocol/faces-views 1、access/anthropic 1、
// kernel/fiber 1、plugins/external-manifest 1），留原面
// 登记；sites JS 有 Boolean( 八面二十处，未碰 sites。
// 零 import（Boolean 全局）、不进 runtime/index 公共面
// （同 D208 口径）。

export function booleanValue(value: unknown): boolean {
  return Boolean(value);
}
