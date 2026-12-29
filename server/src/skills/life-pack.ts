// 生活服务技能包（T-84 第二波批二十三 · W2-23，P-肢18）：天气/
// 航班/快递/地图四件自研技能，随框架出厂播种。与 bundled 侦查技
// 能的分界：本包技能是 life-pack 类——过技能面全闸（风险确认无条
// 件＋试跑＋触发评测，类规则见 store.enableGate 与设计 §二），播
// 种为 draft、不预指派、不预置任何闸结论，用户逐件走完闸才启用。
//
// 数据源逐件登记（LIFE_PACK_SOURCES 是唯一事实源）：出处/凭据形
// 态/限额/成色都在表里；技能正文只许引用登记表内 host（R-LIFE-7
// 数据源封闭，单测钉）。凭据红线：本批零凭据面——四件全走免凭据
// 公开面；需要账号的升级面（OpenSky 注册、快递聚合 API）是凭据
// 经纪后续波次的事，正文变更届时走新版本＋全闸重走，不留后门。
//
// 正文写作纪律（设计 §四）：teach 四段卡同构；Steps 只用可重演
// 形状（Go to/Click/Type/Scroll），取数步写真实示例 URL、参数替
// 换规则写在注里；正文 ≤2700 字符（四件同启总注入不截断尾部安
// 全段，设计轮裁定 4）；不承诺数据源给不了的能力。

import type { SkillRecord, SkillStore } from "./store.js";
import { evalQueriesFile, type EvalQuery } from "./trigger-eval.js"; /* D171 */

/* ================= 数据源登记表 ================= */

export interface LifeDataSource {
  /** 登记 id（技能内唯一即可）。 */
  id: string;
  /** 所属技能名（与技能 frontmatter name 同值）。 */
  skillName: string;
  /** 数据源运营方（出处）。 */
  provider: string;
  /** 服务名/接口面。 */
  service: string;
  /** 直查型＝接口直接给数；指引型＝官方页取数、取不到降级指引。 */
  grade: "direct" | "guided";
  /** 正文 Steps 允许出现的 host 全集（R-LIFE-7 封闭集）。 */
  endpointHosts: string[];
  /** 凭据形态（非空明示；本批全为免凭据或用户自备未接）。 */
  credential: string;
  /** 限额原文（官方口径＋技能自律，含具体数字）。 */
  limits: string;
  /** 技能自律：每问最多调用/获取次数（正文 Checkpoints 同值）。 */
  maxCallsPerQuestion: number;
  /** 回答署名要求（数据源许可要求时非空）。 */
  attribution?: string;
}

