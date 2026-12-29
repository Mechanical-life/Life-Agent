// loop161 capability batch: wedding_calc — deterministic wedding
// quantities （婚礼计算 婚礼 预算分配 婚礼预算怎么分 桌数座位
// 摆几桌 酒水量 酒水要多少瓶 份子钱汇总 份子钱共多少
// 倒计时任务 还有多少天 人均成本 每位客人多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 191-tool catalog covers recipe/coffee/garden/
// pet/3D-print/aquarium/sewing/camping/moving quantities, transit,
// parking, taxi, telecom, shipping, rent, deals and dining
// bills, but nothing does wedding quantities: grep 婚礼/份子 in
// every tool source hits nothing (bill_calc splits a dining bill,
// moving_calc does moving loads).
// "总预算 20 万、场地三成餐饮四成摄影一成礼服一成其他半成各
// 多少还剩多少" / "236 位客人、一桌坐 10 人摆几桌" / "200 位
// 客人每人 400 毫升、一瓶 750 毫升要几瓶" / "50 人随 600、
// 30 人随 1000、10 人随 2000 共多少" / "今天到婚礼还有多少天、
// 120 项任务做了 45 项每天要做几项" / "共花 24 万、240 位客人
// 人均多少、份子钱 8 万抵完还剩多少" fall back to the model
// doing percent, ceiling and per-guest arithmetic in its head,
// where one slip is a table short or bottles bought short.
// Rules (stated in results): NO budget ratio, seats per table,
// drink amount per guest, bottle size, customary gift amount,
// task list or price is built in — every total, percent, seat
// count, millilitre figure, gift tier, date, task count and
// price is the user's (their budget, their venue's table, their
// own plan), never a customary default (no standard ratio, no
// standard table, no standard 份子） looked up or assumed; a
// missing figure refuses instead of guessing one. This tool does
// arithmetic on the user's figures only: it does not judge
// whether a budget, table plan, drink amount or gift is proper,
// customary or fairly priced, and says so. Units are named in
// the field and never converted silently (mlPerGuest
// millilitres, percents are percent points); millilitres to
// litres is same-unit arithmetic, stated. Tables/bottles to buy
// or set are ceilings, stated. Dates are both user-given
// (todayDate and weddingDate, YYYY-MM-DD) — the system date is
// never read or guessed. Unknown / credential-shaped /
// unrelated fields refuse by name (credential check via the D85
// toolSpecGuard core, which reads the credential-field leaf),
// credential values never echoed, parameter errors never echo
// the raw string, names echo only in safe shape.
// Arithmetic only — no custom, etiquette or vendor advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt161(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef161 { zh: string; fields: string[] }
const OPS161: Record<string, OpDef161> = {
  budget: { zh: "预算分配", fields: ["totalBudget", "venuePercent", "cateringPercent", "photoPercent", "attirePercent", "otherPercent", "currency"] },
  seating: { zh: "桌数座位", fields: ["guests", "seatsPerTable", "pricePerTable", "currency"] },
  drinks: { zh: "酒水量", fields: ["guests", "mlPerGuest", "bottleMl", "pricePerBottle", "currency"] },
  gifts: { zh: "份子钱汇总", fields: ["giftCount1", "giftAmount1", "giftCount2", "giftAmount2", "giftCount3", "giftAmount3", "currency"] },
  countdown: { zh: "倒计时任务", fields: ["weddingDate", "todayDate", "tasksTotal", "tasksDone", "hoursPerTask"] },
  perguest: { zh: "人均成本", fields: ["totalCost", "guests", "giftTotal", "currency"] },
};
const OP_ALIAS161: Record<string, string> = {
  budget: "budget", "预算分配": "budget", "婚礼预算怎么分": "budget", "预算怎么分": "budget",
  seating: "seating", "桌数座位": "seating", "摆几桌": "seating", "要几桌": "seating",
  drinks: "drinks", "酒水量": "drinks", "酒水要多少瓶": "drinks", "酒要几瓶": "drinks",
  gifts: "gifts", "份子钱汇总": "gifts", "份子钱共多少": "gifts", "礼金汇总": "gifts",
  countdown: "countdown", "倒计时任务": "countdown", "还有多少天": "countdown", "婚礼倒计时": "countdown",
  perguest: "perguest", "人均成本": "perguest", "每位客人多少钱": "perguest", "人均多少": "perguest",
};

