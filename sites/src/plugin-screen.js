// Site-side screening mirror for developer plugin submissions.
// screenBundle + stableStringify. Standalone; no import of plugin-ssrf.

import { createPublicKey, verify as ed25519Verify, createHash } from 'node:crypto';
/* loopnight25: the endpoint probe used to resolve DNS itself and then
   bare-fetch the URL — a second, unchecked resolution (TTL-0
   rebinding) could steer the probe at a private address, and the
   local private-IP mirror had drifted from plugin-ssrf's ranges.
   Probe through the same assert+resolve+pin path as every other
   outbound face. */
import { assertPublicHttpUrl, resolvePublicAddresses, pinnedFetch } from './plugin-ssrf.js';

export function stableStringify(value, depth = 0) {
  /* loopnight25: a 256KB bundle nested ~100k deep overflowed the stack
     here (called before sigCheck's try), 500ing the submission.
     Manifests are shallow; refuse absurd depth as unstringifiable. */
  if (depth > 64) throw new Error('too_deep');
  if (value === undefined) return undefined;
  if (Array.isArray(value)) {
    return '[' + value.map((v) => {
      const s = stableStringify(v, depth + 1);
      return s === undefined ? 'null' : s;
    }).join(',') + ']';
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    const parts = keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k], depth + 1));
    return '{' + parts.join(',') + '}';
  }
  return JSON.stringify(value);
}

function parseSemver(s) {
  const m = /^(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})$/.exec(s); /* loopnight25: digit cap, no Infinity */
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3] };
}

function cmpSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

function parseRange(rangeStr) {
  // returns array of {op, version} or null
  const toks = String(rangeStr).trim().split(/\s+/).filter(Boolean);
  if (toks.length === 0) return null;
  const out = [];
  for (const t of toks) {
    if (t.startsWith('>=')) { out.push({ op: '>=', v: parseSemver(t.slice(2)) }); }
    else if (t.startsWith('<=')) { out.push({ op: '<=', v: parseSemver(t.slice(2)) }); }
    else if (t.startsWith('>')) { out.push({ op: '>', v: parseSemver(t.slice(1)) }); }
    else if (t.startsWith('<')) { out.push({ op: '<', v: parseSemver(t.slice(1)) }); }
    else if (t.startsWith('=')) { out.push({ op: '=', v: parseSemver(t.slice(1)) }); }
    else { out.push({ op: '=', v: parseSemver(t) }); }
    if (!out[out.length - 1].v) return null;
  }
  return out;
}

function satisfiesRange(version, range) {
  for (const c of range) {
    const d = cmpSemver(version, c.v);
    if (c.op === '=' && d !== 0) return false;
    if (c.op === '>=' && d < 0) return false;
    if (c.op === '<=' && d > 0) return false;
    if (c.op === '>' && d <= 0) return false;
    if (c.op === '<' && d >= 0) return false;
  }
  return true;
}

const KNOWN_CONTRIB = new Set(['tools', 'providers', 'events', 'settings']);
const NAME_RE = /^[a-z][a-z0-9_]*$/;
const DOMAIN_RE = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

// Localized copy fields (third-party spec, plugin i18n batch 2026-11-22):
// manifest.name / manifest.description, tool title / description and
// parameter title may each be EITHER a plain string (read as English)
// OR a language dictionary { en, zh, ... }. In dictionary form `en` is
// required and every value must be a non-empty string. Returns an issue
// string, or null when the value is acceptable.
function i18nTextIssue(value, label) {
  if (typeof value === 'string') return value.length ? null : `${label} is an empty string`;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (typeof value.en !== 'string' || !value.en.length) return `${label} dictionary requires a non-empty "en" string`;
    for (const [k, v] of Object.entries(value)) {
      if (typeof v !== 'string' || !v.length) return `${label} dictionary value for "${k}" must be a non-empty string`;
    }
    return null;
  }
  return `${label} must be a string or a language dictionary ({ en, ... })`;
}

// The English source text of a string-or-dictionary copy field.
function i18nTextEn(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.en === 'string') return value.en;
  return '';
}

