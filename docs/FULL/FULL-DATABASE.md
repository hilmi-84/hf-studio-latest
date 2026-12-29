# HF Studio — FULL Database & Storage Specification (Cumulative Record)

Dokumen ini mendokumentasikan arsitektur database **SQLite** dan sistem penyimpanan lokal **HF Studio** (sebelumnya **HF Fig** / **Figmi**). *(Isi utama di bawah merekam baseline Stage 11.2 historis; rincian mutakhir **Stage 14.3–14.4** dan optimasi **Stage 16.3** tersedia di [docs/DATABASE.md](../DATABASE.md), [STAGE-14.3.md](../stages/STAGE-14.3.md), [STAGE-14.4.md](../stages/STAGE-14.4.md), [STAGE-16.1.md](../stages/STAGE-16.1.md), dan [STAGE-16.3.md](../stages/STAGE-16.3.md).)*

> *Catatan sinkronisasi Stage 16.3 (`2026-12-29`)*: Nol perubahan skema/migrasi (`storage/hf-studio.db` tetap utuh & `healthy: true`, `4` migrasi `0000`–`0003`, `drizzle-kit check` fine). `saveProjectDocument()` di `projectService.js` diganti ke diffing server-side inkremental di dalam `tx.immediate()` (`editOnePageOf20` `45` → `4` query; unchanged PUT `46` → `4` query dengan preservasi `created_at`/`updated_at`), sementara `validateSessionToken()` digabung menjadi 1 query `INNER JOIN`, `listTrashOverview()` memakai 1 query agregat `GROUP BY folder_id`, `adminService` memakai agregat `LEFT JOIN`, dan route `/files`, `/files/settings`, serta `/files/frame/:uuid` memakai ulang data per-request. Detail: [STAGE-16.3.md](../stages/STAGE-16.3.md).
> *Catatan sinkronisasi Stage 16.1 (`2026-12-28`)*: Audit read-only (`0` modifikasi skema/migrasi; `storage/hf-studio.db` `healthy: true`, `4` migrasi `0000`–`0003`) memverifikasi pemakaian indeks `users_role_idx`, `documents_user_trashed_opened_idx`, dan `pages_document_sort_idx`, sekaligus mengidentifikasi peluang optimasi pada query ganda `/files` (`listUserProjects` + `computeUserProductCounts`) dan full-replace `DELETE FROM pages` + insert ulang saat `PUT /api/projects/:slug/document` (`195.190 ms` Large). Detail: [STAGE-16.1.md](../stages/STAGE-16.1.md).
> *Catatan sinkronisasi Stage 14.4 (`2026-12-28`)*: **Nol migrasi skema SQLite baru** (`appliedMigrationCount: 4`, `0000`–`0003` tidak diubah). Identitas produk multi-produk disimpan secara opsional pada `documents.metadata_json.product` (`'frame'|'cut'|'deck'|'sketch'|'doc'`); dokumen lama tanpa `product` otomatis terselesaikan sebagai **`'frame'` (`HF Frame`)** tanpa klasifikasi berdasarkan judul, dilindungi dari manipulasi autosave di `saveProjectDocument()`, dan disalin saat duplikasi di `cloneProjectRecord()`. Rekam aktif `doc_020601ab-e706-408f-bf94-01b6ddd4c708` dan user `hfplays` di `storage/hf-studio.db` tetap utuh.
> *Catatan sinkronisasi Stage 14.3 (`2026-12-28`)*: Database aktif telah dimigrasikan secara aman dari `storage/hf-fig.db` → **`/app/applet/storage/hf-studio.db`** via online SQLite backup (`storage/backups/hf-fig-2026-12-28T17-36-58-501Z-pre-stage14-3-migration.db`, `188,416` bytes, SHA-256 `c10994910fed871ed44e080c63f81548f3710dd326af111b5dc8d0610bc270bb`, manifest `hf-studio-db-backup-v1`). Row counts & row-content SHA-256 cocok 100% (`__drizzle_migrations: 4`, `users: 1`, `documents: 1`, `pages: 1`, `audit_logs: 2`, lainnya `0`). File lama `hf-fig.db*` diarsipkan ke `storage/backups/legacy-hf-fig-db/`. Env vars utama kini **`HF_STUDIO_DB_PATH`** dan **`HF_STUDIO_STORAGE_DIR`** (fallback legacy `HF_FIG_*` / `FIGMI_DB_PATH` dipertahankan). Zero edit pada migrasi Drizzle `0000`–`0003`.

