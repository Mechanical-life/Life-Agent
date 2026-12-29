---
name: golden_task_acceptance
description: Use for acceptance test design across model/platform/language/network. Skip unit tests only.
---

# Golden task acceptance

## Design
- Tasks from real user jobs, verifiable outcome, held-out set; matrix model tier x platform x language x network; record tool calls, errors, silent failures (target 0, severe).
- Readiness per task: covered / marginal / missing / unknown — unknown never counted covered. Necessarily-failing tasks named with blocker.
## Run
- Evidence = execution record/screenshot, not plan description; unexecuted = unverified, never pass. Regression on description/model/tool-set change.
## Report
- Pass rate by cell, worst cells first, failure class (auth/transient/model/tool/product), fix owner.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
