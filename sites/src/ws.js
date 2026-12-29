// Community group-chat WS realtime layer (T-35 phase 2, design section 3.1): in-house zero-dependency WebSocket inside the site process.
// The frame codec pattern follows the framework browser/ws proven implementation (handshake/masking/fragmentation/ping-pong/close);
// this file is the site-side independent implementation and does not depend on the framework at runtime. Discipline:
// - at upgrade, authenticate with the session cookie (token_hash checked via auth.getSessionUser; blocked accounts are refused);
// - after the session passes, verify Origin same-origin (T-74: the Origin host must match the request Host; missing means reject),
//   preventing cross-site WebSocket hijacking (CSWSH); the check sits after the session check, so signed-out probes still get 401 as before;
// - signed-out connections are always disconnected with 401 (design section 9.7: group chat requires sign-in; no read-only connections);
// - messages are persisted first (the same write gate as groups.postGroupMessage) and broadcast only after success;
// - before every send, account status and mute are re-read (linkage E2/E3); a blocked sender is rejected and disconnected;
// - presence is broadcast only inside the group; there is no global online list.
import { createHash } from 'node:crypto';
import { getSessionUser, sessionAlive } from './auth.js';
import { parseHost, detectRegion, originMatchesHost } from './region.js';
import {
  getGroup, getMembership, postGroupMessageIdempotent, peekGroupNonce, messageView, msgPerMin,
} from './groups.js';
import { isActiveUser } from './community.js'; /* loop116: presence counts active members only */

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const wsAccept = (key) => createHash('sha1').update(key + WS_GUID).digest('base64');

