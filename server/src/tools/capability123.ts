// loop123 capability batch: lunar_festivals — traditional Chinese
// lunar-calendar festival dates （春节/元宵/端午/七夕/中秋/重阳/腊八/
// 小年/除夕 …), the next festivals from a date with a countdown, and
// a named festival in a year — zero new dependencies, no credentials/
// cost/network, read-only (returns text, writes no file).
// Gap evidence: the 153-tool catalog has date_calc (lunar conversion
// of one date), solar_terms, almanac_periods （三伏/数九） and
// world_clock, but nothing answers "今年中秋哪天 / 明年端午几月几号 /
// 离春节还有多少天 / 今年还有哪些传统节日" — the model estimates
// from memory and festival solar dates drift by weeks year to year,
// exactly where memory fails. Reuses capability108's lunar conversion
// (Intl Chinese calendar, solar 1900-2100).
// Rules (stated in results): festivals sit on fixed lunar month/day
// and are observed in the regular month — the same day in a leap
// month is NOT the festival （闰八月十五不是中秋）. op=year lists the
// festivals whose solar date falls inside that SOLAR year, so the
// January/February 腊八/小年/除夕 belong to the previous lunar year
// (each row labels its lunar year); in some years 腊八 falls twice
// in one solar year (January and late December, e.g. 1908) and the
// following solar year then has no 腊八 at all (e.g. 2023) — both
// are listed/said explicitly with the nearest occurrences. 小年 is
// listed for both customs
// （北方腊月二十三 / 南方腊月二十四）; 除夕 is the last day of the
// lunar year, which may be 腊月二十九， not always 三十. These are
// traditional festival dates, NOT statutory holidays or 放假/调休
// arrangements — those follow official notices and this tool does
// not give them. 清明 is a solar term (solar_terms); 元旦/国庆等
// solar-calendar holidays are out of scope and said so.
// Pick-not-type: no system-known candidate set here (the user names
// the year/date/festival), so nothing is auto-filled or auto-run.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolOnlyFields, toolSpecField, toolSpecGuard, type ToolExecutor } from "./types.js";
import {
  civilFromDays108, daysFromCivil108, fmt108, lunarOf108, parseDate108,
  weekday108, type Civil108,
} from "./capability108.js";
import { WEEKDAY_ZH, beijingYearReader } from "./tz-format.js";

/* ---------- festival table + year scan ---------- */

interface FestivalDef123 {
  key: string; name: string; month: number; day: number; // day 0 = 除夕
  note?: string;
}
const FESTIVALS123: FestivalDef123[] = [
  { key: "laba", name: "腊八节", month: 12, day: 8 },
  { key: "xiaonian_north", name: "小年（北方）", month: 12, day: 23, note: "北方腊月二十三" },
  { key: "xiaonian_south", name: "小年（南方）", month: 12, day: 24, note: "南方腊月二十四" },
  { key: "chuxi", name: "除夕", month: 12, day: 0, note: "腊月最后一天，未必是三十" },
  { key: "spring_festival", name: "春节", month: 1, day: 1 },
  { key: "lantern", name: "元宵节", month: 1, day: 15 },
  { key: "longtaitou", name: "龙抬头", month: 2, day: 2, note: "春龙节" },
  { key: "shangsi", name: "上巳节", month: 3, day: 3 },
  { key: "duanwu", name: "端午节", month: 5, day: 5 },
  { key: "qixi", name: "七夕", month: 7, day: 7 },
  { key: "zhongyuan", name: "中元节", month: 7, day: 15 },
  { key: "mid_autumn", name: "中秋节", month: 8, day: 15 },
  { key: "chongyang", name: "重阳节", month: 9, day: 9 },
  { key: "hanyi", name: "寒衣节", month: 10, day: 1 },
  { key: "xiayuan", name: "下元节", month: 10, day: 15 },
];

