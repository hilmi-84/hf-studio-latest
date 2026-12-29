# STAGE 12 — File Management

- **Stage ID:** `STAGE-12`
- **Status:** **`APPROVED`** — `12.1` **`APPROVED`** | `12.2` **`APPROVED`** | `12.3` **`APPROVED`** | `12.4` **`APPROVED`**
- **Dependency:** `STAGE-11` (**`APPROVED`**), `STAGE-12.1` (**`APPROVED`**), `STAGE-12.2` (**`APPROVED`**), `STAGE-12.3` (**`APPROVED`**), & `STAGE-12.4` (**`APPROVED`**)
- **Target Baseline `package.json`:** `0.12.0` *(unchanged)*
- **Active Runtime:** `Node.js v22.24.0` (`v26.15.1` tetap *Pending Runtime Migration*)
- **Stack Wajib:** Express.js 4, EJS 7, HTML5, Pure CSS3, Vanilla JS ES Modules, HTML Canvas 2D, SQLite (`better-sqlite3`), Drizzle ORM *(nol React/Vue/Angular/Svelte/TypeScript/Vite/Webpack/Tailwind/Bootstrap)*
- **Date:** `2026-12-28`

> **Status Implementasi Stage 12.1 (`APPROVED`):** Konsistensi lifecycle single-item, pemisahan semantik Content Revision vs Metadata Mutation, pencegahan silent title overwrite di `saveProjectDocument()`, paritas audit log + forced-delete audit, pembersihan aset legacy `user_id IS NULL`, konsistensi ID halaman `page_<uuid>`, dan inline rename editor topbar telah disetujui pemilik proyek.
> **Status Implementasi Stage 12.2 (`APPROVED`):** Sistem thumbnail nyata terisolasi (`renderSnapshotThumbnail` & `createThumbnailScheduler`), API server aman `PUT/GET /api/projects/:slug/thumbnail` + stale-revision guard `metadata_json._thumbnail`, tampilan Grid View + CSP-safe SVG fallback, serta cleanup pasca-commit pada seluruh alur hapus/purge telah disetujui pemilik proyek.
> **Status Implementasi Stage 12.3 (`APPROVED`):** Explorer UX consistency, search scope correctness (pemisahan ketat Active vs Trash + subtree Trash, read-only tanpa mengubah `last_opened_at`/`updated_at`, & isolasi `user_id`), mixed/folder batch `Move` pada multi-select context menu + pelestarian `metadata_json._thumbnail`, koreksi `restoreTrashBatch` child-before-parent, sinkronisasi dinamis sidebar folder tree & 3 modal `<select>`, pintasan `Shift+Click`, `Ctrl/Cmd+A`, & `F2`, serta indikator loading/recovery batch (`data-ws-batch-busy`) telah disetujui pemilik proyek.
> **Status Implementasi Stage 12.4 (`APPROVED`):** Penanganan error SSR Files Workspace dengan inline UI3 alert `.site-alert--error` + aksi recovery (mempertahankan HTTP status 4xx/5xx, sanitasi pesan agar tidak membocorkan SQL/stack/path absolut), perbaikan redirect navigasi subfolder kanonik UUID (preserving `?q=`/`?from=`/`?sort=`/`?layout=`, tanpa loop, tanpa mutasi `last_opened_at`/`updated_at`/`revision`, `404` lintas akun, `409` folder Trash), pemulihan penuh state `formSubmitting` & modal async (`try/catch/finally`, request token stale-response guard, strict JSON parse, 15s timeout, `invalid`/`pageshow`/closeAll reset, `aria-busy`), retry terbatas + logging terstruktur cleanup aset/thumbnail pasca-commit (`projectService.js`, `thumbnailService.js`, `adminService.js`), serta CLI `storage-audit` / `storage-reconcile` / `storage-restore-quarantine` (`npm run db:storage-audit`, `npm run db:storage-reconcile`, default dry-run, konfirmasi eksplisit `--confirm-reconcile`, quarantine manifest di luar `backups/`, guard symlink/traversal/race-condition). Seluruh substage `12.1–12.4` telah **`APPROVED`** (`176/176` baseline tests PASS).

---

## 1. Tujuan Stage 12

Menutup seluruh kekurangan fungsional, konsistensi lifecycle, keamanan/audit, UX explorer, dan error handling pada sistem **File Management HF Fig** — sekaligus membangun **sistem Thumbnail nyata** yang belum ada — **tanpa mengulang atau merusak fitur yang sudah selesai di Stage 10.5–11**.

---

## 2. Audit Kondisi Aktual (Sudah Tersedia vs Belum Tersedia)

