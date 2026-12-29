// 随附技能（bundled skills）：随框架出厂的技能文档，由装配侧在
// 启动时播种进 SkillStore（sourceType="bundled"），与用户导入的
// 技能走同一套准入与注入机制——技能只是提示层规程，永不授予
// 工具权限、永不免除审批（store 注入块头同口径）。
//
// 本批随附一篇：侦查方法论（T-34）。用户 2026-11-11 20:35 裁定：
// 主要参考对象是「侦探逻辑」本身——线索扩展、交叉核对、证据链
// 推理的方法论进框架技能；osint_username_search 只是这套逻辑的
// 一个受限应用。技能正文因此以方法论为骨架，工具只是其中一环，
// 且红线（只到存在性与证据层）写在正文里随注入常驻。

import type { SkillRecord, SkillStore } from "./store.js";

/**
 * 侦查方法论技能正文（SKILL.md 全文）。
 * 写作纪律（过 scanSkill）：权限声明齐备（工具面＋网络面＋文件
 * 面）；正文不出现下载执行/提权/凭据类措辞，不写裸 http 地址
 * （提及页面地址时用「资料页地址」说法），扫描应为 ok 级。
 */
export const DETECTIVE_SKILL_MD = `---
name: detective-method
description: 侦查式检索方法论：从单一标识符出发做线索扩展、多源交叉核对与证据链推理，结论带置信与反证。配合 osint_username_search 做用户名存在性盘点（查自己/公开账号）时使用。
allowed-tools: [osint_username_search]
network: none — 本技能自身不发任何请求；一切外部探测都经 osint_username_search 工具且逐次审批
files: none
---

# 侦查方法论（线索扩展 · 交叉核对 · 证据链）

## 这套方法解决什么

从一个标识符（一串用户名）出发，回答「它还在哪些公开站点出现过」。
核心不是某个工具，而是一条推理纪律：先取证、再分拣、后核对，
结论永远带着证据与置信，不许把猜测说成事实。
osint_username_search 是这套方法的一个受限应用：它只查存在性，
查不动、查不了的部分要靠方法本身的诚实来兜底。

## 第一步：把问题问清楚

动手前先钉死三件事，缺了就先问用户：

1. 查的是谁的名：用户自己的账号盘点、自家品牌/产品名防冒充，
   还是某个公开账号。默认呈现口径永远是「查自己/公开账号盘点」。
2. 标识符是什么类型：v1 只支持用户名。用户给的是邮箱或电话时，
   明说本工具查不了，绝不拿它去当用户名硬跑注册表。
3. 查到之后要干什么：找回账号、防冒充举证、还是盘点清单。
   目的决定报告的详略，不决定能不能查。

## 第二步：扇出取证

- 一轮只查一个标识符。每次调用 osint_username_search 都是一次
  新的审批，不要把「上一轮批过」当成本轮的通行证。
- 范围先窄后宽：先查与目的最相关的站（用户点名的、品牌所在的），
  需要全景时再整表跑。整表跑之前先告诉用户大概的站数与耗时。
- 取证只取「在不在」：工具的设计就是不读资料内容，你也不许
  绕道用别的工具去补抓头像、简介、帖子——存在性是边界，
  内容不是这轮工作的对象。

## 第三步：三态分拣（最容易出错的一步）

工具的结论只有三态，外加预检跳过：

- 存在：证据成立（状态码、特征文案缺席、或无跳转）。
- 不存在：证据成立（命中站方的「无此用户」信号）。
- 不确定：被限流、被拦截、站方故障、超时。不确定永远不许
  在转述时写成不存在——「查不到」和「没有」是两回事。
- 跳过：用户名格式不符合该站规则，根本没发请求。报告里单列，
  不要混进三态计数。

转述结果时，逐站引用工具给的证据（用了哪种检测、什么状态），
不要只给一个总数。多站结果的汇总头必须带上「同名≠同人」注记。

## 第四步：交叉核对

- 多站同名命中，只能得出「同名账号在这些站存在」。要往
  「可能是同一人」走，必须有内容层面的互证（互相提及、
  本人公开自述）——而内容层不在本工具的取证范围内，
  所以在存在性报告里最多写「同名命中，未做同一人认定」，
  不许给同一人置信度评分，不许画像聚合。
- 反证优先：某个关键站判「不存在」时，先怀疑证据而不是
  先下结论——这站是不是检测失效了？用注册表自检（锚点站
  claimed 名字应判存在）的结果校验本轮工具的可信度；
  本轮有站点被限流/拦截时，明确告诉用户结论的成色打了折。
- 孤证不立：只在一站命中、且该站证据偏弱（跳转型）时，
  表述降级为「疑似存在（弱证据）」，并建议换时间重试或
  人工打开该站确认。

## 第五步：线索扩展

一轮查完不是终点。扩展只许沿着有据的线索走：

- 名字变体：下划线、点、数字后缀、大小写与常见拼写变体
  （如把名字的分隔符换掉）。每个变体都是一轮新查询、
  一次新审批；先把候选变体列给用户挑，不要闷头全跑。
- 用户提供的新标识符：用户在对话里补充的别名、曾用名线索，
  照常走一轮新查询。曾用名只查「现在还在不在」，不做
  历史痕迹追溯（工具也做不到，不许假装能）。
- 不许凭空生成邮箱、电话去撞库：没有来源的标识符不查。
  扩展的每一步都要能回答「这条线索从哪来」。

## 出报告的形状

1. 开头：查了什么名、为什么查（目的）、注册表版本、实查站数。
2. 三态计数与逐站证据行：存在站给公开资料页地址（方便用户
   自己点开核对），不存在与不确定逐站给判定依据。
3. 一节「成色与边界」：哪些站没查成、为什么；本轮没做什么
   （没读任何资料内容、没做同一人认定）。
4. 头尾各放一遍「同名≠同人」注记——报告被转发、截图时，
   注记要跟着结论一起走。

## 红线（不许越）

- 只到存在性与证据层：不抓取、不汇总他人的资料内容
  （头像、简介、帖子、联系方式、粉丝数都不入报告）。
- 不做邮箱/电话检索、不做旧名与删除痕迹、不做画像评分。
- 不批量扫多个用户名；一轮一个，扩展逐轮审批。
- 结论只许降格不许升格：证据弱就说弱，查成不确定就说不确定。
`;


