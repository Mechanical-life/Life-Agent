// 参数修复管线 v1（loop298，人话贴合 P0）：校验前统一修复层。
// 背景（human-fit-20261229 审计）：validate.ts fail-closed 对防幻觉
// 参数是对的，但没有修复层——"3" 不转 3、"明天早上" 不转日期、
// 单值不包数组、"半小时" 不转 30 分钟，摩擦全转嫁给用户说对术语、
// 模型猜对格式。本层在管线校验前做确定性修复，修完仍过原校验
// （validateArgs 不变、未声明键仍明拒、必填缺失仍明拒——修复只
// 整形已给的值，绝不发明缺失的参数）。
//
// 作用域（最小侵入、fail-closed）：
// - 语义修复（中文日期/单位/计数后缀）只对高频三类：提醒/定时
//   （reminder_*/todo_*）与 calc 族（*_calc，read 只算数）。
// - schema 类型修复（"3"→3、单值包数组、"true"→true、枚举大小
//   写归一、JSON 字符串→对象）另覆盖一切 builtin read 工具。
// - 其余 write/exec/external 工具不自动修，走原校验+审批。
// 红线（审计边界）：钱/删除/外发/密钥类不自动修复——工具名、
// effectOf 效果类（payment/send/delete/publish/external-write 或
// 不可逆）、neverPromote=credentials、action=delete/cancel 类、
// 以及钱/密钥形字段名（price/amount/密钥…）一律跳过，原样进
// 校验/审批。外部来源（mcp/plugin）语义未知，不修。
// 留痕：每处修复记 {path,kind,from,to}，管线落 tool/invoke 事件
// 并在结果文本回显（formatArgRepairs），用户可一句话纠正；
// from/to 只来自已修复的非敏感字段且截断，密钥形值不回显。

import type { ToolDef } from "./types.js";
import type { JsonSchema } from "./validate.js";
import { newDateValue } from "../runtime/new-date-value.js"; /* D261 */
import { dateUtc } from "../runtime/date-utc.js"; /* D267 */
import { newIntlDateTimeFormat } from "../runtime/new-intl-date-time-format.js"; /* D265 */
import { DEFAULT_TIME_ZONE307 } from "./defaults307.js"; /* loop307 P1-10 */
import { endsWithUnderscoreCalc } from "../runtime/ends-with-underscore-calc.js"; /* D293 */

export interface ArgRepairNote {
  /** 参数路径，如 args.dueAt / args.tags[0]。 */
  path: string;
  /** 修复类：type-number/type-boolean/type-string/wrap-array/
   *  enum-case/json-object/duration/date/count/boolean-word/op-case。 */
  kind: string;
  from: unknown;
  to: unknown;
}

export interface ArgRepairResult {
  args: Record<string, unknown>;
  repairs: ArgRepairNote[];
  /** 整单跳过修复的原因（危险类/外部来源/作用域外），无修复时给。 */
  skipped?: string;
}

export interface ArgRepairOptions {
  /** 现在（epoch ms），缺省 Date.now()；测试注入固定值。 */
  now?: number;
  /** 用户时区（IANA）；缺省取 args.timeZone/tz，再缺省 Asia/Shanghai
   *  （与 personal.ts 既有口径一致，不另造默认）。 */
  timeZone?: string;
}

const SEMANTIC_TOOLS = new Set([
  "reminder_create", "reminder_update", "reminder_list",
  "todo_create", "todo_update", "todo_list",
]);
const DANGER_TOOL = /(^|_)(pay|payment|checkout|purchase|transfer|wallet|delete|remove|trash|send|publish|credential|secret|password)(_|$)|api_?key/i;
const DANGER_EFFECT = new Set(["payment", "send", "delete", "publish", "external-write"]);
const DANGER_ACTION = new Set([
  "delete", "remove", "trash", "cancel", "cancelled", "canceled",
  "删除", "取消", "移除",
]);
/** 钱/密钥/外发目标形字段：永不自动修（值原样进校验/审批）。 */
const NEVER_REPAIR_FIELD =
  /price|cost|amount|money|fee|balance|charge|salary|wage|budget|fixedTotal|equipmentPerDay|rentalPerDay|instructorPerDay|transportPerDay|foodPerDay|gearPerDay|otherPerDay|key|token|secret|password|credential|auth|recipient/i;
