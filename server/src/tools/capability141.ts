// loop141 capability batch: leave_calc — deterministic annual-leave /
// comp-time arithmetic （年假累计 假期余额 天数折算 请假天数
// 调休折算） — zero new dependencies, no credentials/cost/network,
// read-only (returns text, writes no file).
// Gap evidence: the 171-tool catalog's work_calc does shift length,
// timesheet totals, overtime pay and hourly-rate conversion, and
// date_calc does date diff/add/age, but nothing knows leave:
// "每年 15 天、每月攒多少、干了 7 个月攒了几天" / "上年结转 8 天
// 上限 5 天、今年累计 10 天用了 6 天还剩多少" / "还剩 6.5 天、
// 每天 7.5 小时折多少小时" / "12 月 23 日请到 29 日、周末和
// 25 日节假日不扣、扣几天" / "加班 9 小时按 1.5 倍调休几天"
// fall back to the model doing accrual, carryover caps and
// weekend/holiday date walking in its head, where the boundary
// days slip.
// Rules (stated in results): NO leave entitlement, accrual rule,
// carryover cap, hours-per-day, comp ratio or holiday calendar is
// built in — every figure is given by the user (entitlements and
// employer rules differ by place and contract; built-in would be
// a false number and fake legal advice). Accrual is a plain
// monthly rate times months (annualDays is split over 12 months,
// stated; no pro-rating by calendar days, no rounding to whole or
// half days is invented). Balance applies the carryover cap to
// the carryover only and states what is forfeited; a negative
// balance is stated as overdrawn, never clamped to 0. Conversion
// needs the user's hoursPerDay (8 is not assumed). The span op
// counts both endpoints, excludes weekends/holidays only when
// told to (weekend days default Sat/Sun and can be overridden,
// holidays are the user's list — no statutory calendar built
// in), and a half day on an excluded day refuses. Comp time
// needs the user's ratio (1:1 is not assumed). Unknown/
// credential-shaped/unrelated fields refuse by name (credential
// check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string. Arithmetic only —
// no advice on entitlement or whether leave will be approved.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolBoolChecked, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt141(n: number): string { return toolFmtNum(n); }
/* loop143: derived values snap to display precision (10 sig digits)
   before text/details, and a residual that is float error relative
   to its operand scale reads as 0 — balance 0.1+0.2-0.3 printed
   "余额 5.551115123e-17 天" instead of 刚好用完. */
const snap141 = (n: number): number => Number(n.toPrecision(10));
const zeroResid141 = (n: number, scale: number): number =>
  Math.abs(n) <= Math.abs(scale) * 1e-12 ? 0 : snap141(n);
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef141 { zh: string; fields: string[] }
const OPS141: Record<string, OpDef141> = {
  accrual: { zh: "累计假期", fields: ["annualDays", "ratePerMonth", "months"] },
  balance: { zh: "假期余额", fields: ["openingDays", "carryoverDays", "carryoverCap", "accruedDays", "usedDays"] },
  convert: { zh: "天数折算", fields: ["days", "hours", "hoursPerDay"] },
  span: { zh: "请假天数", fields: ["startDate", "endDate", "excludeWeekends", "weekendDays", "holidays", "startHalf", "endHalf"] },
  comp: { zh: "调休折算", fields: ["overtimeHours", "compRatio", "hoursPerDay"] },
};
const OP_ALIAS141: Record<string, string> = {
  accrual: "accrual", accrue: "accrual", "累计假期": "accrual", "年假累计": "accrual", "假期累计": "accrual",
  balance: "balance", "假期余额": "balance", "年假余额": "balance", "余额计算": "balance",
  convert: "convert", "天数折算": "convert", "天小时折算": "convert", "折算": "convert",
  span: "span", leave_span: "span", "请假天数": "span", "扣假天数": "span", "请假计算": "span",
  comp: "comp", comp_time: "comp", "调休折算": "comp", "加班调休": "comp", "调休计算": "comp",
};

