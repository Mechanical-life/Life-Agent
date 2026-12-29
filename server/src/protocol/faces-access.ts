// protocol/faces 访问闸簇（decouple D14 自 faces.ts 逐字迁出，
// 行为不变）：托管 actor 的 faces 分级闸（hostedFaceAccessAllowed）
// + 名单作用域/规则归属判定（hostedApprovalScopeOwned /
// hostedApprovalRuleOwned）+ T33 face 路径前缀表（isT33FacePath）。
// 纯判定零状态零 I/O（归属判定只读调用方传入的 log.queryAudit）；
// faces.ts import 内部三名并再导出四名，导出面逐名不变，
// protocol/index 与 protocol/server 零改动。本文件不回引 faces。
import { EventTypes, type ActorRef } from "../kernel/events.js";
import type { EventLog } from "../kernel/event-log.js";
import type { ApprovalListRule } from "./lists.js";

/**
 * 托管 actor 的 faces 分级（T-84 批四十三，收普查 G-05）：此前
 * G1–G12 对托管（bw:）actor 与本地 actor 同等可达，隔离只在协议
 * 核心面。本闸是框架侧第二道分级：托管 actor 只许其租户本分内
 * 的面，其余一律按「面不存在」404（与未注入组的既有口径一致，
 * 不泄露该面在本装配里存在与否）。白名单（逐项依据见批四十三
 * 报告分级表）：
 *   · G4 工作区：仅当 workspace 以解析函数装配（按 actor 给租户
 *     根、undefined 即 404）时许；传实例的全 actor 共用形态无从
 *     分租户，托管一律拒。
 *   · 静态资产 GET（/api/avatars/、/api/provider-logos/ 文件）：
 *     渲染自家 Bot 卡片的头像链所需，只读、无状态。
 *   · G3 自家 Bot 三读（卡片/profile/avatar 解析）：路径 id 须与
 *     票据 botId 逐字一致（与 G3 handler 同一 decode 口径）；票据
 *     无 botId 时整组拒。
 *   · G3 自家 Bot 基础写（秘书档案同步口，2026-11-20 补）：PUT
 *     /api/bots/:id 本体（改名/persona 等注册表字段）同按路径 id
 *     与票据 botId 逐字一致放行——站点 /internal/tg/biz-bot 经托管
 *     票改自家秘书档案的唯一路径，此前缺此项使一切改名/改人设在
 *     分级面被伪装 404、同步永败。profile/avatar 子路径写仍拒
 *     （档案分区写有其自有面与闸，不经此口）；DELETE 仍拒。
 *   · 开通窄口（T-118）：无 botId 的托管票仅许 POST /api/bots 建
 *     bot（网关 ensureBot 开通新 bot 的唯一路径，批四十三分级曾
 *     与之相撞、新用户首次开通 404）；带 botId 的票此动作同拒，
 *     无 botId 票的 bot 维度其余面（列表/读/改/删）仍全拒。
 *   · G10 面 4 生效档案合成读：?botId= 须与票据 botId 一致。
 *   · G8 精确名单窄口（2026-11-20 补，框架 1.6.4）：带 botId 的
 *     托管票许名单四面——POST grant-from-interrupt（审批卡「本
 *     任务都允许／始终允许」落账）、GET 名单、DELETE 规则、
 *     POST revoke-scope。此前面全被本闸伪装 404，卡上 t/e 落账
 *     全天 9 点 0 成、/grants 读删与会话轮换清理同废。闸只放行
 *     路径，归属由 handler 逐端点复核（grant 本体已有中断归属
 *     核对；GET 按归属过滤；DELETE/revoke-scope 非本人按不存
 *     在处理，见 G8 块内 hosted 分支）。直加规则 POST 本体不开
 *     （无托管消费方，且 scope 由调用方自报、可写 global/他人
 *     作用域；托管加规则的正道是卡面 grant，作用域由服务端从
 *     中断事件派生）。同组 trust/approval-queue/assemblies 是
 *     全局治理面、无租户过滤，照旧整组不可达。
 *   · M-05/M-03 窄口（2026-11-21，网关波移交）：带 botId 的托管
 *     票再许三件——自动化子集（POST/GET /api/automations 本体
 *     ＋DELETE 单件：handler 强制/过滤/复核归属，子路径仍拒）、
 *     技能指派一件（POST /api/skills/:id/assign：handler 强制目
 *     标 bot＝票据 botId＋技能可见性复核）、outbox 拉取/回执
 *     （GET /api/outbox/pending＋POST /api/outbox/:id/ack：作用
 *     域由 handler＋OutboxService 双复核）。三件均置于 !botId
 *     全拒之后，无 botId 的开通票不经此三口。
 *   · 语音输入窄口（2026-11-22，用户亲令双端语音输入）：带
 *     botId 的托管票再许 GET /api/dictation/status＋POST
 *     /api/dictation/transcribe。批七「音频不出用户机器、托管
 *     不开口」的裁定针对自托管本地面板形态（音频在机主本机、
 *     转写本机完成）；托管形态里语音是用户主动发给托管机器人
 *     的消息、音频本体已经用户之手暂存进平台，转写在服务端
 *     管线内完成、不新增出门通道，与裁定的保护目标不冲突，
 *     故按用户令开此窄口。归属由 handler 的暂存绑定纪律兜。
 *   · 语音输出窄口（五官一期，2026-11-28，推翻 G18）：带
 *     botId 的托管票再许 GET /api/speech/status＋POST
 *     /api/speech/synthesize。G18 原裁定针对本机扬声器形态；
 *     托管形态的播报是把合成音频回给用户自己会话的网页面播
 *     放（一期嘴的落地面），不出用户自己的已认证通道，故开
 *     此窄口。回滚＝删闸内 speech 两行，本地面板不受影响。
 *   · 五官状态窄口（五官一期，2026-11-28）：带 botId 的托管
 *     票再许 senses 三面（GET status／POST buffer/clear／
 *     POST speak/interrupt）——设置面一键清缓冲与在场指示的
 *     框架侧接口；作用域恒为票据 bot 本人。
 * 本地 actor 不经此闸，行为逐字不变。
 */