const NEVER_REPAIR_FIELD_ZH = /钱|价|费|金额|预算|支出|花费|密钥|密码|令牌|收款|转账/;
const DATE_FIELDS = new Set(["dueAt", "due_at", "due", "when", "at", "time"]);
const COUNT_FIELD =
  /PerWeek|PerDay|PerSession|PerKilometer|PerPack|PerService|sessions|weeks|days|participants|people|breaks|units|kilometers|limit|count/i;

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function echoValue(v: unknown): unknown {
  if (typeof v === "string") {
    // 密钥形值不回显（修复字段本已排除密钥名，这里再兜一层）。
    if (/^(sk-|ghp_|xox[bap]-|AKIA)/.test(v) || v.length > 80) {
      return v.length > 80 ? v.slice(0, 79) + "…" : "[redacted]";
    }
    return v;
  }
  if (Array.isArray(v)) return v.map(echoValue);
  if (isPlainRecord(v)) return "[object]";
  return v;
}

/** 中文数字：零一二两三四五六七八九十百千 + 半；阿拉伯小数直通。 */
export function parseHumanNumber(raw: string): number | undefined {
  const s = raw.normalize("NFKC").trim();
  if (/^[+-]?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === "半") return 0.5;
  const digit: Record<string, number> = {
    零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4,
    五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  };
  const unit: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };
  if (!s || [...s].some((c) => !(c in digit) && !(c in unit))) return undefined;
  let total = 0, current = 0, seen = false;
  for (const c of s) {
    if (c in digit) { current = digit[c]!; seen = true; }
    else {
      const u = unit[c]!;
      total += (seen && current !== 0 ? current : 1) * u;
      current = 0; seen = true;
    }
  }
  return total + current;
}

const DURATION_UNIT_MS: Record<string, number> = {
  毫秒: 1, ms: 1,
  秒: 1000, 秒钟: 1000, s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000,
  分: 60_000, 分钟: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000,
  小时: 3_600_000, 钟头: 3_600_000, h: 3_600_000, hr: 3_600_000, hrs: 3_600_000,
  hour: 3_600_000, hours: 3_600_000,
  天: 86_400_000, 日: 86_400_000, d: 86_400_000, day: 86_400_000, days: 86_400_000,
};
/** "半小时"/"1小时30分钟"/"90秒"/"2h" → 毫秒；纯数字无单位回 undefined
 *  （单位由字段名定，见 durationFieldMs）。
 *  loop316 cap 金任务缺口 o10「半个钟头」按类泛化：量词「个」
 *  可夹在数与小时/钟头之间（半个钟头/一个小时），「X个半」
 *  与「X单位半」为 X.5（一个半钟头/一小时半/两天半，仅限
 *  小时/钟头/天/日这类大单位，分钟级不套此形防误读）。
 *  仍全串消费才算数，解析不了回 undefined 原样进校验。 */
export function parseHumanDurationMs(raw: string): number | undefined {
  const s = raw.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return undefined;
  const seg = /([零一二两三四五六七八九十百千半]+|\d+(?:\.\d+)?)(个半|个)?(毫秒|秒钟|分钟|小时|钟头|秒|分|天|日|ms|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|s|h|d)(半)?/g;
  let total = 0, consumed = 0, matched = false;
  for (const m of s.matchAll(seg)) {
    if (m.index !== consumed) return undefined;
    let n = parseHumanNumber(m[1]!);
    const unitMs = DURATION_UNIT_MS[m[3]!];
    if (n === undefined || unitMs === undefined) return undefined;
    const bigUnit = m[3] === "小时" || m[3] === "钟头" ||
      m[3] === "天" || m[3] === "日";
    if (m[2] === "个") {
      // 半个钟头/一个小时：个只许夹在小时/钟头前。
      if (m[3] !== "小时" && m[3] !== "钟头") return undefined;
    }
    if (m[2] === "个半" || m[4] === "半") {
      // 一个半钟头/一小时半：X.5 形只许大单位，且不许双半。
      if (!bigUnit || (m[2] === "个半" && m[4] === "半") ||
          !Number.isInteger(n)) return undefined;
      n += 0.5;
    }
    total += n * unitMs;
    consumed += m[0].length;
    matched = true;
  }
  return matched && consumed === s.length ? total : undefined;
}

/** 字段名定单位：*Minutes→分钟、*Hours→小时、*Seconds→秒、*Ms→毫秒。
 *  值带单位按单位换算，纯数字/中文数字按字段单位直读。 */
