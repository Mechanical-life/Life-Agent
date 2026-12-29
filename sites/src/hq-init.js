#!/usr/bin/env node
// HQ root one-time initialization: create the first root admin. If a root already exists, refuse to run again (the init channel closes itself).
// Usage: node src/hq-init.js <email> <password>
//   or: BOTSWORK_HQ_ROOT_EMAIL=... BOTSWORK_HQ_ROOT_PASSWORD=... node src/hq-init.js
// The root's first sign-in forces TOTP 2FA enrollment. Lost credentials have no public recovery path — handle them server-side via SQL/CLI.
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { createRootAdmin } from './hq.js';

const email = String(process.argv[2] || process.env.BOTSWORK_HQ_ROOT_EMAIL || '').trim().toLowerCase();
const password = String(process.argv[3] || process.env.BOTSWORK_HQ_ROOT_PASSWORD || '');
// loopnight34: a password on argv is visible in `ps` and shell history —
// warn (without echoing it) and point at the env form.
if (process.argv[3]) console.error('Warning: password passed on the command line is visible in process listings and shell history; prefer BOTSWORK_HQ_ROOT_PASSWORD.');

if (!email || !password) {
  console.error('Usage: node src/hq-init.js <email> <password> (or set the BOTSWORK_HQ_ROOT_EMAIL / BOTSWORK_HQ_ROOT_PASSWORD environment variables)');
  process.exit(1);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { console.error('Invalid email format.'); process.exit(1); }
if ([...password].length < 10) { console.error('Password must be at least 10 characters.'); process.exit(1); }

const cfg = loadConfig();
const db = openDb(cfg.dbPath);
try {
  const admin = createRootAdmin(db, email, password);
  console.log(`HQ root created: ${admin.email} (id=${admin.id}). The first sign-in at hq.botswork.me will force TOTP 2FA enrollment.`);
} catch (e) {
  if (e.message === 'root_exists') {
    console.error('A root already exists; the initialization channel is closed. This command refuses to create another.');
    process.exit(2);
  }
  if (e.message === 'email_exists') {
    console.error('That email is already used by another admin.');
    process.exit(2);
  }
  throw e;
}
