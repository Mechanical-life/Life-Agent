---
name: browser_robustness_agent
description: Use for web browsing/fetch robustness, anti-bot, weak network, extraction fidelity. Skip simple known URL fetch.
---

# Browser robustness for agents

## Ladder, not hammer
- Cache/static fetch -> rendered fetch -> live browser; escalate only on evidence (JS shell, login, interaction). Respect robots/terms, rate limit, 429 = hard stop for provider.
- Per-turn need judged by model; card disappears whole when not needed; reopen = new task.
## Extraction fidelity
- Keep source URL, fetch time, title; distinguish page claim vs verified fact; tables/lists preserved; screenshot only when visual matters. Login wall / captcha stated, not bypassed by guessing.
## Failure behaviour
- Transient retry backoff+jitter, auth failure explicit, partial extraction labelled partial. Never present stale cache as live; date-check page stamps.
## Verify
- Golden pages: JS-heavy, login-walled, slow, 429, table-heavy, Chinese/RTL; silent empty result = failure.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
