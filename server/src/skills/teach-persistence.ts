// Teach 录制生产持久化接线（T-84 TeachRecorder 立项批）：深探挖
// 出的账外缺口——TeachRecorder 此前只有库与测试，生产装配里不存
// 在、录制只存进程内 Map、重启即失。本模块是装配侧的落盘/载入
// 面：server-main 经此接线，集成/e2e 测试钉同一面对，不许测试另
// 造一条平行路径。与 skills/persistence.ts（批三十四）同纹路：
//
// 纪律：
// - 载入：文件不存在＝空表首启（与未接线前行为一致，不建文件）；
//   存在则 JSON 解析＋restoreFrom 逐条校验（结构层非法整表拒
//   收）——解析失败或校验不符一律响亮抛错、拒绝以坏状态启动
//   （fail-closed，与 SkillStore 同纪律，装配侧不 catch：带病
//   录制表比起不来更糟）。
// - 落盘：整表快照经临时文件＋rename 原子替换（进程死在写一半
//   不留半截文件）；落盘时机＝每次录制变更后（经 TeachRecorder
//   的 onPersist 钩子，覆盖 start/入册/stop 与留存修剪）＋优雅
//   关停时装配侧再存一次。一致性取舍：整表重写、最后一次变更
//   为准——录制表有双上限封顶（单录 200 事件、每用户 50 份），
//   不做增量日志；运行期写失败由装配侧落盘闭包响亮记录，内存
//   录制不回滚（事实源优先），下一次变更会再次整表落盘、自愈
//   缺口只限于失败后未再变更即崩溃的尾部变更（关停再存兜底信
//   号关停，硬杀尾部风险明示于此）。
// - 重启存续：恢复时仍在 recording 态的录制由 restoreFrom 收尾
//   为 stopped（舞台已随旧进程消失），已录事件完整保留——语义
//   裁定在 teach.ts restoreFrom 与设计 §二裁定 7。

import { loadPersistedStore, writeSnapshotAtomic } from "../runtime/persist-guard.js"; /* D72+D154 */
import { TeachRecorder } from "./teach.js";

/** 整表落盘（原子替换）。写失败抛错，由调用方决定记录方式。 */
export function persistTeachRecorder(filePath: string, recorder: TeachRecorder): void {
  writeSnapshotAtomic(filePath, () => recorder.snapshot()); /* D72 */
}

/**
 * 载入录制表：文件不存在返回空表；存在则解析＋restoreFrom 校
 * 验，坏文件响亮抛错（见文件头纪律）。onPersist 以 (recorder)
 * 形参回传本实例——载入完成前 recorder 尚在构造中，装配侧的落
 * 盘闭包不许在构造期引用未落定的绑定；restoreFrom 本身不触发
 * onPersist（载入不是变更），首次触发必在装配完成后的真实变更
 * 上。
 */
export function loadTeachRecorder(
  filePath: string,
  options: { onPersist?: (recorder: TeachRecorder) => void } = {},
): TeachRecorder {
  return loadPersistedStore(
    filePath,
    (onPersist) => new TeachRecorder({ onPersist }),
    (recorder) => options.onPersist?.(recorder),
    (detail) =>
      `TeachRecorder: persisted recordings at ${filePath} are not valid JSON (${detail()}); refusing to start with a corrupt recording table`,
  ); /* D154 */
}
