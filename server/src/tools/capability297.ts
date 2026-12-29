// loop297 capability batch: via_ferrata_calc — deterministic
// via ferrata quantities （飞拉达计算 每周量 每周飞拉达几次
// 每次几分钟共几周 单日量 飞拉达几公里每公里几分钟共多久
// 器材费分摊 飞拉达几天每天器材费多少钱租赁多少钱几个人分
// 飞拉达用量 每天用几个共几天要几包 保养次数 共飞拉达几天
// 保养一次能飞拉达几天要保养几次 飞拉达支出 每天飞拉达
// 多少钱共多少）
// — zero new dependencies, no credentials/cost/network, read-only
// (returns text, writes no file).
// Gap evidence: the 327-tool catalog covers cycling/hiking/
// swimming/running/fishing/camping/badminton/tennis/golf/ski/
// basketball/football/volleyball/billiards/skating/climbing/
// boxing/yoga/archery/kayaking/rowing/surfing/paddleboarding/
// sailing/snorkeling/freediving/skateboarding/equestrian/fencing/
// squash/tabletennis/handball/rugby/bowling/darts/orienteering/
// triathlon/gymnastics/weightlifting/baseball/cricket/hockey/lacrosse/waterpolo/softball/frisbee/curling/judo/karate/taekwondo/aikido/kendo/wushu/capoeira/sambo/kickboxing/muaythai/mma/wrestling/sumo/sanda/wingchun/taichi/qigong/meditation/pilates/stretching/calisthenics/parkour/ballet/flamenco/tango/salsa/rumba/foxtrot/waltz/samba/bouldering/snowboarding/pickleball/padel/floorball/dodgeball/korfball/netball/tchoukball/sepaktakraw/fistball/faustball/teqball/footvolley/kabaddi/spikeball/footgolf/discgolf/croquet/shuffleboard/kubb/kinball/molkky/bandy/kickball/wiffleball/goalball/boccia/bossaball/futsal/slackline/luge/bobsleigh/biathlon/nordic combined/ski jumping/short track/speed skating/figure skating/skeleton/snowshoeing/cross-country skiing/freestyle skiing/alpine skiing/ice climbing/paragliding/hang gliding/kitesurfing/windsurfing/wakeboarding/rafting/canyoning quantities, but nothing does
// via ferrata quantities: no via_ferrata_calc in tool-catalog, and grep
// via ferrata/飞拉达 in loop296 merged stage hits nothing
// (canyoning_calc canyoning quantities since loop296,
// rafting_calc rafting quantities since loop295,
// wakeboarding_calc wakeboarding quantities since loop294,
// windsurfing_calc windsurfing quantities since loop293,
// kitesurfing_calc kitesurfing quantities since loop292,
// hang_gliding_calc hang gliding quantities since loop291,
// paragliding_calc paragliding quantities since loop290,
// ice_climbing_calc ice climbing quantities since loop289,
// alpine_skiing_calc alpine skiing quantities since loop288,
// freestyle_skiing_calc freestyle skiing quantities since loop287,
// cross_country_skiing_calc cross-country skiing quantities since loop286,
// snowshoeing_calc snowshoeing quantities since loop285,
// skeleton_calc skeleton quantities since loop284,
// figure_skating_calc figure skating quantities since loop283,
// speed_skating_calc speed skating quantities since loop282,
// short_track_calc short track quantities since loop281,
// ski_jumping_calc ski jumping quantities since loop280,
// nordic_combined_calc nordic combined quantities since loop279,
// biathlon_calc biathlon quantities since loop278,
// bobsleigh_calc bobsleigh quantities since loop277,
// luge_calc luge quantities since loop276,
// slackline_calc slackline quantities since loop275,
// futsal_calc futsal quantities since loop274,
// bossaball_calc bossaball quantities since loop273,
// boccia_calc boccia quantities since loop272,
// goalball_calc goalball quantities since loop271,
// wiffleball_calc wiffleball quantities since loop270,
// croquet_calc croquet quantities since loop260,
// discgolf_calc discgolf quantities since loop259,
// footgolf_calc footgolf quantities since loop258,
// spikeball_calc spikeball quantities since loop257,
// kabaddi_calc kabaddi quantities since loop256,
// footvolley_calc footvolley quantities since loop255,
// teqball_calc teqball quantities since loop254,
// faustball_calc faustball quantities since loop253,
// fistball_calc fistball quantities since loop252,
// sepaktakraw_calc sepaktakraw quantities since loop251,
// tchoukball_calc tchoukball quantities since loop250,
// netball_calc netball quantities since loop249,
// korfball_calc korfball quantities since loop248,
// dodgeball_calc dodgeball quantities since loop247,
// floorball_calc floorball quantities since loop246,
// padel_calc padel quantities since loop245,
// pickleball_calc pickleball quantities since loop244,
// snowboard_calc snowboarding quantities since loop243,
// bouldering_calc bouldering quantities since loop242,
// samba_calc samba quantities since loop241,
// waltz_calc waltz quantities since loop240,
// foxtrot_calc foxtrot quantities since loop239,
// rumba_calc rumba quantities since loop238,
// salsa_calc salsa quantities since loop237,
// tango_calc tango quantities since loop236,
// flamenco_calc flamenco quantities since loop235,
// ballet_calc ballet quantities since loop234,
// parkour_calc parkour quantities since loop233,
// calisthenics_calc calisthenics quantities since loop232,
// stretching_calc stretching quantities since loop231,
// pilates_calc pilates quantities since loop230,
// meditation_calc meditation quantities since loop229,
// qigong_calc qigong quantities,
// taichi_calc tai chi quantities,
// wingchun_calc wing chun quantities,
// sanda_calc sanda quantities,
// sumo_calc sumo quantities,
// wrestling_calc wrestling quantities,
// mma_calc MMA quantities,
// muaythai_calc muay thai quantities,
// kickboxing_calc kickboxing quantities,
// sambo_calc sambo quantities,
// capoeira_calc capoeira quantities,
// wushu_calc wushu quantities,
// kendo_calc kendo quantities,
// aikido_calc aikido quantities,
// taekwondo_calc taekwondo quantities,
// karate_calc karate quantities,
// judo_calc judo quantities,
// curling_calc curling quantities,
// frisbee_calc frisbee quantities,
// softball_calc softball quantities,
// waterpolo_calc water polo quantities,
// lacrosse_calc lacrosse quantities,
// hockey_calc hockey quantities,
// cricket_calc cricket quantities,
// baseball_calc baseball quantities, weightlifting_calc
// weightlifting quantities, gymnastics_calc gymnastics
// quantities, triathlon_calc triathlon quantities,
// orienteering_calc orienteering quantities, darts_calc darts
// quantities, bowling_calc bowling quantities, rugby_calc rugby
// quantities, handball_calc handball quantities,
// tabletennis_calc table tennis quantities, squash_calc squash
// quantities, fencing_calc fencing quantities, equestrian_calc
// equestrian quantities, skateboarding_calc skateboarding
// quantities, freediving_calc freediving quantities,
// snorkeling_calc snorkeling quantities, sailing_calc sailing
// quantities, paddleboarding_calc paddleboarding quantities,
// surfing_calc surfing quantities, rowing_calc rowing
// quantities, kayaking_calc kayaking quantities, archery_calc
// archery quantities, yoga_calc yoga quantities, boxing_calc
// boxing quantities, climbing_calc climbing quantities,
// skating_calc skating quantities, billiards_calc billiards
// quantities, volleyball_calc volleyball quantities, ski_calc
// ski quantities, golf_calc golf quantities, tennis_calc tennis
// quantities).
// "每周飞拉达 3 次、每次 90 分钟、每次 12 公里、共 10 周，
// 每周几分钟共多少" / "飞拉达 18 公里、每公里 6 分钟、中途
// 歇 2 次每次 10 分钟、热身 15 分钟，共多久" / "飞拉达 4 天、
// 每天器材费 200 块、每天租赁 50 块、5 个人，共多少钱每人
// 多少" / "每天用 2 个、共 20 天、一包 12 个、一包 60 块、已
// 有 10 个，要几包多少钱" / "共飞拉达 60 天、保养一次能飞拉达
//  20 天、保养一次 120 块、已保养 1 次，要保养几次多少
// 钱" / "飞拉达 10 天、每天器材费 200 租赁 50 教练 150 交通
// 40 餐饮 60 其他 20、一次花 800、5 个人，共多少钱每人多少"
// fall back to the model doing multiply-add-divide arithmetic
// in its head, where one slip is a pack or a service short.
// Rules (stated in results): NO weekly frequency or amount,
// kilometers per day, movement or method rule, break
// pattern, equipment fee or rental price, customary split,
// supply use or pack size, service life, price, customary
// spend or any via ferrata rule/limit is built in — every
// session/minute/kilometer/day/unit/pack/person/price figure
// is the user's (their own plan, their own count, their own
// measured figures), never a practice recommendation or a
// market/customary default looked up or assumed; a missing
// figure refuses instead of guessing one (sessions per week
// without minutes per session, kilometers without minutes per
// kilometer, breaks without minutes per break or the reverse,
// days without price per day, units per day without days,
// pack price without units per pack, total days without days
// per service all refuse).
// This tool does arithmetic on the user's figures only: it
// does not judge whether an amount is right, whether
// via ferrata is safe, allowed or proper, and says so.
// No movement or method rules are built in or
// recomputed here.
// Units are named in the field and never converted silently
// (minutesPerSession minutes, kilometersPerSession kilometers,
// minutesPerKilometer minutes, unitsPerPack units); minutes to
// hours is same-unit arithmetic, stated.
// Unknown / credential-shaped / unrelated fields refuse by
// name (credential check via the D85 toolSpecGuard core, which
// reads the credential-field leaf), credential values never
// echoed, parameter errors never echo the raw string, names
// echo only in safe shape.
// Arithmetic only — no via ferrata advice.
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolSpecField, toolOnlyFields, toolSpecGuard, toolFmtNum, toolSafeEcho, toolRangedParsers, toolCurrencyLabel, toolMoneyText, type ToolExecutor } from "./types.js";

