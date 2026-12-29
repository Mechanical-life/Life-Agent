// Chat media-link parity (2026-12-13): web/MLF-Ai composer detects a
// pasted platform share link/text, shows a preview card, and only
// after explicit user approval sends a video_parse directive through
// the normal hosted run (same tool the Telegram gateway uses).
// This module is the server half: platform identification (mirror of
// framework src/tools/aux-platforms.ts, table aux-platforms-v4,
// as-of 2026-11-20) + a safe OpenGraph/metadata preview fetch.
// No cookies are ever sent, no login is attempted or bypassed, and
// only the exact public URL the user pasted is fetched, through the
// SSRF-pinned fetcher. Availability is reported honestly per the
// 2026-11-20 download-level checks; "untested" is never sold as ok.
import { ssrfFetch } from './plugin-ssrf.js';
import { metaContentOf, documentTitleOf } from './meta-tags.js'; /* loopnight24, loop136 */
import { truncateChars } from './name-clean.js'; /* loopnight24 */

// status: ok | blocked (login wall) | extractor-failed |
//         no-extractor | unreachable | untested
export const MEDIA_PLATFORMS = [
  { id: 'bilibili', zh: '哔哩哔哩', en: 'Bilibili', hosts: ['bilibili.com', 'b23.tv'], status: 'ok' },
  { id: 'youtube', zh: 'YouTube', en: 'YouTube', hosts: ['youtube.com', 'youtu.be'], status: 'ok' },
  { id: 'tiktok', zh: 'TikTok', en: 'TikTok', hosts: ['tiktok.com'], status: 'ok' },
  { id: 'douyin', zh: '抖音', en: 'Douyin', hosts: ['douyin.com', 'v.douyin.com'], status: 'blocked' },
  { id: 'reddit', zh: 'Reddit', en: 'Reddit', hosts: ['reddit.com', 'redd.it'], status: 'blocked' },
  { id: 'vimeo', zh: 'Vimeo', en: 'Vimeo', hosts: ['vimeo.com'], status: 'blocked' },
  { id: 'ixigua', zh: '西瓜视频', en: 'iXigua', hosts: ['ixigua.com'], status: 'blocked' },
  { id: 'xiaohongshu', zh: '小红书', en: 'Xiaohongshu (RED)', hosts: ['xiaohongshu.com', 'xhslink.com'], status: 'extractor-failed' },
  { id: 'acfun', zh: 'AcFun', en: 'AcFun', hosts: ['acfun.cn'], status: 'extractor-failed' },
  { id: 'iqiyi', zh: '爱奇艺', en: 'iQIYI', hosts: ['iqiyi.com', 'iq.com'], status: 'extractor-failed' },
  { id: 'kuaishou', zh: '快手', en: 'Kuaishou', hosts: ['kuaishou.com'], status: 'no-extractor' },
  { id: 'weixin-channels', zh: '微信视频号', en: 'WeChat Channels', hosts: ['channels.weixin.qq.com'], status: 'no-extractor' },
  { id: 'threads', zh: 'Threads', en: 'Threads', hosts: ['threads.net', 'threads.com'], status: 'no-extractor' },
  { id: 'weibo', zh: '微博', en: 'Weibo', hosts: ['weibo.com', 'weibo.cn'], status: 'unreachable' },
  { id: 'youku', zh: '优酷', en: 'Youku', hosts: ['youku.com'], status: 'unreachable' },
  { id: 'mgtv', zh: '芒果TV', en: 'Mango TV', hosts: ['mgtv.com'], status: 'unreachable' },
  { id: 'instagram', zh: 'Instagram', en: 'Instagram', hosts: ['instagram.com'], status: 'untested' },
  { id: 'twitter', zh: 'X（推特）', en: 'X (Twitter)', hosts: ['x.com', 'twitter.com', 't.co'], status: 'untested' },
  { id: 'facebook', zh: 'Facebook', en: 'Facebook', hosts: ['facebook.com', 'fb.watch', 'fb.com'], status: 'untested' },
  { id: 'dailymotion', zh: 'Dailymotion', en: 'Dailymotion', hosts: ['dailymotion.com', 'dai.ly'], status: 'untested' },
  { id: 'twitch', zh: 'Twitch', en: 'Twitch', hosts: ['twitch.tv'], status: 'untested' },
  { id: 'snapchat', zh: 'Snapchat', en: 'Snapchat', hosts: ['snapchat.com'], status: 'untested' },
  { id: 'pinterest', zh: 'Pinterest', en: 'Pinterest', hosts: ['pinterest.com', 'pin.it'], status: 'untested' },
  { id: 'vk', zh: 'VK', en: 'VK', hosts: ['vk.com', 'vkvideo.ru'], status: 'untested' },
  { id: 'niconico', zh: 'niconico', en: 'Niconico', hosts: ['nicovideo.jp', 'nico.ms'], status: 'untested' },
  { id: 'rutube', zh: 'RuTube', en: 'RuTube', hosts: ['rutube.ru'], status: 'untested' },
  { id: 'zhihu', zh: '知乎', en: 'Zhihu', hosts: ['zhihu.com'], status: 'untested' },
  { id: 'tencent-video', zh: '腾讯视频', en: 'Tencent Video', hosts: ['v.qq.com'], status: 'untested' },
  { id: 'cctv', zh: '央视网', en: 'CCTV', hosts: ['cctv.com'], status: 'untested' },
  { id: 'cgtn', zh: 'CGTN', en: 'CGTN', hosts: ['cgtn.com'], status: 'untested' },
  { id: 'douyu', zh: '斗鱼', en: 'Douyu', hosts: ['douyu.com'], status: 'extractor-failed' },
  { id: 'huya', zh: '虎牙', en: 'Huya', hosts: ['huya.com'], status: 'untested' },
];

