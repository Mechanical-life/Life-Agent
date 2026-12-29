// code-point-at 共享叶（D272 去重，承 D271 登记下一候选、
// 统计先行核实）：字符串首码点固定形 `ch.codePointAt(0)`
// 内联原在 stage 内非并行非叶三面三处代码（kernel/loop/
// tool-weak305 1：utf8Bytes305 中 `ch.codePointAt(0) ?? 0`；
// skills/reference-files 1：looksBinary 中同式；analysis/
// chart 1：textWidth 中同式；三处 ch 皆 for-of 字符串迭代的
// 单码点串、恰一实参且为字面量 0、无实参求值副作用，续接
// ?? 0 与周围比较/算术原样保留）。现收口本叶单本体，三面
// 各加一条边到本零 import 叶（tool-weak305 ../../runtime、
// reference-files 与 chart ../runtime；后两面原皆已有
// runtime 边，tool-weak305 头注「只依赖 tool-desc304」同批
// 更正），调用结构与三面导出面零改。签名接收者首参 + 元组
// rest 逐字镜像 TS lib String.codePointAt(pos: number):
// number | undefined（单签名无重载），三处推断型与原成员
// 调用全同（皆 number | undefined，?? 0 后 number）。元组
// rest 展开传参逐字保留 argc 不可省：一实参到达成员调用仍
// 为一 argc；JS 侧零/多余实参原形透传本体（零实参 pos
// 缺省按 0、多余被本体忽略，同原成员调用口径）；被 patch
// 的 String.prototype.codePointAt 照常以成员调用语义被调用
// （this 为接收者串本身、同原形）、同 argc、同实参身份，
// 返回值与同步抛错身份全同，接收者 codePointAt 属性每调用
// 恰读一次同原形（import 后 patch、接收者自有属性照常
// 生效，不缓存）。口径逐字保留不借去重收紧：由同一成员
// 调用取码点（星平面代理对回全码点、孤代理回其码元值、
// 空串/越界回 undefined、pos 经 ToIntegerOrInfinity 强制
// 转换照原样）；不校验入参（除该成员调用本身）。唯一可见
// 差：同步抛错的 stack 串多一帧本叶（任何抽叶皆然，消息
// 首行与调用点帧仍在，三面无 stack 解析依赖）；接收者非
// 字符串的 JS 侧误用抛错消息中变量名异（text 与原 ch），
// 三面 ch 恒为字符串、不可达。
// 选形登记（统计先行，loop315 stage 385 ts 与全量
// framework 749 ts 以 TS AST 复算，明细 stats316.txt 与
// 扩面 stats316b.txt，本轮取字面量零实参实例方法形，
// stage 非并行非叶三面三处全收；并避开并行路大概率改动面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、pages-auth、
// agent-chat.js、i18n、golden 系）：未入 stage 面同式内联
// 三处（access/token-estimate、access/wire-names、
// runtime/voice-catalog，皆 `ch.codePointAt(0)!` 非空断言
// 形）与 capability 系 tools/capability59 一处留原面登记，
// 变量实参形 tools/capability62 两处非本固定形；代码外
// 注释提及八处（历轮叶头注）不计、不改。下一候选登记
// .charCodeAt(0) 代码 stage 非并行三面四处（analysis/
// office 2、skills/doc 1、tools/mcp 1，另并行面一处、
// 全量非并行六面十一处）、.at(-1) stage 两面两处
// （access/compat、kernel/loop/agent-loop，接收者数组形
// 须另核）、TextDecoder .decode() stage 两面两处
// （access/http、tools/aux-fetch，接收者解码器形须另核）；
// Buffer.from 一实参 stage 9/10 含 buffer-from 既有叶本体
// spread（残留八面九处属既有叶扩展非新建）、Math.max/min
// 一实参皆全 spread 形非固定实参、Object.freeze 一实参
// 残留 defaults307 四处属既有叶扩展、new Date 一实参含两
// 既有叶本体 spread、Date.parse 一实参残留 evidence311
// 一处属既有叶扩展、Reflect.apply 三实参单面两处非多面，
// 皆登记不取；更大形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify 一实参、Math.floor、
// Date.now、Array.isArray），巨面形（Object.entries/keys、
// Number.isInteger/isFinite、new Set/Map 零实参等）非干净
// 单批；sites JS 未碰。
// 零 import（String 原型成员）、不进 runtime/index 公共面
// （同 D271 口径）。

export function codePointAt(text: string, ...args: [pos: number]): number | undefined {
  return text.codePointAt(...args);
}
