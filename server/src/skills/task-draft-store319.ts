// loop319 技能草稿人审接线（扫描突破①+③小步真落地）：
// task-draft309 逻辑叶此前无人引用——本模块给它待审存储与人审
// 口的装配面，生产者是 ask_teammate 专家团模板（draftSkill
// 明示 opt-in，见 tools/team.ts），人审面是 faces G5 技能组的
// /api/skills/task-drafts/*（与 teach 同段同序，托管整组不可达）。
//
// 纪律（承 task-draft309 文件头，不放宽）：
// - 待审 ≠ 入库 ≠ 启用：本表只存 pending-review/blocked 草稿；
//   批准经 reviewTaskDraft309 人审门后由 faces 按 SkillStore
//   draft 入册（status=draft，启用仍走既有四闸），批准成功才
//   从本表移除；入库失败待审件原样保留，不假装已批。
// - 归属隔离：每件带 ownerId，读/审只认本人（非本人与不存在
//   同码 404 由 faces 呈现，本表 getForOwner 直接不给）。
// - 去重：同 owner 同 fingerprint 只留一件（同任务重复起草
//   不刷屏待审列表），回既有件并明示 created:false。
// - 上限：每 owner 最多 50 件待审，满则拒收新件（不静默挤掉
//   旧件——挤掉＝替人删待审内容）；过期件（309 的 30 天 TTL）
//   在读/加时清扫并落盘，不冒充仍可批准。
// - loop341 频率上限 + 近似去重窗口（全自动触发登记项的安全
//   前置，现 opt-in 生产者同受益）：同 owner 同 kind 规范化
//   goal 相同（只差标点/空白/大小写）的草稿在 7 天窗口内只
//   留一件，回既有件 deduped:"near"（精确指纹 deduped:"exact"）；
//   每 owner 滚动 24 小时内新入待审最多 10 件，超则拒收
//   draft-rate-limit（不挤旧件、不静默丢——回执明示）。频率
//   只数仍在待审表内的件：已审移除的不计，如实边界（防的是
//   突发刷满待审表，不是终身配额）。去重判定在频率判定前：
//   重复起草不占频率额度。
// - loop342 审阅队列优先级 + 老化提醒：listForOwner 按
//   「临期可批 → 久候可批 → 普通可批 → 被阻断 → 已过期」
//   排序（同档到期早/起草早/id 定序），摘要带 tier/aging/
//   expiringSoon/等待天数/剩余天数供抽屉徽标提醒。只是
//   排序与提醒：不自动批准/拒绝/删除，人审门逐字不变；
//   被阻断件批不了、不占临期/久候提醒位，排在可批件之后
//   仍可见可拒绝/删除。
// - loop343 批量清理安全门：队列尾部被阻断/已过期件（本
//   来就不能批准）可由主人一次确认后批量丢弃，免逐件打开
//   拒绝/删除。安全门是纯函数单源判定：只有 blocked /
//   scan block / 已过期入选，还能批准的件（包括敏感件、
//   久候/临期件）永不入选；单次上限 20 件，逐件仍走既有
//   人审口、失败即停。绝不做批量批准——批准须逐件看正文
//   绑哈希、敏感件逐件勾选，批量批准会绕过人审门。
// - loop344 待审摘要人话导出：服务端单源纯函数把整表数成
//   一句话摘要的原料（可批/临期/久候/不能批准/敏感待确认/
//   技能与避坑件数 + 下一步建议码），抽屉呈现人话并可复制
//   标题+状态清单。摘要只数件数与状态，绝不带正文/哈希/
//   指纹；只是呈现，不自动批准/拒绝/删除，人审门逐字不变。
// - loop345 待审筛选面：服务端单源纯函数给每件打筛选标
//   （可批/临期/久候/敏感/不能批准/技能/避坑），抽屉按标
//   筛选 + 按标题查找，免在最多 50 张卡里逐张翻。筛选只
//   藏卡片：不批准/拒绝/删除，摘要与批量清理仍按全表算，
//   人审门逐字不变；敏感/临期/久候只标可批件（与摘要同
//   口径，批不了的不抢提醒位）。
// - loop346 待审临期续期：临期（距过期 ≤7 天）的可批草稿可
//   由主人手动再留 30 天，免得没空审就被清扫、或被迫仓促
//   批准。总寿命封顶起草后 90 天（至多续两次），防陈年草稿
//   无限续命；被阻断/已过期/还早/已达上限一律拒收并明示
//   原因。续期只改 expiresAt：不批准、不入库、不启用，人审
//   门逐字不变；默认不自动续期。
// - loop347 待审批量续期：临期可批件攒了好几件时，主人一次
//   确认后逐件走既有续期口都再留 30 天，免逐张卡点。批量门
//   是纯函数单源判定（复用 loop346 续期门逐件分类）：只有
//   临期可批入选，还早/被阻断/已过期/已达上限永不入选并
//   分开计数供呈现面如实说明；单次上限 20 件。绝不做批量
//   批准——续期只改到期日，批准仍须逐件看正文绑哈希。
// - loop348 待审按来源筛选：卡片早有出处徽标（普通任务/
//   专家团/委派任务/目标步骤/并行对比），但 loop345 筛选
//   只有状态/种类标，主人想只看某来源来的件仍要逐张翻。
//   来源分类收口为本叶纯函数单源（sourceDetail → 枚举，
//   未知归 task 不猜），摘要带 origin348，网关与自己既有
//   派生对账、前端只按标筛选。筛选只藏卡片：不批准/拒绝/
//   删除，摘要与批量面仍按全表算，人审门逐字不变；原始
//   sourceDetail 不出网关。
// - loop349 待审来源×状态叠加筛选：348 来源与 345 状态此前
//   共用一个单选槽，主人不能「只看专家团来的快到期件」。
//   叠加语义收口本叶纯函数单源（两维 AND、未知选择归全部
//   不猜不藏光、缺标不冒充命中），抽屉两排 chips 各自独立
//   切换、计数按另一维+标题查找算。筛选只藏卡片：不批准/
//   拒绝/删除，摘要与批量面仍按全表算，人审门逐字不变，
//   绝不批量批准、默认不开启任何自动行为。
// - loop350 待审筛选多选：349 两维各单选，主人不能「快到期
//   和久候的一起看」或「专家团和委派任务来的都留」。多选语义
//   收口本叶纯函数单源（同维 OR、跨维 AND、未知/all 丢弃不
//   猜、单字符串旧选择兼容、缺标不冒充命中），抽屉两排 chips
//   各自点选切换。筛选只藏卡片：不批准/拒绝/删除，摘要与
//   批量面仍按全表算，人审门逐字不变，绝不批量批准、默认
//   不开启任何自动行为。
// - loop351 待审状态筛选交集模式：350 同维多选只有 OR，主人
//   不能只看「敏感且快到期」这种同维交集（OR 给的是并集、
//   越筛越多）。交集语义收口本叶纯函数单源：状态维可选
//   any（默认，350 行为逐字不变）/all（所选标记全部带才
//   显示），未知模式归 any 不猜；来源维每件只有一个来源、
//   交集恒空，仍 OR 并明示。抽屉状态排选满 2 个才出现模式
//   切换，互斥标记交集为空时走既有无匹配+清除出口。筛选只
//   藏卡片：不批准/拒绝/删除，摘要与批量面仍按全表算，人审
//   门逐字不变，绝不批量批准、默认不开启任何自动行为。
// - loop352 待审筛选排除模式：351 交集后筛选只有「只看
//   所选」，主人不能「先把敏感的藏起来、先审普通的」或
//   「专家团来的先不看」。排除语义收口本叶纯函数单源：
//   状态排与来源排各自可藏起所选（默认只看，351 行为逐
//   字不变；只有布尔 true 才算排除，未知值归只看不猜），
//   状态维藏起口径随 any/all（any=带任一所选标记就藏、
//   all=同时带全部所选标记才藏），两维之间仍 AND。抽屉
//   每排选了才出现只看/藏起切换，选空自动回只看。筛选
//   只藏卡片：不批准/拒绝/删除，摘要与批量面仍按全表
//   算，人审门逐字不变，绝不批量批准、默认不开启任何
//   自动行为。
// - loop353 待审排序方式：352 后筛选布尔面已齐（OR/AND/
//   NOT），但卡片只有 342 推荐队列序一种排法，主人不能
//   「等最久的排最前面」或「最新的先看」。排序语义收口
//   本叶纯函数单源：recommended（默认，服务端队列序逐字
//   不变）/expiring（到期早先）/waiting（起草早=等最久
//   先）/newest（起草晚先），未知模式归 recommended 不
//   猜；同键按另一时间键再按原序定序，时间腐败排最后不
//   冒充。抽屉排序 chips 与筛选同门出现（≥4 件或已筛/
//   已换排法），非推荐时明示只是换排法。排序只重排已显
//   示的卡片：不藏件、不批准/拒绝/删除，摘要与批量面仍
//   按全表算，人审门逐字不变，绝不批量批准、默认不开启
//   任何自动行为。
// - loop354 待审分组显示：353 后筛选（OR/AND/NOT）与四
//   种排法已齐，但卡片仍是一长串，主人想「专家团来的放
//   一段、委派的放一段」或「技能与避坑分开看」只能逐张
//   翻徽标，或用筛选把其余藏掉。分组语义收口本叶纯函数
//   单源：none（默认，不分组、353 行为逐字不变）/origin
//   （按来源分段，未知来源归 unknown 段不猜）/kind（技能
//   与避坑分段），未知模式归 none 不猜；组序固定、组内
//   保持当前排法（与 353 排序叠加不打架）、空组不出现。
//   抽屉分组 chips 与筛选同门出现（≥4 件或已筛/已换排
//   法/已分组），按来源分组只在来源标全行齐时提供（旧
//   网关不猜来源），分组时每段出段头（复用来源/类型标
//   签+件数）并明示只是分段。分组只分段已显示的卡片：
//   不藏件、不批准/拒绝/删除，摘要与批量面仍按全表算，
//   人审门逐字不变，绝不批量批准、默认不分组、批准仍只
//   入 draft 册不自动启用（默认不入库/不启用不变）。
// - loop355 待审按到期紧迫度分组：354 分组只有来源/类型
//   两维，主人想「已过期的放一段、快到期的放一段、还早
//   的放一段」仍只能用筛选把其余藏掉或逐张看到期标。给
//   354 分组语义加第三维 expiry（同一纯函数单源）：已过
//   期（与卡片 expired 口径同：expiresAt < now）/24 小时
//   内到期（now ≤ expiresAt ≤ now+24h，恰在 now 算临
//   期不算过期）/24 小时后到期三段固定序，到期时间缺失
//   或非有限数归 unknown 段排最后、不冒充任何一段；now
//   可注入（呈现面一次渲染取一个 now、三段同刻判定不漂
//   移），缺席取 Date.now()。默认仍不分组（none=354 行
//   为逐字不变），只分段加段头：不藏件、不批准/拒绝/删
//   除，摘要与批量面仍按全表算，人审门逐字不变，绝不批
//   量批准、批准仍只入 draft 册不自动启用（默认不入库/
//   不启用不变）。
// - loop356 待审分组段折叠/展开：354/355 分组后一段仍
//   可能占满屏（待审上限 50 件），主人只想先看已过期那
//   段时只能逐张滚过其余段，或用筛选把其余藏掉（看不见
//   全貌与件数）。折叠语义收口本叶纯函数单源：默认全展
//   开（折叠集为空=355 行为逐字不变），主人手动点段头
//   「折叠这一段」才把该段卡片收起，段头与件数留着、点
//   「展开这一段」即恢复；折叠键只认当前分组维的合法段
//   键（未知/重复/非数组丢弃不猜，不分组时无可折叠），
//   换分组维清空折叠集免得旧段悄悄藏着。折叠只收起已显
//   示的卡片：不改筛选计数口径、不批准/拒绝/删除，摘要
//   与批量面仍按全表算，人审门逐字不变，绝不批量批准、
//   批准仍只入 draft 册不自动启用（默认不入库/不启用不
//   变）。
// - loop357 待审分组段全部折叠/全部展开：356 逐段折叠后，
//   分组段多时（来源维至多七段）主人想只留段头看全貌、或
//   一次恢复全部卡片，仍要逐段点。全部折叠只折当前已显示
//   的段（present 段键，筛选后露面的那些；没露面的段不预
//   先藏起，之后露面仍展开），并保留此前已折的段；全部展
//   开清空折叠集。未知动作不猜、原样保留归一后的折叠集。
//   只收起/恢复卡片显示：段头与件数留着，不改筛选计数口
//   径、不批准/拒绝/删除，摘要与批量面仍按全表算，人审门
//   逐字不变，绝不批量批准、默认全展开不变、批准仍只入
//   draft 册不自动启用（默认不入库/不启用不变）。
// - loop358 待审折叠段头最急提示：356 逐段折叠 + 357 全
//   部折叠后，折叠段头只剩标签与件数，主人看不出哪段藏着
//   快到期/等太久/敏感/不能批准的件，只能逐段展开找。折叠
//   段头补一条最急提示（纯函数按 342 队列优先级取一：临
//   期可批报最快到期剩余天数 → 久候可批报等得最久天数 →
//   敏感可批报件数 → 不能批准报件数 → 其余可批报最早到期
//   剩余天数；到期时间腐败的件不冒充任何一档）。只在折叠
//   段头多显示一行字：展开段头逐字不变、默认全展开不变，
//   不改筛选计数口径、不批准/拒绝/删除，摘要与批量面仍按
//   全表算，人审门逐字不变，绝不批量批准、批准仍只入
//   draft 册不自动启用（默认不入库/不启用不变）。
// - 落盘：data/task-drafts.json 整表原子替换（persist-guard，
//   与 skills/teach 名册同纹路）；载入逐件复算 contentHash，
//   坏表响亮抛错拒绝带病启动。restoreFrom 不触发 onPersist。

