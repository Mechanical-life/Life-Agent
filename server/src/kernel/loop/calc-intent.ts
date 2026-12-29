// loop299 人话贴合 P0-2: calc 意图直达。
//
// 问题（human-fit-20261229 审计 P0-2）：*_calc 同族 178 个全在
// deferred 集，模型要先 tool_search 再在近义工具里选——弱模型
// 查 "calc" 只会按 deferred 原序加载前 8 个同族工具（全错），
// 查中文活动名靠描述 +2 分弱命中；意图预载表里一个 calc 都
// 没有，且 calc 定义 8–13KB（别名属性展开）远超预载字节封顶
// 6KB/弱模型 2KB，就算预载命中也会被 shed——直达必须同时解
// 「选得对」和「装得进」。
//
// 本模块是纯函数的确定性路由（仅依赖零 import 叶
// runtime/ends-with-underscore-calc，D293）：用户原话里出现活动/领域
// 词（中文口语名或英文名）且带数量信号（数字+量词、每周/每
// 次、多少钱、算一下…）时，直接给出对应的 *_calc 工具名，
// agent-loop 把它排在意图预载最前并对首个直达工具豁免预载
// 字节封顶（高置信意图不是投机预载；字节仍计入预载账，后续
// 投机预载照常 shed）。tool_search 路径同源复用：query 里出
// 现活动名时路由工具大幅加权，纯泛词 query（"calc"/"计算"）
// 不再按原序乱加载 8 个同族。
//
// 只加不减：路由错了也只是多预载一个只读计算工具，不删任何
// 工具、不改工具计数（178 个 *_calc 全在表内，unit 对
// registry-meta 全量核对，新增 calc 漏登记会在 unit 里响）。
// 最长匹配优先解同族嵌套（单板滑雪>滑雪、五人制足球>足球、
// 分时电费>电费）；多活动并列至多直达 2 个，按出现顺序。
// 无数量信号不直达（"我想学游泳""游泳馆几点开门"不预载），
// tool_search query 语境本身即加载意图，可关信号门。

import { endsWithUnderscoreCalc } from "../../runtime/ends-with-underscore-calc.js"; /* D293 */

/** 路由表行：[工具名, 中文关键词（| 分隔）, 英文关键词（| 分隔）]。
 * 138 个 capability calc 的中文名取自其工具描述头（X计算），
 * 40 个早期 calc 为手工口语词表；口语别名（骑车/爬山/旅游…）
 * 手工补。新增 *_calc 必须在此登记一行（unit 全量核对）。 */
