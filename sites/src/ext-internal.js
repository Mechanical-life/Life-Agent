// External-connections internal JSON face (A2A+MCP P0/P1; design
// a2a-mcp-design-2026-11-27 §一/§3): botwork-ext's ONLY path into the books.
// Same access discipline as the billing/shop internal faces: loopback peer +
// shared-secret header (x-bw-internal-secret), fail-closed when unconfigured.
// Everything behind this face is implemented by the hosted gateway's ext run
// service (src/hosted.js) and the OAuth book (src/oauth-as.js) — this module
// is routing, shape checks and audit only. Callers always name a site uid;
// TG-only subjects have no external face in phase 1 (design §2.2).
import { timingSafeEqual } from 'node:crypto';
import { isLoopbackIp } from './client-ip.js'; /* loopnight32 */
import { audit } from './db.js';
import { siteSubject } from './billing.js';
import { createExtRunService } from './hosted.js';
import { introspectToken } from './oauth-as.js';

export const EXT_INTERNAL_PREFIX = '/internal/ext';
const BODY_CAP = 256 * 1024;

/* loopnight32: numeric loopback (client-ip) — expanded/mapped forms
   (0:0:…:1, ::ffff:7f00:1) were refused here while the central
   internal gate accepted them; one definition everywhere. */
const isLoopback = isLoopbackIp;
const secretEq = (a, b) => {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
};

// Error-code → HTTP status for the admission/run faces. The code strings are
// the design §3.4 vocabulary; botwork-ext translates them into MCP results.
const ERR_STATUS = {
  not_found: 404, invalid_input: 400, quota_active_run: 429, quota_daily: 429,
  model_locked: 403, insufficient_credits: 402, approval_pending: 409,
  upstream_unavailable: 502,
  // Phase-2 chain gates + direct-endpoint availability (§3.4/§3.5).
  chain_depth_exceeded: 403, chain_loop_suspected: 409, chain_budget_exceeded: 429,
  ai_unavailable: 502, byok_required: 502,
  // Phase-2B workspace quotas (§4.2): single-file and per-sandbox caps.
  quota_exceeded: 413,
};