---

## 1. Engine, ORM & Konfigurasi
- **Engine**: SQLite `3.54.1` via `better-sqlite3` (`^13.2.0`)
- **ORM**: Drizzle ORM (`^0.45.4`, adapter `drizzle-orm/better-sqlite3`)
- **Migrator**: `drizzle-orm/better-sqlite3/migrator` & `drizzle-kit` (`^0.31.11`, konfigurasi di `drizzle.config.js`)
- **Lokasi File Database Aktif**: `./storage/hf-studio.db` (env var utama `HF_STUDIO_DB_PATH` di `apps/server/src/config/env.js` & `drizzle.config.js`; fallback sementara `HF_FIG_DB_PATH` dan `FIGMI_DB_PATH` jika `HF_STUDIO_DB_PATH` belum diset).
- **Client & Migration Modules**:
  - `apps/server/src/database/client.js` (singleton koneksi + `getDatabaseDiagnostics()`)
  - `apps/server/src/database/migrate.js` (`npm run db:migrate`)
  - `apps/server/src/database/maintenance.js` (`inspectDatabaseHealth`, `pruneExpiredSessions`, `createDatabaseBackup`, `verifyDatabaseBackup`, `restoreDatabaseBackup`)
  - `scripts/db-maintenance.js` (CLI `check`, `backup`, `verify`, `restore --confirm-restore`; scripts `npm run db:check`, `npm run db:backup`)

### Pragma SQLite Aktif
Diterapkan setiap kali koneksi dibuka di `client.js`:
1. `journal_mode = WAL` — mendukung baca paralel dan ketahanan transaksi.
2. `foreign_keys = ON` — menegakkan integritas relasi antar tabel.
3. `busy_timeout = 5000` — mencegah kegagalan lock sementara hingga 5 detik.

---

## 2. Daftar Tabel Aktual (7 Tabel, `database/schema/index.js`)

| Tabel | Fungsi Utama | Relasi / Kolom Penting |
| :--- | :--- | :--- |
| `users` | Akun multi-user admin-managed (`admin` / `user`) | `id` PK, `username` unique, `email` unique, `password_hash`, `role`, `must_change_password`, `created_at`, `updated_at` |
| `user_sessions` | Sesi HTTP-only berbasis hash SHA-256 | `id` PK, `token_hash` unique, `user_id` FK → `users.id` (`ON DELETE CASCADE`), `expires_at` |
| `folders` | Hierarki folder workspace terisolasi per user + lifecycle Trash | `id` PK (`fld_<UUID>`), `user_id` FK → `users.id` (`CASCADE`), `parent_id` self-FK (`SET NULL`), `trashed_at` |
| `documents` | Metadata proyek desain, revisi autosave, folder & trash | `id` PK (`doc_<UUID>`), `slug` unique, `user_id` FK → `users.id`, `folder_id` FK → `folders.id`, `active_page_id`, `revision`, `trashed_at`, `last_opened_at`, `schema_version` |
| `pages` | Halaman dokumen beserta pohon node JSON (`nodes_json`) | `id` PK, `document_id` FK → `documents.id` (`CASCADE`), `name`, `sort_order`, `background_color`, `nodes_json`, `metadata_json`, `created_at`, `updated_at` |
| `assets` | Metadata aset biner proyek di filesystem lokal | `id` PK, `document_id` FK → `documents.id` (`CASCADE`), `user_id` FK → `users.id`, `file_name`, `mime_type`, `byte_size`, `storage_path`, `created_at` |
| `audit_logs` | Log audit keamanan & mutasi penting (auth, admin, aset) | `id` PK, `actor_user_id`, `action`, `target_type`, `target_id`, `metadata_json`, `created_at` (mencakup `asset_uploaded` & `asset_deleted` di Stage 11) |

---