export const CALC_INTENT_ROWS299: readonly (readonly [string, string, string])[] = [
  ["aikido_calc", "合气道", "aikido"],
  ["alpine_skiing_calc", "高山滑雪", "alpine skiing"],
  ["aquarium_calc", "鱼缸|水体体积|换水量|过滤流量|底砂", "aquarium|fish tank"],
  ["archery_calc", "射箭", "archery"],
  ["baby_calc", "育儿|宝宝|婴儿|奶粉|尿布", "baby|diaper|formula"],
  ["badminton_calc", "羽毛球", "badminton"],
  ["ballet_calc", "芭蕾", "ballet"],
  ["bandy_calc", "班迪球", "bandy"],
  ["baseball_calc", "棒球", "baseball"],
  ["basketball_calc", "篮球", "basketball"],
  ["biathlon_calc", "冬季两项", "biathlon"],
  ["bill_calc", "聚餐分账|人均分账|按菜分摊|小费计算|服务费|聚餐预算|谁转给谁|分账", "bill split|tip"],
  ["billiards_calc", "台球", "billiards"],
  ["bobsleigh_calc", "雪车", "bobsleigh|bobsled"],
  ["bocce_calc", "地掷球", "bocce"],
  ["boccia_calc", "硬地滚球", "boccia"],
  ["body_calc", "BMI|体重指数|基础代谢|BMR|TDEE|宏量营养素|饮水量|心率区间|身体指标", "bmi|bmr|tdee"],
  ["bossaball_calc", "博萨球", "bossaball"],
  ["bouldering_calc", "抱石", "bouldering"],
  ["bowling_calc", "保龄球", "bowling"],
  ["boxing_calc", "拳击", "boxing"],
  ["calisthenics_calc", "徒手健身", "calisthenics"],
  ["camping_calc", "露营计算|露营用水|露营食物|炉头燃料|气罐|帐篷几顶|背包分重|营地费用|露营", "camping"],
  ["canyoning_calc", "溪降|溯溪", "canyoning"],
  ["capoeira_calc", "卡波耶拉", "capoeira"],
  ["chem_calc", "化学|摩尔质量|相对分子质量|物质的量|溶液浓度|稀释|理想气体|分子式", "chemistry|molar"],
  ["circuit_calc", "电路|欧姆定律|电压|电流|电阻|色环电阻|分压|谐振", "circuit|ohm|resistor"],
  ["cleaning_calc", "清洁|清洁液|分几次打扫|打扫", "cleaning"],
  ["climbing_calc", "攀岩", "climbing"],
  ["coffee_calc", "咖啡计算|粉水比|咖啡粉|萃取率|TDS|豆量天数|咖啡豆", "coffee|brew ratio"],
  ["cornhole_calc", "布袋球", "cornhole"],
  ["cricket_calc", "板球", "cricket"],
  ["croquet_calc", "槌球", "croquet"],
  ["cross_country_skiing_calc", "越野滑雪", "cross country skiing|cross-country skiing"],
  ["curling_calc", "冰壶", "curling"],
  ["cycling_calc", "骑行|骑车|自行车|骑几公里", "cycling|bike|bicycle"],
  ["darts_calc", "飞镖", "darts"],
  ["date_calc", "日期计算|农历|公历|生肖|工作日|还有多少天|倒计时|年龄计算", "date|lunar"],
  ["deal_calc", "折扣计算|满减凑单|满减|优惠券计算|单价对比|买赠|拼单分摊|凑单", "discount|coupon|deal"],
  ["discgolf_calc", "飞盘高尔夫", "discgolf|disc golf"],
  ["dodgeball_calc", "躲避球", "dodgeball"],
  ["energy_calc", "用电|电费|阶梯电价|电池容量|充电|油耗|电耗|续航", "electricity|battery|fuel consumption"],
  ["equestrian_calc", "马术|骑马", "equestrian|horse riding"],
  ["faustball_calc", "浮士德球", "faustball"],
  ["fencing_calc", "击剑", "fencing"],
  ["figure_skating_calc", "花样滑冰", "figure skating"],
  ["finance_calc", "房贷|月供|贷款利息|提前还款|定投|复利|分期年化|贷款计算", "mortgage|loan|compound interest"],
  ["fishing_calc", "钓鱼|饵料|鱼线", "fishing"],
  ["fistball_calc", "拳球", "fistball"],
  ["flamenco_calc", "佛拉明戈", "flamenco"],
  ["floorball_calc", "旱地冰球", "floorball"],
  ["football_calc", "足球", "football|soccer"],
  ["footgolf_calc", "足式高尔夫", "footgolf"],
  ["footvolley_calc", "足式排球", "footvolley"],
  ["foxtrot_calc", "狐步舞", "foxtrot"],
  ["freediving_calc", "自由潜水|自由潜", "freediving"],
  ["freestyle_skiing_calc", "自由式滑雪", "freestyle skiing"],
  ["frisbee_calc", "飞盘", "frisbee"],
  ["futsal_calc", "五人制足球", "futsal"],
  ["garden_calc", "园艺|用土量|菜畦|花盆土|株距|行距|能种几棵|浇水量|施肥量|播种量|发芽率", "garden|planting"],
  ["geometry_calc", "几何|面积|周长|勾股|扇形|椭圆|圆柱|圆锥|表面积", "geometry|area|perimeter"],
  ["goalball_calc", "门球", "goalball"],
  ["golf_calc", "高尔夫", "golf"],
  ["grade_calc", "加权平均|绩点|GPA|目标所需分|期末权重", "gpa|grade"],
  ["gymnastics_calc", "体操", "gymnastics"],
  ["handball_calc", "手球", "handball"],
  ["hang_gliding_calc", "悬挂滑翔|三角翼", "hang gliding"],
  ["hiking_calc", "徒步|爬山|登山", "hiking|hike"],
  ["hockey_calc", "冰球", "hockey|ice hockey"],
  ["home_calc", "装修用量|油漆|瓷砖|地板|壁纸|混凝土|砖墙|石膏板|踢脚线|装修", "renovation|paint|tile"],
  ["ice_climbing_calc", "攀冰", "ice climbing"],
  ["ip_calc", "子网|网段|CIDR|子网掩码|广播地址|可用主机", "subnet|cidr"],
  ["judo_calc", "柔道", "judo"],
  ["kabaddi_calc", "卡巴迪", "kabaddi"],
  ["karate_calc", "空手道", "karate"],
  ["kayaking_calc", "皮划艇", "kayaking|kayak"],
  ["kendo_calc", "剑道", "kendo"],
  ["kickball_calc", "踢垒球", "kickball"],
  ["kickboxing_calc", "踢拳", "kickboxing"],
  ["kinball_calc", "健球", "kinball"],
  ["kitesurfing_calc", "风筝冲浪", "kitesurfing"],
  ["korfball_calc", "合球", "korfball"],
  ["kubb_calc", "库布", "kubb"],
  ["lacrosse_calc", "长曲棍球", "lacrosse"],
  ["laundry_calc", "洗衣|洗几筒|洗衣液", "laundry"],
  ["leave_calc", "年假|假期余额|请假天数|调休", "annual leave|comp time"],
  ["luge_calc", "雪橇", "luge"],
  ["math_calc", "算式|平均数|中位数|标准差|百分比|涨跌幅|按比例分|AA制|四则运算", "arithmetic|average|median|percent"],
  ["matrix_calc", "矩阵|向量|线性方程组|行列式|逆矩阵|点积|叉积", "matrix|vector|determinant"],
  ["meditation_calc", "冥想", "meditation"],
  ["mma_calc", "综合格斗", "mma"],
  ["molkky_calc", "芬兰撞柱", "molkky"],
  ["moving_calc", "搬家|纸箱几箱|家具体积", "moving|movers"],
  ["muaythai_calc", "泰拳", "muaythai|muay thai"],
  ["music_calc", "乐理|音高|MIDI|音程|BPM|节拍|音阶|和弦|移调", "music theory|tempo|midi"],
  ["netball_calc", "篮网球", "netball"],
  ["nordic_combined_calc", "北欧两项", "nordic combined"],
  ["orienteering_calc", "定向越野", "orienteering"],
  ["pace_calc", "配速|分段配速|比赛预测|步频|步幅|跑步机", "pace|cadence|treadmill"],
  ["paddleboarding_calc", "桨板", "paddleboarding|paddleboard"],
  ["padel_calc", "板式网球", "padel"],
  ["paragliding_calc", "滑翔伞", "paragliding"],
  ["parking_calc", "停车费|停车场对比|封顶|停车", "parking fee|parking"],
  ["parkour_calc", "跑酷", "parkour"],
  ["pet_calc", "宠物计算|喂食量|一袋粮|疫苗间隔|驱虫间隔|下次疫苗|猫粮|狗粮|宠物", "pet care|pet food"],
  ["petanque_calc", "法式滚球", "petanque"],
  ["photo_calc", "摄影|曝光值|光圈|快门|景深|超焦距|等效焦距|ND滤镜", "photography|aperture|depth of field"],
  ["pickleball_calc", "匹克球", "pickleball"],
  ["pilates_calc", "普拉提", "pilates"],
  ["print3d_calc", "3D打印|线材|一卷能打几个|打印耗时|单件成本", "3d print|filament"],
  ["probability_calc", "概率|排列组合|组合数|排列数|二项分布|泊松|正态分布|期望|方差|贝叶斯", "probability|combinatorics"],
  ["qigong_calc", "气功", "qigong"],
  ["rafting_calc", "白水漂流|漂流", "rafting"],
  ["recipe_calc", "食谱缩放|烘焙百分比|含水量|面团分割|模具换算|烘焙", "recipe|baker"],
  ["rent_calc", "合租分摊|合租|租期总成本|涨租|水电分摊|房租分摊", "rent split|flat share"],
  ["rowing_calc", "划船机|赛艇", "rowing"],
  ["rugby_calc", "橄榄球", "rugby"],
  ["rumba_calc", "伦巴", "rumba"],
  ["running_calc", "跑步|跑几公里|晨跑|夜跑", "running|run"],
  ["sailing_calc", "帆船", "sailing"],
  ["salsa_calc", "萨尔萨", "salsa"],
  ["samba_calc", "桑巴", "samba"],
  ["sambo_calc", "桑搏", "sambo"],
  ["sanda_calc", "散打", "sanda"],
  ["sepaktakraw_calc", "藤球", "sepaktakraw"],
  ["sewing_calc", "缝纫|编织|裁布|买多少布|缩水换算|针数行数|布料", "sewing|knitting|fabric"],
  ["shipping_calc", "体积重|计费重|装箱|托盘堆码|运费估算|首重续重|运费", "shipping|freight|volumetric"],
  ["short_track_calc", "短道速滑", "short track"],
  ["shuffleboard_calc", "沙狐球", "shuffleboard"],
  ["skateboarding_calc", "滑板", "skateboarding|skateboard"],
  ["skating_calc", "滑冰", "skating"],
  ["skeleton_calc", "钢架雪车", "skeleton"],
  ["ski_calc", "滑雪", "ski|skiing"],
  ["ski_jumping_calc", "跳台滑雪", "ski jumping"],
  ["slackline_calc", "走扁带", "slackline"],
  ["snorkeling_calc", "浮潜", "snorkeling"],
  ["snowboard_calc", "单板滑雪|单板", "snowboard|snowboarding"],
  ["snowshoeing_calc", "雪鞋徒步|雪鞋", "snowshoeing"],
  ["softball_calc", "垒球", "softball"],
  ["solid_calc", "立体几何|圆台|棱台|棱柱|半球|球冠|椭球", "solid geometry|frustum"],
  ["speed_skating_calc", "速度滑冰|速滑", "speed skating"],
  ["spikeball_calc", "圆网球", "spikeball"],
  ["squash_calc", "壁球", "squash"],
  ["stats_calc", "统计推断|t分布|卡方|置信区间|t检验|相关系数|线性回归|方差分析|样本量", "statistics|confidence interval|regression"],
  ["storage_calc", "存储计算|RAID|硬盘容量|传输时间|备份要多大|每TB|硬盘", "storage|raid|backup size"],
  ["strength_calc", "力量训练|1RM|最大重量|杠铃片|怎么加片|深蹲|卧推|硬拉", "one rep max|1rm|plate"],
  ["stretching_calc", "拉伸", "stretching"],
  ["subscription_calc", "会员订阅|订阅总账|月付年付|订阅|会员费", "subscription|membership"],
  ["sumo_calc", "相扑", "sumo"],
  ["surfing_calc", "冲浪", "surfing|surf"],
  ["swimming_calc", "游泳|游几趟|泳道", "swimming|swim"],
  ["tabletennis_calc", "乒乓球", "tabletennis|table tennis|ping pong"],
  ["taekwondo_calc", "跆拳道", "taekwondo"],
  ["taichi_calc", "太极", "taichi|tai chi"],
  ["tango_calc", "探戈", "tango"],
  ["tariff_calc", "分时电费|峰平谷|错峰|峰谷电价", "tariff|peak valley"],
  ["taxi_calc", "打车费|网约车计价|起步价|里程单价|打车|网约车", "taxi fare|ride hailing"],
  ["tchoukball_calc", "巧固球", "tchoukball"],
  ["telecom_calc", "话费|流量套餐|月租费|包含流量|通话分钟|加油包|手机套餐", "phone plan|telecom"],
  ["tennis_calc", "网球", "tennis"],
  ["teqball_calc", "台克球", "teqball"],
  ["transit_calc", "公交地铁|通勤成本|单程票价|公交|地铁票价|通勤", "transit fare|commute"],
  ["travel_calc", "旅行|旅游|旅行预算|住宿分摊|换汇|汇率换算", "travel|trip budget"],
  ["triathlon_calc", "铁人三项", "triathlon"],
  ["via_ferrata_calc", "飞拉达", "via ferrata"],
  ["volleyball_calc", "排球", "volleyball"],
  ["wakeboarding_calc", "尾波滑水", "wakeboarding"],
  ["waltz_calc", "华尔兹", "waltz"],
  ["waterpolo_calc", "水球", "waterpolo|water polo"],
  ["wedding_calc", "婚礼|摆几桌|酒水要多少", "wedding"],
  ["weightlifting_calc", "举重", "weightlifting"],
  ["wiffleball_calc", "威浮球", "wiffleball"],
  ["windsurfing_calc", "风帆冲浪|帆板", "windsurfing"],
  ["wingchun_calc", "咏春", "wingchun|wing chun"],
  ["work_calc", "班次时长|工时汇总|加班工资|时薪换算|工时", "overtime|work hours"],
  ["wrestling_calc", "摔跤", "wrestling"],
  ["wushu_calc", "武术", "wushu"],
  ["yoga_calc", "瑜伽", "yoga"],
];