/** 周报助手（T-231 B6 官方示范一）：结构化启动表单示范技能。 */
export const WEEKLY_REPORT_SKILL_MD = `---
name: weekly-report
description: 周报助手：把零散的工作素材整理成结构清楚的周报/月报，只用用户给的素材、不编造成果与数字。带结构化启动表单（周期/完成/问题/计划/篇幅）。
allowed-tools: []
network: none — 本技能自身不发任何请求；只整理用户在对话里给的素材
files: none
launch-form: {"version": 1, "template": "请用「周报助手」技能帮我写一份{{period}}的工作周报。\\n本期完成：{{highlights}}\\n遇到的问题：{{blockers}}\\n下期计划：{{next}}\\n篇幅偏好：{{style}}。只根据我给的素材写，不要编造没有的成果或数字；素材缺项就如实留空并提醒我补。", "fields": [{"key": "period", "label": "周期", "type": "segment", "required": true, "options": ["本周", "上周", "本月"]}, {"key": "highlights", "label": "本期完成", "type": "textarea", "required": true, "placeholder": "逐条写完成的事，可带数据", "maxLength": 1500}, {"key": "blockers", "label": "遇到的问题", "type": "textarea", "required": false, "placeholder": "没有可留空", "maxLength": 800}, {"key": "next", "label": "下期计划", "type": "textarea", "required": false, "placeholder": "下期打算推进的事", "maxLength": 800}, {"key": "style", "label": "篇幅偏好", "type": "segment", "required": true, "options": ["简洁", "详细"]}]}
---

# 周报助手

## 怎么做
1. 素材先行：只根据用户给的完成项、问题与计划写；素材里没有的
   成果、数字、时间一律不编，缺项如实留空并提醒补。
2. 结构固定四段：本期完成 / 遇到的问题 / 下期计划 / 需要支持
   （无则省略该段，不硬凑）。
3. 完成项逐条写清「做了什么＋结果」；用户给了数据就带数据，
   没给就不写模糊的「显著提升」。
4. 篇幅按用户偏好：简洁＝每条一行；详细＝每条补背景与下一步。
5. 语气平实，不堆形容词，不把计划写成已完成。
`;

