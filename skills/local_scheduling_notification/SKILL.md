---
name: local_scheduling_notification
description: Use for local cron/reminders/notifications, missed-run policy, background limits Android/Windows. Skip server cron already working.
---

# Local scheduling and notification reliability

## Missed-run policy by type
- Reminder: deliver late + label missed time. Info follow-up: coalesce into one catch-up. Idempotent automation: auto catch-up with idempotency key. External write: never auto-replay, ask user. Time-sensitive: skip + notify immediately.
## Platform truth
- Android: exact alarms permission, Doze, OEM kill, foreground service only when justified; Windows: Task Scheduler / tray, sleep/wake, closed app != running. State guarantee level honestly per platform.
## Design
- Task log table: id, schedule, tz, next/last run, state, idempotency key, result. Claim atomically; crash mid-run resumes unfinished step only, dedupe finished. Clock change/DST handled by wall-clock + monotonic check.
## Verify
- Kill app, reboot, sleep past due, tz change, duplicate fire: each yields exactly policy outcome, user-visible.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