interface CalcKeyword299 {
  tool: string;
  keyword: string;
  /** 英文词按词边界匹配，中文词按子串匹配。 */
  english: boolean;
}

const CALC_KEYWORDS299: CalcKeyword299[] = (() => {
  const out: CalcKeyword299[] = [];
  for (const [tool, zh, en] of CALC_INTENT_ROWS299) {
    for (const keyword of new Set(zh.split("|").filter(Boolean)))
      out.push({ tool, keyword, english: false });
    for (const keyword of new Set(en.split("|").filter(Boolean)))
      out.push({ tool, keyword: keyword.toLowerCase(), english: true });
  }
  // 最长优先：同位置嵌套词（滑雪⊂单板滑雪）先认长词。
  out.sort((a, b) => b.keyword.length - a.keyword.length);
  return out;
})();

/** 数量信号：有它才算「要算量」，没有只是聊到这个活动。
 * 数字+量词/单位、频率词、问价/问量词、显式计算动词、英文
 * how many/how much/per week 等。刻意不含「几点/什么时候」
 * 这类问时间词，也不含裸「几」（游泳几点开门不直达）。 */
const CALC_SIGNAL299 =
  /(?:\d|[一二两三四五六七八九十百千万半])\s*(?:次|回|分钟|分|小时|钟头|秒|公里|千米|米|天|周|星期|个月|月|年|个|包|件|人|块|元|钱|克|公斤|斤|升|毫升|平米|平方米|趟|圈|场|局|盘|洞|组|回合|支|瓶|罐|箱|袋|盒|条|双|套|节|课|times?|minutes?|mins?|hours?|km|meters?|metres?|days?|weeks?|months?|people|persons?|sessions?)|每周|每次|每天|每日|一共|总共|共计|多少钱|多少|划算|够不够|要几|几次|几分钟|几公里|几天|几周|几个|几包|几人|每人|人均|算一下|帮我算|计算|算算|怎么算|等于多少|how (?:many|much|long|often)|per (?:week|day|session|person)|calculate|calculator|\btotal\b/i;

