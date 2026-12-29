// Ext run service registry (decouple D4 dependency inversion): hosted.js
// registers { createExtRunService, ensureBotRef } at module init (both are
// hoisted function declarations, registration runs before server.js finishes
// loading, hence before any request); bw-group.js reads them lazily at call
// time instead of importing hosted.js, breaking the hosted<->bw-group cycle.
// Zero imports: this leaf can never join a ring.
let deps = null;
export function registerExtRunDeps(d) { deps = d; }
export function extRunDeps() {
  if (!deps) throw new Error('ext run deps not registered (hosted.js not loaded)');
  return deps;
}
