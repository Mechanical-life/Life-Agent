// encode-uri-component 共享叶（D212 去重）：URI 组件百分号编码
// encodeURIComponent(EXPR) 内联原在 stage 内六面八处各一份
// （tools/aux-video-parse 2、tools/github-pr 2、
// runtime/connector 1、tools/shop 1、browser/remote 1、
// protocol/server 1；EXPR 含局部/形参 bvid/query/id、
// 成员读 this.desktop.deviceId / input.owner / input.repo /
// found.name，八处皆单实参、无零实参/多实参形，新旧两形
// EXPR 恰求值一次、encodeURIComponent 全局恰读一次、皆为
// this 为 undefined 的普通调用，续接皆模板字面量插值
// （查询串 / URL 路径段 / Content-Disposition filename*）
// 原样保留）。现收口本叶单本体，六面各加一条边到本零
// import 叶（./ 1、../runtime 5），调用结构与六面导出面
// 零改，签名 (uriComponent: string): string，与原 lib 型
// 一致。口径逐字保留不借去重收紧：由同一调用做百分号
// 编码（未保留集 A-Za-z0-9 - _ . ! ~ * ' ( ) 原样、其余
// 码点 UTF-8 百分号编码大写十六进制、空格得 %20 永不 +、
// 非字符串经 ToString 强制转换、孤代理抛 URIError、
// toString/Symbol.toPrimitive 照原样被 ToString 调用、
// Symbol 抛 TypeError、BigInt 转字符串）；不校验入参
// （除该调用本身）。
// 异形不并：decodeURIComponent 逆形（stage 七面八十九处 /
// 全量树十三面一百二十八处，方向相反）；encodeURI( 整
// URI 形（stage/全量树皆零处）；未入 stage 面同式内联
// 三十六处（十四面：runtime/phone-client 7、
// tools/aux-social 6、plugins/market 4、tools/tasks 3、
// access/session 3、tools/aux-search 2、access/gemini 2、
// access/instances 2、plugins/host 2、tools/capability49 1、
// tools/capability61 1、tools/osint 1、protocol/faces 1、
// protocol/push 1），留原面登记；sites JS 二百三十六处
// 七文件，未碰 sites。
// 零 import（encodeURIComponent 全局）、不进 runtime/index
// 公共面（同 D211 口径）。

export function encodeUriComponent(uriComponent: string): string {
  return encodeURIComponent(uriComponent);
}