const SPEC141: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  annualDays: ["annualDays", "每年天数", "年假天数"],
  ratePerMonth: ["ratePerMonth", "每月累计", "月累计天数"],
  months: ["months", "月数", "工作月数"],
  openingDays: ["openingDays", "期初余额", "期初天数"],
  carryoverDays: ["carryoverDays", "结转天数", "上年结转"],
  carryoverCap: ["carryoverCap", "结转上限", "结转封顶"],
  accruedDays: ["accruedDays", "已累计天数", "累计天数"],
  usedDays: ["usedDays", "已用天数", "已休天数"],
  days: ["days", "天数", "假期天数"],
  hours: ["hours", "小时数", "假期小时"],
  hoursPerDay: ["hoursPerDay", "每天小时", "每日工时"],
  startDate: ["startDate", "开始日期", "请假开始"],
  endDate: ["endDate", "结束日期", "请假结束"],
  excludeWeekends: ["excludeWeekends", "排除周末", "不含周末"],
  weekendDays: ["weekendDays", "休息日星期", "周末星期"],
  holidays: ["holidays", "节假日", "法定假日"],
  startHalf: ["startHalf", "首日半天", "开始半天"],
  endHalf: ["endHalf", "末日半天", "结束半天"],
  overtimeHours: ["overtimeHours", "加班小时", "加班时长"],
  compRatio: ["compRatio", "调休比例", "折算比例"],
};