const URL_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/;

export function extractShareUrl(text) {
  const m = URL_RE.exec(String(text || ''));
  if (!m) return null;
  const url = m[0];
  /* loopnight38: balance, not presence — 'x.com/a(b))' kept both
     closers because one '(' existed anywhere; '(see x.com/a)'
     needs the unmatched closer dropped.
     loop138: split() recount per trimmed closer was quadratic
     (a pasted 20k-closer share text blocked sites ~3.9s in this
     server extractor, the mlExtractUrl twin); count once, walk an
     end pointer, same decisions. */
  const counts = { '(': 0, ')': 0, '[': 0, ']': 0 };
  for (const ch of url) if (ch in counts) counts[ch]++;
  let end = url.length;
  while (end > 0) {
    const last = url[end - 1];
    if ('.,;:!?，。；：！？、\'’”»…'.includes(last)) { end--; continue; }
    if (last === ')' && counts[')'] > counts['(']) { counts[')']--; end--; continue; }
    if (last === ']' && counts[']'] > counts['[']) { counts[']']--; end--; continue; }
    break;
  }
  return url.slice(0, end) || null;
}

export function identifyMediaPlatform(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/\.$/, ''); } catch { return null; } /* loop122: trailing-dot FQDN is the same host */
  for (const p of MEDIA_PLATFORMS) {
    if (p.hosts.some((d) => host === d || host.endsWith(`.${d}`))) return p;
  }
  return null;
}

/** Same hijack guard as the TG gateway: share text only (rest <= 60). */
export function detectMediaShare(text) {
  const s = String(text || '').trim();
  if (!s || s.startsWith('/')) return null;
  const url = extractShareUrl(s);
  if (!url) return null;
  const platform = identifyMediaPlatform(url);
  if (!platform) return null;
  if (s.replace(url, '').trim().length > 60) return null;
  return { url, platform };
}

