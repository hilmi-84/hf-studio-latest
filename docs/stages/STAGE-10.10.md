# STAGE 10.10 — Files Workspace Multi-Select, Drag & Drop & Canonical URL Structure

- **Status**: `Ready for Review` *(termasuk Stage 10.10 Refinement & Refinement 2)*
- **Actual `package.json` Version**: `0.12.0`
- **Dependency**: Stage 10.8 (`Approved`), Stage 10.9 (`Approved`)
- **Date**: `2026-12-28`
- **Next Stage**: Stage 10.11 — Landing Page Redesign (`Planned` — belum dimulai)

## 1. Tujuan & Ruang Lingkup

Stage 10.10 (termasuk Refinement & Refinement 2) mencakup lingkup berikut tanpa memulai Stage 10.11, tanpa bulk action toolbar, dan tanpa mengubah primary key database:

1. **Multi-Select & Drag & Drop Fix (`All Files`, `Folder`, `Recent`)**:
   - Memperluas `initWorkspaceSelection()` ke `/files`, `/files/folder/:uuid`, dan `/files/recent` (`Ctrl/Cmd+Click` toggle, empty-area marquee drag, visual selected state + `N selected` count indicator, `Escape` clear; single-click tetap membuka project & urutan terkunci `last_opened_at DESC` tanpa UI sort di `/files/recent`).
   - Memperbaiki Drag & Drop untuk project maupun folder/subfolder (dari kartu/baris explorer maupun sidebar tree `.ws-tree-row`) tanpa menavigasi ke folder tujuan saat drop: mencegah native `dragstart`, mengunci `user-select: none` / `touch-action: none` selama drag, memblokir stray `click` pasca-drop pada fase capture (`window` & `document`), serta menjaga pengguna tetap berada di halaman saat ini dengan pembaruan DOM, sidebar tree hierarchy, dan counter secara langsung.
   - Mendukung pemindahan single & multi-selected projects (`POST /api/projects/move`) serta single/multi folders/subfolders + item campuran (`POST /api/folders/move`) ke folder, subfolder, breadcrumb, atau root `All Files`, termasuk pencegahan siklus/self-nesting, pemeliharaan `id`, `slug`, `pages`, `assets`, `revision`, dan `last_opened_at`.
2. **Multi-Select Context Menu (`All Files`, `Folder`, `Recent` — Tanpa Bulk Toolbar)**:
   - Klik kanan item terseleksi saat `N > 1` membuka `[data-ws-context-menu="multi"]` yang menampilkan aksi batch kontekstual: `Duplicate N files` (`POST /api/projects/duplicate`), `Move N files` (modal -> `POST /api/projects/move`; tersembunyi bila seleksi mencakup folder), dan `Trash N files` (`POST /api/projects/trash`).
   - Klik kanan item yang belum terseleksi mereset ke seleksi tunggal + menu item tunggal; klik kanan area kosong menutup menu.
3. **Trash Multi-Select & Batch Context Actions (`/files/trash`, `/files/trash/f/:folderId`)**:
   - Mengaktifkan `Ctrl/Cmd+Click`, marquee selection, `N selected`, dan `Escape` clear pada Trash View. Double-click folder trashed membuka `/files/trash/f/:id`; double-click project trashed tidak membuka editor.
   - Multi-select context menu pada Trash menampilkan `Restore N files` (`POST /api/trash/restore`) dan `Delete Forever N files` (membuka dialog konfirmasi `confirm-danger` -> `POST /api/trash/delete` atomik beserta penghapusan file aset disk yang tidak lagi dirujuk hanya pasca-commit).
4. **File Explorer Workspace UI (`All Files`, `Folder`, `Recent`, `Trash`)**:
   - Urutan item konsisten **Folders terlebih dahulu, baru Designs** (`sortFoldersForWorkspace()` pada `All Files`/`Folder`; `trashedAt DESC` pada `Trash`; hanya `Designs` terurut `last_opened_at DESC` pada `Recent`).
   - Menghapus seluruh group count headings (`Folders (N)`, `Projects (N)`, `Trashed Folders (N)`, `Trashed Projects (N)`).
   - Menyatukan List View menjadi satu tabel (`Name`, `Last Modified`, `Created`, `Type`) menggantikan kolom `Active in` dengan **`Type`** (`Folder` / `Design`, tanpa fallback `—`).
   - Menambahkan ikon SVG internal konsisten sebelum nama item (ikon Folder konsisten di sidebar/Grid/List; ikon Design berbeda di Grid & List; nol `innerHTML`/inline `style=`/`on*=`).
5. **Canonical Project & Folder URLs (`/files/design/:uuid`, `/files/folder/:uuid`)**:
   - URL canonical memakai UUID mentah tanpa prefix (`documents.id`/`slug` tetap `doc_<UUID>` dan `folders.id`/`parent_id` tetap `fld_<UUID>`). Route legacy `/files/project/*` & `/files/f/*` redirect `302` aman (`sanitizeWorkspaceReturnUrl()` + `redirectWithoutFragment()`). UUID invalid -> `404`; folder trashed -> `409`.