function shapeCheck(bundle) {
  const issues = [];
  if (typeof bundle !== 'object' || bundle === null || Array.isArray(bundle)) issues.push('bundle is not an object');
  const m = bundle && bundle.manifest;
  if (typeof m !== 'object' || m === null || Array.isArray(m)) {
    issues.push('manifest is not an object');
  } else {
    if (typeof m.id !== 'string' || m.id.length > 128 || !/^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/.test(m.id)) issues.push('manifest.id invalid'); /* loopnight25 */
    if (m.name !== undefined) {
      const iss = i18nTextIssue(m.name, 'manifest.name');
      if (iss) issues.push(iss);
      else if (i18nTextEn(m.name).length > 120) issues.push('manifest.name too long');
    }
    if (m.description !== undefined) {
      const iss = i18nTextIssue(m.description, 'manifest.description');
      if (iss) issues.push(iss);
      else if (i18nTextEn(m.description).length > 2000) issues.push('manifest.description too long');
    }
    if (typeof m.version !== 'string' || !/^(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})$/.test(m.version)) issues.push('manifest.version invalid');
    if (!Number.isInteger(m.manifestVersion)) issues.push('manifest.manifestVersion not an integer');
    const eng = m.engines;
    if (typeof eng !== 'object' || eng === null || typeof eng.host !== 'string' || eng.host.length === 0 || eng.host === '*') issues.push('manifest.engines.host missing or invalid');
    const rt = m.runtime;
    if (typeof rt !== 'object' || rt === null || !['L0', 'L1'].includes(rt.tier)) issues.push('manifest.runtime.tier invalid');
    // rt may be missing entirely — screening reports issues, it never throws.
    if (!rt || typeof rt.endpoint !== 'string' || rt.endpoint.length === 0 || rt.endpoint.length > 2048) issues.push('manifest.runtime.endpoint missing or empty'); /* loopnight25 */
    const perm = m.permissions;
    if (typeof perm !== 'object' || perm === null || !Array.isArray(perm.network) || !Array.isArray(perm.secrets) || !Array.isArray(perm.tools)) issues.push('manifest.permissions missing or not arrays');
    const contrib = m.contributions;
    if (typeof contrib !== 'object' || contrib === null ||
      !(Array.isArray(contrib.tools) && contrib.tools.length > 0) &&
      !(Array.isArray(contrib.providers) && contrib.providers.length > 0) &&
      !(Array.isArray(contrib.events) && contrib.events.length > 0) &&
      !(Array.isArray(contrib.settings) && contrib.settings.length > 0)) issues.push('manifest.contributions has no non-empty section');
    if (typeof m.governance !== 'object' || m.governance === null || typeof m.governance.license !== 'string' || m.governance.license.length === 0 || m.governance.license.length > 128) issues.push('manifest.governance.license missing or empty'); /* loopnight25 */

    // contributions.tools entries
    const seenTool = new Set();
    /* loopnight25: section counts were unbounded within the 256KB
       bundle — thousands of tools/settings/permissions rows screened,
       stored and rendered. Cap each section at a generous ceiling. */
    if (contrib && Array.isArray(contrib.tools) && contrib.tools.length > 100) issues.push('contributions.tools too many');
    if (contrib && Array.isArray(contrib.settings) && contrib.settings.length > 100) issues.push('contributions.settings too many');
    if (perm && Array.isArray(perm.secrets) && perm.secrets.length > 50) issues.push('permissions.secrets too many');
    if (perm && Array.isArray(perm.network) && perm.network.length > 100) issues.push('permissions.network too many');
    if (contrib && Array.isArray(contrib.tools)) {
      for (let i = 0; i < contrib.tools.length; i++) {
        const t = contrib.tools[i];
        const label = `contributions.tools[${i}]`;
        if (typeof t !== 'object' || t === null) { issues.push(label + ' is not an object'); continue; }
        if (typeof t.name !== 'string' || t.name.length > 64 || !NAME_RE.test(t.name)) issues.push(label + ' name invalid'); /* loopnight25 */
        else if (seenTool.has(t.name)) issues.push(label + ' duplicate tool name: ' + t.name);
        else seenTool.add(t.name);
        if (t.title !== undefined) { const iss = i18nTextIssue(t.title, label + ' title'); if (iss) issues.push(iss); }
        { const iss = i18nTextIssue(t.description, label + ' description');
          if (iss) issues.push(iss);
          else if (i18nTextEn(t.description).length > 2000) issues.push(label + ' description too long'); }
        if (typeof t.parameters !== 'object' || t.parameters === null || t.parameters.type !== 'object') issues.push(label + ' parameters must be object with type "object"');
        const props = t.parameters && typeof t.parameters === 'object' ? t.parameters.properties : null;
        if (props && typeof props === 'object') {
          for (const [pk, ps] of Object.entries(props)) {
            if (ps && typeof ps === 'object' && ps.title !== undefined) {
              const iss = i18nTextIssue(ps.title, `${label} parameters.${pk} title`);
              if (iss) issues.push(iss);
            }
          }
        }
      }
    }
    // contributions.settings entries
    if (contrib && Array.isArray(contrib.settings)) {
      for (let i = 0; i < contrib.settings.length; i++) {
        const s = contrib.settings[i];
        const label = `contributions.settings[${i}]`;
        if (typeof s !== 'object' || s === null) { issues.push(label + ' is not an object'); continue; }
        if (typeof s.key !== 'string' || s.key.length > 64 || !NAME_RE.test(s.key)) issues.push(label + ' key invalid'); /* loopnight25 */
        if (!['string', 'number', 'boolean', 'enum'].includes(s.type)) issues.push(label + ' type invalid');
        if (typeof s.label !== 'string' || s.label.length > 120) issues.push(label + ' label missing or too long');
        if (s.type === 'enum' && !(Array.isArray(s.enum) && s.enum.length > 0 && s.enum.length <= 100 && s.enum.every((v) => typeof v === 'string' && v.length <= 128))) issues.push(label + ' enum type requires non-empty enum array'); /* loopnight25 */
      }
    }
    // permissions.secrets entries
    if (perm && Array.isArray(perm.secrets)) {
      for (let i = 0; i < perm.secrets.length; i++) {
        const s = perm.secrets[i];
        const label = `permissions.secrets[${i}]`;
        if (typeof s !== 'object' || s === null) { issues.push(label + ' is not an object'); continue; }
        if (typeof s.name !== 'string' || s.name.length === 0 || s.name.length > 128) issues.push(label + ' name missing'); /* loopnight25 */
        if (!['provider-auth', 'host-call'].includes(s.via)) issues.push(label + ' via must be provider-auth or host-call');
      }
    }
    // permissions.network entries
    if (perm && Array.isArray(perm.network)) {
      for (let i = 0; i < perm.network.length; i++) {
        const e = perm.network[i];
        const label = `permissions.network[${i}]`;
        if (typeof e !== 'string') { issues.push(label + ' not a string'); continue; }
        if (e === '*') { issues.push(label + ' bare * not allowed'); continue; }
        if (e.includes('://') || e.includes('/')) { issues.push(label + ' must be a bare domain or *.domain, no scheme or path'); continue; }
        if (!DOMAIN_RE.test(e)) issues.push(label + ' does not match bare domain or *.domain pattern');
      }
    }
  }
  const sig = bundle && bundle.signature;
  if (typeof sig !== 'object' || sig === null) {
    issues.push('signature is not an object');
  } else {
    if (typeof sig.signer !== 'string' || sig.signer.length === 0 || sig.signer.length > 128) issues.push('signature.signer missing or empty'); /* loopnight25 */
    if (sig.algorithm !== 'ed25519') issues.push('signature.algorithm must be ed25519');
    if (typeof sig.value !== 'string' || sig.value.length === 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(sig.value.replace(/\s/g, ''))) issues.push('signature.value missing or not base64');
  }
  return { ok: issues.length === 0, issues };
}

