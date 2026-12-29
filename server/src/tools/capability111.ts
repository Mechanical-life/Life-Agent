// loop111 capability batch: finance_calc — deterministic money math
// (loan amortization 等额本息/等额本金 incl. prepayment options,
// compound growth / monthly investing 定投, savings-goal deposit,
// nominal->effective annual rate, installment-fee true APR via IRR),
// zero new dependencies, no credentials/cost/network.
// Gap evidence: the 141-tool catalog has convert_units (measures/zones),
// number_format (wording/radix) and analyze_data (table profile), but
// nothing that answers "100万房贷3.1%贷30年月供多少 / 提前还20万省多少
// 利息 / 每月定投1000年化5%十年后多少 / 分期每期费率0.6%真实年化
// 多少" — models routinely miscompute all of these and a wrong monthly
// payment is a money decision made on a wrong number.
// Exactness rules stated in results: loan schedules are simulated month
// by month in integer cents (monthly rate = annual rate / 12, monthly
// interest rounded to cents, final month clears the balance) like a
// bank schedule; rates are PERCENT (3.1 means 3.1%) and echoed back;
// a loan rate under 0.5 is refused as probable decimal form (0.031);
// fixed rate assumed — LPR repricing, prepayment penalties and fees are
// explicitly not included. This is arithmetic, not financial advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";

/** Parse a money amount to integer cents. Accepts number, or string with
 *  commas / ¥ / 元 / 万 / 亿 / 千 suffixes. Refuses >2 decimal places
 *  after scaling (no silent rounding of money). */
export function parseMoney111(raw: unknown, field: string): number {
  let cents: number;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) throw new Error(`${field} must be a finite number or a money string like "100万" or "1,000,000"`);
    const s = String(raw);
    if (/[eE]/.test(s)) throw new Error(`${field} ${s} is in exponent form — send it as a plain number or string like "1000000"`);
    cents = decimalToCents111(s, 1, field);
  } else if (typeof raw === "string") {
    let s = raw.trim()
      .replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10))
      .replace(/．/g, ".").replace(/[－−]/g, "-")
      .replace(/^(人民币|RMB|¥|￥)\s*/i, "").replace(/\s*元$/, "");
    let mult = 1;
    const suffix = /(亿|万|千)$/.exec(s);
    if (suffix) {
      mult = suffix[1] === "亿" ? 100_000_000 : suffix[1] === "万" ? 10_000 : 1_000;
      s = s.slice(0, -1).trim();
    }
    if (s.includes(",")) {
      if (!/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s))
        throw new Error(`${field} "${raw.slice(0, 40)}" has misplaced thousands commas — send plain digits, e.g. "1000000" or "100万"`);
      s = s.replace(/,/g, "");
    }
    cents = decimalToCents111(s, mult, field);
  } else {
    throw new Error(`${field} must be a number or a money string like "100万" or "1,000,000"`);
  }
  if (Math.abs(cents) > 100_000_000_000_000)
    throw new Error(`${field} is beyond 1万亿 — check the amount`);
  return cents;
}

function decimalToCents111(s: string, mult: number, field: string): number {
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new Error(`${field} "${s.slice(0, 40)}" is not a plain amount (digits, optional decimal point, optional 万/亿)`);
  const frac = (m[3] ?? "").replace(/0+$/, "");
  // value = int.frac * mult yuan; cents must come out integral.
  const digits = (m[2]! + frac).replace(/^0+(?=\d)/, "");
  const scale = mult * 100; // yuan -> cents
  const denom = 10 ** frac.length;
  const numer = Number(digits) * scale;
  if (!Number.isSafeInteger(numer) || numer % denom !== 0)
    throw new Error(`${field} "${s}" has more than 2 decimal places (below 分） — round it yourself first so the rounding is your decision, then retry`);
  const cents = numer / denom;
  return m[1] === "-" ? -cents : cents;
}

