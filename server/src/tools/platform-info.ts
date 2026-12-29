// 平台新功能信息工具（2026-12-12）：把 2026-12-11/12 上线的新功能
// 做成模型可按主题调用的只读查询——事实段（platform-facts）负责
// 让模型「知道有这些功能」，本工具负责在用户问到具体入口/链接/
// 限制时给出准确细节，避免模型凭记忆编造。Life 最新版动态读
// 同机 app-version.json（发版流程本来就更新它），读不到才回退静态
// 文案；Life Explore 最新版动态 fetch 韩国托管 version.json
// （2 秒超时、缓存 5 分钟、失败回退静态）；除此之外不联网、
// 不读用户数据、不碰任何凭据；内置代理已上线，只报入口与限制，
// 不经手凭据。2026-12-12 晚更新：Life 2.0 原生登录/会话/聊天/
// 底部导航/网页版兜底（最新版仍动态读 app-version.json，静态文案
// 不写死 APK 链接、绝不指向 Telegram）；Life Explore 双版本
// （轻量版 WebView + 双引擎版 GeckoView），geckoApkUrl 随
// version.json 动态解析并校验；必应国内版/海外版双版。文案与
// platform-facts 的新功能段同源维护，改一处改两处。
import { readFileSync } from "node:fs";
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolExecutor } from "./types.js";

export const PLATFORM_FEATURE_TOPICS = [
  "overview",
  "mlf_ai",
  "in_chat_browser",
  "life_browser",
  "store_guest",
  "login_cloudflare",
  "camera_screen",
  "framework_browser",
  "ssh",
  "proxy_status",
  "composer_ui",
  "cloud_space",
  "store_web",
  "trust_center",
  "durable_mcp_skills",
  "resident_knowledge_flows",
  "telegram_enterprise_device",
  "workspace_spaces",
  "skills_sandbox",
  "file_download_links",
  "external_apps",
  "downloads",
  "pc_desktop",
  "media_links",
  "async_tools",
  "agent_packages",
  "governance_data",
  "byok_models",
  "thinking_html_preview",
  "four_surfaces",
  "quick_login",
  "bw_groups",
] as const;

export type PlatformFeatureTopic = (typeof PLATFORM_FEATURE_TOPICS)[number];
/* loop83: freeze the topic list — push() used to add a bogus topic at
   runtime and INFO[topic] then read undefined into the model text. */
Object.freeze(PLATFORM_FEATURE_TOPICS);

/* loop83: version payloads are only trusted when the version string is
   short, the code is a sane integer, and the download URL carries the
   SAME version (a mismatched BotWork-9.9.9.apk beside versionName
   2.0.27 used to be handed to the model as the latest build). */
function validVersionName83(v: unknown): v is string {
  return typeof v === "string" && v.length <= 20 && /^[0-9]{1,6}(\.[0-9]{1,6}){1,3}$/.test(v);
}
function validVersionCode83(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 10_000_000;
}

// Life 最新版动态来源：同机 botswork-sites 的 app-version.json 是
// 发版流程的权威文件（每次发 APK 都更新它），工具每次调用现读，
// 模型自动知道最新版，不用改代码/重启。只接受 example.com 的
// BotWork-*.apk 直达链接，校验不过或读不到就回退静态文案，绝不
// 把文件里任意内容透传给模型。不读用户数据、不碰凭据。
export interface MlfAiLatestVersion {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  source: "app-version.json" | "fallback";
}

const MLF_AI_FALLBACK: MlfAiLatestVersion = Object.freeze({
  versionName: "1.0.14",
  versionCode: 15,
  apkUrl: "https://example.com/BotWork-1.0.14.apk",
  source: "fallback",
});

export function readMlfAiLatestVersion(
  path: string = process.env.BOTWORK_APP_VERSION_PATH ||
    "/path/to/configured-file",
): MlfAiLatestVersion {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const versionName = raw.versionName;
    const versionCode = raw.versionCode;
    const apkUrl = raw.apkUrl;
    if (
      !validVersionName83(versionName) ||
      !validVersionCode83(versionCode) ||
      apkUrl !== `https://example.com/BotWork-${versionName}.apk`
    ) {
      return { ...MLF_AI_FALLBACK };
    }
    return { versionName, versionCode, apkUrl, source: "app-version.json" };
  } catch {
    return { ...MLF_AI_FALLBACK };
  }
}

function mlfAiLatestLine(path?: string): string {
  const v = readMlfAiLatestVersion(path);
  const how = v.source === "app-version.json" ? "实时读取 app-version.json" : "静态回退文案";
  return `Life 最新版（${how}）：${v.versionName}（versionCode ${v.versionCode}），APK 直达下载 ${v.apkUrl} 。回答最新版或下载地址时以这一行为准，不要用记忆里的旧版本号或旧链接。`;
}

export interface LifeLatestVersion {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  geckoApkUrl?: string;
  source: "version.json" | "fallback";
}

// 静态回退与 2026-12-12 晚韩国托管 version.json 实读一致（2.0.0
// 双版本）；动态读取成功时以 version.json 为准，回退只兜底。
const LIFE_FALLBACK: LifeLatestVersion = Object.freeze({
  versionName: "2.0.0",
  versionCode: 12,
  apkUrl: "https://kr.example.com/life-browser/LifeBrowser-2.0.0.apk",
  geckoApkUrl: "https://kr.example.com/life-browser/LifeBrowser-2.0.0-gecko.apk",
  source: "fallback",
});

// 双引擎版直达链接只接受韩国托管 LifeExplore/Lifer/LifeBrowser-*.apk（改名三代），校验不过就
// 丢弃该字段（轻量版照常返回），绝不把任意链接透传给模型。
const LIFE_GECKO_APK_RE =
  /^https:\/\/kr\.botswork\.me\/life-browser\/(?:LifeExplore|Lifer|LifeBrowser)-[A-Za-z0-9._-]+\.apk$/;

export function parseLifeLatestVersion(raw: unknown): LifeLatestVersion {
  if (!raw || typeof raw !== "object") return { ...LIFE_FALLBACK };
  const r = raw as Record<string, unknown>;
  if (
    !validVersionName83(r.versionName) ||
    !validVersionCode83(r.versionCode) ||
    typeof r.apkUrl !== "string" ||
    !new RegExp(`^https://kr\\.botswork\\.me/life-browser/(?:LifeExplore|Lifer|LifeBrowser)-${r.versionName.replace(/\\./g, "\\.")}\\.apk$`).test(r.apkUrl)
  ) {
    return { ...LIFE_FALLBACK };
  }
  const geckoApkUrl =
    typeof r.geckoApkUrl === "string" &&
    LIFE_GECKO_APK_RE.test(r.geckoApkUrl) &&
    (r.geckoApkUrl.includes(`-${r.versionName}-gecko.apk`) || r.geckoApkUrl.includes(`-${r.versionName}.apk`))
      ? r.geckoApkUrl
      : undefined;
  return {
    versionName: r.versionName,
    versionCode: r.versionCode,
    apkUrl: r.apkUrl,
    ...(geckoApkUrl ? { geckoApkUrl } : {}),
    source: "version.json",
  };
}

let lifeCache: { at: number; url: string; v: LifeLatestVersion } | null = null;

export async function fetchLifeLatestVersion(
  fetchFn: typeof fetch = fetch,
  url: string = process.env.BOTWORK_LIFE_VERSION_URL ||
    "https://kr.example.com/life-browser/version.json",
): Promise<LifeLatestVersion> {
  /* loop83: cache is keyed by URL and only successes are cached — a
     transient failure used to pin the stale fallback for 5 minutes and
     a different URL was ignored entirely. Return copies. */
  if (lifeCache && lifeCache.url === url && Date.now() - lifeCache.at < 5 * 60 * 1000) return { ...lifeCache.v };
  let v: LifeLatestVersion = { ...LIFE_FALLBACK };
  try {
    if (typeof fetchFn !== "function") throw new Error("no fetch");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);
    try {
      const res = await fetchFn(url, { signal: ctrl.signal, redirect: "error" });
      if (res && res.ok) v = parseLifeLatestVersion(await res.json());
    } finally {
      clearTimeout(timer);
    }
  } catch {
    v = { ...LIFE_FALLBACK };
  }
  if (v.source === "version.json") lifeCache = { at: Date.now(), url, v };
  return { ...v };
}

function lifeLatestLine(v: LifeLatestVersion): string {
  const how = v.source === "version.json" ? "实时读取 version.json" : "静态回退文案";
  const gecko = v.geckoApkUrl
    ? `双引擎版（约 106MB，GeckoView 内核）APK 直达下载 ${v.geckoApkUrl} 。`
    : "双引擎版（约 106MB，GeckoView 内核）到下载页选。";
  return `Life Explore 最新版（${how}）：${v.versionName}（versionCode ${v.versionCode}），轻量版（约 12MB，系统 WebView 内核）APK 直达下载 ${v.apkUrl} ；${gecko}下载页 https://kr.example.com/life-browser/ 。回答最新版或下载地址时以这一行为准，不要用记忆里的旧版本号或旧链接。`;
}


