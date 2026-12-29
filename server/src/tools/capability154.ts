// loop154 capability batch: pet_calc — deterministic pet-care
// quantities （宠物计算 喂食量 每天喂多少 一袋粮吃多久 体重变化
// 疫苗间隔 驱虫间隔 下次疫苗 用量换算 饮水量 用品消耗 猫砂用量）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 184-tool catalog prices subscriptions, transit,
// parking, taxi rides, mobile plans, shipping, rent, deals, dining
// bills, storage and garden quantities, body_calc does human body
// figures, but nothing does pet quantities: grep 宠物/喂养/疫苗 in
// every tool source hits nothing. "5 公斤的猫按每公斤每天 12 克
// 喂、一天两顿每顿多少、2 公斤一袋吃多久" / "从 4.2 公斤涨到
// 4.6 公斤、两个月涨了百分之几" / "上次疫苗 2026-01-15、间隔
// 365 天下次哪天、还剩几天" / "标签写每公斤 10 毫克、5 公斤
// 每次多少毫克、浓度每毫升 50 毫克是多少毫升" / "按每公斤
// 每天 50 毫升、一天喝多少水" / "猫砂每天用 0.3 公斤、10 公斤
// 一袋用多久、囤 90 天买几袋" fall back to the model doing
// per-kilogram, percent-change, date-plus-interval and pack-ceiling
// arithmetic in its head, where one slip is a wrong bowl or a
// missed date.
// Rules (stated in results): NO feeding standard, vaccine/deworming
// schedule, dose, water-intake figure, target weight or price list
// is built in — every weight, label rate, interval, dose figure and
// price is the user's (read off the packet, the label or the vet's
// note), never a customary default looked up or assumed; a missing
// label rate / interval / dose figure refuses instead of guessing
// one. This tool does arithmetic on the user's figures only: it
// does not judge whether a food, dose, interval or weight suits an
// animal, and says so. Units are named in the field and never
// converted silently (weightKg kilograms, dailyGrams grams,
// dailyMl millilitres, doseMgPerKg milligrams per kilogram).
// Tablet counts are exact fractions, never rounded into a split
// instruction. Weight projection to a target is linear at the
// observed rate, stated, not a forecast. Unknown / credential-
// shaped / unrelated fields refuse by name (credential check via
// the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed, parameter errors never
// echo the raw string, names echo only in safe shape. Arithmetic
// only — no feeding, medical or purchase advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolShortLabel, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt154(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef154 { zh: string; fields: string[] }
const OPS154: Record<string, OpDef154> = {
  food: { zh: "喂食量", fields: ["weightKg", "gramsPerKgPerDay", "dailyGrams", "mealsPerDay", "petCount", "bagKg", "pricePerBag", "days", "currency"] },
  weight: { zh: "体重变化", fields: ["startKg", "currentKg", "daysBetween", "targetKg"] },
  schedule: { zh: "疫苗间隔", fields: ["lastDate", "firstDate", "intervalDays", "doseCount", "referenceDate"] },
  dose: { zh: "用量换算", fields: ["weightKg", "doseMgPerKg", "concentrationMgPerMl", "tabletMg", "timesPerDay", "days"] },
  water: { zh: "饮水量", fields: ["weightKg", "mlPerKgPerDay", "dailyMl", "petCount", "bowlMl", "days"] },
  supplies: { zh: "用品消耗", fields: ["dailyUse", "packAmount", "unitLabel", "petCount", "days", "pricePerPack", "currency"] },
};
const OP_ALIAS154: Record<string, string> = {
  food: "food", "喂食量": "food", "每天喂多少": "food", "一袋粮吃多久": "food", "喂多少克": "food",
  weight: "weight", "体重变化": "weight", "涨了多少": "weight", "瘦了多少": "weight", "体重增减": "weight",
  schedule: "schedule", "疫苗间隔": "schedule", "驱虫间隔": "schedule", "下次疫苗": "schedule", "下次驱虫": "schedule",
  dose: "dose", "用量换算": "dose", "每次多少毫克": "dose", "药量换算": "dose",
  water: "water", "饮水量": "water", "每天喝多少水": "water", "喝水量": "water",
  supplies: "supplies", "用品消耗": "supplies", "猫砂用量": "supplies", "一袋用多久": "supplies", "囤货量": "supplies",
};