import { createHash } from "node:crypto";
import { loadPersistedStore, notifyPersistHook, writeSnapshotAtomic } from "../runtime/persist-guard.js";
import type { TaskDraft309 } from "./task-draft309.js";

/** 每 owner 待审上限：满则拒收，不挤掉旧件。 */
export const TASK_DRAFT_PENDING_CAP319 = 50;
/** loop341 近似去重窗口：同 owner/kind/规范化 goal 7 天内只留一件。 */
export const TASK_DRAFT_NEAR_DEDUP_WINDOW_MS341 = 7 * 24 * 60 * 60 * 1000;
/** loop341 频率窗口与上限：每 owner 滚动 24 小时新入待审最多 10 件。 */
export const TASK_DRAFT_RATE_WINDOW_MS341 = 24 * 60 * 60 * 1000;
export const TASK_DRAFT_RATE_CAP341 = 10;
/** loop342 久候线：可批草稿等满 7 天标 aging 提醒先审。 */
export const TASK_DRAFT_AGING_AFTER_MS342 = 7 * 24 * 60 * 60 * 1000;
/** loop342 临期线：可批草稿距过期 ≤3 天标 expiringSoon。 */
export const TASK_DRAFT_EXPIRING_SOON_MS342 = 3 * 24 * 60 * 60 * 1000;
/** loop343 批量清理单次上限：逐件走既有审阅口，防一次
 * 确认清掉整表（待审上限 50）；超出的留在表里下次再清。 */
