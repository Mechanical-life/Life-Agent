// loop160 capability batch: moving_calc — deterministic moving
// quantities （搬家计算 搬家 家具体积 占多少立方 纸箱几箱
// 要几个箱子 重量趟次 拉几趟 打包材料 胶带几卷 人工费用
// 工人多少钱 运输费用 搬家多少钱）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 190-tool catalog covers recipe/coffee/garden/
// pet/3D-print/aquarium/sewing/camping quantities, transit,
// parking, taxi, telecom, shipping, rent, deals and dining
// bills, but nothing does moving quantities: grep 搬家/搬家计算
// in every tool source hits nothing (shipping_calc prices a
// parcel, rent_calc splits rent, solid_calc does bare solids).
// "沙发 200x90x80 厘米两件共多少立方、货车一趟能装 1.5 立方
// 拉几趟" / "东西共 1250 升、一箱装 60 升要几箱多少钱" /
// "共 850 公斤、一趟拉 300 公斤拉几趟" / "21 箱、每箱胶带
// 3 米气泡膜 2 米、胶带一卷 50 米气泡膜一卷 30 米各买几卷"
// / "3 个工人干 4.5 小时、每人每小时 60 共多少钱" /
// "18 公里每公里 6 元、起步 100、5 层每层 20、拉 2 趟共
// 多少" fall back to the model doing volume, ceiling and
// per-trip arithmetic in its head, where one slip is a truck
// booked a trip short or boxes bought short.
// Rules (stated in results): NO box size, truck capacity,
// tape/film per box, labour rate, per-kilometre or per-floor
// price is built in — every size, capacity, rate and price is
// the user's (their tape measure, their box/truck label, their
// mover's quote), never a customary default (no standard box,
// no standard truck) looked up or assumed; a missing size/
// capacity/rate/price refuses instead of guessing one. This
// tool does arithmetic on the user's figures only: it does not
// judge whether a load fits through a door, is safe to carry,
// or is priced fairly, and says so. Units are named in the
// field and never converted silently (lengthCm centimetres,
// totalVolumeLiters litres, totalKg kilograms, distanceKm
// kilometres); centimetres cubed to cubic metres and litres
// stay litres, never turned into kilograms. Boxes/trips/rolls
// to buy or run are ceilings, stated. Unknown / credential-
// shaped / unrelated fields refuse by name (credential check
// via the D85 toolSpecGuard core, which reads the credential-
// field leaf), credential values never echoed, parameter
// errors never echo the raw string, names echo only in safe
// shape.
// Arithmetic only — no mover, route or safety advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt160(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef160 { zh: string; fields: string[] }
const OPS160: Record<string, OpDef160> = {
  volume: { zh: "家具体积", fields: ["lengthCm", "widthCm", "heightCm", "quantity", "truckCapacityM3"] },
  boxes: { zh: "纸箱数量", fields: ["totalVolumeLiters", "boxVolumeLiters", "pricePerBox", "currency"] },
  weight: { zh: "重量趟次", fields: ["totalKg", "capacityKgPerTrip", "pricePerTrip", "currency"] },
  packing: { zh: "打包材料", fields: ["boxes", "tapeMetersPerBox", "tapeRollMeters", "pricePerTapeRoll", "bubbleMetersPerBox", "bubbleRollMeters", "pricePerBubbleRoll", "currency"] },
  crew: { zh: "人工费用", fields: ["workers", "hours", "ratePerWorkerPerHour", "otherFees", "currency"] },
  transport: { zh: "运输费用", fields: ["distanceKm", "pricePerKm", "baseFee", "floors", "pricePerFloor", "trips", "otherFees", "currency"] },
};
const OP_ALIAS160: Record<string, string> = {
  volume: "volume", "家具体积": "volume", "占多少立方": "volume", "体积多少": "volume",
  boxes: "boxes", "纸箱数量": "boxes", "纸箱几箱": "boxes", "要几个箱子": "boxes",
  weight: "weight", "重量趟次": "weight", "拉几趟": "weight", "几趟拉完": "weight",
  packing: "packing", "打包材料": "packing", "胶带几卷": "packing", "打包用量": "packing",
  crew: "crew", "人工费用": "crew", "工人多少钱": "crew", "人工多少钱": "crew",
  transport: "transport", "运输费用": "transport", "搬家多少钱": "transport", "运费多少": "transport",
};

