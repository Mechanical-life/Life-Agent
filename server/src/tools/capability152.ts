// loop152 capability batch: storage_calc — deterministic storage
// / backup arithmetic （存储计算 RAID可用容量 硬盘容量 传输时间
// 备份要多大 保留多少天 增长预测 什么时候满 硬盘比价 每TB多少钱
// 需要几块盘 需要多大带宽） — zero new dependencies, no
// credentials/cost/network, read-only (returns text, writes no
// file).
// Gap evidence: the 182-tool catalog prices subscriptions,
// transit, parking, taxi rides, mobile plans, shipping, rent,
// deals and dining bills, and convert_units converts bare units,
// but nothing does storage arithmetic: grep RAID in every tool
// source is zero hits. "4 块 4TB 组 RAID5 可用多少" / "500GB
// 备份走 100Mbps 要传多久" / "全量 200GB、每天变 10GB、留
// 30 天要多大盘" / "现在用了 800GB、每月涨 50GB、2TB 盘啥时
// 满" / "8TB 900 块和 12TB 1200 块每 TB 谁便宜、凑 30TB 各
// 要几块" / "要 20TB 可用、单盘 4TB、RAID6 至少几块" /
// "500GB 要在 8 小时内传完至少多快带宽" fall back to the model
// doing parity, bit/byte, retention and growth arithmetic in its
// head, where the classic slip is Mbps vs MB/s (8x) or GB vs GiB.
// Rules (stated in results): NO vendor or cloud price list, drive
// model, broadband plan or backup-retention policy is built in —
// every capacity, speed, price, growth and compression figure is
// the user's, never a customary default looked up or assumed.
// Units are named in the field and never converted silently:
// dataGB is decimal (1 GB = 1000 MB = 8000 Mb), dataGiB is binary
// (1 GiB = 2^30 bytes), speedMbps is megabits/s and speedMBps is
// decimal megabytes/s; giving both forms of one quantity refuses
// instead of picking one. RAID usable capacity is the plain
// parity/mirror arithmetic for equal-sized drives, stated as
// such — mixed drive sizes, filesystem overhead and hot spares
// are not modelled and the result says so. Transfer time at an
// absent efficiencyRate is the theoretical line-rate figure and
// is stated as such (real throughput is lower; the user's own
// efficiency fraction prices it). Retention prices one full copy
// plus one daily-change incremental for each further retained
// day, stated as the model; a different backup scheme is not
// guessed. Growth is the user's linear or monthly-rate figure
// projected as given, stated, not a forecast of their data.
// Price comparison is capacity arithmetic only — speed, lifespan
// and warranty are not built in and no drive is recommended.
// Unknown / credential-shaped / unrelated fields refuse by name
// (credential check via the D85 toolSpecGuard core, which reads
// the credential-field leaf), credential values never echoed,
// parameter errors never echo the raw string, names echo only in
// safe shape. Arithmetic only — no purchase or provider advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolShowVal as showVal, toolFmtNum, toolSafeEcho, toolRangedParsers, toolShortLabel, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt152(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef152 { zh: string; fields: string[] }
const OPS152: Record<string, OpDef152> = {
  raid: { zh: "可用容量", fields: ["drives", "driveSizeTB", "raidLevel"] },
  transfer: { zh: "传输时间", fields: ["dataGB", "dataGiB", "speedMbps", "speedMBps", "efficiencyRate"] },
  retention: { zh: "备份保留", fields: ["fullGB", "dailyChangeGB", "retainDays", "copies", "compressedFraction"] },
  growth: { zh: "增长预测", fields: ["currentGB", "capacityGB", "growthPerMonthGB", "growthRateMonthly", "horizonMonths"] },
  compare: { zh: "硬盘比价", fields: ["items", "targetTB", "currency"] },
  needed: { zh: "需要多少", fields: ["targetUsableTB", "driveSizeTB", "raidLevel", "dataGB", "dataGiB", "windowHours", "efficiencyRate"] },
};
const OP_ALIAS152: Record<string, string> = {
  raid: "raid", "可用容量": "raid", "raid可用多少": "raid", "阵列容量": "raid",
  transfer: "transfer", "传输时间": "transfer", "传多久": "transfer", "下载多久": "transfer", "备份传多久": "transfer",
  retention: "retention", "备份保留": "retention", "备份要多大": "retention", "保留多少天": "retention",
  growth: "growth", "增长预测": "growth", "什么时候满": "growth", "多久装满": "growth", "啥时满": "growth",
  compare: "compare", "硬盘比价": "compare", "每tb多少钱": "compare", "容量比价": "compare",
  needed: "needed", "需要多少": "needed", "需要几块盘": "needed", "需要多大带宽": "needed", "至少多快": "needed",
};

