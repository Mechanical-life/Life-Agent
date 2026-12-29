// now-iso 共享叶（D129 去重）：当前时刻 ISO 串原在 runtime/eco、
// runtime/eco-growth、runtime/volunteer 三处各一份私有副本，
// 三体逐字全等 `new Date().toISOString()`（D128 登记候选）。
// 现收口本叶单本体，三面 import 回原名 nowIso，全部调用点
// 零改、三面导出面零变。口径逐字保留不借去重收紧：每次调用
// 现取系统时钟、UTC ISO 8601 毫秒形（YYYY-MM-DDTHH:mm:ss.sssZ）、
// 不缓存、不注入、不格式化本地时区。D189 再收 stage 内
// 四面七处同式内联（gateway/platform 4、tools/aux-archive
// 1、tools/aux-fetch 1（slice 续接形，零参调用回同一串、
// .slice(0, 10) 原样续接）、tools/aux-video 1），四面各加
// 一条边到本零 import 叶，调用结构与四面导出面零改；
// 异形不并：vision-evidence 注入形（deps.nowIso ?? 缺省，
// 装配可换时钟）、tools/image-gen replace 续接形（未入
// stage 面）、day-key 本地日历日键。零 import、不进
// runtime/index 公共面
// （同 D114/D121/D122/D123 口径）。

export function nowIso(): string {
  return new Date().toISOString();
}