const SPEC154: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  weightKg: ["weightKg", "体重公斤", "体重千克"],
  gramsPerKgPerDay: ["gramsPerKgPerDay", "每公斤每天克", "标签每公斤克"],
  dailyGrams: ["dailyGrams", "每天克", "日喂克"],
  mealsPerDay: ["mealsPerDay", "每天几顿", "日喂次数"],
  petCount: ["petCount", "宠物只数", "几只"],
  bagKg: ["bagKg", "每袋公斤", "一袋多少公斤"],
  pricePerBag: ["pricePerBag", "每袋价格", "一袋多少钱"],
  days: ["days", "天数", "囤几天"],
  startKg: ["startKg", "起始公斤", "原来公斤"],
  currentKg: ["currentKg", "现在公斤", "当前公斤"],
  daysBetween: ["daysBetween", "间隔天数", "相隔天数"],
  targetKg: ["targetKg", "目标公斤", "想达到公斤"],
  lastDate: ["lastDate", "上次日期", "上次哪天"],
  firstDate: ["firstDate", "首针日期", "第一次日期"],
  intervalDays: ["intervalDays", "间隔天", "每隔几天"],
  doseCount: ["doseCount", "针数", "几次"],
  referenceDate: ["referenceDate", "参照日期", "今天日期"],
  doseMgPerKg: ["doseMgPerKg", "每公斤毫克", "标签每公斤毫克"],
  concentrationMgPerMl: ["concentrationMgPerMl", "每毫升毫克", "浓度毫克每毫升"],
  tabletMg: ["tabletMg", "每片毫克", "一片多少毫克"],
  timesPerDay: ["timesPerDay", "每天几次", "日用次数"],
  mlPerKgPerDay: ["mlPerKgPerDay", "每公斤每天毫升", "标签每公斤毫升"],
  dailyMl: ["dailyMl", "每天毫升", "日饮毫升"],
  bowlMl: ["bowlMl", "水碗毫升", "一碗多少毫升"],
  dailyUse: ["dailyUse", "每天用量", "日用量"],
  packAmount: ["packAmount", "每包量", "一包多少"],
  unitLabel: ["unitLabel", "单位", "用量单位"],
  pricePerPack: ["pricePerPack", "每包价格", "一包多少钱"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability154Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const petCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC154, "pet_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC154, name, "pet_calc", "json");
    const present = Object.keys(SPEC154).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS154[key] ?? OP_ALIAS154[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS154).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (human body figures are body_calc, plain date diff/add is date_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("startKg", "currentKg", "targetKg", "daysBetween") && subset(OPS154.weight!.fields)) op = "weight";
      else if (has("lastDate", "firstDate", "intervalDays", "doseCount", "referenceDate") && subset(OPS154.schedule!.fields)) op = "schedule";
      else if (has("doseMgPerKg", "concentrationMgPerMl", "tabletMg", "timesPerDay") && subset(OPS154.dose!.fields)) op = "dose";
      else if (has("gramsPerKgPerDay", "dailyGrams", "mealsPerDay", "bagKg", "pricePerBag") && subset(OPS154.food!.fields)) op = "food";
      else if (has("mlPerKgPerDay", "dailyMl", "bowlMl") && subset(OPS154.water!.fields)) op = "water";
      else if (has("dailyUse", "packAmount", "unitLabel", "pricePerPack") && subset(OPS154.supplies!.fields)) op = "supplies";
      if (!op)
        bad(`pet_calc needs op （类型，如 喂食量/体重变化/疫苗间隔/用量换算/饮水量/用品消耗） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS154[op!]!.zh}）`;
    }
    const def = OPS154[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt154(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };
    const posOf = (name: string, zh: string, max: number): number => {
      const n = ranged(name, zh, 0, max);
      if (n <= 0)
        bad(`${name} (${zh}) must be above 0 — a zero ${zh} prices nothing here; nothing was done`);
      return n;
    };
    const optPos = (name: string, zh: string, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return posOf(name, zh, max);
    };
    const ceilEps = (x: number): number => Math.ceil(x - 1e-9);
    const finite = (x: number, what: string): number => {
      if (!Number.isFinite(x) || Math.abs(x) > 1e15)
        bad(`the given ${what} run past what can be priced here; nothing was done`);
      return x;
    };
    /* strict "YYYY-MM-DD" -> UTC day number; impossible dates refuse,
       raw string never echoed (showVal prints only its length) */
    const dateOf = (name: string): { text: string; day: number } => {
      const v = field(name);
      if (typeof v !== "string" || !/^(\d{4})-(\d{2})-(\d{2})$/.test(v.trim()))
        bad(`${name} must be a date like "2026-01-15", got ${showVal(v)}; nothing was done`);
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v as string).trim())!;
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      const ms = Date.UTC(y, mo - 1, d);
      const dt = new Date(ms);
      if (y < 1900 || y > 2200 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d)
        bad(`${name} is not a real calendar date in 1900-2200, got ${showVal(v)}; nothing was done`);
      return { text: (v as string).trim(), day: ms / 86400000 };
    };
    const optDate = (name: string): { text: string; day: number } | undefined =>
      field(name) === undefined ? undefined : dateOf(name);
    const WEEKDAY154 = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    const dayText = (day: number): string => {
      const dt = new Date(day * 86400000);
      const p = (n: number) => String(n).padStart(2, "0");
      return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}（${WEEKDAY154[dt.getUTCDay()]}）`;
    };
    const dayIso = (day: number): string => dayText(day).slice(0, 10);

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);
    const strayCurrency = (priceName: string): void => {
      if (field("currency") !== undefined && field(priceName) === undefined)
        bad(`currency with no ${priceName} has nothing to price — give ${priceName} or drop currency; nothing was done`);
    };

    switch (op) {
      case "food": {
        strayCurrency("pricePerBag");
        const hasRate = field("gramsPerKgPerDay") !== undefined || field("weightKg") !== undefined;
        const hasDaily = field("dailyGrams") !== undefined;
        if (hasRate && hasDaily)
          bad(`give weightKg + gramsPerKgPerDay （按标签每公斤每天多少克）, or dailyGrams （每天多少克）, not both — which one governs is not guessed; nothing was done`);
        if (!hasRate && !hasDaily)
          bad(`op=food （喂食量） needs weightKg + gramsPerKgPerDay （标签每公斤每天克） or dailyGrams （每天克） — how much to feed is read off your packet and is never built in; nothing was done`);
        let perPetGrams: number;
        let basisText: string;
        if (hasRate) {
          if (field("gramsPerKgPerDay") === undefined)
            bad(`op=food （喂食量） needs gramsPerKgPerDay （每公斤每天克） with weightKg — the packet's feeding rate is not guessed; nothing was done`);
          const weightKg = posOf("weightKg", "体重公斤", 1e6);
          const rate = posOf("gramsPerKgPerDay", "每公斤每天克", 1e9);
          perPetGrams = finite(weightKg * rate, "weight and rate");
          basisText = `${fmt154(weightKg)} 公斤 × 你给的标签每公斤每天 ${fmt154(rate)} 克`;
          Object.assign(details, { form: "rate", weightKg, gramsPerKgPerDay: rate });
        } else {
          perPetGrams = posOf("dailyGrams", "每天克", 1e9);
          basisText = `你给的每天 ${fmt154(perPetGrams)} 克`;
          Object.assign(details, { form: "daily", dailyGrams: perPetGrams });
        }
        const petCount = optInt("petCount", "宠物只数", 1, 100000) ?? 1;
        const mealsPerDay = optInt("mealsPerDay", "每天几顿", 1, 100);
        const days = optInt("days", "天数", 1, 100000);
        const bagKg = optPos("bagKg", "每袋公斤", 1e9);
        const pricePerBag = optRanged("pricePerBag", "每袋价格", 0, 1e9);
        if (pricePerBag !== undefined && bagKg === undefined)
          bad(`pricePerBag （每袋价格） needs bagKg （每袋公斤） — how much a bag holds is not guessed; nothing was done`);
        const totalDailyGrams = finite(perPetGrams * petCount, "daily grams and pet count");
        const bagGrams = bagKg !== undefined ? bagKg * 1000 : undefined;
        const daysPerBag = bagGrams !== undefined ? bagGrams / totalDailyGrams : undefined;
        const totalGrams = days !== undefined ? finite(totalDailyGrams * days, "daily grams and days") : undefined;
        const bags = bagGrams !== undefined && totalGrams !== undefined
          ? ceilEps(totalGrams / bagGrams) : undefined;
        Object.assign(details, { petCount, gramsPerPetPerDay: perPetGrams, totalGramsPerDay: totalDailyGrams,
          ...(mealsPerDay !== undefined ? { mealsPerDay, gramsPerMealPerPet: perPetGrams / mealsPerDay } : {}),
          ...(bagKg !== undefined ? { bagKg, daysPerBag } : {}),
          ...(days !== undefined ? { days, totalGrams } : {}),
          ...(bags !== undefined ? { bags, leftoverGrams: bags * bagGrams! - totalGrams! } : {}),
          ...(pricePerBag !== undefined ? { pricePerBag,
            ...(bags !== undefined ? { totalPrice: bags * pricePerBag } : {}),
            costPerDay: pricePerBag / daysPerBag!, ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push(`${basisText}：每只每天约 ${fmt154(perPetGrams)} 克${petCount > 1 ? `，${petCount} 只共约 ${fmt154(totalDailyGrams)} 克/天` : ""}${mealsPerDay !== undefined ? `，每天 ${mealsPerDay} 顿每顿每只约 ${fmt154(perPetGrams / mealsPerDay)} 克` : ""}${daysPerBag !== undefined ? `；每袋 ${fmt154(bagKg!)} 公斤约吃 ${fmt154(daysPerBag)} 天` : ""}${totalGrams !== undefined ? `；${days} 天共约 ${fmt154(totalGrams)} 克（${fmt154(totalGrams / 1000)} 公斤）${bags !== undefined ? `，要买 ${bags} 袋（多出约 ${fmt154(bags * bagGrams! - totalGrams)} 克）${pricePerBag !== undefined ? `，共 ${toolMoneyText(bags * pricePerBag, cur)}` : ""}` : ""}` : ""}${pricePerBag !== undefined && bags === undefined ? `；按每袋 ${toolMoneyText(pricePerBag, cur)} 约 ${toolMoneyText(pricePerBag / daysPerBag!, cur)}/天` : ""}`);
        lines.push("（只按你给的标签数/每天克数算术；不内置任何喂食标准，不判断这个量适不适合你的宠物，零食/湿粮折算不内置）");
        break;
      }
      case "weight": {
        const startKg = posOf("startKg", "起始公斤", 1e6);
        const currentKg = posOf("currentKg", "现在公斤", 1e6);
        const daysBetween = optInt("daysBetween", "间隔天数", 1, 100000);
        const targetKg = optPos("targetKg", "目标公斤", 1e6);
        const changeKg = currentKg - startKg;
        const changePercent = changeKg / startKg * 100;
        const dirText = changeKg > 0 ? `涨了 ${fmt154(changeKg)} 公斤`
          : changeKg < 0 ? `瘦了 ${fmt154(-changeKg)} 公斤` : "没变";
        const ratePerDayKg = daysBetween !== undefined ? changeKg / daysBetween : undefined;
        let targetText = "";
        const targetDetails: Record<string, unknown> = {};
        if (targetKg !== undefined) {
          const remainingKg = targetKg - currentKg;
          Object.assign(targetDetails, { targetKg, remainingKg,
            remainingPercentOfCurrent: remainingKg / currentKg * 100 });
          if (remainingKg === 0) {
            targetText = `；已在目标 ${fmt154(targetKg)} 公斤`;
            targetDetails.reachableAtCurrentRate = true;
            targetDetails.daysToTarget = 0;
          } else if (ratePerDayKg !== undefined && ratePerDayKg !== 0
            && Math.sign(remainingKg) === Math.sign(ratePerDayKg)) {
            const daysToTarget = remainingKg / ratePerDayKg;
            targetText = `；距目标 ${fmt154(targetKg)} 公斤还差 ${fmt154(Math.abs(remainingKg))} 公斤，按这段速度直算约 ${fmt154(daysToTarget)} 天`;
            targetDetails.reachableAtCurrentRate = true;
            targetDetails.daysToTarget = daysToTarget;
          } else if (ratePerDayKg !== undefined) {
            targetText = `；距目标 ${fmt154(targetKg)} 公斤还差 ${fmt154(Math.abs(remainingKg))} 公斤，按这段方向/速度到不了（方向相反或没变）`;
            targetDetails.reachableAtCurrentRate = false;
          } else {
            targetText = `；距目标 ${fmt154(targetKg)} 公斤还差 ${fmt154(Math.abs(remainingKg))} 公斤（约占现在 ${fmt154(Math.abs(remainingKg) / currentKg * 100)}%）`;
          }
        }
        Object.assign(details, { startKg, currentKg, changeKg, changePercent,
          ...(daysBetween !== undefined ? { daysBetween, ratePerDayKg,
            ratePerWeekKg: ratePerDayKg! * 7 } : {}), ...targetDetails });
        lines.push(`从 ${fmt154(startKg)} 公斤到 ${fmt154(currentKg)} 公斤：${dirText}（${changeKg === 0 ? "0" : `${changePercent > 0 ? "+" : ""}${fmt154(changePercent)}`}%）${daysBetween !== undefined ? `，${daysBetween} 天平均每天 ${fmt154(ratePerDayKg! * 1000)} 克、每周 ${fmt154(ratePerDayKg! * 7)} 公斤` : ""}${targetText}`);
        lines.push("（百分比按起始体重算；到目标天数是按这段平均速度的直线直算、不是预测，体重会波动；不内置任何目标体重/胖瘦标准，不判断该不该增减）");
        break;
      }
      case "schedule": {
        if (field("intervalDays") === undefined)
          bad(`op=schedule （疫苗间隔） needs intervalDays （间隔天） — how far apart doses go is given by your vet or the label and is never built in; nothing was done`);
        const intervalDays = intOf("intervalDays", "间隔天", 1, 100000);
        const last = optDate("lastDate");
        const first = optDate("firstDate");
        if (last && first)
          bad(`give lastDate （上次日期，算下一次） or firstDate + doseCount （首针日期，排一串）, not both; nothing was done`);
        if (!last && !first)
          bad(`op=schedule （疫苗间隔） needs lastDate （上次日期） or firstDate + doseCount （首针日期+针数） with intervalDays （间隔天）; nothing was done`);
        const reference = optDate("referenceDate");
        if (last) {
          if (field("doseCount") !== undefined)
            bad(`doseCount with lastDate has nothing to price — give firstDate + doseCount to list a series, or drop doseCount; nothing was done`);
          const nextDay = last.day + intervalDays;
          const daysUntil = reference ? nextDay - reference.day : undefined;
          Object.assign(details, { form: "next", lastDate: last.text, intervalDays,
            nextDate: dayIso(nextDay),
            ...(reference ? { referenceDate: reference.text, daysUntil,
              overdue: daysUntil! < 0 } : {}) });
          lines.push(`上次 ${dayText(last.day)}、按你给的间隔 ${intervalDays} 天：下一次是 ${dayText(nextDay)}${reference ? daysUntil! > 0 ? `，距参照日 ${reference.text} 还有 ${daysUntil} 天` : daysUntil === 0 ? `，就是参照日 ${reference.text} 当天` : `，参照日 ${reference.text} 时已过 ${-daysUntil!} 天` : ""}`);
        } else {
          const doseCount = intOf("doseCount", "针数", 1, 1000);
          const dates: string[] = [];
          for (let i = 0; i < doseCount; i++) dates.push(dayIso(first!.day + i * intervalDays));
          let nextText = "";
          const extra: Record<string, unknown> = {};
          if (reference) {
            const idx = dates.findIndex((_, i) => first!.day + i * intervalDays >= reference.day);
            if (idx >= 0) {
              nextText = `；参照日 ${reference.text} 起下一次是第 ${idx + 1} 次 ${dayText(first!.day + idx * intervalDays)}（还有 ${first!.day + idx * intervalDays - reference.day} 天）`;
              Object.assign(extra, { nextDoseIndex: idx + 1, nextDate: dates[idx],
                daysUntilNext: first!.day + idx * intervalDays - reference.day });
            } else {
              nextText = `；参照日 ${reference.text} 时这 ${doseCount} 次都已过（最后一次 ${dayText(first!.day + (doseCount - 1) * intervalDays)}）`;
              Object.assign(extra, { nextDoseIndex: null });
            }
          }
          Object.assign(details, { form: "series", firstDate: first!.text, intervalDays,
            doseCount, dates,
            ...(reference ? { referenceDate: reference.text } : {}), ...extra });
          lines.push(`首针 ${dayText(first!.day)}、按你给的间隔 ${intervalDays} 天、共 ${doseCount} 次：${dates.map((d, i) => `第 ${i + 1} 次 ${d}`).join("、")}${nextText}`);
        }
        lines.push("（间隔天数由你给（兽医/标签），不内置任何疫苗/驱虫程序表，也不判断该不该打；只做日期加间隔的算术，提前/推后请按兽医说的调整）");
        break;
      }
      case "dose": {
        if (field("doseMgPerKg") === undefined)
          bad(`op=dose （用量换算） needs doseMgPerKg （每公斤毫克） — the per-kilogram figure is read off your label or vet's note and is never built in; nothing was done`);
        const weightKg = posOf("weightKg", "体重公斤", 1e6);
        const doseMgPerKg = posOf("doseMgPerKg", "每公斤毫克", 1e9);
        const concentration = optPos("concentrationMgPerMl", "每毫升毫克", 1e9);
        const tabletMg = optPos("tabletMg", "每片毫克", 1e9);
        const timesPerDay = optInt("timesPerDay", "每天几次", 1, 100);
        const days = optInt("days", "天数", 1, 100000);
        if (days !== undefined && timesPerDay === undefined)
          bad(`days （天数） needs timesPerDay （每天几次） — how often a day is not guessed; nothing was done`);
        const mgPerDose = finite(weightKg * doseMgPerKg, "weight and dose figure");
        const mlPerDose = concentration !== undefined ? mgPerDose / concentration : undefined;
        const tabletsPerDose = tabletMg !== undefined ? mgPerDose / tabletMg : undefined;
        const mgPerDay = timesPerDay !== undefined ? mgPerDose * timesPerDay : undefined;
        const totalMg = days !== undefined ? finite(mgPerDay! * days, "daily amount and days") : undefined;
        Object.assign(details, { weightKg, doseMgPerKg, mgPerDose,
          ...(concentration !== undefined ? { concentrationMgPerMl: concentration, mlPerDose } : {}),
          ...(tabletMg !== undefined ? { tabletMg, tabletsPerDose } : {}),
          ...(timesPerDay !== undefined ? { timesPerDay, mgPerDay } : {}),
          ...(days !== undefined ? { days, totalMg,
            ...(mlPerDose !== undefined ? { totalMl: mlPerDose * timesPerDay! * days } : {}),
            ...(tabletsPerDose !== undefined ? { totalTablets: tabletsPerDose * timesPerDay! * days } : {}) } : {}) });
        lines.push(`${fmt154(weightKg)} 公斤 × 你给的每公斤 ${fmt154(doseMgPerKg)} 毫克：每次约 ${fmt154(mgPerDose)} 毫克${mlPerDose !== undefined ? `，按每毫升 ${fmt154(concentration!)} 毫克约 ${fmt154(mlPerDose)} 毫升` : ""}${tabletsPerDose !== undefined ? `，按每片 ${fmt154(tabletMg!)} 毫克约 ${fmt154(tabletsPerDose)} 片` : ""}${mgPerDay !== undefined ? `；每天 ${timesPerDay} 次共约 ${fmt154(mgPerDay)} 毫克${totalMg !== undefined ? `，${days} 天共约 ${fmt154(totalMg)} 毫克${mlPerDose !== undefined ? `（约 ${fmt154(mlPerDose * timesPerDay! * days!)} 毫升）` : ""}${tabletsPerDose !== undefined ? `（约 ${fmt154(tabletsPerDose * timesPerDay! * days!)} 片）` : ""}` : ""}` : ""}`);
        lines.push("（只按你给的每公斤毫克数算术，不内置任何药物用量、不判断这个量对不对；片数是精确分数、没有替你取整或决定怎么分片，实际用法按标签/兽医确认）");
        break;
      }
      case "water": {
        const hasRate = field("mlPerKgPerDay") !== undefined || field("weightKg") !== undefined;
        const hasDaily = field("dailyMl") !== undefined;
        if (hasRate && hasDaily)
          bad(`give weightKg + mlPerKgPerDay （按标签每公斤每天多少毫升）, or dailyMl （每天多少毫升）, not both — which one governs is not guessed; nothing was done`);
        if (!hasRate && !hasDaily)
          bad(`op=water （饮水量） needs weightKg + mlPerKgPerDay （每公斤每天毫升） or dailyMl （每天毫升） — how much water is your figure and is never built in; nothing was done`);
        let perPetMl: number;
        let basisText: string;
        if (hasRate) {
          if (field("mlPerKgPerDay") === undefined)
            bad(`op=water （饮水量） needs mlPerKgPerDay （每公斤每天毫升） with weightKg — the per-kilogram figure is not guessed; nothing was done`);
          const weightKg = posOf("weightKg", "体重公斤", 1e6);
          const rate = posOf("mlPerKgPerDay", "每公斤每天毫升", 1e9);
          perPetMl = finite(weightKg * rate, "weight and rate");
          basisText = `${fmt154(weightKg)} 公斤 × 你给的每公斤每天 ${fmt154(rate)} 毫升`;
          Object.assign(details, { form: "rate", weightKg, mlPerKgPerDay: rate });
        } else {
          perPetMl = posOf("dailyMl", "每天毫升", 1e9);
          basisText = `你给的每天 ${fmt154(perPetMl)} 毫升`;
          Object.assign(details, { form: "daily", dailyMl: perPetMl });
        }
        const petCount = optInt("petCount", "宠物只数", 1, 100000) ?? 1;
        const bowlMl = optPos("bowlMl", "水碗毫升", 1e9);
        const days = optInt("days", "天数", 1, 100000);
        const totalMlPerDay = finite(perPetMl * petCount, "daily ml and pet count");
        const bowlsPerDay = bowlMl !== undefined ? totalMlPerDay / bowlMl : undefined;
        const totalLiters = days !== undefined ? totalMlPerDay * days / 1000 : undefined;
        Object.assign(details, { petCount, mlPerPetPerDay: perPetMl, totalMlPerDay,
          totalLitersPerDay: totalMlPerDay / 1000,
          ...(bowlMl !== undefined ? { bowlMl, bowlsPerDay } : {}),
          ...(days !== undefined ? { days, totalLiters } : {}) });
        lines.push(`${basisText}：每只每天约 ${fmt154(perPetMl)} 毫升${petCount > 1 ? `，${petCount} 只共约 ${fmt154(totalMlPerDay)} 毫升/天（${fmt154(totalMlPerDay / 1000)} 升）` : `（${fmt154(perPetMl / 1000)} 升）`}${bowlsPerDay !== undefined ? `；水碗 ${fmt154(bowlMl!)} 毫升约 ${fmt154(bowlsPerDay)} 碗/天` : ""}${totalLiters !== undefined ? `；${days} 天共约 ${fmt154(totalLiters)} 升` : ""}`);
        lines.push("（只按你给的每公斤毫升数/每天毫升数算术；不内置任何饮水标准，食物含水、天气、活动量一律不内置）");
        break;
      }
      case "supplies": {
        strayCurrency("pricePerPack");
        const dailyUse = posOf("dailyUse", "每天用量", 1e9);
        const packAmount = posOf("packAmount", "每包量", 1e12);
        const unit = field("unitLabel") !== undefined
          ? toolShortLabel(field("unitLabel"), "unitLabel") : "单位";
        if (unit.length > 12)
          bad(`unitLabel must be a short unit like 公斤/升/片， got ${showVal(field("unitLabel"))}; nothing was done`);
        const petCount = optInt("petCount", "宠物只数", 1, 100000) ?? 1;
        const days = optInt("days", "天数", 1, 100000);
        const pricePerPack = optRanged("pricePerPack", "每包价格", 0, 1e9);
        const totalDailyUse = finite(dailyUse * petCount, "daily use and pet count");
        const daysPerPack = packAmount / totalDailyUse;
        const totalUse = days !== undefined ? finite(totalDailyUse * days, "daily use and days") : undefined;
        const packs = totalUse !== undefined ? ceilEps(totalUse / packAmount) : undefined;
        Object.assign(details, { dailyUse, packAmount, unitLabel: unit, petCount,
          totalDailyUse, daysPerPack,
          ...(days !== undefined ? { days, totalUse, packs,
            leftover: packs! * packAmount - totalUse! } : {}),
          ...(pricePerPack !== undefined ? { pricePerPack,
            costPerDay: pricePerPack / daysPerPack,
            ...(packs !== undefined ? { totalPrice: packs * pricePerPack } : {}),
            ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push(`每天每只 ${fmt154(dailyUse)} ${unit}${petCount > 1 ? `、${petCount} 只共 ${fmt154(totalDailyUse)} ${unit}/天` : ""}，每包 ${fmt154(packAmount)} ${unit}：一包约用 ${fmt154(daysPerPack)} 天${totalUse !== undefined ? `；${days} 天共约 ${fmt154(totalUse)} ${unit}，要买 ${packs} 包（多出约 ${fmt154(packs! * packAmount - totalUse)} ${unit}）${pricePerPack !== undefined ? `，共 ${toolMoneyText(packs! * pricePerPack, cur)}` : ""}` : ""}${pricePerPack !== undefined ? `；按每包 ${toolMoneyText(pricePerPack, cur)} 约 ${toolMoneyText(pricePerPack / daysPerPack, cur)}/天` : ""}`);
        lines.push("（每天用量和每包量须是同一单位、由你给，单位只照你写的显示不偷换；不内置任何用品用量/价表，不查价）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（体重/标签喂食率/间隔天数/每公斤毫克/饮水率/用量/价格一律由你给，不内置喂食标准、疫苗驱虫程序、药物用量、饮水标准、目标体重或价表，不查价；"
      + "单位都写在字段名里不偷换（公斤/克/毫升/毫克/天）；只算数，不判断喂多少、打不打、用多少适不适合你的宠物；人体指标是 body_calc、裸日期加减是 date_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "pet_calc",
    description: "Deterministic pet-care quantities — never work out per-kilogram, percent-change, date-plus-interval or pack-ceiling arithmetic in your head （宠物计算 喂食量 每天喂多少 一袋粮吃多久 体重变化 涨了多少 疫苗间隔 驱虫间隔 下次疫苗 用量换算 每次多少毫克 饮水量 每天喝多少水 用品消耗 猫砂用量 一袋用多久）. No feeding standard, vaccine/deworming schedule, dose, water-intake figure, target weight or price list built in: every weight, label rate, interval, dose figure and price is the user's (packet, label or vet's note), and a missing label rate/interval/dose figure refuses instead of guessing. Arithmetic on the user's figures only — suitability for an animal is not judged. Units are named in the field (weightKg kilograms, dailyGrams grams, dailyMl millilitres, doseMgPerKg mg per kg). op=food weightKg+gramsPerKgPerDay xor dailyGrams, +mealsPerDay/+petCount/+bagKg (+pricePerBag)/+days -> grams per pet per day, per meal, days a bag lasts, bags for the days and leftover. op=weight startKg+currentKg (+daysBetween, +targetKg) -> change kg and percent of start, average rate, remaining to target (days-to-target is linear at the observed rate, stated, not a forecast). op=schedule lastDate+intervalDays (+referenceDate) -> next date and days until/overdue, or firstDate+intervalDays+doseCount (+referenceDate) -> the series of dates; intervalDays is required and never built in. op=dose weightKg+doseMgPerKg (+concentrationMgPerMl, +tabletMg, +timesPerDay, +days) -> mg per dose, ml and exact tablet fraction (never rounded into a split instruction), per day and course totals. op=water weightKg+mlPerKgPerDay xor dailyMl, +petCount/+bowlMl/+days -> ml per pet per day, bowls per day, litres for the days. op=supplies dailyUse+packAmount in the user's own unitLabel (+petCount, +days, +pricePerPack) -> days a pack lasts, packs for the days, leftover and cost per day. Missing op inferred only from an unambiguous field set. Human body figures body_calc, bare dates date_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC154).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "food 喂食量， weight 体重变化， schedule 疫苗间隔， dose 用量换算， water 饮水量， supplies 用品消耗 (inferred from an unambiguous field set only)",
            weightKg: "pet weight in kilograms （体重公斤） for op=food/dose/water",
            gramsPerKgPerDay: "packet feeding rate, grams per kg per day （每公斤每天克） for op=food; read off the packet, never built in",
            dailyGrams: "grams per pet per day （每天克） for op=food; xor weightKg+gramsPerKgPerDay",
            mealsPerDay: "meals per day （每天几顿） for op=food",
            petCount: "number of pets （宠物只数）; absent = 1, shown in the result",
            bagKg: "food per bag in kilograms （每袋公斤） for op=food",
            pricePerBag: "price per food bag （每袋价格， user-given) for op=food; needs bagKg",
            days: "number of days to supply （天数）",
            startKg: "starting weight in kilograms （起始公斤） for op=weight",
            currentKg: "current weight in kilograms （现在公斤） for op=weight",
            daysBetween: "days between the two weighings （间隔天数） for op=weight",
            targetKg: "target weight in kilograms （目标公斤， user-given) for op=weight",
            lastDate: "last dose date YYYY-MM-DD （上次日期） for op=schedule",
            firstDate: "first dose date YYYY-MM-DD （首针日期） for op=schedule series",
            intervalDays: "interval in days （间隔天） for op=schedule; from the vet or label, required, never built in",
            doseCount: "number of doses in the series （针数） for op=schedule with firstDate",
            referenceDate: "reference date YYYY-MM-DD （参照日期） for op=schedule days-until",
            doseMgPerKg: "label/vet figure, mg per kg （每公斤毫克） for op=dose; required, never built in",
            concentrationMgPerMl: "concentration, mg per ml （每毫升毫克） for op=dose",
            tabletMg: "mg per tablet （每片毫克） for op=dose; result is an exact fraction",
            timesPerDay: "times per day （每天几次） for op=dose",
            mlPerKgPerDay: "water figure, ml per kg per day （每公斤每天毫升） for op=water; user-given, never built in",
            dailyMl: "ml per pet per day （每天毫升） for op=water; xor weightKg+mlPerKgPerDay",
            bowlMl: "water bowl size in ml （水碗毫升） for op=water",
            dailyUse: "use per pet per day in the user's unit （每天用量） for op=supplies",
            packAmount: "amount per pack in the same unit （每包量） for op=supplies",
            unitLabel: "short unit label like 公斤/升/片 （单位） for op=supplies; shown as given, never converted",
            pricePerPack: "price per pack （每包价格， user-given) for op=supplies",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, petCalc);
}
