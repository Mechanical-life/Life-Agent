// 辅助模块平台覆盖表（T-84 批四十五，A2）：内置版本化数据资产——
// 平台识别（域名→平台）与提取器覆盖（F2 外部件 yt-dlp 能否处理）
// 的事实表，随框架版本走（先例：access/catalog-data.ts 供应商目录）。
// 数据来源：第 145/146 支视频专项核查一手实查（2026-11-14 直读
// yt-dlp 官方 supportedsites.md 逐词检＋云析 README 逐字），非手抄
// 传闻。本表只持事实（平台名/域名/覆盖有无），不复制任何提取器
// 代码；v1 不开放领域包扩展此表（防包面夹带抓取规则绕治理，
// 设计 §一）。覆盖口径免责：清单在列≠当前可用——站点变更会弄坏
// 提取器，逐平台可用性由 A3 小样本实测回填，不在本表假装已验。
// A3 回填（T-84 批四十六）：availability 字段逐平台记小样本实测
// 结论（ok/unreachable/extractor-failed/blocked 四态分开标，未测
// 的缺省 untested）；实测只取公开视频的元数据/字幕清单级信息，
// 不下媒体本体、不用 Cookie，出口不可达与提取器失效分开定性。

/** 平台表版本（数据变更即升版；查询面与报告以此对版）。 */
export const AUX_PLATFORM_TABLE_VERSION = "aux-platforms-v4";
/** 本表事实的核查日期（ISO 日期）。 */
export const AUX_PLATFORM_TABLE_AS_OF = "2026-11-20";
/** 覆盖事实的出处注记（呈现面如实引用，不许改写成「保证可用」）。 */
export const AUX_PLATFORM_COVERAGE_BASIS =
  "yt-dlp official supported-sites list, checked word-by-word on 2026-11-14 (videos 145/146 research); global mainstream additions checked against the yt-dlp 2026.10.26 extractor list (--list-extractors) on 2026-11-20 — Threads was confirmed absent and is registered as a gap; listing does not guarantee current availability";
/** 可用性实测的出处注记（availability 字段的依据，与覆盖依据分开）。 */
export const AUX_PLATFORM_AVAILABILITY_BASIS =
  "small-sample live probe (1-2 public videos per platform, metadata/subtitle-listing level only, no media download, no cookies) run from the build machine's network egress; an 'unreachable' verdict describes that egress, not the platform itself. Entries whose note says 'download-level' were instead verified end-to-end with video_parse (full media download and file check) on 2026-11-20 from the InstaBox and/or production (host-a) egress, as the note states";

export type AuxPlatformKind = "video" | "audio" | "live" | "mixed";
/** 提取器覆盖：yt-dlp＝F2 外部件有提取器；none＝缺口（见 gapNote）。 */
export type AuxExtractorCoverage = "yt-dlp" | "none";

/**
 * 小样本实测可用性（A3 回填）：ok＝样本元数据/字幕清单取到了；
 * unreachable＝实测出口网络层不可达（DNS/连接/超时，与提取器
 * 无关）；extractor-failed＝站点可达但提取失败（提取器过期、
 * 页面结构变更等）；blocked＝站点可达但匿名访问被风控/登录墙
 * 挡下（需 Cookie 才行，而 Cookie 是 A5 的面，本批不碰）；
 * untested＝尚未实测（缺省，不许当可用讲）。
 */
export type AuxPlatformAvailabilityStatus =
  | "ok"
  | "unreachable"
  | "extractor-failed"
  | "blocked"
  | "untested";

export interface AuxPlatformAvailability {
  status: AuxPlatformAvailabilityStatus;
  /** 实测日期（ISO 日期）；untested 为 null。 */
  checkedAt: string | null;
  /** 实测用的公开样本 URL；untested 为 null。 */
  sample: string | null;
  /** 一句定性（失败形态/字幕有无等），失败如实记不粉饰。 */
  note: string;
}

export const AUX_PLATFORM_UNTESTED: AuxPlatformAvailability = {
  status: "untested",
  checkedAt: null,
  sample: null,
  note: "not yet sample-tested",
};