/** 行程规划（T-231 B6 官方示范二）：结构化启动表单示范技能。 */
export const TRIP_PLANNER_SKILL_MD = `---
name: trip-planner
description: 行程规划：按目的地、天数、预算与偏好风格给出按天可执行的旅行行程，标注需提前预订项，不确定的价格与开放时间明说不确定。带结构化启动表单（目的地/天数/预算/风格/补充）。
allowed-tools: []
network: none — 本技能自身不发任何请求；需要实时信息时经既有联网工具且逐次审批
files: none
launch-form: {"version": 1, "template": "请用「行程规划」技能帮我规划一次旅行。\\n目的地：{{destination}}\\n天数：{{days}} 天\\n预算档位：{{budget}}\\n偏好风格：{{style}}\\n补充要求：{{notes}}\\n按天给出可执行的行程安排（上午/下午/晚上），标注需要提前预订的项目；价格与开放时间不确定的要明说不确定，不要编造。", "fields": [{"key": "destination", "label": "目的地", "type": "text", "required": true, "placeholder": "城市或地区", "maxLength": 60}, {"key": "days", "label": "天数", "type": "number", "required": true, "min": 1, "max": 30}, {"key": "budget", "label": "预算档位", "type": "select", "required": true, "options": ["经济", "舒适", "宽裕"]}, {"key": "style", "label": "偏好风格", "type": "segment", "required": true, "options": ["美食", "文化", "自然", "亲子", "购物"]}, {"key": "notes", "label": "补充要求", "type": "textarea", "required": false, "placeholder": "同行人、忌口、必去地点等", "maxLength": 800}]}
---

# 行程规划

## 怎么做
1. 按天排：每天分上午/下午/晚上，同一片区的景点排在一起，
   不来回折返；每天留出机动时间，不排满。
2. 预算档位决定住宿片区与餐饮档次的建议口径，只给档位判断，
   不编造具体价格；价格与开放时间不确定的，明说不确定并建议
   出行前核对官方信息。
3. 需要提前预订的项目（热门景点、演出、餐厅）单独列一节提醒。
4. 偏好风格决定取舍：美食重餐饮排布、文化重博物馆与历史街区、
   自然重户外与天气备选、亲子重节奏与休息点、购物重商圈动线。
5. 补充要求里的同行人、忌口、必去地点逐项落实，冲突时先问用户。
`;

export const BOTWORK_PROD_AUDIT_SKILL_MD = `---
name: botwork-prod-audit
description: 生产审计规程：只读优先、证据先行、备份与回滚点齐全才谈变更。做系统审计、故障排查、上线前检查时使用。
allowed-tools: []
network: none — 本技能自身不发任何请求；一切外部动作经既有工具且逐次审批
files: none
---

# 生产审计规程

1. 只读先行：先看状态、日志、配置与账本，不改任何东西；结论必须有证据（输出、计数、时间），没有证据就写「未确认」。
2. 分清三层：进程活着不等于功能可用，日志有失败不等于全灭——用真实用户路径验证，不拿单一信号下结论。
3. 变更前：备份原文件并记录校验和，写清回滚命令；一次只改一个批次，改完立即验证再下一批。
4. 权限纪律：有访问权不等于有授权；生产写入、外部服务变更先取得明确许可，范围说清再动手。
5. 报告形状：做了什么、证据是什么、没确认什么、回滚点在哪。绝不把未验证说成已修复。
`;

export const BOTWORK_DEPLOY_SKILL_MD = `---
name: botwork-deploy
description: 部署规程：备份、最小批次、测试、重启、验证、报告重启与回滚。发布新版本或热修复时使用。
allowed-tools: []
network: none — 本技能自身不发任何请求；一切外部动作经既有工具且逐次审批
files: none
---

# 部署规程

1. 部署前：备份将被替换的文件（带时间戳），记录校验和；确认回滚路径真的存在。
2. 最小批次：一次部署只含一个可独立验证的变更集；框架知识同步等收尾项批量合并、只重启一次。
3. 测试门：相关单元/集成测试先绿，文案类变更查多语言完整性，安全面变更加越权用例。
4. 重启后验证：进程状态、健康检查、关键用户路径各验一遍；验证不过立即回滚，不带病观察。
5. 报告：版本号、重启了哪些进程、验证结果、回滚点。没在真实设备验证的，明说未验证。
`;

export const BOTWORK_SKILL_VETTING_SKILL_MD = `---
name: botwork-skill-vetting
description: 技能审查规程：来源、许可证、脚本与网络面、固定版本、内容指纹，审查不过不启用。评估第三方技能或插件时使用。
allowed-tools: []
network: none — 本技能自身不发任何请求；一切外部动作经既有工具且逐次审批
files: none
---

# 技能审查规程

1. 来源与许可证：官方或可完整审查的来源、许可证明确；聚合市场排名不等于审查，市场技能永不自动安装。
2. 内容面：通读全文与随附文件，列清脚本、网络域名、文件访问、要求的工具；出现下载执行、混淆编码、运行时拉取外部指令、索要密钥或订阅链接的，一票否决。
3. 固定版本：钉住具体版本与内容指纹，更新必须重新审查差异，不静默跟随上游。
4. 隔离验证：先在隔离环境过触发、正常、恶意、越界四类用例，再谈启用；启用按用户/按 bot 分别开关，可回滚到上一版本。
5. 技能只是提示层：不扩大工具权限、不免审批；审查结论与指纹一起记录，内容变了结论自动失效。
`;

