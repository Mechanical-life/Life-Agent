// 项目名册生产持久化接线（T-84 特色批六）：与 skills/teach 名册
// 持久化（批三十四/TeachRecorder 立项批）同纹路——本模块是装配
// 侧的落盘/载入面：server-main 经此接线，集成/e2e 测试钉同一面
// 对，不许测试另造一条平行路径。
//
// 纪律：
// - 载入：文件不存在＝空表首启（与未接线前行为一致，不建文
//   件）；存在则 JSON 解析＋restoreFrom 逐项校验（结构层非法整
//   表拒收）——解析失败或校验不符一律响亮抛错、拒绝以坏状态启
//   动（fail-closed：带病名册比起不来更糟，装配侧不 catch）。
// - 落盘：整表快照经临时文件＋rename 原子替换（进程死在写一半
//   不留半截文件）；时机＝每次变更后（经 ProjectStore 的
//   onPersist 钩子，覆盖建/改/删/资料增删/会话归属）＋优雅关停
//   时装配侧再存一次。一致性取舍：整表重写、最后一次变更为准
//   ——项目表有上限封顶（每属主 50 项目×100 资料），不做增量
//   日志；运行期写失败由装配侧落盘闭包响亮记录，内存名册不回
//   滚（事实源优先），下一次变更整表重写自愈，缺口只限于失败
//   后未再变更即崩溃的尾部变更（关停再存兜底信号关停，硬杀尾
//   部风险明示于此）。

import { loadPersistedStore, writeSnapshotAtomic } from "./persist-guard.js"; /* D72+D154 */
import { ProjectStore } from "./projects.js";

/** 整表落盘（原子替换）。写失败抛错，由调用方决定记录方式。 */
export function persistProjectStore(filePath: string, store: ProjectStore): void {
  writeSnapshotAtomic(filePath, () => store.snapshot()); /* D72 */
}

/**
 * 载入名册：文件不存在返回空表；存在则解析＋restoreFrom 校
 * 验，坏文件响亮抛错（见文件头纪律）。onPersist 以 (store) 形
 * 参回传本实例——载入完成前 store 尚在构造中，装配侧的落盘闭
 * 包不许在构造期引用未落定的绑定；restoreFrom 本身不触发
 * onPersist（载入不是变更），首次触发必在装配完成后的真实变
 * 更上。
 */
export function loadProjectStore(
  filePath: string,
  options: { onPersist?: (store: ProjectStore) => void } = {},
): ProjectStore {
  return loadPersistedStore(
    filePath,
    (onPersist) => new ProjectStore({ onPersist }),
    (store) => options.onPersist?.(store),
    (detail) =>
      `ProjectStore: persisted projects at ${filePath} are not valid JSON (${detail()}); refusing to start with a corrupt project table`,
  ); /* D154 */
}