export const LIFE_PACK_SOURCES: readonly LifeDataSource[] = [
  {
    id: "open-meteo",
    skillName: "life-weather",
    provider: "Open-Meteo（开源天气服务，聚合各国气象局模型）",
    service: "Forecast API + Geocoding API",
    grade: "direct",
    endpointHosts: ["api.open-meteo.com", "geocoding-api.open-meteo.com"],
    credential: "无（免费层免 key；商业部署须改付费层或自托管，见 limits）",
    limits:
      "官方免费层 <10000 次/日、5000 次/时、600 次/分（按 IP 计），仅限非商业用途；技能自律每问 ≤3 次调用",
    maxCallsPerQuestion: 3,
    attribution: "数据来源：Open-Meteo（CC BY 4.0）",
  },
  {
    id: "opensky",
    skillName: "life-flights",
    provider: "OpenSky Network（社区 ADS-B 网络）",
    service: "REST API /states/all（实时状态向量）",
    grade: "direct",
    endpointHosts: ["opensky-network.org"],
    credential: "匿名面免凭据；注册账号（OAuth2）为用户自备选项，本批不接凭据注入",
    limits:
      "匿名 400 credits/日/IP；包围盒 ≤25 平方度 1 credit/次；匿名只给最新状态、无历史；技能自律每问 ≤2 次调用",
    maxCallsPerQuestion: 2,
  },
  {
    id: "carrier-pages",
    skillName: "life-express",
    provider: "各承运商自营官方网站（顺丰/中通/圆通/京东物流/中国邮政 EMS）",
    service: "官方首页运单查询入口",
    grade: "guided",
    endpointHosts: ["www.sf-express.com", "www.zto.com", "www.yto.net.cn", "www.jd.com", "www.ems.com.cn"],
    credential: "无（官方公开查询页；免凭据的合法聚合 API 不存在，聚合面待凭据经纪波次）",
    limits: "官方页无公开限额面；技能自律每问只查 1 个单号、≤2 次页面获取、禁止轮询与批量查询",
    maxCallsPerQuestion: 2,
  },
  {
    id: "nominatim",
    skillName: "life-places",
    provider: "OpenStreetMap Foundation（Nominatim 地理编码服务）",
    service: "Nominatim /search + /reverse",
    grade: "direct",
    endpointHosts: ["nominatim.openstreetmap.org"],
    credential: "无（须以有效 User-Agent 标识应用，由 web_fetch 工具面承担）",
    limits:
      "OSMF 使用政策：全应用 ≤1 请求/秒、禁止批量地理编码、结果必须缓存；技能自律每问 ≤2 次调用且串行执行",
    maxCallsPerQuestion: 2,
    attribution: "© OpenStreetMap contributors",
  },
];

/** 某技能的登记数据源（面板投影与测试钉的共同读口）。 */
export function lifePackSourcesFor(skillName: string): LifeDataSource[] {
  return LIFE_PACK_SOURCES.filter((source) => source.skillName === skillName);
}

/* ================= 技能正文（自研内容） ================= */

export const LIFE_WEATHER_MD = `---
name: life-weather
description: 查天气预报与实况：某地现在的气温、降雨、风力与未来七天预报，要不要带伞、穿多穿少由这份数据说话。Weather forecast and current conditions for a place: temperature, rain, wind, and the week ahead.
triggers:
  - 今天天气
  - 天气预报
  - 明天下雨吗
  - weather forecast
  - will it rain
allowed-tools: [web_fetch]
network: web_fetch only to api.open-meteo.com and geocoding-api.open-meteo.com (life-pack registered sources)
files: none
source: life-pack
---

## When to use

用户问某个地点现在或未来几天的天气时用：气温、会不会下雨、风大不大、要不要带伞、穿什么合适。先有地点才查；用户没说地点时先问清是哪座城市，不许猜。

## Steps

1. Go to https://geocoding-api.open-meteo.com/v1/search?name=Shanghai&count=1&language=zh&format=json (把 name 换成用户问的地点并做 URL 编码；示例为上海)
2. Scroll to the first entry of results and note its latitude, longitude and timezone
3. Go to https://api.open-meteo.com/v1/forecast?latitude=31.2304&longitude=121.4737&current=temperature_2m,weather_code,precipitation&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7 (经纬度换成第 2 步读到的值)
4. Scroll through the returned data and compose the answer from the current and daily fields only

## Checkpoints

- 每问最多调用 3 次（地理编码 1 次＋预报 1 次＋至多 1 次补充），同一地点同一轮不重复查。
- 回答只许引用接口返回的数值：气温、降雨概率、风速都照原文读，查不到的字段就说没有，不许凭常识补数。
- 回答末尾注明数据来源与查询时点，格式：「数据来源：Open-Meteo（CC BY 4.0），查询于 <时点>」。
- 接口报错或超限（429）时如实告诉用户暂时查不到，不许拿旧数据或猜测顶替。

## When to ask a human first

- 用户问的地点有多个同名候选（国内与国外、省内多市）且选错会给出完全不同的天气时，先问清是哪一个再查。
- 用户要的不是天气数据而是出行决策（改签、取消活动）时，先给数据，再把决定留给用户。
`;

