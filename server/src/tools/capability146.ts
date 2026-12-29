// loop146 capability batch: bill_calc — deterministic dining-bill
// arithmetic （聚餐分账 人均分账 按菜分摊 小费计算 服务费
// 账单反推 聚餐预算 现金AA 谁转给谁） — zero new dependencies,
// no credentials/cost/network, read-only (returns text, writes
// no file).
// Gap evidence: the 176-tool catalog splits rent (rent_calc),
// group-order discounts (deal_calc split_order) and bare
// proportions (math_calc), but nothing knows a restaurant bill:
// grep 小费/人均/服务费 in every tool source is zero hits.
// "一桌 400 加 10% 服务费四个人人均多少" / "税 8%、小费 15%
// 按税前还是税后差多少" / "烤鱼三人分、啤酒两人分、沙拉她
// 一个人的，再加服务费各付多少、到分合计还得对上" / "账单
// 200 付了 246，附加费占百分之几、扣掉税还剩多少" / "五人
// 预算 550 含 10% 服务费最多能点多少菜" / "我先垫了 386，
// 四个人 AA 谁该转给我多少" fall back to the model doing
// percent stacking, per-dish shares and cent-conserving
// allocation in its head, where one slip is money argued over
// at the table.
// Rules (stated in results): NO country/restaurant tax, service
// or tip rule is built in — every rate is given by the user,
// never defaulted to a customary figure or looked up; an extra
// the user did not mention is charged at 0 and said so, which
// is absence, not a built-in rate. Whether service/tip is
// figured on the pre-tax or post-tax amount is the house's
// rule: when tax and service/tip are both present the caller
// must state serviceBase/tipBase (pre_tax/post_tax) or it
// refuses instead of guessing. An implied extra cannot be
// split into service vs tip from totals alone and the result
// says so. Cash settlement requires payments summing exactly
// to the total (change is deducted by the caller first, never
// assigned by guess). Shares allocate to whole cents by
// largest remainder so rounded parts sum exactly to the
// rounded total. Unknown/credential-shaped/unrelated fields
// refuse by name (credential check via the D85 toolSpecGuard
// core, which reads the credential-field leaf), credential
// values never echoed, parameter errors never echo the raw
// string, names echo only in safe shape. Arithmetic only — no
// advice on how much to tip.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolShortLabel, toolCurrencyLabel, toolMoneyText, toolAllocateCents as allocateCents, toolTotalField, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt146(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef146 { zh: string; fields: string[] }
const EXTRA146 = ["taxPercent", "servicePercent", "tipPercent", "serviceBase", "tipBase"];
const OPS146: Record<string, OpDef146> = {
  split: { zh: "人均分账", fields: ["subtotal", "people", ...EXTRA146, "roundUpTo", "currency"] },
  items: { zh: "按菜分摊", fields: ["items", ...EXTRA146, "currency"] },
  tip: { zh: "小费计算", fields: ["billAmount", "tipPercent", "tipAmount", "totalWithTip", "people", "currency"] },
  implied: { zh: "账单反推", fields: ["subtotal", "totalPaid", "taxPercent", "currency"] },
  budget: { zh: "聚餐预算", fields: ["budgetTotal", "perPersonBudget", "people", ...EXTRA146, "currency"] },
  cash: { zh: "现金AA结算", fields: ["total", "people", "payments", "currency"] },
};
const OP_ALIAS146: Record<string, string> = {
  split: "split", split_bill: "split", "人均分账": "split", "AA分账": "split", "人均": "split", "分账": "split",
  items: "items", by_dish: "items", "按菜分摊": "items", "按菜分": "items", "各付各的": "items",
  tip: "tip", gratuity: "tip", "小费计算": "tip", "小费": "tip", "给多少小费": "tip",
  implied: "implied", reverse: "implied", "账单反推": "implied", "附加费多少": "implied", "反推附加费": "implied",
  budget: "budget", "聚餐预算": "budget", "预算反推": "budget", "最多点多少": "budget",
  cash: "cash", settle: "cash", "现金AA结算": "cash", "谁转给谁": "cash", "垫付结算": "cash",
};

