// pretty-json 共享叶（D197 去重）：两空格缩进 JSON 序列化
// JSON.stringify(EXPR, null, 2) 内联原在 stage 内十一面
// 十五处各一份（runtime/eco 2、runtime/persist-guard 2、
// runtime/bot-profiles 1、tools/aux-archive 1、tools/
// aux-video-parse 1、tools/aux-video 1、kernel/loop/
// prompt-versions 1、protocol/briefing 1、protocol/
// review-notes 1、gateway/platform 1、packages/
// agent-package 3；操作数皆恰求值一次（局部 card/value/
// payload/snapshot/info/file/manifest/signature、对象
// 字面量两处、调用 snapshot() 与 Object.fromEntries
// (this.map)），续接形 +"\n" 与模板尾换行原样保留）。
// 现收口本叶单本体，十一面各加一条边到本零 import 叶，
// 调用结构与十一面导出面零改。口径逐字保留不借去重
// 收紧：null replacer、两空格缩进，叶本体不加尾换行；
// 顶层 undefined/函数/Symbol 运行时回 undefined（类型
// 面仍 string，同 JSON.stringify 原签名口径），BigInt
// 与循环引用抛 TypeError，toJSON 照常生效，NaN 与
// ±Infinity 回 null，undefined/函数/Symbol 属性丢弃、
// 数组空洞与 undefined 回 null，键序照插入序。异形
// 不并：紧凑形 JSON.stringify(EXPR)、一空格缩进形
// （未入 stage）、replacer 与 stableStringify 形、
// 未入 stage 面同式内联二十四处（含 skills/
// official-pack-files 生成代码字符串字面量内两处），
// 留原面登记。零 import、不进 runtime/index 公共面
// （同 D196 口径）。

export function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
