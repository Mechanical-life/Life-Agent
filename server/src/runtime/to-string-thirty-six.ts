// to-string-thirty-six 共享叶（D309 去重，统计先行
// 核实）：数字转三十六进制串一实参字面固定形
// `EXPR.toString(36)` 内联原在 stage 内非并行非叶
// 六面十六处代码（kernel/event-log 1：meta 临时名
// mathRandom() 转三十六进制再 slice(2, 10) 照常；
// protocol/server 10：两处会话 id 生成各四处
// （hosted/普通两分支皆 Date.now() 与 mathRandom()
// 各一、后者再 slice(2, 8)，前缀与回落判定照常）
// 加交接草稿 id 两处（Date.now() 与 ++handoffSeq
// 各一）；runtime/runtime 1：runId 回落
// `run-${Date.now() 转三十六进制}`、显式 runId
// 优先照常；runtime/volunteer 2：志愿者端点 id
// mathRandom() 转三十六进制再 slice(2, 10) 拼
// Date.now() 转三十六进制、vep_ 前缀照常；tools/
// aux-archive 1：落盘临时名 Date.now() 转三十六
// 进制、pid 段照常；tools/file-snapshots 1：快照
// id Date.now() 转三十六进制拼 randomUUID 前八
// 位照常；十六处接收者皆 number（Date.now() 九
// 处、mathRandom() 六处——D219 叶签名 (): number、
// ++handoffSeq 一处——let handoffSeq = 0 自增）、
// 恰一实参且为字面量 36、无实参求值副作用，周围
// 模板串/拼接/slice/判定原样保留，六面其余差异
// 不下沉本叶）。现收口本叶单本体，六面各加一条边
// 到本零 import 叶（event-log/server/aux-archive/
// file-snapshots 为 ../runtime/ 跨目录、runtime/
// volunteer 为 ./ 同目录，六面原皆已有 runtime
// 边、server 十处与 volunteer 两处各共一条边），
// 调用结构与六面导出面零改。签名接收者首参 + 元组
// rest 镜像 TS lib Number.toString(radix?: number):
// string 的一实参固定形（radix 收窄为字面 36、单
// 签名无重载，同 D275/D276/D277/D283/D285/D289/
// D290/D291/D292/D293/D294/D295/D296/D297/D298/
// D299/D300/D301/D302/D303/D304/D305/D306/D307/
// D308 字面形），十六处推断型与原成员调用全同
// （皆 string）。元组 rest 展开传参逐字保留 argc
// 不可省：一实参到达成员调用仍为一 argc；JS 侧多
// 余实参原形透传本体（第二实参同原形口径）；被
// patch 的 Number.prototype.toString 照常以成员
// 调用语义被调用（this 为接收者数字本身、同原
// 形）、同 argc、同实参身份，返回值与同步抛错身
// 份全同，接收者 toString 属性每调用恰读一次同原
// 形（import 后 patch、接收者自有属性照常生效，
// 不缓存；字面实参无求值副作用，属性读与实参求
// 值次序差不可观察，十六处接收者表达式求值次数
// 同原形——含 ++handoffSeq 恰自增一次）。口径逐
// 字保留不借去重收紧：由同一成员调用按三十六进
// 制（0-9a-z）转串（0 回 "0"、整数/时间戳回小写
// 字母数字串、[0,1) 随机数回 "0." 起头串再由调用
// 点 slice 取后缀、负数带 "-"、NaN/Infinity 回
// "NaN"/"Infinity" 同原形，六面差异在调用点原样
// 保留、不下沉本叶）；不校验入参（除该成员调用本
// 身）。异形不并：.toString 其他字面/变量实参形
// （toString("hex")/toString("base64") 等 Buffer
// 形、toString() 零实参形皆非本固定形）、字符串/
// 数组/BigInt 接收者同字面形不并本数字叶；全量另
// 有四面五处同字面形未入 stage（runtime/goals 1：
// Date.now()、runtime/training-upload 1：
// this.now()、kernel/loop/edit 1：Math.random()、
// protocol/trust 2：this.now() 两处），留原面登
// 记、收口后全量残留恰此四面五处。唯一可见差：
// 同步抛错的 stack 串多一帧本叶（任何抽叶皆然，
// 消息首行与调用点帧仍在，六面无 stack 解析依
// 赖）；接收者非数字的 JS 侧误用抛错消息中变量名
// 异（value 与原 Date.now()/mathRandom() 等链），
// 十六处接收者恒为数字、不可达。
// 选形登记（统计先行，loop352 基线 stage 426 ts
// 与全量 framework 787 ts 以 TS AST 复算，明细
// stats353.txt/scan353.txt，本轮取 D308 登记首选
// 一实参字面实例方法形、接收者逐处核为 number，
// stage 非并行非叶六面十六处全收、全量十面二十
// 一处残留未入 stage 四面五处；并避开并行面
// agent-chat、hosted、i18n、capability 系、
// tools/team、server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// pages-app.js）：下一候选登记 toFixed(1) 一实参
// 字面形 stage 三面十七处（analysis/chart 14、
// protocol/server 2、tools/aux-video-parse 1，
// scan353 通用字面形扫描复核 CLEAN，接收者型待
// 逐处核、analysis/chart 十四处须逐处核）；次选
// 登记 slice(0, 40) stage 十一面十九处含并行面
// （tools/capability55 两处），不取。既有叶扩展
// 登记不取（同 D308 登记口径）：Buffer.from/
// Object.freeze/Promise.all/Date.parse 一实参、
// new TextDecoder 一/零实参等；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray、new Set/Map 零实参）；sites JS
// 未碰。
// 零 import（Number 原型成员）、不进
// runtime/index 公共面（同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300/D301/D302/D303/D304/D305/
// D306/D307/D308 口径）。

export function toStringThirtySix(
  value: number,
  ...args: [radix: 36]
): string {
  return value.toString(...args);
}
