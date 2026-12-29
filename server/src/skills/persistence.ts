// 技能名册生产持久化接线（T-84 批三十四）：批二十九把 snapshot/
// restoreFrom 的纪律（落盘带什么、载入验什么）落成代码，但生产
// 装配未接——server-main 只 new＋播种，技能/指派/绑定账跨重启全
// 丢。本模块是装配侧的落盘/载入面：server-main 经此接线，集成
// 测试钉同一面对，不许测试另造一条平行路径。
//
// 纪律：
// - 载入：文件不存在＝空表首启（与未接线前行为一致，不建文件）；
//   存在则 JSON 解析＋restoreFrom 逐条复算当前版本正文的
//   contentHash——解析失败或复算不符一律响亮抛错、拒绝以坏状态
//   启动（fail-closed，与 PluginStore.load 同纪律，装配侧不
//   catch：带病名册比起不来更糟）。
// - 落盘：整表快照经临时文件＋rename 原子替换（PluginStore
//   .persist 同形），进程死在写一半不留半截文件；落盘时机＝每次
//   名册变更后（经 SkillStore 的 onPersist 钩子，覆盖记录变更、
//   指派与三本绑定账）＋优雅关停时装配侧再存一次。一致性取舍：
//   整表重写、最后一次变更为准——名册是小表（技能数量级），不做
//   增量日志；运行期写失败由装配侧落盘闭包响亮记录，内存名册不
//   回滚（事实源优先，与 SkillStore.emit 钩子纪律一致），下一次
//   变更会再次整表落盘、自愈缺口只限于失败后未再变更即崩溃的
//   尾部变更（关停再存兜底信号关停，硬杀尾部风险明示于此）。

import { loadPersistedStore, writeSnapshotAtomic } from "../runtime/persist-guard.js"; /* D72+D154 */
import { SkillStore } from "./store.js";

/** 整表落盘（原子替换）。写失败抛错，由调用方决定记录方式。 */
export function persistSkillStore(filePath: string, store: SkillStore): void {
  writeSnapshotAtomic(filePath, () => store.snapshot()); /* D72 */
}

/**
 * 载入名册：文件不存在返回空表；存在则解析＋restoreFrom 复算，
 * 坏文件响亮抛错（见文件头纪律）。onPersist 以 (store) 形参回传
 * 本实例——载入完成前 store 尚在构造中，装配侧的落盘闭包不许在
 * 构造期引用未落定的绑定；restoreFrom 本身不触发 onPersist
 * （载入不是变更），首次触发必在装配完成后的真实变更上。
 */
export function loadSkillStore(
  filePath: string,
  options: { onPersist?: (store: SkillStore) => void } = {},
): SkillStore {
  return loadPersistedStore(
    filePath,
    (onPersist) => new SkillStore({ onPersist }),
    (store) => options.onPersist?.(store),
    (detail) =>
      `SkillStore: persisted skill registry at ${filePath} is not valid JSON (${detail()}); refusing to start with a corrupt registry`,
  ); /* D154 */
}
