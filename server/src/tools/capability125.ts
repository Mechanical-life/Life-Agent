// loop125 capability batch: energy_calc — deterministic electricity /
// battery / charging / fuel / EV consumption math （用电 电费 阶梯电价
// 电池容量 充电 油耗 电耗） — zero new dependencies, no credentials/
// cost/network, read-only (returns text, writes no file).
// Gap evidence: the 155-tool catalog has convert_units (unit
// conversion only), math_calc (bare arithmetic) and finance_calc
// (loans/compound), but nothing knows power×time=kWh, mAh×V=Wh,
// charge time from SOC window, or L/100km vs mpg: "1500W 空调开 8
// 小时多少度电费" / "5000mAh 3.85V 是多少 Wh" / "60 度电池 20% 充
// 到 80% 7kW 多久" / "500 公里加了 35 升油耗多少" all fall back to
// the model recalling formulas and unit factors in its head.
// Rules (stated in results): prices/efficiency are only ever the
// user's own numbers — never invented; no price given means no cost
// line, said explicitly. Plain numbers take the field's stated unit
// (power/loadPower = W, chargePower = kW, energy/battery = kWh （度）,
// distance = km, fuel = L); written suffixes ("1.5kW", "90分钟",
// "35升", "300英里") are converted and the normalised value is
// shown. A bare 加仑/gal is refused as ambiguous （美制/英制差 20%);
// mpg is always reported as both 美制 and 英制, labelled. hours with
// days means hours per day (stated, capped at 24); without days it
// is the total. efficiency is percent points (85 = 85%; 0.85 is
// refused asking for 85) and defaults to 100% ideal, stated — real
// charging tapers and loses energy, said in the result. Unknown/
// credential-shaped/unrelated fields are refused by name, values
// never echoed for credential fields, parameter errors never echo
// the raw string. Pick-not-type: no system-known candidate set
// (the user names the appliance/battery/car and its numbers),
// nothing auto-filled or auto-run; a missing op is only inferred
// from an unambiguous field set and the inference is stated.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolNestedKeysGuard, toolOnlyFields, toolSpecField, toolSpecGuard, toolShowVal as showVal, toolFmtNum, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut. */
export function fmt125(n: number): string { return toolFmtNum(n); }

/* ---------- exact unit factors ---------- */
const MILE_KM125 = 1.609344; // exact
const GAL_US_L125 = 3.785411784; // exact
const GAL_UK_L125 = 4.54609; // exact

/* ---------- ops ---------- */
interface OpDef125 { zh: string; fields: string[] }
const OPS125: Record<string, OpDef125> = {
  electricity: {
    zh: "用电/电费",
    fields: ["power", "hours", "days", "count", "energyKwh", "pricePerKwh", "tiers", "price", "currency"],
  },
  battery: {
    zh: "电池容量",
    fields: ["mah", "voltage", "wh", "loadPower", "chargePower", "efficiency"],
  },
  charge: {
    zh: "充电",
    fields: ["batteryKwh", "fromPercent", "toPercent", "chargePower", "efficiency", "pricePerKwh", "price", "currency"],
  },
  fuel: {
    zh: "油耗",
    fields: ["distanceKm", "fuelLiters", "fuelPer100", "mpgUs", "mpgUk", "pricePerLiter", "price", "currency"],
  },
  ev: {
    zh: "电耗/续航",
    fields: ["distanceKm", "energyKwh", "kwhPer100", "batteryKwh", "usablePercent", "pricePerKwh", "price", "currency"],
  },
};
const OP_ALIAS125: Record<string, string> = {
  electricity: "electricity", "用电": "electricity", "电费": "electricity",
  "耗电": "electricity", appliance: "electricity",
  battery: "battery", "电池": "battery",
  charge: "charge", charging: "charge", "充电": "charge",
  fuel: "fuel", "油耗": "fuel", "燃油": "fuel", "加油": "fuel",
  ev: "ev", "电耗": "ev", "电车": "ev", "新能源": "ev",
  electric_vehicle: "ev",
};