## 2. File yang Ditambah / Diubah

### Server & Batch Endpoints
- `apps/server/src/services/projectService.js` — Menambahkan `sortFoldersForWorkspace()`, merapikan `cloneProjectRecord()` & `duplicateProject()`, serta menambahkan fungsi transaksi batch atomik (`max 100`, `sqlite.transaction(...).immediate()`, ownership + Trash + cycle hierarchy validation, audit log, & post-commit `unlinkUnusedAssetPaths()`): `moveFoldersBatch()`, `duplicateProjectsBatch()`, `trashProjectsBatch()`, `restoreTrashBatch()`, dan `permanentlyDeleteTrashBatch()`.
- `apps/server/src/controllers/projectController.js` — Mengekspor `apiMoveFoldersBatch`, `apiMoveProjectsBatch`, `apiDuplicateProjectsBatch` (`201`), `apiTrashProjectsBatch` (`200`), `apiRestoreTrashBatch` (`200`), dan `apiDeleteTrashBatch` (`200`).
- `apps/server/src/routes/apiRoutes.js` — Mendaftarkan `POST /folders/move`, `POST /projects/move`, `POST /projects/duplicate`, `POST /projects/trash`, `POST /trash/restore`, dan `POST /trash/delete` sebelum rute berparameter.
- `apps/server/src/middleware/auth.js` — Mendukung canonical `/files/folder/:uuid` di `sanitizeWorkspaceReturnUrl()`.
- `apps/web/routes/webRoutes.js` — Canonical `GET /files/design/:uuid`, `GET /files/folder/:folderParam`, legacy `302` redirect, serta `buildFilesViewModel()` dengan `explorerFolders` terurut untuk Explorer UI.

### Workspace UI, Selection, Context Menu & Drag-and-Drop
- `apps/web/views/pages/files.ejs` — `supportsMultiSelect = true` di semua view (`all`, `folder`, `recent`, `trash`), `.ws-explorer[data-ws-explorer]`, `[data-ws-empty-state]`, tabel List terpadu dengan kolom `Type`, `[data-ws-folder-grid]` sebelum `[data-ws-project-grid]`, ikon SVG Folder & Design, `draggable="false"`, dan `[data-ws-context-menu="multi"]` (`multi-active` & `multi-trash`). Zero inline `style=` / `on*=`.
- `apps/web/views/partials/workspace-sidebar.ejs` — Canonical `/files/folder/:uuid`, `data-drop-folder-target="1"`, `data-drop-root-target="1"`, dan `draggable="false"`.
- `apps/web/public/js/components/workspaceSearch.js` — Fallback URL `/files/design/<uuid>`.
- `apps/web/public/js/pages/files.js` — Selection di semua view termasuk Trash (`Ctrl/Cmd+Click`, marquee, `Escape`, double-click folder trashed only), perbaikan DnD untuk file serta folder/subfolder dari explorer & sidebar (pemblokiran stray click pasca-drop agar tetap di view saat ini, proteksi siklus, relokasi sidebar tree & counter live), batch context menus (`multi-active` & `multi-trash`), batch Move modal & `confirm-danger` callback.
- `apps/web/public/css/site.css` — Style UI3 Dark untuk `.ws-explorer`, `.ws-folder-row`, `.ws-list-name-cell`, `.ws-item-icon*`, `.ws-project-title-row`, `user-select: none` / `-webkit-user-drag: none`, `.ws-content[data-is-dragging-projects='1']`, `.ws-content[data-is-dragging-folders='1']`, `.ws-drag-badge`, dan `.ws-feedback-banner`.

### Pengujian
- `tests/stage10-10-multiselect-url-identity.test.js` (11 unit + integration tests termasuk project & folder/subfolder DnD, non-navigation pada drop, proteksi siklus, active multi-select menu actions, Trash multi-select + Restore + Delete Forever modal, Explorer ordering/icons/`Type` column, serta atomic batch APIs).
- Diperbarui asersi canonical & `Type` column pada: `tests/stage10-5-files-autosave.test.js`, `tests/stage10-6-1-fragment-correction.test.js`, `tests/stage10-6-2-refresh-preserve.test.js`, `tests/stage10-6-routing-identity.test.js`, `tests/stage10-8-files-workspace.test.js`.

## 3. Verifikasi & Database

- **SQLite (`./storage/hf-fig.db`)**: Tanpa perubahan skema atau migrasi (`npx drizzle-kit check`: PASS `Everything's fine`).
- **Automated Tests (`npm test`)**: **`141/141` PASS (`0` fail, `0` cancelled, `0` skipped, `0` todo)**.
- **Lint & Build**: `compile_applet` PASS, `lint_applet` PASS.
- **Browser Testing**: `NOT PERFORMED` (`NO_HEADLESS_BROWSER`).
