---
name: data_migration_archive_safety
description: Backup/export/import and archive safety for BotWork local-first (zip-slip, manifest, integrity, atomic restore). Skip drill scheduling (backup_import_drill).
---

# Data migration & archive safety

## Archive format rules
- Every export/backup carries a manifest: format version, created-by version, file list with SHA-256 and sizes, counts per data class, and an explicit secrets section that is empty by default (keys excluded unless user opts in with warning + encryption).
- Config export is allowlist-based: named safe keys only, so a token hiding in a new config field cannot leak by default. Server-full backup and user export are different formats, never interchangeable.
- Optional encryption: user password → KDF with stated parameters, authenticated encryption, wrong password fails closed with no partial plaintext.

## Import is hostile-input handling
- Validate before writing: manifest schema, per-file hash, total/expanded size caps, entry count caps, path confinement (reject absolute paths, `..`, symlinks/hardlinks, device names), zip-bomb ratio limits.
- Restore into a staging directory, run integrity checks (DB integrity_check, row counts vs manifest), then atomic swap; failure leaves the original data untouched and says why.
- Version skew: newer-format import into older app refuses with upgrade guidance; older into newer migrates stepwise with a pre-migration snapshot kept until first successful run.

## Verify
- Round-trip drill with fake secrets: export → wipe → import → counts/hashes match, secrets absent by default. Hostile archives (traversal, symlink, bomb, tampered hash, truncated) all rejected, original data intact.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.
