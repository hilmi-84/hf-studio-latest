# HF Fig — STAGE 11: Database & Persistence Extensions

**Status:** `Approved` *(Explicit owner approval on `2026-12-28`; Stage 11.1 read-only audit complete; Stage 11.2 baseline acceptance & finalization complete; `DEC-022` accepted; Stage 12 `Planned` / not started)*  
**Dependency:** Stage 10.11 — Landing Page Redesign (`Approved`)  
**Date:** 2026-12-28  
**Verified `package.json` version:** `0.12.0` *(unchanged — version discrepancy across historical docs reported honestly below)*  
**Runtime:** Node.js `v22.24.0`, Express.js 4, EJS 7, Pure CSS3, Vanilla JS ESM, SQLite (`better-sqlite3`), Drizzle ORM, local filesystem storage, port `3000`.

---

## 1. Audit Summary (Before Changes)

A full read-only audit of source code, Drizzle schema, SQL migrations, documentation, and live SQLite database (`./storage/hf-fig.db`) revealed:

1. **Schema vs Actual Migration FK Drift**:
   - `database/schema/index.js` declares `documents.user_id` (`ON DELETE RESTRICT`), `documents.folder_id` (`ON DELETE SET NULL`), and `assets.user_id` (`ON DELETE SET NULL`).
   - Actual `0001_overrated_husk.sql` used `ALTER TABLE ... ADD ... REFERENCES ...` without `ON DELETE` clauses, leaving SQLite FK actions as `NO ACTION`.
   - **Decision (`DEC-021`)**: Do **not** run destructive SQLite table rebuilds inside Drizzle's transactional migrator (where `PRAGMA foreign_keys = OFF` is a no-op inside active transactions and risks cascade deletion). Enforce exact delete/reassign/purge semantics inside atomic immediate service transactions (`adminService.deleteManagedUser()`, `projectService.permanentlyDeleteProject()`, etc.) and keep `0003` strictly additive.
2. **Missing Hot-Path Indexes**:
   - `assets.storage_path` had **no index** despite being queried (`SELECT COUNT(*) FROM assets WHERE storage_path = ?`) on every permanent delete, folder delete, trash empty, and user purge.
   - `documents` lacked composite indexes matching workspace listing queries `(user_id, is_trashed, folder_id)` and Recent view queries `(user_id, is_trashed, last_opened_at)`.
3. **Persistence Bugs & Hardening Gaps**:
   - `saveProjectDocument()` did not check whether incoming `page.id` values already belonged to another document (risking raw SQLite `UNIQUE` 500 error instead of a clean `409`).
   - `saveProjectDocument()` overwrote `pages.created_at` from untrusted client payload and did not normalize malformed `backgroundColor` or non-object `metadata`.
   - `getProjectForEditor()` synthesized an in-memory fallback page when a document had `0` rows in `pages`, then wrote that non-existent `active_page_id` into SQLite (creating an orphan `active_page_id`).
   - `cloneProjectRecord()` silently swallowed malformed `nodes_json` (`catch { rawNodes = []; }`), risking silent canvas data loss on duplication.
   - `renameProject()` and `moveProject()` performed read-then-write without `sqlite.transaction(...).immediate()`.
4. **Missing Database Operations Utilities**:
   - No online SQLite backup, checksum manifest, verification, restore, consistency diagnostic, or expired-session pruning utility existed.
5. **Incomplete Asset Persistence Layer**:
   - `GET /api/assets/:id` existed, but no authenticated asset list, upload, or delete API existed.
6. **Version Discrepancy Audit**:
   - Root `package.json` is `0.12.0` (unchanged since Stage 10.5).
   - `apps/server/package.json` and `apps/web/package.json` are `0.1.0`.
   - `docs/CHANGELOG.md` previously used `[0.12.1]` (Stage 10.6), `[0.12.2]` (Stage 10.6.1), `[0.12.3]` (Stage 10.6.2), `[0.13.0]` (Stage 10.7), then aligned back to `package.json: 0.12.0` from Stage 10.8–10.11. Per policy, `package.json` was **not** rewritten solely for visual consistency.
7. **Documentation Drift**:
   - `docs/FULL/FULL-DATABASE.md` and `docs/PROJECT.md` contained stale Stage 00–10 references and legacy `figmi.db` backup paths (`./storage/hf-fig.db.stage10.bak`, `./storage/hf-fig.db.stage10-8-pre-migration.bak`, `./storage/figmi.db` are not present in current `/storage/`).

---

## 2. Pre-Migration Backup (Verified)

- **Backup Created**: `/app/applet/storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db`
- **Manifest**: `/app/applet/storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db.manifest.json`
- **Size**: `176128` bytes
- **SHA-256**: `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`
- **Verified**: `integrityOk: true`, `foreignKeyViolations: 0`, `appliedMigrationCount: 3`, `checksumMatch: true`, `rowCountsMatch: true` (`users: 1`, `audit_logs: 2`, `user_sessions: 0`, `folders: 0`, `documents: 0`, `pages: 0`, `assets: 0`).

