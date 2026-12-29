// new-date-value 共享叶（D261 去重，承 D260 登记
// 下一候选、统计先行取最高频干净形）：一实参 Date
// 构造 `new Date(EXPR)` 一实参固定形内联原在 stage
// 内七面十六处代码（tools/arg-repair 5；protocol/
// briefing 3；kernel/automations、kernel/loop/
// emotion、kernel/outbox 各 2；gateway/platform、
// tools/aux-video-parse 各 1；十六处皆恰一实参、
// EXPR 恰求值一次、续接原样保留——formatToParts
// 实参、getUTCDay/getHours 续接、赋值/再赋值、
// setHours/setDate 变异续接皆不改；十五处实参为
// 毫秒数（epochMs/guess/Date.UTC(...)×3、ms/
// nowMs/today、from×2、at/now、now×2、
// v.pubdate*1000），一处为 Date 拷贝形
// （gateway/platform periodInfo 的 now: Date 游标
// 拷贝后 setDate 推进、不动入参实例）。现收口本叶
// 单本体，七面各加一条边到本零 import 叶
// （../runtime 六条、../../runtime 一条；除
// tools/arg-repair 原仅 type 边外六面原皆已有
// runtime 边），调用结构与七面导出面零改，签名镜
// 像 lib 一实参构造重载并显式列 Date 拷贝形
// （value: number | string | Date）=> Date——原
// 构造表达式接受 Date 实参而普通函数参数型
// number | string 不接受（tsc 实测 TS2345），显
// 式列入才与十六处原调用的型接受口径全同；返回
// 型以 InstanceType<typeof Date> 表同一实例型
// （承 D248 构造器叶口径）。元组
// rest 展开传参逐字保留 argc 不可省：一实参到达
// 本体仍为一 argc；JS 侧零/多余实参原形透传本
// 体（本体按构造器语义解释——零实参即当前时刻、
// 多实参即分量形，同原构造表达式口径）；被
// patch 的全局构造器照常以 new、同 argc、同实
// 参被调用，返回与抛错全同。本叶是普通函数非构
// 造器（调用点原为构造表达式、现为函数调用，不
// 可再 new 本叶，stage 内无此用法）。
// 口径逐字保留不借去重收紧：由同一全局构造器建
// Date（不包裹、不缓存、不校验——除该构造本
// 身）；每次调用新建实例，毫秒数走 TimeClip（小
// 数毫秒向零截断、-0 回纪元、非有限或截断后
// |ms| > 8.64e15 为 Invalid Date 不抛）、字符串
// 走同一解析、Date 实参拷贝同一时刻且与入参实
// 例互不别名、其他运行时类型（null/undefined/
// 布尔/数组/带 valueOf 或 Symbol.toPrimitive 的
// 对象）走同一强制转换、Symbol/BigInt 抛同一
// TypeError、instanceof 关系与本地/UTC 分量读
// 法全原样透传。唯一可见差：实参强制转换抛错时
// stack 串多一帧本叶（任何抽叶皆然，消息首行与
// 调用点帧仍在，七面均无 stack 解析依赖）。
// 选形登记（统计先行，loop304 stage 360 ts 与全
// 量 framework 729 ts 以 TS AST 复算，明细
// stats305.txt，本轮取一实参构造形，stage 非并
// 行非叶七面十六处全收；本形残留 stage 并行面
// 三面二十四处、既有叶本体三面三处（runtime/
// day-key、runtime/iso-from-ms、runtime/new-date
// 各一处，改走本叶将破其零 import 或既有收口口
// 径）、全量非并行非叶另十五面二十四处不在
// stage 子集，登记残留不并；并避开并行路大概率
// 改动面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、
// capability 系、pages-auth、agent-chat.js、
// i18n）：异形不并——零实参当前时刻形已由 D248
// new-date 叶承接、多实参分量形（kernel/
// automations 二处等）元数不同、Date.UTC 三实参
// stage 1/5、new Intl.DateTimeFormat 二实参
// stage 3/5 登记下一候选；Object.fromEntries
// 8/13、Math.ceil 8/10、Buffer.from 一实参
// 9/10 含 buffer-from 叶本体、fetch 二实参
// 4/7，登记下一候选不碰；更大形超干净单批
// （Math.round 21/56、JSON.parse 36/83、Math.
// min 二实参 41/70、JSON.stringify 43/117、
// Math.floor 45/121、Date.now 50/147、Array.
// isArray 77/359），巨面形（Object.entries/
// keys、Number.isInteger/isFinite、Object.
// assign、new Set/Map 零实参等）非干净单批；
// sites JS 未碰。零 import（Date 全局）、不进
// runtime/index 公共面（同 D260 口径）。

export function newDateValue(
  ...args: [value: number | string | Date]
): InstanceType<typeof Date> {
  return new Date(...args);
}
