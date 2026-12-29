// HTML string builders for HQ plugin review queue + entitlements admin. All dynamic text goes through esc().

function txt(tp, key, fallback) {
  if (tp && typeof tp === 'object' && typeof tp[key] === 'string' && tp[key].length) return tp[key];
  return fallback;
}

function iso(t) {
  /* loopnight33: finite-but-huge timestamps (1e20) made toISOString throw
     RangeError and killed the whole HQ queue page. */
  if (typeof t === 'number' && Number.isFinite(t) && Math.abs(t) <= 8.64e15) return new Date(t).toISOString();
  if (typeof t === 'string') {
    const n = Date.parse(t);
    if (Number.isFinite(n)) return new Date(n).toISOString();
  }
  return '';
}

function badgeForRec(rec, tp) {
  if (rec === 'approve') return txt(tp, 'recApprove', 'Approve');
  if (rec === 'changes') return txt(tp, 'recChanges', 'Request changes');
  if (rec === 'reject') return txt(tp, 'recReject', 'Reject');
  return String(rec || '');
}

function parseJson(s) {
  if (s && typeof s === 'object') return s;
  if (typeof s !== 'string' || !s) return null;
  try { return JSON.parse(s); } catch { return null; }
}

export function screeningListHtml(items, esc) {
  if (!Array.isArray(items) || items.length === 0) return '<p class="mut">—</p>';
  const e = typeof esc === 'function' ? esc : (x) => String(x);
  /* loopnight33: screening items/fields were unbounded in the HQ page. */
  return '<ul>' + items.slice(0, 100).map((it) => {
    const o = it || {};
    let mark;
    if (o.ok) mark = '✓';
    else if (o.level === 'fail') mark = '✗';
    else if (o.level === 'warn') mark = '⚠';
    else mark = '✗';
    const key = e(String(o.key == null ? '' : o.key).slice(0, 200));
    const detail = e(String(o.detail == null ? '' : o.detail).slice(0, 1000));
    return `<li>${mark} ${key} — ${detail}</li>`;
  }).join('') + '</ul>';
}

export function aiOpinionHtml(sub, esc, tp) {
  const e = typeof esc === 'function' ? esc : (x) => String(x);
  const s = sub || {};
  const status = s.ai_status;

  if (status === 'done') {
    const op = parseJson(s.ai_opinion_json);
    if (op && typeof op === 'object') {
      const risks = Array.isArray(op.risks) ? op.risks.slice(0, 24).map((r) => String(r).slice(0, 600)) : []; /* loopnight33 */
      const inj = risks.some((r) => r.toLowerCase().includes('prompt_injection_suspicion'));
      const cardStyle = inj ? ' style="border:2px solid #c0392b"' : '';
      const rec = badgeForRec(op.recommendation, tp);
      const conf = op.confidence != null ? e(String(op.confidence)) : '';
      const meta = [s.ai_model ? e(String(s.ai_model)) : '', iso(s.ai_at) ? e(iso(s.ai_at)) : '']
        .filter(Boolean).join(' · ');

      let html = `<div class="card"${cardStyle}>`;
      html += `<div class="small"><strong>${e(txt(tp, 'aiTitle', 'AI opinion'))}</strong>`;
      if (rec) html += ` <span class="btn">${e(rec)}</span>`;
      if (conf) html += ` · confidence ${conf}`;
      if (meta) html += ` · <span class="mut">${meta}</span>`;
      html += '</div>';

      if (inj) {
        html += '<p><strong>prompt_injection_suspicion</strong></p>';
      }

      const fields = [
        ['summary', op.summary],
        ['permissionReview', op.permissionReview],
        ['descriptionConsistency', op.descriptionConsistency],
      ];
      for (const [label, val] of fields) {
        if (val == null) continue;
        html += `<p><strong>${e(label)}</strong><br>${e(String(val).slice(0, 4000))}</p>`; /* loopnight33 */
      }

      html += '<p><strong>risks</strong></p>';
      if (risks.length === 0) {
        html += '<p class="mut">—</p>';
      } else {
        html += '<ul>' + risks.map((r) => `<li>${e(r)}</li>`).join('') + '</ul>';
      }
      html += '</div>';
      return html;
    }
  }

  if (status === 'unconfigured') {
    return `<div class="card mut"><p>${e(txt(tp, 'aiUnconfigured', 'AI review is not configured'))}</p></div>`;
  }
  if (status === 'failed') {
    return `<div class="card mut"><p>${e(txt(tp, 'aiFailed', 'AI review failed; review manually in full'))}</p></div>`;
  }
  return `<div class="card mut"><p>${e(txt(tp, 'aiNone', 'No AI opinion yet'))}</p></div>`;
}