function compatCheck(manifest, shapeOk) {
  const reasons = [];
  if (!shapeOk) {
    reasons.push({ code: 'manifest-invalid', message: 'manifest failed shape validation' });
    return reasons;
  }
  if (![1].includes(manifest.manifestVersion)) reasons.push({ code: 'manifest-version-unsupported', message: 'manifestVersion ' + manifest.manifestVersion + ' not supported (need 1)' });
  const range = parseRange(manifest.engines && manifest.engines.host);
  if (!range) {
    reasons.push({ code: 'host-range-invalid', message: 'engines.host is not parseable as a version range' });
  } else if (!satisfiesRange({ major: 1, minor: 0, patch: 0 }, range)) {
    reasons.push({ code: 'host-version-mismatch', message: 'host 1.0.0 does not satisfy ' + manifest.engines.host });
  }
  if (!['L0', 'L1'].includes(manifest.runtime && manifest.runtime.tier)) {
    reasons.push({ code: 'runtime-tier-unsupported', message: 'runtime.tier ' + (manifest.runtime && manifest.runtime.tier) + ' not supported' });
  }
  const contrib = manifest.contributions;
  if (contrib && typeof contrib === 'object' && !Array.isArray(contrib)) {
    for (const k of Object.keys(contrib)) {
      if (!KNOWN_CONTRIB.has(k) && Array.isArray(contrib[k]) && contrib[k].length > 0) {
        reasons.push({ code: 'capability-unsupported', message: 'contributions.' + k + ' is not a supported capability' });
      }
    }
  }
  return reasons;
}