/** Format a result number: 10 significant digits, trailing zeros cut (D87 core). */
export function fmt297(n: number): string { return toolFmtNum(n); }
const safeEcho = (v: unknown): string => toolSafeEcho(v, "/.");

interface OpDef297 { zh: string; fields: string[] }
const OPS297: Record<string, OpDef297> = {
  weekly: { zh: "每周量", fields: ["sessionsPerWeek", "minutesPerSession", "kilometersPerSession", "weeks"] },
  day: { zh: "单日量", fields: ["kilometers", "minutesPerKilometer", "breaks", "breakMinutesPerBreak", "warmupMinutes"] },
  equipment: { zh: "器材费分摊", fields: ["days", "pricePerDay", "rentalPerDay", "participants", "currency"] },
  supplies: { zh: "飞拉达用量", fields: ["unitsPerDay", "days", "unitsPerPack", "pricePerPack", "alreadyHaveUnits", "currency"] },
  service: { zh: "保养次数", fields: ["totalDays", "daysPerService", "pricePerService", "alreadyServices", "currency"] },
  budget: { zh: "飞拉达支出", fields: ["days", "equipmentPerDay", "rentalPerDay", "instructorPerDay", "transportPerDay", "foodPerDay", "gearPerDay", "otherPerDay", "fixedTotal", "people", "currency"] },
};
const OP_ALIAS297: Record<string, string> = {
  weekly: "weekly", "每周量": "weekly", "每周飞拉达几次每次几分钟": "weekly", "每周飞拉达几分钟": "weekly",
  day: "day", "单日量": "day", "几公里每公里几分钟": "day", "飞拉达几公里共多久": "day",
  equipment: "equipment", "器材费分摊": "equipment", "几天器材费多少钱": "equipment", "器材费每人多少": "equipment",
  supplies: "supplies", "飞拉达用量": "supplies", "每天用几个要几包": "supplies", "飞拉达用品要几包": "supplies",
  service: "service", "保养次数": "service", "保养一次能飞拉达几天要保养几次": "service", "要保养几次": "service",
  budget: "budget", "飞拉达支出": "budget", "每天飞拉达多少钱": "budget", "飞拉达共花多少": "budget",
};

