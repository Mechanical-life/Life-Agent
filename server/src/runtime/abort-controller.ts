// abort-controller 共享叶（D247 去重）：中止控制器构造
// new AbortController() 零实参固定形内联原在 stage 内
// 六面十处代码（runtime/connector 1 与 runtime/relay 1：
// 两条带手工计时器的 fetch 超时路径局部 controller，
// relay 一处原带 typeof 全局存在守卫、三元分支原样保
// 留；tools/mcp 2：requestId 在场才建、登记 inflight
// 表供取消；access/http 1：超时包装的局部 controller；
// protocol/server 4：judge 竞速 1 与三条 run 路径登记
// runControls 的 controller；protocol/marathon 1：
// racers.map 每名选手一个 controller；构造时机、实例
// 身份/寿命、登记与 abort 调用链原样保留，不合并为单
// 例——每处 controller 的 signal/abort 状态独立正是原
// 语义）。现收口本叶单本体，六面各加一条边到本零
// import 叶（runtime 内二面 ./ 一条、余四面 ../runtime
// 一条，六面原皆已有 runtime 边），调用结构与六面导出
// 面零改，签名镜像 lib 构造签名（本形无构造实参；返回
// 型以 InstanceType<typeof AbortController> 表同一实
// 例型，承 D241/D246 构造器叶口径），十处调用的推断型
// 与原构造表达式全同。元组 rest 展开传参逐字保留 argc
// 不可省：零实参到达本体仍为零 argc；JS 侧多余实参原
// 形透传本体（本体按构造器语义解释，同原构造表达式口
// 径）；被 patch 的全局构造器照常以 new、同 argc、同实
// 参被调用，返回与抛错全同；relay 的 typeof 守卫仍在
// 调用点先行，全局缺失时本叶不被调用、同原形回 null。
// 本叶是普通函数非构造器（调用点原为构造表达式、现为
// 函数调用，不可再 new 本叶，stage 内无此用法）。
// 口径逐字保留不借去重收紧：由同一全局构造器建控制器
// （不包裹、不缓存、不校验——除该构造本身）；signal 初
// 始未 abort、abort(reason) 语义与 reason 透传、
// instanceof 关系、抛错全原样透传，每次调用新建实例
// （单例与否由调用点决定，同原形）。
// 选形登记（统计先行，loop290 stage 334 ts 与全量
// framework 703 ts 复算，剥注释代码口径，承 D204
// abort-signal-timeout 叶登记的异形「手工 abort 计时
// stage 十处、全量二十八处十八面」，本轮取其零实参固
// 定形 stage 六面十处收尽；全量另十二面十八处在
// runtime/dictation-cloud、runtime/update-fetch、
// tools/async-tool-tasks、tools/figma、tools/
// platform-info 2、kernel/jobs 2、kernel/loop/intent、
// kernel/loop/prompt-sift、plugins/host 3、gateway/
// gateway、dispatch/persistent-runtime 2、dispatch/
// runtime 2 不在 stage 子集，登记残留不并；并避开并行
// 路大概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、pages-auth、
// agent-chat.js、i18n、server-main）：二处以上候选皆
// 不干净——Math.log stage 二面二处、Math.sqrt 二面四
// 处、Date.UTC 二面十处皆含 tools/personal（或
// capability 系）；Buffer.byteLength 单实参形
// gateway/inbound 一处与 utf8-byte-length 叶二实参形
// 异形；clearTimeout stage 十面二十二处定时器句柄型异
// 质；decodeURIComponent stage 六面八十八处集中
// protocol/server 单面八十三处超干净单批；
// .trim().toLowerCase() stage 十三面二十三处含叶本体、
// server-main 与并行面多处。邻形登记不取
// （.codePointAt(0) 二面
// 二处 skills/reference-files 与 analysis/chart，留作
// 下一邻形；Object.hasOwn 一面一处 packages/store，承
// D201 has-own 异形登记不并）。异形不并：
// AbortSignal.timeout 超时信号形已由 D204 叶承接、生命
// 周期不同不碰；AbortController 带实参形 stage 与全量
// 皆零处，无异质实参形残留。零 import（AbortController
// 全局）、不进 runtime/index 公共面（同 D246 口径）。

export function newAbortController(
  ...args: []
): InstanceType<typeof AbortController> {
  return new AbortController(...args);
}
