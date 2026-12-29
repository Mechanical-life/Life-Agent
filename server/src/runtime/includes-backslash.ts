// includes-backslash 共享叶（D302 去重，统计先行
// 核实）：字符串含反斜杠判定一实参字面固定形
// `EXPR.includes("\\")` 内联原在 stage 内非并行非
// 叶七面七处代码（packages/agent-package 1：
// entryPathIssue 中 name（string）判含反斜杠回
// forward-slashes issue，空/长度/控制字符在前、
// 绝对路径与段规则在后照常；plugins/manifest 1：
// validateManifest 的 plugin-page 目标校验中
// pagePath（reqString 收窄 string）与首斜杠/
// ".."/"://" 同一短路或链判含反斜杠记 target.path
// issue；runtime/update 1：checkUpdatePath 中 path
// （typeof 收窄 string）判含反斜杠记 separators
// issue，绝对路径判定在前、段规则在后照常；
// skills/reference-files 1：normalizeReferencePath
// 中 name（trim 后 string）判含反斜杠抛
// errRefTraversal，长度/控制字符在前、绝对路径与
// 分段规则在后照常；tools/aux-archive 1：
// safeSavedPath83 中 raw（typeof 收窄 string）与
// 首斜杠/控制字符同一短路或链判含反斜杠回 null，
// 段规则在后照常；tools/download-link 1：
// cleanWorkspacePath 中 path（trim 后 string）与
// 长度/首斜杠/控制字符/段规则/保护树同一短路或
// 链判含反斜杠抛 invalid-args；tools/
// file-snapshots 1：validSnapshotRel79 中 rel
// （typeof 收窄 string）与首斜杠/控制字符同一短
// 路或链判含反斜杠回 false，段规则与保护头判定
// 在后照常；七处接收者皆字符串、恰一实参且为字
// 面量 "\\"、无实参求值副作用，周围短路与前后判
// 定原样保留，七面其余差异（各面路径规则链与抛
// 错/回值口径）不下沉本叶）。现收口本叶单本体，
// 七面各加一条边到本零 import 叶（六面
// ../runtime/ 跨目录、runtime/update 同目录 ./，
// 七面原皆已有 runtime 边），调用结构与七面导出
// 面零改。签名接收者首参 + 元组 rest 镜像 TS lib
// String.includes(searchString: string, position?:
// number): boolean 的一实参固定形（searchString
// 收窄为字面 "\\"、单签名无重载，同 D275/D276/
// D277/D283/D285/D289/D290/D291/D292/D293/D294/
// D295/D296/D297/D298/D299/D300/D301 字面形），
// 七处推断型与原成员调用全同（皆 boolean）。元
// 组 rest 展开传参逐字保留 argc 不可省：一实参到
// 达成员调用仍为一 argc；JS 侧多余实参原形透传
// 本体（第二实参即原成员调用的 position 位，同
// 原形口径）；被 patch 的
// String.prototype.includes 照常以成员调用语义
// 被调用（this 为接收者串本身、同原形）、同
// argc、同实参身份，返回值与同步抛错身份全同，
// 接收者 includes 属性每调用恰读一次同原形
// （import 后 patch、接收者自有属性照常生效，不
// 缓存；字面实参无求值副作用，属性读与实参求值
// 次序差不可观察，七处接收者皆普通变量/已收窄
// 属性串、属性读次数同原形）。口径逐字保留不借
// 去重收紧：由同一成员调用判是否含 "\\"（"\\"、
// "a\\b"、"a\\"、"\\\\" 回 true，""、"a/b"、
// 全角"a＼b"、"a∖b"、"a╲b" 皆回 false，仅
// ASCII 反斜杠 U+005C 命中，七面差异在调用点原
// 样保留、不下沉本叶）；不校验入参（除该成员调
// 用本身）。异形不并：.includes 其他字面/变量实
// 参形（同面 includes("..")、includes("/")、
// includes("\u0000") 等皆非本固定形）、
// startsWith("\\")/endsWith("\\") 形不并；全量残
// 留三面四处同形未入 stage 不在本批（runtime/
// dictation 1、sandbox/workspace 1、skills/
// auto-apply 2，合并全量时同叶可收）。唯一可见
// 差：同步抛错的 stack 串多一帧本叶（任何抽叶皆
// 然，消息首行与调用点帧仍在，七面无 stack 解析
// 依赖）；接收者非字符串的 JS 侧误用抛错消息中
// 变量名异（text 与原 name/pagePath/path/raw/
// rel），七处接收者恒为字符串、不可达。
// 选形登记（统计先行，loop346 基线 stage 419 ts
// 与全量 framework 780 ts 以 TS AST 复算，明细
// stats346.txt/scan346.txt，本轮取 D301 登记首选
// 一实参字面实例方法形，stage 非并行非叶七面七
// 处全收、全量十面十一处残留三面四处；并避开并
// 行面 agent-chat、hosted、i18n、capability 系、
// tools/team、server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// pages-app.js）：下一候选登记 indexOf("{") stage
// 三面四处（protocol/review-notes 1、tools/
// aux-video 2、tools/aux-video-parse 1，全量同
// 三面四处无残留，同本形元组 rest 可收，scan346
// 通用字面形扫描新核）；次选登记 startsWith(
// "/api/personal/") stage 两面两处含并行面 tools/
// personal 不取、startsWith("\\")/startsWith("#")
// stage 各两面两处含 capability 系不取、
// endsWith("\n") stage 三面五处含 capability 系
// 不取、endsWith("/") stage 六面八处含
// capability 系不取、includes("..") stage 七面
// 十一处含 capability 系不取。既有叶扩展登记不
// 取：Buffer.from 一实参 stage 非叶十一面十四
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
// new Set/Map 零实参，明细 stats346.txt）；sites
// JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300/D301 口径）。

export function includesBackslash(
  text: string,
  ...args: [searchString: "\\"]
): boolean {
  return text.includes(...args);
}
