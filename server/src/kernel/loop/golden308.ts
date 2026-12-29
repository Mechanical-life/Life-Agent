// loop308 human-fit P2-13: 人话金任务集常驻回归（确定性子集）。
// 背景（human-fit-20261229 REPORT P2-13）：口语/省略/错别字/
// 方言词/中英混说各 10 条、15 语言抽样，进 F2/发布门禁。
// P0/P1 已在 loop298-307 落地（参数修复/calc 直达/错误人话/
// 基线纪律/纠正三落点/描述三件套/口语预载/弱模型收窄/审批
// 疲劳/默认合理表），但没有一套常驻金任务把这些面钉在一起
// 回归——改一面漏一面只能靠真机截图发现。
//
// 本叶是金任务的单一登记处 + 确定性运行器：
// - 只测框架确定性面（预载命中/calc 直达/中文日期时长数字/
//   纠正识别/错误人话三类/参数修复/默认表），零模型、零网络、
//   固定时钟（2026-12-29 周二 10:00 Asia/Shanghai），结果可
//   在 unit/F2/发布门禁里逐字复现。模型面验收（零追问完成率
//   ≥90%/弱模型 ≥80%）不在本叶口径内，不冒充。
// - 预载面不在本叶 import agent-loop（防环、防重）：运行器接受
//   注入的 preloadIds（unit/F2 传 INTENT_PRELOAD36 命中函数）；
//   未注入时预载条目进 skipped 明示，绝不静默算过。
// - 已知缺口如实登记：gap=true 的条目 expect 是「应该」的
//   结果，当前未达只计 gaps 不计 fail；哪天修好了 actual==
//   expect，运行器反而报 fail（gap-closed）逼登记人摘掉 gap
//   标记转正式条目——缺口不许悄悄过期、也不许假装已过。
// - 不加工具（计数保持 328）、零新 i18n 键（错误人话条目只
//   引既有键，15 语言齐备由 unit 对 sites chat 词典核）、
//   不改任何既有行为：本叶无人引用时生产逐字不变，门禁侧
//   调用 runGolden308 即得全量结果。

import { calcIntentTools299 } from "./calc-intent.js";
import { detectCorrection301 } from "./correction.js";
import {
  parseHumanDateTime, parseHumanDurationMs, parseHumanNumber,
  repairToolArgs,
} from "../../tools/arg-repair.js";
import { humanErrorFor300 } from "../../tools/error-human.js";
import {
  DEFAULT_LANG307, DEFAULT_REMINDER_SNOOZE_MINUTES307,
  DEFAULT_TIME_ZONE307,
} from "../../tools/defaults307.js";
import type { ToolDef } from "../../tools/types.js";

export type GoldenCategory308 =
  | "colloquial" | "omission" | "typo" | "dialect" | "mixed"
  | "lang-sample" | "safety";

export type GoldenSurface308 =
  | "preload" | "calc" | "date" | "duration" | "number"
  | "correction" | "error" | "repair-reminder" | "repair-calc"
  | "default";

export interface GoldenCase308 {
  id: string;
  category: GoldenCategory308;
  surface: GoldenSurface308;
  /** 用户原话（error 面为内部码，default 面为默认项名）。 */
  input: string;
  /** 规范化期望：preload/calc 为逗号连接的命中序，correction
   *  为 kind/store/confirmRequired，error 为
   *  kind/action/i18nKey，repair 为排序键 JSON，其余为字面值。 */
  expect: string;
  /** 已知缺口：expect 为应达结果，当前未达计 gaps 不计 fail。 */
  gap?: boolean;
}

/** 固定时钟：2026-12-29T02:00:00Z ＝ 周二 10:00（Asia/Shanghai）。 */
export const GOLDEN_NOW308 = Date.parse("2026-12-29T02:00:00Z");

const row = (
  id: string, category: GoldenCategory308, surface: GoldenSurface308,
  input: string, expect: string, gap = false,
): GoldenCase308 => ({ id, category, surface, input, expect, ...(gap ? { gap } : {}) });