const SPEC160: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  lengthCm: ["lengthCm", "长厘米", "长度厘米"],
  widthCm: ["widthCm", "宽厘米", "宽度厘米"],
  heightCm: ["heightCm", "高厘米", "高度厘米"],
  quantity: ["quantity", "件数", "几件"],
  truckCapacityM3: ["truckCapacityM3", "货车一趟立方", "一趟能装立方"],
  totalVolumeLiters: ["totalVolumeLiters", "东西共多少升", "总升数"],
  boxVolumeLiters: ["boxVolumeLiters", "一箱多少升", "纸箱升数"],
  pricePerBox: ["pricePerBox", "每箱价格", "一个箱子多少钱"],
  totalKg: ["totalKg", "共多少公斤", "总重量公斤"],
  capacityKgPerTrip: ["capacityKgPerTrip", "一趟拉多少公斤", "每趟公斤"],
  pricePerTrip: ["pricePerTrip", "每趟价格", "一趟多少钱"],
  boxes: ["boxes", "箱数", "共几箱"],
  tapeMetersPerBox: ["tapeMetersPerBox", "每箱胶带米", "一箱胶带多少米"],
  tapeRollMeters: ["tapeRollMeters", "胶带一卷多少米", "胶带卷米数"],
  pricePerTapeRoll: ["pricePerTapeRoll", "每卷胶带价格", "胶带一卷多少钱"],
  bubbleMetersPerBox: ["bubbleMetersPerBox", "每箱气泡膜米", "一箱气泡膜多少米"],
  bubbleRollMeters: ["bubbleRollMeters", "气泡膜一卷多少米", "气泡膜卷米数"],
  pricePerBubbleRoll: ["pricePerBubbleRoll", "每卷气泡膜价格", "气泡膜一卷多少钱"],
  workers: ["workers", "工人数", "几个工人"],
  hours: ["hours", "小时数", "干几小时"],
  ratePerWorkerPerHour: ["ratePerWorkerPerHour", "每人每小时价格", "工人时薪"],
  otherFees: ["otherFees", "其他费用", "杂费"],
  distanceKm: ["distanceKm", "距离公里", "多少公里"],
  pricePerKm: ["pricePerKm", "每公里价格", "一公里多少钱"],
  baseFee: ["baseFee", "起步费", "起步价"],
  floors: ["floors", "楼层数", "几层楼"],
  pricePerFloor: ["pricePerFloor", "每层价格", "一层多少钱"],
  trips: ["trips", "趟数", "拉几趟数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability160Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const movingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC160, "moving_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC160, name, "moving_calc", "json");
    const present = Object.keys(SPEC160).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS160[key] ?? OP_ALIAS160[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS160).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (parcels are shipping_calc, rent is rent_calc, dining bills are bill_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("lengthCm", "widthCm", "heightCm", "truckCapacityM3") && subset(OPS160.volume!.fields)) op = "volume";
      else if (has("totalVolumeLiters", "boxVolumeLiters", "pricePerBox") && subset(OPS160.boxes!.fields)) op = "boxes";
      else if (has("totalKg", "capacityKgPerTrip") && subset(OPS160.weight!.fields)) op = "weight";
      else if (has("tapeMetersPerBox", "tapeRollMeters", "pricePerTapeRoll", "bubbleMetersPerBox", "bubbleRollMeters", "pricePerBubbleRoll") && subset(OPS160.packing!.fields)) op = "packing";
      else if (has("workers", "ratePerWorkerPerHour") && subset(OPS160.crew!.fields)) op = "crew";
      else if (has("distanceKm", "pricePerKm", "baseFee", "floors", "pricePerFloor") && subset(OPS160.transport!.fields)) op = "transport";
      if (!op)
        bad(`moving_calc needs op （类型，如 家具体积/纸箱数量/重量趟次/打包材料/人工费用/运输费用） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS160[op!]!.zh}）`;
    }
    const def = OPS160[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt160(n)}; nothing was done`);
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
      case "volume": {
        need(["lengthCm", "widthCm", "heightCm"], "长厘米+宽厘米+高厘米");
        const lengthCm = posOf("lengthCm", "长厘米", 1e9);
        const widthCm = posOf("widthCm", "宽厘米", 1e9);
        const heightCm = posOf("heightCm", "高厘米", 1e9);
        const quantity = field("quantity") === undefined ? 1 : intOf("quantity", "件数", 1, 1e6);
        const eachM3 = finite(lengthCm * widthCm * heightCm / 1e6, "length, width and height");
        const totalM3 = finite(eachM3 * quantity, "each volume and quantity");
        const truckCapacityM3 = optPos("truckCapacityM3", "货车一趟立方", 1e12);
        const extra: Record<string, unknown> = {};
        let truckText = "（未给货车一趟能装多少立方，拉几趟未算并明说）";
        if (truckCapacityM3 !== undefined) {
          const trips = ceilEps(totalM3 / truckCapacityM3);
          Object.assign(extra, { truckCapacityM3, trips,
            capacityM3: trips * truckCapacityM3,
            spareM3: trips * truckCapacityM3 - totalM3,
            utilizationPercent: totalM3 / (trips * truckCapacityM3) * 100 });
          truckText = `；按你给的货车一趟能装 ${fmt160(truckCapacityM3)} 立方要拉 ${trips} 趟（向上取整，共能装约 ${fmt160(trips * truckCapacityM3)} 立方，多出约 ${fmt160(trips * truckCapacityM3 - totalM3)} 立方，装载用上约 ${fmt160(totalM3 / (trips * truckCapacityM3) * 100)}%）`;
        }
        Object.assign(details, { lengthCm, widthCm, heightCm, quantity,
          eachM3, totalM3, totalLiters: totalM3 * 1000, ...extra });
        lines.push(`按你给的长 ${fmt160(lengthCm)} 厘米、宽 ${fmt160(widthCm)} 厘米、高 ${fmt160(heightCm)} 厘米${field("quantity") === undefined ? "（未给件数，按 1 件算并明说）" : `、${quantity} 件`}：每件约 ${fmt160(eachM3)} 立方，共约 ${fmt160(totalM3)} 立方（约 ${fmt160(totalM3 * 1000)} 升）${truckText}`);
        lines.push("（长宽高、件数、货车一趟能装多少立方都由你给，不内置任何家具或货车规格；厘米立方换立方米、立方换升是同单位直算，进不进得了门、叠不叠得上不判断）");
        break;
      }
      case "boxes": {
        strayCurrency(["pricePerBox"]);
        need(["totalVolumeLiters", "boxVolumeLiters"], "东西共多少升+一箱多少升");
        const totalVolumeLiters = posOf("totalVolumeLiters", "东西共多少升", 1e12);
        const boxVolumeLiters = posOf("boxVolumeLiters", "一箱多少升", 1e12);
        const boxes = ceilEps(totalVolumeLiters / boxVolumeLiters);
        const pricePerBox = optRanged("pricePerBox", "每箱价格", 0, 1e12);
        Object.assign(details, { totalVolumeLiters, boxVolumeLiters, boxes,
          capacityLiters: boxes * boxVolumeLiters,
          spareLiters: boxes * boxVolumeLiters - totalVolumeLiters,
          ...(pricePerBox !== undefined
            ? { pricePerBox, totalPrice: boxes * pricePerBox,
                ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push(`东西共约 ${fmt160(totalVolumeLiters)} 升、按你给的一箱装 ${fmt160(boxVolumeLiters)} 升：要 ${boxes} 箱（向上取整，共能装约 ${fmt160(boxes * boxVolumeLiters)} 升，多出约 ${fmt160(boxes * boxVolumeLiters - totalVolumeLiters)} 升容量）${pricePerBox !== undefined ? `，按你给的每箱 ${toolMoneyText(pricePerBox, cur)} 共 ${toolMoneyText(boxes * pricePerBox, cur)}` : "（未给每箱价格，箱子多少钱未算并明说）"}`);
        lines.push("（东西共多少升、一箱多少升、每箱价格都由你给，不内置任何纸箱规格或价表；升是升，不替你换成公斤，装得下装不下、压不压坏不判断）");
        break;
      }
      case "weight": {
        strayCurrency(["pricePerTrip"]);
        need(["totalKg", "capacityKgPerTrip"], "共多少公斤+一趟拉多少公斤");
        const totalKg = posOf("totalKg", "共多少公斤", 1e12);
        const capacityKgPerTrip = posOf("capacityKgPerTrip", "一趟拉多少公斤", 1e12);
        const trips = ceilEps(totalKg / capacityKgPerTrip);
        const lastTripKg = totalKg - (trips - 1) * capacityKgPerTrip;
        const pricePerTrip = optRanged("pricePerTrip", "每趟价格", 0, 1e12);
        Object.assign(details, { totalKg, capacityKgPerTrip, trips,
          capacityKg: trips * capacityKgPerTrip,
          spareKg: trips * capacityKgPerTrip - totalKg,
          avgKgPerTrip: totalKg / trips, lastTripKg,
          ...(pricePerTrip !== undefined
            ? { pricePerTrip, totalPrice: trips * pricePerTrip,
                ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push(`共约 ${fmt160(totalKg)} 公斤、按你给的一趟拉 ${fmt160(capacityKgPerTrip)} 公斤：要拉 ${trips} 趟（向上取整，共能拉约 ${fmt160(trips * capacityKgPerTrip)} 公斤，多出约 ${fmt160(trips * capacityKgPerTrip - totalKg)} 公斤余量；平均每趟约 ${fmt160(totalKg / trips)} 公斤，按先装满算最后一趟约 ${fmt160(lastTripKg)} 公斤）${pricePerTrip !== undefined ? `，按你给的每趟 ${toolMoneyText(pricePerTrip, cur)} 共 ${toolMoneyText(trips * pricePerTrip, cur)}` : "（未给每趟价格，拉货多少钱未算并明说）"}`);
        lines.push("（共多少公斤、一趟拉多少公斤、每趟价格都由你给，不内置任何货车载重或价表；超不超载、搬不搬得动不判断）");
        break;
      }
      case "packing": {
        strayCurrency(["pricePerTapeRoll", "pricePerBubbleRoll"]);
        need(["boxes"], "箱数");
        const boxes = intOf("boxes", "箱数", 1, 1e6);
        const tapeMetersPerBox = optPos("tapeMetersPerBox", "每箱胶带米", 1e9);
        const bubbleMetersPerBox = optPos("bubbleMetersPerBox", "每箱气泡膜米", 1e9);
        if (tapeMetersPerBox === undefined && bubbleMetersPerBox === undefined)
          bad(`op=packing （打包材料） needs tapeMetersPerBox （每箱胶带米） and/or bubbleMetersPerBox （每箱气泡膜米） — the per-box amount is yours to give and is never built in or guessed; nothing was done`);
        const material = (zh: string, perBox: number | undefined,
          rollName: string, rollZh: string, priceName: string, priceZh: string,
          keys: { total: string; rolls: string; leftover: string; price: string }) => {
          const rollMeters = optPos(rollName, rollZh, 1e12);
          const pricePerRoll = optRanged(priceName, priceZh, 0, 1e12);
          if (perBox === undefined && (rollMeters !== undefined || pricePerRoll !== undefined))
            bad(`${rollName}/${priceName} (${zh}) needs the per-box metres first — the per-box amount is not guessed; nothing was done`);
          if (pricePerRoll !== undefined && rollMeters === undefined)
            bad(`${priceName} (${priceZh}) needs ${rollName} (${rollZh}) — the roll size is not guessed; nothing was done`);
          if (perBox === undefined) return { text: `（未给每箱${zh}多少米，${zh}未算并明说）`, extra: {} as Record<string, unknown>, price: undefined as number | undefined };
          const totalMeters = finite(boxes * perBox, "boxes and per-box metres");
          const extra: Record<string, unknown> = { [keys.total]: totalMeters };
          let text = `${zh}共约 ${fmt160(totalMeters)} 米`;
          let price: number | undefined;
          if (rollMeters !== undefined) {
            const rolls = ceilEps(totalMeters / rollMeters);
            Object.assign(extra, { [keys.rolls]: rolls,
              [keys.leftover]: rolls * rollMeters - totalMeters });
            text += `，按你给的一卷 ${fmt160(rollMeters)} 米要买 ${rolls} 卷（向上取整，多出约 ${fmt160(rolls * rollMeters - totalMeters)} 米）`;
            if (pricePerRoll !== undefined) {
              price = rolls * pricePerRoll;
              Object.assign(extra, { [keys.price]: price });
              text += `共 ${toolMoneyText(price, cur)}`;
            }
          } else {
            text += `（未给${zh}一卷多少米，买几卷未算并明说）`;
          }
          return { text, extra, price };
        };
        const tape = material("胶带", tapeMetersPerBox, "tapeRollMeters", "胶带一卷多少米",
          "pricePerTapeRoll", "每卷胶带价格",
          { total: "tapeTotalMeters", rolls: "tapeRolls", leftover: "tapeLeftoverMeters", price: "tapeTotalPrice" });
        const bubble = material("气泡膜", bubbleMetersPerBox, "bubbleRollMeters", "气泡膜一卷多少米",
          "pricePerBubbleRoll", "每卷气泡膜价格",
          { total: "bubbleTotalMeters", rolls: "bubbleRolls", leftover: "bubbleLeftoverMeters", price: "bubbleTotalPrice" });
        const priced = [tape.price, bubble.price].filter((x): x is number => x !== undefined);
        const bothPriced = tape.price !== undefined && bubble.price !== undefined;
        Object.assign(details, { boxes,
          ...(tapeMetersPerBox !== undefined ? { tapeMetersPerBox } : {}),
          ...(bubbleMetersPerBox !== undefined ? { bubbleMetersPerBox } : {}),
          ...tape.extra, ...bubble.extra,
          ...(priced.length ? { pricedTotal: priced.reduce((x, y) => x + y, 0),
            ...(cur ? { currency: cur } : {}) } : {}) });
        lines.push(`${boxes} 箱：${tape.text}；${bubble.text}${priced.length ? `；${bothPriced ? "两样" : "已给价的那样"}共 ${toolMoneyText(priced.reduce((x, y) => x + y, 0), cur)}` : ""}`);
        lines.push("（箱数、每箱胶带/气泡膜多少米、一卷多少米、每卷价格都由你给，不内置任何打包用量或卷规格；封得牢不牢、护不护得住不判断）");
        break;
      }
      case "crew": {
        strayCurrency(["ratePerWorkerPerHour", "otherFees"]);
        need(["workers", "hours", "ratePerWorkerPerHour"], "工人数+小时数+每人每小时价格");
        const workers = intOf("workers", "工人数", 1, 1e6);
        const hours = posOf("hours", "小时数", 1e9);
        const ratePerWorkerPerHour = ranged("ratePerWorkerPerHour", "每人每小时价格", 0, 1e12);
        const otherFees = optRanged("otherFees", "其他费用", 0, 1e12) ?? 0;
        const workerHours = finite(workers * hours, "workers and hours");
        const laborTotal = finite(workerHours * ratePerWorkerPerHour, "worker-hours and rate");
        const total = finite(laborTotal + otherFees, "labour and other fees");
        Object.assign(details, { workers, hours, ratePerWorkerPerHour,
          otherFees, workerHours, laborTotal, total,
          perWorker: total / workers,
          ...(cur ? { currency: cur } : {}) });
        lines.push(`${workers} 个工人干 ${fmt160(hours)} 小时、按你给的每人每小时 ${toolMoneyText(ratePerWorkerPerHour, cur)}：共 ${fmt160(workerHours)} 工时，人工共 ${toolMoneyText(laborTotal, cur)}${otherFees > 0 ? `，加你给的其他费用 ${toolMoneyText(otherFees, cur)}` : "（未给其他费用，按零算并明说）"}，一共 ${toolMoneyText(total, cur)}，平均每人约 ${toolMoneyText(total / workers, cur)}`);
        lines.push("（工人数、小时数、每人每小时价格、其他费用都由你给，不内置任何人工价表、不查价；加班、夜间、拆装要算就并进其他费用）");
        break;
      }
      case "transport": {
        strayCurrency(["pricePerKm", "baseFee", "pricePerFloor", "otherFees"]);
        need(["distanceKm", "pricePerKm"], "距离公里+每公里价格");
        const distanceKm = posOf("distanceKm", "距离公里", 1e9);
        const pricePerKm = ranged("pricePerKm", "每公里价格", 0, 1e12);
        const baseFee = optRanged("baseFee", "起步费", 0, 1e12) ?? 0;
        const hasFloors = field("floors") !== undefined;
        const hasFloorPrice = field("pricePerFloor") !== undefined;
        if (hasFloors && !hasFloorPrice)
          bad(`floors （楼层数） needs pricePerFloor （每层价格） — the per-floor price is not guessed; nothing was done`);
        if (hasFloorPrice && !hasFloors)
          bad(`pricePerFloor （每层价格） needs floors （楼层数） — the floors are not guessed; nothing was done`);
        const floors = hasFloors ? intOf("floors", "楼层数", 0, 1e6) : 0;
        const pricePerFloor = hasFloorPrice ? ranged("pricePerFloor", "每层价格", 0, 1e12) : 0;
        const trips = field("trips") === undefined ? 1 : intOf("trips", "趟数", 1, 1e6);
        const otherFees = optRanged("otherFees", "其他费用", 0, 1e12) ?? 0;
        const distanceTotal = finite(distanceKm * pricePerKm, "distance and per-kilometre price");
        const floorTotal = finite(floors * pricePerFloor, "floors and per-floor price");
        const perTrip = finite(baseFee + distanceTotal + floorTotal, "base, distance and floor fees");
        const total = finite(perTrip * trips + otherFees, "per-trip fees, trips and other fees");
        Object.assign(details, { distanceKm, pricePerKm, baseFee, floors,
          pricePerFloor, trips, otherFees, distanceTotal, floorTotal,
          perTrip, total, ...(cur ? { currency: cur } : {}) });
        lines.push(`每趟 ${fmt160(distanceKm)} 公里、按你给的每公里 ${toolMoneyText(pricePerKm, cur)} 里程共 ${toolMoneyText(distanceTotal, cur)}${baseFee > 0 ? `，加你给的起步费 ${toolMoneyText(baseFee, cur)}` : "（未给起步费，按零算并明说）"}${hasFloors ? `，加你给的 ${floors} 层每层 ${toolMoneyText(pricePerFloor, cur)} 共 ${toolMoneyText(floorTotal, cur)}` : "（未给楼层和每层价格，楼层费按零算并明说）"}，每趟共 ${toolMoneyText(perTrip, cur)}${field("trips") === undefined ? "（未给趟数，按 1 趟算并明说）" : `，拉 ${trips} 趟共 ${toolMoneyText(perTrip * trips, cur)}`}${otherFees > 0 ? `，加你给的其他费用 ${toolMoneyText(otherFees, cur)}` : "（未给其他费用，按零算并明说）"}，一共 ${toolMoneyText(total, cur)}`);
        lines.push("（距离、每公里价格、起步费、楼层、每层价格、趟数、其他费用都由你给，不内置任何搬家价表、不查价；距离是每趟的，空驶、等待、高速费要算就并进其他费用）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（家具尺寸、货车一趟立方/公斤、纸箱升数、每箱胶带/气泡膜米数、卷规格、人工时薪、每公里/每层价格一律由你给，不内置任何家具/纸箱/货车规格、打包用量、载重标准或搬家价表，不查价；"
      + "单位都写在字段名里不偷换（厘米/升/公斤/米/公里），升不替你换成公斤；只算数，不判断装不装得下、搬不搬得动或价钱公不公道；包裹物流是 shipping_calc、房租合租是 rent_calc、聚餐分账是 bill_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "moving_calc",
    description: "Deterministic moving quantities — never work out volume, ceiling or per-trip arithmetic in your head （搬家计算 搬家 家具体积 占多少立方 纸箱几箱 要几个箱子 重量趟次 拉几趟 打包材料 胶带几卷 人工费用 工人多少钱 运输费用 搬家多少钱）. No box size, truck capacity, tape or film per box, labour rate, per-kilometre or per-floor price built in: every size, capacity, rate and price is the user's (tape measure, box/truck label, mover quote), and a missing size/capacity/rate/price refuses instead of guessing (no standard box or truck assumed). Arithmetic on the user's figures only — whether a load fits, is safe to carry or fairly priced is not judged. Units are named in the field (lengthCm centimetres, totalVolumeLiters litres, totalKg kilograms, distanceKm kilometres); litres are never turned into kilograms. op=volume lengthCm+widthCm+heightCm (+quantity, absent = 1 stated; +truckCapacityM3) -> cubic metres each and total, litres, trips (ceiling), spare capacity and utilization percent. op=boxes totalVolumeLiters+boxVolumeLiters (user-given, required) (+pricePerBox) -> boxes (ceiling), capacity and spare litres, price. op=weight totalKg+capacityKgPerTrip (user-given, required) (+pricePerTrip) -> trips (ceiling), spare kilograms, average and last-trip kilograms, price. op=packing boxes+tapeMetersPerBox and/or bubbleMetersPerBox (user-given, at least one required) (+tapeRollMeters/+pricePerTapeRoll, +bubbleRollMeters/+pricePerBubbleRoll; price needs roll size) -> total metres, rolls (ceiling), leftover metres and price. op=crew workers+hours+ratePerWorkerPerHour (user-given, required) (+otherFees, absent = 0 stated) -> worker-hours, labour total, grand total and per worker. op=transport distanceKm+pricePerKm (user-given, required) (+baseFee, +floors+pricePerFloor together, +trips absent = 1 stated, +otherFees) -> distance/floor fees, per-trip and grand total. Missing op inferred only from an unambiguous field set. Parcels shipping_calc, rent rent_calc, dining bills bill_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC160).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "volume 家具体积， boxes 纸箱数量， weight 重量趟次， packing 打包材料， crew 人工费用， transport 运输费用 (inferred from an unambiguous field set only)",
            lengthCm: "length in centimetres （长厘米， user-measured) for op=volume",
            widthCm: "width in centimetres （宽厘米， user-measured) for op=volume",
            heightCm: "height in centimetres （高厘米， user-measured) for op=volume",
            quantity: "number of pieces （件数） for op=volume; absent = 1, stated",
            truckCapacityM3: "cubic metres one truck trip holds （货车一趟立方， user label) for op=volume; never built in",
            totalVolumeLiters: "total litres of belongings （东西共多少升， user-given) for op=boxes",
            boxVolumeLiters: "litres one box holds （一箱多少升， user label) for op=boxes; required, never built in",
            pricePerBox: "price per box （每箱价格， user-given) for op=boxes",
            totalKg: "total kilograms （共多少公斤， user-given) for op=weight",
            capacityKgPerTrip: "kilograms one trip carries （一趟拉多少公斤， user label) for op=weight; required, never built in",
            pricePerTrip: "price per trip （每趟价格， user-given) for op=weight",
            boxes: "number of boxes （箱数） for op=packing",
            tapeMetersPerBox: "tape metres per box （每箱胶带米， user-given) for op=packing; never built in",
            tapeRollMeters: "metres per tape roll （胶带一卷多少米， user label) for op=packing",
            pricePerTapeRoll: "price per tape roll （每卷胶带价格， user-given) for op=packing; needs tapeRollMeters",
            bubbleMetersPerBox: "bubble-wrap metres per box （每箱气泡膜米， user-given) for op=packing; never built in",
            bubbleRollMeters: "metres per bubble-wrap roll （气泡膜一卷多少米， user label) for op=packing",
            pricePerBubbleRoll: "price per bubble-wrap roll （每卷气泡膜价格， user-given) for op=packing; needs bubbleRollMeters",
            workers: "number of workers （工人数） for op=crew",
            hours: "hours worked （小时数） for op=crew",
            ratePerWorkerPerHour: "price per worker per hour （每人每小时价格， user-given) for op=crew; required, never built in",
            otherFees: "other fees in total （其他费用， user-given) for op=crew/transport; absent = 0, stated",
            distanceKm: "kilometres per trip （距离公里， user-given) for op=transport",
            pricePerKm: "price per kilometre （每公里价格， user-given) for op=transport; required, never built in",
            baseFee: "base fee per trip （起步费， user-given) for op=transport; absent = 0, stated",
            floors: "floors to carry （楼层数） for op=transport; needs pricePerFloor",
            pricePerFloor: "price per floor per trip （每层价格， user-given) for op=transport; needs floors",
            trips: "number of trips （趟数） for op=transport; absent = 1, stated",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, movingCalc);
}