export const LIFE_FLIGHTS_MD = `---
name: life-flights
description: 航班实时位置：某架航班在不在空中、飞到哪片空域、高度速度多少。只查实时状态，不含时刻表与延误预报。Live flight status and airborne position by callsign or area: altitude, speed, whether it is in the air now.
triggers:
  - 航班实时
  - 在空中吗
  - 航班位置
  - flight status
  - track a flight
allowed-tools: [web_fetch]
network: web_fetch only to opensky-network.org (life-pack registered source)
files: none
source: life-pack
---

## When to use

用户问某架航班此刻的实时状态时用：起飞了没有、飞到哪片空域、高度与速度。本技能只给实时状态向量，**不给时刻表、计划起降时间与延误预报**——用户问这类问题时先明说边界，再给能查到的实时部分。

## Steps

1. Go to https://opensky-network.org/api/states/all?lamin=30.0&lomin=120.5&lamax=32.5&lomax=123.0 (示例为上海周边空域；把包围盒换成用户所问机场/城市周边，经纬度边长各不超 5 度)
2. Scroll through the states list and match the callsign field (index 1 of each state vector) against the flight the user asked about
3. Scroll to the matched vector and read its longitude, latitude, altitude and velocity fields (indexes 5, 6, 7 and 9)

## Checkpoints

- 每问最多调用 2 次、包围盒不超 25 平方度（匿名额度全机共享：400 credits/日，1 credit/次），不许轮询刷新。
- 呼号匹配不上一律说「当前空域内没找到这架航班」，可能原因如实列（未起飞、已落地、超出所查空域、接收覆盖不足），不许编造位置。
- 回答注明数据时点（状态向量自带 time_position）与来源 OpenSky Network；匿名数据只有最新一刻，历史轨迹问到时明说查不了。
- 航班号与呼号不是一回事：民航航班号（如 CA183）与空中呼号通常同形但不保证，匹配时把呼号原文亮给用户核对。

## When to ask a human first

- 用户没给航班号、只给了出发到达城市时，先问清航班号或改为查该空域全部航班并明示成色，不许替他选一架。
- 用户拿实时状态做接机、改签等决定时，先给数据与时点，再把决定留给用户。
`;

export const LIFE_EXPRESS_MD = `---
name: life-express
description: 快递包裹查询指引：按单号判断是哪家承运商、走其官方查询页看物流进度，取不到时给官方入口。Courier parcel guidance: identify the carrier from a tracking number and check its official tracking page.
triggers:
  - 查快递
  - 快递到哪了
  - 包裹到哪了
  - 单号查询
  - track my parcel
  - courier tracking
allowed-tools: [web_fetch]
network: web_fetch only to the registered carrier sites www.sf-express.com, www.zto.com, www.yto.net.cn, www.jd.com and www.ems.com.cn (life-pack registered sources)
files: none
source: life-pack
---

## When to use

用户给快递单号问进度时用。本件是**指引型**技能：先按单号与下单回执判断承运商，再去该承运商官网查；聚合接口需要企业凭据、本包未接，所以取不到状态时给官方入口与判断依据，不编造物流节点。

## Steps

1. Go to https://www.zto.com
   （示例为中通官网；换承运商时按 Checkpoints 的官网表换域名，路径不变）
2. Click the tracking entry on the homepage (官网首页的运单查询/查件入口)
3. Type the tracking number the user gave into the tracking box (只填用户给的单号原文，不改一位)
4. Scroll through the tracking result and read the latest status line with its time

## Checkpoints

- 承运商官网表（只许用这五个，登记表外一律不用）：顺丰 www.sf-express.com／中通 www.zto.com／圆通 www.yto.net.cn／京东物流 www.jd.com／邮政 EMS www.ems.com.cn。
- 每问只查 1 个单号、最多获取 2 次页面，禁止轮询刷新与批量单号。
- 单号只许发往其归属承运商的官方站，不许发往任何聚合查询站或搜索引擎。
- 官网多为动态页面：取不到状态时如实降级——给出承运商判断依据、官方查询链接与客服电话口径（官网公示），并明说「这次没能直接读到状态」，不许编造已揽收/派送中/已签收等节点。
- 承运商判断依据要亮明（单号前缀如 SF 多为顺丰、回执平台、用户自述）；三者冲突或判断不了时先问用户，不许蒙一家去查。

## When to ask a human first

- 单号归属判断不了、或用户自己也说不清是哪家时，先问用户下单平台或寄件回执，不许逐家官网挨个试（每家都试等于把单号发给所有承运商）。
- 用户问的是改地址、拦截、索赔等要动订单的事：本技能只查不动，给官方客服路径，不许承诺代办。
`;

