// loop159 capability batch: camping_calc — deterministic camping
// quantities （露营计算 露营用水 带多少水 露营食物 带多少吃的
// 炉头燃料 气罐够不够 帐篷几顶 背包分重 每人背多少 营地费用
// 营位多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 189-tool catalog covers recipe/coffee/garden/
// pet/3D-print/aquarium/sewing quantities, transit, parking, taxi,
// telecom, shipping, rent, deals and dining bills, but nothing
// does camping quantities: grep 露营/帐篷/营地/camping in every
// tool source hits nothing. "4 个人 3 天每人每天 2.5 升水、
// 留 20% 余量、10 升一桶带几桶" / "每人每天 600 克吃的
// 500 克一包带几包" / "炉头每分钟 3 克、一次烧 15 分钟
// 一天 2 次、230 克气罐带几个" / "7 个人一顶帐篷睡 3 个
// 要几顶、租 2 晚多少钱" / "公用装备 12 公斤、每人自己
// 8 公斤、4 个人每人背多少" / "营位一晚 120、每人一晚
// 20、住 3 晚 4 个人一共多少每人多少" fall back to the
// model doing per-person-per-day, ceiling and split arithmetic
// in its head, where one slip is water or food bought short.
// Rules (stated in results): NO daily water or food amount,
// reserve rate, stove burn rate, tent capacity, pack capacity
// or campsite price is built in — every rate, capacity and
// price is the user's (their plan, their stove/tent label,
// their campsite quote), never a customary default (no standard
// litres per person, no standard tent size) looked up or
// assumed; a missing rate/capacity/price refuses instead of
// guessing one. This tool does arithmetic on the user's figures
// only: it does not judge whether an amount is enough or safe,
// and says so. Units are named in the field and never converted
// silently (litersPerPersonPerDay litres, gramsPerMinute grams,
// sharedKg kilograms); litres are never turned into kilograms.
// Containers/packs/canisters/tents to bring are ceilings, stated.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape.
// Arithmetic only — no route, gear or safety advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt159(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef159 { zh: string; fields: string[] }
const OPS159: Record<string, OpDef159> = {
  water: { zh: "露营用水", fields: ["people", "days", "litersPerPersonPerDay", "reservePercent", "containerLiters", "pricePerContainer", "currency"] },
  food: { zh: "露营食物", fields: ["people", "days", "gramsPerPersonPerDay", "mealsPerDay", "packGrams", "pricePerPack", "currency"] },
  fuel: { zh: "炉头燃料", fields: ["days", "gramsPerMinute", "minutesPerBurn", "burnsPerDay", "canisterGrams", "pricePerCanister", "currency"] },
  tent: { zh: "帐篷顶数", fields: ["people", "capacityPerTent", "nights", "rentalPricePerTentPerNight", "currency"] },
  pack: { zh: "背包分重", fields: ["people", "sharedKg", "personalKgPerPerson", "capacityKgPerPerson"] },
  site: { zh: "营地费用", fields: ["nights", "pricePerNight", "people", "pricePerPersonPerNight", "otherFees", "currency"] },
};
const OP_ALIAS159: Record<string, string> = {
  water: "water", "露营用水": "water", "带多少水": "water", "用水量": "water",
  food: "food", "露营食物": "food", "带多少吃的": "food", "食物量": "food",
  fuel: "fuel", "炉头燃料": "fuel", "气罐够不够": "fuel", "燃料量": "fuel",
  tent: "tent", "帐篷顶数": "tent", "帐篷几顶": "tent", "几顶帐篷": "tent",
  pack: "pack", "背包分重": "pack", "每人背多少": "pack", "分重": "pack",
  site: "site", "营地费用": "site", "营位多少钱": "site", "营地多少钱": "site",
};