const SPEC146: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  subtotal: ["subtotal", "菜品小计", "账单小计"],
  people: ["people", "人数", "参与人"],
  taxPercent: ["taxPercent", "税率", "税费百分比"],
  servicePercent: ["servicePercent", "服务费率", "服务费百分比"],
  tipPercent: ["tipPercent", "小费率", "小费百分比"],
  serviceBase: ["serviceBase", "服务费基数"],
  tipBase: ["tipBase", "小费基数"],
  roundUpTo: ["roundUpTo", "凑整单位", "向上取整到"],
  items: ["items", "菜品清单", "点菜单"],
  billAmount: ["billAmount", "账单金额", "小费前金额"],
  tipAmount: ["tipAmount", "小费金额"],
  totalWithTip: ["totalWithTip", "含小费总额"],
  totalPaid: ["totalPaid", "实付总额", "账单总额"],
  budgetTotal: ["budgetTotal", "总预算"],
  perPersonBudget: ["perPersonBudget", "人均预算"],
  total: ["total", "应付总额", "总额"],
  payments: ["payments", "付款记录", "已付清单"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability146Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const billCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC146, "bill_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC146, name, "bill_calc", "json");
    const present = Object.keys(SPEC146).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS146[key] ?? OP_ALIAS146[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS146).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (rent shares are rent_calc, shopping discounts are deal_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("payments") && subset(OPS146.cash!.fields)) op = "cash";
      else if (has("items") && subset(OPS146.items!.fields)) op = "items";
      else if (has("budgetTotal", "perPersonBudget") && subset(OPS146.budget!.fields)) op = "budget";
      else if (has("totalPaid") && subset(OPS146.implied!.fields)) op = "implied";
      else if (has("billAmount", "tipAmount", "totalWithTip") && subset(OPS146.tip!.fields)) op = "tip";
      else if (has("subtotal", "roundUpTo") && subset(OPS146.split!.fields)) op = "split";
      if (!op)
        bad(`bill_calc needs op （类型，如 人均分账/按菜分摊/小费计算/账单反推/聚餐预算/现金AA结算） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS146[op!]!.zh}）`;
    }
    const def = OPS146[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt146(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };
    const moneyOf = (name: string, zh: string): number => ranged(name, zh, 0, 100000000, true);
    /* D104: totalOf 本体收口 types toolTotalField（基数封顶、
       不走 toolPlainNum 的 1e9 帽），一行绑定、调用点零改。 */
    const totalOf = (name: string, zh: string, max: number, exclusiveMin = false): number =>
      toolTotalField(field, op, def.zh, name, zh, max, exclusiveMin);
    const nameOf = (v: unknown, where: string): string => toolShortLabel(v, where);

    /* extras: every rate is the user's; an unmentioned extra is
       charged at 0 and said so. Service/tip base (pre-tax vs
       post-tax) must be stated when tax and that extra are both
       present — the house rule is not guessed. */
    interface Extras { taxPercent: number; servicePercent: number; tipPercent: number;
      serviceBase?: string; tipBase?: string; multiplier: number;
      tax: number; service: number; tip: number; total: number; note: string }
    const baseOf = (name: string, zh: string): string | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const key = typeof v === "string" ? v.trim() : "";
      const map: Record<string, string> = {
        pre_tax: "pre_tax", "pre-tax": "pre_tax", pretax: "pre_tax", "税前": "pre_tax", "按税前": "pre_tax",
        post_tax: "post_tax", "post-tax": "post_tax", posttax: "post_tax", "税后": "post_tax", "按税后": "post_tax", "含税": "post_tax",
      };
      const r = map[key] ?? map[key.toLowerCase()];
      if (!r)
        bad(`${name} (${zh}) must be pre_tax （税前） or post_tax （税后）, got ${safeEcho(v)}; nothing was done`);
      return r;
    };
    const extrasOf = (subtotal: number): Extras => {
      const taxPercent = optRanged("taxPercent", "税率", 0, 100) ?? 0;
      const servicePercent = optRanged("servicePercent", "服务费率", 0, 100) ?? 0;
      const tipPercent = optRanged("tipPercent", "小费率", 0, 1000) ?? 0;
      const serviceBase = baseOf("serviceBase", "服务费基数");
      const tipBase = baseOf("tipBase", "小费基数");
      if (servicePercent > 0 && taxPercent > 0 && serviceBase === undefined)
        bad(`servicePercent （服务费率） with taxPercent （税率） needs serviceBase （服务费基数） pre_tax （税前） or post_tax （税后） — which amount the service charge is figured on is the house's rule and is not guessed; nothing was done`);
      if (tipPercent > 0 && taxPercent > 0 && tipBase === undefined)
        bad(`tipPercent （小费率） with taxPercent （税率） needs tipBase （小费基数） pre_tax （税前） or post_tax （税后） — whether the tip is figured before or after tax is not guessed; nothing was done`);
      if (servicePercent === 0 && serviceBase !== undefined)
        bad(`serviceBase （服务费基数） only applies with a servicePercent （服务费率） above 0; remove serviceBase or give the rate; nothing was done`);
      if (tipPercent === 0 && tipBase !== undefined)
        bad(`tipBase （小费基数） only applies with a tipPercent （小费率） above 0; remove tipBase or give the rate; nothing was done`);
      const taxFactor = 1 + taxPercent / 100;
      const serviceFactor = serviceBase === "post_tax" ? taxFactor : 1;
      const tipFactor = tipBase === "post_tax" ? taxFactor : 1;
      const multiplier = 1 + taxPercent / 100
        + servicePercent / 100 * serviceFactor
        + tipPercent / 100 * tipFactor;
      const tax = subtotal * taxPercent / 100;
      const service = subtotal * serviceFactor * servicePercent / 100;
      const tip = subtotal * tipFactor * tipPercent / 100;
      const parts: string[] = [];
      if (field("taxPercent") !== undefined) parts.push(`税 ${fmt146(taxPercent)}%`);
      if (field("servicePercent") !== undefined)
        parts.push(`服务费 ${fmt146(servicePercent)}%${serviceBase ? `（按${serviceBase === "post_tax" ? "税后" : "税前"}）` : ""}`);
      if (field("tipPercent") !== undefined)
        parts.push(`小费 ${fmt146(tipPercent)}%${tipBase ? `（按${tipBase === "post_tax" ? "税后" : "税前"}）` : ""}`);
      const absent = ["taxPercent", "servicePercent", "tipPercent"]
        .filter((nm) => field(nm) === undefined)
        .map((nm) => ({ taxPercent: "税", servicePercent: "服务费", tipPercent: "小费" }[nm]));
      const note = (parts.length ? `附加费按你给的 ${parts.join("、")}` : "未给任何附加费率")
        + (absent.length ? `；${absent.join("/")}未给、按 0 计（不是内置费率，是你没给这项）` : "");
      return { taxPercent, servicePercent, tipPercent,
        ...(serviceBase ? { serviceBase } : {}), ...(tipBase ? { tipBase } : {}),
        multiplier, tax, service, tip, total: subtotal * multiplier, note };
    };
    const extrasDetails = (ex: Extras): Record<string, unknown> => ({
      taxPercent: ex.taxPercent, servicePercent: ex.servicePercent, tipPercent: ex.tipPercent,
      ...(ex.serviceBase ? { serviceBase: ex.serviceBase } : {}),
      ...(ex.tipBase ? { tipBase: ex.tipBase } : {}),
      tax: ex.tax, service: ex.service, tip: ex.tip, multiplier: ex.multiplier,
    });

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "split": {
        const subtotal = moneyOf("subtotal", "菜品小计");
        const people = intOf("people", "人数", 1, 1000);
        const ex = extrasOf(subtotal);
        const perExact = ex.total / people;
        const shares = allocateCents(ex.total, Array(people).fill(1));
        const sharesSum = shares.reduce((s, v) => s + v, 0);
        const roundUpTo = optRanged("roundUpTo", "凑整单位", 0, 10000, true);
        Object.assign(details, { subtotal, people, ...extrasDetails(ex),
          total: ex.total, perPersonExact: perExact, sharesRounded: shares,
          sharesSum, ...(cur ? { currency: cur } : {}) });
        lines.push(`菜品小计 ${toolMoneyText(subtotal, cur)}，${ex.note}`);
        lines.push(`含附加费总额 ${toolMoneyText(ex.total, cur)}（税 ${toolMoneyText(ex.tax, cur)}、服务费 ${toolMoneyText(ex.service, cur)}、小费 ${toolMoneyText(ex.tip, cur)}），${people} 人人均 ${toolMoneyText(perExact, cur)}`);
        if (people > 1 && shares.some((v) => v !== shares[0]))
          lines.push(`（分配到分：${shares.map((v) => toolMoneyText(v, cur)).join(" / ")}，合计 ${toolMoneyText(sharesSum, cur)} 与总额取整一致，相差至多 1 分）`);
        if (roundUpTo !== undefined) {
          const perRounded = Math.ceil(perExact / roundUpTo - 1e-9) * roundUpTo;
          const collected = perRounded * people;
          const extra = collected - ex.total;
          Object.assign(details, { roundUpTo, perPersonRounded: perRounded,
            collected, extraCollected: extra });
          lines.push(`每人向上凑整到 ${toolMoneyText(roundUpTo, cur)} 的倍数：每人付 ${toolMoneyText(perRounded, cur)}，共收 ${toolMoneyText(collected, cur)}，比账单多 ${toolMoneyText(extra, cur)}（多出部分归谁由你们定，这里不分配）`);
        }
        break;
      }
      case "items": {
        const iv = field("items");
        if (!Array.isArray(iv) || iv.length < 1 || iv.length > 200)
          bad(`op=items （按菜分摊） needs items like [["烤鱼",120,["小明","小红","阿强"]],["沙拉",45,["小红"]]] （菜名，价格，分摊人名单） with at least 1 row, got ${showVal(iv)}; nothing was done`);
        const order: string[] = [];
        const food = new Map<string, number>();
        let subtotal = 0;
        for (const [i, rawRow] of (iv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== "string"
            || !Array.isArray(row[2]) || row[2].length < 1 || row[2].length > 100)
            bad(`items row ${i + 1} must be [菜名，价格，[分摊人,...]] with at least 1 sharer; nothing was done`);
          nameOf(row[0], `items row ${i + 1} 菜名`);
          const price = numIn(row[1], `items row ${i + 1} 价格`, 0, 100000000);
          const sharers = (row[2] as unknown[]).map((nm, j) =>
            nameOf(nm, `items row ${i + 1} sharer ${j + 1}`));
          if (new Set(sharers).size !== sharers.length)
            bad(`items row ${i + 1} lists a sharer twice — each sharer counts once per dish; nothing was done`);
          subtotal += price;
          for (const nm of sharers) {
            if (!food.has(nm)) { food.set(nm, 0); order.push(nm); }
            food.set(nm, food.get(nm)! + price / sharers.length);
          }
        }
        if (subtotal <= 0)
          bad(`items prices sum to ${fmt146(subtotal)} — the dishes must add up above 0 to split a bill; nothing was done`);
        const ex = extrasOf(subtotal);
        const weights = order.map((nm) => food.get(nm)!);
        const shares = allocateCents(ex.total, weights);
        const sharesSum = shares.reduce((s, v) => s + v, 0);
        Object.assign(details, { dishCount: (iv as unknown[]).length,
          people: order, subtotal, ...extrasDetails(ex), total: ex.total,
          foodSubtotals: weights,
          sharesExact: weights.map((w) => w * ex.multiplier),
          sharesRounded: shares, sharesSum,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`共 ${(iv as unknown[]).length} 道菜、${order.length} 人，菜品小计 ${toolMoneyText(subtotal, cur)}，${ex.note}，含附加费总额 ${toolMoneyText(ex.total, cur)}（附加费按各人菜品小计比例分）`);
        lines.push(order.map((nm, i) =>
          `${safeEcho(nm)} 菜品 ${toolMoneyText(weights[i]!, cur)} 应付 ${toolMoneyText(shares[i]!, cur)}`).join("；"));
        lines.push(`（已按最大余数法分配到分，各人取整后合计 ${toolMoneyText(sharesSum, cur)}，与总额取整一致，不多不少）`);
        break;
      }
      case "tip": {
        const bill = moneyOf("billAmount", "账单金额");
        const forms = ["tipPercent", "tipAmount", "totalWithTip"]
          .filter((nm) => field(nm) !== undefined);
        if (forms.length !== 1)
          bad(`op=tip （小费计算） needs exactly one of tipPercent （小费率）, tipAmount （小费金额） or totalWithTip （含小费总额） — no customary tip rate is built in; nothing was done`);
        let tip: number;
        if (forms[0] === "tipPercent")
          tip = bill * ranged("tipPercent", "小费率", 0, 1000) / 100;
        else if (forms[0] === "tipAmount")
          tip = totalOf("tipAmount", "小费金额", Math.max(100000000, bill * 10)); /* loop147: tipPercent form reaches bill x 1000% */
        else {
          const totalWithTip = totalOf("totalWithTip", "含小费总额", Math.max(100000000, bill * 11)); /* loop147 */
          if (totalWithTip < bill)
            bad(`totalWithTip （含小费总额） ${fmt146(totalWithTip)} is below billAmount （账单金额） ${fmt146(bill)} — that is a discount, not a tip (shopping discounts are deal_calc); nothing was done`);
          tip = totalWithTip - bill;
        }
        const total = bill + tip;
        const people = optInt("people", "人数", 1, 1000);
        Object.assign(details, { billAmount: bill, tip, total,
          tipPercent: tip / bill * 100,
          ...(people !== undefined ? { people, perPersonExact: total / people,
            sharesRounded: allocateCents(total, Array(people).fill(1)) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`账单 ${toolMoneyText(bill, cur)}，小费 ${toolMoneyText(tip, cur)}（占账单 ${fmt146(tip / bill * 100)}%），含小费共付 ${toolMoneyText(total, cur)}`);
        if (people !== undefined)
          lines.push(`${people} 人分摊人均 ${toolMoneyText(total / people, cur)}（含各自那份小费）`);
        break;
      }
      case "implied": {
        const subtotal = moneyOf("subtotal", "菜品小计");
        const totalPaid = ranged("totalPaid", "实付总额", 0, 100000000);
        const extra = totalPaid - subtotal;
        if (extra < 0)
          bad(`totalPaid （实付总额） ${fmt146(totalPaid)} is below subtotal （菜品小计） ${fmt146(subtotal)} — the difference is a discount, not an extra charge (shopping discounts are deal_calc); nothing was done`);
        const taxPercent = optRanged("taxPercent", "税率", 0, 100);
        Object.assign(details, { subtotal, totalPaid, extra,
          extraPercentOfSubtotal: extra / subtotal * 100,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`菜品小计 ${toolMoneyText(subtotal, cur)}、实付 ${toolMoneyText(totalPaid, cur)}，附加费共 ${toolMoneyText(extra, cur)}，占小计 ${fmt146(extra / subtotal * 100)}%`);
        if (taxPercent !== undefined) {
          const tax = subtotal * taxPercent / 100;
          const remaining = extra - tax;
          if (remaining < -1e-9)
            bad(`taxPercent （税率） ${fmt146(taxPercent)}% alone is ${toolMoneyText(tax, cur)}, above the whole extra ${toolMoneyText(extra, cur)} — the figures do not add up (a discount may be mixed in); nothing was done`);
          Object.assign(details, { taxPercent, tax, remainingExtra: remaining,
            remainingPercentOfSubtotal: remaining / subtotal * 100,
            remainingPercentOfPostTax: remaining / (subtotal + tax) * 100 });
          lines.push(`其中税 ${fmt146(taxPercent)}% 是 ${toolMoneyText(tax, cur)}，剩下 ${toolMoneyText(remaining, cur)}（占小计 ${fmt146(remaining / subtotal * 100)}%、占税后金额 ${fmt146(remaining / (subtotal + tax) * 100)}%）`);
        }
        lines.push("（只凭小计与实付两个总数，剩下的附加费分不开是服务费还是小费，这里不猜拆分；要拆请给其中一项的费率或金额）");
        break;
      }
      case "budget": {
        const people = intOf("people", "人数", 1, 1000);
        const forms = ["budgetTotal", "perPersonBudget"]
          .filter((nm) => field(nm) !== undefined);
        if (forms.length !== 1)
          bad(`op=budget （聚餐预算） needs exactly one of budgetTotal （总预算） or perPersonBudget （人均预算）; nothing was done`);
        const budgetTotal = forms[0] === "budgetTotal"
          ? totalOf("budgetTotal", "总预算", 100000000 * people, true) /* loop147: per-person form reaches 1e8 x people */
          : moneyOf("perPersonBudget", "人均预算") * people;
        /* multiplier only: run extras on a unit subtotal */
        const ex = extrasOf(1);
        const maxSubtotal = budgetTotal / ex.multiplier;
        Object.assign(details, { budgetTotal, people,
          perPersonBudget: budgetTotal / people,
          taxPercent: ex.taxPercent, servicePercent: ex.servicePercent,
          tipPercent: ex.tipPercent,
          ...(ex.serviceBase ? { serviceBase: ex.serviceBase } : {}),
          ...(ex.tipBase ? { tipBase: ex.tipBase } : {}),
          multiplier: ex.multiplier, maxSubtotal,
          maxSubtotalPerPerson: maxSubtotal / people,
          extrasAtMax: budgetTotal - maxSubtotal,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`${people} 人总预算 ${toolMoneyText(budgetTotal, cur)}（人均 ${toolMoneyText(budgetTotal / people, cur)}），${ex.note}`);
        lines.push(`菜品小计最多点到 ${toolMoneyText(maxSubtotal, cur)}（人均菜品 ${toolMoneyText(maxSubtotal / people, cur)}），附加费约 ${toolMoneyText(budgetTotal - maxSubtotal, cur)}，含附加费正好 ${toolMoneyText(budgetTotal, cur)}`);
        break;
      }
      case "cash": {
        const total = moneyOf("total", "应付总额");
        const pv = field("people");
        if (!Array.isArray(pv) || pv.length < 2 || pv.length > 100)
          bad(`op=cash （现金AA结算） needs people as a name list like ["小明","小红","阿强"] with at least 2 names, got ${showVal(pv)}; nothing was done`);
        const people = (pv as unknown[]).map((nm, i) => nameOf(nm, `people ${i + 1}`));
        if (new Set(people).size !== people.length)
          bad(`people lists a name twice — same-name people need distinct labels (e.g. 小明a/小明b) so transfers land on the right person; nothing was done`);
        const payv = field("payments");
        if (!Array.isArray(payv) || payv.length < 1 || payv.length > 200)
          bad(`op=cash （现金AA结算） needs payments like [["小明",386]] （姓名，已付金额） with at least 1 row, got ${showVal(payv)}; nothing was done`);
        const paid = new Map<string, number>(people.map((nm) => [nm, 0]));
        for (const [i, rawRow] of (payv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string")
            bad(`payments row ${i + 1} must be [姓名，已付金额]; nothing was done`);
          const nm = nameOf(row[0], `payments row ${i + 1} 姓名`);
          if (!paid.has(nm))
            bad(`payments row ${i + 1} names ${safeEcho(nm)}, who is not in people — add them to people or fix the name; nothing was done`);
          paid.set(nm, paid.get(nm)! + numIn(row[1], `payments row ${i + 1} 已付金额`, 0, 100000000));
        }
        const paidSum = [...paid.values()].reduce((s, v) => s + v, 0);
        if (Math.round(paidSum * 100) !== Math.round(total * 100))
          bad(`payments sum to ${fmt146(paidSum)} but total （应付总额） is ${fmt146(total)} — a difference of ${fmt146(Math.abs(paidSum - total))}; deduct any change first and give payments that sum exactly to the total, the difference is not assigned by guess; nothing was done`);
        const shares = allocateCents(total, Array(people.length).fill(1));
        const balances = people.map((nm, i) =>
          Math.round(paid.get(nm)! * 100) - Math.round(shares[i]! * 100));
        const debtors = people.map((nm, i) => ({ nm, cents: -balances[i]! }))
          .filter((d) => d.cents > 0).sort((x, y) => y.cents - x.cents);
        const creditors = people.map((nm, i) => ({ nm, cents: balances[i]! }))
          .filter((c) => c.cents > 0).sort((x, y) => y.cents - x.cents);
        const transfers: [string, string, number][] = [];
        let di = 0, ci = 0;
        while (di < debtors.length && ci < creditors.length) {
          const amt = Math.min(debtors[di]!.cents, creditors[ci]!.cents);
          transfers.push([debtors[di]!.nm, creditors[ci]!.nm, amt / 100]);
          debtors[di]!.cents -= amt;
          creditors[ci]!.cents -= amt;
          if (debtors[di]!.cents === 0) di++;
          if (creditors[ci]!.cents === 0) ci++;
        }
        Object.assign(details, { total, people,
          paidEach: people.map((nm) => paid.get(nm)!),
          sharesRounded: shares,
          balances: balances.map((c) => c / 100),
          transfers, transferCount: transfers.length,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`总额 ${toolMoneyText(total, cur)}，${people.length} 人 AA 每人应付 ${shares.map((v) => toolMoneyText(v, cur)).join(" / ")}（分配到分、合计与总额取整一致）`);
        lines.push(people.map((nm, i) =>
          `${safeEcho(nm)} 已付 ${toolMoneyText(paid.get(nm)!, cur)}${balances[i]! > 0 ? `、多垫 ${toolMoneyText(balances[i]! / 100, cur)}` : balances[i]! < 0 ? `、还差 ${toolMoneyText(-balances[i]! / 100, cur)}` : "、正好付清"}`).join("；"));
        lines.push(transfers.length
          ? `结算转账（${transfers.length} 笔）：${transfers.map(([f, t, amt]) => `${safeEcho(f)} → ${safeEcho(t)} ${toolMoneyText(amt, cur)}`).join("；")}`
          : "不用转账，每人正好付清");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（税率/服务费率/小费率与按税前还是税后一律由你给，不内置任何国家或餐厅的税费小费制度、不查价；"
      + "只算数，不建议给多少小费；房租分摊是 rent_calc、购物优惠分摊是 deal_calc、裸比例是 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "bill_calc",
    description: "Deterministic dining-bill maths — never split a restaurant bill, stack tax/service/tip percents or work out who transfers whom in your head （聚餐分账 人均分账 按菜分摊 小费计算 服务费 账单反推 聚餐预算 现金AA 谁转给谁）. No country or restaurant tax/service/tip rule built in: every rate is the user's, never a customary default; an extra not mentioned is charged at 0 and said so. When tax and service/tip are both present, serviceBase/tipBase (pre_tax 税前 / post_tax 税后） must be stated or it refuses. op=split subtotal + people (+taxPercent/servicePercent/tipPercent, +roundUpTo) -> total with extras, per-person amount allocated to whole cents, optional round-up per person with amount over-collected. op=items items [[dish,price,[sharers...]],...] (+extra percents) -> each person's food subtotal (dish split equally among its sharers), extras in proportion, shares allocated to whole cents summing exactly to the total. op=tip billAmount + exactly one of tipPercent/tipAmount/totalWithTip (+people) -> tip, total, tip percent. op=implied subtotal + totalPaid (+taxPercent) -> extra charge and its percent; service vs tip cannot be separated from totals alone and that is said, not guessed. op=budget budgetTotal xor perPersonBudget + people (+extra percents) -> maximum dish subtotal that fits. op=cash total + people [names] + payments [[name,paid],...] summing exactly to the total -> equal shares to the cent, balances, and the settlement transfers (who pays whom). Missing op inferred only from an unambiguous field set. Rent shares rent_calc, shopping deal splits deal_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC146).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "split 人均分账， items 按菜分摊， tip 小费计算， implied 账单反推， budget 聚餐预算， cash 现金AA结算 (inferred from an unambiguous field set only)",
            subtotal: "dish subtotal before extras （菜品小计）",
            people: "headcount for split/tip/budget （人数）; name list for op=cash （参与人）",
            taxPercent: "tax rate percent given by the user （税率）; absent = not charged, stated in result",
            servicePercent: "service charge rate percent given by the user （服务费率）; absent = not charged, stated in result",
            tipPercent: "tip rate percent given by the user （小费率）; absent = not charged in split/items/budget, stated in result",
            serviceBase: "pre_tax or post_tax — required when tax and service charge are both present （服务费基数）",
            tipBase: "pre_tax or post_tax — required when tax and tip are both present （小费基数）",
            roundUpTo: "round each person's share up to a multiple of this, e.g. 1/5/10 （凑整单位）",
            items: "rows [[dish,price,[sharer names]],...] （菜品清单）",
            billAmount: "bill amount before tip for op=tip （账单金额）",
            tipAmount: "tip amount （小费金额）; exactly one of tipPercent/tipAmount/totalWithTip",
            totalWithTip: "total including tip （含小费总额）; exactly one of tipPercent/tipAmount/totalWithTip",
            totalPaid: "amount actually paid for op=implied （实付总额）",
            budgetTotal: "whole-table budget including extras （总预算）; xor perPersonBudget",
            perPersonBudget: "budget per person including extras （人均预算）; xor budgetTotal",
            total: "bill total to settle for op=cash （应付总额）",
            payments: "rows [[name,amount already paid],...], must sum exactly to total （付款记录）",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, billCalc);
}