function durationFieldValue(field: string, raw: string): number | undefined {
  const unitMs = /Ms$|Milliseconds?|毫秒/i.test(field) ? 1
    : /Seconds?|秒/i.test(field) ? 1000
    : /Hours?|小时/i.test(field) ? 3_600_000
    : /Minutes?|分钟|snooze/i.test(field) ? 60_000
    : undefined;
  if (unitMs === undefined) return undefined;
  const withUnit = parseHumanDurationMs(raw);
  if (withUnit !== undefined) return withUnit / unitMs;
  const plain = parseHumanNumber(raw);
  return plain;
}

function wallParts(epochMs: number, timeZone: string):
  { y: number; mo: number; d: number; h: number; mi: number; s: number } {
  const parts = newIntlDateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(newDateValue(epochMs));
  const get = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour") % 24, mi: get("minute"), s: get("second") };
}
function validTimeZone(tz: unknown): string | undefined {
  if (typeof tz !== "string" || !tz.trim()) return undefined;
  try { newIntlDateTimeFormat("en", { timeZone: tz.trim() }); return tz.trim(); }
  catch { return undefined; }
}
const pad2 = (n: number) => String(n).padStart(2, "0");
function naiveIso(y: number, mo: number, d: number, h: number, mi: number): string | undefined {
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0);
  const back = newDateValue(guess);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 ||
      back.getUTCDate() !== d || h > 23 || mi > 59) return undefined;
  return `${y}-${pad2(mo)}-${pad2(d)}T${pad2(h)}:${pad2(mi)}:00`;
}

const PERIOD_DEFAULT_HOUR: Record<string, number> = {
  凌晨: 0, 早上: 9, 上午: 9, 中午: 12, 下午: 15, 傍晚: 18, 晚上: 20, 夜里: 21,
};
/** 中文日期/时刻 → naive ISO（用户时区墙钟，执行器按 timeZone 解析）。
 *  覆盖：今天/明天/后天/大后天/今晚/明早/明晚、周X/下周X、
 *  X月X日、YYYY年X月X日、N分钟/小时/天后、时段+点/点半/HH:MM。
 *  无时刻给时段默认（早上 09:00 等），无时段默认 09:00——假设随
 *  修复留痕回显，用户可纠正；解析不了回 undefined 原样进校验。 */
