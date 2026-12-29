// loop139 capability batch: work_calc — deterministic work-hours
// and overtime-pay maths （班次时长 工时汇总 加班工资 时薪换算
// 工时差额） — zero new dependencies, no credentials/cost/network,
// read-only (returns text, writes no file).
// Gap evidence: the 169-tool catalog's date_calc does calendar
// dates and finance_calc does money, but nothing turns a shift
// (09:00-18:30 minus lunch, or a night shift crossing midnight),
// a week of clock-ins, or regular+overtime+weekend hours at given
// multipliers into totals: those fall back to the model adding
// hours in its head, where a row slips. Rules (stated in results):
// NO labour-law figures are built in — overtime/weekend/holiday
// multipliers and monthly work days are always given by the user,
// never defaulted (1.5x/2x/3x and 21.75 days differ by place and
// contract, built-in would be a false number); a multiplier field
// without its hours, or hours without their multiplier, refuse.
// Times are 24h "HH:MM" only; end before start means next day and
// is stated, end == start refuses (0h vs 24h is not guessed).
// Breaks are deducted only when given, stated either way. Money
// is stated exact plus rounded to cents; currency is a user label
// or stated unspecified. Unknown/credential-shaped/unrelated
// fields refuse by name (credential check via the D85
// toolSpecGuard core, which reads the credential-field leaf),
// credential values and secret-shaped labels never echoed,
// parameter errors never echo the raw string. Arithmetic only —
// no legal, payroll-tax or contract conclusion.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolPlainNum, toolPosField, toolClockMinutes, toolShortLabel, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt139(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");
/** Minutes as "8 小时 30 分" (whole minutes; seconds never enter). */
export function hm139(minutes: number): string {
  const h = Math.floor(minutes / 60), m = minutes - h * 60;
  return m === 0 ? `${h} 小时` : h === 0 ? `${m} 分钟` : `${h} 小时 ${m} 分`;
}
/** Money rounded to cents, half up. */
export function cents139(n: number): number { return Math.round(n * 100) / 100; }

interface OpDef139 { zh: string; fields: string[] }
const OPS139: Record<string, OpDef139> = {
  duration: { zh: "班次时长", fields: ["startTime", "endTime", "breakMinutes"] },
  timesheet: { zh: "工时汇总", fields: ["entries"] },
  pay: { zh: "加班工资", fields: ["hourlyRate", "regularHours", "overtimeHours", "overtimeMultiplier", "weekendHours", "weekendMultiplier", "holidayHours", "holidayMultiplier", "currency"] },
  hourly_rate: { zh: "时薪换算", fields: ["monthlySalary", "dailySalary", "monthlyHours", "workDaysPerMonth", "hoursPerDay", "currency"] },
  balance: { zh: "工时差额", fields: ["targetHours", "workedHours", "daysRemaining"] },
};
const OP_ALIAS139: Record<string, string> = {
  duration: "duration", shift: "duration", "班次时长": "duration", "工时时长": "duration", "上班时长": "duration",
  timesheet: "timesheet", "工时汇总": "timesheet", "汇总工时": "timesheet", "打卡汇总": "timesheet",
  pay: "pay", overtime_pay: "pay", "加班工资": "pay", "工资计算": "pay", "加班费": "pay",
  hourly_rate: "hourly_rate", "时薪换算": "hourly_rate", "算时薪": "hourly_rate", "月薪换时薪": "hourly_rate",
  balance: "balance", "工时差额": "balance", "欠工时": "balance", "工时余额": "balance",
};

const SPEC139: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  startTime: ["startTime", "上班时间", "开始时间"],
  endTime: ["endTime", "下班时间", "结束时间"],
  breakMinutes: ["breakMinutes", "休息分钟", "午休分钟"],
  entries: ["entries", "工时记录", "打卡记录", "班次列表"],
  hourlyRate: ["hourlyRate", "时薪", "小时工资"],
  regularHours: ["regularHours", "正常工时", "平时工时"],
  overtimeHours: ["overtimeHours", "加班工时", "加班小时"],
  overtimeMultiplier: ["overtimeMultiplier", "加班倍率"],
  weekendHours: ["weekendHours", "周末工时", "休息日工时"],
  weekendMultiplier: ["weekendMultiplier", "周末倍率", "休息日倍率"],
  holidayHours: ["holidayHours", "节假日工时"],
  holidayMultiplier: ["holidayMultiplier", "节假日倍率"],
  currency: ["currency", "币种", "货币"],
  monthlySalary: ["monthlySalary", "月薪"],
  dailySalary: ["dailySalary", "日薪"],
  monthlyHours: ["monthlyHours", "月工时", "每月工时"],
  workDaysPerMonth: ["workDaysPerMonth", "每月工作天数", "月工作天数"],
  hoursPerDay: ["hoursPerDay", "每天工时", "每日工时"],
  targetHours: ["targetHours", "目标工时", "应出勤工时"],
  workedHours: ["workedHours", "已工作工时", "实际工时"],
  daysRemaining: ["daysRemaining", "剩余天数"],
};