/** Parse a percent rate: 3.1 means 3.1%. Accepts "3.1%" string. */
export function parseRate111(raw: unknown, field: string): number {
  let n: number;
  if (typeof raw === "number") n = raw;
  else if (typeof raw === "string" && /^[+-]?\d+(\.\d+)?%?$/.test(raw.trim()))
    n = Number(raw.trim().replace(/%$/, ""));
  else throw new Error(`${field} must be a percent number, e.g. 3.1 for 3.1% (or "3.1%")`);
  if (!Number.isFinite(n) || n < 0 || n > 100)
    throw new Error(`${field} must be between 0 and 100 (percent, e.g. 3.1 for 3.1%)`);
  return n;
}

export function fmtYuan111(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const yuan = Math.floor(abs / 100), fen = abs % 100;
  return `${sign}${yuan.toLocaleString("en-US")}.${String(fen).padStart(2, "0")}`;
}
const yuan111 = (cents: number): number => Math.round(cents) / 100;

export interface LoanMonth111 { month: number; payment: number; principal: number; interest: number; balance: number }
export interface LoanResult111 {
  monthlyPayment: number; firstPayment: number; lastPayment: number;
  totalInterest: number; totalPayment: number; schedule: LoanMonth111[];
}

/** Month-by-month amortization in integer cents. method:
 *  equal_payment （等额本息） | equal_principal （等额本金）. */
export function loanSchedule111(principalCents: number, annualRatePercent: number,
  months: number, method: string): LoanResult111 {
  const i = annualRatePercent / 1200;
  let balance = principalCents;
  let totalInterest = 0, totalPayment = 0;
  const schedule: LoanMonth111[] = [];
  const pmt = method === "equal_payment"
    ? (i === 0 ? Math.round(principalCents / months)
      : Math.round(principalCents * i / (1 - Math.pow(1 + i, -months))))
    : 0;
  const principalPer = method === "equal_principal" ? Math.round(principalCents / months) : 0;
  for (let month = 1; month <= months; month++) {
    const interest = Math.round(balance * i);
    let principal: number, payment: number;
    if (month === months || balance <= 0) {
      principal = balance; payment = balance + interest;
    } else if (method === "equal_payment") {
      payment = pmt; principal = payment - interest;
      if (principal <= 0)
        throw new Error("monthly payment does not cover the first month's interest at this rate/term — check principal, rate and term");
      if (principal > balance) { principal = balance; payment = balance + interest; }
    } else {
      principal = Math.min(principalPer, balance);
      payment = principal + interest;
    }
    balance -= principal;
    totalInterest += interest; totalPayment += payment;
    schedule.push({ month, payment, principal, interest, balance });
    if (balance <= 0 && month < months) {
      // Rounded-up payments cleared early; remaining months are zero.
      for (let m2 = month + 1; m2 <= months; m2++)
        schedule.push({ month: m2, payment: 0, principal: 0, interest: 0, balance: 0 });
      break;
    }
  }
  return {
    monthlyPayment: method === "equal_payment" ? pmt : schedule[0]!.payment,
    firstPayment: schedule[0]!.payment,
    lastPayment: schedule[schedule.length - 1]!.payment,
    totalInterest, totalPayment, schedule,
  };
}

/** Future value in cents (float, rounded at the end): lump sum +
 *  end-of-month contributions at monthly rate annualRate/12. */
export function compound111(principalCents: number, monthlyCents: number,
  annualRatePercent: number, months: number): { fv: number; contributed: number; interest: number } {
  const i = annualRatePercent / 1200;
  const growth = Math.pow(1 + i, months);
  const fv = principalCents * growth + (i === 0 ? monthlyCents * months
    : monthlyCents * (growth - 1) / i);
  const contributed = principalCents + monthlyCents * months;
  return { fv: Math.round(fv), contributed, interest: Math.round(fv) - contributed };
}

/** Required end-of-month deposit (cents, rounded UP so the target is
 *  actually reached) to hit target given existing principal. */
export function goal111(targetCents: number, principalCents: number,
  annualRatePercent: number, months: number): { monthly: number; alreadyEnough: boolean } {
  const i = annualRatePercent / 1200;
  const growth = Math.pow(1 + i, months);
  const gap = targetCents - principalCents * growth;
  if (gap <= 0) return { monthly: 0, alreadyEnough: true };
  const monthly = i === 0 ? gap / months : gap * i / (growth - 1);
  return { monthly: Math.ceil(monthly), alreadyEnough: false };
}

