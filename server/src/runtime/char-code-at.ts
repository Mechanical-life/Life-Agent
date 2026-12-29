// char-code-at 共享叶（D273 去重，承 D272 登记下一候选、
// 统计先行核实）：字符串首码元固定形 `ch.charCodeAt(0)`
// 内联原在 stage 内非并行非叶三面四处代码（analysis/
// office 2：evalFormula40 的 colOf 与 buildXlsx 的
// numericOf 中皆 `ch.charCodeAt(0) - 64` 列字母折算；
// skills/doc 1：decodeBlobsForScan 中
// `(c) => c.charCodeAt(0)` 二进制串逐字取码；tools/mcp 1：
// coerce106 数字串清洗中
// `String(ch.charCodeAt(0) - 0xff10)` 全角数字折算；四处
// 接收者皆单字符/单码元串（for-of 迭代、atob 解码串逐字
// 回调、正则单字替换回调）、恰一实参且为字面量 0、无实参
// 求值副作用，续接 - 64 / 回调返回 / - 0xff10 与周围算术
// 原样保留）。现收口本叶单本体，三面各加一条边到本零
// import 叶（皆 ../runtime；三面原皆已有 runtime 边），
// 调用结构与三面导出面零改。签名接收者首参 + 元组 rest
// 逐字镜像 TS lib String.charCodeAt(index: number): number
// （单签名无重载），四处推断型与原成员调用全同（皆
// number）。元组 rest 展开传参逐字保留 argc 不可省：一
// 实参到达成员调用仍为一 argc；JS 侧零/多余实参原形透传
// 本体（零实参 index 缺省按 0、多余被本体忽略，同原成员
// 调用口径）；被 patch 的 String.prototype.charCodeAt 照常
// 以成员调用语义被调用（this 为接收者串本身、同原形）、
// 同 argc、同实参身份，返回值与同步抛错身份全同，接收者
// charCodeAt 属性每调用恰读一次同原形（import 后 patch、
// 接收者自有属性照常生效，不缓存）。口径逐字保留不借去重
// 收紧：由同一成员调用取 UTF-16 码元（星平面代理对只回
// 首代理码元、孤代理回其码元值、空串/越界回 NaN、index
// 经 ToIntegerOrInfinity 强制转换照原样，与 codePointAt
// 的全码点/undefined 口径不同、不互换）；不校验入参（除
// 该成员调用本身）。唯一可见差：同步抛错的 stack 串多一
// 帧本叶（任何抽叶皆然，消息首行与调用点帧仍在，三面无
// stack 解析依赖）；接收者非字符串的 JS 侧误用抛错消息中
// 变量名异（text 与原 ch/c），四处接收者恒为字符串、不可
// 达。
// 选形登记（统计先行，loop316 stage 386 ts 与全量
// framework 750 ts 以 TS AST 复算，明细 stats317.txt 与
// 扩面 stats317b.txt，本轮取字面量零实参实例方法形，
// stage 非并行非叶三面四处全收；并避开并行路大概率改动面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、pages-auth、
// agent-chat.js、i18n、golden 系）：stage 并行面
// tools/personal 同式一处留原面；未入 stage 面同式内联
// 非并行三面七处（analysis/table 3、tools/media 3、
// protocol/http-body 1）与 capability 系七处留原面登记，
// 变量实参形 stage 三面四处（tools/aux-fetch 2、
// tools/peer-fetch、tools/types，皆 length-1 尾字形）非本
// 固定形；代码外注释提及 stage 一处（code-point-at 叶头
// 注）不计、不改。下一候选登记 .at(-1) 代码 stage 非并行
// 两面两处（access/compat、kernel/loop/agent-loop，接收
// 者数组形须另核）、TextDecoder .decode() stage 两面两处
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
// （同 D272 口径）。

export function charCodeAt(text: string, ...args: [index: number]): number {
  return text.charCodeAt(...args);
}
