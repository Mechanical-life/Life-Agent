// loop140 capability batch: tariff_calc — deterministic time-of-use
// electricity tariff maths （分时电费 峰平谷 时段拆分 错峰节省
// 方案对比） — zero new dependencies, no credentials/cost/network,
// read-only (returns text, writes no file).
// Gap evidence: the 170-tool catalog's energy_calc does power x
// time, a flat price and cumulative tier （阶梯） pricing, but
// nothing knows time-of-use （峰/平/谷/尖峰） tariffs: "峰段 120 度
// 0.85、谷段 200 度 0.35 一共多少、比统一价省多少" / "1500W 空调
// 22 点开到次日 6 点，谷段 23-7 点 0.35、其余 0.85，电费多少" /
// "洗衣机挪到谷段每月省多少" fall back to the model splitting
// clock windows across tariff periods in its head, where the
// midnight wrap and the boundary minutes slip.
// Rules (stated in results): NO tariff figures are built in —
// every price, period boundary and fixed fee is given by the user
// (peak/valley hours and prices differ by city and contract;
// built-in would be a false number). A kWh figure without its
// price, or a price without its kWh, refuses. The window op
// assumes the appliance draws its rated power constantly
// (dutyPercent adjusts, stated; omitted = 100% stated), times
// are 24h "HH:MM", end before start means next day and is
// stated, end == start refuses, tariff periods must not overlap
// and must cover every minute of the window — uncovered minutes
// refuse by count, never priced by guess. Money is stated exact
// plus rounded to cents; currency is a user label or stated
// unspecified. Unknown/credential-shaped/unrelated fields refuse
// by name (credential check via the D85 toolSpecGuard core, which
// reads the credential-field leaf), credential values and
// secret-shaped labels never echoed, parameter errors never echo
// the raw string. Arithmetic only — no advice on which tariff
// contract to sign, and no bill is fetched or paid.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolPlainNum, toolPosField, toolClockMinutes, toolShortLabel, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt140(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");
/** Money rounded to cents, half up. */
export function cents140(n: number): number { return Math.round(n * 100) / 100; }

interface OpDef140 { zh: string; fields: string[] }
const OPS140: Record<string, OpDef140> = {
  split: { zh: "分时电费", fields: ["sharpKwh", "sharpPrice", "peakKwh", "peakPrice", "flatKwh", "flatPrice", "valleyKwh", "valleyPrice", "fixedFee", "flatRate", "currency"] },
  window: { zh: "时段拆分", fields: ["powerW", "dutyPercent", "startTime", "endTime", "periods", "currency"] },
  shift: { zh: "错峰节省", fields: ["energyKwh", "fromPrice", "toPrice", "timesPerMonth", "currency"] },
  compare: { zh: "方案对比", fields: ["usageKwh", "aFixedFee", "aPrice", "bFixedFee", "bPrice", "currency"] },
};
const OP_ALIAS140: Record<string, string> = {
  split: "split", time_of_use: "split", tou: "split", "分时电费": "split", "峰谷电费": "split", "峰平谷": "split",
  window: "window", "时段拆分": "window", "按时段算电费": "window", "跨时段电费": "window",
  shift: "shift", load_shift: "shift", "错峰节省": "shift", "错峰": "shift", "挪到谷段": "shift",
  compare: "compare", compare_plans: "compare", "方案对比": "compare", "电价方案对比": "compare", "盈亏平衡": "compare",
};

const SPEC140: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  sharpKwh: ["sharpKwh", "尖峰电量", "尖段电量"],
  sharpPrice: ["sharpPrice", "尖峰电价", "尖段电价"],
  peakKwh: ["peakKwh", "峰段电量", "峰电量"],
  peakPrice: ["peakPrice", "峰段电价", "峰电价"],
  flatKwh: ["flatKwh", "平段电量", "平电量"],
  flatPrice: ["flatPrice", "平段电价", "平电价"],
  valleyKwh: ["valleyKwh", "谷段电量", "谷电量"],
  valleyPrice: ["valleyPrice", "谷段电价", "谷电价"],
  fixedFee: ["fixedFee", "固定费用", "基本电费"],
  flatRate: ["flatRate", "统一电价", "单一电价"],
  currency: ["currency", "币种", "货币"],
  powerW: ["powerW", "功率瓦", "额定功率"],
  dutyPercent: ["dutyPercent", "占空比", "实际功率比例"],
  startTime: ["startTime", "开始时间", "开机时间"],
  endTime: ["endTime", "结束时间", "关机时间"],
  periods: ["periods", "时段表", "分时时段"],
  energyKwh: ["energyKwh", "用电量", "电量度数"],
  fromPrice: ["fromPrice", "原电价", "原时段电价"],
  toPrice: ["toPrice", "目标电价", "目标时段电价"],
  timesPerMonth: ["timesPerMonth", "每月次数", "月次数"],
  usageKwh: ["usageKwh", "月用电量", "总电量"],
  aFixedFee: ["aFixedFee", "方案A固定费", "A固定费"],
  aPrice: ["aPrice", "方案A电价", "A电价"],
  bFixedFee: ["bFixedFee", "方案B固定费", "B固定费"],
  bPrice: ["bPrice", "方案B电价", "B电价"],
};

