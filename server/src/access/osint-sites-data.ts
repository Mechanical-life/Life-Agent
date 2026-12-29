// OSINT 用户名检索·站点注册表（T-34）：自维护精简表，条目数据
// 派生自 sherlock-project/sherlock 的 resources/data.json（检索于
// 2026-11-12），按其 schema 形状逐字段照录（url/urlMain/urlProbe/
// errorType/errorMsg/errorCode/errorUrl/regexCheck/headers/
// username_claimed）。上游数据许可为 MIT：
//
//   MIT License — Copyright (c) 2019 Sherlock Project
//   https://github.com/sherlock-project/sherlock
//
// 选取口径：全球主流社交/视频/开发者/创作/游戏/知识站，仅 GET 探
// 测、无 NSFW 条目；上游已删除或检测不可靠的条目（如 LinkedIn）
// 不收录。条目会随站点改版腐烂：username_claimed 是每站的存活锚
// 点（自检模式见 tools/osint.ts 的 checkOsintAnchors）。
// 本地剔除记录（锚点自检实证，2026-11-12）：
//   - VK：上游 errorUrl 误写为 quora.com 的地址，且未登录访问一律
//     302 跳转，response_url 判定不可靠，锚点 claimed 判错 → 剔除。
//   - Reddit：机房出口命中的是无「无此用户」文案的拦截页，随机名
//     被误判存在（假阳性），锚点 unclaimed 判错 → 剔除。
// 两站待注册表维护轮次复核后再议回补。
// 本文件只含「怎么探测」的事实数据，不含任何用户数据。

export type OsintErrorType = "status_code" | "message" | "response_url";

/** 单站条目：字段与 Sherlock data.json schema 同名同义。 */
export interface OsintSiteEntry {
  name: string;
  /** 资料页 URL 模板，`{}` 为用户名占位符。 */
  url: string;
  /** 站点首页。 */
  urlMain: string;
  /** 专用探测端点（与展示 URL 分离时才有）。 */
  urlProbe?: string;
  /** 检测方法（单型或组合）。 */
  errorType: OsintErrorType | OsintErrorType[];
  /** message 型：「不存在」页的特征文案（单串或多串）。 */
  errorMsg?: string | string[];
  /** status_code 型：「不存在」时的 HTTP 状态码（单值或多值）。 */
  errorCode?: number | number[];
  /** response_url 型：「不存在」时跳转到的 URL 模板。 */
  errorUrl?: string;
  /** 用户名合法性正则：不匹配则预检跳过、不发请求。 */
  regexCheck?: string;
  /** 探测附加请求头。 */
  headers?: Record<string, string>;
  /** 已知被占用的用户名（存活锚点，供自检）。 */
  username_claimed: string;
}

/** 注册表版本（随包发布；本地扩展合并后仍报此基线版本）。 */
export const OSINT_REGISTRY_VERSION = "2026-11-12.1";