export interface CloudLatestVersion { versionName:string; versionCode:number; apkUrl:string; source:"version.json"|"fallback"; }
const CLOUD_FALLBACK: CloudLatestVersion=Object.freeze({versionName:"1.1.0",versionCode:4,apkUrl:"https://cloud.example.com/cloud/apk",source:"fallback"});
export function parseCloudLatestVersion(raw:unknown):CloudLatestVersion{
 if(!raw||typeof raw!=="object")return {...CLOUD_FALLBACK};
 const r=raw as Record<string,unknown>;
 if(!validVersionName83(r.versionName)||!validVersionCode83(r.versionCode)||r.apkUrl!=="https://cloud.example.com/cloud/apk")return {...CLOUD_FALLBACK};
 return {versionName:r.versionName,versionCode:r.versionCode,apkUrl:r.apkUrl,source:"version.json"};
}
let cloudCache:{at:number;url:string;v:CloudLatestVersion}|null=null;
export async function fetchCloudLatestVersion(fetchFn:typeof fetch=fetch,url:string=process.env.BOTWORK_CLOUD_VERSION_URL||"https://cloud.example.com/cloud/version.json"):Promise<CloudLatestVersion>{
 if(cloudCache&&cloudCache.url===url&&Date.now()-cloudCache.at<5*60*1000)return {...cloudCache.v};
 let v:CloudLatestVersion={...CLOUD_FALLBACK};
 try{if(typeof fetchFn!=="function")throw new Error("no fetch");const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),2000);try{const res=await fetchFn(url,{signal:ctrl.signal,redirect:"error"});if(res&&res.ok)v=parseCloudLatestVersion(await res.json());}finally{clearTimeout(timer);}}catch{v={...CLOUD_FALLBACK};}
 if(v.source==="version.json")cloudCache={at:Date.now(),url,v};return {...v};
}
function cloudLatestLine(v:CloudLatestVersion):string{const how=v.source==="version.json"?"实时读取 version.json":"静态回退文案";return `云空间 Cloud Space 最新版（${how}）：${v.versionName}（versionCode ${v.versionCode}），下载 ${v.apkUrl} 。回答最新版时以这一行为准，不要用记忆里的旧版本号。`;}

export interface DesktopLatestVersion { versionName:string; downloadUrl:string; source:"desktop-version.json"|"fallback"; }
const DESKTOP_FALLBACK: DesktopLatestVersion=Object.freeze({versionName:"1.1.0",downloadUrl:"https://example.com/BotWork-1.1.0-win32-x64.zip",source:"fallback"});
export function readDesktopLatestVersion(path:string=process.env.BOTWORK_DESKTOP_VERSION_PATH||"/path/to/configured-file"):DesktopLatestVersion{
 try{const raw=JSON.parse(readFileSync(path,"utf8")) as Record<string,unknown>;
 if(!validVersionName83(raw.version)||raw.downloadUrl!==`https://example.com/BotWork-${raw.version}-win32-x64.zip`)return {...DESKTOP_FALLBACK};
 return {versionName:raw.version,downloadUrl:raw.downloadUrl,source:"desktop-version.json"};}catch{return {...DESKTOP_FALLBACK};}
}
function desktopLatestLine(path?:string):string{const v=readDesktopLatestVersion(path);const how=v.source==="desktop-version.json"?"实时读取 desktop-version.json":"静态回退文案";return `Windows 桌面版 Bot Work 最新版（${how}）：${v.versionName}，ZIP 下载 ${v.downloadUrl} 。回答最新版时以这一行为准，不要用记忆里的旧版本号。`;}

