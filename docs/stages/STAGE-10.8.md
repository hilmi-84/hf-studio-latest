# STAGE 10.8 — FILES WORKSPACE UX (`package.json: 0.12.0` / target `v0.14.0`)

- **Stage ID**: `STAGE-10.8`
- **Actual `package.json` Version**: `0.12.0` *(Stage 10.8 target label `v0.14.0`)*
- **Baseline**: Stage 10.7 (`v0.13.0`) — **`Approved`**
- **Status**: **`Ready for Review`** (Stop — belum `Approved`)
- **Runtime**: `Node.js v22.24.0` (`v26.15.1` tetap pending runtime migration)
- **Database**: SQLite `./storage/hf-fig.db` (migrasi inkremental `0002_folder_trash_lifecycle.sql`; backup `./storage/hf-fig.db.stage10-8-pre-migration.bak`; backup `.stage10.bak` utuh; `drizzle-kit check` clean)

---

## 1. Tujuan & Ruang Lingkup
Menyamakan visual & UX **Files Workspace** (`/files*`) dengan **HF Fig Editor Workspace UI3 Dark Mode**:
1. Menyelaraskan permukaan, border, radius, hover, dan focus ring workspace ke token `--hf-fig-*`.
2. **Grid View Minimal 2 Baris**: setiap kartu project hanya menampilkan **2 informasi** — **Project Name** dan **Relative Activity Time** (`Edited [waktu] ago` jika `updated_at >= last_opened_at`, `Viewed [waktu] ago` jika `last_opened_at > updated_at`, tanpa mutasi timestamp saat render workspace, fallback aman `No activity yet`). Tidak menampilkan `Created`, `Last Modified` terpisah, `Active in`, `Active State`, nama page, status pill, revision badge, atau tombol aksi permanen.
3. **List View (`Active in`)**: mempertahankan struktur kolom `Name`, `Last Modified`, `Created`, dan menetapkan kolom ke-4 menjadi **`Active in`** yang menampilkan **`pages.name`** dari page terakhir yang diedit atau dilihat pada project (`documents.active_page_id` dengan validasi `pages.document_id = d.id`, fallback aman `—` jika null/hilang/dihapus/lintas-project/lintas-user; **tidak pernah** menampilkan status dokumen `Draft`/`Active`/`Published`/`Trashed`).
4. **Permanent Folder URL Identity (`/files/f/fld_<identifier>`)**: seluruh rute halaman folder, navigasi sidebar, folder grid card, breadcrumbs, context menu `Open Folder`, return URL `?from=`, dan form redirect folder menggunakan format permanen `/files/f/fld_<identifier>` (tidak berubah saat Rename/Move/Restore; Duplicate folder menghasilkan `fld_` baru; `/files/folder/:folderSlug` dipertahankan sebagai redirect `302` backward-compatible via `redirectWithoutFragment()` tanpa menebak dari nama folder dan tanpa membocorkan folder user lain).
5. Menghapus seluruh tombol aksi permanen dari kartu project, baris list, kartu folder, dan header folder, serta memindahkan aksi ke **Custom Context Menu** via klik kanan (dan pintasan keyboard `ContextMenu` / `Shift+F10`).
6. Memindahkan pencarian dari toolbar ke **Live Search Popup** tepat di bawah **Account Dropdown** tanpa tombol submit `Search`.
7. Memperbaiki alignment empty state `No folders yet` di sidebar agar sejajar dengan label `Folders` dan item navigasi.
8. Memperhalus kontrol segmented **Grid / List** dengan ikon SVG inline yang seimbang.
9. Menjaga penuh routing/refresh Stage 10.6–10.6.2, Account Dropdown Stage 10.7, isolasi data antar-user, CSRF, dan larangan memulai Stage 10.9 atau Stage 11.

