// slice-zero-twenty 共享叶（D307 去重，统计先行
// 核实）：数组截前 20 项二实参字面固定形
// `EXPR.slice(0, 20)` 内联原在 stage 内非并行非叶
// 五面六处代码（protocol/events 1：
// mcpRunHealthFromFinished 对 mcpServersHealth
// 原始数组截前 20 条再逐条形状校验、坏条丢弃与
// MAX_MCP_SERVERS_PER_RUN 同顶照常；runtime/eco
// 2：buildBotCard 的 input.skills ?? [] 截前 20
// 后 map 净化 name/content、parseBotCard 的
// Array.isArray(rec.skills) ? rec.skills : [] 截
// 前 20 后 map 净化照常；skills/doc 1：
// declaredPermissions 的 netRaw 数组形截前 20 后
// map flatLine 截 200 再 filter(Boolean)、非数组
// 形走 flatLine 单串照常；tools/goals 1：step
// 未找到时 ids94 截前 20 join(", ") 拼提示、
// length > 20 加省略号照常；tools/trend-hot 1：
// status 数组 filter 掉非对象后截前 20 再 map
// 净化各字段照常；六处接收者皆数组（any[]、
// Array<{name,content}>、string[]、
// Record<string,unknown>[] 等）、恰二实参且为字
// 面量 0 与 20、无实参求值副作用，周围 ?? /
// Array.isArray 回落、filter/map/join 与前后判定
// 原样保留，五面其余差异不下沉本叶）。现收口本
// 叶单本体，五面各加一条边到本零 import 叶
// （events/doc/goals/trend-hot 为 ../runtime/ 跨
// 目录、eco 为 ./ 同目录，五面原皆已有 runtime
// 边，eco 两处共一条边），调用结构与五面导出面
// 零改。签名接收者首参泛型 T[] + 元组 rest 镜像
// TS lib Array<T>.slice(start?: number, end?:
// number): T[] 的二实参固定形（start 收窄为字面
// 0、end 收窄为字面 20、单签名无重载，同 D275/
// D276/D277/D283/D285/D289/D290/D291/D292/D293/
// D294/D295/D296/D297/D298/D299/D300/D301/D302/
// D303/D304/D305/D306 字面形），六处推断型与原
// 成员调用全同（皆原元素型数组、后续 map/filter/
// join/for-of 照常）。元组 rest 展开传参逐字保留
// argc 不可省：二实参到达成员调用仍为二 argc；
// JS 侧多余实参原形透传本体（第三实参同原形口
// 径）；被 patch 的 Array.prototype.slice 照常以
// 成员调用语义被调用（this 为接收者数组本身、同
// 原形）、同 argc、同实参身份，返回值与同步抛错
// 身份全同，接收者 slice 属性每调用恰读一次同原
// 形（import 后 patch、接收者自有属性照常生效，
// 不缓存；字面实参无求值副作用，属性读与实参求
// 值次序差不可观察，六处接收者表达式求值次数同
// 原形）。口径逐字保留不借去重收紧：由同一成员
// 调用取下标 [0,20) 子数组（空数组回空、短数组
// 全项新数组、恰 20 项全项、21 项截尾一项、长数
// 组回前 20 项，元素身份与稀疏空洞口径同原形、
// 原数组不改，五面差异在调用点原样保留、不下沉
// 本叶）；不校验入参（除该成员调用本身）。异形
// 不并：.slice 其他字面/变量实参形（slice(0,16)/
// slice(0,limit) 等皆非本固定形）、字符串接收者
// 同字面形不并本数组叶；全量另有十面十六处同字
// 面形未入 stage（browser/tools 1、kernel/loop/
// intent 1、tools/capability50 7、capability112/
// 113/116/120/147/148/149 各 1，含字符串接收者
// 与 capability 并行面），留原面登记、收口后全量
// 残留恰此十面十六处。唯一可见差：同步抛错的
// stack 串多一帧本叶（任何抽叶皆然，消息首行与
// 调用点帧仍在，五面无 stack 解析依赖）；接收者
// 非数组的 JS 侧误用抛错消息中变量名异（items
// 与原 raw/input.skills 等链），六处接收者恒为
// 数组、不可达。
// 选形登记（统计先行，loop350 基线 stage 424 ts
// 与全量 framework 785 ts 以 TS AST 复算，明细
// stats351.txt/scan351.txt，本轮取 D306 登记首选
// 二实参字面实例方法形，stage 非并行非叶五面六
// 处全收、全量十五面二十二处残留未入 stage 十面
// 十六处；并避开并行面 agent-chat、hosted、
// i18n、capability 系、tools/team、server-main、
// tools/personal、tools/builtins、tool-catalog、
// registry 系、pages-app.js）：下一候选登记
// slice(0,16) 二实参字面形 stage 六面七处
// （kernel/loop/agent-loop 2、kernel/loop/
// interview 1、runtime/research 1、runtime/
// sha256-hex 1、runtime/social-research 1、
// tools/peer-fetch 1，scan351 通用字面形扫描复核
// CLEAN，接收者型待逐处核）；次选登记
// toString("36") stage 六面十六处、toFixed("1")
// stage 三面十七处。既有叶扩展登记不取（同 D306
// 登记口径）：Buffer.from/Object.freeze/
// Promise.all/Date.parse 一实参、new
// TextDecoder 一/零实参等；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray、new Set/Map 零实参）；sites JS
// 未碰。
// 零 import（Array 原型成员）、不进 runtime/index
// 公共面（同 D275/D276/D277/D283/D285/D289/D290/
// D291/D292/D293/D294/D295/D296/D297/D298/D299/
// D300/D301/D302/D303/D304/D305/D306 口径）。

export function sliceZeroTwenty<T>(
  items: T[],
  ...args: [start: 0, end: 20]
): T[] {
  return items.slice(...args);
}