/** 算式形（1234*56、(1+2)^10、3.5万*2）直达 math_calc，
 * 不依赖活动词。日期形 2026-12-29 的连字符不算减法算式：
 * 要求运算符两侧至少一侧带小数/括号/乘除号，或等号收尾。 */
const MATH_EXPR299 =
  /\d\s*[*×xX/^]\s*\(?\d|\(\s*\d[^)]*\)\s*[*+\-/^]|\d\s*[+\-]\s*\d\s*(?:=|等于|是多少)/;

export interface CalcIntentOptions299 {
  /** true（预载默认）：必须带数量信号；false（tool_search
   * query 语境）：活动名本身即加载意图。 */
  requireSignal?: boolean;
  /** 至多直达几个（默认 2）。 */
  max?: number;
}

/**
 * 用户原话 → 直达的 *_calc 工具名（出现顺序，最长匹配优先，
 * 重叠跨度只认一个）。无命中返回空数组，调用方行为不变。
 */
export function calcIntentTools299(
  task: string,
  options?: CalcIntentOptions299,
): string[] {
  if (!task) return [];
  const requireSignal = options?.requireSignal ?? true;
  const max = options?.max ?? 2;
  if (requireSignal && !CALC_SIGNAL299.test(task) && !MATH_EXPR299.test(task))
    return [];
  const lower = task.toLowerCase();
  interface Hit { tool: string; start: number; end: number }
  const hits: Hit[] = [];
  for (const { tool, keyword, english } of CALC_KEYWORDS299) {
    let from = 0;
    for (;;) {
      const idx = english
        ? indexOfWord299(lower, keyword, from)
        : task.indexOf(keyword, from);
      if (idx < 0) break;
      const end = idx + keyword.length;
      // 与已认跨度重叠的短词丢弃（长词先行，已认即占位）。
      if (!hits.some((h) => idx < h.end && end > h.start))
        hits.push({ tool, start: idx, end });
      from = idx + 1;
    }
  }
  if (MATH_EXPR299.test(task) && !hits.some((h) => h.tool === "math_calc"))
    hits.push({ tool: "math_calc", start: task.search(/\d/), end: task.search(/\d/) + 1 });
  hits.sort((a, b) => a.start - b.start);
  const out: string[] = [];
  for (const hit of hits) {
    if (!out.includes(hit.tool)) out.push(hit.tool);
    if (out.length >= max) break;
  }
  return out;
}

