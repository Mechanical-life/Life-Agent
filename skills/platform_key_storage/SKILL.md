---
name: platform_key_storage
description: Platform key storage for BYOK local-first (DPAPI/Keystore/safeStorage, fail-closed, key lifecycle). Skip OAuth flow (oauth_local_callback) and loopback auth (electron_loopback_security).
---

# Platform key storage

## Store keys in the platform vault, nowhere else
- Windows: DPAPI via Electron safeStorage (or Credential Manager); Android: Keystore-backed encryption, key material non-exportable where hardware supports it; macOS/Linux equivalents named per platform, never a plaintext fallback file.
- Startup self-test: encrypt+decrypt a probe value; if the vault is unavailable or returns plaintext-grade protection, fail closed — refuse to save keys and say so plainly, instead of silently downgrading.
- Keys never in: logs, exports by default, environment variables, URLs, crash reports, analytics, renderer localStorage, or sync payloads. Display is masked tail only; reveal requires explicit user action and re-auth where platform allows.

## Lifecycle
- One API entry referenced by all slots; rotation updates the single vault entry, slots keep working. Delete removes vault entry and cached copies; account-scope vs local-scope stated at save time.
- Backup/restore: vault entries do not travel in plain exports; encrypted export is a separate opt-in with its own password, and import re-seals into the new device vault.
- Provider key compromise path: user can revoke locally in one action; app states it cannot revoke at the provider for them and links the provider console.

## Verify
- Grep package, data dir, logs, and export for a planted canary key = 0 hits outside the vault blob. Vault-unavailable simulation fails closed. Key survives app update, dies on explicit delete.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
