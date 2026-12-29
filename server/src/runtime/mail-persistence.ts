// bot 邮箱表生产持久化接线（T-84 批三十六）：批三十五 §五登记
// BotMailStore 纯内存未接线——bot 邮箱申领与入站邮件跨重启全
// 丢，入站 token 明文只在申领时返回一次、重启后既有邮箱的
// token 无从再验。本模块是装配侧的落盘/载入面：server-main 经
// 此接线，集成测试钉同一面，不许测试另造一条平行路径。
//
// 纪律（与 skills/persistence.ts、packages/persistence.ts 同形）：
// - 载入序：邮箱表不引用技能/包名册（记录只按 botId 键），与
//   两面无恢复序依赖，loadBotMailStore 刻意不收 skills/
//   packages 入参；唯一序约束是载入必须先于 server-main 的启
//   动申领循环（申领会往表里写、restoreFrom 要求空表），装配
//   点原地替换构造即满足。
// - token 只存哈希：BotMailStore 内存里就只有 tokenHash
//   （sha256 十六进制），明文只在申领/轮换的返回值里活一次，
//   落盘文件天然只有哈希；restoreFrom 对 tokenHash 做形状校
//   验（64 位小写 hex），盘上出现明文形值响亮拒收。哈希无明
//   文可复算，校验止于形状＋结构对位＋seq 一致性（纪律全文
//   见 eco.ts 的 restoreFrom）。
// - 载入：文件不存在＝空表首启（与未接线前行为一致，不建文
//   件）；存在则 JSON 解析＋restoreFrom 全量校验——解析失败
//   或任一校验不符一律响亮抛错、拒绝以坏状态启动（fail-
//   closed，与 PluginStore.load 同纪律，装配侧不 catch：带病
//   邮箱表比起不来更糟）。
// - 落盘：整表快照经临时文件＋rename 原子替换（PluginStore
//   .persist 同形），进程死在写一半不留半截文件；落盘时机＝
//   每次变更后（经 BotMailStore 的 onPersist 钩子，覆盖申领
//   新建/token 轮换/入站落箱）＋优雅关停时装配侧再存一次。
//   一致性取舍：整表重写、最后一次变更为准——邮箱表是小表
//   （邮箱数量级、邮件每 bot 有保留上限），不做增量日志；运
//   行期写失败由装配侧落盘闭包响亮记录，内存表（事实源）不
//   回滚，下一次变更再次整表落盘、自愈缺口只限于失败后未再
//   变更即崩溃的尾部变更（关停再存兜底信号关停，硬杀尾部风
//   险明示于此）。

import { loadPersistedStore, writeSnapshotAtomic } from "./persist-guard.js"; /* D72+D154 */
import { BotMailStore } from "./eco.js";

/** 整表落盘（原子替换）。写失败抛错，由调用方决定记录方式。 */
export function persistBotMailStore(filePath: string, store: BotMailStore): void {
  writeSnapshotAtomic(filePath, () => store.snapshot()); /* D72 */
}

/**
 * 载入邮箱表：文件不存在返回空表；存在则解析＋restoreFrom 校
 * 验，坏文件响亮抛错（见文件头纪律）。onPersist 以 (store) 形
 * 参回传本实例——载入完成前 store 尚在构造中，装配侧的落盘
 * 闭包不许在构造期引用未落定的绑定；restoreFrom 本身不触发
 * onPersist（载入不是变更），首次触发必在装配完成后的真实
 * 变更上。
 */
export function loadBotMailStore(
  filePath: string,
  options: {
    retentionPerBot?: number;
    onPersist?: (store: BotMailStore) => void;
  } = {},
): BotMailStore {
  return loadPersistedStore(
    filePath,
    (onPersist) =>
      new BotMailStore({
        ...(options.retentionPerBot !== undefined
          ? { retentionPerBot: options.retentionPerBot }
          : {}),
        onPersist,
      }),
    (store) => options.onPersist?.(store),
    (detail) =>
      `BotMailStore: persisted mail registry at ${filePath} is not valid JSON (${detail()}); refusing to start with a corrupt registry`,
  ); /* D154 */
}