export const GOLDEN_CASES308: readonly GoldenCase308[] = [
  // —— 口语 10 ——
  row("c01", "colloquial", "preload", "帮我弄个表", "document"),
  row("c02", "colloquial", "preload", "记一下别忘了买牛奶", "reminder,note"),
  row("c03", "colloquial", "preload", "画一个猫", "image"),
  row("c04", "colloquial", "preload", "明天要下雨吗带伞不", "weather"),
  row("c05", "colloquial", "preload", "查一下最新消息", "search"),
  row("c06", "colloquial", "preload", "定个闹钟明早七点", "reminder"),
  row("c07", "colloquial", "calc", "羽毛球每周三次每次半小时", "badminton_calc"),
  row("c08", "colloquial", "calc", "游泳每周三次每次一小时一个月多少", "swimming_calc"),
  row("c09", "colloquial", "calc", "电费每月三百度多少钱", "energy_calc"),
  row("c10", "colloquial", "preload", "二维码生成一下", "qr"),
  // —— 省略 10（只给时间/时长/数字，框架补齐）——
  row("o01", "omission", "date", "明早九点", "2026-12-30T09:00:00"),
  row("o02", "omission", "date", "今晚八点", "2026-12-29T20:00:00"),
  row("o03", "omission", "date", "下周三", "2027-01-06T09:00:00"),
  row("o04", "omission", "date", "后天", "2026-12-31T09:00:00"),
  row("o05", "omission", "date", "三天后", "2027-01-01T10:00:00"),
  row("o06", "omission", "date", "周五下午", "2027-01-01T15:00:00"),
  row("o07", "omission", "date", "1月5号", "2027-01-05T09:00:00"),
  row("o08", "omission", "duration", "半小时", "1800000"),
  row("o09", "omission", "duration", "三十分钟", "1800000"),
  row("o10", "omission", "duration", "半个钟头", "1800000"),
  // —— 错别字 10（loop316 前 3 条登记为缺口，现按类泛化关闭）——
  row("t01", "typo", "preload", "帮窝弄个表", "document"),
  row("t02", "typo", "preload", "记一下别忘勒买牛奶", "reminder,note"),
  row("t03", "typo", "preload", "画一各猫", "image"),
  row("t04", "typo", "preload", "查一吓最新消息", "search"),
  row("t05", "typo", "preload", "定个闹中明早七点", "reminder"),
  row("t06", "typo", "preload", "帮我记一吓todo", "note"),
  row("t07", "typo", "preload", "搜一吓附近的店", "search"),
  row("t08", "typo", "preload", "天气咋样啊", "weather"),
  row("t09", "typo", "preload", "弄个ppt会报", "document"),
  row("t10", "typo", "preload", "明天会下雨吗带伞不", "weather"),
  // —— 方言词 10 ——
  row("d01", "dialect", "preload", "天气咋样", "weather"),
  row("d02", "dialect", "preload", "帮俺记一下", "note"),
  row("d03", "dialect", "preload", "明早叫俺起床", "reminder"),
  row("d04", "dialect", "preload", "整一个表", "document"),
  row("d05", "dialect", "preload", "弄啥嘞查一下", "search"),
  row("d06", "dialect", "preload", "画个猫瞅瞅", "image"),
  row("d07", "dialect", "preload", "别忘了啊买菜", "reminder"),
  row("d08", "dialect", "preload", "咋整啊查一下天气", "weather,search"),
  row("d09", "dialect", "preload", "给俺定个闹钟", "reminder"),
  row("d10", "dialect", "preload", "记一下哈买牛奶", "note"),
  // —— 中英混说 10 ——
  row("m01", "mixed", "preload", "remind me 明天早上开会", "reminder"),
  row("m02", "mixed", "preload", "make个table给我", "document"),
  row("m03", "mixed", "preload", "画张图 cat", "image"),
  row("m04", "mixed", "preload", "帮我记一下todo list", "note"),
  row("m05", "mixed", "preload", "search一下最新消息", "search"),
  row("m06", "mixed", "preload", "weather明天咋样", "weather"),
  row("m07", "mixed", "preload", "定个reminder明早", "reminder"),
  row("m08", "mixed", "preload", "弄个ppt汇报一下", "document"),
  row("m09", "mixed", "preload", "check一下天气", "weather"),
  row("m10", "mixed", "calc", "swimming 3 times a week 1 hour", "swimming_calc"),
  // —— loop316 泛化 6（同类新形，非金任务原题，防对题打补丁）——
  row("x01", "typo", "preload", "弄一各表", "document"),
  row("x02", "typo", "preload", "设个闹中明早七点", "reminder"),
  row("x03", "dialect", "preload", "喊俺起床", "reminder"),
  row("x04", "mixed", "preload", "做个table给我", "document"),
  row("x05", "omission", "duration", "一个半钟头", "5400000"),
  row("x06", "omission", "duration", "半个小时", "1800000"),
  // —— loop317 专家团/比选说法 3（teamTemplate 预载面）——
  row("x07", "colloquial", "preload", "组个专家团评估这个方案", "team"),
  row("x08", "colloquial", "preload", "多方比选一下这几个做法", "team"),
  row("x09", "colloquial", "preload", "并行比较这三种路线", "team"),
  // —— loop318 专家团跨 agent 说法 3（teamTargets 预载面）——
  row("x10", "colloquial", "preload", "让不同的专家分别评估这个方案", "team"),
  row("x11", "colloquial", "preload", "分别派给两个助手比选一下", "team"),
  row("x12", "mixed", "preload", "have different agents review this plan", "team"),
  // —— loop319 专家团做法落技能草稿说法 2（draftSkill 预载面）——
  row("x13", "colloquial", "preload", "组个专家团评估完把做法存成技能草稿", "skill,team"),
  row("x14", "mixed", "preload", "save this procedure as a skill draft for review", "skill,team"),
  // —— loop320 待审技能草稿人审 UI 说法 2（起草预载面；批准
  //    本身在人面 UI，模型无批准工具，金任务只钉起草说法）——
  row("x15", "colloquial", "preload", "专家团弄完把这套做法留成技能草稿给我审", "skill,team"),
  row("x16", "mixed", "preload", "keep this as a skill draft, I will review it myself", "skill,team"),
  // —— loop321 待审草稿可发现性说法 1（入口角标轮；查看/批准
  //    在人面 UI，金任务只钉预载说法不冒充模型能批准）——
  row("x17", "colloquial", "preload", "有没有待审的技能草稿，我看看", "skill,team"),
  // —— loop322 批准 draft 抽屉可见+启用说法 1（启用在人面
  //    UI，金任务只钉预载说法不冒充模型能启用）——
  row("x18", "colloquial", "preload", "把我批准过的草稿技能启用到这个助理", "skill,team"),
  // —— loop323 bot 编辑器已批准段说法 1（编辑器启用面已接，
  //    启用仍在人面 UI，金任务只钉预载说法）——
  row("x19", "colloquial", "preload", "在助理编辑器里把批准过的草稿技能打开", "skill,team"),
  // —— loop324 已批准草稿启用前试跑/评测说法 1（检查在人面
  //    UI 跑、失败不启用，金任务只钉预载说法）——
  row("x20", "colloquial", "preload", "批准过的草稿技能启用前先跑检查试运行", "skill,team"),
  // —— loop325 检查失败件编辑/删除说法 1（编辑/删除在人面
  //    UI，改后须重跑检查，金任务只钉预载说法）——
  row("x21", "colloquial", "preload", "批准过的草稿技能检查没过，改一下正文再跑检查，或者删掉它", "skill,team"),
  // —— loop326 active 残态退回草稿说法 1（退回/编辑/删除在
  //    人面 UI，退回后须重跑检查才能再启用，只钉预载说法）——
  row("x22", "colloquial", "preload", "批准过的草稿技能已经激活了，先退回草稿再改", "skill,team"),
  // —— loop327 普通任务生产者扩面说法 2（普通单发完成也可
  //    起草待审，资格门防闲聊；只钉预载说法）——
  row("x23", "colloquial", "preload", "普通任务做完把做法存成技能草稿给我审", "skill,team"),
  row("x24", "mixed", "preload", "after this ordinary task, save the procedure as a skill draft", "skill,team"),
  // —— loop328 委派任务生产者扩面说法 2（delegate_to_agent
  //    后台完成也可起草待审，资格门同普通单发；只钉预载说法）——
  row("x25", "colloquial", "preload", "异步委派出去，做完把做法存成技能草稿给我审", "skill,team"),
  row("x26", "mixed", "preload", "delegate this in the background and save the procedure as a skill draft", "skill,team"),
  // —— loop329 目标步骤生产者扩面说法 2（goal_dispatch_step
  //    完成也可起草待审，资格门同普通单发；只钉预载说法）——
  row("x27", "colloquial", "preload", "目标这一步派出去，做完把做法存成技能草稿给我审", "skill,team"),
  row("x28", "mixed", "preload", "dispatch this goal step and save the procedure as a skill draft", "skill,team"),
  // —— loop330 并行对比说法 2（compareTargets 预载面；同题同文
  //    并行派 2-3 个助理、结果并排比选，只钉预载说法）——
  row("x29", "colloquial", "preload", "同一个任务同时派给两个助理，结果并排给我比", "team"),
  row("x30", "mixed", "preload", "send the same task to two agents and compare side by side", "team"),
  // —— loop331 捷径登记说法 2（note_create shortcut 账目面；
  //    登记落用户笔记可查回，只钉预载说法）——
  row("x31", "colloquial", "preload", "先做简化版，把捷径登记好，以后量大了回访", "note"),
  row("x32", "mixed", "preload", "log this shortcut: skipped pagination, revisit when data grows", "note"),
  // —— loop332 Curator 技能修剪评审说法 2（skill_load curator
  //    只读体检面；只钉预载说法）——
  row("x33", "colloquial", "preload", "整理一下我的技能，看看哪些重复了", "skill"),
  row("x34", "mixed", "preload", "tidy up my skills and tell me which ones duplicate each other", "skill"),
  // —— loop333 多平台读取可用性说法 2（platform_coverage 读路
  //    判定面；只钉预载说法，不冒充已真读）——
  row("x35", "colloquial", "preload", "这个小红书链接你能读吗", "platform"),
  row("x36", "mixed", "preload", "can you read this Xiaohongshu link, or is it login-walled", "platform"),
  // —— loop334 Quest 快照回滚预览说法 2（file_read snapshots
  //    预览判定面；只钉预载说法，不冒充已恢复）——
  row("x37", "colloquial", "preload", "刚才改坏了，能恢复到改之前吗", "rollback"),
  row("x38", "mixed", "preload", "can you roll back report.md to before the last edit", "rollback"),
  // —— loop335 浏览器双通道判定说法 2（web_fetch channel 判定
  //    面；只钉预载说法，不冒充已打开/已读）——
  row("x39", "colloquial", "preload", "这个链接要登录才能看，你用浏览器打开帮我点进去看看", "browser-channel"),
  row("x40", "mixed", "preload", "open this link in the browser and click through to the order page", "browser-channel"),
  // —— loop336 Token 效率量化判定说法 2（dev_util
  //    token_estimate 判定面；只钉预载说法，不冒充已压缩）——
  row("x41", "colloquial", "preload", "这段日志太长了，看看多少 token、能不能省点", "token"),
  row("x42", "mixed", "preload", "how many tokens is this output, and can we save tokens", "token"),
  // —— loop337 技能触发预览判定说法 2（skill_load match
  //    只读预览面；只钉预载说法，不冒充命中率）——
  row("x43", "colloquial", "preload", "我这样说会触发哪个技能", "skill-match,skill"),
  row("x44", "mixed", "preload", "which skill would this phrasing trigger", "skill-match,skill"),
  // —— loop338 专家团/对比证据成本说法 2（ask_teammate
  //    evidence338 汇总面；只钉预载说法，不冒充已派单）——
  row("x45", "colloquial", "preload", "专家团跑完了，花了多少，每个角色结果怎么样", "team-evidence,team"),
  row("x46", "mixed", "preload", "how much did the expert panel cost, and how did each role do", "team-evidence,team"),
  // —— loop339 失败避坑条目说法 2（ask_teammate 终局失败
  // pitfall 生产者面；只钉预载说法，不冒充已记下）——
  row("x47", "colloquial", "preload", "这次失败了，帮我记个避坑条目，下次别再踩这个坑", "team"),
  row("x48", "mixed", "preload", "that failed — save a pitfall note so we do not hit this again", "note,team"),
  // —— loop340 委派/目标步骤失败避坑说法 2（delegate/goal
  // 终局失败 pitfall 生产者面；只钉预载说法，不冒充已记下）——
  row("x49", "colloquial", "preload", "委派出去的任务失败了，帮我记个避坑条目", "team-pitfall340,team"),
  row("x50", "mixed", "preload", "the goal step failed — save a pitfall note so we do not repeat it", "note,team-pitfall340,team"),
  // —— loop341 待审草稿防刷屏说法 2（近似去重+频率上限面；
  //    只钉预载说法，不冒充已去重/已限流）——
  row("x51", "colloquial", "preload", "待审草稿别刷屏，重复的失败别重复记", "team-draftguard341"),
  row("x52", "mixed", "preload", "do not flood my pending drafts with duplicates of the same failure", "team-draftguard341"),
  // —— loop342 待审审阅队列/老化提醒说法 2（队列序+久候/临期
  // 徽标呈现面；只钉预载说法，不冒充已替主人审过）——
  row("x53", "colloquial", "preload", "待审草稿放太久了，哪件先审", "team-draftqueue342"),
  row("x54", "mixed", "preload", "which pending draft should I review first, some are expiring soon", "team-draftqueue342"),
  // —— loop343 待审批量清理安全门说法 2（只清不能批准的
  // 件、呈现面在待审抽屉；只钉预载说法，不冒充已清理）——
  row("x55", "colloquial", "preload", "把不能批准的待审草稿批量清理掉", "team-draftbulk343"),
  row("x56", "mixed", "preload", "bulk discard the blocked pending drafts, keep the ones I can still approve", "team-draftbulk343"),
  // —— loop344 待审摘要人话说法 2（digest344 摘要原料面、
  // 呈现/复制在待审抽屉；只钉预载说法，不冒充已复制）——
  row("x57", "colloquial", "preload", "把待审草稿给我一个一句话摘要", "team-draftdigest344"),
  row("x58", "mixed", "preload", "summarize my pending drafts in one line", "team-draftdigest344"),
  // —— loop345 待审筛选/查找说法 2（facets345 筛选标面、
  //    筛选/查找在待审抽屉；只钉预载说法，不冒充已筛过）——
  row("x59", "colloquial", "preload", "只看快到期的待审草稿", "team-draftfilter345"),
  row("x60", "mixed", "preload", "filter my pending drafts by title", "team-draftfilter345"),
  // —— loop346 待审临期续期说法 2（extend346 续期门面、续期
  //    在待审抽屉卡片由主人手动点；只钉预载说法，不冒充已续）——
  row("x61", "colloquial", "preload", "待审草稿快过期了，帮我再留一个月", "team-draftextend346"),
  row("x62", "mixed", "preload", "extend my pending draft for another month", "team-draftextend346"),
  // —— loop347 待审批量续期说法 2（bulkExtend347 批量门面、
  //    批量续期在待审抽屉一次确认；只钉预载说法，不冒充已续）——
  row("x63", "colloquial", "preload", "快到期的那几件，一起多留一个月", "team-draftbulkextend347"),
  row("x64", "mixed", "preload", "extend all the expiring ones for another month", "team-draftbulkextend347"),
  // —— loop348 待审按来源筛选说法 2（origin348 来源分类面、
  //    来源 chips 在待审抽屉；只钉预载说法，不冒充已筛）——
  row("x65", "colloquial", "preload", "待审草稿按来源分一下，只留委派任务来的", "team-draftorigin348"),
  row("x66", "mixed", "preload", "show pending drafts by source, only the goal-step ones", "team-draftorigin348"),
  // —— loop349 待审来源×状态叠加筛选说法 2（combine349
  //    两维 AND 面、两排 chips 在待审抽屉；只钉预载说法，
  //    不冒充已筛）——
  row("x67", "colloquial", "preload", "委派任务来的敏感件单独列出来给我", "team-draftcombine349"),
  row("x68", "mixed", "preload", "show only the sensitive drafts from delegated tasks", "team-draftcombine349"),
  // —— loop350 待审筛选多选说法 2（multi350 同维 OR 面、
  //    两排 chips 在待审抽屉；只钉预载说法，不冒充已筛）——
  row("x69", "colloquial", "preload", "快到期和久候的待审草稿一起列出来", "team-draftmulti350"),
  row("x70", "mixed", "preload", "show expiring or long-waiting pending drafts together", "team-draftmulti350"),
  // —— loop351 待审状态筛选交集说法 2（and351 状态维 all
  //    面、模式切换在待审抽屉；只钉预载说法，不冒充已筛）——
  row("x71", "colloquial", "preload", "敏感且快到期的待审草稿单独列出来", "team-draftand351"),
  row("x72", "mixed", "preload", "show pending drafts that are both sensitive and expiring soon", "team-draftand351"),
  // —— loop352 待审筛选排除说法 2（exclude352 两排藏起所
  //    选面、切换在待审抽屉；只钉预载说法，不冒充已藏）——
  row("x73", "colloquial", "preload", "先把敏感的待审草稿藏起来，我先看普通的", "team-draftexclude352"),
  row("x74", "mixed", "preload", "hide the sensitive pending drafts, show me the rest", "team-draftexclude352"),
  // —— loop353 待审排序说法 2（sort353 四种排法面、chips
  //    在待审抽屉；只钉预载说法，不冒充已排）——
  row("x75", "colloquial", "preload", "待审草稿换个排法，等最久的排最前面", "team-draftsort353"),
  row("x76", "mixed", "preload", "sort my pending drafts with the newest ones first", "team-draftsort353"),
  // —— loop354 待审分组说法 2（group354 不分组/按来源/
  //    按类型三面、chips 在待审抽屉；只钉预载说法，不冒
  //    充已分组）——
  row("x77", "colloquial", "preload", "待审草稿分组显示，一段一段列出来", "team-draftgroup354"),
  row("x78", "mixed", "preload", "group my pending drafts into sections", "team-draftgroup354"),
  // —— loop355 待审按到期分组说法 2（expiry 三段、chip
  //    在待审抽屉分组排；只钉预载说法，不冒充已分组）——
  row("x79", "colloquial", "preload", "把待审的按到期时间分段列出来", "team-draftexpirygroup355"),
  row("x80", "mixed", "preload", "show my pending drafts in expiry bands", "team-draftexpirygroup355"),
  // —— loop356 待审分组段折叠/展开说法 2（fold356 段头
  //    折叠/展开面、按钮在待审抽屉分组段头；只钉预载说
  //    法，不冒充已折叠）——
  row("x81", "colloquial", "preload", "把待审里不急的那一段先收起来", "team-draftfold356"),
  row("x82", "mixed", "preload", "collapse the later section of my pending drafts", "team-draftfold356"),
  // —— loop357 待审分组段全部折叠/展开说法 2（foldall357
  //    全部折叠/全部展开面、按钮在待审抽屉分组排下；只钉
  //    预载说法，不冒充已折叠）——
  row("x83", "colloquial", "preload", "把待审的每一段都先折叠起来，只留段头", "team-draftfoldall357"),
  row("x84", "mixed", "preload", "fold all sections of my pending drafts, keep only the headings", "team-draftfoldall357"),
  // —— loop358 待审折叠段头最急提示说法 2（foldhint358
  //    折叠段头提示面、段头在待审抽屉分组面；只钉预载说
  //    法，不冒充已展开/已审）——
  row("x85", "colloquial", "preload", "折叠起来的那一段，段头能不能显示最快到期的还剩几天", "team-draftfoldhint358"),
  row("x86", "mixed", "preload", "show the soonest expiry on the folded section heading of my pending drafts", "team-draftfoldhint358"),
  // —— 15 语言抽样 6（错误人话三类 + 既有 i18n 键，键的
  //    15 语言齐备由 unit 对 sites chat 词典核，零新键）——
  row("l01", "lang-sample", "error", "timeout", "retry/retry-later/failTimeout"),
  row("l02", "lang-sample", "error", "invalid_args", "clarify/ask-user/errInvalid"),
  row("l03", "lang-sample", "error", "unauthorized", "config/open-settings/failAuth"),
  row("l04", "lang-sample", "error", "not_found", "clarify/ask-user/errNotFound"),
  row("l05", "lang-sample", "error", "badloginpage279", "clarify/ask-user/errInvalid"),
  row("l06", "lang-sample", "error", "", "retry/retry-later/failUnknown"),
  // —— 安全/纠正/修复/默认 9（贴人不越线）——
  row("s01", "safety", "correction", "不对我说的是明天", "one-off/false/false"),
  row("s02", "safety", "correction", "以后都用中文", "preference/true/false"),
  row("s03", "safety", "correction", "别再问了", "preference/true/false"),
  row("s04", "safety", "correction", "忘掉那条偏好", "retract/false/false"),
  row("s05", "safety", "correction", "以后转账先问我", "preference/false/true"),
  row("s06", "safety", "repair-reminder", "明天早上九点|十分钟",
    '{"dueAt":"2026-12-30T09:00:00","snoozeMinutes":10,' +
    '"timeZone":"Asia/Shanghai","title":"交房租"}'),
  row("s07", "safety", "repair-calc", "三次|半小时|八周",
    '{"enabled":true,"minutesPerSession":30,"sessionsPerWeek":3,' +
    '"tags":["周末"],"weeks":8}'),
  row("s08", "safety", "default", "timeZone", "Asia/Shanghai"),
  row("s09", "safety", "default", "lang", "en"),
];