export function parseHumanDateTime(
  raw: string, nowMs: number, timeZone: string,
): string | undefined {
  const s = raw.normalize("NFKC").trim().replace(/\s+/g, "");
  if (!s) return undefined;
  const wall = wallParts(nowMs, timeZone);

  const rel = /^(.+?)(分钟|小时|钟头|天)后$/.exec(s);
  if (rel) {
    // loop316：半个钟头后/一个半小时后同走时长解析，不再只认裸数字。
    const deltaMs = parseHumanDurationMs(rel[1]! + rel[2]!);
    if (deltaMs === undefined || deltaMs <= 0) return undefined;
    const t = wallParts(nowMs + deltaMs, timeZone);
    return naiveIso(t.y, t.mo, t.d, t.h, t.mi);
  }

  let dayOffset: number | undefined;
  let rest = s;
  let period: string | undefined;
  const dayWords: Array<[string, number, string?]> = [
    ["大后天", 3], ["后天", 2], ["明天", 1], ["明日", 1],
    ["明早", 1, "早上"], ["明晚", 1, "晚上"],
    ["今天", 0], ["今日", 0], ["今早", 0, "早上"], ["今晚", 0, "晚上"],
  ];
  for (const [word, offset, p] of dayWords) {
    if (rest.startsWith(word)) { dayOffset = offset; period = p; rest = rest.slice(word.length); break; }
  }
  let explicit: { y: number; mo: number; d: number } | undefined;
  let weekdayForm = false;
  if (dayOffset === undefined) {
    const wd = /^(下周|下星期|本周|这周|周|星期)([一二三四五六日天])/.exec(rest);
    if (wd) {
      const target = "日一二三四五六".indexOf(wd[2] === "天" ? "日" : wd[2]!);
      const todayWd = newDateValue(dateUtc(wall.y, wall.mo - 1, wall.d)).getUTCDay();
      let delta = (target - todayWd + 7) % 7;
      if (wd[1]!.startsWith("下")) delta += 7;
      dayOffset = delta;
      weekdayForm = true;
      rest = rest.slice(wd[0].length);
    }
  }
  if (dayOffset === undefined) {
    const ymd = /^(\d{4})年(\d{1,2})月(\d{1,2})[日号]/.exec(rest);
    const md = /^(\d{1,2})月(\d{1,2})[日号]/.exec(rest);
    if (ymd) {
      explicit = { y: +ymd[1]!, mo: +ymd[2]!, d: +ymd[3]! };
      rest = rest.slice(ymd[0].length);
    } else if (md) {
      explicit = { y: wall.y, mo: +md[1]!, d: +md[2]! };
      // "1月5号" 在 12 月说＝明年；已过日期顺延一年并留痕回显。
      if (dateUtc(explicit.y, explicit.mo - 1, explicit.d) <
          dateUtc(wall.y, wall.mo - 1, wall.d)) explicit.y += 1;
      rest = rest.slice(md[0].length);
    }
  }
  if (dayOffset === undefined && !explicit) return undefined;

  const periodMatch = /^(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)/.exec(rest);
  if (periodMatch) { period = periodMatch[1]; rest = rest.slice(periodMatch[0].length); }

  let hour: number | undefined;
  let minute = 0;
  if (rest) {
    const hm = /^(\d{1,2}):(\d{2})$/.exec(rest);
    const cn = /^([零一二两三四五六七八九十]+|\d{1,2})[点时](半|一刻|三刻|([零一二两三四五六七八九十]+|\d{1,2})分?)?$/.exec(rest);
    if (hm) { hour = +hm[1]!; minute = +hm[2]!; }
    else if (cn) {
      hour = parseHumanNumber(cn[1]!);
      if (hour === undefined) return undefined;
      if (cn[2] === "半") minute = 30;
      else if (cn[2] === "一刻") minute = 15;
      else if (cn[2] === "三刻") minute = 45;
      else if (cn[3] !== undefined) {
        const m = parseHumanNumber(cn[3]);
        if (m === undefined) return undefined;
        minute = m;
      }
    } else return undefined;
  }
  if (hour === undefined) {
    hour = period ? PERIOD_DEFAULT_HOUR[period]! : 9;
  } else if (period) {
    if ((period === "下午" || period === "傍晚" || period === "晚上" || period === "夜里") && hour < 12) hour += 12;
    else if (period === "中午" && hour >= 1 && hour <= 2) hour += 12;
    else if (period === "凌晨" && hour === 12) hour = 0;
  }
  if (hour > 23 || minute > 59) return undefined;

  if (explicit) return naiveIso(explicit.y, explicit.mo, explicit.d, hour, minute);
  let target = newDateValue(dateUtc(wall.y, wall.mo - 1, wall.d + dayOffset!));
  // 周X 形且时刻已过＝下周同一天（"周五晚上"周五晚过后说）。
  if (weekdayForm && dayOffset === 0 &&
      (hour < wall.h || (hour === wall.h && minute <= wall.mi))) {
    target = newDateValue(dateUtc(wall.y, wall.mo - 1, wall.d + 7));
  }
  return naiveIso(target.getUTCFullYear(), target.getUTCMonth() + 1, target.getUTCDate(), hour, minute);
}

const BOOL_WORDS: Record<string, boolean> = {
  true: true, yes: true, on: true, "1": true,
  是: true, 开: true, 打开: true, 开启: true, 好: true,
  false: false, no: false, off: false, "0": false,
  否: false, 关: false, 关闭: false, 不: false,
};

interface Ctx {
  repairs: ArgRepairNote[];
  semantic: boolean;
  nowMs: number;
  timeZone: string;
}

function note(ctx: Ctx, path: string, kind: string, from: unknown, to: unknown): void {
  ctx.repairs.push({ path, kind, from: echoValue(from), to: echoValue(to) });
}

/** 计数形字符串："三次"/"3次"/"两周"/"5公里"/"三天" → 数（字段单位后缀）。 */
function countFieldValue(field: string, raw: string): number | undefined {
  const s = raw.normalize("NFKC").trim().replace(/\s+/g, "");
  const plain = parseHumanNumber(s);
  if (plain !== undefined) return plain;
  const m = /^([零一二两三四五六七八九十百千半]+|\d+(?:\.\d+)?)(次|回|个|人|包|天|日|周|星期|公里|千米|km|米|m)$/i.exec(s);
  if (!m) return undefined;
  // 后缀须与字段单位同族，不跨单位猜（"两个月" 给 weeks 不修）。
  const suffix = m[2]!.toLowerCase();
  const familyOk =
    (["次", "回"].includes(suffix) && /sessions|breaks|services|count|次/i.test(field)) ||
    (["个", "包"].includes(suffix) && /units|packs|个|包/i.test(field)) ||
    (suffix === "人" && /people|participants|人/i.test(field)) ||
    (["天", "日"].includes(suffix) && /days|天/i.test(field)) ||
    (["周", "星期"].includes(suffix) && /weeks|周/i.test(field)) ||
    (["公里", "千米", "km"].includes(suffix) && /kilometers|公里/i.test(field)) ||
    (["米", "m"].includes(suffix) && /meters|米/i.test(field));
  return familyOk ? parseHumanNumber(m[1]!) : undefined;
}