### A. Sudah Terimplementasi dari Stage 10.5, 10.8, 10.10 & 11 (Jangan Diulang)
- **Dashboard & Routing Canonical:** `/files`, `/files/recent`, `/files/trash`, `/files/trash/f/:folderId`, `/files/folder/:uuid` (legacy `/files/f/:id` & slug `302`), `/files/design/:uuid` (legacy `/files/project/:slug` `302`), `GET/POST /files/new` (`apps/web/routes/webRoutes.js`).
- **Grid & List View:** Switcher layout dengan persistensi cookie `hf_fig_ws_layout` + `localStorage`, List View terpadu (`Name`, `Last Modified`, `Created`, `Type`), Explorer ordering *Folders dulu lalu Designs*.
- **Folder & Subfolder:** Create, Rename, Move (anti-circular), Duplicate subtree rekursif, Cascading Trash/Restore/Delete Forever (`0002_folder_trash_lifecycle.sql`), sidebar Folder Tree root-only (`folderTree.js`, state per user di `localStorage`).
- **Sorting & Recent:** 6-option grouped Sort dropdown pada `/files` dan `/files/folder/:uuid`; urutan terkunci `last_opened_at DESC` tanpa UI sort di `/files/recent`.
- **Selection & DnD:** Multi-select & Pointer Events marquee di seluruh 4 view (`files.js`), Drag-and-Drop single/multi project & folder/subfolder ke sidebar tree, kartu folder, breadcrumb, dan root `All Files`.
- **Project Lifecycle & Batch APIs:** Create (`blank`/`showcase`), Duplicate (deep-clone pages & node re-keying + shared ref-counted assets), Move (`POST /api/projects/move`, `POST /api/folders/move`), Trash, Restore, Delete Forever (`requireTrashed`), Empty Trash.
- **Asset API & Hardening (Stage 11 / 11.2):** `GET/POST /api/projects/:slug/assets`, `GET/DELETE /api/assets/:id`, magic-byte check, `400 ASSET_MIME_MISMATCH`, `415` SVG block, `2 MiB` cap, backslash traversal guard (`paths.js`), 3 indeks performa (`0003`), online backup/verify/restore/health (`maintenance.js`, `scripts/db-maintenance.js`).

### B. Kekurangan Aktual (`Partial` / `Missing`) yang Menjadi Scope Stage 12
1. **Thumbnail & Preview (`MISSING`):**
   - `documents.thumbnail_path` selalu `NULL` (`projectService.js:1239, 1765`).
   - `storage/thumbnails/` sudah dibuat oleh `paths.js:14, 23` namun kosong (`0` file).
   - `formatProjectSummary()` (`projectService.js:265-288`) tidak mengekspos URL thumbnail.
   - Grid View (`files.ejs:429-447`, `files.js:1276-1288` `buildProjectThumbSvg()`) menampilkan SVG placeholder statis identik untuk seluruh desain; List View hanya ikon generik 16px.
   - Belum ada generator, endpoint upload/serve, invalidasi konten, cleanup saat delete/purge, maupun fallback teruji.
2. **Rename Project & Topbar Editor (`PARTIAL`):**
   - Tidak ada inline rename di editor topbar (`topbar.ejs:31` statis); listener `doc:renamed` (`autosave.js:231`) tidak pernah di-emit di seluruh repo.
   - Tidak ada pintasan `F2` / double-click rename di explorer.
   - `renameProject()` (`projectService.js:2146`) tidak memeriksa `isTrashed`, tidak mencatat audit log, dan menaikkan `revision` (berisiko memicu `409 REVISION_CONFLICT` pada tab editor terbuka).
3. **Audit Logging & Revision Consistency (`PARTIAL`):**
   - Enam operasi tunggal belum memanggil `recordAuditLog()`: `renameProject`, `moveProject`, `trashProject`, `restoreProject`, `renameFolder`, `moveFolder` (berbeda dengan padanan batch-nya).
   - `moveProject()` (`projectService.js:2297`) menaikkan `revision`, sedangkan `moveProjectsBatch()` tidak.
   - `restoreProject()` (`projectService.js:2994`) tidak memeriksa `if (!project.isTrashed)`.
   - `DELETE /api/projects/:slug?force=true` & `DELETE /api/folders/:id?permanent=true&force=true` (`projectController.js:272, 400`) mem-bypass `requireTrashed` tanpa catatan audit eksplisit.
   - `saveProjectDocument()` (`projectService.js:2004-2009`) belum memakai `getProjectByIdentifier()`.
   - Delete `assets` pada `permanentlyDeleteProject` / `emptyUserTrash` memakai `AND user_id = ?` (berisiko menyisakan orphan untuk aset legacy `user_id IS NULL`, tidak seperti `adminService.js:416`).