export const TASK_DRAFT_BULK_DISCARD_CAP343 = 20;
/** loop346 续期窗口：距过期 ≤7 天才可续（还早的不添噪音，
 * 与久候线同为 7 天口径）。 */
export const TASK_DRAFT_EXTEND_WINDOW_MS346 = 7 * 24 * 60 * 60 * 1000;
/** loop346 单次续期步长：再留 30 天（同初始 TTL）。 */
export const TASK_DRAFT_EXTEND_STEP_MS346 = 30 * 24 * 60 * 60 * 1000;
/** loop346 总寿命上限：expiresAt 不得超过起草后 90 天
 * （至多续两次），防陈年草稿无限续命绕过过期清扫。 */
export const TASK_DRAFT_EXTEND_MAX_TOTAL_MS346 = 90 * 24 * 60 * 60 * 1000;
/** loop347 批量续期单次上限：逐件走既有续期口，防一次确认
 * 动整表（待审上限 50）；超出的留在表里下次再续。 */
export const TASK_DRAFT_BULK_EXTEND_CAP347 = 20;

export interface PendingTaskDraft319 {
  ownerId: string;
  /** 出处（如 expert-team:research），只作人审面溯源标注。 */
  sourceDetail: string;
  draft: TaskDraft309;
}

export interface TaskDraftPendingSnapshot319 {
  version: 1;
  records: PendingTaskDraft319[];
}

export type TaskDraftAddResult319 =
  | { ok: true; record: PendingTaskDraft319; created: boolean;
      deduped?: "exact" | "near" }
  | { ok: false; reason: "pending-cap" | "draft-rate-limit" };

/** loop341 近似去重键：goal 只留字母/数字并小写（标点/空白/
 * 大小写差异不算新草稿）；太短（<4）不做近似判定，防误并。 */
function nearDedupKey341(draft: TaskDraft309): string {
  const goal = String(draft.summary?.goal ?? "")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return goal.length >= 4 ? `${draft.kind}\u0000${goal}` : "";
}

/** loop342 审阅优先级（纯函数，now 注入）：tier 越小越先审
 * ——0 临期可批、1 久候可批、2 普通可批、3 被阻断（批不了，
 * 只剩拒绝/删除，不抢可批件的提醒位）、4 已过期（列表读时
 * 已清扫，此档只兜纯函数调用方）。aging/expiringSoon 只标
 * 可批件；waitingDays 向下取整、daysLeft 向上取整（不足
 * 一天仍报 1，不报 0 吓人也不假装还有整天）。 */
export interface TaskDraftReviewPriority342 {
  tier: 0 | 1 | 2 | 3 | 4;
  aging: boolean;
  expiringSoon: boolean;
  waitingDays: number;
  daysLeft: number;
}
export function taskDraftReviewPriority342(
  draft: TaskDraft309,
  now: number,
): TaskDraftReviewPriority342 {
  const DAY = 24 * 60 * 60 * 1000;
  const blocked = draft.status === "blocked" || draft.scanVerdict === "block";
  const expired = now > draft.expiresAt;
  const actionable = !blocked && !expired;
  const aging = actionable
    && now - draft.createdAt >= TASK_DRAFT_AGING_AFTER_MS342;
  const expiringSoon = actionable
    && draft.expiresAt - now <= TASK_DRAFT_EXPIRING_SOON_MS342;
  const tier = expired ? 4 : blocked ? 3
    : expiringSoon ? 0 : aging ? 1 : 2;
  return {
    tier,
    aging,
    expiringSoon,
    waitingDays: Math.max(0, Math.floor((now - draft.createdAt) / DAY)),
    daysLeft: Math.max(0, Math.ceil((draft.expiresAt - now) / DAY)),
  };
}
/** loop342 队列排序：新数组不改原表；同档按到期早、起草早、
 * id 升序定序（确定性，刷新不跳位）。 */
export function sortTaskDraftReviewQueue342<
  T extends { draft: TaskDraft309 },
>(records: readonly T[], now: number): T[] {
  return [...records].sort((a, b) =>
    taskDraftReviewPriority342(a.draft, now).tier
      - taskDraftReviewPriority342(b.draft, now).tier
    || a.draft.expiresAt - b.draft.expiresAt
    || a.draft.createdAt - b.draft.createdAt
    || (a.draft.id < b.draft.id ? -1 : a.draft.id > b.draft.id ? 1 : 0));
}

/** loop343 批量清理入选判定（纯函数，now 注入）：只有
 * 本来就不能批准的件入选——被阻断（status/scan block）或
 * 已过期。还能批准的件永不入选，哪怕敏感/久候/临期；
 * 敏感但被阻断的件批不了，丢弃不绕过任何确认。 */
export function taskDraftBulkDiscardEligible343(
  draft: TaskDraft309,
  now: number,
): boolean {
  return draft.status === "blocked"
    || draft.scanVerdict === "block"
    || now > draft.expiresAt;
}
/** loop343 批量清理安全门（纯函数）：按输入序（队列序）
 * 收集入选 id、去重、截到单次上限；protectedCount 是被
 * 安全门挡下、绝不会被批量动到的可批件数，供呈现面如实
 * 说明。只算不删——删除仍由主人确认后逐件走人审口。 */
export interface TaskDraftBulkDiscardGate343 {
  eligibleIds: string[];
  eligibleTotal: number;
  blockedCount: number;
  expiredCount: number;
  protectedCount: number;
  capped: boolean;
}
export function taskDraftBulkDiscardGate343<
  T extends { draft: TaskDraft309 },
>(
  records: readonly T[],
  now: number,
  cap: number = TASK_DRAFT_BULK_DISCARD_CAP343,
): TaskDraftBulkDiscardGate343 {
  const seen = new Set<string>();
  const eligible: string[] = [];
  let blockedCount = 0;
  let expiredCount = 0;
  let protectedCount = 0;
  for (const r of records) {
    if (seen.has(r.draft.id)) continue;
    seen.add(r.draft.id);
    if (!taskDraftBulkDiscardEligible343(r.draft, now)) {
      protectedCount++;
    } else if (now > r.draft.expiresAt) {
      expiredCount++;
      eligible.push(r.draft.id);
    } else {
      blockedCount++;
      eligible.push(r.draft.id);
    }
  }
  const limit = Math.max(0, Math.floor(cap));
  return {
    eligibleIds: eligible.slice(0, limit),
    eligibleTotal: eligible.length,
    blockedCount,
    expiredCount,
    protectedCount,
    capped: eligible.length > limit,
  };
}

