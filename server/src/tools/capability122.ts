// loop122 capability batch: almanac_periods — the traditional
// Chinese seasonal periods sanfu （三伏， the dog days) and shujiu
// （数九， the nine nine-day winter counts), plus where a given date
// falls in them — zero new dependencies, no credentials/cost/network,
// read-only (returns text, writes no file).
// Gap evidence: the 152-tool catalog has solar_terms (term-change
// instants only), date_calc (lunar conversion, ganzhi YEAR only) and
// weather (live forecast), but nothing answers "今年哪天入伏 / 三伏
// 共多少天 / 今天是第几九 / 三九从哪天到哪天" offline — the model
// estimates from memory and is routinely off by days, and the 30-vs-40
// day sanfu distinction is exactly what memory gets wrong. This was
// registered as a follow-up in REPORT121-cap §5 （三伏/数九）.
// Rules (stated in results): sanfu starts on the third geng day
// counting from the summer solstice （夏至三庚数头伏）; if the solstice
// itself is a geng day it counts as the first geng （如夏至日得庚，
// 便为初庚）, the fourth geng starts zhongfu, and the first geng day
// on/after liqiu starts mofu （立秋日得庚，亦即为末伏） — so zhongfu
// is 10 or 20 days and the total is 30 or 40. Shujiu counts nine
// 9-day periods starting ON the winter solstice day. Term dates are
// Beijing-calendar dates from capability119's fixed-qi instants
// (±2 minutes); ganzhi day counting is continuous (anchor
// 1949-10-01 = jiazi day, cross-checked 2024-01-01 = jiazi,
// 2000-01-01 = wuwu). These are calendar periods, NOT a weather
// forecast — a fu day is not a promise of heat.
// Pick-not-type: no system-known candidate set here (the user names
// the year/date), so nothing is auto-filled or auto-run.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";
import {
  civilFromDays108, daysFromCivil108, fmt108, parseDate108, weekday108,
  type Civil108,
} from "./capability108.js";
import { yearTerms119 } from "./capability119.js";
import { WEEKDAY_ZH, beijingYearReader, localPartsInTz } from "./tz-format.js";

/* ---------- ganzhi day + term dates (Beijing calendar) ---------- */

const STEMS122 = "甲乙丙丁戊己庚辛壬癸";
const BRANCHES122 = "子丑寅卯辰巳午未申酉戌亥";
const ANCHOR122 = daysFromCivil108(1949, 10, 1); // 甲子日
const mod122 = (n: number, m: number): number => ((n % m) + m) % m;

/** Sexagenary （干支） name of a civil date, e.g. 庚戌. */
export function ganzhiDay122(c: Civil108): string {
  const i = mod122(daysFromCivil108(c.y, c.m, c.d) - ANCHOR122, 60);
  return STEMS122[i % 10]! + BRANCHES122[i % 12]!;
}
/** First geng day on or after day-number z (the day itself counts). */
const firstGeng122 = (z: number): number =>
  z + mod122(6 - mod122(z - ANCHOR122, 10), 10);

const termDateCache122 = new Map<string, Civil108>();
/** Beijing-calendar date of a solar term in a year (capability119). */
function termDate122(year: number, zh: string): Civil108 {
  const key = `${year}:${zh}`;
  const hit = termDateCache122.get(key);
  if (hit) return hit;
  const ev = yearTerms119(year).find((e) => e.term.zh === zh);
  if (!ev) throw new ToolError("bad-args", `solar term ${zh} not found for ${year}`);
  const date = localPartsInTz(ev.ms, "Asia/Shanghai", true).date;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const civil = { y, m, d };
  if (termDateCache122.size > 400) termDateCache122.clear();
  termDateCache122.set(key, civil);
  return civil;
}
const zOf122 = (c: Civil108): number => daysFromCivil108(c.y, c.m, c.d);
const fmtZ122 = (z: number): string => fmt108(civilFromDays108(z));

export interface Period122 {
  name: string; alias: string;
  start: string; end: string; days: number;
}
export interface Sanfu122 {
  year: number; xiazhi: string; liqiu: string;
  periods: Period122[]; totalDays: number; zhongDays: number;
  rufu: string; chufu: string; // 入伏 = 初伏首日； 出伏 = 末伏次日
}
export interface Shujiu122 {
  year: number; dongzhi: string;
  periods: Period122[]; end: string;
}

