// ends-with-dot 共享叶（D301 去重，统计先行
// 核实）：字符串以点号结尾判定一实参字面固定形
// `EXPR.endsWith(".")` 内联原在 stage 内非并行非
// 叶五面六处代码（kernel/egress 2：
// normalizeEgressHost 中 host（string，URL
// hostname 小写化）判 FQDN 尾点后 slice(0,-1) 去
// 一点、空 host 与端口拼接判定在后照常且整段在
// try 内、抛错回 "(invalid-url)" 照常；
// isLoopbackEgressHost 中 bare（string，trim 小
// 写并剥括号/端口后）判尾点去一点，localhost/
// .localhost/::1/127 段判定在后照常，只去一点
// 不连剥；kernel/event-log 1：assertSessionId
// 短路或链中 sessionId（string）判尾点则抛
// TypeError，typeof/长度/段正则在前、保留名判定
// 在后照常；kernel/events 1：
// validateEventShapeInner 同形短路或链中
// record.sessionId（typeof 判定后收窄 string）
// 判尾点则记 sessionId issue，长度/正则在前、
// 保留名在后照常，外层 getter/Proxy 抛错捕获照
// 常；skills/reference-files 1：
// normalizeReferencePath 逐段校验中 seg
// （string）与尾空格判定同一短路或链判尾点抛
// errRefName，dotfile 段判定在前、段正则在后照
// 常；tools/github-pr 1：validBranch81 中 ref
// （string）与 ".lock" 判定同一短路或链判尾点
// 则整支无效回 false，前后 ".."/"@{"/"//"、首
// 尾斜杠、首连字符、组件点开头与冒号跨仓递归
// 照常；六处接收者皆字符串、恰一实参且为字面
// 量 "."、无实参求值副作用，周围短路与前后判
// 定原样保留，五面其余差异（egress 的去点后续
// 与回环规则、event-log/events 的 sessionId 规
// 则链、reference-files 的分段抛错码、github-
// pr 的分支规则链）不下沉本叶）。现收口本叶单
// 本体，五面各加一条边到本零 import 叶（五面皆
// ../runtime/ 跨目录、原皆已有 runtime 边，
// egress 两处共一条边），调用结构与五面导出面
// 零改。签名接收者首参 + 元组 rest 镜像 TS lib
// String.endsWith(searchString: string,
// endPosition?: number): boolean 的一实参固定
// 形（searchString 收窄为字面 "."、单签名无重
// 载，同 D275/D276/D277/D283/D285/D289/D290/
// D291/D292/D293/D294/D295/D296/D297/D298/D299/
// D300 字面形），六处推断型与原成员调用全同
// （皆 boolean）。元组 rest 展开传参逐字保留
// argc 不可省：一实参到达成员调用仍为一 argc；
// JS 侧多余实参原形透传本体（第二实参即原成员
// 调用的 endPosition 位，同原形口径）；被 patch
// 的 String.prototype.endsWith 照常以成员调用
// 语义被调用（this 为接收者串本身、同原形）、
// 同 argc、同实参身份，返回值与同步抛错身份全
// 同，接收者 endsWith 属性每调用恰读一次同原
// 形（import 后 patch、接收者自有属性照常生
// 效，不缓存；字面实参无求值副作用，属性读与
// 实参求值次序差不可观察，六处接收者皆普通变
// 量/已收窄属性串、属性读次数同原形）。口径逐
// 字保留不借去重收紧：由同一成员调用判末字符
// 是否为 "."（"."、"a."、".."、"example.com."
// 回 true，""、".a"、"a. "、全角"a．"、"a…"
// 皆回 false，仅 ASCII 点号 U+002E 命中，五面
// 差异在调用点原样保留、不下沉本叶）；不校验入
// 参（除该成员调用本身）。异形不并：.endsWith
// 其他字面/变量实参形（同面 endsWith("/")、
// endsWith(".lock")、endsWith(" ")、
// endsWith(".localhost") 等皆非本固定形）、
// startsWith(".")/includes(".") 形不并；全量残
// 留两面四处同形未入 stage 不在本批（access/
// domain-allowlist 3、tools/registry 1，合并全
// 量时同叶可收）。唯一可见差：同步抛错的 stack
// 串多一帧本叶（任何抽叶皆然，消息首行与调用
// 点帧仍在，五面无 stack 解析依赖；egress
// normalizeEgressHost 的 try 捕获与 events 外层
// 捕获照常吞同一抛错）；接收者非字符串的 JS
// 侧误用抛错消息中变量名异（text 与原 host/
// bare/sessionId/seg/ref），六处接收者恒为字
// 符串、不可达。
// 选形登记（统计先行，loop345 基线 stage 418 ts
// 与全量 framework 779 ts 以 TS AST 复算，明细
// stats345.txt，本轮取 D300 登记首选一实参字面
// 实例方法形，stage 非并行非叶五面六处全收、
// 全量七面十处残留两面四处；并避开并行面
// agent-chat、hosted、i18n、capability 系、
// tools/team、server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// pages-app.js）：下一候选登记 includes("\\")
// stage 七面七处（packages/agent-package、
// plugins/manifest、runtime/update、skills/
// reference-files、tools/aux-archive、tools/
// download-link、tools/file-snapshots，全量十面
// 十一处残留 runtime/dictation、sandbox/
// workspace、skills/auto-apply 2，同本形元组
// rest 可收）；次选登记 startsWith(
// "/api/personal/") stage 两面两处含并行面
// tools/personal 不取、startsWith("\\")/
// startsWith("#") stage 各两面两处含 capability
// 系不取、endsWith("\n") stage 三面五处含
// capability 系不取、endsWith("/") stage 六面
// 八处含 capability 系不取。既有叶扩展登记不
// 取：Buffer.from 一实参 stage 非叶十一面十四
// 处、Object.freeze 一实参非叶两面八处含并行
// 面 tools/team、Promise.all 一实参非叶仅并行
// 面 tools/team 三处、Date.parse 一实参非叶四
// 面六处（kernel/loop/golden308、tools/aux-
// fetch、tools/capability55、tools/
// evidence311）、new TextDecoder 一实参非叶两
// 面七处含 capability 系、new TextDecoder 零
// 实参 stage 零处全量三面三处未入 stage；更大
// 形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify 一实参、
// Math.floor、Date.now、Array.isArray、new
// Set/Map 零实参，明细 stats345.txt）；sites
// JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300 口径）。

export function endsWithDot(
  text: string,
  ...args: [searchString: "."]
): boolean {
  return text.endsWith(...args);
}
