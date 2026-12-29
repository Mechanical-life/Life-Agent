// Account-facts internal JSON face (body-completion B2, 2026-11-29):
// the Telegram AI gateway's path to the SAME per-account run facts the
// website hosted face assembles for every run (accountFactsForRun in
// src/hosted.js — facts-feed batch framework 1.8.25 / sites -47, peer
// roster added 1.8.28 / -49). ONE assembly function, two delivery
// channels: the gateway fetches the finished facts object here and
// passes it through into the framework run body (`accountFacts`), so a
// bot answering on Telegram states its account's connected apps,
// delegable external agents and sibling bots from the same source of
// truth as the same bot answering on the web — never a second,
// drifting assembly on the gateway side.
// Access discipline identical to the billing/shop internal faces:
// loopback peer + shared-secret header (x-bw-internal-secret, the same
// secret the gateway already holds), fail-closed when unconfigured.
// Privacy shape is inherited from the assembly: display names ONLY —
// no client ids, no agent refs, no token material, other accounts
// never visible (every lookup is scoped to the named uid).
import { timingSafeEqual } from 'node:crypto';
import { isLoopbackIp } from './client-ip.js'; /* loopnight32 */
import { accountFactsForRun } from './hosted.js';

export const FACTS_INTERNAL_PREFIX = '/internal/facts';

/* loopnight32: numeric loopback (client-ip) — expanded/mapped forms
   (0:0:…:1, ::ffff:7f00:1) were refused here while the central
   internal gate accepted them; one definition everywhere. */
const isLoopback = isLoopbackIp;
const secretEq = (a, b) => {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
};

export function createFactsInternal({ db, cfg } = {}) {
  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname;
    if (!cfg.shopInternalSecret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    if (!isLoopback(req.socket?.remoteAddress)) { send(res, 403, { ok: false, error: 'forbidden' }); return true; }
    if (!secretEq(req.headers['x-bw-internal-secret'], cfg.shopInternalSecret)) { send(res, 401, { ok: false, error: 'unauthorized' }); return true; }
    const q = url.searchParams;

    // GET /internal/facts/account?uid=<site uid>&selfBot=<fw bot id?>
    // uid is the SITE account id (the same uid the gateway signs its
    // hosted tickets with); selfBot optionally names the run's own
    // framework bot so the roster line can exclude it, exactly like
    // the website face does for its own runs.
    if (req.method === 'GET' && path === `${FACTS_INTERNAL_PREFIX}/account`) {
      const uid = Number(q.get('uid'));
      if (!Number.isInteger(uid) || uid <= 0 || uid > 2147483647) { send(res, 400, { ok: false, error: 'bad_uid' }); return true; } /* loopnight29 */
      const selfBot = String(q.get('selfBot') || '').slice(0, 128); /* loopnight29 */
      try {
        // ctx shape mirrors the website hosted handlers': the assembly
        // reads ctx.db / ctx.cfg and signs framework calls as this
        // user (ctx.user.id) for the owner-scoped roster reads.
        const facts = await accountFactsForRun({ db, cfg, user: { id: uid } }, uid, selfBot);
        return send(res, 200, { ok: true, accountFacts: facts });
      } catch {
        // Assembly failure must never masquerade as "nothing
        // connected": the gateway treats non-200 as "no statement"
        // and omits the field from the run body entirely.
        return send(res, 500, { ok: false, error: 'facts_failed' });
      }
    }

    send(res, 404, { ok: false, error: 'not_found' });
    return true;
  }

  return handle;
}
