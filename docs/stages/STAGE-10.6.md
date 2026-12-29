# STAGE 10.6 — Routing & Project Identity Stabilization

**Target Version:** `v0.12.1`  
**Stage ID:** `STAGE-10.6`  
**Baseline:** `STAGE 10.5 — Multi-User Auth, Admin Management, File Workspace & Public Landing` (`v0.12.0`, `Approved`)  
**Status:** **`Ready for Review`** *(Belum `Approved`; Stage 10.7 / Stage 11 belum dimulai)*  
**Date:** `2026-12-27`

---

## 1. Tujuan & Ruang Lingkup

Menstabilkan konsistensi navigasi SSR Express, perilaku refresh halaman, autentikasi berbasis sesi dan redirect `next`, serta identitas URL project permanen yang tidak bergantung pada judul.

**Di luar scope (tidak diubah):**
- Tidak ada redesign landing page, Files Workspace, atau account dropdown.
- Tidak ada fitur Stage 10.7 atau Stage 11.
- Tidak ada perubahan skema database, migrasi baru, reset database, maupun penulisan ulang/duplikasi baris dokumen legacy.

---

## 2. Penyebab Aktual Masalah Routing & Refresh (Audit Source Code)

Audit menyeluruh terhadap `apps/web/routes/webRoutes.js`, `apps/server/src/app.js`, middleware, controller, service, view EJS, dan seluruh modul client JS menunjukkan **tidak ada** redirect global ke `/#capabilities`, **tidak ada** pemanggilan `history.pushState`/`replaceState`, `<meta http-equiv="refresh">`, maupun service worker; `#capabilities` hanya muncul sebagai anchor internal `<a href="#capabilities">` pada `landing.ejs:12`, dan satu-satunya penggunaan `localStorage` adalah lebar panel editor (`hf-fig.workspace.panels`) pada `workspaceLayout.js`.

Enam cacat aktual pada source code yang ditemukan dan diperbaiki:
1. `GET /` merender landing page publik untuk pengguna yang sudah login tanpa mengarahkan ke `/files/recent` dan tanpa header `Cache-Control: no-store`.
2. `apps/web/views/partials/workspace-sidebar.ejs` masih menampilkan tautan `<a href="/">Home</a>` yang mengembalikan pengguna workspace ke landing page publik.
3. Fallback autentikasi/error pada `authController.js`, `auth.js`, `errorHandler.js`, dan `not-found.ejs` mengarah ke `/files`, bukan `/files/recent`.
4. `sanitizeNextUrl()` belum menolak karakter kontrol ASCII, encoded slash (`/%2f`, `/%5c`), origin lintas-host via parsing `URL`, route `/setup`, `/api`, root `/`, serta belum menghapus `#fragment`.
5. Tombol kembali editor (`.topbar-back-link` dan aksi menu `back-to-files`) di-hardcode ke `/files`, sehingga kehilangan konteks view/folder asal (`?from=...`).
6. `createProject()` dan `duplicateProject()` menurunkan `slug` dari judul awal (mis. `untitled-49bbdd22`), sehingga URL project terlihat terikat pada judul sementara saat pertama dibuat.

---

## 3. Strategi Identitas URL Project & Migrasi Database

- **Identitas URL kanonis**: Menggunakan kolom permanen `documents.id` (`doc_<uuid>`) sebagai URL kanonis `/files/project/<id>`.
- **Alasan**: `documents.id` sudah menjadi Primary Key yang unik, immutable, tidak pernah berubah saat rename, dan tidak membawa jejak judul awal seperti `untitled-...`.
- **Kompatibilitas slug legacy**: Pencarian di `getProjectByIdentifier()` dan `saveProjectDocument()` memprioritaskan `d.id = ?` lalu fallback ke `d.slug = ?` (keduanya selalu dibatasi oleh `d.user_id = ?`). Membuka URL slug legacy (mis. `/files/project/untitled-49bbdd22`) melakukan redirect kanonis `302` ke `/files/project/<id>` sambil mempertahankan query `?from=...` yang valid — tanpa menduplikasi atau mengubah baris di database.
- **Migrasi database**: **Tidak diperlukan.** Nol perubahan skema Drizzle (`0000_initial_foundation.sql` dan `0001_overrated_husk.sql` tetap utuh).

---

## 4. File yang Diubah