const SPEC152: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  drives: ["drives", "硬盘块数", "盘数"],
  driveSizeTB: ["driveSizeTB", "单盘容量TB", "单盘TB"],
  raidLevel: ["raidLevel", "raid级别", "阵列级别"],
  dataGB: ["dataGB", "数据GB", "数据量GB"],
  dataGiB: ["dataGiB", "数据GiB", "数据量GiB"],
  speedMbps: ["speedMbps", "带宽Mbps", "速度Mbps"],
  speedMBps: ["speedMBps", "速度MBps", "速度MB每秒"],
  efficiencyRate: ["efficiencyRate", "实际效率", "效率比例"],
  fullGB: ["fullGB", "全量GB", "全量大小GB"],
  dailyChangeGB: ["dailyChangeGB", "每天变化GB", "日增量GB"],
  retainDays: ["retainDays", "保留天数", "留多少天"],
  copies: ["copies", "备份份数", "份数"],
  compressedFraction: ["compressedFraction", "压缩后比例", "压缩比例"],
  currentGB: ["currentGB", "已用GB", "当前用量GB"],
  capacityGB: ["capacityGB", "总容量GB", "盘容量GB"],
  growthPerMonthGB: ["growthPerMonthGB", "每月增长GB", "月增GB"],
  growthRateMonthly: ["growthRateMonthly", "每月增长率", "月增长率"],
  horizonMonths: ["horizonMonths", "预测月数", "几个月后"],
  items: ["items", "硬盘清单", "方案清单"],
  targetTB: ["targetTB", "目标容量TB", "要凑TB"],
  targetUsableTB: ["targetUsableTB", "目标可用TB", "可用容量TB"],
  windowHours: ["windowHours", "时间窗小时", "几小时内"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability152Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const storageCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC152, "storage_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC152, name, "storage_calc", "json");
    const present = Object.keys(SPEC152).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS152[key] ?? OP_ALIAS152[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS152).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (bare unit conversion is convert_units, battery/charging is energy_calc; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("items") && subset(OPS152.compare!.fields)) op = "compare";
      else if (has("fullGB", "dailyChangeGB", "retainDays") && subset(OPS152.retention!.fields)) op = "retention";
      else if (has("currentGB", "capacityGB") && subset(OPS152.growth!.fields)) op = "growth";
      else if (has("speedMbps", "speedMBps") && subset(OPS152.transfer!.fields)) op = "transfer";
      else if (has("targetUsableTB", "windowHours") && subset(OPS152.needed!.fields)) op = "needed";
      else if (has("drives") && subset(OPS152.raid!.fields)) op = "raid";
      if (!op)
        bad(`storage_calc needs op （类型，如 可用容量/传输时间/备份保留/增长预测/硬盘比价/需要多少） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS152[op!]!.zh}）`;
    }
    const def = OPS152[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged, numIn } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt152(n)}; nothing was done`);
      return n;
    };
    const optInt = (name: string, zh: string, min: number, max: number): number | undefined => {
      if (field(name) === undefined) return undefined;
      return intOf(name, zh, min, max);
    };
    const posOf = (name: string, zh: string, max: number): number => {
      const n = ranged(name, zh, 0, max);
      if (n <= 0)
        bad(`${name} (${zh}) must be above 0 — a zero ${zh} prices nothing here; nothing was done`);
      return n;
    };

    /* RAID level: the user's, never defaulted; equal-sized drives */
    const levelOf = (): number => {
      const vv = field("raidLevel");
      if (vv === undefined)
        bad(`op=${op} (${def.zh}) needs raidLevel (0/1/5/6/10) — the array level is not guessed; nothing was done`);
      const key = typeof vv === "number" ? String(vv)
        : typeof vv === "string" ? vv.trim().toLowerCase().replace(/^raid[\s_-]?/, "") : "";
      if (!["0", "1", "5", "6", "10"].includes(key))
        bad(`raidLevel ${safeEcho(vv)} is not one of 0/1/5/6/10 — other levels are not priced here; nothing was done`);
      return Number(key);
    };
    const minDrives = (level: number): number =>
      level === 5 ? 3 : level === 6 || level === 10 ? 4 : 2;
    const usableTB = (drives: number, sizeTB: number, level: number): number =>
      level === 0 ? drives * sizeTB
        : level === 1 ? sizeTB
          : level === 5 ? (drives - 1) * sizeTB
            : level === 6 ? (drives - 2) * sizeTB
              : (drives / 2) * sizeTB;
    const checkDrives = (drives: number, level: number): void => {
      if (drives < minDrives(level))
        bad(`RAID${level} needs at least ${minDrives(level)} drives, got ${drives}; nothing was done`);
      if (level === 10 && drives % 2 !== 0)
        bad(`RAID10 drives come in mirror pairs, so the count must be even, got ${drives}; nothing was done`);
    };

    /* data amount: exactly one unit form, never picked for the user */
    const dataBits = (): { bits: number; label: string; amount: number; unit: string } => {
      const hasGB = field("dataGB") !== undefined;
      const hasGiB = field("dataGiB") !== undefined;
      if (hasGB && hasGiB)
        bad(`give dataGB (decimal) or dataGiB (binary), not both — which unit the amount is in is not guessed; nothing was done`);
      if (!hasGB && !hasGiB)
        bad(`op=${op} (${def.zh}) needs dataGB （数据GB，十进制） or dataGiB （数据GiB，二进制） — the amount and its unit are not guessed; nothing was done`);
      if (hasGB) {
        const amount = ranged("dataGB", "数据GB", 0, 1e12);
        return { bits: amount * 8e9, label: `${fmt152(amount)} GB（十进制）`, amount, unit: "GB" };
      }
      const amount = ranged("dataGiB", "数据GiB", 0, 1e12);
      return { bits: amount * 2 ** 33, label: `${fmt152(amount)} GiB（二进制）`, amount, unit: "GiB" };
    };
    const efficiencyOf = (): { rate: number; given: boolean } => {
      const rate = optRanged("efficiencyRate", "实际效率（八成填 0.8）", 0, 1);
      if (rate !== undefined && rate <= 0)
        bad(`efficiencyRate （实际效率） is 0 — at zero throughput nothing ever arrives; nothing was done`);
      return { rate: rate ?? 1, given: rate !== undefined };
    };
    const durationText = (seconds: number): string => {
      if (seconds < 60) return `${fmt152(seconds)} 秒`;
      if (seconds < 3600) return `${fmt152(seconds / 60)} 分钟`;
      if (seconds < 86400) return `${fmt152(seconds / 3600)} 小时`;
      return `${fmt152(seconds / 86400)} 天`;
    };

    const lines: string[] = [];
    const details: Record<string, unknown> = { op };
    const cur = toolCurrencyLabel(field);

    switch (op) {
      case "raid": {
        const drives = intOf("drives", "硬盘块数", 1, 10000);
        const sizeTB = posOf("driveSizeTB", "单盘容量TB", 1e6);
        const level = levelOf();
        checkDrives(drives, level);
        const usable = usableTB(drives, sizeTB, level);
        const raw = drives * sizeTB;
        const tolerance = level === 0 ? "不能坏盘（坏一块全丢）"
          : level === 1 ? `最多坏 ${drives - 1} 块（剩一块还在）`
            : level === 5 ? "能坏 1 块"
              : level === 6 ? "能坏 2 块"
                : "每对镜像里能坏 1 块（最少保证坏 1 块不丢）";
        Object.assign(details, { drives, driveSizeTB: sizeTB, raidLevel: level,
          rawTB: raw, usableTB: usable, overheadTB: raw - usable,
          efficiency: usable / raw,
          faultToleranceDrives: level === 0 ? 0 : level === 1 ? drives - 1
            : level === 5 || level === 10 ? 1 : 2 });
        lines.push(`${drives} 块 × ${fmt152(sizeTB)} TB 组 RAID${level}：原始容量 ${fmt152(raw)} TB，可用 ${fmt152(usable)} TB（利用率 ${fmt152(usable / raw * 100)}%，冗余占 ${fmt152(raw - usable)} TB），${tolerance}`);
        lines.push("（按等容量盘的镜像/校验算术算；混插不同容量、文件系统占用、热备盘一律不内置，实际可用会比这里少一点）");
        break;
      }
      case "transfer": {
        const data = dataBits();
        const hasMbps = field("speedMbps") !== undefined;
        const hasMBps = field("speedMBps") !== undefined;
        if (hasMbps && hasMBps)
          bad(`give speedMbps (megabits/s) or speedMBps (megabytes/s), not both — Mbps and MB/s differ 8x and which one is meant is not guessed; nothing was done`);
        if (!hasMbps && !hasMBps)
          bad(`op=transfer （传输时间） needs speedMbps （带宽Mbps） or speedMBps （速度MBps） — the speed and its unit are not guessed （宽带「100兆」是 100 Mbps，不是 100 MB/s）; nothing was done`);
        const speedMbps = hasMbps ? posOf("speedMbps", "带宽Mbps", 1e9)
          : posOf("speedMBps", "速度MBps", 1e9) * 8;
        const eff = efficiencyOf();
        const seconds = data.bits / (speedMbps * 1e6 * eff.rate);
        if (!Number.isFinite(seconds))
          bad(`the given amount and speed do not price to a usable duration here; nothing was done`);
        Object.assign(details, { dataAmount: data.amount, dataUnit: data.unit,
          speedMbps, speedMBps: speedMbps / 8,
          ...(eff.given ? { efficiencyRate: eff.rate } : {}),
          effectiveMbps: speedMbps * eff.rate,
          seconds, minutes: seconds / 60, hours: seconds / 3600 });
        lines.push(`${data.label} 走 ${fmt152(speedMbps)} Mbps（=${fmt152(speedMbps / 8)} MB/s）${eff.given ? `、按你给的实际效率 ${fmt152(eff.rate)}` : ""}：约 ${durationText(seconds)}（${fmt152(seconds)} 秒）`);
        lines.push(eff.given
          ? "（效率是你给的假设；协议开销、源盘/目标盘速度、限速一律不内置）"
          : "（未给实际效率，这是满速理论值——实际受协议开销和两端盘速影响只会更慢；给 efficiencyRate 如 0.8 可按八成算）");
        break;
      }
      case "retention": {
        const fullGB = ranged("fullGB", "全量GB", 0, 1e12);
        if (field("dailyChangeGB") === undefined)
          bad(`op=retention （备份保留） needs dailyChangeGB （每天变化GB） — how much changes a day is not guessed (give 0 if nothing changes); nothing was done`);
        const dailyGB = ranged("dailyChangeGB", "每天变化GB", 0, 1e12);
        const retainDays = intOf("retainDays", "保留天数", 1, 36500);
        const copies = optInt("copies", "备份份数", 1, 1000) ?? 1;
        const compressed = optRanged("compressedFraction", "压缩后比例（压到一半填 0.5）", 0, 1);
        if (compressed !== undefined && compressed <= 0)
          bad(`compressedFraction （压缩后比例） is 0 — data does not compress to nothing; nothing was done`);
        const frac = compressed ?? 1;
        const perCopyGB = (fullGB + dailyGB * (retainDays - 1)) * frac;
        const totalGB = perCopyGB * copies;
        if (!Number.isFinite(totalGB) || totalGB > 1e15)
          bad(`the given sizes, days and copies run past what can be priced here; nothing was done`);
        Object.assign(details, { fullGB, dailyChangeGB: dailyGB, retainDays,
          copies, ...(compressed !== undefined ? { compressedFraction: compressed } : {}),
          perCopyGB, totalGB, totalTB: totalGB / 1000 });
        lines.push(`全量 ${fmt152(fullGB)} GB、每天变 ${fmt152(dailyGB)} GB、留 ${retainDays} 天、${copies} 份${compressed !== undefined ? `、按你给的压缩后比例 ${fmt152(compressed)}` : ""}：每份 ${fmt152(perCopyGB)} GB，共 ${fmt152(totalGB)} GB（十进制 ${fmt152(totalGB / 1000)} TB）`);
        lines.push("（模型明说：第 1 天一份全量、其后每天一份日增量；全量轮换/去重/快照占用等别的备份方式不猜，压缩比未给按不压缩算）");
        break;
      }
      case "growth": {
        const currentGB = ranged("currentGB", "已用GB", 0, 1e12);
        const capacityGB = posOf("capacityGB", "总容量GB", 1e12);
        const hasLinear = field("growthPerMonthGB") !== undefined;
        const hasRate = field("growthRateMonthly") !== undefined;
        if (hasLinear && hasRate)
          bad(`give growthPerMonthGB (fixed GB a month) or growthRateMonthly (fraction a month), not both — which growth shape is meant is not guessed; nothing was done`);
        if (!hasLinear && !hasRate)
          bad(`op=growth （增长预测） needs growthPerMonthGB （每月增长GB） or growthRateMonthly （每月增长率，涨一成填 0.1） — the growth figure is not guessed; nothing was done`);
        const horizonMonths = optInt("horizonMonths", "预测月数", 1, 1200);
        let monthsToFull: number | null;
        let projectedGB: number | undefined;
        let growthNote: string;
        if (hasLinear) {
          const g = ranged("growthPerMonthGB", "每月增长GB", -1e12, 1e12);
          growthNote = `每月涨 ${fmt152(g)} GB`;
          monthsToFull = currentGB >= capacityGB ? 0
            : g <= 0 ? null : (capacityGB - currentGB) / g;
          if (horizonMonths !== undefined) projectedGB = currentGB + g * horizonMonths;
          Object.assign(details, { growthPerMonthGB: g });
        } else {
          const r = ranged("growthRateMonthly", "每月增长率（涨一成填 0.1）", -0.9, 10);
          growthNote = `每月涨 ${fmt152(r * 100)}%`;
          monthsToFull = currentGB >= capacityGB ? 0
            : currentGB <= 0 || r <= 0 ? null
              : Math.log(capacityGB / currentGB) / Math.log(1 + r);
          if (horizonMonths !== undefined)
            projectedGB = currentGB * Math.pow(1 + r, horizonMonths);
          Object.assign(details, { growthRateMonthly: r });
        }
        if (projectedGB !== undefined && (!Number.isFinite(projectedGB) || projectedGB > 1e15))
          bad(`the given growth compounded over ${horizonMonths} months runs past what can be priced here; nothing was done`);
        Object.assign(details, { currentGB, capacityGB,
          usedFraction: currentGB / capacityGB,
          freeGB: capacityGB - currentGB, monthsToFull,
          ...(horizonMonths !== undefined
            ? { horizonMonths, projectedGB } : {}) });
        lines.push(`已用 ${fmt152(currentGB)} GB / 总容量 ${fmt152(capacityGB)} GB（${fmt152(currentGB / capacityGB * 100)}%，还剩 ${fmt152(capacityGB - currentGB)} GB），${growthNote}：${monthsToFull === null
          ? "按这个涨法不会满（不涨或越用越少）"
          : monthsToFull === 0 ? "已经满了/超了"
            : `约 ${fmt152(monthsToFull)} 个月后满`}${horizonMonths !== undefined ? `；${horizonMonths} 个月后约 ${fmt152(projectedGB!)} GB` : ""}`);
        lines.push("（涨多少是你给的数、按给的形状直推，这不是对你数据的预测；清理、扩容、涨速变化一律不内置）");
        break;
      }
      case "compare": {
        const vv = field("items");
        if (!Array.isArray(vv) || vv.length < 1 || vv.length > 200)
          bad(`op=compare （硬盘比价） needs items like [["8TB盘",8,900],["12TB盘",12,1200]] （标签，容量TB，价格） with at least 1 row, got ${showVal(vv)}; nothing was done`);
        interface Item152 { label: string; capacityTB: number; price: number; perTB: number }
        const items: Item152[] = [];
        for (const [i, rawRow] of (vv as unknown[]).entries()) {
          const row = rawRow as unknown[];
          if (!Array.isArray(row) || row.length !== 3 || typeof row[0] !== "string")
            bad(`items row ${i + 1} must be [标签，容量TB，价格] — capacity and price are not guessed; nothing was done`);
          const label = toolShortLabel(row[0], `items row ${i + 1} 标签`);
          const capacityTB = numIn(row[1], `items row ${i + 1} 容量TB`, 0, 1e6);
          if (capacityTB <= 0)
            bad(`items row ${i + 1} 容量TB must be above 0; nothing was done`);
          const price = numIn(row[2], `items row ${i + 1} 价格`, 0, 1e9);
          items.push({ label, capacityTB, price, perTB: price / capacityTB });
        }
        const targetTB = field("targetTB") !== undefined
          ? posOf("targetTB", "目标容量TB", 1e9) : undefined;
        const minPerTB = Math.min(...items.map((it) => it.perTB));
        const cheapestPerTB = items
          .filter((it) => Math.abs(it.perTB - minPerTB) <= 1e-9 * Math.max(1, minPerTB))
          .map((it) => it.label);
        const plans = targetTB !== undefined ? items.map((it) => {
          const units = Math.ceil(targetTB / it.capacityTB - 1e-9);
          return { label: it.label, units, totalPrice: units * it.price,
            totalCapacityTB: units * it.capacityTB };
        }) : undefined;
        const minTotal = plans ? Math.min(...plans.map((p) => p.totalPrice)) : undefined;
        const cheapestTotal = plans
          ? plans.filter((p) => Math.abs(p.totalPrice - minTotal!) <= 1e-9 * Math.max(1, minTotal!))
            .map((p) => p.label) : undefined;
        Object.assign(details, { itemCount: items.length,
          labels: items.map((it) => it.label),
          capacityTBEach: items.map((it) => it.capacityTB),
          priceEach: items.map((it) => it.price),
          pricePerTBEach: items.map((it) => it.perTB),
          cheapestPerTBLabels: cheapestPerTB,
          ...(targetTB !== undefined ? { targetTB,
            unitsEach: plans!.map((p) => p.units),
            totalPriceEach: plans!.map((p) => p.totalPrice),
            totalCapacityTBEach: plans!.map((p) => p.totalCapacityTB),
            cheapestTotalLabels: cheapestTotal } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(items.map((it) =>
          `${safeEcho(it.label)} ${fmt152(it.capacityTB)} TB、${toolMoneyText(it.price, cur)}，每 TB ${toolMoneyText(it.perTB, cur)}`).join("；"));
        lines.push(`每 TB 最便宜：${cheapestPerTB.map((lb) => safeEcho(lb)).join("、")}（${toolMoneyText(minPerTB, cur)}/TB）`);
        if (plans && targetTB !== undefined)
          lines.push(`凑够 ${fmt152(targetTB)} TB：${plans.map((p) =>
            `${safeEcho(p.label)} 要 ${p.units} 块、共 ${toolMoneyText(p.totalPrice, cur)}（实际 ${fmt152(p.totalCapacityTB)} TB）`).join("；")}；总价最便宜：${cheapestTotal!.map((lb) => safeEcho(lb)).join("、")}`);
        lines.push("（只比容量价格；速度、寿命、保修、接口一律不内置，不替你推荐买哪块，价格由你给、不查价）");
        break;
      }
      case "needed": {
        const hasTarget = field("targetUsableTB") !== undefined;
        const hasWindow = field("windowHours") !== undefined;
        if (hasTarget && hasWindow)
          bad(`op=needed （需要多少） takes targetUsableTB + driveSizeTB + raidLevel （需要几块盘） or dataGB/dataGiB + windowHours （需要多大带宽）, not both; nothing was done`);
        if (!hasTarget && !hasWindow)
          bad(`op=needed （需要多少） needs targetUsableTB + driveSizeTB + raidLevel （需要几块盘）, or dataGB/dataGiB + windowHours （需要多大带宽）; nothing was done`);
        if (hasTarget) {
          if (field("dataGB") !== undefined || field("dataGiB") !== undefined
            || field("efficiencyRate") !== undefined)
            bad(`dataGB/dataGiB/efficiencyRate with targetUsableTB has nothing to price — drop them, or give windowHours to invert into a speed; nothing was done`);
          const targetTB = posOf("targetUsableTB", "目标可用TB", 1e9);
          const sizeTB = posOf("driveSizeTB", "单盘容量TB", 1e6);
          const level = levelOf();
          let drives: number;
          if (level === 1) {
            if (targetTB > sizeTB)
              bad(`RAID1 usable capacity is one drive (${fmt152(sizeTB)} TB) however many drives mirror — ${fmt152(targetTB)} TB usable cannot come from ${fmt152(sizeTB)} TB drives at RAID1; nothing was done`);
            drives = 2;
          } else if (level === 0) drives = Math.max(2, Math.ceil(targetTB / sizeTB - 1e-9));
          else if (level === 5) drives = Math.max(3, Math.ceil(targetTB / sizeTB - 1e-9) + 1);
          else if (level === 6) drives = Math.max(4, Math.ceil(targetTB / sizeTB - 1e-9) + 2);
          else drives = Math.max(4, 2 * Math.ceil(targetTB / sizeTB - 1e-9));
          const usable = usableTB(drives, sizeTB, level);
          Object.assign(details, { targetUsableTB: targetTB, driveSizeTB: sizeTB,
            raidLevel: level, drivesNeeded: drives, usableTB: usable,
            rawTB: drives * sizeTB, spareTB: usable - targetTB });
          lines.push(`要 ${fmt152(targetTB)} TB 可用、单盘 ${fmt152(sizeTB)} TB、RAID${level}：至少 ${drives} 块（可用 ${fmt152(usable)} TB，原始 ${fmt152(drives * sizeTB)} TB，多出 ${fmt152(usable - targetTB)} TB）`);
          lines.push("（按等容量盘算、块数取够用的最小整数；热备盘、文件系统占用不内置，要热备自己再加一块）");
        } else {
          if (field("driveSizeTB") !== undefined || field("raidLevel") !== undefined)
            bad(`driveSizeTB/raidLevel with windowHours has nothing to price — drop them, or give targetUsableTB to invert into a drive count; nothing was done`);
          const data = dataBits();
          const windowHours = posOf("windowHours", "时间窗小时", 1e6);
          const eff = efficiencyOf();
          const requiredMbps = data.bits / (windowHours * 3600) / 1e6 / eff.rate;
          if (!Number.isFinite(requiredMbps))
            bad(`the given amount and window do not price to a usable speed here; nothing was done`);
          Object.assign(details, { dataAmount: data.amount, dataUnit: data.unit,
            windowHours, ...(eff.given ? { efficiencyRate: eff.rate } : {}),
            requiredMbps, requiredMBps: requiredMbps / 8 });
          lines.push(`${data.label} 要在 ${fmt152(windowHours)} 小时内传完：至少 ${fmt152(requiredMbps)} Mbps（=${fmt152(requiredMbps / 8)} MB/s）${eff.given ? `，已按你给的实际效率 ${fmt152(eff.rate)} 折算` : ""}`);
          lines.push(eff.given
            ? "（效率是你给的假设；协议开销与两端盘速不内置）"
            : "（未给实际效率，这是理论下限——实际要留余量；给 efficiencyRate 如 0.8 可按八成折算）");
        }
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（容量/速度/价格/增长率/压缩比一律由你给，不内置任何厂商或云厂商的价表、硬盘型号、宽带套餐或备份保留制度，不查价；"
      + "GB/TB 是十进制、GiB 是二进制、Mbps 与 MB/s 差 8 倍，单位都写在字段名里不偷换；只算数，不替你决定买哪块盘订哪家；裸单位换算是 convert_units、电池充电是 energy_calc、订阅总账是 subscription_calc）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "storage_calc",
    description: "Deterministic storage / backup maths — never work out parity, bit/byte, retention or growth arithmetic in your head （存储计算 RAID可用容量 硬盘容量 传输时间 传多久 备份要多大 保留多少天 增长预测 什么时候满 硬盘比价 每TB多少钱 需要几块盘 需要多大带宽）. No vendor or cloud price list, drive model, broadband plan or backup-retention policy built in: every capacity, speed, price, growth and compression figure is the user's. Units are named in the field and never converted silently: dataGB decimal (1 GB = 8000 Mb), dataGiB binary (2^30 bytes), speedMbps megabits/s vs speedMBps megabytes/s (8x apart); both forms of one quantity refuse. op=raid drives + driveSizeTB + raidLevel (0/1/5/6/10) -> raw/usable TB, efficiency, fault tolerance for equal-sized drives (mixed sizes, filesystem overhead, hot spares not modelled, stated). op=transfer dataGB xor dataGiB + speedMbps xor speedMBps (+efficiencyRate) -> duration; absent efficiency is the theoretical line-rate figure and is stated as such. op=retention fullGB + dailyChangeGB + retainDays (+copies, +compressedFraction) -> backup size for one full plus a daily incremental per further retained day, model stated. op=growth currentGB + capacityGB + growthPerMonthGB xor growthRateMonthly (+horizonMonths) -> months until full (or never, stated) and projected use; the growth figure is the user's, not a forecast. op=compare items [[label,capacityTB,price],...] (+targetTB) -> price per TB, cheapest per TB, and units/total price to reach a target capacity (speed/lifespan/warranty not built in, no drive recommended). op=needed targetUsableTB + driveSizeTB + raidLevel -> minimum drive count and usable capacity (RAID1 target above one drive refuses); or dataGB/dataGiB + windowHours (+efficiencyRate) -> minimum Mbps/MBps. Missing op inferred only from an unambiguous field set. Bare units convert_units, battery energy_calc, subscriptions subscription_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC152).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "raid 可用容量， transfer 传输时间， retention 备份保留， growth 增长预测， compare 硬盘比价， needed 需要多少 (inferred from an unambiguous field set only)",
            drives: "number of equal-sized drives （硬盘块数） for op=raid",
            driveSizeTB: "capacity of one drive in TB （单盘容量TB）",
            raidLevel: "0, 1, 5, 6 or 10 （raid级别）; never defaulted",
            dataGB: "data amount in decimal GB （数据GB）; xor dataGiB",
            dataGiB: "data amount in binary GiB （数据GiB）; xor dataGB",
            speedMbps: "speed in megabits/s （带宽Mbps，宽带「100兆」=100); xor speedMBps",
            speedMBps: "speed in decimal megabytes/s （速度MBps）; xor speedMbps",
            efficiencyRate: "real throughput as a fraction of line rate, 八成 = 0.8 （实际效率）; absent = theoretical figure, stated",
            fullGB: "full backup size in GB （全量GB） for op=retention",
            dailyChangeGB: "GB changed per day （每天变化GB） for op=retention; give 0 if nothing changes",
            retainDays: "days of backups retained （保留天数） for op=retention",
            copies: "backup copies kept （备份份数）; absent = 1, stated in the model line",
            compressedFraction: "size after compression as a fraction, 压到一半 = 0.5 （压缩后比例）; absent = no compression",
            currentGB: "GB currently used （已用GB） for op=growth",
            capacityGB: "total capacity in GB （总容量GB） for op=growth",
            growthPerMonthGB: "fixed GB growth per month （每月增长GB）; xor growthRateMonthly",
            growthRateMonthly: "growth fraction per month, 涨一成 = 0.1 （每月增长率）; xor growthPerMonthGB",
            horizonMonths: "months ahead to project （预测月数） for op=growth",
            items: "rows [[label,capacityTB,price],...] （硬盘清单） for op=compare",
            targetTB: "capacity to reach in TB （目标容量TB） for op=compare",
            targetUsableTB: "usable capacity wanted in TB （目标可用TB） for op=needed drive count",
            windowHours: "hours the transfer must fit in （时间窗小时） for op=needed speed",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, storageCalc);
}