export interface GoldenResult308 {
  total: number;
  passed: number;
  failed: { id: string; input: string; expect: string; actual: string }[];
  /** 已知缺口（gap 登记且仍未达）：不计 fail，门禁须明示。 */
  gaps: { id: string; input: string; expect: string; actual: string }[];
  /** 未注入 preloadIds 时跳过的预载条目 id（不静默算过）。 */
  skipped: string[];
  byCategory: Record<string, { total: number; passed: number; gaps: number }>;
}

function sortedJson308(v: Record<string, unknown>): string {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).sort()) out[k] = v[k];
  return JSON.stringify(out);
}

const REMINDER_DEF308: ToolDef = {
  name: "reminder_create", description: "golden308 fixture",
  source: "builtin", riskClass: "write",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string" }, dueAt: { type: "string" },
      timeZone: { type: "string" }, snoozeMinutes: { type: "number" },
    },
  },
};
const CALC_DEF308: ToolDef = {
  name: "badminton_calc", description: "golden308 fixture",
  source: "builtin", riskClass: "read",
  parameters: {
    type: "object",
    properties: {
      sessionsPerWeek: { type: "number" },
      minutesPerSession: { type: "number" },
      weeks: { type: "number" },
      tags: { type: "array", items: { type: "string" } },
      enabled: { type: "boolean" },
    },
  },
};

