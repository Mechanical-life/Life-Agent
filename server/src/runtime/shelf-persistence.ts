// 货架台账生产持久化接线（T-84 特色批九）：与技能/项目名册持久
// 化（批三十四/特色批六）同纹路——本模块是装配侧的落盘/载入面：
// server-main 经此接线，集成/e2e 测试钉同一面对，不许另造平行路径。
//
// 纪律（与内容型名册的一处有意差异见设计 §六）：
// - 载入：文件不存在＝空表首启（不建文件）；存在则 JSON 解析＋
//   restoreFrom 校验台账**内部完整性**——解析失败或形状不合一律
//   响亮抛错、拒绝以坏状态启动（fail-closed）。台账是引用型（只
//   存指向三名册的引用＋摘要），目标侧的合法漂移/缺失不在载入期
//   判死：那是视图层的 drifted/detached 呈现，永不拦启动。
// - 落盘：整表快照经临时文件＋rename 原子替换；时机＝每次台账
//   变更后（经 ShelfService 的 onPersist 钩子）＋优雅关停时装配
//   侧再存一次。运行期写失败由装配侧落盘闭包响亮记录，内存台账
//   不回滚（事实源优先），下一次变更整表重写自愈。

import { loadPersistedStore, writeSnapshotAtomic } from "./persist-guard.js"; /* D72+D154 */
import { ShelfService, type ShelfServiceDeps } from "./shelf.js";

/** 整表落盘（原子替换）。写失败抛错，由调用方决定记录方式。 */
export function persistShelfService(filePath: string, service: ShelfService): void {
  writeSnapshotAtomic(filePath, () => service.snapshot()); /* D72 */
}

/**
 * 载入台账：文件不存在返回空表；存在则解析＋restoreFrom 校验，
 * 坏文件响亮抛错（见文件头纪律）。onPersist 以 (service) 形参回
 * 传本实例——载入完成前 service 尚在构造中，落盘闭包不许在构造
 * 期引用未落定的绑定；restoreFrom 本身不触发 onPersist。
 */
export function loadShelfService(
  filePath: string,
  deps: Omit<ShelfServiceDeps, "onPersist"> & { onPersist?: (service: ShelfService) => void },
): ShelfService {
  const { onPersist, ...rest } = deps;
  return loadPersistedStore(
    filePath,
    (onPersistHook) => new ShelfService({ ...rest, onPersist: onPersistHook }),
    (service) => onPersist?.(service),
    (detail) =>
      `ShelfService: persisted shelf ledger at ${filePath} is not valid JSON (${detail()}); refusing to start with a corrupt shelf ledger`,
  ); /* D154 */
}