export function hostedFaceAccessAllowed(
  method: string,
  pathname: string,
  url: URL,
  actor: ActorRef,
  workspaceScoped: boolean,
): boolean {
  if (pathname === "/api/workspace" || pathname.startsWith("/api/workspace/")) {
    return workspaceScoped;
  }
  if (
    method === "GET" &&
    (pathname.startsWith("/api/avatars/") || pathname.startsWith("/api/provider-logos/"))
  ) {
    return true;
  }
  // 开通窄口（T-118）：无 botId 的托管票是网关给新用户开通时逐请求
  // 现签的那一跳（ensureBot），它在分级面上唯一被放行的动作是
  // POST /api/bots 建 bot——建后归属由网关映射簿绑定票内用户。
  // 带 botId 的票连这一件也拒（已有 bot 的租户没有再建的通道），
  // 无 botId 票的其余一切面照旧在下面 !botId 处全拒。handler 对
  // 托管建 bot 另有收窄（不采信调用方指定的 botId/workspaceDir，
  // id 恒服务端生成，见 G3 POST 分支）。
  if (method === "POST" && pathname === "/api/bots" && !actor.botId) {
    return true;
  }
  const botId = actor.botId;
  if (!botId) return false;
  // G8 精确名单窄口（见函数头注）：只放行名单四面的路径形，其
  // 余名单路径（直加规则 POST 本体等）照旧拒；归属复核在 handler。
  if (pathname === "/api/approval-lists" || pathname.startsWith("/api/approval-lists/")) {
    if (method === "GET" && pathname === "/api/approval-lists") return true;
    if (
      method === "POST" &&
      (pathname === "/api/approval-lists/grant-from-interrupt" ||
        pathname === "/api/approval-lists/revoke-scope")
    ) {
      return true;
    }
    if (method === "DELETE" && /^\/api\/approval-lists\/[^/]+$/.test(pathname)) return true;
    return false;
  }
  // —— M-05/M-03 窄口（2026-11-21，均在本行之后＝天然要求带
  // botId 的票；归属复核在各 handler 内逐端点做） ——
  // 自动化子集：POST/GET /api/automations 本体＋DELETE 单件——
  // 网关给自家 bot 建定时主动任务的最小面；单件读/rerun/
  // repair/confirm/hook 子路径照旧不可达。
  // T-216 补：PATCH 单件（仅启停面）——托管站点定时总览的启停
  // 开关经票据调用，handler 内逐端点复核归属（非本人按不存在）。
  if (pathname === "/api/automations" && (method === "POST" || method === "GET")) return true;
  if (method === "DELETE" && /^\/api\/automations\/[^/]+$/.test(pathname)) return true;
  if (method === "PATCH" && /^\/api\/automations\/[^/]+$/.test(pathname)) return true;
  // 技能指派一件：POST /api/skills/:id/assign——handler 强制目标
  // bot＝票据 botId 并复核技能可见性，enableGate 照旧单一关口。
  if (method === "POST" && /^\/api\/skills\/[^/]+\/assign$/.test(pathname)) return true;
  // outbox 拉取/回执：GET /api/outbox/pending＋POST
  // /api/outbox/:id/ack——bot 作用域由 handler＋服务层双复核。
  if (method === "GET" && pathname === "/api/outbox/pending") return true;
  if (method === "POST" && /^\/api\/outbox\/[^/]+\/ack$/.test(pathname)) return true;
  // 语音输入窄口（2026-11-22，用户令，见函数头注）：听写状态
  // 读＋转写一件——TG 网关把用户语音经框架转写通道处理（转写
  // 文本即本轮输入）的唯一路径。归属由 handler 既有绑定纪律兜
  // （uploadId 绑票据 bot+user，他人件 404 不泄露存在性）；无
  // botId 的开通票在上方已全拒、不经此口。
  if (method === "GET" && pathname === "/api/dictation/status") return true;
  if (method === "POST" && pathname === "/api/dictation/transcribe") return true;
  // 语音输出窄口（五官一期，2026-11-28，推翻 G18——单独变更
  // 项，理由与回滚见 G18 注入点头注）：带 botId 的托管票许
  // speech 状态读＋合成一件——托管网页面语音条（一期嘴的落地
  // 面）取合成音频的唯一路径；音频只回用户自己的已认证会话、
  // 不新增出门通道。无 botId 的开通票在上方已全拒、不经此口。
  if (method === "GET" && pathname === "/api/speech/status") return true;
  if (method === "GET" && pathname === "/api/speech/voices") return true;
  if (method === "POST" && pathname === "/api/speech/synthesize") return true;
  // 五官状态窄口（五官一期，2026-11-28）：带 botId 的托管票许
  // senses 三面——状态读（在场指示/器官汇总）、一键清缓冲、
  // 发声打断；作用域恒为票据 bot 本人，handler 不采信请求自
  // 报的 botId（托管形态）。无 botId 的开通票不经此口。
  if (method === "GET" && pathname === "/api/senses/status") return true;
  if (method === "POST" && pathname === "/api/senses/buffer/clear") return true;
  if (method === "POST" && pathname === "/api/senses/speak/interrupt") return true;
  // 五官二期窄口（2026-11-29）：带 botId 的托管票再许——推送型
  // 敏感源的帧推入（用户所在面当场授权后推帧；消费侧仍过授权
  // 账判定，推入本身不产生任何观看权）与授权账的读/授予/撤销
  // （设置面手翻 grant 的框架侧接口；作用域恒为票据 bot 本
  // 人，group grant 以请求自报 groupId 为界——组归属由站点侧
  // 账号面校验，本闸只管票据真伪，与其余 senses 面同口径）。
  if (method === "POST" && pathname === "/api/senses/frames") return true;
  if (method === "GET" && pathname === "/api/senses/grants") return true;
  if (method === "POST" && pathname === "/api/senses/grants/source") return true;
  if (method === "POST" && pathname === "/api/senses/grants/source/revoke") return true;
  if (method === "POST" && pathname === "/api/senses/grants/group") return true;
  if (method === "POST" && pathname === "/api/senses/grants/group/revoke") return true;
  // 工作台侧边栏窄口（身体 B6-①，P-肢20）：带 botId 的托管票许
  // GET /api/workbench/sidebar 一件——站点工作台渲染侧边栏时取
  // 本 bot 的插件条目投影；投影在 PluginSidebarService 内按票据
  // actor 过滤（归属/停用/权益），handler 不采信请求自报 botId。
  // 无 botId 的开通票在上方已全拒、不经此口。
  if (method === "GET" && pathname === "/api/workbench/sidebar") return true;
  // ForgeMind 窄口：带 botId 票许任务清单读＋委派树/聚合读；
  // handler 恒按票据 bot/user 过滤，请求自报 botId 不生效。
  if (method === "GET" && pathname === "/api/tasks") return true;
  // loopcont37 personal narrow opening: own reminders/notes/todos/KB/
  // prefs via ticket; internal due-queue stays local-only (not here).
  if ((pathname === "/api/personal" || pathname.startsWith("/api/personal/"))
      && pathname !== "/api/personal/internal"
      && !pathname.startsWith("/api/personal/internal/")
      && (method === "GET" || method === "POST" || method === "PUT" || method === "PATCH")) return true; /* loopcont44 */
  if (method === "GET" && (pathname === "/api/delegation/tree" || pathname === "/api/delegation/by-bot")) return true;
  // Phase 4 narrow openings (hosted ticket, botId required above):
  // Projects CRUD/materials/sessions.
  // Ownership is re-checked in the handlers: projects are keyed by
  // (ticket botId, ticket userId) and a foreign project answers the
  // same 404 as a missing one; ingest resolves the staged upload
  // against the ticket binding and validates project scope ownership.
  if (pathname === "/api/projects" && (method === "GET" || method === "POST")) return true;
  if (/^\/api\/projects\/[^/]+(?:\/(?:materials|sessions)(?:\/[^/]+)?)?$/.test(pathname) &&
      (method === "GET" || method === "POST" || method === "DELETE")) return true;
  const botMatch = pathname.match(/^\/api\/bots\/([^/]+)(?:\/(profile|avatar))?$/);
  // loop115: malformed %-escapes (%zz) made decodeURIComponent throw out
  // of the gate (which runs before the faces try) as a 500; a segment
  // that cannot decode cannot equal the ticket botId — deny, not crash.
  const botPathId = botMatch ? safeDecode115(botMatch[1]!) : null;
  if (method === "GET" && botMatch && botPathId === botId) {
    return true;
  }
  // 自家 Bot 基础写（2026-11-20 补，见函数头注）：仅本体路径
  // （无 profile/avatar 子段）、仅票据本人的 bot；子路径写与
  // DELETE 照旧落到下面的全拒。
  if (method === "PUT" && botMatch && !botMatch[2] && botPathId === botId) {
    return true;
  }
  if (method === "GET" && pathname === "/api/packages/effective-profile") {
    return url.searchParams.get("botId") === botId;
  }
  return false;
}