interface Period140 { label: string; start: number; end: number; price: number; minutes: number }

export function registerCapability140Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const tariffCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC140, "tariff_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC140, name, "tariff_calc", "json");
    const present = Object.keys(SPEC140).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS140[key] ?? OP_ALIAS140[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS140).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (flat/tier pricing and appliance kWh are energy_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("periods", "powerW") && subset(OPS140.window!.fields)) op = "window";
      else if (has("sharpKwh", "peakKwh", "flatKwh", "valleyKwh", "sharpPrice", "peakPrice", "flatPrice", "valleyPrice") && subset(OPS140.split!.fields)) op = "split";
      else if (has("fromPrice", "toPrice") && subset(OPS140.shift!.fields)) op = "shift";
      else if (has("aPrice", "bPrice", "usageKwh") && subset(OPS140.compare!.fields)) op = "compare";
      if (!op)
        bad(`tariff_calc needs op （类型，如 分时电费/时段拆分/错峰节省/方案对比） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS140[op!]!.zh}）`;
    }
    const def = OPS140[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers: errors never echo the raw string */
    const numOf = (v: unknown, name: string): number => toolPlainNum(v, name, "");
    const posOf = (name: string, zh: string, max: number): number =>
      toolPosField(field, op, def.zh, "", name, zh, max);
    const optNonNeg = (name: string, zh: string, max: number): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const n = numOf(v, name);
      if (n < 0 || n > max)
        bad(`${name} (${zh}) must be between 0 and ${fmt140(max)}, got ${fmt140(n)}; nothing was done`);
      return n;
    };
    const priceOf = (v: unknown, name: string, zh: string): number => {
      const n = numOf(v, name);
      if (n < 0 || n > 10000)
        bad(`${name} (${zh}) must be between 0 and 10000 per kWh, got ${fmt140(n)}; nothing was done`);
      return n;
    };
    /* 24h "HH:MM" -> minutes; 24:00 allowed only as an end time */
    const timeOf = (v: unknown, name: string, isEnd: boolean): number =>
      toolClockMinutes(v, name, isEnd, '"22:00" or "06:30"');
    const labelOf = toolShortLabel;
    const currencyOf = (): string => toolCurrencyLabel(field);
    const money = toolMoneyText;

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "split": {
        const cur = currencyOf();
        const kinds: Array<[string, string, string, string]> = [
          ["sharpKwh", "尖峰段", "sharpPrice", "尖峰电价"],
          ["peakKwh", "峰段", "peakPrice", "峰段电价"],
          ["flatKwh", "平段", "flatPrice", "平段电价"],
          ["valleyKwh", "谷段", "valleyPrice", "谷段电价"],
        ];
        let totalKwh = 0, energyCost = 0;
        const parts: Array<{ kind: string; kwh: number; price: number; amount: number }> = [];
        for (const [kName, kZh, pName, pZh] of kinds) {
          const kwh = optNonNeg(kName, `${kZh}电量`, 1e7);
          const pv = field(pName);
          if (kwh !== undefined && kwh > 0 && pv === undefined)
            bad(`${kName} (${kZh}电量） needs ${pName} (${pZh}) — no tariff price is built in (prices differ by city and contract, give yours); nothing was done`);
          if ((kwh === undefined || kwh === 0) && pv !== undefined)
            bad(`${pName} (${pZh}) given without ${kName} (${kZh}电量） — which kWh it applies to is not guessed; nothing was done`);
          if (kwh === undefined || kwh === 0) continue;
          const price = priceOf(pv, pName, pZh);
          const amount = kwh * price;
          totalKwh += kwh; energyCost += amount;
          parts.push({ kind: kName, kwh, price, amount });
          lines.push(`${kZh} ${fmt140(kwh)} 度 × ${fmt140(price)}/度 = ${money(amount, cur)}`);
        }
        if (!parts.length)
          bad(`op=split （分时电费） needs at least one kWh+price pair above 0 (sharp/peak/flat/valley); nothing was done`);
        const fixed = optNonNeg("fixedFee", "固定费用", 1e7) ?? 0;
        const total = energyCost + fixed;
        Object.assign(details, { totalKwh, energyCost, fixedFee: fixed, total, averagePrice: energyCost / totalKwh, parts, currency: cur });
        if (fixed > 0) lines.push(`固定费用 ${money(fixed, cur)}`);
        lines.push(`合计 ${fmt140(totalKwh)} 度，电费 ${money(total, cur)}${cur ? "" : "（未指定币种，只报数）"}，平均电价 ${fmt140(energyCost / totalKwh)}/度（不含固定费用）`);
        if (field("flatRate") !== undefined) {
          const flatRate = priceOf(field("flatRate"), "flatRate", "统一电价");
          const flatTotal = totalKwh * flatRate + fixed;
          const diff = flatTotal - total;
          Object.assign(details, { flatRate, flatTotal, savingVsFlat: diff });
          lines.push(`若按统一电价 ${fmt140(flatRate)}/度（固定费用同额计入两边）：${money(flatTotal, cur)}，分时${diff > 0 ? `省 ${money(diff, cur)}` : diff < 0 ? `反而多 ${money(-diff, cur)}` : "与统一价相同"}`);
        }
        break;
      }
      case "window": {
        const cur = currencyOf();
        const powerW = posOf("powerW", "额定功率（瓦）", 1e6);
        let duty = 100;
        if (field("dutyPercent") !== undefined) {
          duty = numOf(field("dutyPercent"), "dutyPercent");
          if (duty <= 0 || duty > 100)
            bad(`dutyPercent （占空比） must be > 0 and <= 100 (percent points, 60 means 60%), got ${fmt140(duty)}; nothing was done`);
        }
        if (field("startTime") === undefined || field("endTime") === undefined)
          bad(`op=window （时段拆分） needs startTime+endTime （开机/关机时间，如 "22:00"/"06:00") and periods （时段表）; nothing was done`);
        const s = timeOf(field("startTime"), "startTime", false);
        const e = timeOf(field("endTime"), "endTime", true);
        if (e === s)
          bad(`startTime and endTime are the same time — 0 hours or 24 hours is not guessed; give the real end time (next day is end before start); nothing was done`);
        const overnight = e < s;
        const windowMinutes = overnight ? e + 1440 - s : e - s;
        const pv = field("periods");
        if (!Array.isArray(pv) || !pv.length || pv.length > 12)
          bad(`periods （时段表） must be a list of 1-12 rows [label,start,end,pricePerKwh], got ${showVal(pv)}; nothing was done`);
        const periods: Period140[] = (pv as unknown[]).map((row, i) => {
          const where = `periods[${i + 1}]`;
          if (!Array.isArray(row) || row.length !== 4)
            bad(`${where} must be [label,start,end,pricePerKwh] like ["谷段","23:00","07:00",0.35], got ${showVal(row)}; nothing was done`);
          const r = row as unknown[];
          const label = labelOf(r[0], where);
          const ps = timeOf(r[1], `${where} start`, false);
          const pe = timeOf(r[2], `${where} end`, true);
          if (pe === ps)
            bad(`${where} start and end are the same time — a 0-hour or 24-hour period is not guessed; nothing was done`);
          const price = priceOf(r[3], `${where} price`, "时段电价");
          return { label, start: ps, end: pe, price, minutes: 0 };
        });
        /* minute map of the day: overlap refuses, gaps refuse by count */
        const owner = new Array<number>(1440).fill(-1);
        periods.forEach((p, i) => {
          const len = p.end > p.start ? p.end - p.start : p.end + 1440 - p.start;
          for (let k = 0; k < len; k++) {
            const minute = (p.start + k) % 1440;
            if (owner[minute] !== -1)
              bad(`periods overlap: "${periods[owner[minute]!]!.label}" and "${p.label}" both cover ${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")} — which price applies is not guessed; nothing was done`);
            owner[minute] = i;
          }
        });
        let uncovered = 0;
        for (let k = 0; k < windowMinutes; k++) {
          const idx = owner[(s + k) % 1440]!;
          if (idx === -1) uncovered++;
          else periods[idx]!.minutes++;
        }
        if (uncovered > 0)
          bad(`periods （时段表） leave ${uncovered} of the ${windowMinutes} window minutes uncovered — no price is guessed for them; add the missing period (e.g. the non-valley hours) and retry; nothing was done`);
        const kw = (powerW / 1000) * (duty / 100);
        let totalKwh = 0, total = 0;
        const parts = periods.filter((p) => p.minutes > 0).map((p) => {
          const kwh = kw * (p.minutes / 60);
          const amount = kwh * p.price;
          totalKwh += kwh; total += amount;
          return { label: p.label, minutes: p.minutes, kwh, price: p.price, amount };
        });
        Object.assign(details, { powerW, dutyPercent: duty, windowMinutes, overnight, totalKwh, total, parts, currency: cur });
        lines.push(`${(field("startTime") as string).trim()} → ${(field("endTime") as string).trim()}${overnight ? "（次日关机，跨夜）" : ""}，共 ${windowMinutes} 分钟；额定 ${fmt140(powerW)}W${duty === 100 ? "，按满功率恒定运行计（未给占空比）" : `，占空比 ${fmt140(duty)}%`}`);
        for (const p of parts)
          lines.push(`${p.label}：${p.minutes} 分钟，${fmt140(p.kwh)} 度 × ${fmt140(p.price)}/度 = ${money(p.amount, cur)}`);
        lines.push(`合计 ${fmt140(totalKwh)} 度，电费 ${money(total, cur)}${cur ? "" : "（未指定币种，只报数）"}`);
        break;
      }
      case "shift": {
        const cur = currencyOf();
        const energy = posOf("energyKwh", "用电量（度）", 1e6);
        if (field("fromPrice") === undefined || field("toPrice") === undefined)
          bad(`op=shift （错峰节省） needs energyKwh+fromPrice+toPrice （用电量+原电价+目标电价） — no tariff price is built in; nothing was done`);
        const from = priceOf(field("fromPrice"), "fromPrice", "原电价");
        const to = priceOf(field("toPrice"), "toPrice", "目标电价");
        const saving = energy * (from - to);
        Object.assign(details, { energyKwh: energy, fromPrice: from, toPrice: to, savingPerRun: saving, currency: cur });
        lines.push(`每次 ${fmt140(energy)} 度：原时段 ${fmt140(from)}/度 = ${money(energy * from, cur)}，挪到 ${fmt140(to)}/度 = ${money(energy * to, cur)}，${saving > 0 ? `每次省 ${money(saving, cur)}` : saving < 0 ? `每次反而多 ${money(-saving, cur)}（目标电价更高）` : "两边相同，不省"}`);
        if (field("timesPerMonth") !== undefined) {
          const times = numOf(field("timesPerMonth"), "timesPerMonth");
          if (!Number.isInteger(times) || times < 1 || times > 1000)
            bad(`timesPerMonth （每月次数） must be an integer between 1 and 1000, got ${fmt140(times)}; nothing was done`);
          details.timesPerMonth = times;
          details.savingPerMonth = saving * times;
          lines.push(`每月 ${times} 次：${saving > 0 ? `月省 ${money(saving * times, cur)}` : saving < 0 ? `月多 ${money(-saving * times, cur)}` : "月省 0"}`);
        }
        break;
      }
      case "compare": {
        const cur = currencyOf();
        const usage = posOf("usageKwh", "用电量（度）", 1e7);
        if (field("aPrice") === undefined || field("bPrice") === undefined)
          bad(`op=compare （方案对比） needs usageKwh+aPrice+bPrice （用电量+方案A电价+方案B电价）, fixed fees optional; nothing was done`);
        const aPrice = priceOf(field("aPrice"), "aPrice", "方案A电价");
        const bPrice = priceOf(field("bPrice"), "bPrice", "方案B电价");
        const aFixed = optNonNeg("aFixedFee", "方案A固定费", 1e7) ?? 0;
        const bFixed = optNonNeg("bFixedFee", "方案B固定费", 1e7) ?? 0;
        const aTotal = aFixed + usage * aPrice;
        const bTotal = bFixed + usage * bPrice;
        Object.assign(details, { usageKwh: usage, aFixedFee: aFixed, aPrice, aTotal, bFixedFee: bFixed, bPrice, bTotal, currency: cur });
        lines.push(`用电 ${fmt140(usage)} 度：方案A ${money(aTotal, cur)}（固定 ${fmt140(aFixed)} + ${fmt140(aPrice)}/度），方案B ${money(bTotal, cur)}（固定 ${fmt140(bFixed)} + ${fmt140(bPrice)}/度）${field("aFixedFee") === undefined && field("bFixedFee") === undefined ? "（固定费未给，按 0 计）" : ""}`);
        const diff = aTotal - bTotal;
        lines.push(Math.abs(diff) < 1e-9 ? "两方案相同" : diff > 0 ? `方案B 省 ${money(diff, cur)}` : `方案A 省 ${money(-diff, cur)}`);
        if (aPrice === bPrice) {
          lines.push("两方案电价相同，没有盈亏平衡点，固定费低的恒胜");
        } else {
          const breakeven = (bFixed - aFixed) / (aPrice - bPrice);
          if (breakeven > 0) {
            details.breakevenKwh = breakeven;
            lines.push(`盈亏平衡用电量 ${fmt140(breakeven)} 度：${aPrice < bPrice ? "超过它方案A更省、低于它方案B更省" : "超过它方案B更省、低于它方案A更省"}`);
          } else {
            lines.push("无正的盈亏平衡点：一方案在固定费与电价上都不高于另一方案（恒胜或恒平）");
          }
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（电价/时段/固定费一律由你给，不内置任何地区电价；度 = kWh；"
      + "只算数，不替你选电价合同、不查账单不缴费；单一/阶梯电价与电器耗电用 energy_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "tariff_calc",
    description: "Deterministic time-of-use electricity tariff maths — never split peak/valley bills or clock windows in your head （分时电费 峰平谷 时段拆分 错峰节省 方案对比）. No tariff figures built in: every price, period boundary and fixed fee is given by the user, never defaulted; kWh without its price (or a price without kWh) refuses. op=split sharp/peak/flat/valley Kwh+Price pairs (+fixedFee, +flatRate to compare against a flat tariff) -> breakdown, total (exact plus cents), average price, saving vs flat. op=window powerW (+dutyPercent) startTime+endTime periods [[label,start,end,pricePerKwh],...] -> minutes/kWh/cost per tariff period; rated power assumed constant (duty stated), end before start = next day (stated), periods must not overlap and must cover every window minute (uncovered minutes refuse by count). op=shift energyKwh+fromPrice+toPrice (+timesPerMonth) -> saving per run and per month. op=compare usageKwh+aPrice+bPrice (+aFixedFee/bFixedFee) -> both totals, cheaper plan, breakeven kWh. Missing op inferred only from an unambiguous field set. Flat/tier pricing and appliance kWh are energy_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC140).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "split 分时电费， window 时段拆分， shift 错峰节省， compare 方案对比 (inferred from an unambiguous field set only)",
            sharpKwh: "sharp-peak kWh （尖峰电量）, needs sharpPrice — none built in",
            sharpPrice: "sharp-peak price per kWh given by the user （尖峰电价）",
            peakKwh: "peak kWh （峰段电量）, needs peakPrice",
            peakPrice: "peak price per kWh given by the user （峰段电价）",
            flatKwh: "flat/shoulder kWh （平段电量）, needs flatPrice",
            flatPrice: "flat/shoulder price per kWh given by the user （平段电价）",
            valleyKwh: "valley/off-peak kWh （谷段电量）, needs valleyPrice",
            valleyPrice: "valley price per kWh given by the user （谷段电价）",
            fixedFee: "fixed/basic fee added once （固定费用）; omitted = 0",
            flatRate: "flat tariff price per kWh to compare against （统一电价）",
            currency: "currency label like CNY/USD/元 （币种）; omitted = numbers only, stated",
            powerW: "appliance rated power in watts （额定功率）",
            dutyPercent: "duty cycle percent points, 60 = 60% （占空比）; omitted = 100% constant, stated",
            startTime: "run start 24h \"HH:MM\" （开机时间）",
            endTime: "run end 24h \"HH:MM\" （关机时间）; before start = next day, stated; equal refuses",
            periods: "tariff periods [[label,start,end,pricePerKwh],...] （时段表）, 1-12 rows, no overlap, must cover the whole window",
            energyKwh: "energy per run in kWh （用电量）",
            fromPrice: "current period price per kWh （原电价）",
            toPrice: "target period price per kWh （目标电价）",
            timesPerMonth: "runs per month （每月次数）",
            usageKwh: "usage in kWh for the comparison （月用电量）",
            aFixedFee: "plan A fixed fee （方案A固定费）; omitted = 0, stated",
            aPrice: "plan A price per kWh （方案A电价）",
            bFixedFee: "plan B fixed fee （方案B固定费）; omitted = 0, stated",
            bPrice: "plan B price per kWh （方案B电价）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, tariffCalc);
}
