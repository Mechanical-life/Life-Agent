// loop162 capability batch: travel_calc — deterministic travel
// quantities （旅行计算 旅行 旅行预算 旅行要花多少钱 住宿分摊
// 酒店几个人分 汇率换算 换汇到手多少 行程时间 一天能逛几个
// 行李重量 行李超重多少 人均日均 每天人均多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 192-tool catalog covers recipe/coffee/garden/
// pet/3D-print/aquarium/sewing/camping/moving/wedding quantities,
// transit, parking, taxi, telecom, shipping, rent, deals and
// dining bills, but nothing does travel quantities: grep 旅行/旅游
// in every tool source hits nothing (transit_calc does commute
// passes, taxi_calc single rides, wedding_calc weddings).
// "玩 5 天住 4 晚、住宿每晚 400 吃饭每天 150 市内每天 40、
// 大交通 1200 门票 600 其他 300、3 个人共多少人均多少" /
// "一间房每晚 450 住 4 晚开 2 间 3 个人分每人多少" /
// "1000 外币、你给的汇率 1 外币换 7.2 本币、手续费 1% 再扣
// 28 到手多少" / "4 个景点每个逛 90 分钟、景点之间 30 分钟、
// 留 30 分钟缓冲、一天有 540 分钟够不够" / "2 件每件 8 公斤、
// 1 件 3.5 公斤、4 件每件 0.5 公斤、2 个箱子每箱限 10 公斤
// 超多少" / "共花 4650、5 天 3 个人、已付 1650 还剩多少"
// fall back to the model doing multiply-add-divide arithmetic in
// its head, where one slip is a budget short or a bag overweight
// at the counter.
// Rules (stated in results): NO hotel/food/ticket price, exchange
// rate, airline baggage limit, sightseeing pace or customary
// daily spend is built in — every day/night count, nightly/daily
// rate, fixed total, room count, exchange rate and direction,
// fee, stop count, minute figure, item weight and bag limit is
// the user's (their booking, their bank's rate, their airline's
// limit), never a market/customary default looked up or assumed;
// a missing figure refuses instead of guessing one (nights are
// never derived from days, rooms never assumed one, the exchange
// direction never assumed). This tool does arithmetic on the
// user's figures only: it does not judge whether a trip, hotel,
// rate, itinerary or packing list is worth it, enough or fairly
// priced, and says so. Units are named in the field and never
// converted silently (kgEach kilograms, minutesPerStop minutes,
// percents are percent points); minutes to hours is same-unit
// arithmetic, stated. The exchange rate is the user's own
// "1 foreign = rate home" figure — no live rate is fetched.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no travel, visa or vendor advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt162(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef162 { zh: string; fields: string[] }
const OPS162: Record<string, OpDef162> = {
  budget: { zh: "旅行预算", fields: ["days", "nights", "lodgingPerNight", "foodPerDay", "localPerDay", "transportTotal", "ticketsTotal", "otherTotal", "people", "currency"] },
  lodging: { zh: "住宿分摊", fields: ["roomPricePerNight", "nights", "rooms", "people", "depositTotal", "currency"] },
  fx: { zh: "汇率换算", fields: ["amount", "rate", "direction", "feePercent", "fixedFee"] },
  itinerary: { zh: "行程时间", fields: ["stops", "minutesPerStop", "travelMinutesBetween", "bufferMinutes", "availableMinutes"] },
  luggage: { zh: "行李重量", fields: ["itemCount1", "kgEach1", "itemCount2", "kgEach2", "itemCount3", "kgEach3", "limitKgPerBag", "bags"] },
  perday: { zh: "人均日均", fields: ["totalCost", "days", "people", "paidAlready", "currency"] },
};
const OP_ALIAS162: Record<string, string> = {
  budget: "budget", "旅行预算": "budget", "旅行要花多少钱": "budget", "旅游预算": "budget",
  lodging: "lodging", "住宿分摊": "lodging", "酒店几个人分": "lodging", "房费分摊": "lodging",
  fx: "fx", "汇率换算": "fx", "换汇到手多少": "fx", "外币换算": "fx",
  itinerary: "itinerary", "行程时间": "itinerary", "一天能逛几个": "itinerary", "景点时间": "itinerary",
  luggage: "luggage", "行李重量": "luggage", "行李超重多少": "luggage", "行李共多少公斤": "luggage",
  perday: "perday", "人均日均": "perday", "每天人均多少": "perday", "人均每天": "perday",
};
const DIRECTION162: Record<string, string> = {
  foreignToHome: "foreignToHome", foreign_to_home: "foreignToHome",
  "外币换本币": "foreignToHome", "外币到本币": "foreignToHome",
  homeToForeign: "homeToForeign", home_to_foreign: "homeToForeign",
  "本币换外币": "homeToForeign", "本币到外币": "homeToForeign",
};

