// json-stringify 共享叶（D270 去重，承 D269 登记下一
// 候选、统计先行核实）：三实参固定形
// `JSON.stringify(value, replacer, space)` 内联原在
// stage 内非并行非叶两面两处代码（kernel/loop/
// checkpoints 1：persistRegistry 注册表落盘
// JSON.stringify({ version: 1, records }, null, 1)
// 一空格缩进、返回值作 writeFileSync 第二实参；
// skills/trigger-eval 1：evalQueriesFile 序列化
// JSON.stringify(queries.map(...), null, 2) 两空格
// 缩进、返回值作返回对象 content 字段；两处皆恰三
// 实参、无 spread 实参、replacer 皆字面量 null、
// space 皆数字字面量（1 与 2 两异缩进形故不并
// pretty-json 两空格专用叶）、实参皆恰求值一次且
// 求值序不变——value 表达式（对象字面量 / map
// 调用）先、null 与缩进字面量后，续接原样保留）。
// 现收口本叶单本体，两面各加一条边到本零 import
// 叶（checkpoints ../../runtime、trigger-eval
// ../runtime；两面原皆已有 runtime 边），调用结构
// 与导出面零改，重载签名元组 rest 逐字镜像 TS lib
// JSON.stringify 两重载（replacer 函数形与
// (number|string)[]|null 形、space?: string|number、
// 返回 string；实现签名 replacer 取 any 仅供本体
// 透传、对外不可见，初版联合型实现被全量 tsc 抓
// TS2769/TS2556 后改此形），两处推断型与原成员
// 调用全同（皆 null replacer + number space 走第
// 二重载、返回 string）。元组 rest 展开传参逐字
// 保留 argc 不可省：三实参到达成员调用仍为三
// argc；JS 侧零/一/二/多余实参原形透传本体（本体按
// JSON.stringify 语义解释——零实参回 undefined、
// 一实参紧凑形、
// 二实参 replacer 生效无缩进、多余实参忽略，同原
// 成员调用口径）；被 patch 的 JSON.stringify 照常
// 以成员调用语义被调用（this 为 JSON 全局、同原
// 形）、同 argc、同实参身份，返回字符串身份与同步
// 抛错全同，JSON 全局绑定与其 stringify 属性每调
// 用恰读一次同原形（import 后 patch 照常生效）。
// 口径逐字保留不借去重收紧：序列化由同一成员调用
// 做（toJSON 照常生效且 key 入参同原形、replacer
// 函数 this 绑定与调用序同原形、replacer 数组白名
// 单同原形、space 数字截断/字符串截十/其余忽略同
// 原形、顶层 undefined/函数/Symbol 回 undefined
// （类型面仍 string，同 lib 签名口径）、BigInt 与
// 循环引用抛 TypeError 且消息同原形、NaN 与
// ±Infinity 回 null、undefined/函数/Symbol 属性
// 丢弃、数组空洞与 undefined 回 null、键序照插入
// 序、getter 照原样被调用且抛错身份透传）；不包
// 裹、不缓存、不校验入参、不预读实参（除该成员调
// 用本身）。唯一可见差：同步抛错的 stack 串多一帧
// 本叶（任何抽叶皆然，消息首行与调用点帧仍在，
// 两面无 stack 解析依赖）。
// 选形登记（统计先行，loop313 stage 383 ts 与全量
// framework 747 ts 以 TS AST 复算，明细
// stats314.txt，本轮取三实参成员形，stage 非并行
// 非叶两面两处全收；本形残留 stage pretty-json
// 既有叶本体 1（D197 两空格专用叶，本体不改道）
// 与并行面共 5 面 6 处中 4 处、全量非 stage 子集
// 另 protocol/push 2、runtime/evals 2、access/
// instances 1、access/provider-config 1、access/
// vault 1、kernel/inbox 1、kernel/loop/answer-
// cache 1、kernel/loop/benchmark 1、memory/service
// 1、plugins/store 1、protocol/faces 1、runtime/
// daemon 1、runtime/identity 1、runtime/marker 1、
// runtime/training-upload 1、runtime/universality-
// suite 1、tools/data-analysis 1 与并行面共 24 面
// 27 处中 25 处，登记残留不并；并避开并行路大概
// 率改动面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、capability
// 系、pages-auth、agent-chat.js、i18n、golden
// 系）：Buffer.from 一实参 stage 9/10 含 buffer-
// from 既有叶本体 spread（残留八面九处属既有叶扩
// 展非新建，登记为下一候选）、Math.max 一实参
// stage 4/5 与 Math.min 一实参 3/4 皆全 spread 形
// 非固定实参、Object.freeze 一实参 stage 2/5 含
// object-freeze 既有叶本体（残留 defaults307 四
// 处属既有叶扩展）、new Date 一实参 stage 4/4 含
// 两既有叶本体 spread，皆登记不取；更大形超干净
// 单批（Math.round、JSON.parse、Math.min 二实
// 参、JSON.stringify 一实参、Math.floor、
// Date.now、Array.isArray），巨面形（Object.
// entries/keys、Number.isInteger/isFinite、new
// Set/Map 零实参等）非干净单批；sites JS 未碰。
// 零 import（JSON 全局）、不进 runtime/index 公共
// 面（同 D269 口径）。

export function jsonStringify(
  ...args: [
    value: any,
    replacer: (this: any, key: string, value: any) => any,
    space?: string | number,
  ]
): string;
export function jsonStringify(
  ...args: [
    value: any,
    replacer: (number | string)[] | null,
    space?: string | number,
  ]
): string;
export function jsonStringify(
  ...args: [value: any, replacer?: any, space?: string | number]
): string {
  return JSON.stringify(...args);
}
