---
name: android_embedded_runtime_keepalive
description: Android embedded Node/runtime survival for Life local-first (foreground service, OEM kill, Doze, task recovery). Skip APK signing/hosting (android_build).
---

# Android embedded runtime keepalive

## Assume the process will be killed
- Embedded runtime (Node or similar) runs in a foreground service with a visible, honest notification only while a task is actually running; idle = service stopped, no permanent resident process pretending to be needed.
- Every long task checkpoints state to disk (see persistent_task_idempotency) before each external step, so OEM kill / Doze / reboot recovery resumes or reports, never silently vanishes.
- Boot receiver only re-arms scheduled work the user enabled; it does not resurrect chat sessions or claim tasks completed while dead.

## OEM and power reality
- Test on the actual target class (MyOS/ColorOS/MIUI-style aggressive killers), not only emulator: background kill, battery-optimisation exemption flow, autostart permission, notification permission denied.
- Request exemptions in-context with plain explanation and a working settings deep-link; denial degrades to "runs while app open" stated in UI, not fake background promises.
- Watchdog restarts the runtime at most N times with backoff, then safe mode with diagnostics export; crash loop must not drain battery or spam notifications.

## Size and ABI
- arm64-only decision stated with package-size delta; native libs stripped, unused ABIs excluded, runtime payload measured per release. First-run extraction is atomic (temp + rename) and resumable after kill.

## Verify
- Kill -9 mid-task, swipe-from-recents, reboot, Doze forced idle, low-memory trim: each ends in resumed / cleanly failed / honestly reported state with log evidence. Emulator-only results labelled unverified.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