---

## 3. Changes Implemented

### A. Additive Drizzle Migration (`0003_stage11_persistence_indexes.sql`)
- Updated `database/schema/index.js` and generated `database/migrations/0003_stage11_persistence_indexes.sql`:
  - `assets_storage_path_idx` on `assets(storage_path)`
  - `documents_user_trashed_folder_idx` on `documents(user_id, is_trashed, folder_id)`
  - `documents_user_trashed_opened_idx` on `documents(user_id, is_trashed, last_opened_at)`
- Tested on a temporary copy of the verified backup before applying to active `./storage/hf-fig.db`.

### B. Database Maintenance, Backup, Restore & Diagnostics (`apps/server/src/database/maintenance.js`, `scripts/db-maintenance.js`)
- `inspectDatabaseHealth(sqlite)` — read-only health/consistency audit (SQLite version, journal mode, FK pragma, `integrity_check`, `foreign_key_check`, applied migrations, row counts, actual FK actions, indexes, orphan `active_page_id`, docs without pages, cross-user refs, trashed-parent anomalies, JSON validity across `documents`/`pages`/`audit_logs`, expired session count).
- `createDatabaseBackup()` — WAL-safe online `.backup()`, immediate read-only verification, SHA-256 + row-count JSON manifest (`hf-fig-db-backup-v1`).
- `verifyDatabaseBackup()` — read-only checksum, row-count parity, integrity, and FK verification.
- `restoreDatabaseBackup()` — verifies backup first, creates pre-restore safety backup if target exists, stages to temp file, verifies staged file, clears stale WAL/SHM, and swaps atomically.
- `pruneExpiredSessions()` — safe cleanup helper for expired `user_sessions` rows.
- Added CLI `scripts/db-maintenance.js` (`check`, `backup`, `verify`, `restore --confirm-restore`) and npm scripts `db:check` and `db:backup`.

### C. Document & Page Persistence Hardening (`apps/server/src/services/projectService.js`)
- `saveProjectDocument()`:
  - Pre-checks cross-document `page.id` ownership inside `tx.immediate()` → throws `409 PAGE_ID_CONFLICT` with full rollback instead of raw SQLite `UNIQUE` 500 error.
  - Preserves existing DB `pages.created_at` on updates; validates finite positive ms on newly inserted pages.
  - Validates/normalizes `backgroundColor` hex (`#RGB`/`#RRGGBB`/`#RRGGBBAA`, fallback `#3A3A3A`) and guarantees plain-object JSON metadata.
- `getProjectForEditor()`:
  - Persists synthesized fallback page atomically inside `tx.immediate()` when a document has `0` pages in SQLite so `documents.active_page_id` is never orphaned.
- `cloneProjectRecord()`:
  - Replaces silent `catch { rawNodes = []; }` with explicit `AppHttpError(500, ..., 'CORRUPT_PAGE_DATA')` and array validation inside the transaction.
- `renameProject()` and `moveProject()`:
  - Wrapped read-validate-write in `sqlite.transaction(...).immediate()`.

### D. Protected Asset Persistence APIs (`apps/server/src/services/assetService.js`, `assetController.js`, `apiRoutes.js`)
- `GET /api/projects/:slug/assets` — lists project assets owned by current user (never exposes `storagePath`).
- `POST /api/projects/:slug/assets` — authenticated, CSRF-protected JSON/base64 upload (max **2 MiB** binary within Express `4mb` JSON limit):
  - Strict MIME allowlist (`image/png`, `image/jpeg`, `image/webp`, `image/gif`; rejects `image/svg+xml` with `415`).
  - Binary magic-byte verification matching declared MIME (`400 ASSET_MIME_MISMATCH`).
  - Filename sanitization (strips directory traversal/control chars/length bounds).
  - Random UUID disk filename confined via `resolveSafeStoragePath('assets', ...)`.
  - Atomic disk write → immediate DB transaction → disk rollback cleanup on failure.
  - Audit log `asset_uploaded`.
- `DELETE /api/assets/:id` — strict ownership check (`403` cross-user), deletes DB row inside `tx.immediate()`, unlinks disk file **only** when `SELECT COUNT(*) FROM assets WHERE storage_path = ?` equals `0` (safe with duplicated projects). Audit log `asset_deleted`.
- Preserved `GET /api/assets/:id` contract (`nosniff`, `private, no-store`, ownership & path traversal protection).

---

## 4. Verification Summary

