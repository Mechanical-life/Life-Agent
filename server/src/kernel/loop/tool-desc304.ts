import { DEFAULT_REMINDER_REPEAT307, DEFAULT_TIME_ZONE307 } from "../../tools/defaults307.js"; /* loop307 P1-10 */
// loop304 human-fit P1-6: 工具描述三件套（先核心 30 工具）+
// schema examples/default 机器可读化。审计实测（human-fit
// REPORT §1）：描述抽样带示例 3/102、含中文 2/102，schema
// examples/default 0 处——弱模型只能靠散文猜触发条件与参数
// 形状。本叶是中央叠加层：agent-loop 两处模型面投影
// （toolDefs / projectedDefs）对核心 30 工具追加三件套后缀
// （触发原话中英 / 何时用何时不用 / 默认补齐），并给参数
// schema 注入根级 examples（完整调用骨架，照抄改值即可）与
// 逐参数 examples/default 注解字段。
//
// 为什么叠加层而非逐文件改描述：核心 30 的定义散在 15+
// 文件，其中半数不在 loop stage 子集树内，拿旧副本覆写有
// 基线漂移回归风险；叠加层单点生效、字节可控、长尾扩展
// 只加行。注册表存储的 def 不变（catalog/工具中心面不经
// 此层，见 CAP304 已知边界）；投影时克隆 parameters 路径，
// 永不回写注册表对象。
//
// 语义不变纪律：只加注解（examples/default 校验器忽略，见
// tools/validate.ts 子集关键字），不加/删 properties、不改
// required/type/enum——未知字段拒绝口径逐字不变。default
// 只写执行器真实缺省（逐条对 prop 描述核过），examples 只
// 写过原校验的合法值（unit304 逐条 validateArgs 核）。
// 字节纪律：每工具增长封顶（unit 核），deferred 八件不跨
// 弱模型 2KB 预载单件上限；generate_image 基线 2004B 贴
// 上限，改用等义压缩重写（后端顺序/失败明示/不索 key/
// AI 生成声明全保留）净增长为负。

export interface ToolDesc304Row {
  /** 追加到原描述尾的三件套后缀（以空格开头）。 */
  suffix?: string;
  /** 等义压缩重写（仅基线贴预载上限的工具；与 suffix 互斥）。 */
  replaceDescription?: string;
  /** 根级 examples：完整调用骨架（合法参数对象）。 */
  exampleArgs: Record<string, unknown>;
  /** 逐参数注解：只落在 schema 已声明的 property 上。 */
  props?: Readonly<Record<string, {
    examples?: readonly unknown[];
    default?: unknown;
  }>>;
}

/** 核心 30 = 生产 core 集 22（server-main toolSearch.coreTools）
 *  + 意图预载高频 deferred 8。顺序即 core 集原序 + deferred。 */
export const TOOL_DESC304_CORE30: readonly string[] = [
  "web_search", "web_fetch", "shop_products", "trend_hot",
  "update_tasks", "present_card", "ask_choice", "ask_user",
  "create_document", "device_intent", "reminder_create",
  "skill_load", "browser_navigate", "browser_observe",
  "browser_act", "browser_extract", "browser_screenshot",
  "browser_login", "browser_close", "browser_takeover",
  "ext_app_catalog", "ext_app_action",
  "note_create", "todo_create", "memory_recall",
  "generate_image", "weather", "file_read", "analyze_data",
  "kb_search",
];

