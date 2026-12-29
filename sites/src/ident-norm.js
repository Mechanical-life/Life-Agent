// loopnight43: user-typed identifiers (email, handle) were normalised
// unevenly per face. CJK IMEs emit fullwidth @/./letters (user＠example。com),
// ar/hi keyboards emit local digit shapes, and chat-app pastes carry
// zero-width joiners — every face rejected or missed the account while
// codes/totp/human already folded digit shapes (loopnight37/42). One
// fold for typed identifiers; stored values stay the canonical ASCII
// form registration already wrote (trim + lowercase), so existing
// accounts are untouched. Shape only: passwords/codes still decide.
import { foldDigitShapes } from './codes.js';

export function foldTypedAscii(v) {
  return foldDigitShapes(v)
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\u3002\uff61]/g, '.')
    .replace(/\u3000/g, ' ');
}

// Canonical email for lookup/storage. A single trailing root dot on
// the domain (user@example.com.) is the same mailbox; without the
// strip it registered as a second, unreachable account. Overlong
// input yields '' instead of a truncated address that could match a
// different account (clean(...,254) sliced silently).
export function normalizeEmailInput(v) {
  let s = foldTypedAscii(v).trim().toLowerCase();
  if (s.includes('@') && s.endsWith('.')) s = s.slice(0, -1);
  return s.length > 254 ? '' : s;
}

// Structural shape shared by register/forgot/change/bind/magic/mailer.
// The old per-face regexes disagreed (mailer + quick-login accepted a
// 1-char TLD the register face rejects) and all accepted empty labels
// (a@b..com, a@.b.com), hyphen-edged labels (a@-b.com) and dotted
// local edges (.a@b.com, a..b@c.com) — addresses no mailbox can
// receive, so the verification code was burned on a typo. Unicode
// labels stay allowed (IDN); login faces do not gate on this, so a
// legacy odd address can still sign in.
export function emailOk(v) {
  const s = normalizeEmailInput(v);
  if (!s || s.length < 6) return false;
  const at = s.indexOf('@');
  if (at <= 0 || at !== s.lastIndexOf('@')) return false;
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  /* loop125: controls / bidi / invisible format chars and quoted-string
     punctuation are not a mailbox — a@ex_ample.com, a\u0001b@x.com and
     a\u202e@x.com passed shape and burned the verification code (or rode
     into the mailer recipient). atext specials stay allowed. */
  if (/[\u0000-\u0020\u007f-\u009f\u00ad\u034f\u061c\u180b-\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb"<>[\]\\,;:]/.test(s)) return false;
  if (local.length > 64 || /[\s@]/.test(local)) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!label || label.length > 63 || !/^[\p{L}\p{M}\p{N}-]+$/u.test(label)) return false;
    if (label.startsWith('-') || label.endsWith('-')) return false;
  }
  const tld = labels[labels.length - 1];
  /* loop125: a TLD is letters (IDN) or punycode — c-m / c_m / c0m are
     not deliverable either. */
  return tld.length >= 2 && (/^\p{L}+$/u.test(tld) || /^xn--[a-z0-9-]+$/.test(tld));
}

// Handles are stored [a-z0-9_]{3,20} lowercase. Lookup faces disagreed:
// group invite stripped a leading @, DM invite and claim did not, and
// none trimmed or folded fullwidth — "@Alice " / "＠ａｌｉｃｅ" read as
// "no such user" while the profile existed.
export function normalizeHandleInput(v) {
  return foldTypedAscii(v).trim().toLowerCase().replace(/^@+/, '').trim();
}