## 3. Indeks Performa (termasuk Stage 11 `0003`)
Selain indeks/unique bawaan `0000`–`0002`, migrasi `0003_stage11_persistence_indexes.sql` menambahkan 3 indeks inkremental non-destruktif:
- `documents_user_trashed_folder_idx` (`documents(user_id, trashed_at, folder_id)`) — mempercepat listing All Files & Folder view.
- `documents_user_trashed_opened_idx` (`documents(user_id, trashed_at, last_opened_at)`) — mempercepat view Recent & urutan `last_opened_at DESC`.
- `assets_storage_path_idx` (`assets(storage_path)`) — mempercepat pengecekan reference-count sebelum unlink file aset saat penghapusan permanen.

---

## 4. Catatan Drift FK Historis (`0001_overrated_husk.sql` / `DEC-021`)
Pada schema Drizzle (`database/schema/index.js`) tercantum:
- `documents.user_id` → `ON DELETE RESTRICT`
- `documents.folder_id` → `ON DELETE SET NULL`
- `assets.user_id` → `ON DELETE SET NULL`

Namun DDL SQLite aktual yang dihasilkan `0001_overrated_husk.sql` tidak menyertakan klausa `ON DELETE` pada 3 kolom tersebut sehingga SQLite mencatat `NO ACTION`. Karena SQLite mengabaikan `PRAGMA foreign_keys = OFF` di dalam transaksi aktif migrator Drizzle, Stage 11 **tidak** melakukan rebuild tabel destruktif (`DEC-021`). Integritas penghapusan, reassign, dan purge user/folder ditegakkan secara atomik di lapisan transaksi service (`adminService.js`, `projectService.js`, `assetService.js`).

---

## 5. Riwayat Migrasi & Backup

### Migrasi SQL (`database/migrations/`, 4 Migrasi Terpasang)
1. `0000_initial_foundation.sql` (Stage 00) — Tabel awal `documents`, `pages`, `assets`.
2. `0001_overrated_husk.sql` (Stage 10.5) — Skema multi-user (`users`, `user_sessions`, `folders`, `audit_logs`) & ekstensi kepemilikan/slug/revisi/trash.
3. `0002_folder_trash_lifecycle.sql` (Stage 10.8) — Dukungan Trash/Restore/Delete Forever bertingkat untuk `folders`.
4. `0003_stage11_persistence_indexes.sql` (Stage 11) — 3 indeks komposit/path non-destruktif untuk query workspace & reference-counted asset cleanup.

### Catatan Sejarah & Backup
- **Full Technical Rebranding (`2026-12-27`)**: Migrasi aman historis `./storage/figmi.db` → `./storage/hf-fig.db` (`36864` bytes pada saat itu, hash migrasi `34e28160b49242d2f0a245aec224ff234b591476f3d17f1385ad620cb8d246ef`).
- **Catatan Audit Stage 11.1 & Keputusan Baseline Stage 11.2 (`2026-12-28`, Opsi B / `DEC-022`)**:
  - File backup historis dari environment sebelumnya (`./storage/figmi.db`, `./storage/hf-fig.db.stage10.bak`, `./storage/hf-fig.db.stage10-8-pre-migration.bak`) dan database historis (`2 users`, `2 folders`, `6 documents`, `6 pages`) **tidak ditemukan** di `/app/applet/storage/` karena `storage/` dikecualikan dari Git saat fork/materialisasi ulang workspace.
  - Database aktif `/app/applet/storage/hf-fig.db` dibuat baru pada `2026-12-28T10:44:33.646Z` sebelum Stage 11 dimulai; migrasi `0003` **tidak** terbukti menyebabkan kehilangan data.
  - Pemilik proyek secara eksplisit memilih **Opsi B**: menerima database aktif sebagai **baseline baru HF Fig** (bukan klaim pemulihan data historis).
- **Backup Terverifikasi Pra-Stage-11**:
  - File: `storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db` (+ `.manifest.json`)
  - Ukuran: `176128` bytes
  - SHA-256: `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`
  - Verifikasi read-only (`node scripts/db-maintenance.js verify ...`): `valid: true`, `checksumMatch: true`, `rowCountsMatch: true`, `integrityOk: true`, `foreignKeyViolations: 0`, `appliedMigrationCount: 3`, counts `{ assets: 0, audit_logs: 2, documents: 0, folders: 0, pages: 0, user_sessions: 0, users: 1 }`.

