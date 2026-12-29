# STAGE 14.2 — WORKSPACE UX REFINEMENT

> **Status:** `READY FOR REVIEW`  
> **Version target:** `0.15.0` (`package.json`)  
> **Date:** `2026-12-28`  
> **Dependencies:** Stage 14 (`APPROVED`), Stage 14.1 (`APPROVED`)  
> **Stage berikutnya:** [Stage 14.3 — HF Studio Foundation & Full Rebranding](./STAGE-14.3.md) (`Implementation Complete — Manual Visual Verification Pending`), diikuti Stage 15 (`Planned — belum dimulai`)  
> **Live Preview:** `MANUAL VERIFICATION REQUIRED` (menunggu konfirmasi pengguna — *headless browser* tidak tersedia di kontainer)

---

## 1. Executive Summary & Audit

Penyempurnaan Workspace UX HF Fig pada Stage 14.2 mencakup empat workstream terpadu:
1. **Workstream A — Page Management & Navigation**:
   - Header Pages diperbarui: badge/informasi jumlah page dihapus sepenuhnya, digantikan oleh tombol live search dan tombol tambah page (+) yang responsif.
   - Operasi Page lengkap didukung transaksi History (Undo/Redo) & SQLite persistence: Add Page (`Page N` naming), Rename Page (inline double-click & Page context menu, validation, Enter commits, Escape cancels, blur commits), Duplicate Page (deep clone dengan two-pass componentIdMap & overrides.nodes remap tanpa circular references), Safe Delete Page (mencegah penghapusan page terakhir, konfirmasi modal UI3 Dark, deteksi komponen lintas-halaman dengan detach otomatis atomik sebelum page dihapus), Drag-and-drop Reorder Pages (dinonaktifkan saat live search aktif), dan commit sesi edit aktif (`textEditor.commitEdit()`, `penDraftApi.commit()`) pada page keluar sebelum berpindah page.
2. **Workstream B — Context-Sensitive Right Inspector**:
   - **0 seleksi**: Section `Position` disembunyikan sepenuhnya beserta seluruh section objek, hanya section `Page Background` yang tampil.
   - **1+ seleksi**: `Page Background` disembunyikan, section `Position` tampil, placeholder sections (`Constraints`, `Effects`, `Export`) tetap disembunyikan, dan section properti tampil kontekstual sesuai tipe node yang dipilih:
     - `fill`: disembunyikan untuk `LINE` dan `GROUP`.
     - `stroke`: disembunyikan untuk `TEXT` dan `GROUP`.
     - `graphics` (*Vector & Mask*): tampil hanya untuk single `RECTANGLE`/`ELLIPSE`/`VECTOR` atau multi-seleksi `>= 2` shapes eligible boolean operations.
     - `typography`, `text-format`, `auto-resize`: tampil khusus `TEXT`.
     - `component`: tampil khusus single `COMPONENT` atau `INSTANCE`.
     - `corner-radius` dan `clip-content`: field wrap disembunyikan untuk tipe node yang tidak mendukung properti tersebut.
   - Perubahan seleksi membersihkan transient edit & continuous scrub session secara aman.
3. **Workstream C — Workspace Navigation Refinement**:
   - Urutan vertikal left rail diselaraskan: **1. `Files`** (label & tooltip `Files`, tetap menggunakan `data-leftnav-tab="file"`), **2. `Agent`** (`Not connected`), **3. `HTML`** (`Coming soon`).
   - Placeholder panels tidak memicu fake route/API calls.
4. **Workstream D — Collapse Button & Layers Header Refinement**:
   - Collapse button `[data-action="toggle-workspace"]`: berada rapi di kanan atas header `.hf-fig-sidebar .panel-header` saat expanded, dan melayang di kiri atas canvas saat collapsed (`.is-workspace-collapsed`). Satu instance tombol, di luar topbar, sebelum `panel-resizer-left`.
   - Header Layers diperbarui: badge jumlah layer dihapus total.
   - Tombol **Collapse All Layers** `[data-action="collapse-all-layers"]`: menyembunyikan/menutup seluruh container yang sedang terbuka pada **halaman aktif saja**, tanpa mengubah seleksi, urutan node, history stack, maupun status autosave. Tombol strictly disembunyikan (`hidden = true`) jika tidak ada container yang terbuka pada halaman aktif.

---

## 2. File Changes & Architectural Deliverables

### 2.1 Engine & Core Operations
- **`packages/document-engine/src/engine.js`**:
  - `duplicatePage()` diperbarui menggunakan two-pass cloning: `nodeIdMap` dan `componentIdMap` intra-page diremap sehingga instance pada duplicate page menunjuk ke component baru di duplicate page dan `overrides.nodes` path key diremap secara valid; referensi lintas-halaman ke Main Component di page lain tetap terjaga; mendukung `options.index` dan `options.setActive`.
