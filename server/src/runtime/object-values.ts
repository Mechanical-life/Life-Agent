// object-values 共享叶（D205 去重）：自有可枚举字符串键
// 值数组 Object.values(EXPR) 内联原在 stage 内十面十一处
// 各一份（tools/personal 1、tools/types 1、kernel/
// egress 1、protocol/jsonpatch 1、protocol/server 1、
// protocol/bridge 1、protocol/events 1、protocol/state
// 2、protocol/run-view 1、plugins/manifest 1；EXPR 含
// 局部 map/spec/v、成员读 state.interrupts/state.
// browsers/this.state.toolCards/this.state.interrupts/
// args.state.interrupts、常量对象 EGRESS_COVERAGE/
// ProtocolEventTypes、强转 value as Record<string,
// unknown>，新旧两形 EXPR 恰求值一次、Object.values
// 属性恰读一次，续接 .flat/.every/.some/.filter/for-of/
// Set 构造/uniqueValues 包裹/三元分支原样保留）。现收口
// 本叶单本体，十面各加一条边到本零 import 叶，调用结构
// 与十面导出面零改，重载签名逐字镜像 lib（Record<
// string, T>/ArrayLike<T> 回 T[]、普通 object 回 any[]，
// 泛型推断不变）。口径逐字保留不借去重收紧：回 EXPR
// 自有可枚举字符串键值的新数组（自有键序：整数样键升序
// 后插入序，Symbol 键/不可枚举/继承属性不入，getter 按
// 序恰调一次，数组空洞跳过）；null/undefined 与其他非
// object 运行时值走同一 Object.values 调用（同一强制
// 转换、null/undefined 同一 TypeError 同讯），不校验
// 入参（除该调用本身）。异形不并：Object.keys/Object.
// entries 投影不同；注释提及无调用（runtime/unique-
// values 1，stage 与全量树同）；sites JS 无同式出现
// （未碰 sites）；未入 stage 面同式内联十三处（九面：
// tools/media 2、tools/capability128 2、kernel/fiber
// 2、access/provider-config 2、tools/create-document
// 1、plugins/store 1、kernel/services 1、access/
// vendors 1、access/vault 1），留原面登记。零 import
// （Object 全局）、不进 runtime/index 公共面（同 D204
// 口径）。

export function objectValues<T>(o: { [s: string]: T } | ArrayLike<T>): T[];
export function objectValues(o: {}): any[];
export function objectValues(o: object): unknown[] {
  return Object.values(o);
}