const SPEC125: Record<string, string[]> = {
  op: ["op", "操作", "类型", "mode"],
  power: ["power", "功率", "watts", "瓦数"],
  hours: ["hours", "时长", "小时", "duration", "使用时长"],
  days: ["days", "天数"],
  count: ["count", "台数", "数量", "quantity"],
  energyKwh: ["energyKwh", "用电量", "电量", "度数", "kwh"],
  pricePerKwh: ["pricePerKwh", "电价", "每度价格"],
  tiers: ["tiers", "阶梯", "阶梯电价"],
  mah: ["mah", "mAh", "毫安时", "capacityMah"],
  voltage: ["voltage", "电压", "volts"],
  wh: ["wh", "Wh", "瓦时", "capacityWh"],
  loadPower: ["loadPower", "负载功率", "用电功率"],
  chargePower: ["chargePower", "充电功率", "chargerPower"],
  efficiency: ["efficiency", "效率"],
  batteryKwh: ["batteryKwh", "电池容量", "电池度数", "batteryCapacityKwh"],
  fromPercent: ["fromPercent", "起始电量", "开始电量", "fromSoc"],
  toPercent: ["toPercent", "目标电量", "结束电量", "toSoc"],
  distanceKm: ["distanceKm", "距离", "里程", "distance"],
  fuelLiters: ["fuelLiters", "油量", "加油量", "liters", "fuel"],
  fuelPer100: ["fuelPer100", "百公里油耗", "lPer100km"],
  mpgUs: ["mpgUs", "美制mpg", "mpgUS"],
  mpgUk: ["mpgUk", "英制mpg", "mpgUK"],
  pricePerLiter: ["pricePerLiter", "油价", "每升价格"],
  kwhPer100: ["kwhPer100", "百公里电耗"],
  usablePercent: ["usablePercent", "可用比例", "可用容量比例"],
  price: ["price", "单价"],
  currency: ["currency", "货币", "价格单位"],
};

/* suffix tables: written suffix -> factor into the field's base unit */
const SUFFIX125: Record<string, Record<string, number>> = {
  powerW: { mW: 0.001, "毫瓦": 0.001, W: 1, w: 1, "瓦": 1, kW: 1000, kw: 1000, "千瓦": 1000, MW: 1e6, "兆瓦": 1e6 },
  chargeKw: { W: 0.001, w: 0.001, "瓦": 0.001, kW: 1, kw: 1, "千瓦": 1, MW: 1000, "兆瓦": 1000 },
  hours: { h: 1, hr: 1, hour: 1, hours: 1, "小时": 1, min: 1 / 60, "分钟": 1 / 60, "分": 1 / 60, s: 1 / 3600, "秒": 1 / 3600, "天": 24, day: 24, days: 24 },
  days: { "天": 1, day: 1, days: 1, d: 1 },
  kwh: { kWh: 1, kwh: 1, "度": 1, "千瓦时": 1, Wh: 0.001, wh: 0.001, "瓦时": 0.001, MWh: 1000 },
  mah: { mAh: 1, mah: 1, "毫安时": 1, Ah: 1000, ah: 1000, "安时": 1000 },
  voltage: { V: 1, v: 1, "伏": 1, mV: 0.001, "毫伏": 0.001, kV: 1000, "千伏": 1000 },
  wh: { Wh: 1, wh: 1, "瓦时": 1, kWh: 1000, kwh: 1000, "度": 1000, mWh: 0.001 },
  distanceKm: { km: 1, "公里": 1, "千米": 1, mi: MILE_KM125, mile: MILE_KM125, miles: MILE_KM125, "英里": MILE_KM125, m: 0.001, "米": 0.001 },
  fuelLiters: {
    L: 1, l: 1, "升": 1, ml: 0.001, mL: 0.001, "毫升": 0.001,
    galUS: GAL_US_L125, "美制加仑": GAL_US_L125, galUK: GAL_UK_L125, "英制加仑": GAL_UK_L125,
  },
  fuelPer100: { "L/100km": 1, "升/百公里": 1, "L/100公里": 1 },
  kwhPer100: { "kWh/100km": 1, "度/百公里": 1, "kWh/100公里": 1 },
  percent: { "%": 1, "％": 1 },
  pricePerKwh: { "元/度": 1, "元/kWh": 1, "/度": 1, "/kWh": 1, "元": 1 },
  pricePerLiter: { "元/升": 1, "元/L": 1, "/升": 1, "/L": 1, "元": 1 },
  plain: {},
};