- **`packages/editor-core/src/history/historyConstants.js` & `historyManager.js`**:
  - Menambahkan tipe command: `ADD_PAGE`, `RENAME_PAGE`, `DELETE_PAGE`, `DUPLICATE_PAGE`, `REORDER_PAGES`.
  - Memperbarui `historyManager.undo()` / `redo()` untuk menyinkronkan event `pageChanged` melalui `PAGE_HISTORY_TYPES`.
- **`packages/editor-core/src/pages/pageOperations.js` (NEW)**:
  - Modul transaksional lengkap untuk seluruh operasi page: `PageOperationError`, `validatePageName`, `getNextDefaultPageName`, `getNextDuplicatePageName`, `createPageWithHistory`, `renamePageWithHistory`, `duplicatePageWithHistory`, `reorderPagesWithHistory`, `inspectPageDeletionImpact`, `deletePageSafely`.
- **`packages/editor-core/src/components/componentOperations.js`**:
  - Mengekspor `buildDetachedCommandForInstance()` untuk dipakai secara atomik oleh `deletePageSafely()`.
- **`packages/editor-core/src/index.js`**:
  - Versi stage `STAGE-14.2`, mengekspor seluruh modul `pageOperations.js`.

### 2.2 Frontend UI & Controllers
- **`apps/web/views/partials/svg-sprite.ejs`**:
  - Menambahkan simbol `#ico-plus` dan `#ico-collapse-all`.
- **`apps/web/views/partials/tool-rail.ejs`**:
  - Menyinkronkan tab pertama: label & tooltip `Files` (mempertahankan `data-leftnav-tab="file"`).
- **`apps/web/views/partials/left-sidebar.ejs`**:
  - Menghapus `[data-field="page-count"]` dan `[data-field="layer-count"]`.
  - Menambahkan kontrol Pages: `[data-action="toggle-page-search"]`, `[data-action="add-page"]`, `[data-pages-search-wrap]`, `[data-pages-search-input]`, `[data-action="clear-page-search"]`, `[data-pages-search-empty]`.
  - Menambahkan kontrol Layers: `[data-action="collapse-all-layers"]` (`hidden`).
- **`apps/web/views/components/context-menu.ejs` & `apps/web/public/js/components/contextMenu.js`**:
  - Menambahkan context group `data-context-group="page"` (`page-rename`, `page-duplicate`, `page-delete`) dengan isolasi penuh terhadap `data-context-group="editor"`.
  - Penanganan keyboard Escape dan Tab langsung menutup context menu secara deterministik.
- **`apps/web/public/js/components/pagesPanel.js` (NEW)**:
  - Controller lengkap Pages panel: Add Page, Inline Rename (Enter/Escape/blur/blank validation), Live Search, Duplicate, Safe Delete via UI3 Dark modal, Drag-and-drop Reorder, dan commit sesi edit aktif outgoing page (`commitPendingEditorSessions`).
- **`apps/web/public/js/components/layersPanel.js`**:
  - Menghapus ketergantungan `layerCountEl`.
  - Mengimplementasikan `hasExpandedOnActivePage()`, `syncCollapseAllButton()`, dan `collapseAllLayers()`.
- **`apps/web/public/js/components/sidebar.js`**:
  - Mengintegrasikan `pagesPanel.js` dengan `layersPanel.js`, menerima `pageOps`.
- **`apps/web/public/js/components/inspector.js`**:
  - Menyempurnakan visibilitas kontekstual (0 seleksi menyembunyikan Position dan menampilkan Page Background; 1+ seleksi menyembunyikan Page Background dan placeholder sections; visibilitas kontekstual fill, stroke, graphics, typography, component, corner-radius, clip-content; pembersihan activeEdit / activeColorEdit pada pergantian seleksi).
- **`apps/web/public/js/editor/viewport.js`**:
  - Memastikan sesi `textEditor` dan `penDraftApi` di-commit sebelum pergantian activePageId pada `component:navigate`.
- **`apps/web/public/js/core/app.js`**:
  - Mengimpor `pageOps` dan menginjeksikannya ke `initSidebar()`.
- **`apps/web/public/css/editor.css`**:
  - Styling UI3 Dark untuk Pages search bar, empty search state, drag indicators (`.is-dragging`, `.is-drop-before`, `.is-drop-after`), inline rename input, `.panel-header`, dan posisi collapse button (`.workspace-toggle-btn`).

---

## 3. Testing & Verification

- **Automated Test Suite**:
  - `tests/stage14-2-workspace-ux.test.js`: 5 skenario komprehensif menguji Workstream A, B, C, D dan persistensi multi-page SQLite database via `withIsolatedServer`.
  - Seluruh test suite (`npm test`): **219 test lulus 100% tanpa error**.
- **Syntax, Linting & DB Maintenance**:
  - `npm run build`: lulus (`node scripts/check-syntax.js`).
  - `npm run lint`: lulus.
  - `npm run db:check`: lulus (foreign key checks ok, zero anomalies).
  - `npm run db:storage-audit`: healthy, consistent.
  - `npx drizzle-kit check`: ok.
  - Static security scan: zero inline `style=` atau `on*=` pada markup EJS.
