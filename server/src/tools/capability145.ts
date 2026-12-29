// loop145 capability batch: deal_calc — deterministic shopping
// deal arithmetic （折扣计算 满减凑单 优惠券计算 单价对比
// 买赠计算 拼单分摊） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no
// file).
// Gap evidence: the 175-tool catalog does loans/compound money
// (finance_calc), bare percent and proportion split (math_calc),
// renovation quantities (home_calc), parcels (shipping_calc) and
// rent shares (rent_calc), but nothing knows a checkout: grep
// 折扣/满减/优惠券/凑单/拼单/买赠 in every tool source is zero
// hits. "原价 299 打八折到手多少、省多少" / "购物车 268，满
// 300 减 50，凑一件 45 的到底省还是多花" / "满 200 的 30 元
// 券，我这 186 能不能用、还差多少" / "500 克 39.9 和 1 千克
// 69.9 哪个单价低、低百分之几" / "买二送一单价 25 要 7 个付
// 几个的钱" / "拼单三人原价 120/80/50，整单优惠 50 后各付
// 多少、到分合计还得对上" fall back to the model doing percent,
// threshold-gap, per-unit and cent-conserving allocation in its
// head, where one slip is money argued over at checkout.
// Rules (stated in results): NO shop/platform promotion rule is
// built in — thresholds, reductions, coupon minimums, whether a
// threshold deal repeats （可叠加/每满）, the unit being compared
// and every price are always given by the user, never defaulted
// or looked up; a missing figure refuses instead of assuming
// one. "八折" is never guessed from a bare number: the caller
// says discountPercent (20 = 减 20%) or payPercent (80 = 实付
// 80%) or finalPrice, exactly one. A cart already past twice a
// threshold with repeatable unstated refuses (stacking is not
// guessed). Split-order shares allocate to whole cents by
// largest remainder so rounded parts sum exactly to the rounded
// payable. Unknown/credential-shaped/unrelated fields refuse by
// name (credential check via the D85 toolSpecGuard core, which
// reads the credential-field leaf), credential values never
// echoed, parameter errors never echo the raw string, names echo
// only in safe shape. Arithmetic only — no advice on whether a
// deal is worth taking beyond the numbers themselves.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolBoolChecked, toolShortLabel, toolCurrencyLabel, toolMoneyText, toolAllocateCents as allocateCents, toolTotalField, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt145(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef145 { zh: string; fields: string[] }
const OPS145: Record<string, OpDef145> = {
  discount: { zh: "折扣计算", fields: ["price", "quantity", "discountPercent", "payPercent", "finalPrice", "currency"] },
  threshold: { zh: "满减凑单", fields: ["cartTotal", "threshold", "reduction", "addOnPrice", "repeatable", "currency"] },
  coupon: { zh: "优惠券计算", fields: ["subtotal", "couponAmount", "minimumSpend", "shippingFee", "currency"] },
  unit_price: { zh: "单价对比", fields: ["options", "unitLabel", "needQuantity", "currency"] },
  bundle: { zh: "买赠计算", fields: ["unitPrice", "buyQuantity", "getQuantity", "wantedQuantity", "currency"] },
  split_order: { zh: "拼单分摊", fields: ["items", "totalDiscount", "finalPayable", "currency"] },
};
const OP_ALIAS145: Record<string, string> = {
  discount: "discount", percent_off: "discount", "折扣计算": "discount", "打折": "discount", "到手价": "discount",
  threshold: "threshold", spend_and_save: "threshold", "满减凑单": "threshold", "满减": "threshold", "凑单": "threshold",
  coupon: "coupon", voucher: "coupon", "优惠券计算": "coupon", "优惠券": "coupon", "用券": "coupon",
  unit_price: "unit_price", per_unit: "unit_price", "单价对比": "unit_price", "哪个划算": "unit_price", "比单价": "unit_price",
  bundle: "bundle", buy_get: "bundle", "买赠计算": "bundle", "买二送一": "bundle", "买赠": "bundle",
  split_order: "split_order", group_order: "split_order", "拼单分摊": "split_order", "拼单": "split_order", "分摊优惠": "split_order",
};