const SPEC297: Record<string, string[]> = {
  op: ["op", "operation", "类型", "操作"],
  sessionsPerWeek: ["sessionsPerWeek", "每周飞拉达几次", "一周飞拉达几次"],
  minutesPerSession: ["minutesPerSession", "每次飞拉达几分钟", "一回几分钟"],
  kilometersPerSession: ["kilometersPerSession", "每次飞拉达几公里", "一回几公里"],
  weeks: ["weeks", "共几周", "周数"],
  kilometers: ["kilometers", "飞拉达几公里", "公里数"],
  minutesPerKilometer: ["minutesPerKilometer", "每公里几分钟", "一公里分钟数"],
  breaks: ["breaks", "中途歇几次", "中途歇次数"],
  breakMinutesPerBreak: ["breakMinutesPerBreak", "每次中途歇几分钟", "一歇几分钟"],
  warmupMinutes: ["warmupMinutes", "热身几分钟", "热身分钟数"],
  days: ["days", "共飞拉达几天", "飞拉达天数"],
  pricePerDay: ["pricePerDay", "每天器材费多少钱", "器材费每天价格"],
  rentalPerDay: ["rentalPerDay", "每天租赁多少钱", "租赁每天支出"],
  participants: ["participants", "几个人分", "分摊人数"],
  unitsPerDay: ["unitsPerDay", "每天用几个", "一天用几个"],
  unitsPerPack: ["unitsPerPack", "一包几个", "每包个数"],
  pricePerPack: ["pricePerPack", "一包多少钱", "每包价格"],
  alreadyHaveUnits: ["alreadyHaveUnits", "已有几个", "家里还有几个"],
  totalDays: ["totalDays", "一共飞拉达几天", "总天数"],
  daysPerService: ["daysPerService", "保养一次能飞拉达几天", "一次保养可用天数"],
  pricePerService: ["pricePerService", "保养一次多少钱", "每次保养价格"],
  alreadyServices: ["alreadyServices", "已经保养了几次", "已保养次数"],
  equipmentPerDay: ["equipmentPerDay", "每天器材费支出", "器材费支出每天"],
  instructorPerDay: ["instructorPerDay", "每天教练多少钱", "教练每天支出"],
  transportPerDay: ["transportPerDay", "每天交通多少钱", "交通每天支出"],
  foodPerDay: ["foodPerDay", "每天餐饮多少钱", "餐饮每天支出"],
  gearPerDay: ["gearPerDay", "每天装备多少钱", "装备每天支出"],
  otherPerDay: ["otherPerDay", "每天其他多少钱", "其他每天支出"],
  fixedTotal: ["fixedTotal", "一次花多少", "固定总价"],
  people: ["people", "几个人", "人数"],
  currency: ["currency", "币种", "货币"],
};