export const PLATFORM_FEATURE_INFO: Record<PlatformFeatureTopic, string> = {
  overview:
    "Bot Work 客户端与新功能总览：Life 安卓 App 主界面直接复用网站前端（与网页版同一界面，不是原生复刻），原生层负责免验证登录、内置代理、链接内置打开、自动更新与设置检查更新（仅 App 可见）；Life Explore（原 Life Browser/Lifer）双版本（轻量版系统 WebView、双引擎版含 GeckoView 可切内核），原生起始页、常驻书签、登录态保持、现代界面、网站主题色染色、网页深色设置、自动更新与检查更新；云空间 Cloud Space 是真虚拟空间（不需要工作资料），可一键导入已安装含已停用的 GMS 四件套，下载 https://cloud.example.com/cloud/apk 。全部 App 链接默认内置浏览器打开、外部浏览器可选。商店只让登录用户在 App 和网页里进入，公开访问隐藏；商店订单支付：Stars 主行，微信支付/支付宝/银行卡/余额/加密两列小钮（微信支付宝经 Waffo 一次性结账，订阅不支持且已停；Waffo 渠道最低 $1，微信单笔上限 $420）。Telegram 商店机器人 @your_store_bot 不绑定也能用 Stars 购买。侧边栏另有任务动态、审批、记忆、用量明细四个可信度面（详情查 trust_center 主题）。模型只走用户自有 API（BYOK），平台无托管模型/档位/订阅/积分（详情查 byok_models 主题）。对话有思考计时（已处理/共用时/查看过程，步骤与旁白交错）与 HTML 预览卡（预览/代码 tab、复制/下载/全屏、沙箱隔离，详情查 thinking_html_preview）；Telegram 发平台链接直接解析图片/视频不用绑定不用钥匙（非必要不用绑定，快手不支持，详情查 media_links）。最新版本号一律以下方实时最新版行为准。绝不要让用户把账号密码、验证码、代理密码或节点链接粘贴到聊天里。对话页顶部只剩居中头像（无常驻名字/状态/模型胶囊，点开头像看面板；头像下是零填充渐变模糊淡出，内容滚到顶部下会溶化不叠字，左右小圆钮不被挡；旧胶囊/三段悬浮段已退役，不要再这样描述），模型切换点输入框左下厂商 logo 开 RikkaHub 形态面板（搜索、服务商分组折叠、能力标签、收藏置顶、底部服务商 chips 定位，点模型即切换）。侧边栏抽屉顶部「空间」分组有聊天/动态/点子/目标/文件库五项（详情查 four_surfaces 主题）；问热搜/现在什么火必须用热搜工具查真实榜单并带来源与抓取时间回答，绝不凭记忆编。Life 快捷登录三路（网站账号一键授权/邮箱登录链接/Telegram 确认，详情查 quick_login）；BW 群可建群管理解散、外部 Agent 入群 @ 派活（详情查 bw_groups）；上下文长度滑杆到 2M、数字可改更大（详情查 composer_ui）。侧边栏快捷入口与悬浮按钮已移除。项目/团队/产物/设备统一在每户独立工作区「我的空间」，空间可托管带 /s/<slug> 链接的小产品（绝不公开发布；默认只有主人能用，主人打开对团队开放后团队成员才能用，团队外不能用；有配额，详情查 workspace_spaces）；团队邀请须被邀请人同意才加入，非管理员只能申请、管理员批准后仍须被邀请人接受。Telegram 管理全在 @your_bot 机器人内（/tgmanage 等），网页/App 无 Telegram 管理面板，旧群/频道用 /groupadmin、/channeladmin 重新认领。技能一键启用带门禁检查；沙箱是工作区隔离加网络白名单加分级审批、危险动作拒绝，不是容器级隔离（详情查 skills_sandbox）。应用下载页 https://app.example.com （同 https://example.com/apps/）汇总 Life、Life Explore 双版、云空间与 Windows 桌面版，版本实时读各 version.json，macOS/Linux/iOS 敬请期待无假链接（详情查 downloads）。Windows 桌面版有桌面专属布局（常驻侧栏），外部应用图标在 PC 内部空间窗口打开，有原生下载管理与检查更新（详情查 pc_desktop）。外部应用在 Life 自己的独立空间/内置浏览器打开，不关联云空间 App（详情查 external_apps）。文案覆盖全部现有语言，按用户语言回答。以上新版功能不要声称已在用户设备真机验证。",
  mlf_ai:
    "Life（原 MLF-Ai，2026-12-14 改名）是 Bot Work 安卓 App（约 12MB、仅 arm64，包名 me.example.app，可覆盖旧版保留数据）：主界面直接复用网站前端，抽屉、顶栏、输入框与网页版一致，不是原生复刻界面；原生层负责登录（App 登录接口免网页 Cloudflare 验证）、内置代理、链接内置打开、自动更新。设置里有检查更新（仅 App 可见，普通网页设置没有这一行），显示当前版本，启动也会自动检查。流畅度已优化（流式绘制合并、打字防抖、抽屉 GPU 动画、键盘不跳版），但不要声称已在用户设备真机确认。最新版与 APK 直达链接以下方实时最新版行为准，不要凭记忆报旧版本；不要说没有 APK，不要拿 Life Explore 下载页冒充 Life，绝对不要编造去 Telegram 机器人获取 APK。登录只在 App 登录页完成：快捷登录三路（网站账号一键授权/邮箱登录链接/Telegram 确认）加邮箱密码兜底，扫码是帮网站登录的次要入口（详情查 quick_login 主题），绝不要让用户把账号密码或验证码粘贴到聊天里。当前托管最新版以工具动态读取的实时最新版行为准（2026-12-19 托管为 2.0.26，含快捷登录与冷启崩溃热修；不要把这个数字当永久最新版，回答时以下方实时行为准）。内置下载管理器（进度/暂停/继续/失败重试/打开文件，下载失败可找机器人要直链）；麦克风按钮点时先有自己的说明再请求系统录音权限；顶部三段按钮在状态栏安全区下方完整显示，侧边栏可滚动到底；设置当前版本实时读安装包版本。Windows 桌面版仍叫 Bot Work（查 pc_desktop），全部应用在下载页 https://app.example.com 。",
  in_chat_browser:
    "对话内浏览器：在网页或 Life App 的对话里，点输入框旁的「+」，抽屉里有「浏览器」一行，点开就在对话里全屏打开网页，有地址栏、后退/前进/刷新/关闭，关掉回到对话、再打开恢复上次页面。地址栏输网址自动补 https，输文字默认用百度搜索。限制：它用 iframe 嵌入，Google、YouTube、GitHub 等拒绝被嵌入的网站在对话里打不开是对方策略、不是网络问题，面板会提示并提供在 Life Explore 或系统浏览器打开。模型自己不能替用户打开这个面板；用户问时告诉他点「+ → 浏览器」，并可把网址发给他粘贴。不要宣称所有网站都能在对话里打开。",
  life_browser:
    "Life Explore（原 Life Browser/Lifer）独立浏览器，安卓双版本同包名同签名可互相覆盖：轻量版约 12MB 系统 WebView 内核，双引擎版约 106MB 含 GeckoView 可切内核、单页打不开可换内核、真无痕；Gecko 侧无扩展/阅读模式/翻译，改代理需重启 App。原生起始页、常驻书签页、登录态保持、现代界面（浮动地址胶囊、底部工具栏）、网站主题色染色顶栏/底栏、设置网页深色可选跟随系统/浅色/深色/自动反色、自动更新与设置检查更新（按版本下对应包）。内置代理与订阅导入，Clash YAML 不支持。搜索引擎百度默认，必应国内版 cn.bing.com、必应海外版 www.bing.com，另有 Google、DuckDuckGo，后三者在非自由网络下可能打不开。下载页 https://kr.example.com/life-browser/ ，网页版 https://lifebrowser.example.com/（iframe 嵌入，Google/YouTube/GitHub 拒绝嵌入时新标签页兜底）。最新版以下方实时最新版行为准。不要声称自动多引擎搜索已有，不要声称真机已验证。绝不要让用户把账号密码或代理凭据粘贴到聊天里。",
  store_guest:
    "Telegram 商店机器人 @your_store_bot（Ai-Store）不用绑定 Bot Work 账号也能购买：/shop 或 /buy 选商品、确认后在机器人内用 Telegram Stars 付款，交付物直接发到 Telegram；下单时会给一个查询密码，之后用 /lookup 加订单号和查询密码查订单、售后。限制：网页支付（余额/USDT 等）仍需绑定/登录 Bot Work 账号；/orders 订单列表和订单导出仍需绑定，未绑定用户用 /lookup。模型不能替用户下单或付款；查商品用商店目录工具，购买引导用户去 @your_store_bot。",
  login_cloudflare:
    "网页登录 Cloudflare 验证：用普通浏览器打开 example.com 登录页，非中国大陆地区会先过一层 Cloudflare 安全验证（「正在进行安全验证」），中国大陆地区免这一层；登录页里原有的人机验证保留。Life App 原生登录走 App 登录接口、免这一层 CF 验证，直接进（2.0 之前旧版 App 内打开同样免这一层）。API、商店、Telegram/支付回调不受这条规则影响。用户问为什么网页要验证、App 不用，就这样解释；不要让用户绕过验证，不要编造其他验证入口，也绝不要让用户把账号密码或验证码粘贴到聊天里。",
  camera_screen:
    "摄像头/屏幕共享：用户在对话「+」抽屉里共享摄像头或屏幕，且在机器人设置里开启对应授权后，模型才能通过眼睛工具看画面；只共享没开授权、或只开授权没共享，都看不到。用户问「你能看我的摄像头吗」时，先查可用视觉源/授权状态再回答，不要一口否认，也不要假装已经看到。手机 App 里屏幕共享受安卓 WebView 限制，摄像头可以；桌面浏览器屏幕共享可用。点「停止共享」后底部共享状态条应立即消失。",
  framework_browser:
    "框架自带浏览器（模型调用的那个）与对话内浏览器、Life Explore 是三件不同的事：框架浏览器在服务器侧运行，模型可用浏览器工具打开、观察、点击、输入、截图网页，登录/人机验证墙会停下来请用户接手。它已加 Linux UA 等降低机器人误判的措施，但不是隐身，仍可能被网站识别或拦下，不要宣称能绕过验证码或 Cloudflare。用户要在自己手机上看网页，用对话内浏览器或 Life Explore；要模型替他查/操作网页，用框架浏览器。",
  ssh:
    "服务器 SSH 诊断：若本轮工具面里有专用 SSH 诊断工具，它只能连两台运营服务器（主服务器/韩国服务器），只能跑白名单只读诊断命令（磁盘、运行时间、内存、服务列表/状态/日志）和四个点名部署脚本，每次调用都要用户审批，部署脚本不可逆。不能连其他主机、不能开交互 shell、不能传文件或做端口转发，密钥由宿主保管、模型看不到。工具不在本轮工具面时，不要宣称能 SSH；也不要向普通用户主动推销这个运营工具。",
  proxy_status:
    "App 内置代理已上线：Life（约 12MB、仅 arm64）与 Life Explore（轻量版约 12MB、双引擎版约 106MB，代理两内核通用，Gecko 内核改代理后需重启 App 生效）都内置代理，不用一直开全局代理，只走该 App 的流量；下载、外部浏览器打开、App 更新检查不走代理。类型可选 HTTP、SOCKS5、节点链接（vless/ss/trojan/vmess，内置 Xray 内核）和订阅链接（导入后选节点，Clash 格式暂不支持），可保存多个配置，设置页有测试连接，凭据只加密存在用户手机本地。入口：Life 代理入口只在 Life App 内可见（旧版在对话「+」抽屉「浏览器」下面的「代理」一行），普通网页版看不到，不要教网页用户去找；点开进原生代理设置，Life 开代理时 example.com 也走代理（非自由网络下直连可能打不开）。Life Explore 入口在菜单「代理设置」，设置页也有按钮。模型可以教用户打开入口、选类型、填写字段、点测试连接、开关代理，但绝不要让用户把代理密码或节点链接粘贴到聊天里，不要索要或经手任何代理凭据，也不能替用户开启或配置。注意：代理是否能在用户设备上真连通尚未经真机确认，用户确认前不要宣称已在他的手机上可用；让他先关全局代理，再在 App 里点测试连接验证。旧版本（Life 1.0.6 及更早、Life Explore 1.0.3 及更早）没有内置代理，先更新到下方实时最新版；Life 1.0.7 的代理入口有点了没反应的 bug，更新到最新版修复，代理设置能打开不等于节点已连通，真连通仍待用户在自己设备上点测试连接确认。",
  composer_ui:
    "对话页界面（2026-12-13 晚，网页与 Life 同界面，全部现有语言）：顶部只剩居中头像：左侧圆形侧边栏按钮，中间只有头像（无常驻名字/状态/模型胶囊，点开看面板），右侧搜索/设置小圆钮；头像下零填充渐变模糊淡出，内容滚到顶部下溶化不叠字、无实底额头。输入框左下厂商 logo 点开模型面板（连接健康徽标/能调用工具警告/已启用计数/检测时间在同面），logo 外圈用量环+百分比点开快捷用量（总计/输入蓝/输出紫+比例条+完整用量入口）；思考深度刻度图标+档位字，面板在输入框上方弹出，真联动请求；「+」面板有一步工具开关（搜索/读网页/打开网页/运行命令/生成图片/回忆记忆，关了真不调用）。粘贴长文本自动转附件可还原；建议 chips 在消息流内可关闭不遮卡片；错误人话+恢复按钮。文件按类型出卡：HTML 预览/代码、图片预览、zip/tgz/pdf/媒体/未知文件下载卡带进度与重试。回复无平台硬限制（托管已停、自有钥匙付费，默认跟随模型/供应商上限，用户设置真生效；供应商上限如实说）。整体黑白单色克制配色，不要向用户描述成五颜六色。模型切换是 RikkaHub 形态面板：顶部搜索、服务商分组折叠（厂商 logo+模型名+能力标签+收藏心）、底部服务商 chips 横滑定位分组，点模型即切换关闭，当前选中高亮；作用域是小字切换（默认本会话，点一下切全部会话），用量与连接健康在管理 API 面不在快捷面（平台无托管模型/档位/订阅，查 byok_models 主题）。上下文长度在模型设置里可调：滑杆对数刻度到 2M（2,097,152），数字可编辑更大（上限 16M 防呆），留空跟随模型/服务商声明；超过模型声明会诚实提示但不硬拦，服务商不支持时发送明确报错，不要承诺 2M 一定能跑满。首屏极简：未连钥匙时只有居中问候加一行弱提示和小入口「连接 API」，引导窗非常驻——点入口才打开，关闭钮/点外/下滑/Esc 关闭，关后记住不再自动弹，设置里可重开（已连钥时该行隐藏）；未连钥发送保留草稿并弱提示，不自动弹窗挡路。输入框打字/语音时会自动收起模型选择按钮给输入让位，清空/失焦后恢复，功能没有被删。侧边栏快捷入口卡片、右下悬浮按钮与常驻底部入口条都已移除，不要再指路到这些位置；项目/团队/产物/设备在「我的空间」（查 workspace_spaces），Telegram 管理在 @your_bot 机器人内（查 telegram_enterprise_device）。网页资源带版本号，App 里若还看到旧界面，先完全关闭 App 再重开（或清缓存）拿到新版，不要反复重装。不要声称已在用户设备真机验证。",
  cloud_space:
    "云空间 Cloud Space（me.example.cloudspace）是真虚拟空间版，GSpace 式用户态虚拟化，不需要工作资料、无需 root，绕开部分系统禁止创建工作资料空间的限制。下载 https://cloud.example.com/cloud/apk ，最新版以下方实时最新版行为准。打开即虚拟空间，可一键导入主空间已安装（含已停用）的 GMS 四件套（Google 账户管理器、服务框架、Play 服务、Play 商店）到空间，也可导入已装应用或 APK 文件；自动更新与设置检查更新。空间内应用不走 Life/Life Explore应用内代理，Google 登录需要全局代理。split APK 应用不支持，个别应用检测虚拟环境会拒绝运行。不要声称已在用户设备真机验证，不要让用户把 Google 账号密码粘贴到聊天里。",
  trust_center:
    "可信度与可观测面（Phase 1，网页与 Life 同界面，侧边栏入口，15 种语言）：任务动态（Activity）列出每个任务的状态、步数、用量与成本，进行中可暂停/继续/取消，等待审批有角标并可跳到审批页；运行轨迹（trace）按时间列出每步工具、状态与成本汇总，原始参数不展示。审批卡标准化：允许一次/本任务都允许/始终允许/拒绝，卡面带原因、范围、金额、域名、建议与过期时间（过期视为拒绝）；高风险动作不能始终允许，已保存授权在审批页可查看和撤销。记忆面板可查看常驻记忆、记住的事实（含来源）和文档，可编辑、删除（删除后不再想起），也可停止学习新记忆（已有记忆仍可查看删除）。用量明细有逐条 token 账本与今日任务数；模型费用由用户自有 API 服务商计费，平台无订阅/积分余额，不要报服务商余额数字（详情查 byok_models 主题）。这些面只展示用户自己的任务、授权、记忆和账本；模型不能替用户点审批、改记忆或撤销授权，只能指路。不要声称已在用户设备真机验证。",
  durable_mcp_skills:
    "耐久运行与生态面（Phase 2+3，网页与 Life 同界面）：任务动态里每个任务可暂停/继续/取消（暂停是协作式，在飞一步不打断）；服务重启中断的任务会标为已中断，系统绝不自动重跑已批准的外部动作——结果不明的动作进入人工队列等核查，不会重复付款或重复发送。用户可在任务卡点「从这里分支」从已完成轮次岔出新对话继续（原对话不受影响，分支不带授权与钱包状态），点「检查点」可看文件快照并在确认后回滚工作区文件（任务运行中不能回滚）。MCP 两方向：用户可在连接器页把自己的外部 MCP 服务连进来（连通测试通过才登记，凭据加密保存，逐工具可设每次询问/始终允许/关闭，始终允许只对只读工具生效；添加后还必须在连接详情里勾选要启用给哪个 bot，未勾选的 bot 完全看不到这条连接的工具，勾选后 MCP 工具首轮常驻可见）；外部客户端也可经授权连接 Bot Work 的 MCP 服务（按 read/run/input/tools/files 范围授权，危险动作仍走审批卡，授权可在已连接应用页撤销）。技能（Skills）按 bot 一键启用，启用前做门禁检查（版本、内容指纹、扫描等级、风险确认），检查不过不能启用并如实说明；列表显示版本、内容指纹前缀与扫描等级，技能只是提示层规程，一键启用不扩大工具权限、不免审批；沙箱为工作区隔离加网络白名单加分级审批（详情查 skills_sandbox，不要声称容器级隔离）；插件市场可发现、查看权限说明、安装与卸载（公开市场面当前按运营设置隐藏时不要承诺能打开）。模型不能替用户回滚、分支、改连接器或启用技能，只能指路；绝不要让用户把任何凭据粘贴到聊天里。不要声称已在用户设备真机验证。",
  resident_knowledge_flows:
    "常驻、知识与编排面（Phase 4+5，网页与 Life 同界面，侧边栏入口，15 种语言）：定时任务页可看常驻定时任务与监听器（下次运行、启停、删除，新建每日任务），动作前审批；Projects 页可建项目、写项目指令、加笔记资料、删项目（项目是上下文圈定，不是权限隔离，不要承诺隔离）。知识库页可上传文档并索引（切分后带页码/表格行号引用，支持多语言检索含阿拉伯语/印地语，可设过期天数自动删除文档与索引块，也可手动删除）；embedding 只用已有通道，没有时走多语言 BM25，不要承诺本地模型。渠道与连接器页列出无需新注册外部账号的渠道（网页/App、Telegram、Webhook 入站、监听器）与内置连接器（内置浏览器每用户持久 profile、登录态跨会话保留且只属该用户、工作区文件、知识库、记忆、商店、Telegram）及 MCP 预设（用用户自己的凭据连接、逐工具审批）；未配置渠道保持关闭，不要承诺未接入的外部渠道。编排页是节点图可视化编排：多 Agent 模板（研究/写作/运维/客服团队）默认不启用，用户使用模板后须显式启用才能运行，运行前显示用量预估区间与预算上限、超上限拒绝运行（模型费用走用户自有 API，查 byok_models 主题），人工节点会停下等用户确认，条件节点按上一步输出判断；运行排为常驻任务并先请求审批。Telegram Mini App 新增商店页（绑定登录才可见，公开仍隐藏；数字商品在商店机器人内用 Telegram Stars 付款，银行卡在网页商店完成且最低 $1）。模型不能替用户启用/运行编排、删文档或下单付款，只能指路；绝不要让用户把凭据粘贴到聊天里。不要声称已在用户设备真机验证。",
  telegram_enterprise_device:
    "Telegram 深度、企业与端云面（2026-12-13 晚更新，全部现有语言）：Telegram 管理已全部移到 Telegram 机器人 @your_bot 内，网页/App 里没有 Telegram 管理面板，不要指路到网页 Telegram 面或已移除的快捷入口/悬浮按钮。私聊 @your_bot 发 /tgmanage 打开管理菜单：/groups 管群组（开关机器人、仅管理员可调用、每日上限，超限或停用时机器人在群里如实说明；群聊运行用绑定用户的账号钥匙，未绑定/无钥匙如实拒绝，查 byok_models 主题）、/channels 管频道、/draft 加频道 ID 与内容写草稿、/posts 审批后立即或定时发送（发送失败如实显示）、/cap 设每日上限、/shop 商店、/status 状态、/tgaudit 管理记录。旧注册需重新认领：群管理员在群里发 /groupadmin 把群（重新）注册到自己账号（需已绑定），频道需用户与机器人都是频道管理员、私聊发 /channeladmin 加频道数字 ID（重新）注册；已注册到别的账号的群/频道不能接管，未注册群保持原行为，机器人不是频道管理员时发不了帖。Mini App 商店深化：搜索、分类、购物车、收藏与我的订单（收据），仍绑定登录才可见、公开隐藏，Stars 在商店机器人内付、银行卡网页付最低 $1。团队面在「我的空间」内（查 workspace_spaces）：建团队、角色与席位上限、本月用量统计（模型费用各成员自有 API 自付，平台无团队积分池）、收据、审计导出 CSV、数据保留天数与过期清理；邀请必须经被邀请人同意才加入，绝不自动加入（管理员邀请待接受/可拒绝/有有效期/可撤销；非管理员只能提交邀请申请，管理员批准后才发邀请，之后仍须被邀请人接受）；没有企业 SSO，不要承诺。设备面：本设备登记到账号，云端任务可下发通知/审批请求/快捷入口/本地文件选择，审批在本设备批准或拒绝并回流；离线新建的任务与产物排队、联网自动同步；本地文件只记文件名大小为产物，不自动上传内容。产物在「我的空间」内保存报告/表格/代码/笔记并可下载。App：Life 长按图标有产物/团队/设备快捷方式，Life Explore 标签分组（长按标签卡设分组）、清除单个网站数据、地址栏顶部/底部可选，云空间首启向导与占用/兼容提示；三 App 都有自动更新与设置检查更新，最新版以工具动态读取为准。模型不能替用户注册群频道、审批发帖、改团队成员预算、批准设备任务或下单付款，只能指路；绝不要让用户把凭据、节点链接粘贴到聊天里。不要声称已在用户设备真机验证。",
  workspace_spaces:
    "每户独立工作区「我的空间」与空间托管（2026-12-13 晚，网页与 Life 同界面，全部现有语言）：侧边栏快捷入口与悬浮按钮已移除，项目、团队、产物、设备统一整合进一个账号一个的独立工作区「我的空间」，数据只属该户、户间隔离。空间还能托管小产品（小应用/页面/工具/小游戏类页面），每个空间有自己的 /s/<slug> 链接：绝不公开发布，默认只有主人（户主/创建者）能用；主人明确打开「对团队开放」后团队成员才能用，团队外任何人拿到链接也不能用；关闭团队开放后团队立即失去访问，数据令牌随之轮换；空间数据存在空间内、与页面一起隔离。有配额上限：每户空间数、单个页面大小、保留版本数、空间数据键数与单值/总量、户内成员数均有上限，超限如实拒绝，不要承诺无限空间或无限流量。团队邀请同意制：管理员发出的邀请是待处理状态，被邀请人接受才加入、可拒绝，邀请有有效期（过期失效），管理员可撤销未处理邀请；非管理员成员不能直接邀请，只能提交邀请申请，管理员批准后才正式发出邀请，之后仍须被邀请人本人接受；拒绝、过期、撤销都不产生任何成员关系，绝不要说邀请了就已经加入。角色分 owner/admin/editor/viewer 等级，低角色不能做高角色的事。空间小产品你能用：可打开、读其页面与数据、起草内容，改团队开放开关/改数据/发邀请须用户批准或本人操作，绝不要说可以公开发布给访客，不能替被邀请人接受；绝不要让用户把凭据粘贴到聊天里。不要声称已在用户设备真机验证。",
  skills_sandbox:
    "技能一键启用与沙箱隔离（2026-12-13 晚）：技能（Skills）可一键启用，启用前系统做门禁检查（gate checks：版本、内容指纹、扫描等级，风险项需用户确认），检查不过不能启用并如实说明原因，不会静默放行；技能只是提示层规程，一键启用不扩大工具权限、不免审批，列表显示版本、指纹前缀与扫描等级。沙箱升级为工作区隔离：命令在隔离根里运行，只看得到自己的工作区（绑定为 /workspace）、只读系统目录、选择性系统配置与临时目录；宿主文件、其他租户的工作区、凭据与环境文件在隔离根内根本不存在；隔离不可用时拒绝运行（fail-closed），绝不静默降级裸跑。网络是白名单制：只放行名单内域名（经代理，常用包管理与代码托管域名在名单内），名单外域名与私网地址一律拒绝——不是全封，也不是全开，不要说沙箱不能联网，也不要说可以任意联网。审批分级：低风险动作自动放行，中高风险弹审批卡（允许一次/本任务/始终允许/拒绝，高风险不能始终允许），危险动作直接拒绝、审批也不能放行。这是进程/命名空间级隔离，不是容器级（container-grade）强隔离，不要向用户声称容器级或绝对安全。模型不能替用户启用技能或改白名单，只能指路；绝不要让用户把凭据粘贴到聊天里。不要声称已在用户设备真机验证。",
  file_download_links:
    "文件下载直链（2026-12-13）：App/网页内直接下载文件失败时，不用反复点下载——用户可以直接对机器人说「给我这个文件的下载链接」，机器人用 file_download_link 工具为本 bot 工作区里的那个文件生成限时直达链接（默认 72 小时过期、免登录、复制到外部浏览器即可下载），签发前会弹审批卡让用户看清文件路径再放行。链接是持有者凭据：过期前任何持有链接的人都能下载，必须如实说明，不要说成只有本人能下；用户要求时机器人可撤销该链接，撤销后立即失效。重新生成是新链接，旧链接与新链接并存到过期或被撤销为止。网页/App 里也有入口：对话文件弹窗和文件卡片旁有「下载直链」按钮，点开可复制链接、在浏览器打开或撤销；Telegram Mini App 文件页的「分享链接」是同一套链接。机器人只能为本账号本 bot 工作区里真实存在的文件签链接，不能替别的用户签，也绝不能凭记忆编造、缩短或复述旧链接——只有工具当场返回的链接是真的；文件不存在时如实说并核对路径。链接过期或被撤销后打开会看到过期/撤销说明页，重新要一条即可。不要声称已在用户设备真机验证。",
  external_apps:
    "外部应用在 Life 自己的独立空间里用（2026-12-13 晚，「我的空间」图标网格，全部现有语言）：Telegram、WhatsApp、微信、QQ、抖音、TikTok、Instagram、Facebook 八个真实图标，点图标直接在 Life 独立空间/内置浏览器打开，不跳外部应用、不弹「其他应用打开/没有能打开这个链接的应用」框；外部浏览器、官网、下载只在长按管理里可选。不要和云空间 Cloud Space App 关联——外部应用不经云空间打开、不用先装云空间。TikTok/Instagram/Facebook 是网页版图标，点开在 Life 内顶层打开网页版（这三家禁止 iframe 嵌入，聊天内嵌必然空白，所以不用 iframe 假装），副标题标「网页版」，登录态在用户设备；网页版可用程度如实说：WhatsApp/Instagram/Facebook 网页版较完整，抖音/TikTok 以看为主，微信网页版受限，QQ 无可用网页版走内部官网页。不含 Google 系（无 YouTube/Google Play），不需要 GMS。来源口径如实：Telegram 官方直达包已验签托管，WhatsApp 官网直达包，微信/QQ/抖音走官网页面；不在 Life 安装包里预装，绝不重打包/重签名。登录只在用户设备会话，服务器不存凭据，绝不要让用户把密码验证码粘贴到聊天。你能用这些空间应用：打开/读可见内容、起草，发送/发布/删除/安装每次经用户批准，全程审计；问「空间里的应用你能用吗」必须答能并说明边界，绝不能说不能。查目录状态用 ext_app_catalog，不要凭记忆编版本哈希。不要声称已在用户设备真机验证。",
  downloads:
    "应用下载页 https://app.example.com （根路径直接打开，同 https://example.com/apps/ ，/download 也跳过去）：专门下载 Bot Work 各应用，真实应用图标，版本号与链接服务端实时读各应用 version.json、与应用内检查更新一致，有二维码与复制链接，核心文案覆盖全部现有语言。安卓：Life（官方应用，对话/空间/内置代理与浏览器）、Life Explore 双版（轻量版 WebView 内核与 Gecko 内核版二选一）、云空间 Cloud Space（虚拟空间，应用与 GMS 装进空间运行）；Windows：Bot Work 桌面版 ZIP，解压替换旧文件夹、登录保留。macOS/Linux/iOS 是诚实「即将推出」卡，没有假链接，不要承诺已有。用户问在哪下载/最新版，先查本主题并以下方实时最新版行为准，给下载页或对应直达链接，不要凭记忆报旧版本，不要编造去 Telegram 机器人拿安装包。",
  pc_desktop:
    "Windows 桌面版 Bot Work（Electron 套壳加载 example.com，网站功能天然同步）：桌面专属布局与移动端不同——宽屏常驻侧栏（非聊天页 rail 侧栏、聊天页常驻会话栏可折叠），紧凑胶囊顶与统一组件同网站，空间抽屉右侧打开。外部应用八个图标在 PC 内部空间窗口打开（独立持久登录，QQ 无网页版则内部开官网下载页），同窗口外链内部打开，显式外部/右键才去系统浏览器；原生下载管理（进度/暂停/继续/取消/打开/定位/重下）；启动静默检查更新加菜单检查更新，读 desktop-version.json。PC 无内置代理，代理行不显示是正常的，不要教 PC 用户找代理入口。下载在 https://app.example.com 或下方实时最新版行 ZIP 直达，解压替换旧文件夹、登录保留；未签名，Windows 可能提示未知发布者。macOS/Linux 版尚未推出，不要承诺。不要声称已在用户电脑真机验证。",
  media_links:
    "媒体链接解析（全部现有语言，原则：非必要不用绑定）。Telegram：给 @your_bot 发平台分享链接直接解析图片/视频回 Telegram——私聊整条或分享文案里的链接、附件说明里的链接、群里触发机器人发的链接、/video 加链接都可以；不用绑定、不用自有 API 钥匙、不经 AI 对话、不烧模型额度，不要说解析要先绑定或填钥匙。支持覆盖表内 30 多个平台：X/Twitter、抖音、TikTok、YouTube、Instagram、Bilibili、微博、小红书、Facebook、Reddit、Vimeo、Twitch、Snapchat、Pinterest、VK、Niconico、知乎、优酷、腾讯视频、爱奇艺、西瓜、芒果、搜狐、斗鱼、虎牙、AcFun、百度视频、央视、CGTN、Rutube 等（含短链）；快手、微信视频号、Threads 暂不支持，如实说解析不了。限制：每人 6 次/10 分钟、单文件不超过 50MB（优先 720p）、内网/回环/保留地址/带账号密码的链接拒绝解析。支持不等于每条成功：需登录内容与平台风控（如 Bilibili 有时）会如实回失败原因，不用 Cookie、不绕登录；已绑定用户直达失败会自动改走 AI 解析路（用其自有钥匙），未绑定只回诚实原因。AI 对话、搜索汇总、语音转写、附件任务仍需绑定加自有 API；/start、/help、链接解析、商店访客购买不用绑定。网页/Life 对话里粘贴分享链接走预览卡：输入框上方出平台/状态/标题封面预览，用户点「解析并下载」批准后才下载，「只发送链接」只是普通消息，成功后文件在对话里预览/下载，App 内下载失败可要下载直链（查 file_download_links）。只解析用户提供的公开链接，提醒只保存自己有权保存的内容并遵守平台条款；绝不要让用户把账号密码/Cookie 粘贴到聊天，不要声称能绕登录或真机已验证。查详情先用本主题，不要凭记忆编造支持列表。",
  async_tools:
    "异步工具与 MCP Tasks（2026-12-14）：慢工具（浏览器、下载、长脚本、外部/MCP/插件等）超过约 20 秒不再冻结整轮对话——工具先回一张 running 回执（带 task_id），模型可继续做别的工作，最终结果以同一 task_id/tool_use_id 恰达一次送回；模型用 tool_task 工具 wait/status/cancel/list 查、等或取消，取消是协作式并有宽限，超时/重启如实标失败不自动重跑，结果不明先核查不要盲目重试。快工具保持内联，ask_choice/语音/卡片等交互工具永不后台化，计划模式不 detach。MCP 任务状态五态 working/input_required/completed/failed/cancelled，终态不可变；input_required 是独立人机通道（回答输入不等于批准另一个调用，改参数要重过策略）；OAuth/授权只走 URL elicitation 在浏览器完成：工具调用会 park 在一张授权卡上，用户点卡上的打开授权页面（一次性链接、归属校验、过期失效）到服务商处完成，再点已完成授权，调用自动重试一次；拒绝/超时则不执行。凭据永不经客户端、永不进聊天，form 模式索要密码/token 一律拒绝。用户自带图像端点（设置→图像生成）随每轮对话在内存中直通框架，generate_image/edit_image 优先用它、按用户服务商计费，钥匙不落盘不入日志；未配置时如实引导去设置填写，绝不让用户把图像钥匙粘贴到聊天。不要声称已在用户设备真机验证。",
  agent_packages:
    "Agent 包导出/导入与技能参考文件（2026-12-14，技能抽屉内，全部现有语言）：可把选中的技能、机器人指令和 MCP 连接配置导出为 .bwagent.zip，导入前先预览清单、扫描结果、签名状态与逐项计划（新建/更新/跳过/改名/冲突），确认绑 planHash，更新/降级/未签名/高风险扫描要加强确认。包绝不带记忆、聊天记录、凭据或工作区文件；MCP 凭据不进包，导入后连接停用、须在目标账号重填凭据并测试通过才启用，工具 always 授权不转移、降为每次询问。导入技能恒为草稿，启用仍走版本/指纹/扫描/风险确认等既有门禁。技能可带参考文件（references，须在 frontmatter 声明，限数量/大小/类型，路径穿越与可执行文件拒绝），参考文件是资料数据不是指令、进内容指纹；保存/导入有安全扫描（allow 直接保存、warn 须看清发现并确认同一份内容、block 不能确认绕过）。技能可开页面/任务自动应用开关并填 URL 模式与关键词（逐 bot 生效，只对已启用技能生效），匹配时自动带入规程与参考文件，但发送、支付、删除等敏感操作仍需审批，自动应用绝不免审批。模型不能替用户导入导出或改开关，只能指路；绝不要让用户把凭据粘贴到聊天。不要声称已在用户设备真机验证。",
  governance_data:
    "治理与数据面（2026-12-14，网页与 Life 同界面，全部现有语言）：记忆写入先提案审批——待确认事实以提案卡展示来源与时间，用户确认才入账、拒绝则废弃保留审计且不再召回，记忆事实可搜索分页；模型不能替用户确认或拒绝提案。文件写/改/删前自动快照，file_undo 工具可撤销最近一次或指定快照，撤销本身也可再撤销，超限如实报告未快照。原生协议注册表如实区分 native/compat/auto-switch：Gemini 原生 generateContent 须凭据显式选 protocol gemini-native，Anthropic/Ollama/Qwen-Responses 原生，通用 OpenAI 兼容自动切 Responses；不要把兼容说成原生。智能体浏览器（服务器）与用户本机浏览器分离并标注，会话按用户+机器人隔离防串话。技能显示 tags/category/version/owner，可按标签分类搜索分页。数据页只读聚合记忆计数、工作区用量、MCP 连接与工具计数、导出项与浏览器面；任务与子代理委派读面按租户过滤，只看自己的。聊天控制面：排队消息可点开编辑（清空且无附件则移除），从消息分支会记录分支来源并在会话列表标注，分享对话/单条消息前可选链接有效期 1 小时/1 天/7 天/30 天（默认 7 天，任何拿到链接的人可看只读快照，可撤销）。会话级控制（模型抽屉顶部先选本会话/全部会话）：本会话可单独选自己 API 的提供商+模型（不改机器人默认，选跟随默认即清除；平台无托管档位，查 byok_models 主题），可写会话指令只对本会话每轮生效；消息可钉住上下文或排除上下文，上下文预览列出实际纳入与排除项。钉住上限 10 条是总预算、最新钉住优先，不是窗内窗外各 10 条：最近 40 条窗口内的钉住先占预算，超额的窗内钉住降级按普通最近消息保留在上下文里（不丢消息，预览里显示为最近而非已钉住）；窗口外的钉住只能用剩余预算保留，窗内钉住已满 10 条时窗外一条不留。空的或纯空白的钉住消息不进上下文、也不占预算，纯附件无文字的钉住同样不保留；没钉住的空消息（如附件回合）不受影响。自己 API 直连时预览即确切发送内容、精确生效；钉住（最新至多 10 条、每条截取前 500 字）与会话指令每轮随任务发送，排除只是标记忽略并从分享/导出去掉，已发送到服务商的内容无法撤回或删除，不要声称排除能删已发送历史。不要声称钉住能无限保留或保证模型一定引用，预算外与被排除的内容不要假装还在上下文里。多模型对比在模型抽屉内，用自己已配置的 API 选 2–3 个模型对同一问题各调用一次、各按服务商计费，结果可复制或采用为回复。自定义接口可建多个命名槽位（如工作/本地各一个端点+钥匙+模型），模型抽屉、每会话路线与多模型对比都按槽位区分，身份行显示槽位名。图像生成：平台图像工具后端未配置、未接通，不要声称能生成；设置总览「图像生成」里用户可填自己的 OpenAI 兼容图像端点+钥匙+模型（钥匙只存本机），测试连接与面板内生成是真实调用、按其服务商计费。手机/远程安全闭环：外部应用动作待审批 10 分钟、批准后 5 分钟过期，可撤销（已认领不可撤销，只能回填完成/失败/未知），执行先认领绑定设备、只在 Life 内部空间手动发送，绝不自动接管手机；phone_act 与 ext_app_action 逐次审批、永不晋升常设授权；权限状态页聚合待审批、设备与最近审计，设备可撤销并取消其待处理任务。模型不能替用户改队列、分支、分享或撤销链接，只能指路；绝不要让用户把凭据粘贴到聊天。不要声称已在用户设备真机验证。",
  byok_models:
    "模型接入（停托管后唯一口径，全部现有语言）：Bot Work 不提供、不出售托管模型，没有平台档位（旧 Huil/SCode/Ucode 与 liubose 模型身份已退役）、没有模型订阅、没有平台积分；问旧档位/订阅/积分就如实说已不存在，不要报价、不要指路 /subscribe。每一次运行都用用户自己的 API：网页/Life 模型设置或模型抽屉里配置的自有接口（可多个命名槽位，抓取到的模型点选即用、不用重填接口），或用户显式存入账号的钥匙（供 Telegram、Mini App、外部 MCP、自动化等带不了本地钥匙的面使用；未绑定 Telegram 账号没有钥匙来源，先引导绑定并存账号钥）。没有可用自有钥匙时运行在开始前被拒绝（byok-required 口径），这是预期行为不是故障；钥匙错误/端点不可达如实报错，绝不静默回退任何平台模型。费用由用户自有服务商按其钥匙计费，平台看不到服务商余额/配额，不要报数字，余额去服务商自己的控制台看，token 用量在 Bot Work 用量明细看。商店是另一回事：商店卖第三方商品（含 API 类商品），买了不等于已配置模型，用户仍须把买到的钥匙存进自己的 API 设置。绝不要让用户把 API 钥匙粘贴到聊天里；图像生成同理用用户自己的图像端点。旧免费积分已冻结并隐藏：不能花、不能充、不能换，模型不报积分余额、不承诺恢复；旧待处理订阅/积分包订单已取消、不恢复。无钥时给两条路让用户选：去模型设置填自己的 API（接口加钥匙加模型，抓取到的模型点选即用），或先去商店买 API 类商品再把钥匙存进自己的 API 设置（买了不等于已配置）。钥匙错误/被拒、或端点在非自由网络下不可达时如实报错并指路去设置核对，绝不静默回退平台模型，绝不要让用户把钥匙粘贴到聊天。不要声称已在用户设备真机验证。",
  thinking_html_preview:
    "思考计时与 HTML 预览卡（网页与 Life 同界面，全部现有语言）：回复运行中标题实时显示「已处理 N秒」，等待用户或审批时计时冻结并显示等待文案；完成后变「共用时 N秒 · 查看过程」，中途停止是「已停止 · 共用时 N秒 · 查看过程」。点标题展开/折叠过程，完成后默认折叠；展开后工具步骤与机器人旁白按实际发生顺序交错，历史对话重开同序。HTML 预览卡：机器人输出的 ```html 代码（或裸 doctype/html）自动渲染成卡，卡上有标题、「预览 / 代码」tab 与复制/下载/全屏；预览在沙箱隔离中实时渲染，只能跑卡内脚本，读不到页面、账号与本地存储，外链资源被封，内联样式/脚本与 data: 图片可用；代码 tab 看源码可复制下载；非 HTML 代码是普通代码框带复制/下载；工具写出的 HTML 文件同样变预览卡，流式生成时代码实时出现、预览随之更新。想要演示/页面/小游戏/可视化，直接对机器人说，它会先说明在做什么再给单文件 HTML 卡，可在卡里预览、全屏、下载。预览有大小上限，过大如实提示并引导下载。看不到计时或卡片时先完全关闭 App 或刷新网页拿最新前端。不要声称已在用户设备真机验证，不要承诺卡里能联网或读账号数据。",
  four_surfaces:
    "四件套（2026-12-19 上线，网页与 Life 同界面，全部现有语言）：入口在侧边栏抽屉顶部「空间」分组——聊天 / 动态（未读徽标只在此）/ 点子 / 目标 / 文件库；没有底部栏，不要指路到底栏。动态：自有事件（任务完成/派发结果、今日用量、公告与 Life 版本）与外部热搜混排，外部源 X、微博热搜、Hacker News、GitHub Trending、Reddit、DEV Community、哔哩哔哩、知乎热榜，全部免钥匙公开源，只存标题/热度/回源链接/封面/抓取时间，15 分钟缓存；每卡有来源名、热度、抓取时间、「为什么推给我」、讨论一下（带上下文填入新对话由用户确认发送）、有用、左滑少推这类、长按或菜单屏蔽这类；某源抓取失败会明示并可能显示旧榜单并标 stale，绝不编造条目。摘要只在用户配了快速槽时由其自有模型生成，未配置只显榜单原文标题，绝不回落平台钥匙。喜好画像在动态页顶部画像卡：显式兴趣标签可编辑、按喜好排序开关可关、画像可清除；点开/有用/少推/屏蔽调主题权重；账号内存储、可看可清可关，不卖数据不跨账号。用户问热搜/现在什么火时用热搜工具查同一管线并带来源与抓取时间回答。目标：追踪清单勾选加一句话状态，可增删改；模型更新状态先待用户确认（纠正/确认无误，可关自动更新）；关联对话/产物展示，继续推进带上下文开聊。文件库：标题下拉六分类（文件：空间/文档；影音：图片/视频/播客；系统文件），聚合空间/产物/工作区文件/对话分享/上传占用/应用包，搜索、原地预览、分享、跳回来源对话、占用明示。点子：静态信号版（已连 MCP 工具、进行中目标、文件库产物），无信号诚实空态，点开填入对话确认发送、不直接执行。模型不能替用户改画像/目标或屏蔽话题，只能指路。不要声称已在用户设备真机验证。",
  quick_login:
    "Life 快捷登录（2026-12-19，Life 2.0.26 起，最新版以工具动态读取为准）：登录页主按钮「用网站账号登录」——在系统浏览器打开网站账号授权同意页（浏览器已登录网站时一键同意，未登录先网页登录再回同意页），同意后自动回 Life 登录；次级「邮箱登录链接」——填邮箱收登录链接，点链接回 App 登录（链接限时单次，过期重发）；「Telegram 登录」——打开 Telegram 机器人确认（须已绑定账号，未绑定会引导绑定）。三路与邮箱密码登录同构会话，登录后持久保持，杀进程重开、后台回前台不被踢（旧 token 刷新修复在 2.0.26）；邮箱密码是下置兜底。扫码降级为底部次要入口，方向是已登录的 Life 扫码帮网站登录，不是扫码登 Life，未登录点扫码只有弱提示，不要教用户扫码登 App。取消授权、链接过期/重放、Telegram 未绑定/过期都有人话出口。登录只在 App 登录页与系统浏览器授权页完成，绝不要让用户把账号密码、验证码或链接里的令牌粘贴到聊天里。不要声称已在用户设备真机验证。",
  bw_groups:
    "BW 群与外部 Agent（2026-12-19，网页与 Life 同界面）：侧边栏有建群入口（无群时是「建群」行常显），点开填群名、群规矩可选即创建，自己的机器人自动入群。群内 @成员派活、@所有人定规矩；右上「成员」管理：改名、群规矩查看编辑、值班、成员列表、移出群/拉回群、设指挥官、解散群（二次确认加后果说明；群主退出等于解散并明示）；单账号编排群无其他真人成员，没有转让群主，不要承诺。规矩确认去重，系统消息与回执是居中弱样式。外部 Agent：已在连接器注册的 A2A 伙伴自动成为外部成员，@它由指挥官经审批委派；管理页可移出（移出后不再自动拉回）/拉回；通用端点邀请走连接器注册流，不在群里另造一套。桥推送状态分级如实：排队（submitted）到已推送（对方挂了 SSE 订阅才收到）到已认领（claim）到已回复（complete）；对方客户端不挂订阅/轮询就仍是邮箱模式，要打开 App 或被提醒才收到，不要假装实时送达或对方已看到。模型不能替用户建群/解散/移出成员，只能指路；绝不要让用户把任何令牌粘贴到聊天。不要声称已在用户设备真机验证。",
  store_web:
    "商店可见性与支付：商店只让登录用户在 App 和网页里进入，公开访问仍 404 藏着，公开发现面不展示商店；不要向未登录用户承诺能打开商店，先引导登录。订单卡支付区：Telegram Stars 主行全宽，微信支付、支付宝、银行卡、余额、加密两列小钮带官方小 logo。微信/支付宝/银行卡经 Waffo 一次性商店结账（点哪个方式托管页只出哪个方式，回调同一签名 webhook 入账；订阅不支持微信支付宝且订阅已停）。Waffo 渠道最低 $1，低于 $1 显示最低说明改用余额/加密/Stars；微信支付单笔上限 $420，超限不显示微信入口、可用支付宝或银行卡。模型不能替用户下单或付款。",
};

