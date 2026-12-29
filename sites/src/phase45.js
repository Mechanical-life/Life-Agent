// Phase 4 + Phase 5 (2026-12-13): visual agent orchestration graph,
// multi-agent collaboration templates, channel-gateway catalog and the
// built-in connectors catalog. Own implementation (no third-party
// workflow code): a flow is a small DAG of nodes over existing BotWork
// primitives — prompt/role nodes run as ordinary hosted runs (billing,
// approvals and quotas unchanged), a human node pauses for the user, a
// condition node branches on the previous output. Templates are inert
// definitions: nothing runs until the user explicitly enables/runs one,
// and every run is gated by a budget cap checked against the estimate.
import { randomBytes } from 'node:crypto';
import { ensureFlowTable } from './schema-registry.js'; /* decouple D7: DDL in schema-registry */
export { ensureFlowTable };

export const FLOW_NODE_TYPES = ['prompt', 'role', 'human', 'condition'];
export const FLOW_MAX_NODES = 24;
export const FLOW_MAX_EDGES = 48;
// Per-node credit estimate range (hosted credits). Deliberately a range:
// the real charge settles per run like any chat run.
const NODE_ESTIMATE = { prompt: [8, 40], role: [10, 50], human: [0, 0], condition: [0, 0] };

const cleanStr = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
/* loopnight33: cleanStr flattened prompt newlines/tabs to spaces — a
   multi-line prompt or code block arrived at the model mangled. Prompts
   keep \n and \t; other control chars still go. */
const cleanPrompt = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

export function validateFlow(input) {
  const fail = (code) => ({ ok: false, error: code });
  if (!input || typeof input !== 'object') return fail('invalid_flow');
  const name = cleanStr(input.name, 80);
  if (!name) return fail('invalid_flow_name');
  const rawNodes = Array.isArray(input.nodes) ? input.nodes : [];
  if (!rawNodes.length || rawNodes.length > FLOW_MAX_NODES) return fail('invalid_flow_nodes');
  const nodes = [];
  const ids = new Set();
  for (const raw of rawNodes) {
    const id = cleanStr(raw && raw.id, 40);
    const type = raw && FLOW_NODE_TYPES.includes(raw.type) ? raw.type : '';
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || ids.has(id) || !type) return fail('invalid_flow_node');
    ids.add(id);
    const node = {
      id, type,
      title: cleanStr(raw.title, 80) || id,
      x: Number.isFinite(raw.x) ? Math.max(0, Math.min(2000, Math.round(raw.x))) : 0,
      y: Number.isFinite(raw.y) ? Math.max(0, Math.min(2000, Math.round(raw.y))) : 0,
    };
    if (type === 'prompt' || type === 'role') {
      node.prompt = cleanPrompt(raw.prompt, 4000);
      if (!node.prompt) return fail('invalid_flow_prompt');
    }
    if (type === 'role') node.role = cleanStr(raw.role, 40) || 'assistant';
    if (type === 'condition') node.contains = cleanStr(raw.contains, 200);
    nodes.push(node);
  }
  /* loop57: non-array edges silently became a disconnected
     graph; a present-but-wrong budgetCap silently clamped or
     defaulted (neg->1, '10'->500, huge->100000). */
  if (input.edges !== undefined && !Array.isArray(input.edges)) return fail('invalid_flow_edges');
  const rawEdges = Array.isArray(input.edges) ? input.edges : [];
  if (rawEdges.length > FLOW_MAX_EDGES) return fail('invalid_flow_edges');
  const edges = [];
  const seenEdge = new Set();
  for (const raw of rawEdges) {
    const from = cleanStr(raw && raw.from, 40);
    const to = cleanStr(raw && raw.to, 40);
    if (!ids.has(from) || !ids.has(to) || from === to) return fail('invalid_flow_edge');
    const key = `${from}->${to}`;
    if (seenEdge.has(key)) continue;
    seenEdge.add(key);
    edges.push({ from, to });
  }
  // DAG check + topological order (Kahn). A cycle is refused outright:
  // flows never loop unattended.
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  const out = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) { indeg.set(e.to, indeg.get(e.to) + 1); out.get(e.from).push(e.to); }
  const queue = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const next of out.get(id)) {
      indeg.set(next, indeg.get(next) - 1);
      if (indeg.get(next) === 0) queue.push(next);
    }
  }
  if (order.length !== nodes.length) return fail('flow_cycle');
  if (input.budgetCap !== undefined
    && !(Number.isInteger(input.budgetCap) && input.budgetCap >= 1 && input.budgetCap <= 100000))
    return fail('invalid_flow_budget');
  const budgetCap = input.budgetCap !== undefined ? input.budgetCap : 500;
  const estimate = estimateFlow(nodes);
  return { ok: true, flow: { name, nodes, edges, order, budgetCap, estimate } };
}