const SPEC161: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  totalBudget: ["totalBudget", "总预算", "婚礼总预算"],
  venuePercent: ["venuePercent", "场地百分比", "场地占几成"],
  cateringPercent: ["cateringPercent", "餐饮百分比", "餐饮占几成"],
  photoPercent: ["photoPercent", "摄影百分比", "摄影占几成"],
  attirePercent: ["attirePercent", "礼服百分比", "礼服占几成"],
  otherPercent: ["otherPercent", "其他百分比", "其他占几成"],
  guests: ["guests", "客人数", "几位客人"],
  seatsPerTable: ["seatsPerTable", "一桌坐几人", "每桌座位数"],
  pricePerTable: ["pricePerTable", "每桌价格", "一桌多少钱"],
  mlPerGuest: ["mlPerGuest", "每人多少毫升", "每位客人毫升"],
  bottleMl: ["bottleMl", "一瓶多少毫升", "瓶装毫升"],
  pricePerBottle: ["pricePerBottle", "每瓶价格", "一瓶多少钱"],
  giftCount1: ["giftCount1", "第一档人数", "随礼人数一"],
  giftAmount1: ["giftAmount1", "第一档金额", "每人随多少一"],
  giftCount2: ["giftCount2", "第二档人数", "随礼人数二"],
  giftAmount2: ["giftAmount2", "第二档金额", "每人随多少二"],
  giftCount3: ["giftCount3", "第三档人数", "随礼人数三"],
  giftAmount3: ["giftAmount3", "第三档金额", "每人随多少三"],
  weddingDate: ["weddingDate", "婚礼日期", "结婚日期"],
  todayDate: ["todayDate", "今天日期", "今日日期"],
  tasksTotal: ["tasksTotal", "任务总数", "共几项任务"],
  tasksDone: ["tasksDone", "已做任务数", "已完成几项"],
  hoursPerTask: ["hoursPerTask", "每项几小时", "一项任务小时"],
  totalCost: ["totalCost", "总花费", "共花多少"],
  giftTotal: ["giftTotal", "份子钱总额", "礼金总额"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability161Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const weddingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC161, "wedding_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC161, name, "wedding_calc", "json");
    const present = Object.keys(SPEC161).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS161[key] ?? OP_ALIAS161[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS161).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (dining bills are bill_calc, moving loads are moving_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("totalBudget", "venuePercent", "cateringPercent", "photoPercent", "attirePercent", "otherPercent") && subset(OPS161.budget!.fields)) op = "budget";
      else if (has("seatsPerTable", "pricePerTable") && subset(OPS161.seating!.fields)) op = "seating";
      else if (has("mlPerGuest", "bottleMl", "pricePerBottle") && subset(OPS161.drinks!.fields)) op = "drinks";
      else if (has("giftCount1", "giftAmount1", "giftCount2", "giftAmount2", "giftCount3", "giftAmount3") && subset(OPS161.gifts!.fields)) op = "gifts";
      else if (has("weddingDate", "todayDate", "tasksTotal", "tasksDone", "hoursPerTask") && subset(OPS161.countdown!.fields)) op = "countdown";
      else if (has("totalCost", "giftTotal") && subset(OPS161.perguest!.fields)) op = "perguest";
      if (!op)
        bad(`wedding_calc needs op （类型，如 预算分配/桌数座位/酒水量/份子钱汇总/倒计时任务/人均成本） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS161[op!]!.zh}）`;
    }
    const def = OPS161[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt161(n)}; nothing was done`);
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
    const ceilEps = (x: number): number => Math.ceil(x - 1e-9);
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
    /* strict YYYY-MM-DD, real calendar date, value never echoed */
    const dateOf = (name: string, zh: string): number => {
      const v = field(name);
      const m = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
      if (!m)
        bad(`${name} (${zh}) must be a date like 2027-04-01 (YYYY-MM-DD, given by you); nothing was done`);
      const y = Number(m![1]), mo = Number(m![2]), d = Number(m![3]);
      const ms = Date.UTC(y, mo - 1, d);
      const back = new Date(ms);
      if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d)
        bad(`${name} (${zh}) is not a real calendar date; nothing was done`);
      return ms;
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);
    const strayCurrency = (priceNames: string[]): void => {
      if (field("currency") !== undefined && priceNames.every((nm) => field(nm) === undefined))
        bad(`currency with no ${priceNames.join("/")} has nothing to price — give a price or drop currency; nothing was done`);
    };

    switch (op) {
      case "budget": {
        need(["totalBudget"], "总预算");
        const totalBudget = posOf("totalBudget", "总预算", 1e12);
        const cats: { name: string; zh: string; amountKey: string }[] = [
          { name: "venuePercent", zh: "场地", amountKey: "venueAmount" },
          { name: "cateringPercent", zh: "餐饮", amountKey: "cateringAmount" },
          { name: "photoPercent", zh: "摄影", amountKey: "photoAmount" },
          { name: "attirePercent", zh: "礼服", amountKey: "attireAmount" },
          { name: "otherPercent", zh: "其他", amountKey: "otherAmount" },
        ];
        const given = cats.filter((c) => field(c.name) !== undefined);
        if (!given.length)
          bad(`op=budget （预算分配） needs at least one of venuePercent/cateringPercent/photoPercent/attirePercent/otherPercent （场地/餐饮/摄影/礼服/其他百分比） — the split is yours to give and no customary ratio is built in or guessed; nothing was done`);
        let percentSum = 0;
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        for (const c of given) {
          const pct = ranged(c.name, `${c.zh}百分比`, 0, 100);
          percentSum += pct;
          const amount = finite(totalBudget * pct / 100, "total budget and percent");
          extra[c.name] = pct;
          extra[c.amountKey] = amount;
          parts.push(`${c.zh}按你给的 ${fmt161(pct)}% 是 ${toolMoneyText(amount, cur)}`);
        }
        if (percentSum > 100 + 1e-9)
          bad(`the given percents add up to ${fmt161(percentSum)}% — over 100% of the total budget; nothing was done`);
        const allocated = finite(totalBudget * percentSum / 100, "total budget and percents");
        const remainder = totalBudget - allocated;
        Object.assign(details, { totalBudget, ...extra, percentSum,
          allocated, remainder, remainderPercent: 100 - percentSum,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`总预算 ${toolMoneyText(totalBudget, cur)}：${parts.join("；")}；已分配共 ${fmt161(percentSum)}% 即 ${toolMoneyText(allocated, cur)}，还剩 ${fmt161(100 - percentSum)}% 即 ${toolMoneyText(remainder, cur)} 未分配${given.length < cats.length ? "（未给百分比的类目未分配并明说）" : ""}`);
        lines.push("（总预算和各百分比分法都由你给，不内置任何习俗比例或价表；百分比是百分点，合不合算、够不够花不判断）");
        break;
      }
      case "seating": {
        strayCurrency(["pricePerTable"]);
        need(["guests", "seatsPerTable"], "客人数+一桌坐几人");
        const guests = intOf("guests", "客人数", 1, 1e6);
        const seatsPerTable = intOf("seatsPerTable", "一桌坐几人", 1, 1e6);
        const tables = ceilEps(guests / seatsPerTable);
        const lastTableGuests = guests - (tables - 1) * seatsPerTable;
        const pricePerTable = optRanged("pricePerTable", "每桌价格", 0, 1e12);
        Object.assign(details, { guests, seatsPerTable, tables,
          capacitySeats: tables * seatsPerTable,
          spareSeats: tables * seatsPerTable - guests, lastTableGuests,
          utilizationPercent: guests / (tables * seatsPerTable) * 100,
          ...(pricePerTable !== undefined
            ? { pricePerTable, totalPrice: tables * pricePerTable,
                ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push(`${guests} 位客人、按你给的一桌坐 ${seatsPerTable} 人：要摆 ${tables} 桌（向上取整，共 ${tables * seatsPerTable} 个座位，多出 ${tables * seatsPerTable - guests} 个空位，座位用上约 ${fmt161(guests / (tables * seatsPerTable) * 100)}%；按先坐满算最后一桌 ${lastTableGuests} 人）${pricePerTable !== undefined ? `，按你给的每桌 ${toolMoneyText(pricePerTable, cur)} 共 ${toolMoneyText(tables * pricePerTable, cur)}` : "（未给每桌价格，桌席多少钱未算并明说）"}`);
        lines.push("（客人数、一桌坐几人、每桌价格都由你给，不内置任何桌型规格或价表；主桌、备用桌要算就并进客人数或桌数）");
        break;
      }
      case "drinks": {
        strayCurrency(["pricePerBottle"]);
        need(["guests", "mlPerGuest"], "客人数+每人多少毫升");
        const guests = intOf("guests", "客人数", 1, 1e6);
        const mlPerGuest = posOf("mlPerGuest", "每人多少毫升", 1e9);
        const totalMl = finite(guests * mlPerGuest, "guests and millilitres per guest");
        const bottleMl = optPos("bottleMl", "一瓶多少毫升", 1e9);
        const pricePerBottle = optRanged("pricePerBottle", "每瓶价格", 0, 1e12);
        if (pricePerBottle !== undefined && bottleMl === undefined)
          bad(`pricePerBottle （每瓶价格） needs bottleMl （一瓶多少毫升） — the bottle size is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let bottleText = "（未给一瓶多少毫升，要几瓶未算并明说）";
        if (bottleMl !== undefined) {
          const bottles = ceilEps(totalMl / bottleMl);
          Object.assign(extra, { bottleMl, bottles,
            capacityMl: bottles * bottleMl,
            spareMl: bottles * bottleMl - totalMl,
            ...(pricePerBottle !== undefined
              ? { pricePerBottle, totalPrice: bottles * pricePerBottle,
                  ...(cur ? { currency: cur } : {}) } : {}) });
          bottleText = `；按你给的一瓶 ${fmt161(bottleMl)} 毫升要 ${bottles} 瓶（向上取整，共约 ${fmt161(bottles * bottleMl)} 毫升，多出约 ${fmt161(bottles * bottleMl - totalMl)} 毫升）${pricePerBottle !== undefined ? `，按你给的每瓶 ${toolMoneyText(pricePerBottle, cur)} 共 ${toolMoneyText(bottles * pricePerBottle, cur)}` : "（未给每瓶价格，酒水多少钱未算并明说）"}`;
        }
        Object.assign(details, { guests, mlPerGuest, totalMl,
          totalLiters: totalMl / 1000, ...extra });
        lines.push(`${guests} 位客人、按你给的每人 ${fmt161(mlPerGuest)} 毫升：共约 ${fmt161(totalMl)} 毫升（约 ${fmt161(totalMl / 1000)} 升）${bottleText}`);
        lines.push("（客人数、每人多少毫升、一瓶多少毫升、每瓶价格都由你给，不内置任何饮酒量或瓶装规格；喝多少合适、备不备得够不判断）");
        break;
      }
      case "gifts": {
        const tiers = [1, 2, 3].map((i) => ({
          i, countName: `giftCount${i}`, amountName: `giftAmount${i}`,
        }));
        const given = tiers.filter((t) => field(t.countName) !== undefined || field(t.amountName) !== undefined);
        if (!given.length)
          bad(`op=gifts （份子钱汇总） needs at least one giftCount1 + giftAmount1 pair （第一档人数+第一档金额） — the tiers are yours to give and no customary gift amount is built in or guessed; nothing was done`);
        let totalPeople = 0;
        let totalAmount = 0;
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        for (const t of given) {
          if (field(t.countName) === undefined || field(t.amountName) === undefined)
            bad(`op=gifts （份子钱汇总） needs ${t.countName} + ${t.amountName} together （第${t.i}档人数+第${t.i}档金额） — a missing figure is yours to give and is never built in or guessed; nothing was done`);
          const count = intOf(t.countName, `第${t.i}档人数`, 1, 1e6);
          const amount = posOf(t.amountName, `第${t.i}档金额`, 1e12);
          const subtotal = finite(count * amount, "gift count and amount");
          totalPeople += count;
          totalAmount = finite(totalAmount + subtotal, "gift subtotals");
          extra[t.countName] = count;
          extra[t.amountName] = amount;
          extra[`tier${t.i}Subtotal`] = subtotal;
          parts.push(`第${t.i}档 ${count} 人每人 ${toolMoneyText(amount, cur)} 共 ${toolMoneyText(subtotal, cur)}`);
        }
        Object.assign(details, { ...extra, totalPeople, totalAmount,
          avgPerGiver: totalAmount / totalPeople,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`${parts.join("；")}；共 ${totalPeople} 人，份子钱共 ${toolMoneyText(totalAmount, cur)}，平均每人约 ${toolMoneyText(totalAmount / totalPeople, cur)}`);
        lines.push("（各档人数和每人金额都由你给，不内置任何习俗份子数额或制度；随多少合不合礼数不判断）");
        break;
      }
      case "countdown": {
        need(["weddingDate", "todayDate"], "婚礼日期+今天日期");
        const weddingMs = dateOf("weddingDate", "婚礼日期");
        const todayMs = dateOf("todayDate", "今天日期");
        const daysUntil = Math.round((weddingMs - todayMs) / 86400000);
        if (daysUntil < 0)
          bad(`weddingDate （婚礼日期） is before todayDate （今天日期） — the countdown has already passed; nothing was done`);
        const hasTotal = field("tasksTotal") !== undefined;
        const hasDone = field("tasksDone") !== undefined;
        if (hasTotal !== hasDone)
          bad(`tasksTotal + tasksDone （任务总数+已做任务数） go together — a missing figure is yours to give and is never built in or guessed; nothing was done`);
        const hoursPerTask = optPos("hoursPerTask", "每项几小时", 1e9);
        if (hoursPerTask !== undefined && !hasTotal)
          bad(`hoursPerTask （每项几小时） needs tasksTotal + tasksDone （任务总数+已做任务数） first — the task counts are not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let taskText = "（未给任务总数和已做任务数，任务进度未算并明说）";
        if (hasTotal) {
          const tasksTotal = intOf("tasksTotal", "任务总数", 1, 1e6);
          const tasksDone = intOf("tasksDone", "已做任务数", 0, 1e6);
          if (tasksDone > tasksTotal)
            bad(`tasksDone （已做任务数） is more than tasksTotal （任务总数）; nothing was done`);
          const tasksRemaining = tasksTotal - tasksDone;
          Object.assign(extra, { tasksTotal, tasksDone, tasksRemaining,
            donePercent: tasksDone / tasksTotal * 100 });
          taskText = `；共 ${tasksTotal} 项任务已做 ${tasksDone} 项（约 ${fmt161(tasksDone / tasksTotal * 100)}%），还剩 ${tasksRemaining} 项`;
          if (daysUntil > 0) {
            Object.assign(extra, { tasksPerDay: tasksRemaining / daysUntil,
              tasksPerWeek: tasksRemaining / daysUntil * 7 });
            taskText += `，平均每天约 ${fmt161(tasksRemaining / daysUntil)} 项、每周约 ${fmt161(tasksRemaining / daysUntil * 7)} 项`;
          } else {
            taskText += "，今天就是婚礼日，剩余任务都在今天（每天几项未算并明说）";
          }
          if (hoursPerTask !== undefined) {
            const remainingHours = finite(tasksRemaining * hoursPerTask, "remaining tasks and hours per task");
            Object.assign(extra, { hoursPerTask, remainingHours,
              ...(daysUntil > 0 ? { hoursPerDay: remainingHours / daysUntil } : {}) });
            taskText += `；按你给的每项 ${fmt161(hoursPerTask)} 小时还剩约 ${fmt161(remainingHours)} 小时${daysUntil > 0 ? `，平均每天约 ${fmt161(remainingHours / daysUntil)} 小时` : ""}`;
          }
        }
        Object.assign(details, { daysUntil, weeksUntil: daysUntil / 7, ...extra });
        lines.push(`按你给的今天日期和婚礼日期：还有 ${daysUntil} 天（约 ${fmt161(daysUntil / 7)} 周）${taskText}`);
        lines.push("（婚礼日期、今天日期、任务数、每项小时都由你给，不读系统日期、不内置任何备婚任务清单或习俗流程；来不来得及不判断）");
        break;
      }
      case "perguest": {
        need(["totalCost", "guests"], "总花费+客人数");
        const totalCost = posOf("totalCost", "总花费", 1e12);
        const guests = intOf("guests", "客人数", 1, 1e6);
        const giftTotal = optRanged("giftTotal", "份子钱总额", 0, 1e12);
        const extra: Record<string, unknown> = {};
        let giftText = "（未给份子钱总额，抵完还剩多少未算并明说）";
        if (giftTotal !== undefined) {
          const netCost = totalCost - giftTotal;
          Object.assign(extra, { giftTotal, netCost,
            netPerGuest: netCost / guests,
            giftPerGuest: giftTotal / guests,
            giftCoveragePercent: giftTotal / totalCost * 100 });
          giftText = `；按你给的份子钱共 ${toolMoneyText(giftTotal, cur)}（约占总花费 ${fmt161(giftTotal / totalCost * 100)}%，平均每位客人约 ${toolMoneyText(giftTotal / guests, cur)}），抵完${netCost >= 0 ? `还剩 ${toolMoneyText(netCost, cur)}` : `多出 ${toolMoneyText(-netCost, cur)}`}，净人均约 ${toolMoneyText(netCost / guests, cur)}`;
        }
        Object.assign(details, { totalCost, guests,
          perGuest: totalCost / guests, ...extra,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`共花 ${toolMoneyText(totalCost, cur)}、${guests} 位客人：人均约 ${toolMoneyText(totalCost / guests, cur)}${giftText}`);
        lines.push("（总花费、客人数、份子钱总额都由你给，不内置任何价表或习俗数额；花得值不值、份子够不够不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（总预算和各百分比分法、一桌坐几人、每人多少毫升、一瓶多少毫升、各档份子人数和金额、婚礼和今天日期、任务数、总花费一律由你给，不内置任何习俗、比例、桌型、饮酒量、瓶装规格、份子数额、备婚清单或价表，不查价；"
      + "单位都写在字段名里不偷换（百分比是百分点、毫升是毫升），毫升换升是同单位直算；只算数，不判断合不合礼数、够不够或价钱公不公道；聚餐分账是 bill_calc、搬家用量是 moving_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "wedding_calc",
    description: "Deterministic wedding quantities — never work out percent, ceiling or per-guest arithmetic in your head （婚礼计算 婚礼 预算分配 婚礼预算怎么分 桌数座位 摆几桌 酒水量 酒水要多少瓶 份子钱汇总 份子钱共多少 倒计时任务 还有多少天 人均成本 每位客人多少钱）. No budget ratio, seats per table, drink amount per guest, bottle size, customary gift amount, task list or price built in: every total, percent, seat count, millilitre figure, gift tier, date, task count and price is the user's, and a missing figure refuses instead of guessing (no customary ratio, table or gift assumed). Arithmetic on the user's figures only — whether a budget, table plan, drink amount or gift is proper, customary or fairly priced is not judged. Units are named in the field (percents are percent points, mlPerGuest millilitres); dates are both user-given YYYY-MM-DD, the system date is never read. op=budget totalBudget + at least one of venuePercent/cateringPercent/photoPercent/attirePercent/otherPercent (user-given, sum at most 100) -> amount per category, allocated and remainder. op=seating guests+seatsPerTable (user-given, required) (+pricePerTable) -> tables (ceiling), capacity and spare seats, last-table guests, utilization percent, price. op=drinks guests+mlPerGuest (user-given, required) (+bottleMl, +pricePerBottle needs bottleMl) -> total millilitres and litres, bottles (ceiling), spare millilitres, price. op=gifts at least one giftCountN+giftAmountN pair, N=1..3 (user-given tiers) -> subtotal per tier, total people, total amount and average per giver. op=countdown weddingDate+todayDate (user-given YYYY-MM-DD, required) (+tasksTotal+tasksDone together, +hoursPerTask needs tasks) -> days and weeks until, tasks remaining, done percent, tasks per day/week and remaining hours. op=perguest totalCost+guests (user-given, required) (+giftTotal) -> per-guest cost, and with gifts net cost, net per guest and gift coverage percent. Missing op inferred only from an unambiguous field set. Dining bills bill_calc, moving loads moving_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC161).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "budget 预算分配， seating 桌数座位， drinks 酒水量， gifts 份子钱汇总， countdown 倒计时任务， perguest 人均成本 (inferred from an unambiguous field set only)",
            totalBudget: "total budget （总预算， user-given) for op=budget",
            venuePercent: "venue percent points （场地百分比， user-given) for op=budget; never built in",
            cateringPercent: "catering percent points （餐饮百分比， user-given) for op=budget; never built in",
            photoPercent: "photo percent points （摄影百分比， user-given) for op=budget; never built in",
            attirePercent: "attire percent points （礼服百分比， user-given) for op=budget; never built in",
            otherPercent: "other percent points （其他百分比， user-given) for op=budget; never built in",
            guests: "number of guests （客人数） for op=seating/drinks/perguest",
            seatsPerTable: "seats at one table （一桌坐几人， user-given) for op=seating; required, never built in",
            pricePerTable: "price per table （每桌价格， user-given) for op=seating",
            mlPerGuest: "millilitres per guest （每人多少毫升， user-given) for op=drinks; required, never built in",
            bottleMl: "millilitres per bottle （一瓶多少毫升， user label) for op=drinks; never built in",
            pricePerBottle: "price per bottle （每瓶价格， user-given) for op=drinks; needs bottleMl",
            giftCount1: "givers in tier 1 （第一档人数） for op=gifts; needs giftAmount1",
            giftAmount1: "gift amount per giver in tier 1 （第一档金额， user-given) for op=gifts; never built in",
            giftCount2: "givers in tier 2 （第二档人数） for op=gifts; needs giftAmount2",
            giftAmount2: "gift amount per giver in tier 2 （第二档金额， user-given) for op=gifts; never built in",
            giftCount3: "givers in tier 3 （第三档人数） for op=gifts; needs giftAmount3",
            giftAmount3: "gift amount per giver in tier 3 （第三档金额， user-given) for op=gifts; never built in",
            weddingDate: "wedding date YYYY-MM-DD （婚礼日期， user-given) for op=countdown; required",
            todayDate: "today's date YYYY-MM-DD （今天日期， user-given, system date never read) for op=countdown; required",
            tasksTotal: "total tasks （任务总数， user-given) for op=countdown; needs tasksDone",
            tasksDone: "tasks done （已做任务数， user-given) for op=countdown; needs tasksTotal",
            hoursPerTask: "hours per task （每项几小时， user-given) for op=countdown; needs tasks",
            totalCost: "total cost （总花费， user-given) for op=perguest",
            giftTotal: "total gift money （份子钱总额， user-given) for op=perguest",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, weddingCalc);
}
