---
name: release_engineering_signed_updates
description: Signed release/update engineering for Life local-first (manifest signing, staged rollout, rollback, downgrade block). Skip server deploy (production_ops) and gate policy (local_first_release_gates).
---

# Release engineering: signed updates

## Manifest is the contract
- Update manifest carries: version, channel, platform/arch, artifact SHA-256, size, min-supported-version, release notes pointer, signature over the canonical manifest bytes. Client verifies signature with a pinned public key before downloading, and artifact hash before installing. Either failure = reject, keep running version, show plain reason; never "install anyway".
- Signing key lives offline / in a signer the build machine cannot export; build job requests a signature, never holds the private key. Lost key = new key + forced manual reinstall path, never silently swap the pinned key via an unsigned update.
- Monotonic version codes per channel; client refuses downgrade and same-version-different-hash. Channel switch (beta→stable) is explicit user action, recorded.

## Rollout and rollback
- Stage: internal → small % → full, with halt criteria written before rollout (crash rate, update-failure rate, silent-failure reports). Halt stops new offers; already-updated clients get a forward fix, not a forced downgrade.
- Keep previous version installable side-by-side until new version passes first-run health check; failed health check auto-rolls back data-compatible state or stops with recovery instructions — never half-migrated.
- Data migrations ship with the version that needs them and are backward-readable for one version, so rollback does not strand user data.

## Verify
- Tamper tests: flipped manifest byte, wrong-key signature, hash mismatch, downgrade offer, expired/replayed manifest — all rejected with evidence logged.
- Clean-machine install → update → rollback drill per platform; record timings and SmartScreen/Gatekeeper/Play-protect behaviour honestly, unsigned builds labelled as such.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