export const TOOL_DESC304: Readonly<Record<string, ToolDesc304Row>> = {
  web_search: {
    suffix: " Use when user says \"查一下最新…\" / \"search for…\". Not for: known URL (web_fetch), hot lists (trend_hot). Defaults: limit=8.",
    exampleArgs: { query: "Node.js 24 release notes" },
    props: { limit: { default: 8 } },
  },
  web_fetch: {
    suffix: " Use when user pastes a link \"看看这个链接\" / \"read this page\". Not for: search without URL (web_search), clicking/login (browser_navigate). Defaults: save=false.",
    exampleArgs: { url: "https://example.com/article" },
    props: { save: { default: false } },
  },
  shop_products: {
    suffix: " Use when user says \"商店里有什么\" / \"buy in the store\". Not for: web shopping advice (web_search). Defaults: no query=browse, limit=5, page=1.",
    exampleArgs: { query: "耳机" },
    props: { limit: { default: 5 }, page: { default: 1 } },
  },
  trend_hot: {
    suffix: " Use when user asks \"现在什么火/热搜\" / \"what's trending\". Not for: one topic's news (web_search). Defaults: omit source=all, omit query=full list.",
    exampleArgs: { source: "weibo" },
    props: { source: { examples: ["weibo", "x", "hn"] } },
  },
  update_tasks: {
    suffix: " Use when: multi-step work needs a plan (\"先列个计划\"). Not for: user to-do list (todo_create). Defaults: op=set replaces list.",
    exampleArgs: { tasks: ["查资料", "写初稿"] },
    props: { op: { default: "set", examples: ["set", "add", "complete"] } },
  },
  present_card: {
    suffix: " Use when user asks \"画个柱状图\" / \"show as a chart\". Not for: picture generation (generate_image), document file (create_document). Defaults: title optional.",
    exampleArgs: { title: "月开支", blocks: [{ t: "text", md: "合计 3200 元" }] },
  },
  ask_choice: {
    suffix: " Use when you must ask \"选哪个\" (2-6 options, never a numbered text list). Not for: open-ended questions (ask_user free). Defaults: timeoutMinutes=30.",
    exampleArgs: { question: "用哪个方案？", options: ["方案A", "方案B"] },
    props: { timeoutMinutes: { default: 30 } },
  },
  ask_user: {
    suffix: " Use when user must answer structured questions (\"问我几个问题再开始\"). Not for: one simple pick (ask_choice). Defaults: allowOther=true, timeoutMinutes=30.",
    exampleArgs: { questions: [{ question: "预算？", options: ["100内", "500内"] }] },
    props: { allowOther: { default: true }, timeoutMinutes: { default: 30 } },
  },
  create_document: {
    suffix: " Use when user says \"帮我弄个表/做个PPT\" / \"make a spreadsheet\". Not for: chart card (present_card), analyzing a file (analyze_data). Defaults: xlsx=tables, docx=prose.",
    exampleArgs: { title: "开支", format: "xlsx", blocks: [{ type: "table", columns: ["项目", "金额"], rows: [["房租", 3000]] }] },
  },
  device_intent: {
    suffix: " Use when user says \"定个闹钟/打电话给…\" — device acts after their tap. Not for: in-app reminder (reminder_create). Defaults: none; summary in user's language.",
    exampleArgs: { kind: "set_alarm", summary: "明天7:00闹钟", payload: { hour: 7, minute: 0 } },
    props: { kind: { examples: ["set_alarm", "dial", "maps"] } },
  },
  reminder_create: {
    suffix: " Use when user says \"别忘了明天交房租\" / \"remind me…\". Not for: to-do (todo_create), device alarm (device_intent). Defaults: timeZone=Asia/Shanghai, repeat=none; \"in 10 min\"→inMinutes.",
    exampleArgs: { title: "交房租", dueAt: "2026-12-30T09:00:00" },
    props: {
      timeZone: { default: DEFAULT_TIME_ZONE307 },
      repeat: { default: DEFAULT_REMINDER_REPEAT307 },
    },
  },
  skill_load: {
    suffix: " Use when: a catalogue skill matches (\"用那个技能\"). Not for: inventing procedures, unlisted names. Defaults: none; exact catalogue name.",
    exampleArgs: { name: "<catalogue skill name>" },
  },
  browser_navigate: {
    suffix: " Use when user says \"打开这个网站帮我…\" (clicks/login/rendered page). Not for: reading a public page (web_fetch). Defaults: none; observe next.",
    exampleArgs: { url: "https://example.com" },
    props: { url: { examples: ["https://example.com"] } },
  },
  browser_observe: {
    suffix: " Use when: after navigate/act, to see elements+refs (\"看看页面上有什么\"). Not for: article text (browser_extract). Defaults: no arguments.",
    exampleArgs: {},
  },
  browser_act: {
    suffix: " Use when: clicking/typing in the open page (\"点登录/填进去\") by ref. Not for: opening a page (browser_navigate). Defaults: sensitive=false (true=payment-like).",
    exampleArgs: { kind: "click", ref: "e1" },
    props: { kind: { examples: ["click", "type", "select", "press", "scroll"] } },
  },
  browser_extract: {
    suffix: " Use when: pulling text/links from the open page (\"把这页内容拿出来\"). Not for: clickable refs (browser_observe). Defaults: no arguments.",
    exampleArgs: {},
  },
  browser_screenshot: {
    suffix: " Use when user asks \"截图给我看\" of the open page. Not for: generating or editing images. Defaults: no arguments.",
    exampleArgs: {},
  },
  browser_login: {
    suffix: " Use when: filling login from vault on this task's page (\"帮我登录\"). Not for: asking user to paste passwords. Defaults: none; domain must match.",
    exampleArgs: { credentialRef: "<vault credential name>" },
  },
  browser_close: {
    suffix: " Use when the browsing task is done (\"关掉浏览器\", or task finished). Not for: pausing mid-task. Defaults: no arguments.",
    exampleArgs: {},
  },
  browser_takeover: {
    suffix: " Use when only user can proceed (captcha/payment/\"你来操作一下\"). Not for: clicks you can do (browser_act). Defaults: none; plain-words reason.",
    exampleArgs: { reason: "需要你完成验证码" },
  },
  ext_app_catalog: {
    suffix: " Use when user asks \"能用微信吗\" / which external apps exist. Not for: acting in an app (ext_app_action). Defaults: no arguments.",
    exampleArgs: {},
  },
  ext_app_action: {
    suffix: " Use when user says \"用微信发给…/装个Telegram\" (approval card first). Not for: availability check (ext_app_catalog). Defaults: kind=draft when unsure.",
    exampleArgs: { appId: "wechat", kind: "draft", text: "你好" },
    props: { kind: { examples: ["draft", "send", "post", "install"] } },
  },
  note_create: {
    suffix: " Use when user says \"记一下/记下来\" (memo). Not for: reminder (reminder_create), memory (memory_note_add), to-do (todo_create). Defaults: title/tags optional.",
    exampleArgs: { body: "牛奶、鸡蛋、面包" },
  },
  todo_create: {
    suffix: " Use when user says \"列个清单/要做的事\" (optional due). Not for: memo (note_create), firing reminder (reminder_create). Defaults: timeZone=Asia/Shanghai.",
    exampleArgs: { title: "买菜", dueAt: "2026-12-30T18:00:00" },
    props: { timeZone: { default: DEFAULT_TIME_ZONE307 } },
  },
  memory_recall: {
    suffix: " Use when user asks \"你还记得…吗/上次说的\". Not for: notes (note_search), knowledge base (kb_search). Defaults: none; user's own words as query.",
    exampleArgs: { query: "用户上次说的地址" },
  },
  generate_image: {
    replaceDescription:
      "Generate an image from a text prompt. Use when user says \"画一个…/来张图\" / \"draw…\". Not for: editing an existing image (edit_image), charts (present_card). Defaults: n=1 (1-4), size optional WxH. Backend: the user's own image endpoint (Settings) else a deployment endpoint; none configured fails image-backend-unconfigured — say so, never pretend, never ask for a key in chat. Saved under images/; results are AI-generated, say so.",
    exampleArgs: { prompt: "一只戴帽子的猫，水彩风" },
    props: {
      n: { default: 1 },
      size: { examples: ["1024x1024", "1024x1536"] },
    },
  },
  weather: {
    suffix: " Use when user asks \"明天带伞吗/冷不冷\" / \"will it rain\". Not for: web news (web_search). Defaults: days=3, units=celsius, airQuality=true; place name enough.",
    exampleArgs: { place: "上海", days: 3 },
    props: {
      days: { default: 3 },
      units: { default: "celsius" },
      airQuality: { default: true },
    },
  },
  file_read: {
    suffix: " Use when user says \"看看这个文件\" (workspace). Not for: web pages (web_fetch), many-file search (search_files). Defaults: first 100 lines.",
    exampleArgs: { path: "notes/todo.md" },
    props: { maxLines: { default: 100 } },
  },
  analyze_data: {
    suffix: " Use when user gives a table file \"分析一下这个表\". Not for: creating tables (create_document), chart only (present_card). Defaults: no args=profile all columns.",
    exampleArgs: { path: "data/expenses.csv" },
    props: { sortDir: { examples: ["asc", "desc"] } },
  },
  kb_search: {
    suffix: " Use when user asks from own documents \"知识库里查一下\". Not for: web (web_search), memory (memory_recall). Defaults: omit collection=all.",
    exampleArgs: { query: "报销流程" },
  },
};