export function submissionCardHtml(sub, user, esc, tp) {
  const e = typeof esc === 'function' ? esc : (x) => String(x);
  const s = sub || {};
  const id = e(String(s.id == null ? '' : s.id));
  const pluginId = e(String(s.plugin_id == null ? '' : s.plugin_id));
  const version = e(String(s.version == null ? '' : s.version));
  const publisher = e(String(s.publisher_name == null ? '' : s.publisher_name));
  const submitter = user && user.email ? e(String(user.email)) : (s.submitted_by != null ? e(String(s.submitted_by)) : '');
  const status = e(String(s.status == null ? '' : s.status));
  const revision = e(String(s.revision == null ? '' : s.revision));
  const created = e(iso(s.created_at));

  let recBadge = '';
  if (s.ai_status === 'done') {
    const op = parseJson(s.ai_opinion_json);
    if (op && typeof op === 'object' && op.recommendation) {
      recBadge = ` <span class="btn">${e(badgeForRec(op.recommendation, tp))}</span>`;
    }
  }

  let html = '<div class="card">';
  html += `<div class="small"><strong>${pluginId}@${version}</strong> · ${publisher}`;
  if (submitter) html += ` · ${submitter}`;
  html += ` · ${status} · rev ${revision} · ${created}${recBadge}</div>`;

  html += '<details>';
  html += `<summary class="small">${e(txt(tp, 'details', 'Details'))}</summary>`;

  // Screening
  const screening = parseJson(s.screening_json);
  const items = screening && Array.isArray(screening.items) ? screening.items : (Array.isArray(screening) ? screening : []);
  html += `<div class="small"><strong>${e(txt(tp, 'screeningTitle', 'Screening'))}</strong></div>`;
  html += screeningListHtml(items, e);

  // AI
  html += aiOpinionHtml(s, e, tp);

  // Signer / contact
  if (s.signer_fingerprint) {
    html += `<p class="small"><strong>Signer</strong> <code>${e(String(s.signer_fingerprint))}</code></p>`;
  }
  if (s.contact) {
    html += `<p class="small"><strong>Contact</strong> ${e(String(s.contact))}</p>`;
  }

  // Manifest
  /* loopnight33: a multi-MB bundle_json was fully parsed + pretty-printed
     before the 32KB display truncation — cap the source first. */
  const bundleRaw = typeof s.bundle_json === 'string' && s.bundle_json.length > 262144
    ? s.bundle_json.slice(0, 32768) : s.bundle_json;
  const bundle = parseJson(bundleRaw);
  if (bundle != null || bundleRaw !== s.bundle_json) {
    let pretty;
    try { pretty = bundle != null ? JSON.stringify(bundle, null, 2) : String(bundleRaw || ''); } catch { pretty = String(bundleRaw || ''); }
    const LIMIT = 32768;
    const truncated = pretty.length > LIMIT || bundleRaw !== s.bundle_json;
    const shown = truncated ? pretty.slice(0, LIMIT) : pretty;
    html += `<pre class="small">${e(shown)}</pre>`;
    if (truncated) html += `<p class="mut small">${e(txt(tp, 'truncated', '…truncated'))}</p>`;
  }

  // Forms
  if (s.status === 'pending_review') {
    const actPublish = e(txt(tp, 'actPublish', 'Approve & publish'));
    const actReject = e(txt(tp, 'actReject', 'Reject'));
    const actChanges = e(txt(tp, 'actChanges', 'Request changes'));
    const catLabel = e(txt(tp, 'category', 'Category'));
    const noteLabel = e(txt(tp, 'note', 'Note'));

    html += `<form class="inline-form" method="post" action="/plugins/submissions/${id}/publish">`;
    html += `<input type="hidden" name="revision" value="${revision}">`;
    /* loop119: market category is a known set -- pick, never type
       (a typo silently landed the plugin uncategorised). */
    const catLabels119 = (tp && tp.catLabels119) || {};
    html += `<span class="field">${catLabel} ${['', 'tools', 'data', 'content'].map(k =>
      `<label class="tiny" style="margin-right:8px;display:inline-block"><input type="radio" style="width:auto;display:inline-block;vertical-align:middle" name="category" value="${k}"${k === '' ? ' checked' : ''}> ${k ? e(catLabels119[k] || k) : '—'}</label>`).join('')}</span> `;
    html += `<button class="btn" type="submit">${actPublish}</button>`;
    html += '</form>';

    html += `<form class="inline-form" method="post" action="/plugins/submissions/${id}/reject">`;
    html += `<input type="hidden" name="revision" value="${revision}">`;
    html += `<label class="field">${noteLabel} <input type="text" name="note" autocomplete="off" maxlength="1000" required></label> `;
    html += `<button class="btn" type="submit">${actReject}</button>`;
    html += '</form>';

    html += `<form class="inline-form" method="post" action="/plugins/submissions/${id}/changes">`;
    html += `<input type="hidden" name="revision" value="${revision}">`;
    html += `<label class="field">${noteLabel} <input type="text" name="note" autocomplete="off" maxlength="1000" required></label> `;
    html += `<button class="btn" type="submit">${actChanges}</button>`;
    html += '</form>';
  }

  html += '</details>';
  html += '</div>';
  return html;
}