- `apps/server/src/middleware/auth.js` — Memperketat `sanitizeNextUrl(rawNext, '/files/recent')`, menambah whitelist ketat `sanitizeWorkspaceReturnUrl(rawFrom, '/files')`, dan menyelaraskan redirect/fallback `requireAuth`/`requireAdmin`.
- `apps/server/src/controllers/authController.js` — Menambah `Cache-Control: no-store` pada landing/setup, mengalihkan pengguna login dari `/` ke `/files/recent` (atau `/files/settings?forcePasswordChange=1`), serta default post-login ke `/files/recent`.
- `apps/server/src/middleware/errorHandler.js` — Menambah `Cache-Control: no-store` dan fallback authenticated `backUrl` ke `/files/recent`.
- `apps/server/src/services/projectService.js` — Menambah `formatProjectSummary()` (`editorUrl: /files/project/${row.id}`), `getProjectById()`, `getProjectByIdentifier()`, menetapkan `slug = docId` untuk project baru & duplikat, serta menjaga isolasi `user_id` di seluruh lookup/autosave/rename/move/trash/restore/delete.
- `apps/server/src/controllers/projectController.js` — Mengembalikan `editorUrl` berbasis `project.id` pada create/duplicate dan meneruskan `id` saat update.
- `apps/web/routes/webRoutes.js` — Redirect `POST /files/new` ke `/files/project/${project.id}`, kanonisasi `302` URL slug legacy ke `/files/project/${existing.id}`, validasi `?from=` via `sanitizeWorkspaceReturnUrl()`, dan meneruskan `backToFilesUrl`/`editorUrl` ke editor.
- `apps/web/views/partials/workspace-sidebar.ejs` — Menghapus tautan `<a href="/">Home</a>` dari sidebar workspace dan mengarahkan brand link ke `/files/recent`.
- `apps/web/views/pages/not-found.ejs` — Mengarahkan fallback pengguna login ke `/files/recent`.
- `apps/web/views/pages/files.ejs` & `apps/web/public/js/pages/files.js` — Menggunakan `p.id` pada link buka project (disertai `?from=`), form aksi, serta modal `rename`/`move` (`data-project-id`).
- `apps/web/views/pages/index.ejs`, `apps/web/views/partials/topbar.ejs`, & `apps/web/public/js/components/toolbar.js` — Menghubungkan `.topbar-back-link` dan aksi `back-to-files` ke `backToFilesUrl` setelah menunggu `flushIfNeeded({ keepalive: true })`.
- `apps/web/public/js/core/autosave.js` — Memakai `meta.id || meta.slug` untuk endpoint `PUT /api/projects/:key/document` dan mempertahankan `window.location.search` saat redirect sesi habis ke `/login?next=`.
- `tests/stage10-5-files-autosave.test.js` — Menyelaraskan assertion URL project baru ke pola `/^\/files\/project\/doc_[0-9a-f-]+$/`.
- `tests/stage10-6-routing-identity.test.js` — Suite regresi baru (4 subtest).

---

## 5. Verifikasi & Keamanan

- **`npm test`**: **PASS (`99/99` subtests, `0` failed, `8648.51ms`)** — mencakup 4 subtest baru Stage 10.6 (sanitasi redirect & whitelist `?from=`; konsistensi auth/refresh lintas `/`, `/files`, `/files/recent`, `/files/trash`, folder, editor, `/admin`, `/admin/users`, sesi kadaluwarsa, akun nonaktif; identitas permanen `doc_<uuid>` saat rename/autosave/redirect legacy slug/isolasi lintas user; navigasi keluar editor yang menunggu `flushIfNeeded({ keepalive: true })`).
- **`compile_applet` & `lint_applet`**: **PASS (`Syntax verified for 133 JavaScript modules.`)**.
- **`npx drizzle-kit check`**: **PASS (`Everything's fine`)**.
- **Audit Integritas SQLite (read-only)**:
  - `./storage/hf-fig.db`: `integrity_check: ok`, `foreign_key_check: []`, `2` migrasi, `users: 2`, `user_sessions: 1`, `folders: 1`, `documents: 1`, `pages: 1`, `assets: 0`, `audit_logs: 22`. Baris `HF Project` (`id: doc_08ce88e1-a15a-4937-8375-773baf12058f`, `slug: untitled-49bbdd22`, `revision: 13`, `is_trashed: 0`) tetap utuh.
  - `./storage/hf-fig.db.stage10.bak`: `integrity_check: ok`, `foreign_key_check: []`, `1` migrasi, `0` documents/pages/assets.
- **Pemeriksaan keamanan ownership & redirect**:
  - Akses project berdasarkan ID permanen maupun slug legacy selalu difilter dengan `user_id` sehingga pengguna lain menerima `404`.
  - Parameter `next` menolak URL eksternal, protocol-relative (`//`), backslash (`\`), encoded slash (`/%2f`, `/%5c`), karakter kontrol/CRLF, route `/login`/`/logout`/`/setup`/`/api`, root `/`, dan menghapus fragment `#`.
  - Parameter `?from=` pada editor hanya menerima view/folder workspace internal yang masuk whitelist.

---

## 6. Batasan Verifikasi

- Pengujian browser headless otomatis (Playwright/Chromium) belum tersedia pada lingkungan ini (`NO_HEADLESS_BROWSER`).
- Perilaku tombol refresh browser dan perilaku iframe pada preview host eksternal perlu diverifikasi secara manual oleh pengguna saat review.
- Lihat hasil koreksi fragment & audit refresh iframe pada [`STAGE-10.6.1.md`](./STAGE-10.6.1.md) (`v0.12.2` / audit `v0.12.3`). Stage 10.6 tetap berstatus **`Ready for Review`**.