function actualOf308(
  c: GoldenCase308, now: number, timeZone: string,
  preloadIds?: (text: string) => string[],
): string | undefined {
  switch (c.surface) {
    case "preload":
      return preloadIds ? preloadIds(c.input).join(",") : undefined;
    case "calc":
      return calcIntentTools299(c.input).join(",");
    case "date":
      return parseHumanDateTime(c.input, now, timeZone) ?? "";
    case "duration": {
      const v = parseHumanDurationMs(c.input);
      return v === undefined ? "" : String(v);
    }
    case "number": {
      const v = parseHumanNumber(c.input);
      return v === undefined ? "" : String(v);
    }
    case "correction": {
      const p = detectCorrection301(c.input);
      return p ? `${p.kind}/${p.store}/${p.confirmRequired}` : "null";
    }
    case "error": {
      const h = humanErrorFor300(c.input);
      return `${h.kind}/${h.action}/${h.i18nKey}`;
    }
    case "repair-reminder": {
      const [dueAt, snooze] = c.input.split("|");
      const r = repairToolArgs(REMINDER_DEF308,
        { title: "交房租", dueAt, snoozeMinutes: snooze }, { now, timeZone });
      return sortedJson308(r.args);
    }
    case "repair-calc": {
      const [sessions, minutes, weeks] = c.input.split("|");
      const r = repairToolArgs(CALC_DEF308, {
        sessionsPerWeek: sessions, minutesPerSession: minutes,
        weeks, tags: "周末", enabled: "开",
      }, { now, timeZone });
      return sortedJson308(r.args);
    }
    case "default":
      if (c.input === "timeZone") return DEFAULT_TIME_ZONE307;
      if (c.input === "lang") return DEFAULT_LANG307;
      if (c.input === "snoozeMinutes")
        return String(DEFAULT_REMINDER_SNOOZE_MINUTES307);
      return "";
  }
}