export function queueSectionHtml(subs, usersById, esc, tp) {
  const e = typeof esc === 'function' ? esc : (x) => String(x);
  const list = Array.isArray(subs) ? subs : [];
  const title = e(txt(tp, 'queueTitle', 'Submission review queue'));

  let html = `<section><h2>${title}</h2>`;
  if (list.length === 0) {
    html += `<p class="mut">${e(txt(tp, 'queueEmpty', 'No submissions waiting'))}</p>`;
  } else {
    const map = usersById && typeof usersById === 'object' ? usersById : {};
    for (const sub of list) {
      const uid = sub && sub.user_id;
      /* loopnight33: map['constructor'] resolved through the prototype. */
      const user = uid != null && Object.prototype.hasOwnProperty.call(map, uid) ? map[uid] : null;
      html += submissionCardHtml(sub, user, e, tp);
    }
  }
  html += '</section>';
  return html;
}

export function entitlementsSectionHtml(rows, esc, tp) {
  const e = typeof esc === 'function' ? esc : (x) => String(x);
  const list = Array.isArray(rows) ? rows : [];
  const title = e(txt(tp, 'entTitle', 'Plugin entitlements'));

  let html = `<section><h2>${title}</h2>`;
  if (list.length === 0) {
    html += `<p class="mut">${e(txt(tp, 'entEmpty', 'No entitlements'))}</p></section>`;
    return html;
  }

  const hSubject = e(txt(tp, 'entSubject', 'Subject'));
  const hPlugin = e(txt(tp, 'entPlugin', 'Plugin'));
  const hOrder = e(txt(tp, 'entOrder', 'Order'));
  const hLicense = e(txt(tp, 'entLicense', 'License key'));
  const hStatus = e(txt(tp, 'entStatus', 'Status'));
  const hCreated = e(txt(tp, 'entCreated', 'Created'));
  const hActions = e(txt(tp, 'entActions', 'Actions'));
  const lSuspend = e(txt(tp, 'entSuspend', 'Suspend'));
  const lRevoke = e(txt(tp, 'entRevoke', 'Revoke'));
  const lUnsuspend = e(txt(tp, 'entUnsuspend', 'Unsuspend'));
  const lReissue = e(txt(tp, 'entReissue', 'Reissue key'));
  const lReason = e(txt(tp, 'entReason', 'Reason'));

  html += '<div class="tbl-wrap"><table class="tbl">';
  html += `<thead><tr><th>${hSubject}</th><th>${hPlugin}</th><th>${hOrder}</th><th>${hLicense}</th><th>${hStatus}</th><th>${hCreated}</th><th>${hActions}</th></tr></thead><tbody>`;

  for (const r of list) {
    const row = r || {};
    // Entitlement ids are INTEGER PRIMARY KEYs; coerce to an integer before
    // the value reaches a URL attribute so nothing but digits can land there.
    const id = e(String(Number.isFinite(Number(row.id)) ? Math.trunc(Number(row.id)) : ''));
    const subject = e(String(row.subject == null ? '' : row.subject));
    const plugin = e(String(row.plugin_id == null ? '' : row.plugin_id));
    const order = e(String(row.order_no == null ? '' : row.order_no));
    const lk = row.license_key == null ? '' : String(row.license_key);
    const shortKey = e(lk.length > 10 ? lk.slice(0, 10) + '…' : lk);
    const status = String(row.status == null ? '' : row.status).toLowerCase();
    const created = e(iso(row.created_at));

    let actions = '';
    actions += `<form class="inline-form" method="post" action="/plugins/entitlements/${id}/reissue" data-bw-confirm data-confirm-title="${lReissue}" data-confirm-ok="${lReissue}">`;
    actions += `<button class="btn" type="submit">${lReissue}</button></form>`;

    if (status === 'active') {
      actions += `<form class="inline-form" method="post" action="/plugins/entitlements/${id}/suspend">`;
      actions += `<button class="btn" type="submit">${lSuspend}</button></form>`;
    }
    if (status === 'suspended') {
      actions += `<form class="inline-form" method="post" action="/plugins/entitlements/${id}/unsuspend">`;
      actions += `<button class="btn" type="submit">${lUnsuspend}</button></form>`;
    }
    if (status === 'active' || status === 'suspended') {
      actions += `<form class="inline-form" method="post" action="/plugins/entitlements/${id}/revoke" data-bw-confirm data-confirm-danger="1" data-confirm-title="${lRevoke}" data-confirm-ok="${lRevoke}">`;
      actions += `<label class="field">${lReason} <input type="text" name="reason" autocomplete="off" maxlength="500" required></label> `;
      actions += `<button class="btn" type="submit">${lRevoke}</button></form>`;
    }

    html += `<tr><td>${subject}</td><td>${plugin}</td><td>${order}</td><td><code>${shortKey}</code></td><td>${e(status)}</td><td>${created}</td><td>${actions}</td></tr>`;
  }

  html += '</tbody></table></div></section>';
  return html;
}