export function registerCapability125Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const energyCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC125, "energy_calc");
    const field = (name: string): unknown => toolSpecField(a, SPEC125, name, "energy_calc", "json");
    const present = Object.keys(SPEC125).filter((n) => field(n) !== undefined);
    const has = (n: string) => present.includes(n);

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS125[key] ?? OP_ALIAS125[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${typeof opRaw === "string" && /^[\p{L}\p{N}_ -]{1,20}$/u.test(opRaw.trim()) ? `"${opRaw.trim()}"` : showVal(opRaw)} — supported: ${Object.entries(OPS125).map(([k, v]) => `${v.zh} ${k}`).join(", ")} (nothing was done)`);
    } else {
      if (has("fuelLiters") || has("fuelPer100") || has("mpgUs") || has("mpgUk") || has("pricePerLiter")) op = "fuel";
      else if (has("kwhPer100")) op = "ev";
      else if (has("mah") || has("wh") || has("voltage") || has("loadPower")) op = "battery";
      else if (has("batteryKwh") && (has("chargePower") || has("fromPercent") || has("toPercent"))) op = "charge";
      else if (has("batteryKwh") && has("distanceKm")) op = "ev";
      else if (has("power") || has("hours") || has("days") || has("count") || has("tiers")) op = "electricity";
      else if (has("energyKwh") && has("distanceKm")) op = "ev";
      else if (has("energyKwh")) op = "electricity";
      if (!op)
        bad(`energy_calc needs op （操作，如 用电/电池/充电/油耗/电耗） — the given fields (${present.join(", ") || "none"}) do not name one op unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS125[op!]!.zh}）`;
    }
    const def = OPS125[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op");

    /* numeric parsing with written suffixes; raw strings never echoed */
    const num = (name: string, table: string, unitLabel: string,
      opts: { max: number; allowZero?: boolean }): number | undefined => {
      const v = field(name);
      if (v === undefined) return undefined;
      if (name === "fuelLiters" && typeof v === "string"
        && /(gal|加仑)/i.test(v) && !/(galUS|galUK|美制|英制)/.test(v))
        bad(`fuelLiters: a bare 加仑/gal is ambiguous （美制 ${GAL_US_L125} L vs 英制 ${GAL_UK_L125} L, 20% apart) — write 美制加仑/galUS or 英制加仑/galUK; nothing was done`);
      const suffixes = SUFFIX125[table]!;
      let value = NaN;
      if (typeof v === "number") value = v;
      else if (typeof v === "string") {
        const alt = Object.keys(suffixes).sort((x, y) => y.length - x.length)
          .map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
        const m = new RegExp(`^\\s*(\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\s*(${alt})?\\s*$`).exec(v);
        if (m) value = Number(m[1]) * (m[2] ? suffixes[m[2]]! : 1);
      }
      if (!Number.isFinite(value))
        bad(`${name} must be a ${opts.allowZero ? "non-negative" : "positive"} number in ${unitLabel} (a written suffix like "1.5kW" is ok), got ${showVal(v)}; nothing was done`);
      if (value < 0 || (value === 0 && !opts.allowZero) || value > opts.max)
        bad(`${name} must be ${opts.allowZero ? ">= 0" : "> 0"} and <= ${fmt125(opts.max)} ${unitLabel}, got ${fmt125(value)}; nothing was done`);
      return value;
    };
    const percent = (name: string): number | undefined => {
      const v = num(name, "percent", "%", { max: 100, allowZero: true });
      return v;
    };
    const efficiency = (): { frac: number; note: string } => {
      const v = num("efficiency", "percent", "%", { max: 100, allowZero: true });
      if (v === undefined) return { frac: 1, note: "效率按 100% 理想值计（未计损耗，实际会更久/更少；给 efficiency=85 可按 85% 算）" };
      if (v <= 1)
        bad(`efficiency is percent points: give 85 for 85%, not ${fmt125(v)}; nothing was done`);
      return { frac: v / 100, note: `效率按你给的 ${fmt125(v)}% 计` };
    };
    const currency = (): string => {
      const v = field("currency");
      if (v === undefined) return "元";
      if (typeof v !== "string" || !/^[\p{L}$€£¥₹]{1,8}$/u.test(v.trim()))
        bad(`currency must be a short label like 元/$/€, got ${showVal(v)}; nothing was done`);
      return (v as string).trim();
    };
    /** generic price resolves to the op's unit price; conflict refused */
    const unitPrice = (specific: string, table: string, label: string): number | undefined => {
      const s = num(specific, table, label, { max: 1e6, allowZero: true });
      const g = num("price", table, label, { max: 1e6, allowZero: true });
      if (s !== undefined && g !== undefined && s !== g)
        bad(`energy_calc got different unit prices via ${specific} and price; send one — nothing was done`);
      return s ?? g;
    };
    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const put = (key: string, label: string, value: number, unitLabel: string) => {
      if (!Number.isFinite(value)) bad(`result overflow for ${def.zh}; numbers too large — nothing was done`);
      details[key] = value;
      lines.push(`${label}：${fmt125(value)} ${unitLabel}`);
    };
    const durationText = (hours: number): string => {
      if (hours < 1) return `约 ${fmt125(hours * 60)} 分钟`;
      if (hours < 48) {
        const h = Math.floor(hours), m = Math.round((hours - h) * 60);
        return m === 0 ? `约 ${h} 小时` : `约 ${h} 小时 ${m} 分钟`;
      }
      return `约 ${fmt125(hours / 24)} 天`;
    };
    const agree = (what: string, x: number, y: number) => {
      if (Math.abs(x - y) > 1e-6 * Math.max(x, y))
        bad(`${what} disagree: ${fmt125(x)} vs ${fmt125(y)} — send any two of the three and the third is derived; nothing was done`);
    };

    switch (op) {
      case "electricity": {
        const powerW = num("power", "powerW", "W", { max: 1e9 });
        const hours = num("hours", "hours", "hours", { max: 1e6 });
        const days = num("days", "days", "days", { max: 36600 });
        const countRaw = num("count", "plain", "台", { max: 1e6 });
        const energyDirect = num("energyKwh", "kwh", "kWh", { max: 1e12 });
        if (countRaw !== undefined && !Number.isInteger(countRaw))
          bad(`count must be a whole number of appliances, got ${fmt125(countRaw)}; nothing was done`);
        const count = countRaw ?? 1;
        let energy: number;
        if (energyDirect !== undefined) {
          if (powerW !== undefined || hours !== undefined)
            bad("electricity: give either power+hours or energyKwh directly, not both — nothing was done");
          if (days !== undefined || countRaw !== undefined)
            bad("electricity: days/count only apply to the power+hours mode, not to a direct energyKwh — nothing was done");
          energy = energyDirect;
          put("energyKwh", "用电量", energy, "kWh（度）");
        } else {
          if (powerW === undefined || hours === undefined)
            bad("op=electricity （用电） needs power+hours （功率+时长，如 power=1500W hours=8) or energyKwh directly; nothing was done");
          const powerWv = powerW!, hoursV = hours!;
          if (days !== undefined && hoursV > 24)
            bad(`hours ${fmt125(hoursV)} with days means hours per day and cannot exceed 24 — for a total duration drop days; nothing was done`);
          const perUnitDay = (powerWv / 1000) * hoursV;
          energy = perUnitDay * (days ?? 1) * count;
          lines.push(`功率 ${fmt125(powerWv)} W（${fmt125(powerWv / 1000)} kW）× ${fmt125(hoursV)} 小时${days !== undefined ? `/天 × ${fmt125(days)} 天` : "（总时长）"}${count > 1 ? ` × ${count} 台` : ""}`);
          if (days !== undefined || count > 1)
            put("energyPerUnitDayKwh", "单台每天用电", perUnitDay, "kWh（度）");
          put("energyKwh", days !== undefined ? "期间总用电" : "用电量", energy, "kWh（度）");
          if (days === undefined)
            lines.push("（未按天/月估算；要算月费给 days=30 并把 hours 写成每天小时数）");
        }
        const tiersRaw = field("tiers");
        const price = unitPrice("pricePerKwh", "pricePerKwh", "元/度");
        if (tiersRaw !== undefined && price !== undefined)
          bad("electricity: give either tiers （阶梯电价） or a flat pricePerKwh, not both — nothing was done");
        if (tiersRaw !== undefined) {
          if (!Array.isArray(tiersRaw) || tiersRaw.length === 0 || tiersRaw.length > 10)
            bad("tiers must be an array of 1-10 {upTo, price} steps （阶梯）; nothing was done");
          const tiers = tiersRaw as unknown[];
          const cur = currency();
          let prev = 0, remaining = energy, cost = 0;
          const breakdown: { upTo: number | null; price: number; kwh: number; cost: number }[] = [];
          tiers.forEach((t, i) => {
            if (typeof t !== "object" || t === null || Array.isArray(t))
              bad(`tiers[${i}] must be an object {upTo, price}; nothing was done`);
            const rec = t as Record<string, unknown>;
            toolNestedKeysGuard(Object.keys(rec), ["upTo", "上限", "到", "price", "单价", "电价"],
              (k) => `energy_calc: tiers[${i}] "${k}" looks like a credential — remove it and retry (nothing was done)`,
              (k) => `tiers[${i}] unknown field ${k} — allowed: upTo, price; nothing was done`);
            const upRaw = rec.upTo ?? rec["上限"] ?? rec["到"];
            const priceRaw = (rec.price ?? rec["单价"] ?? rec["电价"]) as number;
            if (typeof priceRaw !== "number" || !Number.isFinite(priceRaw) || priceRaw < 0 || priceRaw > 1e6)
              bad(`tiers[${i}].price must be a number >= 0 （每度价格）; nothing was done`);
            let upTo: number | null = null;
            if (upRaw !== undefined && upRaw !== null) {
              if (typeof upRaw !== "number" || !Number.isFinite(upRaw) || upRaw <= 0 || upRaw > 1e12)
                bad(`tiers[${i}].upTo must be a positive number of kWh; nothing was done`);
              if ((upRaw as number) <= prev)
                bad(`tiers upTo must increase step by step (tiers[${i}].upTo ${fmt125(upRaw as number)} <= previous ${fmt125(prev)}); nothing was done`);
              upTo = upRaw as number;
            } else if (i < tiers.length - 1) {
              bad(`tiers[${i}] has no upTo but is not the last step — only the last step may omit upTo; nothing was done`);
            }
            const width = upTo === null ? remaining : Math.min(remaining, upTo - prev);
            const stepCost = width * priceRaw;
            breakdown.push({ upTo, price: priceRaw, kwh: width, cost: stepCost });
            if (width > 0)
              lines.push(`阶梯${i + 1}${upTo === null ? `（${fmt125(prev)} 度以上）` : `（${fmt125(prev)}–${fmt125(upTo)} 度）`}：${fmt125(width)} 度 × ${fmt125(priceRaw)} ${cur}/度 = ${fmt125(stepCost)} ${cur}`);
            cost += stepCost;
            remaining -= width;
            if (upTo !== null) prev = upTo;
          });
          if (remaining > 1e-9)
            bad(`tiers only cover up to ${fmt125(prev)} kWh but usage is ${fmt125(energy)} kWh — add a last step without upTo; nothing was done`);
          details.tiers = breakdown;
          put("cost", "电费（阶梯合计）", cost, cur);
          lines.push("（阶梯边界与单价按你给的 tiers 算，各地政策不同、本工具不查价）");
        } else if (price !== undefined) {
          put("cost", `电费（按 ${fmt125(price)} ${currency()}/度）`, energy * price, currency());
        } else {
          lines.push("（没给电价 pricePerKwh/tiers，只算电量不编价格；给了电价可算电费）");
        }
        break;
      }
      case "battery": {
        const mah = num("mah", "mah", "mAh", { max: 1e9 });
        const voltage = num("voltage", "voltage", "V", { max: 1e5 });
        const whGiven = num("wh", "wh", "Wh", { max: 1e12 });
        const loadW = num("loadPower", "powerW", "W", { max: 1e9 });
        const chargeKw = num("chargePower", "chargeKw", "kW", { max: 1e6 });
        let wh: number;
        if (whGiven !== undefined) {
          wh = whGiven;
          if (mah !== undefined && voltage !== undefined)
            agree("mah×voltage/1000 and wh", (mah * voltage) / 1000, wh);
        } else if (mah !== undefined && voltage !== undefined) {
          wh = (mah * voltage) / 1000;
        } else {
          bad("op=battery （电池） needs wh directly, or mah+voltage together （只给 mAh 没有电压算不出 Wh）; nothing was done");
        }
        put("wh", "电池能量", wh!, "Wh");
        put("kwh", "折合", wh! / 1000, "kWh（度）");
        if (mah !== undefined && voltage === undefined)
          put("voltage", "反推电压（Wh÷mAh)", (wh! * 1000) / mah, "V");
        if (voltage !== undefined && mah === undefined)
          put("mah", `在 ${fmt125(voltage)} V 下容量`, (wh! * 1000) / voltage, "mAh");
        if (mah !== undefined && voltage !== undefined)
          lines.push(`（${fmt125(mah)} mAh × ${fmt125(voltage)} V ÷ 1000 = ${fmt125(wh!)} Wh；mAh 跨电压不可直接比大小，比 Wh）`);
        const eff = efficiency();
        if (loadW !== undefined) {
          const runtime = (wh! * eff.frac) / loadW;
          put("runtimeHours", `带 ${fmt125(loadW)} W 负载可用`, runtime, `小时（${durationText(runtime)}）`);
        }
        if (chargeKw !== undefined) {
          const t = wh! / 1000 / eff.frac / chargeKw;
          put("chargeHours", `用 ${fmt125(chargeKw)} kW 充满（0→100%）`, t, `小时（${durationText(t)}）`);
        }
        if (loadW !== undefined || chargeKw !== undefined)
          lines.push(`（${eff.note}；实际可用容量随温度/老化打折）`);
        break;
      }
      case "charge": {
        const batteryKwh = num("batteryKwh", "kwh", "kWh", { max: 1e9 });
        if (batteryKwh === undefined)
          bad("op=charge （充电） needs batteryKwh （电池容量，度/kWh）; nothing was done");
        const fromGiven = percent("fromPercent");
        const toGiven = percent("toPercent");
        const from = fromGiven ?? 0;
        const to = toGiven ?? 100;
        if (from >= to)
          bad(`fromPercent ${fmt125(from)} must be below toPercent ${fmt125(to)}; nothing was done`);
        const chargeKw = num("chargePower", "chargeKw", "kW", { max: 1e6 });
        const eff = efficiency();
        const need = (batteryKwh! * (to - from)) / 100;
        const grid = need / eff.frac;
        lines.push(`电池 ${fmt125(batteryKwh!)} 度，${fmt125(from)}% → ${fmt125(to)}%${fromGiven === undefined || toGiven === undefined ? "（未给的起止电量按 0→100% 计）" : ""}`);
        put("energyIntoBatteryKwh", "需充入电池", need, "kWh（度）");
        if (eff.frac < 1) put("gridEnergyKwh", "实际取电（计效率）", grid, "kWh（度）");
        if (chargeKw !== undefined) {
          const t = grid / chargeKw;
          put("chargeHours", `用 ${fmt125(chargeKw)} kW 充电需`, t, `小时（${durationText(t)}）`);
        } else {
          lines.push("（没给充电功率 chargePower，不算时长；快充后段会降功率，实际比匀速估算久）");
        }
        const price = unitPrice("pricePerKwh", "pricePerKwh", "元/度");
        if (price !== undefined)
          put("cost", `充电费用（按 ${fmt125(price)} ${currency()}/度）`, grid * price, currency());
        else
          lines.push("（没给电价 pricePerKwh，只算电量不编价格）");
        lines.push(`（${eff.note}；chargePower 按取电侧功率计）`);
        break;
      }
      case "fuel": {
        const distance = num("distanceKm", "distanceKm", "km", { max: 1e9 });
        const fuel = num("fuelLiters", "fuelLiters", "L", { max: 1e9 });
        const per100Given = num("fuelPer100", "fuelPer100", "L/100km", { max: 1e4 });
        const mpgUs = num("mpgUs", "plain", "mpg （美制）", { max: 1e4 });
        const mpgUk = num("mpgUk", "plain", "mpg （英制）", { max: 1e4 });
        let per100 = per100Given;
        const fromMpgUs = mpgUs === undefined ? undefined
          : (GAL_US_L125 * (100 / MILE_KM125)) / mpgUs;
        const fromMpgUk = mpgUk === undefined ? undefined
          : (GAL_UK_L125 * (100 / MILE_KM125)) / mpgUk;
        if (per100 !== undefined && fromMpgUs !== undefined)
          agree("fuelPer100 and mpgUs", per100, fromMpgUs);
        if (per100 !== undefined && fromMpgUk !== undefined)
          agree("fuelPer100 and mpgUk", per100, fromMpgUk);
        if (fromMpgUs !== undefined && fromMpgUk !== undefined)
          agree("mpgUs and mpgUk", fromMpgUs, fromMpgUk);
        per100 = per100 ?? fromMpgUs ?? fromMpgUk;
        const known = [distance, fuel, per100].filter((v) => v !== undefined).length;
        if (known < 2)
          bad("op=fuel （油耗） needs any two of distanceKm （里程）/fuelLiters （油量）/fuelPer100 （百公里油耗）; nothing was done");
        let dist = distance, litres = fuel, cons = per100;
        if (dist !== undefined && litres !== undefined && cons !== undefined)
          agree("distance×fuelPer100/100 and fuelLiters", (dist * cons) / 100, litres);
        if (cons === undefined) cons = (litres! / dist!) * 100;
        if (litres === undefined) litres = (dist! * cons) / 100;
        if (dist === undefined) dist = (litres / cons) * 100;
        put("fuelPer100", "百公里油耗", cons, "L/100km");
        put("kmPerLiter", "每升可跑", 100 / cons, "km/L");
        put("mpgUs", "折合美制", (GAL_US_L125 * (100 / MILE_KM125)) / cons, "mpg");
        put("mpgUk", "折合英制", (GAL_UK_L125 * (100 / MILE_KM125)) / cons, "mpg");
        put("distanceKm", "里程", dist, "km");
        put("fuelLiters", "油量", litres, "L");
        const price = unitPrice("pricePerLiter", "pricePerLiter", "元/L");
        if (price !== undefined) {
          put("cost", `油费（按 ${fmt125(price)} ${currency()}/L）`, litres * price, currency());
          put("costPer100Km", "每百公里油费", cons * price, currency());
          put("costPerKm", "每公里油费", (cons * price) / 100, currency());
        } else {
          lines.push("（没给油价 pricePerLiter，只算油耗不编价格；给了油价可算每公里成本）");
        }
        break;
      }
      case "ev": {
        const distance = num("distanceKm", "distanceKm", "km", { max: 1e9 });
        const energy = num("energyKwh", "kwh", "kWh", { max: 1e12 });
        const per100Given = num("kwhPer100", "kwhPer100", "kWh/100km", { max: 1e4 });
        const batteryKwh = num("batteryKwh", "kwh", "kWh", { max: 1e9 });
        const usableGiven = percent("usablePercent");
        if (usableGiven !== undefined && batteryKwh === undefined)
          bad("ev: usablePercent only applies with batteryKwh （算满电续航）; nothing was done");
        if (usableGiven !== undefined && usableGiven === 0)
          bad("usablePercent must be > 0; nothing was done");
        const known = [distance, energy, per100Given].filter((v) => v !== undefined).length;
        if (known < 2 && !(batteryKwh !== undefined && per100Given !== undefined))
          bad("op=ev （电耗） needs any two of distanceKm （里程）/energyKwh （用电量）/kwhPer100 （百公里电耗）, or batteryKwh+kwhPer100 算续航； nothing was done");
        let dist = distance, kwh = energy, cons = per100Given;
        if (dist !== undefined && kwh !== undefined && cons !== undefined)
          agree("distance×kwhPer100/100 and energyKwh", (dist * cons) / 100, kwh);
        if (cons === undefined) cons = (kwh! / dist!) * 100;
        if (kwh === undefined && dist !== undefined) kwh = (dist * cons) / 100;
        if (dist === undefined && kwh !== undefined) dist = (kwh / cons) * 100;
        put("kwhPer100", "百公里电耗", cons, "kWh/100km");
        put("kmPerKwh", "每度可跑", 100 / cons, "km/kWh");
        if (dist !== undefined) put("distanceKm", "里程", dist, "km");
        if (kwh !== undefined) put("energyKwh", "用电量", kwh, "kWh（度）");
        if (batteryKwh !== undefined) {
          const usable = usableGiven ?? 100;
          put("rangeKm", `满电续航（电池 ${fmt125(batteryKwh)} 度${usableGiven === undefined ? "，按 100% 可用计" : `，可用 ${fmt125(usable)}%`}）`,
            ((batteryKwh * usable) / 100 / cons) * 100, "km");
          lines.push("（续航按给定电耗匀速估算，实际受温度/车速/空调影响）");
        }
        const price = unitPrice("pricePerKwh", "pricePerKwh", "元/度");
        if (price !== undefined) {
          if (kwh !== undefined)
            put("cost", `电费（按 ${fmt125(price)} ${currency()}/度）`, kwh * price, currency());
          put("costPer100Km", "每百公里电费", cons * price, currency());
          put("costPerKm", "每公里电费", (cons * price) / 100, currency());
        } else {
          lines.push("（没给电价 pricePerKwh，只算电耗不编价格；给了电价可算每公里成本）");
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（价格/效率只用你给的数、不查价不编造；纯单位换算用 convert_units，"
      + "纯算式用 math_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "energy_calc",
    description: "Deterministic electricity, battery, charging, fuel and EV consumption math — never recall formulas or unit factors in your head （用电 电费 阶梯电价 电池容量 充电 油耗 电耗 续航）. op=electricity 用电/电费： power （功率， plain number = W, suffixes like \"1.5kW\" ok) + hours （时长， \"90分钟\" ok; with days 天数 it means hours per day, count 台数 multiplies) or energyKwh directly -> kWh （度）; add pricePerKwh 电价 or tiers 阶梯 [{upTo,price},...] for cost. op=battery 电池： mah+voltage or wh -> Wh/kWh (mAh alone cannot give Wh without voltage), loadPower 负载功率 -> runtime, chargePower 充电功率 (plain = kW) -> full-charge time. op=charge 充电： batteryKwh 电池度数 + fromPercent/toPercent 起止电量 (default 0->100, stated) + chargePower -> energy, time, cost with pricePerKwh. op=fuel 油耗： any two of distanceKm 里程/fuelLiters 油量/fuelPer100 百公里油耗 (or mpgUs/mpgUk) -> L/100km, km/L, both mpg, cost with pricePerLiter 油价； a bare 加仑/gal is refused as ambiguous. op=ev 电耗： any two of distanceKm/energyKwh/kwhPer100 百公里电耗， plus batteryKwh (+usablePercent) for range. Prices and efficiency (percent points, 85 = 85%) are only ever the user's numbers, never invented; missing op is inferred only from an unambiguous field set, stated. For unit conversion alone use convert_units; for plain arithmetic use math_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC125).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "electricity 用电/电费， battery 电池， charge 充电， fuel 油耗， ev 电耗 (inferred from fields only when unambiguous)",
            power: "appliance power, plain number = W, suffix ok e.g. \"1.5kW\" （功率）",
            hours: "duration in hours, suffix ok e.g. \"90分钟\"; with days it is hours per day （时长）",
            days: "number of days (electricity power mode) （天数）",
            count: "number of appliances （台数）",
            energyKwh: "energy in kWh （度）, suffix Wh ok （用电量）",
            pricePerKwh: "electricity price per kWh （电价， user-given, never looked up)",
            tiers: "tiered pricing steps [{upTo: kWh cap, price: per-kWh}, ...], last step may omit upTo （阶梯电价）",
            mah: "battery capacity mAh, suffix Ah ok （毫安时）",
            voltage: "battery voltage V （电压）",
            wh: "battery energy Wh, suffix kWh ok （瓦时）",
            loadPower: "load power, plain number = W （负载功率）",
            chargePower: "charging power, plain number = kW, suffix W ok （充电功率）",
            efficiency: "efficiency in percent points, 85 = 85% (default 100 ideal, stated) （效率）",
            batteryKwh: "battery capacity in kWh （电池度数）",
            fromPercent: "charge start SOC percent (default 0, stated) （起始电量）",
            toPercent: "charge target SOC percent (default 100, stated) （目标电量）",
            distanceKm: "distance, plain number = km, suffix 英里/mi ok （里程）",
            fuelLiters: "fuel volume, plain number = L, suffix 美制加仑/galUS or 英制加仑/galUK (bare 加仑 refused) （油量）",
            fuelPer100: "fuel consumption L/100km （百公里油耗）",
            mpgUs: "US mpg （美制 mpg)",
            mpgUk: "UK mpg （英制 mpg)",
            pricePerLiter: "fuel price per litre （油价， user-given)",
            kwhPer100: "EV consumption kWh/100km （百公里电耗）",
            usablePercent: "usable share of battery percent for range (default 100, stated) （可用比例）",
            price: "generic unit price, resolved by op (per kWh or per litre) （单价）",
            currency: "currency label for costs, default 元",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, energyCalc);
}