## 2. File yang Dibuat & Diubah
- **Dibuat**:
  - `apps/web/public/js/components/workspaceSearch.js` — Live Search Popup controller (debounce `120ms`, `AbortController`, keyboard `ArrowUp/Down`/`Enter`/`Escape`, outside click close, state `loading`/`ready`/`empty`/`error`, DOM API aman tanpa `innerHTML`, `dataset.initialized` guard, `destroy()`).
  - `tests/stage10-8-files-workspace.test.js` — 11 integration & unit test Stage 10.8 mencakup UI3 dark workspace, 2-line Grid, List `Active in` (`pages.name`, immediate switch, cross-user/doc isolation, fallback `—`), Live Search, Context Menu, dan Permanent Folder Identity (`/files/f/fld_<id>` & `302` legacy compatibility).
  - `docs/stages/STAGE-10.8.md`
- **Diubah**:
  - `apps/server/src/services/projectService.js` — `FOLDER_ID_PATTERN`, `isValidFolderIdentifier()`, `formatFolderUrl()`, `getFolderByIdentifier()`, `duplicateFolder()`, `resolveProjectActiveIn()`, `PROJECT_SELECT_SQL` dengan subquery `activePageName` (`p.id = d.active_page_id AND p.document_id = d.id`), healing `active_page_id` pada `getProjectForEditor()`, perbaikan `duplicateProject()` activePageId mapping, plus `parseValidTimestamp()`, `formatRelativeTime()`, `formatRelativeActivity()`, dan `limit` (`1..50`).
  - `apps/server/src/controllers/projectController.js` — clamp `limit` pada `GET /api/projects` & `Cache-Control: no-store`.
  - `apps/server/src/middleware/auth.js` — `sanitizeWorkspaceReturnUrl()` mengizinkan `/files/f/fld_<identifier>` (serta kompatibilitas legacy `/files/folder/:slug`).
  - `apps/web/routes/webRoutes.js` — route kanonik `GET /files/f/:folderId` (`404` bila format/ownership tidak valid), legacy compat `GET /files/folder/:folderSlug` (`302` ke `/files/f/:folderId` preserving query string tanpa `#capabilities`), redirect POST folder ke `/files/f/:folderId`, `defaultBackUrl` editor ke `/files/f/:folderId`, dan `buildFilesViewModel()` menyuntikkan `activeInLabel: resolveProjectActiveIn({ activePageName })` tanpa memutasi timestamp/`active_page_id`.
  - `apps/web/public/js/components/sidebar.js` & `apps/web/public/js/core/autosave.js` — guard no-op click pada page aktif saat ini dan immediate `saveNow()` saat `page:changed` agar `active_page_id` langsung tersimpan meski user langsung refresh sebelum `700ms`.
  - `apps/web/public/js/components/dropdown.js` — export `closeActiveDropdownOverlay()` & dispatch koordinasi `hf-fig:overlay-close-all`.
  - `apps/web/public/js/core/dropdownBootstrap.js` — memanggil `initWorkspaceSearch()` di seluruh halaman `/files*`.
  - `apps/web/views/partials/workspace-sidebar.ejs` — Live Search trigger & popup tepat di bawah Account Dropdown, `.ws-empty-inline` untuk `No folders yet`, link folder `/files/f/<%= f.id %>` dengan `data-context-type="folder"`.
  - `apps/web/views/pages/files.ejs` — `basePath`, breadcrumbs, dan folder cards memakai `/files/f/<%= ... %>`; Grid Card 2 baris (`p.title` + `.ws-project-activity`); List View kolom ke-4 `Active in` (`p.activeInLabel`); modal `move-folder`, `Project Context Menu` (normal & trashed), dan `Folder Context Menu`.
  - `apps/web/public/js/pages/files.js` — `move-folder` modal dengan proteksi descendant sirkular, `initWorkspaceContextMenus()`, `populateFolderMenu()` ke `/files/f/<folderId>`, `positionContextMenuAtPoint()`, single-submit guard, navigasi klik kiri kartu/baris, guard `DOMContentLoaded`.
  - `apps/web/public/css/site.css` — harmonisasi UI3 Dark `--hf-fig-*`, styling Live Search Popup, `.ws-empty-inline`, segmented `Grid`/`List`, `.ws-project-activity`, dan `.ws-context-menu`.
  - `tests/stage10-{5-files-autosave,6-routing-identity,6-1-fragment-correction,6-2-refresh-preserve}.test.js` — diperbarui ke URL folder kanonik `/files/f/fld_<id>` + verifikasi `302` legacy compatibility.