const WEEKDAY_ZH141 = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function registerCapability141Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const leaveCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC141, "leave_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC141, name, "leave_calc", "json");
    const present = Object.keys(SPEC141).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS141[key] ?? OP_ALIAS141[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS141).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (shift length, timesheets and overtime pay are work_calc; plain date diff/add is date_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("overtimeHours") && subset(OPS141.comp!.fields)) op = "comp";
      else if (has("startDate", "endDate") && subset(OPS141.span!.fields)) op = "span";
      else if (has("annualDays", "ratePerMonth", "months") && subset(OPS141.accrual!.fields)) op = "accrual";
      else if (has("openingDays", "carryoverDays", "accruedDays", "usedDays") && subset(OPS141.balance!.fields)) op = "balance";
      else if (has("days", "hours") && subset(OPS141.convert!.fields)) op = "convert";
      if (!op)
        bad(`leave_calc needs op （类型，如 累计假期/假期余额/天数折算/请假天数/调休折算） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS141[op!]!.zh}）`;
    }
    const def = OPS141[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string */
    /* D100: ranged/optRanged 收口 types 核心 toolRangedParsers
       (boolOf 仍 D81 toolBoolChecked，词表/numeric 钉死原语义) */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const boolOf = (name: string, zh: string): boolean | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const r = toolBoolChecked(v, { numeric: false, trueWords: ["true", "是"], falseWords: ["false", "否"] });
      if (r.error) return bad(`${name} (${zh}) must be true or false, got ${showVal(v)}; nothing was done`);
      return r.value;
    };
    /* strict "YYYY-MM-DD" -> UTC day number; impossible dates refuse */
    const dateOf = (v: unknown, name: string): { text: string; day: number; weekday: number } => {
      if (typeof v !== "string" || !/^(\d{4})-(\d{2})-(\d{2})$/.test(v.trim()))
        bad(`${name} must be a date like "2026-12-23", got ${showVal(v)}; nothing was done`);
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v as string).trim())!;
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      const ms = Date.UTC(y, mo - 1, d);
      const dt = new Date(ms);
      if (y < 1900 || y > 2200 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
        bad(`${name} is not a real calendar date in 1900-2200, got ${showVal(v)}; nothing was done`);
      return { text: (v as string).trim(), day: ms / 86400000, weekday: dt.getUTCDay() };
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "accrual": {
        const hasAnnual = field("annualDays") !== undefined;
        const hasRate = field("ratePerMonth") !== undefined;
        if (hasAnnual && hasRate)
          bad(`give annualDays （每年天数） or ratePerMonth （每月累计）, not both — which one governs is not guessed; nothing was done`);
        if (!hasAnnual && !hasRate)
          bad(`op=accrual （累计假期） needs annualDays （每年天数） or ratePerMonth （每月累计）, plus months （月数） — no entitlement is built in (it differs by place and contract, give yours); nothing was done`);
        const months = ranged("months", "月数", 0, 600);
        const annual = hasAnnual ? ranged("annualDays", "每年天数", 0, 365, true) : undefined;
        const rate = annual !== undefined ? annual / 12
          : ranged("ratePerMonth", "每月累计", 0, 31, true);
        const accrued = snap141(rate * months); /* loop143 */
        Object.assign(details, { months, ratePerMonth: snap141(rate), accruedDays: accrued,
          ...(annual !== undefined ? { annualDays: annual } : {}) });
        lines.push(`${annual !== undefined ? `每年 ${fmt141(annual)} 天，按 12 个月均摊每月累计 ${fmt141(rate)} 天` : `每月累计 ${fmt141(rate)} 天`}，${fmt141(months)} 个月累计 ${fmt141(accrued)} 天`);
        lines.push("（按月均摊直算，未按入职日期逐日折算、未按整天/半天取整——你单位若有折算或取整规则，结果要再按规则调整）");
        break;
      }
      case "balance": {
        const opening = optRanged("openingDays", "期初余额（天）", 0, 3650);
        const carry = optRanged("carryoverDays", "结转天数", 0, 3650);
        const cap = optRanged("carryoverCap", "结转上限（天）", 0, 3650);
        const accrued = optRanged("accruedDays", "已累计天数", 0, 3650);
        const used = optRanged("usedDays", "已用天数", 0, 3650);
        if (opening === undefined && carry === undefined && accrued === undefined && used === undefined)
          bad(`op=balance （假期余额） needs at least one of openingDays/carryoverDays/accruedDays/usedDays （期初/结转/已累计/已用） — no balance is built in; nothing was done`);
        if (cap !== undefined && carry === undefined)
          bad(`carryoverCap （结转上限） given without carryoverDays （结转天数） — what it caps is not guessed; nothing was done`);
        const carried = carry === undefined ? 0 : cap === undefined ? carry : Math.min(carry, cap);
        const forfeited = carry === undefined ? 0 : zeroResid141(carry - carried, carry); /* loop143 */
        const balance = zeroResid141( /* loop143 */
          (opening ?? 0) + carried + (accrued ?? 0) - (used ?? 0),
          Math.abs(opening ?? 0) + Math.abs(carried) + Math.abs(accrued ?? 0) + Math.abs(used ?? 0));
        Object.assign(details, { openingDays: opening ?? 0, carryoverDays: carry ?? 0,
          ...(cap !== undefined ? { carryoverCap: cap } : {}),
          carriedDays: snap141(carried), forfeitedDays: forfeited, /* loop143 */
          accruedDays: accrued ?? 0, usedDays: used ?? 0, balanceDays: balance });
        const parts: string[] = [];
        if (opening !== undefined) parts.push(`期初 ${fmt141(opening)} 天`);
        if (carry !== undefined)
          parts.push(cap === undefined ? `结转 ${fmt141(carry)} 天（未给上限，全额计入）`
            : `结转 ${fmt141(carry)} 天、上限 ${fmt141(cap)} 天，计入 ${fmt141(carried)} 天${forfeited > 0 ? `，超出 ${fmt141(forfeited)} 天作废` : ""}`);
        if (accrued !== undefined) parts.push(`已累计 ${fmt141(accrued)} 天`);
        if (used !== undefined) parts.push(`已用 ${fmt141(used)} 天`);
        lines.push(`${parts.join("，")}，余额 ${fmt141(balance)} 天${balance < 0 ? `（透支 ${fmt141(-balance)} 天，未按 0 截断）` : balance === 0 ? "（刚好用完）" : ""}`);
        break;
      }
      case "convert": {
        const hasDays = field("days") !== undefined;
        const hasHours = field("hours") !== undefined;
        if (hasDays === hasHours)
          bad(`op=convert （天数折算） needs exactly one of days （天数） or hours （小时数）, plus hoursPerDay （每天小时）; nothing was done`);
        if (field("hoursPerDay") === undefined)
          bad(`op=convert （天数折算） needs hoursPerDay （每天小时） — 8 小时一天不默认（各单位不同，给你的）; nothing was done`);
        const hpd = ranged("hoursPerDay", "每天小时", 0, 24, true);
        if (hasDays) {
          const days = ranged("days", "天数", 0, 3650);
          const hours = snap141(days * hpd); /* loop143 */
          Object.assign(details, { days, hoursPerDay: hpd, hours });
          lines.push(`${fmt141(days)} 天 × 每天 ${fmt141(hpd)} 小时 = ${fmt141(hours)} 小时`);
        } else {
          const hours = ranged("hours", "小时数", 0, 100000);
          /* loop142: snap to display precision (fmt141 = 10 sig
             digits) before splitting whole/rest — 0.3h at 0.1h/day
             read "= 3 天（整 2 天 + 0.1 小时）" because the raw
             quotient 2.999... floored to 2. Details carry the
             snapped days so text and details agree. */
          const days = Number((hours / hpd).toPrecision(10));
          const whole = Math.floor(days);
          const restRaw = Math.max(0, hours - whole * hpd);
          /* loop143: snapped-integer days carry no rest (3.0000000001h
             at 1h/day read "= 3 天（整 3 天 + 1e-10 小时）"); a
             fractional snapped day always states its rest. */
          let restHours = days === whole ? 0 : snap141(restRaw);
          if (restHours === 0 && days !== whole) restHours = snap141((days - whole) * hpd);
          Object.assign(details, { hours, hoursPerDay: hpd, days, wholeDays: whole, restHours });
          lines.push(`${fmt141(hours)} 小时 ÷ 每天 ${fmt141(hpd)} 小时 = ${fmt141(days)} 天${restHours > 0 ? `（整 ${whole} 天 + ${fmt141(restHours)} 小时）` : "（整天）"}`);
        }
        break;
      }
      case "span": {
        if (field("startDate") === undefined || field("endDate") === undefined)
          bad(`op=span （请假天数） needs startDate+endDate （开始/结束日期，如 "2026-12-23"/"2026-12-29"）; nothing was done`);
        const s = dateOf(field("startDate"), "startDate");
        const e = dateOf(field("endDate"), "endDate");
        if (e.day < s.day)
          bad(`endDate is before startDate — which date is wrong is not guessed; nothing was done`);
        const calendarDays = e.day - s.day + 1;
        if (calendarDays > 3662)
          bad(`the span is ${calendarDays} calendar days, over the 3662-day (about 10-year) cap here — split it by year; nothing was done`);
        const excludeWeekends = boolOf("excludeWeekends", "排除周末") ?? false;
        let weekendSet = [0, 6];
        if (field("weekendDays") !== undefined) {
          const wv = field("weekendDays");
          if (!Array.isArray(wv) || !wv.length || wv.length > 7
            || wv.some((x) => !Number.isInteger(x) || (x as number) < 0 || (x as number) > 6)
            || new Set(wv).size !== wv.length)
            bad(`weekendDays （休息日星期） must be a list of distinct weekday numbers 0-6 (0=周日 … 6=周六）, got ${showVal(wv)}; nothing was done`);
          weekendSet = [...(wv as number[])].sort((x, y) => x - y);
          if (!excludeWeekends)
            bad(`weekendDays （休息日星期） given but excludeWeekends （排除周末） is not true — whether to exclude them is not guessed; nothing was done`);
        }
        if (excludeWeekends && weekendSet.length === 7)
          bad(`weekendDays covers all 7 weekdays — every day would be excluded; nothing was done`);
        const holidaySet = new Set<number>();
        let holidayDupes = 0;
        if (field("holidays") !== undefined) {
          const hv = field("holidays");
          if (!Array.isArray(hv) || hv.length > 366)
            bad(`holidays （节假日） must be a list of at most 366 dates like ["2026-12-25"], got ${showVal(hv)}; nothing was done`);
          for (const h of hv as unknown[]) {
            const hd = dateOf(h, "holidays entry");
            if (holidaySet.has(hd.day)) holidayDupes++;
            holidaySet.add(hd.day);
          }
        }
        const startHalf = boolOf("startHalf", "首日半天") ?? false;
        const endHalf = boolOf("endHalf", "末日半天") ?? false;
        if (startHalf && endHalf && calendarDays === 1)
          bad(`startHalf and endHalf are both true on a single day — half a day or a whole day is not guessed; nothing was done`);
        let weekendDays = 0, holidayDays = 0, counted = 0;
        const countedDay = (day: number, weekday: number): boolean => {
          if (excludeWeekends && weekendSet.includes(weekday)) return false;
          if (holidaySet.has(day)) return false;
          return true;
        };
        for (let d = s.day; d <= e.day; d++) {
          const wd = new Date(d * 86400000).getUTCDay();
          if (excludeWeekends && weekendSet.includes(wd)) { weekendDays++; continue; }
          if (holidaySet.has(d)) { holidayDays++; continue; }
          counted++;
        }
        if (startHalf && !countedDay(s.day, s.weekday))
          bad(`startHalf （首日半天） but the first day is already excluded (weekend/holiday) — how to count it is not guessed; nothing was done`);
        if (endHalf && !countedDay(e.day, e.weekday))
          bad(`endHalf （末日半天） but the last day is already excluded (weekend/holiday) — how to count it is not guessed; nothing was done`);
        const chargeable = counted - (startHalf ? 0.5 : 0) - (endHalf ? 0.5 : 0);
        const holidaysOutside = [...holidaySet].filter((d) => d < s.day || d > e.day).length;
        Object.assign(details, { startDate: s.text, endDate: e.text, calendarDays,
          excludeWeekends, weekendDays, holidayDays, countedDays: counted,
          startHalf, endHalf, chargeableDays: chargeable });
        lines.push(`${s.text}（${WEEKDAY_ZH141[s.weekday]}）到 ${e.text}（${WEEKDAY_ZH141[e.weekday]}），含首尾共 ${calendarDays} 个自然日`);
        lines.push(excludeWeekends
          ? `排除休息日（${weekendSet.map((w) => WEEKDAY_ZH141[w]).join("/")}）${weekendDays} 天${holidayDays ? `、节假日 ${holidayDays} 天` : ""}，计假 ${counted} 天`
          : `未排除周末${holidayDays ? `，排除节假日 ${holidayDays} 天` : ""}，计假 ${counted} 天`);
        if (startHalf || endHalf)
          lines.push(`${startHalf ? "首日半天" : ""}${startHalf && endHalf ? "、" : ""}${endHalf ? "末日半天" : ""}，扣假 ${fmt141(chargeable)} 天`);
        else
          lines.push(`扣假 ${fmt141(chargeable)} 天`);
        if (holidayDupes) lines.push(`（节假日清单有 ${holidayDupes} 个重复日期，已去重）`);
        if (holidaysOutside) lines.push(`（节假日清单有 ${holidaysOutside} 天不在请假区间内，未计）`);
        break;
      }
      case "comp": {
        const ot = ranged("overtimeHours", "加班小时", 0, 100000, true);
        if (field("compRatio") === undefined)
          bad(`op=comp （调休折算） needs compRatio （调休比例，如 1 或 1.5） — 1:1 不默认（各单位规则不同，给你的）; nothing was done`);
        const ratio = ranged("compRatio", "调休比例", 0, 10, true);
        const compHoursRaw = ot * ratio;
        const compHours = snap141(compHoursRaw); /* loop143 */
        Object.assign(details, { overtimeHours: ot, compRatio: ratio, compHours });
        lines.push(`加班 ${fmt141(ot)} 小时 × 调休比例 ${fmt141(ratio)} = 调休 ${fmt141(compHours)} 小时`);
        if (field("hoursPerDay") !== undefined) {
          const hpd = ranged("hoursPerDay", "每天小时", 0, 24, true);
          const compDays = snap141(compHoursRaw / hpd); /* loop143 */
          details.hoursPerDay = hpd;
          details.compDays = compDays;
          lines.push(`按每天 ${fmt141(hpd)} 小时折 ${fmt141(compDays)} 天`);
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（假期额度/累计与结转规则/每天小时/调休比例/节假日一律由你给，不内置任何地区或单位的假期制度；"
      + "只算数，不判断你应休多少天、也不保证请假能批；班次时长/工时汇总/加班工资用 work_calc，普通日期差用 date_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "leave_calc",
    description: "Deterministic annual-leave and comp-time maths — never work accrual, carryover caps or weekend/holiday leave spans in your head （年假累计 假期余额 天数折算 请假天数 调休折算）. No entitlement, accrual rule, carryover cap, hours-per-day, comp ratio or holiday calendar built in: every figure is given by the user, never defaulted. op=accrual annualDays or ratePerMonth + months -> accrued days (annual split over 12 months, stated; no calendar-day pro-rating or whole/half-day rounding invented). op=balance openingDays/carryoverDays (+carryoverCap, forfeited stated)/accruedDays/usedDays -> balance days (negative stated as overdrawn, never clamped). op=convert days or hours + hoursPerDay (required, 8 not assumed) -> the other unit. op=span startDate+endDate (+excludeWeekends, +weekendDays weekday numbers 0=Sun, +holidays date list, +startHalf/endHalf) -> calendar days, excluded weekend/holiday days, chargeable days, both endpoints counted. op=comp overtimeHours+compRatio (required, 1:1 not assumed, +hoursPerDay) -> comp hours and days. Missing op inferred only from an unambiguous field set. Shift length/timesheets/overtime pay are work_calc; plain date diff/add is date_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC141).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "accrual 累计假期， balance 假期余额， convert 天数折算， span 请假天数， comp 调休折算 (inferred from an unambiguous field set only)",
            annualDays: "leave days per year given by the user （每年天数）; split over 12 months, stated",
            ratePerMonth: "leave days accrued per month given by the user （每月累计）",
            months: "months worked for the accrual （月数）, may be fractional",
            openingDays: "opening balance in days （期初余额）",
            carryoverDays: "days carried over from last period （结转天数）",
            carryoverCap: "carryover cap in days （结转上限）; excess stated as forfeited",
            accruedDays: "days accrued so far （已累计天数）",
            usedDays: "days already used （已用天数）",
            days: "leave days to convert to hours （天数）",
            hours: "leave hours to convert to days （小时数）",
            hoursPerDay: "hours in one leave day given by the user （每天小时）; required, 8 never assumed",
            startDate: "leave start date \"YYYY-MM-DD\" （开始日期）, counted",
            endDate: "leave end date \"YYYY-MM-DD\" （结束日期）, counted",
            excludeWeekends: "true to exclude weekend days （排除周末）; omitted = counted, stated",
            weekendDays: "weekday numbers that are rest days, 0=周日 … 6=周六 （休息日星期）; default Sat/Sun",
            holidays: "holiday dates to exclude [\"2026-12-25\"] （节假日）; user's list, none built in",
            startHalf: "true if the first day is half a day （首日半天）",
            endHalf: "true if the last day is half a day （末日半天）",
            overtimeHours: "overtime hours to convert to comp time （加班小时）",
            compRatio: "comp-time ratio given by the user, e.g. 1 or 1.5 （调休比例）; required, 1:1 never assumed",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, leaveCalc);
}
