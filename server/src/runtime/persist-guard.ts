// 落盘守卫共享叶（D33 巨石净减第三片）：server-main.ts（5962，第
// 三巨石）内 8 处＋tools/plugin.ts 1 处同模板「整表原子落盘，写
// 失败响亮记录、内存不回滚」try/catch——标签与写动作不同，模板
// 逐字相同（`<label> could not be persisted (<msg>)`，apply 内重
// 构断言全等）。现收口本叶：guardPersist 承载模板，registryFlush
// 承载 (file, store) 名册形；调用点名字/标签/写动作/顺序不变
// （watch 去重判定与 automations serialize 留装配面）。零内部
// 依赖（D72 起引 node: 内置；D184 起引 value-checks 零 import
// 叶 errorMessage），不进 runtime/index.ts 公共面
// （内部接缝，同 D29–D32 口径）。D72 六名册 persist 快照
// 六副本收口 writeSnapshotAtomic（口径差见该函数注）。
// D151 六名册 notifyPersist/persist 六同体收口
// notifyPersistHook（口径见该函数注）。D154 六名册
// load* 近同体收口 loadPersistedStore（口径见该函数注）。
// D155 故障隔离双参钩子六面收口 callIsolatedHook。

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { errorMessage } from "./value-checks.js"; /* D184 */
import { prettyJson } from "./pretty-json.js"; /* D197 */

/**
 * 整表快照原子落盘（D72 六副本收口）：mkdir→临时文件→rename；
 * snapshot 以 thunk 传入，求值序与原形逐点相同（mkdir 与 tmp
 * 命名之后、stringify 之内）。口径差参数化不统一：hardened
 * 仅 packages（loop105 不可预测 tmp＋0600 防 symlink 跟随）；
 * 其余五名册固定 `.tmp`＋默认模式原样——统一是语义变更，待
 * 口径决策。写失败抛错，调用方决定记录方式。
 */
export function writeSnapshotAtomic(
  filePath: string,
  snapshot: () => unknown,
  hardened = false,
): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = hardened
    ? `${filePath}.tmp-${process.pid}-${randomUUID()}`
    : `${filePath}.tmp`;
  const text = prettyJson(snapshot());
  if (hardened) writeFileSync(tmp, text, { encoding: "utf8", mode: 0o600 });
  else writeFileSync(tmp, text, "utf8");
  renameSync(tmp, filePath);
}

/**
 * JSON 值原子落盘（D115 双副本收口）：runtime/update writeJsonAtomic
 * 与 kernel/outbox persistJson 原各一份逐字同体副本，现单本体居此。
 * 口径逐字保留不借去重统一：mkdir recursive 先行（目录缺失自建，
 * 与 daemon/marker 无 mkdir 形异，不并）、固定 `.tmp`、两空格缩进
 * +尾换行（与 writeSnapshotAtomic 无尾换行/thunk/hardened 形异，
 * 不并）、value 直传（调用方先求值，stringify 在 mkdir 之后——
 * 循环/BigInt/toJSON 抛错时目录已建、tmp 未写，与原形同序）。
 * 写失败抛错原样，调用方决定记录/回滚方式。
 */
export function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, prettyJson(value) + "\n", "utf8");
  renameSync(tmp, path);
}

export function guardPersist(label: string, write: () => void): void {
  try {
    write();
  } catch (error) {
    console.error(
      `${label} could not be persisted (${errorMessage(error)})`, /* D184 */
    );
  }
}

export function registryFlush<S>(
  label: string,
  file: string,
  persist: (file: string, store: S) => void,
): (store: S) => void {
  return (store) => guardPersist(label, () => persist(file, store));
}

/**
 * 持久化钩子通知（D151 六副本收口）：packages/store、runtime/
 * eco/projects/shelf、skills/store/teach 原各一份 notifyPersist
 * （shelf 名 persist）逐字同体——try 调 onPersist、catch 静默
 * 吞（钩子故障不回滚事实源，落盘失败的响亮记录归装配侧落盘
 * 实现）。owner 显式传入并以 Reflect.apply 调用：原形
 * this.onPersist?.() 的 this 绑定（钩子内 this===store 实例）
 * 逐字保留，不因收口变 undefined；非函数脏值同原形抛错入
 * catch 静默。undefined 钩子 no-op；钩子抛错（含非 Error）
 * 静默吞、返回值丢弃，与原形一致。异形不并：guardPersist
 * （响亮记录不吞）；note/emit 双参记账钩子 D155 另收口。
 */
