// get-session-id 共享叶（D306 去重，统计先行
// 核实）：查询参数取 sessionId 一实参字面固定形
// `EXPR.get("sessionId")` 内联原在 stage 内非并行
// 非叶三面五处代码（protocol/faces 3：vision
// evidence 的 sessionId、tasks 的 taskSessionId、
// assemblies 的 sessionFilter，三处皆 ?? undefined
// 后真值判定决定是否带过滤照常；runtime/channel
// 1：progress 的 sessionId ?? "" 后空则 400
// request-malformed 照常；runtime/runtime 1：
// /v1/progress 的 sessionId ?? "" 后空则 400
// request-malformed 照常；五处接收者皆
// url.searchParams（URLSearchParams）、恰一实参且
// 为字面量 "sessionId"、无实参求值副作用，周围
// ?? 回落与前后判定原样保留，三面其余差异不下沉
// 本叶）。现收口本叶单本体，三面各加一条边到本
// 零 import 叶（faces 为 ../runtime/ 跨目录、原已
// 有 runtime 边；channel/runtime 为 ./ 同目录、原
// 皆已有 runtime 叶边，faces 三处共一条边），调用
// 结构与三面导出面零改。签名接收者首参 + 元组
// rest 镜像 URLSearchParams.get(name: string):
// string | null 的一实参固定形（name 收窄为字面
// "sessionId"、单签名无重载，同 D275/D276/D277/
// D283/D285/D289/D290/D291/D292/D293/D294/D295/
// D296/D297/D298/D299/D300/D301/D302/D303/D304/
// D305 字面形），五处推断型与原成员调用全同（皆
// string | null，?? 回落照常在调用点）。元组 rest
// 展开传参逐字保留 argc 不可省：一实参到达成员调
// 用仍为一 argc；JS 侧多余实参原形透传本体（第二
// 实参同原成员调用口径、原生忽略）；被 patch 的
// URLSearchParams.prototype.get 照常以成员调用语
// 义被调用（this 为接收者本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// get 属性每调用恰读一次同原形（import 后 patch、
// 接收者自有属性照常生效，不缓存；字面实参无求值
// 副作用，属性读与实参求值次序差不可观察，五处接
// 收者皆 url.searchParams 属性链、链求值次数同原
// 形）。口径逐字保留不借去重收紧：由同一成员调用
// 取首个同名参数值（缺失回 null、?sessionId= 回
// ""、重复参数回首个、大小写敏感、百分号/+ 解码
// 皆同原形，三面差异在调用点原样保留、不下沉本
// 叶）；不校验入参（除该成员调用本身）。异形不并：
// .get 其他字面/变量实参形（get("limit")/
// get("botId") 等皆非本固定形）、has/getAll 形不
// 并；全量同三面五处、收口后全量残留零。唯一可见
// 差：同步抛错的 stack 串多一帧本叶（任何抽叶皆
// 然，消息首行与调用点帧仍在，三面无 stack 解析依
// 赖）；接收者非 URLSearchParams 的 JS 侧误用抛错
// 消息中变量名异（params 与原 url.searchParams
// 链），五处接收者恒为 URLSearchParams、不可达。
// 选形登记（统计先行，loop349 基线 stage 423 ts
// 与全量 framework 784 ts 以 TS AST 复算，明细
// scan350.txt，本轮取 D305 登记首选一实参字面实
// 例方法形，stage 非并行非叶三面五处全收、全量同
// 三面五处残留零；并避开并行面 agent-chat、
// hosted、i18n、capability 系、tools/team、
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、pages-app.js）：下一
// 候选登记 slice(0,20) 二实参字面形 stage 五面六
// 处（protocol/events 1、runtime/eco 2、skills/
// doc 1、tools/goals 1、tools/trend-hot 1，
// scan350 通用字面形扫描复核 CLEAN）；次选登记
// slice(0,16) stage 六面七处、toString("36")
// stage 六面十六处、toFixed("1") stage 三面十七
// 处。既有叶扩展登记不取（同 D305 登记口径）：
// Buffer.from/Object.freeze/Promise.all/
// Date.parse 一实参、new TextDecoder 一/零实参
// 等；更大形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify 一实参、
// Math.floor、Date.now、Array.isArray、new
// Set/Map 零实参）；sites JS 未碰。
// 零 import（URLSearchParams 全局类型）、不进
// runtime/index 公共面（同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300/D301/D302/D303/D304/D305
// 口径）。

export function getSessionId(
  params: URLSearchParams,
  ...args: [name: "sessionId"]
): string | null {
  return params.get(...args);
}
