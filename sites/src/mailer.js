// Mail transport: mail is really sent only when a Resend API key is configured (sender policy: noreply@botswork.me).
// When unconfigured, honestly return mail_not_configured — never pretend the mail was sent, and never write the code/link body into the server log (loopnight20).
import authDict from './i18n/auth.js';
import { deviceKey } from './auth.js';
import { normalizeEmailInput, emailOk } from './ident-norm.js'; /* loopnight43 */

// The sign-in alert is one bilingual (Chinese + English) email (the policy finalized in i18n.js): the device name takes each language's own wording in its line.
const deviceNameIn = (stored, lang) => {
  const cap = { ios: 'Ios', android: 'Android', mac: 'Mac', windows: 'Windows', linux: 'Linux', unknown: 'Unknown' }[deviceKey(stored)];
  return cap ? authDict[lang][`device${cap}`] : (stored || '—');
};
export async function sendMail(cfg, { to, subject, text, html }) {
  /* loopnight31: shape caps at the transport edge — a CRLF in a
     subject or an unbounded body must not reach the provider. */
  to = normalizeEmailInput(to); /* loopnight43: fold fullwidth; overlong -> '' not a truncated other mailbox */
  subject = String(subject || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
  text = String(text || '').slice(0, 20000);
  if (html) html = String(html).slice(0, 50000);
  if (!emailOk(to)) return { ok: false, reason: 'bad_recipient' }; /* loopnight43: same shape as register (was: 1-char TLD ok) */
  if (!cfg.resendApiKey) {
    /* loopnight20: the body carries verification codes and magic
       sign-in links — logging it put live credentials in the pm2
       log (codes.js promises the plaintext never reaches logs).
       Log only that mail is unconfigured, never to/subject/text. */
    console.log('[botswork-sites] mail_not_configured — mail not sent (body withheld from log)');
    return { ok: false, reason: 'mail_not_configured' };
  }
  try {
    /* loopnight15: no timeout — a stalled Resend connection hung
       sign-in (login alert) and code dispatch indefinitely. */
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: cfg.mailFrom, to, subject, text, ...(html ? { html } : {}) }),
      redirect: 'error', /* loopnight36: bearer + code/link body must not follow a redirect */
      signal: AbortSignal.timeout(10000),
    });
    try { await res.body?.cancel(); } catch { /* loopnight31: release the socket */ }
    if (!res.ok) return { ok: false, reason: 'send_failed', status: res.status };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'send_failed' };
  }
}

// New-device / new-region sign-in alert (T-15 recommendation): sent only when a sign-in lands on an unseen device or region;
// when mail is unconfigured, sendMail honestly returns failure (log only) and never blocks the sign-in.
export async function sendLoginAlertMail(cfg, { to, device, region, ip }) {
  const when = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const subject = 'Bot Work 登录提醒 / Sign-in alert';
  const text = `Your Bot Work account was just used to sign in from a new device or region.\nDevice: ${deviceNameIn(device, 'en')} · Region: ${region || 'unknown'} · IP: ${ip || 'unknown'} · Time (UTC): ${when}\nIf this was not you, sign in and use Account Center to sign out other devices and reset your password.\n你的 Bot Work 账号刚从新设备或新地区登录。\n设备：${deviceNameIn(device, 'zh')} · 地区：${region || '未知'} · IP：${ip || '未知'} · 时间（UTC）：${when}\n如非本人操作，请尽快登录账号中心退出其他设备并重置密码。`;
  return sendMail(cfg, { to, subject, text });
}

export async function sendCodeMail(cfg, { to, code, purpose }) {
  const subjects = {
    register: 'Bot Work 注册验证码 / Sign-up code',
    reset: 'Bot Work 找回密码验证码 / Password reset code',
    change_email: 'Bot Work 换绑邮箱验证码 / Email change code',
  };
  const text = `Your Bot Work verification code is ${code}. It expires in 10 minutes.\n你的 Bot Work 验证码是 ${code}，10 分钟内有效。\nIf you did not request this, ignore this email.`;
  return sendMail(cfg, { to, subject: subjects[purpose] || subjects.register, text });
}

// Turnstile verification hook [kept disabled after the T-45 rework; no endpoint may call it again]: finalized 2026-11-11 22:16 —
// human verification moved to the CF edge full-page challenge (console side) + this site's in-house check (src/human.js); this function and
// the turnstileSiteKey/turnstileSecret config keys are kept only as historical hooks; configuring them is used by no page or endpoint.
export async function verifyTurnstile(cfg, token, ip) {
  if (!cfg.turnstileSecret) return { ok: true, skipped: true };
  if (!token || String(token).length > 4096) return { ok: false, error: 'turnstile' }; /* loopnight31 */
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: cfg.turnstileSecret, response: String(token), ...(ip ? { remoteip: ip } : {}) }),
      redirect: 'error', /* loopnight36: secret in body (dead hook, same口径 as turnstile.js) */
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    return data?.success ? { ok: true } : { ok: false, error: 'turnstile' };
  } catch {
    return { ok: false, error: 'turnstile' };
  }
}