/** loop344 待审摘要（纯函数，now 注入）：把待审表数成呈现面
 * 一句话人话的原料。分类口径与队列/批量门同源：已过期优先
 * 分类（过期又阻断只算过期），被阻断（status/scan block 且
 * 未过期）单列，可批＝未阻断未过期；临期/久候/敏感只数可批
 * 件（批不了的不抢提醒位，敏感被阻断不算「待确认」）。
 * nextAction 只是建议呈现码：先审临期→先审久候→逐件审→
 * 只剩不能批准的建议清理→空表无事。只数不改表、不带正文。 */
export type TaskDraftReviewNext344 =
  | "review-expiring" | "review-aging" | "review"
  | "clean-blocked" | "none";
export interface TaskDraftReviewDigest344 {
  total: number;
  actionable: number;
  blocked: number;
  expired: number;
  sensitiveActionable: number;
  expiringSoon: number;
  aging: number;
  skill: number;
  pitfall: number;
  bulkDiscardEligible: number;
  /** 可批件里最快到期的剩余天数（向上取整）；无可批件 null。 */
  soonestDaysLeft: number | null;
  /** 可批件里等得最久的天数（向下取整）；无可批件 0。 */
  longestWaitingDays: number;
  nextAction: TaskDraftReviewNext344;
}
export function taskDraftReviewDigest344<
  T extends { draft: TaskDraft309 },
>(records: readonly T[], now: number): TaskDraftReviewDigest344 {
  const seen = new Set<string>();
  let total = 0, actionable = 0, blocked = 0, expired = 0;
  let sensitiveActionable = 0, expiringSoon = 0, aging = 0;
  let skill = 0, pitfall = 0, bulkDiscardEligible = 0;
  let soonestDaysLeft: number | null = null;
  let longestWaitingDays = 0;
  for (const r of records) {
    const d = r.draft;
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    total++;
    if (d.kind === "pitfall") pitfall++; else skill++;
    if (taskDraftBulkDiscardEligible343(d, now)) bulkDiscardEligible++;
    if (now > d.expiresAt) { expired++; continue; }
    if (d.status === "blocked" || d.scanVerdict === "block") {
      blocked++;
      continue;
    }
    actionable++;
    if (d.sensitive) sensitiveActionable++;
    const p = taskDraftReviewPriority342(d, now);
    if (p.expiringSoon) expiringSoon++;
    if (p.aging) aging++;
    if (soonestDaysLeft === null || p.daysLeft < soonestDaysLeft)
      soonestDaysLeft = p.daysLeft;
    if (p.waitingDays > longestWaitingDays)
      longestWaitingDays = p.waitingDays;
  }
  const nextAction: TaskDraftReviewNext344 =
    total === 0 ? "none"
    : expiringSoon > 0 ? "review-expiring"
    : aging > 0 ? "review-aging"
    : actionable > 0 ? "review"
    : "clean-blocked";
  return {
    total, actionable, blocked, expired, sensitiveActionable,
    expiringSoon, aging, skill, pitfall, bulkDiscardEligible,
    soonestDaysLeft, longestWaitingDays, nextAction,
  };
}

/** loop345 待审筛选标（纯函数，now 注入）：一件草稿在抽屉
 * 筛选面属于哪几类。口径与队列/批量门/摘要同源：已过期或
 * 被阻断＝cannot-approve（与 actionable 恰一），临期/久候/
 * 敏感只标可批件，kind 标恰一（skill/pitfall）。返回序固定
 * （枚举序），呈现面只按标筛选、不各自再判状态。 */
export type TaskDraftReviewFacet345 =
  | "actionable" | "expiring-soon" | "aging" | "sensitive"
  | "cannot-approve" | "skill" | "pitfall";
export const TASK_DRAFT_REVIEW_FACETS345:
  readonly TaskDraftReviewFacet345[] = [
    "actionable", "expiring-soon", "aging", "sensitive",
    "cannot-approve", "skill", "pitfall",
  ];
export function taskDraftReviewFacets345(
  draft: TaskDraft309,
  now: number,
): TaskDraftReviewFacet345[] {
  const facets: TaskDraftReviewFacet345[] = [];
  if (taskDraftBulkDiscardEligible343(draft, now)) {
    facets.push("cannot-approve");
  } else {
    facets.push("actionable");
    const p = taskDraftReviewPriority342(draft, now);
    if (p.expiringSoon) facets.push("expiring-soon");
    if (p.aging) facets.push("aging");
    if (draft.sensitive) facets.push("sensitive");
  }
  facets.push(draft.kind === "pitfall" ? "pitfall" : "skill");
  return facets;
}

/** loop346 续期门（纯函数，now 注入）：只有临期可批件可
 * 续。已过期优先分类（与摘要/筛选同口径），被阻断（批不
 * 了的续了也没用）、已达总寿命上限、还早（距过期 >7 天）
 * 依次拒收并给原因码。newExpiresAt = min(原到期+30 天,
 * 起草+90 天)，只算不改表——真正续期走 store.extendForOwner
 * （主人明示动作），绝不自动续。 */
export type TaskDraftExtendReason346 =
  | "ok" | "expired" | "blocked" | "cap-reached" | "not-yet";
export interface TaskDraftExtendGate346 {
  eligible: boolean;
  reason: TaskDraftExtendReason346;
  newExpiresAt: number | null;
}
export function taskDraftExtendGate346(
  draft: TaskDraft309,
  now: number,
): TaskDraftExtendGate346 {
  const no = (reason: TaskDraftExtendReason346): TaskDraftExtendGate346 =>
    ({ eligible: false, reason, newExpiresAt: null });
  if (now > draft.expiresAt) return no("expired");
  if (draft.status === "blocked" || draft.scanVerdict === "block")
    return no("blocked");
  if (draft.expiresAt >= draft.createdAt + TASK_DRAFT_EXTEND_MAX_TOTAL_MS346)
    return no("cap-reached");
  if (draft.expiresAt - now > TASK_DRAFT_EXTEND_WINDOW_MS346)
    return no("not-yet");
  return {
    eligible: true,
    reason: "ok",
    newExpiresAt: Math.min(
      draft.expiresAt + TASK_DRAFT_EXTEND_STEP_MS346,
      draft.createdAt + TASK_DRAFT_EXTEND_MAX_TOTAL_MS346),
  };
}
export type TaskDraftExtendResult346 =
  | { ok: true; record: PendingTaskDraft319; expiresAt: number }
  | { ok: false; reason: Exclude<TaskDraftExtendReason346, "ok"> | "not-found" };

/** loop347 批量续期安全门（纯函数，now 注入）：按输入序
 * （队列序）逐件过 loop346 续期门，只有临期可批入选，
 * 去重、截到单次上限；还早/被阻断/已过期/已达上限分开
 * 计数（分类口径与续期门同源，已过期优先），供呈现面
 * 如实说明哪些不会被动。只算不续——续期仍由主人确认后
 * 逐件走既有审阅口 decision extend，服务端逐件再判一次。 */
export interface TaskDraftBulkExtendGate347 {
  eligibleIds: string[];
  eligibleTotal: number;
  notYetCount: number;
  blockedCount: number;
  expiredCount: number;
  capReachedCount: number;
  capped: boolean;
}
export function taskDraftBulkExtendGate347<
  T extends { draft: TaskDraft309 },
