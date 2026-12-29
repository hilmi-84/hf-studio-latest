# STAGE 06 — LAYERS PANEL

- **Status**: `Ready for Review`
- **Previous Stage**: `STAGE 05 — SELECTION ENGINE` (`Approved` to proceed)
- **Next Stage**: `STAGE 07 — SHAPES & DRAWING TOOLS` (`Planned` — **Belum dimulai**)
- **Tanggal**: `2026-12-27`

---

## 1. Tujuan Stage 06
Mengembangkan **Layers Panel** menjadi panel pengelolaan struktur dokumen yang utuh, aksesibel, terintegrasi langsung dengan **Document Engine** (`state.engine`) sebagai *single source of truth*, **Selection Engine** (`state.selectionEngine`), dan **Canvas Engine** (`state.canvasEngine`) sambil mempertahankan seluruh arsitektur pure stack dan aturan stacking `DEC-010` revised (`index 0` = paling atas / depan).

## 2. Hasil Audit Sebelum Implementasi
- **Document Engine (`packages/document-engine/src/engine.js`)**: Sudah menyediakan `createNode`, `getNode`, `updateNode`, `deleteNode`, `duplicateNode`, `reorderNode`, `moveNode`, `reparentNode`, `getChildren`, `getNodeTree`, `flattenNodeTree`, dan `findNode`. Ditemukan dua celah kecil:
  1. Belum ada helper `renameNode(nodeId, name)` (sebelumnya hanya `renameDocument`/`renamePage`).
  2. `duplicateNode()` hanya menerapkan `offsetX`/`offsetY` pada root clone, sehingga saat menduplikasi container (`FRAME`/`GROUP`) dengan koordinat absolut, child tidak ikut bergeser.
- **Selection Engine (`packages/editor-core/src/selection/`)**: `isNodeSelectable()` dan `marqueeSelection.js` sebelumnya hanya memeriksa `node.locked`/`node.visible` pada node itu sendiri tanpa memeriksa parent/ancestor container yang dikunci atau disembunyikan.
- **Layers Panel (`apps/web/public/js/components/sidebar.js`)**:
  1. `renderLayersForActivePage()` memanggil `state.expandedIds.add()` untuk semua container pada setiap render ulang sehingga mereset status collapse pengguna.
  2. Indentasi CSS di `editor.css` hanya mendukung `data-depth="0..2"`.
  3. Belum ada modul terpisah `layersPanel.js`, inline rename, drag-and-drop reorder/reparent, duplicate, delete, keyboard tree navigation, ikon `ico-eye-off`/`ico-unlock`, serta aksi `Rename`/`Duplicate`/`Delete` pada context menu.

## 3. Fitur yang Diimplementasikan
1. **Hierarchical Layer Tree**: Menampilkan seluruh root & nested node (`FRAME`, `GROUP`, `RECTANGLE`, `ELLIPSE`, `LINE`, `TEXT`) dari `state.engine.flattenNodeTree()` dengan urutan `DEC-010` revised (`index 0` paling atas/depan), indentasi CSS `data-depth="0..12"`, ikon tipe node, `aria-level`, dan penanganan nama panjang (`text-overflow: ellipsis` + `title`).
2. **Expand / Collapse Lokal**: Pembaruan visibilitas baris secara lokal tanpa full DOM rebuild dan tanpa mengubah selection; `state.expandedIds` dipertahankan saat tree di-refresh; keyboard `ArrowRight` (expand / ke child pertama) & `ArrowLeft` (collapse / ke parent).
3. **Selection Integration**: Terintegrasi penuh dengan `state.selectionEngine` (single & `Shift` multi-select), primary vs secondary highlight, tidak memancarkan `selection:select` berulang saat mengklik node tunggal yang sudah terpilih, serta mematuhi aturan lock/hidden dari Selection Engine.
4. **Inline Rename**: Double-click label, Context Menu `Rename layer`, atau `F2`; `Enter` menyimpan, `Escape` membatalkan, `blur` menyimpan jika valid; nama kosong/whitespace ditolak via validasi & toast; ID node tidak berubah; `layer:renamed` langsung menyegarkan header Inspector.
5. **Visibility Control**: Toggle `visible` via `engine.updateNode()`, ikon `#ico-eye` ↔ `#ico-eye-off`, class `.is-node-hidden` & `.is-ancestor-hidden` pada descendants tanpa memutasi flag `visible` child secara permanen; sinkron ke Canvas & Selection Engine.
6. **Lock Control**: Toggle `locked` via `engine.updateNode()`, ikon `#ico-lock` ↔ `#ico-unlock`, class `.is-node-locked` & `.is-ancestor-locked`; `isNodeSelectable()`, `marqueeSelection.js`, dan `viewport.js` menegakkan lock ancestor tanpa memutasi flag `locked` child secara permanen.
7. **Drag-and-Drop Reorder & Reparent**: Menggunakan HTML5 D&D + helper murni `computeLayerDropPlan()`/`executeLayerDrop()` di `packages/editor-core/src/layers/layerOperations.js`, indikator posisi `.is-drop-before`/`.is-drop-after`/`.is-drop-inside`/`.is-drop-invalid`, pencegahan self-drop/circular hierarchy/invalid non-container parent, pemakaian `reorderNode()`/`reparentNode()`, serta pembaruan Canvas & hit-test langsung sesuai `DEC-010` revised.
8. **Duplicate & Delete Layer**: Menggunakan `engine.duplicateNode()` (dengan pergeseran descendants konsisten untuk container) dan `engine.deleteNode()` (beserta descendants, pembersihan `expandedIds`, dan `selectionEngine.sync()`), plus shortcut global `Ctrl/Cmd+D` & `Delete`/`Backspace`.
9. **Shared Context Menu**: Memakai ulang `[data-component="context-menu"]` (tanpa duplikasi) dengan aksi nyata `Rename layer` (`F2`), `Duplicate` (`Ctrl+D`), `Delete` (`Del`), `Hide/Show layer`, `Lock/Unlock layer`, dan aksi view kanvas (`Zoom to 100%`, `Zoom to fit`, `Toggle grid`). Menjaga multi-selection saat klik kanan pada salah satu layer terpilih.
10. **Aksesibilitas & Design System**: Zero inline `style=`/`on*=` di EJS, semantic `role="tree"`/`role="treeitem"`, `aria-level`, `aria-expanded`, `aria-selected`, `aria-pressed`, roving `tabindex`, fokus keyboard lengkap, serta token warna/spasi `--hf-fig-*` Stage 02.

