---
name: backup_import_drill
description: Use for backup/restore design and drills, final server backup, user data migration. Skip routine file copy.
---

# Backup import drill

## Package
- Manifest + SHA256SUMS, subdivided, secrets isolated separate 600 never shared, DB integrity check, restore script+manual included, version/date labelled.
## Drill
- Isolated sandbox restore with fake secrets before delivery; unpack guard (no ./ entry, --no-overwrite-dir, /root 700); import preview, conflict policy, rollback point.
- Never claim one-click from dry run; real-server/device untested stated.
## Verify
- Hash verify, restore boot/health, data spot-check, secret grep in main package = 0.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
