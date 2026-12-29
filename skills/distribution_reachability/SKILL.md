---
name: distribution_reachability
description: Distribution reachability for Life local-first (download mirrors, mainland access, update channels, offline install). Skip DNS ops (cloudflare_dns) and signing (release_engineering_signed_updates).
---

# Distribution reachability

## Reachable beats elegant
- At least two independent download paths (e.g. static pages + release mirror) serving identical signed artifacts; the app and download page list fallbacks in plain language, copy says 非自由网络 where relevant, never blames the user.
- Test reachability from the networks users actually have (mainland direct, proxied, overseas) before announcing a channel; a path that only works from the build machine is not a path.
- Update check tries channels in order with short timeouts and honest state ("couldn't reach update server, you're on X"), never fake "up to date" on network failure.

## Install integrity across mirrors
- Same manifest + hash verification regardless of mirror (see release_engineering_signed_updates); mirror compromise yields rejected artifacts, not installed ones.
- Offline/sideload path documented: installer + checksum + verification steps a non-technical user can follow; version visible before install.
- Package size stated per platform/arch before download; delta updates only where rollback stays possible, full installer always available.

## Verify
- Each channel: fresh download → hash/signature verify → install → first run, timed, from at least one constrained network profile. Kill primary channel in drill; fallback and messaging behave as written.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
