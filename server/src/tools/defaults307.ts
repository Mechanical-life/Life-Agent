// loop307 human-fit P1-10: 默认合理表（一处定义，全站引用）。
// 背景（human-fit-20261229 REPORT P1-10）：default/默认散落
// 千余处、没有一张默认表——时区 Asia/Shanghai 以字面量形式
// 写在 personal/arg-repair/agent-loop/capability49/55/61/
// tool-desc304 等处，语言默认 en（i18n/briefing）与 zh
// （emotion 词库）并存却无登记，提醒 repeat/snooze、通知
// 偏好、ics 窗口、cron 条数、落点路径各写各的。行为不可
// 预测、改一处漏一处。
//
// 本叶是唯一定义处：纯常量+纯函数、零依赖（不 import 任何
// 模块，任何层引用都不成环）。纪律：
// - 值逐字等于收口前各处字面量，本轮行为不变；改默认只改
//   这里，并同步仍含字面量的描述文案（工具 description 里
//   的 "default Asia/Shanghai" 等散文不收口、unit 守卫其与
//   本表一致）。
// - 用户已设偏好永远优先：本表只作缺省回落，各引用点原有
//   的「已设值先行」顺序原样保留（unit 行为等同断言）。
// - 语义不同不强行统一：语言默认 en 与 emotion 词库默认
//   zh 是两个语义，分别登记、各自引用，不合并成一个值。
// - 语义固定值不收口：北京历法基准（capability119/122、
//   tz-format 的 Asia/Shanghai 是节气/农历定义，不是用户
//   缺省）、城市/Windows 时区别名表、错误文案里的示例
//   "like Asia/Shanghai"——改用户默认不应动它们。
// - 没有的默认不发明：提醒无提前量（到点触发，lead=0 是
//   现状描述而非新旋钮）、export_analysis 的 format/out
//   必填无默认、导出默认不含密钥在 sites 导出面实现
//   （本叶只登记口径，见 DEFAULTS307.export）。

/** 缺省时区：用户/UI 未给时区时的回落（原散落字面量）。 */
export const DEFAULT_TIME_ZONE307 = "Asia/Shanghai" as const;

/** 缺省语言：i18n 解析回落 + briefing 缺省（原 "en"）。 */
export const DEFAULT_LANG307 = "en" as const;

/** emotion 引擎词库缺省语言（原 "zh"，与上行语义不同）。 */
export const DEFAULT_EMOTION_LANG307 = "zh" as const;

/** 提醒缺省重复：不重复（原 "none"）。 */
export const DEFAULT_REMINDER_REPEAT307 = "none" as const;

/** 提醒 snooze 缺省分钟数（原 10）。提醒本身无提前量：
 *  到 dueAt 触发，不提前通知——这是现状，不是新默认。 */
export const DEFAULT_REMINDER_SNOOZE_MINUTES307 = 10 as const;

/** 通知偏好缺省（原 personal getPrefs 无行回落逐字）：
 *  通知开、无静默窗、时区偏移 UTC+8（480 分钟）。 */
export const DEFAULT_TZ_OFFSET_MIN307 = 480 as const;
export const DEFAULT_NOTIFY_PREFS307 = Object.freeze({
  notifyEnabled: true,
  quietStart: "",
  quietEnd: "",
  tzOffsetMin: DEFAULT_TZ_OFFSET_MIN307,
});

/** calendar_ics 预览/导入缺省窗口天数（原 90，钳 1-366）。 */
export const DEFAULT_CALENDAR_ICS_DAYS307 = 90 as const;

/** cron_next 缺省列出条数（原 5，钳 1-20 由原校验守）。 */
export const DEFAULT_CRON_NEXT_COUNT307 = 5 as const;

/** emotion 状态文件缺省落点（相对 cwd 的路径段，原
 *  join(process.cwd(), "data", "plugins", "emotion-state.json")）。 */
export const DEFAULT_EMOTION_STATE_PATH_SEGMENTS307 =
  Object.freeze(["data", "plugins", "emotion-state.json"] as const);

/** 时区缺省回落：非空字符串（trim 后）原样用其 trim 值，
 *  否则回落默认时区。逐字等同收口前
 *  `typeof v === "string" && v.trim() ? v.trim() : "Asia/Shanghai"`
 *  形态（personal/capability55/61）。`||` 形态的引用点
 *  （空白串不回落）不走本函数、直接引常量保原语义。 */
export function timeZoneOrDefault307(value: unknown): string {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : DEFAULT_TIME_ZONE307;
}

/** 默认合理表总览（审计/呈现面一处可查；值与上方常量
 *  同源，不另存副本）。export 口径为登记项：导出默认不含
 *  密钥（sites 导出面实现、opt-in 才含、image key 永不
 *  导出），export_analysis format/out 必填无默认——
 *  本轮不发明新默认。 */
export const DEFAULTS307 = Object.freeze({
  timeZone: DEFAULT_TIME_ZONE307,
  lang: DEFAULT_LANG307,
  emotionLang: DEFAULT_EMOTION_LANG307,
  reminderRepeat: DEFAULT_REMINDER_REPEAT307,
  reminderSnoozeMinutes: DEFAULT_REMINDER_SNOOZE_MINUTES307,
  reminderLeadMinutes: 0,
  notifyPrefs: DEFAULT_NOTIFY_PREFS307,
  calendarIcsDays: DEFAULT_CALENDAR_ICS_DAYS307,
  cronNextCount: DEFAULT_CRON_NEXT_COUNT307,
  emotionStatePathSegments: DEFAULT_EMOTION_STATE_PATH_SEGMENTS307,
  export: Object.freeze({
    includeSecretsByDefault: false,
    analysisFormat: null,
  }),
});
