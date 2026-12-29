// new-url 共享叶（D249 去重）：相对 URL 解析构造
// new URL(INPUT, BASE) 二实参固定形内联原在 stage 内
// 八面十处代码，两子形同属相对解析投影：哑基址请求解析
// 七处（protocol/server 3：SSE/通用请求/viewer ws 三处
// req.url ?? "/" 对 "http://localhost"；runtime/relay 1：
// req.url ?? "/" 对 "http://relay.local"；runtime/
// channel 1：req.url ?? "/" 对 "http://channel.local"；
// runtime/runtime 1：req.path 对 "http://relay.local"；
// gateway/inbound 1：req.url ?? "/" 对 "http://inbound"
// 续接 .pathname）与重定向 location 解析三处（tools/
// aux-fetch 1：location 对 current 续接 .toString()；
// tools/aux-video-parse 1：同形；access/http 1：location
// 对 current.href，try/catch 转 AccessError 原样保留）；
// INPUT/BASE 十处皆 string、恰求值一次、求值顺序与续接
// （.pathname/.toString()/赋值）原样保留。现收口本叶单
// 本体，八面各加一条边到本零 import 叶（../runtime 五
// 条、runtime 内 ./ 三条，八面原皆已有 runtime 边），
// 调用结构与八面导出面零改，签名镜像 @types/node 构造
// 签名（input string | { toString: () => string }、base
// 可选 string | URL，承 D242 构造器叶口径），十处调用
// 的推断型与原构造表达式全同。元组 rest 展开传参逐字
// 保留 argc 不可省：二实参到达本体仍为二 argc；JS 侧
// 零/单/多余实参原形透传本体（本体按构造器语义解释，
// 同原构造表达式口径）；被 patch 的全局构造器照常以
// new、同 argc、同实参被调用，返回与抛错全同。本叶是
// 普通函数非构造器（调用点原为构造表达式、现为函数调
// 用，不可再 new 本叶，stage 内无此用法）。
// 口径逐字保留不借去重收紧：由同一全局构造器按
// WHATWG 相对解析建 URL（不包裹、不缓存、不校验——
// 除该构造本身）；规范化（点段消解、百分号编码、大小
// 写、缺省端口）、href/pathname/search/hash/hostname/
// origin 读法、searchParams、instanceof 关系、无效
// INPUT/BASE 抛同一 TypeError 全原样透传，每次调用新
// 建实例（哑基址与重定向基址由调用点决定，同原形）。
// 选形登记（统计先行，loop292 stage 338 ts 与全量
// framework 706 ts 复算，TS AST 代码口径，承 D248 登
// 记下一邻形，本轮取二实参固定形，stage 八面十处收
// 尽；全量二实参形十三面二十处，另五面十处在
// dispatch/external-agents 1、runtime/update-fetch 2、
// tools/capability55 4、tools/og-preview 1、tools/
// osint 2 不在 stage 子集，登记残留不并；并避开并行路
// 大概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、pages-auth、
// agent-chat.js、i18n、server-main）：二处以上候选皆
// 不干净——Math.log stage 二面二处、Math.sqrt 二面四
// 处、Date.UTC 二面十二处皆含 tools/personal（或
// capability 系）；new TypeError 单实参形十面三十一处
// 超干净单批；new RegExp 二实参形七面十二处含
// tools/builtins 与 tools/personal；clearTimeout 十面
// 二十二处、clearInterval 五面九处定时器句柄型异质；
// decodeURIComponent 七面八十九处集中 protocol/server
// 单面八十三处超干净单批；new Intl.DateTimeFormat 三
// 面十四处含 tools/personal 十一处。邻形登记不取
// （.codePointAt(0) 二面二处 skills/reference-files
// 与 analysis/chart 承 D247 登记仍留下一邻形，方法形
// 非构造器；Object.hasOwn 一面一处 packages/store，
// 承 D201 has-own 异形登记不并；process.cwd() 二面二
// 处 access/compat 与 kernel/loop/emotion 登记备选）。
// 异形不并：单实参构造形 stage 三十面四十七处超干净
// 单批不碰（含 runtime/url-host 叶本体一处）；
// URLSearchParams 构造已由 D242 叶承接、url-host 投影
// 已由 D140 叶承接，皆异投影不碰。零 import（URL 全
// 局）、不进 runtime/index 公共面（同 D248 口径）。

export function newURL(
  ...args: [
    input: string | { toString: () => string },
    base?: string | URL,
  ]
): URL {
  return new URL(...args);
}
