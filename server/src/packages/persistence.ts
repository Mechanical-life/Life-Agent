// 领域包名册生产持久化接线（T-84 批三十五）：批二十七落了包数据
// 面、批二十九把技能侧的落盘复算纪律落成代码，但 PackageStore 一
// 直纯内存——server-main 只 new 不落盘，包记录/启用集/包钉/挂起更
// 新跨重启全丢（成员技能本身随技能名册恢复，却成了没有包的孤儿，
// 注入不再生效）。本模块是装配侧的落盘/载入面：server-main 经此
// 接线，集成测试钉同一面，不许测试另造一条平行路径。
//
// 纪律（与 skills/persistence.ts 同形）：
// - 载入序：包名册必须在技能名册之后恢复——restoreFrom 对成员
//   引用做结构对位（技能存在＋packageId 反指＋同名），技能未恢
//   复时载入包名册会响亮拒收；本函数的 skills 入参就是这条序的
//   钉子，装配侧不许绕开。
// - 载入：文件不存在＝空表首启（与未接线前行为一致，不建文件）；
//   存在则 JSON 解析＋restoreFrom 全量校验（清单归一形/派生字段
//   对位/包指纹重算/挂起候选逐成员复算/成员结构对位/包钉形状/
//   启用集引用）——解析失败或任一校验不符一律响亮抛错、拒绝以
//   坏状态启动（fail-closed，与 PluginStore.load 同纪律，装配侧
//   不 catch：带病名册比起不来更糟）。
// - 落盘：整表快照经临时文件＋rename 原子替换（PluginStore
//   .persist 同形），进程死在写一半不留半截文件；落盘时机＝每次
//   名册变更后（经 PackageStore 的 onPersist 钩子，覆盖导入/更
//   新裁决/卸载/启用集）＋优雅关停时装配侧再存一次。一致性取
//   舍：整表重写、最后一次变更为准——名册是小表（包数量级），
//   不做增量日志；运行期写失败由装配侧落盘闭包响亮记录，内存名
//   册不回滚（事实源优先，与 PackageStore.notifyPersist 纪律一
//   致），下一次变更会再次整表落盘、自愈缺口只限于失败后未再变
//   更即崩溃的尾部变更（关停再存兜底信号关停，硬杀尾部风险明
//   示于此）。

import { loadPersistedStore, writeSnapshotAtomic } from "../runtime/persist-guard.js"; /* D72+D154 */
import type { SkillStore } from "../skills/store.js";
import { PackageStore } from "./store.js";

/** 整表落盘（原子替换）。写失败抛错，由调用方决定记录方式。 */
export function persistPackageStore(filePath: string, store: PackageStore): void {
  /* loop105: unpredictable tmp name + owner-only mode — a pre-planted
   * symlink at the fixed .tmp path would otherwise be followed and
   * truncated, and the registry can carry staged member content. */
  writeSnapshotAtomic(filePath, () => store.snapshot(), true); /* D72 */
}

/**
 * 载入名册：文件不存在返回空表；存在则解析＋restoreFrom 校验，
 * 坏文件响亮抛错（见文件头纪律）。skills 必须是已恢复的技能名
 * 册（成员结构对位依赖它）。onPersist 以 (store) 形参回传本实
 * 例——载入完成前 store 尚在构造中，装配侧的落盘闭包不许在构造
 * 期引用未落定的绑定；restoreFrom 本身不触发 onPersist（载入不
 * 是变更），首次触发必在装配完成后的真实变更上。
 */
export function loadPackageStore(
  filePath: string,
  options: {
    skills: SkillStore;
    note?: (type: string, data: Record<string, unknown>) => void;
    onPersist?: (store: PackageStore) => void;
  },
): PackageStore {
  return loadPersistedStore(
    filePath,
    (onPersist) =>
      new PackageStore({
        skills: options.skills,
        ...(options.note ? { note: options.note } : {}),
        onPersist,
      }),
    (store) => options.onPersist?.(store),
    (detail) =>
      `PackageStore: persisted package registry at ${filePath} is not valid JSON (${detail()}); refusing to start with a corrupt registry`,
    {
      /* loop105: bound the registry file before parsing it into memory. */
      maxBytes: 64 * 1024 * 1024,
      oversizeMessage: () =>
        `PackageStore: persisted package registry at ${filePath} exceeds 64MB; refusing to start with a corrupt registry`,
      stripBom: true,
    },
  ); /* D154 */
}
