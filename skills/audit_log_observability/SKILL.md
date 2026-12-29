---
name: audit_log_observability
description: Use for local audit logs, diagnostics, task observability, privacy-safe telemetry. Skip server monitoring only.
---

# Audit log and observability local

## Log what matters
- External writes, approvals, tool calls, auth events: who/what/when/result/idempotency key; hash-chain or append-only where tamper-evidence claimed; completeness checked, gaps labelled.
- Redact secrets/PII by default; user can view/export/delete logs; diagnostics bundle preview before share.
## Use
- Failure classification transient/auth/model/tool/product; silent failure detection via task-end event reconciling UI state.
## Verify
- Golden write appears in log, secret grep = 0, log deletion scope honest.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