export function encodeFrame(opcode, payload) {
  const length = payload.length;
  let header;
  if (length < 126) { header = Buffer.alloc(2); header[1] = length; }
  else if (length < 65536) { header = Buffer.alloc(4); header[1] = 126; header.writeUInt16BE(length, 2); }
  else { header = Buffer.alloc(10); header[1] = 127; header.writeBigUInt64BE(BigInt(length), 2); }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

// Attach a channel to an already-upgraded socket (the caller writes 101 first). Protocol violations (e.g. unmasked frames) disconnect immediately.
export function attachWsChannel(socket, handlers) {
  let buffer = Buffer.alloc(0);
  let closed = false;
  /* loopnight16: no heartbeat/idle reaping — half-open sockets (phone
     radio drop, NAT expiry) lingered forever, presence lied, and one
     account could open unbounded connections. Protocol ping every
     30s (browsers auto-pong); any inbound frame refreshes lastSeen;
     90s of silence closes. Slow readers: past 1MB queued, close —
     broadcast to a dead reader otherwise grows memory without bound. */
  let lastSeen = Date.now();
  const heartbeat = setInterval(() => {
    if (closed) return;
    if (Date.now() - lastSeen > 90000) { channel.close(); return; }
    try { socket.write(encodeFrame(0x9, Buffer.alloc(0))); } catch { finish(); }
  }, 30000);
  if (heartbeat.unref) heartbeat.unref();
  let fragments = [];
  let fragmentOpcode = 0;
  let fragmentBytes = 0; /* loopnight13: total reassembly cap (was unbounded) */
  const finish = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    try { socket.end(); } catch { /* already disconnected */ }
    /* loopnight71: onClose broadcasts presence (DB read) — a throw
       here escaped socket/heartbeat handlers as uncaughtException
       and killed the whole sites process for one disconnect. */
    try { handlers.onClose(); } catch (e) { console.error('[botswork-sites] ws onClose failed', e); }
  };
  const channel = {
    get closed() { return closed; },
    sendText(text) { if (closed) return; if (socket.writableLength > 1024 * 1024) { channel.close(); return; } try { socket.write(encodeFrame(0x1, Buffer.from(text, 'utf8'))); } catch { finish(); } },
    sendJson(obj) { this.sendText(JSON.stringify(obj)); },
    close() {
      if (closed) return;
      try { socket.write(encodeFrame(0x8, Buffer.alloc(0))); } catch { /* a failed write still needs cleanup */ }
      finish();
    },
  };
  const dispatch = (opcode, payload) => {
    if (opcode === 0x9) { if (!closed) { try { socket.write(encodeFrame(0xA, payload)); } catch { finish(); } } return; }
    if (opcode === 0xA) return;
    if (opcode === 0x8) { channel.close(); return; }
    if (opcode === 0x1 || opcode === 0x2) {
      /* loopnight13: a handler throw must close this connection, never
         take the process down from inside the socket data handler. */
      try { handlers.onMessage(payload, opcode === 0x1); } catch { channel.close(); }
      return;
    }
    channel.close();
  };
  socket.on('data', (chunk) => {
    if (closed) return;
    lastSeen = Date.now();
    buffer = Buffer.concat([buffer, chunk]);
    /* loopnight33: a partial frame dripped byte-by-byte kept the socket
       (and its buffer) alive past every heartbeat; cap the raw buffer at
       one max frame + header and close beyond it. */
    if (buffer.length > 1024 * 1024 + 16384) { channel.close(); return; }
    for (;;) {
      if (buffer.length < 2) return;
      const first = buffer[0], second = buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      if (first & 0x70) { channel.close(); return; } /* loopnight13: RSV1-3 set = no negotiated extension, protocol error */
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2); offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        const big = buffer.readBigUInt64BE(2);
        if (big > BigInt(16 * 1024 * 1024)) { channel.close(); return; }
        length = Number(big); offset = 10;
      }
      if (!masked) { channel.close(); return; } // client frames must be masked (RFC 6455 section 5.3)
      if (length > 1024 * 1024) { channel.close(); return; } // per-frame cap 1MB (JSON control frames are far below this)
      /* loopnight13: control frames are never fragmented and carry at
         most 125 bytes (RFC 6455 5.5); a fragmented/oversized ping was
         reassembled into the data stream or echoed unbounded. */
      if (opcode >= 0x8 && (!fin || length > 125)) { channel.close(); return; }
      if (buffer.length < offset + 4 + length) return;
      const mask = buffer.subarray(offset, offset + 4);
      const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      buffer = buffer.subarray(offset + 4 + length);
      if (opcode === 0x0) {
        /* loopnight13: continuation without a start, or fragments past
           the 1MB message cap in total, close the connection — before,
           endless 1MB fragments grew memory without bound. */
        if (!fragmentOpcode) { channel.close(); return; }
        fragmentBytes += payload.length;
        if (fragmentBytes > 1024 * 1024) { channel.close(); return; }
        fragments.push(payload);
        if (fin) {
          const whole = Buffer.concat(fragments);
          const op = fragmentOpcode;
          fragments = []; fragmentOpcode = 0; fragmentBytes = 0;
          dispatch(op, whole);
        }
        continue;
      }
      if (!fin && (opcode === 0x1 || opcode === 0x2)) {
        if (fragmentOpcode) { channel.close(); return; } /* new message mid-fragment */
        fragments = [payload]; fragmentOpcode = opcode; fragmentBytes = payload.length; continue;
      }
      if (fragmentOpcode && (opcode === 0x1 || opcode === 0x2)) { channel.close(); return; }
      dispatch(opcode, payload);
      if (closed) return;
    }
  });
  socket.on('close', finish);
  socket.on('error', finish);
  return channel;
}

// —— Send rate (token bucket, per user x per group, parameters on the HQ settings surface) ——
class RateBucket {
  constructor() { this.map = new Map(); }
  take(db, userId, groupId) {
    const cap = msgPerMin(db);
    const key = `${userId}:${groupId}`;
    const now = Date.now();
    let b = this.map.get(key);
    if (!b) {
      /* loopnight13: buckets were never evicted (one entry per
         user x group forever); sweep hour-stale entries past a cap. */
      if (this.map.size > 10000) for (const [k, v] of this.map) if (now - v.last > 3600000) this.map.delete(k);
      b = { tokens: cap, last: now }; this.map.set(key, b);
    }
    b.tokens = Math.min(cap, b.tokens + ((now - b.last) / 60000) * cap);
    b.last = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }
}