>(
  records: readonly T[],
  now: number,
  cap: number = TASK_DRAFT_BULK_EXTEND_CAP347,
): TaskDraftBulkExtendGate347 {
  const seen = new Set<string>();
  const eligible: string[] = [];
  let notYetCount = 0, blockedCount = 0;
  let expiredCount = 0, capReachedCount = 0;
  for (const r of records) {
    if (seen.has(r.draft.id)) continue;
    seen.add(r.draft.id);
    const reason = taskDraftExtendGate346(r.draft, now).reason;
    if (reason === "ok") eligible.push(r.draft.id);
    else if (reason === "not-yet") notYetCount++;
    else if (reason === "blocked") blockedCount++;
    else if (reason === "expired") expiredCount++;
    else capReachedCount++;
  }
  const limit = Math.max(0, Math.floor(cap));
  return {
    eligibleIds: eligible.slice(0, limit),
    eligibleTotal: eligible.length,
    notYetCount, blockedCount, expiredCount, capReachedCount,
    capped: eligible.length > limit,
  };
}

/** loop348 待审来源分类（纯函数）：sourceDetail → 来源枚举，
 * 与网关 loop327 出处派生同口径收口单源——专家团带模板名
 * 前缀 expert-team:，普通/委派/目标步骤/并行对比为定值，
 * 其余（含非字符串/未知旧件）归 task 不猜来源。呈现面只按
 * 此标筛选与标徽标，原始 sourceDetail 不出网关。 */
export type TaskDraftOrigin348 =
  | "ordinary-task" | "expert-team" | "delegated-task"
  | "goal-step" | "parallel-compare" | "task";
export const TASK_DRAFT_ORIGINS348:
  readonly TaskDraftOrigin348[] = [
    "ordinary-task", "expert-team", "delegated-task",
    "goal-step", "parallel-compare", "task",
  ];
export function taskDraftOrigin348(
  sourceDetail: unknown,
): TaskDraftOrigin348 {
  if (typeof sourceDetail !== "string") return "task";
  if (sourceDetail.startsWith("expert-team:")) return "expert-team";
  if (sourceDetail === "ordinary-ask") return "ordinary-task";
  if (sourceDetail === "delegated-task") return "delegated-task";
  if (sourceDetail === "goal-step") return "goal-step";
  if (sourceDetail === "parallel-compare") return "parallel-compare";
  return "task";
}

/** loop349 待审叠加筛选（纯函数）：来源维（348）与状态维
 * （345）两维 AND——两维都选了只留同时满足的件，任一维
 * 选 all 只按另一维筛。选择值未知/非字符串归 all（不猜、
 * 不把整表藏光）；选了具体状态但该件无筛选标（旧网关）
 * 不冒充命中。呈现面只按此语义藏卡片，不审任何件。 */
export interface TaskDraftFilterSelection349 {
  facet: TaskDraftReviewFacet345 | "all";
  origin: TaskDraftOrigin348 | "all";
}
export function taskDraftFilterSelection349(
  facetSel: unknown,
  originSel: unknown,
): TaskDraftFilterSelection349 {
  return {
    facet: (TASK_DRAFT_REVIEW_FACETS345 as readonly unknown[])
      .includes(facetSel)
      ? facetSel as TaskDraftReviewFacet345 : "all",
    origin: (TASK_DRAFT_ORIGINS348 as readonly unknown[])
      .includes(originSel)
      ? originSel as TaskDraftOrigin348 : "all",
  };
}
export function taskDraftFilterMatch349(
  facets: readonly unknown[] | null | undefined,
  origin: unknown,
  facetSel: unknown,
  originSel: unknown,
): boolean {
  const sel = taskDraftFilterSelection349(facetSel, originSel);
  if (sel.facet !== "all"
    && !(Array.isArray(facets) && facets.includes(sel.facet)))
    return false;
  if (sel.origin !== "all" && origin !== sel.origin) return false;
  return true;
}

/** loop350 待审筛选多选（纯函数）：状态维（345）与来源维
 * （348）各自可多选——同维满足任意一个即命中（OR），两维
 * 之间须同时满足（AND，承 349）。选择接受数组或单字符串
 * （旧单选兼容）；未知值与 "all" 丢弃、去重保序，全丢弃
 * 即该维不筛（不猜、不把整表藏光）；选了具体状态但该件
 * 无筛选标（旧网关）不冒充命中。呈现面只按此语义藏卡片，
 * 不审任何件。 */
export interface TaskDraftFilterSelection350 {
  facets: TaskDraftReviewFacet345[];
  origins: TaskDraftOrigin348[];
}
function normalizeFilterSel350<T extends string>(
  sel: unknown,
  allowed: readonly T[],
): T[] {
  const raw: unknown[] = Array.isArray(sel) ? sel
    : typeof sel === "string" && sel !== "all" ? [sel] : [];
  const out: T[] = [];
  for (const v of raw) {
    if ((allowed as readonly unknown[]).includes(v)
      && !out.includes(v as T)) out.push(v as T);
  }
  return out;
}
export function taskDraftFilterSelection350(
  facetSel: unknown,
  originSel: unknown,
): TaskDraftFilterSelection350 {
  return {
    facets: normalizeFilterSel350(facetSel, TASK_DRAFT_REVIEW_FACETS345),
    origins: normalizeFilterSel350(originSel, TASK_DRAFT_ORIGINS348),
  };
}
export function taskDraftFilterMatch350(
  facets: readonly unknown[] | null | undefined,
  origin: unknown,
  facetSel: unknown,
  originSel: unknown,
): boolean {
  const sel = taskDraftFilterSelection350(facetSel, originSel);
  if (sel.facets.length > 0
    && !(Array.isArray(facets)
      && sel.facets.some((f) => facets.includes(f))))
    return false;
  if (sel.origins.length > 0
    && !(sel.origins as readonly unknown[]).includes(origin))
    return false;
  return true;
}

/** loop351 待审状态筛选交集模式（纯函数）：承 350 多选——
 * 状态维（345）可选满足方式：any=满足任意一个（默认，
 * 350 行为不变），all=所选标记全部带才命中（「敏感且快
 * 到期」同维交集）。未知模式归 any（不猜、不把整表藏
 * 光）；只选 0/1 个标记时两模式等价。来源维每件只有一个
 * 来源、交集恒空，仍 OR；两维之间仍 AND（承 349/350）。
 * 选了具体状态但该件无筛选标（旧网关）不冒充命中。呈现
 * 面只按此语义藏卡片，不审任何件。 */
export type TaskDraftFilterMode351 = "any" | "all";
export function taskDraftFilterMode351(
  mode: unknown,
): TaskDraftFilterMode351 {
  return mode === "all" ? "all" : "any";
}
export function taskDraftFilterMatch351(
  facets: readonly unknown[] | null | undefined,
  origin: unknown,
  facetSel: unknown,
  originSel: unknown,
  facetMode: unknown,
): boolean {
  const sel = taskDraftFilterSelection350(facetSel, originSel);
  if (sel.facets.length > 0) {
    if (!Array.isArray(facets)) return false;
    const hit = taskDraftFilterMode351(facetMode) === "all"
      ? sel.facets.every((f) => facets.includes(f))
      : sel.facets.some((f) => facets.includes(f));
    if (!hit) return false;
  }
  if (sel.origins.length > 0
    && !(sel.origins as readonly unknown[]).includes(origin))
    return false;
  return true;
}