/* loop83: freeze the fact table — INFO.overview = "..." used to poison
   every later answer in the process. */
Object.freeze(PLATFORM_FEATURE_INFO);

export function platformFeatureInfo(
  topic: string,
  opts?: { appVersionPath?: string; lifeVersion?: LifeLatestVersion | undefined; cloudVersion?: CloudLatestVersion | undefined },
): string {
  const normalized83 = typeof topic === "string" ? topic.trim().toLowerCase() : "";
  const key = (PLATFORM_FEATURE_TOPICS as readonly string[]).includes(normalized83)
    ? (normalized83 as PlatformFeatureTopic)
    : null;
  if (!key) {
    throw new ToolError(
      "invalid-args",
      `platform_feature_info topic must be one of: ${PLATFORM_FEATURE_TOPICS.join(", ")}`,
    );
  }
  const base = PLATFORM_FEATURE_INFO[key];
  const lines: string[] = [];
  if (key === "overview" || key === "mlf_ai" || key === "proxy_status" || key === "downloads") {
    lines.push(mlfAiLatestLine(opts?.appVersionPath));
  }
  if (key === "overview" || key === "life_browser" || key === "proxy_status" || key === "downloads") {
    /* loop83: re-validate injected version objects — a junk opts value
       used to inject arbitrary text/URLs into the "latest version" line
       the model is told to trust verbatim. */
    const life83 = opts?.lifeVersion ? parseLifeLatestVersion(opts.lifeVersion) : { ...LIFE_FALLBACK };
    if (opts?.lifeVersion?.source === "fallback" && life83.source === "version.json") life83.source = "fallback";
    lines.push(lifeLatestLine(life83));
  }
  if (key === "overview" || key === "cloud_space" || key === "downloads") {
    const cloud83 = opts?.cloudVersion ? parseCloudLatestVersion(opts.cloudVersion) : { ...CLOUD_FALLBACK };
    if (opts?.cloudVersion?.source === "fallback" && cloud83.source === "version.json") cloud83.source = "fallback";
    lines.push(cloudLatestLine(cloud83));
  }
  if (key === "overview" || key === "downloads" || key === "pc_desktop") {
    lines.push(desktopLatestLine());
  }
  return lines.length ? `${base}\n${lines.join("\n")}` : base;
}

