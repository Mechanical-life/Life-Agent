---
name: oauth_local_callback
description: Use for OAuth public-client PKCE loopback/custom-scheme, token storage/refresh. Skip server OAuth.
---

# OAuth local callback for desktop/mobile

## Flow
- Public client only, PKCE S256, state+nonce, loopback 127.0.0.1 random port or verified custom scheme; no client secret in package; minimal scopes, incremental consent.
- Token in DPAPI/Keystore, refresh rotation persisted atomically, revoke on disconnect, account mismatch check before save.
## Failure
- Browser closed/timeout/cancel = honest state with retry; clock skew, revoked refresh -> re-login prompt, never loop. Tokens never in URL/logs/export.
## Verify
- Full login, refresh, revoke, wrong-account, offline callback tests.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