export function estimateFlow(nodes) {
  /* loopnight33: non-array nodes / null rows threw, and a node typed
     'constructor' destructured the inherited Object constructor. */
  const list = Array.isArray(nodes) ? nodes : [];
  let low = 0, high = 0;
  for (const n of list) {
    const est = n && Object.prototype.hasOwnProperty.call(NODE_ESTIMATE, n.type) ? NODE_ESTIMATE[n.type] : [0, 0];
    low += est[0]; high += est[1];
  }
  return { low, high, nodes: list.length };
}

// Multi-agent collaboration templates (Phase 5). Role nodes are separate
// runs with an explicit role brief; a human node gates the expensive or
// outward-facing step. Prompts instruct replying in the user's language.
const LANG_NOTE = 'Reply in the same language as the user input.';
export const FLOW_TEMPLATES = [
  {
    id: 'tpl-research', nameKey: 'p45TplResearch', budgetCap: 600,
    nodes: [
      { id: 'plan', type: 'role', role: 'researcher', title: 'Research plan', x: 20, y: 20, prompt: `You are the researcher. Break the user topic into 3-5 research questions and list what evidence would answer each. ${LANG_NOTE}` },
      { id: 'gather', type: 'role', role: 'researcher', title: 'Gather evidence', x: 20, y: 140, prompt: `You are the researcher. Using the plan above, gather evidence with search/browser tools and cite sources. ${LANG_NOTE}` },
      { id: 'check', type: 'human', title: 'Review evidence', x: 20, y: 260 },
      { id: 'write', type: 'role', role: 'writer', title: 'Write report', x: 20, y: 380, prompt: `You are the writer. Write the final report from the reviewed evidence, with citations. ${LANG_NOTE}` },
    ],
    edges: [{ from: 'plan', to: 'gather' }, { from: 'gather', to: 'check' }, { from: 'check', to: 'write' }],
  },
  {
    id: 'tpl-writing', nameKey: 'p45TplWriting', budgetCap: 400,
    nodes: [
      { id: 'outline', type: 'role', role: 'writer', title: 'Outline', x: 20, y: 20, prompt: `You are the writer. Produce an outline for the user request. ${LANG_NOTE}` },
      { id: 'draft', type: 'role', role: 'writer', title: 'Draft', x: 20, y: 140, prompt: `You are the writer. Write the full draft from the outline. ${LANG_NOTE}` },
      { id: 'edit', type: 'role', role: 'editor', title: 'Edit', x: 20, y: 260, prompt: `You are the editor. Tighten the draft, fix structure and tone, return the final text. ${LANG_NOTE}` },
    ],
    edges: [{ from: 'outline', to: 'draft' }, { from: 'draft', to: 'edit' }],
  },
  {
    id: 'tpl-ops', nameKey: 'p45TplOps', budgetCap: 500,
    nodes: [
      { id: 'audit', type: 'role', role: 'operator', title: 'Read-only audit', x: 20, y: 20, prompt: `You are the operator. Audit read-only first and report findings with evidence; change nothing yet. ${LANG_NOTE}` },
      { id: 'approve', type: 'human', title: 'Approve changes', x: 20, y: 140 },
      { id: 'apply', type: 'role', role: 'operator', title: 'Apply + verify', x: 20, y: 260, prompt: `You are the operator. Apply only the approved changes, back up first, then verify and report rollback. ${LANG_NOTE}` },
    ],
    edges: [{ from: 'audit', to: 'approve' }, { from: 'approve', to: 'apply' }],
  },
  {
    id: 'tpl-support', nameKey: 'p45TplSupport', budgetCap: 300,
    nodes: [
      { id: 'triage', type: 'role', role: 'support', title: 'Triage', x: 20, y: 20, prompt: `You are support triage. Classify the user issue, severity and what info is missing. ${LANG_NOTE}` },
      { id: 'draft', type: 'role', role: 'support', title: 'Draft reply', x: 20, y: 140, prompt: `You are support. Draft a helpful reply the user can send; do not send anything yourself. ${LANG_NOTE}` },
      { id: 'review', type: 'human', title: 'Review before sending', x: 20, y: 260 },
    ],
    edges: [{ from: 'triage', to: 'draft' }, { from: 'draft', to: 'review' }],
  },
];