export function registerPlatformInfoTool(registry: ToolRegistry): void {
  const executor: ToolExecutor = async (args) => {
    /* loop83: missing/wrong-shape topic used to silently answer
       "overview" (and args=null crashed untyped); topic is required. */
    if (!args || typeof args !== "object" || typeof args.topic !== "string" || !args.topic.trim()) {
      throw new ToolError("invalid-args", `platform_feature_info topic must be one of: ${PLATFORM_FEATURE_TOPICS.join(", ")}`);
    }
    const topic = args.topic.trim().toLowerCase();
    const lifeVersion =
      topic === "overview" || topic === "life_browser" || topic === "proxy_status" || topic === "downloads"
        ? await fetchLifeLatestVersion()
        : undefined;
    const cloudVersion =
      topic === "overview" || topic === "cloud_space" || topic === "downloads"
        ? await fetchCloudLatestVersion()
        : undefined;
    return { text: platformFeatureInfo(topic, { lifeVersion, cloudVersion }), details: { topic } };
  };
  registry.register(
    {
      name: "platform_feature_info",
      description:
        "Look up accurate Bot Work / Life / Life Explore feature facts by topic: Life rename and auto-update, in-chat browser in the '+' drawer, Life Explore Android download and web version (lifebrowser.example.com), Telegram store guest purchase without binding, web login Cloudflare challenge vs app exemption, camera/screen sharing grants, framework browser limits, operator SSH diagnostics, Life APK download link, Life website-frontend UI, app-only check update, Life independent space and GMS import, store login-only visibility and card minimum $1, link rule in-app first, Life Explore dual editions (lite WebView + dual-engine GeckoView, kernel switch), Bing CN/overseas editions, built-in proxy (HTTP/SOCKS5/node links, never ask for credentials), composer UI, trust center (Activity, standardized approval cards with allow-once/this-task/always, grant revoke, memory panel view/edit/delete/stop-learning, usage ledger detail, sanitized run trace), durable runs + MCP + skills (pause/resume, restart-interrupted never auto-rerun, fork from completed turns, checkpoint file rollback, external MCP connect with per-tool ask/always-read-only/off, Bot Work MCP server scoped tokens, skills version/hash/scan, plugin marketplace), avatar-only centred top (no resident name/status/model capsule; tap the avatar for the panel; zero-fill gradient blur fade underneath so content dissolves scrolling under, small side buttons; the old capsule/three-segment floating top is retired), RikkaHub-form model picker (search, provider groups, capability chips, favourites, provider chips) with context length slider to 2M and editable number, non-resident connect-API guide window on a clean first screen, shortcut entries removed, per-household workspace 我的空间 integrating projects/team/artifacts/devices, spaces hosting small products at own /s/<slug> link, never public: owner only by default, team members only after owner opens team access, nobody outside the team; quotas (workspace_spaces), team invite consent (admin invite pending accept/decline/expiry/revoke, non-admin proposal then admin approve then invitee consent, never auto-join), Telegram management inside @your_bot bot /tgmanage /groups /channels /draft /posts with no web/app TG panel and old registrations re-claimed via /groupadmin /channeladmin, skills one-click enable with gate checks, sandbox workspace isolation plus network allowlist plus tiered approvals with dangerous actions denied, not container-grade (skills_sandbox), external apps icon grid in My Space opening inside Life independent space/internal browser, NOT via Cloud Space app (Telegram/WhatsApp/WeChat/QQ/Douyin native routes, TikTok/Instagram/Facebook web-version icons, no Google apps, no GMS needed, AI can use them: open/read/draft, send/publish/delete/install per approval; external_apps), app download page app.example.com with all apps and live versions, macOS/Linux/iOS coming soon (downloads), Windows desktop Bot Work with desktop layout, in-app space window, native download manager and update check (pc_desktop), media link parsing — Telegram @your_bot parses platform share links to image/video with NO binding, NO own-API key and NO AI run （非必要不用绑定； 30+ platforms incl. X/Douyin/TikTok/YouTube/Instagram/Bilibili/Weibo/Xiaohongshu, Kuaishou/WeChat Channels/Threads unsupported, 6 per 10 minutes, 50MB cap, intranet links refused, login walls fail honestly; AI chat/search/voice still need binding + own key), web/Life chat uses an approve-first preview card (media_links), file direct-download links when in-app download fails — ask the bot to reissue a 72h revocable link via file_download_link, copy/open-external/revoke in files UI (file_download_links), async tools + MCP Tasks (async_tools), agent packages + skill references/auto-apply/save scan (agent_packages), BYOK-only model access — no hosted models/tiers/subscriptions/credits, own-API slots or account-saved key for Telegram/Mini App/MCP/automations, no-key runs refused (byok_models), governance/data surfaces — memory proposal approval, file snapshots + file_undo, native protocol registry incl. Gemini native, agent vs device browser separation, skills metadata, data overview, tenant-filtered tasks/delegations, queue edit, branch lineage, share TTL, per-session model/instructions, context pin/exclude/preview, multi-model compare, multi custom slots, own image endpoint, phone/remote safety loop, bot JSON export excludes API keys by default (explicit opt-in checkbox + warning to include; image key never exported), session pin/archive in drawer, composer context ring always visible (tap for real usage segments, empty ring when no usage), incomplete replies labelled incomplete with partial kept + retry and never duplicated (governance_data). Life Explore、Life APK 下载、对话内浏览器、商店不绑定购买、登录验证、摄像头共享、代理状态等问题先查这里，不要凭记忆编造入口、链接或限制。four surfaces in the drawer-top 空间 group — 聊天/动态/点子/目标/文件库， feed mixes own events with X/Weibo/HN/GitHub/Reddit/DEV/Bilibili/Zhihu hot lists plus an editable/clearable/disable-able interest profile, goals checklist with confirm-first model status, six-category library, static-signal ideas (four_surfaces); Life quick login three ways — website-account OAuth consent, email magic link, Telegram confirm, QR demoted to help-website-login, persistent session (quick_login); BW group create/manage/dissolve, external A2A agents in group with @ delegation, bridge SSE push with honest submitted/pushed/claimed/replied tiers and mailbox fallback (bw_groups); thinking timer and HTML preview cards — 已处理/共用时/查看过程， tool steps interleaved with narration, ```html fence renders a sandboxed preview/code card with copy/download/fullscreen, single self-contained file, no external resources (thinking_html_preview); Read-only info (latest versions read live); never asks for or returns credentials.",
      parameters: {
        type: "object",
        properties: {
          topic: {
            type: "string",
            enum: [...PLATFORM_FEATURE_TOPICS],
            description: "Which feature to look up; overview for the full list.",
          },
        },
        required: ["topic"],
      },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: (args) => ({
        kind: "other",
        /* loop83: never echo raw model text into the effect target. */
        target: `platform-feature:${typeof args?.topic === "string" && (PLATFORM_FEATURE_TOPICS as readonly string[]).includes(args.topic.trim().toLowerCase()) ? args.topic.trim().toLowerCase() : "invalid"}`,
        irreversible: false,
      }),
    },
    executor,
  );
}