export function notifyPersistHook<O>(
  owner: O,
  onPersist: ((this: O) => void) | undefined,
): void {
  try {
    if (onPersist !== undefined) Reflect.apply(onPersist, owner, []);
  } catch {
    // 持久化钩子故障不回滚事实源（六名册同纪律）。
  }
}

/**
 * 故障隔离双参钩子 (D155 六面收口, 承 D151 登记的 note/emit
 * 异形组): packages/store note、runtime/shelf note、runtime/
 * connector emit、kernel/loop/prompt-versions emit、kernel/
 * scheduler emitRecord 五记账面 + scheduler onError 上报面,
 * 原各一份逐字同形 try { this.<hook>?.(a, b) } catch {}。
 * 口径逐字保留不借去重统一:
 * - readHook 以 thunk 注入, 字段读取在 try 内求值: getter
 *   抛错同原形被吞; 每触发重读一次, 同原形;
 * - owner 显式传入并以 Reflect.apply 调用, 保原形
 *   this.<hook>?.() 的 this===实例绑定;
 * - undefined 钩子 no-op; null/非函数脏值同原形抛错入
 *   catch 静默 (原形 ?. 跳 null, 本叶 Reflect.apply 抛
 *   TypeError 被吞, 可观察形全等); 钩子抛错 (含非 Error)
 *   静默吞、返回值 (含 Promise) 丢弃, 与原形一致。
 * 异形不并: skills/store emit 与 kernel/automations emit
 * (实参在 try 内构造拷贝/clone, 钩子缺席时不求值, 且
 * skills 有 notifyPersist 尾序)、单参钩子组 (async-tool-
 * tasks/relay/ollama-manage/external-agents/outbox/router/
 * source-pin, 实参多在 try 内构造)、notifyPersistHook
 * (无参, D151)、guardPersist (响亮记录不吞)。
 */
export function callIsolatedHook<O, T, D>(
  owner: O,
  readHook: () => ((this: O, type: T, data: D) => void) | undefined,
  type: T,
  data: D,
): void {
  try {
    const hook = readHook();
    if (hook !== undefined) Reflect.apply(hook, owner, [type, data]);
  } catch {
    // 记账/上报钩子故障不回滚事实源 (六面同纪律)。
  }
}

/**
 * 名册载入骨架 (D154 六副本收口): runtime/mail/projects/shelf、
 * skills/teach、packages 六 persistence 的 load* 原各一份近同体
 * ——wired 闭包构造、文件不存在回空表、JSON 解析失败响亮抛错、
 * restoreFrom 全量校验。口径逐字保留不借去重统一:
 * - create 以 onPersist 钩子入参构造 (各名册构造选项异形:
 *   retention/skills+note/rest 展开留调用方 create 内, 求值序
 *   同原形: 构造选项先于 existsSync); 构造期触发钩子时 wired
 *   未落定、静默 no-op, 同原形;
 * - notify 由调用方以箭头注入, 保原形 options.onPersist?.(store)
 *   的 this 绑定与每次触发重读 getter (shelf 为解构捕获值);
 * - invalidJsonMessage 以 detail thunk 注入, 模板内 filePath
 *   先于 error detail 求值, 同原形; readFileSync 失败同原形
 *   一并包装为 invalid-JSON 错;
 * - guard 仅 packages (loop105): statSync 64MB 上限 + BOM 剥离,
 *   其余五名册无上限、不剥 BOM, 原样不统一。
 * restoreFrom 纪律 (形状/复算/引用校验) 留各名册本体。
 */
export function loadPersistedStore<S extends { restoreFrom(parsed: never): void }>(
  filePath: string,
  create: (onPersist: () => void) => S,
  notify: (store: S) => void,
  invalidJsonMessage: (detail: () => string) => string,
  guard?: { maxBytes: number; oversizeMessage: () => string; stripBom: boolean },
): S {
  let wired: S | undefined;
  const store = create(() => {
    if (wired) notify(wired);
  });
  wired = store;
  if (!existsSync(filePath)) return store;
  if (guard && statSync(filePath).size > guard.maxBytes) {
    throw new Error(guard.oversizeMessage());
  }
  let parsed: unknown;
  try {
    const text = readFileSync(filePath, "utf8");
    parsed = JSON.parse(guard?.stripBom ? text.replace(/^\ufeff/, "") : text);
  } catch (error) {
    throw new Error(
      invalidJsonMessage(() =>
        errorMessage(error), /* D184 */
      ),
    );
  }
  store.restoreFrom(parsed as never);
  return store;
}