## 3. Audit Data Nyata (`Relative Activity Time`, `Active in`, & Folder Identity)
1. **Relative Activity Time (Grid View)**:
   - Bersumber langsung dari `documents.updated_at` dan `documents.last_opened_at` (`Edited ...` / `Viewed ...` / `No activity yet`).
   - Kunjungan `/files`, `/files/recent`, `/files/f/fld_...`, `/files?layout=list`, maupun `GET /api/projects` tidak pernah memutasi `updated_at`, `last_opened_at`, maupun `active_page_id`.
2. **`Active in` (List View)**:
   - Kolom `pages.name` diambil lewat subquery terisolasi `(SELECT p.name FROM pages p WHERE p.id = d.active_page_id AND p.document_id = d.id)` sehingga page milik project lain/user lain atau yang sudah dihapus tidak pernah bocor dan jatuh ke `—`.
   - `resolveProjectActiveIn()` tidak pernah melakukan fallback ke `documents.status`, `Draft`, `Active`, `Trashed`, maupun judul project.
   - `sidebar.js` + `autosave.js` langsung memanggil `saveNow()` ketika user berpindah page di editor (`page:changed`), menjamin nilai `Active in` akurat setelah refresh/re-login.
3. **Permanent Folder URL Identity (`/files/f/fld_<identifier>`)**:
   - Skema SQLite (`database/schema/index.js`) dan `projectService.js` (`createFolder`) sudah menghasilkan primary key permanen berawalan `fld_<uuid>` (`folders.id`), sehingga tidak memerlukan perubahan skema database (`drizzle-kit check` clean).
   - `GET /files/f/:folderId` memvalidasi pola `^fld_[a-zA-Z0-9_-]{3,80}$` dan memeriksa kepemilikan `user_id` (`404` bila tidak valid/tidak ada/milik user lain).

## 4. Hasil Verifikasi Otomatis
- `npm test`: **`126/126` PASS (`0` failed, `22067.35ms`)**
- `compile_applet`: **PASS**
- `lint_applet`: **PASS (`141` JavaScript modules verified)**
- `npx drizzle-kit check`: **PASS (`Everything's fine`)**
- `grep` inline hygiene (`apps/web/views`): **`CLEAN_VIEWS`** (nol inline `style=` / `on*=`)
- SQLite read-only (`./storage/hf-fig.db`, `./storage/hf-fig.db.stage10.bak`, `./storage/hf-fig.db.stage10-8-pre-migration.bak`): `integrity_check: ok`, `foreign_key_check: []`
- Automated headless browser: **NOT PERFORMED (`NO_HEADLESS_BROWSER`)**

## 5. Refinement Tambahan: Folder Hierarchy, Cascading Trash, Sidebar Tree & Sorting System
1. **Cascading Folder Trash, Restore & Delete Forever (`0002_folder_trash_lifecycle.sql`)**:
   - Menambahkan kolom `is_trashed` (`DEFAULT 0`), `trashed_at` (nullable), `folders_is_trashed_idx`, dan `folders_user_trashed_idx` pada tabel `folders`.
   - `trashFolder()` dan `restoreFolder()` berjalan atomik dalam transaksi SQLite, memelihara `parent_id`/`folder_id`/`fld_`/`doc_`; saat parent masih di Trash atau hilang, `restoreFolder()` melakukan fallback aman `parent_id = NULL`.
   - `permanentlyDeleteFolder({ requireTrashed: true })` menolak folder aktif (`409 FOLDER_NOT_TRASHED`), menghapus subtree folder/project/page/node, dan hanya meng-unlink file asset yang benar-benar tidak lagi dirujuk oleh baris DB mana pun setelah transaksi sukses. Dialog konfirmasi memakai teks tepat: `"Delete this folder and all its contents permanently? This action cannot be undone."`.
   - `duplicateFolder()` kini menggandakan seluruh subtree aktif secara rekursif dengan ID baru; `GET /files/trash/f/:folderId` memungkinkan penjelajahan read-only folder di Trash beserta aksi `Restore Folder` & `Delete Forever`.
   - Endpoint baru: `POST /api/folders/:id/{duplicate,trash,restore}` & `POST /files/folder/:id/{duplicate,trash,restore}`; `DELETE /api/folders/:id?permanent=true` memanggil `permanentlyDeleteFolder()`, sedangkan `DELETE /api/folders/:id` bare tetap dipertahankan untuk kompatibilitas regresi Stage 10.5.
