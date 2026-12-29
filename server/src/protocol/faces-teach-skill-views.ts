// faces Teach/技能纯投影叶（D19/D20 自 faces.ts 逐字迁出）：Teach 录制
// 摘要/详情/转草稿名、技能卡投影。零状态零 I/O；内容最小化纪律随迁
// ——摘要永不回事件正文，详情只经 handler 归属校验后调用。
import type { TeachRecording } from "../skills/teach.js";
import type { SkillRecord, SkillStore } from "../skills/store.js";
import { lifePackSourcesFor } from "../skills/life-pack.js"; /* D20 */
import { OFFICIAL_PACK_SKILLS, officialPackProvenance } from "../skills/official-pack.js"; /* D20 */
import { parseSkillDoc, skillInvocation } from "../skills/doc.js";

/**
 * Teach 录制摘要投影（T-84 立项批）：列表与写回执只给形状不给
 * 事件正文——内容最小化；正文只经详情投影给录制本人（详情面在
 * handler 内先过归属校验才调用本函数）。
 */
export function teachSummaryView(record: TeachRecording): Record<string, unknown> {
  return {
    id: record.id,
    botId: record.botId,
    stageId: record.stageId,
    status: record.status,
    eventCount: record.events.length,
    createdAt: record.createdAt,
    stoppedAt: record.stoppedAt,
  };
}

export function teachDetailView(record: TeachRecording): Record<string, unknown> {
  return { ...teachSummaryView(record), userId: record.userId, events: record.events };
}

/**
 * 转草稿的技能名（T-84 施工批五）：请求给名优先——只剥控制字符
 * 防 frontmatter 结构被名字本身打穿，余者原样（名册对名字无语
 * 言/字符集口径）；缺省按首个事件来源主机派生 slug，再无来源
 * 回落舞台标识。parseSkillDoc 的 80 字上限在此先行对齐。
 */
export function teachDraftName(record: TeachRecording, requested: unknown): string {
  if (typeof requested === "string") {
    const cleaned = requested.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 80);
    if (cleaned) return cleaned;
  }
  let host = "";
  for (const ev of record.events) {
    if (!ev.url) continue;
    try {
      host = new URL(ev.url).hostname;
    } catch {
      host = "";
    }
    if (host) break;
  }
  const slug = `taught-${host || record.stageId || "web"}`
    .toLowerCase()
    .replace(/[^a-z0-9-_.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "taught-flow";
}

export function skillView(record: SkillRecord): Record<string, unknown> {
  /* loopcont40 badge facts from frontmatter + bundled files. */
  let inv40 = { disableModelInvocation: false, contextFork: false };
  try {
    const main = record.files.find((f) => /SKILL\.md$/i.test(f.name)) ?? record.files[0];
    if (main) inv40 = skillInvocation(parseSkillDoc(main.content).fm);
  } catch { /* badges stay off on unparseable docs */ }
  const hasScripts40 = [...record.files, ...(record.references ?? [])]
    .some((f) => /\.(sh|bash|py|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd)$/i.test(f.name));
  return {
    disableModelInvocation: inv40.disableModelInvocation,
    contextFork: inv40.contextFork,
    hasScripts: hasScripts40,
    id: record.id,
    ownerId: record.ownerId,
    name: record.name,
    description: record.description,
    sourceType: record.sourceType,
    sourceDetail: record.sourceDetail,
    status: record.status,
    scan: record.scan,
    perms: record.perms,
    permsMissing: record.permsMissing,
    needsConfirm: record.needsConfirm,
    // 确认卡对位面：当前版本内容指纹——确认绑的就是这份字节，
    // scan.supervision（监督削弱类）与 scan.externalRefs（K-68 清单）
    // 随 scan 一并给出，卡面单列呈现。
    contentHash: record.contentHash,
    currentVersion: record.currentVersion,
    tags: record.tags ?? [],
    category: record.category ?? "",
    declaredVersion: record.declaredVersion ?? "",
    // 批十一钉源（第十二批呈现）：导入时钉住的来源提交；无钉为 null，
    // 卡面如实显示「未钉源」——钉的移动/警告在导入回执 warnings 里。
    sourcePin: record.sourcePin ?? null,
    files: record.files.map((file) => ({ name: file.name, chars: file.content.length })),
    references: (record.references ?? []).map((r) => ({
      name: r.name, sizeBytes: r.sizeBytes, sha256: r.sha256.slice(0, 12), kind: r.kind,
    })),
    autoApply: record.autoApply ?? { enabled: false, urlPatterns: [], keywords: [], matchMode: "any" },
    saveScan: record.saveScan
      ? { verdict: record.saveScan.verdict, counts: record.saveScan.counts, findings: record.saveScan.findings }
      : null,
    // 结构化启动表单（T-231 B6）：校验通过的 schema 原样投影供
    // 站点渲染启动面；非法声明 form 为 null、formError 明示原因
    // （降级纯对话启动，不许假表单）。
    form: record.form ?? null,
    formError: record.formError ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * 批十一启用门状态投影（第十二批呈现）：试跑/触发评测的最近结论
 * 摘要——卡面据此说明「为什么启用被拦」（与 errSkillTestRun/
 * errSkillTriggerEval 两码互为表里）；从未跑过为 null，如实呈现。
 */
export function skillGateView(store: SkillStore, record: SkillRecord): Record<string, unknown> {
  const testRun = store.testRunOf(record.id);
  const triggerEval = store.triggerEvalOf(record.id);
  const distilled = store.isDistilledSkill(record);
  const lifePack = store.isLifePackSkill(record);
  const officialPack = store.isOfficialPackSkill(record);
  const officialEntry = officialPack ? OFFICIAL_PACK_SKILLS.find((entry) => entry.name === record.name) : undefined;
  return {
    ...skillView(record),
    // 蒸馏类呈现（W2-22）：功能闸与 teach 类同走、风险确认无条件
    // ——卡面据此解释启用被拦的原因，不让主人猜（R-DISTILL-5）。
    distilled,
    // 生活包类呈现（W2-23）：同走功能闸＋风险确认无条件；附数据
    // 源登记投影（出处/成色/限额），风险确认卡据此让主人看见确
    // 认的对象是什么（R-LIFE-2 的确认对象就是这张表）。
    lifePack,
    lifePackSources: lifePack
      ? lifePackSourcesFor(record.name).map((source) => ({
          provider: source.provider,
          service: source.service,
          grade: source.grade,
          credential: source.credential,
          limits: source.limits,
        }))
      : [],
    // 官方包类呈现（W2-24）：同走功能闸＋风险确认无条件；附出处
    // 登记投影（仓库/commit/许可证/改编说明），风险确认卡据此让
    // 主人看见确认的对象是什么（R-OFF-2 的确认对象就是登记表）。
    // 手工导入同名但不在登记表内的技能只给类标记、不给投影——
    // 出处无登记即无从投影，不许现编。
    officialPack,
    officialPackProvenance: officialEntry ? officialPackProvenance(officialEntry) : null,
    functionalGate: store.isTeachDraft(record) || distilled || lifePack || officialPack,
    riskConfirmRequired: record.needsConfirm || distilled || lifePack || officialPack,
    testRun: testRun
      ? { mode: testRun.mode, passed: testRun.passed, ranAt: testRun.ranAt, note: testRun.note }
      : null,
    triggerEval: triggerEval
      ? { passed: triggerEval.passed, ranAt: triggerEval.ranAt, threshold: triggerEval.threshold }
      : null,
  };
}
