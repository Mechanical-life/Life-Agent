// loop128 capability batch: body_calc — deterministic body / nutrition
// arithmetic （身体指标 BMI 基础代谢 BMR 每日总消耗 TDEE 宏量营养素
// 食物份量换算 饮水量 心率区间） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no file).
// Gap evidence: the 158-tool catalog has pace_calc (running pace),
// convert_units (bare unit conversion), math_calc (bare arithmetic)
// and energy_calc (electricity/fuel), but nothing knows BMI cut-offs,
// Mifflin-St Jeor BMR, activity multipliers, the 4/4/9 kcal-per-gram
// macro split, per-100g label scaling, ml/kg water guidance or
// Karvonen heart-rate zones: "175cm 70kg BMI 多少" / "我每天基础代谢
// 和总消耗多少" / "2000 大卡蛋白质 30% 是多少克" / "每100克 250大卡
// 吃80克多少" / "每天喝多少水" / "有氧心率区间多少" all fall back
// to the model recalling formulas and cut-off tables (and mixing the
// Chinese BMI cut-offs 24/28 with the WHO 25/30).
// Rules (stated in results): BMI categories show BOTH the Chinese
// adult standard (WS/T 428: 18.5/24/28) and WHO (18.5/25/30); under
// 18 no adult category is applied, stated. BMR defaults to
// Mifflin-St Jeor, stated (revised Harris-Benedict and Katch-McArdle
// selectable; Katch needs body-fat %); sex is never guessed. Activity
// multipliers are the standard 1.2/1.375/1.55/1.725/1.9 table,
// stated as estimates. Macros use protein/carbs 4 kcal/g, fat 9
// kcal/g, stated; a macro split is never invented — give percents,
// grams, or protein g/kg plus one percent. Portion scaling is linear
// from the per-100g label the user supplies (no food database is
// consulted or invented); label kcal vs 4/4/9 disagreement is flagged,
// not silently "fixed". Water is the 30-35 ml/kg adult general
// reference plus 350-700 ml per exercise hour, stated. Heart-rate
// max defaults to 220-age, stated as a rough estimate (Tanaka
// 208-0.7*age selectable); zones use Karvonen (heart-rate reserve)
// when resting HR is given, %HRmax otherwise, stated either way.
// Every result carries: estimate/reference only, not medical advice.
// Unknown/credential-shaped/unrelated fields are refused by name,
// values never echoed for credential fields, parameter errors never
// echo the raw string. Pick-not-type: no system-known candidate set
// (the user gives their own height/weight/label), nothing auto-filled
// or auto-run; a missing op is only inferred from an unambiguous
// field set and the inference is stated.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolFmtR1 as r1, toolSafeEcho as safeEcho, toolNumSuffix, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut. */
export function fmt128(n: number): string { return toolFmtNum(n); }
const r0 = (n: number): string => fmt128(Math.round(n));

interface OpDef128 { zh: string; fields: string[] }
const OPS128: Record<string, OpDef128> = {
  bmi: { zh: "BMI/体重指数", fields: ["height", "weight", "age", "targetBmi"] },
  bmr: {
    zh: "基础代谢/每日总消耗",
    fields: ["height", "weight", "age", "sex", "activity", "formula", "bodyFatPercent"],
  },
  macros: {
    zh: "宏量营养素",
    fields: ["calories", "proteinGrams", "carbsGrams", "fatGrams",
      "proteinPercent", "carbsPercent", "fatPercent", "proteinPerKg", "weight"],
  },
  portion: {
    zh: "食物份量换算",
    fields: ["grams", "servings", "servingGrams", "kcalPer100g",
      "proteinPer100g", "carbsPer100g", "fatPer100g"],
  },
  water: { zh: "饮水量", fields: ["weight", "exerciseMinutes", "age"] },
  heart_rate: {
    zh: "心率区间",
    fields: ["age", "restingHeartRate", "maxHeartRate", "formula", "intensityPercent"],
  },
};
const OP_ALIAS128: Record<string, string> = {
  bmi: "bmi", "体重指数": "bmi", "身体质量指数": "bmi",
  bmr: "bmr", tdee: "bmr", "基础代谢": "bmr", "每日总消耗": "bmr",
  "总消耗": "bmr", "代谢": "bmr",
  macros: "macros", macro: "macros", "宏量营养素": "macros",
  "三大营养素": "macros", "营养配比": "macros",
  portion: "portion", "份量": "portion", "食物份量": "portion",
  "营养标签": "portion", "每100克换算": "portion",
  water: "water", "饮水量": "water", "喝水": "water", "饮水": "water",
  heart_rate: "heart_rate", heartrate: "heart_rate", "心率": "heart_rate",
  "心率区间": "heart_rate", "目标心率": "heart_rate",
};

