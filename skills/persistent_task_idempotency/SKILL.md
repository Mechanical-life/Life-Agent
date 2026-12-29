---
name: persistent_task_idempotency
description: Persistent task log + idempotency for local-first agents (checkpoint, resume, dedupe, missed-schedule policy). Skip scheduling UX (local_scheduling_notification).
---

# Persistent tasks & idempotency

## Task log is the source of truth
- Every multi-step task gets a durable record before first side effect: task id, idempotency key per step, step state (pending/running/done/failed), inputs hash, outputs reference. UI renders from the log, so kill/restart/switch-back reconciles to one truth.
- Steps are classified: read-only (safe rerun), idempotent-write (rerun with same key dedupes), external-write (never auto-rerun; on uncertain outcome, verify by read-back or ask the user).
- Finished artifacts are reused and deduped on retry; retry resumes only unfinished steps. One completion event per task settles composer, top status, and notification together.

## Missed and interrupted work
- On startup, scan for running-at-death tasks: resume idempotent ones, mark external-write ones "outcome unknown — check", never report them done.
- Missed schedule policy by type: reminder → deliver late labelled late; info follow-up → coalesce into one catch-up; idempotent automation → run once; external write → do not auto-run, ask; time-sensitive → skip and notify immediately.
- Concurrency caps per session/assistant/account with queue visibility; duplicate submission (double-tap, retry storm) collapses on idempotency key.

## Verify
- Kill mid-step at each classification, restart, assert: no duplicate external effect, no lost finished work, status settles to idle exactly once. Clock-jump and timezone-change drills for scheduled tasks.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