function sigCheck(bundle, pubkeyPem) {
  const manifest = bundle.manifest;
  const sig = bundle.signature;
  const detail = [];
  let sigValid = false;
  let fingerprint = '';
  let data;
  try {
    data = Buffer.from('agent-framework-plugin-v1\n' + (stableStringify(manifest) || '{}'), 'utf8');
  } catch {
    return { sigValid: false, fingerprint: createHash('sha256').update(Buffer.from(String(pubkeyPem ?? ''), 'utf8')).digest('hex'), detail: ['manifest too deeply nested', 'screening-level: signature validity under the submitter-provided key only, not trust'] };
  }
  try {
    if (typeof pubkeyPem !== 'string' || pubkeyPem.length > 8192) throw new Error('pubkey too large'); /* loopnight25 */
    const key = createPublicKey(pubkeyPem);
    const spki = key.export({ type: 'spki', format: 'der' });
    fingerprint = createHash('sha256').update(spki).digest('hex');
    const b = Buffer.from(sig.value.replace(/\s/g, ''), 'base64');
    sigValid = ed25519Verify(null, data, key, b);
    detail.push('signature ' + (sigValid ? 'valid' : 'invalid') + ' under submitter-provided key');
  } catch (e) {
    sigValid = false;
    fingerprint = fingerprint || createHash('sha256').update(Buffer.from(String(pubkeyPem ?? ''), 'utf8')).digest('hex');
    detail.push('signature check failed: ' + (e.message || e));
  }
  detail.push('screening-level: signature validity under the submitter-provided key only, not trust');
  return { sigValid, fingerprint, detail };
}

function endpointCheck(manifest, deps, fetchFn) {
  const items = [];
  const tier = manifest && manifest.runtime && manifest.runtime.tier;
  const ep = manifest && manifest.runtime && manifest.runtime.endpoint;
  if (!['L0', 'L1'].includes(tier) || !ep) {
    items.push({ key: 'endpoint', ok: true, level: 'fail', detail: 'no endpoint probe required' });
    return { endpointItems: items, host: null };
  }
  let u;
  try { u = new URL(ep); } catch {
    items.push({ key: 'endpoint', ok: false, level: 'fail', detail: 'endpoint is not a valid URL' });
    return { endpointItems: items, host: null };
  }
  if (u.protocol !== 'https:') {
    items.push({ key: 'endpoint', ok: false, level: 'fail', detail: 'market submissions require https, got ' + u.protocol + (u.hostname === 'localhost' ? ' (loopback http rejected)' : '') });
    return { endpointItems: items, host: u.hostname };
  }
  // The probe itself runs once, awaited, inside screenBundle (which fills
  // this placeholder item). No detached probe here: a second concurrent
  // request would double-hit the submitter's endpoint for no benefit.
  items.push({ key: 'endpoint', ok: true, level: 'fail', detail: 'endpoint probe in progress' });
  return { endpointItems: items, host: u.hostname, probePromise: true };
}

function disclosureCheck(manifest) {
  const warnings = [];
  const tools = manifest.contributions && manifest.contributions.tools;
  const net = manifest.permissions && manifest.permissions.network;
  if (Array.isArray(tools) && Array.isArray(net) && net.length <= 1) {
    for (const t of tools) {
      const name = typeof t.name === 'string' ? t.name : '';
      const desc = i18nTextEn(t.description);
      if (/fetch|url|browse|scrape/i.test(name) || /fetch|url|browse|scrape/i.test(desc)) {
        warnings.push('possible arbitrary-URL fetching: disclosure in the description is required');
        break;
      }
    }
  }
  const desc = i18nTextEn(manifest.description !== undefined ? manifest.description : manifest.modelDescription);
  if (typeof desc !== 'string' || desc.trim().length < 20) {
    warnings.push('description is very short');
  }
  return warnings;
}