/** Sanfu （三伏） of a year: third geng from xiazhi, first geng on/after liqiu. */
export function sanfu122(year: number): Sanfu122 {
  const xiazhi = termDate122(year, "夏至");
  const liqiu = termDate122(year, "立秋");
  const chu = firstGeng122(zOf122(xiazhi)) + 20; // third geng day
  const zhong = chu + 10; // fourth geng day
  const mo = firstGeng122(zOf122(liqiu));
  const mk = (name: string, alias: string, s: number, e: number): Period122 => ({
    name, alias, start: fmtZ122(s), end: fmtZ122(e), days: e - s + 1,
  });
  const periods = [
    mk("初伏", "头伏", chu, chu + 9),
    mk("中伏", "二伏", zhong, mo - 1),
    mk("末伏", "终伏", mo, mo + 9),
  ];
  return {
    year, xiazhi: fmt108(xiazhi), liqiu: fmt108(liqiu), periods,
    totalDays: mo + 10 - chu, zhongDays: mo - zhong,
    rufu: fmtZ122(chu), chufu: fmtZ122(mo + 10),
  };
}

const JIU_NAMES122 = ["一九", "二九", "三九", "四九", "五九", "六九", "七九", "八九", "九九"];
const JIU_SAYING122 = [
  "一九二九不出手", "一九二九不出手", "三九四九冰上走", "三九四九冰上走",
  "五九六九沿河看柳", "五九六九沿河看柳", "七九河开", "八九雁来",
  "九九加一九，耕牛遍地走",
];

/** Shujiu （数九） of the winter whose dongzhi falls in `year`. */
export function shujiu122(year: number): Shujiu122 {
  const dongzhi = termDate122(year, "冬至");
  const start = zOf122(dongzhi);
  const periods = JIU_NAMES122.map((name, i) => ({
    name, alias: JIU_SAYING122[i]!,
    start: fmtZ122(start + i * 9), end: fmtZ122(start + i * 9 + 8), days: 9,
  }));
  return { year, dongzhi: fmt108(dongzhi), periods, end: fmtZ122(start + 80) };
}

/* ---------- tool registration ---------- */

const SPEC122: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation", "操作"],
  year: ["year", "年份", "年"],
  date: ["date", "day", "日期", "哪天"],
};
const OP122: Record<string, string> = {
  sanfu: "sanfu", dogdays: "sanfu", dog_days: "sanfu",
  "三伏": "sanfu", "伏天": "sanfu", "入伏": "sanfu", "出伏": "sanfu",
  "头伏": "sanfu", "初伏": "sanfu", "中伏": "sanfu", "末伏": "sanfu",
  shujiu: "shujiu", nine: "shujiu",
  "数九": "shujiu", "冬九九": "shujiu", "一九": "shujiu",
  "三九": "shujiu", "九九": "shujiu", "第几九": "date",
  date: "date", today: "date", status: "date", on: "date",
  "今天": "date", "当前": "date", "状态": "date", "在伏天吗": "date",
};
const YEAR_MIN122 = 1900, YEAR_MAX122 = 2100;