4. **Explorer UX, Search & Batch Parity (`PARTIAL`):**
   - `files.js:2284` menyembunyikan aksi `Move` pada multi-select context menu saat folder ikut dipilih, padahal `POST /api/folders/move` sudah mendukung pemindahan campuran.
   - Live Search popup (`workspaceSearch.js`) hanya mencari project aktif (tidak mencakup folder maupun Trash); belum ada inline filter di toolbar.
   - Batch duplicate & batch restore folder di `files.js:2487-2532` tidak menyinkronkan sidebar tree maupun `<select>` modal sampai reload.
   - Belum ada `Shift+Click` range select, `Ctrl/Cmd+A` select-all, `F2` rename, indentasi hierarki dropdown parent `Create Folder` (`files.ejs:495-500`), maupun indikator loading pada operasi batch.
5. **Error Handling & Reliability (`PARTIAL`):**
   - Enam route SSR project (`webRoutes.js:573-628`) tidak memiliki `try/catch` sehingga error melempar halaman `forbidden.ejs`.
   - Route SSR folder (`webRoutes.js:447-570`) kehilangan konteks `activeFolder` saat re-render error.
   - `webRoutes.js:511-515, 555-560`: men-trash/menghapus **subfolder** dari halaman **parent folder** me-redirect keluar ke `/files` atau `/files/trash`.
   - `handleMenuSubmit()` (`files.js:2681-2687`) hanya mereset `formSubmitting` saat `closeAll()`.
   - Belum ada inspeksi/laporan file orphan untuk `storage/assets/` dan `storage/thumbnails/` di `maintenance.js`.

---

## 3. Batasan Scope (In-Scope vs Out-of-Scope)

- **In-Scope Stage 12:** Lifecycle & audit parity (12.1), real client-side Canvas thumbnail + protected server storage/serving/cleanup (12.2), explorer UX/search/batch parity (12.3), SSR error handling/redirect fixes + orphan check utility + regression suite (12.4).
- **Out-of-Scope Stage 12 (Dilarang Masuk Stage 12):**
  - Fitur **HTML to Design** (dipisahkan ke **`STAGE-19`**, dokumen [`STAGE-18-HTML-TO-DESIGN.md`](STAGE-18-HTML-TO-DESIGN.md) yang dinomori ulang dari `STAGE-18` saat Developer Mode dipromosikan ke `STAGE-18`).
  - Fitur **AI Design Agent System** (dipisahkan ke **`STAGE-20`**, dokumen [`STAGE-19-AGENT-SYSTEM.md`](STAGE-19-AGENT-SYSTEM.md) yang dinomori ulang dari `STAGE-19`).
  - Advanced Graphics: Bézier, boolean ops, masking, gradien, image node fills (`STAGE-13`).
  - Component System (`STAGE-14`), Prototyping (`STAGE-15`), Performance/Virtualization (`STAGE-16`).
  - Perubahan runtime Node.js (`v26.15.1` tetap pending), bundler/framework terlarang, atau rebuild tabel destruktif SQLite (`DEC-021`).

---

## 4. Rencana Pembagian Substage

### Stage 12.1 — File Lifecycle Consistency, Inline Rename & Audit Parity
- **Deliverables:** Inline rename di editor topbar (`topbar.ejs`, `toolbar.js`, emit `doc:renamed` ke `autosave.js`); guard `isTrashed` di `renameProject()` & `restoreProject()`; stop bump `revision` pada `renameProject()` & `moveProject()`; `recordAuditLog()` pada 6 operasi tunggal + flag `forced: true` untuk `?force=true`; standarisasi lookup `saveProjectDocument()`; perapihan penghapusan aset legacy `user_id IS NULL` (`OR`); penyeragaman generator ID page.
- **File terdampak utama:** `apps/server/src/services/projectService.js`, `apps/server/src/controllers/projectController.js`, `apps/web/views/partials/topbar.ejs`, `apps/web/public/js/components/toolbar.js`, `apps/web/public/js/core/autosave.js`.
- **Migrasi DB:** Tidak ada.

