// loop163 capability batch: baby_calc — deterministic baby-care
// quantities （育儿计算 宝宝 婴儿 育儿 奶粉用量 一罐奶粉喝几天
// 尿布用量 一包尿布用几天 喂养总量 每天喝多少毫升 睡眠汇总
// 一天睡多久 生长差值 长了多少 育儿支出 每月养娃多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 193-tool catalog covers recipe/coffee/garden/
// pet/3D-print/aquarium/sewing/camping/moving/wedding/travel
// quantities, but nothing does baby-care quantities: grep 婴儿/育儿/
// 宝宝/奶粉/尿布/辅食 in every tool source hits nothing (pet_calc
// does pet feeding/dose intervals, wedding_calc/travel_calc do
// their own budgets). "每次 4 勺、每天 6 次、一勺 4.5 克、30 天
// 共多少克，一罐 900 克 270 块要几罐多少钱" / "每天 8 片尿布
// 30 天共多少片，一包 60 片 90 块、家里还有 30 片，还要买几包"
// / "每次 120 毫升每天 6 次 7 天共多少毫升" / "白天睡 3 次每次
// 60 分钟、夜里睡 600 分钟，一天共睡多久" / "30 天前 6.5 公斤
// 62 厘米、现在 7.1 公斤 65 厘米，长了多少、平均每天多少" /
// "奶粉每月 900 尿布每月 450 其他每月 300、一次花 1200、算
// 6 个月共多少" fall back to the model doing multiply-add-divide
// arithmetic in its head, where one slip is a can or a pack short.
// Rules (stated in results): NO scoop size, feeds per day, feed
// volume, diaper use, sleep amount, growth standard, size chart,
// price or customary spend is built in — every scoop/gram/feed/
// millilitre/diaper/minute/kilogram/centimetre/price figure is
// the user's (their tin label, their own count, their own
// measurement), never a feeding/sleep/growth recommendation or a
// market/customary default looked up or assumed; a missing figure
// refuses instead of guessing one (a can price without the can
// weight, a pack price without the pack count, and a per-day
// figure without the user's days-per-month all refuse or are
// stated uncalculated, never defaulted to 30 days). This tool
// does arithmetic on the user's figures only: it does not judge
// whether feeding, sleep or growth is enough, normal or healthy,
// never computes a medicine dose, and says so. Units are named
// in the field and never converted silently (gramsPerScoop grams,
// mlPerFeed millilitres, minutesPerNap minutes, percents are
// percent points); millilitres to litres, minutes to hours and
// a day as 1440 minutes are same-unit arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no medical or parenting advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt163(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef163 { zh: string; fields: string[] }
const OPS163: Record<string, OpDef163> = {
  formula: { zh: "奶粉用量", fields: ["scoopsPerFeed", "feedsPerDay", "days", "gramsPerScoop", "canGrams", "pricePerCan", "currency"] },
  diapers: { zh: "尿布用量", fields: ["diapersPerDay", "days", "perPack", "pricePerPack", "alreadyHave", "currency"] },
  feeding: { zh: "喂养总量", fields: ["mlPerFeed", "feedsPerDay", "days", "bottleCapacityMl"] },
  sleep: { zh: "睡眠汇总", fields: ["napsPerDay", "minutesPerNap", "nightMinutesPerDay", "days"] },
  growth: { zh: "生长差值", fields: ["earlierKg", "laterKg", "earlierCm", "laterCm", "daysBetween"] },
  budget: { zh: "育儿支出", fields: ["months", "formulaPerMonth", "diapersPerMonth", "foodPerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth", "currency"] },
};
const OP_ALIAS163: Record<string, string> = {
  formula: "formula", "奶粉用量": "formula", "一罐奶粉喝几天": "formula", "奶粉要几罐": "formula",
  diapers: "diapers", "尿布用量": "diapers", "一包尿布用几天": "diapers", "尿布要几包": "diapers",
  feeding: "feeding", "喂养总量": "feeding", "每天喝多少毫升": "feeding", "共喝多少毫升": "feeding",
  sleep: "sleep", "睡眠汇总": "sleep", "一天睡多久": "sleep", "共睡多少分钟": "sleep",
  growth: "growth", "生长差值": "growth", "长了多少": "growth", "体重长了多少": "growth",
  budget: "budget", "育儿支出": "budget", "每月养娃多少钱": "budget", "养娃共花多少": "budget",
};