const SPEC145: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  price: ["price", "原价", "单件原价"],
  quantity: ["quantity", "数量", "件数"],
  discountPercent: ["discountPercent", "减免百分比", "折扣百分比"],
  payPercent: ["payPercent", "实付百分比", "折后百分比"],
  finalPrice: ["finalPrice", "到手价", "折后总价"],
  cartTotal: ["cartTotal", "购物车总额", "当前总额"],
  threshold: ["threshold", "满减门槛", "满额"],
  reduction: ["reduction", "满减金额", "减免金额"],
  addOnPrice: ["addOnPrice", "凑单商品价", "凑单价"],
  repeatable: ["repeatable", "可叠加", "每满"],
  subtotal: ["subtotal", "商品小计", "优惠前小计"],
  couponAmount: ["couponAmount", "券面额", "优惠券金额"],
  minimumSpend: ["minimumSpend", "使用门槛", "满额门槛"],
  shippingFee: ["shippingFee", "运费", "配送费"],
  options: ["options", "选项清单", "对比清单"],
  unitLabel: ["unitLabel", "单位", "计量单位"],
  needQuantity: ["needQuantity", "需要数量", "需求量"],
  unitPrice: ["unitPrice", "单价"],
  buyQuantity: ["buyQuantity", "买几", "购买件数"],
  getQuantity: ["getQuantity", "送几", "赠送件数"],
  wantedQuantity: ["wantedQuantity", "想要件数", "总件数"],
  items: ["items", "拼单清单", "商品清单"],
  totalDiscount: ["totalDiscount", "整单优惠", "总优惠"],
  finalPayable: ["finalPayable", "整单实付", "实付总额"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability145Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const dealCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC145, "deal_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC145, name, "deal_calc", "json");
    const present = Object.keys(SPEC145).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS145[key] ?? OP_ALIAS145[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS145).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (loans are finance_calc, bare percent is math_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("options") && subset(OPS145.unit_price!.fields)) op = "unit_price";
      else if (has("items") && subset(OPS145.split_order!.fields)) op = "split_order";
      else if (has("buyQuantity", "getQuantity", "wantedQuantity") && subset(OPS145.bundle!.fields)) op = "bundle";
      else if (has("couponAmount", "minimumSpend") && subset(OPS145.coupon!.fields)) op = "coupon";
      else if (has("cartTotal", "threshold", "reduction", "addOnPrice", "repeatable") && subset(OPS145.threshold!.fields)) op = "threshold";
      else if (has("discountPercent", "payPercent", "finalPrice") && subset(OPS145.discount!.fields)) op = "discount";
      if (!op)
        bad(`deal_calc needs op （类型，如 折扣计算/满减凑单/优惠券计算/单价对比/买赠计算/拼单分摊） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS145[op!]!.zh}）`;
    }
    const def = OPS145[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster, D81
       bool); errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt145(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };
    const boolOf = (name: string, zh: string): boolean | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const r = toolBoolChecked(v, { numeric: false, trueWords: ["true", "yes", "是", "可叠加", "每满"], falseWords: ["false", "no", "否", "不可叠加", "只减一次"] });
      if (r.error) return bad(`${name} (${zh}) must be true or false, got ${showVal(v)}; nothing was done`);
      return r.value;
    };
    const moneyOf = (name: string, zh: string): number => ranged(name, zh, 0, 100000000, true);
    /* D104: totalOf 本体收口 types toolTotalField（基数封顶、
       不走 toolPlainNum 的 1e9 帽），一行绑定、调用点零改。 */
    const totalOf = (name: string, zh: string, max: number): number =>
      toolTotalField(field, op, def.zh, name, zh, max);
    const optMoney = (name: string, zh: string): number | undefined =>
      optRanged(name, zh, 0, 100000000);

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "discount": {
        const price = moneyOf("price", "原价");
        const quantity = optInt("quantity", "数量", 1, 1000000) ?? 1;
        const forms = ["discountPercent", "payPercent", "finalPrice"]
          .filter((nm) => field(nm) !== undefined);
        if (forms.length !== 1)
          bad(`op=discount （折扣计算） needs exactly one of discountPercent （减免百分比，20 = 减 20%）, payPercent （实付百分比，80 = 八折实付 80%） or finalPrice （到手价） — a bare "几折" number is not guessed; nothing was done`);
        const original = price * quantity;
        let payable: number;
        if (forms[0] === "discountPercent")
          payable = original * (1 - ranged("discountPercent", "减免百分比", 0, 100) / 100);
        else if (forms[0] === "payPercent")
          payable = original * ranged("payPercent", "实付百分比", 0, 100) / 100;
        else {
          /* loop146: finalPrice is a total — its cap must cover
             price x quantity, or a legit bulk total refused. */
          payable = totalOf("finalPrice", "到手价", Math.max(100000000, original)); /* loop147 */
          if (payable > original)
            bad(`finalPrice （到手价） ${fmt145(payable)} is above the original total ${fmt145(original)} — that is a markup, not a discount (bare percent change is math_calc); nothing was done`);
        }
        const saved = original - payable;
        const payPct = payable / original * 100;
        Object.assign(details, { price, quantity, originalTotal: original,
          payable, saved, payPercent: payPct, discountPercent: 100 - payPct,
          payablePerItem: payable / quantity,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`原价 ${toolMoneyText(price, cur)} x ${quantity} 件，原总价 ${toolMoneyText(original, cur)}`);
        lines.push(`到手 ${toolMoneyText(payable, cur)}（每件 ${toolMoneyText(payable / quantity, cur)}），省 ${toolMoneyText(saved, cur)}，实付 ${fmt145(payPct)}%（减 ${fmt145(100 - payPct)}%）`);
        break;
      }
      case "threshold": {
        const cart = ranged("cartTotal", "购物车总额", 0, 100000000);
        const threshold = moneyOf("threshold", "满减门槛");
        const reduction = moneyOf("reduction", "满减金额");
        if (reduction > threshold)
          bad(`reduction （满减金额） ${fmt145(reduction)} exceeds threshold （满减门槛） ${fmt145(threshold)} — at the threshold the payable would go negative; check the figures; nothing was done`);
        const addOn = optMoney("addOnPrice", "凑单商品价");
        const repeatable = boolOf("repeatable", "可叠加/每满");
        if (cart >= threshold) {
          if (addOn !== undefined)
            bad(`addOnPrice （凑单商品价） only applies below the threshold — the cart ${fmt145(cart)} already meets ${fmt145(threshold)}; remove addOnPrice (a further tier is a new threshold/reduction pair); nothing was done`);
          if (cart >= threshold * 2 && repeatable === undefined)
            bad(`cartTotal ${fmt145(cart)} is at least twice the threshold ${fmt145(threshold)} — give repeatable （可叠加/每满） true or false; whether the reduction stacks is the shop's rule and is not guessed; nothing was done`);
          const times = repeatable ? Math.floor(cart / threshold) : 1;
          const totalReduction = times * reduction;
          const payable = cart - totalReduction;
          Object.assign(details, { cartTotal: cart, threshold, reduction,
            met: true, times, totalReduction, payable,
            effectiveDiscountPercent: cart > 0 ? totalReduction / cart * 100 : 0,
            ...(repeatable !== undefined ? { repeatable,
              gapToNextTier: (times + 1) * threshold - cart } : {}),
            ...(cur ? { currency: cur } : {}) });
          lines.push(`购物车 ${toolMoneyText(cart, cur)} 已满 ${toolMoneyText(threshold, cur)}，减 ${toolMoneyText(totalReduction, cur)}${times > 1 ? `（每满叠加 ${times} 次）` : ""}，实付 ${toolMoneyText(payable, cur)}（相当于减 ${fmt145(totalReduction / cart * 100)}%）`);
          if (repeatable)
            lines.push(`距下一档满 ${toolMoneyText((times + 1) * threshold, cur)} 还差 ${toolMoneyText((times + 1) * threshold - cart, cur)}`);
          break;
        }
        const gap = threshold - cart;
        const base: Record<string, unknown> = { cartTotal: cart, threshold,
          reduction, met: false, gap, payableWithoutAddOn: cart,
          payableAtThreshold: threshold - reduction,
          ...(cur ? { currency: cur } : {}) };
        lines.push(`购物车 ${toolMoneyText(cart, cur)} 未满 ${toolMoneyText(threshold, cur)}，还差 ${toolMoneyText(gap, cur)}；不凑单实付 ${toolMoneyText(cart, cur)}，刚好凑到门槛实付 ${toolMoneyText(threshold - reduction, cur)}（减 ${toolMoneyText(reduction, cur)}）`);
        if (addOn !== undefined) {
          const newTotal = cart + addOn;
          if (newTotal >= threshold) {
            /* loop146: a top-up crossing twice the threshold is
               the same stacking question as a cart already there
               — repeatable true stacks, unstated refuses; the
               old branch silently applied the reduction once. */
            if (newTotal >= threshold * 2 && repeatable === undefined)
              bad(`cartTotal + addOnPrice ${fmt145(newTotal)} is at least twice the threshold ${fmt145(threshold)} — give repeatable （可叠加/每满） true or false; whether the reduction stacks is the shop's rule and is not guessed; nothing was done`);
            const timesAfter = repeatable ? Math.floor(newTotal / threshold) : 1;
            const payableAfter = newTotal - timesAfter * reduction;
            const net = payableAfter - cart;
            Object.assign(base, { addOnPrice: addOn, newTotal,
              payableAfterAddOn: payableAfter, netVsNoAddOn: net,
              ...(repeatable !== undefined ? { repeatable,
                timesAfterAddOn: timesAfter } : {}) });
            lines.push(`凑一件 ${toolMoneyText(addOn, cur)} 后总额 ${toolMoneyText(newTotal, cur)} 达门槛${timesAfter > 1 ? `（每满叠加 ${timesAfter} 次）` : ""}，实付 ${toolMoneyText(payableAfter, cur)}，比不凑单${net > 0 ? `多付 ${toolMoneyText(net, cur)}（凑单商品实际多花这笔）` : net < 0 ? `反而少付 ${toolMoneyText(-net, cur)}` : "实付不变（凑单商品等于白拿）"}`);
          } else {
            Object.assign(base, { addOnPrice: addOn, newTotal,
              stillShortBy: threshold - newTotal });
            lines.push(`凑一件 ${toolMoneyText(addOn, cur)} 后总额 ${toolMoneyText(newTotal, cur)} 仍未满门槛，还差 ${toolMoneyText(threshold - newTotal, cur)}，满减仍不生效`);
          }
        }
        Object.assign(details, base);
        break;
      }
      case "coupon": {
        const subtotal = ranged("subtotal", "商品小计", 0, 100000000);
        const couponAmount = moneyOf("couponAmount", "券面额");
        if (field("minimumSpend") === undefined)
          bad(`op=coupon （优惠券计算） needs minimumSpend （使用门槛） — no coupon threshold is built in (give 0 explicitly for a no-minimum coupon); nothing was done`);
        const minimum = ranged("minimumSpend", "使用门槛", 0, 100000000);
        const shipping = optMoney("shippingFee", "运费") ?? 0;
        const usable = subtotal >= minimum;
        const applied = usable ? Math.min(couponAmount, subtotal) : 0;
        const payable = subtotal - applied + shipping;
        Object.assign(details, { subtotal, couponAmount, minimumSpend: minimum,
          usable, applied, wasted: couponAmount - applied,
          ...(usable ? {} : { gap: minimum - subtotal }),
          ...(field("shippingFee") !== undefined ? { shippingFee: shipping } : {}),
          payable,
          effectiveDiscountPercent: subtotal > 0 ? applied / subtotal * 100 : 0,
          ...(cur ? { currency: cur } : {}) });
        if (usable) {
          lines.push(`商品小计 ${toolMoneyText(subtotal, cur)} 已达门槛 ${toolMoneyText(minimum, cur)}，券抵 ${toolMoneyText(applied, cur)}${couponAmount > subtotal ? `（券面额超出小计 ${toolMoneyText(couponAmount - subtotal, cur)}，超出部分用不上、实付不为负）` : ""}`);
          lines.push(`实付 ${toolMoneyText(payable, cur)}${shipping > 0 ? `（含运费 ${toolMoneyText(shipping, cur)}，券只抵商品小计）` : ""}，商品相当于减 ${fmt145(subtotal > 0 ? applied / subtotal * 100 : 0)}%`);
        } else {
          lines.push(`商品小计 ${toolMoneyText(subtotal, cur)} 未达门槛 ${toolMoneyText(minimum, cur)}，还差 ${toolMoneyText(minimum - subtotal, cur)}，这张 ${toolMoneyText(couponAmount, cur)} 券现在用不上`);
          lines.push(`不用券实付 ${toolMoneyText(payable, cur)}${shipping > 0 ? `（含运费 ${toolMoneyText(shipping, cur)}）` : ""}；刚好凑到门槛时商品实付 ${toolMoneyText(minimum - Math.min(couponAmount, minimum), cur)}（运费另计）`);
        }
        break;
      }
      case "unit_price": {
        if (field("unitLabel") === undefined)
          bad(`op=unit_price （单价对比） needs unitLabel （单位，如 克/毫升/件） — options are only comparable in the same unit and it is not guessed; nothing was done`);
        const unit = toolShortLabel(field("unitLabel"), "unitLabel");
        const ov = field("options");
        if (!Array.isArray(ov) || ov.length < 2 || ov.length > 100)
          bad(`op=unit_price （单价对比） needs options like [["小包装",39.9,500],["大包装",69.9,1000]] （名称，总价，数量） with at least 2 rows, got ${showVal(ov)}; nothing was done`);
        const rows: { name: string; total: number; qty: number; perUnit: number }[] = [];
        for (const [i, rawRow] of (ov as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== "string")
            bad(`options row ${i + 1} must be [名称，总价，数量], got ${showVal(row)}; nothing was done`);
          const total = numIn(row[1], `options row ${i + 1} 总价`, 0, 100000000, true);
          const qty = numIn(row[2], `options row ${i + 1} 数量`, 0, 1000000000, true);
          rows.push({ name: row[0] as string, total, qty, perUnit: total / qty });
        }
        const cheapest = Math.min(...rows.map((r) => r.perUnit));
        const priciest = Math.max(...rows.map((r) => r.perUnit));
        const winners = rows.filter((r) => Math.abs(r.perUnit - cheapest) <= 1e-12 * Math.max(1, cheapest));
        const need = optRanged("needQuantity", "需要数量", 0, 1000000000, true);
        Object.assign(details, { unitLabel: unit, count: rows.length,
          perUnit: rows.map((r) => r.perUnit),
          cheapestPerUnit: cheapest, priciestPerUnit: priciest,
          cheapestNames: winners.map((r) => safeEcho(r.name)),
          diffPercentVsCheapest: rows.map((r) => (r.perUnit / cheapest - 1) * 100),
          ...(need !== undefined ? { needQuantity: need,
            costForNeed: rows.map((r) => r.perUnit * need) } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(rows.map((r) =>
          `${safeEcho(r.name)} 总价 ${toolMoneyText(r.total, cur)} / ${fmt145(r.qty)} ${safeEcho(unit)} = 每${safeEcho(unit)} ${fmt145(r.perUnit)}${cur ? ` ${cur}` : ""}${Math.abs(r.perUnit - cheapest) <= 1e-12 * Math.max(1, cheapest) ? "（单价最低）" : `（比最低贵 ${fmt145((r.perUnit / cheapest - 1) * 100)}%）`}`).join("；"));
        lines.push(winners.length > 1
          ? `单价最低并列：${winners.map((r) => safeEcho(r.name)).join("、")}，每${safeEcho(unit)} ${fmt145(cheapest)}${cur ? ` ${cur}` : ""}`
          : `单价最低是 ${safeEcho(winners[0]!.name)}，每${safeEcho(unit)} ${fmt145(cheapest)}${cur ? ` ${cur}` : ""}，比最贵每${safeEcho(unit)}省 ${fmt145(priciest - cheapest)}${cur ? ` ${cur}` : ""}`);
        if (need !== undefined)
          lines.push(`按单价比例折算买 ${fmt145(need)} ${safeEcho(unit)}：${rows.map((r) => `${safeEcho(r.name)} ${toolMoneyText(r.perUnit * need, cur)}`).join("；")}（整包不可拆时实际要买几包另算，这里不猜包装取整）`);
        break;
      }
      case "bundle": {
        const unitPrice = moneyOf("unitPrice", "单价");
        const buy = intOf("buyQuantity", "买几", 1, 1000000);
        const get = intOf("getQuantity", "送几", 1, 1000000);
        const wanted = intOf("wantedQuantity", "想要件数", 1, 10000000);
        const cycle = buy + get;
        const fullCycles = Math.floor(wanted / cycle);
        const rest = wanted - fullCycles * cycle;
        const paid = fullCycles * buy + Math.min(rest, buy);
        const free = wanted - paid;
        const total = paid * unitPrice;
        const allPaid = wanted * unitPrice;
        const r = wanted % cycle;
        const paidForNextFree = r === 0 ? buy : r < buy ? buy - r : 0;
        Object.assign(details, { unitPrice, buyQuantity: buy, getQuantity: get,
          wantedQuantity: wanted, paidQuantity: paid, freeQuantity: free,
          total, savedVsAllPaid: allPaid - total,
          effectivePerItem: total / wanted,
          effectiveDiscountPercent: free / wanted * 100,
          paidForNextFree,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`买 ${buy} 送 ${get}，单价 ${toolMoneyText(unitPrice, cur)}，要 ${wanted} 件：付 ${paid} 件的钱、赠 ${free} 件`);
        lines.push(`实付 ${toolMoneyText(total, cur)}，折合每件 ${toolMoneyText(total / wanted, cur)}（相当于减 ${fmt145(free / wanted * 100)}%），比全价买 ${wanted} 件省 ${toolMoneyText(allPaid - total, cur)}`);
        lines.push(paidForNextFree > 0
          ? `再付 ${paidForNextFree} 件的钱可触发下一件赠品`
          : "下一件就在赠品区内（再拿 1 件不另付钱，直到本轮赠品拿完）");
        break;
      }
      case "split_order": {
        const iv = field("items");
        if (!Array.isArray(iv) || iv.length < 2 || iv.length > 100)
          bad(`op=split_order （拼单分摊） needs items like [["小明",120],["小红",80],["阿强",50]] （名称，原价） with at least 2 rows, got ${showVal(iv)}; nothing was done`);
        const rows: { name: string; original: number }[] = [];
        for (const [i, rawRow] of (iv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string")
            bad(`items row ${i + 1} must be [名称，原价], got ${showVal(row)}; nothing was done`);
          rows.push({ name: row[0] as string,
            original: numIn(row[1], `items row ${i + 1} 原价`, 0, 100000000, true) });
        }
        const originalSum = rows.reduce((s, r) => s + r.original, 0);
        const hasDiscount = field("totalDiscount") !== undefined;
        const hasPayable = field("finalPayable") !== undefined;
        if (hasDiscount === hasPayable)
          bad(`give exactly one of totalDiscount （整单优惠） or finalPayable （整单实付） — both or neither leaves the payable unguessed; nothing was done`);
        /* loop146: discount/payable are order totals — cap must
           cover the items sum (100 rows x 1e8), not a single row. */
        const discount = hasDiscount
          ? totalOf("totalDiscount", "整单优惠", Math.max(100000000, originalSum)) /* loop147 */
          : originalSum - totalOf("finalPayable", "整单实付", Math.max(100000000, originalSum)); /* loop147 */
        if (discount < 0 || discount > originalSum)
          bad(`${hasDiscount ? "totalDiscount （整单优惠）" : "finalPayable （整单实付）"} puts the discount at ${fmt145(discount)} against an original sum of ${fmt145(originalSum)} — the payable must stay between 0 and the original sum; nothing was done`);
        const payable = originalSum - discount;
        const exact = rows.map((r) => payable * r.original / originalSum);
        const rounded = allocateCents(payable, rows.map((r) => r.original));
        const roundedSum = rounded.reduce((s, v) => s + v, 0);
        Object.assign(details, { count: rows.length, originalSum,
          totalDiscount: discount, finalPayable: payable,
          sharesExact: exact, sharesRounded: rounded, roundedSum,
          savedEach: rows.map((r, i) => r.original - rounded[i]!),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`拼单原价合计 ${toolMoneyText(originalSum, cur)}，整单优惠 ${toolMoneyText(discount, cur)}，实付 ${toolMoneyText(payable, cur)}，按各人原价比例分摊：`);
        lines.push(rows.map((r, i) =>
          `${safeEcho(r.name)} 原价 ${toolMoneyText(r.original, cur)} 应付 ${toolMoneyText(rounded[i]!, cur)}（省 ${toolMoneyText(r.original - rounded[i]!, cur)}）`).join("；"));
        lines.push(`（已按最大余数法分配到分，各人取整后合计 ${toolMoneyText(roundedSum, cur)}，与整单实付取整一致，不多不少）`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（满减门槛/减免额/券门槛/是否可叠加/对比单位一律由你给，不内置任何商家或平台的促销规则、不查价；"
      + "只算数，不判断优惠值不值得凑；贷款分期是 finance_calc、裸百分比是 math_calc、房租分摊是 rent_calc、包裹运费是 shipping_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "deal_calc",
    description: "Deterministic shopping deal maths — never work out a checkout discount, threshold top-up or per-unit price in your head （折扣计算 满减凑单 优惠券计算 单价对比 买赠计算 拼单分摊）. No shop or platform promotion rule built in: thresholds, reductions, coupon minimums, whether a threshold deal repeats and the unit compared are always the user's, never defaulted or looked up. op=discount price (+quantity) + exactly one of discountPercent (20 = 20% off), payPercent (80 = pay 80%, 八折） or finalPrice -> payable, saved, effective percent; a bare 几折 number is not guessed. op=threshold cartTotal + threshold + reduction (+addOnPrice below threshold, +repeatable) -> gap to threshold, whether topping up saves or costs more, stacked reduction only when repeatable is stated (cart past twice the threshold with repeatable unstated refuses). op=coupon subtotal + couponAmount + minimumSpend (required, 0 = no minimum) (+shippingFee) -> usable or gap, applied amount capped at subtotal, payable. op=unit_price options [[name,totalPrice,quantity],...] + unitLabel (required, same unit) (+needQuantity) -> per-unit prices, cheapest, percent dearer than cheapest. op=bundle unitPrice + buyQuantity + getQuantity + wantedQuantity （买二送一） -> paid/free counts, total, effective per item. op=split_order items [[name,originalPrice],...] + totalDiscount xor finalPayable -> each share by original-price proportion allocated to whole cents by largest remainder, rounded parts summing exactly to the payable. Missing op inferred only from an unambiguous field set. Loans finance_calc, bare percent math_calc, rent shares rent_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC145).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "discount 折扣计算， threshold 满减凑单， coupon 优惠券计算， unit_price 单价对比， bundle 买赠计算， split_order 拼单分摊 (inferred from an unambiguous field set only)",
            price: "original price per item （原价）",
            quantity: "item count for op=discount （数量）, default 1 stated in result",
            discountPercent: "percent taken off, 20 = 减 20% （减免百分比）; exactly one of discountPercent/payPercent/finalPrice",
            payPercent: "percent actually paid, 80 = 八折实付 80% （实付百分比）; exactly one of discountPercent/payPercent/finalPrice",
            finalPrice: "final payable total （到手价） -> effective percent; exactly one of discountPercent/payPercent/finalPrice",
            cartTotal: "current cart total before the threshold deal （购物车总额）",
            threshold: "spend threshold given by the user （满减门槛）",
            reduction: "amount taken off at the threshold given by the user （满减金额）",
            addOnPrice: "price of a top-up item when below threshold （凑单商品价） -> net save or extra cost",
            repeatable: "true if the threshold reduction repeats per threshold multiple （可叠加/每满）, false if once only; required when cart >= 2x threshold",
            subtotal: "goods subtotal before coupon （商品小计）",
            couponAmount: "coupon face value （券面额）",
            minimumSpend: "coupon minimum spend given by the user, required — 0 means no minimum （使用门槛）",
            shippingFee: "shipping added after the coupon, coupon applies to goods only （运费）",
            options: "rows [[name,totalPrice,quantity],...], at least 2 （选项清单）",
            unitLabel: "shared unit of the option quantities, required （单位， e.g. 克/毫升/件）",
            needQuantity: "quantity needed, costed pro-rata per unit （需要数量）",
            unitPrice: "price per item for op=bundle （单价）",
            buyQuantity: "paid items per bundle cycle, the X in buy-X-get-Y （买几）",
            getQuantity: "free items per bundle cycle, the Y in buy-X-get-Y （送几）",
            wantedQuantity: "total items wanted including free ones （想要件数）",
            items: "rows [[name,originalPrice],...], at least 2 （拼单清单）",
            totalDiscount: "whole-order discount （整单优惠）; xor finalPayable",
            finalPayable: "whole-order payable after discount （整单实付）; xor totalDiscount",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, dealCalc);
}