const SPEC159: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  people: ["people", "人数", "几个人"],
  days: ["days", "天数", "露营几天"],
  nights: ["nights", "晚数", "住几晚"],
  litersPerPersonPerDay: ["litersPerPersonPerDay", "每人每天多少升", "每人每天用水升"],
  reservePercent: ["reservePercent", "余量百分比", "多留百分比"],
  containerLiters: ["containerLiters", "一桶多少升", "水桶升数"],
  pricePerContainer: ["pricePerContainer", "每桶价格", "一桶多少钱"],
  gramsPerPersonPerDay: ["gramsPerPersonPerDay", "每人每天多少克", "每人每天食物克"],
  mealsPerDay: ["mealsPerDay", "每天几餐", "一天几顿"],
  packGrams: ["packGrams", "一包多少克", "每包克数"],
  pricePerPack: ["pricePerPack", "每包价格", "一包多少钱"],
  gramsPerMinute: ["gramsPerMinute", "每分钟多少克", "炉头每分钟克"],
  minutesPerBurn: ["minutesPerBurn", "一次烧几分钟", "每次分钟"],
  burnsPerDay: ["burnsPerDay", "每天烧几次", "一天几次"],
  canisterGrams: ["canisterGrams", "气罐多少克", "一罐克数"],
  pricePerCanister: ["pricePerCanister", "每罐价格", "一罐多少钱"],
  capacityPerTent: ["capacityPerTent", "一顶睡几人", "帐篷容量"],
  rentalPricePerTentPerNight: ["rentalPricePerTentPerNight", "每顶每晚租金", "帐篷租金每晚"],
  sharedKg: ["sharedKg", "公用装备公斤", "共用重量公斤"],
  personalKgPerPerson: ["personalKgPerPerson", "每人自己公斤", "个人装备公斤"],
  capacityKgPerPerson: ["capacityKgPerPerson", "每人能背公斤", "背包容量公斤"],
  pricePerNight: ["pricePerNight", "营位每晚价格", "一晚多少钱"],
  pricePerPersonPerNight: ["pricePerPersonPerNight", "每人每晚价格", "每人一晚多少钱"],
  otherFees: ["otherFees", "其他费用", "杂费"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability159Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const campingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC159, "camping_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC159, name, "camping_calc", "json");
    const present = Object.keys(SPEC159).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS159[key] ?? OP_ALIAS159[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS159).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (pace is pace_calc, sun times are sun_times, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("litersPerPersonPerDay", "containerLiters", "reservePercent", "pricePerContainer") && subset(OPS159.water!.fields)) op = "water";
      else if (has("gramsPerPersonPerDay", "mealsPerDay", "packGrams", "pricePerPack") && subset(OPS159.food!.fields)) op = "food";
      else if (has("gramsPerMinute", "minutesPerBurn", "burnsPerDay", "canisterGrams", "pricePerCanister") && subset(OPS159.fuel!.fields)) op = "fuel";
      else if (has("capacityPerTent", "rentalPricePerTentPerNight") && subset(OPS159.tent!.fields)) op = "tent";
      else if (has("sharedKg", "personalKgPerPerson", "capacityKgPerPerson") && subset(OPS159.pack!.fields)) op = "pack";
      else if (has("pricePerNight", "pricePerPersonPerNight", "otherFees") && subset(OPS159.site!.fields)) op = "site";
      if (!op)
        bad(`camping_calc needs op （类型，如 露营用水/露营食物/炉头燃料/帐篷顶数/背包分重/营地费用） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS159[op!]!.zh}）`;
    }
    const def = OPS159[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt159(n)}; nothing was done`);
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

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);
    const strayCurrency = (priceNames: string[]): void => {
      if (field("currency") !== undefined && priceNames.every((nm) => field(nm) === undefined))
        bad(`currency with no ${priceNames.join("/")} has nothing to price — give a price or drop currency; nothing was done`);
    };

    switch (op) {
      case "water": {
        strayCurrency(["pricePerContainer"]);
        need(["people", "days", "litersPerPersonPerDay"], "人数+天数+每人每天多少升");
        const people = intOf("people", "人数", 1, 1e6);
        const days = posOf("days", "天数", 1e9);
        const litersPerPersonPerDay = posOf("litersPerPersonPerDay", "每人每天多少升", 1e9);
        const reservePercent = optRanged("reservePercent", "余量百分比", 0, 1e6) ?? 0;
        const baseLiters = finite(people * days * litersPerPersonPerDay, "people, days and daily litres");
        const reserveLiters = finite(baseLiters * reservePercent / 100, "base litres and reserve");
        const totalLiters = baseLiters + reserveLiters;
        const containerLiters = optPos("containerLiters", "一桶多少升", 1e12);
        const pricePerContainer = optRanged("pricePerContainer", "每桶价格", 0, 1e12);
        if (pricePerContainer !== undefined && containerLiters === undefined)
          bad(`pricePerContainer （每桶价格） needs containerLiters （一桶多少升） — the container size is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let containerText = "（未给一桶多少升，带几桶未算并明说）";
        if (containerLiters !== undefined) {
          const containers = ceilEps(totalLiters / containerLiters);
          Object.assign(extra, { containerLiters, containers,
            capacityLiters: containers * containerLiters,
            spareLiters: containers * containerLiters - totalLiters,
            ...(pricePerContainer !== undefined
              ? { pricePerContainer, totalPrice: containers * pricePerContainer,
                  ...(cur ? { currency: cur } : {}) } : {}) });
          containerText = `；按你给的一桶 ${fmt159(containerLiters)} 升要带 ${containers} 桶（向上取整，共能装约 ${fmt159(containers * containerLiters)} 升，多出约 ${fmt159(containers * containerLiters - totalLiters)} 升容量）${pricePerContainer !== undefined ? `，共 ${toolMoneyText(containers * pricePerContainer, cur)}` : ""}`;
        }
        Object.assign(details, { people, days, litersPerPersonPerDay,
          reservePercent, baseLiters, reserveLiters, totalLiters,
          litersPerDay: people * litersPerPersonPerDay, ...extra });
        lines.push(`${people} 个人 ${fmt159(days)} 天、按你给的每人每天 ${fmt159(litersPerPersonPerDay)} 升：每天共约 ${fmt159(people * litersPerPersonPerDay)} 升，基础共约 ${fmt159(baseLiters)} 升${reservePercent > 0 ? `，加你给的 ${fmt159(reservePercent)}% 余量约 ${fmt159(reserveLiters)} 升，共约 ${fmt159(totalLiters)} 升` : "（未给余量百分比，按零余量算并明说）"}${containerText}`);
        lines.push("（每人每天多少升、余量、水桶规格、价格都由你给，不内置任何标准用水量或余量；升是升，不替你换成公斤，够不够、安全不安全不判断）");
        break;
      }
      case "food": {
        strayCurrency(["pricePerPack"]);
        need(["people", "days", "gramsPerPersonPerDay"], "人数+天数+每人每天多少克");
        const people = intOf("people", "人数", 1, 1e6);
        const days = posOf("days", "天数", 1e9);
        const gramsPerPersonPerDay = posOf("gramsPerPersonPerDay", "每人每天多少克", 1e12);
        const gramsPerDay = finite(people * gramsPerPersonPerDay, "people and daily grams");
        const totalGrams = finite(gramsPerDay * days, "daily grams and days");
        const mealsPerDay = optPos("mealsPerDay", "每天几餐", 1e6);
        const packGrams = optPos("packGrams", "一包多少克", 1e12);
        const pricePerPack = optRanged("pricePerPack", "每包价格", 0, 1e12);
        if (pricePerPack !== undefined && packGrams === undefined)
          bad(`pricePerPack （每包价格） needs packGrams （一包多少克） — the pack size is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let mealText = "（未给每天几餐，每餐多少未算并明说）";
        if (mealsPerDay !== undefined) {
          Object.assign(extra, { mealsPerDay,
            gramsPerPersonPerMeal: gramsPerPersonPerDay / mealsPerDay,
            personMeals: finite(people * days * mealsPerDay, "people, days and meals") });
          mealText = `；按你给的每天 ${fmt159(mealsPerDay)} 餐，每人每餐约 ${fmt159(gramsPerPersonPerDay / mealsPerDay)} 克，共 ${fmt159(people * days * mealsPerDay)} 人餐`;
        }
        let packText = "（未给一包多少克，带几包未算并明说）";
        if (packGrams !== undefined) {
          const packs = ceilEps(totalGrams / packGrams);
          Object.assign(extra, { packGrams, packs,
            boughtGrams: packs * packGrams,
            leftoverGrams: packs * packGrams - totalGrams,
            ...(pricePerPack !== undefined
              ? { pricePerPack, totalPrice: packs * pricePerPack,
                  ...(cur ? { currency: cur } : {}) } : {}) });
          packText = `；按你给的一包 ${fmt159(packGrams)} 克要带 ${packs} 包（向上取整，多出约 ${fmt159(packs * packGrams - totalGrams)} 克）${pricePerPack !== undefined ? `，共 ${toolMoneyText(packs * pricePerPack, cur)}` : ""}`;
        }
        Object.assign(details, { people, days, gramsPerPersonPerDay,
          gramsPerDay, totalGrams, totalKg: totalGrams / 1000, ...extra });
        lines.push(`${people} 个人 ${fmt159(days)} 天、按你给的每人每天 ${fmt159(gramsPerPersonPerDay)} 克：每天共约 ${fmt159(gramsPerDay)} 克，共约 ${fmt159(totalGrams)} 克（约 ${fmt159(totalGrams / 1000)} 公斤）${mealText}${packText}`);
        lines.push("（每人每天多少克、每天几餐、包规格、价格都由你给，不内置任何标准食量；克换公斤是同单位直算，够不够、营养够不够不判断）");
        break;
      }
      case "fuel": {
        strayCurrency(["pricePerCanister"]);
        need(["days", "gramsPerMinute", "minutesPerBurn", "burnsPerDay"],
          "天数+每分钟多少克+一次烧几分钟+每天烧几次");
        const days = posOf("days", "天数", 1e9);
        const gramsPerMinute = posOf("gramsPerMinute", "每分钟多少克", 1e12);
        const minutesPerBurn = posOf("minutesPerBurn", "一次烧几分钟", 1e9);
        const burnsPerDay = posOf("burnsPerDay", "每天烧几次", 1e6);
        const minutesPerDay = finite(minutesPerBurn * burnsPerDay, "minutes and burns");
        const totalMinutes = finite(minutesPerDay * days, "daily minutes and days");
        const gramsPerDay = finite(gramsPerMinute * minutesPerDay, "burn rate and minutes");
        const totalGrams = finite(gramsPerMinute * totalMinutes, "burn rate and total minutes");
        const canisterGrams = optPos("canisterGrams", "气罐多少克", 1e12);
        const pricePerCanister = optRanged("pricePerCanister", "每罐价格", 0, 1e12);
        if (pricePerCanister !== undefined && canisterGrams === undefined)
          bad(`pricePerCanister （每罐价格） needs canisterGrams （气罐多少克） — the canister size is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let canisterText = "（未给气罐多少克，带几罐未算并明说）";
        if (canisterGrams !== undefined) {
          const canisters = ceilEps(totalGrams / canisterGrams);
          Object.assign(extra, { canisterGrams, canisters,
            boughtGrams: canisters * canisterGrams,
            leftoverGrams: canisters * canisterGrams - totalGrams,
            daysPerCanister: canisterGrams / gramsPerDay,
            ...(pricePerCanister !== undefined
              ? { pricePerCanister, totalPrice: canisters * pricePerCanister,
                  ...(cur ? { currency: cur } : {}) } : {}) });
          canisterText = `；按你给的一罐 ${fmt159(canisterGrams)} 克要带 ${canisters} 罐（向上取整，多出约 ${fmt159(canisters * canisterGrams - totalGrams)} 克，一罐按这个烧法约够 ${fmt159(canisterGrams / gramsPerDay)} 天）${pricePerCanister !== undefined ? `，共 ${toolMoneyText(canisters * pricePerCanister, cur)}` : ""}`;
        }
        Object.assign(details, { days, gramsPerMinute, minutesPerBurn,
          burnsPerDay, minutesPerDay, totalMinutes, gramsPerDay,
          totalGrams, ...extra });
        lines.push(`按你给的炉头每分钟 ${fmt159(gramsPerMinute)} 克、一次烧 ${fmt159(minutesPerBurn)} 分钟一天 ${fmt159(burnsPerDay)} 次、${fmt159(days)} 天：每天烧约 ${fmt159(minutesPerDay)} 分钟用约 ${fmt159(gramsPerDay)} 克，共烧约 ${fmt159(totalMinutes)} 分钟用约 ${fmt159(totalGrams)} 克${canisterText}`);
        lines.push("（每分钟多少克、一次几分钟、一天几次、气罐规格、价格都由你给，不内置任何炉头耗量或气罐规格；风大、海拔、火力大小一律不内置）");
        break;
      }
      case "tent": {
        strayCurrency(["rentalPricePerTentPerNight"]);
        need(["people", "capacityPerTent"], "人数+一顶睡几人");
        const people = intOf("people", "人数", 1, 1e6);
        const capacityPerTent = intOf("capacityPerTent", "一顶睡几人", 1, 1e6);
        const tents = ceilEps(people / capacityPerTent);
        const spots = tents * capacityPerTent;
        const hasNights = field("nights") !== undefined;
        const hasRental = field("rentalPricePerTentPerNight") !== undefined;
        if (hasRental && !hasNights)
          bad(`rentalPricePerTentPerNight （每顶每晚租金） needs nights （住几晚） — the nights are not guessed; nothing was done`);
        if (hasNights && !hasRental)
          bad(`nights （住几晚） needs rentalPricePerTentPerNight （每顶每晚租金） — the rental price is not guessed; nothing was done`);
        const extra: Record<string, unknown> = {};
        let rentalText = "（未给租金和晚数，租帐篷多少钱未算并明说）";
        if (hasNights && hasRental) {
          const nights = posOf("nights", "住几晚", 1e9);
          const rentalPricePerTentPerNight = ranged("rentalPricePerTentPerNight", "每顶每晚租金", 0, 1e12);
          const rentalTotal = finite(tents * nights * rentalPricePerTentPerNight, "tents, nights and rental");
          Object.assign(extra, { nights, rentalPricePerTentPerNight,
            rentalTotal, rentalPerPerson: rentalTotal / people,
            ...(cur ? { currency: cur } : {}) });
          rentalText = `；按你给的每顶每晚 ${toolMoneyText(rentalPricePerTentPerNight, cur)} 租 ${fmt159(nights)} 晚，共 ${toolMoneyText(rentalTotal, cur)}，每人约 ${toolMoneyText(rentalTotal / people, cur)}`;
        }
        Object.assign(details, { people, capacityPerTent, tents, spots,
          emptySpots: spots - people,
          occupancyPercent: people / spots * 100, ...extra });
        lines.push(`${people} 个人、按你给的一顶睡 ${capacityPerTent} 人：要 ${tents} 顶帐篷（向上取整，共 ${spots} 个睡位，空 ${spots - people} 个，睡位用上约 ${fmt159(people / spots * 100)}%）${rentalText}`);
        lines.push("（一顶睡几人、租金、晚数都由你给，不内置任何帐篷规格；怎么分帐篷、挤不挤不判断）");
        break;
      }
      case "pack": {
        need(["people", "sharedKg", "personalKgPerPerson"],
          "人数+公用装备公斤+每人自己公斤");
        const people = intOf("people", "人数", 1, 1e6);
        const sharedKg = ranged("sharedKg", "公用装备公斤", 0, 1e12);
        const personalKgPerPerson = ranged("personalKgPerPerson", "每人自己公斤", 0, 1e12);
        if (sharedKg === 0 && personalKgPerPerson === 0)
          bad(`sharedKg （公用装备公斤） and personalKgPerPerson （每人自己公斤） cannot both be 0 — there is nothing to split here; nothing was done`);
        const sharedKgPerPerson = sharedKg / people;
        const perPersonKg = sharedKgPerPerson + personalKgPerPerson;
        const groupKg = finite(sharedKg + personalKgPerPerson * people, "shared and personal kilograms");
        const capacityKgPerPerson = optPos("capacityKgPerPerson", "每人能背公斤", 1e12);
        const extra: Record<string, unknown> = {};
        let capacityText = "（未给每人能背多少公斤，还差多少未算并明说）";
        if (capacityKgPerPerson !== undefined) {
          const headroomKgPerPerson = capacityKgPerPerson - perPersonKg;
          Object.assign(extra, { capacityKgPerPerson, headroomKgPerPerson,
            groupCapacityKg: capacityKgPerPerson * people });
          capacityText = headroomKgPerPerson >= 0
            ? `；按你给的每人能背 ${fmt159(capacityKgPerPerson)} 公斤，每人还剩约 ${fmt159(headroomKgPerPerson)} 公斤余量（全队共能背约 ${fmt159(capacityKgPerPerson * people)} 公斤）`
            : `；按你给的每人能背 ${fmt159(capacityKgPerPerson)} 公斤，每人超出约 ${fmt159(-headroomKgPerPerson)} 公斤（全队共能背约 ${fmt159(capacityKgPerPerson * people)} 公斤）`;
        }
        Object.assign(details, { people, sharedKg, personalKgPerPerson,
          sharedKgPerPerson, perPersonKg, groupKg, ...extra });
        lines.push(`${people} 个人、按你给的公用装备 ${fmt159(sharedKg)} 公斤每人自己 ${fmt159(personalKgPerPerson)} 公斤：公用平摊每人约 ${fmt159(sharedKgPerPerson)} 公斤，每人共背约 ${fmt159(perPersonKg)} 公斤，全队共约 ${fmt159(groupKg)} 公斤${capacityText}`);
        lines.push("（公用、个人、每人能背多少公斤都由你给，不内置任何负重标准；公用按人数平摊是明说的直算，背不背得动不判断）");
        break;
      }
      case "site": {
        strayCurrency(["pricePerNight", "pricePerPersonPerNight", "otherFees"]);
        need(["nights", "pricePerNight", "people"], "住几晚+营位每晚价格+人数");
        const nights = posOf("nights", "住几晚", 1e9);
        const pricePerNight = ranged("pricePerNight", "营位每晚价格", 0, 1e12);
        const people = intOf("people", "人数", 1, 1e6);
        const pricePerPersonPerNight = optRanged("pricePerPersonPerNight", "每人每晚价格", 0, 1e12) ?? 0;
        const otherFees = optRanged("otherFees", "其他费用", 0, 1e12) ?? 0;
        const siteTotal = finite(nights * pricePerNight, "nights and nightly price");
        const personTotal = finite(nights * people * pricePerPersonPerNight, "nights, people and per-person price");
        const total = finite(siteTotal + personTotal + otherFees, "site, person and other fees");
        Object.assign(details, { nights, pricePerNight, people,
          pricePerPersonPerNight, otherFees, siteTotal, personTotal,
          total, perPerson: total / people,
          perPersonPerNight: total / people / nights,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`住 ${fmt159(nights)} 晚、${people} 个人、按你给的营位每晚 ${toolMoneyText(pricePerNight, cur)}：营位共 ${toolMoneyText(siteTotal, cur)}${pricePerPersonPerNight > 0 ? `，每人每晚 ${toolMoneyText(pricePerPersonPerNight, cur)} 共 ${toolMoneyText(personTotal, cur)}` : "（未给每人每晚价格，按零算并明说）"}${otherFees > 0 ? `，加你给的其他费用 ${toolMoneyText(otherFees, cur)}` : "（未给其他费用，按零算并明说）"}，一共 ${toolMoneyText(total, cur)}，每人约 ${toolMoneyText(total / people, cur)}、每人每晚约 ${toolMoneyText(total / people / nights, cur)}`);
        lines.push("（营位价、每人每晚价、其他费用都由你给，不内置任何营地价表、不查价；押金、退款、节假日涨价要算就并进其他费用）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每人每天用水/食物、余量、炉头耗量、气罐/帐篷/水桶/食物包规格、负重、营地价格一律由你给，不内置任何标准用水量、食量、余量、炉头耗量、帐篷容量、负重标准或价表，不查价；"
      + "单位都写在字段名里不偷换（升/克/公斤/分钟），升不替你换成公斤；只算数，不判断带得够不够、背不背得动或安不安全；配速是 pace_calc、日出日落是 sun_times、聚餐分账是 bill_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "camping_calc",
    description: "Deterministic camping quantities — never work out per-person-per-day, ceiling or split arithmetic in your head （露营计算 露营用水 带多少水 露营食物 带多少吃的 炉头燃料 气罐够不够 帐篷几顶 背包分重 每人背多少 营地费用 营位多少钱）. No daily water or food amount, reserve rate, stove burn rate, tent or pack capacity or campsite price built in: every rate, capacity and price is the user's (plan, stove/tent label, campsite quote), and a missing rate/capacity/price refuses instead of guessing (no standard litres per person or tent size assumed). Arithmetic on the user's figures only — whether an amount is enough or safe is not judged. Units are named in the field (litersPerPersonPerDay litres, gramsPerMinute grams, sharedKg kilograms); litres are never turned into kilograms. op=water people+days+litersPerPersonPerDay (user-given, required) (+reservePercent, +containerLiters/+pricePerContainer) -> base/reserve/total litres, containers to bring (ceiling) and price. op=food people+days+gramsPerPersonPerDay (user-given, required) (+mealsPerDay, +packGrams/+pricePerPack) -> grams per day, total grams/kg, grams per person per meal, packs (ceiling) and price. op=fuel days+gramsPerMinute+minutesPerBurn+burnsPerDay (user-given, required) (+canisterGrams/+pricePerCanister) -> minutes and grams per day and total, canisters (ceiling), days per canister and price. op=tent people+capacityPerTent (user-given, required) (+nights+rentalPricePerTentPerNight together) -> tents (ceiling), spots, empty spots, occupancy percent, rental total and per person. op=pack people+sharedKg+personalKgPerPerson (+capacityKgPerPerson) -> shared kilograms per person, per-person and group kilograms, headroom or excess against the given capacity. op=site nights+pricePerNight+people (+pricePerPersonPerNight, +otherFees; absent = 0, stated) -> site/person/other totals, grand total, per person and per person per night. Missing op inferred only from an unambiguous field set. Pace pace_calc, sun times sun_times, dining bills bill_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC159).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "water 露营用水， food 露营食物， fuel 炉头燃料， tent 帐篷顶数， pack 背包分重， site 营地费用 (inferred from an unambiguous field set only)",
            people: "number of people （人数） for op=water/food/tent/pack/site",
            days: "days camping （天数） for op=water/food/fuel",
            nights: "nights staying （住几晚） for op=tent/site",
            litersPerPersonPerDay: "litres per person per day （每人每天多少升， user-given) for op=water; required, never built in",
            reservePercent: "reserve percent points like 20 （余量百分比， user-given) for op=water; absent = 0, stated",
            containerLiters: "litres per container （一桶多少升， user label) for op=water",
            pricePerContainer: "price per container （每桶价格， user-given) for op=water; needs containerLiters",
            gramsPerPersonPerDay: "food grams per person per day （每人每天多少克， user-given) for op=food; required, never built in",
            mealsPerDay: "meals per day （每天几餐， user-given) for op=food",
            packGrams: "grams per food pack （一包多少克， user label) for op=food",
            pricePerPack: "price per pack （每包价格， user-given) for op=food; needs packGrams",
            gramsPerMinute: "stove burn grams per minute （每分钟多少克， user-given) for op=fuel; required, never built in",
            minutesPerBurn: "minutes per burn （一次烧几分钟， user-given) for op=fuel",
            burnsPerDay: "burns per day （每天烧几次， user-given) for op=fuel",
            canisterGrams: "grams per gas canister （气罐多少克， user label) for op=fuel",
            pricePerCanister: "price per canister （每罐价格， user-given) for op=fuel; needs canisterGrams",
            capacityPerTent: "people one tent sleeps （一顶睡几人， user label) for op=tent; required, never built in",
            rentalPricePerTentPerNight: "tent rental per tent per night （每顶每晚租金， user-given) for op=tent; needs nights",
            sharedKg: "shared gear kilograms （公用装备公斤， user-given) for op=pack",
            personalKgPerPerson: "personal gear kilograms per person （每人自己公斤， user-given) for op=pack",
            capacityKgPerPerson: "kilograms one person can carry （每人能背公斤， user-given) for op=pack; never built in",
            pricePerNight: "campsite price per night （营位每晚价格， user-given) for op=site",
            pricePerPersonPerNight: "price per person per night （每人每晚价格， user-given) for op=site; absent = 0, stated",
            otherFees: "other fees in total （其他费用， user-given) for op=site; absent = 0, stated",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, campingCalc);
}