/** loop352 待审筛选排除模式（纯函数）：承 351——状态维与
 * 来源维各自可反选：只看所选（默认，351 行为不变）或藏起
 * 所选（「先把敏感的藏起来、先审普通的」）。只有布尔 true
 * 才算排除，未知/缺席归只看（不猜、不把整表藏光）；该维
 * 没选任何项时排除不起作用。状态维藏起口径随 351 模式：
 * any=带任一所选标记就藏，all=同时带全部所选标记才藏
 * （只藏「敏感且快到期」那批）；来源维藏起来自所选来源
 * 的件；两维之间仍 AND（承 349/350/351）。选了具体状态
 * 但该件无筛选标、或选了来源但该件来源不在枚举内（旧网
 * 关/腐败行），两种方向都不冒充命中/不命中。呈现面只按
 * 此语义藏卡片，不审任何件。 */
export function taskDraftFilterExclude352(
  exclude: unknown,
): boolean {
  return exclude === true;
}
export function taskDraftFilterMatch352(
  facets: readonly unknown[] | null | undefined,
  origin: unknown,
  facetSel: unknown,
  originSel: unknown,
  facetMode: unknown,
  facetExclude: unknown,
  originExclude: unknown,
): boolean {
  const sel = taskDraftFilterSelection350(facetSel, originSel);
  if (sel.facets.length > 0) {
    if (!Array.isArray(facets)) return false;
    const hit = taskDraftFilterMode351(facetMode) === "all"
      ? sel.facets.every((f) => facets.includes(f))
      : sel.facets.some((f) => facets.includes(f));
    /* 只看时没命中藏、藏起时命中藏：hit 与排除开关同值
       即不显示。 */
    if (hit === taskDraftFilterExclude352(facetExclude))
      return false;
  }
  if (sel.origins.length > 0) {
    if (!(TASK_DRAFT_ORIGINS348 as readonly unknown[])
      .includes(origin)) return false;
    const hit = (sel.origins as readonly unknown[])
      .includes(origin);
    if (hit === taskDraftFilterExclude352(originExclude))
      return false;
  }
  return true;
}

/** loop353 待审排序方式（纯函数）：承 342 队列序——默认
 * recommended 即服务端队列序原样（342 行为不变）；主人可
 * 换 expiring（到期早先）/waiting（起草早、等最久先）/
 * newest（起草晚、最新先）。未知/缺席模式归 recommended
 * （不猜、不乱排）；同主时间键按另一时间键、再按原序定
 * 序（稳定）；时间不是有限数（腐败行）排最后、不冒充快
 * 到期/等最久/最新。不改原表、回新数组。呈现面只按此语
 * 义重排已显示的卡片，不藏件、不审任何件。 */
export type TaskDraftSortMode353 =
  "recommended" | "expiring" | "waiting" | "newest";
export function taskDraftSortMode353(
  mode: unknown,
): TaskDraftSortMode353 {
  return mode === "expiring" || mode === "waiting"
    || mode === "newest" ? mode : "recommended";
}
export function taskDraftSort353<
  T extends { createdAt: unknown; expiresAt: unknown },
>(rows: readonly T[], mode: unknown): T[] {
  const m = taskDraftSortMode353(mode);
  const asc = (v: unknown): number =>
    typeof v === "number" && Number.isFinite(v) ? v : Infinity;
  const decorated = rows.map((r, i) => ({ r, i }));
  if (m !== "recommended") {
    decorated.sort((a, b) => {
      const ka = m === "expiring" ? asc(a.r.expiresAt)
        : m === "waiting" ? asc(a.r.createdAt)
        : (typeof a.r.createdAt === "number"
            && Number.isFinite(a.r.createdAt)
            ? -a.r.createdAt : Infinity);
      const kb = m === "expiring" ? asc(b.r.expiresAt)
        : m === "waiting" ? asc(b.r.createdAt)
        : (typeof b.r.createdAt === "number"
            && Number.isFinite(b.r.createdAt)
            ? -b.r.createdAt : Infinity);
      if (ka !== kb) return ka < kb ? -1 : 1;
      const sa = m === "expiring" ? asc(a.r.createdAt)
        : asc(a.r.expiresAt);
      const sb = m === "expiring" ? asc(b.r.createdAt)
        : asc(b.r.expiresAt);
      if (sa !== sb) return sa < sb ? -1 : 1;
      return a.i - b.i;
    });
  }
  return decorated.map((d) => d.r);
}

/** loop354 待审分组显示（纯函数）：承 353 排序——默认
 * none 即不分组、已显示卡片原样一段（353 行为不变）；主
 * 人可换 origin（按来源分段）/kind（技能与避坑分段）。
 * 未知/缺席模式归 none（不猜、不乱分）；来源不在既有六
 * 类枚举内（缺标/腐败行）归 unknown 段排最后、不冒充任
 * 何来源；kind 非 pitfall 归 skill（与卡片类型标同口
 * 径）。组序固定（来源同筛选 chips 序、unknown 最后；
 * 类型技能在前），组内保持入表顺序（即当前排法），空组
 * 不出现，不丢件不添件、不改原表。呈现面只按此语义给已
 * 显示的卡片分段加段头，不藏件、不审任何件。 */
export type TaskDraftGroupMode354 =
  "none" | "origin" | "kind" | "expiry";
export function taskDraftGroupMode354(
  mode: unknown,
): TaskDraftGroupMode354 {
  return mode === "origin" || mode === "kind" || mode === "expiry"
    ? mode : "none";
}
/** loop355 到期紧迫度三段（纯函数）：承 354 分组加第三维
 * expiry——expired（expiresAt < now，与卡片 expired 同口
 * 径）/due-soon（now ≤ expiresAt ≤ now+24h）/later
 * （> now+24h）固定序；到期时间缺失/非有限数归 unknown
 * 段最后、不冒充任何一段。now 可注入保证一次渲染三段同
 * 刻判定，缺席/非有限取 Date.now()。只分段，不藏件不审
 * 任何件。 */
export const TASK_DRAFT_EXPIRY_BAND_ORDER355 = [
  "expired", "due-soon", "later", "unknown",
] as const;
export function taskDraftExpiryBand355(
  row: { expiresAt?: unknown },
  now?: unknown,
): string {
  const t = typeof now === "number" && Number.isFinite(now)
    ? now : Date.now();
  const exp = row.expiresAt;
  if (typeof exp !== "number" || !Number.isFinite(exp))
    return "unknown";
  if (exp < t) return "expired";
  return exp <= t + 24 * 60 * 60 * 1000 ? "due-soon" : "later";
}
const TASK_DRAFT_GROUP_ORIGIN_ORDER354 = [
  "ordinary-task", "expert-team", "delegated-task",
  "goal-step", "parallel-compare", "task", "unknown",
] as const;
export function taskDraftGroupKey354(
  row: { origin348?: unknown; kind?: unknown; expiresAt?: unknown },
  mode: unknown,
  now?: unknown,
): string {
  const m = taskDraftGroupMode354(mode);
  if (m === "origin") {
    return typeof row.origin348 === "string"
      && (TASK_DRAFT_GROUP_ORIGIN_ORDER354 as readonly string[])
        .includes(row.origin348) && row.origin348 !== "unknown"
      ? row.origin348 : "unknown";
  }
  if (m === "kind") return row.kind === "pitfall" ? "pitfall" : "skill";
  if (m === "expiry") return taskDraftExpiryBand355(row, now);
  return "none";
}
export function taskDraftGroup354<
  T extends {
    origin348?: unknown; kind?: unknown; expiresAt?: unknown;
  },