/** 英文关键词词边界查找（keyword 可含空格/连字符，如
 * "via ferrata"、"cross-country skiing"；两侧不得是字母数字，
 * 故 "ski" 不命中 "skiing" 的内部、"run" 不命中 "running"
 * ——后者有自己的关键词行）。 */
function indexOfWord299(haystack: string, keyword: string, from: number): number {
  let idx = haystack.indexOf(keyword, from);
  while (idx >= 0) {
    const before = idx > 0 ? haystack[idx - 1]! : "";
    const after = haystack[idx + keyword.length] ?? "";
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return idx;
    idx = haystack.indexOf(keyword, idx + 1);
  }
  return -1;
}

/** tool_search 泛词：只说 calc/计算/工具等于没说查什么，
 * 这类词不给任何工具加分（旧口径 "calc" 按名字段 +40 把
 * deferred 原序前 8 个同族全加载，弱模型在 8 个错工具里
 * 继续猜）。带活动名的 query 不受影响（活动词照常路由）。 */
const GENERIC_SEARCH_TERMS299 = new Set([
  "calc", "calculator", "calculate", "tool", "tools",
  "计算", "算一下", "帮我算", "算算", "工具", "计算器",
]);

export function isGenericCalcSearchTerm299(term: string): boolean {
  return GENERIC_SEARCH_TERMS299.has(term.toLowerCase());
}

