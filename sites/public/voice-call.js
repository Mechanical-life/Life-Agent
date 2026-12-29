/* Voice conversation, fullscreen (V1c, 2026-12-17). Entry is the
   "+" panel row (#agPanelVoiceCall); top bar and composer untouched.
   HONEST STATE: no realtime call backend is connected (no call-service
   account/keys, no realtime STT/TTS line), so this surface never
   pretends a call exists and carries no fake camera/share/captions
   buttons. What IS real here: a local microphone level probe via
   getUserMedia (audio stays on-device, tracks stop on close), a mute
   toggle that really disables the local track, End, and a hand-off to
   dictation, whose transcript lands in the composer draft. The sheet
   states plainly what a real call still needs. */
(function () {
  'use strict';
  var S = window.BW_CHAT || {};
  function t(k, fb) { return S[k] || fb || k; }
  var ICON = {
    mic: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg>',
    micOff: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 9v3a3 3 0 0 0 5.1 2.1M15 10V5a3 3 0 0 0-5.9-.7"/><path d="M19 10v2a7 7 0 0 1-.6 2.8M5 10v2a7 7 0 0 0 11.3 5.3"/><path d="M12 19v3M4 4l16 16"/></svg>',
    dict: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10M4 10h16M4 14h7"/><rect x="15" y="13" width="5" height="8" rx="2.5"/><path d="M12.5 17a5 5 0 0 0 10 0"/></svg>',
    end: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 13.3a12 12 0 0 1-3-3L9.4 8.6a2 2 0 0 0 .5-2.1L8.8 3.6a2 2 0 0 0-2.1-1.4L4.2 2.9A2 2 0 0 0 2.5 5c.8 7.9 7.6 14.7 15.5 15.5a2 2 0 0 0 2.1-1.7l.7-2.5a2 2 0 0 0-1.4-2.1l-2.9-1.1a2 2 0 0 0-2.1.5l-1.7 1.7a12 12 0 0 1-2-2Z" transform="rotate(135 12 12)"/></svg>',
    x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>'
  };
  var root = null, els = {}, stream = null, audioCtx = null, raf = 0, probeGen = 0, returnFocus = null; /* loopnight36 */
  var releaseA11y = null; /* loopnight67 */
  var state = 'idle';
  function el(tag, cls, html) { var n = document.createElement(tag); if (tag === 'button') n.type = 'button'; /* loopnight86 */ if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function build() {
    root = el('div', 'vc-ov'); root.hidden = true;
    root.innerHTML =
      '<section class="vc-sheet" role="dialog" aria-modal="true" aria-label="' + esc(t('panelVoiceCall', 'Voice call')) + '"><div class="vc-inner">' +
        '<header class="vc-hd"><h2 class="vc-title">' + esc(t('panelVoiceCall', 'Voice call')) + '</h2>' +
        '<span class="vc-chip">' + esc(t('vcLine', 'Line')) + ' <b>' + esc(t('vcNotConnected', 'Not connected')) + '</b></span>' +
        '<button type="button" class="vc-x" data-vc-close aria-label="' + esc(t('closeB', 'Close')) + '">' + ICON.x + '</button></header>' +
        '<div class="vc-orbwrap"><div class="vc-orb" data-vc-orb><span class="vc-ring"></span><span class="vc-ring vc-ring2"></span>' +
          '<span class="vc-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span></div></div>' +
        '<p class="vc-state" data-vc-state aria-live="polite"></p>' +
        '<p class="vc-sub" data-vc-sub></p>' +
        '<ol class="vc-timeline">' +
          '<li data-vc-step="mic"><span class="vc-dot"></span>' + esc(t('vcStepMic', 'Microphone check')) + '</li>' +
          '<li data-vc-step="backend"><span class="vc-dot"></span>' + esc(t('vcStepBackend', 'Call service')) + '</li>' +
          '<li data-vc-step="talk"><span class="vc-dot"></span>' + esc(t('vcStepTalk', 'Talk')) + '</li></ol>' +
        '<div class="vc-need"><p class="vc-need-t">' + esc(t('vcNeedT', 'What a call still needs')) + '</p>' +
          '<ul><li>' + esc(t('vcNeed1', 'A realtime call service (account and keys on the server, never in the browser)')) + '</li>' +
          '<li>' + esc(t('vcNeed2', 'A realtime transcription and speech line; camera/share only after the call service lands')) + '</li></ul>' +
          '<p class="vc-note">' + esc(t('vcDictationNote', 'Dictated text lands in the composer draft, editable before sending.')) + '</p></div>' +
        '<button type="button" class="vc-retry" data-vc-retry hidden>' + esc(t('vcRetryMic', 'Try the microphone again')) + '</button>' +
        '<div class="vc-dock">' +
          '<button type="button" class="vc-dockbtn" data-vc-mute aria-pressed="false"><span data-vc-muteicon>' + ICON.mic + '</span><span data-vc-mutelab>' + esc(t('vcMute', 'Mute')) + '</span></button>' +
          '<button type="button" class="vc-dockbtn" data-vc-dictation>' + ICON.dict + '<span>' + esc(t('vcUseDictation', 'Use dictation instead')) + '</span></button>' +
          '<button type="button" class="vc-dockbtn vc-end" data-vc-end>' + ICON.end + '<span>' + esc(t('vcEnd', 'End')) + '</span></button>' +
        '</div></div></section>';
    document.body.appendChild(root);
    els = { sheet: root.querySelector('.vc-sheet'), orb: root.querySelector('[data-vc-orb]'),
      state: root.querySelector('[data-vc-state]'), sub: root.querySelector('[data-vc-sub]'),
      mute: root.querySelector('[data-vc-mute]'), muteIcon: root.querySelector('[data-vc-muteicon]'),
      muteLab: root.querySelector('[data-vc-mutelab]'), retry: root.querySelector('[data-vc-retry]'),
      bars: Array.prototype.slice.call(root.querySelectorAll('.vc-bars i')),
      steps: { mic: root.querySelector('[data-vc-step="mic"]'), backend: root.querySelector('[data-vc-step="backend"]'), talk: root.querySelector('[data-vc-step="talk"]') } };
    root.querySelectorAll('[data-vc-close]').forEach(function (n) { n.addEventListener('click', close); });
    root.querySelector('[data-vc-end]').addEventListener('click', close);
    els.retry.addEventListener('click', probe);
    root.querySelector('[data-vc-dictation]').addEventListener('click', function () {
      if (typeof window.BwStartDictation !== 'function') return; /* loop161: was closing the sheet into nothing */
      close();
      /* loopnight112: BwStartDictation is the mic toggle — with a
         take already recording it would STOP it, the opposite of
         "use dictation". A live take just returns to its bar. */
      var mic = document.getElementById('agMic');
      if (mic && mic.getAttribute('aria-pressed') === 'true') return;
      if (typeof window.BwStartDictation === 'function') window.BwStartDictation();
    });
    els.mute.addEventListener('click', function () {
      /* loopnight112: mute only mutes — in idle/denied/probing it
         silently doubled as the probe button under a Mute label. */
      if (state === 'live') setMuted(true);
      else if (state === 'muted') setMuted(false);
    });
    document.addEventListener('keydown', function (e) {
      if (root.hidden || e.key !== 'Escape' || e.isComposing) return;
      /* loopnight67: stacked confirm/palette owns Escape; the
         dialogA11y panel handler covers focus-inside, this is the
         focus-outside fallback only. */
      if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.cmdk-ov:not(.bw-closing)')) return;
      e.preventDefault(); e.stopPropagation(); close();
    });
  }
  function setStep(name, cls) { if (els.steps[name]) els.steps[name].className = cls || ''; }
  function render() {
    if (!root) return;
    els.orb.setAttribute('data-state', state);
    var title, sub;
    if (state === 'probing') { title = t('vcProbing', 'Checking microphone…'); sub = t('vcNotConnectedSub', 'The call service is not connected yet. This only checks your microphone on this device.'); }
    else if (state === 'live') { title = t('vcListeningLocal', 'Microphone is live (local check)'); sub = t('vcMicLevel', 'Speak to see the level. Nothing leaves this device.'); }
    else if (state === 'muted') { title = t('vcMuted', 'Muted'); sub = t('vcNotConnectedSub', 'The call service is not connected yet.'); }
    else if (state === 'denied') { title = t('vcMicDenied', 'Microphone not allowed'); sub = t('vcNotConnectedSub', 'The call service is not connected yet.'); } /* loop161: mic button is disabled here (112); the retry button below is the entry */
    else if (state === 'unsupported') { title = t('vcMicUnsupported', 'Microphone unavailable here'); sub = t('vcNotConnectedSub', 'The call service is not connected yet.'); }
    else { title = t('vcNotConnected', 'Call service not connected'); sub = t('vcNotConnectedSub', 'The call service is not connected yet. This only checks your microphone on this device.'); }
    els.state.textContent = title; els.sub.textContent = sub;
    els.retry.hidden = !(state === 'denied' || state === 'idle' || (state === 'unsupported' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia)); /* loopnight112 idle entry; loop161: no-API unsupported retry was a dead button */
    els.mute.disabled = !(state === 'live' || state === 'muted'); /* loopnight112 */
    els.mute.setAttribute('aria-pressed', String(state === 'muted'));
    els.muteIcon.innerHTML = state === 'muted' ? ICON.micOff : ICON.mic;
    els.muteLab.textContent = state === 'muted' ? t('vcUnmute', 'Unmute') : t('vcMute', 'Mute');
    if (state === 'muted' && els.bars) els.bars.forEach(function (b) { b.style.transform = ''; });
    setStep('mic', state === 'live' || state === 'muted' ? 'is-done' : state === 'probing' ? 'is-now' : '');
    setStep('backend', 'is-now'); setStep('talk', '');
  }
  function setMuted(muted) {
    if (stream) stream.getAudioTracks().forEach(function (tr) { tr.enabled = !muted; });
    state = muted ? 'muted' : 'live'; render();
  }
  function stopProbe() {
    probeGen++; // loopnight22: a probe resolving after close/reopen must not adopt its mic
    if (raf) cancelAnimationFrame(raf); raf = 0;
    if (stream) { stream.getTracks().forEach(function (tr) { tr.stop(); }); stream = null; }
    if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; }
    if (els.bars) els.bars.forEach(function (b) { b.style.transform = ''; });
  }
  function probe() {
    if (state === 'probing' || state === 'live' || state === 'muted') return; // loopnight22 single-flight
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { state = 'unsupported'; render(); return; }
    state = 'probing'; render();
    var gen = ++probeGen;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (s) {
      /* loopnight22: close-then-reopen inside the permission await
         used to let BOTH probes adopt: the second overwrote stream/
         raf, orphaning the first mic (live after End) and its rAF
         loop (never cancelled). Only the current generation adopts. */
      if (gen !== probeGen || root.hidden) { s.getTracks().forEach(function (tr) { tr.stop(); }); return; }
      stream = s; state = 'live'; render();
      /* loopnight28: OS/device ending the track left a fake 'live'. */
      s.getAudioTracks().forEach(function (tr) {
        tr.onended = function () {
          /* loopnight81: device unplugged/ended is unavailable,
             not a permission refusal. */
          if (stream === s) { stopProbe(); state = 'unsupported'; render(); }
        };
      });
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC(); if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {}); /* loopnight28 */
        var src = audioCtx.createMediaStreamSource(s);
        var an = audioCtx.createAnalyser(); an.fftSize = 256;
        src.connect(an);
        var buf = new Uint8Array(an.frequencyBinCount);
        var tick = function () {
          if (gen !== probeGen) return; // superseded meter loop ends itself
          raf = requestAnimationFrame(tick);
          if (document.hidden) return;
          an.getByteTimeDomainData(buf);
          var sum = 0;
          for (var i = 0; i < buf.length; i++) { var v = (buf[i] - 128) / 128; sum += v * v; }
          var level = Math.min(1, Math.sqrt(sum / buf.length) * 3.2);
          if (state === 'muted') level = 0;
          els.bars.forEach(function (b, j) {
            var w = [0.45, 0.7, 0.95, 1, 0.95, 0.7, 0.45][j];
            b.style.transform = 'scaleY(' + (0.38 + level * w * 1.25).toFixed(3) + ')';
          });
          els.orb.style.setProperty('--vc-level', level.toFixed(3));
        };
        tick();
      } catch (e) { /* level meter is best-effort; mic state already honest */ }
    }).catch(function (err) {
      if (gen !== probeGen || root.hidden) return;
      /* loopnight81: no microphone / busy device is unavailable,
         not "not allowed" — settings cannot add hardware. */
      var n = err && err.name;
      state = (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'NotReadableError') ? 'unsupported' : 'denied';
      render();
    });
  }
  /* loopnight52: dictation stops on hidden, but this probe kept the
     microphone live (and its meter loop armed) while the app sat in
     the background — a local check must not hold the mic hot. Stop
     the probe on hide/pagehide; the sheet stays open and the mic
     button re-probes on return. */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && root && !root.hidden && (stream || state === 'probing')) { stopProbe(); state = 'idle'; render(); }
  });
  /* loopnight70: pagehide stopped the mic but left state at
     'probing' with no render — a bfcache restore showed a live
     check that was not running. Land in the same honest idle
     the visibility path uses; the mic button re-probes. */
  window.addEventListener('pagehide', function () {
    if (root && !root.hidden && (stream || state === 'probing')) { stopProbe(); state = 'idle'; render(); }
  });
  function open() {
    if (root && !root.hidden) return; /* loopnight28: re-open orphaned the first mic stream */
    if (!root) build();
    returnFocus = document.activeElement; /* loopnight36: close returns focus to the opener, not always the composer + */
    root.hidden = false;
    requestAnimationFrame(function () { root.classList.add('is-open'); });
    state = 'idle'; render();
    var x = root.querySelector('.vc-x');
    /* loopnight67: aria-modal sheet never trapped Tab/inerted the
       background — Tab reached the composer under the fullscreen
       sheet and Enter could send while "in a call". */
    if (window.BwUi && BwUi.dialogA11y)
      releaseA11y = BwUi.dialogA11y(els.sheet, { label: t('panelVoiceCall', 'Voice call'),
        initial: x || els.sheet, close: close, keepLive: '.bw-confirm-ov,.cmdk-ov',
        fallback: document.getElementById('agAttach') });
    else if (x) x.focus({ preventScroll: true });
    probe();
  }
  function close() {
    if (!root || root.hidden) return;
    stopProbe(); state = 'idle';
    root.classList.remove('is-open'); root.hidden = true;
    /* loopnight67: release un-inerts + returns focus to a usable
       opener; the old path focused returnFocus even when it sat in
       a hidden panel (focus dropped to <body>). */
    if (releaseA11y) { releaseA11y(); releaseA11y = null; }
    var ae = document.activeElement;
    if (!ae || ae === document.body || root.contains(ae)) {
      var row = (returnFocus && document.contains(returnFocus) &&
        (returnFocus.offsetParent !== null || (returnFocus.getClientRects && returnFocus.getClientRects().length)))
        ? returnFocus : document.getElementById('agAttach');
      if (row && row.focus) row.focus({ preventScroll: true });
    }
    returnFocus = null;
  }
  function init() {
    /* loopfix4: + row is dictation direct; this sheet is reached
       from settings (BwVoiceCall.open) with honest state. */
    var row = document.getElementById('agPanelDictation');
    if (!row || row.dataset.vcBound) return;
    row.dataset.vcBound = '1';
    row.addEventListener('click', function () {
      if (typeof window.BwStartDictation !== 'function') return; /* loop161: was closing the panel into nothing */
      var panel = document.getElementById('agAttachPanel');
      if (panel) panel.hidden = true;
      var attach = document.getElementById('agAttach');
      if (attach) attach.setAttribute('aria-expanded', 'false');
      if (typeof window.BwStartDictation === 'function') window.BwStartDictation();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  window.BwVoiceCall = { open: open, close: close };
})();