- **Automated Test Suite (`npm test`)**: **`150/150` PASS** (`0` failed, `0` skipped, `25294.61ms`), including 4 new suites in `tests/stage11-database-persistence.test.js`. *(Also fixed pre-existing flaky HTML-entity `&amp;` password decode in `tests/stage10-11-landing-page.test.js`.)*
- **Build & Syntax Lint**: `compile_applet` succeeded; `lint_applet` verified **`149` JavaScript modules** with `0` errors.
- **Drizzle Schema Check**: `npx drizzle-kit check` → `Everything's fine`.
- **Active SQLite Check (`npm run db:check`)**: `healthy: true`, `SQLite 3.54.1`, `WAL`, `foreign_keys: 1`, `integrity_check: ok`, `foreign_key_check: []`, `appliedMigrationCount: 4`, `tableCount: 7`, row counts: `users: 1`, `user_sessions: 0`, `folders: 0`, `documents: 0`, `pages: 0`, `assets: 0`, `audit_logs: 2`.
- **Live Server Verification (port `3000`)**: `GET /api/health` (`200 OK`, `appliedMigrations: 4`, `tableCount: 7`, `storage.ready: true`), `GET /` (`200`), `GET /login` (`200`), `GET /setup` (`302`), unauthenticated `/api/projects`, `/api/projects/:id/assets`, `/api/assets/:id` (`401` with `nosniff`, `no-store`).
- **Headless Browser**: Playwright/Chromium not installed in container (`NO_HEADLESS_BROWSER`).

---

## 5. Stage 11.1 Audit & Stage 11.2 Baseline Acceptance (`DEC-022`)

### Official Baseline Decision (Opsi B)
- **Active DB accepted as new baseline**: `/app/applet/storage/hf-fig.db` (`1` active admin, `0` user sessions, `0` folders, `0` documents, `0` pages, `0` assets, `2` audit logs, `4` applied migrations `0000`–`0003`).
- **Historical snapshot status**: The previous environment's database (`2 users`, `2 folders`, `6 documents`, `6 pages`) and legacy backup files (`figmi.db`, `hf-fig.db.stage10.bak`, `hf-fig.db.stage10-8-pre-migration.bak`) were **not found** in this forked/rematerialized environment because `storage/` is excluded by `.gitignore`.
- **No false recovery claim**: This database is **not** a restoration of historical data. Stage 11.1 forensic audit proved it was initialized fresh at `2026-12-28T10:44:33.646Z` before Stage 11 began (`freelist_count = 0`, `audit_logs` contains only `bootstrap_admin` at `10:45:56Z` and `login_success` at `10:55:47Z`), so migration `0003` did **not** cause data loss.

### Stage 11.2 Source Code & Test Hardening
- **`apps/server/src/services/assetService.js`**: Reject conflicting explicit `mimeType` and `dataUriMime` with `400 ASSET_MIME_MISMATCH`.
- **`apps/server/src/storage/paths.js`**: Reject Windows backslash (`\`) characters in `resolveSafeStoragePath()` so Windows-style traversal strings are blocked on POSIX hosts.
- **`tests/stage11-database-persistence.test.js`**: Added comprehensive Stage 11.2 suite covering all 13 security/edge scenarios: unauthenticated `401`, missing/invalid CSRF `403`, Origin mismatch `403`, `mustChangePassword` `403`, exact `2 MiB` upload (`201`), `2 MiB + 1` byte (`413`), empty payloads (`400`), `mimeType`/`dataUriMime` conflict (`400`), Windows backslash traversal rejection/sanitization, `GET` list `storagePath` omission, legacy `user_id = NULL` document-owner check, simulated DB insert failure orphan-file cleanup, and simulated DB delete failure keeping physical disk file intact.

### Final Verification (Stage 11.2)
- **`npm test`**: **`151/151` PASS** (`0` failed, `0` cancelled, `0` skipped, `0` todo, `25450.91ms`).
- **`compile_applet`**: **PASS**.
- **`lint_applet`**: **PASS** (`Syntax verified for 149 JavaScript modules.`).
- **`npx drizzle-kit check`**: **PASS** (`Everything's fine`).
- **`npm run db:check` (read-only)**: `healthy: true`, `SQLite 3.54.1`, `WAL`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`, `appliedMigrationCount: 4`, `tableCount: 7`, unchanged baseline counts (`users: 1`, `user_sessions: 0`, `folders: 0`, `documents: 0`, `pages: 0`, `assets: 0`, `audit_logs: 2`).
- **Backup verify**: `storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db` → `valid: true`, `byteSize: 176128`, SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`, `checksumMatch: true`, `rowCountsMatch: true`.
- **Self-hosted persistent storage strategy**: Documented in [docs/DATABASE.md](../DATABASE.md) and [docs/FULL/FULL-DATABASE.md](../FULL/FULL-DATABASE.md) (`HF_FIG_DB_PATH` & `HF_FIG_STORAGE_DIR` on persistent volumes decoupled from container lifecycle, off-container scheduled backups, checksum verification, atomic recovery).
- **Stage 11 Final Status**: **`APPROVED`** *(Explicit owner approval on `2026-12-28`; `DEC-022` accepted; Stage 12 `File Management` remains `Planned` / not started)*.