export function effectiveRate111(nominalPercent: number, perYear: number): number {
  return (Math.pow(1 + nominalPercent / 100 / perYear, perYear) - 1) * 100;
}
export function nominalRate111(effectivePercent: number, perYear: number): number {
  return (Math.pow(1 + effectivePercent / 100, 1 / perYear) - 1) * perYear * 100;
}

/** Installment （分期） true cost: you receive principal, repay
 *  principal/periods + principal*feeRate each period. Solve the monthly
 *  IRR by bisection; annualize nominal (x12) and effective. */
export function installment111(principalCents: number, periods: number,
  feeRatePercent: number): { payment: number; totalFee: number; monthlyIrrPercent: number;
  nominalAprPercent: number; effectiveAprPercent: number } {
  const feePer = Math.round(principalCents * feeRatePercent / 100);
  const principalPer = Math.round(principalCents / periods);
  const payment = principalPer + feePer;
  const totalFee = feePer * periods;
  if (feeRatePercent === 0)
    return { payment, totalFee: 0, monthlyIrrPercent: 0, nominalAprPercent: 0, effectiveAprPercent: 0 };
  // Solve principal = payment * (1 - (1+j)^-n) / j for j (payment here is
  // the exact unrounded annuity payment for a clean IRR).
  const exactPayment = principalCents / periods + principalCents * feeRatePercent / 100;
  let lo = 0, hi = 1;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    const pv = exactPayment * (1 - Math.pow(1 + mid, -periods)) / mid;
    if (pv > principalCents) lo = mid; else hi = mid;
  }
  const j = (lo + hi) / 2;
  return {
    payment, totalFee,
    monthlyIrrPercent: j * 100,
    nominalAprPercent: j * 12 * 100,
    effectiveAprPercent: (Math.pow(1 + j, 12) - 1) * 100,
  };
}

const SPEC111: Record<string, string[]> = {
  op: ["op", "action", "mode"],
  principal: ["principal", "amount", "loanAmount", "initial", "initialAmount"],
  annualRate: ["annualRatePercent", "ratePercent", "annualRate", "rate", "interestRate"],
  years: ["years", "year", "termYears"],
  months: ["months", "termMonths"],
  method: ["method", "repayMethod", "repayment", "repaymentMethod"],
  monthlyContribution: ["monthlyContribution", "monthly", "monthlyDeposit", "contribution"],
  target: ["target", "targetAmount", "goalAmount"],
  frequency: ["frequency", "compoundsPerYear", "compounding", "compoundFrequency"],
  effectiveRate: ["effectiveRatePercent", "effectiveRate", "ear"],
  paidMonths: ["paidMonths", "monthsPaid", "elapsedMonths"],
  prepay: ["prepay", "prepayAmount", "prepayment"],
  periods: ["periods", "installments", "terms"],
  feeRate: ["feeRatePercent", "feeRate", "monthlyFeeRate", "periodFeeRate"],
  schedule: ["schedule", "scheduleDetail"],
};
const OP_FIELDS111: Record<string, string[]> = {
  loan: ["principal", "annualRate", "years", "months", "method", "paidMonths", "prepay", "schedule"],
  compound: ["principal", "annualRate", "years", "months", "monthlyContribution", "frequency"],
  goal: ["target", "principal", "annualRate", "years", "months"],
  apr: ["annualRate", "effectiveRate", "frequency"],
  installment: ["principal", "periods", "months", "feeRate"],
};
const FREQ111: Record<string, number> = {
  yearly: 1, annual: 1, annually: 1, "年": 1, semiannual: 2, "半年": 2,
  quarterly: 4, "季": 4, monthly: 12, "月": 12, daily: 365, "日": 365,
};