function repairValue(
  ctx: Ctx, schema: JsonSchema, value: unknown, path: string,
  field: string, depth: number,
): unknown {
  if (depth > 8 || value === undefined || value === null) return value;
  if (NEVER_REPAIR_FIELD.test(field) || NEVER_REPAIR_FIELD_ZH.test(field)) return value;

  // —— 单位换算（顶层、字段名自带单位：timeoutMs/minutesPerSession
  // 等；作用域内工具通用，含 builtin read）——
  if (depth === 0 && typeof value === "string" && !DATE_FIELDS.has(field)) {
    const dur = durationFieldValue(field, value);
    if (dur !== undefined && Number.isFinite(dur)) {
      note(ctx, path, "duration", value, dur);
      return dur;
    }
  }

  // —— 语义修复（顶层、高频三类）——
  if (ctx.semantic && depth === 0 && typeof value === "string") {
    if (DATE_FIELDS.has(field)) {
      const iso = parseHumanDateTime(value, ctx.nowMs, ctx.timeZone);
      if (iso !== undefined && iso !== value) {
        note(ctx, path, "date", value, iso);
        return iso;
      }
      return value;
    }
    if (field === "done" && value.trim() in BOOL_WORDS) {
      const b = BOOL_WORDS[value.trim()]!;
      note(ctx, path, "boolean-word", value, b);
      return b;
    }
    if (field === "op") {
      const folded = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
      if (folded && folded !== value) {
        note(ctx, path, "op-case", value, folded);
        return folded;
      }
      return value;
    }
    if (COUNT_FIELD.test(field) || /次|天数|周数|人数|个数/.test(field)) {
      const n = countFieldValue(field, value);
      if (n !== undefined && Number.isFinite(n)) {
        note(ctx, path, "count", value, n);
        return n;
      }
      return value;
    }
    // 中文别名字段（calc 族）：值形如"三次/半小时"按值本身整形。
    if (/[\u4e00-\u9fff]/.test(field)) {
      const durMs = parseHumanDurationMs(value);
      if (durMs !== undefined && /分钟|小时/.test(field)) {
        const mins = durMs / 60_000;
        note(ctx, path, "duration", value, mins);
        return mins;
      }
      const n = countFieldValue(field, value) ?? parseHumanNumber(value.trim());
      if (n !== undefined && Number.isFinite(n)) {
        note(ctx, path, "count", value, n);
        return n;
      }
    }
  }

  // —— schema 类型修复 ——
  if (schema.enum !== undefined && typeof value === "string") {
    const hit = schema.enum.find(
      (e) => typeof e === "string" && e.toLowerCase() === value.trim().toLowerCase());
    if (typeof hit === "string" && hit !== value) {
      note(ctx, path, "enum-case", value, hit);
      return hit;
    }
    return value;
  }
  switch (schema.type) {
    case "number":
    case "integer": {
      if (typeof value !== "string") return value;
      const cleaned = value.normalize("NFKC").trim().replace(/,/g, "");
      const n = /^[+-]?\d+(\.\d+)?$/.test(cleaned)
        ? Number(cleaned)
        : parseHumanNumber(cleaned);
      if (n === undefined || !Number.isFinite(n)) return value;
      if (schema.type === "integer" && !Number.isInteger(n)) return value;
      note(ctx, path, "type-number", value, n);
      return n;
    }
    case "boolean": {
      if (typeof value === "string" && value.trim().toLowerCase() in BOOL_WORDS) {
        const b = BOOL_WORDS[value.trim().toLowerCase()]!;
        note(ctx, path, "type-boolean", value, b);
        return b;
      }
      if (value === 1 || value === 0) {
        note(ctx, path, "type-boolean", value, value === 1);
        return value === 1;
      }
      return value;
    }
    case "string": {
      if (typeof value === "number" && Number.isFinite(value)) {
        note(ctx, path, "type-string", value, String(value));
        return String(value);
      }
      return value;
    }
    case "array": {
      const items = schema.items;
      if (!Array.isArray(value)) {
        const wrapped = [items ? repairValue(ctx, items, value, `${path}[0]`, field, depth + 1) : value];
        note(ctx, path, "wrap-array", value, wrapped);
        return wrapped;
      }
      if (!items) return value;
      return value.map((item, i) => repairValue(ctx, items, item, `${path}[${i}]`, field, depth + 1));
    }
    case "object": {
      let record: Record<string, unknown> | undefined;
      if (typeof value === "string" && value.trim().startsWith("{")) {
        try {
          const parsed: unknown = JSON.parse(value);
          if (isPlainRecord(parsed)) {
            record = parsed;
            note(ctx, path, "json-object", value, "[object]");
          }
        } catch { /* 解析不了原样进校验 */ }
      } else if (isPlainRecord(value)) record = value;
      if (!record || !schema.properties) return record ?? value;
      const out: Record<string, unknown> = { ...record };
      for (const [key, sub] of Object.entries(schema.properties)) {
        if (key in out) out[key] = repairValue(ctx, sub, out[key], `${path}.${key}`, key, depth + 1);
      }
      return out;
    }
    default:
      return value;
  }
}

