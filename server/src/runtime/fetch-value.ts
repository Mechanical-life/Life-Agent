// fetch-value 共享叶（D264 去重，承 D263 登记
// 下一候选、统计先行取最高频未收口干净形）：
// 全局 fetch 二实参固定形内联原在 stage 内四面
// 七处代码（browser/remote 3：request 以模板
// 串拼 apiBase+path、fetchVersion 以去尾斜杠
// 后的 cdpHttpBase 拼 /json/version、
// releaseQuiet 以模板串拼 sessions 路径，三处
// 皆 await 后赋值/取 const、第二实参为方法/
// 头/signal 对象字面量；access/http 2：
// fetchTransport 的 postJson/postLines 各以
// url 与 POST 对象字面量在 withTimeout 回调内
// 直接 return/await 赋值；tools/aux-fetch 1：
// 重定向循环内以 current 与 manual/signal/头
// 对象字面量 await 取 const；tools/aux-video-
// parse 1：Bilibili 路由重定向循环内以 current
// 与 manual/signal/头对象字面量 await 取
// const；七处皆恰二实参、两实参各恰求值一次
// 且序不变、续接原样保留——await、赋值、
// return、回调体皆不改）。现收口本叶单本体，
// 四面各加一条边到本零 import 叶（皆
// ../runtime；四面原皆已有 runtime 边），调用
// 结构与四面导出面零改，签名元组 rest
// [input: string | URL | Request, init?:
// RequestInit] 与返回 Promise<Response> 逐字
// 镜像 @types/node 全局 fetch 声明，七处推断型
// 与原全局调用全同。元组 rest 展开传参逐字
// 保留 argc 不可省：二实参到达全局调用仍为
// 二 argc；JS 侧零/一/多余实参原形透传本体
// （本体按同一口径解释——零实参同原调用得
// 拒绝的 Promise、一实参同原调用、多余实参
// 本体忽略）；被 patch 的全局 fetch 照常以
// this 为 undefined（模块严格模式裸调用同原
// 形）、同 argc、同实参身份被调用，返回
// Promise 身份与同步抛错/拒绝原因全同，全局
// 绑定每调用恰读一次同原形（import 后 patch
// 照常生效）。
// 口径逐字保留不借去重收紧：请求发起由同一
// 全局调用做（input 串/URL/Request 身份原样、
// init 对象身份原样且其 getter 由本体按原序
// 读取、signal/redirect/headers/body 语义
// 全同、非法 URL/方法/头得同一拒绝、abort
// 原因身份透传）；不包裹、不缓存、不校验
// 入参、不预读 init（除该调用本身）。唯一
// 可见差：同步抛错或拒绝的 stack 串多一帧
// 本叶（任何抽叶皆然，消息首行与调用点帧仍
// 在，四面均无 stack 解析依赖）。
// 选形登记（统计先行，loop307 stage 371 ts 与
// 全量 framework 735 ts 以 TS AST 复算，明细
// stats308.txt，本轮取二实参全局形，stage 非
// 并行非叶四面七处全收；本形残留 stage 并行
// 面 server-main 二实参一处与一实参一处、全量
// 非并行非叶另九面十一处不在 stage 子集
// （access/probing 3、access/ollama-manage、
// access/vertex、plugins/market、protocol/
// push、runtime/entry、runtime/phone-client、
// tools/aux-search、tools/osint 各 1），登记
// 残留不并；并避开并行路大概率改动面
// server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、
// capability 系、pages-auth、agent-chat.js、
// i18n）：Buffer.from 一实参 stage 9/10 含
// buffer-from 既有叶本体（残留八面九处属既有
// 叶扩展非新建）、new Intl.DateTimeFormat
// 二实参 stage 3/5、Date.UTC 三实参 stage
// 1/5（单面）、new Array 一实参 stage 3/4、
// Math.max/min 一实参 stage 4/5 与 3/4 皆
// spread 形非固定实参，登记下一候选不碰；
// 更大形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify、
// Math.floor、Date.now、Array.isArray），
// 巨面形（Object.entries/keys、
// Number.isInteger/isFinite、Object.assign、
// new Set/Map 零实参等）非干净单批；sites
// JS 未碰。零 import（fetch 全局）、不进
// runtime/index 公共面（同 D263 口径）。

export function fetchValue(
  ...args: [input: string | URL | Request, init?: RequestInit]
): Promise<Response> {
  return fetch(...args);
}