interface Shift139 { label: string; gross: number; brk: number; net: number; overnight: boolean }

export function registerCapability139Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const workCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC139, "work_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC139, name, "work_calc", "json");
    const present = Object.keys(SPEC139).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS139[key] ?? OP_ALIAS139[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS139).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (calendar dates are date_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("entries") && subset(OPS139.timesheet!.fields)) op = "timesheet";
      else if (has("hourlyRate") && subset(OPS139.pay!.fields)) op = "pay";
      else if (has("monthlySalary", "dailySalary") && subset(OPS139.hourly_rate!.fields)) op = "hourly_rate";
      else if (has("targetHours", "workedHours") && subset(OPS139.balance!.fields)) op = "balance";
      else if (has("startTime", "endTime") && subset(OPS139.duration!.fields)) op = "duration";
      if (!op)
        bad(`work_calc needs op （类型，如 班次时长/工时汇总/加班工资/时薪换算/工时差额） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS139[op!]!.zh}）`;
    }
    const def = OPS139[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string */
    const numOf = (v: unknown, name: string): number => toolPlainNum(v, name, "");
    const posOf = (name: string, zh: string, max: number): number =>
      toolPosField(field, op, def.zh, "", name, zh, max);
    const optHours = (name: string, zh: string): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const n = numOf(v, name);
      if (n < 0 || n > 744)
        bad(`${name} (${zh}) must be between 0 and 744 hours (one month), got ${fmt139(n)}; nothing was done`);
      return n;
    };
    /* 24h "HH:MM" -> minutes; 24:00 allowed only as an end time */
    const timeOf = (v: unknown, name: string, isEnd: boolean): number =>
      toolClockMinutes(v, name, isEnd, '"09:00" or "18:30"');
    const labelOf = toolShortLabel;
    const currencyOf = (): string => toolCurrencyLabel(field);
    const money = toolMoneyText;
    /* one shift: gross/net minutes; end<start = next day stated,
       end==start refuses, break must leave a positive net */
    const shiftOf = (startV: unknown, endV: unknown, breakV: unknown, where: string): Shift139 => {
      const s = timeOf(startV, `${where} start`, false);
      const e = timeOf(endV, `${where} end`, true);
      if (e === s)
        bad(`${where} start and end are the same time — 0 hours or 24 hours is not guessed; give the real end time (next day is end before start); nothing was done`);
      const overnight = e < s;
      const gross = overnight ? e + 1440 - s : e - s;
      let brk = 0;
      if (breakV !== undefined) {
        brk = numOf(breakV, `${where} breakMinutes`);
        if (!Number.isInteger(brk) || brk < 0 || brk >= gross)
          bad(`${where} breakMinutes must be a whole number of minutes from 0 to below the ${gross}-minute shift, got ${fmt139(brk)}; nothing was done`);
      }
      return { label: "", gross, brk, net: gross - brk, overnight };
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "duration": {
        if (field("startTime") === undefined || field("endTime") === undefined)
          bad(`op=duration （班次时长） needs startTime+endTime （上班/下班时间，如 "09:00"/"18:30"), breakMinutes （休息分钟） optional; nothing was done`);
        const sh = shiftOf(field("startTime"), field("endTime"), field("breakMinutes"), "duration");
        Object.assign(details, { grossMinutes: sh.gross, breakMinutes: sh.brk, netMinutes: sh.net, netHours: sh.net / 60, overnight: sh.overnight });
        lines.push(`${(field("startTime") as string).trim()} → ${(field("endTime") as string).trim()}${sh.overnight ? "（下班在次日，跨夜班）" : ""}：在岗 ${hm139(sh.gross)}（${sh.gross} 分钟）${sh.brk ? `，扣休息 ${sh.brk} 分钟` : "，未扣休息（未给 breakMinutes）"}，净工时 ${hm139(sh.net)}（${sh.net} 分钟 = ${fmt139(sh.net / 60)} 小时）`);
        break;
      }
      case "timesheet": {
        const v = field("entries");
        if (!Array.isArray(v) || !v.length || v.length > 62)
          bad(`entries （工时记录） must be a list of 1-62 rows [start,end], [start,end,breakMinutes] or [label,start,end,breakMinutes?], got ${showVal(v)}; nothing was done`);
        const shifts: Shift139[] = (v as unknown[]).map((row, i) => {
          const where = `entries[${i + 1}]`;
          if (!Array.isArray(row) || row.length < 2 || row.length > 4)
            bad(`${where} must be [start,end], [start,end,breakMinutes] or [label,start,end,breakMinutes?], got ${showVal(row)}; nothing was done`);
          const r = row as unknown[];
          const labelled = typeof r[0] === "string" && !/^\d{1,2}:[0-5]\d$/.test(r[0].trim());
          if (labelled && r.length < 3)
            bad(`${where} labelled row must be [label,start,end,breakMinutes?], got ${showVal(row)}; nothing was done`);
          if (!labelled && r.length === 4)
            bad(`${where} four-item row must start with a label [label,start,end,breakMinutes], got ${showVal(row)}; nothing was done`);
          const sh = labelled
            ? shiftOf(r[1], r[2], r[3], where)
            : shiftOf(r[0], r[1], r[2], where);
          sh.label = labelled ? labelOf(r[0], where) : `第 ${i + 1} 班`;
          return sh;
        });
        const totalNet = shifts.reduce((s, x) => s + x.net, 0);
        const totalGross = shifts.reduce((s, x) => s + x.gross, 0);
        const totalBreak = shifts.reduce((s, x) => s + x.brk, 0);
        const longest = Math.max(...shifts.map((x) => x.net));
        Object.assign(details, {
          shifts: shifts.length, totalNetMinutes: totalNet, totalNetHours: totalNet / 60,
          totalGrossMinutes: totalGross, totalBreakMinutes: totalBreak,
          averageNetMinutes: totalNet / shifts.length, longestNetMinutes: longest,
          overnightShifts: shifts.filter((x) => x.overnight).length,
          rows: shifts.map((x) => ({ label: x.label, netMinutes: x.net, overnight: x.overnight })),
        });
        for (const x of shifts)
          lines.push(`${x.label}：净 ${hm139(x.net)}${x.brk ? `（在岗 ${hm139(x.gross)} 扣休息 ${x.brk} 分钟）` : ""}${x.overnight ? "（跨夜）" : ""}`);
        lines.push(`共 ${shifts.length} 班，净工时合计 ${hm139(totalNet)}（${totalNet} 分钟 = ${fmt139(totalNet / 60)} 小时），平均每班 ${hm139(Math.round(totalNet / shifts.length))}，最长一班净 ${hm139(longest)}${totalBreak ? `，休息合计 ${totalBreak} 分钟已扣` : "，未扣任何休息（各行未给休息分钟）"}`);
        break;
      }
      case "pay": {
        const rate = posOf("hourlyRate", "时薪", 1e6);
        const cur = currencyOf();
        const kinds: Array<[string, string, string, string]> = [
          ["regularHours", "正常工时", "", ""],
          ["overtimeHours", "加班工时", "overtimeMultiplier", "加班倍率"],
          ["weekendHours", "周末/休息日工时", "weekendMultiplier", "周末倍率"],
          ["holidayHours", "节假日工时", "holidayMultiplier", "节假日倍率"],
        ];
        let total = 0, totalHours = 0;
        const parts: Array<{ kind: string; hours: number; multiplier: number; amount: number }> = [];
        for (const [hName, hZh, mName, mZh] of kinds) {
          const hours = optHours(hName, hZh);
          if (mName) {
            const mv = field(mName);
            if (hours !== undefined && hours > 0 && mv === undefined)
              bad(`${hName} (${hZh}) needs ${mName} (${mZh}) — no multiplier is built in (rates differ by place and contract, give yours like 1.5/2/3); nothing was done`);
            if ((hours === undefined || hours === 0) && mv !== undefined)
              bad(`${mName} (${mZh}) given without ${hName} (${hZh}) hours — which hours it applies to is not guessed; nothing was done`);
          }
          if (hours === undefined || hours === 0) continue;
          let mult = 1;
          if (mName) {
            mult = numOf(field(mName), mName);
            if (mult <= 0 || mult > 10)
              bad(`${mName} (${mZh}) must be > 0 and <= 10, got ${fmt139(mult)}; nothing was done`);
          }
          const amount = rate * hours * mult;
          total += amount; totalHours += hours;
          parts.push({ kind: hName, hours, multiplier: mult, amount });
          lines.push(`${hZh} ${fmt139(hours)} 小时 × 时薪 ${fmt139(rate)}${mName ? ` × ${fmt139(mult)} 倍` : ""} = ${money(amount, cur)}`);
        }
        if (!parts.length)
          bad(`op=pay （加班工资） needs at least one of regularHours/overtimeHours/weekendHours/holidayHours above 0, with its multiplier for the last three; nothing was done`);
        if (totalHours > 744)
          bad(`total hours ${fmt139(totalHours)} is above 744 (one month) — check the figures; nothing was done`);
        Object.assign(details, { hourlyRate: rate, currency: cur, totalHours, total, parts, effectiveHourlyRate: total / totalHours });
        lines.push(`合计 ${fmt139(totalHours)} 小时，工资 ${money(total, cur)}${cur ? "" : "（未指定币种，只报数）"}，折合平均时薪 ${money(total / totalHours, cur)}`);
        break;
      }
      case "hourly_rate": {
        const cur = currencyOf();
        const hasMonthly = field("monthlySalary") !== undefined;
        const hasDaily = field("dailySalary") !== undefined;
        if (hasMonthly === hasDaily)
          bad(`op=hourly_rate （时薪换算） needs exactly one of monthlySalary （月薪） / dailySalary （日薪）; nothing was done`);
        let rate: number, how: string, divisorHours: number;
        if (hasDaily) {
          if (field("monthlyHours") !== undefined || field("workDaysPerMonth") !== undefined)
            bad(`dailySalary （日薪） divides by hoursPerDay （每天工时） only — monthlyHours/workDaysPerMonth belong to monthlySalary; nothing was done`);
          const daily = posOf("dailySalary", "日薪", 1e7);
          const hpd = posOf("hoursPerDay", "每天工时", 24);
          divisorHours = hpd;
          rate = daily / hpd;
          how = `日薪 ${fmt139(daily)}${cur ? ` ${cur}` : ""} ÷ 每天 ${fmt139(hpd)} 小时`;
        } else {
          const monthly = posOf("monthlySalary", "月薪", 1e7);
          const byHours = field("monthlyHours") !== undefined;
          const byDays = field("workDaysPerMonth") !== undefined || field("hoursPerDay") !== undefined;
          if (byHours === byDays)
            bad(`monthlySalary （月薪） needs exactly one divisor: monthlyHours （月工时） or workDaysPerMonth+hoursPerDay （每月工作天数+每天工时） — no standard days are built in, give yours; nothing was done`);
          if (byHours) {
            divisorHours = posOf("monthlyHours", "月工时", 744);
            how = `月薪 ${fmt139(monthly)}${cur ? ` ${cur}` : ""} ÷ 月工时 ${fmt139(divisorHours)} 小时`;
          } else {
            if (field("workDaysPerMonth") === undefined || field("hoursPerDay") === undefined)
              bad(`workDaysPerMonth and hoursPerDay must come together （每月工作天数 + 每天工时）; nothing was done`);
            const days = numOf(field("workDaysPerMonth"), "workDaysPerMonth");
            if (days <= 0 || days > 31)
              bad(`workDaysPerMonth （每月工作天数） must be > 0 and <= 31, got ${fmt139(days)}; nothing was done`);
            const hpd = posOf("hoursPerDay", "每天工时", 24);
            divisorHours = days * hpd;
            how = `月薪 ${fmt139(monthly)}${cur ? ` ${cur}` : ""} ÷ （每月 ${fmt139(days)} 天 × 每天 ${fmt139(hpd)} 小时 = ${fmt139(divisorHours)} 小时）`;
          }
          rate = monthly / divisorHours;
        }
        Object.assign(details, { hourlyRate: rate, divisorHours, currency: cur });
        lines.push(`${how}，时薪 ${money(rate, cur)}${cur ? "" : "（未指定币种，只报数）"}`);
        break;
      }
      case "balance": {
        const target = posOf("targetHours", "目标/应出勤工时", 744);
        const workedV = field("workedHours");
        if (workedV === undefined)
          bad(`op=balance （工时差额） needs targetHours+workedHours （应出勤工时+已工作工时）; nothing was done`);
        const worked = numOf(workedV, "workedHours");
        if (worked < 0 || worked > 744)
          bad(`workedHours （已工作工时） must be between 0 and 744, got ${fmt139(worked)}; nothing was done`);
        const diff = worked - target;
        Object.assign(details, { targetHours: target, workedHours: worked, diffHours: diff });
        if (Math.abs(diff) < 1e-9) {
          lines.push(`应出勤 ${fmt139(target)} 小时，已工作 ${fmt139(worked)} 小时，正好达标，差额 0`);
        } else if (diff > 0) {
          lines.push(`应出勤 ${fmt139(target)} 小时，已工作 ${fmt139(worked)} 小时，多出 ${fmt139(diff)} 小时（${hm139(Math.round(diff * 60))}）`);
        } else {
          lines.push(`应出勤 ${fmt139(target)} 小时，已工作 ${fmt139(worked)} 小时，还差 ${fmt139(-diff)} 小时（${hm139(Math.round(-diff * 60))}）`);
        }
        if (field("daysRemaining") !== undefined) {
          const days = numOf(field("daysRemaining"), "daysRemaining");
          if (!Number.isInteger(days) || days < 1 || days > 366)
            bad(`daysRemaining （剩余天数） must be an integer between 1 and 366, got ${fmt139(days)}; nothing was done`);
          details.daysRemaining = days;
          if (diff < 0) {
            const perDay = -diff / days;
            details.hoursPerDayNeeded = perDay;
            lines.push(`剩余 ${days} 天平均每天需补 ${fmt139(perDay)} 小时（约 ${hm139(Math.round(perDay * 60))}）`);
          } else {
            lines.push(`剩余 ${days} 天无需补工时（已${diff > 0 ? "超出" : "达标"}）`);
          }
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（倍率/每月工作天数一律由你给，不内置法规或标准天数；休息只在给了分钟数时才扣；"
      + "只算数，不作法律/合同/税务结论；日期计算用 date_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "work_calc",
    description: "Deterministic work-hours and overtime-pay maths — never add shift hours or overtime amounts in your head （班次时长 工时汇总 加班工资 时薪换算 工时差额）. No labour-law figures built in: overtime/weekend/holiday multipliers and monthly work days are always given by the user, never defaulted; hours without their multiplier (or a multiplier without hours) refuse. Times are 24h \"HH:MM\"; end before start means next day (night shift, stated), end == start refuses. Breaks deducted only when breakMinutes is given, stated. op=duration startTime+endTime (+breakMinutes) -> gross/net minutes and hours. op=timesheet entries [[start,end],[start,end,breakMinutes],[label,start,end,breakMinutes?],...] -> per-shift net, total, average, longest. op=pay hourlyRate + regularHours / overtimeHours+overtimeMultiplier / weekendHours+weekendMultiplier / holidayHours+holidayMultiplier (+currency label) -> breakdown, total (exact plus cents), effective hourly rate. op=hourly_rate monthlySalary with monthlyHours or workDaysPerMonth+hoursPerDay, or dailySalary+hoursPerDay -> hourly rate. op=balance targetHours+workedHours (+daysRemaining) -> shortfall/surplus and per-day catch-up. Missing op inferred only from an unambiguous field set. Calendar dates are date_calc, money maths finance_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC139).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "duration 班次时长， timesheet 工时汇总， pay 加班工资， hourly_rate 时薪换算， balance 工时差额 (inferred from an unambiguous field set only)",
            startTime: "shift start 24h \"HH:MM\" （上班时间）",
            endTime: "shift end 24h \"HH:MM\" （下班时间）; before start = next day, stated; equal to start refuses",
            breakMinutes: "unpaid break minutes deducted （休息分钟）; omitted = no deduction, stated",
            entries: "shift rows [[start,end],[start,end,breakMinutes],[label,start,end,breakMinutes?],...] （工时记录）, 1-62 rows",
            hourlyRate: "pay per hour （时薪）",
            regularHours: "regular hours at 1x （正常工时）",
            overtimeHours: "overtime hours （加班工时）, needs overtimeMultiplier — none built in",
            overtimeMultiplier: "overtime multiplier given by the user like 1.5 （加班倍率）",
            weekendHours: "weekend/rest-day hours （周末工时）, needs weekendMultiplier",
            weekendMultiplier: "weekend multiplier given by the user like 2 （周末倍率）",
            holidayHours: "public-holiday hours （节假日工时）, needs holidayMultiplier",
            holidayMultiplier: "holiday multiplier given by the user like 3 （节假日倍率）",
            currency: "currency label like CNY/USD/元 （币种）; omitted = numbers only, stated",
            monthlySalary: "monthly salary （月薪）, with monthlyHours or workDaysPerMonth+hoursPerDay",
            dailySalary: "daily salary （日薪）, with hoursPerDay",
            monthlyHours: "paid hours per month （月工时）",
            workDaysPerMonth: "work days per month given by the user （每月工作天数） — no standard days built in",
            hoursPerDay: "hours per work day （每天工时）",
            targetHours: "required/target hours （应出勤工时）",
            workedHours: "hours already worked （已工作工时）",
            daysRemaining: "days left to catch up （剩余天数）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, workCalc);
}
