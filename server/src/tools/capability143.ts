// loop143 capability batch: shipping_calc — deterministic parcel /
// carton / pallet / freight arithmetic （体积重 计费重 多件计费重
// 装箱数量 托盘堆码 运费估算 首重续重） — zero new dependencies,
// no credentials/cost/network, read-only (returns text, writes no
// file).
// Gap evidence: the 173-tool catalog converts bare units
// (convert_units), does shape volume (geometry_calc/solid_calc),
// renovation quantities (home_calc) and money maths (finance_calc),
// but nothing knows parcels: "60x40x40 的箱子实重 8kg，体积重和
// 计费重多少" / "三件货分别按件取大还是合起来取大差多少" /
// "30x20x10 的货一箱能装几个、100 个要几箱" / "箱子码托盘一托
// 多少箱" / "首重 1kg 12 元、续重每公斤 4 元、3.2kg 按 0.5 进位
// 运费多少" fall back to the model doing divisor, floor-grid and
// ceil-step arithmetic in its head, where one slip changes the
// weight a shipment is billed at.
// Rules (stated in results): NO carrier's figures are built in —
// the volumetric divisor (cm3/kg, 5000/6000/... differs by carrier
// and service), first/additional prices and the billing step are
// always given by the user, never defaulted; a missing divisor or
// price refuses instead of assuming one. Chargeable weight is
// max(actual, volumetric) per parcel; the multi-parcel total sums
// per-parcel maxima, and the combined max-of-sums is shown only as
// a comparison when every actual weight is given. Carton/pallet
// counts are an axis-aligned same-orientation grid (all 6
// orientations tried unless allowRotate=false) — mixed-orientation
// nesting, padding and compression are not modelled and are stated
// as such; carton dims are the usable inner dims the user gives.
// Freight without a stepKg is exact (no rounding invented); with
// one, only the additional weight ceils to the step. Unknown/
// credential-shaped/unrelated fields refuse by name (credential
// check via the D85 toolSpecGuard core, which reads the
// credential-field leaf), credential values never echoed, parameter
// errors never echo the raw string, parcel names echo only in safe
// shape. Arithmetic only — no carrier choice, customs or
// restricted-goods advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolBoolChecked, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt143(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef143 { zh: string; fields: string[] }
const OPS143: Record<string, OpDef143> = {
  volumetric: { zh: "体积重计费重", fields: ["lengthCm", "widthCm", "heightCm", "divisor", "actualWeightKg", "quantity"] },
  parcels: { zh: "多件计费重", fields: ["parcels", "divisor"] },
  carton: { zh: "装箱数量", fields: ["itemLengthCm", "itemWidthCm", "itemHeightCm", "cartonLengthCm", "cartonWidthCm", "cartonHeightCm", "itemCount", "allowRotate"] },
  pallet: { zh: "托盘堆码", fields: ["cartonLengthCm", "cartonWidthCm", "cartonHeightCm", "palletLengthCm", "palletWidthCm", "maxStackHeightCm", "allowRotate"] },
  freight: { zh: "运费估算", fields: ["chargeableWeightKg", "actualWeightKg", "volumetricWeightKg", "firstWeightKg", "firstPrice", "additionalPerKg", "stepKg", "currency"] },
};
const OP_ALIAS143: Record<string, string> = {
  volumetric: "volumetric", volumetric_weight: "volumetric", chargeable: "volumetric", "体积重": "volumetric", "计费重": "volumetric", "体积重计费重": "volumetric", "抛货": "volumetric",
  parcels: "parcels", multi_parcel: "parcels", "多件计费重": "parcels", "多件": "parcels", "分件计费": "parcels",
  carton: "carton", packing: "carton", "装箱数量": "carton", "装箱": "carton", "一箱装几个": "carton",
  pallet: "pallet", palletising: "pallet", palletizing: "pallet", "托盘堆码": "pallet", "码托盘": "pallet", "一托多少箱": "pallet",
  freight: "freight", shipping_cost: "freight", "运费估算": "freight", "运费": "freight", "首重续重": "freight",
};