## 4. Arsitektur & File
- **File Baru**:
  - `packages/editor-core/src/layers/layerOperations.js`
  - `apps/web/public/js/components/layersPanel.js`
  - `tests/layers-panel.test.js`
  - `docs/stages/STAGE-06-LAYERS-PANEL.md`
- **File Dimodifikasi**:
  - `packages/document-engine/src/{engine,index}.js`
  - `packages/editor-core/src/{index.js,selection/selectionState.js,selection/marqueeSelection.js}`
  - `apps/web/public/js/components/{sidebar,contextMenu,inspector,toolbar}.js`
  - `apps/web/public/js/core/keyboard.js`, `apps/web/public/js/editor/viewport.js`
  - `apps/web/public/css/{editor,components/menus}.css`
  - `apps/web/views/partials/{svg-sprite,left-sidebar}.ejs`, `apps/web/views/components/context-menu.ejs`, `apps/web/views/pages/index.ejs`
  - `apps/web/routes/webRoutes.js`, `apps/server/src/services/workspaceService.js`
  - `tests/app-regression.test.js`

*(Catatan DI)*: `layersPanel.js` menerima `{ getActivePage, getNodeIconId, layerOps }` melalui Dependency Injection dari `sidebar.js` agar bebas import `/packages/...` dan dapat diuji langsung di Node.js `node:test`.

## 5. Pengujian & Verifikasi
- `npm test`: **PASS — `34/34` tests, `0` failures** (termasuk `tests/layers-panel.test.js` untuk seluruh 14 skenario wajib).
- `compile_applet` (`npm run build`) & `lint_applet`: **PASS (`80` JavaScript modules verified)**.
- `npm run db:migrate`: **PASS (`SQLite 3.54.1`, `1` migration, `3` tables; zero schema changes)**.
- Live HTTP check port `3000`: **PASS (`14/14` routes/assets `200 OK`, `/api/health` → `stage: "STAGE-06"`, `app: "hf-fig"`)**.
- Browser headless (`playwright`/`chromium`): **NOT PERFORMED (`NO_HEADLESS_BROWSER`)**.

## 6. Keterbatasan yang Tersisa
- Undo/Redo transaksional untuk operasi rename/reorder/duplicate/delete dijadwalkan di **Stage 10**.
- Aksi `Copy (Placeholder)` pada context menu menunggu modul clipboard pada stage selanjutnya.
- Indentation CSS menangani depth `0..12` secara eksplisit (depth `> 12` diklem di level `12` agar tetap terbaca di sidebar `240px`).
- Pengujian DOM klik/drag browser nyata dilakukan manual melalui Live Preview karena `NO_HEADLESS_BROWSER`.

## 7. Checklist Manual Live Preview
1. Pastikan seluruh root & nested layer di panel `File → Layers` tampil rapi dengan ikon & indentasi sesuai urutan `index 0` paling atas.
2. Klik chevron expand/collapse pada `FRAME`/`GROUP` — pastikan children tersembunyi/tampil tanpa mengubah selection.
3. Klik layer & `Shift+Click` beberapa layer — pastikan highlight selaras dengan seleksi di kanvas & Inspector (`Mixed`).
4. Double-click nama layer, ketik nama baru, tekan `Enter` (lalu coba `Escape` dan input kosong).
5. Toggle tombol mata & gembok pada parent container (`FRAME`/`GROUP`) — pastikan ikon berubah ke `#ico-eye-off`/`#ico-lock` dan child ikut tidak bisa dipilih/tersembunyi, lalu kembalikan lagi.
6. Drag-and-drop sebuah layer ke atas/bawah sibling dan ke dalam container `FRAME`/`GROUP`, lalu verifikasi perubahan urutan visual & hit-test di kanvas.
7. Klik kanan pada layer → uji `Rename layer`, `Duplicate`, `Delete`, `Hide/Show layer`, dan `Lock/Unlock layer`.
8. Uji shortcut `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`, `F2`, `Ctrl+D`, dan `Delete`.