### Stage 12.2 — Real Thumbnail Generation & Protected Preview System
- **Deliverables:**
  - Generator client-side offscreen `<canvas>` (`apps/web/public/js/core/thumbnailGenerator.js`) menggunakan `renderPageTree()` (`@hf-fig/canvas-engine`, patuh `DEC-010`, tanpa dependency native server).
  - Service server `apps/server/src/services/thumbnailService.js` + endpoint:
    - `PUT /api/projects/:slug/thumbnail` (CSRF/Origin, `user_id` owner-only, anti-trashed, allowlist `image/webp` & `image/png`, magic-byte check, tolak SVG `415`, batas ukuran aman e.g. `512 KiB`, UUID filename, `resolveSafeStoragePath('thumbnails', ...)`, atomic write → DB update → unlink file thumbnail lama pasca-commit).
    - `GET /api/projects/:slug/thumbnail` (owner-only `user_id`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-cache` + `?v=<updated_at>` bust, `404` bila kosong/hilang → fallback SVG).
  - Ekspos `thumbnailUrl` (tanpa path filesystem) pada `formatProjectSummary()`.
  - Trigger pembuatan/pembaruan pada save/autosave ter-debounce, keluar editor bila dirty, dan duplikasi aman (reset `NULL` atau salin thumbnail).
  - Cleanup file thumbnail pada `permanentlyDeleteProject`, `permanentlyDeleteFolder`, `permanentlyDeleteTrashBatch`, `emptyUserTrash`, dan `adminService.deleteManagedUser(purge)`.
  - Render `<img>` nyata dengan fallback SVG rapi di Grid View (mempertahankan kartu 2-baris Stage 10.8) dan preview mini opsional di List View (mempertahankan kolom `Type` Stage 10.10).
- **Migrasi DB:** Tidak wajib (`documents.thumbnail_path` & `storage/thumbnails/` sudah tersedia).

### Stage 12.3 — Explorer UX, Search Scope & Batch Parity
- **Deliverables:** Aktifkan mixed/folder `Move` pada multi-select context menu (`files.js:2284` → `POST /api/folders/move`); sync DOM sidebar tree & dropdown `<select>` setelah batch duplicate/restore folder; perluas Live Search popup (`workspaceSearch.js`) mencakup folder & opsi Trash; pintasan keyboard `F2` (rename), `Ctrl/Cmd+A` (select all), `Shift+Click` (range select); indentasi hierarki dropdown parent `Create Folder`; indikator loading pada aksi batch/menu.
- **Migrasi DB:** Tidak ada.

### Stage 12.4 — Error Handling Reliability, Orphan Reconciliation & Regression Suite
- **Deliverables:** `try/catch` inline alert pada 6 route SSR project (`webRoutes.js:573-628`); pertahankan `activeFolder` saat error mutasi folder (`webRoutes.js:447-570`); perbaiki redirect subfolder saat `trash`/`delete` (`webRoutes.js:506-515, 546-560`); perbaiki reset `formSubmitting` (`files.js:2681-2687`); utilitas read-only deteksi file orphan `storage/assets/` & `storage/thumbnails/` di `maintenance.js` / `scripts/db-maintenance.js`; suite tes `tests/stage12-file-management.test.js`.
- **Migrasi DB:** Tidak ada.

---

## 5. Lima Klarifikasi Teknis Wajib (Finalisasi Spesifikasi)

> Ditambahkan berdasarkan review teknis dan audit ulang source code aktual (`autosave.js`, `projectService.js`, `adminService.js`, `projectController.js`, `site.css`). **Seluruh deliverable dan acceptance criteria pada Bagian 2–4 tetap berlaku penuh.**

### A. Thumbnail Generation & Revision Consistency
1. **Snapshot Konsisten:** Thumbnail **wajib** dirender dari *immutable cloned snapshot* dokumen/page hasil serialisasi (`state.engine.serializeDocument(state.documentId)` + `renderPageTree()`), bukan dengan membaca node live yang sedang dimutasi di canvas/editor selama gesture drag, resize, atau text editing.
2. **Isolasi State Editor:** Proses rendering offscreen `<canvas>` tidak boleh mengubah kamera viewport editor, seleksi aktif, `historyManager`, maupun `dirty` flag autosave.
3. **Spesifikasi Output Resmi:**
   - **Dimensi & Rasio:** **`640 × 400` px (`aspect-ratio: 16 / 10`)**, cocok tepat dengan CSS aktual `.ws-project-thumb { aspect-ratio: 16 / 10; }` (`apps/web/public/css/site.css:1403`).
   - **Scaling:** *fit-to-content bounds* seluruh node visible pada `activePage` (dengan padding aman ~`24px` proporsional); bila page kosong, tampilkan warna latar `backgroundColor` page (fallback dark studio `#2C2C2C`). Untuk List View, gunakan aset yang sama dengan scaling CSS (`object-fit: cover`).
   - **Format & Batas Ukuran:** Prioritas **`image/webp`** (quality `0.82`) dengan fallback **`image/png`** bila encoder browser tidak mendukung WebP; batas keras server **`512 KiB`** (validasi magic-byte + allowlist + tolak SVG `415`).
4. **Decoupled dari Autosave:** Kegagalan generation atau upload thumbnail **tidak boleh** menggagalkan autosave konten (`PUT /api/projects/:slug/document`), mengunci `conflictLocked`, atau mengubah status `Saved · r<N>`.
5. **Preservasi Thumbnail Lama:** Jika validasi, penulisan file sementara, atau transaksi DB gagal saat upload thumbnail baru, **file thumbnail lama dan nilai `documents.thumbnail_path` lama tidak boleh dihapus atau rusak**.
6. **Stale-Revision Guard (Anti-Overwrite):** Setiap upload thumbnail wajib membawa `sourceRevision` (content revision yang dirender).
   - Server menyimpan/membandingkan `sourceRevision` (atau timestamp/monotonic version terikat `documents.revision` saat ini — **catatan:** lihat *Bagian 7* terkait opsi kolom `thumbnail_revision` jika ingin persistensi lintas restart untuk kasus concurrent multi-tab) dan **menolak/mengabaikan (`409 STALE_THUMBNAIL_REVISION`)** upload yang revision-nya lebih kecil daripada revision thumbnail terbaru yang sudah tersimpan untuk dokumen tersebut.
   - Server juga menolak upload dengan `sourceRevision > docRow.revision` (`400 INVALID_THUMBNAIL_REVISION`).
7. **Debounce & Frequency Limiting:**
   - Debounce thumbnail client terpisah dari autosave konten (`DEBOUNCE_MS = 700ms` di `autosave.js:1`), misalnya **`2000ms`–`3000ms`** setelah autosave konten berhasil, plus rate limit / cooldown minimal per dokumen agar editing cepat tidak membanjiri upload.
   - Upload ulang dilewati jika `contentRevision` terakhir yang sudah berhasil dibuat thumbnail-nya tidak berubah.
8. **Concurrency & Ordering:**
   - **Client:** single-flight queue per tab (hanya 1 upload thumbnail in-flight; bila revision baru selesai autosave saat upload lama berjalan, antrekan **hanya snapshot revision terbaru** dan abaikan intermediate). Gunakan `AbortController` saat upload baru menggantikan upload lama yang belum terkirim.
   - **Server:** serialisasi update `documents.thumbnail_path` di dalam `sqlite.transaction(...).immediate()`, tulis ke file UUID sementara baru, update DB atomik, baru unlink file lama **pasca-commit**.
9. **Larangan Bocor Path Fisik:** `listUserProjects()` saat ini menyeleksi `d.thumbnail_path AS thumbnailPath` mentah (`projectService.js:1494`). Pada Stage 12.2, `listUserProjects()` & `formatProjectSummary()` **wajib menghapus `thumbnailPath` mentah** dari payload JSON API dan hanya mengekspos **`thumbnailUrl`** (selaras dengan hardening `storagePath` di Stage 11.2).

### B. Filesystem Cleanup & Database Transaction
SQLite (`better-sqlite3`) dan filesystem lokal **tidak memiliki transaksi atomik bersama (2PC)**. Oleh karena itu, Stage 12 wajib menegakkan pola kompensasi yang aman:

1. **Delete-After-Commit:** File lama (thumbnail terganti, thumbnail proyek terhapus, maupun file aset tak terpakai) **dilarang dihapus sebelum transaksi SQLite benar-benar `COMMIT`**.
2. **Non-Fatal Post-Commit Cleanup:** Kegagalan `fs.unlinkSync()` setelah `COMMIT` **tidak boleh** membatalkan status sukses operasi, merusak baris database, atau memicu error `500` ke pengguna.
   - *Temuan audit aktual:* `unlinkUnusedAssetPaths()` (`projectService.js:51-63`) saat ini menelan error secara diam-diam (`catch { // ignored }`). Pada Stage 12.4, fungsi cleanup wajib mencatat kegagalan ke log terstruktur (tanpa secret/path absolut ke response HTTP) dan/atau mendaftarkan path relatif gagal ke antrean rekonsiliasi.
3. **Mekanisme Retry & Rekonsiliasi:** Sediakan helper cleanup terkelola dengan retry terbatas (mis. retry ringan untuk `EBUSY`/`EPERM` transien) serta alat CLI **rekonsiliasi read-only + cleanup eksplisit terkonfirmasi** di `apps/server/src/database/maintenance.js` / `scripts/db-maintenance.js` untuk menuntaskan file yang gagal terhapus.
4. **Deteksi Orphan Ganda (Stage 12.4):** Mode diagnostik `db:check` / maintenance wajib mampu mendeteksi:
   - **Orphan Asset Files** di `storage/assets/` (tidak ada baris `assets.storage_path` yang merujuknya).
   - **Orphan Thumbnail Files** di `storage/thumbnails/` (tidak ada baris `documents.thumbnail_path` yang merujuknya).
   - *(Opsional read-only)* **Dangling DB References** (`documents.thumbnail_path` / `assets.storage_path` yang menunjuk file hilang di disk).
5. **Reference Counting Ketat:** Jangan pernah menghapus file fisik yang masih direferensikan oleh baris dokumen atau aset lain (termasuk hasil *Duplicate Project/Folder*). Untuk `storage/thumbnails/`, setiap file baru wajib memakai UUID unik; jika Stage 12.2 menyalin baris `thumbnail_path` saat duplicate, cleanup **wajib** mengecek `SELECT COUNT(*) FROM documents WHERE thumbnail_path = ? === 0` sebelum unlink.
6. **Crash Safety:** Jika server berhenti mendadak di antara *write file baru → DB commit* atau *DB commit → unlink file lama*, database tetap konsisten 100%; sisa file yatim sementara terdeteksi dan aman dibersihkan melalui alat rekonsiliasi Stage 12.4 tanpa menyentuh file aktif. *(Saat upload gagal sebelum commit, lakukan unlink rollback terhadap file sementara baru yang baru dibuat.)*

### C. Content Revision vs Metadata Mutation
Tiga konsep wajib dipisahkan secara eksplisit di service layer dan API:

| Konsep | Definisi | Dampak ke `documents.revision` | Dampak ke `audit_logs` |
| :--- | :--- | :--- | :--- |
| **Content Revision** | Perubahan isi desain (node, hierarchy, styles, text, pages, `active_page_id`, page background/order) yang disimpan via `PUT /api/projects/:slug/document`. | **Naik (`+1`)** dan divalidasi dengan `expectedRevision` (**optimistic concurrency tetap wajib aktif**). | Sesuai kebijakan autosave (tidak wajib setiap debounce). |
| **Metadata Mutation** | Perubahan nama (`renameProject`), pemindahan folder (`moveProject`, `moveProjectsBatch`, `moveFolder`, `moveFoldersBatch`), trash/restore (`trashProject`, `restoreProject`, `trashFolder`, `restoreFolder`), dan pembaruan `thumbnail_path`. | **TIDAK menaikkan `revision`.** | — |
| **Audit Event** | Rekaman akuntabilitas atas aksi pengguna (`project_renamed`, `project_moved`, `project_trashed`, `project_restored`, `folder_renamed`, `folder_moved`, dll.). | Independen dari `revision`. | **WAJIB tetap tercatat** walau `revision` tidak berubah. |

> **Konflik Teknis Nyata yang Ditemukan Saat Audit Ulang (`projectService.js:2034, 2070` & `autosave.js:117-120`):**  
> Saat ini, `saveProjectDocument()` unconditionally menjalankan `SET title = nextTitle` memakai `incomingDoc.name` dari snapshot Tab A. Artinya, **sekalipun `renameProject()` tidak lagi menaikkan `revision`**, jika **Tab A** mengedit kanvas lalu autosave dengan snapshot lama, **Tab A akan diam-diam menimpa judul baru hasil rename Tab B kembali ke judul lama!**  
> **Mitigasi Wajib di Stage 12.1:** `saveProjectDocument()` **wajib mempertahankan `docRow.title` di database** (hanya memperbarui `title` via endpoint rename eksplisit `PATCH /api/projects/:slug` / `POST /files/project/:slug/rename`, atau flag eksplisit bila rename berasal dari topbar editor), dan `autosave.js` menyinkronkan nama di `state.engine` ketika `payload.title` dari server berbeda dengan nama lokal.

**Skenario Regression Wajib (Optimistic Concurrency Tetap Aktif):**
1. **Tab A** membuka project `rev 3` dan mengedit node kanvas.
2. **Tab B** melakukan **rename** atau **move** project tersebut (`rev` tetap `3`, audit event tercatat).
3. **Tab A** menyimpan perubahan konten → **BERHASIL** (`rev 4`) tanpa `409` palsu **dan tidak menimpa judul/folder baru dari Tab B**.
4. **Tab A & Tab B** sama-sama mengubah **konten kanvas** dari `rev 4` → penyimpanan kedua **WAJIB tetap ditolak `409 REVISION_CONFLICT`**.

### D. Search Scope & Ownership Isolation
Perilaku pencarian (baik Live Search popup maupun query `?q=` pada halaman/API):

1. **Pemisahan Aktif vs Trash:** Pencarian pada cakupan aktif (`view=all`, `view=recent`, `folder`) **wajib hanya mengembalikan `is_trashed = 0`** dan tidak pernah mencampur item Trash.
2. **Cakupan Trash Eksplisit:** Item dengan `is_trashed = 1` **hanya** muncul ketika pengguna secara eksplisit memilih cakupan Trash (`view=trash` / halaman `/files/trash`).
3. **Strict `user_id` Isolation:** Seluruh query pencarian project maupun folder wajib memfilter `user_id = ?` di SQL (nol penyaringan kepemilikan hanya di JS client).
4. **Navigasi Tepat:**
   - Hasil project aktif → `/files/design/:uuid` (atau URL canonical dengan `?from=` ter-sanitasi).
   - Hasil folder aktif → `/files/folder/:uuid`.
   - Hasil folder Trash → `/files/trash/f/:folderId`.
   - Hasil project Trash → tidak membuka editor; arahkan ke `/files/trash` (atau parent folder Trash bila ada) untuk aksi Restore / Delete Forever.
5. **Read-Only / Tanpa Efek Samping:** Pencarian **dilarang** memperbarui `last_opened_at` atau `updated_at` (baik untuk project maupun folder).
6. **Konsistensi Subtree Trash:** Folder dan dokumen yang berada di dalam subtree folder Trash (`is_trashed = 1` hasil cascading Stage 10.8) harus tetap konsisten: tidak muncul di search aktif dan dapat ditemukan di search Trash dengan indikasi konteks parent Trash bila relevan. *(Cek juga ketiadaan anomali `activeDocumentsInTrashedFolders` / `activeFoldersInTrashedParents`.)*
7. **Nol Kebocoran Lintas Akun:** Query `folderId`, `q`, `view`, dan pagination tidak boleh mengembalikan jumlah hasil, nama folder, `activePageName`, ataupun `thumbnailUrl` milik akun lain.

### E. Regression & Failure Testing (Database & Storage Sementara)
Seluruh test Stage 12 wajib menggunakan SQLite dan direktori storage sementara (`tests/helpers/testServer.js` di `os.tmpdir()`). **Database aktif `storage/hf-fig.db` dan backup `DEC-022` dilarang dipakai sebagai database test.**

1. Dua permintaan thumbnail bersamaan untuk dokumen sama (no corruption / no permanent orphan).
2. Thumbnail revision lama selesai lebih lambat daripada revision baru (stale upload tidak menimpa thumbnail baru).
3. Upload thumbnail gagal setelah file sementara ditulis (file temp dibersihkan, thumbnail lama utuh).
4. Database gagal saat memperbarui `documents.thumbnail_path` (rollback bersih, file baru dihapus, autosave dokumen tetap jalan).
5. File thumbnail hilang atau korup di disk (API aman tanpa bocor path fisik, UI fallback SVG).
6. Filesystem cleanup gagal setelah DB commit (DB tetap konsisten, error dicatat / terdeteksi rekonsiliasi orphan).
7. Penghapusan permanen project dibatalkan oleh kegagalan transaksi (DB row, `pages`, `assets`, dan file fisik utuh).
8. Autosave bersamaan dengan Rename (Tab A tetap sukses tanpa `409` palsu dan tidak menimpa judul baru Tab B).
9. Move bersamaan dengan editor terbuka (Tab A tetap sukses menyimpan konten; konflik **konten** sejati tetap `409 REVISION_CONFLICT`).
10. Batch operation gagal (UI keluar dari loading state, banner error muncul, kontrol kembali aktif, `formSubmitting` tidak terkunci).
11. SSR error pada mutasi folder/project tetap mempertahankan konteks folder aktif (`activeFolder`) dan menampilkan alert inline.
12. Isolasi pencarian antar-user dan pemisahan ketat aktif vs Trash (termasuk subtree Trash & verifikasi `last_opened_at` tidak berubah).

*(Tercatat pula sebagai matriks `T12-P01`–`T12-P12` berstatus `PLANNED — NOT EXECUTED` di `docs/TESTING.md`.)*

---

## 6. Acceptance Criteria & Definition of Done

- Seluruh 12 operasi file & folder (single + batch) konsisten validasi `isTrashed`, `user_id` isolation, `audit_logs`, dan pemisahan *content revision* vs *metadata mutation*.
- Inline rename judul di topbar editor berfungsi, ter-persist ke SQLite, tidak ditimpa balik oleh snapshot autosave basi, dan tidak memicu `409` palsu saat dilakukan bersamaan dengan edit kanvas.
- Thumbnail nyata (`640 × 400`, `16:10`, WebP/PNG ≤ `512 KiB`) dihasilkan dari *immutable snapshot* Canvas 2D (mengikuti `DEC-010`), dilindungi stale-revision guard, tersimpan di `storage/thumbnails/`, tampil di Grid View dengan fallback SVG saat kosong/rusak, terlindung kepemilikan `user_id` + magic-byte + anti-traversal, tidak membocorkan `thumbnailPath` mentah di JSON API, dan terhapus aman pasca-commit.
- Mixed/folder batch `Move` berfungsi dari UI context menu; sidebar tree tetap sinkron pasca duplicate/restore.
- Search memisahkan aktif vs Trash secara ketat, mencakup subtree Trash hanya di scope Trash, terisolasi per `user_id`, dan tidak mengubah `last_opened_at`.
- Seluruh route SSR mutasi file/folder menampilkan error inline tanpa kehilangan konteks subfolder.
- **Regression Preservation:** Stage 10.5 (auth/RBAC), 10.6–10.6.2 (canonical `/files/design/:uuid`, `/files/folder/:uuid`, `withEmptyFragment`), 10.7 (dropdowns), 10.8 (UI3 workspace/2-line grid/recent/sort), 10.9 (admin shell), 10.10 (multi-select/DnD/Explorer `Type`), 10.11 (landing), Stage 11 (`0003`, `maintenance.js`, `assetService.js`, `DEC-021`, `DEC-022`).
- **Quality Gates:** `npm test` PASS (`0` fail, termasuk `T12-P01`–`T12-P12` di temp SQLite/storage), `compile_applet` PASS, `lint_applet` PASS, `npx drizzle-kit check` PASS, `npm run db:check` read-only `healthy: true`, dan checklist Live Preview manual selesai (`NO_HEADLESS_BROWSER`).

---

## 7. Database Migration & Preservation Assessment

- **Perubahan Schema:** **TIDAK ADA (`0` migrasi baru; tetap `4` migrasi `0000`–`0003`).** `documents.thumbnail_path`, indeks Stage 11 (`0003`), dan folder `storage/thumbnails/` sudah tersedia.
- **Implementasi Stale-Revision Guard Terpilih pada Stage 12.2 (Zero Migration — Persisten):**
  - Menyimpan objek internal `_thumbnail: { revision, updatedAt, width, height, mimeType }` di dalam `documents.metadata_json` bersama `documents.thumbnail_path` secara atomik di `sqlite.transaction(...).immediate()` tanpa menaikkan `documents.revision`, `updated_at`, maupun `last_opened_at`, serta menghapus `_thumbnail` dari respons publik `formatProjectSummary()` (`thumbnailUrl`, `thumbnailRevision`, `thumbnailUpdatedAt` diekspos aman tanpa `thumbnailPath`).
  - Hasilnya persisten penuh lintas restart server sambil menjaga `appliedMigrationCount === 4` dan kompatibilitas penuh dengan baseline DB `storage/hf-fig.db`.
- **Preservasi Baseline (`DEC-022`):**
  - Backup terverifikasi `storage/backups/hf-fig-2026-12-28T11-01-33-399Z-pre-stage11.db` cocok SHA-256 `7113f9f126f9f3e349611ad52d62ddbbb322fd75c662ce97478c22b30785e4ad`.
  - Database aktif `storage/hf-fig.db` wajib dibiarkan utuh selama pengujian otomatis (seluruh test wajib menggunakan `tests/helpers/testServer.js` di `os.tmpdir()`).
  - *Catatan faktual saat audit read-only (`2026-12-28`):* DB aktif saat ini berisi `1` user, `1` session, `0` folders, `1` document (`doc_669fcd1c-66a2-4e33-ae63-2f0561a60f38`, `"Untitled"`, `revision: 3`, `thumbnail_path: null`), `1` page, `0` assets, dan `4` `audit_logs` (`bootstrap_admin`, `login_success`, `login_success`, `project_created`) — aktivitas setelah snapshot `DEC-022` (`1/0/0/0/0/0/2`).

---

## 8. Status & Stop Condition

- **Stage 11, Stage 12.1, Stage 12.2, Stage 12.3, & Stage 12.4:** **`APPROVED`**.
- **Stage 13 (+ 13.1):** `READY FOR REVIEW` *(lihat `docs/stages/STAGE-13.md`)*.
- **Stage 14–19:** `PLANNED — NOT STARTED`.
