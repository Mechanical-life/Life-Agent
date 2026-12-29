// Post-login return target (loopnight101): one validator + one gate
// builder for every surface. Before this, only the market/component/
// OAuth-authorize entries carried ?next= — the chat/community/dm/
// group/account sign-in gates dropped the destination entirely, so a
// deep link (chat prefill, group room, wallet) opened signed-out
// landed in a fresh conversation after login, and the register /
// forgot / OAuth legs of the login page dropped a next they were
// handed. Competitor behaviour (Telegram/ChatGPT/GitHub): sign-in
// always returns to the page that asked for it.
// Only our own surfaces are honoured — root domain or a subdomain,
// https (http in dev), no embedded credentials — so this can never
// become an open redirect. Auth-entry paths themselves are refused
// as destinations (a next pointing back at the login page loops).
import { isSegShape, langForSeg } from './pathmap.js'; /* loop121 */
const ENTRY_PATH = /^\/(login|register|forgot|logout|qr-login)(\/verify)?$/;
/* loop121: the entry check ran on the raw pathname only, so every
   canonical spelling of the sign-in surface slipped past it —
   /account/<seg>/login|register|forgot|logout (the form gates
   themselves mint), auth-host /<seg>/, /logout/, //login, /%6cogin —
   and signedInLanding bounced a signed-in user back onto the login
   page its comment says cannot happen. Conversely ACCOUNT_ENTRY
   refused ANY /account/<one-segment>, so a legacy /account/wallet
   gate dest was silently dropped. Normalize once (decode, collapse
   slashes, strip trailing slash), strip one /<target>/<seg> prefix
   when the segment is a known language, then judge the inner path;
   the account segment root is an entry only when its segment is a
   known language. */
function entryInner(p) {
  let s = p;
  try { s = decodeURIComponent(s); } catch { /* keep raw */ }
  s = s.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  const m = /^\/([a-z]+)\/([^/]+)(\/.*)?$/.exec(s);
  if (m && isSegShape(m[2]) && langForSeg(m[2])) {
    if (!m[3]) return m[1] === 'account' ? '/' : s; /* segment root */
    s = m[3].replace(/\/+$/, '') || '/';
  }
  return s;
}
export function safeNextUrl(ctx, raw) {
  /* loopnight101: cap was 500 — a real OAuth authorize URL (client_id
     + redirect_uri + scope + state + PKCE challenge) exceeds it, so
     the authorize gate's next was silently dropped and consent never
     resumed after login. 2000 still bounds the hidden field/cookie. */
  if (!raw || typeof raw !== 'string' || raw.length > 2000) return '';
  let u;
  try { u = new URL(raw); } catch { return ''; }
  const root = String(ctx?.cfg?.rootDomain || ctx?.rootDomain || 'botswork.me').toLowerCase();
  const host = u.hostname.toLowerCase();
  if (host !== root && !host.endsWith(`.${root}`)) return '';
  if (u.username || u.password) return '';
  if (u.protocol !== 'https:' && !(ctx?.cfg?.mode !== 'production' && u.protocol === 'http:')) return '';
  /* loop121: a non-default port is a different service on the same
     host — generated nexts never carry one (dev http excepted). */
  if (u.port && ctx?.cfg?.mode === 'production') return '';
  const p = u.pathname;
  const inner = entryInner(p);
  if (ENTRY_PATH.test(inner)) return '';
  if (/^\/account\/[^/]+$/.test(p.replace(/\/+$/, ''))
    && isSegShape(p.split('/')[2]) && langForSeg(p.split('/')[2])) return '';
  /* auth subdomain root is the login page itself (loop121: its
     /<seg>/ spelling too) */
  const label = host === root ? '' : host.slice(0, -(root.length + 1));
  if ((label === 'auth' || label === 'cn.auth')
    && (p === '/' || p === '' || (/^\/[^/]+\/?$/.test(p))
      && isSegShape(p.split('/')[1]) && langForSeg(p.split('/')[1]))) return '';
  return u.toString();
}
// The destination a sign-in gate should return to: the page being
// opened (GET), or for a form POST the page that submitted it
// (Referer, validated the same way) — never the POST endpoint
// itself, which has no page to land on.
export function gateDest(ctx) {
  const method = String(ctx?.req?.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    const url = String(ctx?.req?.url || '');
    /* loop121: '/\evil.com' — URL parsing folded it to a // path on
       our host; refuse the backslash form outright like '//'. */
    if (url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\') && ctx?.selfOrigin) {
      return safeNextUrl(ctx, ctx.selfOrigin + url);
    }
    return '';
  }
  return safeNextUrl(ctx, String(ctx?.req?.headers?.referer || ''));
}
// Cross-surface gate (chat/community/dm/groups -> auth surface).
export function loginGateUrl(ctx) {
  const dest = gateDest(ctx);
  return `${ctx.links.auth}/${dest ? `?next=${encodeURIComponent(dest)}` : ''}`;
}
// Same-surface gate (account/wallet/subscription -> login page):
// root-relative so the path-style rewrite exit segments it.
export function selfGateUrl(ctx) {
  const dest = gateDest(ctx);
  return `/${dest ? `?next=${encodeURIComponent(dest)}` : ''}`;
}
export const nextQuery = (next, first = false) => (next ? `${first ? '?' : '&'}next=${encodeURIComponent(next)}` : '');