export function listFlows(db, userId) {
  ensureFlowTable(db);
  return db.prepare('SELECT * FROM phase45_flows WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100')
    .all(userId).map(flowRow);
}
function flowRow(row) {
  let graph = {};
  try { graph = JSON.parse(row.graph_json); } catch { graph = {}; }
  /* loopnight33: a corrupt graph_json (array / nodes:"nope") crashed
     listFlows for the whole account. Shape-guard every field. */
  if (!graph || typeof graph !== 'object' || Array.isArray(graph)) graph = {};
  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  return {
    id: row.id, name: row.name, nodes, edges: Array.isArray(graph.edges) ? graph.edges : [],
    order: Array.isArray(graph.order) ? graph.order : [], estimate: graph.estimate && typeof graph.estimate === 'object' ? graph.estimate : estimateFlow(nodes),
    budgetCap: row.budget_cap, enabled: !!row.enabled,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
export function createFlow(db, userId, flow, enabled) {
  ensureFlowTable(db);
  if (!flow || typeof flow !== 'object') return null; /* loopnight33 */
  const id = `flow_${randomBytes(9).toString('base64url')}`;
  const now = Date.now();
  /* loopnight33: count-then-insert raced past the 100-flow cap. */
  db.exec('BEGIN IMMEDIATE');
  try {
    const count = db.prepare('SELECT COUNT(*) AS n FROM phase45_flows WHERE user_id = ?').get(userId).n;
    if (count >= 100) { db.exec('ROLLBACK'); return null; }
    db.prepare('INSERT INTO phase45_flows (id,user_id,name,graph_json,budget_cap,enabled,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, userId, String(flow.name || ''), JSON.stringify(flow), Number.isFinite(Number(flow.budgetCap)) ? Math.floor(Number(flow.budgetCap)) : 500, enabled ? 1 : 0, now, now);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
  return flowRow(db.prepare('SELECT * FROM phase45_flows WHERE id = ?').get(id));
}
export function deleteFlow(db, userId, id) {
  ensureFlowTable(db);
  return db.prepare('DELETE FROM phase45_flows WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}
export function setFlowEnabled(db, userId, id, enabled) {
  ensureFlowTable(db);
  const r = db.prepare('UPDATE phase45_flows SET enabled = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(enabled ? 1 : 0, Date.now(), id, userId);
  if (!r.changes) return null;
  return flowRow(db.prepare('SELECT * FROM phase45_flows WHERE id = ?').get(id));
}

// Channel gateway first batch (Phase 4): only channels that need no new
// external signup. Fail-closed: a channel reports configured only when
// its existing credential/config is present; inbound webhook/watcher
// runs still go through automation approval + quotas.
export function channelCatalog(cfg) {
  const tg = Boolean(cfg && (cfg.tgBots?.aiToken || cfg.telegramBotToken || cfg.oauth?.telegram?.botUsername));
  return [
    { id: 'web', nameKey: 'p45ChWeb', configured: true, inbound: true, outbound: true },
    { id: 'telegram', nameKey: 'p45ChTelegram', configured: tg, inbound: tg, outbound: tg },
    // Loop round 9: no webhook/watcher credential or route is
    // configured on this surface — fail-closed per the comment
    // above instead of claiming configured with nothing behind it.
    { id: 'webhook', nameKey: 'p45ChWebhook', configured: false, inbound: false, outbound: false, noteKey: 'p45ChWebhookNote' },
    { id: 'watcher', nameKey: 'p45ChWatcher', configured: false, inbound: false, outbound: false, noteKey: 'p45ChWatcherNote' },
  ];
}

// Connectors first batch: built-in, already-configured capabilities only.
// External OAuth connectors are deliberately absent (no signups); user
// MCP connections remain the extension path with per-tool approval.
export function connectorCatalog(mcpPresets = [], cfg = null) {
  // Loop round 9: telegram configured only when its config is
  // actually present (same predicate as channelCatalog) — it was
  // hardcoded true while the channel row beside it said otherwise.
  const tg = Boolean(cfg && (cfg.tgBots?.aiToken || cfg.telegramBotToken || cfg.oauth?.telegram?.botUsername));
  return {
    builtin: [
      { id: 'browser', nameKey: 'p45CnBrowser', configured: true },
      { id: 'workspace', nameKey: 'p45CnWorkspace', configured: true },
      { id: 'knowledge', nameKey: 'p45CnKnowledge', configured: true },
      { id: 'memory', nameKey: 'p45CnMemory', configured: true },
      { id: 'store', nameKey: 'p45CnStore', configured: true },
      { id: 'telegram', nameKey: 'p45CnTelegram', configured: tg },
    ],
    /* loopnight33: non-array presets / null rows threw on the catalog. */
    mcpPresets: (Array.isArray(mcpPresets) ? mcpPresets : []).filter((p) => p && typeof p === 'object').slice(0, 200)
      /* loopcont39: keep auth/guide/restricted fields — OAuth vs
         api-key vs keyless must be distinguishable on the API face. */
      .map((p) => ({ id: String(p.id || ''), name: String(p.name || ''), url: String(p.url || ''),
        needsCredential: !!p.needsCredential,
        authKind: typeof p.authKind === 'string' ? p.authKind : (p.needsCredential ? 'token' : 'none'),
        ...(typeof p.guideUrl === 'string' && p.guideUrl ? { guideUrl: p.guideUrl } : {}),
        ...(p.restrictedNetwork ? { restrictedNetwork: true } : {}),
        ...(p.guideOnly ? { guideOnly: true } : {}) })),
  };
}
