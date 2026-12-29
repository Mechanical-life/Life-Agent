// protocol/server 纯读面投影叶（D17 自 server.ts 逐字迁出）：
// 记忆事实视图（治理字段全量，管理面详情/筛选依赖）与插件视图
// （公开描述＋授予摘要；签名值与密钥值永不经此面流出，权益断言
// 只露 botId/pluginId/exp、sig 永不流出——纪律随迁）。零状态
// 零 I/O，依赖 type-only 且直引定义处（memory/types 而非
// memory barrel、plugins/store），不回引 server。server.ts 内部
// 调用点零改，导出面不变（两函数原为私有）。
import type { MemoryFact } from "../memory/types.js";
import type { InstalledPlugin } from "../plugins/store.js";

export function factView(fact: MemoryFact): Record<string, unknown> {
  return {
    id: fact.id,
    subject: fact.subject,
    predicate: fact.predicate,
    object: fact.object,
    validFrom: fact.validFrom,
    validTo: fact.validTo,
    supersededBy: fact.supersededBy,
    invalidatedReason: fact.invalidatedReason,
    mergedFrom: fact.mergedFrom,
    source: fact.source,
    createdAt: fact.createdAt,
    // T-84 批一补齐治理字段（管理面详情/筛选依赖；批 9 落库已有）。
    lifecycle: fact.lifecycle,
    evidenceCount: fact.evidenceCount,
    assertionCount: fact.assertionCount,
    contested: fact.contested,
    scope: fact.scope,
    deprecationReason: fact.deprecationReason,
    expiredAt: fact.expiredAt,
    lastAccessedAt: fact.lastAccessedAt,
    lastAssertedAt: fact.lastAssertedAt,
  };
}

export function pluginView(record: InstalledPlugin): Record<string, unknown> {
  return {
    id: record.id,
    name: record.manifest.name,
    version: record.version,
    state: record.state,
    trustTier: record.trustTier,
    signer: record.signer,
    manifestHash: record.manifestHash,
    description: record.manifest.description,
    manifest: record.manifest,
    grants: record.grants,
    settings: record.settings,
    source: record.source,
    // 批十一钉源（第十二批呈现）：当前钉定值＋挂起更新携带的源提交；
    // 无钉为缺省（卡面不渲染钉行），不编造。
    ...(record.sourcePin ? { sourcePin: record.sourcePin } : {}),
    ...(record.pendingUpdate
      ? {
          pendingUpdate: {
            version: record.pendingUpdate.version,
            manifestHash: record.pendingUpdate.manifestHash,
            ...(record.pendingUpdate.sourceCommit
              ? { sourceCommit: record.pendingUpdate.sourceCommit }
              : {}),
          },
        }
      : {}),
    installedAt: record.installedAt,
    updatedAt: record.updatedAt,
    ...(record.lastActivatedAt ? { lastActivatedAt: record.lastActivatedAt } : {}),
    // 窄口批 A 投影：平台共享标记与付费权益态——断言只露绑定与
    // 时效（botId/pluginId/exp），sig 永不经此面流出。
    ...(record.shared ? { shared: true } : {}),
    ...(record.requiresEntitlement ? { requiresEntitlement: true } : {}),
    ...(record.entitlement
      ? {
          entitlement: {
            botId: record.entitlement.botId,
            pluginId: record.entitlement.pluginId,
            exp: record.entitlement.exp,
          },
        }
      : {}),
  };
}
