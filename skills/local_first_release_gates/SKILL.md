---
name: local_first_release_gates
description: Use for local-first packaging, update signing, distribution, beta/formal gates. Skip server deploys (production_ops).
---

# Local-first release gates

## Non-negotiable gates
- No forced account; silent failure 0; user API direct; payment/merchant key never in package; keys in DPAPI/Keystore fail-closed; loopback token auth (no key in env/URL, one-time ticket for ws).
## Platform gates
- Windows formal: real Windows install/upgrade/uninstall, SmartScreen, update manifest signature verify, at least one reachable download path. Android beta until embedded runtime + killed-task recovery pass on real device; arm64 size stated.
- Diagnostics safe mode, export logs redacted, rollback previous version.
## Verify
- Clean machine/device, offline first run, corrupted update rejected, key grep in package = 0.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