export interface FestivalRow123 {
  key: string; name: string; date: string; weekday: string;
  lunarYear: number; lunarLabel: string; note?: string;
}

const yearCache123 = new Map<number, FestivalRow123[]>();

/** Festivals whose solar date falls in solar `year` (15 rows; 16 in
 *  years where 腊八 falls in both January and late December, 14 in
 *  the following year with no 腊八; 小年 counted for both north and
 *  south customs), date order. */
export function festivalsInYear123(year: number): FestivalRow123[] {
  const hit = yearCache123.get(year);
  if (hit) return hit;
  const byMonthDay = new Map<string, FestivalDef123>();
  for (const f of FESTIVALS123) if (f.day > 0) byMonthDay.set(`${f.month}/${f.day}`, f);
  const rows: FestivalRow123[] = [];
  const z0 = daysFromCivil108(year, 1, 1);
  const z1 = daysFromCivil108(year, 12, 31);
  for (let z = z0; z <= z1; z++) {
    const c = civilFromDays108(z);
    const l = lunarOf108(c);
    if (l.leap) continue; // leap-month same day is not the festival
    let def = byMonthDay.get(`${l.month}/${l.day}`);
    if (!def && l.month === 12 && l.day >= 29 && z < z1) {
      const t = lunarOf108(civilFromDays108(z + 1));
      if (!t.leap && t.month === 1 && t.day === 1)
        def = FESTIVALS123.find((f) => f.key === "chuxi");
    }
    if (!def) continue;
    rows.push({
      key: def.key, name: def.name, date: fmt108(c),
      weekday: WEEKDAY_ZH[weekday108(c)]!,
      lunarYear: l.lunarYear,
      lunarLabel: `农历${l.lunarYear}年${l.monthName}${l.dayName}`,
      ...(def.note ? { note: def.note } : {}),
    });
  }
  if (yearCache123.size > 64) yearCache123.clear();
  yearCache123.set(year, rows);
  return rows;
}

const zOfDate123 = (s: string): number => {
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  return daysFromCivil108(y, m, d);
};

/** Next `count` festivals on/after civil date `from` (range-fenced). */
export function nextFestivals123(
  from: Civil108, count: number,
): (FestivalRow123 & { daysTo: number })[] {
  const zFrom = daysFromCivil108(from.y, from.m, from.d);
  const out: (FestivalRow123 & { daysTo: number })[] = [];
  for (let y = from.y; y <= 2100 && out.length < count; y++)
    for (const r of festivalsInYear123(y)) {
      const dz = zOfDate123(r.date) - zFrom;
      if (dz >= 0) out.push({ ...r, daysTo: dz });
      if (out.length >= count) break;
    }
  return out;
}

/* ---------- tool registration ---------- */

