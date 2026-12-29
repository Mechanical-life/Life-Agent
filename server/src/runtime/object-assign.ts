// object-assign 共享叶（D269 去重，承 D268 登记下一
// 候选、统计先行核实）：目标对象浅拷贝合并二实参
// 固定形 `Object.assign(target, source)` 内联原在
// stage 内非并行非叶两面三处代码（access/compat 2：
// sanitizeSchema 收集 $defs/definitions 到 defs、
// allOf 各分支 walk 结果合并到 merged；skills/store
// 1：restoreFrom 以 frontmatter 元数据覆写 restored
// 记录；三处皆恰二实参、无 spread 实参、返回值皆
// 丢弃作语句、实参皆恰求值一次且求值序不变——
// target 标识符先、source 表达式（input[k] 索引、
// walk 递归调用、skillMetadata 调用）后，续接原样
// 保留）。现收口本叶单本体，两面各加一条边到本零
// import 叶（../runtime；两面原皆已有 runtime 边），
// 调用结构与导出面零改，泛型签名元组 rest
// [target: T, source: U] 与返回 T & U 逐字镜像 TS
// lib ObjectConstructor 二实参重载（assign<T
// extends {}, U>(target: T, source: U): T & U），三处推断型与原
// 成员调用全同（defs/merged 皆 Record<string,
// unknown>、restored 为技能记录型，source 皆对象
// 型）。元组 rest 展开传参逐字保留 argc 不可省：
// 二实参到达成员调用仍为二 argc；JS 侧零/一/多余
// 实参原形透传本体（本体按 Object.assign 语义
// 解释——零实参/undefined/null target 抛 TypeError、
// 一实参回 ToObject(target) 本身、多 source 依次
// 覆盖，同原成员调用口径）；被 patch 的
// Object.assign 照常以成员调用语义被调用（this 为
// Object 全局、同原形）、同 argc、同实参身份，
// 返回对象身份与同步抛错全同，Object 全局绑定与
// 其 assign 属性每调用恰读一次同原形（import 后
// patch 照常生效）。口径逐字保留不借去重收紧：
// 合并由同一成员调用做（target 原地变异并回同一
// 对象身份、source 自有可枚举字符串键与 Symbol 键
// 按 [[OwnPropertyKeys]] 序浅拷贝、后写覆盖先写、
// getter 照原样被调用且其值落 target、target
// setter 照原样被调用、source 为 null/undefined
// 跳过、字符串/数字/布尔 source 按包装对象自有
// 可枚举键拷贝（字符串索引）、数组 source 按索引
// 键拷贝、继承键与不可枚举键不拷贝、target 冻结/
// 只读属性/不可扩展时抛 TypeError 且已写部分
// 保留、getter/setter 抛错身份透传且已写部分
// 保留、__proto__ 键走 setter 语义改原型同原形）；
// 不包裹、不缓存、不校验入参、不预读实参（除该
// 成员调用本身）。唯一可见差：同步抛错的 stack 串
// 多一帧本叶（任何抽叶皆然，消息首行与调用点帧
// 仍在，两面无 stack 解析依赖）。
// 选形登记（统计先行，loop312 stage 381 ts 与全量
// framework 745 ts 以 TS AST 复算，明细
// stats313.txt，本轮取二实参成员形，stage 非并行
// 非叶两面三处全收；本形残留 stage 并行面
// capability 系与 server-main 等共 142 面 1784 处
// 中 1781 处（capability 生成面为主）、全量非
// stage 子集另 access/capabilities 1、access/vault
// 1、access/vendors 1、runtime/bots 1 与并行面
// 共 171 面 2027 处中 2020 处，登记残留不并；并
// 避开并行路大概率改动面 server-main、tools/
// personal、tools/builtins、tool-catalog、registry
// 系、capability 系、pages-auth、agent-chat.js、
// i18n、golden 系）：Buffer.from 一实参 stage 9/10
// 含 buffer-from 既有叶本体 spread（残留八面九处
// 属既有叶扩展非新建）、Math.max 一实参 stage 4/5
// 与 Math.min 一实参 3/4 皆全 spread 形非固定
// 实参、Object.freeze 一实参 stage 2/5 含
// object-freeze 既有叶本体（残留 defaults307 四处
// 属既有叶扩展）、new Date 一实参 stage 4/4 含两
// 既有叶本体 spread，皆登记不取；下一候选登记
// JSON.stringify 三实参 stage 3/3 含 pretty-json
// 既有叶本体（残留 kernel/loop/checkpoints 一
// 空格缩进与 skills/trigger-eval 二空格两异缩进
// 形，泛型/重载签名须镜像 lib）；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray），巨面形（Object.entries/keys、
// Number.isInteger/isFinite、new Set/Map 零实参
// 等）非干净单批；sites JS 未碰。
// 零 import（Object 全局）、不进 runtime/index
// 公共面（同 D268 口径）。

export function objectAssign<T extends {}, U>(
  ...args: [target: T, source: U]
): T & U {
  return Object.assign(...args);
}