/** 精简注册表正文（机械抽取＋人工选取，逐条过 validateOsintSiteEntry）。 */
export const OSINT_SITES: readonly OsintSiteEntry[] = [
  {
    "name": "Twitter",
    "url": "https://x.com/{}",
    "urlMain": "https://x.com/",
    "urlProbe": "https://nitter.privacydev.net/{}",
    "errorType": "message",
    "errorMsg": [
      "<div class=\"error-panel\"><span>User ",
      "<title>429 Too Many Requests</title>"
    ],
    "regexCheck": "^[a-zA-Z0-9_]{1,15}$",
    "username_claimed": "blue"
  },
  {
    "name": "Instagram",
    "url": "https://instagram.com/{}",
    "urlMain": "https://instagram.com/",
    "urlProbe": "https://imginn.com/{}",
    "errorType": "status_code",
    "username_claimed": "instagram"
  },
  {
    "name": "TikTok",
    "url": "https://www.tiktok.com/@{}",
    "urlMain": "https://www.tiktok.com",
    "errorType": "message",
    "errorMsg": [
      "\"statusCode\":10221",
      "Govt. of India decided to block 59 apps"
    ],
    "username_claimed": "charlidamelio"
  },
  {
    "name": "Snapchat",
    "url": "https://www.snapchat.com/add/{}",
    "urlMain": "https://www.snapchat.com",
    "errorType": "status_code",
    "regexCheck": "^[a-z][a-z-_.]{3,15}",
    "username_claimed": "teamsnapchat"
  },
  {
    "name": "Pinterest",
    "url": "https://www.pinterest.com/{}/",
    "urlMain": "https://www.pinterest.com/",
    "urlProbe": "https://www.pinterest.com/oembed.json?url=https://www.pinterest.com/{}/",
    "errorType": "status_code",
    "errorUrl": "https://www.pinterest.com/",
    "username_claimed": "blue"
  },
  {
    "name": "Telegram",
    "url": "https://t.me/{}",
    "urlMain": "https://t.me/",
    "errorType": "message",
    "errorMsg": [
      "<title>Telegram Messenger</title>",
      "If you have <strong>Telegram</strong>, you can contact <a class=\"tgme_username_link\" href=\"tg://resolve?domain="
    ],
    "regexCheck": "^[a-zA-Z0-9_]{3,32}[^_]$",
    "username_claimed": "blue"
  },
  {
    "name": "threads",
    "url": "https://www.threads.net/@{}",
    "urlMain": "https://www.threads.net/",
    "errorType": "message",
    "errorMsg": "<title>Threads • Log in</title>",
    "headers": {
      "Sec-Fetch-Mode": "navigate"
    },
    "username_claimed": "zuck"
  },
  {
    "name": "Bluesky",
    "url": "https://bsky.app/profile/{}.bsky.social",
    "urlMain": "https://bsky.app/",
    "urlProbe": "https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor={}.bsky.social",
    "errorType": "status_code",
    "username_claimed": "mcuban"
  },
  {
    "name": "tumblr",
    "url": "https://{}.tumblr.com/",
    "urlMain": "https://www.tumblr.com/",
    "errorType": "status_code",
    "username_claimed": "goku"
  },
  {
    "name": "HackerNews",
    "url": "https://news.ycombinator.com/user?id={}",
    "urlMain": "https://news.ycombinator.com/",
    "errorType": "message",
    "errorMsg": [
      "No such user.",
      "Sorry."
    ],
    "username_claimed": "blue"
  },
  {
    "name": "ProductHunt",
    "url": "https://www.producthunt.com/@{}",
    "urlMain": "https://www.producthunt.com/",
    "errorType": "status_code",
    "username_claimed": "jenny"
  },
  {
    "name": "GoodReads",
    "url": "https://www.goodreads.com/{}",
    "urlMain": "https://www.goodreads.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "YouTube",
    "url": "https://www.youtube.com/@{}",
    "urlMain": "https://www.youtube.com/",
    "errorType": "status_code",
    "username_claimed": "youtube"
  },
  {
    "name": "Twitch",
    "url": "https://www.twitch.tv/{}",
    "urlMain": "https://www.twitch.tv",
    "errorType": "message",
    "errorMsg": "content='Twitch is the world&#39;s leading video platform and community for gamers.'",
    "username_claimed": "xqc"
  },
  {
    "name": "Vimeo",
    "url": "https://vimeo.com/{}",
    "urlMain": "https://vimeo.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "DailyMotion",
    "url": "https://www.dailymotion.com/{}",
    "urlMain": "https://www.dailymotion.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Kick",
    "url": "https://kick.com/{}",
    "urlMain": "https://kick.com/",
    "urlProbe": "https://kick.com/api/v2/channels/{}",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "SoundCloud",
    "url": "https://soundcloud.com/{}",
    "urlMain": "https://soundcloud.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Spotify",
    "url": "https://open.spotify.com/user/{}",
    "urlMain": "https://open.spotify.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Bandcamp",
    "url": "https://www.bandcamp.com/{}",
    "urlMain": "https://www.bandcamp.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "last.fm",
    "url": "https://last.fm/user/{}",
    "urlMain": "https://last.fm/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "GitHub",
    "url": "https://www.github.com/{}",
    "urlMain": "https://www.github.com/",
    "errorType": "status_code",
    "regexCheck": "^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$",
    "username_claimed": "blue"
  },
  {
    "name": "GitLab",
    "url": "https://gitlab.com/{}",
    "urlMain": "https://gitlab.com/",
    "urlProbe": "https://gitlab.com/api/v4/users?username={}",
    "errorType": "message",
    "errorMsg": "[]",
    "username_claimed": "blue"
  },
  {
    "name": "BitBucket",
    "url": "https://bitbucket.org/{}/",
    "urlMain": "https://bitbucket.org/",
    "errorType": "status_code",
    "regexCheck": "^[a-zA-Z0-9-_]{1,30}$",
    "username_claimed": "white"
  },
  {
    "name": "Codeberg",
    "url": "https://codeberg.org/{}",
    "urlMain": "https://codeberg.org/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "DEV Community",
    "url": "https://dev.to/{}",
    "urlMain": "https://dev.to/",
    "errorType": "status_code",
    "regexCheck": "^[a-zA-Z][a-zA-Z0-9_-]*$",
    "username_claimed": "blue"
  },
  {
    "name": "Hashnode",
    "url": "https://hashnode.com/@{}",
    "urlMain": "https://hashnode.com",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Medium",
    "url": "https://medium.com/@{}",
    "urlMain": "https://medium.com/",
    "urlProbe": "https://medium.com/feed/@{}",
    "errorType": "message",
    "errorMsg": "<body",
    "username_claimed": "blue"
  },
  {
    "name": "Substack",
    "url": "https://{}.substack.com/",
    "urlMain": "https://substack.com/",
    "errorType": "status_code",
    "regexCheck": "^[a-zA-Z0-9][a-zA-Z0-9_-]{1,60}$",
    "username_claimed": "green"
  },
  {
    "name": "Codepen",
    "url": "https://codepen.io/{}",
    "urlMain": "https://codepen.io/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Replit.com",
    "url": "https://replit.com/@{}",
    "urlMain": "https://replit.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "npm",
    "url": "https://www.npmjs.com/~{}",
    "urlMain": "https://www.npmjs.com/",
    "errorType": "status_code",
    "username_claimed": "kennethsweezy"
  },
  {
    "name": "PyPi",
    "url": "https://pypi.org/user/{}",
    "urlMain": "https://pypi.org",
    "urlProbe": "https://pypi.org/_includes/administer-user-include/{}",
    "errorType": "status_code",
    "username_claimed": "Blue"
  },
  {
    "name": "Docker Hub",
    "url": "https://hub.docker.com/u/{}/",
    "urlMain": "https://hub.docker.com/",
    "urlProbe": "https://hub.docker.com/v2/users/{}/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Kaggle",
    "url": "https://www.kaggle.com/{}",
    "urlMain": "https://www.kaggle.com/",
    "errorType": "status_code",
    "username_claimed": "dansbecker"
  },
  {
    "name": "LeetCode",
    "url": "https://leetcode.com/{}",
    "urlMain": "https://leetcode.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Codeforces",
    "url": "https://codeforces.com/profile/{}",
    "urlMain": "https://codeforces.com/",
    "urlProbe": "https://codeforces.com/api/user.info?handles={}",
    "errorType": "status_code",
    "username_claimed": "tourist"
  },
  {
    "name": "HackerRank",
    "url": "https://hackerrank.com/{}",
    "urlMain": "https://hackerrank.com/",
    "errorType": "message",
    "errorMsg": "Something went wrong",
    "regexCheck": "^[^.]*?$",
    "username_claimed": "satznova"
  },
  {
    "name": "Codewars",
    "url": "https://www.codewars.com/users/{}",
    "urlMain": "https://www.codewars.com",
    "errorType": "status_code",
    "username_claimed": "example"
  },
  {
    "name": "Atcoder",
    "url": "https://atcoder.jp/users/{}",
    "urlMain": "https://atcoder.jp/",
    "errorType": "status_code",
    "username_claimed": "ksun48"
  },
  {
    "name": "Hugging Face",
    "url": "https://huggingface.co/{}",
    "urlMain": "https://huggingface.co/",
    "errorType": "status_code",
    "username_claimed": "Pasanlaksitha"
  },
  {
    "name": "Dribbble",
    "url": "https://dribbble.com/{}",
    "urlMain": "https://dribbble.com/",
    "errorType": "message",
    "errorMsg": "Whoops, that page is gone.",
    "regexCheck": "^[a-zA-Z][a-zA-Z0-9_-]*$",
    "username_claimed": "blue"
  },
  {
    "name": "Behance",
    "url": "https://www.behance.net/{}",
    "urlMain": "https://www.behance.net/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "ArtStation",
    "url": "https://www.artstation.com/{}",
    "urlMain": "https://www.artstation.com/",
    "urlProbe": "https://www.artstation.com/users/{}.json",
    "errorType": "status_code",
    "username_claimed": "Blue"
  },
  {
    "name": "DeviantArt",
    "url": "https://www.deviantart.com/{}",
    "urlMain": "https://www.deviantart.com/",
    "errorType": "message",
    "errorMsg": "Llama Not Found",
    "regexCheck": "^[a-zA-Z][a-zA-Z0-9_-]*$",
    "username_claimed": "blue"
  },
  {
    "name": "Flickr",
    "url": "https://www.flickr.com/people/{}",
    "urlMain": "https://www.flickr.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Unsplash",
    "url": "https://unsplash.com/@{}",
    "urlMain": "https://unsplash.com/",
    "errorType": "status_code",
    "regexCheck": "^[a-z0-9_]{1,60}$",
    "username_claimed": "jenny"
  },
  {
    "name": "Itch.io",
    "url": "https://{}.itch.io/",
    "urlMain": "https://itch.io/",
    "errorType": "status_code",
    "regexCheck": "^[\\w@-]+?$",
    "username_claimed": "blue"
  },
  {
    "name": "Newgrounds",
    "url": "https://{}.newgrounds.com",
    "urlMain": "https://newgrounds.com",
    "errorType": "status_code",
    "regexCheck": "^[a-zA-Z][a-zA-Z0-9_-]*$",
    "username_claimed": "blue"
  },
  {
    "name": "Imgur",
    "url": "https://imgur.com/user/{}",
    "urlMain": "https://imgur.com/",
    "urlProbe": "https://api.imgur.com/account/v1/accounts/{}?client_id=546c25a59c58ad7",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Steam Community (User)",
    "url": "https://steamcommunity.com/id/{}/",
    "urlMain": "https://steamcommunity.com/",
    "errorType": "message",
    "errorMsg": "The specified profile could not be found",
    "username_claimed": "blue"
  },
  {
    "name": "Roblox",
    "url": "https://www.roblox.com/user.aspx?username={}",
    "urlMain": "https://www.roblox.com/",
    "errorType": "status_code",
    "username_claimed": "bluewolfekiller"
  },
  {
    "name": "Chess",
    "url": "https://www.chess.com/member/{}",
    "urlMain": "https://www.chess.com/",
    "urlProbe": "https://www.chess.com/callback/user/valid?username={}",
    "errorType": "message",
    "errorMsg": "Username is valid",
    "regexCheck": "^[a-zA-Z0-9_]{3,25}$",
    "username_claimed": "blue"
  },
  {
    "name": "Lichess",
    "url": "https://lichess.org/@/{}",
    "urlMain": "https://lichess.org",
    "errorType": "status_code",
    "username_claimed": "john"
  },
  {
    "name": "Speedrun.com",
    "url": "https://speedrun.com/users/{}",
    "urlMain": "https://speedrun.com/",
    "errorType": "status_code",
    "username_claimed": "example"
  },
  {
    "name": "Xbox Gamertag",
    "url": "https://xboxgamertag.com/search/{}",
    "urlMain": "https://xboxgamertag.com/",
    "errorType": "status_code",
    "username_claimed": "red"
  },
  {
    "name": "osu!",
    "url": "https://osu.ppy.sh/users/{}",
    "urlMain": "https://osu.ppy.sh/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Wikipedia",
    "url": "https://en.wikipedia.org/wiki/Special:CentralAuth/{}?uselang=qqx",
    "urlMain": "https://www.wikipedia.org/",
    "errorType": "message",
    "errorMsg": "centralauth-admin-nonexistent:",
    "username_claimed": "Hoadlck"
  },
  {
    "name": "Archive.org",
    "url": "https://archive.org/details/@{}",
    "urlMain": "https://archive.org",
    "urlProbe": "https://archive.org/details/@{}?noscript=true",
    "errorType": "message",
    "errorMsg": [
      "could not fetch an account with user item identifier",
      "The resource could not be found",
      "Internet Archive services are temporarily offline"
    ],
    "username_claimed": "blue"
  },
  {
    "name": "Letterboxd",
    "url": "https://letterboxd.com/{}",
    "urlMain": "https://letterboxd.com/",
    "errorType": "message",
    "errorMsg": "Sorry, we can’t find the page you’ve requested.",
    "username_claimed": "blue"
  },
  {
    "name": "Trakt",
    "url": "https://www.trakt.tv/users/{}",
    "urlMain": "https://www.trakt.tv/",
    "errorType": "status_code",
    "regexCheck": "^[^.]*$",
    "username_claimed": "blue"
  },
  {
    "name": "Strava",
    "url": "https://www.strava.com/athletes/{}",
    "urlMain": "https://www.strava.com/",
    "errorType": "status_code",
    "regexCheck": "^[^.]*?$",
    "username_claimed": "blue"
  },
  {
    "name": "Duolingo",
    "url": "https://www.duolingo.com/profile/{}",
    "urlMain": "https://duolingo.com/",
    "urlProbe": "https://www.duolingo.com/2017-06-30/users?username={}",
    "errorType": "message",
    "errorMsg": "{\"users\":[]}",
    "username_claimed": "blue"
  },
  {
    "name": "Patreon",
    "url": "https://www.patreon.com/{}",
    "urlMain": "https://www.patreon.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Gumroad",
    "url": "https://www.gumroad.com/{}",
    "urlMain": "https://www.gumroad.com/",
    "errorType": "message",
    "errorMsg": "Page not found (404) - Gumroad",
    "regexCheck": "^[^.]*?$",
    "username_claimed": "blue"
  },
  {
    "name": "BuyMeACoffee",
    "url": "https://buymeacoff.ee/{}",
    "urlMain": "https://www.buymeacoffee.com/",
    "urlProbe": "https://www.buymeacoffee.com/{}",
    "errorType": "status_code",
    "regexCheck": "[a-zA-Z0-9]{3,15}",
    "username_claimed": "red"
  },
  {
    "name": "kofi",
    "url": "https://ko-fi.com/{}",
    "urlMain": "https://ko-fi.com",
    "errorType": "response_url",
    "errorUrl": "https://ko-fi.com/art?=redirect",
    "username_claimed": "yeahkenny"
  },
  {
    "name": "Linktree",
    "url": "https://linktr.ee/{}",
    "urlMain": "https://linktr.ee/",
    "errorType": "message",
    "errorMsg": "\"statusCode\":404",
    "regexCheck": "^[\\w\\.]{2,30}$",
    "username_claimed": "anne"
  },
  {
    "name": "About.me",
    "url": "https://about.me/{}",
    "urlMain": "https://about.me/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Gravatar",
    "url": "http://en.gravatar.com/{}",
    "urlMain": "http://en.gravatar.com/",
    "errorType": "status_code",
    "regexCheck": "^((?!\\.).)*$",
    "username_claimed": "blue"
  },
  {
    "name": "Keybase",
    "url": "https://keybase.io/{}",
    "urlMain": "https://keybase.io/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "Trello",
    "url": "https://trello.com/{}",
    "urlMain": "https://trello.com/",
    "urlProbe": "https://trello.com/1/Members/{}",
    "errorType": "message",
    "errorMsg": "model not found",
    "username_claimed": "blue"
  },
  {
    "name": "Slack",
    "url": "https://{}.slack.com",
    "urlMain": "https://slack.com",
    "errorType": "status_code",
    "regexCheck": "^[a-zA-Z][a-zA-Z0-9_-]*$",
    "username_claimed": "blue"
  },
  {
    "name": "Disqus",
    "url": "https://disqus.com/{}",
    "urlMain": "https://disqus.com/",
    "errorType": "status_code",
    "username_claimed": "blue"
  },
  {
    "name": "LiveJournal",
    "url": "https://{}.livejournal.com",
    "urlMain": "https://www.livejournal.com/",
    "errorType": "status_code",
    "regexCheck": "^[a-zA-Z][a-zA-Z0-9_-]*$",
    "username_claimed": "blue"
  },
  {
    "name": "WordPress",
    "url": "https://{}.wordpress.com/",
    "urlMain": "https://wordpress.com",
    "errorType": "response_url",
    "errorUrl": "wordpress.com/typo/?subdomain=",
    "regexCheck": "^[a-zA-Z][a-zA-Z0-9_-]*$",
    "username_claimed": "blue"
  },
  {
    "name": "Blogger",
    "url": "https://{}.blogspot.com",
    "urlMain": "https://www.blogger.com/",
    "errorType": "status_code",
    "regexCheck": "^[a-zA-Z][a-zA-Z0-9_-]*$",
    "username_claimed": "blue"
  },
  {
    "name": "Pastebin",
    "url": "https://pastebin.com/u/{}",
    "urlMain": "https://pastebin.com/",
    "errorType": "message",
    "errorMsg": "Not Found (#404)",
    "username_claimed": "blue"
  },
];