const SPEC128: Record<string, string[]> = {
  op: ["op", "操作", "类型", "mode_op"],
  height: ["height", "身高", "heightCm"],
  weight: ["weight", "体重", "weightKg"],
  age: ["age", "年龄"],
  sex: ["sex", "性别", "gender"],
  activity: ["activity", "活动量", "活动水平", "activityLevel"],
  formula: ["formula", "公式"],
  bodyFatPercent: ["bodyFatPercent", "体脂率", "bodyFat"],
  targetBmi: ["targetBmi", "目标BMI", "目标bmi"],
  calories: ["calories", "热量", "总热量", "大卡", "kcal", "卡路里"],
  proteinGrams: ["proteinGrams", "蛋白质克数", "蛋白质克"],
  carbsGrams: ["carbsGrams", "碳水克数", "碳水克", "碳水化合物克数"],
  fatGrams: ["fatGrams", "脂肪克数", "脂肪克"],
  proteinPercent: ["proteinPercent", "蛋白质占比", "蛋白质百分比"],
  carbsPercent: ["carbsPercent", "碳水占比", "碳水百分比", "碳水化合物占比"],
  fatPercent: ["fatPercent", "脂肪占比", "脂肪百分比"],
  proteinPerKg: ["proteinPerKg", "每公斤蛋白质", "蛋白质每公斤"],
  grams: ["grams", "克数", "食用克数", "吃多少克"],
  servings: ["servings", "份数", "几份"],
  servingGrams: ["servingGrams", "每份克数", "一份多少克"],
  kcalPer100g: ["kcalPer100g", "每100克热量", "每100g热量", "每百克热量"],
  proteinPer100g: ["proteinPer100g", "每100克蛋白质", "每100g蛋白质"],
  carbsPer100g: ["carbsPer100g", "每100克碳水", "每100g碳水", "每100克碳水化合物"],
  fatPer100g: ["fatPer100g", "每100克脂肪", "每100g脂肪"],
  exerciseMinutes: ["exerciseMinutes", "运动分钟", "运动时长分钟"],
  restingHeartRate: ["restingHeartRate", "静息心率", "安静心率"],
  maxHeartRate: ["maxHeartRate", "最大心率"],
  intensityPercent: ["intensityPercent", "强度百分比", "目标强度"],
};

const ACTIVITY128: Record<string, { mult: number; zh: string }> = {
  sedentary: { mult: 1.2, zh: "久坐（几乎不运动）" },
  light: { mult: 1.375, zh: "轻度活动（每周轻运动 1-3 天）" },
  moderate: { mult: 1.55, zh: "中度活动（每周中等运动 3-5 天）" },
  active: { mult: 1.725, zh: "高度活动（每周高强度运动 6-7 天）" },
  athlete: { mult: 1.9, zh: "极高活动（体力工作/每天两次训练）" },
};
const ACTIVITY_ALIAS128: Record<string, string> = {
  sedentary: "sedentary", "久坐": "sedentary", "不运动": "sedentary",
  light: "light", "轻度": "light", "轻度活动": "light",
  moderate: "moderate", "中度": "moderate", "中度活动": "moderate", "中等": "moderate",
  active: "active", "高度": "active", "高度活动": "active", "高强度": "active",
  athlete: "athlete", "极高": "athlete", "极高活动": "athlete", "运动员": "athlete",
};