const SPEC162: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  days: ["days", "天数", "玩几天"],
  nights: ["nights", "晚数", "住几晚"],
  lodgingPerNight: ["lodgingPerNight", "住宿每晚", "每晚住宿多少钱"],
  foodPerDay: ["foodPerDay", "吃饭每天", "每天吃饭多少钱"],
  localPerDay: ["localPerDay", "市内每天", "每天市内交通多少钱"],
  transportTotal: ["transportTotal", "大交通总价", "往返交通多少钱"],
  ticketsTotal: ["ticketsTotal", "门票总价", "门票共多少钱"],
  otherTotal: ["otherTotal", "其他总价", "其他共多少钱"],
  people: ["people", "人数", "几个人"],
  roomPricePerNight: ["roomPricePerNight", "一间房每晚", "每间每晚多少钱"],
  rooms: ["rooms", "房间数", "开几间房"],
  depositTotal: ["depositTotal", "押金总额", "押金共多少"],
  amount: ["amount", "换汇金额", "要换多少钱"],
  rate: ["rate", "汇率", "一外币换多少本币"],
  direction: ["direction", "换汇方向", "外币换本币还是本币换外币"],
  feePercent: ["feePercent", "手续费百分比", "手续费百分之几"],
  fixedFee: ["fixedFee", "固定手续费", "固定扣多少"],
  stops: ["stops", "景点数", "几个景点"],
  minutesPerStop: ["minutesPerStop", "每个景点几分钟", "每处逛几分钟"],
  travelMinutesBetween: ["travelMinutesBetween", "景点之间几分钟", "路上每段几分钟"],
  bufferMinutes: ["bufferMinutes", "缓冲分钟", "留几分钟缓冲"],
  availableMinutes: ["availableMinutes", "可用分钟", "一天有几分钟"],
  itemCount1: ["itemCount1", "第一类件数", "行李件数一"],
  kgEach1: ["kgEach1", "第一类每件公斤", "每件多少公斤一"],
  itemCount2: ["itemCount2", "第二类件数", "行李件数二"],
  kgEach2: ["kgEach2", "第二类每件公斤", "每件多少公斤二"],
  itemCount3: ["itemCount3", "第三类件数", "行李件数三"],
  kgEach3: ["kgEach3", "第三类每件公斤", "每件多少公斤三"],
  limitKgPerBag: ["limitKgPerBag", "每箱限重公斤", "一箱最多多少公斤"],
  bags: ["bags", "箱子数", "几个箱子"],
  totalCost: ["totalCost", "总花费", "共花多少"],
  paidAlready: ["paidAlready", "已付金额", "已经付了多少"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability162Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const travelCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC162, "travel_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC162, name, "travel_calc", "json");
    const present = Object.keys(SPEC162).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS162[key] ?? OP_ALIAS162[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS162).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (commute passes are transit_calc, single rides are taxi_calc, wedding quantities are wedding_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("amount", "rate", "direction", "feePercent", "fixedFee") && subset(OPS162.fx!.fields)) op = "fx";
      else if (has("itemCount1", "kgEach1", "itemCount2", "kgEach2", "itemCount3", "kgEach3", "limitKgPerBag", "bags") && subset(OPS162.luggage!.fields)) op = "luggage";
      else if (has("stops", "minutesPerStop", "travelMinutesBetween", "bufferMinutes", "availableMinutes") && subset(OPS162.itinerary!.fields)) op = "itinerary";
      else if (has("roomPricePerNight", "rooms", "depositTotal") && subset(OPS162.lodging!.fields)) op = "lodging";
      else if (has("lodgingPerNight", "foodPerDay", "localPerDay", "transportTotal", "ticketsTotal", "otherTotal") && subset(OPS162.budget!.fields)) op = "budget";
      else if (has("totalCost", "paidAlready") && subset(OPS162.perday!.fields)) op = "perday";
      if (!op)
        bad(`travel_calc needs op （类型，如 旅行预算/住宿分摊/汇率换算/行程时间/行李重量/人均日均） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS162[op!]!.zh}）`;
    }
    const def = OPS162[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt162(n)}; nothing was done`);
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
      case "budget": {
        need(["days"], "天数");
        const days = intOf("days", "天数", 1, 1e6);
        const hasLodging = field("lodgingPerNight") !== undefined;
        const hasNights = field("nights") !== undefined;
        if (hasLodging !== hasNights)
          bad(`lodgingPerNight + nights （住宿每晚+晚数） go together — nights are never derived from days and the nightly rate is never built in or guessed; nothing was done`);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        if (hasLodging) {
          const nights = intOf("nights", "晚数", 1, 1e6);
          const perNight = posOf("lodgingPerNight", "住宿每晚", 1e12);
          const sub = finite(nights * perNight, "nights and lodging per night");
          total = finite(total + sub, "budget parts"); components++;
          Object.assign(extra, { nights, lodgingPerNight: perNight, lodgingTotal: sub });
          parts.push(`住宿按你给的每晚 ${toolMoneyText(perNight, cur)} 住 ${nights} 晚共 ${toolMoneyText(sub, cur)}`);
        }
        for (const c of [
          { name: "foodPerDay", zh: "吃饭", totalKey: "foodTotal" },
          { name: "localPerDay", zh: "市内", totalKey: "localTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perDay = posOf(c.name, `${c.zh}每天`, 1e12);
          const sub = finite(days * perDay, "days and daily rate");
          total = finite(total + sub, "budget parts"); components++;
          extra[c.name] = perDay; extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每天 ${toolMoneyText(perDay, cur)} 共 ${days} 天共 ${toolMoneyText(sub, cur)}`);
        }
        for (const c of [
          { name: "transportTotal", zh: "大交通" },
          { name: "ticketsTotal", zh: "门票" },
          { name: "otherTotal", zh: "其他" },
        ]) {
          if (field(c.name) === undefined) continue;
          const sub = posOf(c.name, c.zh, 1e12);
          total = finite(total + sub, "budget parts"); components++;
          extra[c.name] = sub;
          parts.push(`${c.zh}按你给的共 ${toolMoneyText(sub, cur)}`);
        }
        if (!components)
          bad(`op=budget （旅行预算） needs at least one of lodgingPerNight+nights/foodPerDay/localPerDay/transportTotal/ticketsTotal/otherTotal （住宿每晚+晚数/吃饭每天/市内每天/大交通/门票/其他） — every price is yours to give and no hotel, food or ticket price is built in or guessed; nothing was done`);
        const people = field("people") === undefined ? undefined : intOf("people", "人数", 1, 1e6);
        Object.assign(details, { days, ...extra, total,
          perDay: total / days,
          ...(people !== undefined ? { people, perPerson: total / people,
            perPersonPerDay: total / people / days } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`玩 ${days} 天：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每天约 ${toolMoneyText(total / days, cur)}${people !== undefined ? `，${people} 个人人均约 ${toolMoneyText(total / people, cur)}、人均每天约 ${toolMoneyText(total / people / days, cur)}` : "（未给人数，人均未算并明说）"}`);
        lines.push("（天数、晚数、每晚/每天多少钱、各笔总价、人数都由你给，不内置任何酒店、餐饮、门票价表或习俗日均，晚数不从天数推；够不够花、值不值不判断）");
        break;
      }
      case "lodging": {
        need(["roomPricePerNight", "nights", "rooms"], "一间房每晚+晚数+房间数");
        const perNight = posOf("roomPricePerNight", "一间房每晚", 1e12);
        const nights = intOf("nights", "晚数", 1, 1e6);
        const rooms = intOf("rooms", "房间数", 1, 1e6);
        const total = finite(perNight * nights * rooms, "room price, nights and rooms");
        const people = field("people") === undefined ? undefined : intOf("people", "人数", 1, 1e6);
        const deposit = optRanged("depositTotal", "押金总额", 0, 1e12);
        Object.assign(details, { roomPricePerNight: perNight, nights, rooms, total,
          perRoomTotal: total / rooms,
          ...(people !== undefined ? { people, perPerson: total / people,
            perPersonPerNight: total / people / nights } : {}),
          ...(deposit !== undefined ? { depositTotal: deposit,
            upfrontTotal: finite(total + deposit, "total and deposit") } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一间房每晚 ${toolMoneyText(perNight, cur)}、住 ${nights} 晚、开 ${rooms} 间：房费共 ${toolMoneyText(total, cur)}（每间共约 ${toolMoneyText(total / rooms, cur)}）${people !== undefined ? `，${people} 个人分人均约 ${toolMoneyText(total / people, cur)}、人均每晚约 ${toolMoneyText(total / people / nights, cur)}` : "（未给人数，人均未算并明说）"}${deposit !== undefined ? `；押金按你给的共 ${toolMoneyText(deposit, cur)}，入住先付房费加押金共 ${toolMoneyText(total + deposit, cur)}（押金退不退、怎么退不判断）` : ""}`);
        lines.push("（每间每晚多少钱、晚数、房间数、人数、押金都由你给，不内置任何酒店价表，房间数不默认一间；房型、位置值不值不判断）");
        break;
      }
      case "fx": {
        need(["amount", "rate", "direction"], "换汇金额+汇率+换汇方向");
        const amount = posOf("amount", "换汇金额", 1e12);
        const rate = posOf("rate", "汇率", 1e9);
        const dirRaw = field("direction");
        const dirKey = typeof dirRaw === "string" ? dirRaw.trim() : "";
        const direction = DIRECTION162[dirKey] ?? DIRECTION162[dirKey.toLowerCase().replace(/[\s-]+/g, "_")];
        if (!direction)
          bad(`direction （换汇方向） must be foreignToHome （外币换本币） or homeToForeign （本币换外币） — the direction is never assumed; nothing was done`);
        const gross = finite(direction === "foreignToHome" ? amount * rate : amount / rate,
          "amount and rate");
        const feePercent = optRanged("feePercent", "手续费百分比", 0, 100);
        const fixedFee = optRanged("fixedFee", "固定手续费", 0, 1e12);
        const fee = finite(gross * (feePercent ?? 0) / 100 + (fixedFee ?? 0), "fees");
        const net = gross - fee;
        if (net <= 0)
          bad(`the given fees add up to at least the converted amount — nothing would be left; nothing was done`);
        Object.assign(details, { amount, rate, direction, gross,
          ...(feePercent !== undefined ? { feePercent } : {}),
          ...(fixedFee !== undefined ? { fixedFee } : {}),
          fee, net });
        lines.push(direction === "foreignToHome"
          ? `按你给的汇率 1 外币换 ${fmt162(rate)} 本币：${fmt162(amount)} 外币换成本币约 ${fmt162(gross)}${fee > 0 ? `，扣手续费约 ${fmt162(fee)}（${feePercent !== undefined ? `按你给的 ${fmt162(feePercent)}%` : ""}${feePercent !== undefined && fixedFee !== undefined ? " 加 " : ""}${fixedFee !== undefined ? `固定 ${fmt162(fixedFee)}` : ""}，都从换得的本币里扣）后到手约 ${fmt162(net)} 本币` : "（未给手续费，到手就是约 " + fmt162(net) + " 本币并明说）"}`
          : `按你给的汇率 1 外币换 ${fmt162(rate)} 本币：${fmt162(amount)} 本币换成外币约 ${fmt162(gross)}${fee > 0 ? `，扣手续费约 ${fmt162(fee)}（${feePercent !== undefined ? `按你给的 ${fmt162(feePercent)}%` : ""}${feePercent !== undefined && fixedFee !== undefined ? " 加 " : ""}${fixedFee !== undefined ? `固定 ${fmt162(fixedFee)}` : ""}，都从换得的外币里扣）后到手约 ${fmt162(net)} 外币` : "（未给手续费，到手就是约 " + fmt162(net) + " 外币并明说）"}`);
        lines.push("（金额、汇率、方向、手续费都由你给，汇率按 1 外币换多少本币算，不查实时汇率、不内置任何银行牌价或手续费制度；现在换划不划算不判断）");
        break;
      }
      case "itinerary": {
        need(["stops", "minutesPerStop"], "景点数+每个景点几分钟");
        const stops = intOf("stops", "景点数", 1, 1e6);
        const perStop = posOf("minutesPerStop", "每个景点几分钟", 1e9);
        const travelBetween = optPos("travelMinutesBetween", "景点之间几分钟", 1e9);
        if (travelBetween !== undefined && stops === 1)
          bad(`travelMinutesBetween （景点之间几分钟） with only 1 stop has no leg to price — give more stops or drop it; nothing was done`);
        const buffer = optRanged("bufferMinutes", "缓冲分钟", 0, 1e9);
        const available = optPos("availableMinutes", "可用分钟", 1e9);
        const stopMinutes = finite(stops * perStop, "stops and minutes per stop");
        const legs = stops - 1;
        const travelMinutes = travelBetween === undefined ? 0
          : finite(legs * travelBetween, "legs and travel minutes");
        const totalMinutes = finite(stopMinutes + travelMinutes + (buffer ?? 0),
          "itinerary minutes");
        const extra: Record<string, unknown> = {};
        let fitText = "（未给可用分钟，够不够未算并明说）";
        if (available !== undefined) {
          const remaining = available - totalMinutes;
          Object.assign(extra, { availableMinutes: available,
            remainingMinutes: remaining,
            utilizationPercent: totalMinutes / available * 100 });
          fitText = remaining >= 0
            ? `；按你给的可用 ${fmt162(available)} 分钟还剩约 ${fmt162(remaining)} 分钟（用上约 ${fmt162(totalMinutes / available * 100)}%）`
            : `；按你给的可用 ${fmt162(available)} 分钟还差约 ${fmt162(-remaining)} 分钟（要约 ${fmt162(totalMinutes / available * 100)}%）`;
        }
        Object.assign(details, { stops, minutesPerStop: perStop, stopMinutes,
          legs,
          ...(travelBetween !== undefined ? { travelMinutesBetween: travelBetween,
            travelMinutes } : {}),
          ...(buffer !== undefined ? { bufferMinutes: buffer } : {}),
          totalMinutes, totalHours: totalMinutes / 60, ...extra });
        lines.push(`${stops} 个景点、按你给的每个逛 ${fmt162(perStop)} 分钟共约 ${fmt162(stopMinutes)} 分钟${travelBetween !== undefined ? `，景点之间 ${legs} 段、按你给的每段 ${fmt162(travelBetween)} 分钟路上共约 ${fmt162(travelMinutes)} 分钟` : "（未给景点之间几分钟，路上时间未算并明说）"}${buffer !== undefined ? `，加你给的缓冲 ${fmt162(buffer)} 分钟` : ""}：共约 ${fmt162(totalMinutes)} 分钟（约 ${fmt162(totalMinutes / 60)} 小时）${fitText}`);
        lines.push("（景点数、每个逛几分钟、路上每段几分钟、缓冲、可用分钟都由你给，不内置任何景点游览时长或赶路速度；行程赶不赶、值不值得去不判断）");
        break;
      }
      case "luggage": {
        const tiers = [1, 2, 3].map((i) => ({
          i, countName: `itemCount${i}`, kgName: `kgEach${i}`,
        }));
        const given = tiers.filter((t) => field(t.countName) !== undefined || field(t.kgName) !== undefined);
        if (!given.length)
          bad(`op=luggage （行李重量） needs at least one itemCount1 + kgEach1 pair （第一类件数+第一类每件公斤） — the weights are yours to give and no item weight is built in or guessed; nothing was done`);
        let totalItems = 0;
        let totalKg = 0;
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        for (const t of given) {
          if (field(t.countName) === undefined || field(t.kgName) === undefined)
            bad(`op=luggage （行李重量） needs ${t.countName} + ${t.kgName} together （第${t.i}类件数+第${t.i}类每件公斤） — a missing figure is yours to give and is never built in or guessed; nothing was done`);
          const count = intOf(t.countName, `第${t.i}类件数`, 1, 1e6);
          const kgEach = posOf(t.kgName, `第${t.i}类每件公斤`, 1e9);
          const subtotal = finite(count * kgEach, "item count and kilograms each");
          totalItems += count;
          totalKg = finite(totalKg + subtotal, "luggage subtotals");
          extra[t.countName] = count;
          extra[t.kgName] = kgEach;
          extra[`tier${t.i}Kg`] = subtotal;
          parts.push(`第${t.i}类 ${count} 件每件 ${fmt162(kgEach)} 公斤共约 ${fmt162(subtotal)} 公斤`);
        }
        const hasLimit = field("limitKgPerBag") !== undefined;
        const hasBags = field("bags") !== undefined;
        if (hasLimit !== hasBags)
          bad(`limitKgPerBag + bags （每箱限重公斤+箱子数） go together — no airline baggage limit is built in or guessed; nothing was done`);
        let limitText = "（未给每箱限重和箱子数，超不超重未算并明说）";
        if (hasLimit) {
          const limit = posOf("limitKgPerBag", "每箱限重公斤", 1e9);
          const bags = intOf("bags", "箱子数", 1, 1e6);
          const allowance = finite(limit * bags, "limit and bags");
          const diff = totalKg - allowance;
          Object.assign(extra, { limitKgPerBag: limit, bags,
            allowanceKg: allowance, diffKg: diff,
            avgKgPerBag: totalKg / bags,
            utilizationPercent: totalKg / allowance * 100 });
          limitText = `；按你给的 ${bags} 个箱子每箱限 ${fmt162(limit)} 公斤共可装 ${fmt162(allowance)} 公斤，平均每箱约 ${fmt162(totalKg / bags)} 公斤（用上约 ${fmt162(totalKg / allowance * 100)}%），${diff > 0 ? `超约 ${fmt162(diff)} 公斤` : diff < 0 ? `还差约 ${fmt162(-diff)} 公斤装满` : "刚好装满"}`;
        }
        Object.assign(details, { ...extra, totalItems, totalKg });
        lines.push(`${parts.join("；")}；共 ${totalItems} 件，行李共约 ${fmt162(totalKg)} 公斤${limitText}`);
        lines.push("（各类件数、每件公斤、每箱限重、箱子数都由你给，不内置任何航空行李限重制度或物品重量；超重费多少、能不能带不判断）");
        break;
      }
      case "perday": {
        need(["totalCost", "days", "people"], "总花费+天数+人数");
        const totalCost = posOf("totalCost", "总花费", 1e12);
        const days = intOf("days", "天数", 1, 1e6);
        const people = intOf("people", "人数", 1, 1e6);
        const paid = optRanged("paidAlready", "已付金额", 0, 1e12);
        const extra: Record<string, unknown> = {};
        let paidText = "（未给已付金额，还剩多少未算并明说）";
        if (paid !== undefined) {
          const remaining = totalCost - paid;
          Object.assign(extra, { paidAlready: paid, remaining,
            remainingPerPerson: remaining / people,
            paidPercent: paid / totalCost * 100 });
          paidText = `；按你给的已付 ${toolMoneyText(paid, cur)}（约占 ${fmt162(paid / totalCost * 100)}%），${remaining >= 0 ? `还剩 ${toolMoneyText(remaining, cur)}` : `多付了 ${toolMoneyText(-remaining, cur)}`}，人均还剩约 ${toolMoneyText(remaining / people, cur)}`;
        }
        Object.assign(details, { totalCost, days, people,
          perPerson: totalCost / people, perDay: totalCost / days,
          perPersonPerDay: totalCost / people / days, ...extra,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`共花 ${toolMoneyText(totalCost, cur)}、${days} 天、${people} 个人：人均约 ${toolMoneyText(totalCost / people, cur)}，平均每天约 ${toolMoneyText(totalCost / days, cur)}，人均每天约 ${toolMoneyText(totalCost / people / days, cur)}${paidText}`);
        lines.push("（总花费、天数、人数、已付金额都由你给，不内置任何价表或习俗日均；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（天数、晚数、每晚/每天多少钱、各笔总价、房间数、汇率和方向、手续费、景点数和分钟数、行李件数公斤和每箱限重、总花费一律由你给，不内置任何酒店餐饮门票价表、实时汇率、银行牌价、航空行李限重、景点时长或习俗日均，不查价不查汇率；"
      + "单位都写在字段名里不偷换（公斤是公斤、分钟是分钟、百分比是百分点），分钟换小时是同单位直算；只算数，不判断值不值、够不够或价钱公不公道；通勤月卡是 transit_calc、单程打车是 taxi_calc、婚礼用量是 wedding_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "travel_calc",
    description: "Deterministic travel quantities — never work out multiply-add-divide arithmetic in your head （旅行计算 旅行 旅行预算 旅行要花多少钱 住宿分摊 酒店几个人分 汇率换算 换汇到手多少 行程时间 一天能逛几个 行李重量 行李超重多少 人均日均 每天人均多少）. No hotel/food/ticket price, exchange rate, airline baggage limit, sightseeing pace or customary daily spend built in: every day/night count, nightly/daily rate, fixed total, room count, exchange rate and direction, fee, stop count, minute figure, item weight and bag limit is the user's, and a missing figure refuses instead of guessing (nights never derived from days, rooms never assumed one, exchange direction never assumed). Arithmetic on the user's figures only — whether a trip, hotel, rate, itinerary or packing list is worth it, enough or fairly priced is not judged. Units are named in the field (kgEach kilograms, minutesPerStop minutes, percents are percent points); the rate is the user's own 1 foreign = rate home, no live rate fetched. op=budget days + at least one of lodgingPerNight+nights (paired), foodPerDay, localPerDay, transportTotal, ticketsTotal, otherTotal (+people) -> part subtotals, total, per day, per person and per person per day. op=lodging roomPricePerNight+nights+rooms (user-given, required) (+people, +depositTotal) -> total room cost, per room, per person and per person per night, upfront with deposit. op=fx amount+rate+direction foreignToHome/homeToForeign (user-given, required) (+feePercent, +fixedFee deducted from the converted amount) -> gross, fee and net received. op=itinerary stops+minutesPerStop (user-given, required) (+travelMinutesBetween over stops-1 legs, +bufferMinutes, +availableMinutes) -> stop/travel/total minutes and hours, remaining or shortfall and utilization percent. op=luggage at least one itemCountN+kgEachN pair, N=1..3 (+limitKgPerBag+bags paired) -> subtotal per tier, total items and kilograms, allowance, over/under and average per bag. op=perday totalCost+days+people (user-given, required) (+paidAlready) -> per person, per day, per person per day, remaining and paid percent. Missing op inferred only from an unambiguous field set. Commute passes transit_calc, single rides taxi_calc, wedding quantities wedding_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC162).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "budget 旅行预算， lodging 住宿分摊， fx 汇率换算， itinerary 行程时间， luggage 行李重量， perday 人均日均 (inferred from an unambiguous field set only)",
            days: "number of days （天数） for op=budget/perday",
            nights: "number of nights （晚数， user-given, never derived from days) for op=budget/lodging",
            lodgingPerNight: "lodging price per night （住宿每晚， user-given) for op=budget; needs nights, never built in",
            foodPerDay: "food spend per day （吃饭每天， user-given) for op=budget; never built in",
            localPerDay: "local transport per day （市内每天， user-given) for op=budget; never built in",
            transportTotal: "fixed long-distance transport total （大交通总价， user-given) for op=budget",
            ticketsTotal: "fixed tickets total （门票总价， user-given) for op=budget",
            otherTotal: "fixed other total （其他总价， user-given) for op=budget",
            people: "number of people （人数） for op=budget/lodging/perday",
            roomPricePerNight: "price per room per night （一间房每晚， user-given) for op=lodging; never built in",
            rooms: "number of rooms （房间数， user-given, never assumed one) for op=lodging",
            depositTotal: "total deposit （押金总额， user-given) for op=lodging",
            amount: "amount to convert （换汇金额） for op=fx",
            rate: "exchange rate as 1 foreign = rate home （汇率， user-given) for op=fx; no live rate fetched",
            direction: "foreignToHome 外币换本币 or homeToForeign 本币换外币 （换汇方向， required, never assumed) for op=fx",
            feePercent: "fee percent points of the converted amount （手续费百分比， user-given) for op=fx",
            fixedFee: "fixed fee deducted from the converted amount （固定手续费， user-given) for op=fx",
            stops: "number of stops （景点数） for op=itinerary",
            minutesPerStop: "minutes at each stop （每个景点几分钟， user-given) for op=itinerary; never built in",
            travelMinutesBetween: "travel minutes per leg between stops （景点之间几分钟， user-given) for op=itinerary; legs are stops-1",
            bufferMinutes: "buffer minutes （缓冲分钟， user-given) for op=itinerary",
            availableMinutes: "available minutes （可用分钟， user-given) for op=itinerary",
            itemCount1: "items in tier 1 （第一类件数） for op=luggage; needs kgEach1",
            kgEach1: "kilograms per item in tier 1 （第一类每件公斤， user-given) for op=luggage; never built in",
            itemCount2: "items in tier 2 （第二类件数） for op=luggage; needs kgEach2",
            kgEach2: "kilograms per item in tier 2 （第二类每件公斤， user-given) for op=luggage; never built in",
            itemCount3: "items in tier 3 （第三类件数） for op=luggage; needs kgEach3",
            kgEach3: "kilograms per item in tier 3 （第三类每件公斤， user-given) for op=luggage; never built in",
            limitKgPerBag: "kilogram limit per bag （每箱限重公斤， user-given) for op=luggage; needs bags, no airline limit built in",
            bags: "number of bags （箱子数） for op=luggage; needs limitKgPerBag",
            totalCost: "total cost （总花费， user-given) for op=perday",
            paidAlready: "amount already paid （已付金额， user-given) for op=perday",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, travelCalc);
}
