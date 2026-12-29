// starts-with-dot 共享叶（D300 去重，统计先行
// 核实）：字符串以点号开头判定一实参字面固定形
// `EXPR.startsWith(".")` 内联原在 stage 内非并行非
// 叶两面两处代码（skills/reference-files 1：
// 参考文件路径校验逐段循环中 seg（string，
// name.split("/") 的一段）判 dotfile 段抛
// errRefReserved，"." 与 ".." 段已先由
// isEmptyOrDotPathSegment 抛 errRefTraversal、
// 尾点/尾空格与段正则判定在后原样保留；
// tools/github-pr 1：validBranch81 分支名校验中
// ref.split("/") 的 parts.some 回调内 p（string）
// 与空段判定同一短路或链判组件以点开头则整支
// 无效回 false，前后 ".."/"@{"/"//"、首尾斜杠、
// 首连字符、尾点/".lock" 与冒号跨仓判定原样保
// 留；两处接收者皆字符串、恰一实参且为字面量
// "."、无实参求值副作用，周围短路与前后判定原
// 样保留，两面其余差异（reference-files 的分段
// 抛错码、github-pr 的分支规则链）不下沉本
// 叶）。现收口本叶单本体，两面各加一条边到本零
// import 叶（两面皆 ../runtime/ 跨目录、原皆已
// 有 runtime 边），调用结构与两面导出面零改。签
// 名接收者首参 + 元组 rest 镜像 TS lib
// String.startsWith(searchString: string,
// position?: number): boolean 的一实参固定形
// （searchString 收窄为字面 "."、单签名无重载，
// 同 D275/D276/D277/D283/D285/D289/D290/D291/
// D292/D293/D294/D295/D296/D297/D298/D299 字面
// 形），两处推断型与原成员调用全同（皆
// boolean）。元组 rest 展开传参逐字保留 argc 不
// 可省：一实参到达成员调用仍为一 argc；JS 侧多
// 余实参原形透传本体（第二实参即原成员调用的
// position 位，同原形口径）；被 patch 的
// String.prototype.startsWith 照常以成员调用语
// 义被调用（this 为接收者串本身、同原形）、同
// argc、同实参身份，返回值与同步抛错身份全同，
// 接收者 startsWith 属性每调用恰读一次同原形
// （import 后 patch、接收者自有属性照常生效，不
// 缓存；字面实参无求值副作用，属性读与实参求值
// 次序差不可观察，两处接收者皆普通变量串）。口
// 径逐字保留不借去重收紧：由同一成员调用判首字
// 符是否为 "."（"."、".env"、"..a"、".。" 回
// true，""、"a."、" ."、全角"．"、"…"、"·" 皆
// 回 false，仅 ASCII 点号 U+002E 命中，两面差异
// 在调用点原样保留、不下沉本叶）；不校验入参
// （除该成员调用本身）。异形不并：.startsWith
// 其他字面/变量实参形（同面 startsWith("/")、
// startsWith("-")、startsWith(".env.") 等皆非本
// 固定形）、endsWith(".")/includes(".") 形不并；
// 全量残留三面三处同形未入 stage 不在本批
// （runtime/uploads、runtime/workspace-browser、
// tools/registry 各 1，合并全量时同叶可收）。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任
// 何抽叶皆然，消息首行与调用点帧仍在，两面无
// stack 解析依赖）；接收者非字符串的 JS 侧误用
// 抛错消息中变量名异（text 与原 seg/p），两处接
// 收者恒为字符串、不可达。
// 选形登记（统计先行，loop344 基线 stage 417 ts
// 与全量 framework 778 ts 以 TS AST 复算，明细
// stats344.txt，本轮取 D299 登记首选一实参字面实
// 例方法形，stage 非并行非叶两面两处全收、全量
// 五面五处残留三面三处；并避开并行面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// tools/team、agent-chat.js、pages-app.js）：下一
// 候选登记 endsWith(".") stage 五面六处
// （kernel/egress 2、kernel/event-log、kernel/
// events、skills/reference-files、tools/
// github-pr，全量七面十处残留 access/domain-
// allowlist 3、tools/registry 1，同本形元组 rest
// 可收）；次选登记 startsWith("/api/personal/")
// stage 两面两处含并行面 tools/personal 不取、
// startsWith("\\")/startsWith("#") stage 各两面
// 两处含 capability 系不取、endsWith("\n") stage
// 三面五处含 capability 系不取。既有叶扩展登记
// 不取：Buffer.from 一实参 stage 非叶十一面十四
// 处、Object.freeze 一实参非叶两面八处含并行面
// tools/team、Promise.all 一实参非叶仅并行面
// tools/team 三处、Date.parse 一实参非叶四面六
// 处（kernel/loop/golden308、tools/aux-fetch、
// tools/capability55、tools/evidence311）、new
// TextDecoder 一实参非叶两面七处含 capability
// 系、new TextDecoder 零实参 stage 零处全量三面
// 三处未入 stage；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify
// 一实参、Math.floor、Date.now、Array.isArray、
// new Set/Map 零实参，明细 stats344.txt）；sites
// JS 未碰。
// 零 import（String 原型成员）、不进 runtime/index
// 公共面（同 D275/D276/D277/D283/D285/D289/D290/
// D291/D292/D293/D294/D295/D296/D297/D298/D299
// 口径）。

export function startsWithDot(
  text: string,
  ...args: [searchString: "."]
): boolean {
  return text.startsWith(...args);
}
