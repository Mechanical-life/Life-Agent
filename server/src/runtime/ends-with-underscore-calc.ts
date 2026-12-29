// ends-with-underscore-calc 共享叶（D293 去重，统计先
// 行核实）：字符串以 "_calc" 结尾判定一实参字面固定形
// `EXPR.endsWith("_calc")` 内联原在 stage 内非并行非叶
// 两面两处代码（kernel/loop/calc-intent 1：
// calcSearchBoost299 首行 `!toolName.endsWith("_calc")`
// 判非 calc 族工具名直接回 0 分、不进路由表查询，
// toolName 为 string 形参；tools/arg-repair 1：
// repairToolArgs 中 SEMANTIC_TOOLS.has(def.name) 之后
// 同一短路或链末位 `def.name.endsWith("_calc")` 判
// calc 族工具进语义修复作用域，def.name 为 ToolDef
// 的 string 字段；两处接收者皆字符串、恰一实参且为字
// 面量 "_calc"、无实参求值副作用，周围短路/分支与后
// 续判定原样保留）。现收口本叶单本体，两面各加一条边
// 到本零 import 叶（calc-intent 为 ../../runtime/ 跨目
// 录、arg-repair 为 ../runtime/ 跨目录；arg-repair 原
// 已有 runtime 边，calc-intent 原零 import、其头注释
// 「纯函数零依赖」随之改注仅依赖本零 import 叶），调
// 用结构与两面导出面零改。签名接收者首参 + 元组 rest
// 镜像 TS lib
// String.endsWith(searchString: string, endPosition?:
// number): boolean 的一实参固定形（searchString 收窄
// 为字面 "_calc"，单签名无重载，同 D277/D283/D285/
// D289/D290/D291/D292 形），两处推断型与原成员调用全
// 同（皆 boolean）。元组 rest 展开传参逐字保留 argc 不
// 可省：一实参到达成员调用仍为一 argc；JS 侧多余实参
// 原形透传本体（第二实参即原成员调用的 endPosition
// 位，同原形口径）；被 patch 的
// String.prototype.endsWith 照常以成员调用语义被调用
// （this 为接收者串本身、同原形）、同 argc、同实参身
// 份，返回值与同步抛错身份全同，接收者 endsWith 属性
// 每调用恰读一次同原形（import 后 patch、接收者自有
// 属性照常生效，不缓存；字面实参无求值副作用，属性读
// 与实参求值次序差不可观察，两处接收者皆普通变量/字
// 段读）。口径逐字保留不借去重收紧：由同一成员调用判
// 串是否恰以 "_calc" 结尾（"_calc" 与 "math_calc" 回
// true，"calc"、"math_CALC" 大小写敏感、"math_calc "
// 尾空格、"math_calcx"、"" 皆回 false，两面其余判定
// 在调用点原样保留、不下沉本叶）；不校验入参（除该成
// 员调用本身）。异形不并：.endsWith 其他字面/变量实参
// 形（同面 SEMANTIC_TOOLS.has、路由表 *_calc 字面行
// 等皆非本固定形）不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何抽
// 叶皆然，消息首行与调用点帧仍在，两面无 stack 解析
// 依赖）；接收者非字符串的 JS 侧误用抛错消息中变量名
// 异（text 与原 toolName/def.name），两处接收者恒为
// 字符串、不可达。
// 选形登记（统计先行，loop337 基线 stage 410 ts 与全
// 量 framework 771 ts 以 TS AST 复算，明细
// stats337.txt，本轮取 D292 登记首选一实参字面实例方
// 法形，stage 非并行非叶两面两处全收、全量亦两面两处
// 残留零；并避开并行面 server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// capability 系、tools/team、agent-chat.js、
// pages-app.js）：下一候选登记 startsWith("utm_")
// stage 两面两处（runtime/social-research、tools/
// aux-fetch，全量亦两面两处残留零，同本形元组 rest 可
// 收）；次选登记 includes("credential") 与
// startsWith(".env.") 各 stage 两面两处（同
// packages/agent-package、runtime/eco，全量各两面两
// 处）、includes("://") stage 两面两处（kernel/
// egress、plugins/manifest，全量四面四处残留
// access/domain-allowlist、tools/aux-platforms），
// startsWith("/api/personal/") stage 两面两处含并行面
// tools/personal 不取、startsWith("\\")/startsWith("#")
// stage 各两面两处含 capability 系不取。既有叶扩展登
// 记不取：Buffer.from 一实参 stage 非叶十一面十四处、
// Object.freeze 一实参非叶两面八处含并行面
// tools/team、Promise.all 一实参非叶仅并行面
// tools/team 三处、Date.parse 一实参非叶四面六处
// （kernel/loop/golden308、tools/aux-fetch、tools/
// capability55、tools/evidence311）、new TextDecoder
// 一实参非叶两面七处含 capability 系、new
// TextDecoder 零实参 stage 零处全量三面三处未入
// stage；更大形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify 一实参、Math.floor、
// Date.now、Array.isArray、new Set/Map 零实参，明细
// stats337.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进 runtime/index
// 公共面（同 D277/D283/D285/D289/D290/D291/D292 口
// 径）。

export function endsWithUnderscoreCalc(
  text: string,
  ...args: [searchString: "_calc"]
): boolean {
  return text.endsWith(...args);
}
