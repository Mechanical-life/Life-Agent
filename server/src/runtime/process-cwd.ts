// process-cwd 共享叶（D271 去重，承历轮登记备选、
// 统计先行核实）：零实参固定形 `process.cwd()`
// 内联原在 stage 内非并行非叶两面两处代码
// （access/compat 1：compatFactsPath 中
// join(process.cwd(), "data")，AF_DATA_DIR 未设时
// 才求值、返回值作 join 第一实参；kernel/loop/
// emotion 1：EmotionEngine 构造器中
// join(process.cwd(), ...DEFAULT_EMOTION_STATE_
// PATH_SEGMENTS307)，options.stateFile 未给时才
// 求值、返回值作 join 第一实参；两处皆恰零实参、
// 无实参求值、续接 join 调用与周围 || / ?? 短路
// 原样保留）。现收口本叶单本体，两面各加一条边
// 到本零 import 叶（compat ../runtime、emotion
// ../../runtime；两面原皆已有 runtime 边），调用
// 结构与导出面零改，签名元组 rest 逐字镜像
// @types/node NodeJS.Process.cwd(): string（单签
// 名无重载），两处推断型与原成员调用全同（皆
// string）。元组 rest 展开传参逐字保留 argc 不可
// 省：零实参到达成员调用仍为零 argc；JS 侧多余
// 实参原形透传本体（本体按 process.cwd 语义忽
// 略，同原成员调用口径）；被 patch 的
// process.cwd 照常以成员调用语义被调用（this 为
// process 全局、同原形）、同 argc，返回字符串身
// 份与同步抛错全同，process 全局绑定与其 cwd 属
// 性每调用恰读一次同原形（import 后 patch 照常
// 生效、chdir 后返回值照常随当前目录变，不缓存）。
// 口径逐字保留不借去重收紧：当前工作目录由同一
// 成员调用取（不缓存、不规范化、不校验入参——除
// 该成员调用本身）；当前目录已被删除等情形的同
// 步抛错型/消息/身份全同。唯一可见差：同步抛错
// 的 stack 串多一帧本叶（任何抽叶皆然，消息首行
// 与调用点帧仍在，两面无 stack 解析依赖）。
// 选形登记（统计先行，loop314 stage 384 ts 与全
// 量 framework 748 ts 以 TS AST 复算，明细
// stats315.txt，本轮取零实参成员形，stage 非并行
// 非叶两面两处全收、全量同为两面两处零残留——
// 代码外注释提及五处与 defaults307 头注一处不
// 计、不改；并避开并行路大概率改动面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// pages-auth、agent-chat.js、i18n、golden 系）：
// Buffer.from 一实参 stage 9/10 含 buffer-from 既
// 有叶本体 spread（残留八面九处属既有叶扩展非
// 新建）、Math.max 一实参 stage 4/5 与 Math.min
// 一实参 3/4 皆全 spread 形非固定实参、
// Object.freeze 一实参 stage 2/5 含 object-freeze
// 既有叶本体（残留 defaults307 四处属既有叶扩
// 展）、new Date 一实参 stage 4/4 含两既有叶本
// 体 spread、Date.parse 一实参 stage 2/2 含
// date-parse 既有叶本体（残留 evidence311 一处
// 属既有叶扩展）、Reflect.apply 三实参 stage 单
// 面两处 persist-guard 非多面，皆登记不取；
// .codePointAt(0) 代码三面三处（kernel/loop/
// tool-weak305、skills/reference-files、analysis/
// chart）为字符串实例方法非全局原语、接收者语
// 义须另核，登记为下一候选；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray），巨面形（Object.entries/keys、
// Number.isInteger/isFinite、new Set/Map 零实参
// 等）非干净单批；sites JS 未碰。
// 零 import（process 全局）、不进 runtime/index
// 公共面（同 D270 口径）。

export function processCwd(...args: []): string {
  return process.cwd(...args);
}