>(
  rows: readonly T[],
  mode: unknown,
  now?: unknown,
): { key: string; rows: T[] }[] {
  const m = taskDraftGroupMode354(mode);
  if (!rows.length) return [];
  if (m === "none") return [{ key: "none", rows: [...rows] }];
  const order: readonly string[] = m === "origin"
    ? TASK_DRAFT_GROUP_ORIGIN_ORDER354
    : m === "expiry" ? TASK_DRAFT_EXPIRY_BAND_ORDER355
    : ["skill", "pitfall"];
  const groups: { key: string; rows: T[] }[] = [];
  for (const key of order) {
    const inGroup = rows.filter(
      (r) => taskDraftGroupKey354(r, m, now) === key);
    if (inGroup.length) groups.push({ key, rows: inGroup });
  }
  return groups;
}

/** loop356 待审分组段折叠/展开（纯函数）：承 354/355 分
 * 组——默认全展开（折叠集为空即 355 行为不变）；主人手
 * 动折叠某段只把该段卡片收起，段头与件数留着。合法段键
 * 按当前分组维固定（来源六类+unknown、类型 skill/
 * pitfall、到期三段+unknown；不分组无可折叠），折叠集
 * 只认合法键：未知/重复丢弃、非数组归空，不猜。折叠只
 * 收起已显示的卡片：不藏段头、不改件数口径、不审任何
 * 件，摘要与批量面仍按全表算。 */
export function taskDraftGroupKeys356(mode: unknown): string[] {
  const m = taskDraftGroupMode354(mode);
  if (m === "origin") return [...TASK_DRAFT_GROUP_ORIGIN_ORDER354];
  if (m === "expiry") return [...TASK_DRAFT_EXPIRY_BAND_ORDER355];
  if (m === "kind") return ["skill", "pitfall"];
  return [];
}
export function taskDraftCollapsedGroups356(
  mode: unknown,
  raw: unknown,
): string[] {
  const allowed = taskDraftGroupKeys356(mode);
  if (!allowed.length || !Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x === "string" && allowed.includes(x)
        && !out.includes(x)) out.push(x);
  }
  return out;
}
export function taskDraftGroupFold356<
  T extends {
    origin348?: unknown; kind?: unknown; expiresAt?: unknown;
  },
>(
  rows: readonly T[],
  mode: unknown,
  collapsed: unknown,
  now?: unknown,
): { key: string; rows: T[]; collapsed: boolean }[] {
  const folded = taskDraftCollapsedGroups356(mode, collapsed);
  return taskDraftGroup354(rows, mode, now).map((g) => ({
    key: g.key,
    rows: g.rows,
    collapsed: folded.includes(g.key),
  }));
}

/** loop357 待审分组段全部折叠/全部展开（纯函数）：承 356
 * 逐段折叠——fold-all 只折当前已显示的段（present 段键经
 * 356 归一：只认当前维合法键、未知/重复丢弃），并保留此
 * 前已折的段；没露面的段不预先藏起。expand-all 清空折叠
 * 集。未知动作不猜，原样返回归一后的当前折叠集。只收起/
 * 恢复卡片显示：段头件数留着、不改件数口径、不审任何
 * 件，摘要与批量面仍按全表算。 */