export const LIFE_PLACES_MD = `---
name: life-places
description: 地点与坐标互查：地名或地址查经纬度、经纬度反查地址、某地附近有什么的地理编码。Geocoding: look up coordinates for a place or address, and the address behind coordinates.
triggers:
  - 经纬度
  - 地址查坐标
  - 坐标查地址
  - 附近有什么
  - geocode
  - where is
allowed-tools: [web_fetch]
network: web_fetch only to nominatim.openstreetmap.org (life-pack registered source)
files: none
source: life-pack
---

## When to use

用户要把地名/地址与经纬度互相换算时用，或问某地附近有什么（只到地理编码层：给候选地点与坐标，不做路线规划与营业信息核实）。地点说不清（同名、缺城市）时先问清再查。

## Steps

1. Go to https://nominatim.openstreetmap.org/search?q=Shanghai%20Tower&format=jsonv2&limit=3 (把 q 换成用户问的地点并做 URL 编码；示例为上海中心大厦)
2. Scroll to the results and note each candidate's lat, lon and display_name fields
3. Go to https://nominatim.openstreetmap.org/reverse?lat=31.2397&lon=121.4998&format=jsonv2 (仅当用户给坐标查地址时走这步，经纬度换成用户给的值；与第 1 步二选一，不连发)

## Checkpoints

- 每问最多调用 2 次且串行执行（OSMF 政策：全应用每秒至多 1 次、禁止批量），同一地点同一轮复用首次结果不重查。
- 候选有多个时逐个亮明 display_name 让用户认，不许替用户挑一个当答案；坐标精度照原文给，不许补小数位装精确。
- 回答带署名行：「© OpenStreetMap contributors」，并注明坐标来自地理编码结果、不是实测定位。
- 查不到就说查不到并给出用户可自查的官方地图入口，不许凭记忆写坐标——记忆里的坐标一律不可信。

## When to ask a human first

- 用户给的地址涉及私人住址且要发往外部服务查询时，先确认这是他本人要查的地址再发。
- 同名候选跨城跨国、选错会差很远时，先让用户确认是哪一个再继续。
`;

/* ================= 评测集（R-LIFE-6：正负各半、负例以兄弟件问法为 near-miss） ================= */

export interface LifePackSkill {
  name: string;
  content: string;
  evalQueries: EvalQuery[];
}

const GENERIC_NEGATIVES: EvalQuery[] = [
  { query: "帮我写一封请假邮件给主管", shouldTrigger: false },
  { query: "把这段话翻译成英文", shouldTrigger: false },
];