/** schema 校验（与上游 data.schema.json 的依赖规则同口径）：返回问题清单，空＝合格。 */
export function validateOsintSiteEntry(entry: OsintSiteEntry): string[] {
  const problems: string[] = [];
  const label = entry?.name ?? "(unnamed)";
  if (!entry || typeof entry !== "object") return ["entry is not an object"];
  if (!entry.name) problems.push("missing name");
  if (!entry.url || !entry.url.includes("{}")) problems.push(`${label}: url must contain the {} placeholder`);
  if (!entry.urlMain) problems.push(`${label}: missing urlMain`);
  if (!entry.username_claimed) problems.push(`${label}: missing username_claimed anchor`);
  const types = Array.isArray(entry.errorType) ? entry.errorType : [entry.errorType];
  if (!types.length || types.some((t) => !["status_code", "message", "response_url"].includes(t))) {
    problems.push(`${label}: errorType must be one of status_code/message/response_url`);
  }
  if (types.includes("message") && entry.errorMsg === undefined) {
    problems.push(`${label}: message detection requires errorMsg`);
  }
  if (types.includes("response_url") && entry.errorUrl === undefined) {
    problems.push(`${label}: response_url detection requires errorUrl`);
  }
  if (entry.errorCode !== undefined && !types.includes("status_code")) {
    problems.push(`${label}: errorCode is only allowed with status_code detection`);
  }
  return problems;
}

/**
 * 合并本地扩展表（工作区 osint-sites.local.json 的运行时形态）：
 * 同名条目覆盖内置，坏条目响亮报错并跳过（问题清单原样返回给
 * 调用方呈现），绝不拖垮整表。
 */
export function mergeOsintSites(
  base: readonly OsintSiteEntry[],
  extra: readonly OsintSiteEntry[],
): { sites: OsintSiteEntry[]; problems: string[] } {
  const problems: string[] = [];
  const byName = new Map<string, OsintSiteEntry>();
  for (const entry of base) byName.set(entry.name, entry);
  for (const entry of extra) {
    const entryProblems = validateOsintSiteEntry(entry);
    if (entryProblems.length) {
      problems.push(...entryProblems);
      continue;
    }
    byName.set(entry.name, entry);
  }
  return { sites: [...byName.values()], problems };
}