export function registerCapability122Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const almanacPeriods: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC122, "almanac_periods");
    const field = (name: string): unknown => toolSpecField(a, SPEC122, name, "almanac_periods", "json");
    const presentFields = Object.keys(SPEC122).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      op = typeof opRaw === "string"
        ? OP122[opRaw.trim()] ?? OP122[opRaw.trim().toLowerCase()] : undefined;
      if (!op) bad(`op must be sanfu, shujiu, or date, got "${String(opRaw).slice(0, 40)}"`);
    } else if (field("date") !== undefined) {
      op = "date"; opNote = "（未指定 op，按 date 字段查该日在三伏/数九中的位置）";
    } else if (field("year") !== undefined) {
      op = "sanfu"; opNote = "（未指定 op，按 year 字段查该年三伏；查数九请给 op=shujiu）";
    } else {
      op = "date"; opNote = "（未指定 op 与 date，按今天查三伏/数九状态）";
    }
    const onlyFields = (names: string[]): void => toolOnlyFields(presentFields, names, `op=${op}`, "op");
    const { todayBeijing, readYear } = beijingYearReader(field, bad, YEAR_MIN122, YEAR_MAX122);
    const periodLine = (p: Period122): string =>
      `${p.name}（${p.alias}）：${p.start} 至 ${p.end}，共 ${p.days} 天`;
    const footer = "（按北京时间日期口径：夏至/立秋/冬至取定气法交节日的北京日期"
      + "（交节时刻约 ±2 分钟，极少数年份交节贴近午夜时节气日可能与个别历书差一天，"
      + "三伏/数九随之差一天）；干支纪日连续不断，节气当日逢庚计入"
      + "（夏至逢庚为初庚、立秋逢庚即末伏）；这是历法时段、不是天气预报，"
      + "伏天不等于实际高温。节气时刻用 solar_terms，农历日期用 date_calc）";

    if (op === "sanfu") {
      onlyFields(["year"]);
      const { year, note } = readYear();
      const r = sanfu122(year);
      const lines = [
        `${year} 年三伏${opNote}${note}：${r.rufu} 入伏，${r.chufu} 出伏，共 ${r.totalDays} 天`,
        ...r.periods.map(periodLine),
        `中伏 ${r.zhongDays} 天，所以今年三伏是 ${r.totalDays} 天`
        + `（中伏 10 天则全程 30 天、20 天则 40 天）；`
        + `推算依据：夏至 ${r.xiazhi} 后第三个庚日入初伏、第四个庚日入中伏，`
        + `立秋 ${r.liqiu} 后第一个庚日入末伏`,
        footer,
      ];
      return { text: lines.join("\n"), details: { op, ...r } };
    }

    if (op === "shujiu") {
      onlyFields(["year"]);
      const { year, note } = readYear();
      const r = shujiu122(year);
      const lines = [
        `${year} 年冬至（${r.dongzhi}）起数九${opNote}${note}`
        + `（year 指冬至所在年，九九跨到下一年春天）：`,
        ...r.periods.map((p) => `${p.name}：${p.start} 至 ${p.end}（${p.alias}）`),
        `九九 ${r.end} 结束，共 81 天；数九从冬至日算起、含冬至当天，每九 9 天`,
        footer,
      ];
      return { text: lines.join("\n"), details: { op, ...r } };
    }

    // date: where a date falls in sanfu / shujiu, plus next starts.
    onlyFields(["date"]);
    const dateRaw = field("date");
    let civil: Civil108;
    let dateNote = "";
    if (dateRaw === undefined) {
      civil = todayBeijing();
      dateNote = "（date 未指定，按北京时间今天计）";
    } else {
      const parsed = parseDate108(dateRaw, "date");
      civil = parsed.date;
      if (parsed.hadTime) dateNote = "（date 带了时刻，只按日期计）";
      if (civil.y < YEAR_MIN122 || civil.y > YEAR_MAX122)
        bad(`date year ${civil.y} is outside the supported ${YEAR_MIN122}-${YEAR_MAX122} range`);
    }
    const z = zOf122(civil);
    const lines = [
      `${fmt108(civil)}（${WEEKDAY_ZH[weekday108(civil)]}，${ganzhiDay122(civil)}日）`
      + `${opNote}${dateNote}：`,
    ];
    const details: Record<string, unknown> = {
      op, date: fmt108(civil), ganzhiDay: ganzhiDay122(civil),
    };

    // Sanfu status: this year's, else countdown to the next 入伏.
    const sf = sanfu122(civil.y);
    const sfStart = zOf122(parseDate108(sf.rufu, "date").date);
    const sfEnd = zOf122(parseDate108(sf.periods[2]!.end, "date").date);
    if (z >= sfStart && z <= sfEnd) {
      const p = sf.periods.find((q) =>
        z >= zOf122(parseDate108(q.start, "date").date)
        && z <= zOf122(parseDate108(q.end, "date").date))!;
      const dayIn = z - zOf122(parseDate108(p.start, "date").date) + 1;
      lines.push(`在三伏里：${p.name}第 ${dayIn} 天（${p.name} ${p.start} 至 ${p.end}）；`
        + `${civil.y} 年三伏共 ${sf.totalDays} 天，${sf.chufu} 出伏`);
      details.sanfu = { period: p.name, dayIn, totalDays: sf.totalDays, chufu: sf.chufu };
    } else if (z < sfStart) {
      lines.push(`不在三伏里：${civil.y} 年 ${sf.rufu} 入伏，还有 ${sfStart - z} 天`
        + `（今年三伏共 ${sf.totalDays} 天，${sf.chufu} 出伏）`);
      details.sanfu = { nextRufu: sf.rufu, daysTo: sfStart - z, totalDays: sf.totalDays };
    } else if (civil.y < YEAR_MAX122) {
      const next = sanfu122(civil.y + 1);
      const nextStart = zOf122(parseDate108(next.rufu, "date").date);
      lines.push(`不在三伏里：${civil.y} 年已于 ${sf.chufu} 出伏；`
        + `下一次 ${next.rufu} 入伏，还有 ${nextStart - z} 天（共 ${next.totalDays} 天）`);
      details.sanfu = { nextRufu: next.rufu, daysTo: nextStart - z, totalDays: next.totalDays };
    } else {
      lines.push(`不在三伏里：${civil.y} 年已于 ${sf.chufu} 出伏；`
        + `下一年超出支持范围 ${YEAR_MIN122}-${YEAR_MAX122}，不给推算`);
      details.sanfu = { chufu: sf.chufu };
    }

    // Shujiu status: the winter that started last December or this one.
    const winters = [shujiu122(civil.y - 1), shujiu122(civil.y)];
    const inWinter = winters.find((w) =>
      z >= zOf122(parseDate108(w.dongzhi, "date").date)
      && z <= zOf122(parseDate108(w.end, "date").date));
    if (inWinter) {
      const p = inWinter.periods.find((q) =>
        z >= zOf122(parseDate108(q.start, "date").date)
        && z <= zOf122(parseDate108(q.end, "date").date))!;
      const dayIn = z - zOf122(parseDate108(p.start, "date").date) + 1;
      lines.push(`在数九里：${p.name}第 ${dayIn} 天（${p.name} ${p.start} 至 ${p.end}，`
        + `${p.alias}）；九九 ${inWinter.end} 结束`);
      details.shujiu = { period: p.name, dayIn, end: inWinter.end, winterYear: inWinter.year };
    } else {
      const thisWinter = winters[1]!;
      const dz = zOf122(parseDate108(thisWinter.dongzhi, "date").date);
      if (z < dz) {
        lines.push(`不在数九里：${civil.y} 年冬至 ${thisWinter.dongzhi} 起数九，`
          + `还有 ${dz - z} 天（一九 ${thisWinter.periods[0]!.start} 至 ${thisWinter.periods[0]!.end}）`);
        details.shujiu = { nextDongzhi: thisWinter.dongzhi, daysTo: dz - z };
      } else if (civil.y < YEAR_MAX122) {
        const next = shujiu122(civil.y + 1);
        const nextDz = zOf122(parseDate108(next.dongzhi, "date").date);
        lines.push(`不在数九里：下一次冬至 ${next.dongzhi} 起数九，还有 ${nextDz - z} 天`);
        details.shujiu = { nextDongzhi: next.dongzhi, daysTo: nextDz - z };
      } else {
        lines.push(`不在数九里：下一年超出支持范围 ${YEAR_MIN122}-${YEAR_MAX122}，不给推算`);
        details.shujiu = {};
      }
    }
    lines.push(footer);
    return { text: lines.join("\n"), details };
  };

  registry.register({
    name: "almanac_periods",
    description: "Traditional Chinese seasonal periods sanfu and shujiu — never estimate these from memory （三伏 入伏 出伏 初伏 头伏 中伏 末伏 伏天 数九 一九 三九 九九 冬九九 第几九）. op=sanfu year (1900-2100, default this year) -> the dog-days periods: chufu/zhongfu/mofu start-end dates, whether the total is 30 or 40 days, 入伏/出伏 dates. op=shujiu year (the year of that winter's dongzhi) -> the nine 9-day counts 一九..九九 from the winter solstice, with the folk sayings. op=date (default) date (default today, Beijing) -> whether that date is in sanfu/shujiu, which period and day, its ganzhi day name, and days until the next 入伏/冬至数九. Beijing-calendar dates; calendar periods, not a weather forecast. For solar-term instants use solar_terms; for the lunar date use date_calc.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC122).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "sanfu, shujiu, or date (default: date; a year alone means sanfu)",
            year: "year 1900-2100 (op=sanfu/shujiu; for shujiu, the year of that winter's dongzhi; default this year)",
            date: "date YYYY-MM-DD (op=date; default today Beijing)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, almanacPeriods);
}