const SPEC123: Record<string, string[]> = {
  op: ["op", "action", "mode", "operation", "操作"],
  year: ["year", "年份", "年"],
  date: ["date", "day", "日期", "从哪天"],
  name: ["name", "festival", "节日", "节日名", "名称"],
  count: ["count", "n", "数量", "几个"],
};
const OP123: Record<string, string> = {
  year: "year", list: "year", all: "year",
  "全年": "year", "节日列表": "year", "有哪些节日": "year", "今年节日": "year",
  next: "next", upcoming: "next", countdown: "next",
  "下一个": "next", "接下来": "next", "倒计时": "next", "还有几天": "next",
  find: "find", when: "find", lookup: "find",
  "哪天": "find", "什么时候": "find", "查询": "find", "几月几号": "find",
};
// Festival name/alias -> row keys （小年 returns both customs).
const NAME123: Record<string, string[]> = {
  "春节": ["spring_festival"], "过年": ["spring_festival"],
  "农历新年": ["spring_festival"], "大年初一": ["spring_festival"],
  spring_festival: ["spring_festival"], chinese_new_year: ["spring_festival"],
  cny: ["spring_festival"],
  "元宵": ["lantern"], "元宵节": ["lantern"], "灯节": ["lantern"],
  "上元": ["lantern"], "上元节": ["lantern"], lantern: ["lantern"],
  "龙抬头": ["longtaitou"], "春龙节": ["longtaitou"], "二月二": ["longtaitou"],
  longtaitou: ["longtaitou"],
  "上巳": ["shangsi"], "上巳节": ["shangsi"], shangsi: ["shangsi"],
  "端午": ["duanwu"], "端午节": ["duanwu"], "端阳": ["duanwu"],
  "龙舟节": ["duanwu"], duanwu: ["duanwu"], dragon_boat: ["duanwu"],
  "七夕": ["qixi"], "七夕节": ["qixi"], "乞巧节": ["qixi"], qixi: ["qixi"],
  "中元": ["zhongyuan"], "中元节": ["zhongyuan"], zhongyuan: ["zhongyuan"],
  "中秋": ["mid_autumn"], "中秋节": ["mid_autumn"], "团圆节": ["mid_autumn"],
  mid_autumn: ["mid_autumn"], midautumn: ["mid_autumn"],
  "重阳": ["chongyang"], "重阳节": ["chongyang"], "老人节": ["chongyang"],
  chongyang: ["chongyang"], double_ninth: ["chongyang"],
  "寒衣": ["hanyi"], "寒衣节": ["hanyi"], hanyi: ["hanyi"],
  "下元": ["xiayuan"], "下元节": ["xiayuan"], xiayuan: ["xiayuan"],
  "腊八": ["laba"], "腊八节": ["laba"], laba: ["laba"],
  "小年": ["xiaonian_north", "xiaonian_south"],
  xiaonian: ["xiaonian_north", "xiaonian_south"],
  "小年北方": ["xiaonian_north"], "北方小年": ["xiaonian_north"],
  "小年南方": ["xiaonian_south"], "南方小年": ["xiaonian_south"],
  "除夕": ["chuxi"], "年三十": ["chuxi"], "大年三十": ["chuxi"],
  chuxi: ["chuxi"], new_year_eve: ["chuxi"],
};
const YEAR_MIN123 = 1900, YEAR_MAX123 = 2100, COUNT_MAX123 = 15;