function decodeEntities(s) {
  /* loopnight38: single pass — the chained replaces decoded twice
     ('&amp;lt;' in a title became '<' instead of the literal '&lt;'
     the page author wrote). One regex, each entity decoded once. */
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(s || '')
    .replace(/&(amp|lt|gt|quot|apos|nbsp);|&#(\d+);|&#x([0-9a-fA-F]+);/gi, (m, name, dec, hex) => {
      if (name) return named[name.toLowerCase()];
      const c = dec !== undefined ? +dec : parseInt(hex, 16);
      return c > 0 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : '';
    })
    .replace(/\s+/g, ' ').trim();
}

function metaContent(html, keys) {
  /* loopnight24: linear meta scan (see meta-tags.js) — same
     quadratic-backtracking freeze as four-surfaces, here on a
     user-pasted share link's page (512KB head). */
  const v = metaContentOf(html, keys);
  return v && v.trim() ? decodeEntities(v) : '';
}

export function parseOg(html, baseUrl) {
  const head = String(html || '').slice(0, 512 * 1024);
  let title = metaContent(head, ['og:title', 'twitter:title']);
  if (!title) {
    /* loop136: the regex fallback took the first <title> anywhere —
       inside a script string, comment, template or svg it won over
       the document title, a '>' inside a title attribute broke it,
       and a title over 300 chars was dropped whole instead of
       truncated below. documentTitleOf shares the meta scanner's
       live-span rules. */
    title = decodeEntities(documentTitleOf(head));
  }
  const description = metaContent(head, ['og:description', 'twitter:description', 'description']);
  let image = metaContent(head, ['og:image', 'twitter:image']);
  if (image) {
    try {
      const u = new URL(image, baseUrl);
      // Only https thumbnails ride to the client; anything else is dropped.
      image = u.protocol === 'https:' && !u.username && !u.password ? u.toString() : '';
    } catch { image = ''; }
  }
  return {
    title: truncateChars(title, 200), /* loopnight24 */
    description: truncateChars(description, 300),
    image: image.length > 1000 ? '' : image, /* loopnight24: a sliced URL is a broken URL */
  };
}

/**
 * Preview for one user-pasted URL. Never throws: a failed/blocked
 * metadata fetch still returns the platform verdict so the card can
 * be honest instead of disappearing.
 */
export async function mediaLinkPreview(rawText, fetchFn = ssrfFetch) {
  const det = detectMediaShare(rawText) || (() => {
    const url = extractShareUrl(rawText);
    const platform = url && identifyMediaPlatform(url);
    return platform ? { url, platform } : null;
  })();
  if (!det) return null;
  /* loopnight31: embedded credentials in a pasted share URL must
     not ride the preview fetch (basic-auth to the platform) or
     echo back in the card payload. */
  let url = det.url;
  try { const u = new URL(url); if (u.username || u.password) { u.username = ''; u.password = ''; url = u.toString(); } } catch { /* keep */ }
  const { platform } = det;
  const out = {
    ok: true, url,
    platform: { id: platform.id, zh: platform.zh, en: platform.en, status: platform.status },
    title: '', description: '', image: '', previewOk: false,
  };
  try {
    const res = await fetchFn(url, { timeoutMs: 8000, maxBytes: 512 * 1024, maxRedirects: 4 });
    const ct = String(res.headers?.['content-type'] || res.contentType || '');
    const body = typeof res.body === 'string' ? res.body : String(res.text || '');
    /* loop122: only a 2xx page's OG is the link's preview — a
       404/500/login-wall error body was parsed and sold previewOk. */
    const statusOk = res.status === undefined || (res.status >= 200 && res.status < 300);
    if (statusOk && body && (!ct || /html|xml|text/.test(ct))) {
      const og = parseOg(body, url);
      out.title = og.title; out.description = og.description; out.image = og.image;
      out.previewOk = !!(og.title || og.image);
    }
  } catch { /* preview is best-effort; platform verdict still stands */ }
  return out;
}