/**
 * 托管 actor 对名单作用域的归属判定（1.6.4，G8 名单窄口的
 * handler 侧兜底）：作用域归属只从服务端事实派生——bot 作用域
 * 须与票据 botId 逐字一致；session 作用域须该会话事件流中确有
 * 本 actor 的事件（会话由谁开、事件就记谁，调用方自报的会话 id
 * 冒充不了）。global 与他人作用域一律非本人。
 */
export function hostedApprovalScopeOwned(scope: string, actor: ActorRef, log: EventLog): boolean {
  // loop115: an actor with no userId matched bot-only events
  // (undefined === undefined) and "owned" any session scope.
  if (!actor.userId) return false;
  if (actor.botId && scope === `bot:${actor.botId}`) return true;
  if (scope.startsWith("session:")) {
    const sessionId = scope.slice("session:".length);
    if (!sessionId) return false;
    return log.queryAudit({ sessionId }).some((event) => event.actor?.userId === actor.userId);
  }
  return false;
}

/**
 * 托管 actor 对一条名单规则的归属判定：规则折叠态不带归属字
 * 段，归属从三处服务端事实派生——作用域本体（见上）、该规则
 * added 事件的落账 actor 与请求 actor 全等（卡面 grant 落的规
 * 则正是此形）、session 作用域所属会话归属。本人判定用于 GET
 * 过滤与 DELETE 复核；皆不命中即非本人（读面过滤掉、写面按
 * 不存在处理，不泄露他人规则的存在性）。
 */
