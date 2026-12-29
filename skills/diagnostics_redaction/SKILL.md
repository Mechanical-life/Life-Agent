---
name: diagnostics_redaction
description: Diagnostics bundle + redaction for local-first support (safe mode, log scrubbing, user-reviewed export). Skip audit-log design (audit_log_observability).
---

# Diagnostics & redaction

## Bundle the user can safely send
- One-tap diagnostics export: app/platform versions, feature flags, tool availability matrix, recent task-log states, crash traces, network error classes — assembled locally, shown to the user before sharing, sent only by explicit action.
- Redaction is allowlist-first: fields not on the safe list are dropped, not pattern-scrubbed after the fact. Known secret shapes (keys, tokens, auth headers, proxy credentials, emails, file paths with usernames) additionally scrubbed as defence in depth.
- Canary test in CI: plant fake keys/tokens in logs and config, generate bundle, grep = 0. A redaction regression blocks release like a failing test.

## Safe mode
- Repeated crash / corrupt state → safe mode: minimal UI, no plugins/tools auto-run, data read-only until user chooses repair, export, or reset-with-backup. Safe mode itself must not need network or account.
- Error surfaces carry a short copyable code + plain explanation + the working next action (retry/export/open settings) in the same prompt; internal stack traces stay in the bundle, not the chat.

## Verify
- Bundle from a seeded dirty profile passes canary grep and human read-through; safe mode entered by forced crash loop, data intact, exit path works. Bundle size bounded, generation works offline.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