// —— Group room Hub ——
export class GroupHub {
  constructor(db) {
    this.db = db;
    /* loopnight21: authorization was checked only at upgrade — a
       blocked / logged-out / password-reset / deleted / expired
       session kept receiving group broadcasts and DM notices and
       stayed in presence indefinitely (send re-read status, receive
       never did). Sweep every minute and close dead sessions;
       handleFrame also re-checks so an active dead conn dies on its
       next frame, not at the sweep. Read-only check: no sliding
       renewal from a merely-open socket. */
    this.revalTimer = setInterval(() => this.revalidate(), 60000);
    if (this.revalTimer.unref) this.revalTimer.unref();
    this.rooms = new Map(); // groupId -> Set<conn>
    /* loopnight117: HTTP-polling members were invisible in presence
       (WS-down room showed 0/stale online while people read and
       posted over HTTP). Poll touches merge into onlineIn with a
       short TTL; the poll cadence is 5s, so 20s tolerates two
       missed polls without lying for long. */
    this.httpSeen = new Map(); // groupId -> Map<userId, ts>
    this.userConns = new Map(); // userId -> Set<conn> (phase-3 DM signaling surface: only pushes "new ciphertext" notices)
    this.bucket = new RateBucket();
  }
  // User-level connection registration: one /ws connection serves both group rooms and DM signaling (design section 3.2: one shared
  // connection, two namespaces). DM notice frames are only {type:'dm'}; bodies always fetch ciphertext over HTTP.
  registerUserConn(conn) {
    if (!this.userConns.has(conn.userId)) this.userConns.set(conn.userId, new Set());
    this.userConns.get(conn.userId).add(conn);
  }
  unregisterUserConn(conn) {
    const set = this.userConns.get(conn.userId);
    if (set) { set.delete(conn); if (!set.size) this.userConns.delete(conn.userId); }
  }
  revalidate() {
    /* loop116: httpSeen entries for groups nobody queries again
       were retained forever (one Map per group ever polled).
       The 60s sweep now ages them out by the same 20s TTL. */
    const now116 = Date.now();
    for (const [gid, http] of [...this.httpSeen]) {
      for (const [uid, ts] of [...http]) if (now116 - ts > 20000) http.delete(uid);
      if (!http.size) this.httpSeen.delete(gid);
    }
    /* loopnight71: runs on a bare interval — one DB throw (busy past
       busy_timeout, disk error) was an uncaughtException taking the
       whole process down, and stopped the sweep for everyone else. */
    for (const set of [...this.userConns.values()]) {
      for (const c of [...set]) {
        try {
          if (c.token && !sessionAlive(this.db, c.token)) c.channel.close();
        } catch (e) { console.error('[botswork-sites] ws revalidate failed', e); }
      }
    }
  }
  notifyUser(userId, obj) {
    /* loop116: one conn's throw starved every later conn of the
       same account (and escaped into HTTP handlers). */
    for (const c of this.userConns.get(userId) || []) {
      try { c.channel.sendJson(obj); } catch (e) { console.error('[botswork-sites] ws notify failed', e); }
    }
  }
  /* loop116: presence is one fact across transports — a member
     fresh over HTTP polling is present even with no socket, and
     vice versa. Join/leave announcements key off this, not off
     whichever transport happened to change. */
  presentIn(groupId, userId) {
    for (const c of this.rooms.get(groupId) || []) if (c.userId === userId) return true;
    const http = this.httpSeen.get(groupId);
    if (!http) return false;
    const ts = http.get(userId);
    if (ts == null) return false;
    if (Date.now() - ts > 20000) { http.delete(userId); if (!http.size) this.httpSeen.delete(groupId); return false; }
    return true;
  }
  onlineIn(groupId) {
    /* loop116: a dissolved room has no presence, however the
       sockets/httpSeen rows linger. */
    const g116 = this.db.prepare('SELECT dissolved_at FROM groups WHERE id = ?').get(groupId);
    if (!g116 || g116.dissolved_at) return [];
    const ids = new Set();
    for (const c of this.rooms.get(groupId) || []) ids.add(c.userId);
    const http = this.httpSeen.get(groupId);
    if (http) {
      const now = Date.now();
      for (const [uid, ts] of [...http]) {
        if (now - ts > 20000) http.delete(uid); else ids.add(uid);
      }
      if (!http.size) this.httpSeen.delete(groupId);
    }
    if (!ids.size) return [];
    /* loopnight117: presence counted conns whose membership was
       already gone (self-leave over HTTP never evicted the socket,
       so a departed member stayed "online" and kept receiving the
       private room's broadcasts). Only current members count.
       loop116: only ACTIVE members count (a blocked account kept
       showing online via httpSeen after closeUser), and the
       member/handle lookups are batched in chunks — authorOf per
       uid was ~49ms per call at 1500 online, paid 2-3x per poll
       and twice per group card. Chunking also keeps the IN list
       far from SQLite's bound-variable limit at the 2000 member
       cap. Order and handle-null shape are unchanged. */
    const idList = [...ids];
    const memberIds = new Set();
    const handles = new Map();
    for (let i = 0; i < idList.length; i += 400) {
      const chunk = idList.slice(i, i + 400);
      const ph = chunk.map(() => '?').join(',');
      for (const r of this.db.prepare(
        `SELECT m.user_id AS user_id FROM group_members m JOIN users u ON u.id = m.user_id
          WHERE m.group_id = ? AND u.status = 'active' AND m.user_id IN (${ph})`
      ).all(groupId, ...chunk)) memberIds.add(r.user_id);
      for (const r of this.db.prepare(
        `SELECT p.user_id AS user_id, p.handle AS handle FROM community_profiles p
          JOIN users u ON u.id = p.user_id WHERE p.user_id IN (${ph})`
      ).all(...chunk)) handles.set(r.user_id, r.handle);
    }
    const seen = new Map();
    for (const uid of ids) {
      if (!memberIds.has(uid)) continue;
      seen.set(uid, { userId: uid, handle: handles.has(uid) ? handles.get(uid) : null });
    }
    return [...seen.values()];
  }
  /* loopnight117: record an HTTP poll/send as presence; a member
     appearing this way is announced to the WS room at once (their
     departure ages out by TTL — no leave frame, same as a phone
     radio drop). Returns the merged online list for the poller. */
  touchHttp(groupId, userId) {
    /* loop116: touchHttp trusted its callers — a non-member (or
       blocked/dissolved) touch recorded httpSeen and broadcast a
       phantom member-join for someone onlineIn then filtered
       out. Presence may only be recorded for an active member
       of a live group; everyone else just reads the list. */
    if (!Number.isSafeInteger(groupId) || groupId <= 0
      || !Number.isSafeInteger(userId) || userId <= 0) return [];
    const g116 = getGroup(this.db, groupId);
    if (!g116 || g116.dissolved_at || !getMembership(this.db, groupId, userId)
      || !isActiveUser(this.db, userId)) return this.onlineIn(groupId);
    const was = this.presentIn(groupId, userId);
    if (!this.httpSeen.has(groupId)) this.httpSeen.set(groupId, new Map());
    this.httpSeen.get(groupId).set(userId, Date.now());
    if (!was) {
      this.broadcast(groupId, { type: 'member', groupId, event: 'join', userId });
      this.broadcastPresence(groupId);
    }
    return this.onlineIn(groupId);
  }
  forgetHttp(groupId, userId) {
    const http = this.httpSeen.get(groupId);
    if (http) { http.delete(userId); if (!http.size) this.httpSeen.delete(groupId); }
  }
  /* loopnight117: HQ block/ban deleted sessions but the live socket
     kept receiving room broadcasts and counting as online until the
     60s revalidate sweep. Close every conn of the account now. */
  closeUser(userId) {
    /* loop116: closing the sockets left httpSeen behind — a
       banned/blocked account stayed "online" for the 20s TTL
       (and the dropConn presence frame still counted them).
       Forget HTTP presence first, then close; rooms where the
       account was HTTP-only get a presence refresh too. */
    const httpOnly = [];
    for (const [gid, http] of [...this.httpSeen]) {
      if (http.delete(userId)) {
        if (!http.size) this.httpSeen.delete(gid);
        httpOnly.push(gid);
      }
    }
    const connRooms = new Set();
    for (const c of [...(this.userConns.get(userId) || [])]) {
      for (const gid of c.rooms) connRooms.add(gid);
      try { c.channel.close(); } catch { /* already gone */ }
    }
    for (const gid of httpOnly) if (!connRooms.has(gid)) this.broadcastPresence(gid);
  }
  broadcast(groupId, obj, except = null) {
    /* loopnight71: one recipient's throw starved every later
       recipient of the message and escaped into HTTP handlers. */
    for (const c of this.rooms.get(groupId) || []) {
      if (c === except) continue;
      try { c.channel.sendJson(obj); } catch (e) { console.error('[botswork-sites] ws broadcast failed', e); }
    }
  }
  broadcastPresence(groupId, except = null) {
    /* loopnight71: onlineIn reads the DB; presence is best-effort
       and must never fail the join/leave/evict that triggered it. */
    try { this.broadcast(groupId, { type: 'presence', groupId, online: this.onlineIn(groupId) }, except); }
    catch (e) { console.error('[botswork-sites] ws presence failed', e); }
  }
  addToRoom(conn, groupId) {
    if (!this.rooms.has(groupId)) this.rooms.set(groupId, new Set());
    this.rooms.get(groupId).add(conn);
    conn.rooms.add(groupId);
  }
  removeFromRoom(conn, groupId, { silent = false } = {}) {
    const room = this.rooms.get(groupId);
    if (room) { room.delete(conn); if (!room.size) this.rooms.delete(groupId); }
    conn.rooms.delete(groupId);
    if (!silent) this.broadcastPresence(groupId);
  }
  dropConn(conn) {
    /* loopnight71: a throw mid-loop left the conn in its remaining
       rooms (ghost presence) and skipped unregisterUserConn, so the
       per-account connection cap leaked permanently. */
    for (const gid of [...conn.rooms]) {
      try {
        this.removeFromRoom(conn, gid, { silent: true });
        /* loopnight117: a disconnect never sent the member 'leave'
           an explicit leave frame sends — and one tab closing while
           another stayed still churned presence. Announce only when
           the account's last conn in the room is gone. */
        /* loop116: a socket closing while the same account was
           fresh over HTTP polling announced 'leave' in the same
           breath as a presence list still counting them (the
           room pull on connect touches httpSeen, so this hit
           ordinary tab closes). Still present = no leave. */
        if (!this.presentIn(gid, conn.userId)) {
          this.broadcast(gid, { type: 'member', groupId: gid, event: 'leave', userId: conn.userId });
          this.broadcastPresence(gid);
        }
      } catch (e) { console.error('[botswork-sites] ws dropConn failed', e); conn.rooms.delete(gid); }
    }
  }
  // After handling such as a kick/mute, HQ or group moderators may ask online connections to refresh membership state: a kicked user leaves the room at once and is notified.
  evict(groupId, userId, reason = 'kicked') {
    this.forgetHttp(groupId, userId); /* loopnight117: poll presence must not resurrect an evicted member */
    for (const c of [...(this.rooms.get(groupId) || [])]) {
      if (c.userId === userId) {
        /* loop116: one conn's throw aborted the eviction — the
           kicked account stayed in the room on every conn and no
           presence frame went out. */
        try { c.channel.sendJson({ type: 'member', groupId, event: reason, userId }); }
        catch (e) { console.error('[botswork-sites] ws evict failed', e); }
        this.removeFromRoom(c, groupId, { silent: true });
      }
    }
    this.broadcastPresence(groupId);
  }