export function createExtInternal({ db, cfg } = {}) {
  const svc = createExtRunService({ db, cfg });
  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  }
  async function readBody(req, cap = BODY_CAP) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > cap) return null; chunks.push(c); }
    /* loopnight13: non-object JSON = bad body (null), same as parse failure. */ try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
  }
  // The gateway forwards the client capability table's depth cap with
  // each admission (phase-2 design §七/§10.6); anything not a finite
  // number is simply absent, never a cap of its own.
  const clientMaxDepthOf = (body) => (body && body.clientMaxDepth !== null && body.clientMaxDepth !== undefined
    && Number.isFinite(Number(body.clientMaxDepth)) ? Number(body.clientMaxDepth) : null);
  const uidOf = (src) => {
    const n = Number(src?.uid);
    return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : null; /* loopnight32 */
  };
  /* loopnight32: ERR_STATUS['constructor'] is a function — send()
     with a function status threw. Own-property lookup only. */
  const fail = (res, r) => send(res, Object.prototype.hasOwnProperty.call(ERR_STATUS, r.error) ? ERR_STATUS[r.error] : 400, { ok: false, error: String(r.error || 'error').slice(0, 64) });
  const capStr = (v, n = 256) => (typeof v === 'string' ? v.slice(0, n) : ''); /* loopnight32: shape+caps on caller strings */
  const auditActor = (v) => `ext:${capStr(v, 128).replace(/[^A-Za-z0-9._:@-]/g, '_')}`;

  async function handle(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname;
    if (!cfg.shopInternalSecret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    if (!isLoopback(req.socket?.remoteAddress)) { send(res, 403, { ok: false, error: 'forbidden' }); return true; }
    if (!secretEq(req.headers['x-bw-internal-secret'], cfg.shopInternalSecret)) { send(res, 401, { ok: false, error: 'unauthorized' }); return true; }
    const q = url.searchParams;

    // Token introspection for the resource server (design §2.1): the AS is
    // the only token oracle; the gateway's ≤30 s cache sits in front of this.
    if (req.method === 'POST' && path === `${EXT_INTERNAL_PREFIX}/introspect`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const view = introspectToken(db, capStr(body.token, 4096)); /* loopnight32 */
      return send(res, 200, { ok: true, ...view });
    }

    if (req.method === 'GET' && path === `${EXT_INTERNAL_PREFIX}/bots`) {
      const uid = uidOf({ uid: q.get('uid') });
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const bots = await svc.listBots(uid);
      return send(res, 200, { ok: true, bots });
    }

    // Agent registry cut (phase-2 design §2/§3.1): the directory every
    // external face reads — same rows the A2A Card face will map.
    if (req.method === 'GET' && path === `${EXT_INTERNAL_PREFIX}/agents`) {
      const uid = uidOf({ uid: q.get('uid') });
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const agents = await svc.listAgents(uid);
      return send(res, 200, { ok: true, agents });
    }

    // Ask an agent one light round (phase-2 design §3.1). The service
    // holds the sync window server-side; a degraded ask answers
    // state 'running' with its runId and the run tools take over.
    if (req.method === 'POST' && path === `${EXT_INTERNAL_PREFIX}/ask`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const uid = uidOf(body);
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.askAgent({
        userId: uid,
        clientId: capStr(body.clientId, 128),
        surface: capStr(body.surface, 32) || 'mcp',
        botRef: capStr(body.agentRef || body.botRef, 256),
        message: typeof body.message === 'string' ? body.message : '',
        newSession: body.newSession === true,
        chainRef: capStr(body.chainRef, 256),
        clientMaxDepth: clientMaxDepthOf(body),
      });
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, ...r });
    }

    // Ask a model tier directly (phase-2 design §1.3/§3.1): the bare
    // endpoint, explicitly NOT an agent — no session, no memory.
    if (req.method === 'POST' && path === `${EXT_INTERNAL_PREFIX}/ask-model`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const uid = uidOf(body);
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.askModel({
        userId: uid,
        clientId: capStr(body.clientId, 128),
        surface: capStr(body.surface, 32) || 'mcp',
        tier: capStr(body.tier, 64),
        message: typeof body.message === 'string' ? body.message : '',
        chainRef: capStr(body.chainRef, 256),
        clientMaxDepth: clientMaxDepthOf(body),
      });
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, ...r });
    }

    if (req.method === 'GET' && path === `${EXT_INTERNAL_PREFIX}/plugins`) {
      const uid = uidOf({ uid: q.get('uid') });
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.listPlugins(uid, String(q.get('botRef') || '').slice(0, 256));
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, plugins: r.plugins });
    }

    if (req.method === 'POST' && path === `${EXT_INTERNAL_PREFIX}/runs`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const uid = uidOf(body);
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.startRun({
        userId: uid,
        clientId: capStr(body.clientId, 128),
        surface: capStr(body.surface, 32) || 'mcp',
        botRef: capStr(body.botRef, 256),
        task: typeof body.task === 'string' ? body.task : '',
        inputRefs: Array.isArray(body.inputRefs) ? body.inputRefs.slice(0, 64) : [], /* loopnight32 */
        idempotencyKey: capStr(body.idempotencyKey, 256),
        newSession: body.newSession === true,
        chainRef: capStr(body.chainRef, 256),
        clientMaxDepth: clientMaxDepthOf(body),
        language: capStr(body.language, 32),
      });
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, runId: r.runId, state: r.state, ...(r.deduplicated ? { deduplicated: true } : {}) });
    }

    // External workspace (phase-2 design §4.2/§4.5/§10.5): the per-
    // (subject, client) file sandbox behind the `files` scope. Storage,
    // path discipline and quotas live in the ext run service; this face
    // is routing + shape checks only. The write route's body cap is
    // raised past the single-file quota (10 MB + JSON overhead) — the
    // generic 256 KB cap would make the quota unreachable.
    if (req.method === 'GET' && path === `${EXT_INTERNAL_PREFIX}/workspace`) {
      const uid = uidOf({ uid: q.get('uid') });
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.workspaceList(uid, String(q.get('clientId') || '').slice(0, 128), String(q.get('path') || '').slice(0, 1024));
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, ...r });
    }
    if (req.method === 'GET' && path === `${EXT_INTERNAL_PREFIX}/workspace/file`) {
      const uid = uidOf({ uid: q.get('uid') });
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.workspaceRead(uid, String(q.get('clientId') || '').slice(0, 128), String(q.get('path') || '').slice(0, 1024));
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, ...r });
    }
    if (req.method === 'POST' && path === `${EXT_INTERNAL_PREFIX}/workspace/file`) {
      const body = await readBody(req, 12 * 1024 * 1024);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const uid = uidOf(body);
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.workspaceWrite(uid, capStr(body.clientId, 128), capStr(body.path, 1024), body.content);
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, ...r });
    }
    if (req.method === 'POST' && path === `${EXT_INTERNAL_PREFIX}/workspace/delete`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const uid = uidOf(body);
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.workspaceDelete(uid, capStr(body.clientId, 128), capStr(body.path, 1024));
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, ...r });
    }

    // One-shot tool invocations (MCP-2C bridge): admission rides the
    // framework's tool pipeline through the ext run service — same
    // policy, same approval cards, same action book; this face is
    // routing + shape checks only. The invocation view passes through
    // verbatim (state / result / pendingInterruptId).
    if (req.method === 'POST' && path === `${EXT_INTERNAL_PREFIX}/tool-invocations`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const uid = uidOf(body);
      if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
      const r = await svc.invokeTool({
        userId: uid,
        clientId: capStr(body.clientId, 128),
        botRef: capStr(body.agentRef || body.botRef, 256),
        tool: typeof body.tool === 'string' ? body.tool : '',
        args: body.args,
      });
      if (!r.ok) return fail(res, r);
      return send(res, 200, { ok: true, invocation: r.invocation });
    }

    const invM = path.match(new RegExp(`^${EXT_INTERNAL_PREFIX}/tool-invocations/([^/]+)(?:/(cancel))?$`));
    if (invM) {
      const invocationId = decodeURIComponent(invM[1]).slice(0, 256); /* loopnight32 */
      const action = invM[2] || 'view';
      if (req.method === 'GET' && action === 'view') {
        const uid = uidOf({ uid: q.get('uid') });
        if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
        const r = await svc.toolInvocation(uid, invocationId);
        if (!r.ok) return fail(res, r);
        return send(res, 200, { ok: true, invocation: r.invocation });
      }
      if (req.method === 'POST' && action === 'cancel') {
        const body = await readBody(req);
        if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
        const uid = uidOf(body);
        if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
        const r = await svc.cancelToolInvocation(uid, invocationId);
        if (!r.ok) return fail(res, r);
        audit(db, auditActor(body.clientId), 'ext_tool_invocation_canceled', `${invocationId.slice(0, 256)} subject=${siteSubject(uid)}`); /* loopnight32 */
        return send(res, 200, { ok: true, invocation: r.invocation });
      }
    }

    // A2A bridge (MCP phase-2 P2): botwork-ext's public A2A face
    // reaches the framework's A2A server face ONLY through here —
    // visibility, task ownership bindings, admission gates and
    // settlement all live in the ext run service (hosted.js); this
    // face is routing + shape checks only. The card route answers
    // the framework card for an endorsed agent (public discovery is
    // decided in the service: unlisted refs are not_found here too);
    // the rpc route carries one JSON-RPC request object and returns
    // either the framework's response body (rpcStatus/rpcBody,
    // passed through) or an admission error in the §3.4 vocabulary.
    const a2aM = path.match(new RegExp(`^${EXT_INTERNAL_PREFIX}/a2a/([^/]+)/(card|rpc)$`));
    if (a2aM) {
      const botRef = decodeURIComponent(a2aM[1]);
      if (req.method === 'GET' && a2aM[2] === 'card') {
        const r = await svc.a2aCard(botRef);
        if (!r.ok) return fail(res, r);
        return send(res, 200, { ok: true, card: r.card });
      }
      if (req.method === 'POST' && a2aM[2] === 'rpc') {
        const body = await readBody(req);
        if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
        const uid = uidOf(body);
        if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
        const r = await svc.a2aRpc({
          userId: uid,
          clientId: capStr(body.clientId, 128),
          botRef: botRef.slice(0, 256),
          request: body.request && typeof body.request === 'object' && !Array.isArray(body.request) ? body.request : null,
          a2aVersion: capStr(body.a2aVersion, 32),
        });
        if (!r.ok) return fail(res, r);
        return send(res, 200, { ok: true, rpcStatus: r.rpcStatus || 200, rpcBody: r.rpcBody });
      }
    }

    const runM = path.match(new RegExp(`^${EXT_INTERNAL_PREFIX}/runs/([^/]+)(?:/(status|result|input|cancel))?$`));
    if (runM) {
      const runId = decodeURIComponent(runM[1]).slice(0, 256);
      const action = runM[2] || 'status';
      if (req.method === 'GET' && action === 'status') {
        const uid = uidOf({ uid: q.get('uid') });
        if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
        const r = await svc.runStatus(uid, runId);
        if (!r.ok) return fail(res, r);
        return send(res, 200, { ok: true, ...r });
      }
      if (req.method === 'GET' && action === 'result') {
        const uid = uidOf({ uid: q.get('uid') });
        if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
        const r = await svc.runResult(uid, runId);
        if (!r.ok) return fail(res, r);
        return send(res, 200, { ok: true, ...r });
      }
      if (req.method === 'POST' && action === 'input') {
        const body = await readBody(req);
        if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
        const uid = uidOf(body);
        if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
        const r = await svc.provideInput(uid, runId, typeof body.message === 'string' ? body.message : '');
        if (!r.ok) return fail(res, r);
        audit(db, auditActor(body.clientId), 'ext_run_input', `${runId.slice(0, 256)} subject=${siteSubject(uid)}`);
        return send(res, 200, { ok: true, ...r });
      }
      if (req.method === 'POST' && action === 'cancel') {
        const body = await readBody(req);
        if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
        const uid = uidOf(body);
        if (!uid) { send(res, 400, { ok: false, error: 'bad_subject' }); return true; }
        const r = await svc.cancelRun(uid, runId);
        if (!r.ok) return fail(res, r);
        audit(db, auditActor(body.clientId), 'ext_run_canceled', `${runId.slice(0, 256)} subject=${siteSubject(uid)}`);
        return send(res, 200, { ok: true, ...r });
      }
    }

    send(res, 404, { ok: false, error: 'not_found' });
    return true;
  }

  return handle;
}