export interface AuxPlatformEntry {
  id: string;
  labelZh: string;
  labelEn: string;
  /** 内容域名（后缀匹配：host 等于该域或为其子域）。 */
  hosts: readonly string[];
  /** 短链域名（展开后归本平台；识别时同 hosts 对待）。 */
  shortHosts?: readonly string[];
  kind: AuxPlatformKind;
  extractor: AuxExtractorCoverage;
  /** extractor=none 时必填：缺口成因与候选补法登记（VC 编号）。 */
  gapNote?: string;
  /** A3 小样本实测回填；缺省（字段不在）＝untested。 */
  availability?: AuxPlatformAvailability;
}

export const AUX_PLATFORMS: readonly AuxPlatformEntry[] = [
  // —— yt-dlp 有提取器（2026-11-14 官方清单逐词检得）——
  { id: "bilibili", labelZh: "哔哩哔哩", labelEn: "Bilibili", hosts: ["bilibili.com"], shortHosts: ["b23.tv"], kind: "video", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-20", sample: "https://www.bilibili.com/video/BV1hzsB64EXY", note: "download-level (video_parse): the yt-dlp web route is refused with HTTP 412 by Bilibili risk control from datacenter egresses, so video_parse routes Bilibili links to a framework-built-in anonymous API backend (guest buvid minted from the public finger/spi endpoint → view → playurl DASH → ranged CDN download → ffmpeg merge; no account cookies, ever). Verified end-to-end from the production (host-a) egress on 2026-11-20: BV1hzsB64EXY merged to a 14,033,309-byte dual-track MP4 (344.4s), BV18psq6JEgF stream fetch returned code 0. Exclusive/copyright-gated videos (playurl code -404, e.g. BV16hsY6tExz) get the platform-restriction (login-required) receipt — anonymous access only. Egress-dependent: the InstaBox egress fails even the API route (risk control), so a refused run is an egress verdict, not a link problem" } },
  { id: "douyin", labelZh: "抖音", labelEn: "Douyin", hosts: ["douyin.com"], shortHosts: ["v.douyin.com"], kind: "video", extractor: "yt-dlp", availability: { status: "blocked", checkedAt: "2026-11-20", sample: "https://www.douyin.com/video/6961737553342991651", note: "extractor demands fresh cookies for anonymous access (metadata probe 2026-11-14, 2/2 samples; download-level retest via video_parse from the InstaBox egress on 2026-11-20 returned the same demand — the tool reports login-required and never uses cookies)" } },
  { id: "weibo", labelZh: "微博", labelEn: "Weibo", hosts: ["weibo.com", "weibo.cn"], kind: "mixed", extractor: "yt-dlp", availability: { status: "unreachable", checkedAt: "2026-11-14", sample: "https://weibo.com/7827771738/N4xlMvjhI", note: "metadata requests read-timed-out from the probe egress (2/2 samples)" } },
  { id: "xiaohongshu", labelZh: "小红书", labelEn: "Xiaohongshu (RED)", hosts: ["xiaohongshu.com"], shortHosts: ["xhslink.com"], kind: "mixed", extractor: "yt-dlp", availability: { status: "extractor-failed", checkedAt: "2026-11-20", sample: "https://www.xiaohongshu.com/explore/6411cf99000000001300b6d9", note: "download-level (video_parse, InstaBox egress): the site is reachable and the extractor runs, but reports 'No video formats found' for this 2023 sample (the note may be image-only or removed — a current video note was not available to retest); the 2026-11-14 metadata probe from the build egress read-timed-out instead" } },
  { id: "acfun", labelZh: "AcFun", labelEn: "AcFun", hosts: ["acfun.cn"], kind: "video", extractor: "yt-dlp", availability: { status: "extractor-failed", checkedAt: "2026-11-14", sample: "https://www.acfun.cn/bangumi/aa6002917_36188_1745457?ac=2", note: "both bangumi samples returned HTTP 404 (sample pages gone); yt-dlp's test set has no generic-video sample for AcFun" } },
  { id: "56", labelZh: "56网", labelEn: "56.com", hosts: ["56.com"], kind: "video", extractor: "yt-dlp", availability: { status: "extractor-failed", checkedAt: "2026-11-14", sample: "http://www.56.com/u39/v_OTM0NDA3MTY.html", note: "extractor crashes with KeyError('info') on both samples (upstream bug in yt-dlp 2026.10.26)" } },
  { id: "baidu-video", labelZh: "百度视频", labelEn: "Baidu Video", hosts: ["v.baidu.com"], kind: "video", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-14", sample: "http://v.baidu.com/show/11595.htm?frp=bdbrand", note: "metadata returned on sample 2 (sample 1 timed out); no subtitle listing on the sampled page" } },
  { id: "youku", labelZh: "优酷", labelEn: "Youku", hosts: ["youku.com"], kind: "video", extractor: "yt-dlp", availability: { status: "unreachable", checkedAt: "2026-11-14", sample: "http://v.youku.com/v_show/id_XNjA1NzA2Njgw.html", note: "JSON metadata requests read-timed-out from the probe egress (2/2 samples)" } },
  { id: "tencent-video", labelZh: "腾讯视频", labelEn: "Tencent Video", hosts: ["v.qq.com"], kind: "video", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-14", sample: "https://v.qq.com/x/cover/7ce5noezvafma27.html", note: "metadata JSON returned (title field empty on the sampled cover page); no subtitle listing" } },
  { id: "iqiyi", labelZh: "爱奇艺", labelEn: "iQIYI", hosts: ["iqiyi.com", "iq.com"], kind: "video", extractor: "yt-dlp", availability: { status: "extractor-failed", checkedAt: "2026-11-14", sample: "http://www.iqiyi.com/v_19rrojlavg.html", note: "extractor reports 'Can't find any video' on both samples (yt-dlp 2026.10.26)" } },
  { id: "ixigua", labelZh: "西瓜视频", labelEn: "iXigua", hosts: ["ixigua.com"], kind: "video", extractor: "yt-dlp", availability: { status: "blocked", checkedAt: "2026-11-14", sample: "https://www.ixigua.com/6996881461559165471", note: "extractor demands cookies for anonymous access (1/1 sample); the cookie path is A5 and was not used" } },
  { id: "mgtv", labelZh: "芒果TV", labelEn: "Mango TV", hosts: ["mgtv.com"], kind: "video", extractor: "yt-dlp", availability: { status: "unreachable", checkedAt: "2026-11-14", sample: "http://www.mgtv.com/v/1/290525/f/3116640.html", note: "JSON metadata requests read-timed-out from the probe egress (2/2 samples)" } },
  { id: "sohu-video", labelZh: "搜狐视频", labelEn: "Sohu Video", hosts: ["tv.sohu.com"], kind: "video", extractor: "yt-dlp", availability: { status: "extractor-failed", checkedAt: "2026-11-14", sample: "http://tv.sohu.com/20130724/n382479172.shtml#super", note: "extractor reports 'Unable to extract video path' on both samples" } },
  { id: "douyu", labelZh: "斗鱼", labelEn: "Douyu", hosts: ["douyu.com"], kind: "live", extractor: "yt-dlp", availability: { status: "extractor-failed", checkedAt: "2026-11-14", sample: "https://v.douyu.com/show/mPyq7oVNe5Yv1gLY", note: "show extractor needs PhantomJS / fails to extract video info on both samples" } },
  { id: "huya", labelZh: "虎牙", labelEn: "Huya", hosts: ["huya.com"], kind: "live", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-14", sample: "https://www.huya.com/xiaoyugame", note: "live-room metadata returned on sample 2 (sample 1 was an offline room); no subtitle listing" } },
  { id: "qqmusic", labelZh: "QQ音乐", labelEn: "QQ Music", hosts: ["y.qq.com"], kind: "audio", extractor: "yt-dlp", availability: { status: "unreachable", checkedAt: "2026-11-14", sample: "https://y.qq.com/n/ryqq/albumDetail/000gXCTb2AhRR1", note: "metadata requests timed out from the probe egress (2/2 samples)" } },
  { id: "netease-music", labelZh: "网易云音乐", labelEn: "NetEase Cloud Music", hosts: ["music.163.com"], kind: "audio", extractor: "yt-dlp", availability: { status: "extractor-failed", checkedAt: "2026-11-14", sample: "https://music.163.com/#/album?id=133153666", note: "album samples fail with 'Unable to extract metainfo' (yt-dlp 2026.10.26)" } },
  { id: "zhihu", labelZh: "知乎", labelEn: "Zhihu", hosts: ["zhihu.com"], kind: "mixed", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-14", sample: "https://www.zhihu.com/zvideo/1342930761977176064", note: "metadata returned; no subtitle listing on the sampled video" } },
  { id: "cctv", labelZh: "央视网", labelEn: "CCTV", hosts: ["cctv.com"], kind: "video", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-14", sample: "http://tv.cctv.com/2016/02/05/VIDEUS7apq3lKrHG9Dncm03B160205.shtml", note: "metadata returned; no subtitle listing on the sampled video" } },
  { id: "cgtn", labelZh: "CGTN", labelEn: "CGTN", hosts: ["cgtn.com"], kind: "video", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-14", sample: "https://news.cgtn.com/news/2021-03-09/Up-and-Out-of-Poverty-Ep-1-A-solemn-promise-YuOUaOzGQU/index.html", note: "metadata returned; no subtitle listing on the sampled video" } },
  // —— 全球主流（2026-11-20 补表，机主令「全球主流全覆盖」）：覆盖
  // 事实逐个对 yt-dlp 2026.10.26 的 --list-extractors 实查（命中数
  // 见 video-parse 批报告）；availability 缺省 untested，下载级实测
  // 回填见各条 note（与 A3 的元数据级实测分开标）。
  { id: "youtube", labelZh: "YouTube", labelEn: "YouTube", hosts: ["youtube.com"], shortHosts: ["youtu.be"], kind: "video", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-20", sample: "https://www.youtube.com/watch?v=jNQXAC9IVRw", note: "download-level (video_parse): full download succeeded from the production (host-a) egress — with no ffmpeg on PATH the tool delivered the best video-only copy and disclosed the missing audio; from the InstaBox egress YouTube serves its 'sign in to confirm you are not a bot' wall instead (the tool reports login-required). Egress-dependent, not an extractor verdict" } },
  { id: "tiktok", labelZh: "TikTok", labelEn: "TikTok", hosts: ["tiktok.com"], kind: "video", extractor: "yt-dlp", availability: { status: "ok", checkedAt: "2026-11-20", sample: "https://www.tiktok.com/@scout2015/video/6718335390845095173", note: "download-level (video_parse): full download succeeded from both the InstaBox and the production (host-a) egress; 2,004,627-byte MP4 verified (ftyp header + info cross-check)" } },
  { id: "instagram", labelZh: "Instagram", labelEn: "Instagram", hosts: ["instagram.com"], kind: "mixed", extractor: "yt-dlp" },
  { id: "twitter", labelZh: "X（推特）", labelEn: "X (Twitter)", hosts: ["x.com", "twitter.com"], shortHosts: ["t.co"], kind: "mixed", extractor: "yt-dlp" },
  { id: "facebook", labelZh: "Facebook", labelEn: "Facebook", hosts: ["facebook.com"], shortHosts: ["fb.watch", "fb.com"], kind: "mixed", extractor: "yt-dlp" },
  { id: "reddit", labelZh: "Reddit", labelEn: "Reddit", hosts: ["reddit.com"], shortHosts: ["redd.it"], kind: "mixed", extractor: "yt-dlp", availability: { status: "blocked", checkedAt: "2026-11-20", sample: "https://www.reddit.com/r/videos/comments/6rrwyj/", note: "download-level (video_parse, InstaBox egress): Reddit answers 'Account authentication is required' to anonymous datacenter access — the tool reports login-required; no anonymous retry was attempted" } },
  { id: "vimeo", labelZh: "Vimeo", labelEn: "Vimeo", hosts: ["vimeo.com"], kind: "video", extractor: "yt-dlp", availability: { status: "blocked", checkedAt: "2026-11-20", sample: "https://vimeo.com/76979871", note: "download-level (video_parse, InstaBox egress): the extractor reports the web client only works when logged in — the tool reports login-required; anonymous downloads currently refused by Vimeo's client policy" } },
  { id: "dailymotion", labelZh: "Dailymotion", labelEn: "Dailymotion", hosts: ["dailymotion.com"], shortHosts: ["dai.ly"], kind: "video", extractor: "yt-dlp" },
  { id: "twitch", labelZh: "Twitch", labelEn: "Twitch", hosts: ["twitch.tv"], kind: "live", extractor: "yt-dlp" },
  { id: "snapchat", labelZh: "Snapchat", labelEn: "Snapchat", hosts: ["snapchat.com"], kind: "video", extractor: "yt-dlp" },
  { id: "pinterest", labelZh: "Pinterest", labelEn: "Pinterest", hosts: ["pinterest.com"], shortHosts: ["pin.it"], kind: "mixed", extractor: "yt-dlp" },
  { id: "vk", labelZh: "VK", labelEn: "VK", hosts: ["vk.com", "vkvideo.ru"], kind: "video", extractor: "yt-dlp" },
  { id: "niconico", labelZh: "niconico", labelEn: "Niconico", hosts: ["nicovideo.jp"], shortHosts: ["nico.ms"], kind: "video", extractor: "yt-dlp" },
  { id: "rutube", labelZh: "RuTube", labelEn: "RuTube", hosts: ["rutube.ru"], kind: "video", extractor: "yt-dlp" },
  // —— 缺口（双词检索零命中，2026-11-14 实证）：如实登记，不假装覆盖 ——
  {
    id: "kuaishou", labelZh: "快手", labelEn: "Kuaishou", hosts: ["kuaishou.com"], kind: "video", extractor: "none",
    gapNote: "yt-dlp has no Kuaishou extractor (Kuaishou/Kwai both absent from the official list, 2026-11-14). YunX covers it but is AGPL — borrow-the-shape only, never merged into the framework; v1 leaves this cell empty (VC-02).",
  },
  {
    id: "weixin-channels", labelZh: "微信视频号", labelEn: "WeChat Channels", hosts: ["channels.weixin.qq.com"], kind: "video", extractor: "none",
    gapNote: "Neither yt-dlp nor YunX has a WeChat Channels extractor and there is no compliant fill known; registered for observation only (VC-03).",
  },
  {
    id: "threads", labelZh: "Threads", labelEn: "Threads", hosts: ["threads.net", "threads.com"], kind: "mixed", extractor: "none",
    gapNote: "yt-dlp has no Threads extractor (checked against the yt-dlp 2026.10.26 extractor list on 2026-11-20: no threads entry at all). Registered so Threads share links get an honest extractor-missing instead of a generic failure; revisit when upstream adds one.",
  },
];

/* loop81: the table is a shared fact asset — freeze it so no caller
   can poison platform identification for every later call. */
for (const entry81 of AUX_PLATFORMS) {
  Object.freeze(entry81.hosts);
  if (entry81.shortHosts) Object.freeze(entry81.shortHosts);
  if (entry81.availability) Object.freeze(entry81.availability);
  Object.freeze(entry81);
}
Object.freeze(AUX_PLATFORMS);
Object.freeze(AUX_PLATFORM_UNTESTED);

/** 域名归一：去协议/路径/端口/尾点，转小写；解析不出返回 null。 */
function hostOf(input: string): string | null {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (!raw || /[\s\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    /* loop81: only http(s) (or bare host / protocol-relative) may
       identify a platform — javascript://youtube.com and
       file://youtube.com used to read as YouTube, which the cookie
       approval card then presented as the site being read.
       Embedded credentials likewise never identify. */
    const url = new URL(raw.startsWith("//") ? `https:${raw}` : raw.includes("://") ? raw : `https://${raw}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.hostname.toLowerCase().replace(/\.$/, "") || null;
  } catch {
    return null;
  }
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** 域名/URL → 平台条目（纯函数）：内容域名与短链域名同等对待。 */
export function identifyAuxPlatform(input: string): AuxPlatformEntry | null {
  const host = hostOf(input);
  if (!host) return null;
  for (const entry of AUX_PLATFORMS) {
    for (const domain of [...entry.hosts, ...(entry.shortHosts ?? [])]) {
      if (hostMatches(host, domain)) return entry;
    }
  }
  return null;
}

/* loop81: common names users/models actually type. */
const AUX_PLATFORM_ALIASES81: Readonly<Record<string, string>> = {
  "b站": "bilibili", "bilibili": "bilibili", "油管": "youtube",
  "x": "twitter", "推特": "twitter", "twitter": "twitter",
  "红书": "xiaohongshu", "小红书": "xiaohongshu", "red": "xiaohongshu",
  "西瓜": "ixigua", "视频号": "weixin-channels", "微信视频号": "weixin-channels",
};

/** 按 id 或中/英名找条目；找不到返回 null。loop81: exact id/label/
 *  alias first, then prefix, then substring — a bare substring scan
 *  answered find("x") with Xiaohongshu (iXigua/Xiaohongshu contain
 *  x) and find("you") with Youku, and "B站" found nothing. */
export function findAuxPlatform(query: string): AuxPlatformEntry | null {
  if (typeof query !== "string") return null;
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const alias = AUX_PLATFORM_ALIASES81[q];
  if (alias) return AUX_PLATFORMS.find((e) => e.id === alias) ?? null;
  for (const entry of AUX_PLATFORMS) {
    if (entry.id.toLowerCase() === q
      || entry.labelZh.toLowerCase() === q
      || entry.labelEn.toLowerCase() === q) return entry;
  }
  if (q.length < 2) return null;
  /* Ambiguous prefix/substring ("you" = Youku+YouTube, "视频" =
     several) answers null rather than confidently naming the
     wrong platform; the caller then offers the full table. */
  const prefix = AUX_PLATFORMS.filter((entry) =>
    entry.id.toLowerCase().startsWith(q)
    || entry.labelZh.toLowerCase().startsWith(q)
    || entry.labelEn.toLowerCase().startsWith(q));
  if (prefix.length === 1) return prefix[0]!;
  if (prefix.length > 1) return null;
  const sub = AUX_PLATFORMS.filter((entry) =>
    entry.labelZh.toLowerCase().includes(q) || entry.labelEn.toLowerCase().includes(q));
  return sub.length === 1 ? sub[0]! : null;
}

export interface AuxPlatformCoverage {
  entry: AuxPlatformEntry;
  /** F2 外部件（yt-dlp）是否有提取器。 */
  extractorCovered: boolean;
  /** 缺口条目的成因/补法登记；覆盖条目为 null。 */
  gapNote: string | null;
  /** 小样本实测可用性（A3 回填）；未实测条目为 untested 形状。 */
  availability: AuxPlatformAvailability;
}

export function auxPlatformCoverage(entry: AuxPlatformEntry): AuxPlatformCoverage {
  /* loop81: a malformed entry reads as uncovered/untested, not a
     raw TypeError deep in a tool call. */
  const e = (entry && typeof entry === "object" ? entry : {}) as AuxPlatformEntry;
  return {
    entry: e,
    extractorCovered: e.extractor === "yt-dlp",
    gapNote: e.extractor === "none" ? (typeof e.gapNote === "string" ? e.gapNote : null) : null,
    availability: e.availability && typeof e.availability === "object" ? e.availability : AUX_PLATFORM_UNTESTED,
  };
}

/** 缺口条目清单（覆盖表里 extractor=none 的全部）。 */
export function auxPlatformGaps(): readonly AuxPlatformEntry[] {
  return AUX_PLATFORMS.filter((entry) => entry.extractor === "none");
}
