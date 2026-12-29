// record-copy 共享叶（D149 去重）：get 本体原在 packages/store
// （PackageStore.get）与 skills/store（SkillStore.get）各一份、
// 体逐字全等——records.get(id) 命中则浅拷贝 { ...found }、
// 未命中 undefined。现收口本叶作 getRecordCopy，两面留原名
// get 委托、调用点与导出面零改，private records 不外泄（类内
// 传 Map 引用）。口径逐字保留：浅拷贝——顶层字段改写不回写
// 名册，嵌套对象/数组仍与名册共享引用（与原 { ...found }
// 全等，不深拷贝）；未命中（含空表）回 undefined 不抛错；
// 不改 Map 本身与插入序。异形不并：两面 list（包面全量浅
// 拷贝、技能面带过滤，形异）、kernel inbox/outbox 数组 find
// 形（回原引用不拷贝）、protocol rules/grants values 展开
// 形。零 import（只取 Map 结构），不进 runtime/index.ts
// 公共面（内部接缝，同 D148 listener-set / D147 hash-
// framing 口径）。D158 续收 gateway/platform
// revokeAttestation 与 runtime/eco-growth revokeInvite
// 双面同构本体作 revokeOwnedRow（rows.get 命中且 ownerId
// 恰等才置 revoked=true 回 true，未命中/属主不符回 false
// 不动行；已撤销再撤仍回 true，同原形）；异形不并：
// eco-growth revokeUserInvites 全表扫描计数形、两面
// list 逆序投影形，留原面。

export function getRecordCopy<T extends object>(
  records: ReadonlyMap<string, T>,
  id: string,
): T | undefined {
  const found = records.get(id);
  return found ? { ...found } : undefined;
}

/** 属主撤销 (D158): rows.get(id) 未命中或 ownerId 不恰等回
 * false 且不动行; 命中属主置 revoked=true 回 true (已撤销
 * 再撤同回 true)。ownerId 只读一次、revoked 只写一次, 序
 * 同原双面; 不删行、不改 Map 插入序。 */
export function revokeOwnedRow<T extends { ownerId: string; revoked: boolean }>(
  rows: ReadonlyMap<string, T>,
  id: string,
  ownerId: string,
): boolean {
  const row = rows.get(id);
  if (!row || row.ownerId !== ownerId) return false;
  row.revoked = true;
  return true;
}