2. **Left Sidebar Root Folder Tree (`workspace-sidebar.ejs`, `folderTree.js`)**:
   - Folder-only `role="tree"` / `role="treeitem"`, awalnya hanya menampilkan root folder (`parentId === null`); anak folder tersembunyi sampai chevron diperluas atau menjadi ancestor dari folder aktif.
   - Tombol chevron (`[data-tree-toggle]`) terpisah dari link nama folder (`/files/f/fld_<id>`) dan disembunyikan jika folder tidak punya subfolder.
   - State expand/collapse tersimpan per user di `localStorage` (`hf-fig:sidebar-expanded-folders:<userId>`), tanpa memutasi DB/`last_opened_at`; mendukung keyboard `ArrowRight`, `ArrowLeft`, `ArrowDown`, `ArrowUp`.
3. **Recent Page Ordering (Tanpa Sort Control)**:
   - `/files/recent` menampilkan subtitle `"Projects you opened most recently."`, menghapus seluruh dropdown/tombol/`sort=` link, mengabaikan `?sort=`/`?order=`, dan selalu mengurutkan `last_opened_at DESC` dengan project yang belum pernah dibuka (`NULL`) di bagian bawah (fallback `updated_at DESC`, `created_at DESC`, `title ASC`).
   - `last_opened_at` hanya diperbarui saat project benar-benar dibuka di editor (`getProjectForEditor()`).
4. **Workspace Sorting System (6 Opsi Saja)**:
   - Hanya muncul di **All Files** (`/files`) dan **Folder** (`/files/f/fld_<id>`) memakai komponen Stage 10.7 `dropdown.ejs` (`type: 'heading'`, `showCheck`), **tidak** muncul di `/files/recent` maupun `/files/trash`.
   - Hanya **6 opsi**: `Name` (`name-asc` default, `name-desc`), `Date Created` (`created-desc`, `created-asc`), `Last Modified` (`updated-desc`, `updated-asc`). Tidak ada `Last Viewed`, `Recently Viewed`, `Activity`, `Popular`, atau `recent`.

## 6. Checklist Verifikasi Manual Live Preview
1. Buka `/files` dan `/files/recent` — pastikan tema gelap UI3 konsisten, kartu Grid hanya menampilkan **Project Name** dan **Relative Activity Time** (`Edited ...` / `Viewed ...`), tanpa tombol aksi permanen.
2. Buka `/files/recent` — pastikan **tidak ada** tombol/dropdown Sort dan urutan teratas adalah project yang terakhir dibuka di editor.
3. Buka `/files` dan `/files/f/fld_<id>` — buka dropdown Sort dan pastikan hanya ada **3 grup / 6 opsi** (`Name: A–Z/Z–A`, `Date Created: Newest/Older First`, `Last Modified: Newest/Older First`) tanpa `Last Viewed`.
4. Di sidebar kiri bagian **Folders**, pastikan awalnya hanya menampilkan root folder, tanpa project, dan ikon chevron hanya muncul pada folder yang memiliki subfolder serta expand/collapse tersimpan setelah refresh.
5. Klik kanan folder aktif → pastikan tersedia **Open Folder, Rename Folder, Move Folder, Duplicate Folder, Move to Trash**. Pindahkan folder bersarang ke Trash → pastikan seluruh subfolder & project ikut masuk Trash, hilang dari sidebar & All Files, dan muncul di `/files/trash`.
6. Buka `/files/trash` → pastikan **tidak ada** Sort dropdown, klik kanan folder di Trash → uji **Open Folder**, **Restore**, dan **Delete Forever** (cek teks konfirmasi `"Delete this folder and all its contents permanently? This action cannot be undone."`).
7. Buka `/files?layout=list` — pastikan kolom ke-4 adalah **`Active in`** (`pages.name`) dan langsung berubah setelah berpindah page di editor.
8. Klik `Search projects...` di bawah Account Dropdown → pastikan popup live search fokus otomatis dan mengetik langsung menampilkan hasil tanpa tombol Search.