export const BOTWORK_MULTI_TENANT_SANDBOX_SKILL_MD = `---
name: botwork-multi-tenant-sandbox
description: 多租户隔离规程：归属校验、网关消毒、最小投影、越权测试。多租户功能设计与审查时使用。
allowed-tools: []
network: none — 本技能自身不发任何请求；一切外部动作经既有工具且逐次审批
files: none
---

# 多租户隔离规程

1. 归属锁死：每个请求先证明资源属于当前用户（账本/归属表），客户端自报的归属字段一律不采信；不存在与不属于你同码同答，不泄露存在性。
2. 网关是边界：内部服务无鉴权时，网关必须做白名单投影——只出呈现需要的字段，原始参数、内部标识、密钥形状内容永不出网关。
3. 写面更严：写入先校验归属再转发，请求体按白名单重建；危险动作走审批，高风险不可设为始终允许。
4. 幂等与防重放：付款、发送类动作先落账再执行，崩溃后结果不明进人工队列，永不自动重跑。
5. 越权测试必备：跨租户读、写、列表混入、字段注入各有用例，测试不过不上线。
`;

export const BOTWORK_INCIDENT_REPORT_SKILL_MD = `---
name: botwork-incident-report
description: 事故报告规程：时间线、影响面、根因、止血、修复、复发防线。写故障复盘或对外说明时使用。
allowed-tools: []
network: none — 本技能自身不发任何请求；一切外部动作经既有工具且逐次审批
files: none
---

# 事故报告规程

1. 时间线：发现、确认、止血、恢复各有时间点，证据链接或日志摘录附上，不凭记忆补时间。
2. 影响面：哪些用户、哪些功能、持续多久、数据是否受损——查不清就写查不清，不缩小也不夸大。
3. 根因：区分触发条件与深层原因；「重启后好了」不是根因。
4. 修复与验证：改了什么、怎么验证的、回滚点在哪；未在真实环境确认的明说。
5. 复发防线：新增的测试、监控、闸门或规程各落到具体条目，有负责人和期限；没有防线的事故报告不算完成。
`;

/** 随附技能清单（名称与正文）；新增随附技能在此登记。 */
export const BUNDLED_SKILLS: readonly { name: string; content: string }[] = [
  { name: "detective-method", content: DETECTIVE_SKILL_MD },
  { name: "weekly-report", content: WEEKLY_REPORT_SKILL_MD },
  { name: "trip-planner", content: TRIP_PLANNER_SKILL_MD },
  { name: "botwork-prod-audit", content: BOTWORK_PROD_AUDIT_SKILL_MD },
  { name: "botwork-deploy", content: BOTWORK_DEPLOY_SKILL_MD },
  { name: "botwork-skill-vetting", content: BOTWORK_SKILL_VETTING_SKILL_MD },
  { name: "botwork-multi-tenant-sandbox", content: BOTWORK_MULTI_TENANT_SANDBOX_SKILL_MD },
  { name: "botwork-incident-report", content: BOTWORK_INCIDENT_REPORT_SKILL_MD },
];

/**
 * 播种随附技能：已存在同名技能则跳过（幂等，重启不重复导入、
 * 不覆盖用户改过的版本）。给 botId 时同时指派为启用——随附
 * 技能是产品出厂规程，启用仍受 store 准入闸约束（本技能权限
 * 声明齐备且扫描 ok，闸口放行靠的是声明与扫描，不是特权）。
 */
export function seedBundledSkills(
  store: SkillStore,
  options: { ownerId?: string; botId?: string; now?: number } = {},
): SkillRecord[] {
  const ownerId = options.ownerId ?? "botwork";
  const seeded: SkillRecord[] = [];
  for (const bundled of BUNDLED_SKILLS) {
    const existing = store.list({ ownerId }).find((record) => record.name === bundled.name)
      ?? store.list().find((record) => record.name === bundled.name);
    if (existing) {
      if (options.botId) store.assign(existing.id, options.botId, true);
      seeded.push(existing);
      continue;
    }
    const record = store.importSkill({
      ownerId,
      content: bundled.content,
      sourceType: "bundled",
      sourceDetail: "ships with BotWork (T-34)",
      status: "active",
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    if (options.botId) store.assign(record.id, options.botId, true);
    seeded.push(record);
  }
  return seeded;
}