  handleFrame(conn, raw) {
    /* loopnight16: only 'send' was rate-limited — join/leave/ping
       floods each broadcast presence to the whole room (one frame in,
       N frames out). Control frames get a generous per-connection
       bucket (client ping is 25s; join is once per reconnect). */
    const nowMs = Date.now();
    if (!conn.ctlWindow || nowMs - conn.ctlWindow > 60000) { conn.ctlWindow = nowMs; conn.ctlCount = 0; }
    conn.ctlCount = (conn.ctlCount || 0) + 1;
    if (conn.ctlCount > 120) { conn.channel.sendJson({ type: 'error', code: 'rate_limited' }); return; }
    if (conn.token && !sessionAlive(this.db, conn.token)) { conn.channel.close(); return; } /* loopnight21 */
    let f;
    try { f = JSON.parse(raw); } catch { conn.channel.sendJson({ type: 'error', code: 'bad_frame' }); return; }
    /* loopnight13: JSON 'null' parses fine, then f.groupId threw inside
       the socket data handler — uncaught, one signed-in frame killed
       the whole sites process. Non-object frames are bad_frame. */
    if (!f || typeof f !== 'object' || Array.isArray(f)) { conn.channel.sendJson({ type: 'error', code: 'bad_frame' }); return; }
    const db = this.db;
    /* loopnight33: groupId '1e3'/1.5/Infinity coerced into a different
       (or phantom) room key. Integer ids only. */
    /* loop116: Number() coercion let true/[101]/'0x65'/'101e0'
       address a room. A room id is a positive safe integer, as a
       JSON number or a canonical decimal string. */
    const groupId = (Number.isSafeInteger(f.groupId) && f.groupId > 0) ? f.groupId
      : (typeof f.groupId === 'string' && /^[1-9]\d*$/.test(f.groupId)
        && Number.isSafeInteger(Number(f.groupId))) ? Number(f.groupId) : 0;
    if ((f.type === 'join' || f.type === 'send' || f.type === 'leave') && !groupId) {
      conn.channel.sendJson({ type: 'error', code: 'bad_frame' }); return;
    }
    if (f.type === 'ping') { conn.channel.sendJson({ type: 'pong' }); return; }
    if (f.type === 'join' || f.type === 'send') {
      const g = getGroup(db, groupId);
      if (!g || g.dissolved_at) { conn.channel.sendJson({ type: 'error', code: 'gone', groupId }); return; }
      const m = getMembership(db, groupId, conn.userId);
      // Private-group non-members get the same gone shape as "group does not exist" (E13: existence never leaks); official-group non-members get not_member (existence is public and they can be guided to join).
      if (!m && g.kind === 'private') { conn.channel.sendJson({ type: 'error', code: 'gone', groupId }); return; }
      if (!m) { conn.channel.sendJson({ type: 'error', code: 'not_member', groupId }); return; }
      /* loop116: presence/receive never re-read account status —
         a blocked member with a tokenless/stale conn joined and
         counted online (send already failed closed in the write
         gate). Blocked sessions are dead at upgrade, so no
         legitimate join changes. */
      if (!isActiveUser(db, conn.userId)) {
        conn.channel.sendJson({ type: 'error', code: 'blocked', groupId });
        conn.channel.close();
        return;
      }
      if (f.type === 'join') {
        const wasIn = conn.rooms.has(groupId);
        /* loop116: already present over HTTP/another conn is not
           a new arrival — no second member-join announcement. */
        const wasPresent = this.presentIn(groupId, conn.userId);
        this.addToRoom(conn, groupId);
        conn.channel.sendJson({ type: 'joined', groupId, memberEpoch: g.member_epoch, online: this.onlineIn(groupId) });
        if (!wasIn) {
          if (!wasPresent) this.broadcast(groupId, { type: 'member', groupId, event: 'join', userId: conn.userId }, conn);
          this.broadcastPresence(groupId, conn); /* loopnight117: joined already carried the list to the joiner */
        }
        return;
      }
      /* loopnight22: nonce ack. A retry of an already-landed send
         (same nonce, either transport) answers with the same row and
         consumes no rate budget; a fresh send broadcasts to the room
         and acks the sender with its nonce so the client can settle
         exactly that pending draft. Errors carry the nonce too —
         before, the draft was already cleared when the error frame
         arrived and the text was gone. */
      const nonce = typeof f.nonce === 'string' ? f.nonce.slice(0, 128) : ''; /* loopnight33: echo cap */
      const dup = peekGroupNonce(db, groupId, conn.userId, nonce);
      if (dup) {
        conn.channel.sendJson({ type: 'msg', groupId, nonce, message: messageView(db, dup) });
        return;
      }
      // send: pass the rate bucket first, then the persistence write gate (status/mute/length are all inside the gate); broadcast only after success.
      if (!this.bucket.take(db, conn.userId, groupId)) {
        conn.channel.sendJson({ type: 'error', code: 'rate_limited', groupId, nonce });
        return;
      }
      let row;
      try {
        row = postGroupMessageIdempotent(db, groupId, conn.userId, f.body, nonce).row;
      } catch (e) {
        /* loopnight33: raw e.message rode to the client — a storage error
           would leak its text as the error code. Known codes only. */
        const code = ['gone', 'not_member', 'blocked', 'muted', 'empty', 'too_long', 'full'].includes(e.message) ? e.message : 'send_failed';
        conn.channel.sendJson({ type: 'error', code, groupId, nonce });
        if (e.message === 'blocked') conn.channel.close(); // A2: a blocked connection is rejected on its next message and disconnected
        return;
      }
      /* loopnight117: send auto-joined the room silently — others'
         online count stayed stale until the next join/leave and the
         sender never got the online list. Announce like a join. */
      if (!conn.rooms.has(groupId)) {
        const wasPresent116 = this.presentIn(groupId, conn.userId); /* loop116: no duplicate join */
        this.addToRoom(conn, groupId);
        if (!wasPresent116) this.broadcast(groupId, { type: 'member', groupId, event: 'join', userId: conn.userId }, conn);
        this.broadcastPresence(groupId, conn);
        conn.channel.sendJson({ type: 'presence', groupId, online: this.onlineIn(groupId) });
      }
      this.broadcast(groupId, { type: 'msg', groupId, message: messageView(db, row) }, conn);
      conn.channel.sendJson({ type: 'msg', groupId, nonce, message: messageView(db, row) });
      return;
    }
    if (f.type === 'leave') {
      if (conn.rooms.has(groupId)) {
        this.removeFromRoom(conn, groupId, { silent: true });
        /* loopnight33: one tab leaving broadcast 'leave' while the same
           user stayed present on another connection. Only announce when
           no connection of theirs remains in the room. */
        /* loop116: same transport-merge as dropConn — leaving
           the socket while fresh over HTTP is not a departure. */
        if (!this.presentIn(groupId, conn.userId)) this.broadcast(groupId, { type: 'member', groupId, event: 'leave', userId: conn.userId });
        this.broadcastPresence(groupId);
      }
      return;
    }
    conn.channel.sendJson({ type: 'error', code: 'bad_frame' });
  }
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    try { out[part.slice(0, i).trim()] = decodeURIComponent(raw); } /* loopnight12: malformed % must not throw */
    catch { out[part.slice(0, i).trim()] = raw; }
  }
  return out;
}
const rejectUpgrade = (socket, status, text) => {
  try { socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${text}`); } catch { /* noop */ }
  socket.destroy();
};

// Upgrade entry (handed over by server.js's server.on('upgrade')): serves the community subdomain's /ws,
// and — since T-116 batch 4 — the bare domain's /ws too (the path-style messages surface lives there;
// the client scripts address /ws on whatever host served the page).
// Returning true means taken over (success or failure); false means unrelated to this layer and the caller destroys the socket itself.
export function handleGroupUpgrade(req, socket, head, { db, cfg, hub }) {
  let url;
  try { url = new URL(req.url, 'http://internal'); } catch { return false; }
  if (url.pathname !== '/ws') return false;
  const parsed = parseHost(req.headers.host || '', cfg.rootDomain);
  if (parsed.site !== 'community' && !parsed.isRoot) return false;
  // Region anti-bypass follows the same policy as the HTTP surface: WS connections whose shape/region mismatch are rejected directly (WS cannot 302).
  // The bare domain carries no region shape anymore (path-style layer), so the check applies to subdomain shapes only.
  if (!parsed.local && !parsed.isRoot) {
    const region = detectRegion(req, cfg);
    if (parsed.prefix && region !== 'cn') { rejectUpgrade(socket, 403, 'Forbidden'); return true; }
    if (!parsed.prefix && region === 'cn') { rejectUpgrade(socket, 403, 'Forbidden'); return true; }
  }
  const key = req.headers['sec-websocket-key'];
  /* loopnight33: any non-empty key was accepted — RFC 6455 keys are
     base64 of 16 bytes; a malformed key means a non-browser probe or a
     broken client, and a present-but-wrong version is not v13 framing. */
  const keyOk = typeof key === 'string' && /^[A-Za-z0-9+/]{22}==$/.test(key.trim());
  const ver = req.headers['sec-websocket-version'];
  if (!keyOk || (ver !== undefined && String(ver).trim() !== '13')
    || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    rejectUpgrade(socket, 400, 'Bad Request');
    return true;
  }
  const token = parseCookies(req).bw_session || '';
  const userRow = getSessionUser(db, token);
  if (!userRow) { rejectUpgrade(socket, 401, 'Unauthorized'); return true; }
  /* loopnight16: per-account connection cap (multi-device + tabs is
     single digits; unbounded sockets were a memory lever). */
  if ((hub.userConns.get(userRow.id)?.size || 0) >= 12) { rejectUpgrade(socket, 429, 'Too Many Connections'); return true; }
  // T-74 CSWSH defense: a valid session is not enough — the handshake Origin must be same-origin with this request's Host (missing means reject).
  // It sits after the session check: signed-out probes still get 401 (the deploy.sh origin self-check policy is unchanged).
  if (!originMatchesHost(req)) { rejectUpgrade(socket, 403, 'Forbidden'); return true; }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${wsAccept(String(key))}\r\n` +
    '\r\n');
  const conn = { userId: userRow.id, token, rooms: new Set(), channel: null }; /* loopnight21: token kept in memory only, for revalidation */
  const channel = attachWsChannel(socket, {
    onMessage(data, isText) {
      if (!isText) { channel.close(); return; }
      hub.handleFrame(conn, data.toString('utf8'));
    },
    onClose() { try { hub.dropConn(conn); } finally { hub.unregisterUserConn(conn); } }, /* loopnight71 */
  });
  hub.registerUserConn(conn);
  conn.channel = channel;
  if (head && head.length) socket.unshift(head);
  return true;
}
