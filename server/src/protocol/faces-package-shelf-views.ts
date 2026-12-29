// faces 领域包/货架纯投影叶（D21 自 faces.ts 逐字迁出）：领域包读
// 面投影（注入只给字符数与指纹、不给注入原文；列表面 profileDefaults
// 只给页签清单、详情面才给原文；挂起更新只给摘要）＋ G16 货架台账
// 行/策展条目视图（存活态/连接态/安全记分卡现算随行）。零状态零
// I/O，只读 store/service 查询面；内部调用点零改，faces 导出面不变。
import {
  injectionTextFingerprint,
  type DomainPackageRecord,
  type PackageInjector,
  type PackageStore,
} from "../packages/index.js";
import type { ShelfInstallRecord, ShelfService } from "../runtime/shelf.js";
import type { ShelfCatalogEntry } from "../runtime/shelf-catalog.js";

/**
 * 领域包读面投影（T-84 批二十九）：名册状态＋成员指纹清单＋需求
 * 登记（advisory 自明只登记不生效）＋setup 识别＋注入状态（只给
 * 字符数与指纹、不给注入原文——状态面不是内容面）＋挂起更新摘
 * 要＋面 4 默认片段（详情给原文、列表只给页签清单）。botId 给定
 * 时附该 bot 的启用态与注册项状态（同样不带原文）。
 */
export function packageView(
  store: PackageStore,
  record: DomainPackageRecord,
  view: { detail?: boolean; botId?: string; injector?: PackageInjector } = {},
): Record<string, unknown> {
  const injectionPoint = (point: "resident" | "turn") => {
    const text = record.injection[point];
    return text === undefined
      ? null
      : { chars: text.length, fingerprint: injectionTextFingerprint(point, text) };
  };
  return {
    id: record.id,
    ownerId: record.ownerId,
    name: record.name,
    version: record.version,
    description: record.description,
    category: record.category,
    status: record.status,
    members: record.members.map((member) => ({
      name: member.name,
      version: member.version,
      skillId: member.skillId,
      contentHash: member.contentHash,
      promoted: member.promoted,
    })),
    requirements: store.requirementsOf(record.id),
    setup: store.setupOf(record.id) ?? null,
    injection: {
      resident: injectionPoint("resident"),
      turn: injectionPoint("turn"),
      refusedComponents: record.refusedComponents,
      suspended: record.pendingUpdate !== undefined,
    },
    profileDefaults: record.profileDefaults
      ? view.detail
        ? record.profileDefaults
        : { tabs: Object.keys(record.profileDefaults) }
      : null,
    pendingUpdate: record.pendingUpdate
      ? {
          fromVersion: record.pendingUpdate.fromVersion,
          toVersion: record.pendingUpdate.manifest.version,
          driftedMembers: record.pendingUpdate.driftedMembers,
          stagedAt: record.pendingUpdate.stagedAt,
        }
      : null,
    contentHash: record.contentHash,
    sourcePin: record.sourcePin ?? null,
    sourceDetail: record.sourceDetail,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(view.botId
      ? {
          enabledForBot: store.isEnabledForBot(view.botId, record.id),
          ...(view.injector
            ? {
                registrations: view.injector
                  .registrations(view.botId)
                  .filter((registration) => registration.packageId === record.id)
                  .map((registration) => ({
                    point: registration.point,
                    chars: registration.text.length,
                    fingerprint: registration.fingerprint,
                    order: registration.order,
                    suspended: registration.suspended,
                  })),
              }
            : {}),
        }
      : {}),
  };
}

/** G16 台账行视图：服务现算的存活态/连接态随行（漂移读面）。 */
export function shelfInstallView(
  service: ShelfService,
  record: ShelfInstallRecord,
): Record<string, unknown> {
  const scorecard = service.scorecardForInstall(record);
  return {
    id: record.id,
    origin: record.origin,
    ...(record.entryId ? { entryId: record.entryId } : {}),
    kind: record.kind,
    name: record.name,
    version: record.version,
    digest: record.digest,
    targetRef: record.targetRef,
    enabled: record.enabled,
    state: record.state,
    live: service.liveState(record),
    // 安全记分卡（W2-25）：台账行现算；策展行另带 delisted 标记
    // （已装用户提示面，R-SC-11）。目标已消失时整段缺席不编造。
    ...(scorecard ? { scorecard } : {}),
    ...(record.entryId ? { delisted: scorecard?.delisted ?? false } : {}),
    ...(service.connectionOf(record) ? { connection: service.connectionOf(record) } : {}),
    installedAt: record.installedAt,
    ...(record.uninstalledAt !== undefined ? { uninstalledAt: record.uninstalledAt } : {}),
    ...(record.riskConfirmedBy
      ? { riskConfirmedBy: record.riskConfirmedBy, riskConfirmedAt: record.riskConfirmedAt }
      : {}),
    ...(record.endpointScope ? { endpointScope: record.endpointScope } : {}),
    ...(record.mcpSpec ? { mcpSpec: record.mcpSpec } : {}),
  };
}

/** G16 策展条目视图：钉复算结果＋本 actor 的安装现状（无则 null）。 */
export function shelfEntryView(
  service: ShelfService,
  entry: ShelfCatalogEntry,
  userId: string,
): Record<string, unknown> {
  const mine = service
    .listForOwner(userId)
    .filter((record) => record.entryId === entry.id)
    .sort((a, b) => b.installedAt - a.installedAt);
  const installed = mine.find((record) => record.state === "installed");
  let pinOk = false;
  try {
    pinOk = service.preview(entry.id).pinOk;
  } catch {
    pinOk = false;
  }
  // 安全记分卡（W2-25）：逐维披露＋健康分＋下架标记，全由真实
  // 扫描管线现算（scorecard.ts），与条目同行呈现。
  const scorecard = service.scorecardForEntry(entry);
  return {
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    version: entry.version,
    source: entry.source,
    summary: entry.summary,
    digest: entry.digest,
    pinOk,
    permissions: entry.permissions,
    scorecard,
    delisted: scorecard.delisted,
    install: installed ? shelfInstallView(service, installed) : null,
  };
}