export function taskDraftFoldAll357(
  mode: unknown,
  present: unknown,
  current: unknown,
  action: unknown,
): string[] {
  if (action === "expand-all") return [];
  const cur = taskDraftCollapsedGroups356(mode, current);
  if (action !== "fold-all") return cur;
  const out = [...cur];
  for (const key of taskDraftCollapsedGroups356(mode, present)) {
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

/** loop358 待审折叠段头最急提示（纯函数，now 注入）：承
 * 356/357 折叠——折叠段头除标签与件数外，按 342 队列优先
 * 级报该段（当前已显示行）最急的一件事：expiring 临期可
 * 批（距过期 ≤3 天，同 342 临期线）报最快到期剩余天数
 * （向上取整，同 342 daysLeft）；waiting 久候可批（等满
 * 7 天，同 342 久候线）报等得最久天数（向下取整）；其后
 * sensitive 敏感可批件数、cannot-approve 不能批准件数
 * （被阻断或已过期，同 343 入选口径）；都没有则 soonest
 * 报其余可批件最早到期剩余天数。被阻断/已过期不抢临期/
 * 久候/敏感位（同 342/344/345 口径）；到期时间缺失/非有
 * 限数的件不冒充任何一档（被阻断件仍计不能批准）；空段/
 * 非数组回 null 不出提示。只算提示不改表：不藏件不审任
 * 何件，段头件数、显示计数、摘要与批量面仍按全表算。 */
export type TaskDraftFoldHintKind358 =
  | "expiring" | "waiting" | "sensitive"
  | "cannot-approve" | "soonest";
export interface TaskDraftFoldHint358 {
  kind: TaskDraftFoldHintKind358;
  n: number;
}
export function taskDraftFoldHint358(
  rows: readonly {
    status?: unknown; scanVerdict?: unknown;
    sensitive?: unknown; createdAt?: unknown;
    expiresAt?: unknown;
  }[],
  now?: unknown,
): TaskDraftFoldHint358 | null {
  if (!Array.isArray(rows)) return null;
  const t = typeof now === "number" && Number.isFinite(now)
    ? now : Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  let expiring: number | null = null;
  let waiting: number | null = null;
  let sensitive = 0;
  let cannot = 0;
  let soonest: number | null = null;
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const blocked = r.status === "blocked"
      || r.scanVerdict === "block";
    const exp = r.expiresAt;
    const expOk = typeof exp === "number" && Number.isFinite(exp);
    if (blocked || (expOk && t > (exp as number))) {
      cannot++;
      continue;
    }
    if (!expOk) continue;
    const daysLeft = Math.ceil(((exp as number) - t) / DAY);
    if (soonest === null || daysLeft < soonest) soonest = daysLeft;
    if ((exp as number) - t <= TASK_DRAFT_EXPIRING_SOON_MS342
        && (expiring === null || daysLeft < expiring))
      expiring = daysLeft;
    const created = r.createdAt;
    if (typeof created === "number" && Number.isFinite(created)
        && t - created >= TASK_DRAFT_AGING_AFTER_MS342) {
      const wait = Math.floor((t - created) / DAY);
      if (waiting === null || wait > waiting) waiting = wait;
    }
    if (r.sensitive === true) sensitive++;
  }
  if (expiring !== null) return { kind: "expiring", n: expiring };
  if (waiting !== null) return { kind: "waiting", n: waiting };
  if (sensitive > 0) return { kind: "sensitive", n: sensitive };
  if (cannot > 0) return { kind: "cannot-approve", n: cannot };
  if (soonest !== null) return { kind: "soonest", n: soonest };
  return null;
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

function isRecordShape(v: unknown): v is PendingTaskDraft319 {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  const d = r.draft as Record<string, unknown> | undefined;
  return typeof r.ownerId === "string" && r.ownerId.length > 0
    && typeof r.sourceDetail === "string"
    && !!d && typeof d === "object"
    && typeof d.id === "string" && d.id.length > 0
    && (d.kind === "skill" || d.kind === "pitfall")
    && (d.status === "pending-review" || d.status === "blocked")
    && d.stored === false && d.deletable === true
    && typeof d.createdAt === "number" && Number.isFinite(d.createdAt)
    && typeof d.expiresAt === "number" && Number.isFinite(d.expiresAt)
    && typeof d.content === "string" && d.content.length > 0
    && typeof d.contentHash === "string"
    && typeof d.fingerprint === "string" && d.fingerprint.length > 0
    && typeof d.sensitive === "boolean"
    && (d.scanVerdict === "allow" || d.scanVerdict === "warn-confirm" || d.scanVerdict === "block")
    && !!d.summary && typeof d.summary === "object";
}

export class TaskDraftPendingStore319 {
  private records: PendingTaskDraft319[] = [];
  private readonly onPersist: (() => void) | undefined;

  constructor(options: { onPersist?: () => void } = {}) {
    this.onPersist = options.onPersist;
  }

  private notifyPersist(): void {
    // 落盘钩子故障不回滚内存待审表（事实源优先，与名册同纪律）；
    // 装配侧 registryFlush 响亮记录，下一次变更整表重写自愈。
    notifyPersistHook(this, this.onPersist);
  }

  /** 清扫过期件；有清扫才落盘。返回清扫数。 */
  private sweepExpired(now: number): number {
    const before = this.records.length;
    this.records = this.records.filter((r) => now <= r.draft.expiresAt);
    const swept = before - this.records.length;
    if (swept > 0) this.notifyPersist();
    return swept;
  }

  add(
    ownerId: string,
    draft: TaskDraft309,
    sourceDetail: string,
    now: number,
  ): TaskDraftAddResult319 {
    this.sweepExpired(now);
    const existing = this.records.find(
      (r) => r.ownerId === ownerId && r.draft.fingerprint === draft.fingerprint,
    );
    if (existing)
      return { ok: true, record: existing, created: false, deduped: "exact" };
    /* loop341 近似去重：同任务换个说法/标点重复起草，窗口内
       回既有件，不刷待审列表（回执据 deduped 明示）。 */
    const nearKey = nearDedupKey341(draft);
    if (nearKey) {
      const near = this.records.find(
        (r) => r.ownerId === ownerId
          && now - r.draft.createdAt <= TASK_DRAFT_NEAR_DEDUP_WINDOW_MS341
          && nearDedupKey341(r.draft) === nearKey,
      );
      if (near)
        return { ok: true, record: near, created: false, deduped: "near" };
    }
    const mine = this.records.filter((r) => r.ownerId === ownerId);
    if (mine.length >= TASK_DRAFT_PENDING_CAP319)
      return { ok: false, reason: "pending-cap" };
    /* loop341 频率上限：突发连起草（如失败循环）不许一口气
       刷满待审表把真草稿挡在门外；拒收明示，不挤旧件。 */
    const recent = mine.filter(
      (r) => now - r.draft.createdAt < TASK_DRAFT_RATE_WINDOW_MS341,
    ).length;
    if (recent >= TASK_DRAFT_RATE_CAP341)
      return { ok: false, reason: "draft-rate-limit" };
    const record: PendingTaskDraft319 = {
      ownerId,
      sourceDetail: String(sourceDetail ?? "").slice(0, 200),
      draft,
    };
    this.records.push(record);
    this.notifyPersist();
    return { ok: true, record, created: true };
  }

  listForOwner(ownerId: string, now: number): PendingTaskDraft319[] {
    this.sweepExpired(now);
    /* loop342 审阅队列序（临期/久候可批在前、被阻断在后）：
       只改呈现顺序，不改表内存储序、不触发任何审阅动作。 */
    return sortTaskDraftReviewQueue342(
      this.records.filter((r) => r.ownerId === ownerId), now);
  }

  getForOwner(id: string, ownerId: string, now: number): PendingTaskDraft319 | undefined {
    this.sweepExpired(now);
    return this.records.find((r) => r.draft.id === id && r.ownerId === ownerId);
  }

  /** 批准入库成功/拒绝/删除后移除；非本人或不存在返回 false。 */
  removeForOwner(id: string, ownerId: string): boolean {
    const before = this.records.length;
    this.records = this.records.filter(
      (r) => !(r.draft.id === id && r.ownerId === ownerId),
    );
    if (this.records.length === before) return false;
    this.notifyPersist();
    return true;
  }

  /** loop346 主人手动续期：过续期门才改 expiresAt 并落盘；
   * 非本人/不存在回 not-found（与不存在同形），门拒收回
   * 原因码且不改表。只动到期日：正文/哈希/状态逐字不变，
   * 不批准、不入库、不启用。 */
  extendForOwner(
    id: string,
    ownerId: string,
    now: number,
  ): TaskDraftExtendResult346 {
    this.sweepExpired(now);
    const record = this.records.find(
      (r) => r.draft.id === id && r.ownerId === ownerId);
    if (!record) return { ok: false, reason: "not-found" };
    const gate = taskDraftExtendGate346(record.draft, now);
    if (!gate.eligible || gate.newExpiresAt === null)
      return { ok: false, reason: gate.reason === "ok" ? "not-yet" : gate.reason };
    record.draft.expiresAt = gate.newExpiresAt;
    this.notifyPersist();
    return { ok: true, record, expiresAt: gate.newExpiresAt };
  }

  snapshot(): TaskDraftPendingSnapshot319 {
    return { version: 1, records: this.records };
  }

  restoreFrom(snapshot: TaskDraftPendingSnapshot319): void {
    if (this.records.length > 0) {
      throw new Error("TaskDraftPendingStore319: restoreFrom requires an empty store (no silent merge)");
    }
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.records)) {
      throw new Error("TaskDraftPendingStore319: unrecognized snapshot shape (expected version 1)");
    }
    for (const record of snapshot.records) {
      if (!isRecordShape(record)) {
        throw new Error("TaskDraftPendingStore319: persisted pending draft has invalid shape; refusing to restore");
      }
      // 正文与哈希对不上＝待审内容被改过，人审门绑定失效，整表拒收。
      if (sha256(record.draft.content) !== record.draft.contentHash) {
        throw new Error(
          `TaskDraftPendingStore319: persisted content hash mismatch for draft "${record.draft.id}"; refusing to restore`,
        );
      }
    }
    this.records = [...snapshot.records];
  }
}

/** 整表落盘（原子替换）。写失败抛错，由调用方决定记录方式。 */
export function persistTaskDraftPending319(
  filePath: string,
  store: TaskDraftPendingStore319,
): void {
  writeSnapshotAtomic(filePath, () => store.snapshot());
}

/** 载入待审表：文件不存在＝空表首启；坏文件响亮抛错（见文件头）。 */
export function loadTaskDraftPending319(
  filePath: string,
  options: { onPersist?: (store: TaskDraftPendingStore319) => void } = {},
): TaskDraftPendingStore319 {
  return loadPersistedStore(
    filePath,
    (onPersist) => new TaskDraftPendingStore319({ onPersist }),
    (store) => options.onPersist?.(store),
    (detail) =>
      `TaskDraftPendingStore319: persisted task drafts at ${filePath} are not valid JSON (${detail()}); refusing to start with a corrupt pending table`,
  );
}