---

## 6. Penyimpanan Filesystem Lokal & Proteksi Aset (`apps/server/src/storage/paths.js`, `assetService.js`)
Direktori yang dikelola dan diverifikasi saat startup:
- `./storage/` (akar penyimpanan + `hf-fig.db` aktif)
- `./storage/backups/` (online backup & manifest `.manifest.json`)
- `./storage/documents/` (dokumen/snapshot lokal)
- `./storage/assets/` (aset biner terproteksi dengan nama file UUID)
- `./storage/thumbnails/` (thumbnail preview file)

Stage 11 & 11.2 menyediakan layanan `assetService.js` dan endpoint terproteksi:
- `GET /api/projects/:slug/assets`, `POST /api/projects/:slug/assets`, `GET /api/assets/:id`, `DELETE /api/assets/:id` (di balik `requireAuth`, `requirePasswordChanged`, CSRF/Origin).
- Batas tepat `2 MiB` (`2 MiB + 1` → `413`), allowlist MIME ketat (`image/png`, `image/jpeg`, `image/webp`, `image/gif`; `image/svg+xml` ditolak `415`), validasi konflik `mimeType` vs `dataUriMime` (`400`), validasi kecocokan magic-bytes (`400`), sanitasi nama file, penolakan backslash Windows `\` pada `resolveSafeStoragePath()` (termasuk Linux), `storagePath` disembunyikan pada `POST` dan `GET` list, otorisasi fallback pemilik dokumen untuk aset legacy `user_id = NULL`, penulisan atomik disk → `tx.immediate()` DB insert (rollback unlink), serta reference-counted delete setelah commit.

---

## 7. Strategi Persistent Storage & Recovery Self-Hosted (Stage 11.2)
1. **Pisahkan Volume Data dari Siklus Hidup Container**: Atur `HF_FIG_DB_PATH` dan `HF_FIG_STORAGE_DIR` ke persistent volume di luar container aplikasi (path produksi ditentukan saat deployment, tidak diasumsikan sekarang).
2. **Satu Filesystem POSIX untuk SQLite + Sidecar**: Pastikan `hf-fig.db`, `hf-fig.db-wal`, dan `hf-fig.db-shm` berada pada volume POSIX persisten yang sama; simpan `assets/`, `documents/`, `thumbnails/`, dan `backups/` di bawah `HF_FIG_STORAGE_DIR`.
3. **Backup Eksternal Terjadwal**: Jangan hanya mengandalkan `storage/backups/` di container aplikasi yang sama. Jalankan `npm run db:backup` secara berkala dan replikasikan `.db` + `.manifest.json` + folder `assets/`/`documents/`/`thumbnails/` ke penyimpanan eksternal tahan lama.
4. **Verifikasi Checksum & Recovery**: Verifikasi backup via `node scripts/db-maintenance.js verify <backup>`, hentikan aplikasi sebelum restore, jalankan `node scripts/db-maintenance.js restore <backup> <target> --confirm-restore` (otomatis membuat safety backup & swap atomik), lalu validasi via `npm run db:check` dan `/api/health`.

---

## 8. Status Database Baseline Aktual (Terverifikasi `2026-12-28`, Stage 11.2 — `Approved`, `DEC-022` diterima)
- **File**: `/app/applet/storage/hf-fig.db`
- **Health**: `healthy: true`, `SQLite 3.54.1`, `journalMode: "wal"`, `foreignKeysEnabled: true`, `integrity_check: ok`, `foreignKeyViolations: []`
- **Migrasi Terpasang**: `4` (`0000`–`0003`)
- **Jumlah Tabel**: `7`
- **Jumlah Baris Aktual**: `users: 1`, `user_sessions: 0`, `folders: 0`, `documents: 0`, `pages: 0`, `assets: 0`, `audit_logs: 2`
- **Konsistensi Data**: Nol record orphan, nol referensi lintas user, nol parent folder trashed pada item aktif, nol JSON halaman rusak.