/**
 * 校验前修复入口。纯函数：不改入参，返回新 args + 留痕。
 * 跳过整单时 args 原样返回（同一引用）并给 skipped 原因。
 */
export function repairToolArgs(
  def: ToolDef, args: Record<string, unknown>, opts: ArgRepairOptions = {},
): ArgRepairResult {
  const skip = (reason: string): ArgRepairResult => ({ args, repairs: [], skipped: reason });
  if (!isPlainRecord(args)) return skip("args-not-object");
  if (def.source !== "builtin") return skip("external-source");
  if (def.neverPromote?.includes("credentials")) return skip("credentials-tool");
  if (DANGER_TOOL.test(def.name)) return skip("danger-tool-name");
  if (def.riskClass === "exec" || def.riskClass === "external") return skip("danger-risk-class");
  const semantic = SEMANTIC_TOOLS.has(def.name) || endsWithUnderscoreCalc(def.name, "_calc");
  if (!semantic && def.riskClass !== "read") return skip("out-of-scope-write");
  if (def.effectOf) {
    let effect: ReturnType<NonNullable<ToolDef["effectOf"]>>;
    try { effect = def.effectOf(args); }
    catch { return skip("effect-unknown"); }
    if (effect && (DANGER_EFFECT.has(effect.kind) || effect.irreversible)) {
      return skip("danger-effect");
    }
  }
  const action = args.action ?? args.op;
  if (typeof action === "string" && DANGER_ACTION.has(action.trim().toLowerCase())) {
    return skip("danger-action");
  }

  const timeZone = validTimeZone(opts.timeZone)
    ?? validTimeZone(args.timeZone) ?? validTimeZone(args.tz)
    ?? validTimeZone(args.timezone) ?? validTimeZone(args.zone)
    ?? DEFAULT_TIME_ZONE307;
  const ctx: Ctx = {
    repairs: [], semantic,
    nowMs: opts.now ?? Date.now(), timeZone,
  };
  const properties = def.parameters?.properties ?? {};
  const out: Record<string, unknown> = { ...args };
  for (const [key, sub] of Object.entries(properties)) {
    if (key in out) out[key] = repairValue(ctx, sub, out[key], `args.${key}`, key, 0);
  }
  // 日期被修复且 schema 声明 timeZone 而调用没给：把解释所用时区
  // 显式钉进参数（执行器按它解析 naive ISO），留痕可纠正。
  const dateRepaired = ctx.repairs.some((r) => r.kind === "date");
  if (dateRepaired && "timeZone" in properties &&
      args.timeZone === undefined && args.tz === undefined &&
      args.timezone === undefined && args.zone === undefined) {
    out.timeZone = timeZone;
    note(ctx, "args.timeZone", "date", undefined, timeZone);
  }
  if (!ctx.repairs.length) return { args, repairs: [] };
  return { args: out, repairs: ctx.repairs };
}

/** 结果文本回显行：模型须把解释转告用户（可一句话纠正）。 */
export function formatArgRepairs(repairs: readonly ArgRepairNote[]): string {
  if (!repairs.length) return "";
  const parts = repairs.map((r) =>
    `${r.path} ${JSON.stringify(r.from) ?? "（未给）"} → ${JSON.stringify(r.to)}`);
  return `\n[arg-repair 参数已按人话理解：${parts.join("；")}。` +
    `Tell the user this interpretation so they can correct it if wrong.]`;
}