const SPEC143: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  lengthCm: ["lengthCm", "长cm", "长度cm", "长"],
  widthCm: ["widthCm", "宽cm", "宽度cm", "宽"],
  heightCm: ["heightCm", "高cm", "高度cm", "高"],
  divisor: ["divisor", "divisorCm3PerKg", "体积重除数", "除数"],
  actualWeightKg: ["actualWeightKg", "实重kg", "实重", "实际重量"],
  quantity: ["quantity", "件数", "数量"],
  parcels: ["parcels", "包裹清单", "多件清单"],
  itemLengthCm: ["itemLengthCm", "单件长cm", "单品长cm", "货品长cm"],
  itemWidthCm: ["itemWidthCm", "单件宽cm", "单品宽cm", "货品宽cm"],
  itemHeightCm: ["itemHeightCm", "单件高cm", "单品高cm", "货品高cm"],
  cartonLengthCm: ["cartonLengthCm", "箱内长cm", "纸箱长cm", "箱长cm"],
  cartonWidthCm: ["cartonWidthCm", "箱内宽cm", "纸箱宽cm", "箱宽cm"],
  cartonHeightCm: ["cartonHeightCm", "箱内高cm", "纸箱高cm", "箱高cm"],
  itemCount: ["itemCount", "单品总数", "货品总数", "总件数"],
  allowRotate: ["allowRotate", "允许旋转", "可旋转"],
  palletLengthCm: ["palletLengthCm", "托盘长cm", "托盘长"],
  palletWidthCm: ["palletWidthCm", "托盘宽cm", "托盘宽"],
  maxStackHeightCm: ["maxStackHeightCm", "最大堆高cm", "限高cm", "堆高上限cm"],
  chargeableWeightKg: ["chargeableWeightKg", "计费重kg", "计费重量"],
  volumetricWeightKg: ["volumetricWeightKg", "体积重kg", "体积重量"],
  firstWeightKg: ["firstWeightKg", "首重kg", "首重"],
  firstPrice: ["firstPrice", "首重价", "首重价格"],
  additionalPerKg: ["additionalPerKg", "续重每公斤", "续重单价", "续重价"],
  stepKg: ["stepKg", "进位步长kg", "计费步长kg", "进位单位kg"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability143Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const shippingCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC143, "shipping_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC143, name, "shipping_calc", "json");
    const present = Object.keys(SPEC143).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS143[key] ?? OP_ALIAS143[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS143).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (shape volume is geometry_calc, unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("parcels") && subset(OPS143.parcels!.fields)) op = "parcels";
      else if (has("palletLengthCm", "palletWidthCm", "maxStackHeightCm") && subset(OPS143.pallet!.fields)) op = "pallet";
      else if (has("itemLengthCm", "itemWidthCm", "itemHeightCm", "itemCount") && subset(OPS143.carton!.fields)) op = "carton";
      else if (has("firstWeightKg", "firstPrice", "additionalPerKg", "chargeableWeightKg", "volumetricWeightKg", "stepKg") && subset(OPS143.freight!.fields)) op = "freight";
      else if (has("lengthCm", "widthCm", "heightCm", "divisor", "quantity") && subset(OPS143.volumetric!.fields)) op = "volumetric";
      if (!op)
        bad(`shipping_calc needs op （类型，如 体积重/多件计费重/装箱数量/托盘堆码/运费估算） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS143[op!]!.zh}）`;
    }
    const def = OPS143[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster, D81
       bool); errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt143(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };
    const boolOf = (name: string, zh: string): boolean | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      const r = toolBoolChecked(v, { numeric: false, trueWords: ["true", "yes", "是", "允许"], falseWords: ["false", "no", "否", "不允许"] });
      if (r.error) return bad(`${name} (${zh}) must be true or false, got ${showVal(v)}; nothing was done`);
      return r.value;
    };
    const dimOf = (name: string, zh: string): number => ranged(name, zh, 0, 100000, true);
    const divisorOf = (): number => {
      if (field("divisor") === undefined)
        bad(`op=${op} (${def.zh}) needs divisor （体积重除数， cm3/kg，如承运商给的 5000 或 6000) — no carrier divisor is built in (it differs by carrier and service, give yours); nothing was done`);
      return ranged("divisor", "体积重除数", 0, 10000000, true);
    };
    /* axis-aligned grid fits: every orientation of the inner box in
       the outer box (or as-given only), floor per axis */
    const PERMS: number[][] = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const gridBest = (inner: number[], outer: number[], rotate: boolean):
      { counts: number[]; orient: number[]; total: number } => {
      let best: { counts: number[]; orient: number[]; total: number } | undefined;
      const seen = new Set<string>();
      for (const p of rotate ? PERMS : [PERMS[0]!]) {
        const orient = p.map((i) => inner[i]!);
        const key = orient.join("x");
        if (seen.has(key)) continue;
        seen.add(key);
        const counts = orient.map((d, i) => Math.floor(outer[i]! / d + 1e-9));
        const total = counts.reduce((s, c) => s * c, 1);
        if (!best || total > best.total) best = { counts, orient, total };
      }
      return best!;
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };

    switch (op) {
      case "volumetric": {
        const l = dimOf("lengthCm", "长cm"), w = dimOf("widthCm", "宽cm"), h = dimOf("heightCm", "高cm");
        const divisor = divisorOf();
        const actual = optRanged("actualWeightKg", "实重kg", 0, 1000000, true);
        const qty = optInt("quantity", "件数", 1, 1000000) ?? 1;
        const volCm3 = l * w * h;
        const volWeight = volCm3 / divisor;
        const chargeable = actual === undefined ? volWeight : Math.max(actual, volWeight);
        const governing = actual === undefined ? "volumetric-only"
          : actual > volWeight ? "actual" : volWeight > actual ? "volumetric" : "equal";
        Object.assign(details, { lengthCm: l, widthCm: w, heightCm: h, divisor, quantity: qty,
          volumeCm3: volCm3, volumeLiters: volCm3 / 1000, volumeM3: volCm3 / 1e6,
          volumetricWeightKg: volWeight, chargeableWeightKg: chargeable, governing,
          ...(actual !== undefined ? { actualWeightKg: actual, densityKgPerM3: actual / (volCm3 / 1e6) } : {}),
          ...(qty > 1 ? { totalVolumetricWeightKg: volWeight * qty, totalChargeableWeightKg: chargeable * qty,
            ...(actual !== undefined ? { totalActualWeightKg: actual * qty } : {}) } : {}) });
        lines.push(`${fmt143(l)}x${fmt143(w)}x${fmt143(h)} cm，体积 ${fmt143(volCm3)} cm3（${fmt143(volCm3 / 1000)} L / ${fmt143(volCm3 / 1e6)} m3），除数 ${fmt143(divisor)}，体积重 ${fmt143(volWeight)} kg`);
        if (actual === undefined)
          lines.push(`未给实重，计费重先按体积重 ${fmt143(chargeable)} kg——给了实重才取两者较大`);
        else
          lines.push(`实重 ${fmt143(actual)} kg（密度 ${fmt143(actual / (volCm3 / 1e6))} kg/m3），计费重取较大 ${fmt143(chargeable)} kg（${governing === "actual" ? "实重占优" : governing === "volumetric" ? "体积重占优，抛货" : "两者相等"}）`);
        if (qty > 1)
          lines.push(`${qty} 件合计：体积重 ${fmt143(volWeight * qty)} kg${actual !== undefined ? `，实重 ${fmt143(actual * qty)} kg` : ""}，计费重 ${fmt143(chargeable * qty)} kg（按件取大再乘件数）`);
        break;
      }
      case "parcels": {
        const divisor = divisorOf();
        const pv = field("parcels");
        if (!Array.isArray(pv) || !pv.length || pv.length > 200)
          bad(`op=parcels （多件计费重） needs parcels like [[60,40,40,8],[30,20,10,2]] （长，宽，高cm，实重kg可省略） or [["A箱",60,40,40,8]], got ${showVal(pv)}; nothing was done`);
        const rows: { name?: string; volWeight: number; actual?: number; chargeable: number }[] = [];
        for (const [i, rawRow] of (pv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length < 3 || row.length > 5)
            bad(`parcels row ${i + 1} must be [长，宽，高] / [长，宽，高，实重] / [名称，长，宽，高，实重？], got ${showVal(row)}; nothing was done`);
          const named = typeof row[0] === "string";
          const nums = named ? row.slice(1) : row;
          if (nums.length !== 3 && nums.length !== 4)
            bad(`parcels row ${i + 1} must be [长，宽，高] / [长，宽，高，实重] / [名称，长，宽，高，实重？], got ${showVal(row)}; nothing was done`);
          const l = numIn(nums[0], `parcels row ${i + 1} 长cm`, 0, 100000, true);
          const w = numIn(nums[1], `parcels row ${i + 1} 宽cm`, 0, 100000, true);
          const h = numIn(nums[2], `parcels row ${i + 1} 高cm`, 0, 100000, true);
          const actual = nums.length === 4
            ? numIn(nums[3], `parcels row ${i + 1} 实重kg`, 0, 1000000, true) : undefined;
          const volWeight = l * w * h / divisor;
          rows.push({ ...(named ? { name: row[0] as string } : {}), volWeight,
            ...(actual !== undefined ? { actual } : {}),
            chargeable: actual === undefined ? volWeight : Math.max(actual, volWeight) });
        }
        const totalVol = rows.reduce((s, r) => s + r.volWeight, 0);
        const totalChargeable = rows.reduce((s, r) => s + r.chargeable, 0);
        const allActual = rows.every((r) => r.actual !== undefined);
        const totalActual = allActual ? rows.reduce((s, r) => s + r.actual!, 0) : undefined;
        const combined = totalActual === undefined ? undefined : Math.max(totalActual, totalVol);
        Object.assign(details, { divisor, count: rows.length,
          totalVolumetricWeightKg: totalVol, totalChargeableWeightKg: totalChargeable,
          ...(totalActual !== undefined ? { totalActualWeightKg: totalActual,
            combinedChargeableWeightKg: combined, perParcelExtraKg: totalChargeable - combined! } : {}) });
        if (rows.length <= 20)
          lines.push(rows.map((r, i) => `${r.name !== undefined ? safeEcho(r.name) : `第${i + 1}件`} 体积重 ${fmt143(r.volWeight)}${r.actual !== undefined ? ` 实重 ${fmt143(r.actual)}` : "（未给实重）"} 计费 ${fmt143(r.chargeable)} kg`).join("；"));
        lines.push(`${rows.length} 件按件取大合计计费重 ${fmt143(totalChargeable)} kg（体积重合计 ${fmt143(totalVol)} kg${totalActual !== undefined ? `，实重合计 ${fmt143(totalActual)} kg` : ""}）`);
        if (combined !== undefined)
          lines.push(totalChargeable > combined
            ? `（若合起来取大只有 ${fmt143(combined)} kg，按件取大多 ${fmt143(totalChargeable - combined)} kg——承运商按件还是合并计费以其规则为准，这里只把两种都算清）`
            : `（合起来取大也是 ${fmt143(combined)} kg，两种算法一致）`);
        else
          lines.push("（有件未给实重，只按体积重计；合起来取大的对比要每件实重都给才算）");
        break;
      }
      case "carton": {
        const item = [dimOf("itemLengthCm", "单件长cm"), dimOf("itemWidthCm", "单件宽cm"), dimOf("itemHeightCm", "单件高cm")];
        const carton = [dimOf("cartonLengthCm", "箱内长cm"), dimOf("cartonWidthCm", "箱内宽cm"), dimOf("cartonHeightCm", "箱内高cm")];
        const rotate = boolOf("allowRotate", "允许旋转") ?? true;
        const itemCount = optInt("itemCount", "单品总数", 1, 100000000);
        const best = gridBest(item, carton, rotate);
        const itemVol = item.reduce((s, d) => s * d, 1);
        const cartonVol = carton.reduce((s, d) => s * d, 1);
        const utilization = best.total * itemVol / cartonVol * 100;
        Object.assign(details, { itemCm: item, cartonInnerCm: carton, allowRotate: rotate,
          orientationCm: best.orient, countsPerAxis: best.counts, perCarton: best.total,
          utilizationPercent: utilization });
        if (best.total === 0) {
          lines.push(`单件 ${item.map(fmt143).join("x")} cm 放不进箱内 ${carton.map(fmt143).join("x")} cm${rotate ? "（6 种摆法都试过）" : "（不旋转的摆法）"}，一箱 0 件——换大箱或核对尺寸`);
          break;
        }
        lines.push(`单件 ${item.map(fmt143).join("x")} cm ${rotate ? "可旋转（6 种摆法取最多）" : "不旋转"}，最佳摆法 ${best.orient.map(fmt143).join("x")} cm 按 ${best.counts.join("x")} 排，一箱 ${best.total} 件，箱内利用率 ${fmt143(utilization)}%`);
        if (itemCount !== undefined) {
          const cartons = Math.ceil(itemCount / best.total);
          const last = itemCount - (cartons - 1) * best.total;
          Object.assign(details, { itemCount, cartonsNeeded: cartons,
            lastCartonItems: last, spareSlots: cartons * best.total - itemCount });
          lines.push(`${itemCount} 件需要 ${cartons} 箱（末箱 ${last} 件，空位 ${cartons * best.total - itemCount} 个）`);
        }
        lines.push("（同方向整齐码放的格子数：混摆嵌套可能多装、缓冲填充会少装，箱内尺寸请给扣除填充后的可用尺寸）");
        break;
      }
      case "pallet": {
        const carton = [dimOf("cartonLengthCm", "纸箱长cm"), dimOf("cartonWidthCm", "纸箱宽cm"), dimOf("cartonHeightCm", "纸箱高cm")];
        const palletL = dimOf("palletLengthCm", "托盘长cm");
        const palletW = dimOf("palletWidthCm", "托盘宽cm");
        const maxH = dimOf("maxStackHeightCm", "最大堆高cm");
        const rotate = boolOf("allowRotate", "允许旋转") ?? true;
        let best: { orient: number[]; perLayer: number; layers: number; total: number } | undefined;
        const seen = new Set<string>();
        for (const p of rotate ? PERMS : [PERMS[0]!]) {
          const orient = p.map((i) => carton[i]!);
          const key = orient.join("x");
          if (seen.has(key)) continue;
          seen.add(key);
          const perLayer = Math.floor(palletL / orient[0]! + 1e-9) * Math.floor(palletW / orient[1]! + 1e-9);
          const layers = Math.floor(maxH / orient[2]! + 1e-9);
          const total = perLayer * layers;
          if (!best || total > best.total) best = { orient, perLayer, layers, total };
        }
        const b = best!;
        const stackH = b.layers * b.orient[2]!;
        const footprintUse = b.perLayer * b.orient[0]! * b.orient[1]! / (palletL * palletW) * 100;
        Object.assign(details, { cartonCm: carton, palletCm: [palletL, palletW],
          maxStackHeightCm: maxH, allowRotate: rotate, orientationCm: b.orient,
          perLayer: b.perLayer, layers: b.layers, totalCartons: b.total,
          stackHeightCm: stackH, footprintUtilizationPercent: footprintUse });
        if (b.total === 0) {
          lines.push(`纸箱 ${carton.map(fmt143).join("x")} cm 在托盘 ${fmt143(palletL)}x${fmt143(palletW)} cm、限高 ${fmt143(maxH)} cm 内${rotate ? "（6 种摆法都试过）" : "（不旋转的摆法）"}一箱也码不下——核对尺寸或限高`);
          break;
        }
        lines.push(`纸箱 ${carton.map(fmt143).join("x")} cm ${rotate ? "可旋转（6 种摆法取最多）" : "不旋转"}，最佳摆法 ${b.orient.map(fmt143).join("x")} cm，每层 ${b.perLayer} 箱（托面利用率 ${fmt143(footprintUse)}%）x ${b.layers} 层（堆高 ${fmt143(stackH)} / 限高 ${fmt143(maxH)} cm），一托 ${b.total} 箱`);
        lines.push("（同方向整齐码放：层内混摆可能多码，托盘自身高度与缠膜余量未计，限高请给扣除后的可用堆高）");
        break;
      }
      case "freight": {
        const hasChargeable = field("chargeableWeightKg") !== undefined;
        const hasActual = field("actualWeightKg") !== undefined;
        const hasVol = field("volumetricWeightKg") !== undefined;
        if (hasChargeable && (hasActual || hasVol))
          bad(`give chargeableWeightKg （计费重） or actualWeightKg+volumetricWeightKg （实重+体积重）, not both — which weight governs is not guessed; nothing was done`);
        if (!hasChargeable && !(hasActual && hasVol))
          bad(`op=freight （运费估算） needs chargeableWeightKg （计费重kg） or actualWeightKg+volumetricWeightKg （实重+体积重，取较大）; nothing was done`);
        const weight = hasChargeable
          ? ranged("chargeableWeightKg", "计费重kg", 0, 1000000, true)
          : Math.max(ranged("actualWeightKg", "实重kg", 0, 1000000, true),
              ranged("volumetricWeightKg", "体积重kg", 0, 1000000, true));
        if (field("firstWeightKg") === undefined || field("firstPrice") === undefined || field("additionalPerKg") === undefined)
          bad(`op=freight （运费估算） needs firstWeightKg （首重kg） + firstPrice （首重价） + additionalPerKg （续重每公斤） — no carrier price table is built in (give your quote); nothing was done`);
        const firstW = ranged("firstWeightKg", "首重kg", 0, 1000000, true);
        const firstP = ranged("firstPrice", "首重价", 0, 10000000);
        const addPerKg = ranged("additionalPerKg", "续重每公斤", 0, 10000000);
        const step = optRanged("stepKg", "进位步长kg", 0, 1000000, true);
        const cur = toolCurrencyLabel(field);
        const extra = Math.max(0, weight - firstW);
        const billedExtra = step === undefined ? extra : Math.ceil(extra / step - 1e-9) * step;
        const total = firstP + billedExtra * addPerKg;
        Object.assign(details, { chargeableWeightKg: weight, firstWeightKg: firstW,
          firstPrice: firstP, additionalPerKg: addPerKg, extraWeightKg: extra,
          billedExtraKg: billedExtra, totalPrice: total,
          effectivePerKg: total / weight,
          ...(step !== undefined ? { stepKg: step } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`计费重 ${fmt143(weight)} kg，首重 ${fmt143(firstW)} kg ${toolMoneyText(firstP, cur)}，续重每公斤 ${toolMoneyText(addPerKg, cur)}`);
        if (extra === 0)
          lines.push(`未超首重，运费 ${toolMoneyText(total, cur)}（折合每公斤 ${fmt143(total / weight)}${cur ? ` ${cur}` : ""}）`);
        else
          lines.push(`超首重 ${fmt143(extra)} kg${step === undefined ? "（未给进位步长，按实际超重精确计——承运商常按 0.5/1kg 进位，给 stepKg 才进位）" : `，按 ${fmt143(step)} kg 进位计 ${fmt143(billedExtra)} kg`}，续重费 ${toolMoneyText(billedExtra * addPerKg, cur)}，运费合计 ${toolMoneyText(total, cur)}（折合每公斤 ${fmt143(total / weight)}${cur ? ` ${cur}` : ""}）`);
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（除数/首重续重价/进位步长一律由你给，不内置任何承运商的体积重除数、价表或进位规则；"
      + "只算数，不选承运商、不判断禁限寄与清关；形状体积用 geometry_calc、单位换算用 convert_units、纯金额用 finance_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "shipping_calc",
    description: "Deterministic parcel, carton, pallet and freight maths — never divide volume by a carrier divisor, floor a packing grid or ceil a billing step in your head （体积重 计费重 多件计费重 装箱数量 托盘堆码 运费估算 首重续重）. No carrier figures built in: the volumetric divisor (cm3/kg), first/additional prices and billing step are always the user's, never defaulted. op=volumetric lengthCm+widthCm+heightCm+divisor (+actualWeightKg, +quantity) -> volume, volumetric weight, chargeable max(actual, volumetric), density. op=parcels parcels [[l,w,h,actual?],...] or [[name,l,w,h,actual?],...] + divisor -> per-parcel chargeable summed, vs combined max-of-sums when every actual is given. op=carton item dims + carton inner dims (+itemCount, +allowRotate default true) -> best of 6 orientations, per-carton grid count, utilisation, cartons needed. op=pallet carton dims + palletLengthCm/palletWidthCm + maxStackHeightCm (+allowRotate) -> per layer, layers, total per pallet. op=freight chargeableWeightKg or actualWeightKg+volumetricWeightKg, plus firstWeightKg+firstPrice+additionalPerKg (+stepKg ceil for the additional weight only, +currency) -> total. Packing is a same-orientation axis-aligned grid, stated; mixed nesting/padding not modelled. Missing op inferred only from an unambiguous field set. Shape volume is geometry_calc, unit conversion convert_units, money maths finance_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC143).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "volumetric 体积重计费重， parcels 多件计费重， carton 装箱数量， pallet 托盘堆码， freight 运费估算 (inferred from an unambiguous field set only)",
            lengthCm: "parcel length in cm （长cm）",
            widthCm: "parcel width in cm （宽cm）",
            heightCm: "parcel height in cm （高cm）",
            divisor: "volumetric divisor in cm3/kg given by the user/carrier, e.g. 5000 or 6000 （体积重除数）; required, never assumed",
            actualWeightKg: "actual weight in kg （实重）",
            quantity: "how many identical parcels （件数）, whole number, default 1",
            parcels: "rows [[l,w,h,actualKg?],...] or [[name,l,w,h,actualKg?],...] in cm/kg （包裹清单）",
            itemLengthCm: "single item length in cm （单件长cm）",
            itemWidthCm: "single item width in cm （单件宽cm）",
            itemHeightCm: "single item height in cm （单件高cm）",
            cartonLengthCm: "carton usable inner length in cm for carton, carton outer length for pallet （箱内长cm/纸箱长cm）",
            cartonWidthCm: "carton usable inner width in cm for carton, carton outer width for pallet （箱内宽cm/纸箱宽cm）",
            cartonHeightCm: "carton usable inner height in cm for carton, carton outer height for pallet （箱内高cm/纸箱高cm）",
            itemCount: "total items to pack （单品总数） -> cartons needed",
            allowRotate: "true (default) tries all 6 orientations, false keeps the as-given orientation （允许旋转）",
            palletLengthCm: "pallet length in cm （托盘长cm）",
            palletWidthCm: "pallet width in cm （托盘宽cm）",
            maxStackHeightCm: "maximum stack height above the pallet in cm （最大堆高cm）",
            chargeableWeightKg: "chargeable weight in kg （计费重）",
            volumetricWeightKg: "volumetric weight in kg （体积重）, with actualWeightKg the larger governs",
            firstWeightKg: "first-weight allowance in kg （首重）",
            firstPrice: "price for the first weight （首重价）, user's quote",
            additionalPerKg: "price per additional kg （续重每公斤）, user's quote",
            stepKg: "billing step for the additional weight in kg, e.g. 0.5 （进位步长）; omitted = exact, no rounding invented",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, shippingCalc);
}