export async function screenBundle({ bundle, pubkeyPem }, deps = {}) {
  const now = deps.now || (() => new Date().toISOString());
  void now;
  const compatReasons = [];
  const items = [];

  // 1. shape
  const shape = shapeCheck(bundle);
  items.push({ key: 'shape', ok: shape.ok, level: 'fail', detail: shape.issues.length ? shape.issues.join('; ').slice(0, 600) : 'shape ok' });

  // 2. compat
  const manifest = (bundle && bundle.manifest) || {};
  const cr = compatCheck(manifest, shape.ok);
  compatReasons.push(...cr);
  items.push({ key: 'compat', ok: cr.length === 0, level: 'fail', detail: cr.length ? cr.map((c) => c.code).join(', ') : 'compatible' });

  // 3. signature
  const sig = sigCheck(bundle, pubkeyPem);
  items.push({ key: 'signature', ok: sig.sigValid, level: 'fail', detail: sig.detail.join('; ') });

  // 4. endpoint
  let epHost = null;
  const epRes = endpointCheck(manifest, deps, deps.fetchFn);
  epHost = epRes.host;
  // endpoint item comes back inside endpointCheck's own list; adopt it into items.
  const epItem = epRes.endpointItems.length ? epRes.endpointItems[epRes.endpointItems.length - 1] : null;
  if (epItem) items.push(epItem);
  if (epItem) {
    // The probe may be in progress; for L0/L1 with a valid https URL we await it.
    const tier = manifest.runtime && manifest.runtime.tier;
    const ep = manifest.runtime && manifest.runtime.endpoint;
    const needProbe = ['L0', 'L1'].includes(tier) && ep;
    if (needProbe) {
      try {
        const u = new URL(ep);
        if (u.protocol === 'https:') {
          /* loopnight25: assert + resolve once + pin the connection
             (plugin-ssrf), never a bare fetch after a separate lookup.
             Redirects are not followed: a 3xx still proves the
             endpoint is alive, which is all screening needs. The
             injected fetchFn stays for tests only. */
          try {
            if (deps.fetchFn) {
              const ac = new AbortController();
              const timer = setTimeout(() => ac.abort(), 5000);
              try {
                const r = await deps.fetchFn(u.href, { method: 'GET', signal: ac.signal, redirect: 'manual' });
                epItem.ok = true; epItem.detail = 'endpoint reachable (HTTP ' + r.status + ')';
              } finally { clearTimeout(timer); }
            } else {
              const checked = await assertPublicHttpUrl(u.href);
              const addresses = await resolvePublicAddresses(checked.hostname);
              const res = await pinnedFetch(checked, addresses, {
                timeoutMs: 5000,
                headers: { 'user-agent': 'BotWork-PluginScreen/1.0', accept: '*/*' },
              });
              epItem.ok = true; epItem.detail = 'endpoint reachable (HTTP ' + res.statusCode + ')';
              res.destroy();
            }
          } catch (e) {
            epItem.ok = false;
            epItem.detail = (e && e.code === 'private_address')
              ? 'endpoint resolves to a private address'
              : ((e && (e.name === 'AbortError' || e.code === 'timeout'))
                ? 'endpoint unreachable (timeout)'
                : 'endpoint unreachable (' + ((e && e.message) || e) + ')');
          }
        }
      } catch {}
    }
  }

  // 5. endpoint_coverage
  const net = (manifest.permissions && manifest.permissions.network) || [];
  let epCoverItem;
  if (epHost && epHost !== 'localhost' && epHost !== '127.0.0.1' && epHost !== '::1') {
    const covered = net.some((e) => {
      if (typeof e !== 'string') return false;
      if (e === epHost) return true;
      if (e.startsWith('*.')) {
        const base = e.slice(2);
        return epHost.endsWith('.' + base) && epHost !== base;
      }
      return false;
    });
    epCoverItem = covered
      ? { key: 'endpoint_coverage', ok: true, level: 'fail', detail: 'endpoint host covered by permissions.network' }
      : { key: 'endpoint_coverage', ok: false, level: 'fail', detail: 'endpoint host is not covered by permissions.network (framework install would reject)' };
  } else {
    epCoverItem = { key: 'endpoint_coverage', ok: true, level: 'fail', detail: 'no endpoint coverage check needed' };
  }
  items.push(epCoverItem);

  // 6. disclosure
  const warns = disclosureCheck(manifest);
  items.push({ key: 'disclosure', ok: true, level: 'warn', detail: warns.length ? warns.join('; ') : 'no disclosure warnings' });

  const verdict = items.some((it) => it.level === 'fail' && !it.ok) ? 'fail' : 'pass';

  // signerFingerprint: use sha256 of the PEM (or SPKI if available). sigCheck already computed it.
  const signerFingerprint = sig.fingerprint;

  return { verdict, items, sigValid: sig.sigValid, signerFingerprint, compatReasons };
}