export function registerCapability128Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const bodyCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC128, "body_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC128, name, "body_calc", "json");
    const present = Object.keys(SPEC128).filter((n) => field(n) !== undefined);
    const has = (n: string) => present.includes(n);

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS128[key] ?? OP_ALIAS128[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS128).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      const formulaRaw = field("formula");
      const formulaKey = typeof formulaRaw === "string"
        ? formulaRaw.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
      if (has("kcalPer100g") || has("proteinPer100g") || has("carbsPer100g")
        || has("fatPer100g") || has("servings") || has("servingGrams")) op = "portion";
      else if (has("restingHeartRate") || has("maxHeartRate") || has("intensityPercent")
        || ["fox", "tanaka", "220_age"].includes(formulaKey)) op = "heart_rate";
      else if (has("calories") || has("proteinGrams") || has("carbsGrams") || has("fatGrams")
        || has("proteinPercent") || has("carbsPercent") || has("fatPercent")
        || has("proteinPerKg")) op = "macros";
      else if (has("sex") || has("activity") || has("bodyFatPercent")
        || ["mifflin", "harris_benedict", "katch", "katch_mcardle"].includes(formulaKey)) op = "bmr";
      else if (has("exerciseMinutes")) op = "water";
      else if (has("height")) op = "bmi";
      if (!op)
        bad(`body_calc needs op （操作，如 BMI/基础代谢/宏量营养素/食物份量/饮水量/心率区间） — the given fields (${present.join(", ") || "none"}) do not name one op unambiguously (weight or age alone could be several); nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS128[op!]!.zh}）`;
    }
    const def = OPS128[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op");

    /* ---- parsers; raw strings never echoed ---- */
    const num = toolNumSuffix(field);
    /** Height in cm; bare <3 reads as metres, 3-50 refuses as ambiguous. */
    const heightCm = (): { cm: number; note: string } | undefined => {
      const v = field("height");
      if (v === undefined) return undefined;
      let cm = NaN;
      let note = "";
      if (typeof v === "number") {
        if (v > 0 && v < 3) { cm = v * 100; note = "（裸数字小于 3，按米计）"; }
        else if (v >= 50) { cm = v; note = "（裸数字按厘米计）"; }
        else bad("height bare number between 3 and 50 is ambiguous (metres or cm?) — send like 175, 1.75, \"175cm\" or \"1.75m\"; nothing was done");
      } else if (typeof v === "string") {
        const s = v.trim();
        const ftIn = /^(\d+(?:\.\d+)?)\s*(?:ft|英尺|')\s*(\d+(?:\.\d+)?)?\s*(?:in|英寸|")?$/.exec(s);
        const m = /^(\d+(?:\.\d+)?)\s*(cm|厘米|m|米|in|英寸)$/i.exec(s);
        if (ftIn) { cm = (Number(ftIn[1]) * 12 + Number(ftIn[2] ?? 0)) * 2.54; note = "（英尺英寸换算）"; }
        else if (m) {
          const unit = m[2]!.toLowerCase();
          cm = Number(m[1]) * (unit === "m" || unit === "米" ? 100
            : unit === "in" || unit === "英寸" ? 2.54 : 1);
        } else if (/^\d+(?:\.\d+)?$/.test(s)) {
          const n = Number(s);
          if (n > 0 && n < 3) { cm = n * 100; note = "（裸数字小于 3，按米计）"; }
          else if (n >= 50) { cm = n; note = "（裸数字按厘米计）"; }
          else bad("height bare number between 3 and 50 is ambiguous (metres or cm?) — send like 175, 1.75, \"175cm\" or \"1.75m\"; nothing was done");
        }
      }
      if (!Number.isFinite(cm) || cm < 50 || cm > 250)
        bad(`height must be 50-250 cm (or 0.5-2.5 m), got ${showVal(v)}; nothing was done`);
      return { cm, note };
    };
    /** Weight in kg; bare number reads as kg, stated. */
    const weightKg = (): { kg: number; note: string } | undefined => {
      const v = field("weight");
      if (v === undefined) return undefined;
      let kg = NaN;
      let note = "";
      if (typeof v === "number") { kg = v; note = "（裸数字按公斤计）"; }
      else if (typeof v === "string") {
        const m = /^(\d+(?:\.\d+)?)\s*(kg|公斤|千克|g|克|斤|lb|lbs|磅)?$/i.exec(v.trim());
        if (m) {
          const unit = (m[2] ?? "").toLowerCase();
          const mult = unit === "g" || unit === "克" ? 0.001
            : unit === "斤" ? 0.5
            : unit === "lb" || unit === "lbs" || unit === "磅" ? 0.45359237 : 1;
          kg = Number(m[1]) * mult;
          note = unit === "" ? "（裸数字按公斤计）"
            : unit === "斤" ? "（1 斤 = 0.5 公斤）"
            : mult !== 1 ? `（${unit} 换算）` : "";
        }
      }
      if (!Number.isFinite(kg) || kg < 2 || kg > 500)
        bad(`weight must be 2-500 kg, got ${showVal(v)}; nothing was done`);
      return { kg, note };
    };
    const ageYears = () => num("age", {
      min: 1, max: 120, unit: "岁", integer: true, suffix: { "岁": 1 },
    });
    const percent = (name: string): number | undefined => {
      const v = num(name, { min: 0, max: 100, unit: "%", suffix: { "%": 1 } });
      if (v !== undefined && v > 0 && v <= 1)
        bad(`${name} must be a percent like 30 (or "30%"), not a fraction like 0.3 — ambiguous, nothing was done`);
      return v;
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const disclaimer = "（以上为公式估算/一般参考，不是医疗建议；孕期、未成年、慢性病或用药中请咨询医生）";

    switch (op) {
      case "bmi": {
        const h = heightCm();
        if (h === undefined)
          bad("op=bmi needs height （身高，如 175 / 1.75 / \"175cm\"); nothing was done");
        const w = weightKg();
        const age = ageYears();
        const target = num("targetBmi", { min: 10, max: 60, unit: "BMI" });
        const m = h!.cm / 100;
        details.heightCm = h!.cm;
        lines.push(`身高：${r1(h!.cm)} cm${h!.note}`);
        const cnRange: [number, number] = [18.5 * m * m, 24 * m * m];
        const whoRange: [number, number] = [18.5 * m * m, 25 * m * m];
        details.healthyWeightKgCn = cnRange;
        if (w !== undefined) {
          const bmi = w.kg / (m * m);
          details.weightKg = w.kg;
          details.bmi = bmi;
          lines.push(`体重：${r1(w.kg)} kg${w.note}`);
          lines.push(`BMI：${r1(bmi)}（体重 kg ÷ 身高 m²）`);
          if (age !== undefined && age < 18) {
            details.categoryCn = null;
            lines.push("（未满 18 岁：成人 BMI 分类不适用，儿童青少年按年龄性别百分位判定，本工具只给数值不分类）");
          } else {
            const cn = bmi < 18.5 ? "偏瘦" : bmi < 24 ? "正常" : bmi < 28 ? "超重" : "肥胖";
            const who = bmi < 18.5 ? "偏瘦" : bmi < 25 ? "正常" : bmi < 30 ? "超重" : "肥胖";
            details.categoryCn = cn;
            details.categoryWho = who;
            lines.push(`分类：中国成人标准（WS/T 428，正常 18.5-24、超重 24-28、肥胖 ≥28）为「${cn}」；WHO 标准（正常 18.5-25、超重 25-30、肥胖 ≥30）为「${who}」`);
            if (age !== undefined && age >= 65)
              lines.push("（65 岁以上老年人适宜 BMI 范围可能略高，以上仍按成人标准列出）");
          }
        }
        lines.push(`该身高正常体重范围：中国标准 ${r1(cnRange[0])}-${r1(cnRange[1])} kg（BMI 18.5-24）；WHO ${r1(whoRange[0])}-${r1(whoRange[1])} kg（BMI 18.5-25）`);
        if (target !== undefined) {
          const tw = target * m * m;
          details.targetBmi = target;
          details.targetWeightKg = tw;
          lines.push(`目标 BMI ${fmt128(target)} 对应体重：${r1(tw)} kg${w !== undefined
            ? `（与现体重差 ${r1(Math.abs(w.kg - tw))} kg，${w.kg > tw ? "需减" : w.kg < tw ? "需增" : "已达"}）` : ""}`);
        }
        lines.push("（BMI 不区分肌肉与脂肪，运动员/肌肉量高者可能偏高）");
        break;
      }
      case "bmr": {
        const formulaRaw = field("formula");
        const fKey = typeof formulaRaw === "string"
          ? formulaRaw.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
        const formula = formulaRaw === undefined ? "mifflin"
          : ["mifflin", "mifflin_st_jeor", "米弗林"].includes(fKey) ? "mifflin"
          : ["harris_benedict", "harris", "哈里斯"].includes(fKey) ? "harris_benedict"
          : ["katch", "katch_mcardle", "卡奇"].includes(fKey) ? "katch"
          : undefined;
        if (formula === undefined)
          bad(`unknown formula ${safeEcho(formulaRaw)} — supported: mifflin （默认）/ harris_benedict / katch; nothing was done`);
        const w = weightKg();
        if (w === undefined)
          bad("op=bmr （基础代谢） needs weight （体重）; nothing was done");
        const h = heightCm();
        const age = ageYears();
        const sexRaw = field("sex");
        const sexKey = typeof sexRaw === "string" ? sexRaw.trim().toLowerCase() : "";
        const sex = sexRaw === undefined ? undefined
          : ["male", "man", "m", "男", "男性"].includes(sexKey) ? "male"
          : ["female", "woman", "f", "女", "女性"].includes(sexKey) ? "female"
          : undefined;
        if (sexRaw !== undefined && sex === undefined)
          bad(`sex must be 男/女 or male/female, got ${showVal(sexRaw)}; nothing was done`);
        const bf = percent("bodyFatPercent");
        if (bf !== undefined && (bf < 3 || bf > 70))
          bad("bodyFatPercent must be 3-70%; nothing was done");
        let bmr: number;
        let formulaZh: string;
        if (formula === "katch") {
          if (bf === undefined)
            bad("formula=katch （Katch-McArdle） needs bodyFatPercent （体脂率） to get lean mass; nothing was done");
          const lean = w!.kg * (1 - bf! / 100);
          bmr = 370 + 21.6 * lean;
          formulaZh = "Katch-McArdle（370 + 21.6 × 瘦体重）";
          details.leanMassKg = lean;
          lines.push(`体重：${r1(w!.kg)} kg${w!.note}，体脂率 ${fmt128(bf!)}%，瘦体重 ${r1(lean)} kg`);
          if (sex !== undefined || h !== undefined || age !== undefined)
            lines.push("（Katch-McArdle 只用体重与体脂率，给的性别/身高/年龄未参与计算）");
        } else {
          if (sex === undefined)
            bad("op=bmr needs sex （性别男/女） for this formula — it is never guessed; nothing was done");
          if (h === undefined)
            bad("op=bmr needs height （身高） for this formula; nothing was done");
          if (age === undefined)
            bad("op=bmr needs age （年龄） for this formula; nothing was done");
          if (age! < 18)
            bad("op=bmr formulas are adult estimates — under 18 needs age/sex growth references, not this tool; nothing was done");
          if (formula === "mifflin") {
            bmr = 10 * w!.kg + 6.25 * h!.cm - 5 * age! + (sex === "male" ? 5 : -161);
            formulaZh = "Mifflin-St Jeor";
          } else {
            bmr = sex === "male"
              ? 88.362 + 13.397 * w!.kg + 4.799 * h!.cm - 5.677 * age!
              : 447.593 + 9.247 * w!.kg + 3.098 * h!.cm - 4.33 * age!;
            formulaZh = "Harris-Benedict（修订版）";
          }
          lines.push(`${sex === "male" ? "男" : "女"}，${age} 岁，身高 ${r1(h!.cm)} cm${h!.note}，体重 ${r1(w!.kg)} kg${w!.note}`);
          if (bf !== undefined) {
            const lean = w!.kg * (1 - bf / 100);
            details.leanMassKg = lean;
            details.bmrKatch = 370 + 21.6 * lean;
            lines.push(`（给了体脂率 ${fmt128(bf)}%：瘦体重 ${r1(lean)} kg，Katch-McArdle 对照 BMR 约 ${r0(370 + 21.6 * lean)} 大卡/天；下方 TDEE 按所选公式）`);
          }
        }
        details.formula = formula;
        details.bmr = bmr;
        lines.push(`基础代谢 BMR：约 ${r0(bmr)} 大卡/天（${formulaZh}${formulaRaw === undefined ? "，默认公式" : ""}）`);
        const actRaw = field("activity");
        let mult: number | undefined;
        let actZh = "";
        if (actRaw !== undefined) {
          if (typeof actRaw === "number" || (typeof actRaw === "string" && /^\d+(?:\.\d+)?$/.test(actRaw.trim()))) {
            mult = Number(actRaw);
            if (mult < 1 || mult > 2.5)
              bad("activity multiplier must be 1.0-2.5 (standard table 1.2/1.375/1.55/1.725/1.9); nothing was done");
            actZh = `你给的系数 ${fmt128(mult)}`;
          } else {
            const key = typeof actRaw === "string" ? actRaw.trim() : "";
            const hit = ACTIVITY128[ACTIVITY_ALIAS128[key]
              ?? ACTIVITY_ALIAS128[key.toLowerCase()] ?? ""];
            if (!hit)
              bad(`unknown activity ${safeEcho(actRaw)} — supported: 久坐/轻度/中度/高度/极高 or a multiplier 1.0-2.5; nothing was done`);
            mult = hit!.mult;
            actZh = `${hit!.zh}，系数 ${hit!.mult}`;
          }
        }
        if (mult !== undefined) {
          details.activityMultiplier = mult;
          details.tdee = bmr * mult;
          lines.push(`每日总消耗 TDEE：约 ${r0(bmr * mult)} 大卡/天（BMR × ${actZh}）`);
        } else {
          details.tdeeByActivity = Object.fromEntries(
            Object.entries(ACTIVITY128).map(([k, v]) => [k, bmr * v.mult]));
          lines.push("未给活动量，各档 TDEE（BMR × 系数）：" + Object.values(ACTIVITY128)
            .map((v) => `${v.zh} ×${v.mult} ≈ ${r0(bmr * v.mult)}`).join("；"));
        }
        lines.push("（活动系数为常用估算表，个体差异可达 ±10% 以上；增减重摄入目标不在本工具内）");
        break;
      }
      case "macros": {
        const calories = num("calories", {
          min: 50, max: 20000, unit: "大卡", suffix: { "大卡": 1, kcal: 1, "千卡": 1 },
        });
        const gramsGiven: Record<string, number | undefined> = {
          protein: num("proteinGrams", { min: 0, max: 2000, unit: "克", suffix: { g: 1, "克": 1 } }),
          carbs: num("carbsGrams", { min: 0, max: 2000, unit: "克", suffix: { g: 1, "克": 1 } }),
          fat: num("fatGrams", { min: 0, max: 2000, unit: "克", suffix: { g: 1, "克": 1 } }),
        };
        const pctGiven: Record<string, number | undefined> = {
          protein: percent("proteinPercent"),
          carbs: percent("carbsPercent"),
          fat: percent("fatPercent"),
        };
        const perKg = num("proteinPerKg", { min: 0.1, max: 5, unit: "克/公斤体重" });
        const w = weightKg();
        const kcalPerG: Record<string, number> = { protein: 4, carbs: 4, fat: 9 };
        const zh: Record<string, string> = { protein: "蛋白质", carbs: "碳水化合物", fat: "脂肪" };
        const keys = ["protein", "carbs", "fat"];
        let grams: Record<string, number> = {};
        let totalKcal: number;
        const gramsCount = keys.filter((k) => gramsGiven[k] !== undefined).length;
        const pctCount = keys.filter((k) => pctGiven[k] !== undefined).length;
        if (gramsCount === 3) {
          grams = Object.fromEntries(keys.map((k) => [k, gramsGiven[k]!]));
          totalKcal = keys.reduce((s, k) => s + grams[k]! * kcalPerG[k]!, 0);
          if (calories !== undefined
            && Math.abs(calories - totalKcal) > Math.max(10, totalKcal * 0.02))
            bad(`calories and the macro grams disagree: grams make ${r0(totalKcal)} kcal （蛋白/碳水 4、脂肪 9 大卡/克）, not ${fmt128(calories)} — send one set; nothing was done`);
          if (pctCount > 0) {
            for (const k of keys) {
              if (pctGiven[k] === undefined) continue;
              const actual = totalKcal === 0 ? 0 : grams[k]! * kcalPerG[k]! / totalKcal * 100;
              if (Math.abs(actual - pctGiven[k]!) > 1)
                bad(`${k}Percent and the macro grams disagree (${fmt128(pctGiven[k]!)}% vs actual ${r1(actual)}%) — send one set; nothing was done`);
            }
          }
          if (perKg !== undefined) {
            if (w === undefined)
              bad("proteinPerKg needs weight （体重） to check against proteinGrams; nothing was done");
            if (Math.abs(perKg * w!.kg - grams.protein!) > Math.max(1, grams.protein! * 0.02))
              bad(`proteinPerKg×weight and proteinGrams disagree (${r1(perKg * w!.kg)}g vs ${fmt128(grams.protein!)}g) — send one; nothing was done`);
          }
        } else if (gramsCount > 0) {
          bad("macro grams need all three (proteinGrams+carbsGrams+fatGrams) to total — a missing macro is unknown, not zero; or give calories plus percents; nothing was done");
        } else if (calories !== undefined && pctCount >= 2) {
          const sum = keys.reduce((s, k) => s + (pctGiven[k] ?? 0), 0);
          const missing = keys.filter((k) => pctGiven[k] === undefined);
          const pct: Record<string, number> = { ...pctGiven } as Record<string, number>;
          if (missing.length === 1) {
            pct[missing[0]!] = 100 - sum;
            if (pct[missing[0]!]! < 0)
              bad(`macro percents already sum to ${fmt128(sum)}% (>100) — check the percents; nothing was done`);
            lines.push(`（${zh[missing[0]!]}占比未给，按 100% 减其余两项 = ${r1(pct[missing[0]!]!)}%）`);
          } else if (Math.abs(sum - 100) > 0.5) {
            bad(`macro percents sum to ${fmt128(sum)}%, not 100% — fix them (they are not silently normalized); nothing was done`);
          }
          grams = Object.fromEntries(keys.map((k) =>
            [k, calories * pct[k]! / 100 / kcalPerG[k]!]));
          totalKcal = calories;
          if (perKg !== undefined) {
            if (w === undefined)
              bad("proteinPerKg needs weight （体重） to check against the percent split; nothing was done");
            if (Math.abs(perKg * w!.kg - grams.protein!) > Math.max(1, grams.protein! * 0.02))
              bad(`proteinPerKg×weight and proteinPercent disagree (${r1(perKg * w!.kg)}g vs ${r1(grams.protein!)}g protein) — send one; nothing was done`);
          }
        } else if (calories !== undefined && perKg !== undefined) {
          if (w === undefined)
            bad("proteinPerKg needs weight （体重）; nothing was done");
          const proteinG = perKg * w!.kg;
          const proteinKcal = proteinG * 4;
          if (proteinKcal > calories)
            bad(`protein alone (${r1(proteinG)}g = ${r0(proteinKcal)} kcal) exceeds total calories ${fmt128(calories)}; nothing was done`);
          details.calories = calories;
          details.proteinGrams = proteinG;
          lines.push(`总热量 ${fmt128(calories)} 大卡，蛋白质按 ${fmt128(perKg)} 克/公斤 × 体重 ${r1(w!.kg)} kg${w!.note} = ${r1(proteinG)} 克（${r0(proteinKcal)} 大卡，占 ${r1(proteinKcal / calories * 100)}%）`);
          const rest = calories - proteinKcal;
          if (pctGiven.fat !== undefined && pctGiven.carbs !== undefined)
            bad("give only one of fatPercent/carbsPercent with proteinPerKg — the other is the remainder; nothing was done");
          if (pctGiven.protein !== undefined
            && Math.abs(pctGiven.protein - proteinKcal / calories * 100) > 1)
            bad("proteinPercent and proteinPerKg×weight disagree — send one; nothing was done");
          if (pctGiven.fat !== undefined) {
            const fatG = calories * pctGiven.fat / 100 / 9;
            const carbsG = (rest - fatG * 9) / 4;
            if (carbsG < 0)
              bad("protein plus the given fatPercent already exceed total calories; nothing was done");
            grams = { protein: proteinG, carbs: carbsG, fat: fatG };
            totalKcal = calories;
          } else if (pctGiven.carbs !== undefined) {
            const carbsG = calories * pctGiven.carbs / 100 / 4;
            const fatG = (rest - carbsG * 4) / 9;
            if (fatG < 0)
              bad("protein plus the given carbsPercent already exceed total calories; nothing was done");
            grams = { protein: proteinG, carbs: carbsG, fat: fatG };
            totalKcal = calories;
          } else {
            details.remainingKcal = rest;
            lines.push(`剩余 ${r0(rest)} 大卡由碳水与脂肪分（未给占比，不替你定配比；给 fatPercent 或 carbsPercent 可算克数）`);
            lines.push("（蛋白质/碳水 4 大卡/克、脂肪 9 大卡/克）");
            break;
          }
        } else {
          bad("op=macros （宏量营养素） needs one of: all three macro grams; calories + at least two percents; calories + proteinPerKg + weight (plus optional fatPercent or carbsPercent); nothing was done");
        }
        details.calories = totalKcal!;
        for (const k of keys) {
          details[`${k}Grams`] = grams[k];
          details[`${k}Percent`] = totalKcal! === 0 ? 0
            : grams[k]! * kcalPerG[k]! / totalKcal! * 100;
          lines.push(`${zh[k]}：${r1(grams[k]!)} 克（${r0(grams[k]! * kcalPerG[k]!)} 大卡，占 ${r1(details[`${k}Percent`] as number)}%）`);
        }
        lines.push(`合计：${r0(totalKcal!)} 大卡（蛋白质/碳水 4 大卡/克、脂肪 9 大卡/克；纤维/酒精未计）`);
        if (w !== undefined && perKg === undefined)
          lines.push(`（蛋白质相当于 ${r1(grams.protein! / w.kg)} 克/公斤体重）`);
        break;
      }
      case "portion": {
        const per100: Record<string, number | undefined> = {
          kcal: num("kcalPer100g", { min: 0, max: 900, unit: "大卡/100克" }),
          protein: num("proteinPer100g", { min: 0, max: 100, unit: "克/100克" }),
          carbs: num("carbsPer100g", { min: 0, max: 100, unit: "克/100克" }),
          fat: num("fatPer100g", { min: 0, max: 100, unit: "克/100克" }),
        };
        if (Object.values(per100).every((v) => v === undefined))
          bad("op=portion （食物份量） needs at least one per-100g label value (kcalPer100g/proteinPer100g/carbsPer100g/fatPer100g) — this tool has no food database and does not invent label values; nothing was done");
        const macroSum = (per100.protein ?? 0) + (per100.carbs ?? 0) + (per100.fat ?? 0);
        if (per100.protein !== undefined && per100.carbs !== undefined
          && per100.fat !== undefined && macroSum > 100)
          bad(`protein+carbs+fat per 100g sum to ${r1(macroSum)}g (>100g) — check the label values; nothing was done`);
        const gramsGiven = num("grams", {
          min: 0.1, max: 10000, unit: "克", suffix: { g: 1, "克": 1 },
        });
        const servings = num("servings", { min: 0.01, max: 1000, unit: "份" });
        const servingGrams = num("servingGrams", {
          min: 0.1, max: 5000, unit: "克/份", suffix: { g: 1, "克": 1 },
        });
        let grams = 0;
        if (servings !== undefined || servingGrams !== undefined) {
          if (servings === undefined || servingGrams === undefined)
            bad("servings and servingGrams must come together （份数 × 每份克数）, or give grams directly; nothing was done");
          grams = servings! * servingGrams!;
          if (gramsGiven !== undefined && Math.abs(gramsGiven - grams) > 0.01 * Math.max(gramsGiven, grams))
            bad(`grams and servings×servingGrams disagree (${fmt128(gramsGiven)}g vs ${r1(grams)}g) — send one; nothing was done`);
          lines.push(`份量：${fmt128(servings!)} 份 × ${fmt128(servingGrams!)} 克/份 = ${r1(grams)} 克`);
        } else if (gramsGiven !== undefined) {
          grams = gramsGiven;
          lines.push(`份量：${r1(grams)} 克`);
        } else {
          bad("op=portion needs grams （食用克数） or servings+servingGrams （份数×每份克数）; nothing was done");
        }
        if (grams! > 10000)
          bad("total grams exceed the 10000g cap; nothing was done");
        const factor = grams! / 100;
        details.grams = grams;
        const zh: Record<string, string> = {
          kcal: "热量", protein: "蛋白质", carbs: "碳水化合物", fat: "脂肪",
        };
        for (const k of ["kcal", "protein", "carbs", "fat"]) {
          if (per100[k] === undefined) continue;
          const v = per100[k]! * factor;
          details[k === "kcal" ? "kcal" : `${k}Grams`] = v;
          lines.push(`${zh[k]}：每100克 ${fmt128(per100[k]!)}${k === "kcal" ? " 大卡" : " 克"} → ${r1(grams!)} 克含 ${r1(v)}${k === "kcal" ? " 大卡" : " 克"}`);
        }
        if (per100.kcal !== undefined && per100.protein !== undefined
          && per100.carbs !== undefined && per100.fat !== undefined) {
          const macroKcal = per100.protein * 4 + per100.carbs * 4 + per100.fat * 9;
          details.macroKcalPer100g = macroKcal;
          if (Math.abs(macroKcal - per100.kcal) > Math.max(10, per100.kcal * 0.15))
            lines.push(`（注意：标签热量每100克 ${fmt128(per100.kcal)} 大卡与三大营养素折算 ${r0(macroKcal)} 大卡差 ${r0(Math.abs(macroKcal - per100.kcal))} 大卡，可能含纤维/糖醇/酒精或标签四舍五入；上方按标签原值换算，未擅自修正）`);
        }
        lines.push("（按你给的每100克标签线性换算；本工具不查食物数据库）");
        break;
      }
      case "water": {
        const w = weightKg();
        if (w === undefined)
          bad("op=water （饮水量） needs weight （体重）; nothing was done");
        const age = ageYears();
        if (age !== undefined && age < 18)
          bad("op=water ml/kg reference here is for adults — children/teens differ by age; nothing was done");
        const exercise = num("exerciseMinutes", {
          min: 0, max: 1440, unit: "分钟", suffix: { "分钟": 1, min: 1 },
        });
        const low = w!.kg * 30;
        const high = w!.kg * 35;
        details.weightKg = w!.kg;
        details.waterMlLow = low;
        details.waterMlHigh = high;
        lines.push(`体重 ${r1(w!.kg)} kg${w!.note}：日常饮水一般参考约 ${r0(low)}-${r0(high)} ml/天（30-35 ml/公斤体重，含食物中水分）`);
        if (exercise !== undefined && exercise > 0) {
          const eLow = exercise / 60 * 350;
          const eHigh = exercise / 60 * 700;
          details.exerciseExtraMlLow = eLow;
          details.exerciseExtraMlHigh = eHigh;
          details.totalMlLow = low + eLow;
          details.totalMlHigh = high + eHigh;
          lines.push(`运动 ${fmt128(exercise)} 分钟另加约 ${r0(eLow)}-${r0(eHigh)} ml（350-700 ml/运动小时，视出汗量），合计约 ${r0(low + eLow)}-${r0(high + eHigh)} ml`);
        }
        lines.push("（炎热/高海拔/发热腹泻需更多；肾脏或心衰限水者遵医嘱，不要按此表喝）");
        break;
      }
      case "heart_rate": {
        const age = ageYears();
        const maxGiven = num("maxHeartRate", {
          min: 100, max: 230, unit: "次/分钟", suffix: { bpm: 1, "次/分钟": 1 },
        });
        const formulaRaw = field("formula");
        const fKey = typeof formulaRaw === "string"
          ? formulaRaw.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
        if (maxGiven !== undefined && formulaRaw !== undefined)
          bad("maxHeartRate and formula both given — send one (a measured max needs no formula); nothing was done");
        let hrMax: number;
        let hrNote = "";
        if (maxGiven !== undefined) {
          hrMax = maxGiven;
          hrNote = "你给的最大心率";
          details.formula = "given";
        } else {
          if (age === undefined)
            bad("op=heart_rate （心率区间） needs age （年龄） or a measured maxHeartRate （最大心率）; nothing was done");
          if (formulaRaw === undefined || ["fox", "220_age", "220减年龄"].includes(fKey)) {
            hrMax = 220 - age!;
            hrNote = `220 − 年龄 ${age}（粗估，个体可差 ±10 次以上${formulaRaw === undefined ? "，默认公式" : ""}）`;
            details.formula = "fox";
          } else if (["tanaka", "田中"].includes(fKey)) {
            hrMax = 208 - 0.7 * age!;
            hrNote = `Tanaka 公式 208 − 0.7 × 年龄 ${age}（估算）`;
            details.formula = "tanaka";
          } else {
            bad(`unknown formula ${safeEcho(formulaRaw)} — supported: fox (220-age, default) / tanaka (208-0.7*age); nothing was done`);
          }
          if (age! < 18)
            lines.push("（未满 18 岁：成人最大心率公式偏差更大，仅作粗略参考）");
        }
        const resting = num("restingHeartRate", {
          min: 30, max: 120, unit: "次/分钟", suffix: { bpm: 1, "次/分钟": 1 },
        });
        if (resting !== undefined && resting >= hrMax!)
          bad("restingHeartRate must be below max heart rate; nothing was done");
        const intensity = percent("intensityPercent");
        if (intensity !== undefined && (intensity < 30 || intensity > 100))
          bad("intensityPercent must be 30-100; nothing was done");
        details.hrMax = hrMax!;
        if (resting !== undefined) details.restingHeartRate = resting;
        lines.push(`最大心率：约 ${r0(hrMax!)} 次/分钟（${hrNote}）`);
        const at = (p: number): number => resting !== undefined
          ? resting + (hrMax! - resting) * p / 100
          : hrMax! * p / 100;
        lines.push(resting !== undefined
          ? `区间按 Karvonen 法（静息 ${fmt128(resting)} + 心率储备 × 强度%）`
          : "区间按最大心率百分比（给 restingHeartRate 静息心率可用 Karvonen 心率储备法）");
        if (intensity !== undefined) {
          details.targetHeartRate = at(intensity);
          lines.push(`目标强度 ${fmt128(intensity)}%：约 ${r0(at(intensity))} 次/分钟`);
        }
        const zones: [number, number, string][] = [
          [50, 60, "恢复区"], [60, 70, "低强度有氧区"], [70, 80, "中强度有氧区"],
          [80, 90, "阈值区"], [90, 100, "最大强度区"],
        ];
        details.zones = zones.map(([lo, hi, name]) => ({
          name, percentLow: lo, percentHigh: hi, bpmLow: at(lo), bpmHigh: at(hi),
        }));
        for (const [lo, hi, name] of zones)
          lines.push(`${name} ${lo}-${hi}%：约 ${r0(at(lo))}-${r0(at(hi))} 次/分钟`);
        lines.push("（区间名为常用俗称；运动中胸痛、头晕、气喘异常立即停止并就医）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（纯单位换算用 convert_units，跑步配速用 pace_calc；"
      + "本工具不查食物数据库、不开饮食/运动处方）";
    return { text: [head, ...lines, disclaimer, footer].join("\n"), details };
  };

  registry.register({
    name: "body_calc",
    description: "Deterministic body and nutrition arithmetic — never recall BMI cut-offs, BMR formulas or macro splits in your head （身体指标 BMI 体重指数 基础代谢 BMR 每日总消耗 TDEE 宏量营养素 蛋白质碳水脂肪 食物份量 营养标签 饮水量 心率区间）. op=bmi: height 身高 (175 / 1.75 / \"175cm\" / \"5ft9in\", bare <3 = metres stated, 3-50 refused as ambiguous) + weight 体重 (kg stated, 斤/lb ok) -> BMI with BOTH Chinese adult cut-offs (18.5/24/28) and WHO (18.5/25/30), healthy weight range for the height, optional targetBmi 目标BMI -> target weight; under-18 gets the number with no adult category, stated. op=bmr 基础代谢： sex 性别 (never guessed) + age 年龄 + height + weight -> BMR by Mifflin-St Jeor (default stated; formula=harris_benedict or katch with bodyFatPercent 体脂率） plus TDEE 每日总消耗 from activity 活动量 （久坐/轻度/中度/高度/极高 = 1.2/1.375/1.55/1.725/1.9 stated, or your own multiplier; no activity = all five levels listed). op=macros 宏量营养素： all three macro grams, or calories 热量 + at least two percents 占比 (third derived stated, percents like 30 not 0.3), or calories + proteinPerKg 每公斤蛋白质 + weight (optional fatPercent/carbsPercent, remainder never invented) -> grams/kcal/percent per macro at protein/carbs 4 and fat 9 kcal/g. op=portion 食物份量： per-100g label values you supply (kcalPer100g 每100克热量 / proteinPer100g / carbsPer100g / fatPer100g) + grams 食用克数 or servings 份数 × servingGrams 每份克数 -> scaled nutrients; label-vs-4/4/9 disagreement flagged, no food database consulted or invented. op=water 饮水量： weight -> 30-35 ml/kg/day adult reference plus 350-700 ml per exercise hour (exerciseMinutes 运动分钟）. op=heart_rate 心率区间： age 年龄 (HRmax 220-age default stated as rough, formula=tanaka for 208-0.7*age, or measured maxHeartRate 最大心率） + optional restingHeartRate 静息心率 for Karvonen zones (otherwise %HRmax, stated) and intensityPercent 目标强度. Missing op inferred only from an unambiguous field set, stated. Estimates/reference only, not medical advice; no diet or exercise prescription.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC128).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "bmi 体重指数， bmr 基础代谢/每日总消耗， macros 宏量营养素， portion 食物份量换算， water 饮水量， heart_rate 心率区间 (inferred from fields only when unambiguous)",
            height: "height: 175 (cm stated) / 1.75 (m stated) / \"175cm\" / \"1.75m\" / \"5ft9in\"; bare 3-50 refused as ambiguous （身高）",
            weight: "weight: bare number = kg stated, suffix 斤/lb/g ok （体重）",
            age: "age in whole years 1-120 （年龄）",
            sex: "男/女 or male/female, required for BMR formulas, never guessed （性别）",
            activity: "久坐/轻度/中度/高度/极高 (1.2/1.375/1.55/1.725/1.9) or own multiplier 1.0-2.5 （活动量）",
            formula: "bmr: mifflin (default stated) / harris_benedict / katch; heart_rate: fox 220-age (default stated) / tanaka （公式）",
            bodyFatPercent: "body fat percent 3-70, like 20 or \"20%\" （体脂率）",
            targetBmi: "target BMI 10-60 -> target weight at the given height （目标BMI）",
            calories: "total energy kcal 50-20000 （热量/大卡）",
            proteinGrams: "protein grams （蛋白质克数）",
            carbsGrams: "carbohydrate grams （碳水克数）",
            fatGrams: "fat grams （脂肪克数）",
            proteinPercent: "protein share of calories, percent like 30 not 0.3 （蛋白质占比）",
            carbsPercent: "carbs share of calories, percent like 40 not 0.4 （碳水占比）",
            fatPercent: "fat share of calories, percent like 30 not 0.3 （脂肪占比）",
            proteinPerKg: "protein grams per kg body weight 0.1-5, needs weight （每公斤蛋白质）",
            grams: "grams eaten 0.1-10000 （食用克数）",
            servings: "serving count, needs servingGrams （份数）",
            servingGrams: "grams per serving, needs servings （每份克数）",
            kcalPer100g: "label energy per 100g, kcal 0-900 （每100克热量）",
            proteinPer100g: "label protein per 100g, grams （每100克蛋白质）",
            carbsPer100g: "label carbs per 100g, grams （每100克碳水）",
            fatPer100g: "label fat per 100g, grams （每100克脂肪）",
            exerciseMinutes: "exercise minutes that day 0-1440 （运动分钟）",
            restingHeartRate: "resting heart rate bpm 30-120, enables Karvonen zones （静息心率）",
            maxHeartRate: "measured max heart rate bpm 100-230, replaces age formula （最大心率）",
            intensityPercent: "target intensity percent 30-100 （目标强度）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, bodyCalc);
}