export const LIFE_PACK_SKILLS: readonly LifePackSkill[] = [
  {
    name: "life-weather",
    content: LIFE_WEATHER_MD,
    evalQueries: [
      { query: "今天天气怎么样，上海现在多少度", shouldTrigger: true },
      { query: "明天下雨吗？出门要带伞吗", shouldTrigger: true },
      { query: "查一下北京这周的天气预报", shouldTrigger: true },
      { query: "What is the weather forecast for Tokyo tomorrow?", shouldTrigger: true },
      { query: "广州今天天气热不热", shouldTrigger: true },
      { query: "航班 CA183 现在飞到哪了", shouldTrigger: false },
      { query: "我的包裹到哪了，单号 JT2024567890", shouldTrigger: false },
      { query: "上海中心大厦的经纬度是多少", shouldTrigger: false },
      ...GENERIC_NEGATIVES,
    ],
  },
  {
    name: "life-flights",
    content: LIFE_FLIGHTS_MD,
    evalQueries: [
      { query: "航班 CA183 现在飞到哪了", shouldTrigger: true },
      { query: "帮我看看 MU5101 在空中吗", shouldTrigger: true },
      { query: "上海上空现在有哪些航班", shouldTrigger: true },
      { query: "What is the flight status of BA117?", shouldTrigger: true },
      { query: "track a flight for me: DL402", shouldTrigger: true },
      { query: "广州今天天气热不热", shouldTrigger: false },
      { query: "查快递，单号 773012345678", shouldTrigger: false },
      { query: "西湖附近有什么好玩的", shouldTrigger: false },
      ...GENERIC_NEGATIVES,
    ],
  },
  {
    name: "life-express",
    content: LIFE_EXPRESS_MD,
    evalQueries: [
      { query: "查快递，单号 773012345678", shouldTrigger: true },
      { query: "我的包裹到哪了，单号 JT2024567890", shouldTrigger: true },
      { query: "这个单号是哪家快递的：SF123456789", shouldTrigger: true },
      { query: "track my parcel YT8899776655 please", shouldTrigger: true },
      { query: "快递到哪了，昨天发的那个", shouldTrigger: true },
      { query: "明天下雨吗？出门要带伞吗", shouldTrigger: false },
      { query: "帮我看看 MU5101 在空中吗", shouldTrigger: false },
      { query: "帮我查一下这个坐标的地址：31.23, 121.47", shouldTrigger: false },
      ...GENERIC_NEGATIVES,
    ],
  },
  {
    name: "life-places",
    content: LIFE_PLACES_MD,
    evalQueries: [
      { query: "上海中心大厦的经纬度是多少", shouldTrigger: true },
      { query: "帮我查一下这个坐标的地址：31.23, 121.47", shouldTrigger: true },
      { query: "西湖附近有什么好玩的", shouldTrigger: true },
      { query: "geocode this address: 1 Infinite Loop", shouldTrigger: true },
      { query: "where is the nearest pharmacy to Xujiahui?", shouldTrigger: true },
      { query: "今天天气怎么样，上海现在多少度", shouldTrigger: false },
      { query: "航班 CA183 现在飞到哪了", shouldTrigger: false },
      { query: "快递到哪了，昨天发的那个", shouldTrigger: false },
      ...GENERIC_NEGATIVES,
    ],
  },
];

/** 评测集的随附文件形状（faces trigger-eval 既有取用路径认 eval_queries.json）。 */
export function lifePackEvalFile(skill: LifePackSkill): { name: string; content: string } {
  return evalQueriesFile(skill.evalQueries); /* D171 */
}

/**
 * 播种生活服务技能包：四件一律 draft 入册、随附评测集、不预指派
 * （R-LIFE-5）。幂等纪律与 seedBundledSkills 同：同名已存在则跳
 * 过，绝不覆盖用户改过的版本。
 */
export function seedLifePackSkills(
  store: SkillStore,
  options: { ownerId?: string; now?: number } = {},
): SkillRecord[] {
  const ownerId = options.ownerId ?? "botwork";
  const seeded: SkillRecord[] = [];
  for (const skill of LIFE_PACK_SKILLS) {
    const existing =
      store.list({ ownerId }).find((record) => record.name === skill.name) ??
      store.list().find((record) => record.name === skill.name);
    if (existing) {
      seeded.push(existing);
      continue;
    }
    const record = store.importSkill({
      ownerId,
      content: skill.content,
      sourceType: "life-pack",
      sourceDetail: "ships with BotWork life-service pack (W2-23)",
      status: "draft",
      files: [lifePackEvalFile(skill)],
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    seeded.push(record);
  }
  return seeded;
}