export function hostedApprovalRuleOwned(
  rule: ApprovalListRule,
  actor: ActorRef,
  log: EventLog,
): boolean {
  if (!actor.userId) return false;
  if (hostedApprovalScopeOwned(rule.scope, actor, log)) return true;
  for (const event of log.queryAudit({ type: EventTypes.ApprovalListChanged })) {
    const d = event.data as { action?: string; rule?: ApprovalListRule };
    if (d.action !== "added" || d.rule?.id !== rule.id) continue;
    const addedBy = event.actor;
    if (
      addedBy &&
      addedBy.userId === actor.userId &&
      (addedBy.botId ?? undefined) === (actor.botId ?? undefined)
    ) {
      return true;
    }
  }
  return false;
}

function safeDecode115(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

const FACE_PREFIXES = [
  "/api/providers",
  "/api/slots",
  "/api/usage",
  "/api/prices",
  "/api/bots",
  "/api/avatars/",
  "/api/provider-logos/",
  "/api/workspace",
  "/api/skills",
  "/api/agent-packages",
  "/api/delegation",
  "/api/tasks",
  "/api/policy",
  "/api/trust",
  "/api/approval-lists",
  "/api/approval-queue",
  "/api/assemblies",
  "/api/automations",
  "/api/outbox",
  "/api/devices",
  "/api/training-upload",
  "/api/packages",
  "/api/goals",
  "/api/flywheel",
  "/api/projects",
  "/api/dictation",
  "/api/research",
  "/api/social",
  "/api/relay",
  "/api/shelf",
  "/api/vision",
  "/api/speech",
  "/api/senses",
  "/api/workbench",
  "/api/personal", /* loopcont37 */
] as const;

export function isT33FacePath(pathname: string): boolean {
  return FACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`),
  );
}
