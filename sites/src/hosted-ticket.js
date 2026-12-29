// Hosted ticket signing (decouple D4 leaf, moved verbatim from hosted.js):
// zero ring imports (node:crypto only) so plugin-hosted/tg-bridge no longer
// import the hosted gateway just to sign a ticket. hosted.js re-exports
// signHostedTicket, so existing importers keep their surface.
import { createHmac } from 'node:crypto';

const TICKET_SCOPE = 'hosted-agent';
const TICKET_TTL_MS = 30 * 60 * 1000;

// Sign a hosted ticket in the framework's exact wire format:
// base64url(JSON payload) + "." + base64url(HMAC-SHA256(payload segment)).
// Exported for tests; the framework side verifies with the same key.
// loop115: mirror the framework's segment shape on the signing side.
// String(undefined) used to mint a valid ticket for the shared identity
// bw:undefined; an invalid uid/botId now returns null (the existing
// no-key contract) and the framework 401s the empty header fail-closed.
const UID_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const BOT_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
function segmentOf(value, re) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    value = String(value);
  }
  return typeof value === 'string' && re.test(value) && value !== '.' && value !== '..' ? value : null;
}

export function signHostedTicket(cfg, { uid, botId } = {}) {
  const key = cfg && typeof cfg.hostedTicketKey === 'string' ? cfg.hostedTicketKey : '';
  if (!key) return null;
  const uidSegment = segmentOf(uid, UID_SEGMENT_RE);
  if (!uidSegment) return null;
  const botSegment = botId === undefined || botId === null || botId === '' ? null : segmentOf(botId, BOT_SEGMENT_RE);
  if (botId !== undefined && botId !== null && botId !== '' && !botSegment) return null;
  const payload = {
    uid: uidSegment,
    ...(botSegment ? { botId: botSegment } : {}),
    exp: Date.now() + TICKET_TTL_MS,
    scope: TICKET_SCOPE,
  };
  const segment = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', key).update(segment).digest('base64url');
  return `${segment}.${signature}`;
}