/** 模型面投影的最小结构（UnifiedToolDef 子集）。 */
export interface ToolDef304 {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

function isRecord304(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * 对核心 30 工具的模型面投影做三件套叠加；非核心工具原样
 * 返回同一对象。幂等：已叠加的投影再过一遍不变（两处投影
 * 点与重组装路径防重复追加）。parameters 只克隆被注解的
 * 路径，注册表存储对象永不被改。
 */
export function augmentToolDef304<T extends ToolDef304>(def: T): T {
  const row = TOOL_DESC304[def.name];
  if (!row) return def;
  let description = def.description;
  if (row.replaceDescription !== undefined) {
    description = row.replaceDescription;
  } else if (row.suffix !== undefined && !description.endsWith(row.suffix)) {
    description = description + row.suffix;
  }
  const params = def.parameters;
  const already = Array.isArray(params.examples)
    && description === def.description;
  if (already) return def;
  const nextParams: Record<string, unknown> = { ...params };
  if (!Array.isArray(nextParams.examples)) {
    nextParams.examples = [row.exampleArgs];
  }
  if (row.props && isRecord304(params.properties)) {
    const props: Record<string, unknown> = { ...params.properties };
    let touched = false;
    for (const [key, ann] of Object.entries(row.props)) {
      const sub = props[key];
      // 只注解已声明 property：新增 property 会放行此前被拒的
      // 字段，属校验语义变更，禁止。
      if (!isRecord304(sub)) continue;
      const nextSub: Record<string, unknown> = { ...sub };
      if (ann.examples !== undefined && nextSub.examples === undefined) {
        nextSub.examples = [...ann.examples];
      }
      if ("default" in ann && nextSub.default === undefined) {
        nextSub.default = ann.default;
      }
      props[key] = nextSub;
      touched = true;
    }
    if (touched) nextParams.properties = props;
  }
  return { ...def, description, parameters: nextParams };
}