export function registerCapability123Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const lunarFestivals: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC123, "lunar_festivals");
    const field = (name: string): unknown => toolSpecField(a, SPEC123, name, "lunar_festivals", "json");
    const presentFields = Object.keys(SPEC123).filter((n) => field(n) !== undefined);

    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      op = typeof opRaw === "string"
        ? OP123[opRaw.trim()] ?? OP123[opRaw.trim().toLowerCase()] : undefined;
      if (!op) bad(`op must be year, next, or find, got "${String(opRaw).slice(0, 40)}"`);
    } else if (field("name") !== undefined) {
      op = "find"; opNote = "（未指定 op，按节日名查该节日在某公历年内的日期）";
    } else if (field("date") !== undefined || field("count") !== undefined) {
      op = "next"; opNote = "（未指定 op，按接下来几个传统节日查）";
    } else if (field("year") !== undefined) {
      op = "year"; opNote = "（未指定 op，按 year 字段列该公历年内的农历传统节日）";
    } else {
      op = "next"; opNote = "（未指定 op，按从今天起接下来 3 个传统节日查；列全年请给 op=year）";
    }
    const onlyFields = (names: string[]): void => toolOnlyFields(presentFields, names, `op=${op}`, "op");
    const { todayBeijing, readYear } = beijingYearReader(field, bad, YEAR_MIN123, YEAR_MAX123);
    const relToday = (date: string): string => {
      const t = todayBeijing();
      const dz = zOfDate123(date) - daysFromCivil108(t.y, t.m, t.d);
      return dz === 0 ? "就是今天" : dz > 0 ? `还有 ${dz} 天` : `已过 ${-dz} 天`;
    };
    const rowLine = (r: FestivalRow123, rel = false): string =>
      `${r.name}：${r.date}（${r.weekday}，${r.lunarLabel}）`
      + `${r.note ? `，${r.note}` : ""}${rel ? `，${relToday(r.date)}` : ""}`;
    // Nearest occurrence of a festival key outside solar `year`
    // （腊八 can be absent from a solar year entirely).
    const nearestOutside = (key: string, year: number): string => {
      const prev = year > YEAR_MIN123
        ? festivalsInYear123(year - 1).filter((r) => r.key === key).pop() : undefined;
      const next = year < YEAR_MAX123
        ? festivalsInYear123(year + 1).find((r) => r.key === key) : undefined;
      const parts: string[] = [];
      if (prev) parts.push(`上一次 ${prev.date}`);
      if (next) parts.push(`下一次 ${next.date}`);
      return parts.length ? `（${parts.join("，")}）` : "";
    };
    const footer = "（按农历月日推算，闰月同日不算节日，如闰八月十五不是中秋；"
      + "小年南北习俗不同、两行并列；除夕是腊月最后一天，未必是三十。"
      + "这是传统节日日期、不是法定节假日或放假调休安排，放假以官方通知为准、本工具不给；"
      + "清明是节气、用 solar_terms，元旦/国庆等公历节日不在此；"
      + "农历换算用 date_calc，三伏/数九用 almanac_periods）";

    if (op === "year") {
      onlyFields(["year"]);
      const { year, note } = readYear();
      const rows = festivalsInYear123(year);
      const rel = year === todayBeijing().y;
      const labaCount = rows.filter((r) => r.key === "laba").length;
      const labaNote = labaCount > 1
        ? "；这一年腊八在年初与年末各出现一次、两行都列"
        : labaCount === 0
          ? `；这一公历年内没有腊八${nearestOutside("laba", year)}` : "";
      const lines = [
        `${year} 公历年份内落入的农历传统节日${opNote}${note}，共 ${rows.length} 行`
        + `（含小年南北两行${labaNote}；`
        + `年初腊八/小年/除夕属上一个农历年，每行已标注农历年份）`
        + `${rel ? "；相对今天还有几天一并标注" : ""}：`,
        ...rows.map((r) => rowLine(r, rel)),
        footer,
      ];
      return { text: lines.join("\n"), details: { op, year, festivals: rows } };
    }

    if (op === "find") {
      onlyFields(["name", "year"]);
      const nameRaw = field("name");
      if (nameRaw === undefined)
        bad("op=find needs name （节日名，如 中秋/春节/端午/除夕）; nothing was done");
      const key = typeof nameRaw === "string" ? nameRaw.trim() : "";
      if (!key)
        bad(`name must be a festival name string, got ${JSON.stringify(nameRaw)?.slice(0, 40)}`);
      const keys = NAME123[key] ?? NAME123[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!keys)
        bad(`unknown festival "${key.slice(0, 40)}" — supported: 春节 元宵 龙抬头 上巳 端午 七夕 中元 中秋 重阳 寒衣 下元 腊八 小年 除夕 (清明 is a solar term, use solar_terms; nothing was done)`);
      const wantKeys = keys as string[];
      const { year, note } = readYear();
      const rows = festivalsInYear123(year).filter((r) => wantKeys.includes(r.key));
      const displayName = rows.length
        ? [...new Set(rows.map((r) => r.name))].join(" / ")
        : (FESTIVALS123.find((f) => f.key === wantKeys[0])?.name ?? key);
      const lines = [
        `${displayName} 在 ${year} 公历年内的日期${opNote}${note}`
        + `${rows.length > 1 && wantKeys.length === 1 ? "（这一年在该公历年内出现两次，两行都列）" : ""}`
        + `（year 指公历年份；年初的腊八/小年/除夕属上一个农历年）：`,
        ...(rows.length
          ? rows.map((r) => rowLine(r, true))
          : [`${displayName}在 ${year} 公历年内没有出现${nearestOutside(wantKeys[0]!, year)}`]),
        footer,
      ];
      return { text: lines.join("\n"), details: { op, year, festivals: rows } };
    }

    // next: upcoming festivals from a date (default today Beijing).
    onlyFields(["date", "count"]);
    const dateRaw = field("date");
    let from: Civil108;
    let dateNote = "";
    if (dateRaw === undefined) {
      from = todayBeijing();
      dateNote = "（date 未指定，按北京时间今天计）";
    } else {
      const parsed = parseDate108(dateRaw, "date");
      from = parsed.date;
      if (parsed.hadTime) dateNote = "（date 带了时刻，只按日期计）";
      if (from.y < YEAR_MIN123 || from.y > YEAR_MAX123)
        bad(`date year ${from.y} is outside the supported ${YEAR_MIN123}-${YEAR_MAX123} range`);
    }
    const countRaw = field("count");
    let count = 3;
    let countNote = "（count 未指定，默认接下来 3 个）";
    if (countRaw !== undefined) {
      const ZH_NUM: Record<string, number> = {
        "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6,
        "七": 7, "八": 8, "九": 9, "十": 10, "十一": 11, "十二": 12,
        "十三": 13, "十四": 14, "十五": 15,
      };
      const n = typeof countRaw === "number" ? countRaw
        : typeof countRaw === "string"
          ? (/^\d+$/.test(countRaw.trim()) ? Number(countRaw.trim())
            : ZH_NUM[countRaw.trim()] ?? NaN)
          : NaN;
      if (!Number.isInteger(n) || n < 1 || n > COUNT_MAX123)
        bad(`count must be an integer 1-${COUNT_MAX123}, got ${JSON.stringify(countRaw)?.slice(0, 40)}`);
      count = n; countNote = "";
    }
    const rows = nextFestivals123(from, count);
    const shortNote = rows.length < count
      ? `（支持范围到 ${YEAR_MAX123} 年末为止，只找到 ${rows.length} 个，不往后推算）` : "";
    const lines = [
      `从 ${fmt108(from)} 起接下来 ${rows.length} 个农历传统节日${opNote}${dateNote}${countNote}${shortNote}：`,
      ...rows.map((r) => `${rowLine(r)}，${r.daysTo === 0 ? "就是这一天" : `还有 ${r.daysTo} 天`}`),
      footer,
    ];
    return {
      text: lines.join("\n"),
      details: { op, from: fmt108(from), count, festivals: rows },
    };
  };

  registry.register({
    name: "lunar_festivals",
    description: "Traditional Chinese lunar-calendar festival dates — never estimate these from memory （农历节日 传统节日 春节 过年 元宵 端午 七夕 中秋 重阳 腊八 小年 除夕 年三十 龙抬头 还有几天）. op=year year (1900-2100, default this year) -> every lunar festival whose solar date falls in that solar year （腊八/小年/除夕 at the start belong to the previous lunar year and are labelled), with weekday and lunar date. op=next (default) date (default today Beijing) count (1-15, default 3) -> the next festivals with days-to countdown. op=find name （中秋/春节/端午/除夕…) year -> that festival's date in that solar year （小年 gives both north 腊月二十三 and south 腊月二十四）. Traditional festival dates only, NOT statutory holidays or 放假/调休 arrangements. For 清明 use solar_terms; for one date's lunar conversion use date_calc; for 三伏/数九 use almanac_periods.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC123).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "year, next, or find (default: next; a name alone means find, a year alone means year)",
            year: "solar year 1900-2100 (op=year/find; default this year)",
            date: "date YYYY-MM-DD (op=next; default today Beijing)",
            name: "festival name, e.g. 中秋/春节/端午/除夕 (op=find)",
            count: "how many upcoming festivals, 1-15 (op=next; default 3)",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, lunarFestivals);
}
