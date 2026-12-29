// response-text 共享叶（D313 去重，统计先行核实）：
// 响应体文本读取零实参成员固定形 `EXPR.text()`
// 内联原在 stage 内非并行七面八处代码（access/
// connect 1：fetchImpl（typeof fetch）/models 的
// response、ok 后读体量长；access/http 2：
// postJson 的 fetchValue response 读体解析、
// postLines 的 response: Response 非 ok 时
// .catch(() => "") 读错误体；browser/remote 1：
// response: Response 的 .catch(() => "") 读体
// 解析 json；runtime/connector 1：res: Response
// 形参、typeof res.text === "function" 守卫后
// promiseRace([res.text(), timeout]) 有界读体；
// runtime/relay 1：res: Response 形参、无 reader
// 时回退读体量字节；tools/aux-fetch 1：
// fetchValue response 无 body 流时回退读 html；
// tools/mcp 1：response: Response 形参、无 body
// 时读体量字节；八处接收者逐处核型皆 Response、
// 恰零实参、返回 Promise<string> 八处同用，周围
// await/catch/promiseRace/量长/解析原样保留，不
// 下沉本叶）。现收口本叶单本体，七面各加一条边
// 到本零 import 叶（connector/relay 两面 runtime
// 同目录 ./、其余五面 ../runtime/ 跨目录，七面原
// 皆已有 runtime 边、http 两处共一条边），调用结
// 构与七面导出面零改。签名接收者首参 + 空元组
// rest 镜像 Response.text(): Promise<string> 的
// 零实参固定形（单签名无重载，同 D275/D283/
// D310/D311/D312 字面/零实参成员形），八处推断
// 型与原成员调用全同（皆 Promise<string>）。空元
// 组 rest 展开传参逐字保留 argc 不可省：零实参到
// 达成员调用仍为零 argc；JS 侧多余实参原形透传
// 本体（同原形口径）；被 patch 的
// Response.prototype.text 照常以成员调用语义被
// 调用（this 为接收者 Response 本身、同原形）、
// 同 argc、同实参身份，返回的 Promise 身份、
// resolve 值、reject 身份与同步抛错身份全同，接
// 收者 text 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；
// connector 处 typeof 守卫的先读原样保留、与本
// 叶内读合计两次同原形；零实参无求值副作用，属
// 性读与实参求值次序差不可观察，八处接收者表达
// 式求值次数同原形）。口径逐字保留不借去重收
// 紧：由同一成员调用消费响应体并回文本（体已消
// 费/已扰动时 reject、空体回空串、编码按响应头
// 同原形，七面差异在调用点原样保留、不下沉本
// 叶）；不校验入参（除该成员调用本身）。异形不
// 并：.json()/.arrayBuffer()/.blob() 等其他体读
// 取零实参成员形、Blob 等非 Response 接收者同
// 字面形不并本 Response 叶；全量另有九面十处同
// 字面形未入 stage（access/ollama-manage 1、
// access/openrouter-reconcile 1、kernel/router
// 1、plugins/host 2、runtime/dictation-cloud
// 1、tools/aux-search 1、tools/figma 1、tools/
// image-gen 1、tools/osint 1），留原面登记、收
// 口后全量残留恰此九面十处。唯一可见差：同步抛
// 错/reject 的 stack 串多一帧本叶（任何抽叶皆
// 然，消息首行与调用点帧仍在，七面无 stack 解析
// 依赖）；接收者非 Response 的 JS 侧误用抛错消
// 息中变量名异（response 与原 res/response
// 链），八处接收者恒为 Response、不可达。
// 选形登记（统计先行，loop356 基线 stage 430 ts
// 与全量 framework 791 ts 以 TS AST 复算，明细
// stats357.txt/scan357.txt，本轮按 D312 登记取
// 零实参成员首选 .text()、接收者逐处核为
// Response，stage 非并行七面八处全收、全量十六
// 面十八处残留未入 stage 九面十处；并避开并行面
// agent-chat、hosted、i18n、capability 系、
// tools/team、server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// pages-app.js）：下一候选登记——scan357 零实参
// 成员 CLEAN 余项 .getHours() stage 四面六处、
// .getMinutes() 四面五处（Date 接收者逐处核
// 型）、.shift() 五面六处（数组接收者逐处核）、
// .getReader()/.read() 各五面五处（流接收者逐
// 处核）；.abort() 六面十一处含 ?.abort() 可选
// 链异形不整形、.clear() 九面十五处接收者 Map/
// Set 混形须逐处核；次选与既有叶扩展登记不取同
// D312 口径（slice(0, 40)/toFixed(4)/toString
// ("hex") 含并行面、Buffer.from/Object.freeze/
// Promise.all/Date.parse 一实参、new
// TextDecoder 等）；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify
// 一实参、Math.floor、Date.now、Array.isArray、
// new Set/Map 零实参）；sites JS 未碰。
// 零 import（Response 原型成员）、不进
// runtime/index 公共面（同 D275/D283/D310/
// D311/D312 口径）。

export function responseText(response: Response, ...args: []): Promise<string> {
  return response.text(...args);
}