/** tool_search 评分加权：query 路由命中的 calc 工具压倒
 * 描述弱命中（+2/词）与名字段命中（+40），保证活动名
 * query 把对的那个排第一。非路由工具加 0，行为不变。 */
export function calcSearchBoost299(query: string, toolName: string): number {
  if (!endsWithUnderscoreCalc(toolName, "_calc")) return 0;
  const routed = calcIntentTools299(query, { requireSignal: false, max: 2 });
  const rank = routed.indexOf(toolName);
  return rank < 0 ? 0 : 1000 - rank * 100;
}

/** 预载决策（agent-loop 预载环的纯函数核，unit 直测）：
 * 直达首个 calc 豁免字节封顶（定义 8–13KB 恒超 6KB/2KB
 * 封顶，不豁免等于直达不存在；其字节仍计入已用，后续
 * 投机预载照常 shed），其余工具维持既有封顶与弱模型
 * 3 件上限。返回是否提升。 */
export function preloadDecision299(input: {
  name: string;
  bytes: number;
  preloadBytesUsed: number;
  preloadCapBytes: number;
  preloadedCount: number;
  weakModel: boolean;
  calcDirectFirst: string | undefined;
}): boolean {
  if (input.name === input.calcDirectFirst) return true;
  if (input.weakModel && input.preloadedCount >= 3) return false;
  return input.preloadBytesUsed + input.bytes <= input.preloadCapBytes;
}