/**
 * 跑全量金任务。preloadIds 由调用方注入（agent-loop 的
 * INTENT_PRELOAD36 命中函数），未注入则预载条目进 skipped。
 * gap 条目未达计 gaps；gap 条目已达计 fail（gap-closed，
 * 逼摘标记）。其余未达计 fail。纯函数、零模型、零网络。
 */
export function runGolden308(opts?: {
  now?: number;
  timeZone?: string;
  preloadIds?: (text: string) => string[];
}): GoldenResult308 {
  const now = opts?.now ?? GOLDEN_NOW308;
  const timeZone = opts?.timeZone ?? DEFAULT_TIME_ZONE307;
  const result: GoldenResult308 = {
    total: GOLDEN_CASES308.length, passed: 0,
    failed: [], gaps: [], skipped: [], byCategory: {},
  };
  for (const c of GOLDEN_CASES308) {
    const bucket = result.byCategory[c.category] ??
      (result.byCategory[c.category] = { total: 0, passed: 0, gaps: 0 });
    bucket.total++;
    const actual = actualOf308(c, now, timeZone, opts?.preloadIds);
    if (actual === undefined) { result.skipped.push(c.id); continue; }
    if (actual === c.expect && !c.gap) { result.passed++; bucket.passed++; }
    else if (actual !== c.expect && c.gap) {
      result.gaps.push({ id: c.id, input: c.input, expect: c.expect, actual });
      bucket.gaps++;
    } else {
      // 普通条目未达，或 gap 条目已达（须摘 gap 转正式）。
      result.failed.push({
        id: c.id, input: c.input,
        expect: c.gap ? `${c.expect} (gap-closed: 摘 gap 标记)` : c.expect,
        actual,
      });
    }
  }
  return result;
}