export function registerCapability111Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const financeCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC111, "finance_calc");
    const field = (name: string): unknown => toolSpecField(a, SPEC111, name, "finance_calc", "strict");
    const run = <T,>(fn: () => T): T => {
      try { return fn(); } catch (e) { return bad(e instanceof Error ? e.message : String(e)); }
    };
    const opRaw = field("op");
    let op = opRaw === undefined ? "loan"
      : typeof opRaw === "string" ? opRaw.trim().toLowerCase().replace(/[\s-]+/g, "_")
      : bad("op must be a string: loan, compound, goal, apr, or installment");
    if (["贷款", "房贷", "月供", "mortgage", "amortization"].includes(op)) op = "loan";
    if (["复利", "定投", "growth", "savings"].includes(op)) op = "compound";
    if (["目标", "储蓄目标", "存钱目标"].includes(op)) op = "goal";
    if (["年化", "实际年化", "年化换算", "effective_rate"].includes(op)) op = "apr";
    if (["分期", "分期费率", "信用卡分期"].includes(op)) op = "installment";
    if (!OP_FIELDS111[op])
      bad(`op must be loan, compound, goal, apr, or installment, got "${String(opRaw).slice(0, 40)}"`);
    for (const name of Object.keys(SPEC111)) {
      if (name === "op" || OP_FIELDS111[op]!.includes(name)) continue;
      if (field(name) !== undefined)
        bad(`${name} does not apply to op=${op}; op=${op} takes ${OP_FIELDS111[op]!.join(", ")}`);
    }
    const money = (name: string, required: boolean): number | undefined => {
      const v = field(name);
      if (v === undefined) {
        if (required) bad(`op=${op} needs ${name} (e.g. "100万" or 1000000); nothing was done`);
        return undefined;
      }
      return run(() => parseMoney111(v, name));
    };
    const rate = (name: string, required: boolean): number | undefined => {
      const v = field(name);
      if (v === undefined) {
        if (required) bad(`op=${op} needs ${name} in percent, e.g. 3.1 for 3.1%; nothing was done`);
        return undefined;
      }
      return run(() => parseRate111(v, name));
    };
    const termMonths = (required: boolean): number | undefined => {
      const y = field("years"), m = field("months");
      const toMonths = (v: unknown, per: number, name: string): number => {
        const n = typeof v === "number" ? v
          : typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : NaN;
        if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(n * per))
          bad(`${name} must be a positive ${per === 12 ? "number of years (whole months, e.g. 30 or 2.5)" : "integer number of months"}`);
        return n * per;
      };
      const ym = y === undefined ? undefined : toMonths(y, 12, "years");
      const mm = m === undefined ? undefined : toMonths(m, 1, "months");
      if (ym !== undefined && mm !== undefined && ym !== mm)
        bad(`years and months disagree (${ym} vs ${mm} months); send one — nothing was done`);
      const months = ym ?? mm;
      if (months === undefined) {
        if (required) bad(`op=${op} needs years or months (e.g. years=30); nothing was done`);
        return undefined;
      }
      if (months > 600) bad("term is beyond 600 months (50 years) — check years/months");
      return months;
    };
    const frequency = (): number => {
      const v = field("frequency");
      if (v === undefined) return 12;
      if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 365) return v;
      if (typeof v === "string") {
        const key = v.trim().toLowerCase();
        if (FREQ111[key]) return FREQ111[key]!;
        if (/^\d+$/.test(key) && Number(key) >= 1 && Number(key) <= 365) return Number(key);
      }
      return bad("frequency must be yearly, semiannual, quarterly, monthly, daily, or compounds per year 1-365");
    };
    const note = "按固定年利率/12 为月利率估算，不含 LPR 重定价、手续费/违约金，以银行/机构合同为准；这是算术不是理财建议 (fixed-rate arithmetic, not financial advice).";

    if (op === "loan") {
      const principal = money("principal", true)!;
      if (principal <= 0) bad("principal must be positive");
      const annualRate = rate("annualRate", true)!;
      const explicitPercent = a["annualRatePercent"] !== undefined || a["ratePercent"] !== undefined;
      if (annualRate > 0 && annualRate < 0.5 && !explicitPercent)
        bad(`annualRate=${annualRate} looks like decimal form — rates here are percent: send 3.1 for 3.1%. If ${annualRate}% is really meant, resend as annualRatePercent=${annualRate}`);
      const months = termMonths(true)!;
      const methodRaw = field("method");
      let method = "equal_payment";
      if (methodRaw !== undefined) {
        if (typeof methodRaw !== "string") bad("method must be equal_payment （等额本息） or equal_principal （等额本金）");
        const mkey = (methodRaw as string).trim().toLowerCase().replace(/[\s-]+/g, "_");
        if (["equal_payment", "annuity", "等额本息"].includes(mkey)) method = "equal_payment";
        else if (["equal_principal", "等额本金"].includes(mkey)) method = "equal_principal";
        else bad(`method must be equal_payment （等额本息） or equal_principal （等额本金）, got "${(methodRaw as string).slice(0, 40)}"`);
      }
      const schedRaw = field("schedule");
      let sched = "summary";
      if (schedRaw !== undefined) {
        if (typeof schedRaw !== "string" || !["summary", "full", "none"].includes(schedRaw.trim().toLowerCase()))
          bad("schedule must be summary (default), full, or none");
        sched = (schedRaw as string).trim().toLowerCase();
      }
      const r = run(() => loanSchedule111(principal, annualRate, months, method));
      const methodZh = method === "equal_payment" ? "等额本息" : "等额本金";
      const first = r.schedule[0]!, last = r.schedule[r.schedule.length - 1]!;
      let text = `贷款 ${fmtYuan111(principal)} 元、年利率 ${annualRate}%、${months} 期（${months / 12} 年）、${methodZh}：` +
        (method === "equal_payment"
          ? `月供 ${fmtYuan111(r.monthlyPayment)} 元（末月 ${fmtYuan111(r.lastPayment)} 元）`
          : `首月 ${fmtYuan111(r.firstPayment)} 元、逐月递减、末月 ${fmtYuan111(r.lastPayment)} 元`) +
        `；总利息 ${fmtYuan111(r.totalInterest)} 元，总还款 ${fmtYuan111(r.totalPayment)} 元。` +
        `首月本金 ${fmtYuan111(first.principal)} / 利息 ${fmtYuan111(first.interest)} 元。`;
      const details: Record<string, unknown> = {
        op, principal: yuan111(principal), annualRatePercent: annualRate, months, method,
        monthlyPayment: yuan111(r.monthlyPayment), firstPayment: yuan111(r.firstPayment),
        lastPayment: yuan111(r.lastPayment), totalInterest: yuan111(r.totalInterest),
        totalPayment: yuan111(r.totalPayment),
      };
      if (sched !== "none") {
        const yearly: Array<Record<string, number>> = [];
        for (let y0 = 0; y0 < months; y0 += 12) {
          const slice = r.schedule.slice(y0, y0 + 12);
          yearly.push({
            year: y0 / 12 + 1,
            principal: yuan111(slice.reduce((s, x) => s + x.principal, 0)),
            interest: yuan111(slice.reduce((s, x) => s + x.interest, 0)),
            balanceEnd: yuan111(slice[slice.length - 1]!.balance),
          });
        }
        details["scheduleYearly"] = yearly;
      }
      if (sched === "full")
        details["scheduleMonthly"] = r.schedule.map((x) => ({
          month: x.month, payment: yuan111(x.payment), principal: yuan111(x.principal),
          interest: yuan111(x.interest), balance: yuan111(x.balance),
        }));
      // ---- optional prepayment analysis ----
      const paidRaw = field("paidMonths"), prepayRaw = field("prepay");
      if ((paidRaw === undefined) !== (prepayRaw === undefined))
        bad("prepayment analysis needs both paidMonths (payments already made) and prepay (amount); nothing was done");
      if (paidRaw !== undefined) {
        const paid = typeof paidRaw === "number" ? paidRaw
          : typeof paidRaw === "string" && /^\d+$/.test(paidRaw.trim()) ? Number(paidRaw.trim()) : NaN;
        if (!Number.isInteger(paid) || paid < 0 || paid >= months)
          bad(`paidMonths must be an integer 0-${months - 1} (payments already made)`);
        const prepay = money("prepay", true)!;
        if (prepay <= 0) bad("prepay must be positive");
        const balanceNow = paid === 0 ? principal : r.schedule[paid - 1]!.balance;
        const futureInterest = r.schedule.slice(paid).reduce((s, x) => s + x.interest, 0);
        if (prepay >= balanceNow) {
          text += ` 已还 ${paid} 期后剩余本金 ${fmtYuan111(balanceNow)} 元，提前还款 ${fmtYuan111(prepay)} 元足够结清（结清需还剩余本金 ${fmtYuan111(balanceNow)} 元，不含当期利息与违约金），省下后续利息 ${fmtYuan111(futureInterest)} 元。`;
          details["prepay"] = { paidMonths: paid, balanceNow: yuan111(balanceNow), payoff: true, interestSaved: yuan111(futureInterest) };
        } else {
          const remain = months - paid;
          const newBalance = balanceNow - prepay;
          // Option A: keep the remaining term, payment drops.
          const aRes = run(() => loanSchedule111(newBalance, annualRate, remain, method));
          const savedA = futureInterest - aRes.totalInterest;
          // Option B: keep paying the current amount, term shortens.
          const keepPayment = method === "equal_payment" ? r.monthlyPayment : null;
          const keepPrincipal = method === "equal_principal"
            ? Math.round(principal / months) : null;
          let bal = newBalance, monthsB = 0, interestB = 0;
          const i = annualRate / 1200;
          while (bal > 0 && monthsB < remain) {
            const interest = Math.round(bal * i);
            let prin: number;
            if (keepPayment !== null) {
              prin = keepPayment - interest;
              if (prin <= 0) break;
            } else prin = Math.min(keepPrincipal!, bal);
            prin = Math.min(prin, bal);
            bal -= prin; interestB += interest; monthsB++;
          }
          const savedB = futureInterest - interestB;
          text += ` 已还 ${paid} 期后剩余本金 ${fmtYuan111(balanceNow)} 元，提前还 ${fmtYuan111(prepay)} 元后剩 ${fmtYuan111(newBalance)} 元：` +
            `方案一期限不变（剩 ${remain} 期）${method === "equal_payment" ? `月供降到 ${fmtYuan111(aRes.monthlyPayment)} 元` : `首月降到 ${fmtYuan111(aRes.firstPayment)} 元`}，省利息 ${fmtYuan111(savedA)} 元；` +
            `方案二月供不变，剩余期数 ${remain}→${monthsB} 期，省利息 ${fmtYuan111(savedB)} 元。`;
          details["prepay"] = {
            paidMonths: paid, balanceNow: yuan111(balanceNow), prepay: yuan111(prepay),
            newBalance: yuan111(newBalance), remainingMonths: remain,
            keepTerm: { monthlyPayment: yuan111(aRes.monthlyPayment), firstPayment: yuan111(aRes.firstPayment), totalInterest: yuan111(aRes.totalInterest), interestSaved: yuan111(savedA) },
            keepPayment: { months: monthsB, totalInterest: yuan111(interestB), interestSaved: yuan111(savedB) },
          };
        }
      }
      return { text: `${text} ${note}`, details };
    }

    if (op === "compound") {
      const principal = money("principal", false) ?? 0;
      const monthly = money("monthlyContribution", false) ?? 0;
      if (principal < 0 || monthly < 0) bad("principal and monthlyContribution cannot be negative");
      if (principal === 0 && monthly === 0)
        bad("op=compound needs principal and/or monthlyContribution; nothing was done");
      const annualRate = rate("annualRate", true)!;
      const months = termMonths(true)!;
      const freq = frequency();
      let fv: number, contributed: number, interest: number, basis: string;
      if (monthly > 0) {
        if (freq !== 12)
          bad("monthlyContribution （定投） is simulated with monthly compounding — drop frequency or set it to monthly; a lump sum alone can use other frequencies");
        ({ fv, contributed, interest } = compound111(principal, monthly, annualRate, months));
        basis = "每月末投入、按月复利（月利率=年利率/12）";
      } else if (freq === 12) {
        ({ fv, contributed, interest } = compound111(principal, 0, annualRate, months));
        basis = "按月复利（月利率=年利率/12）";
      } else {
        const yearsFloat = months / 12;
        fv = Math.round(principal * Math.pow(1 + annualRate / 100 / freq, freq * yearsFloat));
        contributed = principal; interest = fv - principal;
        basis = `每年复利 ${freq} 次`;
      }
      const ear = effectiveRate111(annualRate, freq);
      return {
        text: `本金 ${fmtYuan111(principal)} 元${monthly > 0 ? ` + 每月投入 ${fmtYuan111(monthly)} 元` : ""}、年利率 ${annualRate}%（实际年化约 ${ear.toFixed(4)}%）、${months} 个月后：` +
          `终值 ${fmtYuan111(fv)} 元（累计投入 ${fmtYuan111(contributed)} 元，利息 ${fmtYuan111(interest)} 元）。${basis}。${note}`,
        details: {
          op, principal: yuan111(principal), monthlyContribution: yuan111(monthly),
          annualRatePercent: annualRate, effectiveAnnualPercent: Number(ear.toFixed(6)),
          months, futureValue: yuan111(fv), totalContributed: yuan111(contributed),
          interestEarned: yuan111(interest),
        },
      };
    }

    if (op === "goal") {
      const target = money("target", true)!;
      if (target <= 0) bad("target must be positive");
      const principal = money("principal", false) ?? 0;
      if (principal < 0) bad("principal cannot be negative");
      const annualRate = rate("annualRate", false) ?? 0;
      const months = termMonths(true)!;
      const g = goal111(target, principal, annualRate, months);
      if (g.alreadyEnough) {
        const grown = compound111(principal, 0, annualRate, months).fv;
        return {
          text: `已有 ${fmtYuan111(principal)} 元按年利率 ${annualRate}% 放 ${months} 个月约变 ${fmtYuan111(grown)} 元，已达到目标 ${fmtYuan111(target)} 元，无需再每月存。${note}`,
          details: { op, target: yuan111(target), principal: yuan111(principal), annualRatePercent: annualRate, months, monthlyDeposit: 0, projected: yuan111(grown) },
        };
      }
      const check = compound111(principal, g.monthly, annualRate, months);
      return {
        text: `目标 ${fmtYuan111(target)} 元、已有 ${fmtYuan111(principal)} 元、年利率 ${annualRate}%、${months} 个月：每月末存 ${fmtYuan111(g.monthly)} 元` +
          `（向上取整到分），累计存入 ${fmtYuan111(g.monthly * months)} 元 + 本金，利息约 ${fmtYuan111(check.interest)} 元，到期约 ${fmtYuan111(check.fv)} 元。${note}`,
        details: {
          op, target: yuan111(target), principal: yuan111(principal),
          annualRatePercent: annualRate, months, monthlyDeposit: yuan111(g.monthly),
          totalDeposits: yuan111(g.monthly * months), interestEarned: yuan111(check.interest),
          projected: yuan111(check.fv),
        },
      };
    }

    if (op === "apr") {
      const nominal = rate("annualRate", false);
      const effective = rate("effectiveRate", false);
      if ((nominal === undefined) === (effective === undefined))
        bad("op=apr needs exactly one of annualRate (nominal, 名义年利率） or effectiveRate (effective, 实际年化）; nothing was done");
      const freq = frequency();
      if (nominal !== undefined) {
        const ear = effectiveRate111(nominal, freq);
        return {
          text: `名义年利率 ${nominal}%、每年复利 ${freq} 次：实际年化 ${ear.toFixed(4)}%，每期利率 ${(nominal / freq).toFixed(6)}%。复利次数越多实际年化越高。`,
          details: { op, nominalPercent: nominal, compoundsPerYear: freq, effectivePercent: Number(ear.toFixed(6)), periodRatePercent: Number((nominal / freq).toFixed(8)) },
        };
      }
      const nom = nominalRate111(effective!, freq);
      return {
        text: `实际年化 ${effective}%、每年复利 ${freq} 次：对应名义年利率 ${nom.toFixed(4)}%，每期利率 ${(nom / freq).toFixed(6)}%。`,
        details: { op, effectivePercent: effective, compoundsPerYear: freq, nominalPercent: Number(nom.toFixed(6)), periodRatePercent: Number((nom / freq).toFixed(8)) },
      };
    }

    // op=installment
    const principal = money("principal", true)!;
    if (principal <= 0) bad("principal must be positive");
    const periodsRaw = field("periods");
    const monthsRaw = field("months");
    const toPeriods = (v: unknown, name: string): number => {
      const n = typeof v === "number" ? v
        : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isInteger(n) || n < 1 || n > 360)
        bad(`${name} must be an integer 1-360 (installment periods)`);
      return n;
    };
    const p1 = periodsRaw === undefined ? undefined : toPeriods(periodsRaw, "periods");
    const p2 = monthsRaw === undefined ? undefined : toPeriods(monthsRaw, "months");
    if (p1 !== undefined && p2 !== undefined && p1 !== p2)
      bad(`periods and months disagree (${p1} vs ${p2}); send one — nothing was done`);
    const periods = p1 ?? p2;
    if (periods === undefined) bad("op=installment needs periods （分期期数）, e.g. periods=12; nothing was done");
    const feeRate = rate("feeRate", true)!;
    if (feeRate > 10) bad("feeRate is the per-period fee in percent (e.g. 0.6 for 每期费率0.6%) — above 10%/period looks like a different number; check it");
    const r = installment111(principal, periods!, feeRate);
    return {
      text: `分期 ${fmtYuan111(principal)} 元、${periods} 期、每期费率 ${feeRate}%：每期还 ${fmtYuan111(r.payment)} 元，总手续费 ${fmtYuan111(r.totalFee)} 元。` +
        `表面年费率 ${(feeRate * 12).toFixed(2)}%，但本金逐月减少、手续费按全额收，真实年化（IRR)约 ${r.nominalAprPercent.toFixed(2)}%（实际年化 ${r.effectiveAprPercent.toFixed(2)}%）。${note}`,
      details: {
        op, principal: yuan111(principal), periods, feeRatePercentPerPeriod: feeRate,
        paymentPerPeriod: yuan111(r.payment), totalFee: yuan111(r.totalFee),
        surfaceAnnualFeePercent: Number((feeRate * 12).toFixed(6)),
        monthlyIrrPercent: Number(r.monthlyIrrPercent.toFixed(6)),
        trueNominalAprPercent: Number(r.nominalAprPercent.toFixed(6)),
        trueEffectiveAprPercent: Number(r.effectiveAprPercent.toFixed(6)),
      },
    };
  };

  registry.register({
    name: "finance_calc",
    description: "Deterministic money math — never compute these in your head （房贷月供 贷款利息 提前还款 定投复利 分期真实年化）. Rates are PERCENT: 3.1 means 3.1%. op=loan (default) principal (\"100万\" ok) + annualRate + years/months + method equal_payment 等额本息 (default) or equal_principal 等额本金 -> monthly payment, total interest, yearly schedule (schedule=full for monthly); add paidMonths+prepay for early-repayment options （期限不变月供降 / 月供不变期限缩， interest saved each). op=compound principal and/or monthlyContribution （定投） + annualRate + years -> future value and interest (frequency yearly/quarterly/monthly/daily for lump sums). op=goal target + annualRate + years (+principal already saved) -> required monthly deposit. op=apr annualRate (nominal) or effectiveRate + frequency -> the other rate. op=installment principal + periods + feeRate （每期费率%， e.g. 0.6) -> per-period payment, total fee and the TRUE annualized cost (IRR), which is roughly double the surface fee rate. Fixed-rate arithmetic only, not financial advice.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC111).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "loan (default), compound, goal, apr, or installment",
            principal: "amount in yuan, number or string like \"100万\" / \"1,000,000\"",
            annualRate: "annual rate in PERCENT, e.g. 3.1 for 3.1%",
            years: "term in years (whole months, e.g. 30 or 2.5)",
            months: "term in months (alternative to years)",
            method: "op=loan: equal_payment 等额本息 (default) or equal_principal 等额本金",
            monthlyContribution: "op=compound: amount invested at each month end （定投）",
            target: "op=goal: target amount to reach",
            frequency: "compounding: yearly, semiannual, quarterly, monthly (default), daily, or 1-365",
            effectiveRate: "op=apr: effective annual rate in percent （实际年化）",
            paidMonths: "op=loan prepay: payments already made",
            prepay: "op=loan prepay: early repayment amount",
            periods: "op=installment: number of installment periods",
            feeRate: "op=installment: per-period fee in percent, e.g. 0.6 for 每期费率0.6%",
            schedule: "op=loan: summary (default, yearly), full (monthly), or none",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, financeCalc);
}