export function registerCapability297Tools(registry: ToolRegistry): void {
  const bad = (message: string): never => { throw new ToolError("bad-args", message); };

  const viaFerrataCalc: ToolExecutor = async (args) => {
    const a = toolSpecGuard(args, SPEC297, "via_ferrata_calc", { redactExtra: true });
    const field = (name: string): unknown => toolSpecField(a, SPEC297, name, "via_ferrata_calc", "json");
    const present = Object.keys(SPEC297).filter((nm) => field(nm) !== undefined);
    const dims = present.filter((nm) => nm !== "op");

    /* op: named, or inferred from an unambiguous field set */
    const opRaw = field("op");
    let op: string | undefined;
    let opNote = "";
    if (opRaw !== undefined) {
      const key = typeof opRaw === "string" ? opRaw.trim() : "";
      op = OP_ALIAS297[key] ?? OP_ALIAS297[key.toLowerCase().replace(/[\s-]+/g, "_")];
      if (!op)
        bad(`unknown op ${safeEcho(opRaw)} — supported: ${Object.entries(OPS297).map(([kk, v]) => `${v.zh} ${kk}`).join(", ")} (sumo quantities are sumo_calc, wrestling quantities are wrestling_calc, MMA quantities are mma_calc, muay thai quantities are muaythai_calc, kickboxing quantities are kickboxing_calc, sambo quantities are sambo_calc, capoeira quantities are capoeira_calc, wushu quantities are wushu_calc, kendo quantities are kendo_calc, aikido quantities are aikido_calc, taekwondo quantities are taekwondo_calc, karate quantities are karate_calc, judo quantities are judo_calc, curling quantities are curling_calc, frisbee quantities are frisbee_calc, softball quantities are softball_calc, water polo quantities are waterpolo_calc, lacrosse quantities are lacrosse_calc, hockey quantities are hockey_calc, cricket quantities are cricket_calc, baseball quantities are baseball_calc, weightlifting quantities are weightlifting_calc, gymnastics quantities are gymnastics_calc, triathlon quantities are triathlon_calc, orienteering quantities are orienteering_calc, darts quantities are darts_calc, bowling quantities are bowling_calc, rugby quantities are rugby_calc, handball quantities are handball_calc, table tennis quantities are tabletennis_calc, squash quantities are squash_calc, fencing quantities are fencing_calc, equestrian quantities are equestrian_calc, skateboarding quantities are skateboarding_calc, freediving quantities are freediving_calc, snorkeling quantities are snorkeling_calc, sailing quantities are sailing_calc, paddleboarding quantities are paddleboarding_calc, surfing quantities are surfing_calc, rowing quantities are rowing_calc, kayaking quantities are kayaking_calc, archery quantities are archery_calc, yoga quantities are yoga_calc, boxing quantities are boxing_calc, climbing quantities are climbing_calc, skating quantities are skating_calc, billiards quantities are billiards_calc, volleyball quantities are volleyball_calc, football quantities are football_calc, basketball quantities are basketball_calc, ski quantities are ski_calc, golf quantities are golf_calc, tennis quantities are tennis_calc, badminton quantities are badminton_calc, swimming quantities are swimming_calc, running quantities are running_calc, bare unit conversion is convert_units; nothing was done)`);
    } else {
      const has = (...ns: string[]) => ns.some((nm) => dims.includes(nm));
      const subset = (ns: string[]) => dims.every((nm) => ns.includes(nm));
      if (has("sessionsPerWeek", "minutesPerSession", "kilometersPerSession", "weeks") && subset(OPS297.weekly!.fields)) op = "weekly";
      else if (has("kilometers", "minutesPerKilometer", "breaks", "breakMinutesPerBreak", "warmupMinutes") && subset(OPS297.day!.fields)) op = "day";
      else if (has("pricePerDay") && subset(OPS297.equipment!.fields)) op = "equipment";
      else if (has("unitsPerDay", "unitsPerPack", "pricePerPack", "alreadyHaveUnits") && subset(OPS297.supplies!.fields)) op = "supplies";
      else if (has("daysPerService", "pricePerService", "alreadyServices") && subset(OPS297.service!.fields)) op = "service";
      else if (has("equipmentPerDay", "rentalPerDay", "instructorPerDay", "transportPerDay", "foodPerDay", "gearPerDay", "otherPerDay", "fixedTotal") && subset(OPS297.budget!.fields)) op = "budget";
      if (!op)
        bad(`via_ferrata_calc needs op （类型，如 每周量/单日量/器材费分摊/飞拉达用量/保养次数/飞拉达支出） — the given fields (${dims.join(", ") || "none"}) do not name one operation unambiguously; nothing was done`);
      opNote = `（未指定 op，按字段推断为${OPS297[op!]!.zh}）`;
    }
    const def = OPS297[op!]!;
    toolOnlyFields(present, def.fields, `op=${op} (${def.zh})`, "op", ["op"]);

    /* parsers bind the existing cores (D100 ranged cluster);
       errors never echo the raw string */
    const { ranged, optRanged } = toolRangedParsers(field, op, def.zh);
    const intOf = (name: string, zh: string, min: number, max: number): number => {
      const n = ranged(name, zh, min, max);
      if (!Number.isInteger(n))
        bad(`${name} (${zh}) must be a whole number, got ${fmt297(n)}; nothing was done`);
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
      case "weekly": {
        need(["sessionsPerWeek", "minutesPerSession"], "每周飞拉达几次+每次飞拉达几分钟");
        const sessionsPerWeek = intOf("sessionsPerWeek", "每周飞拉达几次", 1, 1e9);
        const minutesPerSession = posOf("minutesPerSession", "每次飞拉达几分钟", 1e9);
        const kilometersPerSession = optPos("kilometersPerSession", "每次飞拉达几公里", 1e9);
        const weeks = field("weeks") === undefined ? undefined
          : intOf("weeks", "共几周", 1, 1e9);
        const weeklyMinutes = finite(sessionsPerWeek * minutesPerSession, "sessions and minutes");
        const extra: Record<string, unknown> = {};
        let kilometersText = "（未给每次飞拉达几公里，每周几公里未算并明说）";
        let weeklyKilometers: number | undefined;
        if (kilometersPerSession !== undefined) {
          weeklyKilometers = finite(sessionsPerWeek * kilometersPerSession, "sessions and kilometers");
          Object.assign(extra, { kilometersPerSession, weeklyKilometers });
          kilometersText = `；按你给的每次 ${fmt297(kilometersPerSession)} 公里，每周共 ${fmt297(weeklyKilometers)} 公里`;
        }
        let spanText = "（未给共几周，几周共多少未算并明说）";
        if (weeks !== undefined) {
          const totalSessions = finite(sessionsPerWeek * weeks, "sessions and weeks");
          const totalMinutes = finite(weeklyMinutes * weeks, "weekly minutes and weeks");
          Object.assign(extra, { weeks, totalSessions, totalMinutes });
          spanText = `；按你给的共 ${weeks} 周共飞拉达 ${fmt297(totalSessions)} 次、共约 ${fmt297(totalMinutes)} 分钟（约 ${fmt297(totalMinutes / 60)} 小时）`;
          if (weeklyKilometers !== undefined) {
            const totalKilometers = finite(weeklyKilometers * weeks, "weekly kilometers and weeks");
            extra.totalKilometers = totalKilometers;
            spanText += `、共 ${fmt297(totalKilometers)} 公里`;
          }
        }
        Object.assign(details, { sessionsPerWeek, minutesPerSession, weeklyMinutes,
          avgMinutesPerDay: weeklyMinutes / 7, ...extra });
        lines.push(`按你给的每周飞拉达 ${sessionsPerWeek} 次、每次 ${fmt297(minutesPerSession)} 分钟：每周共约 ${fmt297(weeklyMinutes)} 分钟（约 ${fmt297(weeklyMinutes / 60)} 小时，分钟换小时是同单位直算；平均每天约 ${fmt297(weeklyMinutes / 7)} 分钟，一周七天直算）${kilometersText}${spanText}`);
        lines.push("（每周飞拉达几次、每次几分钟几公里、共几周都由你给，不内置任何每周次数或飞拉达量；飞拉达做得够不够、合不合适安不安全不判断）");
        break;
      }
      case "day": {
        need(["kilometers", "minutesPerKilometer"], "飞拉达几公里+每公里几分钟");
        const kilometers = posOf("kilometers", "飞拉达几公里", 1e9);
        const minutesPerKilometer = posOf("minutesPerKilometer", "每公里几分钟", 1e9);
        if ((field("breaks") === undefined) !== (field("breakMinutesPerBreak") === undefined))
          bad(`breaks + breakMinutesPerBreak （中途歇几次+每次中途歇几分钟） go together — how often and how long you break is yours to give and no break pattern is built in or guessed; nothing was done`);
        const breaks = field("breaks") === undefined ? undefined
          : intOf("breaks", "中途歇几次", 0, 1e9);
        const breakMinutesPerBreak = optPos("breakMinutesPerBreak", "每次中途歇几分钟", 1e9);
        const warmupMinutes = optPos("warmupMinutes", "热身几分钟", 1e9);
        const viaFerrataMinutes = finite(kilometers * minutesPerKilometer, "kilometers and minutes");
        const extra: Record<string, unknown> = {};
        let breakText = "（未给中途歇几次每次几分钟，中途歇未算并明说）";
        let breakMinutes = 0;
        if (breaks !== undefined && breakMinutesPerBreak !== undefined) {
          breakMinutes = finite(breaks * breakMinutesPerBreak, "breaks and minutes");
          Object.assign(extra, { breaks, breakMinutesPerBreak, breakMinutes });
          breakText = `；按你给的中途歇 ${breaks} 次、每次 ${fmt297(breakMinutesPerBreak)} 分钟，中途歇共约 ${fmt297(breakMinutes)} 分钟`;
        }
        let warmupText = "（未给热身几分钟，热身未算并明说）";
        if (warmupMinutes !== undefined) {
          extra.warmupMinutes = warmupMinutes;
          warmupText = `；加你给的热身 ${fmt297(warmupMinutes)} 分钟`;
        }
        const totalMinutes = finite(viaFerrataMinutes + breakMinutes + (warmupMinutes ?? 0), "kilometer, break and warmup minutes");
        Object.assign(details, { kilometers, minutesPerKilometer, viaFerrataMinutes,
          ...extra, totalMinutes, totalHours: totalMinutes / 60 });
        lines.push(`按你给的飞拉达 ${fmt297(kilometers)} 公里、每公里 ${fmt297(minutesPerKilometer)} 分钟：飞拉达行进共约 ${fmt297(viaFerrataMinutes)} 分钟${breakText}${warmupText}，合计共约 ${fmt297(totalMinutes)} 分钟（约 ${fmt297(totalMinutes / 60)} 小时，分钟换小时是同单位直算）`);
        lines.push("（飞拉达几公里、每公里几分钟、中途歇几次每次几分钟、热身几分钟都由你给，不内置任何单日量、中途歇习惯或公里数、动作或方法规则；飞拉达做得对不对、安不安全合不合规不判断）");
        break;
      }
      case "equipment": {
        need(["days", "pricePerDay"], "共飞拉达几天+每天器材费多少钱");
        const days = intOf("days", "共飞拉达几天", 1, 1e9);
        const pricePerDay = posOf("pricePerDay", "每天器材费多少钱", 1e12);
        const rentalPerDay = optRanged("rentalPerDay", "每天租赁多少钱", 0, 1e12);
        const participants = field("participants") === undefined ? undefined
          : intOf("participants", "几个人分", 1, 1e9);
        const equipmentTotal = finite(days * pricePerDay, "days and equipment price");
        const extra: Record<string, unknown> = { pricePerDay, equipmentTotal };
        let rentalText = "（未给每天租赁多少钱，租赁未算并明说）";
        let rentalTotal = 0;
        if (rentalPerDay !== undefined) {
          rentalTotal = finite(days * rentalPerDay, "days and rental fee");
          Object.assign(extra, { rentalPerDay, rentalTotal });
          rentalText = `；按你给的每天租赁 ${toolMoneyText(rentalPerDay, cur)}，租赁共 ${toolMoneyText(rentalTotal, cur)}`;
        }
        const cost = finite(equipmentTotal + rentalTotal, "equipment and rental totals");
        extra.cost = cost;
        let splitText = "（未给几个人分，每人多少未算并明说）";
        if (participants !== undefined) {
          extra.costPerParticipant = cost / participants;
          splitText = `；按你给的 ${participants} 个人平均分每人约 ${toolMoneyText(cost / participants, cur)}`;
        }
        Object.assign(details, { days,
          ...(participants !== undefined ? { participants } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的共飞拉达 ${days} 天、每天器材费 ${toolMoneyText(pricePerDay, cur)}：器材费共 ${toolMoneyText(equipmentTotal, cur)}${rentalText}，合计共 ${toolMoneyText(cost, cur)}${splitText}`);
        lines.push("（共飞拉达几天、每天器材费多少钱、每天租赁多少钱、几个人分都由你给，不内置任何器材费或租赁价表或分摊习俗；贵不贵、合不合适不判断）");
        break;
      }
      case "supplies": {
        need(["unitsPerDay", "days"], "每天用几个+共飞拉达几天");
        const unitsPerDay = posOf("unitsPerDay", "每天用几个", 1e12);
        const days = intOf("days", "共飞拉达几天", 1, 1e9);
        const unitsPerPack = field("unitsPerPack") === undefined ? undefined
          : intOf("unitsPerPack", "一包几个", 1, 1e9);
        if (field("pricePerPack") !== undefined && unitsPerPack === undefined)
          bad(`pricePerPack （一包多少钱） needs unitsPerPack （一包几个） together — how many one pack holds is yours to give and no pack size is built in or guessed; nothing was done`);
        const pricePerPack = optRanged("pricePerPack", "一包多少钱", 0, 1e12);
        const alreadyHaveUnits = optRanged("alreadyHaveUnits", "已有几个", 0, 1e12);
        const totalUnits = finite(unitsPerDay * days, "units and days");
        const stillNeedUnits = Math.max(totalUnits - (alreadyHaveUnits ?? 0), 0);
        const extra: Record<string, unknown> = { totalUnits, stillNeedUnits };
        let packText = "（未给一包几个，要几包未算并明说）";
        if (unitsPerPack !== undefined) {
          const packsExact = stillNeedUnits / unitsPerPack;
          const packsNeeded = Math.ceil(packsExact);
          const coveredUnits = finite(packsNeeded * unitsPerPack, "packs and units");
          const leftoverUnits = finite(coveredUnits - stillNeedUnits, "covered and needed units");
          Object.assign(extra, { unitsPerPack, packsExact, packsNeeded,
            coveredUnits, leftoverUnits });
          packText = `；按你给的一包 ${unitsPerPack} 个，还差的约合 ${fmt297(packsExact)} 包、要买 ${packsNeeded} 包（向上取整），买齐约有 ${fmt297(coveredUnits)} 个、约剩 ${fmt297(leftoverUnits)} 个`;
          if (pricePerPack !== undefined) {
            const cost = finite(packsNeeded * pricePerPack, "packs and price");
            Object.assign(extra, { pricePerPack, cost, costPerDay: cost / days });
            packText += `；按你给的一包 ${toolMoneyText(pricePerPack, cur)} 共 ${toolMoneyText(cost, cur)}（摊到每天约 ${toolMoneyText(cost / days, cur)}）`;
          } else {
            packText += "（未给一包多少钱，共多少钱未算并明说）";
          }
        }
        Object.assign(details, { unitsPerDay, days,
          ...(alreadyHaveUnits !== undefined ? { alreadyHaveUnits } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的每天用 ${fmt297(unitsPerDay)} 个、共飞拉达 ${days} 天：共约用 ${fmt297(totalUnits)} 个${alreadyHaveUnits !== undefined ? `，按你给的已有 ${fmt297(alreadyHaveUnits)} 个还差约 ${fmt297(stillNeedUnits)} 个` : "（未给已有几个，按全部要新备算并明说）"}${packText}`);
        lines.push("（每天用几个、共飞拉达几天、一包几个一包多少钱、已有几个都由你给，不内置任何用品用量、包规格或价表；用得对不对、合不合适不判断）");
        break;
      }
      case "service": {
        need(["totalDays", "daysPerService"], "一共飞拉达几天+保养一次能飞拉达几天");
        const totalDays = intOf("totalDays", "一共飞拉达几天", 1, 1e9);
        const daysPerService = posOf("daysPerService", "保养一次能飞拉达几天", 1e12);
        const pricePerService = optRanged("pricePerService", "保养一次多少钱", 0, 1e12);
        const alreadyServices = field("alreadyServices") === undefined ? undefined
          : intOf("alreadyServices", "已经保养了几次", 0, 1e9);
        const servicesExact = totalDays / daysPerService;
        const servicesNeeded = Math.ceil(servicesExact);
        const coveredDays = finite(servicesNeeded * daysPerService, "services and days");
        const leftoverDays = finite(coveredDays - totalDays, "covered and total days");
        const servicesToDo = Math.max(servicesNeeded - (alreadyServices ?? 0), 0);
        const extra: Record<string, unknown> = { servicesExact, servicesNeeded,
          coveredDays, leftoverDays, servicesToDo };
        let costText = "（未给保养一次多少钱，共多少钱未算并明说）";
        if (pricePerService !== undefined) {
          const cost = finite(servicesToDo * pricePerService, "services and price");
          Object.assign(extra, { pricePerService, cost, costPerDay: cost / totalDays });
          costText = `；按你给的保养一次 ${toolMoneyText(pricePerService, cur)}，还要保养的 ${servicesToDo} 次共 ${toolMoneyText(cost, cur)}（摊到每天飞拉达约 ${toolMoneyText(cost / totalDays, cur)}）`;
        }
        Object.assign(details, { totalDays, daysPerService,
          ...(alreadyServices !== undefined ? { alreadyServices } : {}),
          ...extra, ...(cur ? { currency: cur } : {}) });
        lines.push(`按你给的一共飞拉达 ${totalDays} 天、保养一次能飞拉达 ${fmt297(daysPerService)} 天：约合 ${fmt297(servicesExact)} 次保养，要保养 ${servicesNeeded} 次（向上取整），保养齐约能飞拉达 ${fmt297(coveredDays)} 天、约剩 ${fmt297(leftoverDays)} 天的量${alreadyServices !== undefined ? `；按你给的已经保养了 ${alreadyServices} 次，还要保养 ${servicesToDo} 次` : `；未给已经保养了几次、按全部要新保养 ${servicesToDo} 次算并明说`}${costText}`);
        lines.push("（一共飞拉达几天、保养一次能飞拉达几天、保养一次多少钱、已经保养了几次都由你给，不内置任何保养寿命或价表；保养频次合不合适不判断）");
        break;
      }
      case "budget": {
        need(["days"], "共飞拉达几天");
        const days = intOf("days", "共飞拉达几天", 1, 1e9);
        const people = field("people") === undefined ? undefined
          : intOf("people", "几个人", 1, 1e9);
        const parts: string[] = [];
        const extra: Record<string, unknown> = {};
        let total = 0;
        let components = 0;
        for (const c of [
          { name: "equipmentPerDay", zh: "器材费", totalKey: "equipmentTotal" },
          { name: "rentalPerDay", zh: "租赁", totalKey: "rentalTotal" },
          { name: "instructorPerDay", zh: "教练", totalKey: "instructorTotal" },
          { name: "transportPerDay", zh: "交通", totalKey: "transportTotal" },
          { name: "foodPerDay", zh: "餐饮", totalKey: "foodTotal" },
          { name: "gearPerDay", zh: "装备", totalKey: "gearTotal" },
          { name: "otherPerDay", zh: "其他", totalKey: "otherTotal" },
        ]) {
          if (field(c.name) === undefined) continue;
          const perDay = posOf(c.name, `${c.zh}每天多少钱`, 1e12);
          const sub = finite(days * perDay, "days and per-day rate");
          total = finite(total + sub, "budget parts");
          components++;
          extra[c.name] = perDay;
          extra[c.totalKey] = sub;
          parts.push(`${c.zh}按你给的每天 ${toolMoneyText(perDay, cur)} 共 ${toolMoneyText(sub, cur)}`);
        }
        if (field("fixedTotal") !== undefined) {
          const fixed = posOf("fixedTotal", "一次花多少", 1e12);
          total = finite(total + fixed, "budget parts");
          components++;
          extra.fixedTotal = fixed;
          parts.push(`一次花的按你给的共 ${toolMoneyText(fixed, cur)}`);
        }
        if (!components)
          bad(`op=budget （飞拉达支出） needs at least one of equipmentPerDay/rentalPerDay/instructorPerDay/transportPerDay/foodPerDay/gearPerDay/otherPerDay/fixedTotal （每天器材费/每天租赁/每天教练/每天交通/每天餐饮/每天装备/每天其他/一次花多少） — every price is yours to give and no price or customary spend is built in or guessed; nothing was done`);
        const perDayAvg = total / days;
        Object.assign(details, { days, ...extra, total, perDayAvg,
          ...(people !== undefined ? { people,
            perPerson: total / people,
            perPersonPerDay: total / people / days } : {}),
          ...(cur ? { currency: cur } : {}) });
        lines.push(`飞拉达 ${days} 天：${parts.join("；")}；共 ${toolMoneyText(total, cur)}，平均每天约 ${toolMoneyText(perDayAvg, cur)}${people !== undefined ? `，按你给的 ${people} 个人平均分每人共约 ${toolMoneyText(total / people, cur)}、每人每天约 ${toolMoneyText(total / people / days, cur)}` : "（未给几个人，每人多少未算并明说）"}`);
        lines.push("（共飞拉达几天、每天各笔多少钱、一次花多少、几个人都由你给，不内置任何价表或习俗支出；花得值不值、贵不贵不判断）");
        break;
      }
    }

    const head = `${def.zh}${opNote}：`;
    const footer = "（每周飞拉达几次、每次几分钟几公里、共几周、飞拉达几公里、每公里几分钟、中途歇几次每次几分钟、热身几分钟、共飞拉达几天、每天器材费多少钱、每天租赁多少钱、几个人分、每天用几个、一包几个一包多少钱、已有几个、一共飞拉达几天、保养一次能飞拉达几天保养一次多少钱、已经保养了几次、每天各笔多少钱一律由你给，不内置任何每周次数或飞拉达量、公里数、动作或方法规则、中途歇习惯、器材费或租赁价表或分摊习俗、用品用量、包规格、保养寿命、价表或任何飞拉达规定限额；"
      + "单位都写在字段名里不偷换（分钟是分钟、次是次、公里是公里、天是天、个是个、包是包），分钟换小时是同单位直算；只算数，不判断飞拉达做得对不对或安不安全合不合规；溪降是 canyoning_calc、白水漂流是 rafting_calc、尾波滑水是 wakeboarding_calc、风帆冲浪是 windsurfing_calc、风筝冲浪是 kitesurfing_calc、悬挂滑翔是 hang_gliding_calc、滑翔伞是 paragliding_calc、攀冰是 ice_climbing_calc、高山滑雪是 alpine_skiing_calc、自由式滑雪是 freestyle_skiing_calc、越野滑雪是 cross_country_skiing_calc、雪鞋徒步是 snowshoeing_calc、钢架雪车是 skeleton_calc、花样滑冰是 figure_skating_calc、速度滑冰是 speed_skating_calc、短道速滑是 short_track_calc、跳台滑雪是 ski_jumping_calc、北欧两项是 nordic_combined_calc、冬季两项是 biathlon_calc、雪车是 bobsleigh_calc、雪橇是 luge_calc、走扁带是 slackline_calc、五人制足球是 futsal_calc、博萨球是 bossaball_calc、硬地滚球是 boccia_calc、门球是 goalball_calc、威浮球是 wiffleball_calc、踢垒球是 kickball_calc、班迪球是 bandy_calc、芬兰撞柱是 molkky_calc、健球是 kinball_calc、库布是 kubb_calc、沙狐球是 shuffleboard_calc、布袋球是 cornhole_calc、法式滚球是 petanque_calc、地掷球是 bocce_calc、槌球是 croquet_calc、飞盘高尔夫是 discgolf_calc、足式高尔夫是 footgolf_calc、圆网球是 spikeball_calc、卡巴迪是 kabaddi_calc、足式排球是 footvolley_calc、台克球是 teqball_calc、浮士德球是 faustball_calc、拳球是 fistball_calc、藤球是 sepaktakraw_calc、巧固球是 tchoukball_calc、篮网球是 netball_calc、合球是 korfball_calc、躲避球是 dodgeball_calc、旱地冰球是 floorball_calc、板式网球是 padel_calc、匹克球是 pickleball_calc、单板滑雪是 snowboard_calc、抱石是 bouldering_calc、桑巴是 samba_calc、华尔兹是 waltz_calc、狐步舞是 foxtrot_calc、伦巴是 rumba_calc、萨尔萨是 salsa_calc、探戈是 tango_calc、佛拉明戈是 flamenco_calc、芭蕾是 ballet_calc、跑酷是 parkour_calc、徒手健身是 calisthenics_calc、拉伸是 stretching_calc、普拉提是 pilates_calc、冥想是 meditation_calc、气功是 qigong_calc、太极是 taichi_calc、咏春是 wingchun_calc、散打是 sanda_calc、相扑是 sumo_calc、摔跤是 wrestling_calc、综合格斗是 mma_calc、泰拳是 muaythai_calc、踢拳是 kickboxing_calc、桑搏是 sambo_calc、卡波耶拉是 capoeira_calc、武术是 wushu_calc、剑道是 kendo_calc、合气道是 aikido_calc、跆拳道是 taekwondo_calc、空手道是 karate_calc、柔道是 judo_calc、冰壶是 curling_calc、飞盘是 frisbee_calc、垒球是 softball_calc、水球是 waterpolo_calc、长曲棍球是 lacrosse_calc、冰球是 hockey_calc、板球是 cricket_calc、棒球是 baseball_calc、举重是 weightlifting_calc、体操是 gymnastics_calc、铁人三项是 triathlon_calc、定向越野是 orienteering_calc、飞镖是 darts_calc、保龄球是 bowling_calc、橄榄球是 rugby_calc、手球是 handball_calc、壁球是 squash_calc、击剑是 fencing_calc、马术是 equestrian_calc、滑板是 skateboarding_calc、自由潜水是 freediving_calc、浮潜是 snorkeling_calc、帆船是 sailing_calc、桨板是 paddleboarding_calc、冲浪是 surfing_calc、划船是 rowing_calc、皮划艇是 kayaking_calc、射箭是 archery_calc、瑜伽是 yoga_calc、拳击是 boxing_calc、攀岩是 climbing_calc、滑冰是 skating_calc、台球是 billiards_calc、排球是 volleyball_calc、足球是 football_calc、篮球是 basketball_calc、滑雪是 ski_calc、高尔夫是 golf_calc、网球是 tennis_calc、羽毛球是 badminton_calc、游泳是 swimming_calc、跑步是 running_calc、裸单位换算是 convert_units）";
    return { text: [head, ...lines, footer].join("\n"), details };
  };

  registry.register({
    name: "via_ferrata_calc",
    description: "Deterministic via ferrata quantities — never work out multiply-add-divide arithmetic in your head （飞拉达计算 每周量 每周飞拉达几次每次几分钟共几周 单日量 飞拉达几公里每公里几分钟共多久 器材费分摊 共飞拉达几天每天器材费多少钱租赁多少钱几个人分 飞拉达用量 每天用几个共飞拉达几天要几包 保养次数 一共飞拉达几天保养一次能飞拉达几天要保养几次 飞拉达支出 每天飞拉达多少钱共多少）. No weekly frequency or amount, kilometers per day, movement or method rule, break pattern, equipment fee or rental price, customary split, supply use, pack size, service life, price, customary spend or any via ferrata rule/limit built in: every session/minute/kilometer/day/unit/pack/person/price figure is the user's, and a missing figure refuses instead of guessing (sessions per week without minutes per session, kilometers without minutes per kilometer, breaks without minutes per break or the reverse, days without price per day, units per day without days, pack price without units per pack, total days without days per service all refuse). Arithmetic on the user's figures only — whether an amount is right, or whether via ferrata is safe, allowed or proper is not judged. Units are named in the field (minutesPerSession minutes, minutesPerKilometer minutes, unitsPerPack units); minutes to hours is same-unit arithmetic. op=weekly sessionsPerWeek+minutesPerSession (user-given, required) (+kilometersPerSession, +weeks) -> weekly minutes and hours, average minutes per day, weekly kilometers and total sessions/minutes/kilometers over the weeks. op=day kilometers+minutesPerKilometer (user-given, required) (+breaks+breakMinutesPerBreak together, +warmupMinutes) -> via ferrata minutes, break minutes and total minutes and hours. op=equipment days+pricePerDay (user-given, required) (+rentalPerDay, +participants) -> equipment total, rental total, combined cost and cost per participant. op=supplies unitsPerDay+days (user-given, required) (+unitsPerPack, +pricePerPack with unitsPerPack, +alreadyHaveUnits) -> total units, still needed, packs exact/needed rounded up, covered and leftover units and cost. op=service totalDays+daysPerService (user-given, required) (+pricePerService, +alreadyServices) -> services exact/needed rounded up, covered and leftover days, services still to do and cost. op=budget days plus at least one of equipmentPerDay/rentalPerDay/instructorPerDay/transportPerDay/foodPerDay/gearPerDay/otherPerDay/fixedTotal (+people) -> part subtotals, total, per day and per person. Missing op inferred only from an unambiguous field set. Canyoning canyoning_calc, Rafting rafting_calc, Wakeboarding wakeboarding_calc, Windsurfing windsurfing_calc, Kitesurfing kitesurfing_calc, Hang gliding hang_gliding_calc, Paragliding paragliding_calc, Ice climbing ice_climbing_calc, Alpine skiing alpine_skiing_calc, Freestyle skiing freestyle_skiing_calc, Cross-country skiing cross_country_skiing_calc, Snowshoeing snowshoeing_calc, Skeleton skeleton_calc, Figure skating figure_skating_calc, Speed skating speed_skating_calc, Short track short_track_calc, Ski jumping ski_jumping_calc, Nordic combined nordic_combined_calc, Biathlon biathlon_calc, Bobsleigh bobsleigh_calc, Luge luge_calc, Slackline slackline_calc, Futsal futsal_calc, Bossaball bossaball_calc, Boccia boccia_calc, Goalball goalball_calc, Wiffleball wiffleball_calc, Kickball kickball_calc, Bandy bandy_calc, Molkky molkky_calc, Kinball kinball_calc, Kubb kubb_calc, Shuffleboard shuffleboard_calc, Cornhole cornhole_calc, Petanque petanque_calc, Bocce bocce_calc, Croquet croquet_calc, Discgolf discgolf_calc, Footgolf footgolf_calc, Spikeball spikeball_calc, Kabaddi kabaddi_calc, Footvolley footvolley_calc, Teqball teqball_calc, Faustball faustball_calc, Fistball fistball_calc, Sepak takraw sepaktakraw_calc, Tchoukball tchoukball_calc, Netball netball_calc, Korfball korfball_calc, Dodgeball dodgeball_calc, Floorball floorball_calc, Padel padel_calc, Pickleball pickleball_calc, Snowboarding snowboard_calc, Bouldering bouldering_calc, Samba samba_calc, Waltz waltz_calc, Foxtrot foxtrot_calc, Rumba rumba_calc, Salsa salsa_calc, Tango tango_calc, Flamenco flamenco_calc, Ballet ballet_calc, Parkour parkour_calc, Calisthenics calisthenics_calc, Stretching stretching_calc, Pilates pilates_calc, Meditation meditation_calc, Qigong qigong_calc, Tai Chi taichi_calc, Wing Chun wingchun_calc, Sanda sanda_calc, Sumo sumo_calc, Wrestling wrestling_calc, MMA mma_calc, Muay Thai muaythai_calc, Kickboxing kickboxing_calc, Sambo sambo_calc, Capoeira capoeira_calc, Wushu wushu_calc, Kendo kendo_calc, Aikido aikido_calc, Taekwondo taekwondo_calc, Karate karate_calc, Judo judo_calc, Curling curling_calc, Frisbee frisbee_calc, Softball softball_calc, Water polo waterpolo_calc, Lacrosse lacrosse_calc, Hockey hockey_calc, Cricket cricket_calc, Baseball baseball_calc, Weightlifting weightlifting_calc, Gymnastics gymnastics_calc, Triathlon triathlon_calc, Orienteering orienteering_calc, Darts darts_calc, Bowling bowling_calc, Rugby rugby_calc, Handball handball_calc, Table tennis tabletennis_calc, Squash squash_calc, Fencing fencing_calc, Equestrian equestrian_calc, Skateboarding skateboarding_calc, Freediving freediving_calc, Snorkeling snorkeling_calc, Sailing sailing_calc, Paddleboarding paddleboarding_calc, Surfing surfing_calc, Rowing rowing_calc, Kayaking kayaking_calc, Archery archery_calc, Yoga yoga_calc, Boxing boxing_calc, Climbing climbing_calc, Skating skating_calc, Billiards billiards_calc, Volleyball volleyball_calc, Football football_calc, Basketball basketball_calc, ski ski_calc, golf golf_calc, tennis tennis_calc, badminton badminton_calc, swimming swimming_calc, running running_calc, bare units convert_units.",
    parameters: {
      type: "object",
      properties: Object.fromEntries(Object.entries(SPEC297).flatMap(([name, names]) =>
        names.map((n, i) => [n, {
          description: i > 0 ? `Alias of ${name}` : {
            op: "weekly 每周量， day 单日量， equipment 器材费分摊， supplies 飞拉达用量， service 保养次数， budget 飞拉达支出 (inferred from an unambiguous field set only)",
            sessionsPerWeek: "sessions per week （每周飞拉达几次， user-given) for op=weekly; never built in",
            minutesPerSession: "minutes per session （每次飞拉达几分钟， user-given) for op=weekly",
            kilometersPerSession: "kilometers per session （每次飞拉达几公里， user-given) for op=weekly",
            weeks: "number of weeks （共几周） for op=weekly",
            kilometers: "number of kilometers （飞拉达几公里， user-given) for op=day",
            minutesPerKilometer: "minutes per kilometer （每公里几分钟， user-given) for op=day; never built in",
            breaks: "number of breaks （中途歇几次， user-given) for op=day; needs breakMinutesPerBreak",
            breakMinutesPerBreak: "minutes per break （每次中途歇几分钟， user-given) for op=day; needs breaks",
            warmupMinutes: "warmup minutes （热身几分钟， user-given) for op=day",
            pricePerDay: "equipment fee per day （每天器材费多少钱， user-given) for op=equipment; never built in",
            rentalPerDay: "rental fee per day （每天租赁多少钱， user-given) for op=equipment/budget; never built in",
            participants: "number of participants sharing （几个人分， user-given) for op=equipment",
            unitsPerDay: "units used per day （每天用几个， user-given) for op=supplies; never built in",
            days: "number of days （共飞拉达几天） for op=equipment/supplies/budget",
            unitsPerPack: "units per pack （一包几个， user-given) for op=supplies; never built in",
            pricePerPack: "price per pack （一包多少钱， user-given) for op=supplies; needs unitsPerPack",
            alreadyHaveUnits: "units already owned （已有几个， user-given) for op=supplies",
            totalDays: "total days （一共飞拉达几天， user-given) for op=service",
            daysPerService: "days one service lasts （保养一次能飞拉达几天， user-given) for op=service; never built in",
            pricePerService: "price per service （保养一次多少钱， user-given) for op=service",
            alreadyServices: "services already done （已经保养了几次， user-given) for op=service",
            equipmentPerDay: "equipment fee spend per day （每天器材费多少钱， user-given) for op=budget; never built in",
            instructorPerDay: "instructor spend per day （每天教练多少钱， user-given) for op=budget; never built in",
            transportPerDay: "transport spend per day （每天交通多少钱， user-given) for op=budget; never built in",
            foodPerDay: "food spend per day （每天餐饮多少钱， user-given) for op=budget; never built in",
            gearPerDay: "gear spend per day （每天装备多少钱， user-given) for op=budget; never built in",
            otherPerDay: "other spend per day （每天其他多少钱， user-given) for op=budget; never built in",
            fixedTotal: "one-off fixed total （一次花多少， user-given) for op=budget",
            people: "number of people （几个人） for op=budget",
            currency: "short currency label like CNY/USD/元 （币种）",
          }[name] ?? name,
        }]))),
      required: [],
    },
    source: "builtin",
    riskClass: "read",
  }, viaFerrataCalc);
}