const SPEC163: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  days: ["days", "天数", "算几天"],
  feedsPerDay: ["feedsPerDay", "每天几次", "一天喂几次"],
  scoopsPerFeed: ["scoopsPerFeed", "每次几勺", "一顿几勺"],
  gramsPerScoop: ["gramsPerScoop", "一勺多少克", "每勺克数"],
  canGrams: ["canGrams", "一罐多少克", "一罐克数"],
  pricePerCan: ["pricePerCan", "一罐多少钱", "每罐价格"],
  diapersPerDay: ["diapersPerDay", "每天几片尿布", "一天用几片"],
  perPack: ["perPack", "一包几片", "每包片数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHave: ["alreadyHave", "家里还有几片", "现有片数"],
  mlPerFeed: ["mlPerFeed", "每次多少毫升", "一顿多少毫升"],
  bottleCapacityMl: ["bottleCapacityMl", "奶瓶容量毫升", "一瓶装多少毫升"],
  napsPerDay: ["napsPerDay", "白天睡几次", "每天小睡次数"],
  minutesPerNap: ["minutesPerNap", "每次小睡几分钟", "白天每次睡几分钟"],
  nightMinutesPerDay: ["nightMinutesPerDay", "夜里睡几分钟", "夜间睡眠分钟"],
  earlierKg: ["earlierKg", "之前多少公斤", "之前体重公斤"],
  laterKg: ["laterKg", "现在多少公斤", "现在体重公斤"],
  earlierCm: ["earlierCm", "之前多少厘米", "之前身高厘米"],
  laterCm: ["laterCm", "现在多少厘米", "现在身高厘米"],
  daysBetween: ["daysBetween", "间隔几天", "相隔天数"],
  months: ["months", "月数", "算几个月"],
  formulaPerMonth: ["formulaPerMonth", "奶粉每月多少钱", "奶粉月支出"],
  diapersPerMonth: ["diapersPerMonth", "尿布每月多少钱", "尿布月支出"],
  foodPerMonth: ["foodPerMonth", "辅食每月多少钱", "吃喝每月多少钱"],
  otherPerMonth: ["otherPerMonth", "其他每月多少钱", "其他月支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  daysPerMonth: ["daysPerMonth", "每月按几天", "一个月几天"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability163Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const babyCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC163, "baby_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC163, name, "baby_calc", "json");
    const present = Object.keys(SPEC163).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS163[key] ?? OP_ALIAS163[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS163).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (pet feeding is pet_calc, wedding quantities are wedding_calc, travel quantities are travel_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("earlierKg", "laterKg", "earlierCm", "laterCm", "daysBetween") && subset(OPS163.growth!.fields)) op = "growth";
      else if (has("napsPerDay", "minutesPerNap", "nightMinutesPerDay") && subset(OPS163.sleep!.fields)) op = "sleep";
      else if (has("scoopsPerFeed", "gramsPerScoop", "canGrams", "pricePerCan") && subset(OPS163.formula!.fields)) op = "formula";
      else if (has("mlPerFeed", "bottleCapacityMl") && subset(OPS163.feeding!.fields)) op = "feeding";
      else if (has("diapersPerDay", "perPack", "pricePerPack", "alreadyHave") && subset(OPS163.diapers!.fields)) op = "diapers";
      else if (has("months", "formulaPerMonth", "diapersPerMonth", "foodPerMonth", "otherPerMonth", "fixedTotal", "daysPerMonth") && subset(OPS163.budget!.fields)) op = "budget";
      if (!op)
        bad(`baby_calc needs op （类型，如 奶粉用量/尿布用量/喂养总量/睡眠汇总/生长差值/育儿支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS163[op!]!.zh}）`;
    }
    const def = OPS163[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt163(n)}; nothing was done`);
      return n;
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
    const finite = (x: number, what: string): number => {
      if (!Number.isFinite(x) || Math.abs(x) > 1e15)
        bad(`the given ${what} run past what can be priced here; nothing was done`);
      return x;
    };
    const need = (names: string[], zh: string): void => {
      for (const nm of names) {
        if (field(nm) === undefined)
          bad(`op=${op} (${def.zh}) needs ${names.join(" + ")} together (${zh}) — a missing figure is yours to give and is never built in or guessed; nothing was done`);
      }
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "formula": {
        need(["scoopsPerFeed", "feedsPerDay", "days", "gramsPerScoop"],
          "每次几勺+每天几次+天数+一勺多少克");
        const scoopsPerFeed = posOf("scoopsPerFeed", "每次几勺", 1e6);
        const feedsPerDay = intOf("feedsPerDay", "每天几次", 1, 1e6);
        const days = intOf("days", "天数", 1, 1e6);
        const gramsPerScoop = posOf("gramsPerScoop", "一勺多少克", 1e9);
        if (field("pricePerCan") !== undefined && field("canGrams") === undefined)
          bad(`pricePerCan + canGrams （一罐多少钱+一罐多少克） go together — how many grams a can holds is yours to give and no can size is built in or guessed; nothing was done`);
        const canGrams = optPos("canGrams", "一罐多少克", 1e12);
        const pricePerCan = optRanged("pricePerCan", "一罐多少钱", 0, 1e12);
        const feedsTotal = finite(feedsPerDay * days, "feeds and days");
        const scoopsPerDay = finite(scoopsPerFeed * feedsPerDay, "scoops and feeds");
        const scoopsTotal = finite(scoopsPerDay * days, "scoops and days");
        const gramsPerDay = finite(scoopsPerDay * gramsPerScoop, "scoops and grams per scoop");
        const gramsTotal = finite(gramsPerDay * days, "grams and days");
        const extra: Record<string, unknown> = {};
        let canText = "（未给一罐多少克，要几罐未算并明说）";
        if (canGrams !== undefined) {
          const cansExact = gramsTotal / canGrams;
          const cansNeeded = Math.ceil(cansExact);
          const leftoverGrams = finite(cansNeeded * canGrams - gramsTotal, "cans and grams");
          Object.assign(extra, { canGrams, cansExact, cansNeeded, leftoverGrams });
          canText = `；按你给的一罐 ${fmt163(canGrams)} 克约合 ${fmt163(cansExact)} 罐，要备 ${cansNeeded} 罐（向上取整），备齐后约剩 ${fmt163(leftoverGrams)} 克`;
          if (pricePerCan !== undefined) {
            const cost = finite(cansNeeded * pricePerCan, "cans and price");
            Object.assign(extra, { pricePerCan, cost, costPerDay: cost / days });
            canText += `；按你给的一罐 ${toolMoneyText(pricePerCan, cur)}，${cansNeeded} 罐共 ${toolMoneyText(cost, cur)}（摊到每天约 ${toolMoneyText(cost / days, cur)}）`;
          } else {
            canText += "（未给一罐多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { scoopsPerFeed, feedsPerDay, days, gramsPerScoop,
          feedsTotal, scoopsPerDay, scoopsTotal, gramsPerDay, gramsTotal,
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每次 ${fmt163(scoopsPerFeed)} 勺、每天 ${feedsPerDay} 次、一勺 ${fmt163(gramsPerScoop)} 克：每天 ${fmt163(scoopsPerDay)} 勺共约 ${fmt163(gramsPerDay)} 克；${days} 天共 ${feedsTotal} 次、${fmt163(scoopsTotal)} 勺、约 ${fmt163(gramsTotal)} 克${canText}`);
        lines.push("（每次几勺、每天几次、一勺多少克、一罐多少克多少钱都由你给，不内置任何奶粉勺量、喂养次数或价表；够不够喝、该喝多少不判断）");
        break;
      }
      case "diapers": {
        need(["diapersPerDay", "days"], "每天几片尿布+天数");
        const diapersPerDay = posOf("diapersPerDay", "每天几片尿布", 1e6);
        const days = intOf("days", "天数", 1, 1e6);
        if (field("pricePerPack") !== undefined && field("perPack") === undefined)
          bad(`pricePerPack + perPack （一包多少钱+一包几片） go together — how many a pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const perPack = field("perPack") === undefined ? undefined
          : intOf("perPack", "一包几片", 1, 1e9);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHave = field("alreadyHave") === undefined ? undefined
          : intOf("alreadyHave", "家里还有几片", 0, 1e12);
        const totalNeeded = finite(diapersPerDay * days, "diapers and days");
        const needToBuy = Math.max(totalNeeded - (alreadyHave ?? 0), 0);
        const extra: Record<string, unknown> = {};
        let packText = "（未给一包几片，要几包未算并明说）";
        if (perPack !== undefined) {
          const packsExact = needToBuy / perPack;
          const packsNeeded = Math.ceil(packsExact);
          const leftover = finite((alreadyHave ?? 0) + packsNeeded * perPack - totalNeeded,
            "packs and diapers");
          Object.assign(extra, { perPack, packsExact, packsNeeded, leftover });
          packText = `；按你给的一包 ${perPack} 片，${alreadyHave !== undefined ? `家里还有 ${alreadyHave} 片、还要备约 ${fmt163(needToBuy)} 片，` : "未给家里还有几片、按全部要新备算并明说，"}约合 ${fmt163(packsExact)} 包，要买 ${packsNeeded} 包（向上取整），备齐后约剩 ${fmt163(leftover)} 片`;
          if (pricePerPack !== undefined) {
            const cost = finite(packsNeeded * pricePerPack, "packs and price");
            Object.assign(extra, { pricePerPack, cost, costPerDay: cost / days });
            packText += `；按你给的一包 ${toolMoneyText(pricePerPack, cur)}，${packsNeeded} 包共 ${toolMoneyText(cost, cur)}（摊到每天约 ${toolMoneyText(cost / days, cur)}）`;
          } else {
            packText += "（未给一包多少钱，共多少钱未算并明说）";
          }
        } else if (alreadyHave !== undefined) {
          packText = `；家里按你给的还有 ${alreadyHave} 片，还差约 ${fmt163(needToBuy)} 片（未给一包几片，要几包未算并明说）`;
        }
        Object.assign(details, { diapersPerDay, days, totalNeeded,
          ...(alreadyHave !== undefined ? { alreadyHave } : {}),
          needToBuy, ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每天 ${fmt163(diapersPerDay)} 片、共 ${days} 天：共约 ${fmt163(totalNeeded)} 片${packText}`);
        lines.push("（每天几片、一包几片多少钱、家里还有几片都由你给，不内置任何尿布用量或价表；该换多勤、够不够用不判断）");
        break;
      }
      case "feeding": {
        need(["mlPerFeed", "feedsPerDay", "days"], "每次多少毫升+每天几次+天数");
        const mlPerFeed = posOf("mlPerFeed", "每次多少毫升", 1e9);
        const feedsPerDay = intOf("feedsPerDay", "每天几次", 1, 1e6);
        const days = intOf("days", "天数", 1, 1e6);
        const bottleCapacityMl = optPos("bottleCapacityMl", "奶瓶容量毫升", 1e9);
        const feedsTotal = finite(feedsPerDay * days, "feeds and days");
        const mlPerDay = finite(mlPerFeed * feedsPerDay, "millilitres and feeds");
        const totalMl = finite(mlPerDay * days, "millilitres and days");
        const extra: Record<string, unknown> = {};
        let bottleText = "（未给奶瓶容量毫升，按瓶装几瓶未算并明说）";
        if (bottleCapacityMl !== undefined) {
          const bottlesExact = totalMl / bottleCapacityMl;
          const bottlesNeeded = Math.ceil(bottlesExact);
          const leftoverCapacityMl = finite(bottlesNeeded * bottleCapacityMl - totalMl,
            "bottles and millilitres");
          Object.assign(extra, { bottleCapacityMl, bottlesExact, bottlesNeeded,
            leftoverCapacityMl });
          bottleText = `；按你给的一瓶装 ${fmt163(bottleCapacityMl)} 毫升，约合 ${fmt163(bottlesExact)} 瓶的量，要装 ${bottlesNeeded} 瓶（向上取整），最后一瓶约空 ${fmt163(leftoverCapacityMl)} 毫升容量`;
        }
        Object.assign(details, { mlPerFeed, feedsPerDay, days, feedsTotal,
          mlPerDay, totalMl, totalLiters: totalMl / 1000, ...extra });
        lines.push(`按你给的每次 ${fmt163(mlPerFeed)} 毫升、每天 ${feedsPerDay} 次：每天约 ${fmt163(mlPerDay)} 毫升；${days} 天共 ${feedsTotal} 次、约 ${fmt163(totalMl)} 毫升（约 ${fmt163(totalMl / 1000)} 升，毫升换升是同单位直算）${bottleText}`);
        lines.push("（每次多少毫升、每天几次、奶瓶容量都由你给，不内置任何喂养量或次数建议；够不够喝、该喝多少不判断）");
        break;
      }
      case "sleep": {
        need(["napsPerDay", "nightMinutesPerDay"], "白天睡几次+夜里睡几分钟");
        const napsPerDay = intOf("napsPerDay", "白天睡几次", 0, 1e6);
        const nightMinutesPerDay = ranged("nightMinutesPerDay", "夜里睡几分钟", 0, 1440);
        if (napsPerDay > 0 && field("minutesPerNap") === undefined)
          bad(`op=sleep （睡眠汇总） needs minutesPerNap together with napsPerDay （每次小睡几分钟+白天睡几次） — a missing figure is yours to give and is never built in or guessed; nothing was done`);
        if (napsPerDay === 0 && field("minutesPerNap") !== undefined)
          bad(`minutesPerNap （每次小睡几分钟） with 0 naps has no nap to price — give naps or drop it; nothing was done`);
        const minutesPerNap = napsPerDay > 0
          ? posOf("minutesPerNap", "每次小睡几分钟", 1440) : undefined;
        const days = field("days") === undefined ? undefined
          : intOf("days", "天数", 1, 1e6);
        const napMinutesPerDay = finite(napsPerDay * (minutesPerNap ?? 0), "naps and minutes");
        const totalMinutesPerDay = finite(napMinutesPerDay + nightMinutesPerDay, "sleep minutes");
        if (totalMinutesPerDay > 1440)
          bad(`the given nap and night minutes add up past a day (1440 minutes) — check the figures; nothing was done`);
        const awakeMinutesPerDay = 1440 - totalMinutesPerDay;
        const extra: Record<string, unknown> = {};
        let periodText = "（未给天数，这段时间共睡多久未算并明说）";
        if (days !== undefined) {
          const totalMinutesPeriod = finite(totalMinutesPerDay * days, "sleep and days");
          Object.assign(extra, { days, totalMinutesPeriod,
            totalHoursPeriod: totalMinutesPeriod / 60 });
          periodText = `；按每天这个数算 ${days} 天，共约 ${fmt163(totalMinutesPeriod)} 分钟（约 ${fmt163(totalMinutesPeriod / 60)} 小时）`;
        }
        Object.assign(details, { napsPerDay,
          ...(minutesPerNap !== undefined ? { minutesPerNap } : {}),
          nightMinutesPerDay, napMinutesPerDay, totalMinutesPerDay,
          totalHoursPerDay: totalMinutesPerDay / 60, awakeMinutesPerDay, ...extra });
        lines.push(`${napsPerDay > 0 ? `白天按你给的睡 ${napsPerDay} 次、每次 ${fmt163(minutesPerNap!)} 分钟共约 ${fmt163(napMinutesPerDay)} 分钟，` : "白天按你给的睡 0 次，"}夜里按你给的睡 ${fmt163(nightMinutesPerDay)} 分钟：一天共睡约 ${fmt163(totalMinutesPerDay)} 分钟（约 ${fmt163(totalMinutesPerDay / 60)} 小时，分钟换小时是同单位直算），一天 1440 分钟里醒着约 ${fmt163(awakeMinutesPerDay)} 分钟${periodText}`);
        lines.push("（白天睡几次、每次几分钟、夜里几分钟都由你给，不内置任何睡眠时长建议；睡得够不够、正不正常不判断）");
        break;
      }
      case "growth": {
        need(["daysBetween"], "间隔几天");
        const daysBetween = intOf("daysBetween", "间隔几天", 1, 1e6);
        const measures = [
          { earlier: "earlierKg", later: "laterKg", zh: "体重", unit: "公斤", prefix: "kg" },
          { earlier: "earlierCm", later: "laterCm", zh: "身高", unit: "厘米", prefix: "cm" },
        ];
        const given = measures.filter((m) =>
          field(m.earlier) !== undefined || field(m.later) !== undefined);
        if (!given.length)
          bad(`op=growth （生长差值） needs at least one earlierKg + laterKg pair （之前多少公斤+现在多少公斤） or earlierCm + laterCm pair （之前多少厘米+现在多少厘米） — the measurements are yours to give and no growth standard is built in or guessed; nothing was done`);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        for (const m of given) {
          if (field(m.earlier) === undefined || field(m.later) === undefined)
            bad(`op=growth （生长差值） needs ${m.earlier} + ${m.later} together （之前${m.zh}+现在${m.zh}） — a missing figure is yours to give and is never built in or guessed; nothing was done`);
          const earlier = posOf(m.earlier, `之前${m.zh}`, 1e9);
          const later = posOf(m.later, `现在${m.zh}`, 1e9);
          const change = finite(later - earlier, "growth figures");
          const perDay = change / daysBetween;
          const percentChange = change / earlier * 100;
          extra[m.earlier] = earlier;
          extra[m.later] = later;
          extra[`${m.prefix}Change`] = change;
          extra[`${m.prefix}PerDay`] = perDay;
          extra[`${m.prefix}PerWeek`] = perDay * 7;
          extra[`${m.prefix}PercentChange`] = percentChange;
          parts.push(`${m.zh}从你给的 ${fmt163(earlier)} ${m.unit}到 ${fmt163(later)} ${m.unit}，${change > 0 ? `增了约 ${fmt163(change)} ${m.unit}` : change < 0 ? `减了约 ${fmt163(-change)} ${m.unit}` : "没变"}（约 ${fmt163(percentChange)}%），平均每天约 ${fmt163(perDay)} ${m.unit}、每 7 天约 ${fmt163(perDay * 7)} ${m.unit}`);
        }
        Object.assign(details, { daysBetween, ...extra });
        lines.push(`间隔按你给的 ${daysBetween} 天：${parts.join("；")}`);
        lines.push("（之前和现在的公斤、厘米、间隔几天都由你给，不内置任何生长标准或百分位；长得快不快、正不正常不判断，也不算任何药量）");
        break;
      }
      case "budget": {
        need(["months"], "月数");
        const months = intOf("months", "月数", 1, 1e6);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "formulaPerMonth", zh: "奶粉", totalKey: "formulaTotal" },
          { name: "diapersPerMonth", zh: "尿布", totalKey: "diapersTotal" },
          { name: "foodPerMonth", zh: "吃喝", totalKey: "foodTotal" },
          { name: "otherPerMonth", zh: "其他", totalKey: "otherTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perMonth = posOf(c.name, `${c.zh}每月多少钱`, 1e12);
          const sub = finite(months * perMonth, "months and monthly rate");
          total = finite(total + sub, "budget parts");
          components++;
          extra[c.name] = perMonth;
          extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每月 ${toolMoneyText(perMonth, cur)} 共 ${toolMoneyText(sub, cur)}`);
        }
        if (field("fixedTotal") !== undefined) {
          const fixed = posOf("fixedTotal", "一次花多少", 1e12);
          total = finite(total + fixed, "budget parts");
          components++;
          extra.fixedTotal = fixed;
          parts.push(`一次花的按你给的共 ${toolMoneyText(fixed, cur)}`);
        }
        if (!components)
          bad(`op=budget （育儿支出） needs at least one of formulaPerMonth/diapersPerMonth/foodPerMonth/otherPerMonth/fixedTotal （奶粉每月/尿布每月/吃喝每月/其他每月/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const daysPerMonth = field("daysPerMonth") === undefined ? undefined
          : intOf("daysPerMonth", "每月按几天", 1, 31);
        const perMonth = total / months;
        Object.assign(details, { months, ...extra, total, perMonth,
          ...(daysPerMonth !== undefined ? { daysPerMonth,
            perDay: perMonth / daysPerMonth } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`算 ${months} 个月：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每月约 ${toolMoneyText(perMonth, cur)}${daysPerMonth !== undefined ? `，按你给的每月 ${daysPerMonth} 天算平均每天约 ${toolMoneyText(perMonth / daysPerMonth, cur)}` : "（未给每月按几天，每天多少未算并明说，不默认 30 天）"}`);
        lines.push("（月数、每月各笔多少钱、一次花多少、每月按几天都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每次几勺、每天几次、一勺多少克、一罐多少克多少钱、每天几片尿布、一包几片多少钱、家里还有几片、每次多少毫升、奶瓶容量、白天睡几次每次几分钟、夜里几分钟、之前和现在的公斤厘米、间隔几天、每月各笔多少钱一律由你给，不内置任何喂养量、勺量、尿布用量、睡眠时长、生长标准、尺码表或价表；"
      + "单位都写在字段名里不偷换（克是克、毫升是毫升、分钟是分钟、公斤是公斤、厘米是厘米、百分比是百分点），毫升换升、分钟换小时、一天 1440 分钟是同单位直算；只算数，不判断够不够、正不正常或健不健康，也不算任何药量；宠物喂养是 pet_calc、婚礼用量是 wedding_calc、旅行用量是 travel_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "baby_calc",
    description: "Deterministic baby-care quantities — never work out multiply-add-divide arithmetic in your head （育儿计算 宝宝 婴儿 育儿 奶粉用量 一罐奶粉喝几天 尿布用量 一包尿布用几天 喂养总量 每天喝多少毫升 睡眠汇总 一天睡多久 生长差值 长了多少 育儿支出 每月养娃多少钱）. No scoop size, feeds per day, feed volume, diaper use, sleep amount, growth standard, size chart, price or customary spend built in: every scoop/gram/feed/millilitre/diaper/minute/kilogram/centimetre/price figure is the user's, and a missing figure refuses instead of guessing (can price without can weight and pack price without pack count refuse, per-day without the user's days-per-month is stated uncalculated, never defaulted to 30). Arithmetic on the user's figures only — whether feeding, sleep or growth is enough, normal or healthy is not judged, and no medicine dose is ever computed. Units are named in the field (gramsPerScoop grams, mlPerFeed millilitres, minutesPerNap minutes, percents are percent points); millilitres to litres, minutes to hours and a day as 1440 minutes are same-unit arithmetic. op=formula scoopsPerFeed+feedsPerDay+days+gramsPerScoop (user-given, required) (+canGrams, +pricePerCan with canGrams) -> scoops and grams per day and total, cans exact/needed rounded up, leftover grams and cost. op=diapers diapersPerDay+days (user-given, required) (+perPack, +pricePerPack with perPack, +alreadyHave) -> total needed, still to buy, packs exact/needed rounded up, leftover and cost. op=feeding mlPerFeed+feedsPerDay+days (user-given, required) (+bottleCapacityMl) -> millilitres per day and total in ml and litres, bottlefuls exact/needed rounded up. op=sleep napsPerDay+nightMinutesPerDay (user-given, required; minutesPerNap required when naps above 0, refused at 0) (+days) -> nap/night/total minutes and hours per day, awake minutes, period total. op=growth daysBetween plus at least one earlierKg+laterKg or earlierCm+laterCm pair (user-given, required) -> change, percent change, per day and per 7 days. op=budget months plus at least one of formulaPerMonth/diapersPerMonth/foodPerMonth/otherPerMonth/fixedTotal (+daysPerMonth) -> part subtotals, total, per month and per day. Missing op inferred only from an unambiguous field set. Pet feeding pet_calc, wedding quantities wedding_calc, travel quantities travel_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC163).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "formula 奶粉用量， diapers 尿布用量， feeding 喂养总量， sleep 睡眠汇总， growth 生长差值， budget 育儿支出 (inferred from an unambiguous field set only)",
            days: "number of days （天数） for op=formula/diapers/feeding/sleep",
            feedsPerDay: "feeds per day （每天几次， user-given) for op=formula/feeding; never built in",
            scoopsPerFeed: "scoops per feed （每次几勺， user-given) for op=formula; never built in",
            gramsPerScoop: "grams per scoop （一勺多少克， user-given) for op=formula; never built in",
            canGrams: "grams per can （一罐多少克， user-given) for op=formula; never built in",
            pricePerCan: "price per can （一罐多少钱， user-given) for op=formula; needs canGrams",
            diapersPerDay: "diapers per day （每天几片尿布， user-given) for op=diapers; never built in",
            perPack: "diapers per pack （一包几片， user-given) for op=diapers; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=diapers; needs perPack",
            alreadyHave: "diapers already at home （家里还有几片， user-given) for op=diapers",
            mlPerFeed: "millilitres per feed （每次多少毫升， user-given) for op=feeding; never built in",
            bottleCapacityMl: "bottle capacity in millilitres （奶瓶容量毫升， user-given) for op=feeding",
            napsPerDay: "daytime naps per day （白天睡几次， user-given) for op=sleep; never built in",
            minutesPerNap: "minutes per daytime nap （每次小睡几分钟， user-given) for op=sleep; required when naps above 0",
            nightMinutesPerDay: "night sleep minutes per day （夜里睡几分钟， user-given) for op=sleep; never built in",
            earlierKg: "earlier weight in kilograms （之前多少公斤， user-given) for op=growth; needs laterKg",
            laterKg: "later weight in kilograms （现在多少公斤， user-given) for op=growth; needs earlierKg",
            earlierCm: "earlier length in centimetres （之前多少厘米， user-given) for op=growth; needs laterCm",
            laterCm: "later length in centimetres （现在多少厘米， user-given) for op=growth; needs earlierCm",
            daysBetween: "days between the two measurements （间隔几天， user-given) for op=growth",
            months: "number of months （月数） for op=budget",
            formulaPerMonth: "formula spend per month （奶粉每月多少钱， user-given) for op=budget; never built in",
            diapersPerMonth: "diaper spend per month （尿布每月多少钱， user-given) for op=budget; never built in",
            foodPerMonth: "food spend per month （吃喝每月多少钱， user-given) for op=budget; never built in",
            otherPerMonth: "other spend per month （其他每月多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            daysPerMonth: "days counted per month （每月按几天， user-given, 1-31) for op=budget; never defaulted to 30",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, babyCalc);
}
